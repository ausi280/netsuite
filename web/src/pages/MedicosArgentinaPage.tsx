import { Fragment, useMemo, useState } from 'react';
import { AppShell } from '../components/layout/AppShell';
import { LoadingState } from '../components/common/LoadingState';
import { ErrorState } from '../components/common/ErrorState';
import { EmptyState } from '../components/common/EmptyState';
import { useMedicosArgentina } from '../hooks/useMedicosArgentina';
import { fetchMedicosArgentinaExportCsv } from '../api/reportsApi';
import { useApiToken } from '../auth/useApiToken';
import { downloadBlob } from '../utils/downloadBlob';
import type { MedicoArMonth, MedicoArRow } from '../api/types';
import styles from './MedicosArgentinaPage.module.css';

const ars = new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 });
const int = new Intl.NumberFormat('es-AR');
const MONTHS = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];

const pad = (n: number) => String(n).padStart(2, '0');
const ymOf = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
const monthLabel = (ym: string) => `${MONTHS[Number(ym.slice(5)) - 1]} ${ym.slice(0, 4)}`;
/** "YYYY-MM-DD" -> "DD/MM/YYYY" without Date (no timezone shift). */
const dmy = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

const ALL = '';

/** Médicos Argentina: what each referring doctor earns per month (tier by contracts that month), with
 * bank data and the contracts behind it. Backend: api/src-ts/reporting/medicosArgentinaRepository.ts. */
