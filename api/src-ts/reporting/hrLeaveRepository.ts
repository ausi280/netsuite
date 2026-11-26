import type { Knex } from 'knex';
import type { HrBreakdownRow } from './hrAnalyticsRepository';

/**
 * HR Report "Vacaciones y Ausencias" section, backed by peopleforce_leave_requests (synced from
 * PeopleForce - services/peopleforceSyncService.ts). Days are counted per calendar day from each
 * request's `entries` (one row per day, with half days as 0.5) rather than by starts_on, so a
 * vacation spanning two months or two years lands in each one correctly.
 */

// PeopleForce leave_type_id of "Vacaciones" - matched by id, not name, so a rename doesn't break it.
const VACACIONES_LEAVE_TYPE_ID = 31469;

const ENTRIES_SQL = `peopleforce_leave_requests L
  CROSS APPLY OPENJSON(L.raw_data, '$.entries') WITH (entry_date date '$.date', entry_amount decimal(10, 2) '$.amount') E`;

export interface HrLeaveSummary {
  /** Approved vacation days taken (or scheduled) within the year. */
  vacationDays: number;
  /** Distinct employees with at least one approved vacation day in the year. */
  employeesWithVacation: number;
  /** Requests of any type still awaiting approval, regardless of year - the current backlog. */
  pendingRequests: number;
  /** Distinct employees on an approved leave of any type today. */
  onLeaveToday: number;
}

export interface HrLeaveUpcomingRow {
  employee: string | null;
  department: string | null;
  leave_type: string | null;
  state: string | null;
  starts_on: string | null;
  ends_on: string | null;
  amount: number | null;
  unit: string | null;
}

export interface HrLeaveReport {
  year: number;
  /** Years with any leave request, for the year selector. */
  years: number[];
  summary: HrLeaveSummary;
  /** Approved vacation days per month (key yyyy-MM). */
  vacationByMonth: HrBreakdownRow[];
  /** Approved vacation days per department. */
  vacationByDepartment: HrBreakdownRow[];
  /** Approved requests per leave type, by start date. */
  requestsByType: HrBreakdownRow[];
  /** Requests per state (approved/pending/rejected/withdrawn), by start date. */
  requestsByState: HrBreakdownRow[];
  /** Approved or pending leaves in progress today or starting within the next 30 days. */
  upcoming: HrLeaveUpcomingRow[];
}

/** HR report country keys -> PeopleForce location_name values. The keys are a fixed whitelist, so
 * these literals are the only thing that ever reaches the SQL (never caller text). */
const COUNTRY_LOCATIONS: Record<string, string[]> = {
  Mexico: ['México', 'Mexico'],
  Brazil: ['Brasil', 'Brazil'],
  Colombia: ['Colombia'],
  Peru: ['Perú', 'Peru'],
  Argentina: ['Argentina'],
};

export const HR_COUNTRY_KEYS = Object.keys(COUNTRY_LOCATIONS);

const inList = (country: string) => COUNTRY_LOCATIONS[country].map((n) => `N'${n.replace(/'/g, "''")}'`).join(', ');

/** Restricts a query over peopleforce_leave_requests (aliased L) to one country's employees; '' for LATAM. */
function leaveCountrySql(country: string | null): string {
  if (!country || !COUNTRY_LOCATIONS[country]) return '';
  return ` AND EXISTS (SELECT 1 FROM peopleforce_employees PC WHERE PC.peopleforce_id = L.employee_id AND PC.location_name IN (${inList(country)}))`;
}

const toRows = (rows: Array<{ grp: string | null; cnt: number | string | null }>): HrBreakdownRow[] =>
  rows.filter((r) => r.grp).map((r) => ({ key: String(r.grp).trim(), count: Number(r.cnt ?? 0) }));

const toDateText = (value: unknown): string | null => (value instanceof Date ? value.toISOString().slice(0, 10) : value ? String(value).slice(0, 10) : null);

