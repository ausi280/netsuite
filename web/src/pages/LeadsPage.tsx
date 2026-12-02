import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AppShell } from '../components/layout/AppShell';
import { LoadingState } from '../components/common/LoadingState';
import { ErrorState } from '../components/common/ErrorState';
import { LeadCreateModal } from '../components/crm/LeadCreateModal';
import {
  ACTIVE_STAGES,
  CANCELLED_STAGES,
  SEM_LABEL,
  STAGE_LABEL,
  assignLeads,
  fd,
  fetchLeadsExport,
  semaforo,
  todayLocal,
  type LeadFiltersState,
  type LeadListRow,
  type LeadStage,
} from '../api/crmApi';
import { useApiToken } from '../auth/useApiToken';
import { useCrmMeta, useCrmMutation, useLeads } from '../hooks/useCrm';
import { AlertsBar, StagePill } from '../components/crm/CrmBits';
import { downloadBlob } from '../utils/downloadBlob';
import headStyles from './CommissionsPage.module.css';
import pageStyles from './WorkPlanPage.module.css';
import styles from '../components/crm/crm.module.css';

// The servicios a user filters by stay until they change them (prototype behavior).
const SERV_KEY = 'crm.leads.servicios';
function loadServicios(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(SERV_KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}
function storeServicios(v: string[]) {
  try {
    localStorage.setItem(SERV_KEY, JSON.stringify(v));
  } catch {
    /* private window - just not remembered */
  }
}

const defaultFilters = (): LeadFiltersState => ({
  q: '',
  etapas: [...ACTIVE_STAGES],
  owner: '',
  servicios: loadServicios(),
  tipo_canal: '',
  sem: '',
  fpp_from: '',
  fpp_to: '',
  alta_from: '',
  alta_to: '',
  sort: 'fpp_asc',
  tarea: '',
});

const SORTABLE: Record<string, [string, string]> = {
  folio: ['folio_desc', 'folio_desc'],
  nombre: ['nombre_asc', 'nombre_asc'],
  alta: ['alta_desc', 'alta_asc'],
  fpp: ['fpp_asc', 'fpp_desc'],
  score: ['score_desc', 'score_asc'],
};


function NextTask({ l }: { l: LeadListRow }) {
  if (l.proxima_tarea)
    return (
      <span className={l.proxima_tarea.vencida ? styles.overText : undefined} style={{ whiteSpace: 'nowrap' }}>
        {fd(l.proxima_tarea.fecha)} {l.proxima_tarea.hora}
        <span className={styles.muted} style={{ display: 'block' }}>
          {l.proxima_tarea.tipo}
          {l.proxima_tarea.vencida ? ' · vencida' : ''}
        </span>
      </span>
    );
  return ACTIVE_STAGES.includes(l.etapa) ? <span className={styles.overText}>Sin tarea</span> : <span className={styles.muted}>—</span>;
}


function FppCell({ l, today }: { l: LeadListRow; today: string }) {
  const s = semaforo(l.fpp, today);
  return (
    <span style={{ whiteSpace: 'nowrap' }} title={SEM_LABEL[s]}>
      <i className={`${styles.dot} ${styles[`sem_${s}`]}`} />
      {l.fpp ? fd(l.fpp) : <>Registro {fd(l.fecha_alta)}</>}
    </span>
  );
}

/** CRM · Prospectos: every lead the caller can see, with filters, bulk assignment and the alta form. */
export function LeadsPage() {
  const navigate = useNavigate();
  const { getAccessToken } = useApiToken();
  const [filters, setFilters] = useState<LeadFiltersState>(defaultFilters);
  const [page, setPage] = useState(1);
  const [moreOpen, setMoreOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [bulkOwner, setBulkOwner] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const meta = useCrmMeta();
  const { data, isLoading, isError, error, refetch, isFetching } = useLeads(filters, page);
  const bulk = useCrmMutation((token, v: { ids: number[]; owner: string }) => assignLeads(token, v.ids, v.owner));
  const today = useMemo(() => todayLocal(), []);
  const m = meta.data;

  function patch(p: Partial<LeadFiltersState>) {
    setFilters((f) => ({ ...f, ...p }));
    setPage(1);
    setSelected(new Set());
    if (p.servicios) storeServicios(p.servicios);
  }
  const toggleStage = (s: LeadStage) => patch({ etapas: filters.etapas.includes(s) ? filters.etapas.filter((x) => x !== s) : [...filters.etapas, s] });
  const groupOn = (group: LeadStage[]) => group.every((s) => filters.etapas.includes(s));
  const toggleGroup = (group: LeadStage[]) => patch({ etapas: groupOn(group) ? filters.etapas.filter((s) => !group.includes(s)) : [...new Set([...filters.etapas, ...group])] });
  const sortBy = (col: keyof typeof SORTABLE) => {
    const [a, b] = SORTABLE[col];
    patch({ sort: filters.sort === a ? b : a });
  };
  const arrow = (col: keyof typeof SORTABLE) => (SORTABLE[col].includes(filters.sort) ? (filters.sort.endsWith('desc') ? ' ▼' : ' ▲') : '');
  const activeExtra = [filters.owner, filters.tipo_canal, filters.fpp_from, filters.fpp_to, filters.alta_from, filters.alta_to].filter(Boolean).length + (filters.servicios.length ? 1 : 0);

  async function handleExport() {
    setExporting(true);
    try {
      downloadBlob(await fetchLeadsExport(await getAccessToken(), filters), `CRM prospectos ${today}.csv`);
    } finally {
      setExporting(false);
    }
  }

  function doBulk() {
    if (!bulkOwner || !selected.size) return;
    bulk.mutate(
      { ids: [...selected], owner: bulkOwner },
      {
        onSuccess: (r) => {
          setMessage(`${r.moved} folio(s) ${bulkOwner === 'bandeja' ? 'retirados a la bandeja' : 'asignados'} ✓`);
          setSelected(new Set());
        },
        onError: (e) => setMessage(e instanceof Error ? e.message : 'No se pudo asignar.'),
      },
    );
  }

  const rows = data?.data ?? [];
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  const count = (s: LeadStage) => data?.byStage[s] ?? 0;

  return (
    <AppShell breadcrumbs={[{ label: 'Reportes', to: '/' }, { label: 'CRM · Prospectos' }]}>
      <div className={headStyles.heading}>
        <div>
          <h1 className={headStyles.title}>Prospectos</h1>
          <p className={headStyles.subtitle}>
            {m?.scope === 'all' ? 'Todos los folios del CRM nuevo, incluida la bandeja Callcenter.' : m?.scope === 'team' ? 'Tus folios y los de tu equipo.' : 'Tus folios.'} Los leads nuevos se capturan aquí; los
            que ya estaban en el CRM anterior se terminan allá.
          </p>
        </div>
        <div className={headStyles.actions}>
          <Link to="/crm/dashboard" className={headStyles.actionButton}>
            Dashboard
          </Link>
          <Link to="/crm/tareas" className={headStyles.actionButton}>
            Tareas
          </Link>
          <Link to="/crm/calendario" className={headStyles.actionButton}>
            Calendario
          </Link>
          <Link to="/crm/metas" className={headStyles.actionButton}>
            Metas
          </Link>
          <button type="button" className={headStyles.actionButton} onClick={handleExport} disabled={exporting}>
            {exporting ? 'Generando...' : 'Excel'}
          </button>
          <button type="button" className={pageStyles.primaryButton} onClick={() => setCreating(true)} disabled={!m}>
            + Alta de lead
          </button>
        </div>
      </div>

      <AlertsBar onSinTarea={() => patch({ tarea: 'sin', etapas: [...ACTIVE_STAGES] })} onVencidas={() => navigate('/crm/tareas')} />

      <div className={styles.toolbar}>
        <input className={`${pageStyles.input} ${styles.search}`} placeholder="Nombre, teléfono, correo o folio (titular 1 o 2)" value={filters.q} onChange={(e) => patch({ q: e.target.value })} />
        <button type="button" className={pageStyles.secondaryButton} onClick={() => setMoreOpen((o) => !o)}>
          Más filtros{activeExtra ? ` (${activeExtra})` : ''}
        </button>
        <button type="button" className={pageStyles.secondaryButton} onClick={() => patch({ ...defaultFilters(), servicios: filters.servicios })}>
          Limpiar
        </button>
      </div>

      <div className={styles.chips}>
        <span className={styles.chipLabel}>Etapa:</span>
        {ACTIVE_STAGES.map((s) => (
          <button type="button" key={s} className={`${styles.chip} ${filters.etapas.includes(s) ? styles.chipOn : ''}`} onClick={() => toggleStage(s)}>
            {STAGE_LABEL[s]}
            <b>{count(s)}</b>
          </button>
        ))}
        <button type="button" className={`${styles.chip} ${groupOn(['venta']) ? styles.chipOn : ''}`} onClick={() => toggleGroup(['venta'])}>
          Ventas<b>{count('venta')}</b>
        </button>
        <button type="button" className={`${styles.chip} ${groupOn(CANCELLED_STAGES) ? styles.chipOn : ''}`} onClick={() => toggleGroup(CANCELLED_STAGES)}>
          Cancelados<b>{count('no_calificado') + count('baja')}</b>
        </button>
      </div>
      <div className={styles.chips}>
        <span className={styles.chipLabel}>FPP:</span>
        {(['', 'rojo', 'amarillo', 'verde', 'gris', 'na'] as const).map((s) => (
          <button type="button" key={s || 'all'} className={`${styles.chip} ${filters.sem === s ? styles.chipOn : ''}`} onClick={() => patch({ sem: s })}>
            {s ? <i className={`${styles.dot} ${styles[`sem_${s}`]}`} /> : null}
            {s ? SEM_LABEL[s] : 'Todas'}
          </button>
        ))}
      </div>

      <div className={styles.chips}>
        <span className={styles.chipLabel}>Tareas:</span>
        {([
          ['', 'Todas'],
          ['sin', 'Sin tarea'],
          ['venc', 'Con tarea vencida'],
          ['hoy', 'Con tarea hoy'],
        ] as const).map(([k, label]) => (
          <button type="button" key={k || 'all'} className={`${styles.chip} ${filters.tarea === k ? styles.chipOn : ''}`} onClick={() => patch({ tarea: k })}>
            {label}
          </button>
        ))}
      </div>

      {moreOpen && m ? (
        <div className={styles.panel}>
          {m.can_assign ? (
            <label className={pageStyles.field}>
              <span className={pageStyles.label}>Asesor</span>
              <select className={pageStyles.input} value={filters.owner} onChange={(e) => patch({ owner: e.target.value })}>
                <option value="">Todos</option>
                {m.can_bandeja ? <option value="bandeja">Bandeja Callcenter</option> : null}
                {m.vendedores.map((v) => (
                  <option key={v.netsuite_id} value={v.netsuite_id}>
                    {v.nombre}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          <label className={pageStyles.field}>
            <span className={pageStyles.label}>Tipo de canal</span>
            <select className={pageStyles.input} value={filters.tipo_canal} onChange={(e) => patch({ tipo_canal: e.target.value })}>
              <option value="">Todos</option>
              {m.tipos_canal.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.nombre}
                </option>
              ))}
            </select>
          </label>
          <label className={pageStyles.field}>
            <span className={pageStyles.label}>Alta desde</span>
            <input type="date" className={pageStyles.input} value={filters.alta_from} onChange={(e) => patch({ alta_from: e.target.value })} />
          </label>
          <label className={pageStyles.field}>
            <span className={pageStyles.label}>Alta hasta</span>
            <input type="date" className={pageStyles.input} value={filters.alta_to} onChange={(e) => patch({ alta_to: e.target.value })} />
          </label>
          <label className={pageStyles.field}>
            <span className={pageStyles.label}>FPP / registro desde</span>
            <input type="date" className={pageStyles.input} value={filters.fpp_from} onChange={(e) => patch({ fpp_from: e.target.value })} />
          </label>
          <label className={pageStyles.field}>
            <span className={pageStyles.label}>FPP / registro hasta</span>
            <input type="date" className={pageStyles.input} value={filters.fpp_to} onChange={(e) => patch({ fpp_to: e.target.value })} />
          </label>
          <div className={pageStyles.field} style={{ gridColumn: '1 / -1' }}>
            <span className={pageStyles.label}>Servicios (se quedan guardados hasta que los cambies)</span>
            <div className={styles.chips} style={{ marginBottom: 0 }}>
              {m.servicios.map((s) => (
                <button
                  type="button"
                  key={s}
                  className={`${styles.chip} ${filters.servicios.includes(s) ? styles.chipOn : ''}`}
                  onClick={() => patch({ servicios: filters.servicios.includes(s) ? filters.servicios.filter((x) => x !== s) : [...filters.servicios, s] })}
                >
                  {s}
                </button>
              ))}
              {filters.servicios.length ? (
                <button type="button" className={styles.chip} onClick={() => patch({ servicios: [] })}>
                  Todos
                </button>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}

      <div className={styles.summary}>
        <b>{data?.total ?? 0} folios</b>
        {filters.servicios.length ? <span>· Servicios: {filters.servicios.join(', ')}</span> : null}
        {isFetching && !isLoading ? <span>· actualizando...</span> : null}
        <span style={{ flex: 1 }} />
        <span>
          <i className={`${styles.dot} ${styles.sem_rojo}`} />
          Este mes
        </span>
        <span>
          <i className={`${styles.dot} ${styles.sem_amarillo}`} />3 meses
        </span>
        <span>
          <i className={`${styles.dot} ${styles.sem_verde}`} />
          Después
        </span>
      </div>

      {m?.can_assign && selected.size > 0 ? (
        <div className={styles.bulk}>
          <b>{selected.size} seleccionado(s)</b>
          <select className={pageStyles.input} style={{ maxWidth: 260 }} value={bulkOwner} onChange={(e) => setBulkOwner(e.target.value)}>
            <option value="">Asignar a...</option>
            {m.can_bandeja ? <option value="bandeja">Retirar → Bandeja Callcenter</option> : null}
            {m.vendedores.map((v) => (
              <option key={v.netsuite_id} value={v.netsuite_id}>
                {v.nombre}
              </option>
            ))}
          </select>
          <button type="button" className={pageStyles.primaryButton} onClick={doBulk} disabled={!bulkOwner || bulk.isPending}>
            {bulk.isPending ? 'Asignando...' : 'Asignar'}
          </button>
          <button type="button" className={pageStyles.secondaryButton} onClick={() => setSelected(new Set())}>
            Quitar selección
          </button>
        </div>
      ) : null}
      {message ? <p className={pageStyles.hint}>{message}</p> : null}

      {isLoading || meta.isLoading ? <LoadingState label="Cargando prospectos..." /> : null}
      {isError ? <ErrorState message={error instanceof Error ? error.message : 'No se pudo cargar.'} onRetry={() => refetch()} /> : null}
      {meta.isError ? <ErrorState message={meta.error instanceof Error ? meta.error.message : 'Sin acceso al CRM.'} onRetry={() => meta.refetch()} /> : null}

      {data ? (
        <>
          <div className={`${pageStyles.tableWrap} ${styles.desk}`}>
            <table className={styles.table}>
              <thead>
                <tr>
                  {m?.can_assign ? (
                    <th>
                      <input
                        type="checkbox"
                        aria-label="Seleccionar todos"
                        checked={rows.length > 0 && rows.every((r) => selected.has(r.id))}
                        onChange={(e) => setSelected(e.target.checked ? new Set(rows.map((r) => r.id)) : new Set())}
                      />
                    </th>
                  ) : null}
                  <th className={styles.sortable} onClick={() => sortBy('folio')}>
                    Folio{arrow('folio')}
                  </th>
                  <th className={styles.sortable} onClick={() => sortBy('nombre')}>
                    Titular 1{arrow('nombre')}
                  </th>
                  <th>Teléfono</th>
                  <th className={styles.sortable} onClick={() => sortBy('alta')}>
                    Alta{arrow('alta')}
                  </th>
                  <th className={styles.sortable} onClick={() => sortBy('fpp')}>
                    FPP{arrow('fpp')}
                  </th>
                  <th>Etapa</th>
                  <th className={styles.sortable} onClick={() => sortBy('score')}>
                    Score{arrow('score')}
                  </th>
                  <th>Asesor</th>
                  <th>Próxima tarea</th>
                  <th>Servicio</th>
                  <th>Canal</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((l) => (
                  <tr key={l.id} className={CANCELLED_STAGES.includes(l.etapa) ? styles.cancelled : ''} onClick={() => navigate(`/crm/leads/${l.id}`)}>
                    {m?.can_assign ? (
                      <td onClick={(e) => e.stopPropagation()}>
                        <input
                          type="checkbox"
                          aria-label={`Seleccionar ${l.folio}`}
                          checked={selected.has(l.id)}
                          onChange={(e) =>
                            setSelected((s) => {
                              const n = new Set(s);
                              if (e.target.checked) n.add(l.id);
                              else n.delete(l.id);
                              return n;
                            })
                          }
                        />
                      </td>
                    ) : null}
                    <td style={{ whiteSpace: 'nowrap' }}>
                      <b>{l.folio}</b>
                    </td>
                    <td>
                      {l.t1_nombre}
                      {l.t2_nombre ? <div className={styles.muted}>+ {l.t2_nombre}</div> : null}
                    </td>
                    <td style={{ whiteSpace: 'nowrap' }}>
                      {l.telefono_t1}
                      {l.telefono_t2 ? <div className={styles.muted}>{l.telefono_t2} · T2</div> : null}
                    </td>
                    <td style={{ whiteSpace: 'nowrap' }}>{fd(l.fecha_alta)}</td>
                    <td>
                      <FppCell l={l} today={today} />
                    </td>
                    <td>
                      <StagePill etapa={l.etapa} />
                    </td>
                    <td>
                      <div className={styles.score}>
                        <i style={{ width: `${l.score}%` }} />
                      </div>
                      <span className={styles.muted}>{CANCELLED_STAGES.includes(l.etapa) ? '0 · perdido' : l.score}</span>
                    </td>
                    <td>{l.owner_nombre ?? <span className={`${styles.pill} ${styles.st_cierre}`}>Bandeja Callcenter</span>}</td>
                    <td>
                      <NextTask l={l} />
                    </td>
                    <td className={styles.muted}>{l.servicio}</td>
                    <td className={styles.muted}>
                      {l.tipo_canal} · {l.canal}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {rows.length === 0 ? <p className={pageStyles.empty}>No hay folios con estos filtros.</p> : null}
          </div>

          <div className={styles.cards}>
            {rows.map((l) => {
              const s = semaforo(l.fpp, today);
              return (
                <div
                  key={l.id}
                  className={styles.card}
                  style={{ ['--sem' as string]: s === 'rojo' ? 'var(--status-critical)' : s === 'amarillo' ? 'var(--status-warning)' : s === 'verde' ? 'var(--status-good)' : 'var(--color-neutral-300)' }}
                  onClick={() => navigate(`/crm/leads/${l.id}`)}
                >
                  <div className={styles.cardTop}>
                    <span className={styles.muted}>
                      {l.folio} · {l.servicio}
                    </span>
                    <StagePill etapa={l.etapa} />
                  </div>
                  <div className={styles.cardName}>{l.t1_nombre}</div>
                  <div className={styles.muted}>
                    {l.telefono_t1} · <FppCell l={l} today={today} />
                  </div>
                  <div className={styles.muted} style={{ marginTop: 4 }}>
                    <NextTask l={l} />
                  </div>
                </div>
              );
            })}
            {rows.length === 0 ? <p className={pageStyles.empty}>No hay folios con estos filtros.</p> : null}
          </div>

          {pages > 1 ? (
            <div className={styles.pager}>
              <button type="button" className={pageStyles.secondaryButton} disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
                ‹ Anterior
              </button>
              <span>
                Página {page} de {pages}
              </span>
              <button type="button" className={pageStyles.secondaryButton} disabled={page >= pages} onClick={() => setPage((p) => p + 1)}>
                Siguiente ›
              </button>
            </div>
          ) : null}
        </>
      ) : null}

      {creating && m ? (
        <LeadCreateModal
          meta={m}
          defaultServicio={filters.servicios.length === 1 ? filters.servicios[0] : ''}
          onClose={() => setCreating(false)}
          onCreated={(id) => {
            setCreating(false);
            navigate(`/crm/leads/${id}`);
          }}
        />
      ) : null}
    </AppShell>
  );
}
