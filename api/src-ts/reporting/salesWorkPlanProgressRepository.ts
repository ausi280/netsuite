import type { Knex } from 'knex';
import { mexicoToday } from './asistenciaRepository';
import { getVentas, nameKey, resolveToNetSuiteName } from './comercialVentasRepository';
import { countVisitsByVendedor } from './salesVisitsRepository';
import { countLeadsByOwner } from './crmLeadsRepository';
import { VISIT_TYPE, getVentaObjetivos, type VentaObjetivos } from './salesWorkPlanRepository';

/**
 * Metas and cumplimiento for the Plan de trabajo.
 *
 * Metas: visitas médicas and prospectos per month are numbers the gerencia sets in sales_goals - a
 * row applies from its month on until a later one replaces it, so it stays fixed month after month
 * and past months keep the meta they had. The venta meta is not captured: it's the vendedor's
 * niveles (first tier with IVA, see getVentaObjetivos).
 *
 * Real:
 *  - Visitas = visits registered in the month (sales_visits - signature + location).
 *  - Prospectos = prospects captured in the month in the legacy CRM (Cryo.dbo.Prospecto, by its
 *    owning vendedor) plus the leads captured in the new CRM (crm_leads, by owner) - both run side
 *    by side during the transition.
 *  - Venta = the Reporte Comercial's sales for the month (getVentas: CryoWeb core contracts +
 *    NetSuite genética), matched to the vendedor by name the same way that report does.
 * Prospectos and venta come from the legacy database; if it can't be reached they come back null
 * (shown as "sin dato") instead of failing the whole plan.
 */

export interface SalesGoal {
  visitas: number;
  prospectos: number;
  /** Month this meta applies from. */
  desde_year: number;
  desde_month: number;
  set_by: string | null;
  updated_at: string;
}

export interface MetaProgress {
  meta: number | null;
  real: number | null;
}

export interface PlanProgress {
  visitas: MetaProgress & { planeadas: number };
  prospectos: MetaProgress;
  venta_core: MetaProgress;
  venta_genetica: MetaProgress;
}

interface GoalRow {
  vendedor_id: string;
  year: number;
  month: number;
  visitas: number;
  prospectos: number;
  set_by: string | null;
  updated_at: Date | string;
}

const ym = (year: number, month: number) => year * 100 + month;
const monthRange = (year: number, month: number) => {
  const from = `${year}-${String(month).padStart(2, '0')}-01`;
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return { from, to: `${year}-${String(month).padStart(2, '0')}-${String(last).padStart(2, '0')}` };
};

function toGoal(r: GoalRow): SalesGoal {
  return {
    visitas: Number(r.visitas),
    prospectos: Number(r.prospectos),
    desde_year: r.year,
    desde_month: r.month,
    set_by: r.set_by,
    updated_at: r.updated_at instanceof Date ? r.updated_at.toISOString() : String(r.updated_at),
  };
}

/** The meta in force for each vendedor in that month (latest row at or before it). */
export async function getGoalsFor(db: Knex, vendedorIds: string[], year: number, month: number): Promise<Map<string, SalesGoal>> {
  const out = new Map<string, SalesGoal>();
  for (let i = 0; i < vendedorIds.length; i += 1000) {
    const rows = (await db('sales_goals')
      .whereIn('vendedor_id', vendedorIds.slice(i, i + 1000))
      .andWhereRaw('year * 100 + month <= ?', [ym(year, month)])
      .orderBy('vendedor_id')
      .orderByRaw('year * 100 + month DESC')
      .select('vendedor_id', 'year', 'month', 'visitas', 'prospectos', 'set_by', 'updated_at')) as GoalRow[];
    for (const r of rows) if (!out.has(r.vendedor_id)) out.set(r.vendedor_id, toGoal(r));
  }
  return out;
}

