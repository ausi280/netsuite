import type { ColombiaContractRow } from '../repositories/colombiaContractRepository';
import type { ColombiaContractServiceRow } from '../repositories/colombiaContractServiceRepository';
import { parseNetSuiteDate, toStringOrNull } from './utils';

export function mapColombiaContract(raw: Record<string, any>): ColombiaContractRow {
  return {
    netsuite_id: String(raw.id),
    name: toStringOrNull(raw.name),
    created: toStringOrNull(raw.created),
    lastmodified: toStringOrNull(raw.lastmodified),
    lastmodifieddate_dt: parseNetSuiteDate(raw.lastmodified),
    links: raw.links ? JSON.stringify(raw.links) : null,
    isinactive: toStringOrNull(raw.isinactive),
    custrecord_nso_cc_marca_contrato_co: toStringOrNull(raw.custrecord_nso_cc_marca_contrato_co),
    custrecord_nso_cc_subsidiary: toStringOrNull(raw.custrecord_nso_cc_subsidiary),
    custrecord_nso_cc_status: toStringOrNull(raw.custrecord_nso_cc_status),
    custrecord_nso_cc_contract_number: toStringOrNull(raw.custrecord_nso_cc_contract_number),
    custrecord_nso_cc_contracted_service: toStringOrNull(raw.custrecord_nso_cc_contracted_service),
    custrecord_nso_cc_holder_contract: toStringOrNull(raw.custrecord_nso_cc_holder_contract),
    custrecord_nso_cc_specimen: toStringOrNull(raw.custrecord_nso_cc_specimen),
    custrecord_nso_cc_seller: toStringOrNull(raw.custrecord_nso_cc_seller),
    custrecord_nso_cc_date_added: toStringOrNull(raw.custrecord_nso_cc_date_added),
    custrecord_nso_cc_date_start: toStringOrNull(raw.custrecord_nso_cc_date_start),
    custrecord_nso_cc_date_end: toStringOrNull(raw.custrecord_nso_cc_date_end),
    custrecord_nso_cc_date_processing: toStringOrNull(raw.custrecord_nso_cc_date_processing),
    custrecord_nso_cc_total_sale_amount: toStringOrNull(raw.custrecord_nso_cc_total_sale_amount),
    custrecord_nso_cc_currency: toStringOrNull(raw.custrecord_nso_cc_currency),
    raw_data: JSON.stringify(raw),
  };
}

export function mapColombiaContractService(raw: Record<string, any>): ColombiaContractServiceRow {
  return {
    netsuite_id: String(raw.id),
    name: toStringOrNull(raw.name),
    created: toStringOrNull(raw.created),
    lastmodified: toStringOrNull(raw.lastmodified),
    lastmodifieddate_dt: parseNetSuiteDate(raw.lastmodified),
    links: raw.links ? JSON.stringify(raw.links) : null,
    isinactive: toStringOrNull(raw.isinactive),
    custrecord_nso_cs_join_serv_to_master: toStringOrNull(raw.custrecord_nso_cs_join_serv_to_master),
    custrecord_nso_cs_contracted_service: toStringOrNull(raw.custrecord_nso_cs_contracted_service),
    custrecord_nso_cs_service_status: toStringOrNull(raw.custrecord_nso_cs_service_status),
    custrecord_nso_cs_start_date: toStringOrNull(raw.custrecord_nso_cs_start_date),
    custrecord_nso_cs_end_date: toStringOrNull(raw.custrecord_nso_cs_end_date),
    custrecord_nso_cs_years_validity: toStringOrNull(raw.custrecord_nso_cs_years_validity),
    raw_data: JSON.stringify(raw),
  };
}
