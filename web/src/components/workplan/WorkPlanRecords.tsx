import { useEffect, useState } from 'react';
import type { WorkPlan, WorkPlanVisit } from '../../api/types';
import { fetchWorkPlanVisitSignature } from '../../api/reportsApi';
import { useApiToken } from '../../auth/useApiToken';
import pageStyles from '../../pages/WorkPlanPage.module.css';
import styles from './workplan.module.css';

function fd(fecha: string): string {
  const [y, m, d] = fecha.slice(0, 10).split('-');
  return `${d}/${m}/${y}`;
}

/** The signature is fetched only when asked for - a month of visits would otherwise load every image. */
function Signature({ visitId }: { visitId: number }) {
  const { getAccessToken } = useApiToken();
  const [url, setUrl] = useState<string | null>(null);
  const [state, setState] = useState<'idle' | 'loading' | 'error'>('idle');

  useEffect(() => () => {
    if (url) URL.revokeObjectURL(url);
  }, [url]);

  if (url) return <img src={url} alt="Firma del médico" className={styles.signature} />;
  return (
    <button
      type="button"
      className={pageStyles.secondaryButton}
      disabled={state === 'loading'}
      onClick={async () => {
        setState('loading');
        try {
          setUrl(URL.createObjectURL(await fetchWorkPlanVisitSignature(await getAccessToken(), visitId)));
        } catch {
          setState('error');
        }
      }}
    >
      {state === 'loading' ? 'Cargando...' : state === 'error' ? 'Reintentar firma' : '✍ Ver firma'}
    </button>
  );
}

function VisitRow({ v }: { v: WorkPlanVisit }) {
  return (
    <div className={styles.visitRow}>
      <div>
        <b>{fd(v.fecha)}</b>
        <div className={styles.muted}>{v.hora}</div>
      </div>
      <div>
        <b>{v.medico_nombre ?? v.hospital_nombre}</b>
        {v.medico_nombre && v.hospital_nombre ? <span className={styles.muted}> · {v.hospital_nombre}</span> : null}{' '}
        <span className={`${styles.pill} ${v.fuera_plan ? styles.pillWarn : styles.pillGood}`}>{v.fuera_plan ? 'Fuera de plan' : '✓ Plan'}</span>
        <div className={styles.muted}>
          {v.tipo_visita} ·{' '}
          {v.lat !== null && v.lng !== null ? (
            <a href={`https://maps.google.com/?q=${v.lat},${v.lng}`} target="_blank" rel="noopener noreferrer">
              📍 {v.lat}, {v.lng}
              {v.precision_m !== null ? ` (±${v.precision_m} m)` : ''}
            </a>
          ) : (
            <span className={styles.bad}>Sin ubicación</span>
          )}
        </div>
        <div style={{ marginTop: 4 }}>{v.nota}</div>
      </div>
      <Signature visitId={v.id} />
    </div>
  );
}

/** Registered visits (signature + location) and the plan's bitácora. */
export function WorkPlanRecords({ plan }: { plan: WorkPlan }) {
  return (
    <>
      <section className={pageStyles.card}>
        <div className={pageStyles.cardHead}>
          <h2 className={pageStyles.cardTitle}>Visitas registradas · {plan.visits.length}</h2>
        </div>
        {plan.visits.length === 0 ? (
          <p className={pageStyles.empty}>Aún no hay visitas registradas este mes.</p>
        ) : (
          plan.visits.map((v) => <VisitRow key={v.id} v={v} />)
        )}
      </section>
      <section className={pageStyles.card}>
        <details className={styles.fold}>
          <summary>Bitácora ({plan.log.length})</summary>
          {plan.log.length === 0 ? <p className={pageStyles.empty}>Sin movimientos.</p> : null}
          {plan.log.map((e) => (
            <div className={styles.log} key={e.id}>
              <b>{e.action}</b>
              {e.detail ? ` · ${e.detail}` : ''}
              <div className={styles.muted}>
                {e.created_at.slice(0, 16).replace('T', ' ')} · {e.user_name ?? e.user_email ?? '—'}
              </div>
            </div>
          ))}
        </details>
      </section>
    </>
  );
}
