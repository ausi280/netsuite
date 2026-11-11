import type { Knex } from 'knex';
import type { PeopleforceHttpClient } from '../http/peopleforceHttpClient';
import type { SyncStateRepository } from '../repositories/syncStateRepository';
import { PeopleforceEmployeeRepository } from '../repositories/peopleforceEmployeeRepository';
import { PeopleforceLeaveRequestRepository } from '../repositories/peopleforceLeaveRequestRepository';
import {
  mapPeopleforceEmployee,
  mapPeopleforceLeaveRequest,
  type RawPeopleforceEmployee,
  type RawPeopleforceLeaveRequest,
} from '../mappers/peopleforceMapper';
import { withDbRetry, type DbRetryConfig } from '../db/retry';
import type { SyncEntityName } from '../config/types';
import type { EntitySyncService, SyncRunContext, SyncResult, SyncStatus } from './types';

// Same values as baseSyncService.ts's own DB_RETRY_CONFIG.
const DB_RETRY_CONFIG: DbRetryConfig = {
  MAX_ATTEMPTS: 3,
  MIN_TIMEOUT_MS: 1000,
  MAX_TIMEOUT_MS: 15000,
};

interface PeopleforceRepo<Row> {
  upsertMany(trx: Knex.Transaction, rows: Row[]): Promise<number>;
  deleteMissing(trx: Knex.Transaction, keepIds: number[]): Promise<number>;
}

/**
 * PeopleForce (HR) data, read from its public API - not NetSuite, so this implements
 * EntitySyncService directly like ZammadTicketSyncService. Full refresh every run rather than a
 * watermark: confirmed live that leave_requests ignores updated_from-style filters, and both lists
 * are small (~725 employees, ~4k leave requests). A complete pull also lets each run delete rows
 * that were removed in PeopleForce; a failed fetch throws before anything is written or deleted.
 */
abstract class PeopleforceFullRefreshSyncService<Raw extends { id: number }, Row> implements EntitySyncService {
  abstract readonly entityName: SyncEntityName;
  protected abstract readonly path: string;
  protected readonly params: Record<string, string> = {};

  constructor(
    private readonly db: Knex,
    private readonly http: PeopleforceHttpClient,
    private readonly syncState: SyncStateRepository,
    private readonly repo: PeopleforceRepo<Row>,
  ) {}

  protected abstract map(raw: Raw): Row;

  /** Runs in the same transaction, after the refresh - nothing by default. */
  protected async afterRefresh(_trx: Knex.Transaction, _ctx: SyncRunContext): Promise<void> {}

  async run(ctx: SyncRunContext): Promise<SyncResult> {
    if (ctx.dryRun) {
      const records = await this.http.listAll<Raw>(this.path, this.params);
      records.forEach((r) => this.map(r));
      ctx.logger.info({ fetched: records.length }, 'Dry run complete');
      return this.toResult(ctx, 'success', records.length, 0, 0);
    }

    const claimed = await this.syncState.tryStartRun(this.entityName, ctx.runId);
    if (!claimed) {
      ctx.logger.warn('Previous run still in progress, skipping this run');
      return this.toResult(ctx, 'skipped', 0, 0, 0);
    }

    let fetched = 0;
    let upserted = 0;
    let lastError: string | undefined;

    try {
      const records = await this.http.listAll<Raw>(this.path, this.params);
      fetched = records.length;
      const rows = records.map((r) => this.map(r));

      await withDbRetry(
        () =>
          this.db.transaction(async (trx) => {
            upserted = await this.repo.upsertMany(trx, rows);
            const deleted = await this.repo.deleteMissing(trx, records.map((r) => r.id));
            if (deleted > 0) ctx.logger.info({ deleted }, 'Removed rows no longer in PeopleForce');
            await this.afterRefresh(trx, ctx);
          }),
        DB_RETRY_CONFIG,
        ctx.logger,
      );
    } catch (error: any) {
      lastError = error?.message ?? String(error);
      ctx.logger.error({ error: lastError }, 'PeopleForce sync failed');
    }

    const status: SyncStatus = lastError ? 'failed' : 'success';
    await this.syncState.completeRun(this.entityName, { status, watermark: lastError ? null : ctx.startedAt, error: lastError ?? null });

    return this.toResult(ctx, status, fetched, upserted, lastError ? fetched : 0, lastError);
  }

  private toResult(ctx: SyncRunContext, status: SyncStatus, fetched: number, upserted: number, failed: number, error?: string): SyncResult {
    return {
      entity: this.entityName,
      runId: ctx.runId,
      status,
      fetched,
      upserted,
      failed,
      watermarkAdvancedTo: null,
      ...(error ? { error } : {}),
    };
  }
}

/** All employees, active and terminated (`status=all` - the default returns active only). Each run
 * also rewrites today's peopleforce_daily_snapshots rows - the day-by-day history PeopleForce
 * doesn't keep itself. */
export class PeopleforceEmployeeSyncService extends PeopleforceFullRefreshSyncService<RawPeopleforceEmployee, ReturnType<typeof mapPeopleforceEmployee>> {
  readonly entityName = 'peopleforceEmployee' as const;
  protected readonly path = 'employees';
  protected readonly params = { status: 'all' };
  private readonly employees: PeopleforceEmployeeRepository;

  constructor(db: Knex, http: PeopleforceHttpClient, syncState: SyncStateRepository) {
    const employees = new PeopleforceEmployeeRepository(db);
    super(db, http, syncState, employees);
    this.employees = employees;
  }

  protected map(raw: RawPeopleforceEmployee) {
    return mapPeopleforceEmployee(raw);
  }

  protected async afterRefresh(trx: Knex.Transaction, ctx: SyncRunContext): Promise<void> {
    const captured = await this.employees.writeDailySnapshot(trx);
    ctx.logger.info({ captured }, 'Daily snapshot written');
  }
}

/** Leave requests of every type (Vacaciones, Incapacidad, Permisos, ...) and every state. */
export class PeopleforceLeaveRequestSyncService extends PeopleforceFullRefreshSyncService<RawPeopleforceLeaveRequest, ReturnType<typeof mapPeopleforceLeaveRequest>> {
  readonly entityName = 'peopleforceLeaveRequest' as const;
  protected readonly path = 'leave_requests';

  constructor(db: Knex, http: PeopleforceHttpClient, syncState: SyncStateRepository) {
    super(db, http, syncState, new PeopleforceLeaveRequestRepository(db));
  }

  protected map(raw: RawPeopleforceLeaveRequest) {
    return mapPeopleforceLeaveRequest(raw);
  }
}
