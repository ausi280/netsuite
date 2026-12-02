import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { createHcLink, fetchHcForm, fetchHcSignature, fetchLeadHc, saveLeadHc, type LeadDetail, type Titular } from '../../api/crmApi';
import { useApiToken } from '../../auth/useApiToken';
import pageStyles from '../../pages/WorkPlanPage.module.css';
import { HcFormView } from './HcFormView';
import crm from './crm.module.css';
import styles from './hc.module.css';

const LABEL: Record<Titular, string> = { t1: 'Titular 1 · Madre', t2: 'Titular 2 · Padre' };

function HcModal({ lead, titular, onClose }: { lead: LeadDetail; titular: Titular; onClose: () => void }) {
  const { getAccessToken } = useApiToken();
  const queryClient = useQueryClient();
  const hc = useQuery({ queryKey: ['crm', 'hc', lead.id], queryFn: async () => fetchLeadHc(await getAccessToken(), lead.id) });
  const form = useQuery({ queryKey: ['crm-hc-form', titular], queryFn: async () => fetchHcForm(await getAccessToken(), titular), staleTime: Infinity });
  const prev = hc.data?.histories[titular];
  const [notice, setNotice] = useState<string | null>(null);
  return (
    <div className={pageStyles.backdrop} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={pageStyles.modal} role="dialog" aria-modal="true" aria-label="Historia clínica" style={{ width: 'min(920px, 100%)' }}>
        <div className={pageStyles.modalHead}>
          <h3 className={pageStyles.modalTitle}>
            Historia clínica · {LABEL[titular]}
          </h3>
          <button type="button" className={pageStyles.close} onClick={onClose} aria-label="Cerrar">
            ×
          </button>
        </div>
        {notice ? <p className={pageStyles.success}>{notice}</p> : null}
        {hc.data && form.data ? (
          <HcFormView
            form={form.data}
            initial={{
              nombre: prev?.nombre ?? (titular === 't1' ? lead.t1_nombre : lead.t2_nombre ?? ''),
              fecha_nacimiento: prev?.fecha_nacimiento ?? null,
              grupo_sanguineo: prev?.grupo_sanguineo ?? null,
              respuestas: prev?.respuestas ?? {},
              notas: prev?.notas ?? null,
            }}
            signature={hc.data.es_cliente ? 'optional' : 'none'}
            alreadySigned={prev?.firmada}
            submitLabel="Grabar historia clínica"
            onCancel={onClose}
            onSubmit={async (input) => {
              const r = await saveLeadHc(await getAccessToken(), lead.id, titular, input);
              await queryClient.invalidateQueries({ queryKey: ['crm'] });
              if (r.firmaRetirada) setNotice('Guardada. Cambió después de firmada: la firma se retiró y hay que firmar de nuevo.');
              else onClose();
            }}
          />
        ) : (
          <p className={crm.muted}>Cargando...</p>
        )}
      </div>
    </div>
  );
}

function Signature({ leadId, titular }: { leadId: number; titular: Titular }) {
  const { getAccessToken } = useApiToken();
  const [url, setUrl] = useState<string | null>(null);
  if (url) return <img src={url} alt="Firma del titular" className={styles.sig} />;
  return (
    <button type="button" className={pageStyles.secondaryButton} onClick={async () => setUrl(URL.createObjectURL(await fetchHcSignature(await getAccessToken(), leadId, titular)))}>
      Ver firma
    </button>
  );
}

