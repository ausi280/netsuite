import type { NetSuiteHttpClient } from '../http/netsuiteHttpClient';

/**
 * "Renovaciones Colombia" - one row per renewed service (Sangre/Tejido/...) on every Colombia
 * renewal invoice (Stem and RedCord) dated within [dateFrom, dateTo], with the receipt(s) that paid
 * it. Always queried live from NetSuite - our synced netsuite_invoices/netsuite_payments tables
 * carry neither the Colombia contract link nor line-level class, so there's nothing local to join.
 *
 * Where each column comes from (confirmed live against invoice FVEV-S-57849 / RC-STM-149927):
 *  - Renewal invoices: CustInvc with custbody_nso_contract_type_col = 2 ("Renovación"), linked to
 *    their contract through custbody_nso_contract_no_col (customrecord_nso_contract_colombia).
 *  - Servicio renovado: the line's class (Stem), else parsed from the line memo - RedCord
 *    invoices have no class, only "POR CONCEPTO RENOVACION SANGRE 1 AÑO".
 *  - Años a renovar: parsed from the line memo ("... PLAN 5 AÑOS"); null when the memo has none.
 *  - Recibos: CustPymt applied to the invoice (previoustransactionlinelink, linktype "Payment").
 *    Fecha de realización = the receipt's custbody_cryo_fecharealpago (falls back to trandate).
 *  - Método de pago: the receipt memo's leading "TC MASTERCARD"/"TD PSE" prefix when it has one
 *    (only some receipts are written that way), else custbody_cryo_formasdepago.
 *  - Vendedor: the invoice's custbody_nso_contract_col_collector, else the receipt's
 *    custbody_nso_sales_rep_col.
 *  - Titular 1 = contract holder (customer, cédula in custentity_co_identification_num); Titular 2
 *    = custrecord_nso_cc_parents (customrecord_cryo_familia, which has no cédula field at all);
 *    Espécimen = custrecord_nso_cc_specimen. Vigencia = the contract's date_start/date_end.
 *
 * An invoice with two service lines (~3% of renewals) gets two rows; what was paid against it is
 * split between them in proportion to each line's amount, so the column totals stay right.
 */

const RENOVACION_CONTRACT_TYPE = 2;

// SuiteQL has no bind parameters, so ids are inlined - chunked to keep each query's text short.
const IN_CLAUSE_CHUNK_SIZE = 500;

export interface ColombiaRenovacionRow {
  contrato: string | null;
  titular1_nombre: string | null;
  titular1_cedula: string | null;
  titular2_nombre: string | null;
  titular2_cedula: string | null;
  especimen: string | null;
  fecha_renovacion: string | null;
  fecha_inicio_vigencia: string | null;
  fecha_fin_vigencia: string | null;
  anios_renovar: number | null;
  servicio_renovado: string | null;
  valor_facturado: number;
  valor_pagado: number;
  metodo_pago: string | null;
  recibos: string | null;
  factura: string;
  fecha_factura: string;
  vendedor: string | null;
}

interface InvoiceLine {
  invoice_id: string;
  invoice_number: string;
  invoice_date: string;
  contract_id: string | null;
  collector: string | null;
  service_class: string | null;
  line_memo: string | null;
  amount: string;
}

interface AppliedPayment {
  invoice_id: string;
  payment_number: string;
  applied: string;
  paid_on: string | null;
  payment_date: string;
  forma_pago: string | null;
  memo: string | null;
  sales_rep: string | null;
}

interface ContractInfo {
  id: string;
  name: string | null;
  date_start: string | null;
  date_end: string | null;
  holder_name: string | null;
  holder_id_number: string | null;
  titular2_name: string | null;
  specimen_name: string | null;
}

function chunk<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

/** Only ever called with numeric NetSuite internal ids, but filtered anyway since they're inlined into SuiteQL. */
function idList(ids: string[]): string {
  return ids.filter((id) => /^\d+$/.test(id)).join(', ');
}

