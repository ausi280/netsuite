import { apiFetch, apiFetchBlob } from './apiClient';
import type { ApiSuccess } from './types';

/** Cobranza · Domiciliación por cliente - see api/src-ts/reporting/domiciliacionRepository.ts. */

export type DomMotivo = 'sin_tarjeta' | 'otra_cuenta_mp' | 'flujo_anterior' | 'contrato_inactivo' | 'adeudo_previo' | 'parcial' | 'moneda' | 'sin_cargo' | 'cobro_reciente';
export type DomGrupo = 'elegibles' | 'no_elegibles' | 'sin_tarjeta';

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
  pagada_portal: boolean;
  a_cobrar: boolean;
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
  token: { payment_id: string; fecha: string; tarjeta: string | null; email: string | null; contrato_origen: string | null; subsidiaria: string | null; perfil: boolean } | null;
  tipo: 'corriente' | 'anticipado' | null;
  elegible: boolean;
  motivos: DomMotivo[];
  detalle: string | null;
  cobro: { anios: number[]; partidas: string[]; usd_sin_iva: number; usd: number; mxn: number; tc: number; tc_original: number | null; solo_pesos: boolean } | null;
  adeudo: { anios: number[]; usd: number; mxn: number; vencido_usd: number };
  partidas: DomPartida[];
  ultimo_cobro: { fecha: string; status: string; monto: number } | null;
}

export interface DomResponse {
  month: string;
  months: string[];
  fecha_cobro: string;
  tc_usd: number;
  tc_fecha: string | null;
  tc_fuente: 'netsuite' | 'sincronizado';
  tc_domiciliacion: number;
  puede_cobrar: boolean;
  motivos: Record<DomMotivo, string>;
  resumen: {
    elegibles: number;
    elegibles_mxn: number;
    corriente: number;
    corriente_mxn: number;
    anticipado: number;
    anticipado_mxn: number;
    clientes_con_tarjeta: number;
    contratos_con_tarjeta: number;
    no_elegibles: number;
    no_elegibles_por_motivo: Partial<Record<DomMotivo, number>>;
    sin_tarjeta: number;
    sin_tarjeta_cobrables: number;
    sin_tarjeta_cobrables_mxn: number;
  };
  total: number;
  total_mxn: number;
  page: number;
  pageSize: number;
  rows: DomRow[];
}

export interface DomFilters {
  month: string;
  grupo: DomGrupo;
  motivo: DomMotivo | '';
  tipo: '' | 'corriente' | 'anticipado';
  subsidiaria: string;
  q: string;
}

function params(f: DomFilters, page?: number): string {
  const p = new URLSearchParams();
  Object.entries(f).forEach(([k, v]) => v && p.set(k, String(v)));
  if (page) p.set('page', String(page));
  return p.toString();
}

export async function fetchDomiciliacion(token: string | null, f: DomFilters, page: number): Promise<DomResponse> {
  return (await apiFetch<ApiSuccess<DomResponse>>(`/reports/cobranza/domiciliacion?${params(f, page)}`, { token })).data;
}

export async function fetchDomiciliacionExport(token: string | null, f: DomFilters): Promise<Blob> {
  return apiFetchBlob(`/reports/cobranza/domiciliacion/export?${params(f)}`, { token });
}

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

export interface DomChargeResponse {
  cobrados: number;
  fallidos: number;
  results: DomChargeResult[];
}

/** Charges the selected contracts; `mxn` is the amount the user confirmed - the API refuses a contract whose amount changed. */
export async function chargeDomiciliacion(token: string | null, month: string, items: Array<{ contract_id: string; mxn: number }>): Promise<DomChargeResponse> {
  return (
    await apiFetch<ApiSuccess<DomChargeResponse>>('/reports/cobranza/domiciliacion/charge', {
      token,
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ month, items }),
    })
  ).data;
}
