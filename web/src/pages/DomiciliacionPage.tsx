import { Fragment, useState } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  chargeDomiciliacion,
  fetchDomiciliacion,
  fetchDomiciliacionExport,
  type DomChargeResponse,
  type DomFilters,
  type DomGrupo,
  type DomMotivo,
  type DomRow,
} from '../api/domiciliacionApi';
import { useApiToken } from '../auth/useApiToken';
import { AppShell } from '../components/layout/AppShell';
import { ErrorState } from '../components/common/ErrorState';
import { LoadingState } from '../components/common/LoadingState';
import { downloadBlob } from '../utils/downloadBlob';
import headStyles from './CommissionsPage.module.css';
import styles from './DomiciliacionPage.module.css';

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const monthLabel = (ym: string) => `${MESES[Number(ym.slice(5, 7)) - 1]} ${ym.slice(0, 4)}`;
const fd = (d: string | null) => (d ? d.slice(0, 10).split('-').reverse().join('/') : '—');
const mxn = (x: number) => `$${x.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const usd = (x: number) => `US$${x.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const n = (x: number) => x.toLocaleString('es-MX');

const MOTIVO_CORTO: Record<DomMotivo, string> = {
  sin_tarjeta: 'Sin tarjeta en el portal',
  otra_cuenta_mp: 'Tarjeta en otra cuenta MP',
  flujo_anterior: 'Tarjeta con flujo anterior',
  contrato_inactivo: 'Contrato no activo',
  adeudo_previo: 'Adeudo anterior',
  parcial: 'Pago parcial',
  moneda: 'Moneda no soportada',
  sin_cargo: 'Nada que cobrar',
  cobro_reciente: 'Cobro domiciliado reciente',
};

const tarjetaDe = (r: DomRow) => `${r.token?.tarjeta ?? 'tarjeta'} ${r.token?.contrato_origen === r.contrato ? '(este contrato)' : `de ${r.token?.contrato_origen ?? '—'}`}`;

/** Confirmation before charging, then the per-contract outcome. */
function ChargeModal({
  rows,
  month,
  onClose,
  onDone,
}: {
  rows: DomRow[];
  month: string;
  onClose: () => void;
  onDone: (r: DomChargeResponse) => void;
}) {
  const { getAccessToken } = useApiToken();
  const [result, setResult] = useState<DomChargeResponse | null>(null);
  const total = rows.reduce((s, r) => s + (r.cobro?.mxn ?? 0), 0);
  const charge = useMutation({
    mutationFn: async () =>
      chargeDomiciliacion(
        await getAccessToken(),
        month,
        rows.map((r) => ({ contract_id: r.contract_id, mxn: r.cobro?.mxn ?? 0 })),
      ),
    onSuccess: (r) => {
      setResult(r);
      onDone(r);
    },
  });
  const busy = charge.isPending;

  return (
    <div className={styles.overlay} onClick={busy ? undefined : onClose}>
      <div className={styles.modal} onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
        <h2 className={styles.modalTitle}>{result ? 'Resultado de la domiciliación' : 'Confirmar domiciliación'}</h2>
        {result ? (
          <p className={styles.muted}>
            {result.cobrados} cobrados · {result.fallidos} sin cobrar
          </p>
        ) : (
          <p className={styles.muted}>
            Se cobrará ahora a la tarjeta guardada de cada cliente. El monto se vuelve a calcular al cobrar; si cambió, ese contrato no se cobra.
          </p>
        )}
        <div className={styles.modalBody}>
          <table className={styles.inner}>
            <thead>
              <tr>
                <th>Contrato</th>
                <th>Cliente</th>
                {result ? <th>Resultado</th> : <th>Tarjeta</th>}
                <th className={styles.num}>MXN</th>
              </tr>
            </thead>
            <tbody>
              {result
                ? result.results.map((x) => (
                    <tr key={x.contract_id}>
                      <td>{x.contrato}</td>
                      <td>{x.cliente}</td>
                      <td>
                        <span className={`${styles.pill} ${x.ok ? styles.pillBlue : styles.pillRed}`}>{x.ok ? 'Cobrado' : 'No cobrado'}</span>
                        <div className={styles.muted}>
                          {x.mensaje}
                          {x.payment_id ? ` · pago ${x.payment_id}` : ''}
                        </div>
                      </td>
                      <td className={styles.num}>{x.mxn !== null ? mxn(x.mxn) : '—'}</td>
                    </tr>
                  ))
                : rows.map((r) => (
                    <tr key={r.contract_id}>
                      <td>
                        {r.contrato}
                        <div className={styles.muted}>
                          {r.tipo === 'anticipado' ? 'Anticipado' : 'Corriente'} · {r.cobro?.anios.join(', ')}
                        </div>
                      </td>
                      <td>{r.cliente}</td>
                      <td className={styles.muted}>{tarjetaDe(r)}</td>
                      <td className={styles.num}>{mxn(r.cobro?.mxn ?? 0)}</td>
                    </tr>
                  ))}
            </tbody>
          </table>
        </div>
        {charge.isError ? <p className={styles.red}>{charge.error instanceof Error ? charge.error.message : 'No se pudo cobrar.'}</p> : null}
        <div className={styles.modalActions}>
          {result ? (
            <button type="button" className={styles.primary} onClick={onClose}>
              Cerrar
            </button>
          ) : (
            <>
              <button type="button" className={styles.button} onClick={onClose} disabled={busy}>
                Cancelar
              </button>
              <button type="button" className={styles.primary} onClick={() => charge.mutate()} disabled={busy}>
                {busy ? `Cobrando ${rows.length}...` : `Cobrar ${mxn(total)} · ${rows.length} contrato${rows.length === 1 ? '' : 's'}`}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function useDomiciliacion(f: DomFilters, page: number) {
  const { getAccessToken } = useApiToken();
  return useQuery({
    queryKey: ['domiciliacion', f, page],
    queryFn: async () => fetchDomiciliacion(await getAccessToken(), f, page),
    placeholderData: keepPreviousData,
    staleTime: 60 * 1000,
  });
}

function RowDetail({ r, motivos }: { r: DomRow; motivos: Record<DomMotivo, string> }) {
  return (
    <div>
      <div className={styles.detailGrid}>
        <div>
          <div className={styles.muted}>Cliente</div>
          {r.cliente} {r.cliente_id ? <span className={styles.muted}>· ID {r.cliente_id}</span> : null}
        </div>
        <div>
          <div className={styles.muted}>Tarjeta guardada</div>
          {r.token ? (
            <>
              {r.token.tarjeta ?? 'tarjeta'} · {r.token.email ?? 'sin email'}
              <div className={styles.muted}>
                Alta {fd(r.token.fecha)} en {r.token.contrato_origen ?? '—'} ({r.token.subsidiaria ?? '—'}){r.token.perfil ? '' : ' · flujo anterior'} · pago {r.token.payment_id}
              </div>
            </>
          ) : (
            '—'
          )}
        </div>
        <div>
          <div className={styles.muted}>Cobro propuesto</div>
          {r.cobro ? (
            <>
              Años {r.cobro.anios.join(', ')} · {usd(r.cobro.usd_sin_iva)} + IVA = {usd(r.cobro.usd)}
              <div>
                × TC {r.cobro.tc}
                {r.cobro.tc_original ? ` (${r.cobro.tc_original} − 1 por domiciliación)` : ''}
                {r.cobro.solo_pesos ? ' (precio fijo BSCU)' : ''} = <b>{mxn(r.cobro.mxn)}</b>
              </div>
            </>
          ) : (
            '—'
          )}
        </div>
        <div>
          <div className={styles.muted}>Último cobro domiciliado</div>
          {r.ultimo_cobro ? `${fd(r.ultimo_cobro.fecha)} · ${r.ultimo_cobro.status} · ${mxn(r.ultimo_cobro.monto)}` : 'Ninguno'}
        </div>
      </div>
      {r.motivos.length ? (
        <ul className={styles.motivoList}>
          {r.motivos.map((m) => (
            <li key={m}>
              {motivos[m]}
              {m === 'adeudo_previo' && r.detalle ? ` ${r.detalle}.` : ''}
            </li>
          ))}
        </ul>
      ) : null}
      <div style={{ marginTop: 10 }}>
        {r.partidas.length === 0 ? (
          <p className={styles.muted}>Sin partidas abiertas en la ventana del cobro.</p>
        ) : (
          <table className={styles.inner}>
            <thead>
              <tr>
                <th>Año</th>
                <th>Concepto</th>
                <th>Inicio vigencia</th>
                <th>Fecha límite</th>
                <th>Estatus</th>
                <th className={styles.num}>Importe</th>
                <th className={styles.num}>Con IVA</th>
                <th className={styles.num}>Moratorio</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {r.partidas.map((p) => (
                <tr key={p.id} className={p.a_cobrar ? styles.charged : undefined}>
                  <td>{p.anio ?? '—'}</td>
                  <td>{p.concepto}</td>
                  <td>{fd(p.vigencia_inicio)}</td>
                  <td>{fd(p.fecha_limite)}</td>
                  <td className={p.estatus === 'Vencido' ? styles.red : undefined}>{p.estatus}</td>
                  <td className={styles.num}>
                    {p.importe.toLocaleString('es-MX', { minimumFractionDigits: 2 })} {p.moneda}
                  </td>
                  <td className={styles.num}>{p.importe_iva.toLocaleString('es-MX', { minimumFractionDigits: 2 })}</td>
                  <td className={styles.num}>{p.moratorio ? p.moratorio.toLocaleString('es-MX', { minimumFractionDigits: 2 }) : '—'}</td>
                  <td>{p.a_cobrar ? <span className={`${styles.pill} ${styles.pillBlue}`}>a cobrar</span> : p.pagada_portal ? <span className={styles.pill}>pagada en portal</span> : null}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

/** Cobranza · Domiciliación por cliente - who can be charged this month with a card the customer already saved. */
export function DomiciliacionPage() {
  const { getAccessToken } = useApiToken();
  const [filters, setFilters] = useState<DomFilters>({ month: '', grupo: 'elegibles', motivo: '', tipo: '', subsidiaria: '', q: '' });
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [sel, setSel] = useState<Map<string, DomRow>>(new Map());
  const [charging, setCharging] = useState(false);
  const queryClient = useQueryClient();
  const { data, isLoading, isError, error, refetch, isFetching } = useDomiciliacion(filters, page);

  const patch = (p: Partial<DomFilters>) => {
    setFilters((f) => ({ ...f, ...p }));
    setPage(1);
    setOpen(null);
    if (p.month !== undefined) setSel(new Map());
  };
  const selectable = Boolean(data?.puede_cobrar && filters.grupo === 'elegibles');
  const toggle = (r: DomRow) =>
    setSel((m) => {
      const x = new Map(m);
      if (x.has(r.contract_id)) x.delete(r.contract_id);
      else x.set(r.contract_id, r);
      return x;
    });
  const pageRows = (data?.rows ?? []).filter((r) => r.elegible && r.cobro);
  const allOnPage = pageRows.length > 0 && pageRows.every((r) => sel.has(r.contract_id));
  const togglePage = () =>
    setSel((m) => {
      const x = new Map(m);
      pageRows.forEach((r) => (allOnPage ? x.delete(r.contract_id) : x.set(r.contract_id, r)));
      return x;
    });
  const selTotal = [...sel.values()].reduce((s, r) => s + (r.cobro?.mxn ?? 0), 0);
  // Clear everything after a run: the selected rows hold the amounts confirmed before, and a
  // contract that failed because its amount changed must be re-selected from the reloaded list.
  const onCharged = () => {
    setSel(new Map());
    queryClient.invalidateQueries({ queryKey: ['domiciliacion'] });
  };
  const month = filters.month || data?.month || '';
  const res = data?.resumen;
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  async function handleExport() {
    setExporting(true);
    try {
      downloadBlob(await fetchDomiciliacionExport(await getAccessToken(), { ...filters, month }), `Domiciliacion ${filters.grupo} ${month}.csv`);
    } finally {
      setExporting(false);
    }
  }

  const tabs: Array<[DomGrupo, string, number | undefined]> = [
    ['elegibles', 'Elegibles', res?.elegibles],
    ['no_elegibles', 'Con tarjeta, no elegibles', res?.no_elegibles],
    ['sin_tarjeta', 'Pago automático sin tarjeta', res?.sin_tarjeta],
  ];

  return (
    <AppShell breadcrumbs={[{ label: 'Reportes', to: '/' }, { label: 'Domiciliación por cliente' }]}>
      <div className={headStyles.heading}>
        <div>
          <h1 className={headStyles.title}>Domiciliación por cliente</h1>
          <p className={headStyles.subtitle}>Contratos que se pueden cobrar en el mes con la tarjeta que el cliente ya domicilió en otro (o el mismo) contrato.</p>
        </div>
        <div className={headStyles.actions}>
          <button type="button" className={headStyles.actionButton} onClick={handleExport} disabled={exporting || !data}>
            {exporting ? 'Generando...' : 'Excel'}
          </button>
        </div>
      </div>

      <div className={styles.bar}>
        <select className={styles.select} value={month} onChange={(e) => patch({ month: e.target.value })} aria-label="Mes">
          {(data?.months ?? (month ? [month] : [])).map((m) => (
            <option key={m} value={m}>
              {monthLabel(m)}
            </option>
          ))}
        </select>
        <select className={styles.select} value={filters.subsidiaria} onChange={(e) => patch({ subsidiaria: e.target.value })} aria-label="Subsidiaria">
          <option value="">Todas las subsidiarias</option>
          <option value="5">Cryo-Cell</option>
          <option value="7">BCU</option>
          <option value="8">BSCU</option>
          <option value="12">FCells</option>
        </select>
        {filters.grupo === 'elegibles' ? (
          <select className={styles.select} value={filters.tipo} onChange={(e) => patch({ tipo: e.target.value as DomFilters['tipo'] })} aria-label="Tipo">
            <option value="">Corriente y anticipado</option>
            <option value="corriente">Corriente</option>
            <option value="anticipado">Anticipado</option>
          </select>
        ) : (
          <select className={styles.select} value={filters.motivo} onChange={(e) => patch({ motivo: e.target.value as DomMotivo | '' })} aria-label="Motivo">
            <option value="">Todos los motivos</option>
            {(Object.keys(MOTIVO_CORTO) as DomMotivo[])
              .filter((m) => (filters.grupo === 'sin_tarjeta' ? m !== 'otra_cuenta_mp' && m !== 'flujo_anterior' : m !== 'sin_tarjeta'))
              .map((m) => (
                <option key={m} value={m}>
                  {MOTIVO_CORTO[m]}
                  {filters.grupo === 'no_elegibles' && res?.no_elegibles_por_motivo[m] ? ` (${res.no_elegibles_por_motivo[m]})` : ''}
                </option>
              ))}
          </select>
        )}
        <input
          className={styles.search}
          placeholder="Buscar cliente, contrato, folio o email"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && patch({ q: search })}
          onBlur={() => search !== filters.q && patch({ q: search })}
        />
        {isFetching && !isLoading ? <span className={styles.muted}>actualizando...</span> : null}
      </div>

      {isLoading ? <LoadingState label="Calculando adeudos y elegibilidad (puede tardar unos segundos)..." /> : null}
      {isError ? <ErrorState message={error instanceof Error ? error.message : 'No se pudo cargar el reporte.'} onRetry={() => refetch()} /> : null}

      {data && res ? (
        <>
          <div className={styles.kpis}>
            <div className={styles.kpi}>
              <div className={styles.kpiValue}>{mxn(res.elegibles_mxn)}</div>
              <div className={styles.kpiLabel}>A cobrar · {n(res.elegibles)} contratos elegibles</div>
              <div className={styles.kpiSub}>{monthLabel(data.month)}</div>
            </div>
            <div className={styles.kpi}>
              <div className={styles.kpiValue}>{n(res.corriente)}</div>
              <div className={styles.kpiLabel}>Corriente</div>
              <div className={styles.kpiSub}>{mxn(res.corriente_mxn)}</div>
            </div>
            <div className={styles.kpi}>
              <div className={styles.kpiValue}>{n(res.anticipado)}</div>
              <div className={styles.kpiLabel}>Anticipado</div>
              <div className={styles.kpiSub}>{mxn(res.anticipado_mxn)}</div>
            </div>
            <div className={styles.kpi}>
              <div className={styles.kpiValue}>{n(res.clientes_con_tarjeta)}</div>
              <div className={styles.kpiLabel}>Clientes con tarjeta guardada</div>
              <div className={styles.kpiSub}>{n(res.contratos_con_tarjeta)} contratos</div>
            </div>
            <div className={styles.kpi}>
              <div className={styles.kpiValue}>{n(res.sin_tarjeta_cobrables)}</div>
              <div className={styles.kpiLabel}>Pago automático sin tarjeta, cobrables</div>
              <div className={styles.kpiSub}>{mxn(res.sin_tarjeta_cobrables_mxn)} si tuvieran tarjeta</div>
            </div>
          </div>

          <div className={styles.rateBar}>
            Tipo de cambio NetSuite {data.tc_fecha ? `del ${fd(data.tc_fecha)}` : ''}: <b>{data.tc_usd}</b> · con beneficio de domiciliación (−$1): <b className={styles.hl}>{data.tc_domiciliacion}</b>
            {data.tc_fuente === 'sincronizado' ? <span className={styles.red}> · NetSuite no respondió: es el tipo de cambio sincronizado (del día anterior)</span> : null}
          </div>

          <div className={styles.tabs}>
            {tabs.map(([k, label, count]) => (
              <button type="button" key={k} className={`${styles.tab} ${filters.grupo === k ? styles.tabOn : ''}`} onClick={() => patch({ grupo: k, motivo: '', tipo: '' })}>
                {label}
                <b>{count === undefined ? '' : n(count)}</b>
              </button>
            ))}
          </div>

          {filters.grupo === 'elegibles' && !data.puede_cobrar ? (
            <p className={styles.muted} style={{ margin: '0 0 10px' }}>
              {month === data.months[0] ? 'No tienes permiso para realizar cobros.' : 'Solo se puede domiciliar el mes en curso; este mes es una proyección.'}
            </p>
          ) : null}

          {selectable ? (
            <div className={styles.selBar}>
              <span>
                {sel.size ? (
                  <>
                    <b>{sel.size}</b> seleccionado{sel.size === 1 ? '' : 's'} · <b>{mxn(selTotal)}</b>
                  </>
                ) : (
                  'Selecciona los contratos a domiciliar.'
                )}
              </span>
              {sel.size ? (
                <button type="button" className={styles.button} onClick={() => setSel(new Map())}>
                  Limpiar
                </button>
              ) : null}
              <button type="button" className={styles.primary} disabled={!sel.size || sel.size > 50} onClick={() => setCharging(true)}>
                Domiciliar seleccionados
              </button>
              {sel.size > 50 ? <span className={styles.red}>Máximo 50 por lote.</span> : null}
            </div>
          ) : null}

          <div className={styles.card}>
            <div className={styles.tableWrap}>
              <table className={styles.table}>
                <thead>
                  <tr>
                    {selectable ? (
                      <th className={styles.check}>
                        <input type="checkbox" checked={allOnPage} onChange={togglePage} aria-label="Seleccionar la página" />
                      </th>
                    ) : null}
                    <th>Cliente</th>
                    <th>Contrato</th>
                    <th>{filters.grupo === 'elegibles' ? 'Tipo' : 'Motivo'}</th>
                    <th>Años a cobrar</th>
                    <th className={styles.num}>USD con IVA</th>
                    <th className={styles.num}>TC</th>
                    <th className={styles.num}>Cobro MXN</th>
                    <th className={styles.num}>Adeudo al mes</th>
                    <th>Tarjeta</th>
                  </tr>
                </thead>
                <tbody>
                  {data.rows.map((r) => (
                    <Fragment key={r.contract_id}>
                      <tr className={`${styles.row} ${sel.has(r.contract_id) ? styles.selected : ''}`} onClick={() => setOpen(open === r.contract_id ? null : r.contract_id)} title="Ver adeudos del contrato">
                        {selectable ? (
                          <td className={styles.check} onClick={(e) => e.stopPropagation()}>
                            {r.elegible && r.cobro ? <input type="checkbox" checked={sel.has(r.contract_id)} onChange={() => toggle(r)} aria-label={`Seleccionar ${r.contrato}`} /> : null}
                          </td>
                        ) : null}
                        <td>
                          <span className={styles.strong}>{r.cliente}</span>
                          {r.token?.email ? <div className={styles.muted}>{r.token.email}</div> : null}
                        </td>
                        <td>
                          {r.contrato}
                          <div className={styles.muted}>
                            {r.subsidiaria}
                            {r.folio_anterior ? ` · ${r.folio_anterior}` : ''}
                            {r.estatus !== 'Activo' ? ` · ${r.estatus}` : ''}
                          </div>
                        </td>
                        <td>
                          {r.elegible ? (
                            <span className={`${styles.pill} ${styles.pillBlue}`}>{r.tipo === 'corriente' ? 'Corriente' : 'Anticipado'}</span>
                          ) : (
                            r.motivos.map((m) => (
                              <span key={m} className={`${styles.pill} ${m === 'adeudo_previo' ? styles.pillRed : ''}`} title={data.motivos[m]}>
                                {MOTIVO_CORTO[m]}
                              </span>
                            ))
                          )}
                          {!r.elegible && r.tipo ? <div className={styles.muted}>sería {r.tipo}</div> : null}
                        </td>
                        <td>{r.cobro?.anios.join(', ') ?? '—'}</td>
                        <td className={styles.num}>{r.cobro ? usd(r.cobro.usd) : '—'}</td>
                        <td className={styles.num}>
                          {r.cobro ? r.cobro.tc : '—'}
                          {r.cobro?.tc_original ? <div className={styles.muted}>de {r.cobro.tc_original}</div> : null}
                        </td>
                        <td className={`${styles.num} ${r.elegible ? styles.blue : ''}`}>{r.cobro ? mxn(r.cobro.mxn) : '—'}</td>
                        <td className={styles.num}>
                          {r.adeudo.usd ? (
                            <>
                              {usd(r.adeudo.usd)}
                              <div className={r.adeudo.vencido_usd ? `${styles.muted} ${styles.red}` : styles.muted}>
                                {mxn(r.adeudo.mxn)}
                                {r.adeudo.vencido_usd ? ' · vencido' : ''}
                              </div>
                            </>
                          ) : (
                            '—'
                          )}
                        </td>
                        <td>
                          {r.token ? (
                            <>
                              {r.token.tarjeta ?? 'tarjeta'}
                              <div className={styles.muted}>{r.token.contrato_origen === r.contrato ? 'este contrato' : `de ${r.token.contrato_origen ?? '—'}`}</div>
                            </>
                          ) : (
                            <span className={styles.muted}>—</span>
                          )}
                        </td>
                      </tr>
                      {open === r.contract_id ? (
                        <tr className={styles.detail}>
                          <td colSpan={selectable ? 10 : 9}>
                            <RowDetail r={r} motivos={data.motivos} />
                          </td>
                        </tr>
                      ) : null}
                    </Fragment>
                  ))}
                </tbody>
              </table>
              {data.rows.length === 0 ? <p className={styles.muted} style={{ padding: 12 }}>Sin contratos con estos filtros.</p> : null}
            </div>
            <div className={styles.pager}>
              <button type="button" className={styles.button} disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
                ‹ Anterior
              </button>
              <span className={styles.muted}>
                {n(data.total)} contratos · {mxn(data.total_mxn)} · página {page} de {pages}
              </span>
              <button type="button" className={styles.button} disabled={page >= pages} onClick={() => setPage((p) => p + 1)}>
                Siguiente ›
              </button>
            </div>
          </div>

          <div className={styles.card}>
            <p className={styles.note}>
              <b>Cómo se calcula.</b> Fecha del cobro: {fd(data.fecha_cobro)}. Se agrupa por año (no por servicio). <b>Corriente</b>: no debe nada con vigencia anterior al mes y su
              anualidad del año empieza en el mes. <b>Anticipado</b>: no debe nada hasta el fin del mes y se cobra solo la siguiente anualidad (dentro de los 300 días que muestra el portal). Importe de NetSuite + 16% de IVA × tipo de cambio USD de NetSuite del día ({data.tc_usd}) menos 1 peso por domiciliación ({data.tc_domiciliacion}), en
              corriente y anticipado; en meses futuros es una proyección con el tipo de cambio de hoy. BSCU con precio fijo usa 17.04. Al cobrar se recalcula todo y no se cobra un
              contrato con un cobro domiciliado aprobado o en proceso en los últimos 30 días. Las partidas ya pagadas
              en el portal y aún no aplicadas en NetSuite no se vuelven a cobrar. La tarjeta debe estar en la misma cuenta de MercadoPago de la subsidiaria del contrato (Cryo-Cell y
              FCells comparten cuenta) y haberse dado de alta con el flujo actual. Adeudo al mes: lo abierto con vigencia hasta el fin del mes, con IVA y moratorio cuando el portal lo suma.
            </p>
          </div>
        </>
      ) : null}
      {charging && data ? <ChargeModal rows={[...sel.values()]} month={data.month} onClose={() => setCharging(false)} onDone={onCharged} /> : null}
    </AppShell>
  );
}
