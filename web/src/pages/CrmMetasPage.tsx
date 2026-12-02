import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { todayLocal, type TeamGoalsRow } from '../api/crmApi';
import type { WorkPlanMetaProgress, WorkPlanProgress } from '../api/types';
import { AppShell } from '../components/layout/AppShell';
import { EmptyState } from '../components/common/EmptyState';
import { ErrorState } from '../components/common/ErrorState';
import { LoadingState } from '../components/common/LoadingState';
import { ProgressRing } from '../components/workplan/WorkPlanProgressCard';
import { MONTH_NAMES, expectedPace, money, overallPercent, paceTone, percent, type PaceTone } from '../components/workplan/progress';
import { useSaveWorkPlanGoals, useTeamGoals } from '../hooks/useWorkPlan';
import headStyles from './CommissionsPage.module.css';
import pageStyles from './WorkPlanPage.module.css';
import styles from '../components/crm/metas.module.css';

const TONE: Record<PaceTone, string> = { good: styles.good, warn: styles.warn, bad: styles.bad, none: styles.none };
const MES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const fdate = (iso: string) => {
  const [y, m, d] = iso.slice(0, 10).split('-');
  return `${Number(d)}/${MES[Number(m) - 1]}/${y}`;
};
const ROWS: Array<{ key: keyof WorkPlanProgress; label: string; fmt: (n: number) => string }> = [
  { key: 'visitas', label: 'Visitas médicas', fmt: String },
  { key: 'prospectos', label: 'Prospectos subidos', fmt: String },
  { key: 'venta_core', label: 'Venta CORE', fmt: money },
  { key: 'venta_genetica', label: 'Venta Genética', fmt: money },
  { key: 'venta_core_facturado', label: 'Venta CORE · facturado general', fmt: money },
  { key: 'venta_unidades', label: 'Venta en unidades', fmt: String },
];

/** Facturado general has no meta: the team figure is the plain sum of every vendedor's. */
function sumReal(rows: TeamGoalsRow[], key: keyof WorkPlanProgress): WorkPlanMetaProgress {
  const reals = rows.map((r) => r.progress[key].real);
  return { meta: null, real: reals.some((x) => x === null) ? null : reals.reduce((s: number, x) => s + (x ?? 0), 0) };
}

function sumMeta(rows: TeamGoalsRow[], key: keyof WorkPlanProgress): WorkPlanMetaProgress {
  const withMeta = rows.filter((r) => r.progress[key].meta !== null && (r.progress[key].meta ?? 0) > 0);
  if (!withMeta.length) return { meta: null, real: null };
  const reals = withMeta.map((r) => r.progress[key].real);
  return { meta: withMeta.reduce((s, r) => s + (r.progress[key].meta ?? 0), 0), real: reals.some((x) => x === null) ? null : reals.reduce((s: number, x) => s + (x ?? 0), 0) };
}

