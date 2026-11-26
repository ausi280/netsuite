import type { Knex } from 'knex';
import { upsertRows } from './upsertHelper';

/** custrecord_nso_cc_status "Inactivo" - reported as Abandono (Administración). */
export const CO_STATUS_INACTIVO = '6';
// SQL Server caps a statement at 2100 parameters.
const INACTIVO_STAMP_CHUNK = 1000;

/**
 * Mirrors `customrecord_nso_contract_colombia` ("Contrato Colombia") - Colombia's contracts live
 * here, not in customrecord1184. Only the report-relevant fields are columns; see raw_data for the rest.
 */
export interface ColombiaContractRow {
  netsuite_id: string;
  name: string | null;
  created: string | null;
  lastmodified: string | null;
  lastmodifieddate_dt: Date | null;
  links: string | null;
  isinactive: string | null;
  custrecord_nso_cc_marca_contrato_co: string | null;
  custrecord_nso_cc_subsidiary: string | null;
  custrecord_nso_cc_status: string | null;
  custrecord_nso_cc_contract_number: string | null;
  custrecord_nso_cc_contracted_service: string | null;
  custrecord_nso_cc_holder_contract: string | null;
  custrecord_nso_cc_specimen: string | null;
  custrecord_nso_cc_seller: string | null;
  custrecord_nso_cc_date_added: string | null;
  custrecord_nso_cc_date_start: string | null;
  custrecord_nso_cc_date_end: string | null;
  custrecord_nso_cc_date_processing: string | null;
  custrecord_nso_cc_total_sale_amount: string | null;
  custrecord_nso_cc_currency: string | null;
  raw_data: string;
}

export class ColombiaContractRepository {
  private readonly table = 'netsuite_colombia_contracts';

  constructor(private readonly db: Knex) {}

  async upsertMany(trx: Knex.Transaction, rows: ColombiaContractRow[]): Promise<number> {
    const upserted = await upsertRows(this.db, trx, this.table, rows, 'netsuite_id');
    await this.stampInactivoDesde(trx, rows.map((r) => r.netsuite_id));
    return upserted;
  }

  /**
   * NetSuite keeps no date for when a contract went Inactivo (status 6), and the Administración churn
   * table counts Inactivo as an abandono by that date - so we record it ourselves: the first time a
   * synced contract is Inactivo, inactivo_desde = the day of the NetSuite edit that brought it here
   * (its lastmodified, so a delayed sync still dates it right). Reactivated -> cleared. inactivo_desde
   * is not a NetSuite column, so upsertRows never overwrites it.
   */
  private async stampInactivoDesde(trx: Knex.Transaction, ids: string[]): Promise<void> {
    for (let i = 0; i < ids.length; i += INACTIVO_STAMP_CHUNK) {
      const chunk = ids.slice(i, i + INACTIVO_STAMP_CHUNK);
      await trx(this.table)
        .whereIn('netsuite_id', chunk)
        .where('custrecord_nso_cc_status', CO_STATUS_INACTIVO)
        .whereNull('inactivo_desde')
        .update({ inactivo_desde: trx.raw('CAST(ISNULL(lastmodifieddate_dt, GETDATE()) AS date)') });
      await trx(this.table)
        .whereIn('netsuite_id', chunk)
        .where((q) => q.whereNull('custrecord_nso_cc_status').orWhereNot('custrecord_nso_cc_status', CO_STATUS_INACTIVO))
        .whereNotNull('inactivo_desde')
        .update({ inactivo_desde: null });
    }
  }
}
