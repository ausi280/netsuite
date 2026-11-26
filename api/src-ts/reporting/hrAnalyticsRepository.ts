import type { Knex } from 'knex';

/**
 * HR Report breakdown dimensions, backed by peopleforce_employees - synced straight from the
 * PeopleForce API (services/peopleforceSyncService.ts), active and terminated staff alike.
 * PeopleForce's division is the brand and its location is the country. Age and seniority are
 * computed here from date_of_birth / hired_on (whole years), so they never go stale.
 */
export type HrDimension = 'brand' | 'department' | 'gender' | 'country' | 'status' | 'age' | 'seniority' | 'hiremonth';

export const HR_DIMENSIONS: HrDimension[] = ['brand', 'department', 'gender', 'country', 'status', 'age', 'seniority', 'hiremonth'];

export interface HrBreakdownRow {
  key: string;
  count: number;
}

export interface HrSummary {
  total: number;
  active: number;
  inactive: number;
}

const TABLE = 'peopleforce_employees';

// Whole years between two dates (DATEDIFF(year) alone counts calendar-year boundaries).
const fullYearsSql = (from: string, to: string) =>
  `(DATEDIFF(year, ${from}, ${to}) - CASE WHEN DATEADD(year, DATEDIFF(year, ${from}, ${to}), ${from}) > ${to} THEN 1 ELSE 0 END)`;
const TODAY_SQL = 'CAST(GETDATE() AS date)';
const AGE_SQL = fullYearsSql('date_of_birth', TODAY_SQL);
// Terminated staff: tenure at their termination date, not as of today.
const SENIORITY_SQL = fullYearsSql('hired_on', `ISNULL(termination_effective_on, ${TODAY_SQL})`);

/** Total/active/inactive headcount - always over the full table, regardless of any dimension filter. */
export async function getHrSummary(db: Knex): Promise<HrSummary> {
  const [{ total }, { active }] = await Promise.all([
    db(TABLE).count({ total: '*' }).first() as Promise<{ total: number | string }>,
    db(TABLE).where('active', 1).count({ active: '*' }).first() as Promise<{ active: number | string }>,
  ]);
  const totalNum = Number(total);
  const activeNum = Number(active);
  return { total: totalNum, active: activeNum, inactive: totalNum - activeNum };
}

const AGE_BUCKET_SQL = `CASE
  WHEN date_of_birth IS NULL THEN 'Sin dato'
  WHEN ${AGE_SQL} < 25 THEN '< 25'
  WHEN ${AGE_SQL} < 35 THEN '25-34'
  WHEN ${AGE_SQL} < 45 THEN '35-44'
  WHEN ${AGE_SQL} < 55 THEN '45-54'
  ELSE '55+'
END`;

// A future hired_on (pre-loaded new hire) gives a negative value - bucketed with "< 1 año".
const SENIORITY_BUCKET_SQL = `CASE
  WHEN hired_on IS NULL THEN 'Sin dato'
  WHEN ${SENIORITY_SQL} < 1 THEN '< 1 año'
  WHEN ${SENIORITY_SQL} < 3 THEN '1-2 años'
  WHEN ${SENIORITY_SQL} < 6 THEN '3-5 años'
  WHEN ${SENIORITY_SQL} < 11 THEN '6-10 años'
  ELSE '10+ años'
END`;

const STATUS_SQL = `CASE WHEN active = 1 THEN 'active' ELSE 'inactive' END`;

// SQL Server GROUP BY doesn't accept a column alias, so the same CASE/FORMAT expression used in
// SELECT must be repeated verbatim in GROUP BY - same convention as partidaAnalyticsRepository's
// MONTH_BUCKET_SQL.
const HIRE_MONTH_BUCKET_SQL = `FORMAT(hired_on, 'yyyy-MM')`;

const DIMENSION_COLUMNS: Record<Exclude<HrDimension, 'age' | 'seniority' | 'status' | 'hiremonth'>, string> = {
  brand: 'division_name',
  department: 'department_name',
  gender: 'gender_name',
  country: 'location_name',
};

/**
 * Headcount grouped by one of the supported dimensions. `activeOnly` filters to active=1 before
 * grouping - applied to every dimension except 'status' (which exists specifically to show the
 * active/inactive split, so it always covers the whole table regardless of that toggle) and
 * 'hiremonth' (a hire-date trend makes more sense read as "all hires over time", not "hires that
 * are still active today", though callers may still pass activeOnly for that view if they want it).
 */
