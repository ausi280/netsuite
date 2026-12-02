import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import type { DrillQuery, DrillRow } from '../../api/crmApi';
import { useDashboardLeads } from '../../hooks/useCrm';
import { downloadBlob } from '../../utils/downloadBlob';
import pageStyles from '../../pages/WorkPlanPage.module.css';
import crm from './crm.module.css';
import styles from './dashboard.module.css';

const PAGE = 300;
const ESTATUS: Record<string, string> = { sin_tarea: 'Sin tarea', vencida: 'Vencida', por_vencer: 'Por vencer', al_dia: 'Al día' };
const money = (x: number) => `$${Math.round(x).toLocaleString('es-MX')}`;
const norm = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();

function toCsv(rows: DrillRow[], ventas: boolean): Blob {
  const head = ventas
    ? ['CRM', 'Folio', 'Nombre', 'Asesor', 'Tipo de canal', 'Fecha de venta', 'Monto', 'Días a la venta']
    : ['CRM', 'Folio', 'Nombre', 'Asesor', 'Tipo de canal', 'Captura', 'FPP', 'Estatus de tareas', 'Próxima tarea', 'Tareas realizadas', 'Vendido'];
  const cell = (v: unknown) => {
    const s = v === null || v === undefined ? '' : String(v);
    return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = rows.map((r) =>
    (ventas
      ? [r.source, r.ref, r.nombre, r.vendedor, r.tipo_canal, r.fecha, r.monto, r.dias]
      : [r.source, r.ref, r.nombre, r.vendedor, r.tipo_canal, r.captura, r.fpp, r.estatus ? ESTATUS[r.estatus] : '', r.proxima, r.hechas, r.convertido ? 'Sí' : 'No']
    )
      .map(cell)
      .join(','),
  );
  return new Blob([`﻿${[head.join(','), ...lines].join('\n')}`], { type: 'text/csv;charset=utf-8' });
}

/** The list of leads (or sales) behind a dashboard number. */
export function DashboardDrill({ kind, from, to, query, title, onClose }: { kind: 'crm' | 'comercial'; from: string; to: string; query: DrillQuery; title: string; onClose: () => void }) {
  const { data, isLoading, isError, error, refetch } = useDashboardLeads(kind, from, to, query);
  const [search, setSearch] = useState('');
  const [crmFilter, setCrmFilter] = useState<'' | 'anterior' | 'nuevo'>('');
  const [shown, setShown] = useState(PAGE);
  const ventas = query.metric === 'ventas';

  const rows = useMemo(() => {
    const q = norm(search.trim());
    return (data?.rows ?? []).filter((r) => (!crmFilter || r.source === crmFilter) && (!q || norm(`${r.ref} ${r.nombre} ${r.vendedor} ${r.tipo_canal}`).includes(q)));
  }, [data, search, crmFilter]);

  return (
    <div className={pageStyles.backdrop} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={pageStyles.modal} role="dialog" aria-modal="true" aria-label={title} style={{ width: 'min(1100px, 100%)' }}>
        <div className={pageStyles.modalHead}>
          <h3 className={pageStyles.modalTitle}>
            {title}
            {data ? <span className={styles.drillCount}> · {rows.length.toLocaleString('es-MX')}</span> : null}
          </h3>
          <button type="button" className={pageStyles.close} onClick={onClose} aria-label="Cerrar">
            ×
          </button>
        </div>
        <div className={styles.periodBar} style={{ marginBottom: 10 }}>
          <input className={pageStyles.input} style={{ flex: '1 1 240px' }} placeholder="Buscar folio, nombre, asesor o canal" value={search} onChange={(e) => { setSearch(e.target.value); setShown(PAGE); }} />
          {(['', 'anterior', 'nuevo'] as const).map((k) => (
            <button type="button" key={k || 'all'} className={`${crm.chip} ${crmFilter === k ? crm.chipOn : ''}`} onClick={() => { setCrmFilter(k); setShown(PAGE); }}>
              {k === '' ? 'Ambos CRM' : k === 'anterior' ? 'CRM anterior' : 'CRM nuevo'}
            </button>
          ))}
          <button type="button" className={pageStyles.secondaryButton} disabled={!rows.length} onClick={() => downloadBlob(toCsv(rows, ventas), `${title} ${from} a ${to}.csv`)}>
            Excel
          </button>
        </div>
        {data && !data.legacy_ok ? <p className={styles.warn}>No se pudo leer el CRM anterior: solo se muestran datos del CRM nuevo.</p> : null}
        {isLoading ? <p className={crm.muted}>Cargando...</p> : null}
        {isError ? (
          <p className={pageStyles.error}>
            {error instanceof Error ? error.message : 'No se pudo cargar el listado.'}{' '}
            <button type="button" className={pageStyles.secondaryButton} onClick={() => refetch()}>
              Reintentar
            </button>
          </p>
        ) : null}
        {data ? (
          <div className={styles.drillWrap}>
            <table className={crm.table}>
              <thead>
                {ventas ? (
                  <tr>
                    <th>Folio</th>
                    <th>Nombre</th>
                    <th>Asesor</th>
                    <th>Tipo de canal</th>
                    <th>Fecha de venta</th>
                    <th>Monto</th>
                    <th>Días a la venta</th>
                    <th>CRM</th>
                  </tr>
                ) : (
                  <tr>
                    <th>Folio</th>
                    <th>Nombre</th>
                    <th>Asesor</th>
                    <th>Tipo de canal</th>
                    <th>Captura</th>
                    <th>FPP</th>
                    <th>Tareas</th>
                    <th>Próxima tarea</th>
                    <th>Realizadas</th>
                    <th>CRM</th>
                  </tr>
                )}
              </thead>
              <tbody>
                {rows.slice(0, shown).map((r) => (
                  <tr key={`${r.source}-${r.ref}-${r.lead_id ?? ''}`} style={{ cursor: 'default' }}>
                    <td>{r.lead_id ? <Link to={`/crm/leads/${r.lead_id}`}>{r.ref}</Link> : r.ref}</td>
                    <td>{r.nombre}</td>
                    <td>{r.vendedor}</td>
                    <td>{r.tipo_canal}</td>
                    {ventas ? (
                      <>
                        <td>{r.fecha}</td>
                        <td>{r.monto ? money(r.monto) : '—'}</td>
                        <td>{r.dias ?? '—'}</td>
                      </>
                    ) : (
                      <>
                        <td>{r.captura}</td>
                        <td>{r.fpp ?? '—'}</td>
                        <td className={r.estatus === 'vencida' ? crm.overText : undefined}>{r.estatus ? ESTATUS[r.estatus] : r.convertido ? 'Vendido' : '—'}</td>
                        <td>{r.proxima ?? '—'}</td>
                        <td>{r.hechas ?? 0}</td>
                      </>
                    )}
                    <td className={crm.muted}>{r.source === 'nuevo' ? 'Nuevo' : 'Anterior'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {rows.length === 0 ? <p className={crm.muted}>Sin registros.</p> : null}
            {rows.length > shown ? (
              <div style={{ textAlign: 'center', padding: 10 }}>
                <button type="button" className={pageStyles.secondaryButton} onClick={() => setShown((s) => s + PAGE)}>
                  Ver más ({(rows.length - shown).toLocaleString('es-MX')} restantes)
                </button>
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}
