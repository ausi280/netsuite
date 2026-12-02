import { BaseSyncService, RawNetSuiteRecord } from './baseSyncService';
import { SuiteQlQueryBuilder } from '../suiteql/queryBuilder';
import { parseNetSuiteDate } from '../mappers/utils';
import type { FcellsInvoiceLineRow } from '../repositories/fcellsInvoiceLineRepository';
import type { SyncEntityName } from '../config/types';
import type { SyncRunContext } from './types';

/** FCells México's subsidiaria. */
export const FCELLS_SUBSIDIARY_ID = '12';

/** The FCells service items - the same ids the FCells contract record uses as its producto
 * (custrecord_cryo_productofcells). Names confirmed live in NetSuite. */
export const FCELLS_ITEMS: Record<string, string> = {
  '2963': 'Cultivo de fibroblastos',
  '2964': 'Cultivo de aféresis',
  '2965': 'Cultivo de mesenquimales locales',
  '2966': 'Cultivo de mesenquimales sistémicas',
  '2967': 'Reaplicación de fibroblastos',
};

/**
 * FCells product lines of FCells' customer invoices - the sale amounts the commissions report pays
 * FCells commission on (the FCells contract record itself has no amount). One row per invoice line;
 * NetSuite reports an invoice's item lines with negative amount/quantity, stored here positive.
 * FCells started invoicing in NetSuite in March 2026 (~870 such lines by December 2026).
 *
 * Incremental on the invoice's lastmodifieddate. Every line of one invoice shares its id, so the
 * raw-store id is "<invoice>-<line>" to keep a page's ids unique.
 */
export class FcellsInvoiceLineSyncService extends BaseSyncService<RawNetSuiteRecord, FcellsInvoiceLineRow> {
  readonly entityName: SyncEntityName = 'fcellsInvoiceLine';

  protected buildQuery(watermark: Date | null, tieBreakId?: string | null): string {
    const items = Object.keys(FCELLS_ITEMS).join(', ');
    return SuiteQlQueryBuilder.from('transactionline TL INNER JOIN transaction T ON T.id = TL.transaction', 'T.id')
      .select(
        `(T.id || '-' || TL.id) AS id`,
        'T.id AS invoice_id',
        'TL.id AS line_id',
        'T.tranid',
        'T.trandate',
        'T.entity',
        'T.currency',
        'T.status',
        'T.voided',
        // "Asesor" on the FCells invoice form.
        'T.employee',
        'T.lastmodifieddate',
        'TL.item',
        'TL.foreignamount',
        'TL.quantity',
      )
      .where(`T.type = 'CustInvc'`)
      .where(`T.subsidiary = ${FCELLS_SUBSIDIARY_ID}`)
      .where(`TL.item IN (${items})`)
      .whereWatermark('T.lastmodifieddate', watermark, tieBreakId)
      .orderBy('T.lastmodifieddate', 'ASC')
      .build();
  }

  protected mapRow(raw: RawNetSuiteRecord): FcellsInvoiceLineRow {
    const num = (value: unknown) => (value === null || value === undefined || value === '' ? null : Number(value));
    const amount = num(raw.foreignamount);
    const quantity = num(raw.quantity);
    // DD/MM/YYYY -> YYYY-MM-DD, as text: going through a Date would shift it by the server's timezone.
    const dmy = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(String(raw.trandate ?? ''));
    return {
      invoice_id: String(raw.invoice_id),
      line_id: String(raw.line_id),
      tranid: raw.tranid ? String(raw.tranid) : null,
      trandate: dmy ? `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}` : null,
      customer_id: raw.entity ? String(raw.entity) : null,
      item_id: raw.item ? String(raw.item) : null,
      amount: amount === null ? null : Math.abs(amount),
      quantity: quantity === null ? null : Math.abs(quantity),
      currency: raw.currency ? String(raw.currency) : null,
      status: raw.status ? String(raw.status) : null,
      voided: raw.voided ? String(raw.voided) : null,
      asesor_id: raw.employee ? String(raw.employee) : null,
    };
  }

  /** Drops lines of invoices deleted in NetSuite, and lines removed from (or switched to a
   * non-FCells item on) an edited invoice - the incremental query only returns lines that exist. */
  protected reconcileDeletions(ctx: SyncRunContext): Promise<number> {
    return this.deleteRowsMissingFromNetSuite(ctx, {
      table: 'netsuite_fcells_invoice_lines',
      keyColumns: ['invoice_id', 'line_id'],
      labelColumn: 'tranid',
      idQuery: `SELECT (T.id || '-' || TL.id) AS id FROM transactionline TL INNER JOIN transaction T ON T.id = TL.transaction
        WHERE T.type = 'CustInvc' AND T.subsidiary = ${FCELLS_SUBSIDIARY_ID} AND TL.item IN (${Object.keys(FCELLS_ITEMS).join(', ')})`,
    });
  }

  // NetSuite returns dd/mm/yyyy - see paymentInvoiceLinkSyncService.ts.
  protected extractTimestamp(raw: RawNetSuiteRecord): Date | null {
    return parseNetSuiteDate(raw.lastmodifieddate);
  }
}