export async function getHrBreakdown(db: Knex, dimension: HrDimension, activeOnly: boolean): Promise<HrBreakdownRow[]> {
  const applyActiveFilter = (qb: Knex.QueryBuilder) => {
    if (activeOnly && dimension !== 'status') {
      qb.andWhere('active', 1);
    }
  };

  if (dimension === 'hiremonth') {
    const qb = db(TABLE)
      .select(db.raw(`${HIRE_MONTH_BUCKET_SQL} AS grp, COUNT(*) AS cnt`))
      .whereNotNull('hired_on')
      .groupBy(db.raw(HIRE_MONTH_BUCKET_SQL));
    applyActiveFilter(qb);

    const rows = (await qb) as Array<{ grp: string | null; cnt: number | string }>;
    return rows
      .filter((row) => row.grp)
      .map((row) => ({ key: row.grp as string, count: Number(row.cnt) }))
      .sort((a, b) => a.key.localeCompare(b.key));
  }

  if (dimension === 'age' || dimension === 'seniority' || dimension === 'status') {
    const bucketSql = dimension === 'age' ? AGE_BUCKET_SQL : dimension === 'seniority' ? SENIORITY_BUCKET_SQL : STATUS_SQL;
    const qb = db(TABLE)
      .select(db.raw(`${bucketSql} AS grp, COUNT(*) AS cnt`))
      .groupBy(db.raw(bucketSql));
    applyActiveFilter(qb);

    const rows = (await qb) as Array<{ grp: string; cnt: number | string }>;
    const result = rows.map((row) => ({ key: row.grp, count: Number(row.cnt) }));
    // Fixed, meaningful orderings rather than count-descending - a bucketed axis should read
    // youngest->oldest / newest->most-tenured / active-first, not shuffle by size.
    const order = dimension === 'age' ? ['< 25', '25-34', '35-44', '45-54', '55+', 'Sin dato']
      : dimension === 'seniority' ? ['< 1 año', '1-2 años', '3-5 años', '6-10 años', '10+ años', 'Sin dato']
      : ['active', 'inactive'];
    return result.sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key));
  }

  const column = DIMENSION_COLUMNS[dimension];
  const qb = db(TABLE)
    .select(db.raw(`?? AS grp, COUNT(*) AS cnt`, [column]))
    .groupBy(column);
  applyActiveFilter(qb);

  const rows = (await qb) as Array<{ grp: string | null; cnt: number | string }>;
  return rows
    .filter((row) => row.grp !== null && row.grp !== '')
    .map((row) => ({ key: String(row.grp), count: Number(row.cnt) }))
    .sort((a, b) => b.count - a.count);
}

/**
 * One anonymized row per employee (no names/emails) - the Headcount/HHRR dashboard rebuilds
 * month-by-month headcount, hires, departures and turnover client-side from hire/termination
 * dates, the same way HR's reference dashboard does. PeopleForce termination_type_id values map to
 * 20032 = Voluntario, 20033 = Involuntario, 20034 = Mutuo acuerdo (checked against HR's own export).
 */
export interface HrEmployeeFact {
  country: string | null;
  gender: string | null;
  brand: string | null;
  department: string | null;
  hire: string | null;
  end: string | null;
  term: 'Voluntario' | 'Involuntario' | 'Mutuo acuerdo' | null;
}

const TERMINATION_TYPES: Record<number, HrEmployeeFact['term']> = {
  20032: 'Voluntario',
  20033: 'Involuntario',
  20034: 'Mutuo acuerdo',
};

const isoDate = (value: unknown): string | null => {
  if (!value) return null;
  const d = value instanceof Date ? value : new Date(String(value));
  return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
};

export async function getHrEmployeeFacts(db: Knex): Promise<HrEmployeeFact[]> {
  const rows = (await db(TABLE)
    .select('location_name', 'gender_name', 'division_name', 'department_name', 'hired_on', 'termination_effective_on', 'termination_type_id', 'active')
    .whereNotNull('hired_on')) as Array<Record<string, unknown>>;

  return rows.map((r) => {
    const end = Number(r.active) === 1 ? null : isoDate(r.termination_effective_on);
    return {
      country: (r.location_name as string | null) ?? null,
      gender: (r.gender_name as string | null) ?? null,
      brand: (r.division_name as string | null) ?? null,
      department: (r.department_name as string | null) ?? null,
      hire: isoDate(r.hired_on),
      end,
      term: end ? TERMINATION_TYPES[Number(r.termination_type_id)] ?? null : null,
    };
  });
}

export interface HrIncapacityRow {
  country: string | null;
  year: number;
  days: number;
}

/** Approved medical-leave ("Registro de Incapacidad") requests, with the employee's country. */
export async function getHrIncapacities(db: Knex): Promise<HrIncapacityRow[]> {
  const rows = (await db.raw(
    `SELECT P.location_name AS country, YEAR(L.starts_on) AS yr, L.amount AS days
     FROM peopleforce_leave_requests L
     LEFT JOIN ${TABLE} P ON P.peopleforce_id = L.employee_id
     WHERE L.state = 'approved' AND L.starts_on IS NOT NULL AND L.leave_type_name LIKE '%ncapacidad%'`,
  )) as Array<{ country: string | null; yr: number; days: number | string | null }>;
  return rows.map((r) => ({ country: r.country, year: Number(r.yr), days: Number(r.days ?? 0) }));
}
