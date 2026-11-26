import type { Request, Response } from 'express';
import knex from '../db/connection';
import { getLegacyDb } from '../db/legacyDbConnection';
import { paramString } from './controller';
import { canView, isManager, resolveCommercialScope, scopeVendedorIds, type CommercialScope } from './commercialScope';
import { listAudit, logAudit } from './crmAudit';
import { csvRow } from './csvExport';
import {
  ACTIVE_STAGES,
  CANCELLED_STAGES,
  FUNNEL,
  NO_PREGNANCY,
  PHONE_TYPES,
  SERVICIOS,
  SORTS,
  STAGES,
  STAGE_LABEL,
  STAGE_SCORE,
  assignLeads,
  createLead,
  findDuplicates,
  getCatalogs,
  getLead,
  getLeadOwners,
  listLeads,
  listLeadsForExport,
  setStage,
  updateLead,
  type LeadDetail,
  type LeadFilters,
  type LeadInput,
  type LeadPhone,
  type LeadSort,
  type LeadVisibility,
  type Stage,
  type TitularInput,
} from './crmLeadsRepository';
import { TASK_TYPES, cancelPendingTasks, createTask, listLeadTasks, movePendingTasks } from './crmTasksRepository';
import { getVendedorSubsidiarias, listPlanVendedores, listVendedoresByIds, searchMedicos, type PlanVendedor } from './salesWorkPlanRepository';

/**
 * CRM leads (M2) - see crmLeadsRepository.ts. Access follows commercialScope.ts:
 *  - a vendedor sees and works their own leads (and any lead they captured);
 *  - a gerente also their team's, and reassigns within the team;
 *  - Callcenter ('crm_all') and Dirección see every lead and the Callcenter queue, and assign /
 *    withdraw leads to and from anyone.
 * Every change goes to the CRM bitácora (entity 'lead').
 */

export function fail(res: Response, status: number, message: string): void {
  res.status(status).json({ success: false, message });
}

const text = (v: unknown, max = 255): string | null => {
  if (typeof v !== 'string') return null;
  const t = v.trim().replace(/\s+/g, ' ').slice(0, max);
  return t || null;
};
const isDate = (v: string | null): v is string => Boolean(v && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)));
const isEmail = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);
export const me = (req: Request) => ({ email: req.auditUser?.username ?? null, name: req.auditUser?.name ?? null });

export async function requireScope(req: Request, res: Response): Promise<CommercialScope | null> {
  const scope = await resolveCommercialScope(knex, req);
  if (!scope) fail(res, 403, 'No tienes acceso al CRM.');
  return scope;
}

export function visibility(req: Request, scope: CommercialScope): LeadVisibility {
  return { vendedorIds: scopeVendedorIds(scope), email: req.auditUser?.username ?? null };
}

/** View / work / reassign rights on one lead. */
export function leadRights(req: Request, scope: CommercialScope, lead: { owner_vendedor_id: string | null; created_by_email: string | null }) {
  const mine = Boolean(lead.created_by_email && req.auditUser?.username && lead.created_by_email.toLowerCase() === req.auditUser.username.toLowerCase());
  const owner = lead.owner_vendedor_id;
  const inScope = scope.kind === 'all' || (owner !== null && canView(scope, owner));
  return {
    view: inScope || mine,
    /** Move stages, edit data, cancel, reactivate. */
    work: inScope,
    /** Hand it to someone else (a vendedor working their own leads can't). */
    assign: inScope && isManager(scope),
  };
}

async function loadLead(req: Request, res: Response): Promise<{ scope: CommercialScope; lead: LeadDetail; rights: ReturnType<typeof leadRights> } | null> {
  const scope = await requireScope(req, res);
  if (!scope) return null;
  const id = Number(paramString(req.params.id));
  if (!Number.isInteger(id) || id <= 0) {
    fail(res, 400, 'Folio inválido.');
    return null;
  }
  const lead = await getLead(knex, id);
  const rights = lead ? leadRights(req, scope, lead) : null;
  if (!lead || !rights?.view) {
    fail(res, 404, 'Ese folio no existe o no es de tu cartera.');
    return null;
  }
  return { scope, lead, rights };
}

