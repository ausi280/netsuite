import type { Request, Response } from 'express';
import knex from '../db/connection';
import { getLegacyDb } from '../db/legacyDbConnection';
import { mexicoToday } from './asistenciaRepository';
import { paramString } from './controller';
import { canManage, canView, isManager, resolveCommercialScope, type CommercialScope } from './commercialScope';
import { PLAN_APPROVED_ACTION, listAudit, listPlanChangesSinceApproval, logAudit } from './crmAudit';
import { csvRow } from './csvExport';
import { MAX_SIGNATURE_LENGTH, VISIT_KINDS, getVisitForAccess, listPlanVisits, registerVisit } from './salesVisitsRepository';
import { getGoalHistory, getGoalsFor, getProgress, getTeamPlans, getVentasSinMeta, saveGoal } from './salesWorkPlanProgressRepository';
import {
  ACTIVITY_STATES,
  ACTIVITY_TYPES,
  VISIT_TYPE,
  cloneWorkPlan,
  createActivity,
  deleteActivity,
  ensurePlan,
  findPlan,
  getActivity,
  getActivityPlan,
  getVendedorSubsidiarias,
  getWorkPlan,
  listPlanVendedores,
  listVendedoresByIds,
  personName,
  registerPlanChange,
  saveWorkPlanHeader,
  searchHospitales,
  searchMedicos,
  setActivityState,
  setPlanApproval,
  updateActivity,
  type ActivityState,
  type PlanVendedor,
  type WorkPlanActivityInput,
} from './salesWorkPlanRepository';
import { generateWorkPlanPdf, workPlanFilename } from './salesWorkPlanPdf';

/**
 * Plan de trabajo (see salesWorkPlanRepository.ts), scoped by commercialScope.ts:
 *  - a vendedor captures their own plan and registers their visits;
 *  - a gerente (PeopleForce team) or Dirección (commissions full access) sees their vendedores'
 *    plans, edits them, sets the metas, puesto/objetivos and approves the month's plan.
 * Every change is written to the CRM bitácora (crm_audit_log, entity 'work_plan' = the plan id).
 */

interface PlanAccess {
  ok: true;
  vendedorId: string;
  scope: CommercialScope;
  /** Acts as this vendedor's gerente (metas, objetivos, approval). */
  manage: boolean;
  /** It's the caller's own plan. */
  self: boolean;
}

interface PlanAccessError {
  ok: false;
  status: number;
  message: string;
}

/** `requested` = the vendedor a gerente picked; a vendedor without a team is always themselves. */
async function resolvePlanAccess(req: Request, requested: unknown): Promise<PlanAccess | PlanAccessError> {
  const scope = await resolveCommercialScope(knex, req);
  if (!scope) return { ok: false, status: 403, message: 'No tienes permiso para ver planes de trabajo.' };
  const asked = typeof requested === 'string' ? requested.trim() : '';
  const vendedorId = asked || scope.selfVendedorId;
  if (!vendedorId) return { ok: false, status: 400, message: 'Elige un vendedor.' };
  if (!canView(scope, vendedorId)) return { ok: false, status: 403, message: 'Ese vendedor no es de tu equipo.' };
  return { ok: true, vendedorId, scope, manage: canManage(scope, vendedorId), self: scope.selfVendedorId === vendedorId };
}

async function scopeVendedores(scope: CommercialScope): Promise<PlanVendedor[]> {
  if (scope.kind === 'all') return listPlanVendedores(knex);
  const ids = scope.kind === 'team' ? [...scope.vendedorIds] : [];
  if (scope.selfVendedorId) ids.push(scope.selfVendedorId);
  return listVendedoresByIds(knex, ids);
}

function parseMonthYear(source: Record<string, unknown>, prefix = ''): { year: number; month: number } | null {
  const month = Number(source[`${prefix}month`]);
  const year = Number(source[`${prefix}year`]);
  if (!Number.isInteger(month) || month < 1 || month > 12 || !Number.isInteger(year) || year < 2000 || year > 2100) return null;
  return { year, month };
}

function fail(res: Response, status: number, message: string): void {
  res.status(status).json({ success: false, message });
}

function optionalString(value: unknown, max = 255): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim().slice(0, max);
  return trimmed || null;
}

function actor(req: Request): { email: string | null; name: string | null } {
  return { email: req.auditUser?.username ?? null, name: req.auditUser?.name ?? null };
}

/**
 * After a change to the plan's content: if the vendedor (not their gerente) changed an approved plan,
 * the approval is withdrawn and the gerencia must approve the new changes (see registerPlanChange).
 */
