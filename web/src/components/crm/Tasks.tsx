import { useState } from 'react';
import { Link } from 'react-router-dom';
import { TASK_RESULTS, TASK_TYPES, createTask, fd, finishTask, type CrmMeta, type CrmTask, type TaskInput } from '../../api/crmApi';
import { defaultTask, taskInputErrors } from './leadFormState';
import { useCrmMutation } from '../../hooks/useCrm';
import pageStyles from '../../pages/WorkPlanPage.module.css';
import styles from './crm.module.css';

/** Tipo / fecha / hora / nota - used by "nueva tarea", "siguiente tarea", the alta's first contact and reactivar. */
export function TaskFields({ value, onChange }: { value: TaskInput; onChange: (v: TaskInput) => void }) {
  const put = (p: Partial<TaskInput>) => onChange({ ...value, ...p });
  return (
    <div className={styles.grid}>
      <label className={pageStyles.field}>
        <span className={pageStyles.label}>
          Tipo <i className={styles.req}>*</i>
        </span>
        <select className={pageStyles.input} value={value.tipo} onChange={(e) => put({ tipo: e.target.value })}>
          {TASK_TYPES.map((t) => (
            <option key={t}>{t}</option>
          ))}
        </select>
      </label>
      <label className={pageStyles.field}>
        <span className={pageStyles.label}>
          Fecha <i className={styles.req}>*</i>
        </span>
        <input type="date" className={pageStyles.input} value={value.fecha} onChange={(e) => put({ fecha: e.target.value })} />
      </label>
      <label className={pageStyles.field}>
        <span className={pageStyles.label}>
          Hora <i className={styles.req}>*</i>
        </span>
        <input type="time" className={pageStyles.input} value={value.hora} onChange={(e) => put({ hora: e.target.value })} />
      </label>
      <label className={`${pageStyles.field} ${styles.wide}`}>
        <span className={pageStyles.label}>Nota</span>
        <input className={pageStyles.input} value={value.nota ?? ''} onChange={(e) => put({ nota: e.target.value })} placeholder="Qué se va a hacer, acuerdos, detalles" />
      </label>
    </div>
  );
}



function Modal({ title, children, footer, onClose }: { title: string; children: React.ReactNode; footer: React.ReactNode; onClose: () => void }) {
  return (
    <div className={pageStyles.backdrop} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={pageStyles.modal} role="dialog" aria-modal="true" aria-label={title} style={{ width: 'min(560px, 100%)' }}>
        <div className={pageStyles.modalHead}>
          <h3 className={pageStyles.modalTitle}>{title}</h3>
          <button type="button" className={pageStyles.close} onClick={onClose} aria-label="Cerrar">
            ×
          </button>
        </div>
        {children}
        <div className={pageStyles.modalButtons}>{footer}</div>
      </div>
    </div>
  );
}

/** Nueva tarea on a lead. A gerente / Callcenter may hand it to someone else. */
export function NewTaskModal({ leadId, folio, meta, defaultOwner, onClose }: { leadId: number; folio: string; meta: CrmMeta; defaultOwner: string | null; onClose: () => void }) {
  const [t, setT] = useState<TaskInput>(() => defaultTask());
  const [owner, setOwner] = useState(defaultOwner ?? 'bandeja');
  const [error, setError] = useState<string | null>(null);
  const save = useCrmMutation((token: string | null) => createTask(token, leadId, { ...t, nota: t.nota?.trim() || null, owner }));
  function submit() {
    const e = taskInputErrors(t);
    if (e) return setError(`Falta ${e}.`);
    save.mutate(undefined, { onSuccess: onClose, onError: (x) => setError(x instanceof Error ? x.message : 'No se pudo guardar.') });
  }
  return (
    <Modal
      title={`Nueva tarea · ${folio}`}
      onClose={onClose}
      footer={
        <>
          {error ? <span className={pageStyles.error}>{error}</span> : null}
          <button type="button" className={pageStyles.secondaryButton} onClick={onClose}>
            Cancelar
          </button>
          <button type="button" className={pageStyles.primaryButton} onClick={submit} disabled={save.isPending}>
            {save.isPending ? 'Guardando...' : 'Agendar'}
          </button>
        </>
      }
    >
      <TaskFields value={t} onChange={setT} />
      {meta.can_assign ? (
        <label className={pageStyles.field} style={{ marginTop: 10, maxWidth: 320 }}>
          <span className={pageStyles.label}>Asignar a</span>
          <select className={pageStyles.input} value={owner} onChange={(e) => setOwner(e.target.value)}>
            {meta.can_bandeja || owner === 'bandeja' ? <option value="bandeja">Bandeja Callcenter</option> : null}
            {meta.vendedores.map((v) => (
              <option key={v.netsuite_id} value={v.netsuite_id}>
                {v.nombre}
              </option>
            ))}
          </select>
        </label>
      ) : null}
    </Modal>
  );
}

