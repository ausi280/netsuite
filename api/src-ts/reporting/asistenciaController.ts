import type { Request, Response } from 'express';
import db from '../db/connection';
import { buildAsistenciaReport, resolveManagerId } from './asistenciaRepository';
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
