import { createHash, randomBytes } from 'crypto';
import type { Knex } from 'knex';
import { FORM_VERSION, type HcAnswer } from './crmClinicalHistoryForm';

/**
 * Historias clínicas of a lead's titulares and the one-time links clients use to fill their own.
 * A signature is only valid for the exact answers it was given on: saving different content over a
 * signed history removes the signature.
 */

export type Titular = 't1' | 't2';

export interface ClinicalHistory {
  titular: Titular;
  form_version: string;
  nombre: string;
  fecha_nacimiento: string | null;
  grupo_sanguineo: string | null;
  respuestas: Record<string, HcAnswer>;
  afirmativas: number;
  notas: string | null;
  modo: 'asesor' | 'link';
  firmada: boolean;
  firmada_at: string | null;
  firmada_via: string | null;
  updated_at: string;
  updated_by_email: string | null;
}

export interface HistoryInput {
  nombre: string;
  fecha_nacimiento: string | null;
  grupo_sanguineo: string | null;
  respuestas: Record<string, HcAnswer>;
  afirmativas: number;
  notas: string | null;
}

type Row = Omit<ClinicalHistory, 'respuestas' | 'firmada'> & { respuestas: string; firma: string | null };

function parse(row: Row): ClinicalHistory {
  let respuestas: Record<string, HcAnswer> = {};
  try {
    respuestas = JSON.parse(row.respuestas);
  } catch {
    /* corrupted row - shown as unanswered */
  }
  const { firma, ...rest } = row;
  return { ...rest, respuestas, afirmativas: Number(row.afirmativas), firmada: Boolean(firma) };
}

function select(db: Knex, qb: Knex.QueryBuilder): Knex.QueryBuilder {
  return qb
    .select('titular', 'form_version', 'nombre', 'grupo_sanguineo', 'respuestas', 'afirmativas', 'notas', 'modo', 'firma', 'firmada_via', 'updated_by_email')
    .select(db.raw('CONVERT(varchar(10), fecha_nacimiento, 23) as fecha_nacimiento'))
    .select(db.raw('CONVERT(varchar(19), firmada_at, 120) as firmada_at'))
    .select(db.raw('CONVERT(varchar(19), updated_at, 120) as updated_at'));
}

export async function getHistories(db: Knex, leadId: number): Promise<Partial<Record<Titular, ClinicalHistory>>> {
  const rows = (await select(db, db('crm_clinical_histories').where('lead_id', leadId))) as Row[];
  return Object.fromEntries(rows.map((r) => [r.titular, parse(r)]));
}

export async function getSignature(db: Knex, leadId: number, titular: Titular): Promise<string | null> {
  const row = (await db('crm_clinical_histories').where({ lead_id: leadId, titular }).first('firma')) as { firma: string | null } | undefined;
  return row?.firma ?? null;
}

/** Same answers as already stored (to know whether a signature still holds). */
function sameContent(prev: Row, next: HistoryInput): boolean {
  return (
    prev.nombre === next.nombre &&
    (prev.fecha_nacimiento ?? null) === next.fecha_nacimiento &&
    (prev.grupo_sanguineo ?? null) === next.grupo_sanguineo &&
    (prev.notas ?? null) === next.notas &&
    prev.respuestas === JSON.stringify(next.respuestas)
  );
}

export interface SaveResult {
  created: boolean;
  /** A previous signature was removed because the content changed. */
  firmaRetirada: boolean;
  firmada: boolean;
}

