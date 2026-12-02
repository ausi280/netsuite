import type { Request, Response } from 'express';
import knex from '../db/connection';
import { getLegacyDb } from '../db/legacyDbConnection';
import { scopeVendedorIds } from './commercialScope';
import { fail, requireScope } from './crmLeadsController';
import { DRILL_METRICS, type DrillMetric, getDashboard, getDashboardLeads, legacyIdsFor } from './crmDashboardRepository';
import { isProspectosAllowed } from './prospectosController';

/** Dashboard de leads (M5) - see crmDashboardRepository.ts. */

const isDate = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));
const MAX_DAYS = 400;

function parseRange(from: unknown, to: unknown): { from: string; to: string } | string {
  if (!isDate(from) || !isDate(to) || from > to) return 'Provide a valid date range (YYYY-MM-DD, from <= to).';
  if (Date.parse(to) - Date.parse(from) > MAX_DAYS * 864e5) return 'El rango máximo es de 13 meses.';
  return { from, to };
}

/** GET /api/reports/crm/dashboard?from&to — the caller's own scope (vendedor / gerente's team / everyone). */
export async function getCrmDashboardRoute(req: Request, res: Response): Promise<void> {
  const scope = await requireScope(req, res);
  if (!scope) return;
  const range = parseRange(req.query.from, req.query.to);
  if (typeof range === 'string') return fail(res, 400, range);
  const ids = scopeVendedorIds(scope);
  const legacy = ids === null ? null : await legacyIdsFor(knex, getLegacyDb(), ids).catch(() => []);
  const data = await getDashboard(knex, getLegacyDb(), { ...range, ownerIds: ids, includeBandeja: scope.kind === 'all' }, legacy);
  res.status(200).json({ success: true, data, scope: scope.kind });
}

/** GET /api/reports/comercial/dashboard?dateFrom&dateTo — whole company, for the Reporte Comercial. */
export async function getComercialDashboardRoute(req: Request, res: Response): Promise<void> {
  if (!isProspectosAllowed(req.permissions)) return fail(res, 403, 'No tienes permiso para ver este reporte.');
  const range = parseRange(req.query.dateFrom, req.query.dateTo);
  if (typeof range === 'string') return fail(res, 400, range);
  const data = await getDashboard(knex, getLegacyDb(), { ...range, ownerIds: null, includeBandeja: true }, null);
  res.status(200).json({ success: true, data, scope: 'all' });
}

function drillQuery(req: Request): { metric: DrillMetric; tipo?: string; asesor?: string } | string {
  const metric = req.query.metric;
  if (typeof metric !== 'string' || !(DRILL_METRICS as readonly string[]).includes(metric)) return 'Indicador no válido.';
  const str = (v: unknown) => (typeof v === 'string' && v.trim() && v.length <= 200 ? v : undefined);
  return { metric: metric as DrillMetric, tipo: str(req.query.tipo), asesor: str(req.query.asesor) };
}

/** GET /api/reports/crm/dashboard/leads?from&to&metric[&tipo][&asesor] — the leads behind a number (own scope). */
export async function getCrmDashboardLeadsRoute(req: Request, res: Response): Promise<void> {
  const scope = await requireScope(req, res);
  if (!scope) return;
  const range = parseRange(req.query.from, req.query.to);
  if (typeof range === 'string') return fail(res, 400, range);
  const q = drillQuery(req);
  if (typeof q === 'string') return fail(res, 400, q);
  const ids = scopeVendedorIds(scope);
  const legacy = ids === null ? null : await legacyIdsFor(knex, getLegacyDb(), ids).catch(() => []);
  const data = await getDashboardLeads(knex, getLegacyDb(), { ...range, ownerIds: ids, includeBandeja: scope.kind === 'all' }, legacy, q);
  res.status(200).json({ success: true, data });
}

/** GET /api/reports/comercial/dashboard/leads?dateFrom&dateTo&metric[&tipo][&asesor] — whole company. */
export async function getComercialDashboardLeadsRoute(req: Request, res: Response): Promise<void> {
  if (!isProspectosAllowed(req.permissions)) return fail(res, 403, 'No tienes permiso para ver este reporte.');
  const range = parseRange(req.query.dateFrom, req.query.dateTo);
  if (typeof range === 'string') return fail(res, 400, range);
  const q = drillQuery(req);
  if (typeof q === 'string') return fail(res, 400, q);
  const data = await getDashboardLeads(knex, getLegacyDb(), { ...range, ownerIds: null, includeBandeja: true }, null, q);
  res.status(200).json({ success: true, data });
}
