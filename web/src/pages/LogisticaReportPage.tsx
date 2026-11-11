import { useMemo, useState } from 'react';
import { AppShell } from '../components/layout/AppShell';
import { LoadingState } from '../components/common/LoadingState';
import { ErrorState } from '../components/common/ErrorState';
import { EmptyState } from '../components/common/EmptyState';
import { SimpleTable } from '../components/table/SimpleTable';
import type { SimpleColumn } from '../components/table/SimpleTable';
import { Pagination } from '../components/table/Pagination';
import { PostventaByMonthChart } from '../components/charts/PostventaByMonthChart';
import { PostventaByAsuntoChart } from '../components/charts/PostventaByAsuntoChart';
import { PostventaByOwnerChart } from '../components/charts/PostventaByOwnerChart';
import { PostventaResueltosByMonthChart } from '../components/charts/PostventaResueltosByMonthChart';
import chartStyles from '../components/charts/charts.module.css';
import { useLogisticaReport, useLogisticaReportOptions, useLogisticaTickets } from '../hooks/useLogisticaReport';
import { fetchLogisticaExportCsv } from '../api/reportsApi';
import { useApiToken } from '../auth/useApiToken';
import { downloadBlob } from '../utils/downloadBlob';
import { formatDateTime } from '../utils/format';
import type { PostventaEstado, PostventaTicketRow } from '../api/types';
import styles from './CommissionsPage.module.css';
import tileStyles from './PostventaReportPage.module.css';

const countFormatter = new Intl.NumberFormat('es-MX');
const formatCount = (v: number) => countFormatter.format(v);
const PAGE_SIZE = 25;

