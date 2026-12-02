import type { Knex } from 'knex';
import { cached, getAllPages, mapLimit } from '../http/sesameHttpClient';
import { getSesameConfig } from '../config';

/**
 * Reporte Asistencia - check-ins, lunch breaks and check-outs from Sesame, scoped to the viewer's
 * team. Who reports to whom comes from PeopleForce (reporting_to_id, matched to Sesame by email):
 * Sesame has no manager relationships configured. Approved leave (vacations, medical leave...)
 * also comes from PeopleForce, so a missing check-in on those days isn't reported as an absence.
 *
 * Status classification (on time / late / serious) happens in the browser, since the tolerance
 * and "serious from" thresholds are adjustable on the page.
 */

interface SesameEmployee {
  id: string;
  firstName: string | null;
  lastName: string | null;
  secondLastName: string | null;
  email: string | null;
  status: string | null;
}

interface SesameAssignation {
  department: { id: string; name: string } | null;
  employee: { id: string } | null;
}

interface SesameEntryPoint {
  date: string | null;
  origin: string | null;
  /** Sesame office (core/v3/offices) the check-in was made at, when the device / geofence knows it. */
  officeId?: string | null;
}

interface SesameOffice {
  id: string;
  name: string;
}

interface SesameWorkEntry {
  employee: { id: string } | null;
  workEntryType: 'work' | 'pause' | string;
  workBreakId: string | null;
  workCheckTypeId: string | null;
  workedSeconds: number | null;
  workEntryIn: SesameEntryPoint | null;
  workEntryOut: SesameEntryPoint | null;
  deletedAt: string | null;
}

interface SesameCheckType {
  id: string;
  name: string;
  checkTypeWorkType: string | null;
}

interface SesameWorkBreak {
  id: string;
  name: string;
}

interface SesameScheduleTemplate {
  name: string;
  currentDayMinutes: number | null;
  weekdaysRanges: Array<{ weekday: string; startTime: string; endTime: string; type: string }> | null;
}

export interface AsistenciaDay {
  /** HH:mm of the first check-in of the day (employee's local time). */
  in: string;
  /** HH:mm of the last check-out, null while still open. */
  out: string | null;
  /** The last check-out landed on a later calendar day (overnight shift or a forgotten check-out). */
  outNextDay: boolean;
  lunchOut: string | null;
  lunchIn: string | null;
  /** Any of the day's work entries used a remote / home office check type. */
  ho: boolean;
  /** Tipo de registro: the remote check type ("Home Office"), else "Oficina · <Sesame office>", else
   * the check type's own name (e.g. "Travel"), else "Sin oficina". */
  tipo: string;
  workedMin: number;
  origin: string | null;
}

export interface AsistenciaSchedule {
  name: string;
  /** HH:mm the shift starts that weekday, null when the template has no time range (e.g. "Confianza"). */
  start: string | null;
  minutes: number;
}

export interface AsistenciaEmployee {
  id: string;
  name: string;
  dept: string;
  /** Direct manager's name from PeopleForce, null when unmatched. */
  manager: string | null;
}

export interface AsistenciaReport {
  scope: { mode: 'company' | 'team'; managerId: number | null; label: string };
  managers: Array<{ id: number; name: string }>;
  from: string;
  to: string;
  today: string;
  employees: AsistenciaEmployee[];
  days: Record<string, Record<string, AsistenciaDay>>;
  schedules: Record<string, Record<string, AsistenciaSchedule | null>>;
  leave: Record<string, Record<string, string>>;
  /** Company-wide check-in count per date - lets the page tell weekday holidays from absences. */
  dayVolume: Record<string, number>;
}

const MIN = 60 * 1000;
const fullName = (e: SesameEmployee) => [e.firstName, e.lastName, e.secondLastName].filter(Boolean).join(' ').trim() || (e.email ?? e.id);
const localDate = (iso: string) => iso.slice(0, 10);
const localTime = (iso: string) => iso.slice(11, 16);
const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

export function mexicoToday(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City' }).format(new Date());
}

