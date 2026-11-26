import { searchCrmMedicos, type CrmMeta, type DuplicateMatch, type LeadPhone } from '../../api/crmApi';
import { CatalogInput } from '../workplan/CatalogInput';
import pageStyles from '../../pages/WorkPlanPage.module.css';
import type { LeadFormState } from './leadFormState';
import styles from './crm.module.css';

export function DuplicatesBox({ matches, legacyOk, checking }: { matches: DuplicateMatch[]; legacyOk: boolean; checking: boolean }) {
  const blocking = matches.filter((m) => m.activo);
  const closed = matches.filter((m) => !m.activo);
  const line = (m: DuplicateMatch) => (
    <li key={`${m.source}-${m.ref}`}>
      <b>{m.source === 'anterior' ? 'CRM anterior' : 'CRM'} · {m.ref}</b> · {m.nombre}
      {m.vendedor ? ` · ${m.vendedor}` : ''} · {m.etapa} <span className={styles.muted}>(por {m.por})</span>
    </li>
  );
  return (
    <>
      {blocking.length ? (
        <div className={`${styles.dups} ${styles.dupsBlock}`}>
          <b>Duplicado: ya existe un folio abierto. No se puede grabar.</b>
          <ul>{blocking.map(line)}</ul>
        </div>
      ) : null}
      {closed.length ? (
        <div className={`${styles.dups} ${styles.dupsWarn}`}>
          Coincide con folios cerrados (venta o cancelados) - se puede grabar; revisa si conviene reactivar el anterior:
          <ul>{closed.map(line)}</ul>
        </div>
      ) : null}
      {!legacyOk ? <div className={`${styles.dups} ${styles.dupsWarn}`}>No se pudo revisar el CRM anterior; se graba sin esa verificación.</div> : null}
      {checking ? <div className={styles.muted}>Revisando duplicados...</div> : null}
    </>
  );
}

