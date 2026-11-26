import type { Knex } from 'knex';
import { BANDEJA, crmOverdueTasks, mapOwnersToLegacy } from './crmLegacyBridge';

/**
 * "Tareas Vencidas" - Cryo.dbo.Tarea rows that are overdue and were never properly closed on
 * time: FechaInicial (the task's own deadline, per explicit instruction - NOT FechaFinal, despite
 * this report's original design) already passed, AND FechaCierre (when it was actually closed) is
 * either null (never closed at all) or earlier than FechaInicial. Same legacy Cryo.dbo database
 * every other Comercial/Prospectos/Marketing report reads from, joined the same way (Tarea -> Lead
 * -> Prospecto -> Vendedor) so "vendedor" here means the same thing it does everywhere else in
 * this app.
 *
 * Paginated like prospectosRepository.ts's getProspectosPaged - Cryo.dbo.Tarea has over a million
 * rows total and ~118k match this condition historically (confirmed live), far too many to fetch
 * unpaginated for the on-screen grid (CSV export still fetches the whole filtered range, same as
 * every other bespoke report's export endpoint).
 */
export interface TareaVencidaRow {
  id_tarea: number;
  tipo_tarea: string | null;
  fecha_inicial: string | null;
  /** The task's own final date - informational only; fecha_inicial is what determines "vencida"
   * now (see the file-level comment). */
  fecha_final: string | null;
  /** Null (never closed) or earlier than fecha_inicial (closed late is NOT included here - see the
   * file-level comment: only FechaCierre IS NULL OR FechaCierre < FechaInicial match). */
  fecha_cierre: string | null;
  nota: string | null;
  activo: boolean;
  id_vendedor: number;
  vendedor: string | null;
  id_prospecto: number;
  madre_completo: string | null;
  padre_completo: string | null;
  telefonos: string | null;
  /** Which CRM it comes from while both run side by side (set by the *Both functions). */
  origen?: 'anterior' | 'nuevo';
  /** New-CRM folio - null for the legacy CRM. */
  folio?: string | null;
  /** Unique across both CRMs (their ids overlap). */
  row_key?: string;
}

/** Distinct (id_vendedor, vendedor) pairs that have at least one matching Tarea in a given
 * FechaFinal range - cheap enough to fetch unpaginated (a few dozen rows), used to drive the
 * vendedor filter dropdown (deduped further client-side the same way the Comercial report's own
 * vendedor dropdown already is - see web/src/utils/comercial.ts's normalizeVendedorName). */
export interface TareaVendedorOption {
  id_vendedor: number;
  vendedor: string | null;
}

const DEFAULT_PAGE_SIZE = 50;
const MAX_PAGE_SIZE = 200;

function clampPage(value: unknown): number {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : 1;
}

function clampPageSize(value: unknown): number {
  const n = Number(value);
  if (!Number.isInteger(n) || n <= 0) return DEFAULT_PAGE_SIZE;
  return Math.min(n, MAX_PAGE_SIZE);
}

/** Next-day exclusive upper bound - same convention as prospectosRepository.ts's
 * exclusiveUpperBound, needed since Tarea.FechaInicial is a real datetime column. */