/** Earlier metas, newest first - for the gerente's "historial". */
export async function getGoalHistory(db: Knex, vendedorId: string, limit = 6): Promise<SalesGoal[]> {
  const rows = (await db('sales_goals')
    .where('vendedor_id', vendedorId)
    .orderByRaw('year * 100 + month DESC')
    .limit(limit)
    .select('vendedor_id', 'year', 'month', 'visitas', 'prospectos', 'set_by', 'updated_at')) as GoalRow[];
  return rows.map(toGoal);
}

/** Sets the meta from that month on (replacing one already set for that same month). */
export async function saveGoal(db: Knex, vendedorId: string, year: number, month: number, goal: { visitas: number; prospectos: number }, by: string | null): Promise<void> {
  const existing = await db('sales_goals').where({ vendedor_id: vendedorId, year, month }).first('id');
  if (existing) {
    await db('sales_goals').where('id', existing.id).update({ ...goal, set_by: by, updated_at: new Date() });
  } else {
    await db('sales_goals').insert({ vendedor_id: vendedorId, year, month, ...goal, set_by: by });
  }
}

/** Prospects captured per legacy vendedor name in the month, re-keyed to the given NetSuite
 * employees (entityid) by nameKey, like the Reporte Comercial. */
async function prospectosByVendedor(legacyDb: Knex, entityids: Map<string, string>, year: number, month: number): Promise<Map<string, number>> {
  const { from } = monthRange(year, month);
  const next = month === 12 ? `${year + 1}-01-01` : `${year}-${String(month + 1).padStart(2, '0')}-01`;
  const rows = (await legacyDb('Cryo.dbo.Prospecto as p')
    .innerJoin('Cryo.dbo.Vendedor as v', 'v.ID_Vendedor', 'p.ID_Vendedor')
    .where('p.FechaCaptura', '>=', from)
    .andWhere('p.FechaCaptura', '<', next)
    .groupBy('v.Nombre')
    .select('v.Nombre as nombre')
    .count({ n: '*' })) as Array<{ nombre: string | null; n: number | string }>;
  return matchByName(entityids, rows.map((r) => ({ name: r.nombre, value: Number(r.n) })));
}

/** Sums `value` per vendedor id, resolving each legacy name to one of `entityids` (id -> entityid). */
function matchByName(entityids: Map<string, string>, items: Array<{ name: string | null; value: number }>): Map<string, number> {
  const byKey = new Map<string, string>();
  for (const [id, entityid] of entityids) byKey.set(nameKey(entityid), id);
  const names = [...entityids.values()];
  const out = new Map<string, number>();
  for (const item of items) {
    if (!item.name) continue;
    const id = byKey.get(nameKey(resolveToNetSuiteName(item.name, names)));
    if (id) out.set(id, (out.get(id) ?? 0) + item.value);
  }
  return out;
}

async function ventasByVendedor(db: Knex, legacyDb: Knex, entityids: Map<string, string>, year: number, month: number): Promise<{ core: Map<string, number>; genetica: Map<string, number> }> {
  const { from, to } = monthRange(year, month);
  const { rows } = await getVentas(db, legacyDb, from, to, null);
  return {
    core: matchByName(entityids, rows.map((r) => ({ name: r.ejecutivo, value: r.core_monto }))),
    genetica: matchByName(entityids, rows.map((r) => ({ name: r.ejecutivo, value: r.genetica_monto }))),
  };
}

async function entityidsOf(db: Knex, vendedorIds: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (let i = 0; i < vendedorIds.length; i += 1000) {
    const rows = (await db('netsuite_employees').whereIn('netsuite_id', vendedorIds.slice(i, i + 1000)).select('netsuite_id', 'entityid')) as Array<{ netsuite_id: string; entityid: string | null }>;
    rows.forEach((r) => r.entityid && out.set(r.netsuite_id, r.entityid));
  }
  return out;
}

