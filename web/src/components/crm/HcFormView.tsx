import { useRef, useState } from 'react';
import type { HcAnswer, HcForm, HcInput } from '../../api/crmApi';
import { SignaturePad, type SignaturePadHandle } from '../common/SignaturePad';
import pageStyles from '../../pages/WorkPlanPage.module.css';
import styles from './hc.module.css';

export interface HcInitial {
  nombre: string;
  fecha_nacimiento: string | null;
  grupo_sanguineo: string | null;
  respuestas: Record<string, HcAnswer>;
  notas: string | null;
}

/**
 * The DO-CA-012-RE03 form: every question is "No" until switched to "Sí", and a "Sí" asks for its
 * explanation. `signature`: 'none' (not a client yet), 'optional' (asesor, in person) or 'required'
 * (the client's link once they're a client).
 */
export function HcFormView({
  form,
  initial,
  signature,
  alreadySigned = false,
  submitLabel,
  onSubmit,
  onCancel,
}: {
  form: HcForm;
  initial: HcInitial;
  signature: 'none' | 'optional' | 'required';
  alreadySigned?: boolean;
  submitLabel: string;
  onSubmit: (input: HcInput) => Promise<void>;
  onCancel?: () => void;
}) {
  const [nombre, setNombre] = useState(initial.nombre);
  const [fnac, setFnac] = useState(initial.fecha_nacimiento ?? '');
  const [grupo, setGrupo] = useState(initial.grupo_sanguineo ?? '');
  const [notas, setNotas] = useState(initial.notas ?? '');
  const [answers, setAnswers] = useState<Record<string, HcAnswer>>(() => ({ ...initial.respuestas }));
  const [sign, setSign] = useState(signature === 'required');
  const [hasInk, setHasInk] = useState(false);
  const [missing, setMissing] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const sigRef = useRef<SignaturePadHandle>(null);
  const afirmativas = Object.values(answers).filter((a) => a.r === 'Sí').length;

  const setAnswer = (id: string, a: HcAnswer) => setAnswers((x) => ({ ...x, [id]: a }));

  async function submit() {
    const problems: string[] = [];
    const miss = new Set<string>();
    if (nombre.trim().split(/\s+/).length < 2) problems.push('nombre completo');
    for (const s of form.secciones) for (const q of s.preguntas) if (answers[q.id]?.r === 'Sí' && !answers[q.id]?.d?.trim()) miss.add(q.id);
    if (miss.size) problems.push(`explicar ${miss.size} respuesta(s) en Sí`);
    const willSign = signature === 'required' || (signature === 'optional' && sign);
    if (willSign && !fnac) problems.push('fecha de nacimiento');
    if (willSign && !hasInk) problems.push('firma');
    setMissing(miss);
    if (problems.length) {
      setError(`Falta: ${problems.join(', ')}.`);
      if (miss.size) document.getElementById(`hq-${[...miss][0]}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      return;
    }
    const respuestas: Record<string, HcAnswer> = {};
    for (const s of form.secciones) for (const q of s.preguntas) respuestas[q.id] = answers[q.id]?.r === 'Sí' ? { r: 'Sí', d: answers[q.id]?.d?.trim() } : { r: 'No' };
    setError(null);
    setBusy(true);
    try {
      await onSubmit({
        nombre: nombre.trim(),
        fecha_nacimiento: fnac || null,
        grupo_sanguineo: grupo || null,
        respuestas,
        notas: notas.trim() || null,
        firma: willSign ? sigRef.current?.toDataUrl() ?? null : null,
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo guardar.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <details className={styles.notes}>
        <summary>Notas importantes del formato ({form.version})</summary>
        {form.notas.map((n) => (
          <p key={n}>{n}</p>
        ))}
      </details>

      <div className={styles.head}>
        <label className={pageStyles.field}>
          <span className={pageStyles.label}>Nombre del titular *</span>
          <input className={pageStyles.input} value={nombre} onChange={(e) => setNombre(e.target.value)} />
        </label>
        <label className={pageStyles.field}>
          <span className={pageStyles.label}>Fecha de nacimiento {signature === 'none' ? <span className={styles.muted}>(obligatoria al firmar)</span> : '*'}</span>
          <input className={pageStyles.input} type="date" value={fnac} onChange={(e) => setFnac(e.target.value)} />
        </label>
        <label className={pageStyles.field}>
          <span className={pageStyles.label}>Grupo sanguíneo</span>
          <select className={pageStyles.input} value={grupo} onChange={(e) => setGrupo(e.target.value)}>
            <option value="">No sabe</option>
            {form.grupos_sanguineos.map((g) => (
              <option key={g}>{g}</option>
            ))}
          </select>
        </label>
      </div>

      <p className={styles.hint}>
        Todo está en <b>No</b>. Marca <b>Sí</b> solo donde aplique y explica al lado: fecha, tratamiento o medicamento y estado de salud actual. {afirmativas ? <b>{afirmativas} respuesta(s) en Sí.</b> : null}
      </p>

      {form.secciones.map((s) => (
        <div key={s.id} className={styles.section}>
          <div className={styles.sectionTitle}>{s.titulo}</div>
          {s.intro ? <div className={styles.muted}>{s.intro}</div> : null}
          {s.preguntas.map((q) => {
            const a = answers[q.id] ?? { r: 'No' as const };
            const yes = a.r === 'Sí';
            return (
              <div key={q.id} id={`hq-${q.id}`} className={`${styles.q} ${yes ? styles.qYes : ''} ${missing.has(q.id) ? styles.qMissing : ''}`}>
                <label className={styles.switch}>
                  <input type="checkbox" checked={yes} onChange={(e) => setAnswer(q.id, e.target.checked ? { r: 'Sí', d: a.d ?? '' } : { r: 'No' })} aria-label={`${q.texto}: ${yes ? 'Sí' : 'No'}`} />
                  <span className={styles.track} />
                  <em>{yes ? 'Sí' : 'No'}</em>
                </label>
                <span className={styles.qText}>{q.texto}</span>
                {yes ? (
                  <input
                    className={`${pageStyles.input} ${styles.qDetail}`}
                    value={a.d ?? ''}
                    placeholder={s.detalle ?? form.detalle_default}
                    onChange={(e) => setAnswer(q.id, { r: 'Sí', d: e.target.value })}
                    autoFocus={!a.d}
                  />
                ) : null}
              </div>
            );
          })}
        </div>
      ))}

      <label className={pageStyles.field} style={{ marginTop: 12 }}>
        <span className={pageStyles.label}>Comentarios adicionales</span>
        <textarea className={`${pageStyles.input} ${pageStyles.textarea}`} value={notas} onChange={(e) => setNotas(e.target.value)} />
      </label>

      {signature === 'none' ? (
        <p className={styles.signNote}>La firma se habilita cuando el prospecto se convierta en cliente.</p>
      ) : (
        <div style={{ marginTop: 12 }}>
          {signature === 'optional' ? (
            <label className={styles.muted}>
              <input type="checkbox" checked={sign} onChange={(e) => setSign(e.target.checked)} /> Firmar ahora (el titular firma en presencia del asesor)
              {alreadySigned ? ' · ya está firmada: si cambias algo, la firma se retira' : ''}
            </label>
          ) : null}
          {sign || signature === 'required' ? (
            <div className={pageStyles.field} style={{ marginTop: 8 }}>
              <span className={pageStyles.label}>Firma del titular *</span>
              <SignaturePad ref={sigRef} onChange={setHasInk} />
              <div>
                <button type="button" className={pageStyles.secondaryButton} onClick={() => sigRef.current?.clear()}>
                  Limpiar firma
                </button>
              </div>
            </div>
          ) : null}
        </div>
      )}

      <div className={pageStyles.modalButtons}>
        {error ? <span className={pageStyles.error}>{error}</span> : null}
        {onCancel ? (
          <button type="button" className={pageStyles.secondaryButton} onClick={onCancel} disabled={busy}>
            Cancelar
          </button>
        ) : null}
        <button type="button" className={pageStyles.primaryButton} onClick={submit} disabled={busy}>
          {busy ? 'Guardando...' : submitLabel}
        </button>
      </div>
    </div>
  );
}
