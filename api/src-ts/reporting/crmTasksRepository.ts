import type { Knex } from 'knex';
import { mexicoToday } from './asistenciaRepository';
import { ACTIVE_STAGES, STAGE_LABEL, type LeadVisibility, type Stage } from './crmLeadsRepository';
import { mexicoNowTime } from './salesVisitsRepository';
import { personName } from './salesWorkPlanRepository';

/**
 * CRM tasks (M3) - follow-ups on leads. A task is overdue when it's still pendiente and its date
 * and time already passed in Mexico City. "Sin tarea" = an open lead with no pending task.
 */

export const TASK_TYPES = ['Llamada', 'WhatsApp', 'Cita presencial', 'Cita digital', 'Correo', 'Videollamada'] as const;
export const TASK_RESULTS = ['Contactado', 'No contestó', 'Pidió llamar después', 'Información enviada', 'Cita agendada', 'Sin interés'] as const;
/** Types that count as a contact attempt for the Marketing report's classification. */
export const ATTEMPT_TYPES = ['Llamada', 'WhatsApp'];

export type TaskState = 'pendiente' | 'hecha' | 'cancelada';

export interface CrmTask {
  id: number;
  lead_id: number;
  folio: string;
  lead_nombre: string;
  lead_etapa: Stage;
  owner_vendedor_id: string | null;
  owner_nombre: string | null;
  tipo: string;
  fecha: string;
  hora: string;
  nota: string | null;
  estado: TaskState;
  resultado: string | null;
  comentario: string | null;
  asignada_por_nombre: string | null;
  asignada_por_email: string | null;
  completed_at: string | null;
  vencida: boolean;
}

export function nowMx(): { today: string; hhmm: string } {
  return { today: mexicoToday(), hhmm: mexicoNowTime() };
}

/** Raw SQL condition: pending task whose date/time already passed (Mexico City). */
export function overdueCondition(db: Knex, alias = 'T'): Knex.Raw {
  const { today, hhmm } = nowMx();
  return db.raw(`(${alias}.estado = 'pendiente' AND (${alias}.fecha < ? OR (${alias}.fecha = ? AND ${alias}.hora < ?)))`, [today, today, hhmm]);
}

function isOverdue(t: { estado: string; fecha: string; hora: string }): boolean {
  const { today, hhmm } = nowMx();
  return t.estado === 'pendiente' && (t.fecha < today || (t.fecha === today && t.hora < hhmm));
}

/** Tasks the caller sees: assigned to someone in their scope, or on a lead owned by someone in it. */
function applyVisibility(qb: Knex.QueryBuilder, vis: LeadVisibility): Knex.QueryBuilder {
  if (vis.vendedorIds === null) return qb;
  const ids = vis.vendedorIds;
  return qb.where((w) => {
    if (ids.length) w.whereIn('T.owner_vendedor_id', ids).orWhereIn('L.owner_vendedor_id', ids);
    else w.whereRaw('1 = 0');
  });
}

function taskSelect(db: Knex, qb: Knex.QueryBuilder): Knex.QueryBuilder {
  return qb
    .join('crm_leads as L', 'L.id', 'T.lead_id')
    .leftJoin('netsuite_employees as E', 'E.netsuite_id', 'T.owner_vendedor_id')
    .select(
      'T.id',
      'T.lead_id',
      'L.folio',
      'L.t1_nombre as lead_nombre',
      'L.etapa as lead_etapa',
      'T.owner_vendedor_id',
      'E.entityid as owner_entityid',
      'T.tipo',
      'T.hora',
      'T.nota',
      'T.estado',
      'T.resultado',
      'T.comentario',
      'T.asignada_por_nombre',
      'T.asignada_por_email',
    )
    .select(db.raw('CONVERT(varchar(10), T.fecha, 23) as fecha'))
    .select(db.raw('CONVERT(varchar(19), T.completed_at, 120) as completed_at'));
}

type RawTask = Omit<CrmTask, 'owner_nombre' | 'vencida'> & { owner_entityid: string | null };

function toTask(r: RawTask): CrmTask {
  const { owner_entityid, ...rest } = r;
  return { ...rest, owner_nombre: owner_entityid ? personName(owner_entityid) : null, vencida: isOverdue(r) };
}

export async function listLeadTasks(db: Knex, leadId: number): Promise<CrmTask[]> {
  const rows = (await taskSelect(db, db('crm_tasks as T').where('T.lead_id', leadId)).orderBy('T.fecha', 'desc').orderBy('T.hora', 'desc').orderBy('T.id', 'desc')) as RawTask[];
  return rows.map(toTask);
}

