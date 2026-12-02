import type { Knex } from 'knex';
import { nameKey } from './comercialVentasRepository';
import { BANDEJA, mapOwnersToLegacy } from './crmLegacyBridge';
import { nowMx } from './crmTasksRepository';

/**
 * Dashboard de leads (M5) - the prototype's lead dashboard over BOTH CRMs while they run side by
 * side: the legacy Cryo.dbo CRM (Prospecto / Tarea / Contrato, empresas 1-3 = the Mexican brands)
 * and the new one (crm_leads / crm_tasks). Used by the Reporte Comercial (whole company) and by the
 * CRM itself (each person's own scope).
 *
 * "Now" metrics (leads activos, estatus de tareas, FPP vencida) describe today's open leads; period
 * metrics (captados, conversión, ventas, días a la venta) use the date range.
 *
 * People are keyed by the legacy vendedor (same as the Reporte Comercial and Tareas vencidas): a
 * new-CRM owner is matched to their legacy vendedor by name (crmLegacyBridge.ts).
 *
 * Definitions:
 *  - Activo: legacy Prospecto.Activo = 1; new CRM stage Por calificar..Cierre.
 *  - Online: tipo de canal Internet (legacy ids 1/16/29, the new CRM's digital tipo); else offline.
 *  - Pending task: legacy Tarea with no FechaCierre and Activo = 1; new CRM tarea pendiente.
 *    Vencida = its date/time passed; por vencer = due today or tomorrow; al día = later; sin tarea =
 *    an open lead without a pending task.
 *  - Tareas por prospecto = closed tasks per open lead.
 *  - Convertido = captured in the range and already sold (legacy ID_Contrato / new CRM Venta).
 *  - Ventas = sales dated in the range (legacy Contrato.FechaVenta, all of them - a sale doesn't
 *    always come from a Prospecto; new CRM fecha_venta). Días a la venta = capture -> sale, when the
 *    sale has its prospect.
 */

const EMPRESAS = [1, 2, 3];
const ONLINE_TIPO_CANAL_IDS = [1, 16, 29];

export type TaskStatus = 'sin_tarea' | 'vencida' | 'por_vencer' | 'al_dia';

interface Fact {
  source: 'anterior' | 'nuevo';
  ref: string;
  lead_id: number | null;
  nombre: string;
  key: number;
  vendedor: string;
  activo: boolean;
  online: boolean;
  tipo_canal: string;
  captura: string;
  fpp: string | null;
  hechas: number;
  next_pending: string | null; // 'YYYY-MM-DD HH:MM' of the oldest pending task
  convertido: boolean;
}

interface Sale {
  source: 'anterior' | 'nuevo';
  ref: string;
  lead_id: number | null;
  nombre: string;
  key: number;
  vendedor: string;
  online: boolean;
  tipo_canal: string;
  fecha: string;
  monto: number | null;
  dias: number | null;
}

export interface DashboardFilter {
  from: string;
  to: string;
  /** null = everyone. Otherwise only these new-CRM owners (NetSuite ids)... */
  ownerIds: string[] | null;
  /** ...and the Callcenter queue only when true. */
  includeBandeja: boolean;
}

export interface AsesorStats {
  key: number;
  /** Groups this row; pass it as `asesor` to the drill-down. */
  akey: string;
  vendedor: string;
  leads_activos: number;
  online: number;
  offline: number;
  tareas_por_prospecto: number | null;
  sin_tarea: number;
  vencidas: number;
  por_vencer: number;
  al_dia: number;
  fpp_vencida: number;
  captados: number;
  convertidos: number;
  conversion: number | null;
  ventas: number;
  monto: number;
  dias_mediana: number | null;
  dias_promedio: number | null;
}

