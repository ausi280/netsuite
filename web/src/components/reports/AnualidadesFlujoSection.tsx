import { useMemo, useState } from 'react';
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { LoadingState } from '../common/LoadingState';
import { ErrorState } from '../common/ErrorState';
import chartStyles from '../charts/charts.module.css';
import commonStyles from '../../pages/CommissionsPage.module.css';
import pageStyles from '../../pages/AdministracionReportPage.module.css';
import { useAnualidadesFlujoReport } from '../../hooks/useAnualidadesFlujoReport';
import type { AnualidadFlujoRow, AnualidadesFlujoReport } from '../../api/types';
import { buildCsvBlob } from '../../utils/csv';
import { downloadBlob } from '../../utils/downloadBlob';

type Indicator = 'units' | 'money';
type Grouping = 'month' | 'year';
type FlujoKey = 'inician' | 'cobran' | 'terminan';

const FLUJOS: Array<{ key: FlujoKey; usdKey: 'inicianUsd' | 'cobranUsd' | 'terminanUsd'; label: string }> = [
  { key: 'inician', usdKey: 'inicianUsd', label: 'Inician' },
  { key: 'cobran', usdKey: 'cobranUsd', label: 'Se cobran' },
  { key: 'terminan', usdKey: 'terminanUsd', label: 'Terminan' },
];

const COUNTRY_ORDER = ['México', 'Argentina', 'Perú', 'Colombia', 'Brasil'];
const LATAM = 'LATAM';

const MONTH_SHORT = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const periodLabel = (period: string) => (period.length === 4 ? period : `${MONTH_SHORT[Number(period.slice(5, 7)) - 1]} ${period.slice(0, 4)}`);

const countFmt = new Intl.NumberFormat('es-MX');
const usdFmt = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
const usdCompact = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'USD', notation: 'compact', maximumFractionDigits: 1 });
const countCompact = new Intl.NumberFormat('es-MX', { notation: 'compact', maximumFractionDigits: 1 });

const formatValue = (value: number, indicator: Indicator, compact = false) =>
  indicator === 'money' ? (compact ? usdCompact : usdFmt).format(value) : (compact ? countCompact : countFmt).format(value);

const emptyRow = (country: string, month: string): AnualidadFlujoRow => ({
  country,
  month,
  inician: 0,
  inicianUsd: 0,
  cobran: 0,
  cobranUsd: 0,
  terminan: 0,
  terminanUsd: 0,
});

function addInto(acc: AnualidadFlujoRow, r: AnualidadFlujoRow): void {
  acc.inician += r.inician;
  acc.inicianUsd += r.inicianUsd;
  acc.cobran += r.cobran;
  acc.cobranUsd += r.cobranUsd;
  acc.terminan += r.terminan;
  acc.terminanUsd += r.terminanUsd;
}