const loadEmployees = () => cached('emps', 30 * MIN, () => getAllPages<SesameEmployee>('/core/v3/employees'));
const loadAssignations = () => cached('depts', 30 * MIN, () => getAllPages<SesameAssignation>('/core/v3/employee-department-assignations'));
const loadCheckTypes = () => cached('checkTypes', 60 * MIN, () => getAllPages<SesameCheckType>('/schedule/v1/check-types'));
const loadBreaks = () => cached('breaks', 60 * MIN, () => getAllPages<SesameWorkBreak>('/schedule/v1/work-breaks'));
const loadOffices = () => cached('offices', 60 * MIN, () => getAllPages<SesameOffice>('/core/v3/offices').catch(() => [] as SesameOffice[]));

/** Work entries for the range. Ranges that include today are refreshed every 5 minutes; past ones every 30. */
function loadWorkEntries(from: string, to: string, today: string) {
  const ttl = to >= today ? 5 * MIN : 30 * MIN;
  return cached(`we|${from}|${to}`, ttl, () => getAllPages<SesameWorkEntry>(`/schedule/v1/work-entries?from=${from}&to=${to}`));
}

function loadSchedule(employeeId: string, from: string, to: string) {
  return cached(`sch|${employeeId}|${from}|${to}`, 30 * MIN, async () => {
    const { url, apiKey } = getSesameConfig();
    const res = await fetch(`${url}/schedule/v1/employees/${employeeId}/schedule-templates?from=${from}&to=${to}`, {
      headers: { Authorization: `Bearer ${apiKey}`, Accept: 'application/json' },
    });
    if (!res.ok) return {} as Record<string, SesameScheduleTemplate[]>;
    const body = (await res.json()) as { data: Record<string, SesameScheduleTemplate[]> | unknown[] };
    return (Array.isArray(body.data) ? {} : body.data) as Record<string, SesameScheduleTemplate[]>;
  });
}

export interface PfPerson {
  id: number;
  name: string;
  email: string | null;
  managerId: number | null;
  /** 'first-name first-surname', accents stripped - fallback match when the emails differ. */
  nameKey: string | null;
  active: boolean;
}

const words = (s: string | null | undefined) =>
  (s ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z ]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
const nameKey = (first: string | null | undefined, last: string | null | undefined) => {
  const a = words(first);
  const b = words(last);
  return a.length && b.length ? `${a[0]} ${b[0]}` : null;
};

/** Active and former employees alike: when a boss leaves, PeopleForce keeps them as reporting_to of
 * their team until HR reassigns it, and dropping them would cut that team out of every higher
 * manager's tree. Sesame matching only uses the active ones (see buildAsistenciaReport). */
export async function loadPeopleforce(db: Knex): Promise<PfPerson[]> {
  const rows = (await db('peopleforce_employees')
    .select('peopleforce_id', 'full_name', 'first_name', 'last_name', 'email', 'reporting_to_id', 'active')) as Array<{ peopleforce_id: number; full_name: string | null; first_name: string | null; last_name: string | null; email: string | null; reporting_to_id: number | null; active: boolean | number | null }>;
  return rows.map((r) => ({
    id: r.peopleforce_id,
    name: r.full_name ?? '',
    email: r.email ? r.email.trim().toLowerCase() : null,
    managerId: r.reporting_to_id,
    nameKey: nameKey(r.first_name, r.last_name),
    active: Boolean(r.active),
  }));
}

/** Everyone who reports to `managerId`, directly or through other managers. */
export function descendantsOf(people: PfPerson[], managerId: number): Set<number> {
  const byManager = new Map<number, number[]>();
  people.forEach((p) => {
    if (p.managerId !== null) byManager.set(p.managerId, [...(byManager.get(p.managerId) ?? []), p.id]);
  });
  const out = new Set<number>();
  const queue = [...(byManager.get(managerId) ?? [])];
  while (queue.length) {
    const id = queue.shift() as number;
    if (out.has(id)) continue;
    out.add(id);
    queue.push(...(byManager.get(id) ?? []));
  }
  return out;
}