async function assignableVendedores(scope: CommercialScope): Promise<PlanVendedor[]> {
  const ids = scopeVendedorIds(scope);
  return ids === null ? listPlanVendedores(knex) : listVendedoresByIds(knex, ids);
}

// ---------------------------------------------------------------- validation

/** { tipo, fecha, hora, nota } of a task - the clean values, or what's wrong. */
export function parseTaskInput(raw: unknown): { tipo: string; fecha: string; hora: string; nota: string | null } | string {
  const o = (raw ?? {}) as Record<string, unknown>;
  const tipo = typeof o.tipo === 'string' && (TASK_TYPES as readonly string[]).includes(o.tipo) ? o.tipo : null;
  const fecha = text(o.fecha, 10);
  const hora = text(o.hora, 5);
  if (!tipo) return 'elige el tipo de tarea.';
  if (!isDate(fecha)) return 'fecha inválida.';
  if (!hora || !/^([01]\d|2[0-3]):[0-5]\d$/.test(hora)) return 'hora inválida (HH:MM).';
  return { tipo, fecha, hora, nota: text(o.nota, 2000) };
}

function parseTitular(raw: unknown): TitularInput | null {
  const o = (raw ?? {}) as Record<string, unknown>;
  const nombre = text(o.nombre, 150);
  const correo = text(o.correo, 150);
  const ciudad = text(o.ciudad, 100);
  if (!nombre && !correo && !ciudad) return null;
  return { nombre: nombre ?? '', correo: correo ? correo.toLowerCase() : null, ciudad };
}

function parsePhones(raw: unknown): LeadPhone[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((p) => (p ?? {}) as Record<string, unknown>)
    .map((p) => ({
      titular: p.titular === 't2' ? ('t2' as const) : ('t1' as const),
      tipo: (PHONE_TYPES as readonly string[]).includes(String(p.tipo)) ? String(p.tipo) : 'Celular',
      telefono: String(p.telefono ?? '').replace(/\D/g, ''),
      principal: p.principal === true,
    }))
    .filter((p) => p.telefono !== '');
}

/** Validates the lead's data (shared by create and edit) - returns the clean input or the errors. */
function parseLeadInput(body: Record<string, unknown>): LeadInput | string[] {
  const errors: string[] = [];
  const t1 = parseTitular(body.t1);
  const t2Raw = parseTitular(body.t2);
  let phones = parsePhones(body.phones);
  const servicio = typeof body.servicio === 'string' && (SERVICIOS as readonly string[]).includes(body.servicio) ? body.servicio : null;
  const fpp = text(body.fpp, 10);

  if (!t1?.nombre || t1.nombre.split(' ').length < 2) errors.push('Titular 1: nombre completo (nombre y apellido).');
  if (!t1?.ciudad) errors.push('Titular 1: ciudad.');
  if (t1?.correo && !isEmail(t1.correo)) errors.push('Titular 1: correo inválido.');
  if (!servicio) errors.push('Servicio de interés.');
  if (servicio && !NO_PREGNANCY.includes(servicio) && !isDate(fpp)) errors.push('Fecha probable de parto (FPP).');

  const bad = phones.find((p) => !/^\d{10}$/.test(p.telefono));
  if (bad) errors.push(`El teléfono ${bad.telefono} debe tener exactamente 10 dígitos.`);
  if (new Set(phones.map((p) => p.telefono)).size !== phones.length) errors.push('Hay teléfonos repetidos.');
  const t1Phones = phones.filter((p) => p.titular === 't1');
  const t2Phones = phones.filter((p) => p.titular === 't2');
  if (t1Phones.length === 0) errors.push('Titular 1: al menos un teléfono.');

  // Titular 2 is optional - but anything captured for it makes its name and a phone required.
  const t2Any = Boolean(t2Raw) || t2Phones.length > 0;
  if (t2Any) {
    if (!t2Raw?.nombre || t2Raw.nombre.split(' ').length < 2) errors.push('Titular 2: si capturas algún dato, el nombre completo es obligatorio.');
    if (t2Phones.length === 0) errors.push('Titular 2: si capturas algún dato, el teléfono es obligatorio.');
    if (t2Raw?.correo && !isEmail(t2Raw.correo)) errors.push('Titular 2: correo inválido.');
  }
  // Exactly one principal phone per titular (the first, unless one was marked).
  phones = phones.map((p) => ({ ...p, principal: false }));
  for (const t of ['t1', 't2'] as const) {
    const list = phones.filter((p) => p.titular === t);
    const chosen = parsePhones(body.phones).find((p) => p.titular === t && p.principal)?.telefono ?? list[0]?.telefono;
    phones.forEach((p) => {
      if (p.titular === t && p.telefono === chosen) p.principal = true;
    });
  }

  if (errors.length) return errors;
  return {
    t1: t1 as TitularInput,
    t2: t2Any ? (t2Raw as TitularInput) : null,
    phones,
    fpp: servicio && NO_PREGNANCY.includes(servicio) ? null : fpp,
    servicio: servicio as string,
    medico_netsuite_id: text(body.medico_netsuite_id, 50),
    medico_nombre: text(body.medico_nombre, 150),
    asistente: text(body.asistente, 150),
    referido: text(body.referido, 200),
    notas: text(body.notas, 2000),
  };
}