export async function getTask(db: Knex, id: number): Promise<(CrmTask & { lead_owner: string | null; lead_created_by_email: string | null }) | undefined> {
  const row = (await taskSelect(db, db('crm_tasks as T').where('T.id', id)).select('L.owner_vendedor_id as lead_owner', 'L.created_by_email as lead_created_by_email').first()) as
    | (RawTask & { lead_owner: string | null; lead_created_by_email: string | null })
    | undefined;
  return row ? { ...toTask(row), lead_owner: row.lead_owner, lead_created_by_email: row.lead_created_by_email } : undefined;
}

export interface TaskInput {
  leadId: number;
  owner: string | null;
  tipo: string;
  fecha: string;
  hora: string;
  nota: string | null;
  by: { email: string | null; name: string | null };
}

export async function createTask(db: Knex, t: TaskInput): Promise<number> {
  const [row] = await db('crm_tasks')
    .insert({
      lead_id: t.leadId,
      owner_vendedor_id: t.owner,
      tipo: t.tipo,
      fecha: t.fecha,
      hora: t.hora,
      nota: t.nota,
      estado: 'pendiente',
      asignada_por_email: t.by.email,
      asignada_por_nombre: t.by.name,
    })
    .returning('id');
  return typeof row === 'object' ? row.id : row;
}

export async function finishTask(db: Knex, id: number, f: { resultado: string; comentario: string | null; by: string | null }): Promise<void> {
  await db('crm_tasks')
    .where({ id, estado: 'pendiente' })
    .update({ estado: 'hecha', resultado: f.resultado, comentario: f.comentario, completed_at: new Date(), completed_by_email: f.by, updated_at: new Date() });
}

/** When a lead is cancelled or sold, its pending tasks go with it. */
export async function cancelPendingTasks(db: Knex, leadId: number, motivo: string): Promise<number> {
  return db('crm_tasks').where({ lead_id: leadId, estado: 'pendiente' }).update({ estado: 'cancelada', resultado: motivo, updated_at: new Date() });
}

/** When a lead is reassigned, its pending tasks move to the new owner. */
export async function movePendingTasks(db: Knex, leadIds: number[], owner: string | null): Promise<void> {
  for (let i = 0; i < leadIds.length; i += 1000) {
    await db('crm_tasks').whereIn('lead_id', leadIds.slice(i, i + 1000)).andWhere('estado', 'pendiente').update({ owner_vendedor_id: owner, updated_at: new Date() });
  }
}

export interface TaskBoard {
  vencidas: CrmTask[];
  hoy: CrmTask[];
  proximas: CrmTask[];
  hechas_hoy: number;
}

const BOARD_LIMIT = 300;

/** Pending tasks split in vencidas / hoy / próximas (+ how many were done today). */
export async function getTaskBoard(db: Knex, vis: LeadVisibility, owner?: string): Promise<TaskBoard> {
  const { today } = nowMx();
  const base = () => {
    const qb = applyVisibility(taskSelect(db, db('crm_tasks as T')), vis);
    if (owner === 'bandeja') qb.whereNull('T.owner_vendedor_id');
    else if (owner) qb.where('T.owner_vendedor_id', owner);
    return qb;
  };
  const [vencidas, hoy, proximas, hechas] = await Promise.all([
    base().where(overdueCondition(db)).orderBy('T.fecha').orderBy('T.hora').limit(BOARD_LIMIT) as Promise<RawTask[]>,
    base().where({ 'T.estado': 'pendiente', 'T.fecha': today }).orderBy('T.hora').limit(BOARD_LIMIT) as Promise<RawTask[]>,
    base().where('T.estado', 'pendiente').andWhere('T.fecha', '>', today).orderBy('T.fecha').orderBy('T.hora').limit(BOARD_LIMIT) as Promise<RawTask[]>,
    applyVisibility(db('crm_tasks as T').join('crm_leads as L', 'L.id', 'T.lead_id'), vis)
      .modify((qb) => {
        if (owner === 'bandeja') qb.whereNull('T.owner_vendedor_id');
        else if (owner) qb.where('T.owner_vendedor_id', owner);
      })
      .where('T.estado', 'hecha')
      .andWhereRaw('CAST(T.completed_at as date) = ?', [today])
      .count({ n: '*' })
      .first() as Promise<{ n: number | string } | undefined>,
  ]);
  const venc = vencidas.map(toTask);
  const vencIds = new Set(venc.map((t) => t.id));
  return {
    vencidas: venc,
    // Today's tasks whose time already passed are in vencidas.
    hoy: hoy.map(toTask).filter((t) => !vencIds.has(t.id)),
    proximas: proximas.map(toTask),
    hechas_hoy: Number(hechas?.n ?? 0),
  };
}

