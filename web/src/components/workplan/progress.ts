import type { WorkPlanMetaProgress, WorkPlanProgress } from '../../api/types';

export const MONTH_NAMES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];

export function money(n: number): string {
  return `$${Math.round(n).toLocaleString('es-MX')}`;
}

/**
 * % of the month that should be done by `today`: 100 for a past month, 0 for a future one, the
 * share of elapsed days for the current one.
 */
export function expectedPace(year: number, month: number, today: string): number {
  const key = `${year}-${String(month).padStart(2, '0')}`;
  const todayKey = today.slice(0, 7);
  if (key < todayKey) return 100;
  if (key > todayKey) return 0;
  const days = new Date(year, month, 0).getDate();
  return Math.round((Number(today.slice(8, 10)) / days) * 100);
}

export function percent(p: WorkPlanMetaProgress): number | null {
  if (p.meta === null || p.meta <= 0 || p.real === null) return null;
  return Math.round((p.real / p.meta) * 100);
}

export type PaceTone = 'good' | 'warn' | 'bad' | 'none';

/** Green when on pace for the month so far, amber at 70% of pace or more, red below. */
export function paceTone(pct: number | null, pace: number): PaceTone {
  if (pct === null) return 'none';
  if (pace <= 0) return 'none';
  if (pct >= pace) return 'good';
  if (pct >= pace * 0.7) return 'warn';
  return 'bad';
}

/** Average of each meta's % (capped at 100), over the metas that apply. */
export function overallPercent(progress: WorkPlanProgress): number | null {
  // venta_core_facturado has no meta, so it never counts here.
  const values = [progress.visitas, progress.prospectos, progress.venta_core, progress.venta_genetica, progress.venta_unidades].map(percent).filter((v): v is number => v !== null);
  if (values.length === 0) return null;
  return Math.round(values.reduce((s, v) => s + Math.min(v, 100), 0) / values.length);
}
