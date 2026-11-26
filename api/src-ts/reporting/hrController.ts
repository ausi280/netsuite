import type { Request, Response } from 'express';
import db from '../db/connection';
import { getHrBreakdown, getHrEmployeeFacts, getHrIncapacities, getHrSummary, HR_DIMENSIONS } from './hrAnalyticsRepository';
import type { HrDimension } from './hrAnalyticsRepository';
import { getHrDailyHistory, getHrLeaveReport, HR_COUNTRY_KEYS } from './hrLeaveRepository';
import type { UserPermissions } from './permissionsRepository';

/**
 * HR Report is gated like every other report - isAdmin, or 'hr' in allowedEntities - granted
 * per-user from the admin "manage users" screen same as contracts/customers/etc. It has no
 * ENTITY_REGISTRY entry of its own (no generic per-row list/detail/CSV export - see
 * hrAnalyticsRepository.ts) since it's aggregate-only, but the permission key exists purely for
 * this gate (see PermissionKey in types.ts).
 */
export function isHrAllowed(permissions?: UserPermissions): boolean {
  return Boolean(permissions?.isAdmin || permissions?.allowedEntities.has('hr'));
}

function isHrDimension(value: unknown): value is HrDimension {
  return typeof value === 'string' && (HR_DIMENSIONS as string[]).includes(value);
}

/** ?country=Mexico|Brazil|Colombia|Peru|Argentina; anything else (incl. LATAM / missing) = all countries. */
function parseCountry(value: unknown): string | null {
  return typeof value === 'string' && HR_COUNTRY_KEYS.includes(value) ? value : null;
}

function parseActiveOnly(value: unknown): boolean {
  // Defaults to true (current org headcount) - explicit ?activeOnly=false shows everyone ever
  // synced from PeopleForce, including terminated staff.
  return value !== 'false';
}

/** GET /api/reports/hr/summary — total/active/inactive headcount. */
export async function getHrSummaryRoute(req: Request, res: Response): Promise<void> {
  if (!isHrAllowed(req.permissions)) {
    res.status(403).json({ success: false, message: 'No tienes permiso para ver este reporte.' });
    return;
  }

  const data = await getHrSummary(db);
  res.status(200).json({ success: true, data });
}

/** GET /api/reports/hr/analytics?dimension=brand|department|gender|country|status|age|seniority|hiremonth&activeOnly=true|false */
export async function getHrAnalyticsRoute(req: Request, res: Response): Promise<void> {
  if (!isHrAllowed(req.permissions)) {
    res.status(403).json({ success: false, message: 'No tienes permiso para ver este reporte.' });
    return;
  }

  const { dimension } = req.query;
  if (!isHrDimension(dimension)) {
    res.status(400).json({
      success: false,
      message: `Invalid dimension. Expected one of: ${HR_DIMENSIONS.join(', ')}.`,
    });
    return;
  }

  const activeOnly = parseActiveOnly(req.query.activeOnly);
  const data = await getHrBreakdown(db, dimension, activeOnly);
  res.status(200).json({ success: true, dimension, activeOnly, data });
}

/** GET /api/reports/hr/leave?year=YYYY&country= — vacations and other leave (defaults to the current year, all countries). */
export async function getHrLeaveRoute(req: Request, res: Response): Promise<void> {
  if (!isHrAllowed(req.permissions)) {
    res.status(403).json({ success: false, message: 'No tienes permiso para ver este reporte.' });
    return;
  }

  const requested = Number(req.query.year);
  const year = Number.isInteger(requested) && requested >= 2000 && requested <= 2100 ? requested : new Date().getFullYear();
  const data = await getHrLeaveReport(db, year, parseCountry(req.query.country));
  res.status(200).json({ success: true, data });
}

/** GET /api/reports/hr/daily?days=90&country= — active headcount and people on leave per day. */
export async function getHrDailyRoute(req: Request, res: Response): Promise<void> {
  if (!isHrAllowed(req.permissions)) {
    res.status(403).json({ success: false, message: 'No tienes permiso para ver este reporte.' });
    return;
  }

  const requested = Number(req.query.days);
  const days = Number.isInteger(requested) && requested > 0 && requested <= 3660 ? requested : 90;
  const data = await getHrDailyHistory(db, days, parseCountry(req.query.country));
  res.status(200).json({ success: true, data });
}

/** GET /api/reports/hr/employees — anonymized per-employee facts for the Headcount/HHRR dashboard. */
export async function getHrEmployeesRoute(req: Request, res: Response): Promise<void> {
  if (!isHrAllowed(req.permissions)) {
    res.status(403).json({ success: false, message: 'No tienes permiso para ver este reporte.' });
    return;
  }
  const [employees, incapacities] = await Promise.all([getHrEmployeeFacts(db), getHrIncapacities(db)]);
  res.status(200).json({ success: true, data: { employees, incapacities } });
}
