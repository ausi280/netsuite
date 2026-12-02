import type { Knex } from 'knex';
import { getAllLevelTiers } from './commissionTiersRepository';
import { resolveSelfVendedorId } from './commissionsRepository';
import { applySubsidiaryRestriction } from './reportingRepository';

/**
 * Monthly "Plan de trabajo" for vendedores - the visitas médicas / eventos / cursos they plan for a
 * month, downloadable as a PDF for their gerente (see salesWorkPlanPdf.ts). Replaces the standalone
 * plan.html page the gerencia used to hand out as a link (which only saved to the vendedor's own
 * browser).
 *
 * The venta objetivos aren't captured anywhere - they come from the vendedor's niveles: the first
 * tier (the amount where commission starts) of their nivel_contratos is the Venta CORE goal and of
 * their nivel_otros_contratos the Venta Genética goal, both with IVA (tiers are without IVA, while
 * the gerencia states goals with IVA - e.g. OC's first tier $28,000 x 1.16 = $32,480). The rest of
 * the objetivos (visitas, prospectos...) are free text the gerencia sets per month.
 */

const PLANS = 'sales_work_plans';
const ACTIVITIES = 'sales_work_plan_activities';
export const IVA_RATE = 1.16;

export const ACTIVITY_TYPES = ['Visita médica', 'Evento', 'Curso psicoprofiláctico', 'Plática doulas', 'Capacitación enfermería'] as const;
export const VISIT_TYPE = 'Visita médica';

export interface WorkPlanActivity {
  id: number;
  fecha: string; // YYYY-MM-DD
  hora: string | null; // HH:MM
  tipo: string;
  medico_netsuite_id: string | null;
  medico_nombre: string | null;
  hospital_netsuite_id: string | null;
  hospital_nombre: string | null;
  especialidad: string | null;
  motivo: string | null;
  evento_nombre: string | null;
  sede: string | null;
  asistentes: number | null;
  requerimientos: string[];
  notas: string | null;
  /** Set by the app, never by the activity form (see ACTIVITY_STATES). */
  estado: ActivityState;
  /** A visit registered without having been planned - added to the plan already realizada. */
  fuera_plan: boolean;
  /** 'YYYY-MM-DD HH:MM:SS' when it was marked realizada. */
  realizada_at: string | null;
  /** The sales_visits row that completed it (visitas médicas only). */
  visita_id: number | null;
}

export const ACTIVITY_STATES = ['planeada', 'realizada', 'cancelada'] as const;
export type ActivityState = (typeof ACTIVITY_STATES)[number];

/** What the activity form captures - status fields are managed separately. */
export type WorkPlanActivityInput = Omit<WorkPlanActivity, 'id' | 'estado' | 'fuera_plan' | 'realizada_at' | 'visita_id'>;

export interface PlanApproval {
  por: string | null;
  nombre: string | null;
  /** 'YYYY-MM-DD HH:MM:SS' */
  at: string;
}

export interface VentaObjetivos {
  nivel_contratos: string | null;
  nivel_otros_contratos: string | null;
  /** The meta tier of nivel_contratos (es_meta; first tier if none is marked), without IVA - null when no nivel or that nivel has no tiers. */
  core: number | null;
  /** Same for nivel_otros_contratos. */
  genetica: number | null;
}

export interface WorkPlan {
  /** null until the month's plan row exists (first activity, header or approval saved). */
  plan_id: number | null;
  vendedor_id: string;
  vendedor_nombre: string;
  year: number;
  month: number;
  puesto: string | null;
  /** "Objetivo del mes": free title the gerencia sets for the month. */
  titulo: string | null;
  objetivos: string[];
  venta: VentaObjetivos;
  aprobacion: PlanApproval | null;
  /** Changes the vendedor made since the last approval (approval withdrawn until re-approved). */
  cambios_desde_aprobacion: number;
  activities: WorkPlanActivity[];
}

export interface PlanVendedor {
  netsuite_id: string;
  nombre: string;
  nivel_contratos: string | null;
  nivel_otros_contratos: string | null;
}

