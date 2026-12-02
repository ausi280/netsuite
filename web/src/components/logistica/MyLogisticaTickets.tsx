import { useState } from 'react';
import { useMyLogisticaTickets } from '../../hooks/useLogisticaTicket';
import type { MyLogisticaTicket } from '../../api/types';
import styles from './MyLogisticaTickets.module.css';

/**
 * "Mis solicitudes" - the Logística tickets the signed-in user filed, with their Zammad status and
 * what Logística captured on them (paquetería, guía, costo de guía, responsable...). Comes from the
 * zammad_tickets sync, so a just-filed ticket appears within ~15 minutes.
 */

type Filtro = 'abiertas' | 'todas';

const ESTADO_CLASS: Record<MyLogisticaTicket['estado_resumen'], string> = {
  nuevo: styles.stNuevo,
  enProceso: styles.stProceso,
  resuelto: styles.stResuelto,
  cerrado: styles.stCerrado,
};

const fmtDate = (iso: string | null, withTime = false) =>
  iso
    ? new Intl.DateTimeFormat('es-MX', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        ...(withTime ? { hour: '2-digit', minute: '2-digit' } : {}),
        timeZone: 'America/Mexico_City',
      }).format(new Date(iso))
    : null;

const money = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' });
const isOpen = (t: MyLogisticaTicket) => t.estado_resumen === 'nuevo' || t.estado_resumen === 'enProceso';

function Detail({ label, value }: { label: string; value: string | null }) {
  if (!value) return null;
  return (
    <span className={styles.detail}>
      <span className={styles.detailLabel}>{label}</span> {value}
    </span>
  );
}

export function MyLogisticaTickets() {
  const { data, isLoading, isError, error, refetch, isFetching } = useMyLogisticaTickets();
  const [filtro, setFiltro] = useState<Filtro>('abiertas');

  const tickets = data?.tickets ?? [];
  const abiertas = tickets.filter(isOpen).length;
  const shown = filtro === 'abiertas' ? tickets.filter(isOpen) : tickets;

  return (
    <section className={styles.card}>
      <div className={styles.head}>
        <h2 className={styles.title}>Mis solicitudes</h2>
        <div className={styles.toggle} role="tablist">
          <button type="button" className={filtro === 'abiertas' ? styles.on : ''} onClick={() => setFiltro('abiertas')}>
            Abiertas ({abiertas})
          </button>
          <button type="button" className={filtro === 'todas' ? styles.on : ''} onClick={() => setFiltro('todas')}>
            Todas ({tickets.length})
          </button>
        </div>
        <button type="button" className={styles.refresh} onClick={() => refetch()} disabled={isFetching}>
          {isFetching ? 'Actualizando…' : 'Actualizar'}
        </button>
      </div>
      {data?.syncedAt ? <p className={styles.sync}>Información de Zammad al {fmtDate(data.syncedAt, true)} (se actualiza cada 15 minutos).</p> : null}

      {isLoading ? <p className={styles.empty}>Cargando tus solicitudes…</p> : null}
      {isError ? <p className={styles.error}>{error instanceof Error ? error.message : 'No se pudieron cargar tus solicitudes.'}</p> : null}
      {data && shown.length === 0 ? (
        <p className={styles.empty}>{filtro === 'abiertas' && tickets.length > 0 ? 'No tienes solicitudes abiertas.' : 'Aún no tienes solicitudes de Logística.'}</p>
      ) : null}

      {shown.length > 0 ? (
        <div className={styles.scroll}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th>Ticket</th>
                <th>Solicitud</th>
                <th>Estatus</th>
                <th>Paquetería</th>
                <th>Guía</th>
                <th>Responsable</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((t) => (
                <tr key={t.id}>
                  <td className={styles.nowrap}>
                    <strong>#{t.number}</strong>
                    <div className={styles.muted}>{fmtDate(t.creado)}</div>
                  </td>
                  <td>
                    <div>
                      {t.tipo ?? '—'}
                      {t.urgente ? <span className={styles.urgent}>Urgente</span> : null}
                    </div>
                    <div className={styles.muted}>{t.marca}</div>
                    <div className={styles.details}>
                      <Detail label="Folio" value={t.folio} />
                      <Detail label="Zona" value={t.zona} />
                      <Detail label="Parto" value={t.fecha_posible_parto} />
                      <Detail label="Prioridad" value={t.prioridad} />
                    </div>
                  </td>
                  <td className={styles.nowrap}>
                    <span className={`${styles.badge} ${ESTADO_CLASS[t.estado_resumen]}`}>{t.estado ?? '—'}</span>
                    <div className={styles.muted}>
                      {t.cerrado && !isOpen(t) ? `Cerrado ${fmtDate(t.cerrado)}` : t.actualizado ? `Act. ${fmtDate(t.actualizado, true)}` : null}
                    </div>
                  </td>
                  <td>
                    {t.paqueteria ?? '—'}
                    {t.costo_guia !== null ? <div className={styles.muted}>Costo {money.format(t.costo_guia)}</div> : null}
                  </td>
                  <td className={styles.guia}>{t.guia ?? '—'}</td>
                  <td className={styles.muted}>{t.responsable ?? 'Sin asignar'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </section>
  );
}
