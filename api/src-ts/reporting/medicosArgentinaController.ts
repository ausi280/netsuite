import type { Request, Response } from 'express';
import db from '../db/connection';
import { csvRow } from './csvExport';
import { getMedicosArgentinaReport } from './medicosArgentinaRepository';
import type { UserPermissions } from './permissionsRepository';

/** Shows doctors' bank data (CBU / alias / CUIT), so it's its own explicit grant - not implied by
 * 'contracts' or 'administracion'. */
export function isMedicosArgentinaAllowed(permissions?: UserPermissions): boolean {
  return Boolean(permissions?.isAdmin || permissions?.allowedEntities.has('medicos_argentina'));
}

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const MAX_MONTHS = 24;

function parseMonths(query: Request['query']): { from: string; to: string } | string {
  const { from, to } = query;
  if (typeof from !== 'string' || typeof to !== 'string' || !MONTH.test(from) || !MONTH.test(to) || from > to) {
    return 'Parámetros from/to inválidos (YYYY-MM).';
  }
  const span = (Number(to.slice(0, 4)) - Number(from.slice(0, 4))) * 12 + Number(to.slice(5)) - Number(from.slice(5)) + 1;
  if (span > MAX_MONTHS) return `El periodo máximo es de ${MAX_MONTHS} meses.`;
  return { from, to };
}

/** GET /api/reports/medicos-argentina?from=YYYY-MM&to=YYYY-MM */
export async function getMedicosArgentinaRoute(req: Request, res: Response): Promise<void> {
  if (!isMedicosArgentinaAllowed(req.permissions)) {
    res.status(403).json({ success: false, message: 'No tienes permiso para ver este reporte.' });
    return;
  }
  const range = parseMonths(req.query);
  if (typeof range === 'string') {
    res.status(400).json({ success: false, message: range });
    return;
  }
  const data = await getMedicosArgentinaReport(db, range.from, range.to);
  res.status(200).json({ success: true, data });
}

/** GET /api/reports/medicos-argentina/export?from&to - one row per contract, with the doctor's
 * payment columns repeated, so it can be filtered/pivoted in Excel. */
export async function exportMedicosArgentinaRoute(req: Request, res: Response): Promise<void> {
  if (!isMedicosArgentinaAllowed(req.permissions)) {
    res.status(403).json({ success: false, message: 'No tienes permiso para ver este reporte.' });
    return;
  }
  const range = parseMonths(req.query);
  if (typeof range === 'string') {
    res.status(400).json({ success: false, message: range });
    return;
  }
  const report = await getMedicosArgentinaReport(db, range.from, range.to);
  const cell = (v: string | number | null) => (v === null ? '' : String(v));
  const lines = [
    csvRow(['Mes', 'Médico', 'CUIT', 'Condición de facturación', 'CBU', 'Alias', 'Visitadora', 'Contratos del mes', 'Tarifa c/u (ARS)', 'Total médico (ARS)', 'Contrato', 'Fecha de alta', 'Cliente', 'Estatus', 'Vendedor']),
  ];
  for (const month of report.months) {
    for (const m of month.medicos) {
      for (const c of m.contracts) {
        lines.push(
          csvRow([month.month, m.nombre, m.cuit, m.condicionFacturacion, m.cbu, m.alias, m.visitadora, m.contratos, m.tarifa, m.total, c.numero, c.fechaAlta, c.cliente, c.estatus, c.vendedor].map(cell)),
        );
      }
    }
  }
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="medicos-argentina-${range.from}_${range.to}.csv"`);
  res.status(200).send(`﻿${lines.join('')}`);
}