export interface CalendarItem {
  kind: 'tarea' | 'plan';
  id: number;
  fecha: string;
  hora: string | null;
  titulo: string;
  detalle: string | null;
  estado: string;
  vencida: boolean;
  owner_vendedor_id: string | null;
  owner_nombre: string | null;
  lead_id: number | null;
}

/** Tasks (not cancelled) and Plan de trabajo activities between two dates, for the calendar. */
export async function getCalendar(db: Knex, vis: LeadVisibility, from: string, to: string, owner?: string): Promise<CalendarItem[]> {
  const tasksQ = applyVisibility(taskSelect(db, db('crm_tasks as T')), vis).whereNot('T.estado', 'cancelada').andWhere('T.fecha', '>=', from).andWhere('T.fecha', '<=', to);
  if (owner === 'bandeja') tasksQ.whereNull('T.owner_vendedor_id');
  else if (owner) tasksQ.where('T.owner_vendedor_id', owner);

  const planQ = db('sales_work_plan_activities as A')
    .join('sales_work_plans as P', 'P.id', 'A.plan_id')
    .leftJoin('netsuite_employees as E', 'E.netsuite_id', 'P.vendedor_id')
    .whereNot('A.estado', 'cancelada')
    .andWhere('A.fecha', '>=', from)
    .andWhere('A.fecha', '<=', to)
    .select('A.id', 'A.hora', 'A.tipo', 'A.medico_nombre', 'A.hospital_nombre', 'A.evento_nombre', 'A.sede', 'A.estado', 'A.fuera_plan', 'P.vendedor_id', 'E.entityid')
    .select(db.raw('CONVERT(varchar(10), A.fecha, 23) as fecha'));
  if (owner && owner !== 'bandeja') planQ.where('P.vendedor_id', owner);
  else if (owner === 'bandeja') planQ.whereRaw('1 = 0');
  else if (vis.vendedorIds !== null) {
    if (vis.vendedorIds.length) planQ.whereIn('P.vendedor_id', vis.vendedorIds);
    else planQ.whereRaw('1 = 0');
  }

  const [tasks, plan] = await Promise.all([
    tasksQ.limit(3000) as Promise<RawTask[]>,
    planQ.limit(3000) as Promise<Array<{ id: number; hora: string | null; tipo: string; medico_nombre: string | null; hospital_nombre: string | null; evento_nombre: string | null; sede: string | null; estado: string; fuera_plan: boolean | number; vendedor_id: string; entityid: string | null; fecha: string }>>,
  ]);
  const items: CalendarItem[] = [
    ...tasks.map(toTask).map((t) => ({
      kind: 'tarea' as const,
      id: t.id,
      fecha: t.fecha,
      hora: t.hora,
      titulo: `${t.tipo} · ${t.lead_nombre}`,
      detalle: `${t.folio} · ${STAGE_LABEL[t.lead_etapa] ?? t.lead_etapa}${t.nota ? ` · ${t.nota}` : ''}`,
      estado: t.estado,
      vencida: t.vencida,
      owner_vendedor_id: t.owner_vendedor_id,
      owner_nombre: t.owner_nombre,
      lead_id: t.lead_id,
    })),
    ...plan.map((a) => ({
      kind: 'plan' as const,
      id: a.id,
      fecha: a.fecha,
      hora: a.hora,
      titulo: `${a.tipo} · ${a.tipo === 'Visita médica' ? a.medico_nombre || a.hospital_nombre || '' : a.evento_nombre || ''}`,
      detalle: a.tipo === 'Visita médica' ? a.hospital_nombre : a.sede,
      estado: a.estado,
      vencida: a.estado === 'planeada' && a.fecha < mexicoToday(),
      owner_vendedor_id: a.vendedor_id,
      owner_nombre: a.entityid ? personName(a.entityid) : null,
      lead_id: null,
    })),
  ];
  return items.sort((a, b) => `${a.fecha}${a.hora ?? '99'}`.localeCompare(`${b.fecha}${b.hora ?? '99'}`));
}

