import { useState } from 'react';
import { STAGE_LABEL, assignLeads, calificationCriteria, cancelLead, qualifyLead, reactivateLead, type CrmMeta, type LeadDetail, type TaskInput } from '../../api/crmApi';
import { defaultTask, taskInputErrors } from './leadFormState';
import { TaskFields } from './Tasks';
import { useCrmMutation } from '../../hooks/useCrm';
import pageStyles from '../../pages/WorkPlanPage.module.css';
import styles from './crm.module.css';

export type LeadAction = 'calificar' | 'cancelar' | 'reactivar' | 'reasignar';

const REACTIVATE_REASONS = ['El cliente volvió a contactar', 'Nueva información de contacto', 'Cancelado por error', 'Campaña de recuperación'];
const REASSIGN_REASONS = ['Redistribución de cartera', 'Tareas vencidas sin atención', 'Sin seguimiento', 'Baja del asesor', 'Cambio de zona'];

function Shell({ title, children, onClose, footer }: { title: string; children: React.ReactNode; onClose: () => void; footer: React.ReactNode }) {
  return (
    <div className={pageStyles.backdrop} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={pageStyles.modal} role="dialog" aria-modal="true" aria-label={title} style={{ width: 'min(520px, 100%)' }}>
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

/** The confirm dialogs behind the 360 view's action buttons. */
export function LeadActionModal({ action, lead, meta, onClose }: { action: LeadAction; lead: LeadDetail; meta: CrmMeta; onClose: () => void }) {
  const [crit, setCrit] = useState<[boolean, boolean]>([false, false]);
  const [motivoId, setMotivoId] = useState('');
  const [comentario, setComentario] = useState('');
  const [reason, setReason] = useState('');
  const [owner, setOwner] = useState('');
  const [tarea, setTarea] = useState<TaskInput>(() => defaultTask());
  const [error, setError] = useState<string | null>(null);
  const run = useCrmMutation(async (token: string | null) => {
    if (action === 'calificar') return qualifyLead(token, lead.id, crit);
    if (action === 'cancelar') return cancelLead(token, lead.id, Number(motivoId), comentario);
    if (action === 'reactivar') return reactivateLead(token, lead.id, reason, { ...tarea, nota: tarea.nota?.trim() || null });
    await assignLeads(token, [lead.id], owner, reason);
  });
  const go = (check: string | null) => {
    if (check) return setError(check);
    run.mutate(undefined, { onSuccess: onClose, onError: (e) => setError(e instanceof Error ? e.message : 'No se pudo guardar.') });
  };
  const buttons = (label: string, check: () => string | null, danger = false) => (
    <>
      {error ? <span className={pageStyles.error}>{error}</span> : null}
      <button type="button" className={pageStyles.secondaryButton} onClick={onClose}>
        Volver
      </button>
      <button type="button" className={danger ? pageStyles.dangerButton : pageStyles.primaryButton} onClick={() => go(check())} disabled={run.isPending}>
        {run.isPending ? 'Guardando...' : label}
      </button>
    </>
  );

  if (action === 'calificar') {
    const criteria = calificationCriteria(lead.servicio, meta.sin_embarazo);
    return (
      <Shell title="Marcar como calificado" onClose={onClose} footer={buttons('Confirmar calificado', () => (crit[0] && crit[1] ? null : 'Ambas condiciones son obligatorias.'))}>
        <p>
          Para pasar a <b>Contacto</b> (score 10) deben cumplirse{meta.sin_embarazo.includes(lead.servicio) ? ` las condiciones de ${lead.servicio} (no aplica embarazo)` : ' las dos condiciones'}:
        </p>
        {criteria.map((c, i) => (
          <label key={c} style={{ display: 'block', marginTop: 6 }}>
            <input type="checkbox" checked={crit[i]} onChange={(e) => setCrit((x) => (i === 0 ? [e.target.checked, x[1]] : [x[0], e.target.checked]))} /> {c}
          </label>
        ))}
      </Shell>
    );
  }

  if (action === 'cancelar') {
    const to = lead.calificado ? 'baja' : 'no_calificado';
    return (
      <Shell title={`Cancelar folio ${lead.folio}`} onClose={onClose} footer={buttons('Cancelar folio', () => (motivoId ? null : 'Elige el motivo.'), true)}>
        <p>
          {lead.calificado ? 'Este folio ya es calificado' : 'Este folio no está calificado'}: pasa a <span className={`${styles.pill} ${styles[`st_${to}`]}`}>{STAGE_LABEL[to]}</span> y su score queda en 0. El registro no se borra.
        </p>
        <label className={pageStyles.field}>
          <span className={pageStyles.label}>
            Motivo <i className={styles.req}>*</i>
          </span>
          <select className={pageStyles.input} value={motivoId} onChange={(e) => setMotivoId(e.target.value)}>
            <option value="">Selecciona...</option>
            {meta.motivos.map((m) => (
              <option key={m.id} value={m.id}>
                {m.nombre}
              </option>
            ))}
          </select>
        </label>
        <label className={pageStyles.field} style={{ marginTop: 8 }}>
          <span className={pageStyles.label}>Comentario</span>
          <textarea className={`${pageStyles.input} ${pageStyles.textarea}`} value={comentario} onChange={(e) => setComentario(e.target.value)} />
        </label>
      </Shell>
    );
  }

  if (action === 'reactivar') {
    const to = lead.calificado ? 'contacto' : 'lead';
    return (
      <Shell title={`Reactivar ${lead.folio}`} onClose={onClose} footer={buttons('Reactivar', () => (!reason.trim() ? 'Elige o escribe el motivo.' : taskInputErrors(tarea) ? `Tarea: falta ${taskInputErrors(tarea)}.` : null))}>
        <p>
          Regresa a <span className={`${styles.pill} ${styles[`st_${to}`]}`}>{STAGE_LABEL[to]}</span> con el mismo asesor ({lead.owner_nombre ?? 'Bandeja Callcenter'}). Motivo anterior: <i>{lead.motivo ?? '—'}</i>
        </p>
        <label className={pageStyles.field}>
          <span className={pageStyles.label}>
            Motivo de reactivación <i className={styles.req}>*</i>
          </span>
          <input className={pageStyles.input} list="crm-reactivar" value={reason} onChange={(e) => setReason(e.target.value)} />
          <datalist id="crm-reactivar">
            {REACTIVATE_REASONS.map((r) => (
              <option key={r} value={r} />
            ))}
          </datalist>
        </label>
        <p className={pageStyles.label} style={{ margin: '12px 0 4px' }}>Tarea de seguimiento (obligatoria)</p>
        <TaskFields value={tarea} onChange={setTarea} />
      </Shell>
    );
  }

  const options = meta.vendedores.filter((v) => v.netsuite_id !== lead.owner_vendedor_id);
  return (
    <Shell title={`Reasignar ${lead.folio}`} onClose={onClose} footer={buttons(owner === 'bandeja' ? 'Retirar a la bandeja' : 'Reasignar', () => (owner ? null : 'Elige a quién asignar.'), owner === 'bandeja')}>
      <p>
        Actual: <b>{lead.owner_nombre ?? 'Bandeja Callcenter'}</b>
      </p>
      <label className={pageStyles.field}>
        <span className={pageStyles.label}>
          Nuevo asesor <i className={styles.req}>*</i>
        </span>
        <select className={pageStyles.input} value={owner} onChange={(e) => setOwner(e.target.value)}>
          <option value="">Selecciona...</option>
          {meta.can_bandeja && lead.owner_vendedor_id ? <option value="bandeja">Retirar → Bandeja Callcenter</option> : null}
          {options.map((v) => (
            <option key={v.netsuite_id} value={v.netsuite_id}>
              {v.nombre}
            </option>
          ))}
        </select>
      </label>
      <label className={pageStyles.field} style={{ marginTop: 8 }}>
        <span className={pageStyles.label}>Motivo</span>
        <input className={pageStyles.input} list="crm-reasignar" value={reason} onChange={(e) => setReason(e.target.value)} />
        <datalist id="crm-reasignar">
          {REASSIGN_REASONS.map((r) => (
            <option key={r} value={r} />
          ))}
        </datalist>
      </label>
    </Shell>
  );
}