async function trackPlanChange(req: Request, manage: boolean, planId: number): Promise<void> {
  if (manage) return;
  const { wasApproved } = await registerPlanChange(knex, planId);
  if (wasApproved) await logAudit(knex, req, { entity: 'work_plan', entityId: planId, action: 'Aprobación retirada por cambios', detail: 'El plan cambió después de aprobado: requiere aprobación de nuevo.' });
}

const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

function describe(a: { fecha: string; tipo: string; medico_nombre: string | null; hospital_nombre: string | null; evento_nombre: string | null }): string {
  const who = a.tipo === VISIT_TYPE ? a.medico_nombre || a.hospital_nombre : a.evento_nombre;
  return `${a.tipo}${who ? ` · ${who}` : ''} · ${a.fecha}`;
}

/** Validates an activity body for the given month - returns the clean input or an error message. */
function parseActivity(body: Record<string, unknown>, year: number, month: number): WorkPlanActivityInput | string {
  const fecha = typeof body.fecha === 'string' ? body.fecha : '';
  const prefix = `${year}-${String(month).padStart(2, '0')}-`;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha) || !fecha.startsWith(prefix) || Number.isNaN(Date.parse(fecha))) {
    return 'La fecha debe ser un día del mes del plan.';
  }
  const hora = optionalString(body.hora, 5);
  if (hora !== null && !/^([01]\d|2[0-3]):[0-5]\d$/.test(hora)) return 'Hora inválida (HH:MM).';
  const tipo = typeof body.tipo === 'string' ? body.tipo : '';
  if (!(ACTIVITY_TYPES as readonly string[]).includes(tipo)) return 'Tipo de actividad inválido.';

  const isVisit = tipo === VISIT_TYPE;
  const activity: WorkPlanActivityInput = {
    fecha,
    hora,
    tipo,
    medico_netsuite_id: isVisit ? optionalString(body.medico_netsuite_id) : null,
    medico_nombre: isVisit ? optionalString(body.medico_nombre) : null,
    hospital_netsuite_id: isVisit ? optionalString(body.hospital_netsuite_id) : null,
    hospital_nombre: isVisit ? optionalString(body.hospital_nombre) : null,
    especialidad: isVisit ? optionalString(body.especialidad) : null,
    motivo: isVisit ? optionalString(body.motivo) : null,
    evento_nombre: isVisit ? null : optionalString(body.evento_nombre),
    sede: isVisit ? null : optionalString(body.sede),
    asistentes: !isVisit && Number.isInteger(Number(body.asistentes)) && Number(body.asistentes) > 0 ? Number(body.asistentes) : null,
    requerimientos: Array.isArray(body.requerimientos)
      ? body.requerimientos.filter((r): r is string => typeof r === 'string' && r.trim() !== '').map((r) => r.trim().slice(0, 100))
      : [],
    notas: optionalString(body.notas, 2000),
  };
  if (isVisit && !activity.medico_nombre && !activity.hospital_nombre) return 'Escribe el médico o el hospital.';
  if (!isVisit && !activity.evento_nombre) return 'Escribe el nombre del evento o actividad.';
  return activity;
}

/**
 * GET /api/reports/work-plans?month&year[&vendedor] — the plan with its metas, progress, visits and
 * bitácora, plus (for a gerente) the vendedores to pick from. A gerente who hasn't picked anyone
 * gets data: null (the page shows the team view instead).
 */
