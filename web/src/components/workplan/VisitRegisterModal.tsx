import { useEffect, useMemo, useRef, useState } from 'react';
import { WORK_PLAN_VISIT_KINDS, WORK_PLAN_VISIT_TYPE, type WorkPlan, type WorkPlanActivity } from '../../api/types';
import { useRegisterWorkPlanVisit } from '../../hooks/useWorkPlan';
import { SignaturePad, type SignaturePadHandle } from '../common/SignaturePad';
import pageStyles from '../../pages/WorkPlanPage.module.css';
import { CatalogInput, type CatalogPick } from './CatalogInput';
import styles from './workplan.module.css';

type GeoState = { status: 'locating' } | { status: 'ok'; lat: number; lng: number; precision: number } | { status: 'error'; message: string };

const norm = (s: string | null | undefined) =>
  (s ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim();

function fd(fecha: string): string {
  const [y, m, d] = fecha.split('-');
  return `${d}/${m}/${y}`;
}

function locate(setGeo: (g: GeoState) => void) {
  if (!('geolocation' in navigator)) {
    setGeo({ status: 'error', message: 'Este dispositivo no comparte ubicación.' });
    return;
  }
  setGeo({ status: 'locating' });
  navigator.geolocation.getCurrentPosition(
    (pos) => setGeo({ status: 'ok', lat: Number(pos.coords.latitude.toFixed(6)), lng: Number(pos.coords.longitude.toFixed(6)), precision: Math.round(pos.coords.accuracy) }),
    (err) =>
      setGeo({
        status: 'error',
        message: err.code === err.PERMISSION_DENIED ? 'No diste permiso de ubicación al navegador.' : 'No se pudo obtener tu ubicación.',
      }),
    { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 },
  );
}

/**
 * Registro de visita médica: médico, tipo, nota, the doctor's signature and the vendedor's live
 * location. Date and time are set by the server (now, Mexico City). A planned visit is marked
 * realizada; an unplanned one is added to the plan as "fuera de plan".
 */
export function VisitRegisterModal({ plan, activity, today, onClose }: { plan: WorkPlan; activity: WorkPlanActivity | null; today: string; onClose: () => void }) {
  const [medico, setMedico] = useState<CatalogPick>({ netsuite_id: activity?.medico_netsuite_id ?? null, nombre: activity?.medico_nombre ?? '' });
  const [hospital, setHospital] = useState<CatalogPick>({ netsuite_id: activity?.hospital_netsuite_id ?? null, nombre: activity?.hospital_nombre ?? '' });
  const [tipo, setTipo] = useState('');
  const [nota, setNota] = useState('');
  const [hasInk, setHasInk] = useState(false);
  const [geo, setGeo] = useState<GeoState>({ status: 'locating' });
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ fueraPlan: boolean; hora: string } | null>(null);
  const sigRef = useRef<SignaturePadHandle>(null);
  const register = useRegisterWorkPlanVisit();

  useEffect(() => locate(setGeo), []);

  // Without a picked activity, tell the vendedor whether this médico is in their plan.
  const planned = useMemo(() => {
    if (activity) return activity;
    const name = norm(medico.nombre);
    if (!name && !medico.netsuite_id) return null;
    const candidates = plan.activities.filter(
      (a) =>
        a.tipo === WORK_PLAN_VISIT_TYPE &&
        a.estado === 'planeada' &&
        ((medico.netsuite_id && a.medico_netsuite_id === medico.netsuite_id) || (name && norm(a.medico_nombre) === name)),
    );
    const dist = (f: string) => Math.abs(Date.parse(f) - Date.parse(today));
    return candidates.sort((a, b) => dist(a.fecha) - dist(b.fecha))[0] ?? null;
  }, [activity, medico, plan.activities, today]);

  const usedMedicos = useMemo(() => {
    const seen = new Map<string, CatalogPick>();
    plan.activities.forEach((a) => a.medico_nombre && !seen.has(norm(a.medico_nombre)) && seen.set(norm(a.medico_nombre), { netsuite_id: a.medico_netsuite_id, nombre: a.medico_nombre }));
    return [...seen.values()];
  }, [plan.activities]);

  function submit() {
    const missing = [];
    if (!medico.nombre.trim() && !hospital.nombre.trim()) missing.push('médico');
    if (!tipo) missing.push('tipo de visita');
    if (!nota.trim()) missing.push('nota');
    if (!hasInk) missing.push('firma');
    if (missing.length) return setError(`Falta: ${missing.join(', ')}.`);
    if (geo.status === 'locating') return setError('Espera a que se tome tu ubicación.');
    // Location is mandatory: the visit is proof the vendedor was there.
    if (geo.status !== 'ok') return setError('Activa la ubicación para registrar la visita y toca "Reintentar".');

    const firma = sigRef.current?.toDataUrl();
    if (!firma) return setError('Falta la firma del médico.');
    setError(null);
    register.mutate(
      {
        activity_id: activity?.id ?? null,
        medico_netsuite_id: medico.netsuite_id,
        medico_nombre: medico.nombre.trim() || null,
        hospital_netsuite_id: hospital.netsuite_id,
        hospital_nombre: hospital.nombre.trim() || null,
        tipo_visita: tipo,
        nota: nota.trim(),
        firma,
        lat: geo.lat,
        lng: geo.lng,
        precision_m: geo.precision,
      },
      {
        onSuccess: (r) => setDone({ fueraPlan: r.fueraPlan, hora: r.hora }),
        onError: (e) => setError(e instanceof Error ? e.message : 'No se pudo guardar la visita.'),
      },
    );
  }

  return (
    <div className={pageStyles.backdrop} onMouseDown={(e) => e.target === e.currentTarget && !register.isPending && onClose()}>
      <div className={pageStyles.modal} role="dialog" aria-modal="true" aria-label="Registrar visita médica">
        <div className={pageStyles.modalHead}>
          <h3 className={pageStyles.modalTitle}>{done ? '✓ Visita registrada' : 'Registrar visita médica'}</h3>
          <button type="button" className={pageStyles.close} onClick={onClose} aria-label="Cerrar" disabled={register.isPending}>
            ×
          </button>
        </div>

        {done ? (
          <>
            <div className={styles.done}>
              <div className={styles.doneIcon}>🩺</div>
              <b>{medico.nombre || hospital.nombre}</b>
              <div className={styles.muted}>
                {fd(today)} · {done.hora} · {tipo}
              </div>
            </div>
            <div className={styles.geo}>
              📅 Plan de trabajo: {done.fueraPlan ? <>agregada como <b>visita fuera de plan</b> y marcada realizada</> : <b>marcada como realizada</b>}
            </div>
            <div className={styles.geo}>📍 Ubicación enviada{geo.status === 'ok' ? ` (±${geo.precision} m)` : ''}</div>
            <div className={pageStyles.modalButtons}>
              <button type="button" className={pageStyles.primaryButton} onClick={onClose}>
                Listo
              </button>
            </div>
          </>
        ) : (
          <>
            <div className={pageStyles.form}>
              <div className={`${pageStyles.field} ${pageStyles.full}`}>
                <span className={pageStyles.label}>Médico *</span>
                <CatalogInput catalog="medicos" value={medico} onChange={setMedico} placeholder="Busca en NetSuite o escribe" extraOptions={usedMedicos} />
                {medico.nombre.trim() ? (
                  planned ? (
                    <span className={styles.ok}>✓ Está en tu plan ({fd(planned.fecha)}): se marcará como realizada.</span>
                  ) : (
                    <span className={styles.muted}>No está en tu plan: se agregará como visita fuera de plan.</span>
                  )
                ) : null}
              </div>
              <div className={`${pageStyles.field} ${pageStyles.span3}`}>
                <span className={pageStyles.label}>Hospital / clínica</span>
                <CatalogInput catalog="hospitales" value={hospital} onChange={setHospital} placeholder="Opcional" extraOptions={[]} />
              </div>
              <label className={`${pageStyles.field} ${pageStyles.span3}`}>
                <span className={pageStyles.label}>Tipo de visita *</span>
                <select className={pageStyles.input} value={tipo} onChange={(e) => setTipo(e.target.value)}>
                  <option value="">Selecciona...</option>
                  {WORK_PLAN_VISIT_KINDS.map((k) => (
                    <option key={k}>{k}</option>
                  ))}
                </select>
              </label>
              <label className={`${pageStyles.field} ${pageStyles.full}`}>
                <span className={pageStyles.label}>Nota *</span>
                <textarea
                  className={`${pageStyles.input} ${pageStyles.textarea}`}
                  value={nota}
                  onChange={(e) => setNota(e.target.value)}
                  placeholder="Qué se habló, acuerdos, material entregado..."
                />
              </label>
              <div className={`${pageStyles.field} ${pageStyles.full}`}>
                <span className={pageStyles.label}>Firma del médico *</span>
                <SignaturePad ref={sigRef} onChange={setHasInk} />
                <div>
                  <button type="button" className={pageStyles.secondaryButton} onClick={() => sigRef.current?.clear()}>
                    Limpiar firma
                  </button>
                </div>
              </div>
            </div>
            <div className={`${styles.geo} ${geo.status === 'error' ? styles.geoWarn : ''}`}>
              {geo.status === 'locating' ? '📍 Tomando tu ubicación...' : null}
              {geo.status === 'ok' ? `📍 Ubicación lista (±${geo.precision} m). Fecha y hora: hoy, al guardar.` : null}
              {geo.status === 'error' ? (
                <>
                  📍 {geo.message} La ubicación es obligatoria para registrar la visita: actívala en el navegador o el teléfono.{' '}
                  <button type="button" className={pageStyles.secondaryButton} onClick={() => locate(setGeo)}>
                    Reintentar
                  </button>
                </>
              ) : null}
            </div>
            <div className={pageStyles.modalButtons}>
              {error ? <span className={pageStyles.error}>{error}</span> : null}
              <button type="button" className={pageStyles.secondaryButton} onClick={onClose} disabled={register.isPending}>
                Cancelar
              </button>
              <button type="button" className={pageStyles.primaryButton} onClick={submit} disabled={register.isPending || geo.status !== 'ok'}>
                {register.isPending ? 'Guardando...' : 'Guardar visita'}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