async function fetchInvoiceLines(http: NetSuiteHttpClient, dateFrom: string, dateTo: string): Promise<InvoiceLine[]> {
  return http.executeSuiteQL<InvoiceLine>(`
    SELECT t.id AS invoice_id, t.tranid AS invoice_number, TO_CHAR(t.trandate, 'YYYY-MM-DD') AS invoice_date,
      t.custbody_nso_contract_no_col AS contract_id,
      BUILTIN.DF(t.custbody_nso_contract_col_collector) AS collector,
      BUILTIN.DF(tl.class) AS service_class, tl.memo AS line_memo, ABS(tl.foreignamount) AS amount
    FROM transaction t
    INNER JOIN transactionline tl ON tl.transaction = t.id
    WHERE t.type = 'CustInvc' AND t.custbody_nso_contract_type_col = ${RENOVACION_CONTRACT_TYPE}
      AND tl.mainline = 'F' AND tl.taxline = 'F' AND tl.item IS NOT NULL AND tl.foreignamount <> 0
      AND t.trandate BETWEEN TO_DATE('${dateFrom}', 'YYYY-MM-DD') AND TO_DATE('${dateTo}', 'YYYY-MM-DD')
    ORDER BY t.trandate, t.id, tl.linesequencenumber
  `);
}

async function fetchAppliedPayments(http: NetSuiteHttpClient, invoiceIds: string[]): Promise<AppliedPayment[]> {
  const results: AppliedPayment[] = [];
  for (const batch of chunk(invoiceIds, IN_CLAUSE_CHUNK_SIZE)) {
    const rows = await http.executeSuiteQL<AppliedPayment>(`
      SELECT pl.previousdoc AS invoice_id, p.tranid AS payment_number, ABS(pl.foreignamount) AS applied,
        TO_CHAR(p.custbody_cryo_fecharealpago, 'YYYY-MM-DD') AS paid_on, TO_CHAR(p.trandate, 'YYYY-MM-DD') AS payment_date,
        BUILTIN.DF(p.custbody_cryo_formasdepago) AS forma_pago, p.memo AS memo,
        BUILTIN.DF(p.custbody_nso_sales_rep_col) AS sales_rep
      FROM previoustransactionlinelink pl
      INNER JOIN transaction p ON p.id = pl.nextdoc
      WHERE pl.linktype = 'Payment' AND p.type = 'CustPymt' AND pl.previousdoc IN (${idList(batch)})
    `);
    results.push(...rows);
  }
  return results;
}

async function fetchContracts(http: NetSuiteHttpClient, contractIds: string[]): Promise<Map<string, ContractInfo>> {
  const map = new Map<string, ContractInfo>();
  for (const batch of chunk(contractIds, IN_CLAUSE_CHUNK_SIZE)) {
    const rows = await http.executeSuiteQL<ContractInfo>(`
      SELECT c.id, c.name,
        TO_CHAR(c.custrecord_nso_cc_date_start, 'YYYY-MM-DD') AS date_start,
        TO_CHAR(c.custrecord_nso_cc_date_end, 'YYYY-MM-DD') AS date_end,
        cust.altname AS holder_name, cust.custentity_co_identification_num AS holder_id_number,
        t2.custrecord_cryo_nombremiembro AS titular2_name, sp.custrecord_cryo_nombremiembro AS specimen_name
      FROM customrecord_nso_contract_colombia c
      LEFT JOIN customer cust ON cust.id = c.custrecord_nso_cc_holder_contract
      LEFT JOIN customrecord_cryo_familia t2 ON t2.id = c.custrecord_nso_cc_parents
      LEFT JOIN customrecord_cryo_familia sp ON sp.id = c.custrecord_nso_cc_specimen
      WHERE c.id IN (${idList(batch)})
    `);
    for (const row of rows) map.set(String(row.id), row);
  }
  return map;
}

const MEMO_SERVICE = /RENOVACI[OÓ]N\s+(SANGRE|TEJIDO|ADN|BIOREPOSITORIO)/i;
const MEMO_YEARS = /(\d+)\s*AÑOS?\b/i;
// "TC MASTERCARD 010126 PAGO RENOVACION ..." - the method precedes a DDMMYY date.
const MEMO_PAYMENT_METHOD = /^([A-ZÁÉÍÓÚÑ][A-ZÁÉÍÓÚÑ ]*?)\s+\d{6}\b/i;