/** "PIÑA COSIO, VIRIDIANA" -> "Viridiana Piña Cosio" - NetSuite's entityid is "APELLIDOS, NOMBRE" in caps. */
export function personName(entityid: string | null): string {
  if (!entityid) return '';
  const [apellidos, nombre] = entityid.split(',').map((s) => s.trim());
  const ordered = nombre ? `${nombre} ${apellidos}` : apellidos;
  return ordered
    .toLowerCase()
    .split(/\s+/)
    .map((word, i) => (i > 0 && ['de', 'del', 'la', 'las', 'los', 'y'].includes(word) ? word : word.charAt(0).toUpperCase() + word.slice(1)))
    .join(' ');
}

/**
 * sales_work_plans.objetivos holds the gerencia's header: a JSON array of objetivos (older plans) or
 * { titulo, objetivos } once an "Objetivo del mes" title was set - no schema change needed.
 */
function parseHeader(value: string | null): { titulo: string | null; objetivos: string[] } {
  if (!value) return { titulo: null, objetivos: [] };
  try {
    const parsed = JSON.parse(value);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const titulo = typeof parsed.titulo === 'string' && parsed.titulo.trim() ? parsed.titulo.trim() : null;
      const objetivos = Array.isArray(parsed.objetivos) ? parsed.objetivos.filter((v: unknown): v is string => typeof v === 'string') : [];
      return { titulo, objetivos };
    }
  } catch {
    // not JSON - parseJsonList returns []
  }
  return { titulo: null, objetivos: parseJsonList(value) };
}

function serializeHeader(titulo: string | null, objetivos: string[]): string {
  return titulo ? JSON.stringify({ titulo, objetivos }) : JSON.stringify(objetivos);
}

function parseJsonList(value: string | null): string[] {
  if (!value) return [];
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : [];
  } catch {
    return [];
  }
}

/**
 * The employee the signed-in user may plan for themselves: their netsuite_employees row (by email,
 * case-insensitive) when they have a nivel assigned - a new vendedor gets a nivel before their first
 * sale, so this can't rely on resolveSelfVendedorId alone - or has sold something.
 */
export async function resolveSelfPlanVendedorId(db: Knex, email: string | null): Promise<string | null> {
  const normalized = email?.trim().toLowerCase();
  if (!normalized) return null;

  const employee = (await db('netsuite_employees as E')
    .leftJoin('employee_details as D', 'D.employee_netsuite_id', 'E.netsuite_id')
    .whereRaw('LOWER(E.email) = ?', [normalized])
    .select('E.netsuite_id', 'D.nivel_contratos', 'D.nivel_otros_contratos')
    .first()) as { netsuite_id: string; nivel_contratos: string | null; nivel_otros_contratos: string | null } | undefined;
  if (!employee) return null;
  if (employee.nivel_contratos || employee.nivel_otros_contratos) return employee.netsuite_id;
  return resolveSelfVendedorId(db, email);
}

/** Vendedores a gerente can pick: every active employee with a nivel assigned, plus anyone who
 * already has a plan (so an old plan stays reachable after their nivel is cleared). */
export async function listPlanVendedores(db: Knex): Promise<PlanVendedor[]> {
  const rows = (await db('netsuite_employees as E')
    .leftJoin('employee_details as D', 'D.employee_netsuite_id', 'E.netsuite_id')
    .where((b) =>
      b
        .where((active) => active.where('E.isinactive', false).andWhere((n) => n.whereNotNull('D.nivel_contratos').orWhereNotNull('D.nivel_otros_contratos')))
        .orWhereIn('E.netsuite_id', db(PLANS).distinct('vendedor_id')),
    )
    .select('E.netsuite_id', 'E.entityid', 'D.nivel_contratos', 'D.nivel_otros_contratos')) as Array<{
    netsuite_id: string;
    entityid: string | null;
    nivel_contratos: string | null;
    nivel_otros_contratos: string | null;
  }>;
  return rows
    .map((r) => ({ netsuite_id: r.netsuite_id, nombre: personName(r.entityid), nivel_contratos: r.nivel_contratos, nivel_otros_contratos: r.nivel_otros_contratos }))
    .sort((a, b) => a.nombre.localeCompare(b.nombre));
}

