import { apiFetch, apiFetchBlob } from './apiClient';

/** Comisiones por área (Post Venta, Call Center...) - see api/src-ts/reporting/areaCommissionsRepository.ts. */

export type AreaSource =
  | 'manual'
  | 'pv_tickets_96h'
  | 'pv_satisfaccion'
  | 'pv_reembolsos_atendidos'
  | 'pv_retencion'
  | 'cc_leads_24h'
  | 'cc_citas'
  | 'cc_ventas_directas'
  | 'venta_core_global';

export interface AreaIndicator {
  id: number;
  scheme_id: number;
  orden: number;
  nombre: string;
  descripcion: string | null;
  tipo: 'candado' | 'indicador';
  fuente: AreaSource;
  unidad: 'numero' | 'monto';
  umbral_pct: number;
  meta_default: number | null;
  activo: boolean;
}

export interface AreaScheme {
  id: number;
  clave: string;
  nombre: string;
  activo: boolean;
  indicators: AreaIndicator[];
}

export interface AreaMember {
  id: number;
  scheme_id: number;
  nombre: string;
  email: string | null;
  zammad_owner: string | null;
  legacy_usuario_ids: number[];
  legacy_vendedor_ids: number[];
  activo: boolean;
}

export interface AreaIndicatorResult {
  indicator_id: number;
  meta_auto: number | null;
  real_auto: number | null;
  meta_manual: number | null;
  real_manual: number | null;
  meta: number | null;
  real: number | null;
  pct: number | null;
  cumple: boolean | null;
  monto: number | null;
  nota: string | null;
  detalle: string | null;
}

export interface AreaMemberResult extends AreaMember {
  results: AreaIndicatorResult[];
  accede: boolean | null;
  total: number;
}

export interface AreaMonthResult {
  year: number;
  month: number;
  schemes: AreaScheme[];
  members: AreaMemberResult[];
  core_budget: number | null;
  core_facturado: number | null;
}

export interface AreaValueInput {
  indicator_id: number;
  meta: number | null;
  real: number | null;
  monto: number | null;
  nota: string | null;
}

export type AreaMemberInput = Omit<AreaMember, 'id'>;
export type AreaIndicatorInput = Omit<AreaIndicator, 'id'>;

export interface LegacyUsuario {
  id_usuario: number;
  nombre: string;
  correo: string | null;
  id_vendedor: number | null;
  activo: boolean;
}

function json(token: string | null, method: string, body: unknown) {
  return { token, method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) };
}

export async function fetchAreaCommissions(token: string | null, year: number, month: number): Promise<{ data: AreaMonthResult; sources: Record<AreaSource, string> }> {
  return apiFetch(`/reports/area-commissions?year=${year}&month=${month}`, { token });
}

export async function fetchAreaCommissionsCsv(token: string | null, year: number, month: number): Promise<Blob> {
  return apiFetchBlob(`/reports/area-commissions/export?year=${year}&month=${month}`, { token });
}

export async function saveAreaValues(token: string | null, memberId: number, year: number, month: number, values: AreaValueInput[]): Promise<void> {
  await apiFetch(`/reports/area-commissions/members/${memberId}/values`, json(token, 'PUT', { year, month, values }));
}

export async function saveAreaBudget(token: string | null, year: number, month: number, core_budget: number | null): Promise<void> {
  await apiFetch('/reports/area-commissions/budget', json(token, 'PUT', { year, month, core_budget }));
}

export async function saveAreaMember(token: string | null, id: number | null, input: AreaMemberInput): Promise<void> {
  await apiFetch(id ? `/reports/area-commissions/members/${id}` : '/reports/area-commissions/members', json(token, id ? 'PUT' : 'POST', input));
}

export async function saveAreaIndicator(token: string | null, id: number | null, input: AreaIndicatorInput): Promise<void> {
  await apiFetch(id ? `/reports/area-commissions/indicators/${id}` : '/reports/area-commissions/indicators', json(token, id ? 'PUT' : 'POST', input));
}

export async function fetchAreaIdentities(token: string | null, q: string): Promise<{ usuarios: LegacyUsuario[]; zammad: string[] }> {
  return apiFetch(`/reports/area-commissions/identities?q=${encodeURIComponent(q)}`, { token });
}
