import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { AppShell } from '../components/layout/AppShell';
import { LoadingState } from '../components/common/LoadingState';
import { ErrorState } from '../components/common/ErrorState';
import { entityColumns } from '../config/entityColumns';
import { useEntityRecord } from '../hooks/useEntityRecord';
import { useContractDossier } from '../hooks/useContractDossier';
import { useEntities } from '../hooks/useEntities';
import type { ReportEntityKey } from '../api/types';
import { formatCellValue, humanizeKey } from '../utils/format';
import { ContractDossierView } from '../components/reports/ContractDossierView';
import { NotasCobranzaSection } from '../components/reports/NotasCobranzaSection';
import { NetSuiteNotesSection } from '../components/reports/NetSuiteNotesSection';
import { NotFoundPage } from './NotFoundPage';
import { fetchEstadoCuentaPdf } from '../api/reportsApi';
import { useApiToken } from '../auth/useApiToken';
import styles from './ReportDetailPage.module.css';

function isValidEntityKey(key: string | undefined): key is ReportEntityKey {
  return Boolean(key) && Object.prototype.hasOwnProperty.call(entityColumns, key as string);
}

export function ReportDetailPage() {
  const { entityKey: rawEntityKey, id: rawId } = useParams<{ entityKey: string; id: string }>();
  const [showRaw, setShowRaw] = useState(false);
  const { getAccessToken } = useApiToken();
  const [isDownloadingEstadoCuenta, setIsDownloadingEstadoCuenta] = useState(false);
  const [estadoCuentaError, setEstadoCuentaError] = useState<string | null>(null);

  const isValid = isValidEntityKey(rawEntityKey) && Boolean(rawId);
  const entityKey = (isValid ? rawEntityKey : 'customers') as ReportEntityKey;
  const id = rawId ?? '';
  const config = entityColumns[entityKey];
  // Contracts get a richer dossier view (resolved names, services, annuities) instead of the
  // generic key-value grid every other entity uses.
  const isContract = isValid && entityKey === 'contracts';
  // Contratos through cobranza access only: the contract and its estado de cuenta, nothing else.
  const { data: entitiesResult } = useEntities();
  const contractsLimited = Boolean(entitiesResult?.contractsLimited);

  const genericRecord = useEntityRecord(entityKey, id, { enabled: isValid && !isContract });
  const dossierRecord = useContractDossier(id, { enabled: isContract });
  const { data: genericData, isLoading: genericLoading, isError: genericIsError, error: genericError, refetch: genericRefetch } = genericRecord;
  const { data: dossierData, isLoading: dossierLoading, isError: dossierIsError, error: dossierError, refetch: dossierRefetch } = dossierRecord;

  const isLoading = isContract ? dossierLoading : genericLoading;
  const isError = isContract ? dossierIsError : genericIsError;
  const error = isContract ? dossierError : genericError;
  const refetch = isContract ? dossierRefetch : genericRefetch;

  if (!isValid) {
    return <NotFoundPage />;
  }

  const fields = genericData
    ? Object.entries(genericData).filter(([key]) => key !== 'raw_data')
    : [];

  // Contracts: "Contratos · 138805 / MX-CC-2026-000145-1 / BCN011679-2" - id, NetSuite name, and
  // the legacy CryoCell folio (custrecord_cryo_contratosistemaanterior), when each is available.
  const titleParts = [config.label, id];
  if (isContract && dossierData) {
    if (dossierData.contract.name) titleParts.push(dossierData.contract.name);
    if (dossierData.contract.folio_sistema_anterior) titleParts.push(dossierData.contract.folio_sistema_anterior);
  }
  const title = `${titleParts[0]} · ${titleParts.slice(1).join(' / ')}`;

  async function handleDownloadEstadoCuenta() {
    setIsDownloadingEstadoCuenta(true);
    setEstadoCuentaError(null);
    // Opened synchronously, in the same tick as the click, so it isn't blocked as a popup - the
    // PDF is fetched (it needs an Authorization header, so a plain <a href> can't reach it
    // directly) and handed to this already-open tab once ready, rather than opening a new tab
    // only after the async fetch resolves.
    const tab = window.open('', '_blank');
    try {
      const token = await getAccessToken();
      const blob = await fetchEstadoCuentaPdf(token, id);
      const url = URL.createObjectURL(blob);
      if (tab) {
        tab.location.href = url;
      } else {
        window.location.href = url;
      }
    } catch (error) {
      tab?.close();
      setEstadoCuentaError(error instanceof Error ? error.message : 'No se pudo generar el estado de cuenta.');
    } finally {
      setIsDownloadingEstadoCuenta(false);
    }
  }

  return (
    <AppShell breadcrumbs={[{ label: 'Reportes', to: '/' }, { label: config.label, to: `/reports/${entityKey}` }, { label: id }]}>
      <Link to={`/reports/${entityKey}`} className={styles.backLink}>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <polyline points="15 18 9 12 15 6" />
        </svg>
        Volver a {config.label}
      </Link>
      <div className={styles.heading}>
        <h1 className={styles.title}>{title}</h1>
        {entityKey === 'vendors' ? (
          <Link to={`/reports/vendor-transactions?vendorId=${encodeURIComponent(id)}`} className={styles.transactionsLink}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <line x1="8" y1="6" x2="21" y2="6" />
              <line x1="8" y1="12" x2="21" y2="12" />
              <line x1="8" y1="18" x2="21" y2="18" />
              <line x1="3" y1="6" x2="3.01" y2="6" />
              <line x1="3" y1="12" x2="3.01" y2="12" />
              <line x1="3" y1="18" x2="3.01" y2="18" />
            </svg>
            Ver transacciones
          </Link>
        ) : null}
        {isContract && dossierData ? (
          <button type="button" className={styles.transactionsLink} onClick={handleDownloadEstadoCuenta} disabled={isDownloadingEstadoCuenta}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <rect x="3" y="4" width="18" height="16" rx="2" />
              <line x1="3" y1="9" x2="21" y2="9" />
              <line x1="7" y1="13" x2="17" y2="13" />
              <line x1="7" y1="17" x2="13" y2="17" />
            </svg>
            {isDownloadingEstadoCuenta ? 'Generando...' : 'Ver Estado de Cuenta'}
          </button>
        ) : null}
      </div>
      {estadoCuentaError ? <p className={styles.errorNote}>{estadoCuentaError}</p> : null}
      {isLoading ? <LoadingState label="Cargando registro..." /> : null}
      {isError ? (
        <ErrorState
          message={error instanceof Error ? error.message : 'No se pudo cargar el registro.'}
          onRetry={() => refetch()}
        />
      ) : null}
      {isContract && dossierData ? (
        <>
          <ContractDossierView dossier={dossierData} readOnly={contractsLimited} />
          {contractsLimited ? null : (
            <>
              <div className={styles.notasSection}>
                <NetSuiteNotesSection contractId={id} />
              </div>
              <div className={styles.notasSection}>
                <NotasCobranzaSection contractId={id} />
              </div>
            </>
          )}
        </>
      ) : null}
      {!isContract && genericData ? (
        <>
          <div className={styles.card}>
            <div className={styles.grid}>
              {fields.map(([key, value]) => (
                <div className={styles.field} key={key}>
                  <p className={styles.fieldLabel}>{humanizeKey(key)}</p>
                  <p className={styles.fieldValue}>{formatCellValue(value)}</p>
                </div>
              ))}
            </div>
          </div>
          <div className={styles.rawSection}>
            <button
              type="button"
              className={styles.rawToggle}
              onClick={() => setShowRaw((value) => !value)}
              aria-expanded={showRaw}
            >
              <svg
                className={`${styles.chevron} ${showRaw ? styles.chevronOpen : ''}`}
                width="12"
                height="12"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.5"
                aria-hidden="true"
              >
                <polyline points="9 18 15 12 9 6" />
              </svg>
              Datos completos (JSON)
            </button>
            {showRaw ? <pre className={styles.rawContent}>{JSON.stringify(genericData.raw_data, null, 2)}</pre> : null}
          </div>
        </>
      ) : null}
    </AppShell>
  );
}
