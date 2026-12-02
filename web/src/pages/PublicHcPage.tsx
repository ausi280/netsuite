import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { fetchPublicHc, submitPublicHc, type PublicHc } from '../api/crmApi';
import { HcFormView } from '../components/crm/HcFormView';
import styles from '../components/crm/hc.module.css';

/**
 * The client's historia clínica, from the one-time link the asesor sent them - no sign-in, no
 * app chrome. Shows only their name and the form; submitting spends the link.
 */
export function PublicHcPage() {
  const token = useParams().token ?? '';
  const [data, setData] = useState<PublicHc | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetchPublicHc(token)
      .then((d) => !cancelled && setData(d))
      .catch((e) => !cancelled && setError(e instanceof Error ? e.message : 'No se pudo abrir el link.'));
    return () => {
      cancelled = true;
    };
  }, [token]);

  useEffect(() => {
    document.title = 'Historia clínica · CryoHoldco';
  }, []);

  return (
    <div className={styles.publicWrap}>
      <div className={styles.publicBar}>
        <b>CryoHoldco · Biotech</b>
        <span>Historia clínica confidencial</span>
      </div>
      <div className={styles.publicBody}>
        <div className={styles.publicCard}>
          {done ? (
            <div className={styles.done}>
              <div style={{ fontSize: 40 }}>✓</div>
              <b>¡Gracias! Tu historia clínica quedó registrada.</b>
              <p>Tu asesor ya puede verla. Puedes cerrar esta página.</p>
            </div>
          ) : error ? (
            <div className={styles.done}>
              <b>{error}</b>
            </div>
          ) : !data ? (
            <p>Cargando...</p>
          ) : (
            <>
              <h1>Historia clínica · {data.nombre}</h1>
              <p className={styles.muted}>
                {data.titular === 't1' ? 'Titular 1 (madre)' : 'Titular 2 (padre)'} · La información es confidencial y solo la ve el área médica de CryoHoldco.
                {data.firma_requerida ? ' Al final firma con tu dedo o el mouse.' : ''}
              </p>
              <HcFormView
                form={data.form}
                initial={{
                  nombre: data.nombre,
                  fecha_nacimiento: data.previo?.fecha_nacimiento ?? null,
                  grupo_sanguineo: data.previo?.grupo_sanguineo ?? null,
                  respuestas: data.previo?.respuestas ?? {},
                  notas: data.previo?.notas ?? null,
                }}
                signature={data.firma_requerida ? 'required' : 'none'}
                submitLabel={data.firma_requerida ? 'Firmar y enviar' : 'Enviar historia clínica'}
                onSubmit={async (input) => {
                  await submitPublicHc(token, input);
                  setDone(true);
                  window.scrollTo({ top: 0 });
                }}
              />
            </>
          )}
        </div>
      </div>
    </div>
  );
}
