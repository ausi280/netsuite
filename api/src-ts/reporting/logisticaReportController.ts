import type { Request, Response } from 'express';
import knex from '../db/connection';
import {
  ESTADO_RESUMEN_LABELS,
  getPostventaByAsunto,
  getPostventaByMonth,
  getPostventaByOwner,
  getPostventaOwnerOptions,
  getPostventaResueltosByMonth,
  getPostventaSummary,
  getPostventaTicketsForExport,
  getPostventaTicketsPaged,
  titleSegments,
} from './postventaRepository';
import type { PostventaFilters, PostventaTicketRow } from './postventaRepository';
import { csvRow, formatExportValue } from './csvExport';
import type { UserPermissions } from './permissionsRepository';

/**
 * Reporte de tickets de Logística - the Postventa report (postventaController.ts) over the Zammad
 * "Operaciones::Logística" group instead: the same four status buckets, by-month / by-agent /
 * resolved-by-month breakdowns, detail grid and CSV. The by-asunto breakdown uses the tipo de
 * solicitud from the ticket title, and the marca filter matches the title too (see titleSegments) -
 * the Logística form fills neither asunto nor empresa. No Reembolsos section (Postventa-only).
 */
const LOGISTICA_GROUP = 'Operaciones::Logística';

/** Standalone grant, same shape as 'postventa' - the Logística ticket form itself stays open to
 * every signed-in user; only this report needs it. */
export function isLogisticaReportAllowed(permissions?: UserPermissions): boolean {
  return Boolean(permissions?.isAdmin || permissions?.allowedEntities.has('logistica_reporte'));
}

function isDateOnly(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
}

function parseFilters(req: Request): PostventaFilters {
  const { dateFrom, dateTo, ownerId, marca } = req.query;
  return {
    group: LOGISTICA_GROUP,
    asuntoFromTitle: true,
    dateFrom: isDateOnly(dateFrom) ? dateFrom : undefined,
    dateTo: isDateOnly(dateTo) ? dateTo : undefined,
    ownerId: typeof ownerId === 'string' && ownerId.trim() !== '' ? ownerId.trim() : undefined,
    marca: typeof marca === 'string' && marca.trim() !== '' ? marca.trim() : undefined,
  };
}

function deny(req: Request, res: Response): boolean {
  if (isLogisticaReportAllowed(req.permissions)) return false;
  res.status(403).json({ success: false, message: 'No tienes permiso para ver este reporte.' });
  return true;
}

/** GET /api/reports/logistica/reporte?dateFrom=&dateTo=&ownerId=&marca= - status tiles plus every
 * chart's data in one call (same shape as Marketing's tickets section). */
export async function getLogisticaReportRoute(req: Request, res: Response): Promise<void> {
  if (deny(req, res)) return;

  const filters = parseFilters(req);
  const [summary, byMonth, byOwner, byAsunto, resueltosByMonth] = await Promise.all([
    getPostventaSummary(knex, filters),
    getPostventaByMonth(knex, filters),
    getPostventaByOwner(knex, filters),
    getPostventaByAsunto(knex, filters),
    getPostventaResueltosByMonth(knex, filters),
  ]);
  res.status(200).json({ success: true, summary, byMonth, byOwner, byAsunto, resueltosByMonth });
}

/** GET /api/reports/logistica/reporte/opciones - dueño and marca dropdown options (unfiltered). */
export async function getLogisticaReportOptionsRoute(req: Request, res: Response): Promise<void> {
  if (deny(req, res)) return;

  const [owners, titles] = await Promise.all([
    getPostventaOwnerOptions(knex, LOGISTICA_GROUP),
    knex('zammad_tickets').where('group_name', LOGISTICA_GROUP).select('title') as Promise<Array<{ title: string | null }>>,
  ]);
  const marcas = Array.from(new Set(titles.map((t) => titleSegments(t.title).marca).filter((m): m is string => Boolean(m)))).sort();
  res.status(200).json({ success: true, owners, marcas });
}

/** GET /api/reports/logistica/reporte/tickets?...&page=&pageSize= - the paginated detail grid. */
export async function listLogisticaTicketsRoute(req: Request, res: Response): Promise<void> {
  if (deny(req, res)) return;

  const result = await getPostventaTicketsPaged(knex, parseFilters(req), req.query.page, req.query.pageSize);
  res.status(200).json({ success: true, ...result });
}

const EXPORT_COLUMNS: Array<{ key: keyof PostventaTicketRow | 'marca' | 'tipo'; header: string }> = [
  { key: 'number', header: 'Número' },
  { key: 'title', header: 'Título' },
  { key: 'marca', header: 'Marca' },
  { key: 'tipo', header: 'Tipo de Solicitud' },
  { key: 'estado_resumen', header: 'Estatus' },
  { key: 'state_name', header: 'Estado Zammad' },
  { key: 'priority_name', header: 'Prioridad' },
  { key: 'owner_name', header: 'Dueño' },
  { key: 'customer_email', header: 'Solicitante' },
  { key: 'created_at_zammad', header: 'Fecha de Creación' },
  { key: 'first_response_at_zammad', header: 'Fecha de Primera Atención' },
  { key: 'close_at_zammad', header: 'Fecha de Cierre' },
  { key: 'updated_at_zammad', header: 'Actualizado' },
];

/** GET /api/reports/logistica/reporte/export?dateFrom=&dateTo=&ownerId=&marca= - CSV of the filtered tickets. */
export async function exportLogisticaTicketsRoute(req: Request, res: Response): Promise<void> {
  if (deny(req, res)) return;

  const rows = await getPostventaTicketsForExport(knex, parseFilters(req));

  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="logistica-tickets.csv"');
  res.write('﻿');
  res.write(csvRow(EXPORT_COLUMNS.map((c) => c.header)));
  for (const row of rows) {
    const { marca, tipo } = titleSegments(row.title);
    res.write(
      csvRow(
        EXPORT_COLUMNS.map((c) => {
          if (c.key === 'marca') return marca ?? '';
          if (c.key === 'tipo') return tipo ?? '';
          if (c.key === 'estado_resumen') return ESTADO_RESUMEN_LABELS[row.estado_resumen];
          return formatExportValue(c.key, row[c.key]);
        }),
      ),
    );
  }
  res.end();
}