/** Canal rules (by the legacy catalog's names): a médico canal needs the médico; an asistentes
 * canal the médico and the asistente; a client recommendation the client who refers. */
function canalRequirements(canal: string, tipo: string, input: LeadInput): string[] {
  const errors: string[] = [];
  if (/asistente/i.test(canal)) {
    if (!input.medico_nombre) errors.push('Canal de asistentes: el médico es obligatorio.');
    if (!input.asistente) errors.push('Canal de asistentes: el nombre de la asistente es obligatorio.');
  } else if (/m[eé]dic/i.test(canal) && !/condonar/i.test(canal)) {
    if (!input.medico_nombre) errors.push('Canal médico: el médico es obligatorio.');
  }
  if (/recomienda/i.test(tipo) && /cliente/i.test(canal) && !input.referido) errors.push('Recomendación de cliente: indica quién lo refiere (contrato o nombre).');
  return errors;
}

async function blockingDuplicates(input: LeadInput, exceptLeadId: number | null) {
  const names = [input.t1.nombre, input.t2?.nombre].filter((n): n is string => Boolean(n));
  const { matches, legacyOk } = await findDuplicates(knex, getLegacyDb(), { phones: input.phones.map((p) => p.telefono), names, exceptLeadId });
  return { blocking: matches.filter((m) => m.activo), warnings: matches.filter((m) => !m.activo), legacyOk };
}

const dupText = (m: { ref: string; nombre: string; vendedor: string | null; etapa: string; por: string; source: string }) =>
  `${m.source === 'anterior' ? 'CRM anterior' : 'CRM'} ${m.ref} (${m.nombre}${m.vendedor ? ` · ${m.vendedor}` : ''} · ${m.etapa}) por ${m.por}`;

// ---------------------------------------------------------------- routes

/** GET /api/reports/crm/meta — catalogs, stages, servicios and who the caller can assign to. */
export async function getCrmMetaRoute(req: Request, res: Response): Promise<void> {
  const scope = await requireScope(req, res);
  if (!scope) return;
  const [catalogs, vendedores] = await Promise.all([getCatalogs(knex), assignableVendedores(scope)]);
  res.status(200).json({
    success: true,
    data: {
      ...catalogs,
      servicios: SERVICIOS,
      sin_embarazo: NO_PREGNANCY,
      tipos_telefono: PHONE_TYPES,
      etapas: STAGES.map((k) => ({ key: k, label: STAGE_LABEL[k], score: STAGE_SCORE[k] })),
      vendedores,
      self_vendedor_id: scope.selfVendedorId,
      scope: scope.kind,
      /** Callcenter / Dirección: sees and uses the Callcenter queue. */
      can_bandeja: scope.kind === 'all',
      can_assign: isManager(scope),
    },
  });
}