export async function getWorkPlanRoute(req: Request, res: Response): Promise<void> {
  const period = parseMonthYear(req.query as Record<string, unknown>);
  if (!period) return fail(res, 400, 'Provide a valid ?month=1-12 and ?year=YYYY.');

  const scope = await resolveCommercialScope(knex, req);
  if (!scope) return fail(res, 403, 'No tienes permiso para ver planes de trabajo.');
  const manager = isManager(scope);
  const vendedores = manager ? await scopeVendedores(scope) : [];
  const today = mexicoToday();
  const base = { isGerente: manager, vendedores, today, selfVendedorId: scope.selfVendedorId };

  if (manager && !req.query.vendedor) {
    res.status(200).json({ success: true, data: null, ...base });
    return;
  }

  const access = await resolvePlanAccess(req, req.query.vendedor);
  if (!access.ok) return fail(res, access.status, access.message);
  const plan = await getWorkPlan(knex, access.vendedorId, period.year, period.month);
  const ventas = new Map([[access.vendedorId, plan.venta]]);
  const [bundle, visits, log, goalHistory, cambiosPendientes] = await Promise.all([
    getProgress(knex, getLegacyDb(), [access.vendedorId], period.year, period.month, ventas),
    plan.plan_id ? listPlanVisits(knex, plan.plan_id) : Promise.resolve([]),
    listAudit(knex, [
      ...(plan.plan_id ? [{ entity: 'work_plan' as const, entityId: plan.plan_id }] : []),
      { entity: 'sales_goal' as const, entityId: access.vendedorId },
    ]),
    access.manage ? getGoalHistory(knex, access.vendedorId) : Promise.resolve([]),
    // What the gerencia is asked to approve again.
    plan.plan_id && plan.cambios_desde_aprobacion > 0 ? listPlanChangesSinceApproval(knex, plan.plan_id) : Promise.resolve([]),
  ]);
  const isCurrentMonth = today.startsWith(`${period.year}-${String(period.month).padStart(2, '0')}`);

  res.status(200).json({
    success: true,
    data: {
      ...plan,
      goal: bundle.goals.get(access.vendedorId) ?? null,
      goal_history: goalHistory,
      progress: bundle.progress.get(access.vendedorId),
      legacy_ok: bundle.legacyOk,
      visits,
      log,
      cambios_pendientes: cambiosPendientes,
    },
    ...base,
    canManage: access.manage,
    // Visits are registered by the vendedor themselves, on the spot - today only.
    canRegisterVisits: access.self && isCurrentMonth,
  });
}

/** GET /api/reports/work-plans/team?month&year — gerente / Dirección: one row per vendedor. */
export async function getWorkPlanTeamRoute(req: Request, res: Response): Promise<void> {
  const period = parseMonthYear(req.query as Record<string, unknown>);
  if (!period) return fail(res, 400, 'Provide a valid ?month=1-12 and ?year=YYYY.');
  const scope = await resolveCommercialScope(knex, req);
  if (!scope || !isManager(scope)) return fail(res, 403, 'Solo la gerencia ve el plan del equipo.');

  const vendedores = (await scopeVendedores(scope)).filter((v) => v.netsuite_id !== scope.selfVendedorId);
  const result = await getTeamPlans(knex, getLegacyDb(), vendedores, period.year, period.month);
  res.status(200).json({ success: true, data: result.rows, legacyOk: result.legacyOk, today: mexicoToday() });
}

/** PUT /api/reports/work-plans/header — body { vendedor, month, year, puesto, objetivos: string[] }. Gerente only. */
export async function saveWorkPlanHeaderRoute(req: Request, res: Response): Promise<void> {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const access = await resolvePlanAccess(req, body.vendedor);
  if (!access.ok) return fail(res, access.status, access.message);
  if (!access.manage) return fail(res, 403, 'Solo la gerencia define los objetivos del plan.');
  const period = parseMonthYear(body);
  if (!period) return fail(res, 400, 'Provide a valid month (1-12) and year.');

  const objetivos = Array.isArray(body.objetivos)
    ? body.objetivos.filter((o): o is string => typeof o === 'string' && o.trim() !== '').map((o) => o.trim().slice(0, 300))
    : [];
  // titulo = "Objetivo del mes": '' / null clears it, omitted keeps the current one.
  const titulo = body.titulo === undefined ? undefined : optionalString(body.titulo, 200);
  await saveWorkPlanHeader(knex, access.vendedorId, period.year, period.month, { puesto: optionalString(body.puesto, 100), objetivos, titulo });
  const planId = await ensurePlan(knex, access.vendedorId, period.year, period.month);
  const detail = [titulo ? `Objetivo del mes: ${titulo}` : null, ...objetivos].filter(Boolean).join(' · ');
  await logAudit(knex, req, { entity: 'work_plan', entityId: planId, action: 'Objetivos actualizados', detail: detail || null });
  res.status(200).json({ success: true });
}

/** PUT /api/reports/work-plans/goals — body { vendedor, month, year, visitas, prospectos, unidades? }.
 * Gerente only. Applies from that month on, until changed again. unidades (venta en unidades) is
 * optional: '' / null clears it; omitted keeps the one in force, so an older client can't wipe it. */
