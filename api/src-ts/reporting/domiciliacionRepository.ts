import type { Knex } from 'knex';
import type { NetSuiteHttpClient } from '../http/netsuiteHttpClient';

/**
 * Domiciliación por cliente - which contracts can be charged with a card a customer already saved
 * for domiciliación on ANOTHER (or the same) contract, for a given month.
 *
 * Today a saved card (app_payments.payloadRequest.domiciliationInfo, written by the separate
 * `payment` project when a payment enrolls in domiciliación) is only ever charged for the contract
 * it was saved on. This report finds every contract of those customers (plus every contract marked
 * "pago automático" in NetSuite) and says, for the chosen month, whether it can be charged with that
 * card, what would be charged (in USD and MXN) and, if not, why.
 *
 * The amount rules mirror the payment portal (payment/api/src/controllers/erpController.js
 * #buildDebtsAndPackages), so the MXN figure is what a charge through the portal would come to:
 *  - Charges are the contract's open partidas (estatus <> 1 Pagado), grouped by YEAR (aniopartida),
 *    not by servicio - one year's Sangre + Tejido partidas are one annuity.
 *  - Partidas already paid through the portal (app_payments approved/processed, payloadSummary.items)
 *    but not yet marked Pagado in NetSuite don't count again.
 *  - IVA from the subsidiary (16% for every Mexican subsidiary) on top of the partida's importe.
 *  - Exchange rate = NetSuite's USD rate for today, read live from NetSuite's `currencyrate` table
 *    (the same one the portal's contract RESTlet returns as tipodecambionetsuite). NOT the synced
 *    netsuite_currencies.exchangerate: that field is the previous day's rate. Every domiciled charge
 *    gets the rate lowered by 1 peso per dollar (the domiciliación benefit, corriente and
 *    anticipado alike); BSCU's negotiated price (USD 149.50 a year) uses the fixed 17.04 as is.
 *
 * Eligibility for month M (charge date = 1st of M, or today in the current month):
 *  - Corriente: no open partida whose vigencia starts before M, and at least one open year whose
 *    vigencia starts in M -> charge those year(s).
 *  - Anticipado: nothing open through the end of M; the next open year starts within the portal's
 *    300-day window -> charge that one year.
 *  - Otherwise not eligible, with every reason that applies (see MOTIVOS).
 * The card must be on the same MercadoPago account as the contract's subsidiary (Cryo-Cell and
 * FCells share one; BCU and BSCU each have their own) and saved with the current flow
 * (paymentProfileId) - the portal rejects older enrollments.
 */

export const MX_SUBSIDIARIAS: Record<string, string> = { '5': 'Cryo-Cell', '7': 'BCU', '8': 'BSCU', '12': 'FCells' };
/** MercadoPago account per subsidiary (payment/api config: Cryo-Cell and FCells share credentials). */
const MP_ACCOUNT: Record<string, string> = { '5': 'cryocell', '12': 'cryocell', '7': 'bcu', '8': 'bscu' };
const IVA = 0.16;
const USD_ID = '2';
const MXN_ID = '1';
const DOMICILIACION_DESCUENTO_TC = 1;
/** A domiciled charge in these states within this many days blocks another one (no double charge). */
const RECIENTE_DIAS = 30;
const RECIENTE_STATUS = ['approved', 'processed', 'in_process', 'pending'];
const WINDOW_DAYS = 300;
const BSCU_FIXED_ANNUITY = 149.5;
const BSCU_FIXED_RATE = 17.04;
const ESTATUS_PAGADO = '1';
const ESTATUS_PARCIAL = '2';
const ESTATUS_VENCIDO = '4';
const CONTRATO_ACTIVO = '1';
const CONTRACT_STATUS: Record<string, string> = { '1': 'Activo', '7': 'Cancelado', '8': 'Suspendido', '11': 'Disposición', '13': 'Retirado del Tanque' };
const PARTIDA_STATUS: Record<string, string> = { '1': 'Pagado', '2': 'Parcialmente pagado', '3': 'Pendiente', '4': 'Vencido' };

