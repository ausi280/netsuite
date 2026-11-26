import { useState } from 'react';
import { Link } from 'react-router-dom';
import { STAGE_LABEL, type LeadStage } from '../../api/crmApi';
import { useCrmAlerts } from '../../hooks/useCrm';
import styles from './crm.module.css';

export function StagePill({ etapa }: { etapa: LeadStage }) {
  return <span className={`${styles.pill} ${styles[`st_${etapa}`]}`}>{STAGE_LABEL[etapa]}</span>;
}

/** In-app alerts (no email yet): leads 24 h without any task, open leads without a pending task, overdue tasks. */
export function AlertsBar({ onSinTarea, onVencidas }: { onSinTarea: () => void; onVencidas: () => void }) {
  const { data } = useCrmAlerts();
  const [open, setOpen] = useState(false);
  if (!data) return null;
  const n24 = data.sin_tarea_24h.length;
  return (
    <>
      <div className={styles.alerts}>
        <button type="button" className={`${styles.alert} ${n24 ? styles.alertBad : styles.alertOk}`} onClick={() => setOpen((o) => !o)} title="Leads con más de 24 h desde su alta y sin ninguna tarea">
          <b>{n24}</b> lead(s) sin tarea a 24 h de su alta {n24 ? (open ? '▴' : '▾') : ''}
        </button>
        <button type="button" className={`${styles.alert} ${data.sin_tarea ? styles.alertBad : styles.alertOk}`} onClick={onSinTarea}>
          <b>{data.sin_tarea}</b> prospecto(s) activos sin tarea pendiente
        </button>
        <button type="button" className={`${styles.alert} ${data.vencidas ? styles.alertBad : styles.alertOk}`} onClick={onVencidas}>
          <b>{data.vencidas}</b> tarea(s) vencida(s)
        </button>
      </div>
      {open && n24 ? (
        <div className={styles.panel} style={{ display: 'block' }}>
          {data.sin_tarea_24h.map((x) => (
            <div key={x.id} style={{ padding: '3px 0', fontSize: 13 }}>
              <Link to={`/crm/leads/${x.id}`}>
                <b>{x.folio}</b>
              </Link>{' '}
              {x.nombre} · <span className={styles.muted}>{x.owner_nombre ?? 'Bandeja Callcenter'} · alta {x.created_at.slice(0, 16)} · {x.canal ?? ''}</span>
            </div>
          ))}
        </div>
      ) : null}
    </>
  );
}
