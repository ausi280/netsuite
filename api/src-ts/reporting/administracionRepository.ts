import type { Knex } from 'knex';

/**
 * Reporte Administración - storage counts and abandonment (churn), all from NetSuite data synced
 * into netsuite_services / netsuite_contracts / netsuite_fcells_contratos.
 *
 * Storage ("Core") counts Sangre (Blood) and Tejido (Tissue) servicios per servicio status - Activo,
 * Almacenado, Seguridad total, Suspendido, Cancelado, Disposición each reported on its own, never
 * summed into one total (per explicit instruction). Servicio status is NetSuite's CURRENT one - NetSuite keeps no status history,
 * except Argentina, whose own Suspendido/Cancelado history puts a later change back to its status at the cutoff - so a
 * date range only narrows by date: servicios processed (custrecord_cryo_fecha_procesoserv, falling
 * back to the record's creation date) between the range's start (none = since the beginning) and end.
 *
 * Brazil (CordVida, CordCell) isn't in NetSuite yet - it comes from brazil_contracts, the brands' own
 * export loaded by scripts/importBrazilContracts.js. Colombia (Stem, RedCord) is its own NetSuite
 * record pair - netsuite_colombia_contracts / netsuite_colombia_contract_services - with its own
 * servicio statuses (Vencido, Renovado, Inactivo...), each also reported on its own.
 */

export interface BrandConfig {
  subsidiaria: string;
  brand: string;
  country: string;
}

/** Core brands, in report order. */
export const CORE_BRANDS: BrandConfig[] = [
  { subsidiaria: '5', brand: 'Cryo-Cell', country: 'México' },
  { subsidiaria: '7', brand: 'BCU', country: 'México' },
  { subsidiaria: '8', brand: 'BSCU', country: 'México' },
  { subsidiaria: '20', brand: 'Biocells', country: 'Argentina' },
  { subsidiaria: '24', brand: 'Criocord', country: 'Perú' },
  { subsidiaria: '25', brand: 'Lazo de Vida', country: 'Perú' },
];

/** Brazil brands, from brazil_contracts (not NetSuite) - `subsidiaria` is only a stable key here. */
const BRAZIL_BRANDS: Array<BrandConfig & { marca: string }> = [
  { subsidiaria: 'BR-CORDVIDA', marca: 'CORDVIDA', brand: 'CordVida', country: 'Brasil' },
  { subsidiaria: 'BR-CORDCELL', marca: 'CORDCELL', brand: 'CordCell', country: 'Brasil' },
];

const BRAZIL_STATUS_LABELS: Record<string, string> = { ATIVO: 'Activo', CANCELADO: 'Cancelado', ENCERRADO: 'Encerrado' };

/** Colombia brands, by custrecord_nso_cc_marca_contrato_co - `subsidiaria` is only a stable key here. */
const COLOMBIA_BRANDS: Array<BrandConfig & { marca: string }> = [
  { subsidiaria: 'CO-STEM', marca: '11', brand: 'Stem', country: 'Colombia' },
  { subsidiaria: 'CO-REDCORD', marca: '10', brand: 'RedCord', country: 'Colombia' },
];

// custrecord_nso_cs_contracted_service / custrecord_nso_cs_service_status
const CO_TIPO_SANGRE = '1';
const CO_TIPO_TEJIDO = '2';
const COLOMBIA_STATUS_LABELS: Record<string, string> = { '1': 'Activo', '2': 'Vencido', '3': 'Renovado', '5': 'Abandono', '6': 'Cancelado' };

/** Mexico brands - the only NetSuite contracts with a cancellation date (custrecord_cryo_mx_fechacancelacion).
 * Same three as the legacy CW_ChrunRate_Obtener. */
const CHURN_SUBSIDIARIAS = ['5', '7', '8'];

/** Argentina (Biocells): NetSuite has no cancellation date, but the brand's own status history
 * (argentina_contract_status_changes, loaded by scripts/importArgentinaStatusChanges.js) dates every
 * Suspendido / Cancelado, matched by custrecord_cryo_contratosistemaanterior = CNTCOD. */
const ARGENTINA_SUBSIDIARIA = '20';

const FCELLS_SUBSIDIARIA = '12';
const COUNTRY_BY_SUBSIDIARIA: Record<string, string> = {
  ...Object.fromEntries(CORE_BRANDS.map((b) => [b.subsidiaria, b.country])),
  [FCELLS_SUBSIDIARIA]: 'México',
};

// customlist_cryo_tiposervicio
const TIPO_SANGRE = '1';
const TIPO_TEJIDO = '2';
const TIPO_ADN = '3';
const TIPO_FIBROBLASTOS = '7';
const TIPO_MESENQUIMAL_LOCAL = '12';
const TIPO_MESENQUIMAL_SISTEMICA = '13';
const TIPO_PLACENTA = '15';

/** custrecord_cryo_estatusservicio (servicio) / custrecord_cryo_estatus (contrato) labels. */
export const SERVICIO_STATUS_LABELS: Record<string, string> = {
  '1': 'Activo',
  '7': 'Cancelado',
  '8': 'Suspendido',
  '11': 'Disposición',
  '12': 'Seguridad total',
  '13': 'Retirado del tanque',
  '14': 'Almacenado',
};
const STATUS_ACTIVO = '1';
const STATUS_DISPOSICION = '11';
const STATUS_CANCELADO = '7';
const STATUS_SUSPENDIDO = '8';
const STATUS_RETIRADO = '13';

const FCELLS_STATUS_LABELS: Record<string, string> = { '1': 'Activo', '2': 'Baja', '3': 'Suspendido' };

export type FcellsCategory = 'Fibroblastos' | 'Mesenquimal sistémica' | 'Mesenquimal local' | 'Mesenquimal terapéutica' | 'Aféresis';