export function MedicosArgentinaPage() {
  const now = new Date();
  const [from, setFrom] = useState(() => ymOf(new Date(now.getFullYear(), now.getMonth() - 2, 1)));
  const [to, setTo] = useState(() => ymOf(now));
  const [visitadora, setVisitadora] = useState(ALL);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [isExporting, setIsExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const { getAccessToken } = useApiToken();
  const { data, isLoading, isError, error, refetch, isFetching } = useMedicosArgentina(from, to);

  const visitadoras = useMemo(() => {
    const names = new Set<string>();
    data?.months.forEach((m) => m.medicos.forEach((d) => d.visitadora && names.add(d.visitadora)));
    return Array.from(names).sort((a, b) => a.localeCompare(b, 'es'));
  }, [data]);

  // Visitadora filter re-totals each month from the doctors that remain.
  const months: MedicoArMonth[] = useMemo(() => {
    if (!data) return [];
    if (visitadora === ALL) return data.months;
    return data.months
      .map((m) => {
        const medicos = m.medicos.filter((d) => (visitadora === '-' ? !d.visitadora : d.visitadora === visitadora));
        return { ...m, medicos, totalContratos: medicos.reduce((s, d) => s + d.contratos, 0), totalPagar: medicos.reduce((s, d) => s + d.total, 0) };
      })
      .filter((m) => m.medicos.length > 0);
  }, [data, visitadora]);

  const grand = months.reduce((acc, m) => ({ medicos: acc.medicos + m.medicos.length, contratos: acc.contratos + m.totalContratos, total: acc.total + m.totalPagar }), { medicos: 0, contratos: 0, total: 0 });

  const toggle = (key: string) =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  async function handleExport() {
    setIsExporting(true);
    setExportError(null);
    try {
      const token = await getAccessToken();
      downloadBlob(await fetchMedicosArgentinaExportCsv(token, from, to), `medicos-argentina-${from}-a-${to}.csv`);
    } catch (err) {
      setExportError(err instanceof Error ? err.message : 'No se pudo exportar el CSV.');
    } finally {
      setIsExporting(false);
    }
  }

  return (
    <AppShell breadcrumbs={[{ label: 'Reportes', to: '/' }, { label: 'Médicos Argentina' }]}>
      <div className={styles.root}>
        <header className={styles.heading}>
          <h1 className={styles.title}>Médicos Argentina</h1>
          <p className={styles.subtitle}>
            Contratos Biocells por médico / ginecólogo, por mes de la fecha de alta del contrato. La cantidad de contratos del médico en el mes define la tarifa
            de todos sus contratos de ese mes.
          </p>
        </header>

        <div className={styles.tarifas}>
          {(data?.tarifas ?? []).map((t) => (
            <span key={t.min} className={styles.tarifa}>
              {t.label}: <strong>{ars.format(t.rate)}</strong> c/u
            </span>
          ))}
        </div>

        <div className={styles.filters}>
          <label className={styles.field}>
            <span className={styles.fieldLabel}>Desde</span>
            <input type="month" className={styles.input} value={from} max={to} onChange={(e) => e.target.value && setFrom(e.target.value)} />
          </label>
          <label className={styles.field}>
            <span className={styles.fieldLabel}>Hasta</span>
            <input type="month" className={styles.input} value={to} min={from} onChange={(e) => e.target.value && setTo(e.target.value)} />
          </label>
          <label className={styles.field}>
            <span className={styles.fieldLabel}>Visitadora</span>
            <select className={styles.input} value={visitadora} onChange={(e) => setVisitadora(e.target.value)}>
              <option value={ALL}>Todas</option>
              {visitadoras.map((v) => (
                <option key={v} value={v}>
                  {v}
                </option>
              ))}
              <option value="-">Sin visitadora</option>
            </select>
          </label>
          <button type="button" className={styles.exportButton} onClick={handleExport} disabled={isExporting || !data}>
            {isExporting ? 'Exportando...' : 'Exportar CSV'}
          </button>
          {exportError ? <span className={styles.error}>{exportError}</span> : null}
        </div>

        {isLoading ? <LoadingState label="Cargando médicos..." /> : null}
        {isError ? <ErrorState message={error instanceof Error ? error.message : 'No se pudo cargar el reporte.'} onRetry={() => refetch()} /> : null}

        {data ? (
          <>
            <div className={styles.kpis}>
              <div className={styles.kpi}>
                <span className={styles.kpiValue}>{ars.format(grand.total)}</span>
                <span className={styles.kpiLabel}>Total a pagar en el periodo</span>
              </div>
              <div className={styles.kpi}>
                <span className={styles.kpiValue}>{int.format(grand.contratos)}</span>
                <span className={styles.kpiLabel}>Contratos</span>
              </div>
              <div className={styles.kpi}>
                <span className={styles.kpiValue}>{int.format(grand.medicos)}</span>
                <span className={styles.kpiLabel}>Pagos a médicos (médico × mes)</span>
              </div>
            </div>

            {months.length === 0 ? <EmptyState message="No hay contratos con médico en este periodo." /> : null}

            <div className={isFetching ? styles.fetching : undefined}>
              {months.map((m) => (
                <section key={m.month} className={styles.month}>
                  <div className={styles.monthHeader}>
                    <h2 className={styles.monthTitle}>{monthLabel(m.month)}</h2>
                    <p className={styles.monthMeta}>
                      {int.format(m.medicos.length)} médicos · {int.format(m.totalContratos)} contratos · <strong>{ars.format(m.totalPagar)}</strong>
                    </p>
                  </div>
                  <div className={styles.card}>
                    <div className={styles.tableScroll}>
                      <table className={styles.table}>
                        <thead>
                          <tr>
                            <th aria-label="Ver contratos" />
                            <th>Médico</th>
                            <th>Visitadora</th>
                            <th>CUIT</th>
                            <th>Condición</th>
                            <th>CBU</th>
                            <th>Alias</th>
                            <th className={styles.num}>Contratos</th>
                            <th className={styles.num}>Tarifa c/u</th>
                            <th className={styles.num}>Total</th>
                          </tr>
                        </thead>
                        <tbody>
                          {m.medicos.map((d) => (
                            <MedicoRows key={d.medicoId} month={m.month} medico={d} isOpen={open.has(`${m.month}:${d.medicoId}`)} onToggle={toggle} />
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </section>
              ))}
            </div>
          </>
        ) : null}
      </div>
    </AppShell>
  );
}

function MedicoRows({ month, medico: d, isOpen, onToggle }: { month: string; medico: MedicoArRow; isOpen: boolean; onToggle: (key: string) => void }) {
  const key = `${month}:${d.medicoId}`;
  return (
    <Fragment>
      <tr className={styles.medicoRow} onClick={() => onToggle(key)} aria-expanded={isOpen}>
        <td className={styles.chevronCell}>
          <span className={isOpen ? `${styles.chevron} ${styles.chevronOpen}` : styles.chevron} aria-hidden="true">
            ›
          </span>
        </td>
        <td className={styles.strong}>{d.nombre}</td>
        <td>{d.visitadora ?? <span className={styles.missing}>Sin visitadora</span>}</td>
        <td>{d.cuit ?? <span className={styles.missing}>—</span>}</td>
        <td>{d.condicionFacturacion ?? <span className={styles.missing}>—</span>}</td>
        <td className={styles.mono}>{d.cbu ?? <span className={styles.missing}>Sin CBU</span>}</td>
        <td>{d.alias ?? <span className={styles.missing}>—</span>}</td>
        <td className={styles.num}>
          <span className={d.contratos >= 3 ? `${styles.badge} ${styles.badgeTop}` : styles.badge}>{d.contratos}</span>
        </td>
        <td className={styles.num}>{ars.format(d.tarifa)}</td>
        <td className={`${styles.num} ${styles.total}`}>{ars.format(d.total)}</td>
      </tr>
      {isOpen ? (
        <tr className={styles.detailRow}>
          <td />
          <td colSpan={9}>
            <table className={styles.subTable}>
              <thead>
                <tr>
                  <th>Contrato</th>
                  <th>Fecha de alta</th>
                  <th>Cliente</th>
                  <th>Estatus</th>
                  <th>Vendedor</th>
                </tr>
              </thead>
              <tbody>
                {d.contracts.map((c) => (
                  <tr key={c.netsuiteId}>
                    <td className={styles.mono}>{c.numero ?? '—'}</td>
                    <td>{dmy(c.fechaAlta)}</td>
                    <td>{c.cliente ?? '—'}</td>
                    <td>{c.estatus}</td>
                    <td>{c.vendedor ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </td>
        </tr>
      ) : null}
    </Fragment>
  );
}