export async function saveWorkPlanGoalsRoute(req: Request, res: Response): Promise<void> {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const access = await resolvePlanAccess(req, body.vendedor);
  if (!access.ok) return fail(res, access.status, access.message);
  if (!access.manage) return fail(res, 403, 'Solo la gerencia asigna metas.');
  const period = parseMonthYear(body);
  if (!period) return fail(res, 400, 'Provide a valid month (1-12) and year.');
  const visitas = Number(body.visitas);
  const prospectos = Number(body.prospectos);
  if (![visitas, prospectos].every((n) => Number.isInteger(n) && n >= 0 && n <= 1000)) return fail(res, 400, 'Captura números enteros entre 0 y 1000.');
  let unidades: number | null;
  if (body.unidades === undefined) {
    unidades = (await getGoalsFor(knex, [access.vendedorId], period.year, period.month)).get(access.vendedorId)?.unidades ?? null;
  } else if (body.unidades === null || body.unidades === '') {
    unidades = null;
  } else {
    unidades = Number(body.unidades);
    if (!Number.isInteger(unidades) || unidades < 0 || unidades > 1000) return fail(res, 400, 'Captura números enteros entre 0 y 1000.');
  }

  await saveGoal(knex, access.vendedorId, period.year, period.month, { visitas, prospectos, unidades }, actor(req).email);
  await logAudit(knex, req, {
    entity: 'sales_goal',
    entityId: access.vendedorId,
    action: 'Meta mensual asignada',
    detail: `Desde ${MONTHS[period.month - 1]} ${period.year}: ${visitas} visitas médicas · ${prospectos} prospectos${unidades === null ? '' : ` · ${unidades} unidades`}`,
  });
  res.status(200).json({ success: true });
}

/** PUT /api/reports/work-plans/approval — body { vendedor, month, year, aprobado: boolean }. Gerente only. */
export async function setWorkPlanApprovalRoute(req: Request, res: Response): Promise<void> {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const access = await resolvePlanAccess(req, body.vendedor);
  if (!access.ok) return fail(res, access.status, access.message);
  if (!access.manage) return fail(res, 403, 'Solo la gerencia aprueba el plan.');
  const period = parseMonthYear(body);
  if (!period) return fail(res, 400, 'Provide a valid month (1-12) and year.');

  const aprobado = body.aprobado === true;
  const plan = await findPlan(knex, access.vendedorId, period.year, period.month);
  if (aprobado && !plan) return fail(res, 400, 'El plan de este mes está vacío.');
  if (!plan) return void res.status(200).json({ success: true });
  await setPlanApproval(knex, plan.id, aprobado ? actor(req) : null);
  const pendientes = aprobado ? Number(plan.cambios_desde_aprobacion) : 0;
  await logAudit(knex, req, {
    entity: 'work_plan',
    entityId: plan.id,
    action: aprobado ? PLAN_APPROVED_ACTION : 'Aprobación retirada',
    detail: pendientes > 0 ? `Aprobó ${pendientes} cambio(s) del vendedor` : null,
  });
  res.status(200).json({ success: true });
}

/** POST /api/reports/work-plans/activities — body { vendedor, month, year, ...activity }. */
export async function createWorkPlanActivityRoute(req: Request, res: Response): Promise<void> {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const access = await resolvePlanAccess(req, body.vendedor);
  if (!access.ok) return fail(res, access.status, access.message);
  const period = parseMonthYear(body);
  if (!period) return fail(res, 400, 'Provide a valid month (1-12) and year.');

  const activity = parseActivity(body, period.year, period.month);
  if (typeof activity === 'string') return fail(res, 400, activity);
  const id = await createActivity(knex, access.vendedorId, period.year, period.month, activity);
  const planId = await ensurePlan(knex, access.vendedorId, period.year, period.month);
  await logAudit(knex, req, { entity: 'work_plan', entityId: planId, action: 'Actividad agregada', detail: describe(activity) });
  await trackPlanChange(req, access.manage, planId);
  res.status(201).json({ success: true, data: { id } });
}

/** Loads the activity's plan and checks the caller may edit it. */
async function resolveActivityAccess(req: Request, res: Response): Promise<{ id: number; planId: number; year: number; month: number; manage: boolean } | null> {
  const id = Number(paramString(req.params.id));
  if (!Number.isInteger(id) || id <= 0) {
    fail(res, 400, 'Invalid activity id.');
    return null;
  }
  const plan = await getActivityPlan(knex, id);
  if (!plan) {
    fail(res, 404, 'La actividad ya no existe.');
    return null;
  }
  const access = await resolvePlanAccess(req, plan.vendedor_id);
  if (!access.ok) {
    fail(res, access.status, access.message);
    return null;
  }
  return { id, planId: plan.plan_id, year: plan.year, month: plan.month, manage: access.manage };
}

