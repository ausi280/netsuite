import { csvRow, CURRENCY_LABELS, SUBSIDIARY_LABELS } from './csvExport';
import type { VendedorCommissionGroup } from './commissionsRepository';

const COLUMNS = [
  'Vendedor',
  'Nivel',
  'Tipo',
  'Nombre',
  'Folio',
  'Titular / Servicio',
  'Tipo de Servicio',
  'Paquete Multianual (Años Anticipados)',
  'Fecha',
  'Subsidiaria',
  'Moneda',
  'Total Servicios / Monto',
  'Bono Placenta/ADN',
  'Comisión Nivel',
  'Bono Anualidad',
  'Docs Completos',
  'Total Comisión',
];

/** 'Oculto' (not blank/'0.00') for a redacted amount (see redactCommissionAmounts) - explicit about
 * WHY the cell is empty, so it never reads as "this contract pays nothing". */
function money(value: number | null): string {
  return value === null ? 'Oculto' : value.toFixed(2);
}

function subsidiaryLabel(id: string | null): string {
  if (!id) return '';
  return SUBSIDIARY_LABELS[id] ?? id;
}

function currencyLabel(id: string | null): string {
  if (!id) return '';
  return CURRENCY_LABELS[id] ?? id;
}

/**
 * Flattens the commissions grid into one CSV row per contract, per otros-contrato and per FCells sale (Excel opens
 * CSV natively, so no separate .xlsx generation - see csvExport.ts's UTF-8 BOM convention for why
 * this renders accents/ñ correctly there). Same rows the on-screen VendedorGroupCard/
 * ContractCommissionCard/OtrosContratoCommissionCard breakdown shows, just flattened for a
 * spreadsheet instead of grouped cards.
 */
export function buildCommissionsCsv(groups: VendedorCommissionGroup[]): string {
  // UTF-8 BOM, same as exportEntityRows in controller.ts.
  let csv = '﻿' + csvRow(COLUMNS);

  for (const group of groups) {
    const vendedor = group.vendedor_nombre ?? group.vendedor_id;

    for (const contract of group.contracts) {
      csv += csvRow([
        vendedor,
        group.nivel_contratos ?? '',
        'Contrato',
        contract.name ?? '',
        // CryoWeb's folio, else the contract's own legacy folio field in NetSuite.
        contract.folio_cryoweb ?? contract.folio_sistema_anterior ?? '',
        contract.titular_nombre ?? '',
        contract.tipo_servicio ?? '',
        String(contract.anios_anticipados),
        contract.fecha_inicio ?? '',
        subsidiaryLabel(contract.subsidiaria_id),
        currencyLabel(contract.moneda),
        money(contract.total_servicios),
        money(contract.placenta_adn_bonus),
        money(contract.tier_commission),
        money(contract.anualidad_bonus_total),
        contract.docs_completos ? 'Sí' : 'No',
        money(contract.total_commission),
      ]);
    }

    const otrosRows = [
      ...group.otros_contratos.map((otros) => ({ otros, nivel: group.nivel_otros_contratos, tipo: 'Otros Contrato' })),
      ...group.fcells.map((otros) => ({ otros, nivel: group.nivel_fcells, tipo: 'FCells' })),
    ];
    for (const { otros, nivel, tipo } of otrosRows) {
      csv += csvRow([
        vendedor,
        nivel ?? '',
        tipo,
        otros.name ?? '',
        '',
        otros.servicio_nombre ?? '',
        '',
        '',
        otros.fecha ?? '',
        '',
        currencyLabel(otros.moneda),
        money(otros.monto),
        '',
        money(otros.tier_commission),
        '',
        '',
        money(otros.tier_commission),
      ]);
    }
  }

  return csv;
}
