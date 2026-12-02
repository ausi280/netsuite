import type { Request, Response } from 'express';
import db from '../db/connection';
import { getLegacyDb } from '../db/legacyDbConnection';
import {
  AREA_SOURCES,
  getAreaMonth,
  isAreaSource,
  listZammadOwners,
  saveCoreBudget,
  saveIndicator,
  saveMember,
  saveMemberValues,
  schemeExists,
  searchLegacyUsers,
  type AreaValueInput,
} from './areaCommissionsRepository';
import { csvRow } from './csvExport';
import { logAudit } from './crmAudit';
import type { UserPermissions } from './permissionsRepository';

/** Comisiones por área (Post Venta, Call Center...) - its own grant, 'comisiones_areas' (or admin):
 * see and capture everything (people, indicadores, budget, $ ganado). */
export function isAreaCommissionsAllowed(permissions?: UserPermissions): boolean {
  return Boolean(permissions?.isAdmin || permissions?.allowedEntities.has('comisiones_areas'));
}

function fail(res: Response, status: number, message: string): void {
  res.status(status).json({ success: false, message });
}

function guard(req: Request, res: Response): boolean {
  if (isAreaCommissionsAllowed(req.permissions)) return true;
  fail(res, 403, 'No tienes permiso para las comisiones por área.');
  return false;
}

function parsePeriod(src: Record<string, unknown>): { year: number; month: number } | null {
  const year = Number(src.year);
  const month = Number(src.month);
  return Number.isInteger(year) && year >= 2020 && year <= 2100 && Number.isInteger(month) && month >= 1 && month <= 12 ? { year, month } : null;
}

/** null for '' / null / undefined; NaN when it isn't a non-negative number. */
function optNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : NaN;
}

function optString(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null;
  const t = value.trim().slice(0, max);
  return t || null;
}

function idList(value: unknown): number[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.map(Number).filter((n) => Number.isInteger(n) && n > 0))];
}

const by = (req: Request) => req.auditUser?.username ?? null;

/** GET /api/reports/area-commissions?year&month */
export async function getAreaCommissionsRoute(req: Request, res: Response): Promise<void> {
  if (!guard(req, res)) return;
  const period = parsePeriod(req.query as Record<string, unknown>);
  if (!period) return fail(res, 400, 'Mes / año inválidos.');
  const data = await getAreaMonth(db, getLegacyDb(), period.year, period.month);
  res.status(200).json({ success: true, data, sources: AREA_SOURCES });
}

/** PUT /api/reports/area-commissions/members/:id/values - body { year, month, values: [{ indicator_id, meta, real, monto, nota }] }.
 * meta / real null = use the automatic value. */
export async function saveAreaValuesRoute(req: Request, res: Response): Promise<void> {
  if (!guard(req, res)) return;
  const memberId = Number(req.params.id);
  const body = (req.body ?? {}) as Record<string, unknown>;
  const period = parsePeriod(body);
  if (!Number.isInteger(memberId) || !period) return fail(res, 400, 'Persona o mes inválidos.');
  if (!Array.isArray(body.values)) return fail(res, 400, 'Faltan los valores.');
  const values: AreaValueInput[] = [];
  for (const raw of body.values as Array<Record<string, unknown>>) {
    const v = { indicator_id: Number(raw?.indicator_id), meta: optNumber(raw?.meta), real: optNumber(raw?.real), monto: optNumber(raw?.monto), nota: optString(raw?.nota, 500) };
    if (!Number.isInteger(v.indicator_id) || [v.meta, v.real, v.monto].some((n) => Number.isNaN(n))) return fail(res, 400, 'Captura números iguales o mayores a 0.');
    values.push(v);
  }
  await saveMemberValues(db, memberId, period.year, period.month, values, by(req));
  await logAudit(db, req, {
    entity: 'area_commission',
    entityId: memberId,
    action: `Valores ${period.month}/${period.year}`,
    detail: values.map((v) => `#${v.indicator_id}: meta ${v.meta ?? 'auto'} · real ${v.real ?? 'auto'} · $ ${v.monto ?? '—'}`).join(' | ') || null,
  });
  res.status(200).json({ success: true });
}

/** PUT /api/reports/area-commissions/budget - body { year, month, core_budget } ('' / null clears it). */
export async function saveAreaBudgetRoute(req: Request, res: Response): Promise<void> {
  if (!guard(req, res)) return;
  const body = (req.body ?? {}) as Record<string, unknown>;
  const period = parsePeriod(body);
  const budget = optNumber(body.core_budget);
  if (!period || Number.isNaN(budget)) return fail(res, 400, 'Budget inválido.');
  await saveCoreBudget(db, period.year, period.month, budget, by(req));
  await logAudit(db, req, { entity: 'area_commission_budget', entityId: period.year * 100 + period.month, action: 'Budget CORE', detail: budget === null ? 'borrado' : String(budget) });
  res.status(200).json({ success: true });
}

