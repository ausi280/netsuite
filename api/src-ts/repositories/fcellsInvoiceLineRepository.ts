import type { Knex } from 'knex';
import { upsertRows } from './upsertHelper';

export interface FcellsInvoiceLineRow {
  invoice_id: string;
  line_id: string;
  tranid: string | null;
  trandate: string | null;
  customer_id: string | null;
  item_id: string | null;
  amount: number | null;
  quantity: number | null;
  currency: string | null;
  status: string | null;
  voided: string | null;
  /** The invoice's "Asesor" (transaction.employee). */
  asesor_id: string | null;
}

export class FcellsInvoiceLineRepository {
  private readonly table = 'netsuite_fcells_invoice_lines';

  constructor(private readonly db: Knex) {}

  async upsertMany(trx: Knex.Transaction, rows: FcellsInvoiceLineRow[]): Promise<number> {
    return upsertRows(this.db, trx, this.table, rows, ['invoice_id', 'line_id']);
  }
}
