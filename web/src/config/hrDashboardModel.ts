import type { HrEmployeeFact, HrIncapacityRow } from '../api/types';

/**
 * Calculations for the Headcount / HHRR dashboard - the same formulas as HR's reference dashboard:
 * - active at a date = hired on or before it and not terminated on or before it;
 * - monthly turnover = departures in the month / average of headcount at prior month-end and month-end.
 */

// Colors straight from the reference dashboard.
export const C = {
  blue: '#3F8CFF',
  dark: '#323232',
  gray: '#6D7387',
  lightgray: '#B3B4B6',
  blueTint1: '#7FB0FF',
  blueTint2: '#A9CBFF',
  blueTint3: '#D3E5FF',
  grayTint1: '#8D92A2',
  grayTint2: '#ADB1BD',
  navy: '#2867C9',
  red: '#d64545',
};

export const AREA_COLORS: Record<string, string> = { Sales: C.blue, Collection: C.dark, 'Other Areas': C.lightgray };
export const GENDER_COLORS: Record<string, string> = { Female: C.blue, Male: C.dark, 'Not specified': C.lightgray };
export const COUNTRY_PALETTE = ['#3F8CFF', '#323232', '#6D7387', '#B3B4B6', '#7FB0FF', '#ADB1BD'];

const BASE_PALETTE = [C.blue, C.dark, C.gray, C.lightgray, C.blueTint1, C.grayTint1, C.blueTint2, C.grayTint2, C.blueTint3, C.navy];
export function extendedPalette(n: number): string[] {
  return Array.from({ length: n }, (_, i) => BASE_PALETTE[i % BASE_PALETTE.length]);
}

// Headcount budget by country (Finance), copied from the reference dashboard. 'Corporate' is
// added to Mexico in the comparative chart, same as there.
type Budget = Record<string, number>;
const BUDGET_2026_FLAT: Budget = { Mexico: 173, Colombia: 89, Brazil: 54, Peru: 52, Argentina: 35, Corporate: 7 };
export const BUDGET_BY_YEAR: Record<number, Budget[]> = {
  2025: [
    { Mexico: 160, Colombia: 83, Brazil: 59, Peru: 49, Argentina: 35, Corporate: 7 },
    { Mexico: 152, Colombia: 83, Brazil: 59, Peru: 48, Argentina: 34, Corporate: 7 },
    { Mexico: 151, Colombia: 83, Brazil: 59, Peru: 49, Argentina: 34, Corporate: 7 },
    { Mexico: 165, Colombia: 83, Brazil: 59, Peru: 54, Argentina: 36, Corporate: 7 },
    { Mexico: 172, Colombia: 87, Brazil: 58, Peru: 54, Argentina: 36, Corporate: 7 },
    { Mexico: 172, Colombia: 88, Brazil: 58, Peru: 54, Argentina: 36, Corporate: 7 },
    { Mexico: 172, Colombia: 88, Brazil: 57, Peru: 54, Argentina: 37, Corporate: 7 },
    { Mexico: 172, Colombia: 87, Brazil: 57, Peru: 54, Argentina: 37, Corporate: 7 },
    { Mexico: 172, Colombia: 87, Brazil: 57, Peru: 54, Argentina: 37, Corporate: 7 },
    { Mexico: 172, Colombia: 87, Brazil: 57, Peru: 54, Argentina: 37, Corporate: 7 },
    { Mexico: 172, Colombia: 87, Brazil: 57, Peru: 54, Argentina: 37, Corporate: 7 },
    { Mexico: 172, Colombia: 88, Brazil: 57, Peru: 54, Argentina: 37, Corporate: 7 },
  ],
  2026: Array(12).fill(BUDGET_2026_FLAT),
};

export const COUNTRIES = ['Mexico', 'Colombia', 'Brazil', 'Peru', 'Argentina'];

const COUNTRY_KEYS: Record<string, string> = {
  méxico: 'Mexico', mexico: 'Mexico', brasil: 'Brazil', brazil: 'Brazil', perú: 'Peru', peru: 'Peru',
  colombia: 'Colombia', argentina: 'Argentina',
};
const GENDER_KEYS: Record<string, string> = { femenino: 'Female', female: 'Female', masculino: 'Male', male: 'Male' };

// PeopleForce departments -> the reference's Sales / Collection / Other Areas split.
const SALES_DEPARTMENTS = ['comercial', 'ventas', 'call center', 'comercialización', 'franquicia', 'departamento de ventas'];

export interface Emp {
  country: string;
  gender: string;
  brand: string;
  department: string;
  area: 'Sales' | 'Collection' | 'Other Areas';
  /** Collections / courier: 6-month early-departure threshold instead of 12. */
  cm: boolean;
  hireD: Date;
  endD: Date | null;
  term: HrEmployeeFact['term'];
}

const toDate = (s: string) => new Date(`${s}T00:00:00`);

export function normalizeEmployees(rows: HrEmployeeFact[]): Emp[] {
  return rows
    .filter((r) => r.hire)
    .map((r) => {
      const dept = (r.department ?? '').trim();
      const d = dept.toLowerCase();
      const isCollection = d.includes('cobranza') || d.includes('mensaj');
      const area: Emp['area'] = isCollection ? 'Collection' : SALES_DEPARTMENTS.includes(d) ? 'Sales' : 'Other Areas';
      return {
        country: COUNTRY_KEYS[(r.country ?? '').trim().toLowerCase()] ?? 'Unassigned',
        gender: GENDER_KEYS[(r.gender ?? '').trim().toLowerCase()] ?? 'Not specified',
        brand: r.brand?.trim() || '—',
        department: dept || '—',
        area,
        cm: isCollection,
        hireD: toDate(r.hire as string),
        endD: r.end ? toDate(r.end) : null,
        term: r.term,
      };
    });
}