export const MOTIVOS = {
  sin_tarjeta: 'El cliente no tiene tarjeta guardada en el portal de pagos (pago automático de NetSuite sin domiciliación por MercadoPago).',
  otra_cuenta_mp: 'La tarjeta del cliente está en otra cuenta de MercadoPago (otra subsidiaria).',
  flujo_anterior: 'La tarjeta se guardó con el flujo anterior (sin payment profile): el portal la rechaza, hay que volver a darla de alta.',
  contrato_inactivo: 'El contrato no está activo.',
  adeudo_previo: 'Tiene adeudo anterior al mes.',
  parcial: 'La anualidad a cobrar está parcialmente pagada: revisar el saldo antes de cobrar.',
  moneda: 'La partida está en una moneda que el cobro no convierte (ni USD ni MXN).',
  sin_cargo: 'No tiene nada que cobrar en el mes ni anualidad próxima dentro de la ventana de 300 días.',
  cobro_reciente: 'Ya tiene un cobro domiciliado aprobado o en proceso en los últimos 30 días: revisar antes de volver a cobrar.',
} as const;
export type Motivo = keyof typeof MOTIVOS;

export interface DomPartida {
  id: string;
  anio: number | null;
  concepto: string;
  estatus: string;
  vigencia_inicio: string | null;
  fecha_limite: string | null;
  moneda: string;
  importe: number;
  importe_iva: number;
  moratorio: number;
  /** Paid through the portal, not yet marked Pagado in NetSuite. */
  pagada_portal: boolean;
  /** Part of the charge proposed for the month. */
  a_cobrar: boolean;
}

export interface DomToken {
  payment_id: string;
  fecha: string;
  tarjeta: string | null;
  email: string | null;
  contrato_origen: string | null;
  subsidiaria: string | null;
  perfil: boolean;
}

export interface DomRow {
  contract_id: string;
  contrato: string;
  folio_anterior: string | null;
  subsidiaria_id: string;
  subsidiaria: string;
  estatus: string;
  cliente_id: string | null;
  cliente: string;
  pago_automatico: boolean;
  token: DomToken | null;
  tipo: 'corriente' | 'anticipado' | null;
  elegible: boolean;
  motivos: Motivo[];
  /** Short detail for adeudo_previo (years). */
  detalle: string | null;
  cobro: { anios: number[]; partidas: string[]; usd_sin_iva: number; usd: number; mxn: number; tc: number; tc_original: number | null; solo_pesos: boolean } | null;
  adeudo: { anios: number[]; usd: number; mxn: number; vencido_usd: number };
  partidas: DomPartida[];
  ultimo_cobro: { fecha: string; status: string; monto: number } | null;
}

export interface UsdRate {
  /** NetSuite's USD→MXN rate in effect on `fecha`. */
  tc: number;
  fecha: string | null;
  /** 'netsuite' = read live from currencyrate; 'sincronizado' = NetSuite unreachable, fell back to
   * the synced netsuite_currencies (a day behind). */
  fuente: 'netsuite' | 'sincronizado';
}

export interface DomReport {
  month: string;
  fecha_cobro: string;
  tc_usd: number;
  tc_fecha: string | null;
  tc_fuente: UsdRate['fuente'];
  tc_domiciliacion: number;
  rows: DomRow[];
}

const RATE_CACHE_MS = 10 * 60 * 1000;
let rateCache: { key: string; at: number; p: Promise<UsdRate> } | null = null;

/**
 * Today's USD rate from NetSuite's currencyrate table (latest effectivedate <= today; NetSuite
 * already holds tomorrow's row, so the filter matters). Cached 10 minutes unless `fresh`.
 */
export function getUsdRate(db: Knex, http: NetSuiteHttpClient, today: string, fresh = false): Promise<UsdRate> {
  const now = Date.now();
  if (!fresh && rateCache && rateCache.key === today && now - rateCache.at < RATE_CACHE_MS) return rateCache.p;
  const p = (async (): Promise<UsdRate> => {
    try {
      const rows = await http.executeSuiteQL<{ fecha: string; exchangerate: string }>(
        `SELECT TO_CHAR(effectivedate, 'YYYY-MM-DD') AS fecha, exchangerate FROM currencyrate
         WHERE basecurrency = ${MXN_ID} AND transactioncurrency = ${USD_ID}
           AND effectivedate >= TO_DATE('${addDays(today, -15)}', 'YYYY-MM-DD')
         ORDER BY effectivedate DESC`,
      );
      const hit = rows.find((r) => r.fecha <= today && Number(r.exchangerate) > 0);
      if (hit) return { tc: Number(hit.exchangerate), fecha: hit.fecha, fuente: 'netsuite' };
    } catch {
      /* NetSuite unreachable - fall back below */
    }
    const row = (await db('netsuite_currencies').where('netsuite_id', USD_ID).first('exchangerate')) as { exchangerate: number | string } | undefined;
    return { tc: Number(row?.exchangerate ?? 0), fecha: null, fuente: 'sincronizado' };
  })();
  rateCache = { key: today, at: now, p };
  p.catch(() => (rateCache = null));
  return p;
}