/**
 * The PeopleForce employee id of the signed-in user, if they manage anyone. An admin-set link on
 * their user row (report_user_permissions.peopleforce_id, for bosses whose PeopleForce email isn't
 * the one they sign in with) wins; otherwise their sign-in email is matched to PeopleForce.
 */
export async function resolveManagerId(db: Knex, user: { oid: string | null; email: string | null }): Promise<number | null> {
  const hasActiveReports = (q: Knex.QueryBuilder) =>
    q.whereExists(function () {
      this.select(db.raw('1')).from('peopleforce_employees as E').whereRaw('E.reporting_to_id = M.peopleforce_id').andWhere('E.active', 1);
    });

  if (user.oid) {
    const link = (await db('report_user_permissions').where({ oid: user.oid }).first('peopleforce_id')) as { peopleforce_id: number | null } | undefined;
    if (link?.peopleforce_id) {
      const row = (await hasActiveReports(db('peopleforce_employees as M').where('M.peopleforce_id', link.peopleforce_id)).first('M.peopleforce_id as id')) as { id: number } | undefined;
      return row?.id ?? null;
    }
  }

  if (!user.email) return null;
  const row = (await hasActiveReports(db('peopleforce_employees as M').whereRaw('LOWER(M.email) = ?', [user.email.trim().toLowerCase()])).first(
    'M.peopleforce_id as id',
  )) as { id: number } | undefined;
  return row?.id ?? null;
}

/** Admin picker: active PeopleForce employees who have at least one active report. */
export async function listPeopleforceManagers(db: Knex): Promise<Array<{ id: number; name: string; email: string | null; country: string | null; reports: number }>> {
  const rows = (await db('peopleforce_employees as M')
    .join('peopleforce_employees as E', function () {
      this.on('E.reporting_to_id', '=', 'M.peopleforce_id').andOn('E.active', '=', db.raw('1'));
    })
    .where('M.active', 1)
    .groupBy('M.peopleforce_id', 'M.full_name', 'M.email', 'M.location_name')
    .orderBy('M.full_name')
    .select('M.peopleforce_id as id', 'M.full_name as name', 'M.email', 'M.location_name as country')
    .count({ reports: '*' })) as Array<{ id: number; name: string | null; email: string | null; country: string | null; reports: number | string }>;
  return rows.map((r) => ({ id: r.id, name: r.name ?? '', email: r.email, country: r.country, reports: Number(r.reports) }));
}

interface BuildOptions {
  from: string;
  to: string;
  /** null = whole company (HR / admin); otherwise only this manager's team. */
  managerId: number | null;
  /** HR / admin: also return the list of managers to switch between. */
  canSeeCompany: boolean;
}