/** PUT /api/reports/work-plans/activities/:id — body = activity (stays in its plan's month). */
export async function updateWorkPlanActivityRoute(req: Request, res: Response): Promise<void> {
  const target = await resolveActivityAccess(req, res);
  if (!target) return;
  const activity = parseActivity((req.body ?? {}) as Record<string, unknown>, target.year, target.month);
  if (typeof activity === 'string') return fail(res, 400, activity);
  const current = await getActivity(knex, target.id);
  if (current?.visita_id && activity.tipo !== VISIT_TYPE) return fail(res, 400, 'Esta visita ya se registró; no puede cambiar de tipo.');
  await updateActivity(knex, target.id, activity);
  await logAudit(knex, req, { entity: 'work_plan', entityId: target.planId, action: 'Actividad editada', detail: describe(activity) });
  await trackPlanChange(req, target.manage, target.planId);
  res.status(200).json({ success: true });
}

/** DELETE /api/reports/work-plans/activities/:id — a registered visit can't be deleted. */
export async function deleteWorkPlanActivityRoute(req: Request, res: Response): Promise<void> {
  const target = await resolveActivityAccess(req, res);
  if (!target) return;
  const current = await getActivity(knex, target.id);
  if (current?.visita_id) return fail(res, 400, 'Esta visita ya se registró con firma; no se puede eliminar.');
  await deleteActivity(knex, target.id);
  if (current) await logAudit(knex, req, { entity: 'work_plan', entityId: target.planId, action: 'Actividad eliminada', detail: describe(current) });
  await trackPlanChange(req, target.manage, target.planId);
  res.status(200).json({ success: true });
}

/** PUT /api/reports/work-plans/activities/:id/estado — body { estado }. A visita médica becomes
 * realizada only by registering it (POST /visits); any other activity can be marked directly. */
export async function setWorkPlanActivityStateRoute(req: Request, res: Response): Promise<void> {
  const target = await resolveActivityAccess(req, res);
  if (!target) return;
  const estado = (req.body ?? {}).estado as ActivityState;
  if (!(ACTIVITY_STATES as readonly string[]).includes(estado)) return fail(res, 400, 'Estado inválido.');
  const current = await getActivity(knex, target.id);
  if (!current) return fail(res, 404, 'La actividad ya no existe.');
  if (current.visita_id) return fail(res, 400, 'Esta visita ya se registró con firma; su estado no cambia.');
  if (estado === 'realizada' && current.tipo === VISIT_TYPE) return fail(res, 400, 'Las visitas médicas se marcan como realizadas al registrarlas (firma y ubicación).');

  await setActivityState(knex, target.id, estado);
  const label = { planeada: 'Actividad reabierta', realizada: 'Actividad realizada', cancelada: 'Actividad cancelada' }[estado];
  await logAudit(knex, req, { entity: 'work_plan', entityId: target.planId, action: label, detail: describe(current) });
  if (estado !== 'realizada') await trackPlanChange(req, target.manage, target.planId);
  res.status(200).json({ success: true });
}

function optionalNumber(value: unknown, min: number, max: number): number | null {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) && n >= min && n <= max ? n : null;
}

/**
 * POST /api/reports/work-plans/visits — body { activity_id?, medico_netsuite_id, medico_nombre,
 * hospital_netsuite_id, hospital_nombre, tipo_visita, nota, firma (PNG data URL), lat, lng,
 * precision_m }. The vendedor's own visit, dated now (Mexico City).
 */