/** Fcells record category: its mesenquimal type when set (1 Locales, 2 Sistémicas, 3 Terapéuticas),
 * otherwise its producto (2964 Cultivo de aféresis, 2965 mesenquimales locales, 2966 mesenquimales
 * sistémicas; everything else - 2963/2967 fibroblastos, Argentina's "2005" - is fibroblastos). */
function fcellsCategory(producto: string | null, mesenquimal: string | null): FcellsCategory {
  if (mesenquimal === '1' || producto === '2965') return 'Mesenquimal local';
  if (mesenquimal === '2' || producto === '2966') return 'Mesenquimal sistémica';
  if (mesenquimal === '3') return 'Mesenquimal terapéutica';
  if (producto === '2964') return 'Aféresis';
  return 'Fibroblastos';
}

const SERVICIO_FCELLS_CATEGORY: Record<string, FcellsCategory> = {
  [TIPO_FIBROBLASTOS]: 'Fibroblastos',
  [TIPO_MESENQUIMAL_LOCAL]: 'Mesenquimal local',
  [TIPO_MESENQUIMAL_SISTEMICA]: 'Mesenquimal sistémica',
};

export interface StatusCount {
  estatus: string;
  label: string;
  blood: number;
  tissue: number;
}

export interface BrandStorage extends BrandConfig {
  byStatus: StatusCount[];
}

export interface FcellsCount {
  /** The empresa it belongs to (for the page's Empresa filter). */
  subsidiaria: string;
  country: string;
  category: FcellsCategory;
  status: string;
  n: number;
}

export interface PlacentaCount {
  subsidiaria: string;
  country: string;
  status: string;
  n: number;
}

export interface StorageReport {
  /** Start of the date range, null = from the beginning (everything stored as of the cutoff). */
  from: string | null;
  cutoff: string;
  brands: BrandStorage[];
  fcells: FcellsCount[];
  placenta: PlacentaCount[];
}

// A servicio's date for "was it there by the cutoff": its processing date, else its creation date;
// undated rows always count.
const SERVICIO_DATE_SQL = `ISNULL(TRY_CONVERT(date, S.custrecord_cryo_fecha_procesoserv, 103), ISNULL(TRY_CONVERT(date, LEFT(S.created, 10), 103), '19000101'))`;

// Undated rows sort as 1900-01-01: always inside a range with no start, never inside one that has one.
const NO_START = '1900-01-01';

/** Rows dated within [from, cutoff]; `from` null = since the beginning. */
export async function getStorageReport(db: Knex, from: string | null, cutoff: string): Promise<StorageReport> {
  const start = from ?? NO_START;
  const subs = Object.keys(COUNTRY_BY_SUBSIDIARIA);
  // Argentina: a servicio Cancelado / Suspendido whose contract changed status after the cutoff was
  // still in its earlier status then: Suspendido if suspended by the cutoff, else Activo - like Brazil.
  // Everything else (and Argentina without a dated change) keeps NetSuite's current status.
  const servicioRows: Array<{ sub: string; tipo: string; est: string | null; n: number }> = await db.raw(
    `WITH AR AS (
       SELECT cntcod, MAX(CASE WHEN estado = 'Cancelado' THEN fecha END) AS cancel_fecha, MAX(CASE WHEN estado = 'Suspendido' THEN fecha END) AS susp_fecha
       FROM argentina_contract_status_changes
       GROUP BY cntcod
     ), X AS (
       SELECT C.custrecord_cryo_subsidiariacontrato AS sub, S.custrecord_cryo_tipodeserv AS tipo,
              CASE
                WHEN S.custrecord_cryo_estatusservicio = ? AND AR.cancel_fecha > ? THEN CASE WHEN AR.susp_fecha <= ? THEN ? ELSE ? END
                WHEN S.custrecord_cryo_estatusservicio = ? AND AR.susp_fecha > ? THEN ?
                ELSE S.custrecord_cryo_estatusservicio
              END AS est
       FROM netsuite_services S
       JOIN netsuite_contracts C ON C.netsuite_id = S.custrecord_cryo_idcontrato
       LEFT JOIN AR ON C.custrecord_cryo_subsidiariacontrato = ? AND AR.cntcod = LTRIM(RTRIM(C.custrecord_cryo_contratosistemaanterior))
       WHERE ISNULL(S.isinactive, 'F') <> 'T'
         AND S.custrecord_cryo_tipodeserv IN (?, ?, ?, ?, ?, ?)
         AND C.custrecord_cryo_subsidiariacontrato IN (${subs.map(() => '?').join(', ')})
         AND ${SERVICIO_DATE_SQL} BETWEEN ? AND ?
     )
     SELECT sub, tipo, est, COUNT(*) AS n
     FROM X
     GROUP BY sub, tipo, est`,
    [
      STATUS_CANCELADO,
      cutoff,
      cutoff,
      STATUS_SUSPENDIDO,
      STATUS_ACTIVO,
      STATUS_SUSPENDIDO,
      cutoff,
      STATUS_ACTIVO,
      ARGENTINA_SUBSIDIARIA,
      TIPO_SANGRE,
      TIPO_TEJIDO,
      TIPO_FIBROBLASTOS,
      TIPO_MESENQUIMAL_LOCAL,
      TIPO_MESENQUIMAL_SISTEMICA,
      TIPO_PLACENTA,
      ...subs,
      start,
      cutoff,
    ],
  );

  const brands: BrandStorage[] = CORE_BRANDS.map((config) => {
    const byStatus = new Map<string, StatusCount>();
    for (const row of servicioRows) {
      if (row.sub !== config.subsidiaria || (row.tipo !== TIPO_SANGRE && row.tipo !== TIPO_TEJIDO)) continue;
      const est = row.est ?? '';
      const n = Number(row.n);
      const entry = byStatus.get(est) ?? { estatus: est, label: SERVICIO_STATUS_LABELS[est] ?? (est ? `Estatus ${est}` : 'Sin estatus'), blood: 0, tissue: 0 };
      if (row.tipo === TIPO_SANGRE) entry.blood += n;
      else entry.tissue += n;
      byStatus.set(est, entry);
    }
    return { ...config, byStatus: Array.from(byStatus.values()) };
  });

  brands.push(...(await getBrazilStorage(db, start, cutoff)), ...(await getColombiaStorage(db, start, cutoff)));

  const fcells: FcellsCount[] = [];
  const placenta: PlacentaCount[] = [];
  for (const row of servicioRows) {
    const country = COUNTRY_BY_SUBSIDIARIA[row.sub];
    const status = SERVICIO_STATUS_LABELS[row.est ?? ''] ?? 'Sin estatus';
    const category = SERVICIO_FCELLS_CATEGORY[row.tipo];
    if (category) fcells.push({ subsidiaria: row.sub, country, category, status, n: Number(row.n) });
    if (row.tipo === TIPO_PLACENTA) placenta.push({ subsidiaria: row.sub, country, status, n: Number(row.n) });
  }

  // The Fcells record itself (customrecord_cryo_fcells). A record with no subsidiaria is FCells
  // México's - every one of them carries an FCells México producto.
  const fcellsRows: Array<{ sub: string | null; producto: string | null; mesenquimal: string | null; est: string | null; n: number }> = await db.raw(
    `SELECT custrecord_cryo_subsidiariafcells AS sub, custrecord_cryo_productofcells AS producto, custrecord_cryo_fcells_mesenquimal AS mesenquimal,
            custrecord_cryo_estatusfcells AS est, COUNT(*) AS n
     FROM netsuite_fcells_contratos
     WHERE ISNULL(isinactive, 'F') <> 'T'
       AND ISNULL(TRY_CONVERT(date, custrecord_cryo_fecha_procesamiento, 103),
             ISNULL(TRY_CONVERT(date, custrecord_cryo_fechaalta, 103), ISNULL(TRY_CONVERT(date, LEFT(created, 10), 103), '19000101'))) BETWEEN ? AND ?
     GROUP BY custrecord_cryo_subsidiariafcells, custrecord_cryo_productofcells, custrecord_cryo_fcells_mesenquimal, custrecord_cryo_estatusfcells`,
    [start, cutoff],
  );
  for (const row of fcellsRows) {
    fcells.push({
      subsidiaria: row.sub ?? FCELLS_SUBSIDIARIA,
      country: COUNTRY_BY_SUBSIDIARIA[row.sub ?? FCELLS_SUBSIDIARIA] ?? 'México',
      category: fcellsCategory(row.producto, row.mesenquimal),
      status: FCELLS_STATUS_LABELS[row.est ?? ''] ?? 'Sin estatus',
      n: Number(row.n),
    });
  }

  return { from, cutoff, brands, fcells, placenta };
}

