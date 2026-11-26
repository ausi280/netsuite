import type { Knex } from 'knex';
import { mexicoToday } from './asistenciaRepository';
import { personName } from './salesWorkPlanRepository';
import { mexicoNowTime } from './salesVisitsRepository';

/**
 * CRM leads (M2) - the new CRM that replaces the legacy Cryo.dbo CRM. While both run side by side,
 * every new lead is captured here and existing ones are finished in the legacy CRM; the duplicate
 * check looks at both so the same mother isn't captured twice.
 *
 * Folio life cycle (scores as in the prototype):
 *   lead (por calificar, 0) -> contacto (10) -> accion (40) -> persuasion (70) -> cierre (100) -> venta (100)
 *   cancel: not calificado -> no_calificado (0); calificado -> baja (0). Reactivar brings it back to
 *   lead / contacto. Nothing is ever deleted.
 */

export const STAGES = ['lead', 'contacto', 'accion', 'persuasion', 'cierre', 'venta', 'no_calificado', 'baja'] as const;
export type Stage = (typeof STAGES)[number];
export const ACTIVE_STAGES: Stage[] = ['lead', 'contacto', 'accion', 'persuasion', 'cierre'];
/** The calificado stages, in order - moves go one step at a time between these. */
export const FUNNEL: Stage[] = ['contacto', 'accion', 'persuasion', 'cierre'];
export const CANCELLED_STAGES: Stage[] = ['no_calificado', 'baja'];
export const STAGE_SCORE: Record<Stage, number> = { lead: 0, contacto: 10, accion: 40, persuasion: 70, cierre: 100, venta: 100, no_calificado: 0, baja: 0 };
export const STAGE_LABEL: Record<Stage, string> = {
  lead: 'Por calificar',
  contacto: 'Contacto',
  accion: 'Acción',
  persuasion: 'Persuasión',
  cierre: 'Cierre',
  venta: 'Venta',
  no_calificado: 'No calificado',
  baja: 'Baja',
};

export const SERVICIOS = ['Cryo-Cell', 'BSCU', 'BCU', 'DentCell', 'NIPT', 'FCells', 'Renew', 'ADN saliva'] as const;
/** No pregnancy: calificado by interest, and the fecha de registro (alta) stands in for the FPP. */
export const NO_PREGNANCY = ['FCells', 'Renew'];
export const PHONE_TYPES = ['Celular', 'Casa', 'Trabajo', 'WhatsApp', 'Otro'] as const;