const r2 = (x: number) => Math.round(x * 100) / 100;
const ymd = (v: Date | string | null) => (v instanceof Date ? v.toISOString().slice(0, 10) : v ? String(v).slice(0, 10) : null);
const addDays = (d: string, n: number) => {
  const x = new Date(`${d}T12:00:00Z`);
  x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
};
const monthEnd = (m: string) => {
  const [y, mm] = m.split('-').map(Number);
  return new Date(Date.UTC(y, mm, 0)).toISOString().slice(0, 10);
};

interface TokenRow {
  payment_id: string;
  created_at: Date | string;
  payer_email: string | null;
  payment_method_id: string | null;
  customer_id: string | null;
  contract_id: string | null;
  sub: string | null;
  perfil: number;
}

async function loadTokens(db: Knex): Promise<TokenRow[]> {
  return (await db.raw(`
    SELECT P.payment_id, P.created_at, P.payer_email, P.payment_method_id,
           JSON_VALUE(P.payloadRequest, '$.customerId') AS customer_id,
           JSON_VALUE(P.payloadRequest, '$.contractId') AS contract_id,
           JSON_VALUE(P.payloadRequest, '$.subsidiariaId') AS sub,
           CASE WHEN JSON_VALUE(P.payloadRequest, '$.domiciliationInfo.paymentProfileId') IS NOT NULL THEN 1 ELSE 0 END AS perfil
    FROM app_payments P
    WHERE JSON_VALUE(P.payloadRequest, '$.domiciliationInfo.mpCardId') IS NOT NULL
      AND P.status IN ('approved', 'processed')`)) as TokenRow[];
}