/**
 * Brazil contracts sold within [start, cutoff], one sample each (Sangre or Tejido). The export has
 * cancellation dates, so a contract cancelled/closed after the cutoff counts as Activo for that
 * month; one without a date keeps its current status.
 */
async function getBrazilStorage(db: Knex, start: string, cutoff: string): Promise<BrandStorage[]> {
  const rows: Array<{ marca: string; tipo: string; est: string; n: number }> = await db.raw(
    `SELECT marca, tipo, est, COUNT(*) AS n
     FROM (
       SELECT marca, tipo, CASE WHEN fecha_cancelacion > ? THEN 'ATIVO' ELSE estatus END AS est
       FROM brazil_contracts
       WHERE ISNULL(fecha_venta, '19000101') BETWEEN ? AND ?
     ) B
     GROUP BY marca, tipo, est`,
    [cutoff, start, cutoff],
  );

  return BRAZIL_BRANDS.map(({ marca, ...config }) => {
    const byStatus = new Map<string, StatusCount>();
    for (const row of rows) {
      if (row.marca !== marca) continue;
      const entry = byStatus.get(row.est) ?? { estatus: row.est, label: BRAZIL_STATUS_LABELS[row.est] ?? row.est, blood: 0, tissue: 0 };
      if (row.tipo === 'Tejido') entry.tissue += Number(row.n);
      else entry.blood += Number(row.n);
      byStatus.set(row.est, entry);
    }
    return { ...config, byStatus: Array.from(byStatus.values()) };
  });
}

/**
 * Colombia Sangre/Tejido servicios per brand and servicio status, within [start, cutoff] by the servicio's
 * start date (in the future for a baby not yet born), else its creation date. Same idea as México:
 * the status is NetSuite's current one.
 */