export function normName(s: string | null | undefined): string {
  return (s ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9ñ ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export interface LeadPhone {
  titular: 't1' | 't2';
  tipo: string;
  telefono: string;
  principal: boolean;
}

export interface CatalogItem {
  id: number;
  nombre: string;
  parent_id: number | null;
  digital: boolean;
}

export interface CrmCatalogs {
  tipos_canal: CatalogItem[];
  canales: CatalogItem[];
  motivos: CatalogItem[];
}

export async function getCatalogs(db: Knex): Promise<CrmCatalogs> {
  const rows = (await db('crm_catalog').where('activo', true).orderBy('orden').select('id', 'kind', 'nombre', 'parent_id', 'digital')) as Array<CatalogItem & { kind: string; digital: boolean | number }>;
  const of = (kind: string) => rows.filter((r) => r.kind === kind).map((r) => ({ id: r.id, nombre: r.nombre, parent_id: r.parent_id, digital: Boolean(r.digital) }));
  return { tipos_canal: of('tipo_canal'), canales: of('canal'), motivos: of('motivo') };
}

// ---------------------------------------------------------------- duplicates

export interface DuplicateMatch {
  source: 'crm' | 'anterior';
  /** Folio in this CRM, or "Prospecto 12345" in the legacy one. */
  ref: string;
  lead_id: number | null;
  nombre: string;
  vendedor: string | null;
  etapa: string;
  /** What matched: "teléfono 4771234567" / "nombre". */
  por: string;
  /** Still an open lead - blocks capturing it again. Closed ones (venta, cancelled) only warn. */
  activo: boolean;
}

/**
 * Leads that share a phone or a full name (accent/case-insensitive) with the given ones, in this CRM
 * (any stage) and in the legacy CRM (open prospects only - its history is years deep, and a second
 * baby of an old client is a legitimate new lead).
 */
export async function findDuplicates(
  db: Knex,
  legacyDb: Knex | null,
  input: { phones: string[]; names: string[]; exceptLeadId?: number | null },
): Promise<{ matches: DuplicateMatch[]; legacyOk: boolean }> {
  const phones = [...new Set(input.phones.filter((p) => /^\d{10}$/.test(p)))];
  const names = [...new Set(input.names.map(normName).filter((n) => n.split(' ').length >= 2))];
  const matches: DuplicateMatch[] = [];
  if (phones.length === 0 && names.length === 0) return { matches, legacyOk: true };

  const crmRows = (await db('crm_leads as L')
    .leftJoin('netsuite_employees as E', 'E.netsuite_id', 'L.owner_vendedor_id')
    .where((qb) => {
      if (phones.length) qb.orWhereIn('L.id', db('crm_lead_phones').whereIn('telefono', phones).select('lead_id'));
      if (names.length) qb.orWhereIn('L.t1_nombre_norm', names).orWhereIn('L.t2_nombre_norm', names);
    })
    .modify((qb) => {
      if (input.exceptLeadId) qb.whereNot('L.id', input.exceptLeadId);
    })
    .limit(20)
    .select('L.id', 'L.folio', 'L.etapa', 'L.t1_nombre', 'L.t1_nombre_norm', 'L.t2_nombre_norm', 'E.entityid')) as Array<{
    id: number;
    folio: string;
    etapa: Stage;
    t1_nombre: string;
    t1_nombre_norm: string;
    t2_nombre_norm: string | null;
    entityid: string | null;
  }>;
  if (crmRows.length) {
    const phoneRows = (await db('crm_lead_phones').whereIn('lead_id', crmRows.map((r) => r.id)).whereIn('telefono', phones.length ? phones : ['-']).select('lead_id', 'telefono')) as Array<{
      lead_id: number;
      telefono: string;
    }>;
    for (const r of crmRows) {
      const tel = phoneRows.find((p) => p.lead_id === r.id);
      matches.push({
        source: 'crm',
        ref: r.folio,
        lead_id: r.id,
        nombre: r.t1_nombre,
        vendedor: r.entityid ? personName(r.entityid) : 'Bandeja Callcenter',
        etapa: STAGE_LABEL[r.etapa] ?? r.etapa,
        por: tel ? `teléfono ${tel.telefono}` : 'nombre',
        activo: ACTIVE_STAGES.includes(r.etapa),
      });
    }
  }

  if (!legacyDb) return { matches, legacyOk: false };
  try {
    // Legacy phones are free text ("(477) 123-45-67") - compared on their last 10 digits.
    const digits = "RIGHT(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(TT.Telefono,' ',''),'-',''),'(',''),')',''),'.',''), 10)";
    const legacy = (await legacyDb('Cryo.dbo.Prospecto as p')
      .leftJoin('Cryo.dbo.Vendedor as v', 'v.ID_Vendedor', 'p.ID_Vendedor')
      .leftJoin('Cryo.dbo.Lead as l', 'l.ID_Prospecto', 'p.ID_Prospecto')
      .leftJoin('Cryo.dbo.Etapa as e', 'e.ID_Etapa', 'l.ID_Etapa')
      .where('p.Activo', 1)
      .andWhere((qb) => {
        if (phones.length) {
          qb.orWhereExists(function () {
            this.select(legacyDb.raw('1'))
              .from('Cryo.dbo.ProspectoTelefono as TT')
              .whereRaw('TT.ID_Prospecto = p.ID_Prospecto')
              .whereRaw(`${digits} IN (${phones.map(() => '?').join(',')})`, phones);
          });
        }
        for (const n of names) {
          qb.orWhereRaw('p.MadreCompleto COLLATE Latin1_General_CI_AI = ?', [n]).orWhereRaw('p.PadreCompleto COLLATE Latin1_General_CI_AI = ?', [n]);
        }
      })
      .limit(10)
      .select('p.ID_Prospecto as id', 'p.MadreCompleto as nombre', 'v.Nombre as vendedor', 'e.Nombre as etapa')) as Array<{ id: number; nombre: string | null; vendedor: string | null; etapa: string | null }>;
    for (const r of legacy) {
      matches.push({
        source: 'anterior',
        ref: `Prospecto ${r.id}`,
        lead_id: null,
        nombre: r.nombre ?? '—',
        vendedor: r.vendedor,
        etapa: r.etapa ?? 'Activo',
        por: names.includes(normName(r.nombre)) ? 'nombre' : 'teléfono',
        activo: true,
      });
    }
    return { matches, legacyOk: true };
  } catch (error) {
    console.error('crm duplicates: legacy CRM unavailable', error);
    return { matches, legacyOk: false };
  }
}

// ---------------------------------------------------------------- list

export interface LeadFilters {
  q?: string;
  etapas?: Stage[];
  /** A vendedor id, or 'bandeja' for the Callcenter queue. */
  owner?: string;
  servicios?: string[];
  tipoCanalId?: number;
  /** FPP traffic light: rojo (this month), amarillo (next 3 months), verde (later), gris (passed), na (no FPP). */
  sem?: 'rojo' | 'amarillo' | 'verde' | 'gris' | 'na';
  fppFrom?: string;
  fppTo?: string;
  altaFrom?: string;
  altaTo?: string;
  scoreMin?: number;
  scoreMax?: number;
  /** sin: open leads without a pending task · con: with one · venc: with an overdue one · hoy: with one today. */
  tarea?: 'sin' | 'con' | 'venc' | 'hoy';
}

export const SORTS = ['fpp_asc', 'fpp_desc', 'alta_desc', 'alta_asc', 'score_desc', 'score_asc', 'nombre_asc', 'folio_desc'] as const;
export type LeadSort = (typeof SORTS)[number];

export interface LeadListRow {
  id: number;
  folio: string;
  etapa: Stage;
  calificado: boolean;
  score: number;
  owner_vendedor_id: string | null;
  owner_nombre: string | null;
  t1_nombre: string;
  t2_nombre: string | null;
  telefono_t1: string | null;
  telefono_t2: string | null;
  fecha_alta: string;
  fpp: string | null;
  servicio: string;
  tipo_canal: string | null;
  canal: string | null;
  created_by_name: string | null;
  /** Next pending task - null when it has none ("sin tarea" if the lead is open). */
  proxima_tarea: { fecha: string; hora: string; tipo: string; vencida: boolean } | null;
}

/** Who may see which leads - built from the caller's commercial scope. */
export interface LeadVisibility {
  /** null = every lead, including the Callcenter queue. */
  vendedorIds: string[] | null;
  /** The caller always sees leads they captured themselves (e.g. a bioespecialista médico). */
  email: string | null;
}

function addMonths(ymd: string, months: number, endOfMonth = false): string {
  const [y, m] = ymd.split('-').map(Number);
  const d = endOfMonth ? new Date(Date.UTC(y, m - 1 + months + 1, 0)) : new Date(Date.UTC(y, m - 1 + months, 1));
  return d.toISOString().slice(0, 10);
}

function scoreStages(min?: number, max?: number): Stage[] | null {
  if (min === undefined && max === undefined) return null;
  return STAGES.filter((s) => STAGE_SCORE[s] >= (min ?? 0) && STAGE_SCORE[s] <= (max ?? 100));
}

function applyFilters(db: Knex, qb: Knex.QueryBuilder, vis: LeadVisibility, f: LeadFilters): Knex.QueryBuilder {
  if (vis.vendedorIds !== null) {
    const ids = vis.vendedorIds;
    qb.where((w) => {
      if (ids.length) w.whereIn('L.owner_vendedor_id', ids);
      if (vis.email) w.orWhereRaw('LOWER(L.created_by_email) = ?', [vis.email.toLowerCase()]);
      if (!ids.length && !vis.email) w.whereRaw('1 = 0');
    });
  }
  if (f.etapas?.length) qb.whereIn('L.etapa', f.etapas);
  const byScore = scoreStages(f.scoreMin, f.scoreMax);
  if (byScore) qb.whereIn('L.etapa', byScore);
  if (f.owner === 'bandeja') qb.whereNull('L.owner_vendedor_id');
  else if (f.owner) qb.where('L.owner_vendedor_id', f.owner);
  if (f.servicios?.length) qb.whereIn('L.servicio', f.servicios);
  if (f.tarea) {
    const today = mexicoToday();
    const hhmm = mexicoNowTime();
    const pending = () => db('crm_tasks as X').whereRaw('X.lead_id = L.id').andWhere('X.estado', 'pendiente').select(db.raw('1'));
    if (f.tarea === 'sin') qb.whereIn('L.etapa', ACTIVE_STAGES).whereNotExists(pending());
    if (f.tarea === 'con') qb.whereExists(pending());
    if (f.tarea === 'hoy') qb.whereExists(pending().andWhere('X.fecha', today));
    if (f.tarea === 'venc') qb.whereExists(pending().andWhere((w) => w.where('X.fecha', '<', today).orWhere((w2) => w2.where('X.fecha', today).andWhere('X.hora', '<', hhmm))));
  }
  if (f.tipoCanalId) qb.where('L.tipo_canal_id', f.tipoCanalId);
  // FPP, or the fecha de registro for leads without pregnancy.
  const ref = db.raw('COALESCE(L.fpp, L.fecha_alta)');
  if (f.fppFrom) qb.where(ref, '>=', f.fppFrom);
  if (f.fppTo) qb.where(ref, '<=', f.fppTo);
  if (f.altaFrom) qb.where('L.fecha_alta', '>=', f.altaFrom);
  if (f.altaTo) qb.where('L.fecha_alta', '<=', f.altaTo);
  if (f.sem) {
    const today = mexicoToday();
    const monthEnd = addMonths(today, 0, true);
    const in3 = addMonths(today, 3, true);
    if (f.sem === 'na') qb.whereNull('L.fpp');
    if (f.sem === 'gris') qb.where('L.fpp', '<', today);
    if (f.sem === 'rojo') qb.where('L.fpp', '>=', today).andWhere('L.fpp', '<=', monthEnd);
    if (f.sem === 'amarillo') qb.where('L.fpp', '>', monthEnd).andWhere('L.fpp', '<=', in3);
    if (f.sem === 'verde') qb.where('L.fpp', '>', in3);
  }
  if (f.q?.trim()) {
    const q = f.q.trim();
    const n = normName(q);
    const d = q.replace(/\D/g, '');
    qb.where((w) => {
      w.where('L.folio', 'like', `%${q}%`).orWhere('L.t1_correo', 'like', `%${q}%`).orWhere('L.t2_correo', 'like', `%${q}%`);
      if (n) w.orWhere('L.t1_nombre_norm', 'like', `%${n}%`).orWhere('L.t2_nombre_norm', 'like', `%${n}%`);
      if (d.length >= 3) w.orWhereIn('L.id', db('crm_lead_phones').where('telefono', 'like', `%${d}%`).select('lead_id'));
    });
  }
  return qb;
}

const SCORE_SQL = `CASE L.etapa ${STAGES.map((s) => `WHEN '${s}' THEN ${STAGE_SCORE[s]}`).join(' ')} ELSE 0 END`;

function applySort(qb: Knex.QueryBuilder, sort: LeadSort): Knex.QueryBuilder {
  const ref = 'COALESCE(L.fpp, L.fecha_alta)';
  switch (sort) {
    case 'fpp_desc':
      return qb.orderByRaw(`${ref} DESC`).orderBy('L.id', 'desc');
    case 'alta_desc':
      return qb.orderBy('L.fecha_alta', 'desc').orderBy('L.id', 'desc');
    case 'alta_asc':
      return qb.orderBy('L.fecha_alta', 'asc').orderBy('L.id', 'asc');
    case 'score_desc':
      return qb.orderByRaw(`${SCORE_SQL} DESC`).orderByRaw(`${ref} ASC`).orderBy('L.id');
    case 'score_asc':
      return qb.orderByRaw(`${SCORE_SQL} ASC`).orderByRaw(`${ref} ASC`).orderBy('L.id');
    case 'nombre_asc':
      return qb.orderBy('L.t1_nombre_norm').orderBy('L.id');
    case 'folio_desc':
      return qb.orderBy('L.id', 'desc');
    default:
      return qb.orderByRaw(`${ref} ASC`).orderBy('L.id');
  }
}

function listSelect(db: Knex, qb: Knex.QueryBuilder): Knex.QueryBuilder {
  return qb
    .leftJoin('netsuite_employees as E', 'E.netsuite_id', 'L.owner_vendedor_id')
    .leftJoin('crm_catalog as TC', 'TC.id', 'L.tipo_canal_id')
    .leftJoin('crm_catalog as C', 'C.id', 'L.canal_id')
    .select(
      'L.id',
      'L.folio',
      'L.etapa',
      'L.calificado',
      'L.owner_vendedor_id',
      'E.entityid as owner_entityid',
      'L.t1_nombre',
      'L.t2_nombre',
      'L.servicio',
      'TC.nombre as tipo_canal',
      'C.nombre as canal',
      'L.created_by_name',
    )
    // The next pending task, as 'YYYY-MM-DD HH:MM|Tipo'.
    .select(
      db.raw(
        "(SELECT TOP 1 CONVERT(varchar(10), X.fecha, 23) + ' ' + X.hora + '|' + X.tipo FROM crm_tasks X WHERE X.lead_id = L.id AND X.estado = 'pendiente' ORDER BY X.fecha, X.hora) as proxima_tarea_raw",
      ),
    )
    .select(db.raw('CONVERT(varchar(10), L.fecha_alta, 23) as fecha_alta'))
    .select(db.raw('CONVERT(varchar(10), L.fpp, 23) as fpp'));
}

type RawListRow = Omit<LeadListRow, 'score' | 'owner_nombre' | 'telefono_t1' | 'telefono_t2' | 'calificado' | 'proxima_tarea'> & { owner_entityid: string | null; calificado: boolean | number; proxima_tarea_raw?: string | null };

function parseNextTask(raw: string | null | undefined): LeadListRow['proxima_tarea'] {
  if (!raw) return null;
  const [when, tipo] = raw.split('|');
  const [fecha, hora] = when.split(' ');
  const today = mexicoToday();
  return { fecha, hora, tipo, vencida: fecha < today || (fecha === today && hora < mexicoNowTime()) };
}

async function withPhones(db: Knex, rows: RawListRow[]): Promise<LeadListRow[]> {
  const ids = rows.map((r) => r.id);
  const phones = ids.length
    ? ((await db('crm_lead_phones').whereIn('lead_id', ids).orderBy('principal', 'desc').orderBy('id').select('lead_id', 'titular', 'telefono')) as Array<{ lead_id: number; titular: string; telefono: string }>)
    : [];
  return rows.map(({ owner_entityid, proxima_tarea_raw, ...r }) => ({
    ...r,
    calificado: Boolean(r.calificado),
    score: STAGE_SCORE[r.etapa] ?? 0,
    owner_nombre: owner_entityid ? personName(owner_entityid) : null,
    telefono_t1: phones.find((p) => p.lead_id === r.id && p.titular === 't1')?.telefono ?? null,
    telefono_t2: phones.find((p) => p.lead_id === r.id && p.titular === 't2')?.telefono ?? null,
    proxima_tarea: parseNextTask(proxima_tarea_raw),
  }));
}

export async function listLeads(
  db: Knex,
  vis: LeadVisibility,
  filters: LeadFilters,
  sort: LeadSort,
  page: number,
  pageSize: number,
): Promise<{ rows: LeadListRow[]; total: number; byStage: Record<string, number> }> {
  const base = () => applyFilters(db, db('crm_leads as L'), vis, filters);
  const [countRow, rows, stageRows] = await Promise.all([
    base().count({ n: '*' }).first() as Promise<{ n: number | string } | undefined>,
    applySort(listSelect(db, base()), sort)
      .offset((page - 1) * pageSize)
      .limit(pageSize) as Promise<RawListRow[]>,
    // Per-stage counts ignore the stage filter, so the stage chips show what each would bring.
    applyFilters(db, db('crm_leads as L'), vis, { ...filters, etapas: undefined }).groupBy('L.etapa').select('L.etapa').count({ n: '*' }) as Promise<Array<{ etapa: string; n: number | string }>>,
  ]);
  return {
    rows: await withPhones(db, rows),
    total: Number(countRow?.n ?? 0),
    byStage: Object.fromEntries(stageRows.map((r) => [r.etapa, Number(r.n)])),
  };
}

/** Every matching row (export) - capped, the Excel is for working lists, not a data dump. */
export async function listLeadsForExport(db: Knex, vis: LeadVisibility, filters: LeadFilters, sort: LeadSort): Promise<LeadListRow[]> {
  const rows = (await applySort(listSelect(db, applyFilters(db, db('crm_leads as L'), vis, filters)), sort).limit(20000)) as RawListRow[];
  const out: LeadListRow[] = [];
  for (let i = 0; i < rows.length; i += 1000) out.push(...(await withPhones(db, rows.slice(i, i + 1000))));
  return out;
}

// ---------------------------------------------------------------- one lead

export interface LeadDetail extends LeadListRow {
  t1_correo: string | null;
  t1_ciudad: string | null;
  t2_correo: string | null;
  t2_ciudad: string | null;
  tipo_canal_id: number;
  canal_id: number;
  medico_netsuite_id: string | null;
  medico_nombre: string | null;
  asistente: string | null;
  referido: string | null;
  notas: string | null;
  motivo_id: number | null;
  motivo: string | null;
  motivo_comentario: string | null;
  created_by_email: string | null;
  contrato: string | null;
  fecha_venta: string | null;
  phones: Array<LeadPhone & { id: number }>;
  history: Array<{ etapa_from: string | null; etapa_to: string; by_email: string | null; created_at: string }>;
}

export async function getLead(db: Knex, id: number): Promise<LeadDetail | undefined> {
  const row = (await listSelect(db, db('crm_leads as L').where('L.id', id))
    .leftJoin('crm_catalog as M', 'M.id', 'L.motivo_id')
    .select(
      'L.t1_correo',
      'L.t1_ciudad',
      'L.t2_correo',
      'L.t2_ciudad',
      'L.tipo_canal_id',
      'L.canal_id',
      'L.medico_netsuite_id',
      'L.medico_nombre',
      'L.asistente',
      'L.referido',
      'L.notas',
      'L.motivo_id',
      'M.nombre as motivo',
      'L.motivo_comentario',
      'L.created_by_email',
      'L.contrato',
    )
    .select(db.raw('CONVERT(varchar(10), L.fecha_venta, 23) as fecha_venta'))
    .first()) as (RawListRow & Omit<LeadDetail, keyof LeadListRow | 'phones' | 'history'>) | undefined;
  if (!row) return undefined;
  const [base] = await withPhones(db, [row]);
  const [phones, history] = await Promise.all([
    db('crm_lead_phones').where('lead_id', id).orderBy('titular').orderBy('principal', 'desc').orderBy('id').select('id', 'titular', 'tipo', 'telefono', 'principal') as Promise<
      Array<{ id: number; titular: 't1' | 't2'; tipo: string; telefono: string; principal: boolean | number }>
    >,
    db('crm_lead_stage_history')
      .where('lead_id', id)
      .orderBy('id', 'desc')
      .select('etapa_from', 'etapa_to', 'by_email')
      .select(db.raw('CONVERT(varchar(19), created_at, 120) as created_at')) as Promise<LeadDetail['history']>,
  ]);
  const { owner_entityid: _o, proxima_tarea_raw: _p, ...rest } = row;
  return { ...rest, ...base, phones: phones.map((p) => ({ ...p, principal: Boolean(p.principal) })), history };
}

// ---------------------------------------------------------------- writes

export interface TitularInput {
  nombre: string;
  correo: string | null;
  ciudad: string | null;
}

export interface LeadInput {
  t1: TitularInput;
  t2: TitularInput | null;
  phones: LeadPhone[];
  fpp: string | null;
  servicio: string;
  medico_netsuite_id: string | null;
  medico_nombre: string | null;
  asistente: string | null;
  referido: string | null;
  notas: string | null;
}

export interface CreateLeadInput extends LeadInput {
  tipo_canal_id: number;
  canal_id: number;
  calificado: boolean;
  owner_vendedor_id: string | null;
  created_by_email: string | null;
  created_by_name: string | null;
  created_by_vendedor_id: string | null;
}

function titularColumns(prefix: 't1' | 't2', t: TitularInput | null) {
  return {
    [`${prefix}_nombre`]: t?.nombre ?? null,
    [`${prefix}_nombre_norm`]: t ? normName(t.nombre) : null,
    [`${prefix}_correo`]: t?.correo ?? null,
    [`${prefix}_ciudad`]: t?.ciudad ?? null,
  };
}

async function replacePhones(trx: Knex, leadId: number, phones: LeadPhone[]): Promise<void> {
  await trx('crm_lead_phones').where('lead_id', leadId).delete();
  if (phones.length) await trx('crm_lead_phones').insert(phones.map((p) => ({ lead_id: leadId, ...p })));
}

async function recordStage(trx: Knex, leadId: number, from: Stage | null, to: Stage, by: string | null): Promise<void> {
  await trx('crm_lead_stage_history').insert({ lead_id: leadId, etapa_from: from, etapa_to: to, by_email: by });
}

export async function createLead(db: Knex, input: CreateLeadInput): Promise<{ id: number; folio: string; etapa: Stage }> {
  const etapa: Stage = input.calificado ? 'contacto' : 'lead';
  const today = mexicoToday();
  return db.transaction(async (trx) => {
    const [inserted] = await trx('crm_leads')
      .insert({
        etapa,
        calificado: input.calificado,
        owner_vendedor_id: input.owner_vendedor_id,
        created_by_email: input.created_by_email,
        created_by_name: input.created_by_name,
        created_by_vendedor_id: input.created_by_vendedor_id,
        fecha_alta: today,
        fpp: NO_PREGNANCY.includes(input.servicio) ? null : input.fpp,
        servicio: input.servicio,
        tipo_canal_id: input.tipo_canal_id,
        canal_id: input.canal_id,
        medico_netsuite_id: input.medico_netsuite_id,
        medico_nombre: input.medico_nombre,
        asistente: input.asistente,
        referido: input.referido,
        notas: input.notas,
        ...titularColumns('t1', input.t1),
        ...titularColumns('t2', input.t2),
      })
      .returning('id');
    const id: number = typeof inserted === 'object' ? inserted.id : inserted;
    const folio = `L-${today.slice(0, 4)}-${String(id).padStart(6, '0')}`;
    await trx('crm_leads').where('id', id).update({ folio });
    await replacePhones(trx, id, input.phones);
    await recordStage(trx, id, null, etapa, input.created_by_email);
    return { id, folio, etapa };
  });
}

/** Edits the lead's data. The canal and tipo de canal are fixed at capture and never change here. */
export async function updateLead(db: Knex, id: number, input: LeadInput): Promise<void> {
  await db.transaction(async (trx) => {
    await trx('crm_leads')
      .where('id', id)
      .update({
        fpp: NO_PREGNANCY.includes(input.servicio) ? null : input.fpp,
        servicio: input.servicio,
        medico_netsuite_id: input.medico_netsuite_id,
        medico_nombre: input.medico_nombre,
        asistente: input.asistente,
        referido: input.referido,
        notas: input.notas,
        ...titularColumns('t1', input.t1),
        ...titularColumns('t2', input.t2),
        updated_at: new Date(),
      });
    await replacePhones(trx, id, input.phones);
  });
}

export async function setStage(db: Knex, id: number, from: Stage, to: Stage, by: string | null, extra: Record<string, unknown> = {}): Promise<void> {
  await db.transaction(async (trx) => {
    await trx('crm_leads').where('id', id).update({ etapa: to, ...extra, updated_at: new Date() });
    await recordStage(trx, id, from, to, by);
  });
}

export async function assignLeads(db: Knex, ids: number[], owner: string | null): Promise<void> {
  for (let i = 0; i < ids.length; i += 1000) {
    await db('crm_leads').whereIn('id', ids.slice(i, i + 1000)).update({ owner_vendedor_id: owner, updated_at: new Date() });
  }
}

export async function getLeadOwners(db: Knex, ids: number[]): Promise<Array<{ id: number; folio: string; owner_vendedor_id: string | null; etapa: Stage }>> {
  const out: Array<{ id: number; folio: string; owner_vendedor_id: string | null; etapa: Stage }> = [];
  for (let i = 0; i < ids.length; i += 1000) out.push(...(await db('crm_leads').whereIn('id', ids.slice(i, i + 1000)).select('id', 'folio', 'owner_vendedor_id', 'etapa')));
  return out;
}

/** Leads captured in the month per owner - the new CRM's side of the plan's "prospectos" meta. */
export async function countLeadsByOwner(db: Knex, vendedorIds: string[], year: number, month: number): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  const from = `${year}-${String(month).padStart(2, '0')}-01`;
  const to = month === 12 ? `${year + 1}-01-01` : `${year}-${String(month + 1).padStart(2, '0')}-01`;
  for (let i = 0; i < vendedorIds.length; i += 1000) {
    const rows = (await db('crm_leads')
      .whereIn('owner_vendedor_id', vendedorIds.slice(i, i + 1000))
      .andWhere('fecha_alta', '>=', from)
      .andWhere('fecha_alta', '<', to)
      .groupBy('owner_vendedor_id')
      .select('owner_vendedor_id')
      .count({ n: '*' })) as Array<{ owner_vendedor_id: string; n: number | string }>;
    rows.forEach((r) => out.set(r.owner_vendedor_id, Number(r.n)));
  }
  return out;
}
