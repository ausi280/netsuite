import { useMemo, useState } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { AppShell } from '../components/layout/AppShell';
import { LoadingState } from '../components/common/LoadingState';
import { ErrorState } from '../components/common/ErrorState';
import chartStyles from '../components/charts/charts.module.css';
import { useAdministracionReport } from '../hooks/useAdministracionReport';
import { AnualidadesLatamSection } from '../components/reports/AnualidadesLatamSection';
import { AnualidadesFlujoSection } from '../components/reports/AnualidadesFlujoSection';
import type { AdministracionBrandStorage, AdministracionChurnRow, AdministracionReport } from '../api/types';
import { buildCsvBlob } from '../utils/csv';
import { downloadBlob } from '../utils/downloadBlob';
import styles from './CommissionsPage.module.css';
import pageStyles from './AdministracionReportPage.module.css';

const COUNTRY_ORDER = ['México', 'Argentina', 'Perú', 'Colombia', 'Brasil'];

/** Report order of statuses; any other label NetSuite returns goes after these, alphabetically. */
const STATUS_ORDER = ['Activo', 'Almacenado', 'Seguridad total', 'Suspendido', 'Cancelado', 'Vencido', 'Renovado', 'Abandono', 'Encerrado', 'Baja', 'Disposición', 'Retirado del tanque', 'Sin estatus'];
// Fixed color per status (never by rank), from the same categorical palette as the HR charts.
const STATUS_PALETTE = [
  'var(--color-primary)',
  'var(--color-neutral-800)',
  'var(--color-secondary)',
  'var(--color-neutral-300)',
  'var(--color-primary-tint1)',
  'var(--color-secondary-tint1)',
  'var(--color-primary-tint2)',
  'var(--color-secondary-tint2)',
  'var(--color-primary-tint3)',
];

type TipoKey = 'blood' | 'tissue';
const TIPO_LABELS: Record<TipoKey, string> = { blood: 'Sangre', tissue: 'Tejido' };

const fmt = new Intl.NumberFormat('es-MX');
const formatCount = (value: number) => fmt.format(value);
const formatPct = (value: number | null) => (value === null ? '—' : `${value.toLocaleString('es-MX', { maximumFractionDigits: 2 })}%`);