/** Specific vendedores (a gerente's team), active or not, by name. */
export async function listVendedoresByIds(db: Knex, ids: string[]): Promise<PlanVendedor[]> {
  const out: PlanVendedor[] = [];
  for (let i = 0; i < ids.length; i += 1000) {
    const rows = (await db('netsuite_employees as E')
      .leftJoin('employee_details as D', 'D.employee_netsuite_id', 'E.netsuite_id')
      .whereIn('E.netsuite_id', ids.slice(i, i + 1000))
      .select('E.netsuite_id', 'E.entityid', 'D.nivel_contratos', 'D.nivel_otros_contratos')) as Array<{
      netsuite_id: string;
      entityid: string | null;
      nivel_contratos: string | null;
      nivel_otros_contratos: string | null;
    }>;
    rows.forEach((r) => out.push({ netsuite_id: r.netsuite_id, nombre: personName(r.entityid), nivel_contratos: r.nivel_contratos, nivel_otros_contratos: r.nivel_otros_contratos }));
  }
  return out.sort((a, b) => a.nombre.localeCompare(b.nombre));
}

export async function getVentaObjetivos(db: Knex, vendedorId: string): Promise<VentaObjetivos> {
  const [details, tiers] = await Promise.all([
    db('employee_details').where('employee_netsuite_id', vendedorId).select('nivel_contratos', 'nivel_otros_contratos').first() as Promise<
      { nivel_contratos: string | null; nivel_otros_contratos: string | null } | undefined
    >,
    getAllLevelTiers(db),
  ]);
  // The tier marked as meta in Niveles de comisión; until one is marked, the nivel's first tier.
  const metaTier = (nivel: string | null): number | null => {
    if (!nivel) return null;
    const own = tiers.filter((t) => t.nivel === nivel);
    if (own.length === 0) return null;
    const amount = own.find((t) => t.es_meta)?.min_amount ?? Math.min(...own.map((t) => t.min_amount));
    // Without IVA (the tier amount as configured) - the real venta is compared sin IVA too.
    return Math.round(amount * 100) / 100;
  };
  const nivelContratos = details?.nivel_contratos ?? null;
  const nivelOtros = details?.nivel_otros_contratos ?? null;
  return { nivel_contratos: nivelContratos, nivel_otros_contratos: nivelOtros, core: metaTier(nivelContratos), genetica: metaTier(nivelOtros) };
}

// fecha is selected separately (see activitiesQuery).
const ACTIVITY_COLUMNS = [
  'A.id',
  'A.hora',
  'A.tipo',
  'A.medico_netsuite_id',
  'A.medico_nombre',
  'A.hospital_netsuite_id',
  'A.hospital_nombre',
  'A.especialidad',
  'A.motivo',
  'A.evento_nombre',
  'A.sede',
  'A.asistentes',
  'A.requerimientos',
  'A.notas',
  'A.estado',
  'A.fuera_plan',
  'A.visita_id',
];

type ActivityRow = Omit<WorkPlanActivity, 'requerimientos' | 'fecha' | 'fuera_plan'> & {
  fecha: string | Date;
  requerimientos: string | null;
  fuera_plan: boolean | number | null;
};

function toActivity(row: ActivityRow): WorkPlanActivity {
  const fecha = row.fecha instanceof Date ? row.fecha.toISOString().slice(0, 10) : String(row.fecha).slice(0, 10);
  return {
    ...row,
    fecha,
    asistentes: row.asistentes === null ? null : Number(row.asistentes),
    requerimientos: parseJsonList(row.requerimientos),
    estado: (ACTIVITY_STATES as readonly string[]).includes(row.estado) ? row.estado : 'planeada',
    fuera_plan: Boolean(row.fuera_plan),
    visita_id: row.visita_id === null ? null : Number(row.visita_id),
  };
}

/** SQL Server's date/datetime would come back as JS Dates in the API's timezone - formatted in SQL
 * instead so the day never shifts. */
function selectActivity(db: Knex, qb: Knex.QueryBuilder): Knex.QueryBuilder {
  return qb
    .select(ACTIVITY_COLUMNS)
    .select(db.raw('CONVERT(varchar(10), A.fecha, 23) as fecha'))
    .select(db.raw('CONVERT(varchar(19), A.realizada_at, 120) as realizada_at'));
}

