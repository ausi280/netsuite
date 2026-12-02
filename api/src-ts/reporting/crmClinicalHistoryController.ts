import type { NextFunction, Request, Response } from 'express';
import { Router } from 'express';
import knex from '../db/connection';
import { paramString } from './controller';
import { logAudit } from './crmAudit';
import { BLOOD_GROUPS, DEFAULT_DETALLE, FORM_VERSION, NOTAS_FORMATO, sectionsFor, validateAnswers } from './crmClinicalHistoryForm';
import { createLink, findUsableLink, getHistories, getLinkStatus, getSignature, markLinkUsed, saveHistory, type HistoryInput, type Titular } from './crmClinicalHistoryRepository';
import { fail, leadRights, me, requireScope } from './crmLeadsController';
import { getLead, type LeadDetail } from './crmLeadsRepository';
import { MAX_SIGNATURE_LENGTH } from './salesVisitsRepository';

/**
 * Historia clínica (M4) of a lead's titulares - captured by the asesor, or by the client through a
 * one-time link (no sign-in). The titular signs it once the lead is a client (venta).
 */

const isTitular = (v: string): v is Titular => v === 't1' || v === 't2';
const isDate = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));
const esCliente = (lead: { etapa: string }) => lead.etapa === 'venta';
const titularName = (lead: LeadDetail, t: Titular) => (t === 't1' ? lead.t1_nombre : lead.t2_nombre);

function formFor(titular: Titular) {
  return { version: FORM_VERSION, notas: NOTAS_FORMATO, detalle_default: DEFAULT_DETALLE, grupos_sanguineos: BLOOD_GROUPS, secciones: sectionsFor(titular) };
}

/** The history in the body, validated - or what's wrong. */
function parseHistory(body: Record<string, unknown>, titular: Titular, requireBirthDate: boolean): HistoryInput | string[] {
  const errors: string[] = [];
  const nombre = typeof body.nombre === 'string' ? body.nombre.trim().replace(/\s+/g, ' ').slice(0, 150) : '';
  if (nombre.split(' ').length < 2) errors.push('Nombre completo del titular.');
  const fn = typeof body.fecha_nacimiento === 'string' && body.fecha_nacimiento ? body.fecha_nacimiento : null;
  if (fn !== null && !isDate(fn)) errors.push('Fecha de nacimiento inválida.');
  if (fn === null && requireBirthDate) errors.push('La fecha de nacimiento es obligatoria para firmar.');
  const gs = typeof body.grupo_sanguineo === 'string' && body.grupo_sanguineo ? body.grupo_sanguineo : null;
  if (gs !== null && !(BLOOD_GROUPS as readonly string[]).includes(gs)) errors.push('Grupo sanguíneo inválido.');
  const answers = validateAnswers(titular, body.respuestas);
  if (Array.isArray(answers)) errors.push(...answers);
  if (errors.length || Array.isArray(answers)) return errors;
  const notas = typeof body.notas === 'string' ? body.notas.trim().slice(0, 2000) || null : null;
  return { nombre, fecha_nacimiento: fn, grupo_sanguineo: gs, respuestas: answers.answers, afirmativas: answers.afirmativas, notas };
}

function parseSignature(v: unknown): string | null | 'invalid' {
  if (v === undefined || v === null || v === '') return null;
  if (typeof v !== 'string' || !v.startsWith('data:image/png;base64,') || v.length > MAX_SIGNATURE_LENGTH) return 'invalid';
  return v;
}

async function loadLeadFor(req: Request, res: Response, needWork: boolean): Promise<LeadDetail | null> {
  const scope = await requireScope(req, res);
  if (!scope) return null;
  const id = Number(paramString(req.params.id));
  const lead = Number.isInteger(id) && id > 0 ? await getLead(knex, id) : undefined;
  const rights = lead ? leadRights(req, scope, lead) : null;
  if (!lead || !rights?.view) {
    fail(res, 404, 'Ese folio no existe o no es de tu cartera.');
    return null;
  }
  if (needWork && !rights.work) {
    fail(res, 403, 'Solo el asesor del folio o su gerencia capturan la historia clínica.');
    return null;
  }
  return lead;
}

// ---------------------------------------------------------------- signed-in (asesor)