async function getColombiaStorage(db: Knex, start: string, cutoff: string): Promise<BrandStorage[]> {
  const rows: Array<{ marca: string; tipo: string; est: string | null; n: number }> = await db.raw(
    `SELECT C.custrecord_nso_cc_marca_contrato_co AS marca, S.custrecord_nso_cs_contracted_service AS tipo,
            S.custrecord_nso_cs_service_status AS est, COUNT(*) AS n
     FROM netsuite_colombia_contract_services S
     JOIN netsuite_colombia_contracts C ON C.netsuite_id = S.custrecord_nso_cs_join_serv_to_master
     WHERE ISNULL(S.isinactive, 'F') <> 'T' AND ISNULL(C.isinactive, 'F') <> 'T'
       AND S.custrecord_nso_cs_contracted_service IN (?, ?)
       AND ISNULL(TRY_CONVERT(date, S.custrecord_nso_cs_start_date, 103), ISNULL(TRY_CONVERT(date, LEFT(S.created, 10), 103), '19000101')) BETWEEN ? AND ?
     GROUP BY C.custrecord_nso_cc_marca_contrato_co, S.custrecord_nso_cs_contracted_service, S.custrecord_nso_cs_service_status`,
    [CO_TIPO_SANGRE, CO_TIPO_TEJIDO, start, cutoff],
  );

  return COLOMBIA_BRANDS.map(({ marca, ...config }) => {
    const byStatus = new Map<string, StatusCount>();
    for (const row of rows) {
      if (row.marca !== marca) continue;
      const est = row.est ?? '';
      const entry = byStatus.get(est) ?? { estatus: est, label: COLOMBIA_STATUS_LABELS[est] ?? (est ? `Estatus ${est}` : 'Sin estatus'), blood: 0, tissue: 0 };
      if (row.tipo === CO_TIPO_TEJIDO) entry.tissue += Number(row.n);
      else entry.blood += Number(row.n);
      byStatus.set(est, entry);
    }
    return { ...config, byStatus: Array.from(byStatus.values()) };
  });
}

export interface ChurnRow {
  subsidiaria: string;
  brand: string;
  country: string;
  /** Contracts in storage at the start of the period. Null = the brand doesn't process Sangre/Tejido/ADN. */
  inicio: number | null;
  /** Contracts cancelled during the period. Null = no cancellation date to count them by (or no
   * Sangre/Tejido/ADN at all) - shown as "--", never as 0. */
  abandonos: number | null;
  /** abandonos / inicio × 100. */
  tasaAbandono: number | null;
  /** Contracts whose first Sangre/Tejido/ADN servicio was processed during the period. */
  nuevos: number | null;
  /** inicio - abandonos + nuevos. */
  final: number | null;
  /** final / inicio × 100 - 100. */
  tasaCrecimiento: number | null;
  /** 100 - abandonos × 100 / nuevos - same figure as the legacy report's AbandonosVsNuevos. */
  abandonosVsNuevos: number | null;
  /** Why some figures are "--". */
  nota: string | null;
}

const round2 = (value: number) => Math.round(value * 100) / 100;

const NOTA_SIN_FECHA_CANCELACION = 'Sin fecha de cancelación en NetSuite: no se pueden contar abandonos.';
const NOTA_NO_PROCESA = 'No procesa sangre, tejido ni ADN.';

