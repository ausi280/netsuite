import { useMemo, useState } from 'react';
import { AppShell } from '../components/layout/AppShell';
import { LoadingState } from '../components/common/LoadingState';
import { ErrorState } from '../components/common/ErrorState';
import { EmptyState } from '../components/common/EmptyState';
import { HrTrendChart } from '../components/charts/HrTrendChart';
import { HrBarChart } from '../components/charts/HrBarChart';
import { HrDonutChart } from '../components/charts/HrDonutChart';
import { HrChartTable } from '../components/charts/HrChartTable';
import chartStyles from '../components/charts/charts.module.css';
import { hrDimensions, getHrDimensionConfig, monthLabel, categoryColor, type HrChartConfig, type HrDimensionConfig } from '../config/hrAnalytics';
import { useHrAnalytics } from '../hooks/useHrAnalytics';
import { useHrSummary } from '../hooks/useHrSummary';
import { useHrLeave } from '../hooks/useHrLeave';
import { useHrDaily } from '../hooks/useHrDaily';
import type { HrBreakdownRow } from '../api/types';
import styles from './HrReportPage.module.css';

const countFormatter = new Intl.NumberFormat('es-MX');
const formatValue = (v: number) => countFormatter.format(v);
const METRIC_LABEL = 'Colaboradores';

// Every dimension except 'hiremonth' renders as a plain breakdown panel (bar or donut) - hiremonth
// is the one true time series (see hrAnalyticsRepository.ts), so it gets its own panel with a year
// filter instead, rendered full-width at the end of the grid.
const GRID_DIMENSIONS = hrDimensions.filter((d) => d.key !== 'hiremonth');

interface HrDimensionPanelProps {
  config: HrDimensionConfig;
  activeOnly: boolean;
}

/** One breakdown dimension (brand/department/gender/country/age/seniority/status), always visible
 * side by side with the others - no more tab-switching between them. */
function HrDimensionPanel({ config, activeOnly }: HrDimensionPanelProps) {
  const { data, isLoading, isError, error, refetch } = useHrAnalytics(config.key, activeOnly);

  return (
    <div className={`${chartStyles.chartCard} ${config.wide ? styles.gridWide : ''}`}>
      <h2 className={styles.panelTitle}>{config.label}</h2>
      {isLoading && !data ? <LoadingState label="Cargando..." /> : null}
      {isError ? (
        <ErrorState message={error instanceof Error ? error.message : 'No se pudo cargar el gráfico.'} onRetry={() => refetch()} />
      ) : null}
      {!isError && data ? (
        data.length === 0 ? (
          <EmptyState message="No hay datos para esta vista." />
        ) : (
          <>
            {config.chartType === 'donut' ? (
              <HrDonutChart rows={data} metricLabel={METRIC_LABEL} dimension={config} formatValue={formatValue} />
            ) : (
              <HrBarChart rows={data} metricLabel={METRIC_LABEL} dimension={config} formatValue={formatValue} />
            )}
            <HrChartTable rows={data} formatLabel={config.keyLabel} formatCount={formatValue} />
          </>
        )
      ) : null}
    </div>
  );
}

/** "Contrataciones por Mes" - hires by hiring_date, the only real month-over-month trend this
 * snapshot table supports (not a headcount-over-time reconstruction - see hrAnalyticsRepository.ts
 * for why that isn't possible with the data currently synced). The year tabs are this panel's
 * "expanded display year and dates" - the other panels have no date axis to expand. */
