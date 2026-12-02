import type { Request, Response } from 'express';
import axios from 'axios';
import { bootstrap } from '../bootstrap';
import knex from '../db/connection';
import { mexicoToday } from './asistenciaRepository';
import { isDomiciliacionReportAllowed } from './auth/sensitiveActions';
import { csvRow } from './csvExport';
import { MOTIVOS, getDomiciliacionReport, getUsdRate, type DomReport, type DomRow, type Motivo } from './domiciliacionRepository';
import { isChargeAllowed } from './paymentsChargeController';

/**
 * Cobranza · Domiciliación por cliente - see domiciliacionRepository.ts. Viewing is a named-people
 * list (isDomiciliacionReportAllowed: the charging allowlist plus view-only people); charging from it
 * still needs isChargeAllowed. Neither is a grantable permission.
 */

const MONTHS_AHEAD = 12;
const PAGE_SIZE = 100;
const CACHE_MS = 3 * 60 * 1000;
const cache = new Map<string, { at: number; p: Promise<DomReport> }>();

export type DomGrupo = 'elegibles' | 'no_elegibles' | 'sin_tarjeta';

function allowedMonths(today: string): string[] {
  const [y, m] = today.split('-').map(Number);
  return Array.from({ length: MONTHS_AHEAD }, (_, i) => {
    const d = new Date(Date.UTC(y, m - 1 + i, 1));
    return d.toISOString().slice(0, 7);
  });
}

async function compute(month: string, today: string, fresh = false): Promise<DomReport> {
  const rate = await getUsdRate(knex, bootstrap().http, today, fresh);
  return getDomiciliacionReport(knex, month, today, rate);
}

function load(month: string, today: string): Promise<DomReport> {
  const k = `${month}|${today}`;
  const now = Date.now();
  for (const [key, v] of cache) if (now - v.at > CACHE_MS) cache.delete(key);
  const hit = cache.get(k);
  if (hit) return hit.p;
  const p = compute(month, today);
  cache.set(k, { at: now, p });
  p.catch(() => cache.delete(k));
  return p;
}

const grupoOf = (r: DomRow): DomGrupo => (r.elegible ? 'elegibles' : r.motivos.includes('sin_tarjeta') ? 'sin_tarjeta' : 'no_elegibles');
const norm = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();

function guard(req: Request, res: Response): string | null {
  if (!isDomiciliacionReportAllowed(req.auditUser?.username)) {
    res.status(403).json({ success: false, message: 'No tienes permiso para ver este reporte.' });
    return null;
  }
  const today = mexicoToday();
  const months = allowedMonths(today);
  const month = typeof req.query.month === 'string' && req.query.month ? req.query.month : months[0];
  if (!months.includes(month)) {
    res.status(400).json({ success: false, message: 'Elige el mes actual o uno de los siguientes 11.' });
    return null;
  }
  return month;
}

function filterRows(rows: DomRow[], q: Record<string, unknown>): DomRow[] {
  const grupo = (typeof q.grupo === 'string' ? q.grupo : 'elegibles') as DomGrupo;
  const motivo = typeof q.motivo === 'string' && q.motivo in MOTIVOS ? (q.motivo as Motivo) : null;
  const tipo = q.tipo === 'corriente' || q.tipo === 'anticipado' ? q.tipo : null;
  const sub = typeof q.subsidiaria === 'string' && q.subsidiaria ? q.subsidiaria : null;
  const search = typeof q.q === 'string' ? norm(q.q.trim()) : '';
  return rows.filter(
    (r) =>
      grupoOf(r) === grupo &&
      (!motivo || r.motivos.includes(motivo)) &&
      (!tipo || r.tipo === tipo) &&
      (!sub || r.subsidiaria_id === sub) &&
      (!search || norm(`${r.contrato} ${r.folio_anterior ?? ''} ${r.cliente} ${r.token?.email ?? ''} ${r.cliente_id ?? ''}`).includes(search)),
  );
}

