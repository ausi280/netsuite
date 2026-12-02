import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AppShell } from '../components/layout/AppShell';
import { LoadingState } from '../components/common/LoadingState';
import { ErrorState } from '../components/common/ErrorState';
import { AlertsBar } from '../components/crm/CrmBits';
import { TaskList } from '../components/crm/Tasks';
import { useCrmAlerts, useCrmMeta, useTaskBoard } from '../hooks/useCrm';
import headStyles from './CommissionsPage.module.css';
import pageStyles from './WorkPlanPage.module.css';
import styles from '../components/crm/crm.module.css';

/** Seguimiento de venta · Tareas: vencidas / hoy / próximas, for me, my team or everyone. */
export function CrmTasksPage() {
  const navigate = useNavigate();
  const meta = useCrmMeta();
  const [owner, setOwner] = useState('');
  const board = useTaskBoard(owner);
  const alerts = useCrmAlerts();
  const m = meta.data;
  const b = board.data;
  const many = Boolean(m?.can_assign);

  return (
    <AppShell breadcrumbs={[{ label: 'Reportes', to: '/' }, { label: 'CRM · Prospectos', to: '/crm/leads' }, { label: 'Tareas' }]}>
      <div className={headStyles.heading}>
        <div>
          <h1 className={headStyles.title}>Tareas de seguimiento</h1>
          <p className={headStyles.subtitle}>
            {m?.scope === 'all' ? 'Todas las tareas, incluida la bandeja Callcenter.' : m?.scope === 'team' ? 'Tus tareas y las de tu equipo.' : 'Tus tareas.'} Finaliza cada tarea con su resultado y agenda la siguiente: ningún
            prospecto activo debe quedar sin tarea.
          </p>
        </div>
        <div className={headStyles.actions}>
          <Link to="/crm/dashboard" className={headStyles.actionButton}>
            Dashboard
          </Link>
          <Link to="/crm/leads" className={headStyles.actionButton}>
            Prospectos
          </Link>
          <Link to="/crm/calendario" className={headStyles.actionButton}>
            Calendario
          </Link>
          <Link to="/crm/metas" className={headStyles.actionButton}>
            Metas
          </Link>
        </div>
      </div>

      <AlertsBar onSinTarea={() => navigate('/crm/leads')} onVencidas={() => setOwner('')} />

      {many && m ? (
        <div className={styles.toolbar}>
          <select className={pageStyles.input} style={{ maxWidth: 300 }} value={owner} onChange={(e) => setOwner(e.target.value)} aria-label="Asesor">
            <option value="">{m.scope === 'all' ? 'Todas las personas' : 'Todo mi equipo'}</option>
            {m.can_bandeja ? <option value="bandeja">Bandeja Callcenter</option> : null}
            {m.vendedores.map((v) => (
              <option key={v.netsuite_id} value={v.netsuite_id}>
                {v.nombre}
              </option>
            ))}
          </select>
          {b ? <span className={styles.muted}>{b.hechas_hoy} tarea(s) finalizada(s) hoy</span> : null}
        </div>
      ) : null}

      {many && alerts.data && alerts.data.vencidas_por_asesor.length > 0 && !owner ? (
        <div className={styles.panel} style={{ display: 'block' }}>
          <b>Tareas vencidas por asesor</b>
          <div className={styles.chips} style={{ marginTop: 6, marginBottom: 0 }}>
            {alerts.data.vencidas_por_asesor.map((a) => (
              <button type="button" key={a.owner_vendedor_id ?? 'bandeja'} className={styles.chip} onClick={() => setOwner(a.owner_vendedor_id ?? 'bandeja')}>
                {a.owner_nombre ?? 'Bandeja Callcenter'}
                <b>{a.vencidas}</b>
              </button>
            ))}
          </div>
        </div>
      ) : null}

      {board.isLoading || meta.isLoading ? <LoadingState label="Cargando tareas..." /> : null}
      {board.isError ? <ErrorState message={board.error instanceof Error ? board.error.message : 'No se pudo cargar.'} onRetry={() => board.refetch()} /> : null}
      {b ? (
        <div className={styles.board}>
          <div className={styles.boardCol}>
            <h3 className={styles.overText} style={{ fontSize: 14 }}>
              Vencidas ({b.vencidas.length})
            </h3>
            <TaskList tasks={b.vencidas} showOwner={many} empty="Ninguna" />
          </div>
          <div className={styles.boardCol}>
            <h3>Hoy ({b.hoy.length})</h3>
            <TaskList tasks={b.hoy} showOwner={many} empty="Ninguna" />
          </div>
          <div className={styles.boardCol}>
            <h3>Próximas ({b.proximas.length})</h3>
            <TaskList tasks={b.proximas} showOwner={many} empty="Ninguna" />
          </div>
        </div>
      ) : null}
    </AppShell>
  );
}
