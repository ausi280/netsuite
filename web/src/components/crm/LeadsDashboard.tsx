import { useState } from 'react';
import { Link } from 'react-router-dom';
import type { AsesorStats, DrillQuery, LeadsDashboardData } from '../../api/crmApi';
import { ProgressRing } from '../workplan/WorkPlanProgressCard';
import crm from './crm.module.css';
import styles from './dashboard.module.css';

const n = (x: number) => x.toLocaleString('es-MX');
const money = (x: number) => `$${Math.round(x).toLocaleString('es-MX')}`;
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 1000) / 10 : null);
type Tone = 'good' | 'warn' | 'bad' | 'none';
const tone = (p: number | null, good: number, warn: number): Tone => (p === null ? 'none' : p >= good ? 'good' : p >= warn ? 'warn' : 'bad');

export type Drill = (q: DrillQuery, title: string) => void;

/** Keyboard + mouse props for an element that opens a drill-down. */
const opens = (fn: () => void) => ({
  role: 'button' as const,
  tabIndex: 0,
  title: 'Ver listado',
  onClick: (e: React.MouseEvent) => {
    e.stopPropagation();
    fn();
  },
  onKeyDown: (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      e.stopPropagation();
      fn();
    }
  },
});

function Tile({ label, value, sub, onOpen, children }: { label: string; value: string; sub?: string; onOpen: () => void; children?: React.ReactNode }) {
  return (
    <div className={`${styles.tile} ${styles.click}`} {...opens(onOpen)}>
      <div className={styles.tileValue}>{value}</div>
      <div className={styles.tileLabel}>{label}</div>
      {sub ? <div className={styles.tileSub}>{sub}</div> : null}
      {children}
    </div>
  );
}

/** A number inside a table/title that opens its drill-down (plain text when 0). */
function Num({ v, onOpen, className }: { v: number; onOpen: () => void; className?: string }) {
  if (!v) return <span className={className}>0</span>;
  return (
    <button type="button" className={`${styles.numLink} ${className ?? ''}`} onClick={onOpen} title="Ver listado">
      {n(v)}
    </button>
  );
}

type SortKey = keyof Pick<AsesorStats, 'leads_activos' | 'online' | 'offline' | 'tareas_por_prospecto' | 'sin_tarea' | 'vencidas' | 'fpp_vencida' | 'captados' | 'conversion' | 'ventas' | 'monto' | 'dias_mediana'>;
const COLUMNS: Array<[SortKey, string]> = [
  ['leads_activos', 'Leads activos'],
  ['online', 'Online'],
  ['offline', 'Offline'],
  ['tareas_por_prospecto', 'Tareas por prospecto'],
  ['sin_tarea', 'Sin tarea'],
  ['vencidas', 'Tareas vencidas'],
  ['fpp_vencida', 'FPP vencida'],
  ['captados', 'Captados'],
  ['conversion', 'Conversión'],
  ['ventas', 'Ventas'],
  ['monto', 'Monto'],
  ['dias_mediana', 'Días a la venta'],
];

/**
 * Dashboard de leads (prototype's M5) over both CRMs: today's open leads (estatus de tareas, FPP
 * vencida) and the period's captación, conversión and ventas. Shared by the CRM (own scope) and the
 * Reporte Comercial (whole company). Every number opens the list of leads behind it.
 */