function PhonesEditor({ f, set, titular, tipos }: { f: LeadFormState; set: (p: Partial<LeadFormState>) => void; titular: 't1' | 't2'; tipos: string[] }) {
  const rows = f.phones.map((p, i) => ({ p, i })).filter(({ p }) => p.titular === titular);
  const update = (i: number, patch: Partial<LeadPhone>) => set({ phones: f.phones.map((p, j) => (j === i ? { ...p, ...patch } : patch.principal ? (p.titular === titular ? { ...p, principal: false } : p) : p)) });
  return (
    <div className={styles.wide}>
      <span className={pageStyles.label}>
        Teléfonos (10 dígitos) <i className={styles.req}>*</i>
      </span>
      {rows.map(({ p, i }) => (
        <div className={styles.phoneRow} key={i}>
          <select className={pageStyles.input} value={p.tipo} onChange={(e) => update(i, { tipo: e.target.value })} aria-label="Tipo de teléfono">
            {tipos.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
          <input
            className={pageStyles.input}
            inputMode="numeric"
            maxLength={10}
            value={p.telefono}
            placeholder="10 dígitos"
            onChange={(e) => update(i, { telefono: e.target.value.replace(/\D/g, '').slice(0, 10) })}
            aria-label="Teléfono"
          />
          <label className={styles.muted} title="Teléfono principal">
            <input type="radio" checked={p.principal} onChange={() => update(i, { principal: true })} /> principal
          </label>
          {rows.length > 1 ? (
            <button type="button" className={pageStyles.secondaryButton} onClick={() => set({ phones: f.phones.filter((_, j) => j !== i) })} aria-label="Quitar teléfono">
              ×
            </button>
          ) : null}
        </div>
      ))}
      <button
        type="button"
        className={pageStyles.secondaryButton}
        style={{ marginTop: 6 }}
        onClick={() => set({ phones: [...f.phones, { titular, tipo: 'Celular', telefono: '', principal: rows.length === 0 }] })}
      >
        + Agregar teléfono
      </button>
    </div>
  );
}

function TitularFields({ f, set, k, tipos }: { f: LeadFormState; set: (p: Partial<LeadFormState>) => void; k: 't1' | 't2'; tipos: string[] }) {
  const t = f[k];
  const put = (patch: Partial<LeadFormState['t1']>) => set({ [k]: { ...t, ...patch } } as Partial<LeadFormState>);
  return (
    <div className={styles.grid}>
      <label className={pageStyles.field}>
        <span className={pageStyles.label}>
          Nombre completo <i className={styles.req}>*</i>
        </span>
        <input className={pageStyles.input} value={t.nombre} onChange={(e) => put({ nombre: e.target.value })} />
      </label>
      <label className={pageStyles.field}>
        <span className={pageStyles.label}>Correo</span>
        <input className={pageStyles.input} type="email" value={t.correo} onChange={(e) => put({ correo: e.target.value })} />
      </label>
      <label className={pageStyles.field}>
        <span className={pageStyles.label}>Ciudad {k === 't1' ? <i className={styles.req}>*</i> : null}</span>
        <input className={pageStyles.input} value={t.ciudad} onChange={(e) => put({ ciudad: e.target.value })} placeholder="Ej. León, Gto." />
      </label>
      <PhonesEditor f={f} set={set} titular={k} tipos={tipos} />
    </div>
  );
}

/** Titulares, FPP / servicio and origen details - the part of a lead that can be edited later.
 * `canal` (alta only) is rendered by the caller between servicio and the médico fields. */
export function LeadFields({ f, set, meta, canalSlot }: { f: LeadFormState; set: (p: Partial<LeadFormState>) => void; meta: CrmMeta; canalSlot?: React.ReactNode }) {
  const sinEmbarazo = meta.sin_embarazo.includes(f.servicio);
  return (
    <>
      <fieldset className={styles.fieldset}>
        <legend className={styles.legend}>Titular 1</legend>
        <TitularFields f={f} set={set} k="t1" tipos={meta.tipos_telefono} />
      </fieldset>

      <fieldset className={styles.fieldset}>
        <legend className={styles.legend}>Titular 2</legend>
        <label className={styles.muted}>
          <input type="checkbox" checked={f.t2On} onChange={(e) => set({ t2On: e.target.checked, phones: e.target.checked && !f.phones.some((p) => p.titular === 't2') ? [...f.phones, { titular: 't2', tipo: 'Celular', telefono: '', principal: true }] : f.phones })} />{' '}
          Capturar titular 2 (opcional - si lo capturas, nombre y teléfono son obligatorios)
        </label>
        {f.t2On ? (
          <div style={{ marginTop: 8 }}>
            <TitularFields f={f} set={set} k="t2" tipos={meta.tipos_telefono} />
          </div>
        ) : null}
      </fieldset>

      <fieldset className={styles.fieldset}>
        <legend className={styles.legend}>Servicio y origen</legend>
        <div className={styles.grid}>
          <label className={pageStyles.field}>
            <span className={pageStyles.label}>
              Servicio de interés <i className={styles.req}>*</i>
            </span>
            <select className={pageStyles.input} value={f.servicio} onChange={(e) => set({ servicio: e.target.value })}>
              <option value="">Selecciona...</option>
              {meta.servicios.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </label>
          {sinEmbarazo ? (
            <label className={pageStyles.field}>
              <span className={pageStyles.label}>Fecha de registro</span>
              <input className={pageStyles.input} value="La fecha de alta (automática)" disabled />
              <span className={styles.muted}>FCells / Renew: no aplica FPP</span>
            </label>
          ) : (
            <label className={pageStyles.field}>
              <span className={pageStyles.label}>
                Fecha probable de parto (FPP) <i className={styles.req}>*</i>
              </span>
              <input className={pageStyles.input} type="date" value={f.fpp} onChange={(e) => set({ fpp: e.target.value })} />
            </label>
          )}
          {canalSlot}
          <div className={pageStyles.field}>
            <span className={pageStyles.label}>Médico</span>
            <CatalogInput catalog="medicos" value={f.medico} onChange={(medico) => set({ medico })} placeholder="Busca en NetSuite o escribe" extraOptions={[]} search={searchCrmMedicos} />
          </div>
          <label className={pageStyles.field}>
            <span className={pageStyles.label}>Asistente</span>
            <input className={pageStyles.input} value={f.asistente} onChange={(e) => set({ asistente: e.target.value })} />
          </label>
          <label className={pageStyles.field}>
            <span className={pageStyles.label}>Referido por (cliente)</span>
            <input className={pageStyles.input} value={f.referido} onChange={(e) => set({ referido: e.target.value })} placeholder="Contrato o nombre del cliente" />
          </label>
          <label className={`${pageStyles.field} ${styles.wide}`}>
            <span className={pageStyles.label}>Notas</span>
            <textarea className={`${pageStyles.input} ${pageStyles.textarea}`} value={f.notas} onChange={(e) => set({ notas: e.target.value })} />
          </label>
        </div>
      </fieldset>
    </>
  );
}
