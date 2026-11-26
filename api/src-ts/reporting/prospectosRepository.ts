import type { Knex } from 'knex';

/**
 * "Prospectos" - CRM lead-funnel report from the pre-NetSuite legacy Cryo.dbo database (the same
 * database commissionsRepository.ts/notasCobranzaRepository.ts already read from). Reproduces the
 * exact query the sales team already runs by hand in SSMS (Prospecto joined to its Lead/Etapa/
 * Ciudad/TipoCanal/Canal/Vendedor, an optional "noventa" cancellation reason and an optional
 * matched Contrato, plus a phone-number rollup and a "most recent Tarea" lookup), parametrized by
 * a FechaCaptura date range instead of a fixed one. There is no NetSuite/netsuite_* equivalent of
 * this data at all - Prospecto captures people who never became a customer, so nothing here ever
 * gets synced into this app's own tables.
 */
export interface ProspectoRow {
  madre_completo: string | null;
  padre_completo: string | null;
  fecha_probable: string | null;
  telefonos: string | null;
  ciudad: string | null;
  tipo_canal: string | null;
  canal: string | null;
  estatus: number | null;
  id_prospecto: number;
  fecha_captura: string | null;
  mes: number | null;
  etapa: string | null;
  motivo: string | null;
  activo: boolean | number | null;
  vendedor: string | null;
  id_empresa: number | null;
  tareas: number;
  /** ':D' when this prospecto converted to a contract, ':(' otherwise - straight from the
   * original hand-written query, kept as-is rather than turned into a boolean. */
  contrato: string;
  fecha_cierre_tarea: string | null;
  nota_tarea: string | null;
  fecha_venta: string | null;
  folio_contrato: string | null;
  mes_cancelacion: number | null;
  /** Which CRM it comes from while both run side by side (see getProspectosPaged). */
  origen: 'anterior' | 'nuevo';
  /** New CRM folio (L-2026-000123) - null for legacy prospects. */
  folio: string | null;
  /** Unique across both CRMs (their ids overlap). */
  row_key: string;
}

const DEFAULT_PAGE_SIZE = 50;
const MAX_PAGE_SIZE = 200;

export function clampPage(value: unknown): number {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : 1;
}

export function clampPageSize(value: unknown): number {
  const n = Number(value);
  if (!Number.isInteger(n) || n <= 0) return DEFAULT_PAGE_SIZE;
  return Math.min(n, MAX_PAGE_SIZE);
}

/** Next-day exclusive upper bound for a plain "YYYY-MM-DD" filter - Prospecto.FechaCaptura is a
 * real datetime column, so a naive `<= fechaFinal` would silently drop everything captured after
 * midnight on the end date. */