/** Local-time YYYY-MM-DD. */
function toDateOnly(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function formatDate(value: string): string {
  const [y, m, d] = value.split('-');
  return `${d}/${m}/${y}`;
}

function sortStatuses(labels: Iterable<string>): string[] {
  const rank = (label: string) => {
    const i = STATUS_ORDER.indexOf(label);
    return i === -1 ? STATUS_ORDER.length : i;
  };
  return Array.from(new Set(labels)).sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
}

function statusColor(label: string): string {
  const i = STATUS_ORDER.indexOf(label);
  return STATUS_PALETTE[(i === -1 ? STATUS_ORDER.length - 1 : i) % STATUS_PALETTE.length];
}

function byCountryOrder(a: string, b: string): number {
  const ia = COUNTRY_ORDER.indexOf(a);
  const ib = COUNTRY_ORDER.indexOf(b);
  return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
}

/** Pivot `items` into rows (by `rowKey`) × status columns, summing `value` per cell. */
function pivotByStatus<T>(items: T[], rowKey: (item: T) => string, status: (item: T) => string, value: (item: T) => number) {
  const rows = new Map<string, Map<string, number>>();
  for (const item of items) {
    const row = rows.get(rowKey(item)) ?? new Map<string, number>();
    row.set(status(item), (row.get(status(item)) ?? 0) + value(item));
    rows.set(rowKey(item), row);
  }
  return rows;
}

/** One row per section × brand/type × country × status - every status its own row, never summed. */
function downloadStorageCsv(report: AdministracionReport, country: string, empresa: string, empresaLabel: string) {
  const { from, cutoff } = report.storage;
  const { brands, fcells, placenta } = filterStorage(report.storage, country, empresa);
  const start = from ?? '';
  const rows: Array<Array<string | number | null>> = [];
  for (const b of brands) {
    for (const status of sortStatuses(b.byStatus.map((s) => s.label))) {
      const s = b.byStatus.find((x) => x.label === status)!;
      rows.push([start, cutoff, 'Core', b.brand, b.country, status, s.blood, s.tissue, null]);
    }
  }
  // The Fcells record and Fcells-type servicios can produce the same type/country/status - merge them.
  const fcellsTotals = new Map<string, number>();
  for (const f of fcells) {
    const key = [f.category, f.country, f.status].join('\u0000');
    fcellsTotals.set(key, (fcellsTotals.get(key) ?? 0) + f.n);
  }
  for (const [key, n] of fcellsTotals) {
    const [category, country, status] = key.split('\u0000');
    rows.push([start, cutoff, 'Fcells', category, country, status, null, null, n]);
  }
  const placentaTotals = new Map<string, number>();
  for (const p of placenta) {
    const key = [p.country, p.status].join('\u0000');
    placentaTotals.set(key, (placentaTotals.get(key) ?? 0) + p.n);
  }
  for (const [key, n] of placentaTotals) {
    const [country, status] = key.split('\u0000');
    rows.push([start, cutoff, 'Placenta', 'Placenta', country, status, null, null, n]);
  }
  const blob = buildCsvBlob(['Desde', 'Hasta', 'Sección', 'Marca / Tipo', 'País', 'Estatus', 'Sangre', 'Tejido', 'Cantidad'], rows);
  const countrySuffix = (country ? `-${country.toLowerCase()}` : '') + (empresaLabel ? `-${empresaLabel.toLowerCase().replace(/\s+/g, '-')}` : '');
  downloadBlob(blob, `administracion-almacenamiento-${from ?? 'inicio'}-a-${cutoff}${countrySuffix}.csv`);
}

/** Only the given country's / empresa's rows ('' = all). */
function filterStorage(storage: AdministracionReport['storage'], country: string, empresa: string) {
  if (!country && !empresa) return storage;
  const keep = (x: { country: string; subsidiaria: string }) => (!country || x.country === country) && (!empresa || x.subsidiaria === empresa);
  return {
    ...storage,
    brands: storage.brands.filter(keep),
    fcells: storage.fcells.filter(keep),
    placenta: storage.placenta.filter(keep),
  };
}

interface EmpresaOption {
  subsidiaria: string;
  brand: string;
  country: string;
}

/** Every empresa the report knows (storage brands + the abandonos rows, which add FCells), by country. */
function empresaOptions(report: AdministracionReport | undefined): EmpresaOption[] {
  if (!report) return [];
  const byKey = new Map<string, EmpresaOption>();
  for (const x of [...report.storage.brands, ...report.churn.rows]) {
    if (!byKey.has(x.subsidiaria)) byKey.set(x.subsidiaria, { subsidiaria: x.subsidiaria, brand: x.brand, country: x.country });
  }
  return Array.from(byKey.values()).sort((a, b) => byCountryOrder(a.country, b.country) || a.brand.localeCompare(b.brand));
}

// A churn figure the API couldn't compute (null) - per explicit instruction shown as "--".
const formatChurnCount = (value: number | null) => (value === null ? '--' : formatCount(value));
const formatChurnPct = (value: number | null) => (value === null ? '--' : formatPct(value));

interface AdministracionFilters {
  /** Empty = since the beginning. */
  from: string;
  to: string;
  /** Empty = every country. */
  country: string;
  /** One empresa's subsidiaria key; empty = every empresa. */
  empresa: string;
  churnFrom: string;
  churnTo: string;
}

const sameFilters = (a: AdministracionFilters, b: AdministracionFilters) =>
  a.from === b.from && a.to === b.to && a.country === b.country && a.empresa === b.empresa && a.churnFrom === b.churnFrom && a.churnTo === b.churnTo;

function downloadChurnCsv(report: AdministracionReport, rows: AdministracionChurnRow[]) {
  const { from, to } = report.churn;
  const dash = (value: number | null) => value ?? '--';
  const blob = buildCsvBlob(
    ['Empresa', 'País', 'Desde', 'Hasta', 'Inicio', 'Abandonos', 'Tasa abandono %', 'Nuevos', 'Final', 'Tasa crecimiento %', 'Abandonos vs nuevos %', 'Nota'],
    rows.map((r) => [
      r.brand,
      r.country,
      from,
      to,
      dash(r.inicio),
      dash(r.abandonos),
      dash(r.tasaAbandono),
      dash(r.nuevos),
      dash(r.final),
      dash(r.tasaCrecimiento),
      dash(r.abandonosVsNuevos),
      r.nota ?? '',
    ]),
  );
  downloadBlob(blob, `administracion-abandonos-${from}-a-${to}.csv`);
}

function StatusSwatch({ label }: { label: string }) {
  return <span className={chartStyles.legendSwatch} style={{ backgroundColor: statusColor(label) }} aria-hidden="true" />;
}

interface BrandChartRow {
  brand: string;
  country: string;
  [status: string]: string | number;
}

function BrandStatusTooltip({ active, payload, statuses }: { active?: boolean; payload?: Array<{ payload?: BrandChartRow }>; statuses: string[] }) {
  const row = active ? payload?.[0]?.payload : undefined;
  if (!row) return null;
  return (
    <div className={chartStyles.tooltip} role="status">
      <p className={chartStyles.tooltipLabel}>
        {row.brand} · {row.country}
      </p>
      {statuses
        .filter((s) => Number(row[s] ?? 0) > 0)
        .map((s) => (
          <div className={chartStyles.tooltipRow} key={s}>
            <span className={chartStyles.tooltipKey} style={{ backgroundColor: statusColor(s) }} aria-hidden="true" />
            <span className={chartStyles.tooltipValue}>{formatCount(Number(row[s]))}</span>
            <span className={chartStyles.tooltipMetric}>{s}</span>
          </div>
        ))}
    </div>
  );
}

/** One horizontal bar per brand, one segment per status (Sangre or Tejido) - each status keeps its own color. */
function BrandStatusChart({ brands, statuses, tipo }: { brands: AdministracionBrandStorage[]; statuses: string[]; tipo: TipoKey }) {
  const data: BrandChartRow[] = brands.map((b) => {
    const row: BrandChartRow = { brand: b.brand, country: b.country };
    for (const s of b.byStatus) row[s.label] = s[tipo];
    return row;
  });
  return (
    <div>
      <div className={chartStyles.legendRow}>
        {statuses.map((s) => (
          <span className={chartStyles.legendItem} key={s}>
            <StatusSwatch label={s} />
            {s}
          </span>
        ))}
      </div>
      <div style={{ width: '100%', height: brands.length * 40 + 40 }} role="img" aria-label={`${TIPO_LABELS[tipo]} por marca y estatus`}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} layout="vertical" margin={{ top: 4, right: 16, left: 8, bottom: 4 }}>
            <CartesianGrid stroke="var(--chart-grid)" horizontal={false} />
            <XAxis type="number" tickFormatter={formatCount} tick={{ fill: 'var(--chart-muted)', fontSize: 12 }} axisLine={false} tickLine={false} />
            <YAxis type="category" dataKey="brand" width={110} interval={0} tick={{ fill: 'var(--chart-muted)', fontSize: 12 }} axisLine={false} tickLine={false} />
            <Tooltip cursor={{ fill: 'var(--color-primary-soft)' }} content={<BrandStatusTooltip statuses={statuses} />} />
            {statuses.map((s) => (
              <Bar
                key={s}
                dataKey={s}
                stackId="status"
                fill={statusColor(s)}
                stroke="var(--color-white)"
                strokeWidth={1}
                maxBarSize={20}
                animationDuration={450}
              />
            ))}
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

/** Rows × status columns; each status is its own count, there's no total column. */
function StatusTable({
  rowHeader,
  rows,
  statuses,
  extraHeader,
  cell,
}: {
  rowHeader: string;
  rows: Array<{ key: string; label: string; extra?: string }>;
  statuses: string[];
  extraHeader?: string;
  cell: (rowKey: string, status: string) => string;
}) {
  return (
    <div className={pageStyles.tableWrapper}>
      <table className={chartStyles.table}>
        <thead>
          <tr>
            <th>{rowHeader}</th>
            {extraHeader ? <th>{extraHeader}</th> : null}
            {statuses.map((s) => (
              <th key={s}>
                <span className={pageStyles.statusHead}>
                  <StatusSwatch label={s} />
                  {s}
                </span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key}>
              <td>{r.label}</td>
              {extraHeader ? <td>{r.extra}</td> : null}
              {statuses.map((s) => (
                <td key={s}>{cell(r.key, s)}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * Reporte Administración - every figure comes from NetSuite (see
 * api/src-ts/reporting/administracionRepository.ts):
 * - Core: Sangre/Tejido servicios within the chosen date range (no start = everything up to the end date), by brand (subsidiaria), with
 *   every servicio status (Activo, Almacenado, Seguridad total, Suspendido, Cancelado, Disposición...)
 *   counted on its own - statuses are never summed into one total.
 * - Fcells: the Fcells record plus Fibroblastos/Mesenquimal servicios. Placenta: Placenta servicios.
 *   Both also split by status.
 * - Abandonos: contract-level churn for every LATAM brand over a date range ("--" where it can't be counted).
 * - Anualidades LATAM: cosechas by due month and country, with its own month range and Cargar
 *   button (see AnualidadesLatamSection).
 * Brazil (CordVida, CordCell) isn't in NetSuite yet - its Core rows come from the brands' own export
 * (brazil_contracts). Colombia (Stem, RedCord) comes from NetSuite's separate "Contrato Colombia"
 * record and its servicios, with Colombia's own statuses (Vencido, Renovado, Inactivo).
 */
export function AdministracionReportPage() {
  // Filters are edited as a draft and only applied with "Cargar" - the report takes a few seconds,
  // and reloading on every change made it look like the numbers were wrong while it caught up.
  const [draft, setDraft] = useState<AdministracionFilters>(() => {
    const now = new Date();
    return { from: '', to: toDateOnly(now), country: '', empresa: '', churnFrom: toDateOnly(new Date(now.getFullYear(), 0, 1)), churnTo: toDateOnly(now) };
  });
  const [applied, setApplied] = useState<AdministracionFilters>(draft);
  const [chartTipo, setChartTipo] = useState<TipoKey>('blood');
  const setFilter = (patch: Partial<AdministracionFilters>) => setDraft((current) => ({ ...current, ...patch }));

  const { data, isLoading, isFetching, isError, error, refetch } = useAdministracionReport({
    from: applied.from,
    to: applied.to,
    churnFrom: applied.churnFrom,
    churnTo: applied.churnTo,
  });
  const pending = !sameFilters(draft, applied);
  const rangeInvalid = (draft.from !== '' && draft.from > draft.to) || draft.churnFrom > draft.churnTo;
  const load = () => {
    if (rangeInvalid) return;
    if (pending) setApplied(draft);
    else void refetch();
  };
  const churnRows = data
    ? data.churn.rows.filter((r) => (!applied.country || r.country === applied.country) && (!applied.empresa || r.subsidiaria === applied.empresa))
    : [];
  const empresas = empresaOptions(data);
  const empresaLabel = empresas.find((e) => e.subsidiaria === applied.empresa)?.brand ?? '';

  const view = useMemo(() => {
    if (!data) return null;
    const { brands, fcells, placenta } = filterStorage(data.storage, applied.country, applied.empresa);
    const coreStatuses = sortStatuses(brands.flatMap((b) => b.byStatus.map((s) => s.label)));
    const coreItems = brands.flatMap((b) => b.byStatus.map((s) => ({ ...s, brand: b.brand, country: b.country, subsidiaria: b.subsidiaria })));
    const coreBlood = pivotByStatus(coreItems, () => 'all', (i) => i.label, (i) => i.blood).get('all') ?? new Map<string, number>();
    const coreTissue = pivotByStatus(coreItems, () => 'all', (i) => i.label, (i) => i.tissue).get('all') ?? new Map<string, number>();
    const countryBlood = pivotByStatus(coreItems, (i) => i.country, (i) => i.label, (i) => i.blood);
    const countryTissue = pivotByStatus(coreItems, (i) => i.country, (i) => i.label, (i) => i.tissue);
    const countries = Array.from(countryBlood.keys()).sort(byCountryOrder);

    const fcellsStatuses = sortStatuses(fcells.map((f) => f.status));
    const fcellsByCategory = pivotByStatus(fcells, (f) => f.category, (f) => f.status, (f) => f.n);
    const fcellsByCountry = pivotByStatus(fcells, (f) => f.country, (f) => f.status, (f) => f.n);
    const fcellsCategories = Array.from(fcellsByCategory.keys()).sort();
    const fcellsCountries = Array.from(fcellsByCountry.keys()).sort(byCountryOrder);

    const placentaStatuses = sortStatuses(placenta.map((p) => p.status));
    const placentaByCountry = pivotByStatus(placenta, (p) => p.country, (p) => p.status, (p) => p.n);
    const placentaCountries = Array.from(placentaByCountry.keys()).sort(byCountryOrder);

    return {
      brands,
      coreStatuses,
      coreBlood,
      coreTissue,
      countries,
      countryBlood,
      countryTissue,
      fcellsStatuses,
      fcellsByCategory,
      fcellsByCountry,
      fcellsCategories,
      fcellsCountries,
      placentaStatuses,
      placentaByCountry,
      placentaCountries,
    };
  }, [data, applied.country, applied.empresa]);

  const periodLabel = data
    ? `${data.storage.from ? `${formatDate(data.storage.from)} – ${formatDate(data.storage.cutoff)}` : `Al ${formatDate(data.storage.cutoff)}`}${applied.country ? ` · ${applied.country}` : ''}${empresaLabel ? ` · ${empresaLabel}` : ''}`
    : '';
  const loadButton = (
    <button type="button" className={pageStyles.loadButton} onClick={load} disabled={isFetching || rangeInvalid}>
      {isFetching ? 'Cargando…' : 'Cargar'}
    </button>
  );
  const filterStatus = rangeInvalid ? (
    <span className={pageStyles.warning}>La fecha inicial debe ser anterior a la final.</span>
  ) : pending ? (
    <span className={pageStyles.warning}>Hay cambios sin aplicar · presiona Cargar</span>
  ) : null;
  const cellOf = (map: Map<string, Map<string, number>>) => (rowKey: string, status: string) => {
    const value = map.get(rowKey)?.get(status);
    return value ? formatCount(value) : '—';
  };

  return (
    <AppShell breadcrumbs={[{ label: 'Reportes', to: '/' }, { label: 'Reporte Administración' }]}>
      <div className={styles.heading}>
        <div>
          <h1 className={styles.title}>Reporte Administración</h1>
          <p className={styles.subtitle}>Almacenamiento por estatus y abandonos por marca, desde los servicios de NetSuite.</p>
        </div>
      </div>

      <div className={styles.filters}>
        <label className={pageStyles.inline}>
          Desde
          <input type="date" className={styles.select} value={draft.from} max={draft.to} onChange={(e) => setFilter({ from: e.target.value })} />
        </label>
        <label className={pageStyles.inline}>
          Hasta
          <input type="date" className={styles.select} value={draft.to} min={draft.from || undefined} onChange={(e) => e.target.value && setFilter({ to: e.target.value })} />
        </label>
        <label className={pageStyles.inline}>
          País
          <select
            className={styles.select}
            value={draft.country}
            onChange={(e) => {
              const country = e.target.value;
              // Drop an empresa that isn't in the newly chosen country.
              const keep = !country || empresas.some((x) => x.subsidiaria === draft.empresa && x.country === country);
              setFilter({ country, empresa: keep ? draft.empresa : '' });
            }}
          >
            <option value="">Todos</option>
            {COUNTRY_ORDER.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </label>
        <label className={pageStyles.inline}>
          Empresa
          <select className={styles.select} value={draft.empresa} onChange={(e) => setFilter({ empresa: e.target.value })} disabled={empresas.length === 0}>
            <option value="">Todas</option>
            {empresas
              .filter((x) => !draft.country || x.country === draft.country)
              .map((x) => (
                <option key={x.subsidiaria} value={x.subsidiaria}>
                  {draft.country ? x.brand : `${x.brand} · ${x.country}`}
                </option>
              ))}
          </select>
        </label>
        {loadButton}
        <button type="button" className={styles.actionButton} onClick={() => data && downloadStorageCsv(data, applied.country, applied.empresa, empresaLabel)} disabled={!data || isFetching}>
          Descargar almacenamiento (CSV)
        </button>
        {filterStatus}
      </div>
      <p className={pageStyles.hint}>Sin fecha "Desde" se cuenta todo lo almacenado hasta la fecha "Hasta"; con fecha, solo lo procesado dentro del rango.</p>

      {isLoading && !data ? <LoadingState label="Cargando reporte de administración..." /> : null}
      {isError ? (
        <ErrorState message={error instanceof Error ? error.message : 'No se pudo cargar el reporte.'} onRetry={() => refetch()} />
      ) : null}

      {data && view ? (
        <div className={pageStyles.stack}>
          <h2 className={pageStyles.sectionTitle}>
            Consolidado <span className={pageStyles.accent}>Core</span>
            <span className={pageStyles.sectionMeta}>{periodLabel} · cada estatus se cuenta por separado</span>
          </h2>
          <div className={pageStyles.twoCol}>
            <section className={chartStyles.chartCard}>
              <h3 className={pageStyles.cardTitle}>Core por estatus</h3>
              <div className={pageStyles.tableWrapper}>
                <table className={chartStyles.table}>
                  <thead>
                    <tr>
                      <th>Estatus</th>
                      <th>Sangre</th>
                      <th>Tejido</th>
                    </tr>
                  </thead>
                  <tbody>
                    {view.coreStatuses.map((s) => (
                      <tr key={s}>
                        <td>
                          <span className={pageStyles.statusHead}>
                            <StatusSwatch label={s} />
                            {s}
                          </span>
                        </td>
                        <td>{formatCount(view.coreBlood.get(s) ?? 0)}</td>
                        <td>{formatCount(view.coreTissue.get(s) ?? 0)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
            <section className={chartStyles.chartCard}>
              <h3 className={pageStyles.cardTitle}>Core por país (sangre / tejido)</h3>
              <StatusTable
                rowHeader="País"
                rows={view.countries.map((c) => ({ key: c, label: c }))}
                statuses={view.coreStatuses}
                cell={(country, s) => `${formatCount(view.countryBlood.get(country)?.get(s) ?? 0)} / ${formatCount(view.countryTissue.get(country)?.get(s) ?? 0)}`}
              />
            </section>
          </div>

          <section className={chartStyles.chartCard}>
            <div className={pageStyles.cardHeader}>
              <h3 className={pageStyles.cardTitle}>
                {TIPO_LABELS[chartTipo]} por marca y estatus
              </h3>
              <select className={styles.select} value={chartTipo} onChange={(e) => setChartTipo(e.target.value as TipoKey)} aria-label="Tipo de servicio">
                <option value="blood">Sangre</option>
                <option value="tissue">Tejido</option>
              </select>
            </div>
            <BrandStatusChart brands={view.brands} statuses={view.coreStatuses} tipo={chartTipo} />
            <h4 className={pageStyles.subTitle}>Por marca y estatus (sangre / tejido)</h4>
            <StatusTable
              rowHeader="Marca"
              extraHeader="País"
              rows={view.brands.map((b) => ({ key: b.subsidiaria, label: b.brand, extra: b.country }))}
              statuses={view.coreStatuses}
              cell={(sub, s) => {
                const entry = view.brands.find((b) => b.subsidiaria === sub)?.byStatus.find((x) => x.label === s);
                return entry ? `${formatCount(entry.blood)} / ${formatCount(entry.tissue)}` : '—';
              }}
            />
          </section>

          <h2 className={pageStyles.sectionTitle}>
            Consolidado <span className={pageStyles.accent}>Fcells</span>
          </h2>
          <section className={chartStyles.chartCard}>
            <h3 className={pageStyles.cardTitle}>Fcells por tipo y estatus</h3>
            <StatusTable
              rowHeader="Tipo"
              rows={view.fcellsCategories.map((c) => ({ key: c, label: c }))}
              statuses={view.fcellsStatuses}
              cell={cellOf(view.fcellsByCategory)}
            />
            <h4 className={pageStyles.subTitle}>Por país y estatus</h4>
            <StatusTable
              rowHeader="País"
              rows={view.fcellsCountries.map((c) => ({ key: c, label: c }))}
              statuses={view.fcellsStatuses}
              cell={cellOf(view.fcellsByCountry)}
            />
            <p className={pageStyles.hint}>Baja es el estatus del registro Fcells; el resto viene del estatus del servicio.</p>
          </section>

          <h2 className={pageStyles.sectionTitle}>
            Consolidado <span className={pageStyles.accent}>Placenta</span>
          </h2>
          <section className={chartStyles.chartCard}>
            {view.placentaCountries.length === 0 ? (
              <p className={pageStyles.center}>Sin servicios de placenta</p>
            ) : (
              <StatusTable
                rowHeader="País"
                rows={view.placentaCountries.map((c) => ({ key: c, label: c }))}
                statuses={view.placentaStatuses}
                cell={cellOf(view.placentaByCountry)}
              />
            )}
          </section>

          <h2 className={pageStyles.sectionTitle}>
            <span className={pageStyles.accent}>Abandonos</span> y crecimiento
          </h2>
          <section className={chartStyles.chartCard}>
            <div className={styles.filters}>
              <label className={pageStyles.inline}>
                Desde
                <input type="date" className={styles.select} value={draft.churnFrom} max={draft.churnTo} onChange={(e) => e.target.value && setFilter({ churnFrom: e.target.value })} />
              </label>
              <label className={pageStyles.inline}>
                Hasta
                <input type="date" className={styles.select} value={draft.churnTo} min={draft.churnFrom} onChange={(e) => e.target.value && setFilter({ churnTo: e.target.value })} />
              </label>
              {loadButton}
              <button type="button" className={styles.actionButton} onClick={() => downloadChurnCsv(data, churnRows)} disabled={isFetching || churnRows.length === 0}>
                Descargar abandonos (CSV)
              </button>
              {filterStatus}
            </div>
            {churnRows.length === 0 ? (
              <p className={pageStyles.center}>Sin marcas para {[applied.country, empresaLabel].filter(Boolean).join(' · ')}.</p>
            ) : (
              <ChurnTable rows={churnRows} />
            )}
            <ul className={pageStyles.notes}>
              <li>
                <strong>Inicio:</strong> contratos con servicio de sangre, tejido o ADN que ya estaban antes de la fecha inicial, sin contar cancelados,
                suspendidos (antes de la fecha inicial, en Argentina; en las demás marcas, todos) ni disposiciones.
              </li>
              <li>
                <strong>Abandonos:</strong> contratos cancelados dentro del periodo. En México NetSuite registra la fecha de cancelación desde octubre
                2026, así que antes de esa fecha casi no aparecen abandonos. Argentina usa el historial de cambios de estatus de la marca (desde enero
                2023). Las suspensiones no se cuentan como abandono.
              </li>
              <li>
                <strong>Otras marcas LATAM:</strong> Perú no tiene fecha de cancelación, así que solo muestra Inicio y Nuevos y el resto va con --. Brasil
                sale del archivo de contratos de las marcas (fecha de venta y de cancelación; Cancelado y Encerrado cuentan como abandono). Colombia usa la
                fecha de inicio del contrato; su abandono es el estatus Inactivo, y no cuenta los Vencidos en Inicio. Las marcas que no procesan sangre,
                tejido ni ADN (FCells) aparecen con --.
              </li>
              <li>
                <strong>Nuevos:</strong> contratos cuyo primer servicio se procesó en el periodo (o, sin fecha de proceso, la fecha de alta o de nacimiento,
                la que sea antes).
              </li>
              <li>
                <strong>Abandonos vs nuevos:</strong> 100 − abandonos × 100 ÷ nuevos, igual que el reporte anterior.
              </li>
            </ul>
          </section>

          <AnualidadesLatamSection empresa={applied.empresa} empresaLabel={empresaLabel} />

          <AnualidadesFlujoSection empresa={applied.empresa} empresaLabel={empresaLabel} />

          <p className={pageStyles.hint}>
            El estatus de cada servicio es el actual en NetSuite (no guarda historial); un rango de fechas solo filtra por fecha de proceso. Brasil
            (CordVida, CordCell) aún no está en NetSuite: sus cifras vienen del archivo de contratos que enviaron las marcas, un contrato por muestra
            (Coleta SCUP = Sangre, Coleta TRT = Tejido); un contrato cancelado después de la fecha "Hasta" cuenta como Activo. Colombia (Stem, RedCord) usa sus propios estatus (Vencido, Renovado,
            Abandono = "Inactivo" en NetSuite) y el rango filtra por la fecha de inicio del servicio.
          </p>
        </div>
      ) : null}
    </AppShell>
  );
}

function ChurnTable({ rows }: { rows: AdministracionChurnRow[] }) {
  return (
    <div className={pageStyles.tableWrapper}>
      <table className={chartStyles.table}>
        <thead>
          <tr>
            <th>Empresa</th>
            <th>País</th>
            <th>Inicio</th>
            <th>Abandonos</th>
            <th>Tasa abandono</th>
            <th>Nuevos</th>
            <th>Final</th>
            <th>Tasa crecimiento</th>
            <th>Abandonos vs nuevos</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.subsidiaria} title={r.nota ?? undefined}>
              <td>{r.brand}</td>
              <td>{r.country}</td>
              <td>{formatChurnCount(r.inicio)}</td>
              <td>{formatChurnCount(r.abandonos)}</td>
              <td>{formatChurnPct(r.tasaAbandono)}</td>
              <td>{formatChurnCount(r.nuevos)}</td>
              <td>{formatChurnCount(r.final)}</td>
              <td>{formatChurnPct(r.tasaCrecimiento)}</td>
              <td>{formatChurnPct(r.abandonosVsNuevos)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
