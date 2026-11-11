import { BaseSyncService, RawNetSuiteRecord } from './baseSyncService';
import { SuiteQlQueryBuilder } from '../suiteql/queryBuilder';
import { mapColombiaContract, mapColombiaContractService } from '../mappers/colombiaContractMapper';
import { parseNetSuiteDate } from '../mappers/utils';
import type { ColombiaContractRow } from '../repositories/colombiaContractRepository';
import type { ColombiaContractServiceRow } from '../repositories/colombiaContractServiceRepository';
import type { SyncEntityName } from '../config/types';

/**
 * customrecord_nso_contract_colombia ("Contrato Colombia"). Custom record, so it uses `lastmodified`
 * (account-locale date text) rather than `lastmodifieddate`.
 */
export class ColombiaContractSyncService extends BaseSyncService<RawNetSuiteRecord, ColombiaContractRow> {
  readonly entityName: SyncEntityName = 'colombiaContract';

  protected buildQuery(watermark: Date | null, tieBreakId?: string | null): string {
    return SuiteQlQueryBuilder.from('customrecord_nso_contract_colombia')
      .whereWatermark('lastmodified', watermark, tieBreakId)
      .orderBy('lastmodified', 'ASC')
      .build();
  }

  protected mapRow(raw: RawNetSuiteRecord): ColombiaContractRow {
    return mapColombiaContract(raw);
  }

  protected extractTimestamp(raw: RawNetSuiteRecord): Date | null {
    return parseNetSuiteDate(raw.lastmodified);
  }
}

/** customrecord_nso_contract_services - the servicios of each Colombia contract. */
export class ColombiaContractServiceSyncService extends BaseSyncService<RawNetSuiteRecord, ColombiaContractServiceRow> {
  readonly entityName: SyncEntityName = 'colombiaContractService';

  protected buildQuery(watermark: Date | null, tieBreakId?: string | null): string {
    return SuiteQlQueryBuilder.from('customrecord_nso_contract_services')
      .whereWatermark('lastmodified', watermark, tieBreakId)
      .orderBy('lastmodified', 'ASC')
      .build();
  }

  protected mapRow(raw: RawNetSuiteRecord): ColombiaContractServiceRow {
    return mapColombiaContractService(raw);
  }

  protected extractTimestamp(raw: RawNetSuiteRecord): Date | null {
    return parseNetSuiteDate(raw.lastmodified);
  }
}