function HrHiremonthPanel({ activeOnly }: { activeOnly: boolean }) {
  const config = getHrDimensionConfig('hiremonth');
  const { data, isLoading, isError, error, refetch } = useHrAnalytics('hiremonth', activeOnly);
  const [year, setYear] = useState<'all' | number>('all');

  const years = useMemo(() => {
    if (!data) return [];
    return Array.from(new Set(data.map((row) => Number(row.key.slice(0, 4))))).sort((a, b) => a - b);
  }, [data]);

  const rows = useMemo(() => {
    if (!data) return [];
    if (year === 'all') return data;
    return data.filter((row) => Number(row.key.slice(0, 4)) === year);
  }, [data, year]);

  return (
    <div className={`${chartStyles.chartCard} ${styles.gridWide}`}>
      <div className={styles.panelHeader}>
        <h2 className={styles.panelTitle}>{config.label}</h2>
        {years.length > 1 ? (
          <div className={styles.yearTabs} role="tablist" aria-label="Año">
            <button type="button" className={`${styles.yearTab} ${year === 'all' ? styles.yearTabActive : ''}`} onClick={() => setYear('all')}>
              Todos
            </button>
            {years.map((y) => (
              <button key={y} type="button" className={`${styles.yearTab} ${year === y ? styles.yearTabActive : ''}`} onClick={() => setYear(y)}>
                {y}
              </button>
            ))}
          </div>
        ) : null}
      </div>
      {isLoading && !data ? <LoadingState label="Cargando..." /> : null}
      {isError ? (
        <ErrorState message={error instanceof Error ? error.message : 'No se pudo cargar el gráfico.'} onRetry={() => refetch()} />
      ) : null}
      {!isError && data ? (
        rows.length === 0 ? (
          <EmptyState message="No hay datos para este año." />
        ) : (
          <>
            <HrTrendChart rows={rows} metricLabel={METRIC_LABEL} formatLabel={config.keyLabel} formatValue={formatValue} />
            <HrChartTable rows={rows} formatLabel={config.keyLabel} formatCount={formatValue} />
          </>
        )
      ) : null}
    </div>
  );
}