function activitiesQuery(db: Knex, planId: number): Knex.QueryBuilder {
  return selectActivity(db, db(`${ACTIVITIES} as A`).where('A.plan_id', planId))
    .orderBy('A.fecha')
    .orderByRaw("COALESCE(A.hora, '99')")
    .orderBy('A.id');
}

interface PlanRow {
  id: number;
  puesto: string | null;
  objetivos: string | null;
  aprobado_por: string | null;
  aprobado_por_nombre: string | null;
  aprobado_at: string | null;
  cambios_desde_aprobacion: number;
}

export async function findPlan(db: Knex, vendedorId: string, year: number, month: number): Promise<PlanRow | undefined> {
  return db(PLANS)
    .where({ vendedor_id: vendedorId, year, month })
    .select('id', 'puesto', 'objetivos', 'aprobado_por', 'aprobado_por_nombre', 'cambios_desde_aprobacion')
    .select(db.raw('CONVERT(varchar(19), aprobado_at, 120) as aprobado_at'))
    .first();
}

export async function getWorkPlan(db: Knex, vendedorId: string, year: number, month: number): Promise<WorkPlan> {
  const [employee, plan, venta] = await Promise.all([
    db('netsuite_employees').where('netsuite_id', vendedorId).select('entityid').first() as Promise<{ entityid: string | null } | undefined>,
    findPlan(db, vendedorId, year, month),
    getVentaObjetivos(db, vendedorId),
  ]);
  // A month without its own plan yet keeps the puesto from the vendedor's latest earlier plan.
  const puesto =
    plan?.puesto ??
    ((await db(PLANS)
      .where('vendedor_id', vendedorId)
      .whereNotNull('puesto')
      .andWhereRaw('year * 100 + month < ?', [year * 100 + month])
      .orderBy('year', 'desc')
      .orderBy('month', 'desc')
      .select('puesto')
      .first()) as { puesto: string } | undefined)?.puesto ??
    null;
  const activities = plan ? ((await activitiesQuery(db, plan.id)) as ActivityRow[]).map(toActivity) : [];

  return {
    plan_id: plan?.id ?? null,
    vendedor_id: vendedorId,
    vendedor_nombre: personName(employee?.entityid ?? null) || vendedorId,
    year,
    month,
    puesto,
    ...parseHeader(plan?.objetivos ?? null),
    venta,
    aprobacion: plan?.aprobado_at ? { por: plan.aprobado_por, nombre: plan.aprobado_por_nombre, at: plan.aprobado_at } : null,
    cambios_desde_aprobacion: Number(plan?.cambios_desde_aprobacion ?? 0),
    activities,
  };
}

export async function ensurePlan(db: Knex, vendedorId: string, year: number, month: number): Promise<number> {
  const existing = await findPlan(db, vendedorId, year, month);
  if (existing) return existing.id;
  const [inserted] = await db(PLANS).insert({ vendedor_id: vendedorId, year, month }).returning('id');
  return typeof inserted === 'object' ? inserted.id : inserted;
}

export async function saveWorkPlanHeader(
  db: Knex,
  vendedorId: string,
  year: number,
  month: number,
  input: { puesto: string | null; objetivos: string[]; titulo?: string | null },
): Promise<void> {
  const planId = await ensurePlan(db, vendedorId, year, month);
  // titulo omitted (older client) keeps the one already set.
  let titulo = input.titulo;
  if (titulo === undefined) {
    const row = (await db(PLANS).where('id', planId).select('objetivos').first()) as { objetivos: string | null } | undefined;
    titulo = parseHeader(row?.objetivos ?? null).titulo;
  }
  await db(PLANS).where('id', planId).update({ puesto: input.puesto, objetivos: serializeHeader(titulo, input.objetivos), updated_at: new Date() });
}

function activityValues(input: WorkPlanActivityInput) {
  return { ...input, requerimientos: JSON.stringify(input.requerimientos) };
}

export async function createActivity(db: Knex, vendedorId: string, year: number, month: number, input: WorkPlanActivityInput): Promise<number> {
  const planId = await ensurePlan(db, vendedorId, year, month);
  const [inserted] = await db(ACTIVITIES).insert({ plan_id: planId, ...activityValues(input) }).returning('id');
  return typeof inserted === 'object' ? inserted.id : inserted;
}