/** GET /api/reports/cobranza/domiciliacion?month=YYYY-MM&grupo&motivo&tipo&subsidiaria&q&page */
export async function getDomiciliacionRoute(req: Request, res: Response): Promise<void> {
  const month = guard(req, res);
  if (!month) return;
  const today = mexicoToday();
  const report = await load(month, today);

  const sum = (rs: DomRow[]) => Math.round(rs.reduce((s, r) => s + (r.cobro?.mxn ?? 0), 0) * 100) / 100;
  const elegibles = report.rows.filter((r) => r.elegible);
  const conTarjeta = report.rows.filter((r) => !r.motivos.includes('sin_tarjeta'));
  const noElegibles = conTarjeta.filter((r) => !r.elegible);
  const sinTarjeta = report.rows.filter((r) => r.motivos.includes('sin_tarjeta'));
  const porMotivo = (rs: DomRow[]) => {
    const m: Partial<Record<Motivo, number>> = {};
    rs.forEach((r) => r.motivos.forEach((x) => (m[x] = (m[x] ?? 0) + 1)));
    return m;
  };
  // Pago automático contracts that would be chargeable this month if the customer had a card.
  const sinTarjetaCobrables = sinTarjeta.filter((r) => r.cobro && r.motivos.every((x) => x === 'sin_tarjeta'));

  const filtered = filterRows(report.rows, req.query as Record<string, unknown>).sort(
    (a, b) => (b.cobro?.mxn ?? 0) - (a.cobro?.mxn ?? 0) || a.cliente.localeCompare(b.cliente) || a.contrato.localeCompare(b.contrato),
  );
  const page = Math.max(1, Number(req.query.page) || 1);

  res.status(200).json({
    success: true,
    data: {
      month,
      months: allowedMonths(today),
      fecha_cobro: report.fecha_cobro,
      tc_usd: report.tc_usd,
      tc_fecha: report.tc_fecha,
      tc_fuente: report.tc_fuente,
      tc_domiciliacion: report.tc_domiciliacion,
      // Charging only happens on the current month (the charge date is today) and needs the same
      // grant as the single "Cobrar" in payments history.
      puede_cobrar: month === allowedMonths(today)[0] && isChargeAllowed(req.permissions, req.auditUser?.username),
      motivos: MOTIVOS,
      resumen: {
        elegibles: elegibles.length,
        elegibles_mxn: sum(elegibles),
        corriente: elegibles.filter((r) => r.tipo === 'corriente').length,
        corriente_mxn: sum(elegibles.filter((r) => r.tipo === 'corriente')),
        anticipado: elegibles.filter((r) => r.tipo === 'anticipado').length,
        anticipado_mxn: sum(elegibles.filter((r) => r.tipo === 'anticipado')),
        clientes_con_tarjeta: new Set(conTarjeta.map((r) => r.cliente_id)).size,
        contratos_con_tarjeta: conTarjeta.length,
        no_elegibles: noElegibles.length,
        no_elegibles_por_motivo: porMotivo(noElegibles),
        sin_tarjeta: sinTarjeta.length,
        sin_tarjeta_cobrables: sinTarjetaCobrables.length,
        sin_tarjeta_cobrables_mxn: sum(sinTarjetaCobrables),
      },
      total: filtered.length,
      total_mxn: sum(filtered),
      page,
      pageSize: PAGE_SIZE,
      rows: filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
    },
  });
}

const cells = (v: unknown[]) => v.map((x) => (x === null || x === undefined ? '' : String(x)));