function parseFilters(q: Record<string, unknown>): { filters: LeadFilters; sort: LeadSort; page: number; pageSize: number } {
  const list = (v: unknown) => (typeof v === 'string' && v ? v.split(',') : []);
  const num = (v: unknown) => (v === undefined || v === '' ? undefined : Number.isFinite(Number(v)) ? Number(v) : undefined);
  const date = (v: unknown) => (typeof v === 'string' && isDate(v) ? v : undefined);
  const etapas = list(q.etapas).filter((e): e is Stage => (STAGES as readonly string[]).includes(e));
  const sem = typeof q.sem === 'string' && ['rojo', 'amarillo', 'verde', 'gris', 'na'].includes(q.sem) ? (q.sem as LeadFilters['sem']) : undefined;
  const sort = typeof q.sort === 'string' && (SORTS as readonly string[]).includes(q.sort) ? (q.sort as LeadSort) : 'fpp_asc';
  return {
    filters: {
      q: typeof q.q === 'string' ? q.q.slice(0, 100) : undefined,
      etapas: q.etapas === undefined ? ACTIVE_STAGES : etapas,
      owner: typeof q.owner === 'string' && q.owner ? q.owner : undefined,
      servicios: list(q.servicios).filter((s) => (SERVICIOS as readonly string[]).includes(s)),
      tipoCanalId: num(q.tipo_canal),
      sem,
      fppFrom: date(q.fpp_from),
      fppTo: date(q.fpp_to),
      altaFrom: date(q.alta_from),
      altaTo: date(q.alta_to),
      scoreMin: num(q.score_min),
      scoreMax: num(q.score_max),
      tarea: typeof q.tarea === 'string' && ['sin', 'con', 'venc', 'hoy'].includes(q.tarea) ? (q.tarea as LeadFilters['tarea']) : undefined,
    },
    sort,
    page: Math.max(1, Math.floor(Number(q.page) || 1)),
    pageSize: Math.min(200, Math.max(10, Math.floor(Number(q.page_size) || 50))),
  };
}

/** GET /api/reports/crm/leads?q&etapas&owner&servicios&tipo_canal&sem&fpp_from&fpp_to&alta_from&alta_to&score_min&score_max&sort&page */
export async function listLeadsRoute(req: Request, res: Response): Promise<void> {
  const scope = await requireScope(req, res);
  if (!scope) return;
  const { filters, sort, page, pageSize } = parseFilters(req.query as Record<string, unknown>);
  const data = await listLeads(knex, visibility(req, scope), filters, sort, page, pageSize);
  res.status(200).json({ success: true, data: data.rows, total: data.total, byStage: data.byStage, page, pageSize });
}

/** GET /api/reports/crm/leads/export — same filters, as CSV (Excel). */
export async function exportLeadsRoute(req: Request, res: Response): Promise<void> {
  const scope = await requireScope(req, res);
  if (!scope) return;
  const { filters, sort } = parseFilters(req.query as Record<string, unknown>);
  const rows = await listLeadsForExport(knex, visibility(req, scope), filters, sort);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="crm-leads.csv"');
  res.write('﻿');
  res.write(csvRow(['Folio', 'Etapa', 'Score', 'Calificado', 'Titular 1', 'Teléfono 1', 'Titular 2', 'Teléfono 2', 'Fecha alta', 'FPP', 'Servicio', 'Tipo de canal', 'Canal', 'Asesor', 'Capturó', 'Próxima tarea']));
  for (const r of rows) {
    res.write(
      csvRow([
        r.folio,
        STAGE_LABEL[r.etapa],
        String(r.score),
        r.calificado ? 'Sí' : 'No',
        r.t1_nombre,
        r.telefono_t1 ?? '',
        r.t2_nombre ?? '',
        r.telefono_t2 ?? '',
        r.fecha_alta,
        r.fpp ?? (NO_PREGNANCY.includes(r.servicio) ? 'No aplica' : ''),
        r.servicio,
        r.tipo_canal ?? '',
        r.canal ?? '',
        r.owner_nombre ?? 'Bandeja Callcenter',
        r.created_by_name ?? '',
        r.proxima_tarea ? `${r.proxima_tarea.tipo} ${r.proxima_tarea.fecha} ${r.proxima_tarea.hora}${r.proxima_tarea.vencida ? ' (vencida)' : ''}` : ACTIVE_STAGES.includes(r.etapa) ? 'Sin tarea' : '',
      ]),
    );
  }
  res.end();
}