/** Every month (or year) in [from, to], so an empty period still shows as 0 instead of being skipped. */
function periodsBetween(from: string, to: string, grouping: Grouping): string[] {
  const periods: string[] = [];
  let y = Number(from.slice(0, 4));
  let m = Number(from.slice(5, 7));
  const endY = Number(to.slice(0, 4));
  const endM = Number(to.slice(5, 7));
  if (grouping === 'year') {
    for (let year = y; year <= endY; year++) periods.push(String(year));
    return periods;
  }
  while (y < endY || (y === endY && m <= endM)) {
    periods.push(`${y}-${String(m).padStart(2, '0')}`);
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  return periods;
}

function downloadCsv(report: AnualidadesFlujoReport) {
  const blob = buildCsvBlob(
    ['Mes', 'País', 'Inician (unidades)', 'Inician USD', 'Se cobran (unidades)', 'Se cobran USD', 'Terminan (unidades)', 'Terminan USD'],
    report.rows.map((r) => [r.month, r.country, r.inician, r.inicianUsd, r.cobran, r.cobranUsd, r.terminan, r.terminanUsd]),
  );
  downloadBlob(blob, `administracion-anualidades-flujo-${report.from}-a-${report.to}.csv`);
}

function FlujoTooltip({ active, payload, label, indicator, metric }: {
  active?: boolean;
  payload?: Array<{ value?: number | null }>;
  label?: string;
  indicator: Indicator;
  metric: string;
}) {
  if (!active || !payload?.length || !label) return null;
  return (
    <div className={chartStyles.tooltip} role="status">
      <p className={chartStyles.tooltipLabel}>{periodLabel(label)}</p>
      <div className={chartStyles.tooltipRow}>
        <span className={chartStyles.tooltipKey} style={{ backgroundColor: 'var(--color-primary)' }} aria-hidden="true" />
        <span className={chartStyles.tooltipValue}>{formatValue(payload[0].value ?? 0, indicator)}</span>
        <span className={chartStyles.tooltipMetric}>{metric}</span>
      </div>
    </div>
  );
}

function currentYearRange() {
  const year = new Date().getFullYear();
  return { from: `${year}-01`, to: `${year}-12` };
}

/**
 * Anualidades: inician / se cobran / terminan - per month (or year) over any range, future
 * included, so a long range (e.g. 2027-2067) shows whether anualidades grow or shrink. One small
 * chart per measure (each on its own scale - charges due run ~50x the starts/ends) and a table with
 * units and USD side by side. Defaults to January-December of the current year.
 */
/** `empresa` / `empresaLabel` come from the page's Empresa filter ('' = every empresa). */
export function AnualidadesFlujoSection({ empresa = '', empresaLabel = '' }: { empresa?: string; empresaLabel?: string }) {
  const [draft, setDraft] = useState(currentYearRange);
  const [applied, setApplied] = useState(draft);
  const [indicator, setIndicator] = useState<Indicator>('units');
  const [country, setCountry] = useState(LATAM);
  const [grouping, setGrouping] = useState<Grouping>('month');

  const { data, isLoading, isFetching, isError, error, refetch } = useAnualidadesFlujoReport(applied.from, applied.to, empresa);
  const pending = draft.from !== applied.from || draft.to !== applied.to;
  const rangeInvalid = !draft.from || !draft.to || draft.from > draft.to;
  const load = () => {
    if (rangeInvalid) return;
    if (pending) setApplied(draft);
    else void refetch();
  };

  const countries = useMemo(() => {
    if (!data) return [];
    return Array.from(new Set(data.rows.map((r) => r.country))).sort((a, b) => {
      const ia = COUNTRY_ORDER.indexOf(a);
      const ib = COUNTRY_ORDER.indexOf(b);
      return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib) || a.localeCompare(b);
    });
  }, [data]);

  const periods: AnualidadFlujoRow[] = useMemo(() => {
    if (!data) return [];
    const byPeriod = new Map(periodsBetween(data.from, data.to, grouping).map((p) => [p, emptyRow(country, p)]));
    for (const r of data.rows) {
      if (country !== LATAM && r.country !== country) continue;
      const entry = byPeriod.get(grouping === 'year' ? r.month.slice(0, 4) : r.month);
      if (entry) addInto(entry, r);
    }
    return Array.from(byPeriod.values());
  }, [data, country, grouping]);

  const totals = useMemo(() => {
    const acc = emptyRow(country, 'total');
    for (const p of periods) addInto(acc, p);
    return acc;
  }, [periods, country]);

  const valueOf = (r: AnualidadFlujoRow, f: (typeof FLUJOS)[number]) => (indicator === 'units' ? r[f.key] : r[f.usdKey]);

  return (
    <>
      <h2 className={pageStyles.sectionTitle}>
        <span className={pageStyles.accent}>Anualidades</span>: inician, se cobran y terminan
        {empresaLabel ? <span className={pageStyles.sectionMeta}>{empresaLabel}</span> : null}
      </h2>
      <section className={chartStyles.chartCard}>
        <div className={commonStyles.filters}>
          <label className={pageStyles.inline}>
            Desde
            <input type="month" className={commonStyles.select} value={draft.from} max={draft.to} onChange={(e) => setDraft((d) => ({ ...d, from: e.target.value }))} />
          </label>
          <label className={pageStyles.inline}>
            Hasta
            <input type="month" className={commonStyles.select} value={draft.to} min={draft.from} onChange={(e) => setDraft((d) => ({ ...d, to: e.target.value }))} />
          </label>
          <button type="button" className={pageStyles.loadButton} onClick={load} disabled={isFetching || rangeInvalid}>
            {isFetching ? 'Cargando…' : 'Cargar'}
          </button>
          <button type="button" className={commonStyles.actionButton} onClick={() => data && downloadCsv(data)} disabled={!data || isFetching}>
            Descargar (CSV)
          </button>
          {rangeInvalid ? (
            <span className={pageStyles.warning}>El mes inicial debe ser anterior al final.</span>
          ) : pending ? (
            <span className={pageStyles.warning}>Hay cambios sin aplicar · presiona Cargar</span>
          ) : null}
        </div>

        {isLoading && !data ? <LoadingState label="Cargando anualidades..." /> : null}
        {isError ? <ErrorState message={error instanceof Error ? error.message : 'No se pudo cargar.'} onRetry={() => refetch()} /> : null}

        {data ? (
          <>
            <div className={pageStyles.cardHeader}>
              <h3 className={pageStyles.cardTitle}>
                {country} · {periodLabel(data.from)} – {periodLabel(data.to)}
              </h3>
              <div className={commonStyles.filters}>
                <select className={commonStyles.select} value={country} onChange={(e) => setCountry(e.target.value)} aria-label="País">
                  <option value={LATAM}>LATAM</option>
                  {countries.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
                <select className={commonStyles.select} value={indicator} onChange={(e) => setIndicator(e.target.value as Indicator)} aria-label="Indicador">
                  <option value="units">Unidades</option>
                  <option value="money">Dinero (USD)</option>
                </select>
                <select className={commonStyles.select} value={grouping} onChange={(e) => setGrouping(e.target.value as Grouping)} aria-label="Agrupar por">
                  <option value="month">Por mes</option>
                  <option value="year">Por año</option>
                </select>
              </div>
            </div>

            <div className={pageStyles.twoCol}>
              {FLUJOS.map((f) => (
                <div key={f.key}>
                  <h4 className={pageStyles.subTitle}>
                    {f.label} · {formatValue(valueOf(totals, f), indicator)}
                  </h4>
                  <div style={{ width: '100%', height: 220 }} role="img" aria-label={`Anualidades que ${f.label.toLowerCase()} por periodo`}>
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={periods.map((p) => ({ period: p.month, value: valueOf(p, f) }))} margin={{ top: 8, right: 12, left: 4, bottom: 4 }}>
                        <CartesianGrid stroke="var(--chart-grid)" vertical={false} />
                        <XAxis
                          dataKey="period"
                          tickFormatter={periodLabel}
                          tick={{ fill: 'var(--chart-muted)', fontSize: 11 }}
                          axisLine={{ stroke: 'var(--chart-axis)' }}
                          tickLine={false}
                          minTickGap={16}
                        />
                        <YAxis
                          width={64}
                          tickFormatter={(v: number) => formatValue(v, indicator, true)}
                          tick={{ fill: 'var(--chart-muted)', fontSize: 11 }}
                          axisLine={false}
                          tickLine={false}
                        />
                        <Tooltip content={<FlujoTooltip indicator={indicator} metric={f.label} />} />
                        <Line
                          type="monotone"
                          dataKey="value"
                          stroke="var(--color-primary)"
                          strokeWidth={2}
                          dot={periods.length <= 36 ? { r: 3 } : false}
                          activeDot={{ r: 5 }}
                          animationDuration={450}
                        />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              ))}
            </div>

            <h4 className={pageStyles.subTitle}>Desglose {grouping === 'year' ? 'por año' : 'por mes'} · unidades y USD</h4>
            <div className={pageStyles.tableWrapper}>
              <table className={chartStyles.table}>
                <thead>
                  <tr>
                    <th rowSpan={2}>{grouping === 'year' ? 'Año' : 'Mes'}</th>
                    {FLUJOS.map((f) => (
                      <th key={f.key} colSpan={2}>
                        {f.label}
                      </th>
                    ))}
                  </tr>
                  <tr>
                    {FLUJOS.map((f) => [<th key={`${f.key}-u`}>Unidades</th>, <th key={`${f.key}-usd`}>USD</th>])}
                  </tr>
                </thead>
                <tbody>
                  {periods.map((p) => (
                    <tr key={p.month}>
                      <td>{periodLabel(p.month)}</td>
                      {FLUJOS.map((f) => [
                        <td key={`${f.key}-u`}>{countFmt.format(p[f.key])}</td>,
                        <td key={`${f.key}-usd`}>{usdFmt.format(p[f.usdKey])}</td>,
                      ])}
                    </tr>
                  ))}
                  <tr>
                    <td>
                      <strong>Total</strong>
                    </td>
                    {FLUJOS.map((f) => [
                      <td key={`${f.key}-u`}>
                        <strong>{countFmt.format(totals[f.key])}</strong>
                      </td>,
                      <td key={`${f.key}-usd`}>
                        <strong>{usdFmt.format(totals[f.usdKey])}</strong>
                      </td>,
                    ])}
                  </tr>
                </tbody>
              </table>
            </div>
            <ul className={pageStyles.notes}>
              <li>
                <strong>Anualidad:</strong> los cargos anuales de almacenamiento de un servicio (sangre, tejido, ADN...) de un contrato.
              </li>
              <li>
                <strong>Inician:</strong> anualidades cuyo primer cargo vence en el mes. Solo cuenta si el contrato empezó (nacimiento o inicio del contrato)
                hace menos de 2 años, porque los contratos históricos de México se migraron a NetSuite solo con su cargo actual. Los contratos aún no
                vendidos no aparecen, así que en años futuros casi no hay inicios.
              </li>
              <li>
                <strong>Se cobran:</strong> todos los cargos de anualidad que vencen en el mes (fecha límite de pago), pagados o no.
              </li>
              <li>
                <strong>Terminan:</strong> anualidades cuyo último cargo vence en el mes: fin de un paquete o prepago, contratos cancelados o suspendidos, o
                cargos que dejaron de generarse. Una anualidad normal de un contrato activo no termina: NetSuite genera el siguiente cargo con un año de
                anticipación.
              </li>
              <li>
                <strong>Años futuros:</strong> NetSuite solo tiene los cargos que ya generó (paquetes, prepagos y el año siguiente de las anualidades
                normales), por eso Se cobran baja mucho después del próximo año.
              </li>
              <li>
                <strong>Dinero:</strong> importe de cada cargo en USD, al tipo de cambio actual de NetSuite. Colombia y Brasil aún no tienen anualidades en
                NetSuite.
              </li>
            </ul>
          </>
        ) : null}
      </section>
    </>
  );
}
