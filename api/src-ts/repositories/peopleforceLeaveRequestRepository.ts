import type { Knex } from 'knex';
import { upsertRows } from './upsertHelper';

export interface PeopleforceLeaveRequestRow {
  peopleforce_id: number;
  employee_id: number | null;
  leave_type_id: number | null;
  leave_type_name: string | null;
  policy_name: string | null;
  activity_type: string | null;
  state: string | null;
  amount: number | null;
  hours: number | null;
  tracking_time_in: string | null;
  starts_on: string | null;
  ends_on: string | null;
  comment: string | null;
  created_at_pf: Date | null;
  updated_at_pf: Date | null;
  raw_data: string;
}

/**
 * Full-refresh cleanup: removes rows whose peopleforce_id wasn't in this run's complete pull (a
 * leave request or employee deleted in PeopleForce). Diffed in JS and deleted in chunks, since a
 * NOT IN over thousands of ids would blow SQL Server's 2100-parameter cap.
 */
export async function deleteMissingIds(trx: Knex.Transaction, table: string, keepIds: number[]): Promise<number> {
  const keep = new Set(keepIds);
  const existing = (await trx(table).select('peopleforce_id')) as Array<{ peopleforce_id: number }>;
  const stale = existing.map((r) => r.peopleforce_id).filter((id) => !keep.has(id));
  for (let i = 0; i < stale.length; i += 1000) {
    await trx(table).whereIn('peopleforce_id', stale.slice(i, i + 1000)).del();
  }
  return stale.length;
}

export class PeopleforceLeaveRequestRepository {
  readonly table = 'peopleforce_leave_requests';

  constructor(private readonly db: Knex) {}

  async upsertMany(trx: Knex.Transaction, rows: PeopleforceLeaveRequestRow[]): Promise<number> {
    return upsertRows(this.db, trx, this.table, rows, 'peopleforce_id');
  }

  async deleteMissing(trx: Knex.Transaction, keepIds: number[]): Promise<number> {
    return deleteMissingIds(trx, this.table, keepIds);
  }
}