/** POST /api/reports/crm/leads/duplicates — body { phones: string[], names: string[], except? }: live check while capturing. */
export async function checkDuplicatesRoute(req: Request, res: Response): Promise<void> {
  const scope = await requireScope(req, res);
  if (!scope) return;
  const body = (req.body ?? {}) as Record<string, unknown>;
  const arr = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(0, 20) : []);
  const except = Number(body.except) || null;
  const result = await findDuplicates(knex, getLegacyDb(), { phones: arr(body.phones).map((p) => p.replace(/\D/g, '')), names: arr(body.names), exceptLeadId: except });
  res.status(200).json({ success: true, data: result.matches, legacyOk: result.legacyOk });
}

/** POST /api/reports/crm/leads — alta de lead. Body: LeadInput + tipo_canal_id, canal_id, owner, calificado, criterios: [bool, bool]. */
export async function createLeadRoute(req: Request, res: Response): Promise<void> {
  const scope = await requireScope(req, res);
  if (!scope) return;
  const body = (req.body ?? {}) as Record<string, unknown>;
  const parsed = parseLeadInput(body);
  const errors = Array.isArray(parsed) ? [...parsed] : [];

  const catalogs = await getCatalogs(knex);
  const tipo = catalogs.tipos_canal.find((t) => t.id === Number(body.tipo_canal_id));
  const canal = catalogs.canales.find((c) => c.id === Number(body.canal_id));
  if (!tipo) errors.push('Tipo de canal.');
  if (!canal || (tipo && canal.parent_id !== tipo.id)) errors.push('Canal (del tipo de canal elegido).');
  if (!Array.isArray(parsed) && tipo && canal) errors.push(...canalRequirements(canal.nombre, tipo.nombre, parsed));

  // Owner: a vendedor always captures for themselves; a gerente for themselves or their team;
  // Callcenter / Dirección for anyone, or into the Callcenter queue.
  let owner: string | null;
  const requested = typeof body.owner === 'string' ? body.owner.trim() : '';
  if (scope.kind === 'self') owner = scope.selfVendedorId;
  else if (requested === 'bandeja' || (!requested && scope.kind === 'all' && !scope.selfVendedorId)) owner = null;
  else owner = requested || scope.selfVendedorId;
  if (owner === null && scope.kind !== 'all') errors.push('Asesor asignado.');
  if (owner !== null && !canView(scope, owner)) errors.push('Ese asesor no es de tu equipo.');

  const calificado = body.calificado === true;
  const criterios = Array.isArray(body.criterios) ? body.criterios : [];
  if (calificado && !(criterios[0] === true && criterios[1] === true)) {
    const servicio = Array.isArray(parsed) ? '' : parsed.servicio;
    errors.push(
      NO_PREGNANCY.includes(servicio)
        ? 'Para marcarlo calificado: solicitó información + interesado en la inversión.'
        : 'Para marcarlo calificado: embarazo confirmado + solicita información.',
    );
  }
  // Optional first-contact task (the form proposes one by default).
  const primeraTarea = body.primera_tarea ? parseTaskInput(body.primera_tarea) : null;
  if (typeof primeraTarea === 'string') errors.push(`Tarea de primer contacto: ${primeraTarea}`);
  if (errors.length || Array.isArray(parsed) || typeof primeraTarea === 'string') return fail(res, 400, errors.join(' '));

  const dups = await blockingDuplicates(parsed, null);
  if (dups.blocking.length) return fail(res, 409, `Duplicado: ya existe en ${dups.blocking.map(dupText).join('; ')}. No se puede grabar.`);

  const who = me(req);
  const created = await createLead(knex, {
    ...parsed,
    tipo_canal_id: (tipo as { id: number }).id,
    canal_id: (canal as { id: number }).id,
    calificado,
    owner_vendedor_id: owner,
    created_by_email: who.email,
    created_by_name: who.name,
    created_by_vendedor_id: scope.selfVendedorId,
  });
  const ownerName = owner ? (await listVendedoresByIds(knex, [owner]))[0]?.nombre ?? owner : 'Bandeja Callcenter';
  await logAudit(knex, req, {
    entity: 'lead',
    entityId: created.id,
    action: 'Alta de lead',
    detail: [
      calificado ? 'marcado CALIFICADO → Contacto' : 'por calificar',
      `asignado a ${ownerName}`,
      `${tipo?.nombre} · ${canal?.nombre}`,
      dups.legacyOk ? null : 'sin verificar duplicados en el CRM anterior (no disponible)',
      dups.warnings.length ? `coincide con folios cerrados: ${dups.warnings.map((w) => w.ref).join(', ')}` : null,
    ]
      .filter(Boolean)
      .join(' · '),
  });
  if (primeraTarea) {
    await createTask(knex, { leadId: created.id, owner, ...primeraTarea, by: who });
    await logAudit(knex, req, { entity: 'lead', entityId: created.id, action: 'Tarea de primer contacto agendada', detail: `${primeraTarea.tipo} · ${primeraTarea.fecha} ${primeraTarea.hora}` });
  }
  res.status(201).json({ success: true, data: { ...created, warnings: dups.warnings, legacyOk: dups.legacyOk } });
}

