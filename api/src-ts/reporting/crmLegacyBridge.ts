import type { Knex } from 'knex';
import { nameKey, resolveToNetSuiteName } from './comercialVentasRepository';
import { ATTEMPT_TYPES, nowMx } from './crmTasksRepository';
import { personName } from './salesWorkPlanRepository';

/**
 * Bridges the new CRM (crm_leads / crm_tasks) into the reports that were built on the legacy
 * Cryo.dbo CRM, while both run side by side: Comercial (tareas per prospecto), Tareas vencidas and
 * Marketing (lead classification). Each returns new-CRM data in the shape those reports already use.
 *
 * Vendedores: legacy reports key people by Cryo.dbo.Vendedor.ID_Vendedor. A new-CRM owner (NetSuite
 * employee) is matched to their legacy vendedor by name (same matching as the Reporte Comercial),
 * so the same person isn't split in two; with no legacy match they get a negative pseudo id.
 */

export interface LegacyVendedor {
  id: number;
  nombre: string;
}

/** owner netsuite_id -> legacy vendedor (or a pseudo one). */
export async function mapOwnersToLegacy(db: Knex, legacyDb: Knex, ownerIds: string[]): Promise<Map<string, LegacyVendedor>> {
  const out = new Map<string, LegacyVendedor>();
  if (ownerIds.length === 0) return out;
  const employees = (await db('netsuite_employees').whereIn('netsuite_id', ownerIds).select('netsuite_id', 'entityid')) as Array<{ netsuite_id: string; entityid: string | null }>;
  const nsNames = employees.map((e) => e.entityid).filter((n): n is string => Boolean(n));
  let byNsKey = new Map<string, LegacyVendedor>();
  try {
    const legacy = (await legacyDb('Cryo.dbo.Vendedor').whereIn('ID_Empresa', [1, 2, 3]).orderBy('Activo', 'desc').select('ID_Vendedor as id', 'Nombre as nombre')) as Array<{ id: number; nombre: string | null }>;
    byNsKey = new Map();
    for (const v of legacy) {
      if (!v.nombre) continue;
      const ns = resolveToNetSuiteName(v.nombre, nsNames);
      if (ns === v.nombre && !nsNames.includes(ns)) continue; // no NetSuite match
      const key = nameKey(ns);
      if (!byNsKey.has(key)) byNsKey.set(key, { id: v.id, nombre: v.nombre });
    }
  } catch (error) {
    console.error('crm bridge: legacy vendedores unavailable', error);
  }
  for (const e of employees) {
    const match = e.entityid ? byNsKey.get(nameKey(e.entityid)) : undefined;
    out.set(e.netsuite_id, match ?? { id: -Number(e.netsuite_id) || -1, nombre: e.entityid ? personName(e.entityid).toUpperCase() : e.netsuite_id });
  }
  return out;
}

/** Callcenter queue as a pseudo vendedor. */
export const BANDEJA: LegacyVendedor = { id: -999999, nombre: 'BANDEJA CALLCENTER' };

// ---------------------------------------------------------------- Comercial

export interface CrmComercialRow {
  owner: string | null;
  anio: number;
  mes: number;
  activo: boolean;
  es_online: number;
  tareas: number;
}

/** One row per new-CRM lead captured in the range: owner, month, open, online, task count. */
export async function crmComercialRows(db: Knex, from: string, to: string): Promise<CrmComercialRow[]> {
  const rows = (await db('crm_leads as L')
    .leftJoin('crm_catalog as TC', 'TC.id', 'L.tipo_canal_id')
    .where('L.fecha_alta', '>=', from)
    .andWhere('L.fecha_alta', '<=', to)
    .select('L.owner_vendedor_id as owner', 'L.etapa', 'TC.digital')
    .select(db.raw('YEAR(L.fecha_alta) as anio'), db.raw('MONTH(L.fecha_alta) as mes'))
    .select(db.raw('(SELECT COUNT(*) FROM crm_tasks X WHERE X.lead_id = L.id) as tareas'))) as Array<{
    owner: string | null;
    etapa: string;
    digital: boolean | number | null;
    anio: number;
    mes: number;
    tareas: number | string;
  }>;
  return rows.map((r) => ({
    owner: r.owner,
    anio: r.anio,
    mes: r.mes,
    activo: ['lead', 'contacto', 'accion', 'persuasion', 'cierre'].includes(r.etapa),
    es_online: r.digital ? 1 : 0,
    tareas: Number(r.tareas),
  }));
}

// ---------------------------------------------------------------- Tareas vencidas

export interface CrmOverdueTask {
  task_id: number;
  lead_id: number;
  folio: string;
  tipo: string;
  fecha: string;
  nota: string | null;
  owner: string | null;
  madre: string;
  padre: string | null;
  telefonos: string | null;
}

/**
 * Same notion as the legacy report: each lead's LATEST task, when it's overdue and still not done
 * (here: pendiente with its date/time passed), by the task's date within the range.
 */
export async function crmOverdueTasks(db: Knex, from: string, to: string): Promise<CrmOverdueTask[]> {
  const { today, hhmm } = nowMx();
  const rows = (await db('crm_tasks as T')
    .join('crm_leads as L', 'L.id', 'T.lead_id')
    .where('T.estado', 'pendiente')
    .andWhere((w) => w.where('T.fecha', '<', today).orWhere((w2) => w2.where('T.fecha', today).andWhere('T.hora', '<', hhmm)))
    .andWhere('T.fecha', '>=', from)
    .andWhere('T.fecha', '<=', to)
    .whereNotExists(db('crm_tasks as T2').whereRaw('T2.lead_id = T.lead_id').andWhereRaw('T2.id > T.id').select(db.raw('1')))
    .orderBy('T.fecha')
    .orderBy('T.hora')
    .select('T.id as task_id', 'T.lead_id', 'L.folio', 'T.tipo', 'T.nota', 'T.owner_vendedor_id as owner', 'L.t1_nombre as madre', 'L.t2_nombre as padre')
    .select(db.raw('CONVERT(varchar(10), T.fecha, 23) as fecha'))
    .select(
      db.raw(
        "(SELECT STRING_AGG(P.tipo + ' ' + P.telefono, ' ') FROM crm_lead_phones P WHERE P.lead_id = L.id) as telefonos",
      ),
    )) as CrmOverdueTask[];
  return rows;
}