function GoalModal({ row, month, year, onClose }: { row: TeamGoalsRow; month: number; year: number; onClose: () => void }) {
  const [visitas, setVisitas] = useState(String(row.goal?.visitas ?? ''));
  const [prospectos, setProspectos] = useState(String(row.goal?.prospectos ?? ''));
  const [unidades, setUnidades] = useState(row.goal?.unidades === null || row.goal?.unidades === undefined ? '' : String(row.goal.unidades));
  const [error, setError] = useState<string | null>(null);
  const save = useSaveWorkPlanGoals();

  function submit() {
    // Unidades is optional: blank = no meta de unidades.
    const goal = { visitas: Number(visitas), prospectos: Number(prospectos), unidades: unidades === '' ? null : Number(unidades) };
    const nums = goal.unidades === null ? [goal.visitas, goal.prospectos] : [goal.visitas, goal.prospectos, goal.unidades];
    if (visitas === '' || prospectos === '' || !nums.every((n) => Number.isInteger(n) && n >= 0 && n <= 1000)) {
      setError('Captura números enteros entre 0 y 1000.');
      return;
    }
    save.mutate({ target: { month, year, vendedor: row.vendedor_id }, goal }, { onSuccess: onClose, onError: (e) => setError(e instanceof Error ? e.message : 'No se pudo guardar.') });
  }

  return (
    <div className={pageStyles.backdrop} onMouseDown={(e) => e.target === e.currentTarget && !save.isPending && onClose()}>
      <div className={pageStyles.modal} role="dialog" aria-modal="true" aria-label="Meta mensual" style={{ width: 'min(520px, 100%)' }}>
        <div className={pageStyles.modalHead}>
          <h3 className={pageStyles.modalTitle}>Meta mensual · {row.nombre}</h3>
          <button type="button" className={pageStyles.close} onClick={onClose} aria-label="Cerrar">
            ×
          </button>
        </div>
        <div className={styles.goalFields}>
          <label className={pageStyles.field}>
            <span className={pageStyles.label}>Visitas médicas por mes *</span>
            <input className={pageStyles.input} type="number" min={0} value={visitas} onChange={(e) => setVisitas(e.target.value)} autoFocus />
          </label>
          <label className={pageStyles.field}>
            <span className={pageStyles.label}>Prospectos subidos por mes *</span>
            <input className={pageStyles.input} type="number" min={0} value={prospectos} onChange={(e) => setProspectos(e.target.value)} />
          </label>
          <label className={pageStyles.field}>
            <span className={pageStyles.label}>Venta en unidades por mes</span>
            <input className={pageStyles.input} type="number" min={0} value={unidades} onChange={(e) => setUnidades(e.target.value)} placeholder="Sin meta" />
          </label>
        </div>
        <p className={pageStyles.hint}>
          Aplica desde {MONTH_NAMES[month - 1].toLowerCase()} {year} y se mantiene igual los meses siguientes hasta que la cambies. Usa 0 cuando no aplique. La meta de venta sale del nivel del
          vendedor (el escalón marcado como meta en Niveles de comisión, sin IVA).
        </p>
        <div className={pageStyles.modalButtons}>
          {error ? <span className={pageStyles.error}>{error}</span> : null}
          <button type="button" className={pageStyles.secondaryButton} onClick={onClose} disabled={save.isPending}>
            Cancelar
          </button>
          <button type="button" className={pageStyles.primaryButton} onClick={submit} disabled={save.isPending}>
            {save.isPending ? 'Guardando...' : 'Guardar meta'}
          </button>
        </div>
      </div>
    </div>
  );
}