function serviceFor(line: InvoiceLine): string | null {
  const fromMemo = line.line_memo ? MEMO_SERVICE.exec(line.line_memo)?.[1] : undefined;
  const service = line.service_class || fromMemo;
  return service ? service.toUpperCase() : null;
}

function yearsFor(line: InvoiceLine): number | null {
  const match = line.line_memo ? MEMO_YEARS.exec(line.line_memo) : null;
  return match ? Number(match[1]) : null;
}

function paymentMethodFor(payment: AppliedPayment): string | null {
  const fromMemo = payment.memo ? MEMO_PAYMENT_METHOD.exec(payment.memo.trim())?.[1] : undefined;
  return fromMemo?.toUpperCase() || payment.forma_pago;
}

/** The customer's altname is "NOMBRE APELLIDOS 52621365" - drop the trailing cédula, it has its own column. */
function holderNameWithoutId(contract: ContractInfo | undefined): string | null {
  if (!contract?.holder_name) return null;
  const id = contract.holder_id_number;
  return id && contract.holder_name.endsWith(` ${id}`) ? contract.holder_name.slice(0, -(id.length + 1)) : contract.holder_name;
}

function joinDistinct(values: Array<string | null>): string | null {
  const distinct = [...new Set(values.filter((v): v is string => Boolean(v)))];
  return distinct.length > 0 ? distinct.join(', ') : null;
}

/** `dateFrom`/`dateTo` are "YYYY-MM-DD", matched against the renewal invoice's own date. */
export async function getColombiaRenovacionesReport(http: NetSuiteHttpClient, dateFrom: string, dateTo: string): Promise<ColombiaRenovacionRow[]> {
  const lines = await fetchInvoiceLines(http, dateFrom, dateTo);
  if (lines.length === 0) return [];

  const invoiceIds = [...new Set(lines.map((l) => String(l.invoice_id)))];
  const contractIds = [...new Set(lines.map((l) => l.contract_id).filter((id): id is string => Boolean(id)))];
  const [payments, contracts] = await Promise.all([fetchAppliedPayments(http, invoiceIds), fetchContracts(http, contractIds)]);

  const paymentsByInvoice = new Map<string, AppliedPayment[]>();
  for (const payment of payments) {
    const key = String(payment.invoice_id);
    paymentsByInvoice.set(key, [...(paymentsByInvoice.get(key) ?? []), payment]);
  }

  const invoiceLineTotals = new Map<string, number>();
  for (const line of lines) {
    const key = String(line.invoice_id);
    invoiceLineTotals.set(key, (invoiceLineTotals.get(key) ?? 0) + Number(line.amount));
  }

  return lines.map((line) => {
    const invoiceId = String(line.invoice_id);
    const contract = line.contract_id ? contracts.get(String(line.contract_id)) : undefined;
    const invoicePayments = paymentsByInvoice.get(invoiceId) ?? [];
    const amount = Number(line.amount);
    const invoiceTotal = invoiceLineTotals.get(invoiceId) ?? amount;
    const invoicePaid = invoicePayments.reduce((sum, p) => sum + Number(p.applied), 0);
    const paidDates = invoicePayments.map((p) => p.paid_on || p.payment_date).sort();

    return {
      contrato: contract?.name ?? null,
      titular1_nombre: holderNameWithoutId(contract),
      titular1_cedula: contract?.holder_id_number ?? null,
      titular2_nombre: contract?.titular2_name ?? null,
      titular2_cedula: null,
      especimen: contract?.specimen_name ?? null,
      fecha_renovacion: paidDates[0] ?? null,
      fecha_inicio_vigencia: contract?.date_start ?? null,
      fecha_fin_vigencia: contract?.date_end ?? null,
      anios_renovar: yearsFor(line),
      servicio_renovado: serviceFor(line),
      valor_facturado: amount,
      valor_pagado: invoiceTotal > 0 ? Math.round((invoicePaid * amount) / invoiceTotal) : 0,
      metodo_pago: joinDistinct(invoicePayments.map(paymentMethodFor)),
      recibos: joinDistinct(invoicePayments.map((p) => p.payment_number)),
      factura: line.invoice_number,
      fecha_factura: line.invoice_date,
      vendedor: line.collector || joinDistinct(invoicePayments.map((p) => p.sales_rep)),
    };
  });
}