export interface DashboardResult {
  totals: AsesorStats;
  offline_por_tipo: Array<{ tipo: string; n: number }>;
  por_asesor: AsesorStats[];
  /** Open leads with an overdue task, oldest first. */
  vencidas: Array<{ source: 'anterior' | 'nuevo'; ref: string; lead_id: number | null; nombre: string; vendedor: string; desde: string }>;
  ventas_por_canal: Array<{ tipo_canal: string; online: boolean; ventas: number; monto: number; items: Array<{ source: 'anterior' | 'nuevo'; ref: string; lead_id: number | null; nombre: string; vendedor: string; fecha: string; monto: number | null }> }>;
  /** How many open leads come from each CRM. */
  por_crm: { anterior: number; nuevo: number };
  legacy_ok: boolean;
}

const r1 = (x: number | null) => (x === null || !Number.isFinite(x) ? null : Math.round(x * 10) / 10);
const median = (a: number[]) => {
  if (!a.length) return null;
  const s = [...a].sort((x, y) => x - y);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const ymd = (v: Date | string | null) => (v instanceof Date ? v.toISOString().slice(0, 10) : v ? String(v).slice(0, 10) : null);
const ymdhm = (v: Date | string | null) => (v instanceof Date ? v.toISOString().slice(0, 16).replace('T', ' ') : v ? String(v).slice(0, 16).replace('T', ' ') : null);
const nextDay = (d: string) => {
  const x = new Date(`${d}T12:00:00Z`);
  x.setUTCDate(x.getUTCDate() + 1);
  return x.toISOString().slice(0, 10);
};

export function taskStatus(f: Pick<Fact, 'activo' | 'next_pending'>, now = nowMx()): TaskStatus | null {
  if (!f.activo) return null;
  if (!f.next_pending) return 'sin_tarea';
  const [d, h] = f.next_pending.split(' ');
  if (d < now.today || (d === now.today && (h ?? '00:00') < now.hhmm)) return 'vencida';
  if (d <= nextDay(now.today)) return 'por_vencer';
  return 'al_dia';
}

// ---------------------------------------------------------------- loading

async function legacyFacts(legacyDb: Knex, f: DashboardFilter, vendedorIds: number[] | null): Promise<{ facts: Fact[]; sales: Sale[] }> {
  if (vendedorIds && vendedorIds.length === 0) return { facts: [], sales: [] };
  const end = nextDay(f.to);
  const vend = (qb: Knex.QueryBuilder, col: string) => (vendedorIds ? qb.whereIn(col, vendedorIds) : qb);
  const facts = (await vend(
    legacyDb('Cryo.dbo.Prospecto as p')
      .leftJoin('Cryo.dbo.Vendedor as v', 'v.ID_Vendedor', 'p.ID_Vendedor')
      .leftJoin('Cryo.dbo.TipoCanal as tc', 'tc.ID_TipoCanal', 'p.ID_TipoCanal')
      .whereIn('p.ID_Empresa', EMPRESAS)
      .andWhere((w) => w.where('p.Activo', 1).orWhere((w2) => w2.where('p.FechaCaptura', '>=', f.from).andWhere('p.FechaCaptura', '<', end))),
    'p.ID_Vendedor',
  ).select(
    'p.ID_Prospecto as id',
    'p.MadreCompleto as nombre',
    'p.ID_Vendedor as vendedor_id',
    'v.Nombre as vendedor',
    'p.Activo as activo',
    'tc.Nombre as tipo_canal',
    legacyDb.raw(`IIF(p.ID_TipoCanal IN (${ONLINE_TIPO_CANAL_IDS.join(',')}), 1, 0) as online`),
    legacyDb.raw('CAST(p.FechaCaptura as date) as captura'),
    legacyDb.raw('CAST(p.FechaProbable as date) as fpp'),
    legacyDb.raw('IIF(p.ID_Contrato IS NOT NULL, 1, 0) as convertido'),
    legacyDb.raw('(SELECT COUNT(*) FROM Cryo.dbo.Tarea t JOIN Cryo.dbo.Lead l ON l.ID_Lead = t.ID_Lead WHERE l.ID_Prospecto = p.ID_Prospecto AND t.FechaCierre IS NOT NULL) as hechas'),
    legacyDb.raw("(SELECT CONVERT(varchar(16), MIN(t.FechaInicial), 120) FROM Cryo.dbo.Tarea t JOIN Cryo.dbo.Lead l ON l.ID_Lead = t.ID_Lead WHERE l.ID_Prospecto = p.ID_Prospecto AND t.FechaCierre IS NULL AND t.Activo = 1) as next_pending"),
  )) as Array<{ id: number; nombre: string | null; vendedor_id: number; vendedor: string | null; activo: boolean | number; tipo_canal: string | null; online: number; captura: Date | string | null; fpp: Date | string | null; convertido: number; hechas: number | string; next_pending: string | null }>;

  const sales = (await vend(
    legacyDb('Cryo.dbo.Contrato as c')
      .leftJoin('Cryo.dbo.Vendedor as v', 'v.ID_Vendedor', 'c.ID_Vendedor')
      .leftJoin('Cryo.dbo.TipoCanal as tc', 'tc.ID_TipoCanal', 'c.ID_TipoCanal')
      .leftJoin('Cryo.dbo.Prospecto as p', 'p.ID_Contrato', 'c.ID_Contrato')
      .whereIn('c.ID_Empresa', EMPRESAS)
      .andWhere('c.FechaVenta', '>=', f.from)
      .andWhere('c.FechaVenta', '<', end),
    'c.ID_Vendedor',
  ).select(
    'c.ID_Contrato as id',
    'c.Folio as folio',
    'c.Nombre as nombre',
    'c.ID_Vendedor as vendedor_id',
    'v.Nombre as vendedor',
    'tc.Nombre as tipo_canal',
    'c.Total as total',
    legacyDb.raw(`IIF(c.ID_TipoCanal IN (${ONLINE_TIPO_CANAL_IDS.join(',')}), 1, 0) as online`),
    legacyDb.raw('CAST(c.FechaVenta as date) as fecha'),
    legacyDb.raw('DATEDIFF(day, p.FechaCaptura, c.FechaVenta) as dias'),
  )) as Array<{ id: number; folio: string | null; nombre: string | null; vendedor_id: number; vendedor: string | null; tipo_canal: string | null; total: number | null; online: number; fecha: Date | string; dias: number | null }>;

  return {
    facts: facts.map((r) => ({
      source: 'anterior',
      ref: `Prospecto ${r.id}`,
      lead_id: null,
      nombre: (r.nombre ?? '').trim() || '—',
      key: r.vendedor_id,
      vendedor: r.vendedor ?? `Vendedor ${r.vendedor_id}`,
      activo: Boolean(r.activo),
      online: Boolean(r.online),
      tipo_canal: r.tipo_canal ?? 'Sin canal',
      captura: ymd(r.captura) ?? '',
      fpp: ymd(r.fpp),
      hechas: Number(r.hechas),
      next_pending: ymdhm(r.next_pending),
      convertido: Boolean(r.convertido),
    })),
    sales: sales.map((s) => ({
      source: 'anterior',
      ref: s.folio ?? `Contrato ${s.id}`,
      lead_id: null,
      nombre: (s.nombre ?? '').trim() || '—',
      key: s.vendedor_id,
      vendedor: s.vendedor ?? `Vendedor ${s.vendedor_id}`,
      online: Boolean(s.online),
      tipo_canal: s.tipo_canal ?? 'Sin canal',
      fecha: ymd(s.fecha) ?? '',
      monto: s.total === null ? null : Number(s.total),
      dias: s.dias === null || s.dias < 0 ? null : Number(s.dias),
    })),
  };
}

async function crmFacts(db: Knex, f: DashboardFilter): Promise<{ facts: Array<Fact & { owner: string | null }>; sales: Array<Sale & { owner: string | null }> }> {
  const scoped = (qb: Knex.QueryBuilder) => {
    if (f.ownerIds === null) return qb;
    const ids = f.ownerIds;
    return qb.where((w) => {
      if (ids.length) w.whereIn('L.owner_vendedor_id', ids);
      else w.whereRaw('1 = 0');
      if (f.includeBandeja) w.orWhereNull('L.owner_vendedor_id');
    });
  };
  const rows = (await scoped(
    db('crm_leads as L')
      .leftJoin('crm_catalog as TC', 'TC.id', 'L.tipo_canal_id')
      .where((w) =>
        w
          .whereIn('L.etapa', ['lead', 'contacto', 'accion', 'persuasion', 'cierre'])
          .orWhere((w2) => w2.where('L.fecha_alta', '>=', f.from).andWhere('L.fecha_alta', '<=', f.to))
          .orWhere((w3) => w3.where('L.fecha_venta', '>=', f.from).andWhere('L.fecha_venta', '<=', f.to)),
      ),
  ).select(
    'L.id',
    'L.folio',
    'L.t1_nombre',
    'L.owner_vendedor_id as owner',
    'L.etapa',
    'L.contrato',
    'TC.nombre as tipo_canal',
    'TC.digital',
    db.raw('CONVERT(varchar(10), L.fecha_alta, 23) as captura'),
    db.raw('CONVERT(varchar(10), L.fpp, 23) as fpp'),
    db.raw('CONVERT(varchar(10), L.fecha_venta, 23) as fecha_venta'),
    db.raw("(SELECT COUNT(*) FROM crm_tasks X WHERE X.lead_id = L.id AND X.estado = 'hecha') as hechas"),
    db.raw("(SELECT TOP 1 CONVERT(varchar(10), X.fecha, 23) + ' ' + X.hora FROM crm_tasks X WHERE X.lead_id = L.id AND X.estado = 'pendiente' ORDER BY X.fecha, X.hora) as next_pending"),
  )) as Array<{ id: number; folio: string; t1_nombre: string; owner: string | null; etapa: string; contrato: string | null; tipo_canal: string | null; digital: boolean | number | null; captura: string; fpp: string | null; fecha_venta: string | null; hechas: number | string; next_pending: string | null }>;

  const facts = rows.map((r) => ({
    source: 'nuevo' as const,
    ref: r.folio,
    lead_id: r.id,
    nombre: r.t1_nombre,
    key: 0,
    vendedor: '',
    owner: r.owner,
    activo: ['lead', 'contacto', 'accion', 'persuasion', 'cierre'].includes(r.etapa),
    online: Boolean(r.digital),
    tipo_canal: r.tipo_canal ?? 'Sin canal',
    captura: r.captura,
    fpp: r.fpp,
    hechas: Number(r.hechas),
    next_pending: r.next_pending,
    convertido: r.etapa === 'venta',
  }));
  const sales = rows
    .filter((r) => r.etapa === 'venta' && r.fecha_venta && r.fecha_venta >= f.from && r.fecha_venta <= f.to)
    .map((r) => ({
      source: 'nuevo' as const,
      ref: r.contrato ?? r.folio,
      lead_id: r.id,
      nombre: r.t1_nombre,
      key: 0,
      vendedor: '',
      owner: r.owner,
      online: Boolean(r.digital),
      tipo_canal: r.tipo_canal ?? 'Sin canal',
      fecha: r.fecha_venta as string,
      monto: null,
      dias: Math.max(0, Math.round((Date.parse(r.fecha_venta as string) - Date.parse(r.captura)) / 864e5)),
    }));
  return { facts, sales };
}

// ---------------------------------------------------------------- aggregation

function emptyStats(key: number, vendedor: string): AsesorStats {
  return { key, akey: '', vendedor, leads_activos: 0, online: 0, offline: 0, tareas_por_prospecto: null, sin_tarea: 0, vencidas: 0, por_vencer: 0, al_dia: 0, fpp_vencida: 0, captados: 0, convertidos: 0, conversion: null, ventas: 0, monto: 0, dias_mediana: null, dias_promedio: null };
}

function aggregate(stats: AsesorStats, facts: Fact[], sales: Sale[], f: DashboardFilter): AsesorStats {
  const now = nowMx();
  let hechasActivos = 0;
  for (const x of facts) {
    if (x.activo) {
      stats.leads_activos++;
      if (x.online) stats.online++;
      else stats.offline++;
      hechasActivos += x.hechas;
      const st = taskStatus(x, now);
      if (st) stats[st === 'sin_tarea' ? 'sin_tarea' : st === 'vencida' ? 'vencidas' : st === 'por_vencer' ? 'por_vencer' : 'al_dia']++;
      if (x.fpp && x.fpp < now.today) stats.fpp_vencida++;
    }
    if (x.captura >= f.from && x.captura <= f.to) {
      stats.captados++;
      if (x.convertido) stats.convertidos++;
    }
  }
  stats.tareas_por_prospecto = stats.leads_activos ? r1(hechasActivos / stats.leads_activos) : null;
  stats.conversion = stats.captados ? r1((stats.convertidos / stats.captados) * 100) : null;
  stats.ventas = sales.length;
  stats.monto = Math.round(sales.reduce((s, x) => s + (x.monto ?? 0), 0));
  const dias = sales.map((s) => s.dias).filter((d): d is number => d !== null);
  stats.dias_mediana = r1(median(dias));
  stats.dias_promedio = dias.length ? r1(dias.reduce((s, d) => s + d, 0) / dias.length) : null;
  return stats;
}

interface Loaded {
  facts: Fact[];
  sales: Sale[];
  legacyOk: boolean;
  nuevoActivos: number;
  anteriorActivos: number;
}

// The drill-down asks for the same facts right after the dashboard: keep them for a few minutes.
const CACHE_MS = 3 * 60 * 1000;
const cache = new Map<string, { at: number; p: Promise<Loaded> }>();

function loadFacts(db: Knex, legacyDb: Knex, f: DashboardFilter, legacyVendedorIds: number[] | null): Promise<Loaded> {
  const k = JSON.stringify([f.from, f.to, f.ownerIds, f.includeBandeja, legacyVendedorIds]);
  const now = Date.now();
  for (const [key, v] of cache) if (now - v.at > CACHE_MS) cache.delete(key);
  const hit = cache.get(k);
  if (hit) return hit.p;
  const p = loadFactsUncached(db, legacyDb, f, legacyVendedorIds);
  cache.set(k, { at: now, p });
  p.catch(() => cache.delete(k));
  return p;
}

async function loadFactsUncached(db: Knex, legacyDb: Knex, f: DashboardFilter, legacyVendedorIds: number[] | null): Promise<Loaded> {
  const crm = await crmFacts(db, f);
  const owners = await mapOwnersToLegacy(db, legacyDb, [...new Set([...crm.facts, ...crm.sales].map((x) => x.owner).filter((o): o is string => Boolean(o)))]);
  const assign = <T extends { owner: string | null; key: number; vendedor: string }>(x: T): T => {
    const v = x.owner ? owners.get(x.owner) ?? BANDEJA : BANDEJA;
    return { ...x, key: v.id, vendedor: v.nombre };
  };
  const crmF = crm.facts.map(assign);
  const crmS = crm.sales.map(assign);

  let legacyOk = true;
  let legacy: { facts: Fact[]; sales: Sale[] } = { facts: [], sales: [] };
  try {
    legacy = await legacyFacts(legacyDb, f, legacyVendedorIds);
  } catch (error) {
    console.error('crm dashboard: legacy CRM unavailable', error);
    legacyOk = false;
  }

  return {
    facts: [...legacy.facts, ...crmF],
    sales: [...legacy.sales, ...crmS],
    legacyOk,
    nuevoActivos: crmF.filter((x) => x.activo).length,
    anteriorActivos: legacy.facts.filter((x) => x.activo).length,
  };
}

/**
 * @param legacyVendedorIds null = every legacy vendedor; [] = none (a scope with no legacy match).
 */
export async function getDashboard(db: Knex, legacyDb: Knex, f: DashboardFilter, legacyVendedorIds: number[] | null): Promise<DashboardResult> {
  const { facts, sales, legacyOk, nuevoActivos, anteriorActivos } = await loadFacts(db, legacyDb, f, legacyVendedorIds);

  // By person, not by legacy id: the legacy CRM re-creates a vendedor per empresa (same name, new id).
  const byKey = new Map<string, { key: number; name: string; facts: Fact[]; sales: Sale[] }>();
  const bucket = (k: number, name: string) => {
    const nk = nameKey(name) || String(k);
    let b = byKey.get(nk);
    if (!b) byKey.set(nk, (b = { key: k, name, facts: [], sales: [] }));
    return b;
  };
  facts.forEach((x) => bucket(x.key, x.vendedor).facts.push(x));
  sales.forEach((x) => bucket(x.key, x.vendedor).sales.push(x));

  const porAsesor = [...byKey.entries()]
    .map(([nk, b]) => ({ ...aggregate(emptyStats(b.key, b.name), b.facts, b.sales, f), akey: nk }))
    .filter((s) => s.leads_activos || s.captados || s.ventas)
    .sort((a, b) => b.leads_activos - a.leads_activos || b.ventas - a.ventas);

  const offline = new Map<string, number>();
  facts.filter((x) => x.activo && !x.online).forEach((x) => offline.set(x.tipo_canal, (offline.get(x.tipo_canal) ?? 0) + 1));

  const now = nowMx();
  const vencidas = facts
    .filter((x) => taskStatus(x, now) === 'vencida')
    .sort((a, b) => (a.next_pending ?? '').localeCompare(b.next_pending ?? ''))
    .slice(0, 100)
    .map((x) => ({ source: x.source, ref: x.ref, lead_id: x.lead_id, nombre: x.nombre, vendedor: x.vendedor, desde: x.next_pending ?? '' }));

  const canales = new Map<string, DashboardResult['ventas_por_canal'][number]>();
  for (const s of sales) {
    const c = canales.get(s.tipo_canal) ?? { tipo_canal: s.tipo_canal, online: s.online, ventas: 0, monto: 0, items: [] };
    c.ventas++;
    c.monto += s.monto ?? 0;
    if (c.items.length < 60) c.items.push({ source: s.source, ref: s.ref, lead_id: s.lead_id, nombre: s.nombre, vendedor: s.vendedor, fecha: s.fecha, monto: s.monto });
    canales.set(s.tipo_canal, c);
  }

  return {
    totals: aggregate(emptyStats(0, 'Total'), facts, sales, f),
    offline_por_tipo: [...offline.entries()].map(([tipo, n]) => ({ tipo, n })).sort((a, b) => b.n - a.n),
    por_asesor: porAsesor,
    vencidas,
    ventas_por_canal: [...canales.values()].map((c) => ({ ...c, monto: Math.round(c.monto) })).sort((a, b) => b.ventas - a.ventas),
    por_crm: { anterior: anteriorActivos, nuevo: nuevoActivos },
    legacy_ok: legacyOk,
  };
}

// ---------------------------------------------------------------- drill-down

export const DRILL_METRICS = ['activos', 'online', 'offline', 'sin_tarea', 'con_tarea', 'vencidas', 'al_dia', 'fpp_vencida', 'captados', 'convertidos', 'ventas'] as const;
export type DrillMetric = (typeof DRILL_METRICS)[number];

export interface DrillRow {
  source: 'anterior' | 'nuevo';
  ref: string;
  lead_id: number | null;
  nombre: string;
  vendedor: string;
  tipo_canal: string;
  online: boolean;
  /** Lead rows. */
  captura?: string;
  fpp?: string | null;
  estatus?: TaskStatus | null;
  proxima?: string | null;
  hechas?: number;
  convertido?: boolean;
  /** Sale rows. */
  fecha?: string;
  monto?: number | null;
  dias?: number | null;
}

/** The leads (or sales) behind one dashboard number. `asesor` = nameKey of a row in "Resumen por asesor". */
export async function getDashboardLeads(
  db: Knex,
  legacyDb: Knex,
  f: DashboardFilter,
  legacyVendedorIds: number[] | null,
  q: { metric: DrillMetric; tipo?: string; asesor?: string },
): Promise<{ rows: DrillRow[]; legacy_ok: boolean }> {
  const { facts, sales, legacyOk } = await loadFacts(db, legacyDb, f, legacyVendedorIds);
  const now = nowMx();
  const mine = (v: { key: number; vendedor: string }) => !q.asesor || (nameKey(v.vendedor) || String(v.key)) === q.asesor;

  if (q.metric === 'ventas') {
    const rows = sales
      .filter((s) => mine(s) && (!q.tipo || s.tipo_canal === q.tipo))
      .sort((a, b) => b.fecha.localeCompare(a.fecha))
      .map((s) => ({ source: s.source, ref: s.ref, lead_id: s.lead_id, nombre: s.nombre, vendedor: s.vendedor, tipo_canal: s.tipo_canal, online: s.online, fecha: s.fecha, monto: s.monto, dias: s.dias }));
    return { rows, legacy_ok: legacyOk };
  }

  const inPeriod = (x: Fact) => x.captura >= f.from && x.captura <= f.to;
  const pick: Record<Exclude<DrillMetric, 'ventas'>, (x: Fact, st: TaskStatus | null) => boolean> = {
    activos: (x) => x.activo,
    online: (x) => x.activo && x.online,
    offline: (x) => x.activo && !x.online,
    sin_tarea: (_x, st) => st === 'sin_tarea',
    con_tarea: (_x, st) => st !== null && st !== 'sin_tarea',
    vencidas: (_x, st) => st === 'vencida',
    al_dia: (_x, st) => st === 'al_dia' || st === 'por_vencer',
    fpp_vencida: (x) => x.activo && Boolean(x.fpp && x.fpp < now.today),
    captados: (x) => inPeriod(x),
    convertidos: (x) => inPeriod(x) && x.convertido,
  };
  const test = pick[q.metric];
  const rows = facts
    .map((x) => ({ x, st: taskStatus(x, now) }))
    .filter(({ x, st }) => mine(x) && (!q.tipo || x.tipo_canal === q.tipo) && test(x, st))
    .sort((a, b) => (q.metric === 'vencidas' ? (a.x.next_pending ?? '').localeCompare(b.x.next_pending ?? '') : b.x.captura.localeCompare(a.x.captura)))
    .map(({ x, st }) => ({
      source: x.source,
      ref: x.ref,
      lead_id: x.lead_id,
      nombre: x.nombre,
      vendedor: x.vendedor,
      tipo_canal: x.tipo_canal,
      online: x.online,
      captura: x.captura,
      fpp: x.fpp,
      estatus: st,
      proxima: x.next_pending,
      hechas: x.hechas,
      convertido: x.convertido,
    }));
  return { rows, legacy_ok: legacyOk };
}

/** Legacy vendedor ids for a set of NetSuite employees (positive = a real legacy match). */
export async function legacyIdsFor(db: Knex, legacyDb: Knex, netsuiteIds: string[]): Promise<number[]> {
  const map = await mapOwnersToLegacy(db, legacyDb, netsuiteIds);
  return [...map.values()].map((v) => v.id).filter((id) => id > 0);
}
