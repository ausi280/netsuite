import { BaseSyncService, RawNetSuiteRecord } from './baseSyncService';
import { SuiteQlQueryBuilder } from '../suiteql/queryBuilder';
import { mapOtrosContrato } from '../mappers/otrosContratoMapper';
import { parseNetSuiteDate } from '../mappers/utils';
import type { OtrosContratoRow } from '../repositories/otrosContratoRepository';
import type { SyncRunContext } from './types';
import type { SyncEntityName } from '../config/types';

/**
 * customrecord_cryo_otroscontratos, like customrecord_cryo_medicos, uses `lastmodified`
 * (account-locale date text) rather than the standard-entity `lastmodifieddate` field name.
 */
export class OtrosContratoSyncService extends BaseSyncService<RawNetSuiteRecord, OtrosContratoRow> {
  readonly entityName: SyncEntityName = 'otrosContrato';

  protected buildQuery(watermark: Date | null, tieBreakId?: string | null): string {
    return SuiteQlQueryBuilder.from('customrecord_cryo_otroscontratos')
      .whereWatermark('lastmodified', watermark, tieBreakId)
      .orderBy('lastmodified', 'ASC')
      .build();
  }

  protected mapRow(raw: RawNetSuiteRecord): OtrosContratoRow {
    return mapOtrosContrato(raw);
  }

  protected extractTimestamp(raw: RawNetSuiteRecord): Date | null {
    return parseNetSuiteDate(raw.lastmodified);
  }

  /** Otros Contratos get deleted in NetSuite when captured by mistake (~530 records in total, so
   * listing every id each run is cheap). Without this a deleted one kept paying commission. */
  protected reconcileDeletions(ctx: SyncRunContext): Promise<number> {
    return this.deleteRowsMissingFromNetSuite(ctx, {
      table: 'netsuite_otros_contratos',
      keyColumns: ['netsuite_id'],
      labelColumn: 'name',
      idQuery: 'SELECT id FROM customrecord_cryo_otroscontratos',
    });
  }
}