export async function registerVisitRoute(req: Request, res: Response): Promise<void> {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const scope = await resolveCommercialScope(knex, req);
  if (!scope?.selfVendedorId) return fail(res, 403, 'Solo el vendedor registra sus propias visitas.');

  const tipo_visita = typeof body.tipo_visita === 'string' ? body.tipo_visita : '';
  if (!(VISIT_KINDS as readonly string[]).includes(tipo_visita)) return fail(res, 400, 'Elige el tipo de visita.');
  const nota = optionalString(body.nota, 2000);
  if (!nota) return fail(res, 400, 'La nota es obligatoria.');
  const firma = typeof body.firma === 'string' ? body.firma : '';
  if (!firma.startsWith('data:image/png;base64,') || firma.length > MAX_SIGNATURE_LENGTH) return fail(res, 400, 'Falta la firma del médico.');
  const activityId = body.activity_id === null || body.activity_id === undefined ? null : Number(body.activity_id);
  if (activityId !== null && (!Number.isInteger(activityId) || activityId <= 0)) return fail(res, 400, 'Actividad inválida.');
  const lat = optionalNumber(body.lat, -90, 90);
  const lng = optionalNumber(body.lng, -180, 180);
  // The visit is proof of presence: no location, no visit.
  if (lat === null || lng === null) return fail(res, 400, 'Activa la ubicación del dispositivo para registrar la visita.');

  const result = await registerVisit(knex, {
    vendedorId: scope.selfVendedorId,
    activityId,
    medico_netsuite_id: optionalString(body.medico_netsuite_id),
    medico_nombre: optionalString(body.medico_nombre),
    hospital_netsuite_id: optionalString(body.hospital_netsuite_id),
    hospital_nombre: optionalString(body.hospital_nombre),
    tipo_visita,
    nota,
    firma,
    lat,
    lng,
    precision_m: optionalNumber(body.precision_m, 0, 1_000_000) === null ? null : Math.round(Number(body.precision_m)),
    registradoPor: actor(req).email,
  });
  if ('error' in result) return fail(res, 400, result.error);

  const [year, month] = result.fecha.split('-').map(Number);
  const planId = await ensurePlan(knex, scope.selfVendedorId, year, month);
  const who = optionalString(body.medico_nombre) ?? optionalString(body.hospital_nombre) ?? '';
  await logAudit(knex, req, {
    entity: 'work_plan',
    entityId: planId,
    action: result.fueraPlan ? 'Visita registrada (fuera de plan)' : 'Visita registrada',
    detail: `${who} · ${tipo_visita} · ${result.fecha} ${result.hora}`,
  });
  res.status(201).json({ success: true, data: result });
}

/** GET /api/reports/work-plans/visits/:id/firma — the doctor's signature as a PNG. */
export async function getVisitSignatureRoute(req: Request, res: Response): Promise<void> {
  const id = Number(paramString(req.params.id));
  if (!Number.isInteger(id) || id <= 0) return fail(res, 400, 'Invalid visit id.');
  const visit = await getVisitForAccess(knex, id);
  if (!visit) return fail(res, 404, 'La visita no existe.');
  const access = await resolvePlanAccess(req, visit.vendedor_id);
  if (!access.ok) return fail(res, access.status, access.message);
  const base64 = visit.firma.replace(/^data:image\/png;base64,/, '');
  res.setHeader('Content-Type', 'image/png');
  res.setHeader('Cache-Control', 'private, max-age=86400');
  res.status(200).send(Buffer.from(base64, 'base64'));
}

/** POST /api/reports/work-plans/clone — body { vendedor, month, year, from_month, from_year }:
 * copies that month's activities into this one (see cloneWorkPlan). */
export async function cloneWorkPlanRoute(req: Request, res: Response): Promise<void> {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const access = await resolvePlanAccess(req, body.vendedor);
  if (!access.ok) return fail(res, access.status, access.message);
  const to = parseMonthYear(body);
  const from = parseMonthYear(body, 'from_');
  if (!to || !from) return fail(res, 400, 'Provide valid month/year and from_month/from_year.');
  if (to.year === from.year && to.month === from.month) return fail(res, 400, 'Elige un mes distinto al del plan.');

  const result = await cloneWorkPlan(knex, access.vendedorId, from, to);
  if (result.copied > 0) {
    const planId = await ensurePlan(knex, access.vendedorId, to.year, to.month);
    await logAudit(knex, req, { entity: 'work_plan', entityId: planId, action: 'Actividades copiadas', detail: `${result.copied} de ${MONTHS[from.month - 1]} ${from.year}` });
    await trackPlanChange(req, access.manage, planId);
  }
  res.status(200).json({ success: true, data: result });
}

/** GET /api/reports/work-plans/pdf?month&year[&vendedor] */
export async function getWorkPlanPdfRoute(req: Request, res: Response): Promise<void> {
  const period = parseMonthYear(req.query as Record<string, unknown>);
  if (!period) return fail(res, 400, 'Provide a valid ?month=1-12 and ?year=YYYY.');
  const access = await resolvePlanAccess(req, req.query.vendedor);
  if (!access.ok) return fail(res, access.status, access.message);

  const plan = await getWorkPlan(knex, access.vendedorId, period.year, period.month);
  const pdf = await generateWorkPlanPdf(plan);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${workPlanFilename(plan)}"`);
  res.status(200).send(pdf);
}

function sendCsv(res: Response, filename: string, header: string[], rows: string[][]): void {
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.write('﻿');
  res.write(csvRow(header));
  for (const row of rows) res.write(csvRow(row));
  res.end();
}

const num = (n: number | null | undefined) => (n === null || n === undefined ? '' : String(Math.round(n * 100) / 100));