async function plannedVisitsByVendedor(db: Knex, vendedorIds: string[], year: number, month: number): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  for (let i = 0; i < vendedorIds.length; i += 1000) {
    const rows = (await db('sales_work_plan_activities as A')
      .join('sales_work_plans as P', 'P.id', 'A.plan_id')
      .whereIn('P.vendedor_id', vendedorIds.slice(i, i + 1000))
      .andWhere({ 'P.year': year, 'P.month': month, 'A.tipo': VISIT_TYPE })
      .andWhereNot('A.estado', 'cancelada')
      .groupBy('P.vendedor_id')
      .select('P.vendedor_id')
      .count({ n: '*' })) as Array<{ vendedor_id: string; n: number | string }>;
    rows.forEach((r) => out.set(r.vendedor_id, Number(r.n)));
  }
  return out;
}

export interface ProgressBundle {
  progress: Map<string, PlanProgress>;
  goals: Map<string, SalesGoal>;
  /** False when the legacy CRM couldn't be read - prospectos/venta real come back null. */
  legacyOk: boolean;
}

/** Metas vs real for every vendedor in one pass (one legacy round trip for the whole team). */
export async function getProgress(db: Knex, legacyDb: Knex, vendedorIds: string[], year: number, month: number, ventas: Map<string, VentaObjetivos>): Promise<ProgressBundle> {
  const [goals, visits, planned, entityids, crmLeads] = await Promise.all([
    getGoalsFor(db, vendedorIds, year, month),
    countVisitsByVendedor(db, vendedorIds, year, month),
    plannedVisitsByVendedor(db, vendedorIds, year, month),
    entityidsOf(db, vendedorIds),
    countLeadsByOwner(db, vendedorIds, year, month),
  ]);

  // A month that hasn't started has no real figures to look up.
  const started = `${year}-${String(month).padStart(2, '0')}-01` <= mexicoToday();
  let legacyOk = true;
  let prospectos = new Map<string, number>();
  let venta: { core: Map<string, number>; genetica: Map<string, number> } = { core: new Map(), genetica: new Map() };
  if (started && entityids.size > 0) {
    try {
      [prospectos, venta] = await Promise.all([prospectosByVendedor(legacyDb, entityids, year, month), ventasByVendedor(db, legacyDb, entityids, year, month)]);
    } catch (error) {
      console.error('work plan progress: legacy CRM unavailable', error);
      legacyOk = false;
    }
  }

  const progress = new Map<string, PlanProgress>();
  for (const id of vendedorIds) {
    const goal = goals.get(id);
    const objetivos = ventas.get(id);
    const real = (m: Map<string, number>) => (legacyOk ? (started ? m.get(id) ?? 0 : 0) : null);
    progress.set(id, {
      visitas: { meta: goal ? goal.visitas : null, real: visits.get(id) ?? 0, planeadas: planned.get(id) ?? 0 },
      // Both CRMs while they run side by side: legacy prospects + new-CRM leads captured this month.
      prospectos: { meta: goal ? goal.prospectos : null, real: legacyOk ? (started ? (prospectos.get(id) ?? 0) + (crmLeads.get(id) ?? 0) : 0) : null },
      venta_core: { meta: objetivos?.core ?? null, real: real(venta.core) },
      venta_genetica: { meta: objetivos?.genetica ?? null, real: real(venta.genetica) },
    });
  }
  return { progress, goals, legacyOk };
}

export async function getVentaObjetivosFor(db: Knex, vendedorIds: string[]): Promise<Map<string, VentaObjetivos>> {
  const out = new Map<string, VentaObjetivos>();
  // getVentaObjetivos reads all tiers once per call - fine for a team (tens of vendedores).
  await Promise.all(vendedorIds.map(async (id) => out.set(id, await getVentaObjetivos(db, id))));
  return out;
}