const dayFormatter = new Intl.NumberFormat('es-MX', { maximumFractionDigits: 1 });
const formatDays = (v: number) => dayFormatter.format(v);
const shortDate = new Intl.DateTimeFormat('es-MX', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const formatShortDate = (value: string | null) => (value ? shortDate.format(new Date(`${value}T00:00:00Z`)) : '—');

// PeopleForce leave request states.
const LEAVE_STATE_LABELS: Record<string, string> = { approved: 'Aprobadas', pending: 'Pendientes', rejected: 'Rechazadas', withdrawn: 'Retiradas' };
const LEAVE_STATE_COLORS: Record<string, string> = {
  approved: 'var(--color-primary)',
  pending: 'var(--color-secondary)',
  rejected: 'var(--color-neutral-800)',
  withdrawn: 'var(--color-neutral-300)',
};
const leaveStateLabel = (key: string) => LEAVE_STATE_LABELS[key] ?? key;

const LEAVE_CATEGORY_CHART: HrChartConfig = { keyLabel: (key) => key, keyColor: categoryColor };
const LEAVE_STATE_CHART: HrChartConfig = {
  keyLabel: leaveStateLabel,
  keyColor: (key) => LEAVE_STATE_COLORS[key] ?? 'var(--color-primary)',
  showLegend: true,
};

interface LeaveBarPanelProps {
  title: string;
  rows: HrBreakdownRow[];
  metricLabel: string;
  config: HrChartConfig;
  formatValue: (v: number) => string;
  wide?: boolean;
}

function LeaveBarPanel({ title, rows, metricLabel, config, formatValue, wide }: LeaveBarPanelProps) {
  return (
    <div className={`${chartStyles.chartCard} ${wide ? styles.gridWide : ''}`}>
      <h2 className={styles.panelTitle}>{title}</h2>
      {rows.length === 0 ? (
        <EmptyState message="No hay datos para este año." />
      ) : (
        <>
          <HrBarChart rows={rows} metricLabel={metricLabel} dimension={config} formatValue={formatValue} />
          <HrChartTable rows={rows} formatLabel={config.keyLabel} formatCount={formatValue} />
        </>
      )}
    </div>
  );
}

/** Vacaciones y Ausencias - PeopleForce leave requests (see hrLeaveRepository.ts). Vacation days
 * are per calendar day, approved only, including days already scheduled later in the year. */
function HrLeaveSection() {
  const currentYear = new Date().getFullYear();
  const [year, setYear] = useState(currentYear);
  const { data, isLoading, isError, error, refetch } = useHrLeave(year);
  // Last few years plus any future year that already has scheduled leave.
  const years = (data?.years ?? [currentYear]).filter((y) => y >= currentYear - 3);

  return (
    <section className={styles.section}>
      <div className={styles.panelHeader}>
        <h2 className={styles.sectionTitle}>Vacaciones y Ausencias</h2>
        <div className={styles.yearTabs} role="tablist" aria-label="Año">
          {years.map((y) => (
            <button key={y} type="button" className={`${styles.yearTab} ${year === y ? styles.yearTabActive : ''}`} onClick={() => setYear(y)}>
              {y}
            </button>
          ))}
        </div>
      </div>

      {isLoading && !data ? <LoadingState label="Cargando..." /> : null}
      {isError ? <ErrorState message={error instanceof Error ? error.message : 'No se pudo cargar.'} onRetry={() => refetch()} /> : null}

      {!isError && data ? (
        <>
          <div className={styles.summaryBar}>
            <div className={styles.summaryStat}>
              <span className={`${styles.summaryValue} ${styles.summaryValueEmphasis}`}>{formatDays(data.summary.vacationDays)}</span>
              <span className={styles.summaryLabel}>Días de vacaciones {data.year}</span>
            </div>
            <div className={styles.summaryDivider} />
            <div className={styles.summaryStat}>
              <span className={styles.summaryValue}>{countFormatter.format(data.summary.employeesWithVacation)}</span>
              <span className={styles.summaryLabel}>Colaboradores con vacaciones</span>
            </div>
            <div className={styles.summaryDivider} />
            <div className={styles.summaryStat}>
              <span className={styles.summaryValue}>{countFormatter.format(data.summary.onLeaveToday)}</span>
              <span className={styles.summaryLabel}>Ausentes hoy</span>
            </div>
            <div className={styles.summaryDivider} />
            <div className={styles.summaryStat}>
              <span className={styles.summaryValue}>{countFormatter.format(data.summary.pendingRequests)}</span>
              <span className={styles.summaryLabel}>Solicitudes pendientes</span>
            </div>
          </div>

          <div className={styles.dashboardGrid}>
            <div className={`${chartStyles.chartCard} ${styles.gridWide}`}>
              <h2 className={styles.panelTitle}>Días de Vacaciones por Mes</h2>
              {data.vacationByMonth.length === 0 ? (
                <EmptyState message="No hay vacaciones en este año." />
              ) : (
                <>
                  <HrTrendChart rows={data.vacationByMonth} metricLabel="Días" formatLabel={monthLabel} formatValue={formatDays} />
                  <HrChartTable rows={data.vacationByMonth} formatLabel={monthLabel} formatCount={formatDays} />
                </>
              )}
            </div>
            <LeaveBarPanel title="Días de Vacaciones por Departamento" rows={data.vacationByDepartment} metricLabel="Días" config={LEAVE_CATEGORY_CHART} formatValue={formatDays} wide />
            <LeaveBarPanel title="Ausencias Aprobadas por Tipo" rows={data.requestsByType} metricLabel="Solicitudes" config={LEAVE_CATEGORY_CHART} formatValue={formatValue} />
            <LeaveBarPanel title="Solicitudes por Estado" rows={data.requestsByState} metricLabel="Solicitudes" config={LEAVE_STATE_CHART} formatValue={formatValue} />

            <div className={`${chartStyles.chartCard} ${styles.gridWide}`}>
              <h2 className={styles.panelTitle}>Ausencias de Hoy y Próximos 30 Días</h2>
              {data.upcoming.length === 0 ? (
                <EmptyState message="Nadie tiene ausencias programadas." />
              ) : (
                <div className={styles.tableScroll}>
                  <table className={chartStyles.table}>
                    <thead>
                      <tr>
                        <th>Colaborador</th>
                        <th>Departamento</th>
                        <th>Tipo</th>
                        <th>Desde</th>
                        <th>Hasta</th>
                        <th>Duración</th>
                        <th>Estado</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.upcoming.map((row, index) => (
                        <tr key={`${row.employee}-${row.starts_on}-${index}`}>
                          <td>{row.employee ?? '—'}</td>
                          <td>{row.department ?? '—'}</td>
                          <td>{row.leave_type ?? '—'}</td>
                          <td>{formatShortDate(row.starts_on)}</td>
                          <td>{formatShortDate(row.ends_on)}</td>
                          <td>{row.amount === null ? '—' : `${formatDays(row.amount)} ${row.unit === 'hours' ? 'h' : row.amount === 1 ? 'día' : 'días'}`}</td>
                          <td>{row.state ? leaveStateLabel(row.state) : '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </>
      ) : null}
    </section>
  );
}

const DAILY_RANGES = [
  { days: 30, label: '30 días' },
  { days: 90, label: '90 días' },
  { days: 365, label: '1 año' },
];

/** "Historial Diario" - active headcount and people on leave per day, from the daily snapshot the
 * hourly PeopleForce sync writes (peopleforce_daily_snapshots). History starts on the first day
 * that snapshot ran - PeopleForce keeps no past state to rebuild earlier days from. */
function HrDailyPanel() {
  const [days, setDays] = useState(90);
  const { data, isLoading, isError, error, refetch } = useHrDaily(days);
  const activeRows = useMemo(() => (data ?? []).map((r) => ({ key: r.date, count: r.active })), [data]);
  const leaveRows = useMemo(() => (data ?? []).map((r) => ({ key: r.date, count: r.onLeave })), [data]);

  return (
    <div className={`${chartStyles.chartCard} ${styles.gridWide}`}>
      <div className={styles.panelHeader}>
        <h2 className={styles.panelTitle}>Historial Diario</h2>
        <div className={styles.yearTabs} role="tablist" aria-label="Rango">
          {DAILY_RANGES.map((r) => (
            <button key={r.days} type="button" className={`${styles.yearTab} ${days === r.days ? styles.yearTabActive : ''}`} onClick={() => setDays(r.days)}>
              {r.label}
            </button>
          ))}
        </div>
      </div>
      {isLoading && !data ? <LoadingState label="Cargando..." /> : null}
      {isError ? <ErrorState message={error instanceof Error ? error.message : 'No se pudo cargar.'} onRetry={() => refetch()} /> : null}
      {!isError && data ? (
        data.length === 0 ? (
          <EmptyState message="Aún no hay historial diario." />
        ) : (
          <>
            <p className={styles.panelNote}>Colaboradores activos</p>
            <HrTrendChart rows={activeRows} metricLabel={METRIC_LABEL} formatLabel={formatShortDate} formatValue={formatValue} />
            <p className={styles.panelNote}>Ausentes (vacaciones, incapacidad, permisos)</p>
            <HrTrendChart rows={leaveRows} metricLabel="Ausentes" formatLabel={formatShortDate} formatValue={formatValue} />
            <details className={styles.dailyTable}>
              <summary>Ver tabla</summary>
              <div className={styles.tableScroll}>
                <table className={chartStyles.table}>
                  <thead>
                    <tr>
                      <th>Fecha</th>
                      <th>Activos</th>
                      <th>Ausentes</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[...data].reverse().map((r) => (
                      <tr key={r.date}>
                        <td>{formatShortDate(r.date)}</td>
                        <td>{formatValue(r.active)}</td>
                        <td>{formatValue(r.onLeave)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          </>
        )
      ) : null}
    </div>
  );
}

export function HrReportPage() {
  // Defaults to active-only (current org headcount) - the toggle reveals everyone ever synced,
  // including terminated staff, across every panel at once ('status' ignores it server-side, since
  // it exists specifically to show the active/inactive split).
  const [activeOnly, setActiveOnly] = useState(true);
  const summaryQuery = useHrSummary();

  return (
    <AppShell breadcrumbs={[{ label: 'Reportes', to: '/' }, { label: 'HR Report' }]}>
      <div className={styles.heading}>
        <h1 className={styles.title}>HR Report</h1>
        <p className={styles.subtitle}>Headcount por marca, departamento, género, país, edad y antigüedad, y vacaciones y ausencias.</p>
      </div>

      {summaryQuery.data ? (
        <div className={styles.summaryBar}>
          <div className={styles.summaryStat}>
            <span className={styles.summaryValue}>{countFormatter.format(summaryQuery.data.total)}</span>
            <span className={styles.summaryLabel}>Total histórico</span>
          </div>
          <div className={styles.summaryDivider} />
          <div className={styles.summaryStat}>
            <span className={`${styles.summaryValue} ${styles.summaryValueEmphasis}`}>{countFormatter.format(summaryQuery.data.active)}</span>
            <span className={styles.summaryLabel}>Active Headcount</span>
          </div>
          <div className={styles.summaryDivider} />
          <div className={styles.summaryStat}>
            <span className={styles.summaryValue}>{countFormatter.format(summaryQuery.data.inactive)}</span>
            <span className={styles.summaryLabel}>Inactivos</span>
          </div>
        </div>
      ) : null}

      <div className={styles.controls}>
        <div className={styles.metricToggle} role="group" aria-label="Filtro">
          <button type="button" className={`${styles.metricButton} ${activeOnly ? styles.metricButtonActive : ''}`} onClick={() => setActiveOnly(true)}>
            Activos
          </button>
          <button type="button" className={`${styles.metricButton} ${!activeOnly ? styles.metricButtonActive : ''}`} onClick={() => setActiveOnly(false)}>
            Todos
          </button>
        </div>
      </div>

      <div className={styles.dashboardGrid}>
        {GRID_DIMENSIONS.map((d) => (
          <HrDimensionPanel key={d.key} config={d} activeOnly={activeOnly} />
        ))}
        <HrHiremonthPanel activeOnly={activeOnly} />
        <HrDailyPanel />
      </div>

      <HrLeaveSection />
    </AppShell>
  );
}