/** Local-time YYYY-MM-DD (not toISOString, which is UTC and can roll over to tomorrow in the evening). */
function toDateOnly(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

// Opens year to date (Jan 1 -> today), same as Postventa; either bound can be cleared for all-time.
const YEAR_START = toDateOnly(new Date(new Date().getFullYear(), 0, 1));
const TODAY = toDateOnly(new Date());

const ESTADO_RESUMEN_LABELS: Record<PostventaEstado, string> = {
  nuevo: 'Nuevo',
  enProceso: 'En Proceso',
  cerrado: 'Cerrado',
  resuelto: 'Resuelto',
};

/** "<Solicitante> - <MARCA> - <Tipo>[ - <Zona>] - Solicitud de Logística" (see titleSegments on the API). */
function titlePart(title: string | null, index: number): string {
  return (title ?? '').split(' - ')[index]?.trim() || '—';
}

/**
 * Reporte de tickets de Logística - the Postventa report (PostventaReportPage.tsx) over the Zammad
 * "Operaciones::Logística" group: same four status tiles, by-month / by-agent / resolved-by-month
 * charts, detail grid and CSV. "Por tipo de solicitud" replaces "Por asunto" (Logística tickets
 * have no asunto - the tipo comes from the title), and the marca filter replaces empresa. Gated by
 * the 'logistica_reporte' grant on the API.
 */
export function LogisticaReportPage() {
  const [dateFrom, setDateFrom] = useState(YEAR_START);
  const [dateTo, setDateTo] = useState(TODAY);
  const [ownerId, setOwnerId] = useState('');
  const [marca, setMarca] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(PAGE_SIZE);
  const [isExporting, setIsExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const { getAccessToken } = useApiToken();

  const filters = useMemo(
    () => ({ dateFrom: dateFrom || undefined, dateTo: dateTo || undefined, ownerId: ownerId || undefined, marca: marca || undefined }),
    [dateFrom, dateTo, ownerId, marca],
  );

  const optionsQuery = useLogisticaReportOptions();
  const { data, isLoading, isError, error, refetch } = useLogisticaReport(filters);
  const ticketsQuery = useLogisticaTickets({ ...filters, page, pageSize });

  function handleFilterChange(setter: (value: string) => void, value: string) {
    setter(value);
    setPage(1);
  }

  function handlePageSizeChange(nextPageSize: number) {
    setPageSize(nextPageSize);
    setPage(1);
  }

  async function handleExport() {
    setIsExporting(true);
    setExportError(null);
    try {
      const token = await getAccessToken();
      const blob = await fetchLogisticaExportCsv(token, filters);
      downloadBlob(blob, 'logistica-tickets.csv');
    } catch (err) {
      setExportError(err instanceof Error ? err.message : 'No se pudo exportar el CSV.');
    } finally {
      setIsExporting(false);
    }
  }

  const columns: SimpleColumn<PostventaTicketRow>[] = [
    { key: 'number', header: 'Número', render: (r) => r.number || '—' },
    { key: 'marca', header: 'Marca', render: (r) => titlePart(r.title, 1) },
    { key: 'tipo', header: 'Tipo de Solicitud', render: (r) => titlePart(r.title, 2) },
    { key: 'solicitante', header: 'Solicitante', render: (r) => titlePart(r.title, 0) },
    { key: 'estado_resumen', header: 'Estatus', render: (r) => ESTADO_RESUMEN_LABELS[r.estado_resumen] },
    { key: 'owner_name', header: 'Dueño', render: (r) => r.owner_name || '—' },
    { key: 'created_at_zammad', header: 'Fecha de Creación', render: (r) => formatDateTime(r.created_at_zammad) },
    { key: 'first_response_at_zammad', header: 'Fecha de Primera Atención', render: (r) => formatDateTime(r.first_response_at_zammad) },
    { key: 'close_at_zammad', header: 'Fecha de Cierre', render: (r) => formatDateTime(r.close_at_zammad) },
  ];

  const summary = data?.summary;

  return (
    <AppShell breadcrumbs={[{ label: 'Reportes', to: '/' }, { label: 'Logística', to: '/reports/logistica' }, { label: 'Reporte de tickets' }]}>
      <div className={styles.heading}>
        <div>
          <h1 className={styles.title}>Logística · Reporte de tickets</h1>
          <p className={styles.subtitle}>Tickets de Logística (Zammad), por estatus.</p>
        </div>
        <div className={styles.actions}>
          <button type="button" className={styles.actionButton} onClick={handleExport} disabled={isExporting}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <path d="M12 3v12" />
              <path d="M7 10l5 5 5-5" />
              <path d="M4 20h16" />
            </svg>
            {isExporting ? 'Exportando...' : 'Exportar CSV'}
          </button>
        </div>
      </div>
      {exportError ? <p className={styles.exportError}>{exportError}</p> : null}

      <div className={styles.filters}>
        <input
          type="date"
          className={styles.select}
          value={dateFrom}
          max={dateTo || undefined}
          onChange={(event) => handleFilterChange(setDateFrom, event.target.value)}
          aria-label="Desde"
        />
        <input
          type="date"
          className={styles.select}
          value={dateTo}
          min={dateFrom || undefined}
          onChange={(event) => handleFilterChange(setDateTo, event.target.value)}
          aria-label="Hasta"
        />
        <select className={styles.select} value={ownerId} onChange={(event) => handleFilterChange(setOwnerId, event.target.value)} aria-label="Filtrar por dueño">
          <option value="">Todos los dueños</option>
          {(optionsQuery.data?.owners ?? []).map((owner) => (
            <option key={owner.owner_id} value={owner.owner_id}>
              {owner.owner_name}
            </option>
          ))}
        </select>
        <select className={styles.select} value={marca} onChange={(event) => handleFilterChange(setMarca, event.target.value)} aria-label="Filtrar por marca">
          <option value="">Todas las marcas</option>
          {(optionsQuery.data?.marcas ?? []).map((m) => (
            <option key={m} value={m}>
              {m}
            </option>
          ))}
        </select>
      </div>

      {isLoading && !data ? <LoadingState label="Cargando reporte de logística..." /> : null}
      {isError ? (
        <ErrorState message={error instanceof Error ? error.message : 'No se pudo cargar el reporte de logística.'} onRetry={() => refetch()} />
      ) : null}

      {summary ? (
        <div className={tileStyles.grid}>
          <div className={`${tileStyles.tile} ${tileStyles.nuevo}`}>
            <p className={tileStyles.value}>{formatCount(summary.nuevos)}</p>
            <p className={tileStyles.label}>Nuevos</p>
            <p className={tileStyles.hint}>Sin dueño asignado</p>
          </div>
          <div className={`${tileStyles.tile} ${tileStyles.enProceso}`}>
            <p className={tileStyles.value}>{formatCount(summary.enProceso)}</p>
            <p className={tileStyles.label}>En Proceso</p>
            <p className={tileStyles.hint}>Con dueño, aún abiertos</p>
          </div>
          <div className={`${tileStyles.tile} ${tileStyles.cerrado}`}>
            <p className={tileStyles.value}>{formatCount(summary.cerrados)}</p>
            <p className={tileStyles.label}>Cerrados</p>
          </div>
          <div className={`${tileStyles.tile} ${tileStyles.resuelto}`}>
            <p className={tileStyles.value}>{formatCount(summary.resueltos)}</p>
            <p className={tileStyles.label}>Resueltos</p>
          </div>
        </div>
      ) : null}

      {data ? (
        <div className={tileStyles.chartStack}>
          <div className={chartStyles.chartCard}>
            <h2 className={styles.title} style={{ fontSize: 18 }}>
              Tickets por mes
            </h2>
            <p className={styles.subtitle}>Tickets de Logística por mes de creación, por estatus.</p>
            {data.byMonth.length === 0 ? (
              <EmptyState message="No hay tickets de Logística en este periodo." />
            ) : (
              <PostventaByMonthChart rows={data.byMonth} formatValue={formatCount} />
            )}
          </div>

          <div className={chartStyles.chartCard}>
            <h2 className={styles.title} style={{ fontSize: 18 }}>
              Tickets por Agente
            </h2>
            <p className={styles.subtitle}>Tickets de Logística por agente asignado, por estatus, en el periodo seleccionado.</p>
            {data.byOwner.length === 0 ? (
              <EmptyState message="No hay tickets de Logística en este periodo." />
            ) : (
              <PostventaByOwnerChart rows={data.byOwner} formatValue={formatCount} />
            )}
          </div>

          <div className={chartStyles.chartCard}>
            <h2 className={styles.title} style={{ fontSize: 18 }}>
              Tickets por Tipo de Solicitud
            </h2>
            <p className={styles.subtitle}>Tickets de Logística por tipo de solicitud y agente, en el periodo seleccionado.</p>
            {data.byAsunto.length === 0 ? (
              <EmptyState message="No hay tickets de Logística en este periodo." />
            ) : (
              <PostventaByAsuntoChart rows={data.byAsunto} formatValue={formatCount} />
            )}
          </div>

          <div className={chartStyles.chartCard}>
            <h2 className={styles.title} style={{ fontSize: 18 }}>
              Tickets Resueltos por Mes
            </h2>
            <p className={styles.subtitle}>Tickets de Logística marcados como Resueltos, por mes de su fecha de resolución.</p>
            {data.resueltosByMonth.length === 0 ? (
              <EmptyState message="No hay tickets resueltos en este periodo." />
            ) : (
              <PostventaResueltosByMonthChart rows={data.resueltosByMonth} formatValue={formatCount} />
            )}
          </div>

          <div className={chartStyles.chartCard}>
            <h2 className={styles.title} style={{ fontSize: 18 }}>
              Detalle
            </h2>
            {ticketsQuery.data ? <p className={styles.subtitle}>{formatCount(ticketsQuery.data.total)} tickets en el periodo.</p> : null}
            {ticketsQuery.isLoading ? <LoadingState label="Cargando tickets..." /> : null}
            {ticketsQuery.isError ? (
              <ErrorState
                message={ticketsQuery.error instanceof Error ? ticketsQuery.error.message : 'No se pudieron cargar los tickets.'}
                onRetry={() => ticketsQuery.refetch()}
              />
            ) : null}
            {!ticketsQuery.isLoading && !ticketsQuery.isError && ticketsQuery.data ? (
              ticketsQuery.data.data.length > 0 ? (
                <>
                  <SimpleTable columns={columns} rows={ticketsQuery.data.data} getRowKey={(row) => String(row.id)} />
                  <Pagination
                    page={ticketsQuery.data.page}
                    pageSize={ticketsQuery.data.pageSize}
                    total={ticketsQuery.data.total}
                    totalPages={ticketsQuery.data.totalPages}
                    onPageChange={setPage}
                    onPageSizeChange={handlePageSizeChange}
                  />
                </>
              ) : (
                <EmptyState message="No hay tickets de Logística en este periodo." />
              )
            ) : null}
          </div>
        </div>
      ) : null}
    </AppShell>
  );
}