export interface TeamPlanRow {
  vendedor_id: string;
  nombre: string;
  plan_id: number | null;
  aprobacion_at: string | null;
  aprobado_por_nombre: string | null;
  /** Vendedor changes since the last approval - approval withdrawn until the gerencia approves them. */
  cambios_desde_aprobacion: number;
  actividades: number;
  otras_actividades: number;
  /** Planned visits whose day passed without being registered. */
  visitas_vencidas: number;
  goal: SalesGoal | null;
  progress: PlanProgress;
}

/** One row per vendedor for the gerente's team view. */
export async function getTeamPlans(
  db: Knex,
  legacyDb: Knex,
  vendedores: Array<{ netsuite_id: string; nombre: string }>,
  year: number,
  month: number,
): Promise<{ rows: TeamPlanRow[]; legacyOk: boolean }> {
  const ids = vendedores.map((v) => v.netsuite_id);
  const today = mexicoToday();
  const [ventas, planRows] = await Promise.all([
    getVentaObjetivosFor(db, ids),
    (async () => {
      const out: Array<{ id: number; vendedor_id: string; aprobado_at: string | null; aprobado_por_nombre: string | null; cambios: number; actividades: number; otras: number; vencidas: number }> = [];
      for (let i = 0; i < ids.length; i += 1000) {
        const rows = (await db('sales_work_plans as P')
          .leftJoin('sales_work_plan_activities as A', 'A.plan_id', 'P.id')
          .whereIn('P.vendedor_id', ids.slice(i, i + 1000))
          .andWhere({ 'P.year': year, 'P.month': month })
          .groupBy('P.id', 'P.vendedor_id', 'P.aprobado_at', 'P.aprobado_por_nombre', 'P.cambios_desde_aprobacion')
          .select('P.id', 'P.vendedor_id', 'P.aprobado_por_nombre', 'P.cambios_desde_aprobacion as cambios')
          .select(db.raw('CONVERT(varchar(19), P.aprobado_at, 120) as aprobado_at'))
          .select(db.raw("SUM(CASE WHEN A.id IS NOT NULL AND A.estado <> 'cancelada' THEN 1 ELSE 0 END) as actividades"))
          .select(db.raw("SUM(CASE WHEN A.id IS NOT NULL AND A.estado <> 'cancelada' AND A.tipo <> ? THEN 1 ELSE 0 END) as otras", [VISIT_TYPE]))
          .select(db.raw("SUM(CASE WHEN A.tipo = ? AND A.estado = 'planeada' AND A.fecha < ? THEN 1 ELSE 0 END) as vencidas", [VISIT_TYPE, today]))) as Array<{
          id: number;
          vendedor_id: string;
          aprobado_at: string | null;
          aprobado_por_nombre: string | null;
          cambios: number | string;
          actividades: number | string;
          otras: number | string;
          vencidas: number | string;
        }>;
        rows.forEach((r) => out.push({ ...r, cambios: Number(r.cambios), actividades: Number(r.actividades), otras: Number(r.otras), vencidas: Number(r.vencidas) }));
      }
      return out;
    })(),
  ]);
  const { progress, goals, legacyOk } = await getProgress(db, legacyDb, ids, year, month, ventas);
  const plans = new Map(planRows.map((p) => [p.vendedor_id, p]));

  const rows = vendedores.map((v) => {
    const p = plans.get(v.netsuite_id);
    return {
      vendedor_id: v.netsuite_id,
      nombre: v.nombre,
      plan_id: p?.id ?? null,
      aprobacion_at: p?.aprobado_at ?? null,
      aprobado_por_nombre: p?.aprobado_por_nombre ?? null,
      cambios_desde_aprobacion: p?.cambios ?? 0,
      actividades: p?.actividades ?? 0,
      otras_actividades: p?.otras ?? 0,
      visitas_vencidas: p?.vencidas ?? 0,
      goal: goals.get(v.netsuite_id) ?? null,
      progress: progress.get(v.netsuite_id) as PlanProgress,
    };
  });
  return { rows, legacyOk };
}