export interface Month {
  key: string;
  y: number;
  m: number;
  endDate: Date;
}

/** Jan 2024 through the current month. */
export function buildMonths(today = new Date()): Month[] {
  const months: Month[] = [];
  let y = 2024;
  let m = 0;
  while (y < today.getFullYear() || (y === today.getFullYear() && m <= today.getMonth())) {
    months.push({ key: `${y}-${String(m + 1).padStart(2, '0')}`, y, m, endDate: new Date(y, m + 1, 0) });
    m += 1;
    if (m > 11) {
      m = 0;
      y += 1;
    }
  }
  return months;
}

export const activeAt = (list: Emp[], date: Date) => list.filter((e) => e.hireD <= date && (!e.endD || e.endD > date));

export function countBy<T extends keyof Emp>(list: Emp[], key: T): Record<string, number> {
  const map: Record<string, number> = {};
  list.forEach((e) => {
    const k = String(e[key]);
    map[k] = (map[k] ?? 0) + 1;
  });
  return map;
}

export type TermFilter = 'total' | 'Voluntario' | 'Involuntario' | 'Mutuo acuerdo';

export interface MonthStat extends Month {
  altas: number;
  bajas: number;
  rate: number;
  hcEnd: number;
}

/** Hires, departures (optionally of one termination type) and turnover per month. */
export function monthlySeries(list: Emp[], months: Month[], term: TermFilter = 'total'): MonthStat[] {
  return months.map((mo) => {
    const start = new Date(mo.y, mo.m, 1);
    const prevEnd = new Date(mo.y, mo.m, 0);
    const altas = list.filter((e) => e.hireD >= start && e.hireD <= mo.endDate).length;
    const bajas = list.filter((e) => e.endD && e.endD >= start && e.endD <= mo.endDate && (term === 'total' || e.term === term)).length;
    const hcStart = activeAt(list, prevEnd).length;
    const hcEnd = activeAt(list, mo.endDate).length;
    const avg = (hcStart + hcEnd) / 2;
    return { ...mo, altas, bajas, hcEnd, rate: avg ? (bajas / avg) * 100 : 0 };
  });
}

/** Turnover for one month, split by a dimension. */
export function turnoverBy(list: Emp[], mo: Month, key: 'country' | 'department'): Array<{ key: string; bajas: number; hcEnd: number; rate: number }> {
  const start = new Date(mo.y, mo.m, 1);
  const prevEnd = new Date(mo.y, mo.m, 0);
  const activeStart = activeAt(list, prevEnd);
  const activeEnd = activeAt(list, mo.endDate);
  const keys = Array.from(new Set(list.map((e) => e[key])));
  return keys.map((k) => {
    const bajas = list.filter((e) => e[key] === k && e.endD && e.endD >= start && e.endD <= mo.endDate).length;
    const hcStart = activeStart.filter((e) => e[key] === k).length;
    const hcEnd = activeEnd.filter((e) => e[key] === k).length;
    const avg = (hcStart + hcEnd) / 2;
    return { key: k, bajas, hcEnd, rate: avg ? (bajas / avg) * 100 : 0 };
  });
}

export function annualSeries(list: Emp[], months: Month[], term: TermFilter): Array<{ y: number; bajas: number; rate: number }> {
  const years = Array.from(new Set(months.map((m) => m.y)));
  return years.map((y) => {
    const ofYear = months.filter((m) => m.y === y);
    const yearStart = new Date(y, 0, 1);
    const yearEnd = ofYear[ofYear.length - 1].endDate;
    const bajas = list.filter((e) => e.endD && e.endD >= yearStart && e.endD <= yearEnd && (term === 'total' || e.term === term)).length;
    const avg = (activeAt(list, new Date(y, 0, 0)).length + activeAt(list, yearEnd).length) / 2;
    return { y, bajas, rate: avg ? (bajas / avg) * 100 : 0 };
  });
}

/** Early departures: Collections < 6 months of tenure, everyone else < 12 months. */
export function noCalidad(list: Emp[], year: 'total' | number) {
  const detail = list
    .filter((e) => e.endD && (year === 'total' || (e.endD as Date).getFullYear() === year))
    .map((e) => {
      const months = ((e.endD as Date).getTime() - e.hireD.getTime()) / (1000 * 60 * 60 * 24 * 30.4368);
      return { ...e, noCalidad: months < (e.cm ? 6 : 12) };
    });
  const total = detail.length;
  const nc = detail.filter((d) => d.noCalidad).length;
  return { total, noCalidad: nc, pct: total ? (nc / total) * 100 : 0, detail };
}

export interface Incap {
  country: string;
  year: number;
  days: number;
}

export function normalizeIncapacities(rows: HrIncapacityRow[]): Incap[] {
  return rows.map((r) => ({
    country: COUNTRY_KEYS[(r.country ?? '').trim().toLowerCase()] ?? 'Unassigned',
    year: r.year,
    days: r.days,
  }));
}
