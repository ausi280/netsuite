import { useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { AppShell } from '../components/layout/AppShell';
import { ReportToolbar } from '../components/table/ReportToolbar';
import { ReportTable } from '../components/table/ReportTable';
import { Pagination } from '../components/table/Pagination';
import { LoadingState } from '../components/common/LoadingState';
import { ErrorState } from '../components/common/ErrorState';
import { EmptyState } from '../components/common/EmptyState';
import { CONTRACT_FACTURA_COLUMNS, entityColumns, getIdColumnKey, getSubsidiaryColumnKey } from '../config/entityColumns';
import { PARTIDA_STATUS_LABELS } from '../config/labels';
import { useEntities } from '../hooks/useEntities';
import { useEntityRows } from '../hooks/useEntityRows';
import { useSubsidiaryOptions } from '../hooks/useSubsidiaryOptions';
import { fetchEntityExportCsv } from '../api/reportsApi';
import { useApiToken } from '../auth/useApiToken';
import { downloadBlob } from '../utils/downloadBlob';
import type { ReportEntityKey, ReportRow, SortDir } from '../api/types';
import { NotFoundPage } from './NotFoundPage';
import styles from './ReportPage.module.css';

const DEFAULT_PAGE_SIZE = 25;

function isValidEntityKey(key: string | undefined): key is ReportEntityKey {
  return Boolean(key) && Object.prototype.hasOwnProperty.call(entityColumns, key as string);
}

export function ReportPage() {
  const { entityKey: rawEntityKey } = useParams<{ entityKey: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();

  const isValid = isValidEntityKey(rawEntityKey);
  // Falls back to a placeholder key when invalid purely so hooks below are always called in the
  // same order every render (Rules of Hooks) - the query itself is disabled via `enabled: isValid`,
  // and we render <NotFoundPage /> below regardless of anything this fallback would have fetched.
  const entityKey = (isValid ? rawEntityKey : 'customers') as ReportEntityKey;
  const config = entityColumns[entityKey];

  const page = Math.max(1, Number(searchParams.get('page')) || 1);
  const pageSize = Number(searchParams.get('pageSize')) || DEFAULT_PAGE_SIZE;
  const search = searchParams.get('search') ?? '';
  const sortBy = searchParams.get('sortBy') ?? config.defaultSort?.sortBy ?? '';
  const sortDir: SortDir = searchParams.get('sortDir') === 'desc' ? 'desc' : searchParams.get('sortDir') === 'asc' ? 'asc' : config.defaultSort?.sortDir ?? 'asc';
  const isPartidas = entityKey === 'partidas';
  const estatus = isPartidas ? searchParams.get('estatus') ?? '' : '';
  const isVendorTransactions = entityKey === 'vendor-transactions';
  const vendorId = isVendorTransactions ? searchParams.get('vendorId') ?? '' : '';
  const isContracts = entityKey === 'contracts';
  // Otros Contratos (its own Fecha), Contratos and Contratos FCells (Fecha de alta) have a date-range filter.
  const hasDateRangeFilter = entityKey === 'otros-contratos' || entityKey === 'fcells-contratos' || isContracts;
  const dateFrom = hasDateRangeFilter ? searchParams.get('dateFrom') ?? '' : '';
  const dateTo = hasDateRangeFilter ? searchParams.get('dateTo') ?? '' : '';
  // Contratos-only: saldo inicial filter + the "factura inicial" columns, same as Reporte Contratos.
  const saldoInicial = isContracts ? searchParams.get('saldoInicial') ?? '' : '';
  const showFactura = isContracts && searchParams.get('factura') === '1';
  const subsidiaryColumn = getSubsidiaryColumnKey(entityKey);
  // vendor-transactions' subsidiary comes from the joined vendor (netsuite_vendors.subsidiary),
  // not a plain column on netsuite_vendor_transactions itself, so it has no format:'subsidiary'
  // column config for getSubsidiaryColumnKey to find - it's special-cased on here instead.
  const hasSubsidiaryFilter = Boolean(subsidiaryColumn) || isVendorTransactions;
  const subsidiary = hasSubsidiaryFilter ? (searchParams.get('subsidiary') ?? '').split(',').filter(Boolean) : [];

  const {
    data,
    isLoading,
    isError,
    error,
    refetch,
  } = useEntityRows(
    entityKey,
    { page, pageSize, search, sortBy, sortDir, subsidiary, estatus, vendorId, dateFrom, dateTo, saldoInicial, factura: showFactura },
    { enabled: isValid },
  );

  const { data: subsidiaryOptions } = useSubsidiaryOptions(entityKey, { enabled: isValid && hasSubsidiaryFilter });
  // 'contracts' access alone no longer implies commissions access - canAccessCommissions is the
  // authoritative "contracts AND commissions (or self-vendedor)" check (see resolveCanAccessCommissions
  // in controller.ts), so the "Ver comisiones" link below only shows when it's actually reachable.
  const { data: entitiesResult } = useEntities();
  const canAccessCommissions = Boolean(entitiesResult?.canAccessCommissions);
  const canAccessCobranzaCommissions = Boolean(entitiesResult?.canAccessCobranzaCommissions);
  // Contratos through cobranza access only: list + contract view, no export / factura / other reports.
  const contractsLimited = isContracts && Boolean(entitiesResult?.contractsLimited);
  const { getAccessToken } = useApiToken();
  const [isExporting, setIsExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);

  if (!isValid) {
    return <NotFoundPage />;
  }

  function updateParams(updates: Record<string, string | null>) {
    const next = new URLSearchParams(searchParams);
    for (const [key, value] of Object.entries(updates)) {
      if (value === null || value === '') {
        next.delete(key);
      } else {
        next.set(key, value);
      }
    }
    setSearchParams(next);
  }

  function handleSearchChange(value: string) {
    updateParams({ search: value || null, page: '1' });
  }

  function handleSubsidiaryChange(ids: string[]) {
    updateParams({ subsidiary: ids.length > 0 ? ids.join(',') : null, page: '1' });
  }

  function handleEstatusChange(value: string) {
    updateParams({ estatus: value || null, page: '1' });
  }

  function handleSaldoInicialChange(value: string) {
    updateParams({ saldoInicial: value || null, page: '1' });
  }

  function handleDateRangeChange(range: { from: string; to: string }) {
    updateParams({ dateFrom: range.from || null, dateTo: range.to || null, page: '1' });
  }

  function handleSortChange(columnKey: string) {
    const def = config.defaultSort;

    if (sortBy !== columnKey) {
      updateParams({ sortBy: columnKey, sortDir: 'asc', page: '1' });
      return;
    }

    if (sortDir === 'asc') {
      updateParams({ sortDir: 'desc', page: '1' });
      return;
    }

    // Currently descending on this column. When this column IS the entity default sorted
    // descending, "reset to default" would be a visual no-op, so toggle back to ascending
    // instead - the cycle still always lands on the default (desc) as its resting state.
    if (def && def.sortBy === columnKey && def.sortDir === 'desc') {
      updateParams({ sortDir: 'asc', page: '1' });
      return;
    }

    if (def) {
      updateParams({ sortBy: def.sortBy, sortDir: def.sortDir, page: '1' });
    } else {
      updateParams({ sortDir: 'asc', page: '1' });
    }
  }

  function handlePageChange(nextPage: number) {
    updateParams({ page: String(nextPage) });
  }

  function handlePageSizeChange(nextPageSize: number) {
    updateParams({ pageSize: String(nextPageSize), page: '1' });
  }

  function handleRowClick(row: ReportRow) {
    const id = row[getIdColumnKey(entityKey)];
    if (id !== undefined && id !== null && id !== '') {
      navigate(`/reports/${entityKey}/${id}`);
    }
  }

  async function handleExport() {
    setIsExporting(true);
    setExportError(null);
    try {
      const token = await getAccessToken();
      const blob = await fetchEntityExportCsv(token, entityKey, {
        search,
        sortBy,
        sortDir,
        subsidiary,
        estatus,
        vendorId,
        dateFrom,
        dateTo,
        saldoInicial,
        factura: showFactura,
      });
      downloadBlob(blob, `${entityKey}.csv`);
    } catch (error) {
      setExportError(error instanceof Error ? error.message : 'No se pudo exportar el CSV.');
    } finally {
      setIsExporting(false);
    }
  }

  const columns = showFactura
    ? config.columns.flatMap((column) => (column.key === 'custrecord_cryo_finicio' ? [column, ...CONTRACT_FACTURA_COLUMNS] : [column]))
    : config.columns;

  const numberFormatter = new Intl.NumberFormat('es-MX');
  const totalLabel = data ? `${numberFormatter.format(data.total)} registros` : '';

  return (
    <AppShell breadcrumbs={[{ label: 'Reportes', to: '/' }, { label: config.label }]}>
      <div className={styles.heading}>
        <h1 className={styles.title}>{config.label}</h1>
        {entityKey === 'partidas' ? (
          <Link to="/reports/partidas/graphs" className={styles.graphsLink}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <line x1="12" y1="20" x2="12" y2="10" />
              <line x1="18" y1="20" x2="18" y2="4" />
              <line x1="6" y1="20" x2="6" y2="16" />
            </svg>
            Ver gráficos
          </Link>
        ) : null}
        {entityKey === 'zammad-tickets' ? (
          <Link to="/reports/zammad-tickets/graphs" className={styles.graphsLink}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <line x1="12" y1="20" x2="12" y2="10" />
              <line x1="18" y1="20" x2="18" y2="4" />
              <line x1="6" y1="20" x2="6" y2="16" />
            </svg>
            Ver gráficos
          </Link>
        ) : null}
        {entityKey === 'partidas' ? (
          <Link to="/reports/cuentas" className={styles.graphsLink}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <rect x="3" y="4" width="18" height="16" rx="2" />
              <line x1="3" y1="10" x2="21" y2="10" />
              <line x1="8" y1="15" x2="12" y2="15" />
            </svg>
            Ver cuentas
          </Link>
        ) : null}
        {entityKey === 'partidas' && canAccessCobranzaCommissions ? (
          <Link to="/reports/cobranza-comisiones" className={styles.graphsLink}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <line x1="12" y1="1" x2="12" y2="23" />
              <path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6" />
            </svg>
            Ver comisiones de cobranza
          </Link>
        ) : null}
        {entityKey === 'contracts' && canAccessCommissions ? (
          <Link to="/reports/contracts/commissions" className={styles.graphsLink}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <line x1="12" y1="1" x2="12" y2="23" />
              <path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6" />
            </svg>
            Ver comisiones
          </Link>
        ) : null}
        {entityKey === 'contracts' && !contractsLimited ? (
          <Link to="/reports/notas" className={styles.graphsLink}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <path d="M4 4h16v12H7l-3 3V4z" />
              <line x1="8" y1="9" x2="16" y2="9" />
              <line x1="8" y1="13" x2="13" y2="13" />
            </svg>
            Ver notas
          </Link>
        ) : null}
        {entityKey === 'contracts' && !contractsLimited ? (
          <Link to="/reports/colombia-renovaciones" className={styles.graphsLink}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <path d="M21 12a9 9 0 1 1-3-6.7" />
              <path d="M21 3v6h-6" />
            </svg>
            Ver renovaciones Colombia
          </Link>
        ) : null}
        {entityKey === 'contracts' && !contractsLimited ? (
          <Link to="/reports/contratos-report" className={styles.graphsLink}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <rect x="3" y="4" width="18" height="16" rx="2" />
              <line x1="3" y1="9" x2="21" y2="9" />
              <line x1="7" y1="13" x2="7" y2="13.01" />
              <line x1="11" y1="13" x2="17" y2="13" />
            </svg>
            Ver Reporte Contratos
          </Link>
        ) : null}
        {isVendorTransactions && vendorId ? (
          <Link to="/reports/vendor-transactions" className={styles.graphsLink}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
            Quitar filtro de proveedor
          </Link>
        ) : null}
      </div>
      <ReportToolbar
        initialSearch={search}
        onSearchChange={handleSearchChange}
        totalLabel={totalLabel}
        subsidiaryFilter={
          hasSubsidiaryFilter
            ? { value: subsidiary, options: subsidiaryOptions ?? [], onChange: handleSubsidiaryChange }
            : undefined
        }
        statusFilter={
          isPartidas
            ? {
                value: estatus,
                options: Object.entries(PARTIDA_STATUS_LABELS).map(([value, label]) => ({ value, label })),
                onChange: handleEstatusChange,
                ariaLabel: 'Filtrar por estatus',
                allLabel: 'Todos los estatus',
              }
            : isContracts
              ? {
                  value: saldoInicial,
                  options: [
                    { value: 'no', label: 'Saldo inicial: No' },
                    { value: 'si', label: 'Saldo inicial: Sí (solo anualidades)' },
                  ],
                  onChange: handleSaldoInicialChange,
                  ariaLabel: 'Filtrar por saldo inicial',
                  allLabel: 'Saldo inicial: Todos',
                }
              : undefined
        }
        dateRangeFilter={hasDateRangeFilter ? { from: dateFrom, to: dateTo, onChange: handleDateRangeChange } : undefined}
        onExport={contractsLimited ? undefined : handleExport}
        isExporting={isExporting}
      />
      {isContracts && !contractsLimited ? (
        <label className={styles.facturaToggle}>
          <input type="checkbox" checked={showFactura} onChange={(event) => updateParams({ factura: event.target.checked ? '1' : null })} />
          Mostrar factura inicial (cuota de procesamiento)
        </label>
      ) : null}
      {exportError ? (
        <ErrorState message={exportError} onRetry={() => handleExport()} />
      ) : null}
      {isLoading ? <LoadingState label={`Cargando ${config.label.toLowerCase()}...`} /> : null}
      {isError ? (
        <ErrorState
          message={error instanceof Error ? error.message : 'No se pudieron cargar los registros.'}
          onRetry={() => refetch()}
        />
      ) : null}
      {!isLoading && !isError && data ? (
        data.data.length > 0 ? (
          <>
            <ReportTable
              columns={columns}
              rows={data.data}
              sortBy={sortBy}
              sortDir={sortDir}
              onSortChange={handleSortChange}
              onRowClick={handleRowClick}
            />
            <Pagination
              page={data.page}
              pageSize={data.pageSize}
              total={data.total}
              totalPages={data.totalPages}
              onPageChange={handlePageChange}
              onPageSizeChange={handlePageSizeChange}
            />
          </>
        ) : (
          <EmptyState message="No hay registros que coincidan con la búsqueda." />
        )
      ) : null}
    </AppShell>
  );
}