/** GET /api/reports/work-plans/export?month&year[&vendedor] — the month's activities as CSV (Excel). */
export async function exportWorkPlanRoute(req: Request, res: Response): Promise<void> {
  const period = parseMonthYear(req.query as Record<string, unknown>);
  if (!period) return fail(res, 400, 'Provide a valid ?month=1-12 and ?year=YYYY.');
  const access = await resolvePlanAccess(req, req.query.vendedor);
  if (!access.ok) return fail(res, access.status, access.message);

  const plan = await getWorkPlan(knex, access.vendedorId, period.year, period.month);
  const visits = plan.plan_id ? await listPlanVisits(knex, plan.plan_id) : [];
  const byActivity = new Map(visits.map((v) => [v.activity_id, v]));
  sendCsv(
    res,
    `plan-de-trabajo-${access.vendedorId}-${period.year}-${String(period.month).padStart(2, '0')}.csv`,
    ['Vendedor', 'Fecha', 'Hora', 'Tipo', 'Médico', 'Hospital', 'Especialidad', 'Motivo', 'Evento', 'Sede', 'Asistentes', 'Requerimientos', 'Notas', 'Estado', 'Fuera de plan', 'Visita registrada', 'Tipo de visita', 'Nota de visita', 'Ubicación'],
    plan.activities.map((a) => {
      const v = byActivity.get(a.id);
      return [
        plan.vendedor_nombre,
        a.fecha,
        a.hora ?? '',
        a.tipo,
        a.medico_nombre ?? '',
        a.hospital_nombre ?? '',
        a.especialidad ?? '',
        a.motivo ?? '',
        a.evento_nombre ?? '',
        a.sede ?? '',
        a.asistentes ? String(a.asistentes) : '',
        a.requerimientos.join(', '),
        a.notas ?? '',
        a.estado,
        a.fuera_plan ? 'Sí' : 'No',
        v ? `${v.fecha} ${v.hora}` : '',
        v?.tipo_visita ?? '',
        v?.nota ?? '',
        v && v.lat !== null ? `${v.lat}, ${v.lng}` : '',
      ];
    }),
  );
}

/** GET /api/reports/work-plans/team/export?month&year — the team view as CSV (Excel). */
export async function exportWorkPlanTeamRoute(req: Request, res: Response): Promise<void> {
  const period = parseMonthYear(req.query as Record<string, unknown>);
  if (!period) return fail(res, 400, 'Provide a valid ?month=1-12 and ?year=YYYY.');
  const scope = await resolveCommercialScope(knex, req);
  if (!scope || !isManager(scope)) return fail(res, 403, 'Solo la gerencia ve el plan del equipo.');

  const vendedores = (await scopeVendedores(scope)).filter((v) => v.netsuite_id !== scope.selfVendedorId);
  const { rows } = await getTeamPlans(knex, getLegacyDb(), vendedores, period.year, period.month);
  sendCsv(
    res,
    `plan-de-trabajo-equipo-${period.year}-${String(period.month).padStart(2, '0')}.csv`,
    ['Vendedor', 'Aprobado', 'Actividades', 'Otras actividades', 'Meta visitas', 'Visitas planeadas', 'Visitas realizadas', 'Visitas vencidas', 'Meta prospectos', 'Prospectos', 'Meta venta CORE', 'Venta CORE', 'Meta venta Genética', 'Venta Genética', 'Venta CORE facturado general', 'Meta unidades', 'Unidades'],
    rows.map((r) => [
      r.nombre,
      r.aprobacion_at ? `Sí (${r.aprobado_por_nombre ?? ''})` : 'No',
      String(r.actividades),
      String(r.otras_actividades),
      num(r.progress.visitas.meta),
      String(r.progress.visitas.planeadas),
      num(r.progress.visitas.real),
      String(r.visitas_vencidas),
      num(r.progress.prospectos.meta),
      num(r.progress.prospectos.real),
      num(r.progress.venta_core.meta),
      num(r.progress.venta_core.real),
      num(r.progress.venta_genetica.meta),
      num(r.progress.venta_genetica.real),
      num(r.progress.venta_core_facturado.real),
      num(r.progress.venta_unidades.meta),
      num(r.progress.venta_unidades.real),
    ]),
  );
}

/** GET /api/reports/work-plans/catalog/:catalog?q=&vendedor= — NetSuite médicos or hospitales for
 * the activity form's autocomplete, scoped to the subsidiarias the vendedor sells in. */
