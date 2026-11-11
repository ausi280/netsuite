import type { Knex } from 'knex';
import { upsertRows } from './upsertHelper';
import { deleteMissingIds } from './peopleforceLeaveRequestRepository';

export interface PeopleforceEmployeeRow {
  peopleforce_id: number;
  employee_number: string | null;
  first_name: string | null;
  middle_name: string | null;
  last_name: string | null;
  full_name: string | null;
  email: string | null;
  active: boolean | null;
  gender_id: number | null;
  gender_name: string | null;
  date_of_birth: string | null;
  hired_on: string | null;
  probation_ends_on: string | null;
  termination_effective_on: string | null;
  termination_type_id: number | null;
  termination_reason_id: number | null;
  position_id: number | null;
  position_name: string | null;
  job_level_name: string | null;
  employment_type_name: string | null;
  location_id: number | null;
  location_name: string | null;
  division_id: number | null;
  division_name: string | null;
  department_id: number | null;
  department_name: string | null;
  reporting_to_id: number | null;
  created_at_pf: Date | null;
  updated_at_pf: Date | null;
  raw_data: string;
}

export class PeopleforceEmployeeRepository {
  readonly table = 'peopleforce_employees';

  constructor(private readonly db: Knex) {}

  async upsertMany(trx: Knex.Transaction, rows: PeopleforceEmployeeRow[]): Promise<number> {
    return upsertRows(this.db, trx, this.table, rows, 'peopleforce_id');
  }

  async deleteMissing(trx: Knex.Transaction, keepIds: number[]): Promise<number> {
    return deleteMissingIds(trx, this.table, keepIds);
  }

  /**
   * Rewrites today's rows in peopleforce_daily_snapshots (today = Mexico City date, not the
   * server's UTC one) from the current active employees, flagging anyone with an approved leave
   * entry for that day. Returns the number of employees captured.
   */
  async writeDailySnapshot(trx: Knex.Transaction): Promise<number> {
    const [{ d }] = await trx.raw(`SELECT CAST(SYSDATETIMEOFFSET() AT TIME ZONE 'Central Standard Time (Mexico)' AS date) AS d`);
    await trx('peopleforce_daily_snapshots').where('snapshot_date', d).del();
    await trx.raw(
      `INSERT INTO peopleforce_daily_snapshots
         (snapshot_date, employee_id, division_name, department_name, location_name, gender_name, position_name, job_level_name, on_leave, leave_type_name)
       SELECT ?, P.peopleforce_id, P.division_name, P.department_name, P.location_name, P.gender_name, P.position_name, P.job_level_name,
         CASE WHEN LV.leave_type_name IS NULL THEN 0 ELSE 1 END, LV.leave_type_name
       FROM ${this.table} P
       OUTER APPLY (
         SELECT TOP 1 LTRIM(RTRIM(L.leave_type_name)) AS leave_type_name
         FROM peopleforce_leave_requests L
         CROSS APPLY OPENJSON(L.raw_data, '$.entries') WITH (entry_date date '$.date') E
         WHERE L.employee_id = P.peopleforce_id AND L.state = 'approved' AND E.entry_date = ?
       ) LV
       WHERE P.active = 1`,
      [d, d],
    );
    const [{ n }] = await trx('peopleforce_daily_snapshots').where('snapshot_date', d).count({ n: '*' });
    return Number(n);
  }
}
