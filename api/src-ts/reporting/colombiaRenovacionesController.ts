import type { Request, Response } from 'express';
import { bootstrap } from '../bootstrap';
import { getColombiaRenovacionesReport } from './colombiaRenovacionesRepository';
import type { ColombiaRenovacionRow } from './colombiaRenovacionesRepository';
import { csvRow } from './csvExport';
import { isContractsAllowed } from './contractReportsController';

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

interface ParsedDateRange {
  ok: true;
  dateFrom: string;
  dateTo: string;
}

interface DateRangeError {
  ok: false;
  message: string;
}

function parseDateRange(query: Request['query']): ParsedDateRange | DateRangeError {
  const dateFrom = typeof query.dateFrom === 'string' ? query.dateFrom.trim() : '';
  const dateTo = typeof query.dateTo === 'string' ? query.dateTo.trim() : '';

  if (!ISO_DATE.test(dateFrom) || !ISO_DATE.test(dateTo)) {
    return { ok: false, message: 'Provide ?dateFrom=YYYY-MM-DD and ?dateTo=YYYY-MM-DD.' };
  }
  if (dateFrom > dateTo) {
    return { ok: false, message: 'dateFrom must not be after dateTo.' };
  }

  return { ok: true, dateFrom, dateTo };
}

/** GET /api/reports/colombia-renovaciones?dateFrom=YYYY-MM-DD&dateTo=YYYY-MM-DD */
export async function listColombiaRenovacionesRoute(req: Request, res: Response): Promise<void> {
  const permissions = req.permissions;
  if (!isContractsAllowed(permissions)) {
    res.status(403).json({ success: false, message: 'No tienes permiso para ver este reporte.' });
    return;
  }

  const range = parseDateRange(req.query);
  if (!range.ok) {
    res.status(400).json({ success: false, message: range.message });
    return;
  }

  try {
    const data = await getColombiaRenovacionesReport(bootstrap().http, range.dateFrom, range.dateTo);
    res.status(200).json({ success: true, data });
  } catch (error) {
    console.error('Error fetching Colombia renovaciones report:', error);
    res.status(502).json({ success: false, message: 'No se pudieron cargar las renovaciones.' });
  }
}

// Headers match the spreadsheet Colombia asked for, column for column.
const EXPORT_COLUMNS: Array<{ key: keyof ColombiaRenovacionRow; header: string }> = [
  { key: 'contrato', header: 'Contrato' },
  { key: 'titular1_nombre', header: 'Nombre titular 1' },
  { key: 'titular1_cedula', header: 'Cedula Titular 1' },
  { key: 'titular2_nombre', header: 'Nombre titular 2' },
  { key: 'titular2_cedula', header: 'Cedula Titular 2' },
  { key: 'especimen', header: 'Especimen' },
  { key: 'fecha_renovacion', header: 'Fecha de realización renovacion' },
  { key: 'fecha_inicio_vigencia', header: 'Fecha Inicio Vigencia' },
  { key: 'fecha_fin_vigencia', header: 'Fecha fin vigencia' },
  { key: 'anios_renovar', header: 'Años a renovar' },
  { key: 'servicio_renovado', header: 'SERVICIO RENOVADO' },
  { key: 'valor_facturado', header: 'Valor Facturado' },
  { key: 'valor_pagado', header: 'Valor pagado' },
  { key: 'metodo_pago', header: 'Metodo de pago' },
  { key: 'recibos', header: 'RC' },
  { key: 'factura', header: 'N° Fact' },
  { key: 'fecha_factura', header: 'Fecha factura' },
  { key: 'vendedor', header: 'VENDEDOR' },
];

/** GET /api/reports/colombia-renovaciones/export?dateFrom=YYYY-MM-DD&dateTo=YYYY-MM-DD */
export async function exportColombiaRenovacionesRoute(req: Request, res: Response): Promise<void> {
  const permissions = req.permissions;
  if (!isContractsAllowed(permissions)) {
    res.status(403).json({ success: false, message: 'No tienes permiso para ver este reporte.' });
    return;
  }

  const range = parseDateRange(req.query);
  if (!range.ok) {
    res.status(400).json({ success: false, message: range.message });
    return;
  }

  try {
    const data = await getColombiaRenovacionesReport(bootstrap().http, range.dateFrom, range.dateTo);

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="renovaciones-colombia.csv"');
    res.write('﻿');
    res.write(csvRow(EXPORT_COLUMNS.map((c) => c.header)));
    for (const row of data) {
      res.write(csvRow(EXPORT_COLUMNS.map((c) => String(row[c.key] ?? ''))));
    }
    res.end();
  } catch (error) {
    console.error('Error exporting Colombia renovaciones report:', error);
    res.status(502).json({ success: false, message: 'No se pudieron cargar las renovaciones.' });
  }
}