/** The plan an activity belongs to - for the controller to check the caller may edit it. */
export interface ActivityPlanRef {
  plan_id: number;
  vendedor_id: string;
  year: number;
  month: number;
}

export async function getActivityPlan(db: Knex, activityId: number): Promise<ActivityPlanRef | undefined> {
  return db(`${ACTIVITIES} as A`)
    .join(`${PLANS} as P`, 'P.id', 'A.plan_id')
    .where('A.id', activityId)
    .select('P.id as plan_id', 'P.vendedor_id', 'P.year', 'P.month')
    .first();
}

export async function getActivity(db: Knex, activityId: number): Promise<WorkPlanActivity | undefined> {
  const row = (await selectActivity(db, db(`${ACTIVITIES} as A`).where('A.id', activityId)).first()) as ActivityRow | undefined;
  return row ? toActivity(row) : undefined;
}

/** planeada / cancelada, or realizada for an activity that isn't a visita médica (visits are
 * completed by registering them - see salesVisitsRepository.ts). */
export async function setActivityState(db: Knex, activityId: number, estado: ActivityState): Promise<void> {
  await db(ACTIVITIES)
    .where('id', activityId)
    .update({ estado, realizada_at: estado === 'realizada' ? new Date() : null, updated_at: new Date() });
}

/** Gerencia approval of the month's plan - null clears it. Approving accepts every pending change. */
export async function setPlanApproval(db: Knex, planId: number, by: { email: string | null; name: string | null } | null): Promise<void> {
  const values = by
    ? { aprobado_por: by.email, aprobado_por_nombre: by.name, aprobado_at: new Date(), cambios_desde_aprobacion: 0 }
    : { aprobado_por: null, aprobado_por_nombre: null, aprobado_at: null, cambios_desde_aprobacion: 0 };
  await db(PLANS).where('id', planId).update({ ...values, updated_at: new Date() });
}

/**
 * A vendedor changed a plan that was approved (or already awaiting re-approval): the approval is
 * withdrawn and the change counted, so the gerencia has to approve the new changes. A plan never
 * approved isn't tracked - it's simply "por aprobar". Returns whether it was approved until now.
 */
export async function registerPlanChange(db: Knex, planId: number): Promise<{ wasApproved: boolean; tracked: boolean }> {
  const plan = (await db(PLANS).where('id', planId).first('aprobado_at', 'cambios_desde_aprobacion')) as
    | { aprobado_at: Date | string | null; cambios_desde_aprobacion: number }
    | undefined;
  if (!plan) return { wasApproved: false, tracked: false };
  const wasApproved = plan.aprobado_at !== null;
  if (!wasApproved && Number(plan.cambios_desde_aprobacion) === 0) return { wasApproved: false, tracked: false };
  await db(PLANS)
    .where('id', planId)
    .update({
      aprobado_por: null,
      aprobado_por_nombre: null,
      aprobado_at: null,
      cambios_desde_aprobacion: db.raw('cambios_desde_aprobacion + 1'),
      updated_at: new Date(),
    });
  return { wasApproved, tracked: true };
}

export async function updateActivity(db: Knex, activityId: number, input: WorkPlanActivityInput): Promise<void> {
  await db(ACTIVITIES).where('id', activityId).update({ ...activityValues(input), updated_at: new Date() });
}

export async function deleteActivity(db: Knex, activityId: number): Promise<void> {
  await db(ACTIVITIES).where('id', activityId).delete();
}

/** Same weekday in the same week of the month (2nd Tuesday -> 2nd Tuesday), so a visit routine
 * keeps its rhythm. A 5th weekday the target month doesn't have lands on its last one instead. */