/** Finalizar tarea: result, comment, and (recommended) the next task so the lead never stays without one. */
export function FinishTaskModal({ task, onClose }: { task: CrmTask; onClose: () => void }) {
  const [resultado, setResultado] = useState<string>(TASK_RESULTS[0]);
  const [comentario, setComentario] = useState('');
  const [next, setNext] = useState(true);
  const [t, setT] = useState<TaskInput>(() => defaultTask(2, '11:00'));
  const [error, setError] = useState<string | null>(null);
  const save = useCrmMutation((token: string | null) => finishTask(token, task.id, resultado, comentario, next ? { ...t, nota: t.nota?.trim() || null } : null));
  function submit() {
    const e = next ? taskInputErrors(t) : null;
    if (e) return setError(`Siguiente tarea: falta ${e}.`);
    save.mutate(undefined, { onSuccess: onClose, onError: (x) => setError(x instanceof Error ? x.message : 'No se pudo guardar.') });
  }
  return (
    <Modal
      title="Finalizar tarea"
      onClose={onClose}
      footer={
        <>
          {error ? <span className={pageStyles.error}>{error}</span> : null}
          <button type="button" className={pageStyles.secondaryButton} onClick={onClose}>
            Cancelar
          </button>
          <button type="button" className={pageStyles.primaryButton} onClick={submit} disabled={save.isPending}>
            {save.isPending ? 'Guardando...' : 'Finalizar'}
          </button>
        </>
      }
    >
      <p style={{ marginTop: 0 }}>
        <b>{task.tipo}</b> · {task.folio} · {task.lead_nombre}
      </p>
      {task.nota ? <div className={styles.tnote}>📝 {task.nota}</div> : null}
      <div className={styles.grid} style={{ marginTop: 10 }}>
        <label className={pageStyles.field}>
          <span className={pageStyles.label}>
            Resultado <i className={styles.req}>*</i>
          </span>
          <select className={pageStyles.input} value={resultado} onChange={(e) => setResultado(e.target.value)}>
            {TASK_RESULTS.map((r) => (
              <option key={r}>{r}</option>
            ))}
          </select>
        </label>
        <label className={`${pageStyles.field} ${styles.wide}`}>
          <span className={pageStyles.label}>Comentario</span>
          <input className={pageStyles.input} value={comentario} onChange={(e) => setComentario(e.target.value)} />
        </label>
      </div>
      <label className={styles.toggle} style={{ marginTop: 12 }}>
        <input type="checkbox" checked={next} onChange={(e) => setNext(e.target.checked)} />
        <span>
          <b>Agendar siguiente tarea</b>
          <br />
          <span className={styles.muted}>Recomendado: ningún prospecto activo debe quedar sin tarea.</span>
        </span>
      </label>
      {next ? (
        <div style={{ marginTop: 8 }}>
          <TaskFields value={t} onChange={setT} />
        </div>
      ) : null}
    </Modal>
  );
}

/** A list of tasks with the ✓ finish button on pending ones. */
export function TaskList({ tasks, showLead = true, showOwner = false, empty = 'Sin tareas' }: { tasks: CrmTask[]; showLead?: boolean; showOwner?: boolean; empty?: string }) {
  const [finishing, setFinishing] = useState<CrmTask | null>(null);
  if (!tasks.length) return <p className={styles.muted}>{empty}</p>;
  return (
    <>
      {tasks.map((t) => (
        <div key={t.id} className={`${styles.task} ${t.vencida ? styles.taskOver : ''} ${t.estado !== 'pendiente' ? styles.taskDone : ''}`}>
          {t.estado === 'pendiente' ? (
            <button type="button" className={pageStyles.primaryButton} title="Finalizar tarea" onClick={() => setFinishing(t)}>
              ✓
            </button>
          ) : (
            <span className={`${styles.pill} ${t.estado === 'hecha' ? styles.st_venta : styles.st_lead}`}>{t.estado === 'hecha' ? 'Hecha' : 'Cancelada'}</span>
          )}
          <div style={{ flex: 1, minWidth: 0 }}>
            <b>{t.tipo}</b>
            {showLead ? (
              <>
                {' '}
                · <Link to={`/crm/leads/${t.lead_id}`}>{t.folio}</Link> {t.lead_nombre}
              </>
            ) : null}
            <div className={t.vencida ? styles.overText : styles.muted}>
              {fd(t.fecha)} {t.hora}
              {t.vencida ? ' · VENCIDA' : ''}
              {showOwner ? ` · ${t.owner_nombre ?? 'Bandeja Callcenter'}` : ''}
              {t.asignada_por_nombre ? ` · agendó ${t.asignada_por_nombre}` : ''}
              {t.resultado ? ` · ${t.resultado}` : ''}
            </div>
            {t.nota ? <div className={styles.tnote}>📝 {t.nota}</div> : null}
            {t.comentario ? <div className={`${styles.tnote} ${styles.tnoteDone}`}>✔ {t.comentario}</div> : null}
          </div>
        </div>
      ))}
      {finishing ? <FinishTaskModal task={finishing} onClose={() => setFinishing(null)} /> : null}
    </>
  );
}