/** POST /api/reports/area-commissions/members, PUT .../members/:id */
export async function saveAreaMemberRoute(req: Request, res: Response): Promise<void> {
  if (!guard(req, res)) return;
  const id = req.params.id ? Number(req.params.id) : null;
  const body = (req.body ?? {}) as Record<string, unknown>;
  const schemeId = Number(body.scheme_id);
  const nombre = optString(body.nombre, 150);
  if (!nombre || !Number.isInteger(schemeId) || !(await schemeExists(db, schemeId))) return fail(res, 400, 'Captura el nombre y el esquema.');
  const saved = await saveMember(db, id, {
    scheme_id: schemeId,
    nombre,
    email: optString(body.email, 150),
    zammad_owner: optString(body.zammad_owner, 150),
    legacy_usuario_ids: idList(body.legacy_usuario_ids),
    legacy_vendedor_ids: idList(body.legacy_vendedor_ids),
    activo: body.activo !== false,
  });
  await logAudit(db, req, { entity: 'area_commission_member', entityId: saved, action: id ? 'Persona actualizada' : 'Persona agregada', detail: nombre });
  res.status(200).json({ success: true, id: saved });
}

/** POST /api/reports/area-commissions/indicators, PUT .../indicators/:id */
export async function saveAreaIndicatorRoute(req: Request, res: Response): Promise<void> {
  if (!guard(req, res)) return;
  const id = req.params.id ? Number(req.params.id) : null;
  const body = (req.body ?? {}) as Record<string, unknown>;
  const schemeId = Number(body.scheme_id);
  const nombre = optString(body.nombre, 150);
  const umbral = Number(body.umbral_pct);
  const meta = optNumber(body.meta_default);
  if (!nombre || !Number.isInteger(schemeId) || !(await schemeExists(db, schemeId))) return fail(res, 400, 'Captura el nombre y el esquema.');
  if (!Number.isFinite(umbral) || umbral < 0 || umbral > 1000 || Number.isNaN(meta)) return fail(res, 400, 'Umbral o meta inválidos.');
  if (!isAreaSource(body.fuente)) return fail(res, 400, 'Fuente inválida.');
  const saved = await saveIndicator(db, id, {
    scheme_id: schemeId,
    nombre,
    descripcion: optString(body.descripcion, 500),
    tipo: body.tipo === 'candado' ? 'candado' : 'indicador',
    fuente: body.fuente,
    unidad: body.unidad === 'monto' ? 'monto' : 'numero',
    umbral_pct: umbral,
    meta_default: meta,
    orden: Number.isInteger(Number(body.orden)) ? Number(body.orden) : 0,
    activo: body.activo !== false,
  });
  await logAudit(db, req, { entity: 'area_commission_indicator', entityId: saved, action: id ? 'Indicador actualizado' : 'Indicador agregado', detail: nombre });
  res.status(200).json({ success: true, id: saved });
}

/** GET /api/reports/area-commissions/identities?q= - legacy usuarios (by name / email) + Zammad owners. */
export async function areaIdentitiesRoute(req: Request, res: Response): Promise<void> {
  if (!guard(req, res)) return;
  const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 80) : '';
  const [usuarios, zammad] = await Promise.all([
    q.length >= 3
      ? searchLegacyUsers(getLegacyDb(), q).catch((error) => {
          console.error('area commissions: legacy usuarios unavailable', error);
          return [];
        })
      : Promise.resolve([]),
    listZammadOwners(db),
  ]);
  res.status(200).json({ success: true, usuarios, zammad });
}

/** GET /api/reports/area-commissions/export?year&month - one row per person and indicador (CSV). */
export async function exportAreaCommissionsRoute(req: Request, res: Response): Promise<void> {
  if (!guard(req, res)) return;
  const period = parsePeriod(req.query as Record<string, unknown>);
  if (!period) return fail(res, 400, 'Mes / año inválidos.');
  const data = await getAreaMonth(db, getLegacyDb(), period.year, period.month);
  const indicators = new Map(data.schemes.flatMap((s) => s.indicators.map((i) => [i.id, { ...i, scheme: s.nombre }] as const)));
  const cell = (v: number | null) => (v === null ? '' : String(v));
  const lines = [csvRow(['Esquema', 'Persona', 'Indicador', 'Tipo', 'Mínimo %', 'Meta', 'Resultado', 'Cumplimiento %', 'Cumple', '$ ganado', 'Detalle', 'Nota', 'Accede', 'Total comisión'])];
  for (const m of data.members) {
    for (const r of m.results) {
      const ind = indicators.get(r.indicator_id);
      lines.push(
        csvRow([
          ind?.scheme ?? '',
          m.nombre,
          ind?.nombre ?? '',
          ind?.tipo === 'candado' ? 'Candado' : 'Indicador',
          cell(ind?.umbral_pct ?? null),
          cell(r.meta),
          cell(r.real),
          cell(r.pct),
          r.cumple === null ? '' : r.cumple ? 'Sí' : 'No',
          cell(r.monto),
          r.detalle ?? '',
          r.nota ?? '',
          m.accede === null ? '' : m.accede ? 'Accede' : 'No accede',
          String(m.total),
        ]),
      );
    }
  }
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="comisiones-areas-${period.year}-${String(period.month).padStart(2, '0')}.csv"`);
  res.status(200).send(`﻿${lines.join('')}`);
}
