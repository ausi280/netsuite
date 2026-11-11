import type { Knex } from 'knex';
import { upsertRows } from './upsertHelper';

/**
 * Mirrors `customrecord_nso_contract_services` - one row per servicio (Sangre, Tejido, ADN,
 * Biorepositorio) of a Colombia contract, joined by custrecord_nso_cs_join_serv_to_master.
 */
export interface ColombiaContractServiceRow {
  netsuite_id: string;
  name: string | null;
  created: string | null;
  lastmodified: string | null;
  lastmodifieddate_dt: Date | null;
  links: string | null;
  isinactive: string | null;
  custrecord_nso_cs_join_serv_to_master: string | null;
  custrecord_nso_cs_contracted_service: string | null;
  custrecord_nso_cs_service_status: string | null;
  custrecord_nso_cs_start_date: string | null;
  custrecord_nso_cs_end_date: string | null;
  custrecord_nso_cs_years_validity: string | null;
  raw_data: string;
}

export class ColombiaContractServiceRepository {
  private readonly table = 'netsuite_colombia_contract_services';

  constructor(private readonly db: Knex) {}

  async upsertMany(trx: Knex.Transaction, rows: ColombiaContractServiceRow[]): Promise<number> {
    return upsertRows(this.db, trx, this.table, rows, 'netsuite_id');
  }
}
