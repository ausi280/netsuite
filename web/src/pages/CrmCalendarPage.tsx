import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AppShell } from '../components/layout/AppShell';
import { LoadingState } from '../components/common/LoadingState';
import { ErrorState } from '../components/common/ErrorState';
import { addDays, fd, todayLocal, type CalendarItem } from '../api/crmApi';
import { useCalendar, useCrmMeta } from '../hooks/useCrm';
import headStyles from './CommissionsPage.module.css';
import pageStyles from './WorkPlanPage.module.css';
import styles from '../components/crm/crm.module.css';

const MONTHS = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
const DOW = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
type Mode = 'mes' | 'semana' | 'dia';

/** Monday of the week that contains `fecha`. */
function weekStart(fecha: string): string {
  const d = new Date(`${fecha}T12:00:00Z`);
  return addDays(fecha, -((d.getUTCDay() + 6) % 7));
}

function range(mode: Mode, ref: string): { from: string; to: string; title: string } {
  if (mode === 'dia') return { from: ref, to: ref, title: fd(ref) };
  if (mode === 'semana') {
    const from = weekStart(ref);
    return { from, to: addDays(from, 6), title: `Semana del ${fd(from)}` };
  }
  const [y, m] = ref.split('-').map(Number);
  const first = `${y}-${String(m).padStart(2, '0')}-01`;
  const from = weekStart(first);
  return { from, to: addDays(from, 41), title: `${MONTHS[m - 1]} ${y}` };
}

function itemClass(i: CalendarItem): string {
  if (i.kind === 'plan') return `${styles.ci} ${styles.ciPlan}`;
  if (i.estado === 'hecha') return `${styles.ci} ${styles.ciDone}`;
  return `${styles.ci} ${i.vencida ? styles.ciOver : styles.ciTask}`;
}

