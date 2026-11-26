import { useState } from 'react';
import { AppShell } from '../components/layout/AppShell';
import { SimpleTable } from '../components/table/SimpleTable';
import type { SimpleColumn } from '../components/table/SimpleTable';
import { LoadingState } from '../components/common/LoadingState';
import { ErrorState } from '../components/common/ErrorState';
import { EmptyState } from '../components/common/EmptyState';
import { useColombiaRenovaciones } from '../hooks/useColombiaRenovaciones';
import { fetchColombiaRenovacionesExportCsv } from '../api/reportsApi';
import { useApiToken } from '../auth/useApiToken';
import { downloadBlob } from '../utils/downloadBlob';
import { formatCurrency } from '../utils/format';
import type { ColombiaRenovacionRow } from '../api/types';
// Same date-range + summary + table layout as the Notas report.
import styles from './NotasReportPage.module.css';

/** NetSuite currency internal id for Peso Colombiano - every Colombia renewal invoice is in COP. */
const COP_CURRENCY_ID = '6';

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

function toDateInputValue(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function defaultDateFrom(): string {
  const now = new Date();
  return toDateInputValue(new Date(now.getFullYear(), now.getMonth(), 1));
}

function defaultDateTo(): string {
  return toDateInputValue(new Date());
}

/** "YYYY-MM-DD" -> "DD/MM/YYYY" without going through Date, which would shift it by the browser's UTC offset. */
function formatIsoDate(value: string | null): string {
  if (!value) return '—';
  const [year, month, day] = value.split('-');
  return `${day}/${month}/${year}`;
}

/**
 * "Renovaciones Colombia" - every Colombia (Stem and RedCord) renewal invoice in the date range,
 * one row per renewed service, with the receipt(s) that paid it. Queried live from NetSuite (see
 * api/src-ts/reporting/colombiaRenovacionesRepository.ts), so like the Notas report there's no
 * pagination here - just the invoice-date range NetSuite itself is queried with.
 */
export function ColombiaRenovacionesPage() {
  const { getAccessToken } = useApiToken();
  const [dateFrom, setDateFrom] = useState(defaultDateFrom());
  const [dateTo, setDateTo] = useState(defaultDateTo());
  const [isExporting, setIsExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);

  const { data, isLoading, isError, error, refetch } = useColombiaRenovaciones(dateFrom, dateTo);

  async function handleExport() {
    setIsExporting(true);
    setExportError(null);
    try {
      const token = await getAccessToken();
      const blob = await fetchColombiaRenovacionesExportCsv(token, dateFrom, dateTo);
      downloadBlob(blob, `renovaciones-colombia-${dateFrom}-a-${dateTo}.csv`);
    } catch (err) {
      setExportError(err instanceof Error ? err.message : 'No se pudo exportar el CSV.');
    } finally {
      setIsExporting(false);
    }
  }

  const columns: SimpleColumn<ColombiaRenovacionRow>[] = [
    { key: 'contrato', header: 'Contrato', render: (r) => r.contrato || '—' },
    { key: 'titular1_nombre', header: 'Nombre titular 1', render: (r) => r.titular1_nombre || '—' },
    { key: 'titular1_cedula', header: 'Cédula titular 1', render: (r) => r.titular1_cedula || '—' },
    { key: 'titular2_nombre', header: 'Nombre titular 2', render: (r) => r.titular2_nombre || '—' },
    { key: 'especimen', header: 'Espécimen', render: (r) => r.especimen || '—' },
    { key: 'fecha_renovacion', header: 'Fecha de realización', render: (r) => formatIsoDate(r.fecha_renovacion) },
    { key: 'fecha_inicio_vigencia', header: 'Inicio vigencia', render: (r) => formatIsoDate(r.fecha_inicio_vigencia) },
    { key: 'fecha_fin_vigencia', header: 'Fin vigencia', render: (r) => formatIsoDate(r.fecha_fin_vigencia) },
    { key: 'anios_renovar', header: 'Años a renovar', render: (r) => r.anios_renovar ?? '—' },
    { key: 'servicio_renovado', header: 'Servicio renovado', render: (r) => r.servicio_renovado || '—' },
    { key: 'valor_facturado', header: 'Valor facturado', render: (r) => formatCurrency(r.valor_facturado, COP_CURRENCY_ID) },
    { key: 'valor_pagado', header: 'Valor pagado', render: (r) => formatCurrency(r.valor_pagado, COP_CURRENCY_ID) },
    { key: 'metodo_pago', header: 'Método de pago', render: (r) => r.metodo_pago || '—' },
    { key: 'recibos', header: 'RC', render: (r) => r.recibos || '—' },
    { key: 'factura', header: 'N° Fact', render: (r) => r.factura },
    { key: 'vendedor', header: 'Vendedor', render: (r) => r.vendedor || '—' },
  ];

  const rows = data ?? [];
  const numberFormatter = new Intl.NumberFormat('es-CO');
  const totalFacturado = rows.reduce((sum, r) => sum + r.valor_facturado, 0);
  const totalPagado = rows.reduce((sum, r) => sum + r.valor_pagado, 0);

  return (
    <AppShell breadcrumbs={[{ label: 'Reportes', to: '/' }, { label: 'Contracts', to: '/reports/contracts' }, { label: 'Renovaciones Colombia' }]}>
      <div className={styles.heading}>
        <div>
          <h1 className={styles.title}>Renovaciones Colombia</h1>
          <p className={styles.subtitle}>Facturas de renovación de Stem y RedCord, por fecha de factura, con los recibos que las pagaron.</p>
        </div>
        <button type="button" className={styles.actionButton} onClick={handleExport} disabled={isExporting}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <path d="M12 3v12" />
            <path d="M7 10l5 5 5-5" />
            <path d="M4 20h16" />
          </svg>
          {isExporting ? 'Exportando...' : 'Exportar CSV'}
        </button>
      </div>
      {exportError ? <p className={styles.exportError}>{exportError}</p> : null}
      <div className={styles.dateFilters}>
        <label className={styles.dateLabel}>
          Desde
          <input
            type="date"
            className={styles.dateInput}
            value={dateFrom}
            max={dateTo}
            onChange={(event) => setDateFrom(event.target.value)}
          />
        </label>
        <label className={styles.dateLabel}>
          Hasta
          <input
            type="date"
            className={styles.dateInput}
            value={dateTo}
            min={dateFrom}
            onChange={(event) => setDateTo(event.target.value)}
          />
        </label>
      </div>
      {data ? (
        <div className={styles.summaryBar}>
          <div className={styles.summaryStat}>
            <span className={styles.summaryValue}>{numberFormatter.format(rows.length)}</span>
            <span className={styles.summaryLabel}>servicios renovados</span>
          </div>
          <div className={styles.summaryStat}>
            <span className={styles.summaryValue}>{formatCurrency(totalFacturado, COP_CURRENCY_ID)}</span>
            <span className={styles.summaryLabel}>facturado</span>
          </div>
          <div className={styles.summaryStat}>
            <span className={styles.summaryValue}>{formatCurrency(totalPagado, COP_CURRENCY_ID)}</span>
            <span className={styles.summaryLabel}>pagado</span>
          </div>
        </div>
      ) : null}
      {isLoading ? <LoadingState label="Cargando renovaciones..." /> : null}
      {isError ? <ErrorState message={error instanceof Error ? error.message : 'No se pudieron cargar las renovaciones.'} onRetry={() => refetch()} /> : null}
      {!isLoading && !isError && data ? (
        rows.length > 0 ? (
          <SimpleTable columns={columns} rows={rows} getRowKey={(row, index) => `${row.factura}-${index}`} emptyMessage="No hay renovaciones en este periodo." />
        ) : (
          <EmptyState message="No hay renovaciones en este periodo." />
        )
      ) : null}
    </AppShell>
  );
}