function GoalCard({ row, pace, canEdit, month, year, onEdit }: { row: TeamGoalsRow; pace: number; canEdit: boolean; month: number; year: number; onEdit: () => void }) {
  const overall = overallPercent(row.progress);
  return (
    <div className={styles.card}>
      <div className={styles.head}>
        <div style={{ minWidth: 0 }}>
          <div className={styles.name}>{row.nombre}</div>
          <div className={styles.sub}>{row.puesto ?? 'Vendedor'}</div>
        </div>
        <span className={styles.spacer} />
        <ProgressRing pct={overall} tone={paceTone(overall, pace || 100)} size={72} />
      </div>
      <table className={styles.table}>
        <thead>
          <tr>
            <th />
            <th className={styles.num}>Meta</th>
            <th className={styles.num}>Real</th>
            <th className={styles.num}>%</th>
          </tr>
        </thead>
        <tbody>
          {ROWS.map(({ key, label, fmt }) => {
            const p = row.progress[key];
            const pct = percent(p);
            return (
              <tr key={key}>
                <td>{label}</td>
                <td className={styles.num}>{p.meta === null ? '—' : fmt(p.meta)}</td>
                <td className={styles.num}>{p.real === null ? 'sin dato' : fmt(p.real)}</td>
                <td className={`${styles.pct} ${TONE[paceTone(pct, pace || 100)]}`}>{pct === null ? '—' : `${pct}%`}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <div className={styles.foot}>
        <span>{row.goal ? `Asignada por ${row.set_by_nombre ?? '—'} · ${fdate(row.goal.updated_at)}` : 'Sin meta de visitas / prospectos'}</span>
        <span className={styles.spacer} />
        <Link to={`/reports/plan-trabajo?month=${month}&year=${year}&vendedor=${row.vendedor_id}`}>Ver plan</Link>
        {canEdit ? (
          <button type="button" className={pageStyles.secondaryButton} onClick={onEdit}>
            Editar meta
          </button>
        ) : null}
      </div>
    </div>
  );
}

/** CRM · Metas del equipo: meta vs real del mes por vendedor (prototype's "Metas del equipo"). */
export function CrmMetasPage() {
  const today = todayLocal();
  const [ym, setYm] = useState({ year: Number(today.slice(0, 4)), month: Number(today.slice(5, 7)) });
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<'nombre' | 'menor' | 'mayor'>('nombre');
  const [editing, setEditing] = useState<TeamGoalsRow | null>(null);
  const { data, isLoading, isError, error, refetch, isFetching } = useTeamGoals(ym.month, ym.year);

  const shift = (d: number) => setYm(({ year, month }) => {
    const m = month + d;
    return m < 1 ? { year: year - 1, month: 12 } : m > 12 ? { year: year + 1, month: 1 } : { year, month: m };
  });
  const pace = expectedPace(ym.year, ym.month, data?.today ?? today);
  const isCurrent = (data?.today ?? today).startsWith(`${ym.year}-${String(ym.month).padStart(2, '0')}`);

  const rows = useMemo(() => {
    const q = search
      .trim()
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase();
    const list = (data?.data ?? []).filter((r) => !q || r.nombre.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().includes(q));
    const ov = (r: TeamGoalsRow) => overallPercent(r.progress) ?? -1;
    return sort === 'nombre' ? list : [...list].sort((a, b) => (sort === 'menor' ? ov(a) - ov(b) : ov(b) - ov(a)));
  }, [data, search, sort]);

  const team: WorkPlanProgress | null = data?.data.length
    ? {
        visitas: { ...sumMeta(data.data, 'visitas'), planeadas: 0 },
        prospectos: sumMeta(data.data, 'prospectos'),
        venta_core: sumMeta(data.data, 'venta_core'),
        venta_genetica: sumMeta(data.data, 'venta_genetica'),
        venta_core_facturado: sumReal(data.data, 'venta_core_facturado'),
        // Units sold count even when no seller has a unidades meta (meta stays null).
        venta_unidades: { meta: sumMeta(data.data, 'venta_unidades').meta, real: sumReal(data.data, 'venta_unidades').real },
      }
    : null;
  const teamOverall = team ? overallPercent(team) : null;
  // Facturado general of the whole company = the team's + sellers without a meta (franquicias,
  // comisionistas) - only sent to whole-company viewers.
  const sinMeta = data?.sinMeta ?? null;
  const sinMetaTotal = sinMeta ? sinMeta.reduce((s, x) => s + x.monto, 0) : 0;
  const equipoFacturado = team?.venta_core_facturado.real ?? null;
  const sinMetaUnidades = sinMeta ? sinMeta.reduce((s, x) => s + x.unidades, 0) : 0;
  const many = (data?.data.length ?? 0) > 1;

  return (
    <AppShell breadcrumbs={[{ label: 'Reportes', to: '/' }, { label: 'CRM · Prospectos', to: '/crm/leads' }, { label: 'Metas del equipo' }]}>
      <div className={headStyles.heading}>
        <div>
          <h1 className={headStyles.title}>{many ? 'Metas del equipo' : 'Mis metas'}</h1>
          <p className={headStyles.subtitle}>
            {data?.canEdit
              ? 'Asigna la meta mensual de cada asesor: se queda fija los meses siguientes hasta que la vuelvas a cambiar.'
              : 'Las metas las asigna la gerencia. Vista de consulta.'}
          </p>
        </div>
        <div className={headStyles.actions}>
          <Link to="/crm/leads" className={headStyles.actionButton}>
            Prospectos
          </Link>
          <Link to="/crm/dashboard" className={headStyles.actionButton}>
            Dashboard
          </Link>
          <Link to="/reports/plan-trabajo" className={headStyles.actionButton}>
            Plan de trabajo
          </Link>
        </div>
      </div>

      <div className={styles.bar}>
        <span className={styles.month}>
          <button type="button" className={styles.navBtn} onClick={() => shift(-1)} aria-label="Mes anterior">
            ‹
          </button>
          {MONTH_NAMES[ym.month - 1]} {ym.year}
          <button type="button" className={styles.navBtn} onClick={() => shift(1)} aria-label="Mes siguiente">
            ›
          </button>
        </span>
        <span className={styles.muted}>{isCurrent ? `Ritmo esperado hoy: ${pace}% del mes` : pace === 0 ? 'Mes por venir' : 'Mes cerrado'}</span>
        <span className={styles.spacer} />
        {many ? (
          <>
            <input className={pageStyles.input} style={{ width: 220 }} placeholder="Buscar asesor" value={search} onChange={(e) => setSearch(e.target.value)} />
            <select className={pageStyles.input} style={{ width: 'auto' }} value={sort} onChange={(e) => setSort(e.target.value as typeof sort)} aria-label="Ordenar">
              <option value="nombre">Por nombre</option>
              <option value="menor">Menor cumplimiento</option>
              <option value="mayor">Mayor cumplimiento</option>
            </select>
          </>
        ) : null}
        {isFetching && !isLoading ? <span className={styles.muted}>actualizando...</span> : null}
      </div>

      {isLoading ? <LoadingState label="Calculando metas (visitas, prospectos y venta)..." /> : null}
      {isError ? <ErrorState message={error instanceof Error ? error.message : 'No se pudieron cargar las metas.'} onRetry={() => refetch()} /> : null}
      {data && data.data.length === 0 ? <EmptyState message="No hay vendedores con metas en tu alcance." /> : null}
      {data && !data.legacyOk ? <p className={pageStyles.hint}>No se pudo leer el CRM anterior: prospectos y venta aparecen "sin dato" por ahora.</p> : null}

      {team && many ? (
        <div className={styles.summary}>
          <ProgressRing pct={teamOverall} tone={paceTone(teamOverall, pace || 100)} size={84} />
          {ROWS.map(({ key, label, fmt }) => {
            const p = team[key];
            if (key === 'venta_core_facturado') {
              const total = p.real === null ? null : p.real + sinMetaTotal;
              const metaCore = team.venta_core.meta;
              const pctFact = total !== null && metaCore ? Math.round((total / metaCore) * 100) : null;
              return [
                <div key={key} className={styles.kpi}>
                  <div className={total === null ? `${styles.kpiValue} ${styles.none}` : styles.kpiValue}>{total === null ? 'sin dato' : fmt(total)}</div>
                  <div className={styles.kpiLabel}>{label}{sinMeta ? ' · general' : ' · equipo'}</div>
                  <div className={styles.kpiPrev}>
                    {sinMeta && equipoFacturado !== null
                      ? `equipo ${money(equipoFacturado)} + sin meta ${money(sinMetaTotal)} · incluye multianuales`
                      : 'incluye multianuales · suma de cada asesor'}
                  </div>
                </div>,
                <div key={`${key}_pct`} className={styles.kpi}>
                  <div className={`${styles.kpiValue} ${pctFact === null ? styles.none : ''}`}>{pctFact === null ? '—' : `${pctFact}%`}</div>
                  <div className={styles.kpiLabel}>{label}{sinMeta ? ' · general' : ' · equipo'} vs meta CORE</div>
                  <div className={styles.kpiPrev}>{total === null || !metaCore ? 'sin meta CORE' : `${money(total)} de ${money(metaCore)}`}</div>
                </div>,
              ];
            }
            if (key === 'venta_core') {
              const pct = percent(p);
              return (
                <div key={key} className={styles.kpi}>
                  <div className={`${styles.kpiValue} ${p.real === null ? styles.none : ''}`}>{p.real === null ? 'sin dato' : fmt(p.real)}</div>
                  <div className={styles.kpiLabel}>{label} · equipo</div>
                  <div className={styles.kpiPrev}>{p.meta === null ? 'sin meta' : `${pct === null ? '—' : `${pct}%`} de ${fmt(p.meta)}`}</div>
                </div>
              );
            }
            if (key === 'venta_unidades') {
              const total = p.real === null ? null : p.real + sinMetaUnidades;
              return (
                <div key={key} className={styles.kpi}>
                  <div className={`${styles.kpiValue} ${total === null ? styles.none : ''}`}>{total === null ? 'sin dato' : fmt(total)}</div>
                  <div className={styles.kpiLabel}>{label}{sinMeta ? ' · general' : ' · equipo'} · contratos CORE del mes</div>
                  <div className={styles.kpiPrev}>
                    {sinMeta && p.real !== null ? `equipo ${p.real} + sin meta ${sinMetaUnidades}` : ''}
                    {p.meta !== null && total !== null ? `${sinMeta ? ' · ' : ''}meta ${p.meta} (${percent(p) ?? '—'}%)` : ''}
                  </div>
                </div>
              );
            }
            const pct = percent(p);
            return (
              <div key={key} className={styles.kpi}>
                <div className={`${styles.kpiValue} ${pct === null ? styles.none : ''}`}>{pct === null ? '—' : `${pct}%`}</div>
                <div className={styles.kpiLabel}>{label} · equipo</div>
                <div className={styles.kpiPrev}>{p.meta === null ? 'sin meta' : `${p.real === null ? 'sin dato' : fmt(p.real)} de ${fmt(p.meta)}`}</div>
              </div>
            );
          })}
        </div>
      ) : null}

      {sinMeta && sinMeta.length > 0 && many ? (
        <div className={styles.sinMeta}>
          <div className={styles.sinMetaTitle}>
            Venta CORE sin meta · franquicias y comisionistas <span className={styles.muted}>(suman al facturado general, sin IVA)</span>
          </div>
          <table className={styles.table}>
            <thead>
              <tr>
                <th>Ejecutivo</th>
                <th>Zona</th>
                <th className={styles.num}>Unidades</th>
                <th className={styles.num}>Facturado</th>
              </tr>
            </thead>
            <tbody>
              {([
                ['franquicia', 'Franquicias'],
                ['comisionista', 'Comisionistas (por definir en NetSuite)'],
              ] as const).flatMap(([tipo, titulo]) => {
                const list = sinMeta.filter((x) => x.tipo === tipo);
                if (!list.length) return [];
                return [
                  <tr key={`h-${tipo}`}>
                    <td colSpan={2}>
                      <b>{titulo}</b>
                    </td>
                    <td className={styles.num}>
                      <b>{list.reduce((s, x) => s + x.unidades, 0)}</b>
                    </td>
                    <td className={styles.num}>
                      <b>{money(list.reduce((s, x) => s + x.monto, 0))}</b>
                    </td>
                  </tr>,
                  ...list.map((x) => (
                    <tr key={x.ejecutivo}>
                      <td style={{ paddingLeft: 18 }}>{x.ejecutivo === 'Sin ejecutivo' ? 'Por definir / sin ejecutivo' : x.ejecutivo}</td>
                      <td>{x.zonas.join(', ')}</td>
                      <td className={styles.num}>{x.unidades}</td>
                      <td className={styles.num}>{money(x.monto)}</td>
                    </tr>
                  )),
                ];
              })}
              <tr>
                <td>
                  <b>Total sin meta</b>
                </td>
                <td />
                <td className={styles.num}>
                  <b>{sinMeta.reduce((s, x) => s + x.unidades, 0)}</b>
                </td>
                <td className={styles.num}>
                  <b>{money(sinMetaTotal)}</b>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      ) : null}

      <div className={styles.grid}>
        {rows.map((r) => (
          <GoalCard key={r.vendedor_id} row={r} pace={pace} canEdit={Boolean(data?.canEdit)} month={ym.month} year={ym.year} onEdit={() => setEditing(r)} />
        ))}
      </div>
      {data && data.data.length > 0 && rows.length === 0 ? <p className={styles.muted}>Ningún asesor coincide con la búsqueda.</p> : null}
      <p className={pageStyles.hint}>
        Cumplimiento = promedio de las metas que aplican (cada una topada en 100%), comparado con el ritmo del mes. Visitas = registradas con firma y ubicación. Prospectos = capturados en el mes en el
        CRM anterior y el nuevo. Venta = Reporte Comercial (CORE se actualiza hasta el cierre del mes anterior); su meta es el escalón del nivel marcado como meta en Niveles de comisión (CORE: 4º, otros contratos: 3º). Meta y real de venta sin IVA; en CORE solo cuenta el procesamiento: las anualidades adelantadas de un paquete multianual no suman. Facturado general = toda la venta CORE, incluidos los paquetes multianuales (sin IVA, sin meta). Unidades = contratos CORE vendidos en el mes; su meta la asigna la gerencia.
      </p>

      {editing ? <GoalModal row={editing} month={ym.month} year={ym.year} onClose={() => setEditing(null)} /> : null}
    </AppShell>
  );
}