function exclusiveUpperBound(dateOnly: string): string {
  const date = new Date(`${dateOnly}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
}

function baseTareasVencidasQuery(
  legacyDb: Knex,
  fechaInicial: string,
  fechaFinal: string,
  vendedorIds: number[] | null,
  activoOnly: boolean,
): Knex.QueryBuilder {
  const qb = legacyDb('Cryo.dbo.Tarea as t')
    .innerJoin('Cryo.dbo.Lead as l', 't.ID_Lead', 'l.ID_Lead')
    .innerJoin('Cryo.dbo.Prospecto as p', 'p.ID_Prospecto', 'l.ID_Prospecto')
    .innerJoin('Cryo.dbo.Vendedor as v', 'v.ID_Vendedor', 'p.ID_Vendedor')
    .where('t.FechaInicial', '<', legacyDb.raw('GETDATE()'))
    .andWhere((builder) => builder.whereNull('t.FechaCierre').orWhereRaw('t.FechaCierre < t.FechaInicial'))
    // Only the prospecto's LAST registered task counts, per explicit instruction: vendedores log a
    // new task without closing the previous one (confirmed live on prospecto 335950 - 11 tasks,
    // none ever closed), so any newer task supersedes an older one. Activo = 0 means closed, not
    // deleted (confirmed live: every inactive task has a FechaCierre), so closed ones count too.
    .whereNotExists(function () {
      this.select(legacyDb.raw('1'))
        .from('Cryo.dbo.Tarea as t2')
        .innerJoin('Cryo.dbo.Lead as l2', 'l2.ID_Lead', 't2.ID_Lead')
        .whereRaw('l2.ID_Prospecto = l.ID_Prospecto')
        .andWhereRaw('t2.ID_Tarea > t.ID_Tarea');
    })
    .andWhere('t.FechaInicial', '>=', fechaInicial)
    .andWhere('t.FechaInicial', '<', exclusiveUpperBound(fechaFinal));

  if (vendedorIds && vendedorIds.length > 0) {
    qb.whereIn('p.ID_Vendedor', vendedorIds);
  }

  if (activoOnly) {
    qb.andWhere('t.Activo', 1);
  }

  return qb;
}

function selectTareaVencidaColumns(query: Knex.QueryBuilder, legacyDb: Knex): Knex.QueryBuilder {
  return query
    .leftJoin('Cryo.dbo.TipoTarea as tt', 'tt.ID_TipoTarea', 't.ID_TipoTarea')
    .select(
      't.ID_Tarea as id_tarea',
      'tt.Nombre as tipo_tarea',
      legacyDb.raw('CAST(t.FechaInicial as date) as fecha_inicial'),
      legacyDb.raw('CAST(t.FechaFinal as date) as fecha_final'),
      legacyDb.raw('CAST(t.FechaCierre as date) as fecha_cierre'),
      't.Nota as nota',
      't.Activo as activo',
      'p.ID_Vendedor as id_vendedor',
      'v.Nombre as vendedor',
      'p.ID_Prospecto as id_prospecto',
      'p.MadreCompleto as madre_completo',
      'p.PadreCompleto as padre_completo',
      legacyDb.raw(`(
        SELECT STRING_AGG(TTT.Nombre + ' ' + TT.Telefono, ' ')
        FROM Cryo.dbo.ProspectoTelefono TT
        INNER JOIN Cryo.dbo.TipoTelefono TTT ON TTT.ID_TipoTelefono = TT.ID_TipoTelefono
        WHERE TT.ID_Prospecto = p.ID_Prospecto
      ) as telefonos`),
    );
}

export interface TareasVencidasPage {
  data: TareaVencidaRow[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export async function getTareasVencidasPaged(
  legacyDb: Knex,
  fechaInicial: string,
  fechaFinal: string,
  vendedorIds: number[] | null,
  pageParam: unknown,
  pageSizeParam: unknown,
  activoOnly: boolean,
): Promise<TareasVencidasPage> {
  const page = clampPage(pageParam);
  const pageSize = clampPageSize(pageSizeParam);

  const [rows, countRow] = await Promise.all([
    selectTareaVencidaColumns(baseTareasVencidasQuery(legacyDb, fechaInicial, fechaFinal, vendedorIds, activoOnly), legacyDb)
      .orderBy('t.FechaInicial', 'asc')
      .offset((page - 1) * pageSize)
      .limit(pageSize) as Promise<TareaVencidaRow[]>,
    baseTareasVencidasQuery(legacyDb, fechaInicial, fechaFinal, vendedorIds, activoOnly).count('* as count').first() as Promise<
      { count: number } | undefined
    >,
  ]);

  const total = Number(countRow?.count ?? 0);
  return { data: rows, page, pageSize, total, totalPages: Math.max(1, Math.ceil(total / pageSize)) };
}

/** Unpaginated - the whole filtered range, for CSV export (mirrors getProspectosForExport's
 * convention). Ordered oldest-deadline-first, same as the paginated grid, so the first page of
 * the CSV matches the first page on screen. */
export function getTareasVencidasForExport(
  legacyDb: Knex,
  fechaInicial: string,
  fechaFinal: string,
  vendedorIds: number[] | null,
  activoOnly: boolean,
): Promise<TareaVencidaRow[]> {
  return selectTareaVencidaColumns(baseTareasVencidasQuery(legacyDb, fechaInicial, fechaFinal, vendedorIds, activoOnly), legacyDb).orderBy(
    't.FechaInicial',
    'asc',
  ) as Promise<TareaVencidaRow[]>;
}

export async function getTareaVencidaVendedorOptions(legacyDb: Knex, fechaInicial: string, fechaFinal: string): Promise<TareaVendedorOption[]> {
  return baseTareasVencidasQuery(legacyDb, fechaInicial, fechaFinal, null, false).distinct(
    'p.ID_Vendedor as id_vendedor',
    'v.Nombre as vendedor',
  ) as unknown as Promise<TareaVendedorOption[]>;
}

export interface TareaVencidaMonthRow {
  anio: number;
  mes: number;
  cantidad: number;
}

export interface TareaVencidaByVendedorMonthRow extends TareaVencidaMonthRow {
  id_vendedor: number;
  vendedor: string | null;
}

export interface TareasVencidasByMonthResult {
  /** Every matching Tarea in the period, grouped by (año, mes) of FechaInicial, across every
   * vendedor - for the "globalmente" chart. */
  global: TareaVencidaMonthRow[];
  /** Same grouping, split per vendedor - one row per (vendedor, año, mes) combination actually
   * present - for the "por vendedor" chart. Always unfiltered by vendedor (fetches every
   * vendedor's rows in one go, same as comercialRepository.ts's own global/porVendedor split) -
   * the frontend slices this down to one selected vendedor's rows itself, the same way it already
   * does for every other per-vendedor chart on this page. */
  porVendedor: TareaVencidaByVendedorMonthRow[];
}

/** Aggregated via SQL GROUP BY (not "fetch granular rows, aggregate in TS" like comercialRepository.ts) -
 * unlike that report's tareas-per-prospecto count, there's no correlated subquery in play here
 * forcing a client-side aggregation; a plain COUNT(*)/GROUP BY over real columns works fine and
 * avoids pulling all ~118k matching Tarea rows into Node just to count them by month. */
export async function getTareasVencidasByMonth(
  legacyDb: Knex,
  fechaInicial: string,
  fechaFinal: string,
  activoOnly: boolean,
): Promise<TareasVencidasByMonthResult> {
  const [global, porVendedor] = await Promise.all([
    baseTareasVencidasQuery(legacyDb, fechaInicial, fechaFinal, null, activoOnly)
      .select(legacyDb.raw('YEAR(t.FechaInicial) as anio'), legacyDb.raw('MONTH(t.FechaInicial) as mes'))
      .count('* as cantidad')
      .groupByRaw('YEAR(t.FechaInicial), MONTH(t.FechaInicial)')
      .orderByRaw('YEAR(t.FechaInicial), MONTH(t.FechaInicial)') as unknown as Promise<Array<{ anio: number; mes: number; cantidad: number | string }>>,
    baseTareasVencidasQuery(legacyDb, fechaInicial, fechaFinal, null, activoOnly)
      .select(
        'p.ID_Vendedor as id_vendedor',
        'v.Nombre as vendedor',
        legacyDb.raw('YEAR(t.FechaInicial) as anio'),
        legacyDb.raw('MONTH(t.FechaInicial) as mes'),
      )
      .count('* as cantidad')
      .groupByRaw('p.ID_Vendedor, v.Nombre, YEAR(t.FechaInicial), MONTH(t.FechaInicial)')
      .orderByRaw('v.Nombre, YEAR(t.FechaInicial), MONTH(t.FechaInicial)') as unknown as Promise<
      Array<{ id_vendedor: number; vendedor: string | null; anio: number; mes: number; cantidad: number | string }>
    >,
  ]);

  return {
    global: global.map((row) => ({ anio: row.anio, mes: row.mes, cantidad: Number(row.cantidad) })),
    porVendedor: porVendedor.map((row) => ({
      id_vendedor: row.id_vendedor,
      vendedor: row.vendedor,
      anio: row.anio,
      mes: row.mes,
      cantidad: Number(row.cantidad),
    })),
  };
}

// ---------------------------------------------------------------- both CRMs
//
// While the new CRM and the legacy one run side by side, the report adds the new CRM's overdue
// follow-ups (each lead's latest task, pending with its date/time passed - see crmOverdueTasks),
// with their owner matched to the legacy vendedor so filters and per-vendedor charts keep one line
// per person. Same ordering (oldest deadline first) across both.

async function crmRows(db: Knex, legacyDb: Knex, from: string, to: string, vendedorIds: number[] | null): Promise<TareaVencidaRow[]> {
  const tasks = await crmOverdueTasks(db, from, to);
  if (tasks.length === 0) return [];
  const owners = await mapOwnersToLegacy(db, legacyDb, [...new Set(tasks.map((t) => t.owner).filter((o): o is string => Boolean(o)))]);
  return tasks
    .map((t): TareaVencidaRow => {
      const v = t.owner ? owners.get(t.owner) ?? BANDEJA : BANDEJA;
      return {
        id_tarea: t.task_id,
        tipo_tarea: t.tipo,
        fecha_inicial: t.fecha,
        fecha_final: t.fecha,
        fecha_cierre: null,
        nota: t.nota,
        activo: true,
        id_vendedor: v.id,
        vendedor: v.nombre,
        id_prospecto: t.lead_id,
        madre_completo: t.madre,
        padre_completo: t.padre,
        telefonos: t.telefonos,
        origen: 'nuevo',
        folio: t.folio,
        row_key: `nuevo-${t.task_id}`,
      };
    })
    .filter((r) => !vendedorIds || vendedorIds.length === 0 || vendedorIds.includes(r.id_vendedor));
}

const tagLegacy = (rows: TareaVencidaRow[]) => rows.map((r) => ({ ...r, origen: 'anterior' as const, folio: null, row_key: `anterior-${r.id_tarea}` }));
const day = (v: unknown) => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v ?? '').slice(0, 10));

export async function getTareasVencidasPagedBoth(
  db: Knex,
  legacyDb: Knex,
  fechaInicial: string,
  fechaFinal: string,
  vendedorIds: number[] | null,
  pageParam: unknown,
  pageSizeParam: unknown,
  activoOnly: boolean,
): Promise<TareasVencidasPage & { totalNuevo: number }> {
  const crm = await crmRows(db, legacyDb, fechaInicial, fechaFinal, vendedorIds);
  if (crm.length === 0) {
    const legacy = await getTareasVencidasPaged(legacyDb, fechaInicial, fechaFinal, vendedorIds, pageParam, pageSizeParam, activoOnly);
    return { ...legacy, data: tagLegacy(legacy.data), totalNuevo: 0 };
  }
  const page = clampPage(pageParam);
  const pageSize = clampPageSize(pageSizeParam);
  const keys = (await baseTareasVencidasQuery(legacyDb, fechaInicial, fechaFinal, vendedorIds, activoOnly).select('t.ID_Tarea as id', 't.FechaInicial as ts')) as Array<{ id: number; ts: Date | string }>;
  type Key = { origen: 'anterior' | 'nuevo'; id: number; day: string };
  const merged: Key[] = [
    ...keys.map((k) => ({ origen: 'anterior' as const, id: k.id, day: day(k.ts) })),
    ...crm.map((r) => ({ origen: 'nuevo' as const, id: r.id_tarea, day: String(r.fecha_inicial) })),
  ].sort((a, b) => a.day.localeCompare(b.day) || (a.origen === b.origen ? a.id - b.id : a.origen === 'anterior' ? -1 : 1));
  const window = merged.slice((page - 1) * pageSize, page * pageSize);
  const legacyIds = window.filter((k) => k.origen === 'anterior').map((k) => k.id);
  const legacyRows = legacyIds.length
    ? tagLegacy((await selectTareaVencidaColumns(baseTareasVencidasQuery(legacyDb, fechaInicial, fechaFinal, vendedorIds, activoOnly).whereIn('t.ID_Tarea', legacyIds), legacyDb)) as TareaVencidaRow[])
    : [];
  const byKey = new Map<string, TareaVencidaRow>([...legacyRows, ...crm].map((r) => [r.row_key as string, r]));
  const data = window.map((k) => byKey.get(`${k.origen}-${k.id}`)).filter((r): r is TareaVencidaRow => Boolean(r));
  return { data, page, pageSize, total: merged.length, totalPages: Math.max(1, Math.ceil(merged.length / pageSize)), totalNuevo: crm.length };
}

export async function getTareasVencidasForExportBoth(
  db: Knex,
  legacyDb: Knex,
  fechaInicial: string,
  fechaFinal: string,
  vendedorIds: number[] | null,
  activoOnly: boolean,
): Promise<TareaVencidaRow[]> {
  const [legacy, crm] = await Promise.all([
    getTareasVencidasForExport(legacyDb, fechaInicial, fechaFinal, vendedorIds, activoOnly),
    crmRows(db, legacyDb, fechaInicial, fechaFinal, vendedorIds),
  ]);
  return [...tagLegacy(legacy), ...crm].sort((a, b) => day(a.fecha_inicial).localeCompare(day(b.fecha_inicial)));
}

export async function getTareaVencidaVendedorOptionsBoth(db: Knex, legacyDb: Knex, fechaInicial: string, fechaFinal: string): Promise<TareaVendedorOption[]> {
  const [legacy, crm] = await Promise.all([getTareaVencidaVendedorOptions(legacyDb, fechaInicial, fechaFinal), crmRows(db, legacyDb, fechaInicial, fechaFinal, null)]);
  const seen = new Set(legacy.map((o) => o.id_vendedor));
  const extra = crm.filter((r) => !seen.has(r.id_vendedor) && seen.add(r.id_vendedor)).map((r) => ({ id_vendedor: r.id_vendedor, vendedor: r.vendedor }));
  return [...legacy, ...extra];
}

export async function getTareasVencidasByMonthBoth(db: Knex, legacyDb: Knex, fechaInicial: string, fechaFinal: string, activoOnly: boolean): Promise<TareasVencidasByMonthResult> {
  const [legacy, crm] = await Promise.all([getTareasVencidasByMonth(legacyDb, fechaInicial, fechaFinal, activoOnly), crmRows(db, legacyDb, fechaInicial, fechaFinal, null)]);
  for (const r of crm) {
    const anio = Number(String(r.fecha_inicial).slice(0, 4));
    const mes = Number(String(r.fecha_inicial).slice(5, 7));
    const g = legacy.global.find((x) => x.anio === anio && x.mes === mes);
    if (g) g.cantidad += 1;
    else legacy.global.push({ anio, mes, cantidad: 1 });
    const v = legacy.porVendedor.find((x) => x.id_vendedor === r.id_vendedor && x.anio === anio && x.mes === mes);
    if (v) v.cantidad += 1;
    else legacy.porVendedor.push({ id_vendedor: r.id_vendedor, vendedor: r.vendedor, anio, mes, cantidad: 1 });
  }
  legacy.global.sort((a, b) => a.anio - b.anio || a.mes - b.mes);
  legacy.porVendedor.sort((a, b) => (a.vendedor ?? '').localeCompare(b.vendedor ?? '') || a.anio - b.anio || a.mes - b.mes);
  return legacy;
}
