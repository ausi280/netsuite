import { useState } from 'react';
import type { VendedorCommissionGroup } from '../../api/types';
import { formatCommissionAmount, sumContractsByCurrency, sumFcellsByCurrency, sumOtrosContratosByCurrency } from '../../utils/commissions';
import { ContractCommissionCard } from './ContractCommissionCard';
import { OtrosContratoCommissionCard } from './OtrosContratoCommissionCard';
import styles from './VendedorGroupCard.module.css';

interface VendedorGroupCardProps {
  group: VendedorCommissionGroup;
  defaultExpanded?: boolean;
}

export function VendedorGroupCard({ group, defaultExpanded = true }: VendedorGroupCardProps) {
  const [isExpanded, setIsExpanded] = useState(defaultExpanded);
  const contractsTotals = sumContractsByCurrency([group]);
  const otrosContratosTotals = sumOtrosContratosByCurrency([group]);
  const fcellsTotals = sumFcellsByCurrency([group]);

  return (
    <div className={styles.card}>
      <button type="button" className={styles.header} onClick={() => setIsExpanded((prev) => !prev)} aria-expanded={isExpanded}>
        <svg
          className={`${styles.chevron} ${isExpanded ? styles.chevronOpen : ''}`}
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.5"
          aria-hidden="true"
        >
          <polyline points="9 18 15 12 9 6" />
        </svg>
        <div className={styles.identity}>
          <span className={styles.name}>{group.vendedor_nombre ?? group.vendedor_id}</span>
        </div>
        <div className={styles.totals}>
          <div className={styles.totalGroup}>
            <span className={styles.totalGroupLabel}>Contratos ({group.contracts_count})</span>
            {contractsTotals.length > 0 ? (
              contractsTotals.map(({ currency, total }) => (
                <span key={currency ?? 'sin-moneda'} className={styles.totalAmount}>
                  {formatCommissionAmount(total, currency)}
                </span>
              ))
            ) : (
              <span className={styles.totalAmount}>—</span>
            )}
          </div>
          {group.otros_contratos_count > 0 ? (
            <div className={styles.totalGroup}>
              <span className={styles.totalGroupLabel}>Otros Contratos ({group.otros_contratos_count})</span>
              {otrosContratosTotals.map(({ currency, total }) => (
                <span key={currency ?? 'sin-moneda'} className={styles.totalAmount}>
                  {formatCommissionAmount(total, currency)}
                </span>
              ))}
            </div>
          ) : null}
          {group.fcells_count > 0 ? (
            <div className={styles.totalGroup}>
              <span className={styles.totalGroupLabel}>FCells ({group.fcells_count})</span>
              {fcellsTotals.map(({ currency, total }) => (
                <span key={currency ?? 'sin-moneda'} className={styles.totalAmount}>
                  {formatCommissionAmount(total, currency)}
                </span>
              ))}
            </div>
          ) : null}
        </div>
      </button>
      {isExpanded ? (
        <div className={styles.contracts}>
          {group.contracts.length > 0 ? (
            <section className={styles.section}>
              <h3 className={styles.sectionTitle}>
                Contratos · Nivel {group.nivel_contratos ?? 'sin asignar'}
                {group.tier_percentage_contratos !== null ? ` (${group.tier_percentage_contratos}%)` : ' (sin tier)'}
              </h3>
              <p className={styles.tierExplainer}>
                Se calcula sobre el total de servicios de contratos de este vendedor en el periodo, en todas sus subsidiarias:{' '}
                {formatCommissionAmount(group.total_ventas_contratos_periodo, null)} →{' '}
                {group.tier_percentage_contratos !== null ? `${group.tier_percentage_contratos}% de comisión` : 'sin tier configurado'}. Esa
                misma tasa se aplica a cada contrato de abajo. Las ventas de Otros Contratos no se incluyen en este total.
              </p>
              {group.contracts.map((contract) => (
                <ContractCommissionCard
                  key={contract.netsuite_id}
                  contract={contract}
                  nivel={group.nivel_contratos}
                  tierPercentage={group.tier_percentage_contratos}
                />
              ))}
            </section>
          ) : null}

          {group.otros_contratos.length > 0 ? (
            <section className={styles.section}>
              <h3 className={styles.sectionTitle}>
                Otros Contratos · Nivel {group.nivel_otros_contratos ?? 'sin asignar'}
                {group.tier_percentage_otros_contratos !== null ? ` (${group.tier_percentage_otros_contratos}%)` : ' (sin tier)'}
              </h3>
              <p className={styles.tierExplainer}>
                Se calcula sobre el total de ventas de Otros Contratos de este vendedor en el periodo, en todas sus subsidiarias:{' '}
                {formatCommissionAmount(group.total_ventas_otros_contratos_periodo, null)} →{' '}
                {group.tier_percentage_otros_contratos !== null
                  ? `${group.tier_percentage_otros_contratos}% de comisión`
                  : 'sin tier configurado'}
                . Esa misma tasa se aplica a cada venta de abajo. Las ventas de Contratos no se incluyen en este total - Contratos y Otros
                Contratos se pagan como dos transacciones separadas.
              </p>
              {group.otros_contratos.map((otros) => (
                <OtrosContratoCommissionCard
                  key={otros.netsuite_id}
                  otrosContrato={otros}
                  nivel={group.nivel_otros_contratos}
                  tierPercentage={group.tier_percentage_otros_contratos}
                />
              ))}
            </section>
          ) : null}

          {group.fcells.length > 0 ? (
            <section className={styles.section}>
              <h3 className={styles.sectionTitle}>
                FCells · Nivel {group.nivel_fcells ?? 'sin asignar'}
                {group.tier_percentage_fcells !== null ? ` (${group.tier_percentage_fcells}%)` : ' (sin tier)'}
              </h3>
              {group.vendedor_id === 'sin-vendedor' ? (
                <p className={styles.tierExplainer}>
                  Ventas de FCells cuyo contrato FCells no tiene vendedor en NetSuite, o cuyo paciente no tiene contrato FCells. No se
                  pagan: al capturar el vendedor del contrato en NetSuite pasan a ese vendedor.
                </p>
              ) : (
                <p className={styles.tierExplainer}>
                  Se calcula sobre el total de ventas de FCells de este vendedor en el periodo (facturas FCells, sin IVA):{' '}
                  {formatCommissionAmount(group.total_ventas_fcells_periodo, null)} →{' '}
                  {group.tier_percentage_fcells !== null ? `${group.tier_percentage_fcells}% de comisión` : 'sin tier configurado'}. Esa
                  misma tasa se aplica a cada venta de abajo. Se paga aparte de Contratos y Otros Contratos, y sus ventas no se suman con
                  ellos.
                </p>
              )}
              {group.fcells.map((otros) => (
                <OtrosContratoCommissionCard
                  key={otros.netsuite_id}
                  otrosContrato={otros}
                  nivel={group.nivel_fcells}
                  tierPercentage={group.tier_percentage_fcells}
                />
              ))}
            </section>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