export function LeadsDashboard({ data, periodLabel, onDrill }: { data: LeadsDashboardData; periodLabel: string; onDrill: Drill }) {
  const t = data.totals;
  const [sort, setSort] = useState<SortKey>('leads_activos');
  const rows = [...data.por_asesor].sort((a, b) => (Number(b[sort] ?? -1) - Number(a[sort] ?? -1)) || b.leads_activos - a.leads_activos);
  const conPendiente = t.leads_activos - t.sin_tarea;
  const maxCanal = Math.max(1, ...data.ventas_por_canal.map((c) => c.ventas));
  const by = (a: AsesorStats, q: DrillQuery, what: string) => () => onDrill({ ...q, asesor: a.akey }, `${what} · ${a.vendedor}`);

  return (
    <div className={styles.wrap}>
      {!data.legacy_ok ? <p className={styles.warn}>No se pudo leer el CRM anterior: solo se muestran datos del CRM nuevo.</p> : null}

      <div className={styles.tiles}>
        <Tile
          label="Leads activos"
          value={n(t.leads_activos)}
          sub={`CRM anterior ${n(data.por_crm.anterior)} · nuevo ${n(data.por_crm.nuevo)}`}
          onOpen={() => onDrill({ metric: 'activos' }, 'Leads activos')}
        />
        <Tile label="Canal online (digital)" value={n(t.online)} sub={`${pct(t.online, t.leads_activos) ?? 0}% de los activos`} onOpen={() => onDrill({ metric: 'online' }, 'Canal online')} />
        <Tile label="Canal offline" value={n(t.offline)} onOpen={() => onDrill({ metric: 'offline' }, 'Canal offline')}>
          <ul className={styles.mini}>
            {data.offline_por_tipo.slice(0, 5).map((o) => (
              <li key={o.tipo} className={styles.miniClick} {...opens(() => onDrill({ metric: 'offline', tipo: o.tipo }, `Canal offline · ${o.tipo}`))}>
                <span>{o.tipo}</span>
                <b>{n(o.n)}</b>
              </li>
            ))}
          </ul>
        </Tile>
        <Tile
          label="Tareas realizadas por prospecto"
          value={t.tareas_por_prospecto === null ? '—' : String(t.tareas_por_prospecto)}
          sub={`${n(t.sin_tarea)} prospectos sin tarea`}
          onOpen={() => onDrill({ metric: 'sin_tarea' }, 'Prospectos sin tarea')}
        />
        <Tile
          label={`Conversión · ${periodLabel}`}
          value={t.conversion === null ? '—' : `${t.conversion}%`}
          sub={`${n(t.convertidos)} de ${n(t.captados)} captados · ${n(t.ventas)} ventas${t.dias_mediana !== null ? ` · ${t.dias_mediana} días (prom. ${t.dias_promedio})` : ''}`}
          onOpen={() => onDrill({ metric: 'captados' }, `Captados · ${periodLabel}`)}
        />
        <Tile label="Leads con tareas vencidas" value={n(t.vencidas)} sub={`${n(t.por_vencer)} por vencer (hoy o mañana)`} onOpen={() => onDrill({ metric: 'vencidas' }, 'Leads con tareas vencidas')} />
        <Tile label="FPP vencida (activos)" value={n(t.fpp_vencida)} sub="FPP antes de hoy y siguen abiertos" onOpen={() => onDrill({ metric: 'fpp_vencida' }, 'FPP vencida')} />
      </div>

      <div className={styles.card}>
        <div className={styles.cardTitle}>
          <span className={styles.hl}>Cumplimiento</span> del seguimiento
        </div>
        <div className={styles.rings}>
          {[
            { q: { metric: 'convertidos' } as DrillQuery, p: t.conversion, tn: tone(t.conversion, 5, 3), label: 'Tasa de conversión', sub: `${n(t.convertidos)} vendidos de ${n(t.captados)} captados` },
            { q: { metric: 'al_dia' } as DrillQuery, p: pct(t.al_dia + t.por_vencer, t.leads_activos), tn: tone(pct(t.al_dia + t.por_vencer, t.leads_activos), 70, 50), label: 'Leads con tareas al día', sub: `${n(t.al_dia + t.por_vencer)} de ${n(t.leads_activos)} activos` },
            { q: { metric: 'con_tarea' } as DrillQuery, p: pct(conPendiente, t.leads_activos), tn: tone(pct(conPendiente, t.leads_activos), 90, 75), label: 'Leads con tarea agendada', sub: `${n(conPendiente)} de ${n(t.leads_activos)} activos` },
          ].map((r) => (
            <div key={r.label} className={`${styles.ring} ${styles.click}`} {...opens(() => onDrill(r.q, r.label))}>
              <ProgressRing pct={r.p === null ? null : Math.round(r.p)} tone={r.tn} />
              <b>{r.label}</b>
              <span className={crm.muted}>{r.sub}</span>
            </div>
          ))}
        </div>
      </div>

      {data.por_asesor.length > 1 ? (
        <div className={styles.card}>
          <div className={styles.cardTitle}>
            <span className={styles.hl}>Resumen</span> por asesor · {n(data.por_asesor.length)}
          </div>
          <div className={styles.tableWrap}>
            <table className={crm.table}>
              <thead>
                <tr>
                  <th>Asesor</th>
                  {COLUMNS.map(([k, label]) => (
                    <th key={k} className={crm.sortable} onClick={() => setSort(k)} title="Ordenar">
                      {label}
                      {sort === k ? ' ▼' : ''}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((a) => (
                  <tr key={`${a.key}-${a.vendedor}`} style={{ cursor: 'default' }}>
                    <td>
                      <b>{a.vendedor}</b>
                    </td>
                    <td>
                      <Num v={a.leads_activos} onOpen={by(a, { metric: 'activos' }, 'Leads activos')} />
                    </td>
                    <td>
                      <Num v={a.online} onOpen={by(a, { metric: 'online' }, 'Canal online')} />
                    </td>
                    <td>
                      <Num v={a.offline} onOpen={by(a, { metric: 'offline' }, 'Canal offline')} />
                    </td>
                    <td>{a.tareas_por_prospecto ?? '—'}</td>
                    <td>
                      <Num v={a.sin_tarea} className={a.sin_tarea ? crm.overText : undefined} onOpen={by(a, { metric: 'sin_tarea' }, 'Sin tarea')} />
                    </td>
                    <td>
                      <Num v={a.vencidas} className={a.vencidas ? crm.overText : undefined} onOpen={by(a, { metric: 'vencidas' }, 'Tareas vencidas')} />
                    </td>
                    <td>
                      <Num v={a.fpp_vencida} onOpen={by(a, { metric: 'fpp_vencida' }, 'FPP vencida')} />
                    </td>
                    <td>
                      <Num v={a.captados} onOpen={by(a, { metric: 'captados' }, `Captados · ${periodLabel}`)} />
                    </td>
                    <td>{a.conversion === null ? '—' : `${a.conversion}%`}</td>
                    <td>
                      <Num v={a.ventas} onOpen={by(a, { metric: 'ventas' }, `Ventas · ${periodLabel}`)} />
                    </td>
                    <td>{a.monto ? money(a.monto) : '—'}</td>
                    <td>{a.dias_mediana === null ? '—' : a.dias_mediana}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      <div className={styles.two}>
        <div className={styles.card}>
          <div className={styles.cardTitle}>
            <span className={styles.hl}>Ventas</span> por canal · {periodLabel} · <Num v={t.ventas} onOpen={() => onDrill({ metric: 'ventas' }, `Ventas · ${periodLabel}`)} /> · {money(t.monto)}
          </div>
          {data.ventas_por_canal.length === 0 ? <p className={crm.muted}>Sin ventas en el periodo.</p> : null}
          {data.ventas_por_canal.map((c) => (
            <div key={c.tipo_canal} className={styles.canal}>
              <button type="button" className={styles.canalHead} onClick={() => onDrill({ metric: 'ventas', tipo: c.tipo_canal }, `Ventas · ${c.tipo_canal} · ${periodLabel}`)} title="Ver listado">
                <span>
                  {c.tipo_canal} {c.online ? <span className={`${crm.pill} ${crm.st_accion}`}>online</span> : null}
                </span>
                <span>
                  {n(c.ventas)} venta(s){c.monto ? ` · ${money(c.monto)}` : ''} ›
                </span>
              </button>
              <div className={styles.bar}>
                <i style={{ width: `${(c.ventas / maxCanal) * 100}%` }} />
              </div>
            </div>
          ))}
        </div>

        <div className={styles.card}>
          <div className={styles.cardTitle}>
            <span className={styles.hl}>Leads</span> con tareas vencidas · {n(t.vencidas)}
          </div>
          {data.vencidas.length === 0 ? <p className={crm.muted}>Sin tareas vencidas</p> : null}
          <div className={styles.list}>
            {data.vencidas.slice(0, 30).map((v) => (
              <div key={`${v.source}-${v.ref}`} className={styles.listRow}>
                <span style={{ flex: 1, minWidth: 0 }}>
                  {v.lead_id ? (
                    <Link to={`/crm/leads/${v.lead_id}`}>
                      <b>{v.ref}</b>
                    </Link>
                  ) : (
                    <b>{v.ref}</b>
                  )}{' '}
                  · {v.nombre} · <span className={crm.muted}>{v.vendedor}</span>
                  <div className={crm.overText}>Vencida desde {v.desde}</div>
                </span>
                <span className={crm.muted}>{v.source === 'nuevo' ? 'CRM nuevo' : 'CRM anterior'}</span>
              </div>
            ))}
          </div>
          {t.vencidas > 30 ? (
            <button type="button" className={styles.linkButton} onClick={() => onDrill({ metric: 'vencidas' }, 'Leads con tareas vencidas')}>
              Ver las {n(t.vencidas)} ›
            </button>
          ) : null}
        </div>
      </div>

      <details className={styles.card}>
        <summary className={styles.cardTitle} style={{ cursor: 'pointer' }}>
          Cómo se calcula cada indicador
        </summary>
        <ul className={styles.notes}>
          <li>Haz clic en cualquier número para ver el listado de leads (o ventas) que lo forman y descargarlo.</li>
          <li>Incluye los dos CRM mientras conviven: el anterior (Cryo-Cell, BCU y BSCU) y el nuevo.</li>
          <li>Leads activos: abiertos hoy (en el CRM anterior Prospecto activo; en el nuevo, de Por calificar a Cierre). Online = tipo de canal Internet / digital; offline = cualquier otro.</li>
          <li>Tareas por prospecto: tareas cerradas por lead activo. Sin tarea: activo sin ninguna tarea pendiente.</li>
          <li>Estatus de tareas: vencida = su tarea pendiente más antigua ya pasó; por vencer = es para hoy o mañana; al día = posterior.</li>
          <li>Conversión: de los captados en el periodo, cuántos ya son venta. Días a la venta: de la captura a la venta, en las ventas del periodo (mediana y promedio).</li>
          <li>Ventas: contratos con fecha de venta en el periodo (en el CRM anterior, todos los contratos aunque no tengan prospecto), con su tipo de canal.</li>
        </ul>
      </details>
    </div>
  );
}