/** `country` null = all of LATAM; otherwise one of HR_COUNTRY_KEYS (by the employee's PeopleForce location). */
export async function getHrLeaveReport(db: Knex, year: number, country: string | null = null): Promise<HrLeaveReport> {
  const cf = leaveCountrySql(country);
  const vacationFilter = `L.leave_type_id = ${VACACIONES_LEAVE_TYPE_ID} AND L.state = 'approved' AND YEAR(E.entry_date) = ?${cf}`;

  const [yearsRows, summaryRows, pendingRows, todayRows, byMonth, byDepartment, byType, byState, upcomingRows] = await Promise.all([
    db.raw(`SELECT DISTINCT YEAR(starts_on) AS y FROM peopleforce_leave_requests WHERE starts_on IS NOT NULL ORDER BY y`),
    db.raw(`SELECT SUM(E.entry_amount) AS days, COUNT(DISTINCT L.employee_id) AS employees FROM ${ENTRIES_SQL} WHERE ${vacationFilter}`, [year]),
    db.raw(`SELECT COUNT(*) AS n FROM peopleforce_leave_requests L WHERE L.state = 'pending'${cf}`),
    db.raw(`SELECT COUNT(DISTINCT L.employee_id) AS n FROM ${ENTRIES_SQL} WHERE L.state = 'approved' AND E.entry_date = CAST(GETDATE() AS date)${cf}`),
    db.raw(
      `SELECT FORMAT(E.entry_date, 'yyyy-MM') AS grp, SUM(E.entry_amount) AS cnt FROM ${ENTRIES_SQL}
       WHERE ${vacationFilter} GROUP BY FORMAT(E.entry_date, 'yyyy-MM') ORDER BY grp`,
      [year],
    ),
    db.raw(
      `SELECT ISNULL(P.department_name, 'Sin departamento') AS grp, SUM(E.entry_amount) AS cnt FROM ${ENTRIES_SQL}
       LEFT JOIN peopleforce_employees P ON P.peopleforce_id = L.employee_id
       WHERE ${vacationFilter} GROUP BY ISNULL(P.department_name, 'Sin departamento') ORDER BY cnt DESC`,
      [year],
    ),
    db.raw(
      `SELECT LTRIM(RTRIM(L.leave_type_name)) AS grp, COUNT(*) AS cnt FROM peopleforce_leave_requests L
       WHERE L.state = 'approved' AND YEAR(L.starts_on) = ?${cf} GROUP BY LTRIM(RTRIM(L.leave_type_name)) ORDER BY cnt DESC`,
      [year],
    ),
    db.raw(
      `SELECT L.state AS grp, COUNT(*) AS cnt FROM peopleforce_leave_requests L
       WHERE YEAR(L.starts_on) = ?${cf} GROUP BY L.state ORDER BY cnt DESC`,
      [year],
    ),
    db.raw(
      `SELECT TOP 200 ISNULL(P.full_name, CONCAT(JSON_VALUE(L.raw_data, '$.employee.first_name'), ' ', JSON_VALUE(L.raw_data, '$.employee.last_name'))) AS employee,
         P.department_name AS department, LTRIM(RTRIM(L.leave_type_name)) AS leave_type, L.state, L.starts_on, L.ends_on, L.amount, L.tracking_time_in AS unit
       FROM peopleforce_leave_requests L
       LEFT JOIN peopleforce_employees P ON P.peopleforce_id = L.employee_id
       WHERE L.state IN ('approved', 'pending')
         AND L.ends_on >= CAST(GETDATE() AS date)
         AND L.starts_on <= DATEADD(day, 30, CAST(GETDATE() AS date))${cf}
       ORDER BY L.starts_on, employee`,
    ),
  ]);

  const summary = summaryRows[0] ?? {};

  return {
    year,
    years: (yearsRows as Array<{ y: number }>).map((r) => Number(r.y)).filter(Boolean),
    summary: {
      vacationDays: Number(summary.days ?? 0),
      employeesWithVacation: Number(summary.employees ?? 0),
      pendingRequests: Number(pendingRows[0]?.n ?? 0),
      onLeaveToday: Number(todayRows[0]?.n ?? 0),
    },
    vacationByMonth: toRows(byMonth),
    vacationByDepartment: toRows(byDepartment),
    requestsByType: toRows(byType),
    requestsByState: toRows(byState),
    upcoming: (upcomingRows as any[]).map((r) => ({
      employee: r.employee ? String(r.employee).trim() : null,
      department: r.department ?? null,
      leave_type: r.leave_type ?? null,
      state: r.state ?? null,
      starts_on: toDateText(r.starts_on),
      ends_on: toDateText(r.ends_on),
      amount: r.amount === null ? null : Number(r.amount),
      unit: r.unit ?? null,
    })),
  };
}

export interface HrDailyRow {
  /** yyyy-MM-dd */
  date: string;
  active: number;
  onLeave: number;
}

/** Active headcount and people on leave per day over the last `days` days, from
 * peopleforce_daily_snapshots - starts on the first day the snapshot ran, no earlier. */
export async function getHrDailyHistory(db: Knex, days: number, country: string | null = null): Promise<HrDailyRow[]> {
  const cf = country && COUNTRY_LOCATIONS[country] ? ` AND location_name IN (${inList(country)})` : '';
  const rows = (await db.raw(
    `SELECT CONVERT(char(10), snapshot_date, 23) AS d, COUNT(*) AS active, SUM(CASE WHEN on_leave = 1 THEN 1 ELSE 0 END) AS on_leave
     FROM peopleforce_daily_snapshots
     WHERE snapshot_date >= DATEADD(day, -?, CAST(GETDATE() AS date))${cf}
     GROUP BY snapshot_date
     ORDER BY snapshot_date`,
    [days],
  )) as Array<{ d: string; active: number | string; on_leave: number | string }>;
  return rows.map((r) => ({ date: r.d, active: Number(r.active), onLeave: Number(r.on_leave) }));
}
