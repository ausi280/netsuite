import { useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { LoadingState } from '../common/LoadingState';
import { ErrorState } from '../common/ErrorState';
import { useAsistencia } from '../../hooks/useAsistencia';
import type { AsistenciaDay, AsistenciaEmployee, AsistenciaReport, AsistenciaSchedule } from '../../api/types';
import { ASIS_DAYS, ASIS_DICT, ASIS_MONTHS, type AsisDict, type WhyCode } from '../../config/asistenciaI18n';
import { LOCALES, type HrLang } from '../../config/hrDashboardI18n';
import s from './AsistenciaView.module.css';

/**
 * Reporte Asistencia (the "Asistencia" module of the HR report) - check-ins, lunch breaks and check-outs from Sesame (live), scoped server
 * side to the viewer's team (PeopleForce reporting lines). Same layout and rules as HR's preview:
 * - late = check-in more than `tolerance` minutes after the shift start; serious from `grave`;
 * - more than 3 h late = the assigned shift doesn't match, flagged for review instead;
 * - "Confianza" / "GUARDIA" schedules are exempt;
 * - a scheduled day with no check-in is "Sin checada", unless PeopleForce has approved leave.
 */

const EXEMPT = ['Confianza', 'GUARDIA'];
const MISMATCH_MIN = 180;
// Group key for people with no manager in PeopleForce (shown translated).
const NO_MANAGER = '__none__';
// Sesame account for CryoHoldco starts mid-2025; nothing to page back to before that.
const MIN_DATE = '2025-07-01';

type Status = 'ok' | 'late' | 'grave' | 'miss' | 'leave' | 'na' | 'off' | 'empty';

interface Cell {
  d: string;
  st: Status;
  rec?: AsistenciaDay;
  sched?: AsistenciaSchedule | null;
  diff: number | null;
  ho: boolean;
  noOut: boolean;
  enCurso: boolean;
  mismatch?: boolean;
  why?: WhyCode;
  whyArg?: string;
  leaveType?: string;
}

interface Row {
  e: AsistenciaEmployee;
  idx: number;
  cells: Cell[];
  s: { ok: number; late: number; grave: number; miss: number; leave: number; na: number; ho: number; noOut: number; lateMin: number; evalu: number };
}

const toMin = (t: string | null | undefined) => {
  if (!t) return null;
  const [h, m] = t.split(':').map(Number);
  return h * 60 + m;
};
const D = (x: string) => new Date(`${x}T00:00:00Z`);
const iso = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (x: string, n: number) => {
  const d = D(x);
  d.setUTCDate(d.getUTCDate() + n);
  return iso(d);
};
const dow = (x: string) => (D(x).getUTCDay() + 6) % 7; // 0 = lunes
const fmtDate = (x: string, lang: HrLang) => new Intl.DateTimeFormat(LOCALES[lang], { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' }).format(D(x));
const hm = (min: number) => `${Math.floor(min / 60)}:${String(Math.abs(min % 60)).padStart(2, '0')}`;
const mexicoToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City' }).format(new Date());

function periodDays(mode: 'week' | 'month', anchor: string): string[] {
  if (mode === 'week') {
    const start = addDays(anchor, -dow(anchor));
    return Array.from({ length: 7 }, (_, k) => addDays(start, k));
  }
  const d = D(anchor);
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth();
  const n = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return Array.from({ length: n }, (_, k) => iso(new Date(Date.UTC(y, m, k + 1))));
}

function periodLabel(mode: 'week' | 'month', days: string[], lang: HrLang): string {
  const MONTHS = ASIS_MONTHS[lang];
  const a = D(days[0]);
  const b = D(days[days.length - 1]);
  if (mode === 'month') return `${MONTHS[a.getUTCMonth()].replace(/^./, (c) => c.toUpperCase())} ${a.getUTCFullYear()}`;
  const am = MONTHS[a.getUTCMonth()].slice(0, 3);
  const bm = MONTHS[b.getUTCMonth()].slice(0, 3);
  return `${a.getUTCDate()}${am !== bm ? ` ${am}` : ''} – ${b.getUTCDate()} ${bm} ${b.getUTCFullYear()}`;
}

/** A weekday where barely anyone checked in is a holiday / non-working day, not mass absence. */
function makeIsWorkday(volume: Record<string, number>) {
  const weekday = Object.entries(volume)
    .filter(([d]) => dow(d) < 5)
    .map(([, n]) => n)
    .sort((a, b) => a - b);
  const median = weekday.length ? weekday[Math.floor(weekday.length / 2)] : 0;
  return (d: string) => dow(d) < 5 && (volume[d] ?? 0) >= median * 0.5;
}

function buildCell(data: AsistenciaReport, e: AsistenciaEmployee, d: string, tol: number, grave: number, isWorkday: (d: string) => boolean): Cell {
  const base: Cell = { d, st: 'empty', diff: null, ho: false, noOut: false, enCurso: false };
  if (d > data.today) return { ...base, why: 'future' };
  const rec = data.days[e.id]?.[d];
  const scheds = data.schedules[e.id] ?? {};
  const sched = scheds[d];
  const leaveType = data.leave[e.id]?.[d];

  if (rec) {
    const enCurso = d === data.today && rec.out === null;
    const cell: Cell = { ...base, rec, sched, ho: rec.ho, noOut: rec.out === null && !enCurso, enCurso, leaveType };
    if (sched && EXEMPT.includes(sched.name)) return { ...cell, st: 'na', why: 'exempt', whyArg: sched.name };
    if (!sched || !sched.start) return { ...cell, st: 'na', why: 'noSchedule' };
    const diff = (toMin(rec.in) as number) - (toMin(sched.start) as number);
    if (diff > MISMATCH_MIN) {
      return { ...cell, diff, st: 'na', mismatch: true, why: 'mismatch', whyArg: String(diff) };
    }
    return { ...cell, diff, st: diff <= tol ? 'ok' : diff >= grave ? 'grave' : 'late' };
  }

  if (leaveType) return { ...base, sched, st: 'leave', leaveType, why: 'leave', whyArg: leaveType };

  const hasAnySchedule = Object.values(scheds).some(Boolean);
  if (hasAnySchedule) {
    // Sesame leaves holidays and days off out of the schedule.
    if (!sched || !sched.minutes) return { ...base, st: dow(d) < 5 ? 'off' : 'empty', why: dow(d) < 5 ? 'offNoShift' : 'weekend' };
    if (!isWorkday(d)) return { ...base, sched, st: 'off', why: 'off' };
    if (d === data.today) return { ...base, sched, st: 'empty', why: 'notYet' };
    return { ...base, sched, st: 'miss', why: 'miss' };
  }
  if (!isWorkday(d)) return { ...base, st: dow(d) < 5 ? 'off' : 'empty', why: dow(d) < 5 ? 'off' : 'weekend' };
  return { ...base, st: 'empty', why: 'noSchedule' };
}

export function AsistenciaView({ lang }: { lang: HrLang }) {
  const t = ASIS_DICT[lang];
  const DAYS = ASIS_DAYS[lang];
  const MONTHS = ASIS_MONTHS[lang];
  const nf = new Intl.NumberFormat(LOCALES[lang]);
  const fmtN = (n: number) => nf.format(n);
  const whyText = (c: Cell) => (c.why ? t.why[c.why](c.whyArg ?? '') : '');
  const managerLabel = (g: string) => (g === NO_MANAGER ? t.noManager : g);
  const today = mexicoToday();
  const [mode, setMode] = useState<'week' | 'month'>('week');
  const [anchor, setAnchor] = useState(today);
  const [tol, setTol] = useState(10);
  const [grave, setGrave] = useState(30);
  const [sort, setSort] = useState<'name' | 'late'>('name');
  const [anon, setAnon] = useState(false);
  const [managerId, setManagerId] = useState<number | null>(null);
  // One collaborator's history only ('' = everyone in scope).
  const [empId, setEmpId] = useState('');
  const [detail, setDetail] = useState<{ row: Row; cell: Cell } | null>(null);
  const dlg = useRef<HTMLDialogElement>(null);

  const days = useMemo(() => periodDays(mode, anchor), [mode, anchor]);
  const { data, isLoading, isError, error, refetch, isFetching } = useAsistencia(days[0], days[days.length - 1], managerId);

  const rows: Row[] = useMemo(() => {
    if (!data) return [];
    const isWorkday = makeIsWorkday(data.dayVolume);
    // idx stays the position in the full list, so anonymized names don't change with the filter.
    return data.employees.flatMap((e, idx) => {
      if (empId && e.id !== empId) return [];
      const cells = days.map((d) => buildCell(data, e, d, tol, grave, isWorkday));
      const st = { ok: 0, late: 0, grave: 0, miss: 0, leave: 0, na: 0, ho: 0, noOut: 0, lateMin: 0, evalu: 0 };
      cells.forEach((c) => {
        if (c.st in st) st[c.st as keyof typeof st] += 1;
        if (c.st === 'ok' || c.st === 'late' || c.st === 'grave') st.evalu += 1;
        if ((c.st === 'late' || c.st === 'grave') && c.diff !== null) st.lateMin += c.diff;
        if (c.ho) st.ho += 1;
        if (c.noOut) st.noOut += 1;
      });
      return [{ e, idx, cells, s: st }];
    });
  }, [data, days, tol, grave, empId]);

  const displayName = (r: Row) => (anon ? `${t.anonName} ${String(r.idx + 1).padStart(3, '0')}` : r.e.name);
  const isCompany = data?.scope.mode === 'company';

  const shiftMonth = (n: number) => {
    const d = D(anchor);
    d.setUTCDate(1);
    d.setUTCMonth(d.getUTCMonth() + n);
    return iso(d);
  };
  const prev = () => setAnchor(mode === 'week' ? addDays(anchor, -7) : shiftMonth(-1));
  const next = () => setAnchor(mode === 'week' ? addDays(anchor, 7) : shiftMonth(1));

  const openDetail = (row: Row, cell: Cell) => {
    setDetail({ row, cell });
    dlg.current?.showModal();
  };

  const downloadCSV = () => {
    const lab: Partial<Record<Status, string>> = { ok: t.onTime, late: t.late, grave: t.grave, na: t.naRow, miss: t.miss, leave: t.leave };
    const out: Array<Array<string | number>> = [t.csvHead];
    rows.forEach((r) =>
      r.cells.forEach((c) => {
        const l = lab[c.st];
        if (!l) return;
        out.push([
          r.e.manager ?? t.noManager,
          displayName(r),
          r.e.dept,
          c.d,
          c.rec?.in ?? '',
          c.rec?.lunchOut ?? '',
          c.rec?.lunchIn ?? '',
          c.rec ? (c.enCurso ? t.inProgress : c.rec.out ?? '') : '',
          c.sched?.name ?? '',
          l,
          (c.st === 'late' || c.st === 'grave') && c.diff !== null ? c.diff : '',
          c.rec?.tipo ?? '',
          c.leaveType ?? '',
        ]);
      }),
    );
    const csv = `﻿${out.map((l) => l.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\r\n')}`;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    a.download = `asistencia_${(data?.scope.label ?? 'equipo').replace(/\s+/g, '_')}_${days[0]}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };

  // ---- Check-outs and overtime: every day with a recorded check-out (days still open don't count).
  // Overtime = worked time beyond that day's scheduled minutes, when the schedule has them.
  const outDays = rows.flatMap((r) =>
    r.cells
      .filter((c) => c.rec && c.rec.out !== null && !c.enCurso)
      .map((c) => {
        const rec = c.rec as AsistenciaDay;
        const sched = c.sched?.minutes ?? 0;
        return { r, c, rec, outMin: (toMin(rec.out) as number) + (rec.outNextDay ? 1440 : 0), sched, extra: sched > 0 ? Math.max(0, rec.workedMin - sched) : 0 };
      }),
  );
  const outByEmp = rows
    .map((r) => {
      const list = outDays.filter((o) => o.r === r);
      return {
        r,
        n: list.length,
        avgOut: list.length ? Math.round(list.reduce((a, o) => a + o.outMin, 0) / list.length) : null,
        daysExtra: list.filter((o) => o.extra > 0).length,
        extra: list.reduce((a, o) => a + o.extra, 0),
      };
    })
    .filter((x) => x.n > 0)
    .sort((a, b) => b.extra - a.extra || displayName(a.r).localeCompare(displayName(b.r)));
  const clock = (min: number) => `${String(Math.floor((min % 1440) / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;

  const downloadOutCSV = () => {
    const out: Array<Array<string | number>> = [t.csvOutHead];
    outDays.forEach((o) =>
      out.push([
        o.r.e.manager ?? t.noManager,
        displayName(o.r),
        o.r.e.dept,
        o.c.d,
        DAYS[dow(o.c.d)],
        o.rec.in,
        o.rec.out ?? '',
        o.rec.outNextDay ? addDays(o.c.d, 1) : o.c.d,
        o.rec.tipo,
        o.c.sched?.name ?? '',
        hm(o.rec.workedMin),
        o.sched ? hm(o.sched) : '',
        o.extra ? hm(o.extra) : '',
      ]),
    );
    const csv = `﻿${out.map((l) => l.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\r\n')}`;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    a.download = `salidas_horas_extra_${(data?.scope.label ?? 'equipo').replace(/\s+/g, '_')}_${days[0]}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };

  // ---- Tipo de registro: days and people per type (Home office, Oficina · CryoHoldco, ...).
  const typeMap = new Map<string, { days: number; emps: Set<string> }>();
  rows.forEach((r) =>
    r.cells.forEach((c) => {
      if (!c.rec) return;
      const x = typeMap.get(c.rec.tipo) ?? { days: 0, emps: new Set<string>() };
      x.days += 1;
      x.emps.add(r.e.id);
      typeMap.set(c.rec.tipo, x);
    }),
  );
  const typeRows = [...typeMap.entries()].sort((a, b) => b[1].days - a[1].days);

  // ---- Totals
  const T = rows.reduce(
    (acc, r) => {
      (Object.keys(r.s) as Array<keyof Row['s']>).forEach((k) => {
        acc[k] = (acc[k] ?? 0) + r.s[k];
      });
      return acc;
    },
    {} as Record<keyof Row['s'], number>,
  );
  const who = (k: keyof Row['s']) => rows.filter((r) => r.s[k] > 0).length;
  const mism = rows.reduce((a, r) => a + r.cells.filter((c) => c.mismatch).length, 0);
  const punct = T.evalu ? `${Math.round((T.ok / T.evalu) * 1000) / 10}%` : '—';
  const statusRows: Array<[string, string, number, number]> = [
    [t.onTime, 'var(--ok)', T.ok ?? 0, who('ok')],
    [t.late, 'var(--late)', T.late ?? 0, who('late')],
    [t.grave, 'var(--grave)', T.grave ?? 0, who('grave')],
    [t.missWorkday, 'var(--miss)', T.miss ?? 0, who('miss')],
    [t.leavePf, 'var(--leave)', T.leave ?? 0, who('leave')],
    [t.noOutRow, 'var(--dark)', T.noOut ?? 0, who('noOut')],
    [t.homeOffice, 'var(--ho)', T.ho ?? 0, who('ho')],
    [t.naRow, 'var(--na)', T.na ?? 0, who('na')],
  ];

  const top = rows
    .filter((r) => r.s.late + r.s.grave > 0)
    .sort((a, b) => b.s.late + b.s.grave - (a.s.late + a.s.grave) || b.s.lateMin - a.s.lateMin)
    .slice(0, 10);
  const maxN = top.length ? top[0].s.late + top[0].s.grave : 1;

  const naCount = rows.filter((r) => r.cells.some((c) => c.why === 'noSchedule')).length;
  const offDays = data
    ? days.filter((d) => d <= data.today && dow(d) < 5 && !makeIsWorkday(data.dayVolume)(d)).map((d) => `${D(d).getUTCDate()} ${MONTHS[D(d).getUTCMonth()].slice(0, 3)}`)
    : [];
  const noManager = isCompany ? rows.filter((r) => !r.e.manager).length : 0;

  // ---- Matrix groups: by direct manager whenever the view spans more than one.
  const sorter =
    sort === 'late'
      ? (a: Row, b: Row) => b.s.late + b.s.grave - (a.s.late + a.s.grave) || b.s.lateMin - a.s.lateMin || displayName(a).localeCompare(displayName(b))
      : (a: Row, b: Row) => displayName(a).localeCompare(displayName(b));
  const groups = new Map<string, Row[]>();
  rows.forEach((r) => {
    const g = r.e.manager ?? NO_MANAGER;
    groups.set(g, [...(groups.get(g) ?? []), r]);
  });
  const grouped = groups.size > 1;
  const groupKeys = [...groups.keys()].sort((a, b) => Number(a === NO_MANAGER) - Number(b === NO_MANAGER) || a.localeCompare(b));
  const wk = mode === 'week';
  const lastInData = data ? (days[days.length - 1] > data.today ? data.today : days[days.length - 1]) : today;

  return (
      <div className={s.root}>
        <h1 className={s.title}>{t.title}</h1>
        <p className={s.sub}>{t.sub}</p>

        <div className={s.filters}>
          <label className={s.f}>
            {t.period}
            <select value={mode} onChange={(e) => setMode(e.target.value as 'week' | 'month')}>
              <option value="week">{t.week}</option>
              <option value="month">{t.month}</option>
            </select>
          </label>
          <div className={s.nav}>
            <button type="button" aria-label={t.prevPeriod} onClick={prev} disabled={days[0] <= MIN_DATE}>
              ‹
            </button>
            <button type="button" aria-label={t.nextPeriod} onClick={next} disabled={days[days.length - 1] >= today}>
              ›
            </button>
          </div>
          {data && data.managers.length > 0 ? (
            <label className={s.f}>
              {t.teamOf}
              <select
                value={managerId ?? ''}
                onChange={(e) => {
                  setManagerId(e.target.value ? Number(e.target.value) : null);
                  setEmpId('');
                }}
              >
                <option value="">{t.wholeCompany}</option>
                {data.managers.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          {data && data.employees.length > 1 ? (
            <label className={s.f}>
              {t.collaborator}
              <select value={empId} onChange={(e) => setEmpId(e.target.value)}>
                <option value="">{t.allCollaborators}</option>
                {data.employees
                  .map((e, idx) => ({ e, label: anon ? `${t.anonName} ${String(idx + 1).padStart(3, '0')}` : e.name }))
                  .sort((a, b) => a.label.localeCompare(b.label))
                  .map(({ e, label }) => (
                    <option key={e.id} value={e.id}>
                      {label}
                    </option>
                  ))}
              </select>
            </label>
          ) : null}
          <label className={s.f}>
            {t.tolerance} <input type="number" min={0} max={60} value={tol} onChange={(e) => Number(e.target.value) >= 0 && setTol(Number(e.target.value))} />
          </label>
          <label className={s.f}>
            {t.graveFrom} <input type="number" min={1} max={180} value={grave} onChange={(e) => Number(e.target.value) > 0 && setGrave(Number(e.target.value))} />
          </label>
          <label className={s.f}>
            {t.order}
            <select value={sort} onChange={(e) => setSort(e.target.value as 'name' | 'late')}>
              <option value="name">{t.byName}</option>
              <option value="late">{t.byLate}</option>
            </select>
          </label>
          <button type="button" className={s.btn} onClick={downloadCSV} disabled={!rows.length}>
            {t.csv}
          </button>
          <label className={s.chk}>
            <input type="checkbox" checked={anon} onChange={(e) => setAnon(e.target.checked)} /> {t.hideNames}
          </label>
        </div>
        <p className={s.hint}>
          <b>{t.hintLead}</b>
          {t.hint}
          {isFetching && data ? t.updating : ''}
        </p>

        {isLoading && !data ? <LoadingState label={t.loading} /> : null}
        {isError ? <ErrorState message={error instanceof Error ? error.message : t.loadError} onRetry={() => refetch()} /> : null}

        {data ? (
          <>
            <div className={s.sechead}>
              <span className={s.secT}>
                {t.consolidated} <span>{isCompany ? t.company : t.team}</span>
              </span>
              <span className={s.secM}>
                {periodLabel(mode, days, lang)} · {t.asOf} {fmtDate(lastInData, lang)} · {t.employeesN(fmtN(data.employees.length))} · {data.scope.mode === 'company' ? t.wholeCompany : data.scope.label}
              </span>
            </div>

            <div className={s.row2}>
              <section className={s.card}>
                <h2>{t.byStatus}</h2>
                <table className={s.t}>
                  <thead>
                    <tr>
                      <th>{t.status}</th>
                      <th className={s.num}>{t.days}</th>
                      <th className={s.num}>{t.employees}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {statusRows.map(([l, c, n, w]) => (
                      <tr key={l}>
                        <td>
                          <i className={s.sq} style={{ background: c }} />
                          {l}
                        </td>
                        <td className={s.num}>{fmtN(n)}</td>
                        <td className={s.num}>{fmtN(w)}</td>
                      </tr>
                    ))}
                    <tr>
                      <td>
                        <b style={{ fontWeight: 600 }}>{t.punctuality}</b>
                      </td>
                      <td className={s.num}>
                        <b style={{ fontWeight: 600, color: 'var(--ok)' }}>{punct}</b>
                      </td>
                      <td className={s.num} style={{ color: 'var(--muted)' }}>
                        {t.ofEntries(T.ok ?? 0, T.evalu ?? 0)}
                      </td>
                    </tr>
                    <tr>
                      <td>{t.lateMinutes}</td>
                      <td className={s.num}>{fmtN(T.lateMin ?? 0)}</td>
                      <td className={s.num} />
                    </tr>
                  </tbody>
                </table>
              </section>

              <section className={s.card}>
                <h2>{t.byType}</h2>
                <table className={s.t}>
                  <thead>
                    <tr>
                      <th>{t.type}</th>
                      <th className={s.num}>{t.days}</th>
                      <th className={s.num}>{t.employees}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {typeRows.length ? (
                      typeRows.map(([tipo, x]) => (
                        <tr key={tipo}>
                          <td>{tipo}</td>
                          <td className={s.num}>{fmtN(x.days)}</td>
                          <td className={s.num}>{fmtN(x.emps.size)}</td>
                        </tr>
                      ))
                    ) : (
                      <tr>
                        <td className={s.empty} colSpan={3}>
                          —
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </section>

              <section className={s.card}>
                <h2>{t.lateByEmployee}</h2>
                <div className={s.scroll}>
                  <table className={s.t}>
                    {top.length ? (
                      <>
                        <thead>
                          <tr>
                            <th>{t.employee}</th>
                            <th className={s.num}>{t.lates}</th>
                            <th className={s.num}>{t.graves}</th>
                            <th className={s.num}>{t.minutes}</th>
                            <th className={s.num}>{t.punctuality}</th>
                          </tr>
                        </thead>
                        <tbody>
                          {top.map((r) => {
                            const n = r.s.late + r.s.grave;
                            return (
                              <tr key={r.e.id}>
                                <td>
                                  {displayName(r)}
                                  <div className={s.bar}>
                                    <i className={r.s.grave ? s.g : undefined} style={{ width: `${Math.max(6, (n / maxN) * 100)}%` }} />
                                  </div>
                                </td>
                                <td className={s.num}>{n}</td>
                                <td className={s.num} style={{ color: r.s.grave ? 'var(--grave)' : 'inherit' }}>
                                  {r.s.grave}
                                </td>
                                <td className={s.num}>{r.s.lateMin}</td>
                                <td className={s.num}>{r.s.evalu ? `${Math.round((r.s.ok / r.s.evalu) * 100)}%` : '—'}</td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </>
                    ) : (
                      <tbody>
                        <tr>
                          <td className={s.empty}>{t.noLates}</td>
                        </tr>
                      </tbody>
                    )}
                  </table>
                </div>
                <div className={s.facts}>
                  {naCount ? (
                    <div>
                      <b>{t.factNoSchedule(naCount)}</b>
                      {t.factNoScheduleTail}
                    </div>
                  ) : null}
                  {mism ? (
                    <div>
                      <b>{t.factMismatch(mism)}</b>
                      {t.factMismatchTail}
                    </div>
                  ) : null}
                  {offDays.length ? (
                    <div>
                      {t.factOffDays}
                      <b>{offDays.join(', ')}</b>.
                    </div>
                  ) : null}
                  {noManager ? (
                    <div>
                      <b>{noManager}</b>
                      {t.factNoManager(noManager)}
                    </div>
                  ) : null}
                  {!naCount && !mism && !offDays.length && !noManager ? <div>{t.noFacts}</div> : null}
                </div>
              </section>
            </div>

            <section className={`${s.card} ${s.full}`}>
              <h2>{wk ? t.matrixWeek : t.matrixMonth}</h2>
              <div className={s.legend}>
                <span>
                  <i className={s.sq} style={{ background: 'var(--ok)' }} />
                  {t.onTime}
                </span>
                <span>
                  <i className={s.sq} style={{ background: 'var(--late)' }} />
                  {t.late}
                </span>
                <span>
                  <i className={s.sq} style={{ background: 'var(--grave)' }} />
                  {t.grave}
                </span>
                <span>
                  <i className={s.sq} style={{ background: 'var(--miss)' }} />
                  {t.miss}
                </span>
                <span>
                  <i className={s.sq} style={{ background: 'var(--leave)' }} />
                  {t.leave}
                </span>
                <span>
                  <i className={s.sq} style={{ background: 'var(--na)' }} />
                  {t.naRow}
                </span>
                <span>
                  <i className={s.sq} style={{ background: '#DADDE1' }} />
                  {t.off}
                </span>
                <span>
                  <b style={{ color: 'var(--ho)', fontWeight: 600, marginRight: 5 }}>HO</b>
                  {t.homeOffice}
                </span>
                <span>
                  <b style={{ color: 'var(--grave)', fontWeight: 600, marginRight: 5 }}>{t.noOutLegend}</b>
                  {t.noOutLegendTail}
                </span>
              </div>
              <div className={s.scroll}>
                <table className={`${s.m} ${wk ? s.wk : s.mo}`}>
                  <thead>
                    <tr>
                      <th className={s.name} style={{ textAlign: 'left', paddingLeft: 12 }}>
                        {t.employee}
                      </th>
                      {days.map((d) =>
                        wk ? (
                          <th key={d}>
                            {DAYS[dow(d)]} {D(d).getUTCDate()}
                          </th>
                        ) : (
                          <th key={d} title={`${DAYS[dow(d)]} ${D(d).getUTCDate()}`}>
                            {DAYS[dow(d)][0]}
                            <br />
                            {D(d).getUTCDate()}
                          </th>
                        ),
                      )}
                      <th style={{ textAlign: 'right', paddingRight: 12 }}>{t.summary}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {groupKeys.map((g) => {
                      const list = [...(groups.get(g) ?? [])].sort(sorter);
                      const depts = [...new Set(list.map((r) => r.e.dept))].join(', ');
                      return [
                        grouped ? (
                          <tr className={s.group} key={`g-${g}`}>
                            <td colSpan={days.length + 2}>
                              {managerLabel(g)} <span className={s.gs}>· {list.length} · {depts}</span>
                            </td>
                          </tr>
                        ) : null,
                        ...list.map((r) => {
                          const lt = r.s.late + r.s.grave;
                          return (
                            <tr key={r.e.id}>
                              <td className={s.name}>
                                <div className={s.n}>{displayName(r)}</div>
                                <div className={s.d}>{r.e.dept}</div>
                              </td>
                              {r.cells.map((c) => {
                                const click = c.st !== 'off' && c.st !== 'empty';
                                const cls = [s.cell, s[`st-${c.st}`], c.ho ? s.hasHo : '', c.noOut ? s.noOut : '', click ? s.clickable : ''].filter(Boolean).join(' ');
                                const label = `${displayName(r)}, ${DAYS[dow(c.d)]} ${D(c.d).getUTCDate()}: ${c.rec ? `${t.entryWord} ${c.rec.in}` : whyText(c)}`;
                                let inner: ReactNode = null;
                                if (wk) {
                                  if (c.rec) {
                                    inner = (
                                      <>
                                        <span className={s.in}>{c.rec.in}</span>
                                        <span className={s.out}>
                                          {c.noOut ? <span className={s.noOutTag}>{t.noOutLegend}</span> : c.enCurso ? t.inProgress : `→ ${c.rec.out}`}
                                          {c.ho ? (
                                            <>
                                              {' · '}
                                              <span className={s.ho}>HO</span>
                                            </>
                                          ) : null}
                                        </span>
                                        {c.st === 'late' || c.st === 'grave' ? <span className={s.flag}>+{c.diff} min</span> : null}
                                      </>
                                    );
                                  } else if (c.st === 'miss') inner = <span className={s.flag}>{t.miss}</span>;
                                  else if (c.st === 'leave') inner = <span className={s.flag}>{c.leaveType}</span>;
                                  else if (c.st === 'off') inner = <span className={s.out}>{t.off}</span>;
                                  else inner = <span className={s.out}>—</span>;
                                }
                                return (
                                  <td key={c.d}>
                                    {click ? (
                                      <button type="button" className={cls} aria-label={label} title={label} onClick={() => openDetail(r, c)}>
                                        {inner}
                                      </button>
                                    ) : (
                                      <div className={cls} title={whyText(c)}>
                                        {inner}
                                      </div>
                                    )}
                                  </td>
                                );
                              })}
                              <td className={s.sum}>
                                <b style={{ fontWeight: 600, color: lt ? (r.s.grave ? 'var(--grave)' : 'var(--late-ink)') : 'var(--ok)' }}>{lt}</b> {t.lateShort}
                                <br />
                                <span style={{ color: 'var(--muted)' }}>{r.s.evalu ? `${Math.round((r.s.ok / r.s.evalu) * 100)}%` : '—'} {t.punctualShort}</span>
                                {r.s.miss ? (
                                  <>
                                    <br />
                                    <span style={{ color: 'var(--miss)' }}>{r.s.miss} {t.missShort}</span>
                                  </>
                                ) : null}
                              </td>
                            </tr>
                          );
                        }),
                      ];
                    })}
                    {!rows.length ? (
                      <tr>
                        <td colSpan={days.length + 2} className={s.empty}>
                          {t.noRows}
                        </td>
                      </tr>
                    ) : null}
                  </tbody>
                </table>
              </div>
            </section>

            <section className={`${s.card} ${s.full}`}>
              <h2>{t.outTitle}</h2>
              <p className={s.hint} style={{ margin: '0 0 10px' }}>
                {t.outHint}
              </p>
              <div style={{ marginBottom: 10 }}>
                <button type="button" className={s.btn} onClick={downloadOutCSV} disabled={!outDays.length}>
                  {t.csvOut}
                </button>
              </div>
              <div className={s.scroll}>
                {!outDays.length ? (
                  <p className={s.empty}>{t.noOuts}</p>
                ) : empId ? (
                  <table className={s.t}>
                    <thead>
                      <tr>
                        <th>{t.colDate}</th>
                        <th>{t.colIn}</th>
                        <th>{t.colOut}</th>
                        <th>{t.type}</th>
                        <th className={s.num}>{t.colWorked}</th>
                        <th className={s.num}>{t.colScheduled}</th>
                        <th className={s.num}>{t.colExtra}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {outDays.map((o) => (
                        <tr key={o.c.d}>
                          <td>
                            {DAYS[dow(o.c.d)]} {fmtDate(o.c.d, lang)}
                          </td>
                          <td>{o.rec.in}</td>
                          <td>
                            {o.rec.out}
                            {o.rec.outNextDay ? <span style={{ color: 'var(--muted)' }}>{t.nextDay}</span> : null}
                          </td>
                          <td>{o.rec.tipo}</td>
                          <td className={s.num}>{hm(o.rec.workedMin)}</td>
                          <td className={s.num}>{o.sched ? hm(o.sched) : '—'}</td>
                          <td className={s.num} style={{ color: o.extra ? 'var(--ho)' : 'var(--muted)', fontWeight: o.extra ? 600 : 400 }}>
                            {o.extra ? hm(o.extra) : '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : (
                  <>
                    <table className={s.t}>
                      <thead>
                        <tr>
                          <th>{t.employee}</th>
                          <th className={s.num}>{t.daysWithOut}</th>
                          <th className={s.num}>{t.avgOut}</th>
                          <th className={s.num}>{t.daysExtra}</th>
                          <th className={s.num}>{t.colExtra}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {outByEmp.map((x) => (
                          <tr key={x.r.e.id}>
                            <td>
                              {displayName(x.r)}
                              <div style={{ color: 'var(--muted)', fontSize: 12 }}>{x.r.e.dept}</div>
                            </td>
                            <td className={s.num}>{x.n}</td>
                            <td className={s.num}>{x.avgOut === null ? '—' : clock(x.avgOut)}</td>
                            <td className={s.num}>{x.daysExtra}</td>
                            <td className={s.num} style={{ color: x.extra ? 'var(--ho)' : 'var(--muted)', fontWeight: x.extra ? 600 : 400 }}>
                              {x.extra ? hm(x.extra) : '—'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    <p className={s.hint}>{t.outPickOne}</p>
                  </>
                )}
              </div>
            </section>
          </>
        ) : null}

        <dialog ref={dlg} className={s.dialog} aria-labelledby="asisDlgName" onClick={(e) => e.target === dlg.current && dlg.current?.close()}>
          {detail ? <Detail row={detail.row} cell={detail.cell} tol={tol} name={displayName(detail.row)} t={t} lang={lang} why={whyText(detail.cell)} /> : null}
          <div className={s.dfoot}>
            <button type="button" className={`${s.btn} ${s.btnPrimary}`} onClick={() => dlg.current?.close()}>
              {t.close}
            </button>
          </div>
        </dialog>
      </div>
  );
}

function Detail({ row, cell: c, tol, name, t, lang, why }: { row: Row; cell: Cell; tol: number; name: string; t: AsisDict; lang: HrLang; why: string }) {
  const dd = D(c.d);
  const DAYS = ASIS_DAYS[lang];
  const MONTHS = ASIS_MONTHS[lang];
  const badges: Partial<Record<Status, [string, string, string]>> = {
    ok: [t.onTime, 'var(--ok)', 'var(--ok-bg)'],
    late: [t.late, 'var(--late-ink)', 'var(--late-bg)'],
    grave: [t.grave, 'var(--grave)', 'var(--grave-bg)'],
    na: [c.mismatch ? t.reviewShift : t.notEvaluated, 'var(--na)', 'var(--na-bg)'],
    miss: [t.miss, 'var(--miss)', 'var(--miss-bg)'],
    leave: [t.leave, 'var(--leave)', 'var(--leave-bg)'],
  };
  const b = badges[c.st];
  const badge = b ? (
    <span className={s.badge} style={{ color: b[1], background: b[2] }}>
      {b[0]}
    </span>
  ) : null;
  const pend = (t: string) => <span className={s.pend}>{t}</span>;
  const line = (k: string, x: ReactNode) => (
    <div className={s.tl} key={k}>
      <span className={s.k}>{k}</span>
      <span className={s.x}>{x}</span>
    </div>
  );
  const r = c.rec;
  return (
    <>
      <div className={s.dh}>
        <div className={s.dhN} id="asisDlgName">
          {name}
        </div>
        <div className={s.dhD}>
          {row.e.dept} · {t.dlgDate(DAYS[dow(c.d)], dd.getUTCDate(), MONTHS[dd.getUTCMonth()], dd.getUTCFullYear())}
        </div>
      </div>
      <div className={s.tlw}>
        {r ? (
          <>
            {line(
              t.dIn,
              <>
                {r.in}
                {badge}
                {c.diff !== null && c.diff > tol ? <span style={{ color: 'var(--muted)' }}> (+{c.diff} min)</span> : null}
              </>,
            )}
            {line(t.dLunchOut, r.lunchOut ?? pend(t.noLunch))}
            {line(t.dLunchIn, r.lunchIn ?? (r.lunchOut ? pend(t.noLunchBack) : pend('—')))}
            {line(
              t.dOut,
              c.enCurso ? pend(t.dayInProgress) : r.out === null ? <span style={{ color: 'var(--grave)' }}>{t.noCheckOut}</span> : `${r.out}${r.outNextDay ? t.nextDay : ''}`,
            )}
            {line(
              t.dSchedule,
              <>
                {c.sched ? c.sched.name : t.noScheduleAssigned}
                {c.sched?.start ? <span style={{ color: 'var(--muted)' }}> ({t.starts} {c.sched.start})</span> : null}
              </>,
            )}
            {line(
              t.dWorked,
              <>
                {hm(r.workedMin)}
                {c.sched?.minutes ? <span style={{ color: 'var(--muted)' }}> {t.of} {hm(c.sched.minutes)} {t.ofTheoretical}</span> : null}
              </>,
            )}
            {line(t.dMode, c.ho ? <span style={{ color: 'var(--ho)' }}>{t.homeOffice}</span> : t.onSite)}
            {line(t.dType, r.tipo)}
            {line(t.dDevice, r.origin ?? '—')}
            {c.leaveType ? line(t.dLeave, `${c.leaveType} (PeopleForce)`) : null}
            {why ? line(t.dNote, why) : null}
          </>
        ) : (
          <>
            {line(t.status, badge)}
            {c.sched ? line(t.dSchedule, `${c.sched.name}${c.sched.start ? ` (${t.starts} ${c.sched.start})` : ''}`) : null}
            {line(t.dDetail, why)}
          </>
        )}
      </div>
    </>
  );
}