/** GET /api/reports/cobranza/domiciliacion/export?... — the filtered list as CSV (Excel). */
export async function exportDomiciliacionRoute(req: Request, res: Response): Promise<void> {
  const month = guard(req, res);
  if (!month) return;
  const report = await load(month, mexicoToday());
  const rows = filterRows(report.rows, req.query as Record<string, unknown>);
  const lines = [
    csvRow([
      'Cliente',
      'ID cliente',
      'Contrato',
      'Folio anterior',
      'Subsidiaria',
      'Estatus',
      'Pago automático',
      'Tipo',
      'Elegible',
      'Motivos',
      'Años a cobrar',
      'Cobro USD sin IVA',
      'Cobro USD con IVA',
      'Tipo de cambio',
      'Cobro MXN',
      'Adeudo años',
      'Adeudo USD',
      'Adeudo MXN',
      'Tarjeta',
      'Email',
      'Tarjeta guardada en contrato',
      'Fecha alta tarjeta',
      'Pago original (token)',
      'Último cobro domiciliado',
    ]),
    ...rows.map((r) =>
      csvRow(cells([
        r.cliente,
        r.cliente_id,
        r.contrato,
        r.folio_anterior,
        r.subsidiaria,
        r.estatus,
        r.pago_automatico ? 'Sí' : 'No',
        r.tipo === 'corriente' ? 'Corriente' : r.tipo === 'anticipado' ? 'Anticipado' : '',
        r.elegible ? 'Sí' : 'No',
        [...r.motivos.map((m) => MOTIVOS[m]), r.detalle].filter(Boolean).join(' | '),
        r.cobro?.anios.join(', ') ?? '',
        r.cobro?.usd_sin_iva ?? '',
        r.cobro?.usd ?? '',
        r.cobro?.tc ?? '',
        r.cobro?.mxn ?? '',
        r.adeudo.anios.join(', '),
        r.adeudo.usd,
        r.adeudo.mxn,
        r.token?.tarjeta,
        r.token?.email,
        r.token?.contrato_origen,
        r.token?.fecha,
        r.token?.payment_id,
        r.ultimo_cobro ? `${r.ultimo_cobro.fecha} ${r.ultimo_cobro.status} $${r.ultimo_cobro.monto}` : '',
      ])),
    ),
  ];
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="domiciliacion-${month}.csv"`);
  res.status(200).send(`﻿${lines.join('')}`);
}

const PAYMENT_API_BASE_URL = 'https://payment.cryoholdco.com';
const MAX_POR_LOTE = 50;
/** Contracts being charged right now - a second click/tab can't start a parallel charge. */
const enCurso = new Set<string>();

export interface DomChargeResult {
  contract_id: string;
  contrato: string;
  cliente: string;
  mxn: number | null;
  ok: boolean;
  status: string | null;
  status_detail: string | null;
  payment_id: string | null;
  mensaje: string;
}

/**
 * POST /api/reports/cobranza/domiciliacion/charge { month, items: [{ contract_id, mxn }] }
 *
 * Charges each selected contract with its customer's saved card through the payment portal's own
 * /payment/charge/domiciled (the same endpoint the single "Cobrar" uses), one at a time. Nothing
 * from the browser is trusted but the selection: eligibility, card, amount, rate and partidas are
 * recomputed here with a fresh NetSuite rate, and a contract is skipped if
 *  - it's no longer eligible (incl. a domiciled charge in the last 30 days - no double charge), or
 *  - its amount differs from the one the user confirmed (`mxn`, e.g. the rate changed) - reload.
 * The request to the portal carries the target contract's reference/contract/subsidiary and the
 * partidas as summary.items, so the portal (and this report) treat them as paid right away.
 */
export async function chargeDomiciliacionRoute(req: Request, res: Response): Promise<void> {
  if (!isChargeAllowed(req.permissions, req.auditUser?.username)) {
    res.status(403).json({ success: false, message: 'No tienes permiso para realizar cobros.' });
    return;
  }
  const today = mexicoToday();
  const current = allowedMonths(today)[0];
  const body = (req.body ?? {}) as { month?: string; items?: Array<{ contract_id?: unknown; mxn?: unknown }> };
  if (body.month !== current) {
    res.status(400).json({ success: false, message: 'Solo se puede domiciliar el mes en curso.' });
    return;
  }
  const items = Array.isArray(body.items) ? body.items : [];
  const pedidos = new Map<string, number>();
  for (const it of items) if (typeof it?.contract_id === 'string' && Number.isFinite(Number(it.mxn))) pedidos.set(it.contract_id, Number(it.mxn));
  if (!pedidos.size || pedidos.size > MAX_POR_LOTE) {
    res.status(400).json({ success: false, message: `Selecciona entre 1 y ${MAX_POR_LOTE} contratos.` });
    return;
  }
  if ([...pedidos.keys()].some((id) => enCurso.has(id))) {
    res.status(409).json({ success: false, message: 'Algunos contratos ya se están cobrando en este momento. Espera a que termine.' });
    return;
  }
  pedidos.forEach((_, id) => enCurso.add(id));

  const results: DomChargeResult[] = [];
  try {
    const report = await compute(current, today, true);
    const byId = new Map(report.rows.map((r) => [r.contract_id, r]));
    for (const [id, confirmado] of pedidos) {
      const r = byId.get(id);
      const base = { contract_id: id, contrato: r?.contrato ?? id, cliente: r?.cliente ?? '—', mxn: r?.cobro?.mxn ?? null, status: null, status_detail: null, payment_id: null };
      if (!r || !r.elegible || !r.cobro || !r.token) {
        const why = r ? r.motivos.map((m) => MOTIVOS[m]).join(' ') || 'Sin cobro calculado.' : 'El contrato no está en el reporte.';
        results.push({ ...base, ok: false, mensaje: `No se cobró: ya no es elegible. ${why}` });
        continue;
      }
      if (Math.abs(r.cobro.mxn - confirmado) > 0.009) {
        results.push({
          ...base,
          ok: false,
          mensaje: `No se cobró: el monto cambió de $${confirmado.toFixed(2)} a $${r.cobro.mxn.toFixed(2)} (tipo de cambio o partidas). Recarga y vuelve a confirmar.`,
        });
        continue;
      }
      const partidas = r.partidas.filter((p) => p.a_cobrar);
      const description = `Cryoholdco - Domiciliación ${r.tipo === 'anticipado' ? 'anticipada' : 'del mes'} ${r.contrato} · anualidad ${r.cobro.anios.join(', ')}`;
      const payload = {
        // Same contract + same partidas = same charge: once one succeeds the portal refuses any other
        // with this key (409); after a rejection the portal lets a retry through as a new attempt.
        idempotencyKey: `nsapp-dom:${r.contract_id}:${partidas.map((p) => p.id).sort().join(',')}`,
        originalPaymentId: r.token.payment_id,
        amount: r.cobro.mxn.toFixed(2),
        reference: r.contrato,
        subsidiariaId: Number(r.subsidiaria_id),
        contractId: Number(r.contract_id),
        customerId: Number(r.cliente_id) || undefined,
        payer: { email: r.token.email ?? undefined },
        summary: {
          type: 'annuities',
          description,
          items: partidas.map((p) => ({ id: Number(p.id), anio: p.anio, concepto: p.concepto, importe: p.importe, importe_iva: p.importe_iva })),
          totalUSD: r.cobro.usd,
          totalMXN: r.cobro.mxn,
          tipoCambio: r.cobro.tc,
          tipoCambioOriginal: r.cobro.tc_original,
          tipoDomiciliacion: r.tipo,
          contrato: r.contrato,
          contractId: Number(r.contract_id),
          customerId: Number(r.cliente_id) || undefined,
          subsidiariaId: Number(r.subsidiaria_id),
          tokenContrato: r.token.contrato_origen,
          origen: 'reporte_domiciliacion',
          cobradoPor: req.auditUser?.username ?? null,
        },
      };
      try {
        const resp = await axios.post(`${PAYMENT_API_BASE_URL}/payment/charge/domiciled`, payload, { headers: { 'Content-Type': 'application/json' }, timeout: 45000 });
        const d = (resp.data ?? {}) as { id?: string | number; status?: string; status_detail?: string };
        const ok = ['approved', 'processed', 'in_process'].includes(String(d.status));
        results.push({
          ...base,
          ok,
          status: d.status ?? null,
          status_detail: d.status_detail ?? null,
          payment_id: d.id !== undefined ? String(d.id) : null,
          mensaje: ok ? (d.status === 'in_process' ? 'En proceso en MercadoPago.' : 'Cobrado.') : `Rechazado por MercadoPago${d.status_detail ? `: ${d.status_detail}` : ''}.`,
        });
      } catch (e: unknown) {
        const err = e as { response?: { data?: { message?: string } }; message?: string };
        results.push({
          ...base,
          ok: false,
          mensaje: !err.response
            ? 'Sin respuesta del portal de pagos: el cobro pudo haberse hecho. Revisa el historial de pagos antes de reintentar.'
            : `Error del portal de pagos: ${err.response.data?.message ?? err.message ?? 'desconocido'}`,
        });
      }
    }
  } finally {
    pedidos.forEach((_, id) => enCurso.delete(id));
    cache.clear();
  }
  console.info('[domiciliacion] cobro por', req.auditUser?.username, JSON.stringify(results.map((x) => ({ c: x.contract_id, ok: x.ok, s: x.status, p: x.payment_id, mxn: x.mxn }))));
  res.status(200).json({ success: true, data: { cobrados: results.filter((x) => x.ok).length, fallidos: results.filter((x) => !x.ok).length, results } });
}
