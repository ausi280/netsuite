import { useState } from 'react';
import type { WorkPlanMetaProgress } from '../../api/types';
import { fetchWorkPlanTeamExport } from '../../api/reportsApi';
import { useApiToken } from '../../auth/useApiToken';
import { useWorkPlanTeam } from '../../hooks/useWorkPlan';
import { downloadBlob } from '../../utils/downloadBlob';
import { EmptyState } from '../common/EmptyState';
import { ErrorState } from '../common/ErrorState';
import { LoadingState } from '../common/LoadingState';
import pageStyles from '../../pages/WorkPlanPage.module.css';
import { MONTH_NAMES, expectedPace, money, overallPercent, paceTone, percent, type PaceTone } from './progress';
import styles from './workplan.module.css';

const PILL: Record<PaceTone, string> = { good: styles.pillGood, warn: styles.pillWarn, bad: styles.pillBad, none: styles.pillNeutral };

function cell(p: WorkPlanMetaProgress, pace: number, format: (n: number) => string = String) {
  const pct = percent(p);
  return (
    <>
      {p.real === null ? '—' : format(p.real)}
      <span className={pageStyles.cellMuted}> / {p.meta === null ? 'sin meta' : format(p.meta)}</span>{' '}
      {pct !== null ? <span className={`${styles.pill} ${PILL[paceTone(pct, pace)]}`}>{pct}%</span> : null}
    </>
  );
}

/** Gerente / Dirección: every vendedor's plan for the month at a glance - click one to open it. */
export function WorkPlanTeamView({ month, year, onPick }: { month: number; year: number; onPick: (vendedorId: string) => void }) {
  const { getAccessToken } = useApiToken();
  const { data, isLoading, isError, error, refetch } = useWorkPlanTeam(month, year, true);
  const [exporting, setExporting] = useState(false);
  const [onlyPending, setOnlyPending] = useState(false);

  if (isLoading) return <LoadingState label="Cargando plan del equipo..." />;
  if (isError) return <ErrorState message={error instanceof Error ? error.message : 'No se pudo cargar el equipo.'} onRetry={() => refetch()} />;
  if (!data || data.data.length === 0) return <EmptyState message="No hay vendedores en tu equipo." />;

  const pace = expectedPace(year, month, data.today);
  const rows = data.data.filter((r) => !onlyPending || (!r.aprobacion_at && r.actividades > 0));
  const sinPlan = data.data.filter((r) => r.actividades === 0).length;
  const porAprobar = data.data.filter((r) => r.actividades > 0 && !r.aprobacion_at).length;
  const conCambios = data.data.filter((r) => r.cambios_desde_aprobacion > 0).length;

  async function handleExport() {
    setExporting(true);
    try {
      downloadBlob(await fetchWorkPlanTeamExport(await getAccessToken(), month, year), `Plan de trabajo equipo - ${MONTH_NAMES[month - 1]} ${year}.csv`);
    } finally {
      setExporting(false);
    }
  }

  return (
    <section className={pageStyles.card}>
      <div className={pageStyles.cardHead}>
        <div>
          <h2 className={pageStyles.cardTitle}>
            Plan del equipo · {MONTH_NAMES[month - 1]} {year}
          </h2>
          <span className={styles.muted}>
            {data.data.length} vendedores · {porAprobar} por aprobar{conCambios ? ` (${conCambios} con cambios nuevos)` : ''} · {sinPlan} sin plan
            {pace > 0 && pace < 100 ? ` · ritmo esperado hoy ${pace}%` : ''}
          </span>
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <label className={styles.muted}>
            <input type="checkbox" checked={onlyPending} onChange={(e) => setOnlyPending(e.target.checked)} /> Solo por aprobar
          </label>
          <button type="button" className={pageStyles.secondaryButton} onClick={handleExport} disabled={exporting}>
            {exporting ? 'Generando...' : '⬇ Excel'}
          </button>
        </div>
      </div>
      {!data.legacyOk ? <p className={pageStyles.hint}>No se pudo leer el CRM anterior: prospectos y venta aparecen sin dato.</p> : null}
      <div className={pageStyles.tableWrap}>
        <table className={`${pageStyles.table} ${styles.teamTable}`}>
          <thead>
            <tr>
              <th>Vendedor</th>
              <th>Plan</th>
              <th>Actividades</th>
              <th>Visitas (real / meta)</th>
              <th>Planeadas</th>
              <th>Vencidas</th>
              <th>Prospectos</th>
              <th>Venta CORE</th>
              <th>Venta Genética</th>
              <th>General</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const overall = overallPercent(r.progress);
              const v = r.progress.visitas;
              const falta = v.meta !== null && v.planeadas < v.meta;
              return (
                <tr key={r.vendedor_id} onClick={() => onPick(r.vendedor_id)} title="Abrir plan">
                  <td>
                    <strong>{r.nombre}</strong>
                  </td>
                  <td>
                    {r.actividades === 0 ? (
                      <span className={`${styles.pill} ${styles.pillBad}`}>Sin plan</span>
                    ) : r.cambios_desde_aprobacion > 0 ? (
                      <span className={`${styles.pill} ${styles.pillWarn}`} title="El vendedor cambió el plan después de aprobado">
                        Cambios por aprobar ({r.cambios_desde_aprobacion})
                      </span>
                    ) : r.aprobacion_at ? (
                      <span className={`${styles.pill} ${styles.pillGood}`} title={r.aprobado_por_nombre ?? ''}>
                        ✓ Aprobado
                      </span>
                    ) : (
                      <span className={`${styles.pill} ${styles.pillWarn}`}>Por aprobar</span>
                    )}
                  </td>
                  <td>
                    {r.actividades}
                    {r.otras_actividades ? <span className={pageStyles.cellMuted}> ({r.otras_actividades} otras)</span> : null}
                  </td>
                  <td>{cell(v, pace)}</td>
                  <td className={falta ? styles.bad : undefined} title={falta ? 'El plan no cubre la meta' : undefined}>
                    {v.planeadas}
                  </td>
                  <td className={r.visitas_vencidas ? styles.bad : undefined}>{r.visitas_vencidas}</td>
                  <td>{cell(r.progress.prospectos, pace)}</td>
                  <td>{cell(r.progress.venta_core, pace, money)}</td>
                  <td>{cell(r.progress.venta_genetica, pace, money)}</td>
                  <td>{overall === null ? '—' : <span className={`${styles.pill} ${PILL[paceTone(overall, pace)]}`}>{overall}%</span>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className={pageStyles.hint}>Vencidas = visitas planeadas cuyo día ya pasó sin registrarse. Toca un vendedor para abrir su plan, asignar metas o aprobarlo.</p>
    </section>
  );
}