/** GET /api/reports/crm/hc/form?titular=t1|t2 */
export function getHcFormRoute(req: Request, res: Response): void {
  res.status(200).json({ success: true, data: formFor(req.query.titular === 't2' ? 't2' : 't1') });
}

/** GET /api/reports/crm/leads/:id/hc — both titulares' histories, active links, whether it can be signed. */
export async function getLeadHcRoute(req: Request, res: Response): Promise<void> {
  const lead = await loadLeadFor(req, res, false);
  if (!lead) return;
  const [histories, links] = await Promise.all([getHistories(knex, lead.id), getLinkStatus(knex, lead.id)]);
  res.status(200).json({ success: true, data: { histories, links, es_cliente: esCliente(lead), titulares: { t1: lead.t1_nombre, t2: lead.t2_nombre } } });
}

/** PUT /api/reports/crm/leads/:id/hc/:titular — body { nombre, fecha_nacimiento, grupo_sanguineo, respuestas, notas, firma? }. */
export async function saveLeadHcRoute(req: Request, res: Response): Promise<void> {
  const lead = await loadLeadFor(req, res, true);
  if (!lead) return;
  const titular = paramString(req.params.titular);
  if (!isTitular(titular)) return fail(res, 400, 'Titular inválido.');
  if (titular === 't2' && !lead.t2_nombre) return fail(res, 400, 'Primero registra al titular 2 en el prospecto.');
  const body = (req.body ?? {}) as Record<string, unknown>;
  const firma = parseSignature(body.firma);
  if (firma === 'invalid') return fail(res, 400, 'Firma inválida.');
  if (firma && !esCliente(lead)) return fail(res, 400, 'La firma se habilita cuando el prospecto se convierte en cliente.');
  const input = parseHistory(body, titular, Boolean(firma));
  if (Array.isArray(input)) return fail(res, 400, input.join(' '));

  const r = await saveHistory(knex, lead.id, titular, input, { modo: 'asesor', by: me(req).email, firma: firma ? { img: firma, via: 'asesor' } : null });
  await logAudit(knex, req, {
    entity: 'lead',
    entityId: lead.id,
    action: `Historia clínica ${titular === 't1' ? 'titular 1' : 'titular 2'} ${r.created ? 'registrada' : 'actualizada'}`,
    detail: [`${input.afirmativas} afirmativa(s)`, firma ? 'firmada en presencia del asesor' : null, r.firmaRetirada ? 'cambió después de firmada: la firma se retiró' : null].filter(Boolean).join(' · '),
  });
  res.status(200).json({ success: true, data: r });
}

/** POST /api/reports/crm/leads/:id/hc/:titular/link — a one-time link for the client (previous ones stop working). */
export async function createHcLinkRoute(req: Request, res: Response): Promise<void> {
  const lead = await loadLeadFor(req, res, true);
  if (!lead) return;
  const titular = paramString(req.params.titular);
  if (!isTitular(titular)) return fail(res, 400, 'Titular inválido.');
  if (titular === 't2' && !lead.t2_nombre) return fail(res, 400, 'Primero registra al titular 2 en el prospecto.');
  const link = await createLink(knex, lead.id, titular, me(req).email);
  await logAudit(knex, req, { entity: 'lead', entityId: lead.id, action: `Link de historia clínica generado (${titular === 't1' ? 'titular 1' : 'titular 2'})`, detail: `vence ${link.expires_at.slice(0, 10)}` });
  res.status(201).json({ success: true, data: { path: `/hc/${link.token}`, expires_at: link.expires_at } });
}

/** GET /api/reports/crm/leads/:id/hc/:titular/firma — the titular's signature as PNG. */
export async function getHcSignatureRoute(req: Request, res: Response): Promise<void> {
  const lead = await loadLeadFor(req, res, false);
  if (!lead) return;
  const titular = paramString(req.params.titular);
  if (!isTitular(titular)) return fail(res, 400, 'Titular inválido.');
  const firma = await getSignature(knex, lead.id, titular);
  if (!firma) return fail(res, 404, 'Sin firma.');
  res.setHeader('Content-Type', 'image/png');
  res.setHeader('Cache-Control', 'private, no-store');
  res.status(200).send(Buffer.from(firma.replace(/^data:image\/png;base64,/, ''), 'base64'));
}