function mapToMonth(fecha: string, year: number, month: number): string {
  const [, , d] = fecha.split('-').map(Number);
  const weekday = new Date(`${fecha}T12:00:00Z`).getUTCDay();
  const nth = Math.ceil(d / 7);
  const firstWeekday = new Date(Date.UTC(year, month - 1, 1, 12)).getUTCDay();
  let day = 1 + ((weekday - firstWeekday + 7) % 7) + (nth - 1) * 7;
  if (day > new Date(Date.UTC(year, month, 0)).getUTCDate()) day -= 7;
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/**
 * Copies another month's activities into this month, appended to whatever is already there, each
 * moved to the same weekday of the same week (see mapToMonth). Puesto/objetivos come along too when
 * this month has none.
 */
export async function cloneWorkPlan(
  db: Knex,
  vendedorId: string,
  from: { year: number; month: number },
  to: { year: number; month: number },
): Promise<{ copied: number }> {
  const source = await findPlan(db, vendedorId, from.year, from.month);
  if (!source) return { copied: 0 };
  const activities = ((await activitiesQuery(db, source.id)) as ActivityRow[]).map(toActivity);

  return db.transaction(async (trx) => {
    const targetId = await ensurePlan(trx, vendedorId, to.year, to.month);
    const target = (await trx(PLANS).where('id', targetId).select('puesto', 'objetivos').first()) as { puesto: string | null; objetivos: string | null };
    const header: Record<string, unknown> = {};
    if (!target.puesto && source.puesto) header.puesto = source.puesto;
    const t = parseHeader(target.objetivos);
    const src = parseHeader(source.objetivos);
    if (t.objetivos.length === 0 && !t.titulo && (src.objetivos.length > 0 || src.titulo)) header.objetivos = source.objetivos;
    if (Object.keys(header).length > 0) await trx(PLANS).where('id', targetId).update({ ...header, updated_at: new Date() });

    // Copied as a fresh plan: all planeada again (status columns take their defaults), whatever
    // happened to each activity in the source month.
    const rows = activities.map(({ id: _id, estado: _e, fuera_plan: _f, realizada_at: _r, visita_id: _v, ...activity }) => ({
      plan_id: targetId,
      ...activityValues({ ...activity, fecha: mapToMonth(activity.fecha, to.year, to.month) }),
    }));
    // 16 columns per row - SQL Server caps a statement at 2100 parameters.
    for (let i = 0; i < rows.length; i += 100) await trx(ACTIVITIES).insert(rows.slice(i, i + 100));
    return { copied: rows.length };
  });
}

/** Subsidiarias the vendedor has sold in - scopes the médico/hospital catalogs to their territory.
 * Empty for a vendedor with no sales yet (the catalogs are then not scoped). */
export async function getVendedorSubsidiarias(db: Knex, vendedorId: string): Promise<Set<string>> {
  const rows = (await db('netsuite_contracts')
    .where('custrecord_cryo_vendedor', vendedorId)
    .whereNotNull('custrecord_cryo_subsidiariacontrato')
    .distinct('custrecord_cryo_subsidiariacontrato as sub')) as Array<{ sub: string }>;
  return new Set(rows.map((r) => r.sub));
}

export interface CatalogOption {
  netsuite_id: string;
  nombre: string;
}

const CATALOG_LIMIT = 20;

function catalogSearch(db: Knex, table: string, subsidiaryColumn: string, q: string, subsidiarias: Set<string>): Knex.QueryBuilder {
  const qb = db(table).where('isinactive', 'F').whereNotNull('name').select('netsuite_id', 'name as nombre').orderBy('name').limit(CATALOG_LIMIT);
  for (const word of q.split(/\s+/).filter(Boolean)) qb.where('name', 'like', `%${word}%`);
  if (subsidiarias.size > 0) applySubsidiaryRestriction(qb, subsidiaryColumn, subsidiarias);
  return qb;
}

/** NetSuite médicos (customrecord médicos, synced to netsuite_medicos) matching every word of q. */
export async function searchMedicos(db: Knex, q: string, subsidiarias: Set<string>): Promise<CatalogOption[]> {
  return catalogSearch(db, 'netsuite_medicos', 'custrecord_cryo_subsidiariamedico', q, subsidiarias);
}

/** NetSuite hospitales (customrecord_cryo_arg_hospitales, synced to netsuite_hospitals). */
export async function searchHospitales(db: Knex, q: string, subsidiarias: Set<string>): Promise<CatalogOption[]> {
  return catalogSearch(db, 'netsuite_hospitals', 'custrecord_hospitales_subsidiria', q, subsidiarias);
}