/** GET /api/reports/crm/leads/:id — the lead with phones, stage history and bitácora. */
export async function getLeadRoute(req: Request, res: Response): Promise<void> {
  const loaded = await loadLead(req, res);
  if (!loaded) return;
  const [log, tasks] = await Promise.all([listAudit(knex, [{ entity: 'lead', entityId: loaded.lead.id }], 200), listLeadTasks(knex, loaded.lead.id)]);
  res.status(200).json({ success: true, data: { ...loaded.lead, log, tasks }, rights: loaded.rights, canBandeja: loaded.scope.kind === 'all' });
}

/** PUT /api/reports/crm/leads/:id — edit the lead's data (canal stays fixed). */
export async function updateLeadRoute(req: Request, res: Response): Promise<void> {
  const loaded = await loadLead(req, res);
  if (!loaded) return;
  if (!loaded.rights.work) return fail(res, 403, 'Solo el asesor del folio o su gerencia lo pueden editar.');
  const { lead } = loaded;
  const parsed = parseLeadInput((req.body ?? {}) as Record<string, unknown>);
  if (Array.isArray(parsed)) return fail(res, 400, parsed.join(' '));
  const reqErrors = canalRequirements(lead.canal ?? '', lead.tipo_canal ?? '', parsed);
  if (reqErrors.length) return fail(res, 400, reqErrors.join(' '));
  const dups = await blockingDuplicates(parsed, lead.id);
  if (dups.blocking.length) return fail(res, 409, `Duplicado: ${dups.blocking.map(dupText).join('; ')}.`);

  await updateLead(knex, lead.id, parsed);
  // What changed, for the bitácora.
  const changes: string[] = [];
  const cmp = (label: string, a: unknown, b: unknown) => {
    if ((a ?? '') !== (b ?? '')) changes.push(`${label}: ${a || '—'} → ${b || '—'}`);
  };
  cmp('FPP', lead.fpp, parsed.fpp);
  cmp('Servicio', lead.servicio, parsed.servicio);
  cmp('Titular 1', lead.t1_nombre, parsed.t1.nombre);
  cmp('Correo 1', lead.t1_correo, parsed.t1.correo);
  cmp('Ciudad 1', lead.t1_ciudad, parsed.t1.ciudad);
  cmp('Titular 2', lead.t2_nombre, parsed.t2?.nombre);
  cmp('Correo 2', lead.t2_correo, parsed.t2?.correo);
  cmp('Médico', lead.medico_nombre, parsed.medico_nombre);
  cmp('Asistente', lead.asistente, parsed.asistente);
  cmp('Referido', lead.referido, parsed.referido);
  const phonesOf = (l: Array<{ titular: string; tipo: string; telefono: string }>) => l.map((p) => `${p.titular}:${p.telefono}(${p.tipo})`).sort().join(', ');
  cmp('Teléfonos', phonesOf(lead.phones), phonesOf(parsed.phones));
  if ((lead.notas ?? '') !== (parsed.notas ?? '')) changes.push('Notas actualizadas');
  if (changes.length) await logAudit(knex, req, { entity: 'lead', entityId: lead.id, action: 'Edición del prospecto', detail: changes.join(' · ') });
  res.status(200).json({ success: true, data: { changes: changes.length } });
}