// ---------------------------------------------------------------- public (client's link, no sign-in)

/** Very small per-IP fixed-window limiter - the public link endpoints are the only unauthenticated
 * routes of the CRM, so they get a ceiling against token guessing. */
function rateLimit(max: number, windowMs: number) {
  const hits = new Map<string, { n: number; until: number }>();
  return (req: Request, res: Response, next: NextFunction) => {
    // Last hop of X-Forwarded-For is the one our own front end (Azure) added - the first can be forged.
    const ip = String(req.headers['x-forwarded-for'] ?? req.socket.remoteAddress ?? '').split(',').pop()?.trim() ?? '';
    const now = Date.now();
    const h = hits.get(ip);
    if (!h || h.until < now) hits.set(ip, { n: 1, until: now + windowMs });
    else if (++h.n > max) {
      res.status(429).json({ success: false, message: 'Demasiados intentos. Intenta más tarde.' });
      return;
    }
    if (hits.size > 10000) for (const [k, v] of hits) if (v.until < now) hits.delete(k);
    next();
  };
}

const NOT_VALID = 'Este link ya no es válido: ya se usó, venció o se generó uno nuevo. Pide a tu asesor un link nuevo.';

/** GET /api/public/hc/:token — the form for the link's titular, with what was already captured. */
async function publicGet(req: Request, res: Response): Promise<void> {
  const link = await findUsableLink(knex, paramString(req.params.token));
  if (!link) return fail(res, 404, NOT_VALID);
  const lead = await getLead(knex, link.lead_id);
  if (!lead) return fail(res, 404, NOT_VALID);
  const prev = (await getHistories(knex, lead.id))[link.titular];
  res.setHeader('Cache-Control', 'no-store');
  res.status(200).json({
    success: true,
    data: {
      form: formFor(link.titular),
      titular: link.titular,
      nombre: prev?.nombre ?? titularName(lead, link.titular),
      firma_requerida: esCliente(lead),
      previo: prev ? { fecha_nacimiento: prev.fecha_nacimiento, grupo_sanguineo: prev.grupo_sanguineo, respuestas: prev.respuestas, notas: prev.notas } : null,
    },
  });
}

/** POST /api/public/hc/:token — the client submits (and signs, if already a client). Spends the link. */
async function publicPost(req: Request, res: Response): Promise<void> {
  const link = await findUsableLink(knex, paramString(req.params.token));
  if (!link) return fail(res, 404, NOT_VALID);
  const lead = await getLead(knex, link.lead_id);
  if (!lead) return fail(res, 404, NOT_VALID);
  const body = (req.body ?? {}) as Record<string, unknown>;
  const firma = parseSignature(body.firma);
  if (firma === 'invalid') return fail(res, 400, 'Firma inválida.');
  if (esCliente(lead) && !firma) return fail(res, 400, 'Firma la historia clínica para enviarla.');
  const input = parseHistory(body, link.titular, esCliente(lead));
  if (Array.isArray(input)) return fail(res, 400, input.join(' '));

  await saveHistory(knex, lead.id, link.titular, input, { modo: 'link', by: null, firma: firma && esCliente(lead) ? { img: firma, via: 'link' } : null });
  await markLinkUsed(knex, link.link_id);
  await logAudit(knex, req, {
    entity: 'lead',
    entityId: lead.id,
    action: `Historia clínica ${link.titular === 't1' ? 'titular 1' : 'titular 2'} contestada por el cliente (link)`,
    detail: `${input.afirmativas} afirmativa(s)${firma && esCliente(lead) ? ' · firmada' : ''}`,
  });
  res.status(200).json({ success: true });
}

/** Mounted by server.js at /api/public - outside the Entra sign-in of /api/reports. */
export function buildPublicRouter(): Router {
  const router = Router();
  router.use(rateLimit(60, 10 * 60 * 1000));
  const wrap = (fn: (req: Request, res: Response) => Promise<void>) => (req: Request, res: Response, next: NextFunction) => fn(req, res).catch(next);
  router.get('/hc/:token', wrap(publicGet));
  router.post('/hc/:token', wrap(publicPost));
  router.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    console.error('[public]', err);
    res.status(500).json({ success: false, message: 'Ocurrió un error. Intenta de nuevo.' });
  });
  return router;
}
