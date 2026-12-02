import axios from 'axios';
import type { Knex } from 'knex';
import { getPeopleforceConfig } from '../config';
import { cached, mapLimit } from '../http/sesameHttpClient';
import { descendantsOf, loadPeopleforce, mexicoToday } from './asistenciaRepository';

/**
 * HR report "Vacaciones" - per person in the viewer's scope (same PeopleForce reporting tree as
 * Asistencia): vacation days taken in the year, the current balance, the next expiry and the
 * permisos taken by type.
 *
 *  - Taken / permisos: approved peopleforce_leave_requests entries dated in the year (synced hourly),
 *    counted per calendar day (half days 0.5), like the HR "Vacaciones y Ausencias" section.
 *  - Balance ("pendientes"): live from PeopleForce, GET employees/{id}/leave_balances, the
 *    Vacaciones leave type (31469). Cached 30 minutes.
 *  - Total a disfrutar = taken + pendientes.
 *  - Next expiry - ESTIMATED: PeopleForce doesn't expose it. For the Mexico policies ("18 meses
 *    vencimiento"), each service year earns the LFT days (12, 14, 16, 18, 20, then +2 every 5 years
 *    from year 6) at its anniversary, and they expire 18 months later; days used are taken from the
 *    oldest period first, so the balance belongs to the newest periods (the year still accruing,
 *    pro rata, first). The oldest period still holding part of the balance is the next to expire.
 *    Other countries' policies: no expiry shown.
 */

const VACACIONES_LEAVE_TYPE_ID = 31469;
const EXPIRY_MONTHS = 18;
const MEXICO_POLICY = /m[eé]xico/i;
const MIN = 60 * 1000;

export interface VacacionesRow {
  id: number;
  name: string;
  area: string;
  manager: string | null;
  location: string | null;
  hired_on: string | null;
  policy: string | null;
  /** Approved vacation days dated in the year. */
  tomados: number;
  /** PeopleForce balance today (null = PeopleForce has no vacation balance for this person). */
  pendientes: number | null;
  /** tomados + pendientes. */
  total: number | null;
  /** Estimated - see the file comment. null = nothing to expire / not a Mexico policy. */
  vencimiento: { dias: number; fecha: string } | null;
  /** Approved non-vacation leave in the year, per type: days (or hours, per the type's unit). */
  permisos: Array<{ tipo: string; cantidad: number; unidad: string }>;
}

export interface VacacionesReport {
  year: number;
  today: string;
  scope: { mode: 'company' | 'team'; managerId: number | null; label: string };
  managers: Array<{ id: number; name: string }>;
  rows: VacacionesRow[];
}

interface PfBalance {
  balance: number | null;
  leave_type: { id: number } | null;
  leave_type_policy: { name: string | null } | null;
}

function loadVacationBalance(employeeId: number): Promise<{ balance: number; policy: string | null } | null> {
  return cached(`pfbal|${employeeId}`, 30 * MIN, async () => {
    const { url, apiKey } = getPeopleforceConfig();
    const res = await axios.get<{ data: PfBalance[] }>(`${url}/employees/${employeeId}/leave_balances`, {
      headers: { 'X-API-KEY': apiKey, Accept: 'application/json' },
      timeout: 20000,
    });
    const vac = (res.data.data ?? []).find((b) => b.leave_type?.id === VACACIONES_LEAVE_TYPE_ID);
    return vac ? { balance: Number(vac.balance ?? 0), policy: vac.leave_type_policy?.name ?? null } : null;
  });
}

/** LFT (2023 reform) vacation days for the given service year (1 = first year). */
export function lftDays(serviceYear: number): number {
  if (serviceYear <= 0) return 0;
  if (serviceYear <= 5) return 10 + serviceYear * 2;
  return 22 + Math.floor((serviceYear - 6) / 5) * 2;
}

const addMonths = (isoDate: string, n: number) => {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1 + n, 1));
  const last = new Date(Date.UTC(dt.getUTCFullYear(), dt.getUTCMonth() + 1, 0)).getUTCDate();
  dt.setUTCDate(Math.min(d, last));
  return dt.toISOString().slice(0, 10);
};

/** See the file comment. */
export function estimateNextExpiry(hiredOn: string, balance: number, today: string): { dias: number; fecha: string } | null {
  if (!(balance > 0)) return null;
  // Service years completed so far, and how far into the current one we are.
  let completed = 0;
  while (addMonths(hiredOn, 12 * (completed + 1)) <= today) completed += 1;
  const lastAnniv = addMonths(hiredOn, 12 * completed);
  const nextAnniv = addMonths(hiredOn, 12 * (completed + 1));
  const span = Date.parse(nextAnniv) - Date.parse(lastAnniv);
  const fraction = span > 0 ? Math.min(1, Math.max(0, (Date.parse(today) - Date.parse(lastAnniv)) / span)) : 0;

  // Periods newest first: the accruing one (earned at nextAnniv), then each completed one.
  const periods: Array<{ days: number; expires: string }> = [{ days: lftDays(completed + 1) * fraction, expires: addMonths(nextAnniv, EXPIRY_MONTHS) }];
  for (let k = completed; k >= 1; k -= 1) {
    const expires = addMonths(addMonths(hiredOn, 12 * k), EXPIRY_MONTHS);
    if (expires <= today) break;
    periods.push({ days: lftDays(k), expires });
  }

  let left = balance;
  let oldest: { dias: number; fecha: string } | null = null;
  for (const p of periods) {
    if (left <= 0) break;
    const take = Math.min(left, p.days);
    if (take > 0) oldest = { dias: Math.round(take * 10) / 10, fecha: p.expires };
    left -= take;
  }
  // More balance than the valid periods explain (manual adjustments): the excess sits in the oldest.
  if (left > 0 && oldest) oldest = { dias: Math.round((oldest.dias + left) * 10) / 10, fecha: oldest.fecha };
  return oldest;
}