function exclusiveUpperBound(dateOnly: string): string {
  const date = new Date(`${dateOnly}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
}

function baseProspectosQuery(legacyDb: Knex, fechaInicial: string, fechaFinal: string): Knex.QueryBuilder {
  return legacyDb('Cryo.dbo.Prospecto as p')
    .innerJoin('Cryo.dbo.Lead as l', 'p.ID_Prospecto', 'l.ID_Prospecto')
    .innerJoin('Cryo.dbo.Etapa as e', 'e.ID_Etapa', 'l.ID_Etapa')
    .innerJoin('Cryo.dbo.Ciudad as c', 'c.ID_Ciudad', 'p.ID_Ciudad')
    .innerJoin('Cryo.dbo.TipoCanal as tc', 'tc.ID_TipoCanal', 'p.ID_TipoCanal')
    .innerJoin('Cryo.dbo.Canal as canal', 'canal.ID_Canal', 'p.ID_Canal')
    .leftJoin('Cryo.dbo.noventa as noventa', 'noventa.ID_NoVenta', 'p.ID_NoVenta')
    .innerJoin('Cryo.dbo.Vendedor as v', 'v.ID_Vendedor', 'p.ID_Vendedor')
    .leftJoin('Cryo.dbo.Contrato as contrato', 'contrato.ID_Contrato', 'p.ID_Contrato')
    .where('p.FechaCaptura', '>=', fechaInicial)
    .andWhere('p.FechaCaptura', '<', exclusiveUpperBound(fechaFinal));
}

function selectProspectoColumns(query: Knex.QueryBuilder, legacyDb: Knex): Knex.QueryBuilder {
  return query.select(
    'p.MadreCompleto as madre_completo',
    'p.PadreCompleto as padre_completo',
    'p.FechaProbable as fecha_probable',
    legacyDb.raw(`(
      SELECT STRING_AGG(TTT.Nombre + ' ' + TT.Telefono, ' ')
      FROM Cryo.dbo.ProspectoTelefono TT
      INNER JOIN Cryo.dbo.TipoTelefono TTT ON TTT.ID_TipoTelefono = TT.ID_TipoTelefono
      WHERE TT.ID_Prospecto = p.ID_Prospecto
    ) as telefonos`),
    'c.Nombre as ciudad',
    'tc.Nombre as tipo_canal',
    'canal.Nombre as canal',
    'p.Estatus as estatus',
    'p.ID_Prospecto as id_prospecto',
    legacyDb.raw('CAST(p.FechaCaptura as date) as fecha_captura'),
    legacyDb.raw('MONTH(p.FechaCaptura) as mes'),
    'e.Nombre as etapa',
    'noventa.Nombre as motivo',
    'p.Activo as activo',
    'v.Nombre as vendedor',
    'p.ID_Empresa as id_empresa',
    legacyDb.raw('(SELECT COUNT(*) FROM Cryo.dbo.Tarea pt WHERE pt.ID_Lead = l.ID_Lead) as tareas'),
    legacyDb.raw(`IIF(p.ID_Contrato IS NOT NULL, ':D', ':(') as contrato`),
    legacyDb.raw(
      '(SELECT TOP 1 CAST(pt.FechaCierre as date) FROM Cryo.dbo.Tarea pt WHERE pt.ID_Lead = l.ID_Lead ORDER BY pt.FechaCierre DESC) as fecha_cierre_tarea',
    ),
    legacyDb.raw('(SELECT TOP 1 pt.Nota FROM Cryo.dbo.Tarea pt WHERE pt.ID_Lead = l.ID_Lead ORDER BY pt.FechaCierre DESC) as nota_tarea'),
    'contrato.FechaVenta as fecha_venta',
    'contrato.Folio as folio_contrato',
    legacyDb.raw('MONTH(p.FechaCancela) as mes_cancelacion'),
  );
}

export interface ProspectosPage {
  data: ProspectoRow[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  /** How many of total come from the new CRM. */
  totalNuevo: number;
}


// ---------------------------------------------------------------- both CRMs
//
// While the new CRM and the legacy one run side by side, this report lists both: legacy prospects
// (origen 'anterior') and new-CRM leads (origen 'nuevo', crm_leads), newest first by capture time.
// Paging works on the merged list: the (id, capture time) keys of the whole range are read from
// both, merged, and only the page's rows are then loaded in full.

const STAGE_NAMES: Record<string, string> = {
  lead: 'Por calificar',
  contacto: 'Contacto',
  accion: 'Accion',
  persuasion: 'Persuasion',
  cierre: 'En Cierre',
  venta: 'Venta',
  no_calificado: 'No calificado',
  baja: 'Baja',
};
const OPEN_STAGES = ['lead', 'contacto', 'accion', 'persuasion', 'cierre'];

interface MergeKey {
  origen: 'anterior' | 'nuevo';
  id: number;
  ts: number;
}

const tsOf = (v: Date | string | null) => (v instanceof Date ? v.getTime() : v ? Date.parse(String(v).replace(' ', 'T')) : 0);

async function legacyKeys(legacyDb: Knex, from: string, to: string): Promise<MergeKey[]> {
  const rows = (await baseProspectosQuery(legacyDb, from, to).select('p.ID_Prospecto as id', 'p.FechaCaptura as ts')) as Array<{ id: number; ts: Date | string }>;
  return rows.map((r) => ({ origen: 'anterior', id: r.id, ts: tsOf(r.ts) }));
}

function crmRange(db: Knex, from: string, to: string): Knex.QueryBuilder {
  return db('crm_leads as L').where('L.fecha_alta', '>=', from).andWhere('L.fecha_alta', '<=', to);
}

async function crmKeys(db: Knex, from: string, to: string): Promise<MergeKey[]> {
  const rows = (await crmRange(db, from, to).select('L.id', db.raw('CONVERT(varchar(19), L.created_at, 120) as ts'))) as Array<{ id: number; ts: string }>;
  return rows.map((r) => ({ origen: 'nuevo', id: r.id, ts: tsOf(r.ts) }));
}

/** New-CRM leads in the legacy report's row shape. Tareas stay 0 until the new CRM has tasks. */
async function crmRows(db: Knex, scope: { from: string; to: string } | { ids: number[] }): Promise<ProspectoRow[]> {
  const qb = 'ids' in scope ? db('crm_leads as L').whereIn('L.id', scope.ids.length ? scope.ids : [-1]) : crmRange(db, scope.from, scope.to);
  const rows = (await qb
    .leftJoin('netsuite_employees as E', 'E.netsuite_id', 'L.owner_vendedor_id')
    .leftJoin('crm_catalog as TC', 'TC.id', 'L.tipo_canal_id')
    .leftJoin('crm_catalog as C', 'C.id', 'L.canal_id')
    .leftJoin('crm_catalog as M', 'M.id', 'L.motivo_id')
    .select('L.id', 'L.folio', 'L.etapa', 'L.t1_nombre', 'L.t2_nombre', 'L.t1_ciudad', 'TC.nombre as tipo_canal', 'C.nombre as canal', 'M.nombre as motivo', 'E.entityid', 'L.contrato')
    .select(db.raw('CONVERT(varchar(10), L.fecha_alta, 23) as fecha_alta'))
    .select(db.raw('CONVERT(varchar(10), L.fpp, 23) as fpp'))
    .select(db.raw('CONVERT(varchar(10), L.fecha_venta, 23) as fecha_venta'))
    .select(db.raw('MONTH(L.cancelado_at) as mes_cancelacion'))
    .select(db.raw('CONVERT(varchar(19), L.created_at, 120) as created_at'))
    .orderBy('L.created_at', 'desc')) as Array<{
    id: number;
    folio: string;
    etapa: string;
    t1_nombre: string;
    t2_nombre: string | null;
    t1_ciudad: string | null;
    tipo_canal: string | null;
    canal: string | null;
    motivo: string | null;
    entityid: string | null;
    contrato: string | null;
    fecha_alta: string;
    fpp: string | null;
    fecha_venta: string | null;
    mes_cancelacion: number | null;
    created_at: string;
  }>;
  const phones = rows.length
    ? ((await db('crm_lead_phones')
        .whereIn('lead_id', rows.map((r) => r.id))
        .orderBy('titular')
        .orderBy('principal', 'desc')
        .select('lead_id', 'titular', 'tipo', 'telefono')) as Array<{ lead_id: number; titular: string; tipo: string; telefono: string }>)
    : [];
  return rows.map((r) => ({
    madre_completo: r.t1_nombre,
    padre_completo: r.t2_nombre,
    fecha_probable: r.fpp,
    telefonos:
      phones
        .filter((p) => p.lead_id === r.id)
        .map((p) => `${p.titular === 't2' ? 'T2 ' : ''}${p.tipo} ${p.telefono}`)
        .join(' ') || null,
    ciudad: r.t1_ciudad,
    tipo_canal: r.tipo_canal,
    canal: r.canal,
    estatus: null,
    id_prospecto: r.id,
    fecha_captura: r.fecha_alta,
    mes: Number(r.fecha_alta.slice(5, 7)),
    etapa: STAGE_NAMES[r.etapa] ?? r.etapa,
    motivo: r.motivo,
    activo: OPEN_STAGES.includes(r.etapa),
    vendedor: r.entityid ? personNameOf(r.entityid) : 'Bandeja Callcenter',
    id_empresa: null,
    tareas: 0,
    contrato: r.contrato ? ':D' : ':(',
    fecha_cierre_tarea: null,
    nota_tarea: null,
    fecha_venta: r.fecha_venta,
    folio_contrato: r.contrato,
    mes_cancelacion: r.mes_cancelacion,
    origen: 'nuevo' as const,
    folio: r.folio,
    row_key: `nuevo-${r.id}`,
  }));
}

/** "APELLIDOS, NOMBRE" -> "NOMBRE APELLIDOS", upper case like the legacy CRM's vendedor names. */
function personNameOf(entityid: string): string {
  const [apellidos, nombre] = entityid.split(',').map((s) => s.trim());
  return (nombre ? `${nombre} ${apellidos}` : apellidos).toUpperCase();
}

function tagLegacy(rows: ProspectoRow[]): ProspectoRow[] {
  return rows.map((r) => ({ ...r, origen: 'anterior' as const, folio: null, row_key: `anterior-${r.id_prospecto}` }));
}

export async function getProspectosPaged(
  db: Knex,
  legacyDb: Knex,
  fechaInicial: string,
  fechaFinal: string,
  pageParam: unknown,
  pageSizeParam: unknown,
): Promise<ProspectosPage> {
  const page = clampPage(pageParam);
  const pageSize = clampPageSize(pageSizeParam);

  const [legacy, nuevo] = await Promise.all([legacyKeys(legacyDb, fechaInicial, fechaFinal), crmKeys(db, fechaInicial, fechaFinal)]);
  // Newest first; on the same instant the new CRM's lead goes first.
  const merged = [...legacy, ...nuevo].sort((a, b) => b.ts - a.ts || (a.origen === b.origen ? b.id - a.id : a.origen === 'nuevo' ? -1 : 1));
  const window = merged.slice((page - 1) * pageSize, page * pageSize);

  const legacyIds = window.filter((k) => k.origen === 'anterior').map((k) => k.id);
  const crmIds = window.filter((k) => k.origen === 'nuevo').map((k) => k.id);
  const [legacyRows, nuevoRows] = await Promise.all([
    legacyIds.length
      ? (selectProspectoColumns(baseProspectosQuery(legacyDb, fechaInicial, fechaFinal).whereIn('p.ID_Prospecto', legacyIds), legacyDb) as Promise<ProspectoRow[]>)
      : Promise.resolve([] as ProspectoRow[]),
    crmRows(db, { ids: crmIds }),
  ]);
  const byKey = new Map<string, ProspectoRow>();
  tagLegacy(legacyRows).forEach((r) => byKey.set(r.row_key, r));
  nuevoRows.forEach((r) => byKey.set(r.row_key, r));
  const data = window.map((k) => byKey.get(`${k.origen}-${k.id}`)).filter((r): r is ProspectoRow => Boolean(r));

  const total = merged.length;
  return { data, page, pageSize, total, totalPages: Math.max(1, Math.ceil(total / pageSize)), totalNuevo: nuevo.length };
}

/** Unpaginated - the whole filtered range from both CRMs, for CSV export. */
export async function getProspectosForExport(db: Knex, legacyDb: Knex, fechaInicial: string, fechaFinal: string): Promise<ProspectoRow[]> {
  const [legacy, nuevo] = await Promise.all([
    selectProspectoColumns(baseProspectosQuery(legacyDb, fechaInicial, fechaFinal), legacyDb).orderBy('p.FechaCaptura', 'desc') as Promise<ProspectoRow[]>,
    crmRows(db, { from: fechaInicial, to: fechaFinal }),
  ]);
  const day = (v: unknown) => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v ?? ''));
  return [...nuevo, ...tagLegacy(legacy)].sort((a, b) => day(b.fecha_captura).localeCompare(day(a.fecha_captura)));
}
