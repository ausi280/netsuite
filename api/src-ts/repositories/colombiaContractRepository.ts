import type { Knex } from 'knex';
import { upsertRows } from './upsertHelper';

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
    return upsertRows(this.db, trx, this.table, rows, 'netsuite_id');
  }
}