export async function buildAsistenciaReport(db: Knex, opts: BuildOptions): Promise<AsistenciaReport> {
  const today = mexicoToday();
  const [sesameEmployees, assignations, checkTypes, breaks, offices, entries, people] = await Promise.all([
    loadEmployees(),
    loadAssignations(),
    loadCheckTypes(),
    loadBreaks(),
    loadOffices(),
    loadWorkEntries(opts.from, opts.to, today),
    loadPeopleforce(db),
  ]);

  // Sesame people are matched to active PeopleForce records only; the hierarchy (descendantsOf) and
  // boss names (pfById) use everyone, so a departed boss doesn't orphan their team.
  const activePeople = people.filter((p) => p.active);
  const pfByEmail = new Map(activePeople.filter((p) => p.email).map((p) => [p.email as string, p]));
  const pfById = new Map(people.map((p) => [p.id, p]));
  // Name fallback only when the name is unique in PeopleForce (no guessing between namesakes).
  const pfByName = new Map<string, PfPerson | null>();
  activePeople.forEach((p) => {
    if (p.nameKey) pfByName.set(p.nameKey, pfByName.has(p.nameKey) ? null : p);
  });
  const pfFor = (e: SesameEmployee): PfPerson | undefined => {
    const byEmail = e.email ? pfByEmail.get(e.email.trim().toLowerCase()) : undefined;
    if (byEmail) return byEmail;
    const key = nameKey(e.firstName, e.lastName);
    return (key && pfByName.get(key)) || undefined;
  };
  const deptByEmployee = new Map<string, string>();
  assignations.forEach((a) => {
    if (a.employee?.id && a.department?.name) deptByEmployee.set(a.employee.id, a.department.name);
  });

  const entriesByEmployee = new Map<string, SesameWorkEntry[]>();
  const dayVolume: Record<string, number> = {};
  entries.forEach((e) => {
    if (e.deletedAt || !e.employee?.id || !e.workEntryIn?.date) return;
    entriesByEmployee.set(e.employee.id, [...(entriesByEmployee.get(e.employee.id) ?? []), e]);
    if (e.workEntryType === 'work') {
      const d = localDate(e.workEntryIn.date);
      dayVolume[d] = (dayVolume[d] ?? 0) + 1;
    }
  });

  // Scope: a manager's whole reporting tree, or the whole company.
  const team = opts.managerId !== null ? descendantsOf(people, opts.managerId) : null;
  const inScope = sesameEmployees.filter((e) => {
    if (team) {
      const pf = pfFor(e);
      return Boolean(pf && team.has(pf.id));
    }
    // Company view: active staff, plus anyone with check-ins in the period.
    return e.status === 'active' || entriesByEmployee.has(e.id);
  });

  const remoteTypes = new Set(checkTypes.filter((c) => c.checkTypeWorkType === 'remote' || /home/i.test(c.name)).map((c) => c.id));
  const lunchBreaks = new Set(breaks.filter((b) => /comida|lunch|almuerzo/i.test(b.name)).map((b) => b.id));
  const checkTypeName = new Map(checkTypes.map((c) => [c.id, c.name.trim()]));
  const officeName = new Map(offices.map((o) => [o.id, o.name.trim()]));
  // Tipo de registro of a day's work entries - see AsistenciaDay.tipo.
  const tipoOf = (work: SesameWorkEntry[]): string => {
    const remote = work.find((w) => w.workCheckTypeId && remoteTypes.has(w.workCheckTypeId));
    if (remote) return checkTypeName.get(remote.workCheckTypeId as string) ?? 'Remoto';
    const office = work.map((w) => w.workEntryIn?.officeId).find((id): id is string => Boolean(id && officeName.has(id)));
    if (office) return `Oficina · ${officeName.get(office)}`;
    const typed = work.find((w) => w.workCheckTypeId && checkTypeName.has(w.workCheckTypeId));
    if (typed) return checkTypeName.get(typed.workCheckTypeId as string) as string;
    return 'Sin oficina';
  };

  const employees: AsistenciaEmployee[] = inScope.map((e) => {
    const pf = pfFor(e);
    const manager = pf?.managerId ? pfById.get(pf.managerId)?.name ?? null : null;
    return { id: e.id, name: fullName(e), dept: deptByEmployee.get(e.id) ?? 'Sin departamento', manager };
  });

  // Per employee per day: first check-in, last check-out, lunch break, home office, worked time.
  const days: AsistenciaReport['days'] = {};
  inScope.forEach((emp) => {
    const byDate = new Map<string, SesameWorkEntry[]>();
    (entriesByEmployee.get(emp.id) ?? []).forEach((e) => {
      const d = localDate(e.workEntryIn!.date as string);
      byDate.set(d, [...(byDate.get(d) ?? []), e]);
    });
    const out: Record<string, AsistenciaDay> = {};
    byDate.forEach((list, d) => {
      const work = list.filter((e) => e.workEntryType === 'work').sort((a, b) => (a.workEntryIn!.date! < b.workEntryIn!.date! ? -1 : 1));
      if (!work.length) return;
      const last = work[work.length - 1];
      const lastOut = work.map((w) => w.workEntryOut?.date).filter(Boolean).sort().pop() ?? null;
      const open = !last.workEntryOut?.date;
      const pauses = list.filter((e) => e.workEntryType === 'pause').sort((a, b) => (a.workEntryIn!.date! < b.workEntryIn!.date! ? -1 : 1));
      const lunch = pauses.find((p) => p.workBreakId && lunchBreaks.has(p.workBreakId)) ?? pauses[0];
      out[d] = {
        in: localTime(work[0].workEntryIn!.date as string),
        out: open || !lastOut ? null : localTime(lastOut),
        outNextDay: Boolean(!open && lastOut && localDate(lastOut) > d),
        lunchOut: lunch?.workEntryIn?.date ? localTime(lunch.workEntryIn.date) : null,
        lunchIn: lunch?.workEntryOut?.date ? localTime(lunch.workEntryOut.date) : null,
        ho: work.some((w) => w.workCheckTypeId && remoteTypes.has(w.workCheckTypeId)),
        tipo: tipoOf(work),
        workedMin: Math.round(work.reduce((sum, w) => sum + (w.workedSeconds ?? 0), 0) / 60),
        origin: work[0].workEntryIn?.origin ?? null,
      };
    });
    days[emp.id] = out;
  });

  // Each employee's assigned schedule per day (start time for that weekday).
  const schedules: AsistenciaReport['schedules'] = {};
  const scheduleData = await mapLimit(inScope, 8, (e) => loadSchedule(e.id, opts.from, opts.to));
  inScope.forEach((emp, i) => {
    const perDay: Record<string, AsistenciaSchedule | null> = {};
    Object.entries(scheduleData[i] ?? {}).forEach(([d, templates]) => {
      const t = templates?.[0];
      if (!t) {
        perDay[d] = null;
        return;
      }
      const weekday = WEEKDAYS[new Date(`${d}T00:00:00Z`).getUTCDay()];
      const range = (t.weekdaysRanges ?? []).filter((r) => r.weekday === weekday).sort((a, b) => (a.startTime < b.startTime ? -1 : 1))[0];
      perDay[d] = { name: t.name, start: range?.startTime ?? null, minutes: t.currentDayMinutes ?? 0 };
    });
    schedules[emp.id] = perDay;
  });

  // Approved leave from PeopleForce for the people in scope.
  const sesameByPf = new Map<number, string>();
  inScope.forEach((e) => {
    const pf = pfFor(e);
    if (pf) sesameByPf.set(pf.id, e.id);
  });
  const leave: AsistenciaReport['leave'] = {};
  if (sesameByPf.size) {
    const rows = (await db.raw(
      `SELECT L.employee_id AS emp, CONVERT(char(10), E.entry_date, 23) AS d, LTRIM(RTRIM(L.leave_type_name)) AS t
       FROM peopleforce_leave_requests L
       CROSS APPLY OPENJSON(L.raw_data, '$.entries') WITH (entry_date date '$.date') E
       WHERE L.state = 'approved' AND E.entry_date BETWEEN ? AND ?`,
      [opts.from, opts.to],
    )) as Array<{ emp: number; d: string; t: string | null }>;
    rows.forEach((r) => {
      const sid = sesameByPf.get(r.emp);
      if (!sid) return;
      leave[sid] = leave[sid] ?? {};
      leave[sid][r.d] = r.t ?? 'Ausencia';
    });
  }

  // Managers selectable from the company view: anyone who directly manages someone in Sesame.
  const managers = opts.canSeeCompany
    ? Array.from(
        new Set(
          sesameEmployees
            .map((e) => pfFor(e)?.managerId)
            .filter((id): id is number => typeof id === 'number'),
        ),
      )
        .map((id) => ({ id, name: pfById.get(id)?.name ?? '' }))
        .filter((m) => m.name)
        .sort((a, b) => a.name.localeCompare(b.name))
    : [];

  const label = opts.managerId !== null ? pfById.get(opts.managerId)?.name ?? 'Equipo' : 'Toda la empresa';
  return {
    scope: { mode: opts.managerId === null ? 'company' : 'team', managerId: opts.managerId, label },
    managers,
    from: opts.from,
    to: opts.to,
    today,
    employees,
    days,
    schedules,
    leave,
    dayVolume,
  };
}
