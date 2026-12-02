import { useState } from 'react';
import { todayLocal, type DrillQuery } from '../../api/crmApi';
import { useLeadsDashboard } from '../../hooks/useCrm';
import { ErrorState } from '../common/ErrorState';
import { LoadingState } from '../common/LoadingState';
import pageStyles from '../../pages/WorkPlanPage.module.css';
import { DashboardDrill } from './DashboardDrill';
import { LeadsDashboard } from './LeadsDashboard';
import crm from './crm.module.css';
import styles from './dashboard.module.css';

const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const MAX_DAYS = 400;
const fd = (d: string) => d.split('-').reverse().join('/');

/**
 * Dashboard de leads with its period: "Este mes" or any date range. kind 'crm' = the caller's own
 * scope; 'comercial' = the whole company, inside the Reporte Comercial (whose range seeds "Fechas").
 */
export function LeadsDashboardSection({ kind, reportRange }: { kind: 'crm' | 'comercial'; reportRange?: { from: string; to: string } }) {
  const today = todayLocal();
  const monthStart = `${today.slice(0, 8)}01`;
  const [period, setPeriod] = useState<'mes' | 'fechas'>('mes');
  const [from, setFrom] = useState(reportRange?.from ?? monthStart);
  const [to, setTo] = useState(reportRange?.to ?? today);
  const [drill, setDrill] = useState<{ q: DrillQuery; title: string } | null>(null);

  const rangeError =
    period === 'fechas' ? (!from || !to ? 'Elige las dos fechas.' : from > to ? 'La fecha inicial es posterior a la final.' : Date.parse(to) - Date.parse(from) > MAX_DAYS * 864e5 ? 'El rango máximo es de 13 meses.' : null) : null;
  const r =
    period === 'mes' || rangeError
      ? { from: monthStart, to: today, label: MONTHS[Number(today.slice(5, 7)) - 1] }
      : { from, to, label: `${fd(from)} a ${fd(to)}` };
  const { data, isLoading, isError, error, refetch, isFetching } = useLeadsDashboard(kind, r.from, r.to);

  return (
    <div>
      <div className={styles.periodBar} style={{ marginBottom: 10 }}>
        <span className={crm.chipLabel}>Periodo (captación, conversión y ventas):</span>
        <button type="button" className={`${crm.chip} ${period === 'mes' ? crm.chipOn : ''}`} onClick={() => setPeriod('mes')}>
          Este mes
        </button>
        <button type="button" className={`${crm.chip} ${period === 'fechas' ? crm.chipOn : ''}`} onClick={() => setPeriod('fechas')}>
          Fechas
        </button>
        {period === 'fechas' ? (
          <>
            <input type="date" className={pageStyles.input} style={{ width: 'auto' }} value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} aria-label="Desde" />
            <span className={crm.muted}>a</span>
            <input type="date" className={pageStyles.input} style={{ width: 'auto' }} value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} aria-label="Hasta" />
            {rangeError ? <span className={pageStyles.error}>{rangeError}</span> : null}
          </>
        ) : null}
        {isFetching && !isLoading ? <span className={crm.muted}>actualizando...</span> : null}
      </div>
      {isLoading ? <LoadingState label="Calculando dashboard (ambos CRM)..." /> : null}
      {isError ? <ErrorState message={error instanceof Error ? error.message : 'No se pudo cargar el dashboard.'} onRetry={() => refetch()} /> : null}
      {data ? <LeadsDashboard data={data} periodLabel={r.label} onDrill={(q, title) => setDrill({ q, title })} /> : null}
      {drill ? <DashboardDrill kind={kind} from={r.from} to={r.to} query={drill.q} title={drill.title} onClose={() => setDrill(null)} /> : null}
    </div>
  );
}
