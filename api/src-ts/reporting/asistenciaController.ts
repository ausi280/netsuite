import type { Request, Response } from 'express';
import db from '../db/connection';
import { buildAsistenciaReport, resolveManagerId } from './asistenciaRepository';
import { buildVacacionesReport } from './vacacionesRepository';
import type { UserPermissions } from './permissionsRepository';

/**
 * Reporte Asistencia access:
 * - admin, 'hr' or the standalone 'asistencia' grant: the whole company, and can switch to any
 *   manager's team;
 * - otherwise, anyone who manages people in PeopleForce sees their own reporting tree, and only
 *   that - the server never sends other teams' rows.
 */
export function isAsistenciaCompanyAllowed(permissions?: UserPermissions): boolean {
  return Boolean(permissions?.isAdmin || permissions?.allowedEntities.has('hr') || permissions?.allowedEntities.has('asistencia'));
}

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const MAX_DAYS = 62;

/** Same scoping as the Asistencia report: company viewers may pick any manager (or the whole
 * company); everyone else gets their own reporting tree, or null = no access. */
async function resolveScope(req: Request): Promise<{ managerId: number | null; canSeeCompany: boolean } | null> {
  const canSeeCompany = isAsistenciaCompanyAllowed(req.permissions);
  if (canSeeCompany) {
    const requested = Number(req.query.managerId);
    return { managerId: Number.isInteger(requested) && requested > 0 ? requested : null, canSeeCompany };
  }
  const managerId = await resolveManagerId(db, { oid: req.auditUser?.oid ?? null, email: req.auditUser?.username ?? null });
  return managerId === null ? null : { managerId, canSeeCompany };
}

/** GET /api/reports/asistencia/vacaciones?year=YYYY&managerId= — "Vacaciones": days taken, PeopleForce
 * balance, next expiry (estimated) and permisos by type, for the viewer's people. Same access as Asistencia. */
export async function getVacacionesRoute(req: Request, res: Response): Promise<void> {
  const scope = await resolveScope(req);
  if (!scope) {
    res.status(403).json({ success: false, message: 'No tienes colaboradores a cargo en PeopleForce.' });
    return;
  }
  const thisYear = Number(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City', year: 'numeric' }).format(new Date()));
  const year = Number(req.query.year) || thisYear;
  if (!Number.isInteger(year) || year < 2024 || year > thisYear + 1) {
    res.status(400).json({ success: false, message: 'Año inválido.' });
    return;
  }
  try {
    const data = await buildVacacionesReport(db, { year, ...scope });
    res.status(200).json({ success: true, data });
  } catch (err) {
    res.status(502).json({ success: false, message: `No se pudo leer PeopleForce: ${err instanceof Error ? err.message : String(err)}` });
  }
}

/** GET /api/reports/asistencia?from=YYYY-MM-DD&to=YYYY-MM-DD&managerId= */
export async function getAsistenciaRoute(req: Request, res: Response): Promise<void> {
  const { from, to } = req.query;
  if (typeof from !== 'string' || typeof to !== 'string' || !ISO.test(from) || !ISO.test(to) || from > to) {
    res.status(400).json({ success: false, message: 'Parámetros from/to inválidos (YYYY-MM-DD).' });
    return;
  }
  const span = (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000;
  if (span > MAX_DAYS) {
    res.status(400).json({ success: false, message: `El periodo máximo es de ${MAX_DAYS} días.` });
    return;
  }

  const canSeeCompany = isAsistenciaCompanyAllowed(req.permissions);
  let managerId: number | null;
  if (canSeeCompany) {
    const requested = Number(req.query.managerId);
    managerId = Number.isInteger(requested) && requested > 0 ? requested : null;
  } else {
    managerId = await resolveManagerId(db, { oid: req.auditUser?.oid ?? null, email: req.auditUser?.username ?? null });
    if (managerId === null) {
      res.status(403).json({ success: false, message: 'No tienes colaboradores a cargo en PeopleForce.' });
      return;
    }
  }

  try {
    const data = await buildAsistenciaReport(db, { from, to, managerId, canSeeCompany });
    res.status(200).json({ success: true, data });
  } catch (err) {
    res.status(502).json({ success: false, message: `No se pudo leer Sesame: ${err instanceof Error ? err.message : String(err)}` });
  }
}