export interface CrmAlerts {
  /** Open leads captured more than 24 h ago that never had a task. */
  sin_tarea_24h: Array<{ id: number; folio: string; nombre: string; owner_nombre: string | null; created_at: string; canal: string | null }>;
  /** Open leads without a pending task (any age). */
  sin_tarea: number;
  vencidas: number;
  /** Overdue tasks per owner (gerente / Callcenter view). */
  vencidas_por_asesor: Array<{ owner_vendedor_id: string | null; owner_nombre: string | null; vencidas: number }>;
}

function applyLeadVisibility(qb: Knex.QueryBuilder, vis: LeadVisibility): Knex.QueryBuilder {
  if (vis.vendedorIds === null) return qb;
  const ids = vis.vendedorIds;
  return qb.where((w) => {
    if (ids.length) w.whereIn('L.owner_vendedor_id', ids);
    else w.whereRaw('1 = 0');
  });
}

export async function getAlerts(db: Knex, vis: LeadVisibility): Promise<CrmAlerts> {
  const noTaskEver = (qb: Knex.QueryBuilder) => qb.whereNotExists(db('crm_tasks as X').whereRaw('X.lead_id = L.id').select(db.raw('1')));
  const noPending = (qb: Knex.QueryBuilder) => qb.whereNotExists(db('crm_tasks as X').whereRaw('X.lead_id = L.id').andWhere('X.estado', 'pendiente').select(db.raw('1')));
  const [sin24, sinTarea, venc, porAsesor] = await Promise.all([
    noTaskEver(applyLeadVisibility(db('crm_leads as L'), vis))
      .whereIn('L.etapa', ACTIVE_STAGES)
      .andWhereRaw('L.created_at <= DATEADD(hour, -24, GETDATE())')
      .leftJoin('netsuite_employees as E', 'E.netsuite_id', 'L.owner_vendedor_id')
      .leftJoin('crm_catalog as C', 'C.id', 'L.canal_id')
      .orderBy('L.created_at')
      .limit(200)
      .select('L.id', 'L.folio', 'L.t1_nombre as nombre', 'E.entityid', 'C.nombre as canal')
      .select(db.raw('CONVERT(varchar(19), L.created_at, 120) as created_at')) as Promise<Array<{ id: number; folio: string; nombre: string; entityid: string | null; canal: string | null; created_at: string }>>,
    noPending(applyLeadVisibility(db('crm_leads as L'), vis)).whereIn('L.etapa', ACTIVE_STAGES).count({ n: '*' }).first() as Promise<{ n: number | string } | undefined>,
    applyVisibility(db('crm_tasks as T').join('crm_leads as L', 'L.id', 'T.lead_id'), vis).where(overdueCondition(db)).count({ n: '*' }).first() as Promise<{ n: number | string } | undefined>,
    applyVisibility(db('crm_tasks as T').join('crm_leads as L', 'L.id', 'T.lead_id'), vis)
      .leftJoin('netsuite_employees as E', 'E.netsuite_id', 'T.owner_vendedor_id')
      .where(overdueCondition(db))
      .groupBy('T.owner_vendedor_id', 'E.entityid')
      .select('T.owner_vendedor_id', 'E.entityid')
      .count({ n: '*' }) as Promise<Array<{ owner_vendedor_id: string | null; entityid: string | null; n: number | string }>>,
  ]);
  return {
    sin_tarea_24h: sin24.map(({ entityid, ...r }) => ({ ...r, owner_nombre: entityid ? personName(entityid) : null })),
    sin_tarea: Number(sinTarea?.n ?? 0),
    vencidas: Number(venc?.n ?? 0),
    vencidas_por_asesor: porAsesor
      .map((r) => ({ owner_vendedor_id: r.owner_vendedor_id, owner_nombre: r.entityid ? personName(r.entityid) : null, vencidas: Number(r.n) }))
      .sort((a, b) => b.vencidas - a.vencidas),
  };
}

/** Closed contact attempts (llamada / WhatsApp) per lead - the Marketing report's "intentos". */
export async function countAttemptsByLead(db: Knex, leadIds: number[]): Promise<Map<number, number>> {
  const out = new Map<number, number>();
  for (let i = 0; i < leadIds.length; i += 1000) {
    const rows = (await db('crm_tasks')
      .whereIn('lead_id', leadIds.slice(i, i + 1000))
      .andWhere('estado', 'hecha')
      .whereIn('tipo', ATTEMPT_TYPES)
      .groupBy('lead_id')
      .select('lead_id')
      .count({ n: '*' })) as Array<{ lead_id: number; n: number | string }>;
    rows.forEach((r) => out.set(r.lead_id, Number(r.n)));
  }
  return out;
}
