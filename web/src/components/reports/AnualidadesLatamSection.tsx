import { useMemo, useState } from 'react';
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { LoadingState } from '../common/LoadingState';
import { ErrorState } from '../common/ErrorState';
import chartStyles from '../charts/charts.module.css';
import commonStyles from '../../pages/CommissionsPage.module.css';
import pageStyles from '../../pages/AdministracionReportPage.module.css';
import { useAnualidadesReport } from '../../hooks/useAnualidadesReport';
import type { AnualidadCosechaRow, AnualidadesReport } from '../../api/types';
import { buildCsvBlob } from '../../utils/csv';
import { downloadBlob } from '../../utils/downloadBlob';

type Indicator = 'units' | 'money';
type Measure = 'total' | 'paid' | 'pct';

const COUNTRY_ORDER = ['México', 'Argentina', 'Perú', 'Colombia', 'Brasil'];
// Fixed color per country (never by rank) - a country keeps its color whatever the range shows.
const COUNTRY_COLORS: Record<string, string> = {
  México: 'var(--color-primary)',
  Argentina: 'var(--color-neutral-800)',
  Perú: 'var(--color-secondary)',
  Colombia: 'var(--color-primary-tint1)',
  Brasil: 'var(--color-secondary-tint1)',
};
const LATAM = 'LATAM';

const MONTH_SHORT = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const monthLabel = (ym: string) => `${MONTH_SHORT[Number(ym.slice(5, 7)) - 1]} ${ym.slice(0, 4)}`;

const countFmt = new Intl.NumberFormat('es-MX');
const usdFmt = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
const usdCompact = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'USD', notation: 'compact', maximumFractionDigits: 1 });
const pctFmt = (v: number | null) => (v === null ? '—' : `${v.toLocaleString('es-MX', { maximumFractionDigits: 1 })}%`);