function formatDmy(iso: string): string {
  return `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
}

/** Why Argentina's abandonos may undercount for this period - null when the history covers it. */
function argentinaNota(from: string, to: string, coverage: { desde: string; hasta: string } | null): string | null {
  if (!coverage) return NOTA_SIN_FECHA_CANCELACION;
  const parts: string[] = [];
  // The history starts on its first change - treat its whole first month as covered.
  if (from < `${coverage.desde.slice(0, 7)}-01`) parts.push(`el historial de estatus de Argentina empieza el ${formatDmy(coverage.desde)}; los cancelados antes no se cuentan como abandono`);
  if (to > coverage.hasta) parts.push(`el historial llega al ${formatDmy(coverage.hasta)}; los cambios posteriores aún no están cargados`);
  return parts.length ? `Abandonos parciales: ${parts.join('; ')}.` : null;
}

/** Brands that don't process Sangre/Tejido/ADN - listed anyway, every figure "--". */
const CHURN_NON_CORE_BRANDS: BrandConfig[] = [{ subsidiaria: FCELLS_SUBSIDIARIA, brand: 'FCells', country: 'México' }];

// Colombia contract status (custrecord_nso_cc_status, labels confirmed in NetSuite): 1 Activo, 2 Vencido,
// 4 Renovado, 6 Inactivo. Vencido is out of storage (no date, so out before any period). Inactivo is
// the abandono: dated by inactivo_desde, which our sync records since CO_INACTIVO_TRACKED_SINCE
// (NetSuite keeps no such date); the ones already Inactivo before that carry 1900-01-01.
const CO_STATUS_VENCIDO = '2';
const CO_STATUS_INACTIVO = '6';
const CO_INACTIVO_TRACKED_SINCE = '2026-11-25';
const NOTA_CO_INACTIVO_PARCIAL =
  'Abandono = contrato en "Inactivo". NetSuite no guarda cuándo cambió; se registra desde el 25/11/2026, así que los que pasaron a Inactivo antes no se cuentan como abandono.';
// Brazil statuses that end a contract - both carry fecha_cancelacion.
const BRAZIL_ENDED = ['CANCELADO', 'ENCERRADO'];

function churnRow(config: BrandConfig, inicio: number | null, abandonos: number | null, nuevos: number | null, nota: string | null): ChurnRow {
  const final = inicio !== null && abandonos !== null && nuevos !== null ? inicio - abandonos + nuevos : null;
  return {
    subsidiaria: config.subsidiaria,
    brand: config.brand,
    country: config.country,
    inicio,
    abandonos,
    tasaAbandono: inicio && abandonos !== null ? round2((abandonos / inicio) * 100) : null,
    nuevos,
    final,
    tasaCrecimiento: inicio && final !== null ? round2((final * 100) / inicio - 100) : null,
    abandonosVsNuevos: nuevos && abandonos !== null ? round2(100 - (abandonos * 100) / nuevos) : null,
    nota,
  };
}

/**
 * Abandonment per LATAM brand over [from, to], at contract level, mirroring the legacy
 * CW_ChrunRate_Obtener with NetSuite data:
 * - a contract's start is its first processed Sangre/Tejido/ADN servicio (contracts have no
 *   processing date of their own filled in). Without one, the earlier of the baby's birth date and
 *   the contract's creation date: thousands of historical contracts were loaded into NetSuite on
 *   8-11 Aug 2026 with no processing date (their birth date is the real one), while a new sale is
 *   created before the birth (its creation date is the sale);
 * - Inicio: started before `from`, not Disposición/Retirado, not suspended before `from` (only
 *   Argentina's history dates a suspension - elsewhere it's treated as already in effect), and not
 *   cancelled before `from` - a Cancelado contract with no cancellation date counts as cancelled before;
 * - Abandonos: Cancelado with a cancellation date inside the period - custrecord_cryo_mx_fechacancelacion
 *   (México, recorded since October 2026) or Argentina's status history (since January 2023). Perú
 *   gets Inicio and Nuevos but abandonos (and everything derived from it) "--";
 * - Nuevos: started inside the period.
 * Brazil comes from brazil_contracts (sale date, cancellation date - fully countable). Colombia from
 * its own contract record (start date; abandono = status Inactivo, dated by our own inactivo_desde). Brands that don't
 * process Sangre/Tejido/ADN (FCells) are listed with every figure "--".
 */
export async function getChurnReport(db: Knex, from: string, to: string): Promise<ChurnRow[]> {
  const subs = CORE_BRANDS.map((b) => b.subsidiaria);
  const [coverageRow] = await db.raw(
    `SELECT CONVERT(varchar(10), MIN(fecha), 23) AS desde, CONVERT(varchar(10), MAX(fecha), 23) AS hasta FROM argentina_contract_status_changes`,
  );
  const argentinaCoverage: { desde: string; hasta: string } | null = coverageRow?.desde ? { desde: coverageRow.desde, hasta: coverageRow.hasta } : null;
  const [rows, brazilRows, colombiaRows]: [
    Array<{ sub: string; inicio: number; abandonos: number; nuevos: number }>,
    Array<{ marca: string; inicio: number; abandonos: number; nuevos: number }>,
    Array<{ marca: string; inicio: number; abandonos: number; nuevos: number }>,
  ] = await Promise.all([
    db.raw(
      `WITH entry AS (
         SELECT S.custrecord_cryo_idcontrato AS cid, MIN(TRY_CONVERT(date, S.custrecord_cryo_fecha_procesoserv, 103)) AS fecha
         FROM netsuite_services S
         WHERE ISNULL(S.isinactive, 'F') <> 'T' AND S.custrecord_cryo_tipodeserv IN (?, ?, ?)
         GROUP BY S.custrecord_cryo_idcontrato
       ), AR AS (
         -- Argentina's latest Cancelado / Suspendido date per contract (a contract can go back and forth).
         SELECT cntcod, MAX(CASE WHEN estado = 'Cancelado' THEN fecha END) AS cancel_fecha, MAX(CASE WHEN estado = 'Suspendido' THEN fecha END) AS susp_fecha
         FROM argentina_contract_status_changes
         GROUP BY cntcod
       ), K AS (
         SELECT C.custrecord_cryo_subsidiariacontrato AS sub, C.custrecord_cryo_estatus AS est,
                ISNULL(E.fecha, CASE WHEN N.nac IS NOT NULL AND (N.creado IS NULL OR N.nac < N.creado) THEN N.nac ELSE N.creado END) AS inicio_fecha,
                ISNULL(TRY_CONVERT(date, JSON_VALUE(C.raw_data, '$.custrecord_cryo_mx_fechacancelacion'), 103), AR.cancel_fecha) AS cancel_fecha,
                AR.susp_fecha
         FROM netsuite_contracts C
         JOIN entry E ON E.cid = C.netsuite_id
         CROSS APPLY (SELECT TRY_CONVERT(date, C.custrecord_cryo_fechanacimiento, 103) AS nac, TRY_CONVERT(date, LEFT(C.created, 10), 103) AS creado) N
         LEFT JOIN AR ON C.custrecord_cryo_subsidiariacontrato = ? AND AR.cntcod = LTRIM(RTRIM(C.custrecord_cryo_contratosistemaanterior))
         WHERE C.custrecord_cryo_subsidiariacontrato IN (${subs.map(() => '?').join(', ')})
       )
       SELECT sub,
         SUM(CASE WHEN inicio_fecha < ? AND ISNULL(est, '') NOT IN (?, ?)
                   AND NOT (est = ? AND (susp_fecha IS NULL OR susp_fecha < ?))
                   AND NOT (est = ? AND (cancel_fecha IS NULL OR cancel_fecha < ?)) THEN 1 ELSE 0 END) AS inicio,
         SUM(CASE WHEN est = ? AND cancel_fecha BETWEEN ? AND ? THEN 1 ELSE 0 END) AS abandonos,
         SUM(CASE WHEN inicio_fecha BETWEEN ? AND ? THEN 1 ELSE 0 END) AS nuevos
       FROM K
       GROUP BY sub`,
      [
        TIPO_SANGRE,
        TIPO_TEJIDO,
        TIPO_ADN,
        ARGENTINA_SUBSIDIARIA,
        ...subs,
        from,
        STATUS_DISPOSICION,
        STATUS_RETIRADO,
        STATUS_SUSPENDIDO,
        from,
        STATUS_CANCELADO,
        from,
        STATUS_CANCELADO,
        from,
        to,
        from,
        to,
      ],
    ),
    // Brazil: one contract per sample; a contract starts at its sale and ends (Cancelado / Encerrado)
    // at fecha_cancelacion - an ended one without a date counts as ended before `from`.
    db.raw(
      `SELECT marca,
         SUM(CASE WHEN fecha_venta < ? AND NOT (estatus IN (?, ?) AND (fecha_cancelacion IS NULL OR fecha_cancelacion < ?)) THEN 1 ELSE 0 END) AS inicio,
         SUM(CASE WHEN estatus IN (?, ?) AND fecha_cancelacion BETWEEN ? AND ? THEN 1 ELSE 0 END) AS abandonos,
         SUM(CASE WHEN fecha_venta BETWEEN ? AND ? THEN 1 ELSE 0 END) AS nuevos
       FROM brazil_contracts
       GROUP BY marca`,
      [from, ...BRAZIL_ENDED, from, ...BRAZIL_ENDED, from, to, from, to],
    ),
    // Colombia: the contract's start date (else its added date). Vencido is out of storage with no
    // date (out before `from`); Inactivo = abandono on inactivo_desde (undated = out before `from`).
    db.raw(
      `WITH K AS (
         SELECT custrecord_nso_cc_marca_contrato_co AS marca, custrecord_nso_cc_status AS est, inactivo_desde,
                ISNULL(TRY_CONVERT(date, custrecord_nso_cc_date_start, 103), TRY_CONVERT(date, custrecord_nso_cc_date_added, 103)) AS inicio_fecha
         FROM netsuite_colombia_contracts
         WHERE ISNULL(isinactive, 'F') <> 'T'
       )
       SELECT marca,
         SUM(CASE WHEN inicio_fecha < ? AND ISNULL(est, '') <> ?
                   AND NOT (est = ? AND (inactivo_desde IS NULL OR inactivo_desde < ?)) THEN 1 ELSE 0 END) AS inicio,
         SUM(CASE WHEN est = ? AND inactivo_desde BETWEEN ? AND ? THEN 1 ELSE 0 END) AS abandonos,
         SUM(CASE WHEN inicio_fecha BETWEEN ? AND ? THEN 1 ELSE 0 END) AS nuevos
       FROM K
       GROUP BY marca`,
      [from, CO_STATUS_VENCIDO, CO_STATUS_INACTIVO, from, CO_STATUS_INACTIVO, from, to, from, to],
    ),
  ]);

  const netsuite = CORE_BRANDS.map((config) => {
    const row = rows.find((r) => r.sub === config.subsidiaria);
    const isArgentina = config.subsidiaria === ARGENTINA_SUBSIDIARIA;
    const hasCancelDate = CHURN_SUBSIDIARIAS.includes(config.subsidiaria) || (isArgentina && argentinaCoverage !== null);
    const nota = isArgentina ? argentinaNota(from, to, argentinaCoverage) : hasCancelDate ? null : NOTA_SIN_FECHA_CANCELACION;
    return churnRow(config, Number(row?.inicio ?? 0), hasCancelDate ? Number(row?.abandonos ?? 0) : null, Number(row?.nuevos ?? 0), nota);
  });
  const brazil = BRAZIL_BRANDS.map(({ marca, ...config }) => {
    const row = brazilRows.find((r) => r.marca === marca);
    return churnRow(config, Number(row?.inicio ?? 0), Number(row?.abandonos ?? 0), Number(row?.nuevos ?? 0), null);
  });
  const colombia = COLOMBIA_BRANDS.map(({ marca, ...config }) => {
    const row = colombiaRows.find((r) => r.marca === marca);
    // Periods starting before tracking began undercount abandonos - say so instead of hiding them.
    const nota = from < CO_INACTIVO_TRACKED_SINCE ? NOTA_CO_INACTIVO_PARCIAL : null;
    return churnRow(config, Number(row?.inicio ?? 0), Number(row?.abandonos ?? 0), Number(row?.nuevos ?? 0), nota);
  });
  const nonCore = CHURN_NON_CORE_BRANDS.map((config) => churnRow(config, null, null, null, NOTA_NO_PROCESA));

  return [...netsuite, ...brazil, ...colombia, ...nonCore];
}

/**
 * Anualidades LATAM - storage charges (partidas) grouped by "cosecha": the month they fall due
 * (custrecord_cryo_fechalimitepago), per country. Anualidad = every partida that isn't the
 * processing charge - each country words it differently (México "Anualidad"/"Cargo por anualidad"/
 * "Cargo por N año(s)", Argentina "Almacenamiento", Perú "Mantenimiento anual"); processing is
 * flagged by custrecord_cryo_linea_procesamiento in Argentina/Perú but only by its wording in México.
 *
 * Only anualidades already due or due in the current month are reported (ANUALIDADES_DUE_RULE) -
 * a future month in the range just comes back empty. Money is in USD at NetSuite's current
 * exchange rate (netsuite_currencies), so countries billing in other currencies can be summed.
 * Cobradas = partidas in status Pagado.
 */
export const ANUALIDADES_DUE_RULE = 'Solo anualidades ya vencidas o que vencen en el mes en curso';

const PARTIDA_PAGADO = '1';
const USD_CURRENCY_ID = '2';

export interface AnualidadCosechaRow {
  country: string;
  /** Due month, YYYY-MM. */
  month: string;
  units: number;
  unitsPaid: number;
  amountUsd: number;
  amountPaidUsd: number;
}

export interface AnualidadesReport {
  from: string;
  to: string;
  /** Last day counted: end of the current month (see ANUALIDADES_DUE_RULE). */
  dueLimit: string;
  rule: string;
  rows: AnualidadCosechaRow[];
}

/** The NetSuite subsidiarias the anualidades reports cover, narrowed to one empresa when given. An
 * empresa outside them (Brasil, Colombia - not in NetSuite partidas) matches nothing: the
 * placeholder keeps the `IN (...)` valid and returns no rows. */
function anualidadSubs(empresa: string | null): string[] {
  const all = Object.keys(COUNTRY_BY_SUBSIDIARIA);
  if (!empresa) return all;
  return all.includes(empresa) ? [empresa] : ['__none__'];
}

/** `from`/`to` are YYYY-MM (inclusive); either may be in the future. */
export async function getAnualidadesReport(db: Knex, from: string, to: string, empresa: string | null = null): Promise<AnualidadesReport> {
  const start = `${from}-01`;
  const end = monthCutoff(to);
  const now = new Date();
  const dueLimit = monthCutoff(`${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`);
  const subs = anualidadSubs(empresa);

  const rows: Array<{ sub: string; ym: string; units: number; units_paid: number; usd: number | null; usd_paid: number | null }> = await db.raw(
    `SELECT sub, FORMAT(due, 'yyyy-MM') AS ym, COUNT(*) AS units, SUM(paid) AS units_paid, SUM(usd) AS usd, SUM(paid * usd) AS usd_paid
     FROM (
       SELECT ISNULL(P.custrecord_cryo_subsidiaria_partida, C.custrecord_cryo_subsidiariacontrato) AS sub,
              TRY_CONVERT(date, P.custrecord_cryo_fechalimitepago, 103) AS due,
              CASE WHEN P.custrecord_cryo_estatuspartida = ? THEN 1 ELSE 0 END AS paid,
              TRY_CONVERT(decimal(18, 2), P.custrecord_cryo_importepartida) * ISNULL(CUR.exchangerate, 1) / USD.exchangerate AS usd
       FROM netsuite_partidas P
       LEFT JOIN netsuite_contracts C ON C.netsuite_id = P.custrecord_cryo_numcontrato
       LEFT JOIN netsuite_currencies CUR ON CUR.netsuite_id = P.custrecord_cryo_monedapartida
       CROSS JOIN (SELECT exchangerate FROM netsuite_currencies WHERE netsuite_id = ?) USD
       WHERE ISNULL(P.isinactive, 'F') <> 'T'
         AND ISNULL(P.custrecord_cryo_linea_procesamiento, 'F') <> 'T'
         AND UPPER(ISNULL(P.custrecord_cryo_concepto, '')) NOT LIKE '%PROCESAMIENTO%'
         AND UPPER(ISNULL(P.custrecord_cryo_concepto, '')) NOT LIKE 'INSCRIP%'
     ) X
     WHERE due BETWEEN ? AND ? AND due <= ?
       AND sub IN (${subs.map(() => '?').join(', ')})
     GROUP BY sub, FORMAT(due, 'yyyy-MM')`,
    [PARTIDA_PAGADO, USD_CURRENCY_ID, start, end, dueLimit, ...subs],
  );

  // Several subsidiarias share a country (México: Cryo-Cell, BCU, BSCU) - merge them.
  const byKey = new Map<string, AnualidadCosechaRow>();
  for (const row of rows) {
    const country = COUNTRY_BY_SUBSIDIARIA[row.sub];
    const key = `${country}|${row.ym}`;
    const entry = byKey.get(key) ?? { country, month: row.ym, units: 0, unitsPaid: 0, amountUsd: 0, amountPaidUsd: 0 };
    entry.units += Number(row.units);
    entry.unitsPaid += Number(row.units_paid);
    entry.amountUsd += Number(row.usd ?? 0);
    entry.amountPaidUsd += Number(row.usd_paid ?? 0);
    byKey.set(key, entry);
  }

  const result = Array.from(byKey.values())
    .map((r) => ({ ...r, amountUsd: Math.round(r.amountUsd * 100) / 100, amountPaidUsd: Math.round(r.amountPaidUsd * 100) / 100 }))
    .sort((a, b) => a.month.localeCompare(b.month) || a.country.localeCompare(b.country));
  return { from, to, dueLimit, rule: ANUALIDADES_DUE_RULE, rows: result };
}

/** Last day of a YYYY-MM month, as YYYY-MM-DD. */
function monthCutoff(month: string): string {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}

export interface AnualidadFlujoRow {
  country: string;
  /** YYYY-MM. */
  month: string;
  /** Anualidades whose first charge falls due this month. */
  inician: number;
  inicianUsd: number;
  /** Every anualidad charge due this month. */
  cobran: number;
  cobranUsd: number;
  /** Anualidades whose last charge falls due this month. */
  terminan: number;
  terminanUsd: number;
}

/** A contract's first charge in NetSuite only counts as its anualidad starting when due within this
 * many years of the contract's start - see getAnualidadesFlujoReport. */
const ANUALIDAD_START_WINDOW_YEARS = 2;

export interface AnualidadesFlujoReport {
  from: string;
  to: string;
  rows: AnualidadFlujoRow[];
}

/**
 * Anualidades flow per month and country over [from, to] (YYYY-MM, any future month): how many
 * anualidades start (their first charge is due that month), how many charges are due, and how many
 * end (their last charge is due that month) - units and USD (the charge's own amount, at NetSuite's
 * current exchange rate). One "anualidad" = one contract's servicio type (custrecord_cryo_servtipo):
 * its yearly storage charges, same partida filter as getAnualidadesReport. Unlike that report there's
 * no "already due" cutoff - the point is to see future charges.
 *
 * NetSuite only holds the charges it has generated, which leaves two artifacts the counts correct:
 * - Inician: historical Mexico contracts were migrated (Aug 2026) with only their current charge, so
 *   their "first" charge in NetSuite is 2026 - a first charge only counts as a start when it's due
 *   within ANUALIDAD_START_WINDOW_YEARS of the contract's start (baby's birth date, else contract
 *   start date);
 * - Terminan: a yearly plan's next charge appears when NetSuite generates it (a year ahead), so an
 *   active contract whose last charge is a plain yearly one due this year or next simply continues.
 *   A last charge does count as an end when it's prepaid (anticipo) or a "N AÑO(S) DEL PAQUETE"
 *   package, when the contract is no longer Activo, or when it's due outside that generation window
 *   (in the past = charging stopped; further ahead = a pre-generated schedule ends there).
 */
export async function getAnualidadesFlujoReport(db: Knex, from: string, to: string, empresa: string | null = null): Promise<AnualidadesFlujoReport> {
  const start = `${from}-01`;
  const end = monthCutoff(to);
  const subs = anualidadSubs(empresa);
  const currentYear = new Date().getFullYear();

  const rows: Array<{
    sub: string;
    ym: string;
    inician: number;
    inician_usd: number | null;
    cobran: number;
    cobran_usd: number | null;
    terminan: number;
    terminan_usd: number | null;
  }> = await db.raw(
    `WITH A AS (
       SELECT ISNULL(P.custrecord_cryo_subsidiaria_partida, C.custrecord_cryo_subsidiariacontrato) AS sub,
              P.custrecord_cryo_numcontrato AS cid,
              ISNULL(P.custrecord_cryo_servtipo, '') AS servtipo,
              TRY_CONVERT(date, P.custrecord_cryo_fechalimitepago, 103) AS due,
              TRY_CONVERT(decimal(18, 2), P.custrecord_cryo_importepartida) * ISNULL(CUR.exchangerate, 1) / USD.exchangerate AS usd,
              ISNULL(TRY_CONVERT(date, C.custrecord_cryo_fechanacimiento, 103), TRY_CONVERT(date, C.custrecord_cryo_finicio, 103)) AS contrato_inicio,
              CASE WHEN ISNULL(C.custrecord_cryo_estatus, '') = ? THEN 1 ELSE 0 END AS contrato_activo,
              CASE WHEN P.custrecord_cryo_linea_anticipo = 'T' OR UPPER(ISNULL(P.custrecord_cryo_concepto, '')) LIKE '%DEL PAQUETE%' THEN 1 ELSE 0 END AS plan_cerrado
       FROM netsuite_partidas P
       LEFT JOIN netsuite_contracts C ON C.netsuite_id = P.custrecord_cryo_numcontrato
       LEFT JOIN netsuite_currencies CUR ON CUR.netsuite_id = P.custrecord_cryo_monedapartida
       CROSS JOIN (SELECT exchangerate FROM netsuite_currencies WHERE netsuite_id = ?) USD
       WHERE ISNULL(P.isinactive, 'F') <> 'T'
         AND ISNULL(P.custrecord_cryo_linea_procesamiento, 'F') <> 'T'
         AND UPPER(ISNULL(P.custrecord_cryo_concepto, '')) NOT LIKE '%PROCESAMIENTO%'
         AND UPPER(ISNULL(P.custrecord_cryo_concepto, '')) NOT LIKE 'INSCRIP%'
         AND P.custrecord_cryo_numcontrato IS NOT NULL
     ), N AS (
       SELECT sub, due, usd, contrato_inicio, contrato_activo, plan_cerrado,
              ROW_NUMBER() OVER (PARTITION BY cid, servtipo ORDER BY due ASC) AS n_asc,
              ROW_NUMBER() OVER (PARTITION BY cid, servtipo ORDER BY due DESC) AS n_desc
       FROM A
       WHERE due IS NOT NULL
     ), R AS (
       SELECT sub, due, usd,
              CASE WHEN n_asc = 1 AND contrato_inicio IS NOT NULL AND due <= DATEADD(year, ?, contrato_inicio) THEN 1 ELSE 0 END AS es_primera,
              CASE WHEN n_desc = 1 AND (plan_cerrado = 1 OR contrato_activo = 0 OR YEAR(due) NOT IN (?, ?)) THEN 1 ELSE 0 END AS es_ultima
       FROM N
     )
     SELECT sub, FORMAT(due, 'yyyy-MM') AS ym,
            SUM(es_primera) AS inician, SUM(es_primera * usd) AS inician_usd,
            COUNT(*) AS cobran, SUM(usd) AS cobran_usd,
            SUM(es_ultima) AS terminan, SUM(es_ultima * usd) AS terminan_usd
     FROM R
     WHERE due BETWEEN ? AND ?
       AND sub IN (${subs.map(() => '?').join(', ')})
     GROUP BY sub, FORMAT(due, 'yyyy-MM')`,
    [STATUS_ACTIVO, USD_CURRENCY_ID, ANUALIDAD_START_WINDOW_YEARS, currentYear, currentYear + 1, start, end, ...subs],
  );

  // Several subsidiarias share a country (México: Cryo-Cell, BCU, BSCU, FCells) - merge them.
  const byKey = new Map<string, AnualidadFlujoRow>();
  for (const row of rows) {
    const country = COUNTRY_BY_SUBSIDIARIA[row.sub];
    const key = `${country}|${row.ym}`;
    const entry = byKey.get(key) ?? { country, month: row.ym, inician: 0, inicianUsd: 0, cobran: 0, cobranUsd: 0, terminan: 0, terminanUsd: 0 };
    entry.inician += Number(row.inician);
    entry.inicianUsd += Number(row.inician_usd ?? 0);
    entry.cobran += Number(row.cobran);
    entry.cobranUsd += Number(row.cobran_usd ?? 0);
    entry.terminan += Number(row.terminan);
    entry.terminanUsd += Number(row.terminan_usd ?? 0);
    byKey.set(key, entry);
  }

  const round = (v: number) => Math.round(v * 100) / 100;
  const result = Array.from(byKey.values())
    .map((r) => ({ ...r, inicianUsd: round(r.inicianUsd), cobranUsd: round(r.cobranUsd), terminanUsd: round(r.terminanUsd) }))
    .sort((a, b) => a.month.localeCompare(b.month) || a.country.localeCompare(b.country));
  return { from, to, rows: result };
}
