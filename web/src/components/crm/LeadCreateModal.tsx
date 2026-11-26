import { useState } from 'react';
import { calificationCriteria, createLead, type CrmMeta, type TaskInput } from '../../api/crmApi';
import { useCrmMutation } from '../../hooks/useCrm';
import pageStyles from '../../pages/WorkPlanPage.module.css';
import { DuplicatesBox, LeadFields } from './LeadForm';
import { defaultTask, emptyLeadForm, leadFormErrors, leadInputFrom, taskInputErrors, useDuplicates, type LeadFormState } from './leadFormState';
import { TaskFields } from './Tasks';
import styles from './crm.module.css';

/**
 * Alta de lead: titulares, servicio, canal (fixed once saved), owner and whether it's already
 * calificado. Duplicates (this CRM and the anterior) are checked live and block the save.
 */
export function LeadCreateModal({ meta, defaultServicio, onClose, onCreated }: { meta: CrmMeta; defaultServicio: string; onClose: () => void; onCreated: (id: number, folio: string) => void }) {
  const [f, setF] = useState<LeadFormState>(() => emptyLeadForm(defaultServicio));
  const set = (patch: Partial<LeadFormState>) => setF((s) => ({ ...s, ...patch }));
  const [tipoCanal, setTipoCanal] = useState('');
  const [canal, setCanal] = useState('');
  // Vendedor: always themselves. Gerente: themselves by default. Callcenter without a vendedor id: the queue.
  const [owner, setOwner] = useState(meta.self_vendedor_id ?? (meta.can_bandeja ? 'bandeja' : ''));
  const [calificado, setCalificado] = useState(false);
  const [crit, setCrit] = useState<[boolean, boolean]>([false, false]);
  const [firstOn, setFirstOn] = useState(true);
  const [first, setFirst] = useState<TaskInput>(() => defaultTask());
  const [error, setError] = useState<string | null>(null);
  const dups = useDuplicates(f);
  const save = useCrmMutation((token: string | null) => createLead(token, { ...leadInputFrom(f), tipo_canal_id: Number(tipoCanal), canal_id: Number(canal), owner, calificado, criterios: crit, primera_tarea: firstOn ? { ...first, nota: first.nota?.trim() || null } : undefined }));
  const criteria = calificationCriteria(f.servicio, meta.sin_embarazo);
  const canales = meta.canales.filter((c) => String(c.parent_id) === tipoCanal);
  const blocked = dups.matches.some((m) => m.activo);

  function submit() {
    const errs = leadFormErrors(f, meta);
    if (!tipoCanal) errs.push('tipo de canal');
    if (!canal) errs.push('canal');
    if (!owner && meta.scope !== 'self') errs.push('asesor asignado');
    if (calificado && !(crit[0] && crit[1])) errs.push(`para calificado: ${criteria.join(' + ')}`);
    const te = firstOn ? taskInputErrors(first) : null;
    if (te) errs.push(`primer contacto: ${te}`);
    if (errs.length) return setError(`Falta o está mal: ${errs.join(', ')}.`);
    if (blocked) return setError('Hay un folio abierto con estos datos (ver arriba).');
    setError(null);
    save.mutate(undefined, {
      onSuccess: (r) => onCreated(r.id, r.folio),
      onError: (e) => setError(e instanceof Error ? e.message : 'No se pudo grabar.'),
    });
  }

  const canalSlot = (
    <>
      <label className={pageStyles.field}>
        <span className={pageStyles.label}>
          Tipo de canal 🔒 <i className={styles.req}>*</i>
        </span>
        <select
          className={pageStyles.input}
          value={tipoCanal}
          onChange={(e) => {
            setTipoCanal(e.target.value);
            setCanal('');
          }}
        >
          <option value="">Selecciona...</option>
          {meta.tipos_canal.map((t) => (
            <option key={t.id} value={t.id}>
              {t.nombre}
            </option>
          ))}
        </select>
      </label>
      <label className={pageStyles.field}>
        <span className={pageStyles.label}>
          Canal 🔒 <i className={styles.req}>*</i>
        </span>
        <select className={pageStyles.input} value={canal} onChange={(e) => setCanal(e.target.value)} disabled={!tipoCanal}>
          <option value="">{tipoCanal ? 'Selecciona...' : 'Elige el tipo primero'}</option>
          {canales.map((c) => (
            <option key={c.id} value={c.id}>
              {c.nombre}
            </option>
          ))}
        </select>
        <span className={styles.muted}>🔒 El canal queda fijo al grabar.</span>
      </label>
    </>
  );

  return (
    <div className={pageStyles.backdrop} onMouseDown={(e) => e.target === e.currentTarget && !save.isPending && onClose()}>
      <div className={pageStyles.modal} role="dialog" aria-modal="true" aria-label="Alta de lead" style={{ width: 'min(860px, 100%)' }}>
        <div className={pageStyles.modalHead}>
          <h3 className={pageStyles.modalTitle}>Alta de lead</h3>
          <button type="button" className={pageStyles.close} onClick={onClose} aria-label="Cerrar">
            ×
          </button>
        </div>

        <LeadFields f={f} set={set} meta={meta} canalSlot={canalSlot} />

        <fieldset className={styles.fieldset}>
          <legend className={styles.legend}>Asignación y clasificación</legend>
          {meta.scope === 'self' ? (
            <p className={styles.muted}>Se asigna a ti.</p>
          ) : (
            <label className={pageStyles.field} style={{ maxWidth: 360, marginBottom: 10 }}>
              <span className={pageStyles.label}>
                Asesor asignado <i className={styles.req}>*</i>
              </span>
              <select className={pageStyles.input} value={owner} onChange={(e) => setOwner(e.target.value)}>
                <option value="">Selecciona...</option>
                {meta.can_bandeja ? <option value="bandeja">Bandeja Callcenter</option> : null}
                {meta.vendedores.map((v) => (
                  <option key={v.netsuite_id} value={v.netsuite_id}>
                    {v.nombre}
                    {v.netsuite_id === meta.self_vendedor_id ? ' (yo)' : ''}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className={styles.toggle}>
            <input type="checkbox" checked={calificado} onChange={(e) => setCalificado(e.target.checked)} />
            <span>
              <b>Es calificado</b>
              <br />
              <span className={styles.muted}>Márcalo solo si ya confirmaste las condiciones: entra directo a Contacto. Si no, se guarda como Lead por calificar.</span>
            </span>
          </label>
          {calificado ? (
            <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', marginTop: 8 }}>
              {criteria.map((c, i) => (
                <label key={c} className={styles.muted}>
                  <input type="checkbox" checked={crit[i]} onChange={(e) => setCrit((x) => (i === 0 ? [e.target.checked, x[1]] : [x[0], e.target.checked]))} /> {c}
                </label>
              ))}
            </div>
          ) : null}
        </fieldset>

        <fieldset className={styles.fieldset}>
          <legend className={styles.legend}>Primer contacto</legend>
          <label className={styles.muted}>
            <input type="checkbox" checked={firstOn} onChange={(e) => setFirstOn(e.target.checked)} /> Agendar tarea de primer contacto
          </label>
          {firstOn ? (
            <div style={{ marginTop: 8 }}>
              <TaskFields value={first} onChange={setFirst} />
            </div>
          ) : null}
          <p className={styles.muted}>Si el lead no tiene ninguna tarea a las 24 h de su alta, aparece en las alertas de quien lo tiene asignado (o de Callcenter si quedó en la bandeja).</p>
        </fieldset>

        <DuplicatesBox {...dups} />

        <div className={pageStyles.modalButtons}>
          {error ? <span className={pageStyles.error}>{error}</span> : null}
          <button type="button" className={pageStyles.secondaryButton} onClick={onClose} disabled={save.isPending}>
            Cancelar
          </button>
          <button type="button" className={pageStyles.primaryButton} onClick={submit} disabled={save.isPending || blocked}>
            {save.isPending ? 'Guardando...' : 'Guardar lead'}
          </button>
        </div>
      </div>
    </div>
  );
}