/** Historia clínica of both titulares on the lead's 360 page. */
export function LeadHcCard({ lead, canWork }: { lead: LeadDetail; canWork: boolean }) {
  const { getAccessToken } = useApiToken();
  const queryClient = useQueryClient();
  const hc = useQuery({ queryKey: ['crm', 'hc', lead.id], queryFn: async () => fetchLeadHc(await getAccessToken(), lead.id) });
  const [open, setOpen] = useState<Titular | null>(null);
  const [links, setLinks] = useState<Partial<Record<Titular, string>>>({});
  const [error, setError] = useState<string | null>(null);

  async function makeLink(t: Titular) {
    setError(null);
    try {
      const r = await createHcLink(await getAccessToken(), lead.id, t);
      setLinks((x) => ({ ...x, [t]: `${window.location.origin}${r.path}` }));
      await queryClient.invalidateQueries({ queryKey: ['crm', 'hc', lead.id] });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo generar el link.');
    }
  }

  const phone = (t: Titular) => lead.phones.find((p) => p.titular === t && p.principal)?.telefono ?? lead.phones.find((p) => p.titular === t)?.telefono;
  const d = hc.data;
  return (
    <div className={crm.pcard}>
      <div className={crm.pch}>
        <span>Historia clínica</span>
        <span className={crm.muted} style={{ fontWeight: 400 }}>
          {d?.es_cliente ? 'Cliente: se puede firmar' : 'La firma se habilita al convertirse en cliente'}
        </span>
      </div>
      <div className={crm.pcb}>
        {error ? <p className={pageStyles.error}>{error}</p> : null}
        <div className={styles.cards}>
          {(['t1', 't2'] as const).map((t) => {
            const name = t === 't1' ? lead.t1_nombre : lead.t2_nombre;
            const h = d?.histories[t];
            const pending = d?.links[t];
            if (!name)
              return (
                <div key={t} className={styles.hcCard}>
                  <b>{LABEL[t]}</b>
                  <div className={crm.muted}>No registrado: agrégalo con "Editar prospecto".</div>
                </div>
              );
            return (
              <div key={t} className={styles.hcCard}>
                <div className={styles.row}>
                  <b>{LABEL[t]}</b>
                  <span style={{ flex: 1 }} />
                  {!h ? (
                    <span className={`${crm.pill} ${crm.st_baja}`}>Sin registrar</span>
                  ) : h.firmada ? (
                    <span className={`${crm.pill} ${crm.st_venta}`}>Firmada{h.afirmativas ? ` · ${h.afirmativas} afirmativa(s)` : ''}</span>
                  ) : (
                    <span className={`${crm.pill} ${h.afirmativas ? crm.st_cierre : crm.st_contacto}`}>{h.afirmativas ? `${h.afirmativas} afirmativa(s)` : 'Todo negativo'}</span>
                  )}
                </div>
                <div className={crm.muted}>
                  {name}
                  {h ? ` · ${h.modo === 'link' ? 'contestada por el cliente' : 'capturada por asesor'} · ${h.updated_at.slice(0, 10)}` : ''}
                  {h?.firmada_at ? ` · firmada ${h.firmada_at.slice(0, 10)}` : ''}
                </div>
                {pending && !links[t] ? <div className={crm.muted}>Link enviado, vigente hasta {pending.expires_at.slice(0, 10)}.</div> : null}
                <div className={styles.row} style={{ marginTop: 6 }}>
                  {canWork || h ? (
                    <button type="button" className={h ? pageStyles.secondaryButton : pageStyles.primaryButton} onClick={() => setOpen(t)}>
                      {h ? (canWork ? 'Ver / editar' : 'Ver') : 'Registrar historia'}
                    </button>
                  ) : null}
                  {canWork && !(h?.firmada) ? (
                    <button type="button" className={pageStyles.secondaryButton} onClick={() => makeLink(t)}>
                      {pending ? 'Nuevo link' : 'Enviar link al cliente'}
                    </button>
                  ) : null}
                  {h?.firmada ? <Signature leadId={lead.id} titular={t} /> : null}
                </div>
                {links[t] ? (
                  <>
                    <div className={styles.linkBox}>
                      <input className={pageStyles.input} readOnly value={links[t]} onFocus={(e) => e.target.select()} aria-label="Link para el cliente" />
                      <button type="button" className={pageStyles.secondaryButton} onClick={() => navigator.clipboard?.writeText(links[t] as string)}>
                        Copiar
                      </button>
                      {phone(t) ? (
                        <a
                          className={pageStyles.secondaryButton}
                          style={{ textDecoration: 'none' }}
                          target="_blank"
                          rel="noopener noreferrer"
                          href={`https://wa.me/52${phone(t)}?text=${encodeURIComponent(`Hola ${name.split(' ')[0]}, te comparto el link para llenar tu historia clínica de CryoHoldco (es confidencial y vence en 14 días): ${links[t]}`)}`}
                        >
                          WhatsApp
                        </a>
                      ) : null}
                    </div>
                    <div className={crm.muted}>Un solo uso y vence en 14 días. Si generas otro, este deja de funcionar.</div>
                  </>
                ) : null}
              </div>
            );
          })}
        </div>
      </div>
      {open ? <HcModal lead={lead} titular={open} onClose={() => setOpen(null)} /> : null}
    </div>
  );
}