/** POST /api/reports/crm/leads/:id/calificar — body { criterios: [bool, bool] }: Por calificar → Contacto. */
export async function qualifyLeadRoute(req: Request, res: Response): Promise<void> {
  const loaded = await loadLead(req, res);
  if (!loaded) return;
  const { lead, rights } = loaded;
  if (!rights.work) return fail(res, 403, 'No puedes trabajar este folio.');
  if (lead.etapa !== 'lead') return fail(res, 400, 'Este folio ya está calificado o cerrado.');
  const c = Array.isArray(req.body?.criterios) ? req.body.criterios : [];
  if (!(c[0] === true && c[1] === true)) return fail(res, 400, 'Ambas condiciones son obligatorias para calificarlo.');
  await setStage(knex, lead.id, 'lead', 'contacto', me(req).email, { calificado: true });
  await logAudit(knex, req, { entity: 'lead', entityId: lead.id, action: 'Marcado como CALIFICADO → Contacto', detail: 'score 10' });
  res.status(200).json({ success: true });
}

/** POST /api/reports/crm/leads/:id/etapa — body { etapa }: one step forward or back between Contacto and Cierre. */
export async function moveLeadStageRoute(req: Request, res: Response): Promise<void> {
  const loaded = await loadLead(req, res);
  if (!loaded) return;
  const { lead, rights } = loaded;
  if (!rights.work) return fail(res, 403, 'No puedes trabajar este folio.');
  const to = req.body?.etapa as Stage;
  const from = FUNNEL.indexOf(lead.etapa);
  const target = FUNNEL.indexOf(to);
  if (from < 0 || target < 0 || Math.abs(target - from) !== 1) return fail(res, 400, 'Las etapas avanzan o regresan de una en una (Contacto → Acción → Persuasión → Cierre).');
  await setStage(knex, lead.id, lead.etapa, to, me(req).email);
  await logAudit(knex, req, { entity: 'lead', entityId: lead.id, action: `Cambio de etapa: ${STAGE_LABEL[lead.etapa]} → ${STAGE_LABEL[to]}`, detail: `score ${STAGE_SCORE[to]}` });
  res.status(200).json({ success: true });
}

/** POST /api/reports/crm/leads/:id/cancelar — body { motivo_id, comentario }: No calificado (not
 * calificado yet) or Baja (calificado). Nothing is deleted. */
export async function cancelLeadRoute(req: Request, res: Response): Promise<void> {
  const loaded = await loadLead(req, res);
  if (!loaded) return;
  const { lead, rights } = loaded;
  if (!rights.work) return fail(res, 403, 'No puedes trabajar este folio.');
  if (!ACTIVE_STAGES.includes(lead.etapa)) return fail(res, 400, 'Este folio ya está cerrado.');
  const motivo = (await getCatalogs(knex)).motivos.find((m) => m.id === Number(req.body?.motivo_id));
  if (!motivo) return fail(res, 400, 'Elige el motivo.');
  const comentario = text(req.body?.comentario, 1000);
  const to: Stage = lead.calificado ? 'baja' : 'no_calificado';
  await setStage(knex, lead.id, lead.etapa, to, me(req).email, { motivo_id: motivo.id, motivo_comentario: comentario, cancelado_at: new Date() });
  const cancelled = await cancelPendingTasks(knex, lead.id, 'Cancelada por baja del folio');
  await logAudit(knex, req, {
    entity: 'lead',
    entityId: lead.id,
    action: `Folio cancelado → ${STAGE_LABEL[to]}`,
    detail: `${motivo.nombre}${comentario ? ` — ${comentario}` : ''} · score 0${cancelled ? ` · ${cancelled} tarea(s) pendiente(s) canceladas` : ''}`,
  });
  res.status(200).json({ success: true });
}

/** POST /api/reports/crm/leads/:id/reactivar — body { motivo }: back to Por calificar / Contacto, same asesor. */
export async function reactivateLeadRoute(req: Request, res: Response): Promise<void> {
  const loaded = await loadLead(req, res);
  if (!loaded) return;
  const { lead, rights } = loaded;
  if (!rights.work) return fail(res, 403, 'No puedes trabajar este folio.');
  if (!CANCELLED_STAGES.includes(lead.etapa)) return fail(res, 400, 'Solo se reactivan folios cancelados.');
  const motivo = text(req.body?.motivo, 300);
  if (!motivo) return fail(res, 400, 'Escribe el motivo de la reactivación.');
  // A reactivated folio must come back with a follow-up scheduled.
  const tarea = parseTaskInput(req.body?.tarea);
  if (typeof tarea === 'string') return fail(res, 400, `Agenda la tarea de seguimiento: ${tarea}`);
  const to: Stage = lead.calificado ? 'contacto' : 'lead';
  await setStage(knex, lead.id, lead.etapa, to, me(req).email, { motivo_id: null, motivo_comentario: null, cancelado_at: null });
  await createTask(knex, { leadId: lead.id, owner: lead.owner_vendedor_id, ...tarea, by: me(req) });
  await logAudit(knex, req, {
    entity: 'lead',
    entityId: lead.id,
    action: `Folio reactivado (${STAGE_LABEL[lead.etapa]} → ${STAGE_LABEL[to]})`,
    detail: `${motivo} · motivo anterior: ${lead.motivo ?? '—'} · tarea ${tarea.tipo} ${tarea.fecha} ${tarea.hora}`,
  });
  res.status(200).json({ success: true });
}