/** Calendario: lead follow-up tasks and the Plan de trabajo (visitas, eventos) in one view. */
export function CrmCalendarPage() {
  const navigate = useNavigate();
  const today = todayLocal();
  const meta = useCrmMeta();
  const [mode, setMode] = useState<Mode>('mes');
  const [ref, setRef] = useState(today);
  const [owner, setOwner] = useState('');
  const [show, setShow] = useState({ tarea: true, plan: true });
  const r = range(mode, ref);
  const cal = useCalendar(r.from, r.to, owner);
  const m = meta.data;
  const multi = Boolean(m?.can_assign) && !owner;
  const items = (cal.data ?? []).filter((i) => show[i.kind]);
  const byDay = (f: string) => items.filter((i) => i.fecha === f);
  const open = (i: CalendarItem) => (i.kind === 'tarea' && i.lead_id ? navigate(`/crm/leads/${i.lead_id}`) : navigate(`/reports/plan-trabajo?month=${Number(i.fecha.slice(5, 7))}&year=${i.fecha.slice(0, 4)}${i.owner_vendedor_id && m?.scope !== 'self' ? `&vendedor=${i.owner_vendedor_id}` : ''}`));
  const label = (i: CalendarItem) => `${i.hora ? `${i.hora} ` : ''}${i.estado === 'hecha' || i.estado === 'realizada' ? '✓ ' : ''}${i.titulo}${multi && i.owner_nombre ? ` · ${i.owner_nombre.split(' ')[0]}` : ''}`;
  const move = (n: number) => {
    if (mode === 'dia') setRef(addDays(ref, n));
    else if (mode === 'semana') setRef(addDays(ref, 7 * n));
    else {
      const [y, mo] = ref.split('-').map(Number);
      const d = new Date(Date.UTC(y, mo - 1 + n, 1));
      setRef(d.toISOString().slice(0, 10));
    }
  };
  const refMonth = ref.slice(0, 7);

  return (
    <AppShell breadcrumbs={[{ label: 'Reportes', to: '/' }, { label: 'CRM · Prospectos', to: '/crm/leads' }, { label: 'Calendario' }]}>
      <div className={headStyles.heading}>
        <div>
          <h1 className={headStyles.title}>Calendario</h1>
          <p className={headStyles.subtitle}>Tareas de seguimiento de los prospectos y el plan de trabajo (visitas médicas, eventos, cursos) en una sola vista.</p>
        </div>
        <div className={headStyles.actions}>
          <Link to="/crm/dashboard" className={headStyles.actionButton}>
            Dashboard
          </Link>
          <Link to="/crm/tareas" className={headStyles.actionButton}>
            Tareas
          </Link>
          <Link to="/crm/leads" className={headStyles.actionButton}>
            Prospectos
          </Link>
          <Link to="/crm/metas" className={headStyles.actionButton}>
            Metas
          </Link>
        </div>
      </div>

      <div className={styles.toolbar}>
        {(['dia', 'semana', 'mes'] as const).map((k) => (
          <button type="button" key={k} className={`${styles.chip} ${mode === k ? styles.chipOn : ''}`} onClick={() => setMode(k)}>
            {{ dia: 'Día', semana: 'Semana', mes: 'Mes' }[k]}
          </button>
        ))}
        <button type="button" className={pageStyles.secondaryButton} onClick={() => move(-1)} aria-label="Anterior">
          ‹
        </button>
        <b style={{ minWidth: 150, textAlign: 'center' }}>{r.title}</b>
        <button type="button" className={pageStyles.secondaryButton} onClick={() => move(1)} aria-label="Siguiente">
          ›
        </button>
        <button type="button" className={pageStyles.secondaryButton} onClick={() => setRef(today)}>
          Hoy
        </button>
        <span style={{ flex: 1 }} />
        {m?.can_assign ? (
          <select className={pageStyles.input} style={{ maxWidth: 260 }} value={owner} onChange={(e) => setOwner(e.target.value)} aria-label="Asesor">
            <option value="">{m.scope === 'all' ? 'Todas las personas' : 'Todo mi equipo'}</option>
            {m.can_bandeja ? <option value="bandeja">Bandeja Callcenter</option> : null}
            {m.vendedores.map((v) => (
              <option key={v.netsuite_id} value={v.netsuite_id}>
                {v.nombre}
              </option>
            ))}
          </select>
        ) : null}
        <label className={styles.muted}>
          <input type="checkbox" checked={show.tarea} onChange={(e) => setShow((s) => ({ ...s, tarea: e.target.checked }))} /> Tareas
        </label>
        <label className={styles.muted}>
          <input type="checkbox" checked={show.plan} onChange={(e) => setShow((s) => ({ ...s, plan: e.target.checked }))} /> Plan de trabajo
        </label>
      </div>
      <div className={styles.summary}>
        <span className={`${styles.ci} ${styles.ciTask}`} style={{ display: 'inline-block', width: 'auto' }}>
          Tarea pendiente
        </span>
        <span className={`${styles.ci} ${styles.ciOver}`} style={{ display: 'inline-block', width: 'auto' }}>
          Vencida
        </span>
        <span className={`${styles.ci} ${styles.ciDone}`} style={{ display: 'inline-block', width: 'auto' }}>
          Hecha
        </span>
        <span className={`${styles.ci} ${styles.ciPlan}`} style={{ display: 'inline-block', width: 'auto' }}>
          Plan de trabajo
        </span>
      </div>

      {cal.isLoading ? <LoadingState label="Cargando calendario..." /> : null}
      {cal.isError ? <ErrorState message={cal.error instanceof Error ? cal.error.message : 'No se pudo cargar.'} onRetry={() => cal.refetch()} /> : null}

      {cal.data && mode === 'mes' ? (
        <div className={styles.cal}>
          {DOW.map((d) => (
            <div className={styles.calHead} key={d}>
              {d}
            </div>
          ))}
          {Array.from({ length: 42 }, (_, i) => {
            const f = addDays(r.from, i);
            const list = byDay(f);
            return (
              <div key={f} className={`${styles.calDay} ${f.slice(0, 7) !== refMonth ? styles.calOut : ''} ${f === today ? styles.calToday : ''}`}>
                <button
                  type="button"
                  className={styles.calNum}
                  onClick={() => {
                    setRef(f);
                    setMode('dia');
                  }}
                >
                  {Number(f.slice(8))}
                </button>
                {list.slice(0, 3).map((it) => (
                  <button type="button" key={`${it.kind}-${it.id}`} className={itemClass(it)} title={`${it.titulo}${it.detalle ? ` · ${it.detalle}` : ''}`} onClick={() => open(it)}>
                    {label(it)}
                  </button>
                ))}
                {list.length > 3 ? (
                  <button
                    type="button"
                    className={styles.calNum}
                    style={{ fontWeight: 400, fontSize: 10.5, color: 'var(--color-primary-text)' }}
                    onClick={() => {
                      setRef(f);
                      setMode('dia');
                    }}
                  >
                    +{list.length - 3} más
                  </button>
                ) : null}
              </div>
            );
          })}
        </div>
      ) : null}

      {cal.data && mode === 'semana' ? (
        <div className={styles.calWeek}>
          {Array.from({ length: 7 }, (_, i) => {
            const f = addDays(r.from, i);
            const list = byDay(f);
            return (
              <div key={f} className={`${styles.calDay} ${f === today ? styles.calToday : ''}`}>
                <div className={styles.calHead}>
                  {DOW[i]} {Number(f.slice(8))}
                </div>
                {list.map((it) => (
                  <button type="button" key={`${it.kind}-${it.id}`} className={itemClass(it)} title={it.detalle ?? ''} onClick={() => open(it)}>
                    {label(it)}
                  </button>
                ))}
                {list.length === 0 ? <span className={styles.muted}>—</span> : null}
              </div>
            );
          })}
        </div>
      ) : null}

      {cal.data && mode === 'dia' ? (
        <div className={styles.pcard}>
          <div className={styles.pcb}>
            {byDay(ref).map((it) => (
              <div key={`${it.kind}-${it.id}`} style={{ display: 'flex', gap: 10, alignItems: 'center', padding: '8px 0', borderBottom: '1px solid var(--color-neutral-100)' }}>
                <b style={{ width: 52 }}>{it.hora ?? 'Día'}</b>
                <span className={itemClass(it)} style={{ width: 'auto', display: 'inline-block' }}>
                  {it.kind === 'plan' ? 'Plan' : it.estado === 'hecha' ? 'Hecha' : it.vencida ? 'Vencida' : 'Tarea'}
                </span>
                <span style={{ flex: 1 }}>
                  {it.titulo}
                  {it.detalle ? <span className={styles.muted}> · {it.detalle}</span> : null}
                </span>
                {multi ? <span className={styles.muted}>{it.owner_nombre ?? 'Bandeja Callcenter'}</span> : null}
                <button type="button" className={pageStyles.secondaryButton} onClick={() => open(it)}>
                  Abrir
                </button>
              </div>
            ))}
            {byDay(ref).length === 0 ? <p className={styles.muted}>Sin actividades este día.</p> : null}
          </div>
        </div>
      ) : null}
    </AppShell>
  );
}