/** Every computation for a month - see the file comment. `today` = Mexico City date (YYYY-MM-DD). */
export async function getDomiciliacionReport(db: Knex, month: string, today: string, usd: UsdRate): Promise<DomReport> {
  const first = `${month}-01`;
  const last = monthEnd(month);
  const chargeDate = today > first ? today : first;
  const windowEnd = addDays(chargeDate, WINDOW_DAYS);
  const subs = Object.keys(MX_SUBSIDIARIAS);

  const tokens = await loadTokens(db);
  const tokenCustomers = [...new Set(tokens.map((t) => t.customer_id).filter((c): c is string => Boolean(c)))];
  const contractNames = new Map<string, string>();

  // The universe: pago automático contracts + every contract of a customer with a saved card.
  const customerList = tokenCustomers.length ? tokenCustomers : ['-1'];
  const contracts = (await db('netsuite_contracts as C')
    .leftJoin('netsuite_customers as T', 'T.netsuite_id', 'C.custrecord_cryo_titularcontrato')
    .whereIn('C.custrecord_cryo_subsidiariacontrato', subs)
    .andWhere((w) => w.where('C.custrecord_cryo_mx_pagoautomatico', 'T').orWhereIn('C.custrecord_cryo_titularcontrato', customerList))
    .select(
      'C.netsuite_id as id',
      'C.name',
      'C.custrecord_cryo_contratosistemaanterior as folio',
      'C.custrecord_cryo_subsidiariacontrato as sub',
      'C.custrecord_cryo_estatus as estatus',
      'C.custrecord_cryo_titularcontrato as cliente_id',
      'C.custrecord_cryo_mx_pagoautomatico as pago_auto',
      'T.companyname as cliente',
    )) as Array<{ id: string; name: string | null; folio: string | null; sub: string; estatus: string | null; cliente_id: string | null; pago_auto: string | null; cliente: string | null }>;
  contracts.forEach((c) => contractNames.set(c.id, c.name ?? c.id));
  for (const t of tokens) if (t.contract_id && !contractNames.has(t.contract_id)) contractNames.set(t.contract_id, t.contract_id);

  // Open partidas of those contracts, up to the end of the anticipado window.
  const partidas = (await db.raw(
    `SELECT P.netsuite_id AS id, P.custrecord_cryo_numcontrato AS cid,
            TRY_CONVERT(int, P.custrecord_cryo_aniopartida) AS anio,
            P.custrecord_cryo_concepto AS concepto, P.custrecord_cryo_estatuspartida AS estatus,
            TRY_CONVERT(date, P.custrecord_cryo_iniciovigencia, 103) AS ini,
            TRY_CONVERT(date, P.custrecord_cryo_fechalimitepago, 103) AS lim,
            TRY_CONVERT(decimal(18, 4), P.custrecord_cryo_importepartida) AS importe,
            TRY_CONVERT(decimal(18, 4), P.custrecord_cryo_interes) AS interes,
            P.custrecord_cryo_monedapartida AS moneda
     FROM netsuite_partidas P
     JOIN netsuite_contracts C ON C.netsuite_id = P.custrecord_cryo_numcontrato
     WHERE C.custrecord_cryo_subsidiariacontrato IN (${subs.map(() => '?').join(',')})
       AND (C.custrecord_cryo_mx_pagoautomatico = 'T' OR C.custrecord_cryo_titularcontrato IN (${customerList.map(() => '?').join(',')}))
       AND ISNULL(P.custrecord_cryo_estatuspartida, '') <> ?
       AND ISNULL(P.isinactive, 'F') <> 'T'
       AND (TRY_CONVERT(date, P.custrecord_cryo_iniciovigencia, 103) IS NULL OR TRY_CONVERT(date, P.custrecord_cryo_iniciovigencia, 103) <= ?)`,
    [...subs, ...customerList, ESTATUS_PAGADO, windowEnd],
  )) as Array<{ id: string; cid: string; anio: number | null; concepto: string | null; estatus: string | null; ini: Date | string | null; lim: Date | string | null; importe: number | string | null; interes: number | string | null; moneda: string | null }>;
  const byContract = new Map<string, typeof partidas>();
  partidas.forEach((p) => (byContract.get(p.cid) ?? byContract.set(p.cid, []).get(p.cid)!).push(p));

  // Partidas already paid through the portal, and each contract's last domiciled charge.
  const paid = (await db.raw(`
    SELECT JSON_VALUE(payloadRequest, '$.contractId') AS cid, payloadSummary, status, created_at, transaction_amount,
           CASE WHEN JSON_VALUE(payloadSummary, '$.domiciled') = 'true' THEN 1 ELSE 0 END AS domiciled
    FROM app_payments
    WHERE status IN ('approved', 'processed', 'in_process', 'pending', 'rejected', 'failed')
      AND (JSON_QUERY(payloadSummary, '$.items') IS NOT NULL OR JSON_VALUE(payloadSummary, '$.domiciled') = 'true')`)) as Array<{
    cid: string | null;
    payloadSummary: string | null;
    status: string;
    created_at: Date | string;
    transaction_amount: number | string | null;
    domiciled: number;
  }>;
  const paidIds = new Set<string>();
  const lastCharge = new Map<string, { fecha: string; status: string; monto: number }>();
  const recentSince = addDays(today, -RECIENTE_DIAS);
  const recentCharge = new Set<string>();
  for (const p of paid) {
    if (['approved', 'processed'].includes(p.status) && p.payloadSummary) {
      try {
        const s = JSON.parse(p.payloadSummary) as { items?: Array<{ id?: string | number }> };
        s.items?.forEach((i) => i.id !== undefined && paidIds.add(String(i.id)));
      } catch {
        /* malformed summary - ignore */
      }
    }
    if (p.domiciled && p.cid) {
      const fecha = ymd(p.created_at) ?? '';
      const prev = lastCharge.get(p.cid);
      if (!prev || fecha > prev.fecha) lastCharge.set(p.cid, { fecha, status: p.status, monto: Number(p.transaction_amount ?? 0) });
      if (fecha >= recentSince && RECIENTE_STATUS.includes(p.status)) recentCharge.add(p.cid);
    }
  }

  const usdRate = usd.tc;
  const domRate = usdRate > DOMICILIACION_DESCUENTO_TC ? Math.round((usdRate - DOMICILIACION_DESCUENTO_TC) * 10000) / 10000 : usdRate;

  const tokensByCustomer = new Map<string, TokenRow[]>();
  tokens.forEach((t) => t.customer_id && (tokensByCustomer.get(t.customer_id) ?? tokensByCustomer.set(t.customer_id, []).get(t.customer_id)!).push(t));

  const rows: DomRow[] = contracts.map((c) => {
    const motivos: Motivo[] = [];
    let detalle: string | null = null;
    const account = MP_ACCOUNT[c.sub];
    const custTokens = (c.cliente_id ? tokensByCustomer.get(c.cliente_id) : undefined) ?? [];
    const sameAccount = custTokens
      .filter((t) => t.sub && MP_ACCOUNT[t.sub] === account)
      .sort((a, b) => b.perfil - a.perfil || String(b.created_at).localeCompare(String(a.created_at)));
    const best = sameAccount[0] ?? null;
    const shown = best ?? [...custTokens].sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))[0] ?? null;
    if (!custTokens.length) motivos.push('sin_tarjeta');
    else if (!best) motivos.push('otra_cuenta_mp');
    else if (!best.perfil) motivos.push('flujo_anterior');
    if (c.estatus !== CONTRATO_ACTIVO) motivos.push('contrato_inactivo');
    if (recentCharge.has(c.id)) motivos.push('cobro_reciente');

    // Partidas, grouped by year.
    const ps = (byContract.get(c.id) ?? [])
      .map((p) => ({
        id: p.id,
        anio: p.anio,
        concepto: (p.concepto ?? '').trim(),
        estatus: p.estatus ?? '',
        ini: ymd(p.ini),
        lim: ymd(p.lim),
        moneda: p.moneda ?? USD_ID,
        importe: Number(p.importe ?? 0),
        interes: Number(p.interes ?? 0),
        pagada_portal: paidIds.has(p.id),
      }));
    const open = ps.filter((p) => !p.pagada_portal);
    const start = (p: (typeof ps)[number]) => p.ini ?? p.lim ?? '0000-00-00';
    const years = new Map<number, typeof open>();
    open.forEach((p) => {
      const y = p.anio ?? Number(start(p).slice(0, 4));
      (years.get(y) ?? years.set(y, []).get(y)!).push(p);
    });
    const yearStart = (y: number) => years.get(y)!.map(start).sort()[0];
    const ordered = [...years.keys()].sort((a, b) => yearStart(a).localeCompare(yearStart(b)) || a - b);
    const previos = ordered.filter((y) => yearStart(y) < first);
    const delMes = ordered.filter((y) => yearStart(y) >= first && yearStart(y) <= last);
    const siguiente = ordered.find((y) => yearStart(y) > last) ?? null;

    let tipo: DomRow['tipo'] = null;
    let cobrar: number[] = [];
    if (previos.length) {
      motivos.push('adeudo_previo');
      detalle = `Debe ${previos.join(', ')}${previos.some((y) => years.get(y)!.some((p) => p.estatus === ESTATUS_VENCIDO)) ? ' (vencido)' : ''}`;
    } else if (delMes.length) {
      tipo = 'corriente';
      cobrar = delMes;
    } else if (siguiente !== null) {
      tipo = 'anticipado';
      cobrar = [siguiente];
    } else {
      motivos.push('sin_cargo');
    }
    const cobroPs = cobrar.flatMap((y) => years.get(y)!);
    if (cobroPs.some((p) => p.estatus === ESTATUS_PARCIAL)) motivos.push('parcial');
    if (cobroPs.some((p) => p.moneda !== USD_ID && p.moneda !== MXN_ID)) motivos.push('moneda');

    // Amounts.
    const soloPesos = c.sub === '8' && Math.abs(cobroPs.reduce((s, p) => s + p.importe, 0) - BSCU_FIXED_ANNUITY) < 0.01;
    // Domiciliación benefit: 1 peso less per dollar on every domiciled charge, except BSCU's fixed price.
    const descuento = !soloPesos && domRate !== usdRate;
    const rate = soloPesos ? BSCU_FIXED_RATE : domRate;
    const toMxn = (p: { moneda: string }, usd: number, r: number) => (p.moneda === MXN_ID ? usd : usd * r);
    const usdSinIva = cobroPs.reduce((s, p) => s + p.importe, 0);
    const cobro = cobroPs.length
      ? {
          anios: cobrar,
          partidas: cobroPs.map((p) => p.id),
          usd_sin_iva: r2(usdSinIva),
          usd: r2(usdSinIva * (1 + IVA)),
          mxn: r2(cobroPs.reduce((s, p) => s + toMxn(p, p.importe * (1 + IVA), rate), 0)),
          tc: Math.round(rate * 10000) / 10000,
          tc_original: descuento ? usdRate : null,
          solo_pesos: soloPesos,
        }
      : null;

    // Adeudo: everything open whose vigencia started by the end of the month, plus moratorio on
    // vencidas when the portal would add it (debt spanning at most 2 years).
    const exigibles = ordered.filter((y) => yearStart(y) <= last);
    const conMora = exigibles.length <= 2;
    const exPs = exigibles.flatMap((y) => years.get(y)!);
    const adeudoUsd = exPs.reduce((s, p) => s + p.importe * (1 + IVA) + (conMora && p.estatus === ESTATUS_VENCIDO ? p.interes : 0), 0);
    const adeudo = {
      anios: exigibles,
      usd: r2(adeudoUsd),
      mxn: r2(exPs.reduce((s, p) => s + toMxn(p, p.importe * (1 + IVA) + (conMora && p.estatus === ESTATUS_VENCIDO ? p.interes : 0), usdRate), 0)),
      vencido_usd: r2(exPs.filter((p) => p.estatus === ESTATUS_VENCIDO).reduce((s, p) => s + p.importe * (1 + IVA), 0)),
    };

    const cobroSet = new Set(cobro?.partidas ?? []);
    const partidasOut: DomPartida[] = ps
      .sort((a, b) => start(a).localeCompare(start(b)) || (a.anio ?? 0) - (b.anio ?? 0))
      .map((p) => ({
        id: p.id,
        anio: p.anio,
        concepto: p.concepto,
        estatus: PARTIDA_STATUS[p.estatus] ?? `Estatus ${p.estatus}`,
        vigencia_inicio: p.ini,
        fecha_limite: p.lim,
        moneda: p.moneda === MXN_ID ? 'MXN' : p.moneda === USD_ID ? 'USD' : `Moneda ${p.moneda}`,
        importe: r2(p.importe),
        importe_iva: r2(p.importe * (1 + IVA)),
        moratorio: p.estatus === ESTATUS_VENCIDO ? r2(p.interes) : 0,
        pagada_portal: p.pagada_portal,
        a_cobrar: cobroSet.has(p.id),
      }));

    return {
      contract_id: c.id,
      contrato: c.name ?? c.id,
      folio_anterior: c.folio,
      subsidiaria_id: c.sub,
      subsidiaria: MX_SUBSIDIARIAS[c.sub] ?? c.sub,
      estatus: CONTRACT_STATUS[c.estatus ?? ''] ?? `Estatus ${c.estatus ?? '—'}`,
      cliente_id: c.cliente_id,
      cliente: (c.cliente ?? '').trim() || '—',
      pago_automatico: c.pago_auto === 'T',
      token: shown
        ? {
            payment_id: shown.payment_id,
            fecha: ymd(shown.created_at) ?? '',
            tarjeta: shown.payment_method_id,
            email: shown.payer_email,
            contrato_origen: shown.contract_id ? contractNames.get(shown.contract_id) ?? shown.contract_id : null,
            subsidiaria: shown.sub ? MX_SUBSIDIARIAS[shown.sub] ?? shown.sub : null,
            perfil: Boolean(shown.perfil),
          }
        : null,
      tipo,
      elegible: motivos.length === 0 && cobro !== null,
      motivos,
      detalle,
      cobro,
      adeudo,
      partidas: partidasOut,
      ultimo_cobro: lastCharge.get(c.id) ?? null,
    };
  });

  return { month, fecha_cobro: chargeDate, tc_usd: usdRate, tc_fecha: usd.fecha, tc_fuente: usd.fuente, tc_domiciliacion: domRate, rows };
}