export async function searchWorkPlanCatalogRoute(req: Request, res: Response): Promise<void> {
  const catalog = paramString(req.params.catalog);
  if (catalog !== 'medicos' && catalog !== 'hospitales') return fail(res, 404, 'Catálogo desconocido.');
  const access = await resolvePlanAccess(req, req.query.vendedor);
  if (!access.ok) return fail(res, access.status, access.message);

  const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 100) : '';
  if (q.length < 2) {
    res.status(200).json({ success: true, data: [] });
    return;
  }
  const subsidiarias = await getVendedorSubsidiarias(knex, access.vendedorId);
  const data = catalog === 'medicos' ? await searchMedicos(knex, q, subsidiarias) : await searchHospitales(knex, q, subsidiarias);
  res.status(200).json({ success: true, data });
}


/**
 * GET /api/reports/crm/metas?month&year — "Metas del equipo": meta vs real per vendedor (visitas
 * médicas, prospectos subidos, venta CORE / Genética). A gerente / Dirección sees their vendedores
 * and can change the metas; a vendedor sees their own.
 */
export async function getTeamGoalsRoute(req: Request, res: Response): Promise<void> {
  const period = parseMonthYear(req.query as Record<string, unknown>);
  if (!period) return fail(res, 400, 'Provide a valid ?month=1-12 and ?year=YYYY.');
  const scope = await resolveCommercialScope(knex, req);
  if (!scope) return fail(res, 403, 'No tienes acceso a las metas comerciales.');
  const manager = isManager(scope);
  const vendedores = manager
    ? (await scopeVendedores(scope)).filter((v) => v.netsuite_id !== scope.selfVendedorId)
    : scope.selfVendedorId
      ? await listVendedoresByIds(knex, [scope.selfVendedorId])
      : [];
  const { rows, legacyOk } = await getTeamPlans(knex, getLegacyDb(), vendedores, period.year, period.month);
  // Whole-company viewers (Dirección / Callcenter): CORE sales by sellers without a meta (franquicias,
  // comisionistas) also count toward the team's facturado general. A gerente's own team doesn't get
  // them - those sales aren't theirs. null = not applicable / legacy CRM unreachable.
  let sinMeta: Awaited<ReturnType<typeof getVentasSinMeta>> | null = null;
  if (scope.kind === 'all' && legacyOk) {
    try {
      sinMeta = await getVentasSinMeta(knex, getLegacyDb(), rows.map((r) => r.vendedor_id), period.year, period.month);
    } catch (error) {
      console.error('metas: ventas sin meta unavailable', error);
    }
  }

  // Puesto: the month's plan, or the vendedor's latest earlier one.
  const ids = rows.map((r) => r.vendedor_id);
  const puestos = new Map<string, string>();
  for (let i = 0; i < ids.length; i += 1000) {
    const ps = (await knex('sales_work_plans')
      .whereIn('vendedor_id', ids.slice(i, i + 1000))
      .whereNotNull('puesto')
      .andWhereRaw('year * 100 + month <= ?', [period.year * 100 + period.month])
      .orderByRaw('year * 100 + month DESC')
      .select('vendedor_id', 'puesto')) as Array<{ vendedor_id: string; puesto: string }>;
    ps.forEach((p) => puestos.has(p.vendedor_id) || puestos.set(p.vendedor_id, p.puesto));
  }
  // "Asignada por": the email that saved the meta, shown by name.
  const emails = [...new Set(rows.map((r) => r.goal?.set_by?.toLowerCase()).filter((e): e is string => Boolean(e)))];
  const names = new Map<string, string>();
  if (emails.length) {
    const es = (await knex('netsuite_employees')
      .whereRaw(`LOWER(email) IN (${emails.map(() => '?').join(',')})`, emails)
      .select('email', 'entityid')) as Array<{ email: string; entityid: string | null }>;
    es.forEach((e) => names.set(e.email.toLowerCase(), personName(e.entityid)));
  }

  res.status(200).json({
    success: true,
    data: rows.map((r) => ({
      ...r,
      puesto: puestos.get(r.vendedor_id) ?? null,
      set_by_nombre: r.goal?.set_by ? names.get(r.goal.set_by.toLowerCase()) || r.goal.set_by : null,
    })),
    canEdit: manager && canManageGoals(scope),
    sinMeta,
    legacyOk,
    today: mexicoToday(),
  });
}

/** Callcenter (all, not a manager) sees but doesn't assign; gerentes and Dirección assign. */
function canManageGoals(scope: CommercialScope): boolean {
  return scope.kind === 'team' || (scope.kind === 'all' && scope.manager);
}