export async function buildVacacionesReport(db: Knex, opts: { year: number; managerId: number | null; canSeeCompany: boolean }): Promise<VacacionesReport> {
  const today = mexicoToday();
  const people = await loadPeopleforce(db);
  const pfById = new Map(people.map((p) => [p.id, p]));
  const team = opts.managerId !== null ? descendantsOf(people, opts.managerId) : null;
  const scopedIds = people.filter((p) => p.active && (!team || team.has(p.id))).map((p) => p.id);

  const details = new Map<number, { area: string; location: string | null; hired_on: string | null }>();
  for (let i = 0; i < scopedIds.length; i += 1000) {
    const rows = (await db('peopleforce_employees')
      .whereIn('peopleforce_id', scopedIds.slice(i, i + 1000))
      .select('peopleforce_id', 'department_name', 'location_name', db.raw('CONVERT(char(10), hired_on, 23) AS hired_on'))) as Array<{
      peopleforce_id: number;
      department_name: string | null;
      location_name: string | null;
      hired_on: string | null;
    }>;
    rows.forEach((r) => details.set(r.peopleforce_id, { area: r.department_name?.trim() || 'Sin área', location: r.location_name, hired_on: r.hired_on }));
  }

  // Approved leave entries in the year, per employee and type.
  const from = `${opts.year}-01-01`;
  const to = `${opts.year}-12-31`;
  const leaveRows = scopedIds.length
    ? ((await db.raw(
        `SELECT L.employee_id AS emp, L.leave_type_id AS type_id, LTRIM(RTRIM(L.leave_type_name)) AS tipo,
                ISNULL(L.tracking_time_in, 'days') AS unidad, SUM(ISNULL(E.entry_amount, 1)) AS cantidad
         FROM peopleforce_leave_requests L
         CROSS APPLY OPENJSON(L.raw_data, '$.entries') WITH (entry_date date '$.date', entry_amount decimal(10, 2) '$.amount') E
         WHERE L.state = 'approved' AND E.entry_date BETWEEN ? AND ?
         GROUP BY L.employee_id, L.leave_type_id, LTRIM(RTRIM(L.leave_type_name)), ISNULL(L.tracking_time_in, 'days')`,
        [from, to],
      )) as Array<{ emp: number; type_id: number | null; tipo: string | null; unidad: string; cantidad: number | string }>)
    : [];
  const scoped = new Set(scopedIds);
  const tomados = new Map<number, number>();
  const permisos = new Map<number, VacacionesRow['permisos']>();
  leaveRows.forEach((r) => {
    if (!scoped.has(r.emp)) return;
    const n = Number(r.cantidad);
    if (r.type_id === VACACIONES_LEAVE_TYPE_ID) tomados.set(r.emp, (tomados.get(r.emp) ?? 0) + n);
    else permisos.set(r.emp, [...(permisos.get(r.emp) ?? []), { tipo: r.tipo || 'Ausencia', cantidad: n, unidad: r.unidad === 'hours' ? 'horas' : 'días' }]);
  });

  const balances = await mapLimit(scopedIds, 6, (id) => loadVacationBalance(id).catch(() => null));

  const rows: VacacionesRow[] = scopedIds.map((id, i) => {
    const p = pfById.get(id)!;
    const d = details.get(id);
    const bal = balances[i];
    const taken = Math.round((tomados.get(id) ?? 0) * 10) / 10;
    const pendientes = bal ? Math.round(bal.balance * 10) / 10 : null;
    return {
      id,
      name: p.name,
      area: d?.area ?? 'Sin área',
      manager: p.managerId ? pfById.get(p.managerId)?.name ?? null : null,
      location: d?.location ?? null,
      hired_on: d?.hired_on ?? null,
      policy: bal?.policy ?? null,
      tomados: taken,
      pendientes,
      total: pendientes === null ? null : Math.round((taken + pendientes) * 10) / 10,
      vencimiento: bal && d?.hired_on && MEXICO_POLICY.test(bal.policy ?? '') ? estimateNextExpiry(d.hired_on, bal.balance, today) : null,
      permisos: (permisos.get(id) ?? []).sort((a, b) => b.cantidad - a.cantidad),
    };
  });
  rows.sort((a, b) => a.area.localeCompare(b.area) || a.name.localeCompare(b.name));

  // Company viewers can switch to any manager's team (managers of someone active).
  const managers = opts.canSeeCompany
    ? [...new Set(people.filter((p) => p.active && p.managerId).map((p) => p.managerId as number))]
        .map((id) => ({ id, name: pfById.get(id)?.name ?? '' }))
        .filter((m) => m.name)
        .sort((a, b) => a.name.localeCompare(b.name))
    : [];
  const label = opts.managerId !== null ? pfById.get(opts.managerId)?.name ?? 'Equipo' : 'Toda la empresa';
  return { year: opts.year, today, scope: { mode: opts.managerId === null ? 'company' : 'team', managerId: opts.managerId, label }, managers, rows };
}