function toMonth(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

const total = (r: AnualidadCosechaRow, indicator: Indicator) => (indicator === 'units' ? r.units : r.amountUsd);
const paid = (r: AnualidadCosechaRow, indicator: Indicator) => (indicator === 'units' ? r.unitsPaid : r.amountPaidUsd);
const pct = (r: AnualidadCosechaRow, indicator: Indicator) => (total(r, indicator) > 0 ? (paid(r, indicator) * 100) / total(r, indicator) : null);

function measureValue(r: AnualidadCosechaRow, indicator: Indicator, measure: Measure): number | null {
  if (measure === 'pct') return pct(r, indicator);
  return measure === 'paid' ? paid(r, indicator) : total(r, indicator);
}

function formatValue(value: number | null, indicator: Indicator, measure: Measure, compact = false): string {
  if (value === null) return '—';
  if (measure === 'pct') return pctFmt(value);
  if (indicator === 'money') return (compact ? usdCompact : usdFmt).format(value);
  return countFmt.format(value);
}

/** Sums every country's row of a month into one LATAM row. */
function latamRow(month: string, rows: AnualidadCosechaRow[]): AnualidadCosechaRow {
  return rows.reduce(
    (acc, r) => ({
      ...acc,
      units: acc.units + r.units,
      unitsPaid: acc.unitsPaid + r.unitsPaid,
      amountUsd: acc.amountUsd + r.amountUsd,
      amountPaidUsd: acc.amountPaidUsd + r.amountPaidUsd,
    }),
    { country: LATAM, month, units: 0, unitsPaid: 0, amountUsd: 0, amountPaidUsd: 0 },
  );
}

function downloadCsv(report: AnualidadesReport) {
  const blob = buildCsvBlob(
    ['Cosecha (mes de vencimiento)', 'País', 'Unidades', 'Unidades cobradas', '% unidades cobradas', 'Dinero USD', 'Dinero cobrado USD', '% dinero cobrado'],
    report.rows.map((r) => [r.month, r.country, r.units, r.unitsPaid, pct(r, 'units'), r.amountUsd, r.amountPaidUsd, pct(r, 'money')]),
  );
  downloadBlob(blob, `administracion-anualidades-${report.from}-a-${report.to}.csv`);
}

interface ChartRow {
  month: string;
  [country: string]: string | number | null;
}

function CosechaTooltip({ active, payload, label, indicator, measure }: {
  active?: boolean;
  payload?: Array<{ dataKey?: string | number; value?: number | null }>;
  label?: string;
  indicator: Indicator;
  measure: Measure;
}) {
  if (!active || !payload?.length || !label) return null;
  return (
    <div className={chartStyles.tooltip} role="status">
      <p className={chartStyles.tooltipLabel}>Cosecha {monthLabel(label)}</p>
      {payload.map((p) => (
        <div className={chartStyles.tooltipRow} key={String(p.dataKey)}>
          <span className={chartStyles.tooltipKey} style={{ backgroundColor: COUNTRY_COLORS[String(p.dataKey)] }} aria-hidden="true" />
          <span className={chartStyles.tooltipValue}>{formatValue(p.value ?? null, indicator, measure)}</span>
          <span className={chartStyles.tooltipMetric}>{String(p.dataKey)}</span>
        </div>
      ))}
    </div>
  );
}

/**
 * Anualidades LATAM - historical "cosechas" (anualidades grouped by the month they fall due) per
 * country, in units or money (USD), as emitted, collected (Pagado) or % collected. The month range
 * accepts future months, but only anualidades already due or due this month are counted - that
 * rule is shown as the section's subtitle since it's expected to change.
 */
/** `empresa` / `empresaLabel` come from the page's Empresa filter ('' = every empresa). */
export function AnualidadesLatamSection({ empresa = '', empresaLabel = '' }: { empresa?: string; empresaLabel?: string }) {
  const [draft, setDraft] = useState(() => {
    const now = new Date();
    return { from: toMonth(new Date(now.getFullYear(), now.getMonth() - 11, 1)), to: toMonth(now) };
  });
  const [applied, setApplied] = useState(draft);
  const [indicator, setIndicator] = useState<Indicator>('units');
  const [measure, setMeasure] = useState<Measure>('total');

  const { data, isLoading, isFetching, isError, error, refetch } = useAnualidadesReport(applied.from, applied.to, empresa);
  const pending = draft.from !== applied.from || draft.to !== applied.to;
  const rangeInvalid = !draft.from || !draft.to || draft.from > draft.to;
  const load = () => {
    if (rangeInvalid) return;
    if (pending) setApplied(draft);
    else void refetch();
  };

  const view = useMemo(() => {
    if (!data) return null;
    const countries = Array.from(new Set(data.rows.map((r) => r.country))).sort((a, b) => {
      const ia = COUNTRY_ORDER.indexOf(a);
      const ib = COUNTRY_ORDER.indexOf(b);
      return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib) || a.localeCompare(b);
    });
    const months = Array.from(new Set(data.rows.map((r) => r.month))).sort();
    const byKey = new Map(data.rows.map((r) => [`${r.country}|${r.month}`, r]));
    const latamByMonth = new Map(months.map((m) => [m, latamRow(m, data.rows.filter((r) => r.month === m))]));
    return { countries, months, byKey, latamByMonth };
  }, [data]);

  const chartData: ChartRow[] = useMemo(() => {
    if (!view) return [];
    return view.months.map((month) => {
      const row: ChartRow = { month };
      for (const c of view.countries) {
        const r = view.byKey.get(`${c}|${month}`);
        row[c] = r ? measureValue(r, indicator, measure) : null;
      }
      return row;
    });
  }, [view, indicator, measure]);

  const cell = (r: AnualidadCosechaRow | undefined) =>
    r ? `${formatValue(total(r, indicator), indicator, 'total')} / ${formatValue(paid(r, indicator), indicator, 'paid')} · ${pctFmt(pct(r, indicator))}` : '—';

  return (
    <>
      <h2 className={pageStyles.sectionTitle}>
        <span className={pageStyles.accent}>Anualidades</span> LATAM
        {empresaLabel ? <span className={pageStyles.sectionMeta}>{empresaLabel}</span> : null}
      </h2>
      <p className={pageStyles.ruleBanner}>{data?.rule ?? 'Solo anualidades ya vencidas o que vencen en el mes en curso'}</p>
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
            Descargar anualidades (CSV)
          </button>
          {rangeInvalid ? (
            <span className={pageStyles.warning}>El mes inicial debe ser anterior al final.</span>
          ) : pending ? (
            <span className={pageStyles.warning}>Hay cambios sin aplicar · presiona Cargar</span>
          ) : null}
        </div>

        {isLoading && !data ? <LoadingState label="Cargando anualidades..." /> : null}
        {isError ? <ErrorState message={error instanceof Error ? error.message : 'No se pudo cargar.'} onRetry={() => refetch()} /> : null}

        {data && view ? (
          view.months.length === 0 ? (
            <p className={pageStyles.center}>Sin anualidades vencidas en este rango.</p>
          ) : (
            <>
              <div className={pageStyles.cardHeader}>
                <h3 className={pageStyles.cardTitle}>Cosechas por país · {monthLabel(data.from)} – {monthLabel(data.to)}</h3>
                <div className={commonStyles.filters}>
                  <select className={commonStyles.select} value={indicator} onChange={(e) => setIndicator(e.target.value as Indicator)} aria-label="Indicador">
                    <option value="units">Unidades</option>
                    <option value="money">Dinero (USD)</option>
                  </select>
                  <select className={commonStyles.select} value={measure} onChange={(e) => setMeasure(e.target.value as Measure)} aria-label="Medida">
                    <option value="total">Emitidas</option>
                    <option value="paid">Cobradas</option>
                    <option value="pct">% cobrado</option>
                  </select>
                </div>
              </div>
              <div className={chartStyles.legendRow}>
                {view.countries.map((c) => (
                  <span className={chartStyles.legendItem} key={c}>
                    <span className={chartStyles.legendSwatch} style={{ backgroundColor: COUNTRY_COLORS[c] ?? 'var(--color-neutral-300)' }} aria-hidden="true" />
                    {c}
                  </span>
                ))}
              </div>
              <div style={{ width: '100%', height: 320 }} role="img" aria-label="Cosechas de anualidades por país y mes">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={chartData} margin={{ top: 8, right: 16, left: 8, bottom: 4 }}>
                    <CartesianGrid stroke="var(--chart-grid)" vertical={false} />
                    <XAxis dataKey="month" tickFormatter={monthLabel} tick={{ fill: 'var(--chart-muted)', fontSize: 12 }} axisLine={{ stroke: 'var(--chart-axis)' }} tickLine={false} />
                    <YAxis
                      width={72}
                      tickFormatter={(v: number) => formatValue(v, indicator, measure, true)}
                      tick={{ fill: 'var(--chart-muted)', fontSize: 12 }}
                      axisLine={false}
                      tickLine={false}
                      domain={measure === 'pct' ? [0, 100] : undefined}
                    />
                    <Tooltip content={<CosechaTooltip indicator={indicator} measure={measure} />} />
                    {view.countries.map((c) => (
                      <Line
                        key={c}
                        type="monotone"
                        dataKey={c}
                        stroke={COUNTRY_COLORS[c] ?? 'var(--color-neutral-300)'}
                        strokeWidth={2}
                        dot={{ r: 3 }}
                        activeDot={{ r: 5 }}
                        connectNulls
                        animationDuration={450}
                      />
                    ))}
                  </LineChart>
                </ResponsiveContainer>
              </div>

              <h4 className={pageStyles.subTitle}>
                {indicator === 'units' ? 'Unidades' : 'Dinero (USD)'}: emitidas / cobradas · % cobrado
              </h4>
              <div className={pageStyles.tableWrapper}>
                <table className={chartStyles.table}>
                  <thead>
                    <tr>
                      <th>Cosecha</th>
                      {view.countries.map((c) => (
                        <th key={c}>{c}</th>
                      ))}
                      <th>{LATAM}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {view.months.map((m) => (
                      <tr key={m}>
                        <td>{monthLabel(m)}</td>
                        {view.countries.map((c) => (
                          <td key={c}>{cell(view.byKey.get(`${c}|${m}`))}</td>
                        ))}
                        <td>{cell(view.latamByMonth.get(m))}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <ul className={pageStyles.notes}>
                <li>
                  <strong>Cosecha:</strong> el mes en que vence la anualidad (fecha límite de pago). Solo se cuentan las vencidas hasta el{' '}
                  {data.dueLimit.split('-').reverse().join('/')}; un mes futuro en el rango aparece vacío.
                </li>
                <li>
                  <strong>Cobradas:</strong> anualidades con estatus Pagado en NetSuite.
                </li>
                <li>
                  <strong>Dinero:</strong> importe de la anualidad en USD, al tipo de cambio actual de NetSuite.
                </li>
                <li>Colombia y Brasil aún no tienen anualidades en NetSuite.</li>
              </ul>
            </>
          )
        ) : null}
      </section>
    </>
  );
}