export async function saveHistory(
  db: Knex,
  leadId: number,
  titular: Titular,
  input: HistoryInput,
  opts: { modo: 'asesor' | 'link'; by: string | null; firma?: { img: string; via: 'asesor' | 'link' } | null },
): Promise<SaveResult> {
  return db.transaction(async (trx) => {
    const prev = (await select(trx, trx('crm_clinical_histories').where({ lead_id: leadId, titular })).first()) as Row | undefined;
    const values = {
      form_version: FORM_VERSION,
      nombre: input.nombre,
      fecha_nacimiento: input.fecha_nacimiento,
      grupo_sanguineo: input.grupo_sanguineo,
      respuestas: JSON.stringify(input.respuestas),
      afirmativas: input.afirmativas,
      notas: input.notas,
      updated_by_email: opts.by,
      updated_at: new Date(),
    };
    let firmaRetirada = false;
    let firma: Record<string, unknown> = {};
    if (opts.firma) {
      firma = { firma: opts.firma.img, firmada_at: new Date(), firmada_via: opts.firma.via };
    } else if (prev?.firma && !sameContent(prev, input)) {
      firma = { firma: null, firmada_at: null, firmada_via: null };
      firmaRetirada = true;
    }
    if (prev) {
      await trx('crm_clinical_histories').where({ lead_id: leadId, titular }).update({ ...values, ...firma, ...(opts.modo === 'link' ? { modo: 'link' } : {}) });
    } else {
      await trx('crm_clinical_histories').insert({ lead_id: leadId, titular, modo: opts.modo, ...values, ...firma });
    }
    return { created: !prev, firmaRetirada, firmada: Boolean(opts.firma) || (Boolean(prev?.firma) && !firmaRetirada) };
  });
}

// ---------------------------------------------------------------- client links

export const LINK_DAYS = 14;
const hash = (token: string) => createHash('sha256').update(token).digest('hex');

/** A new one-time link for this lead's titular - previous unused ones stop working. */
export async function createLink(db: Knex, leadId: number, titular: Titular, by: string | null): Promise<{ token: string; expires_at: string }> {
  const token = randomBytes(32).toString('base64url');
  const expires = new Date(Date.now() + LINK_DAYS * 864e5);
  await db.transaction(async (trx) => {
    await trx('crm_hc_links').where({ lead_id: leadId, titular }).whereNull('used_at').whereNull('revoked_at').update({ revoked_at: new Date() });
    await trx('crm_hc_links').insert({ lead_id: leadId, titular, token_hash: hash(token), expires_at: expires, created_by_email: by });
  });
  return { token, expires_at: expires.toISOString() };
}

export interface LinkInfo {
  link_id: number;
  lead_id: number;
  titular: Titular;
}

/** The link behind a token, if it can still be used (not spent, revoked or expired). */
export async function findUsableLink(db: Knex, token: string): Promise<LinkInfo | null> {
  if (!/^[A-Za-z0-9_-]{40,60}$/.test(token)) return null;
  const row = (await db('crm_hc_links')
    .where('token_hash', hash(token))
    .whereNull('used_at')
    .whereNull('revoked_at')
    .andWhere('expires_at', '>', new Date())
    .first('id', 'lead_id', 'titular')) as { id: number; lead_id: number; titular: Titular } | undefined;
  return row ? { link_id: row.id, lead_id: row.lead_id, titular: row.titular } : null;
}

export async function markLinkUsed(db: Knex, linkId: number): Promise<void> {
  await db('crm_hc_links').where('id', linkId).update({ used_at: new Date() });
}

export async function getLinkStatus(db: Knex, leadId: number): Promise<Partial<Record<Titular, { expires_at: string; created_at: string } | null>>> {
  const rows = (await db('crm_hc_links')
    .where('lead_id', leadId)
    .whereNull('used_at')
    .whereNull('revoked_at')
    .andWhere('expires_at', '>', new Date())
    .select('titular')
    .select(db.raw('CONVERT(varchar(19), expires_at, 120) as expires_at'))
    .select(db.raw('CONVERT(varchar(19), created_at, 120) as created_at'))) as Array<{ titular: Titular; expires_at: string; created_at: string }>;
  return Object.fromEntries(rows.map((r) => [r.titular, { expires_at: r.expires_at, created_at: r.created_at }]));
}