/** POST /api/reports/crm/leads/assign — body { ids: number[], owner: vendedorId | 'bandeja' }:
 * reassign one or many folios (bulk), or withdraw them to the Callcenter queue. */
export async function assignLeadsRoute(req: Request, res: Response): Promise<void> {
  const scope = await requireScope(req, res);
  if (!scope) return;
  if (!isManager(scope)) return fail(res, 403, 'Solo Callcenter y la gerencia asignan folios.');
  const ids = Array.isArray(req.body?.ids) ? [...new Set((req.body.ids as unknown[]).map(Number).filter((n) => Number.isInteger(n) && n > 0))].slice(0, 2000) : [];
  if (ids.length === 0) return fail(res, 400, 'Selecciona al menos un folio.');
  const requested = typeof req.body?.owner === 'string' ? req.body.owner.trim() : '';
  const owner = requested === 'bandeja' ? null : requested;
  if (owner === null && scope.kind !== 'all') return fail(res, 403, 'Solo Callcenter / Dirección retiran folios a la bandeja.');
  if (owner === '') return fail(res, 400, 'Elige a quién asignar.');
  if (owner !== null && !canView(scope, owner)) return fail(res, 403, 'Ese asesor no es de tu equipo.');

  const leads = await getLeadOwners(knex, ids);
  const blocked = leads.filter((l) => !(scope.kind === 'all' || (l.owner_vendedor_id !== null && canView(scope, l.owner_vendedor_id))));
  if (blocked.length) return fail(res, 403, `No puedes reasignar: ${blocked.slice(0, 5).map((l) => l.folio).join(', ')}${blocked.length > 5 ? '…' : ''}`);
  const moving = leads.filter((l) => l.owner_vendedor_id !== owner);
  await assignLeads(knex, moving.map((l) => l.id), owner);
  // Their pending follow-ups go with them.
  await movePendingTasks(knex, moving.map((l) => l.id), owner);

  const names = new Map((await listVendedoresByIds(knex, [...new Set([owner, ...moving.map((l) => l.owner_vendedor_id)].filter((x): x is string => Boolean(x)))])).map((v) => [v.netsuite_id, v.nombre]));
  const label = (id: string | null) => (id ? names.get(id) ?? id : 'Bandeja Callcenter');
  await logAudit(
    knex,
    req,
    moving.map((l) => ({
      entity: 'lead' as const,
      entityId: l.id,
      action: owner === null ? 'Retirado a la bandeja Callcenter' : 'Reasignado',
      detail: `${label(l.owner_vendedor_id)} → ${label(owner)}${typeof req.body?.motivo === 'string' && req.body.motivo.trim() ? ` · ${req.body.motivo.trim().slice(0, 200)}` : ''}`,
    })),
  );
  res.status(200).json({ success: true, data: { moved: moving.length } });
}

/** GET /api/reports/crm/catalog/medicos?q= — NetSuite médicos for the lead form. */
export async function searchCrmMedicosRoute(req: Request, res: Response): Promise<void> {
  const scope = await requireScope(req, res);
  if (!scope) return;
  const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 100) : '';
  if (q.length < 2) {
    res.status(200).json({ success: true, data: [] });
    return;
  }
  const subsidiarias = scope.selfVendedorId ? await getVendedorSubsidiarias(knex, scope.selfVendedorId) : new Set<string>();
  res.status(200).json({ success: true, data: await searchMedicos(knex, q, subsidiarias) });
}