// ---------------------------------------------------------------- Marketing

/** Legacy Etapa.Avance equivalents. Marketing only asks whether a lead got past the initial contact
 * (avance > 20): a new-CRM lead is calificado - and so somebody talked to it - from Contacto on. */
const AVANCE: Record<string, number> = { lead: 20, contacto: 30, accion: 40, persuasion: 60, cierre: 100, venta: 100, no_calificado: 0, baja: 0 };
/** Marketing covers the 3 Mexican cord-blood brands - FCells / Renew are another business. */
const OUT_OF_MARKETING = ['FCells', 'Renew'];

export interface CrmLeadFacts {
  id: number;
  folio: string;
  anio: number;
  mes: number;
  fecha_captura: string;
  lead: string;
  es_online: number;
  canal_nombre: string | null;
  etapa: string;
  avance_etapa: number;
  intentos: number;
  fecha_probable: string | null;
  ciudad: string | null;
  vendedor: string | null;
  id_noventa: number | null;
  motivo: string | null;
  tiene_contrato: number;
  fpp: 'ok' | 'falla' | 'sin_dato' | 'placeholder';
}

export async function crmMarketingFacts(db: Knex, from: string, to: string, maxAttempts: number): Promise<CrmLeadFacts[]> {
  const rows = (await db('crm_leads as L')
    .leftJoin('crm_catalog as TC', 'TC.id', 'L.tipo_canal_id')
    .leftJoin('crm_catalog as C', 'C.id', 'L.canal_id')
    .leftJoin('crm_catalog as M', 'M.id', 'L.motivo_id')
    .leftJoin('netsuite_employees as E', 'E.netsuite_id', 'L.owner_vendedor_id')
    .where('L.fecha_alta', '>=', from)
    .andWhere('L.fecha_alta', '<=', to)
    .whereNotIn('L.servicio', OUT_OF_MARKETING)
    .orderBy('L.created_at', 'desc')
    .select('L.id', 'L.folio', 'L.etapa', 'L.t1_nombre', 'L.t1_ciudad', 'L.contrato', 'TC.digital', 'C.nombre as canal', 'M.legacy_id as id_noventa', 'M.nombre as motivo', 'E.entityid')
    .select(db.raw('CONVERT(varchar(10), L.fecha_alta, 23) as fecha_alta'))
    .select(db.raw('CONVERT(varchar(10), L.fpp, 23) as fpp'))) as Array<{
    id: number;
    folio: string;
    etapa: string;
    t1_nombre: string;
    t1_ciudad: string | null;
    contrato: string | null;
    digital: boolean | number | null;
    canal: string | null;
    id_noventa: number | null;
    motivo: string | null;
    entityid: string | null;
    fecha_alta: string;
    fpp: string | null;
  }>;
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.id);
  // Furthest stage ever reached (a cancelled lead keeps how far it got).
  const reached = new Map<number, number>();
  const attempts = new Map<number, number>();
  for (let i = 0; i < ids.length; i += 1000) {
    const chunk = ids.slice(i, i + 1000);
    const [hist, att] = await Promise.all([
      db('crm_lead_stage_history').whereIn('lead_id', chunk).select('lead_id', 'etapa_to') as Promise<Array<{ lead_id: number; etapa_to: string }>>,
      db('crm_tasks').whereIn('lead_id', chunk).andWhere('estado', 'hecha').whereIn('tipo', ATTEMPT_TYPES).groupBy('lead_id').select('lead_id').count({ n: '*' }) as Promise<
        Array<{ lead_id: number; n: number | string }>
      >,
    ]);
    hist.forEach((h) => reached.set(h.lead_id, Math.max(reached.get(h.lead_id) ?? 0, AVANCE[h.etapa_to] ?? 0)));
    att.forEach((a) => attempts.set(a.lead_id, Number(a.n)));
  }
  return rows.map((r) => {
    const days = r.fpp ? Math.round((Date.parse(r.fpp) - Date.parse(r.fecha_alta)) / 864e5) : null;
    return {
      id: r.id,
      folio: r.folio,
      anio: Number(r.fecha_alta.slice(0, 4)),
      mes: Number(r.fecha_alta.slice(5, 7)),
      fecha_captura: r.fecha_alta,
      lead: r.t1_nombre,
      es_online: r.digital ? 1 : 0,
      canal_nombre: r.canal,
      etapa: r.etapa,
      avance_etapa: Math.max(reached.get(r.id) ?? 0, AVANCE[r.etapa] ?? 0),
      intentos: Math.min(attempts.get(r.id) ?? 0, maxAttempts),
      fecha_probable: r.fpp,
      ciudad: r.t1_ciudad,
      vendedor: r.entityid ? personName(r.entityid) : 'Bandeja Callcenter',
      id_noventa: r.id_noventa,
      motivo: r.motivo,
      tiene_contrato: r.contrato ? 1 : 0,
      fpp: days === null ? 'sin_dato' : days < 0 ? 'falla' : 'ok',
    };
  });
}
