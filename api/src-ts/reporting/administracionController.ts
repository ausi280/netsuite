import type { Request, Response } from 'express';
import knex from '../db/connection';
import { getAnualidadesFlujoReport, getAnualidadesReport, getChurnReport, getStorageReport } from './administracionRepository';
import type { UserPermissions } from './permissionsRepository';

/** Standalone grant, same shape as 'postventa'/'hr'. */
export function isAdministracionAllowed(permissions?: UserPermissions): boolean {
  return Boolean(permissions?.isAdmin || permissions?.allowedEntities.has('administracion'));
}

/** ?empresa= - one empresa's subsidiaria key ('5', '20', 'BR-CORDVIDA'...); absent/invalid = all. */
function empresaParam(value: unknown): string | null {
  return typeof value === 'string' && /^[A-Za-z0-9-]{1,30}$/.test(value) ? value : null;
}

function isDateOnly(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
}

/** GET /api/reports/administracion?from=&to=&churnFrom=&churnTo= - storage counts for servicios
 * dated within [from, to] (`from` omitted = since the beginning, `to` omitted = today), plus
 * abandonment over [churnFrom, churnTo] (default: January 1st of `to`'s year through `to`). */
export async function getAdministracionReportRoute(req: Request, res: Response): Promise<void> {
  if (!isAdministracionAllowed(req.permissions)) {
    res.status(403).json({ success: false, message: 'No tienes permiso para ver este reporte.' });
    return;
  }

  const from = isDateOnly(req.query.from) ? req.query.from : null;
  const to = isDateOnly(req.query.to) ? req.query.to : new Date().toISOString().slice(0, 10);
  const churnFrom = isDateOnly(req.query.churnFrom) ? req.query.churnFrom : `${to.slice(0, 4)}-01-01`;
  const churnTo = isDateOnly(req.query.churnTo) ? req.query.churnTo : to;
  if ((from && from > to) || churnFrom > churnTo) {
    res.status(400).json({ success: false, message: 'La fecha inicial debe ser anterior a la final.' });
    return;
  }

  const [storage, churn] = await Promise.all([getStorageReport(knex, from, to), getChurnReport(knex, churnFrom, churnTo)]);
  res.status(200).json({ success: true, data: { storage, churn: { from: churnFrom, to: churnTo, rows: churn } } });
}

function isMonth(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(value);
}

/** GET /api/reports/administracion/anualidades?from=YYYY-MM&to=YYYY-MM - anualidades by due-month
 * cosecha and country (default: the last 12 months through the current one; future months allowed). */
export async function getAnualidadesRoute(req: Request, res: Response): Promise<void> {
  if (!isAdministracionAllowed(req.permissions)) {
    res.status(403).json({ success: false, message: 'No tienes permiso para ver este reporte.' });
    return;
  }

  const now = new Date();
  const currentMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const yearAgo = new Date(now.getFullYear(), now.getMonth() - 11, 1);
  const from = isMonth(req.query.from) ? req.query.from : `${yearAgo.getFullYear()}-${String(yearAgo.getMonth() + 1).padStart(2, '0')}`;
  const to = isMonth(req.query.to) ? req.query.to : currentMonth;
  if (from > to) {
    res.status(400).json({ success: false, message: 'El mes inicial debe ser anterior al final.' });
    return;
  }

  const data = await getAnualidadesReport(knex, from, to, empresaParam(req.query.empresa));
  res.status(200).json({ success: true, data });
}

/** GET /api/reports/administracion/anualidades/flujo?from=YYYY-MM&to=YYYY-MM - anualidades that
 * start / are charged / end per month and country (default: January-December of the current year). */
export async function getAnualidadesFlujoRoute(req: Request, res: Response): Promise<void> {
  if (!isAdministracionAllowed(req.permissions)) {
    res.status(403).json({ success: false, message: 'No tienes permiso para ver este reporte.' });
    return;
  }

  const year = new Date().getFullYear();
  const from = isMonth(req.query.from) ? req.query.from : `${year}-01`;
  const to = isMonth(req.query.to) ? req.query.to : `${year}-12`;
  if (from > to) {
    res.status(400).json({ success: false, message: 'El mes inicial debe ser anterior al final.' });
    return;
  }

  const data = await getAnualidadesFlujoReport(knex, from, to, empresaParam(req.query.empresa));
  res.status(200).json({ success: true, data });
}
