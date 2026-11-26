import { apiFetch, apiFetchBlob } from './apiClient';
import type { ApiSuccess, CrmAuditEntry, WorkPlanCatalogOption, WorkPlanVendedor } from './types';

// CRM leads (M2) - see api/src-ts/reporting/crmLeadsController.ts.

export type LeadStage = 'lead' | 'contacto' | 'accion' | 'persuasion' | 'cierre' | 'venta' | 'no_calificado' | 'baja';
export const ACTIVE_STAGES: LeadStage[] = ['lead', 'contacto', 'accion', 'persuasion', 'cierre'];
export const FUNNEL: LeadStage[] = ['contacto', 'accion', 'persuasion', 'cierre'];
export const CANCELLED_STAGES: LeadStage[] = ['no_calificado', 'baja'];
export const STAGE_LABEL: Record<LeadStage, string> = {
  lead: 'Por calificar',
  contacto: 'Contacto',
  accion: 'Acción',
  persuasion: 'Persuasión',
  cierre: 'Cierre',
  venta: 'Venta',
  no_calificado: 'No calificado',
  baja: 'Baja',
};
export const STAGE_SCORE: Record<LeadStage, number> = { lead: 0, contacto: 10, accion: 40, persuasion: 70, cierre: 100, venta: 100, no_calificado: 0, baja: 0 };
/** What moving INTO each stage means (prototype). */
export const STAGE_CRITERIA: Partial<Record<LeadStage, string>> = {
  contacto: 'Calificado: embarazo confirmado y solicita información',
  accion: 'Quiere información y desea agendar cita',
  persuasion: 'Muestra interés en contratar',
  cierre: 'Cumple el score: listo para cerrar la venta',
};

export interface CrmCatalogItem {
  id: number;
  nombre: string;
  parent_id: number | null;
  digital: boolean;
}

export interface CrmMeta {
  tipos_canal: CrmCatalogItem[];
  canales: CrmCatalogItem[];
  motivos: CrmCatalogItem[];
  servicios: string[];
  /** FCells / Renew: no FPP, calificado by interest. */
  sin_embarazo: string[];
  tipos_telefono: string[];
  vendedores: WorkPlanVendedor[];
  self_vendedor_id: string | null;
  scope: 'all' | 'team' | 'self';
  can_bandeja: boolean;
  can_assign: boolean;
}

export interface LeadListRow {
  id: number;
  folio: string;
  etapa: LeadStage;
  calificado: boolean;
  score: number;
  owner_vendedor_id: string | null;
  owner_nombre: string | null;
  t1_nombre: string;
  t2_nombre: string | null;
  telefono_t1: string | null;
  telefono_t2: string | null;
  fecha_alta: string;
  fpp: string | null;
  servicio: string;
  tipo_canal: string | null;
  canal: string | null;
  created_by_name: string | null;
  proxima_tarea: { fecha: string; hora: string; tipo: string; vencida: boolean } | null;
}

export interface LeadPhone {
  id?: number;
  titular: 't1' | 't2';
  tipo: string;
  telefono: string;
  principal: boolean;
}

export interface LeadDetail extends LeadListRow {
  t1_correo: string | null;
  t1_ciudad: string | null;
  t2_correo: string | null;
  t2_ciudad: string | null;
  tipo_canal_id: number;
  canal_id: number;
  medico_netsuite_id: string | null;
  medico_nombre: string | null;
  asistente: string | null;
  referido: string | null;
  notas: string | null;
  motivo_id: number | null;
  motivo: string | null;
  motivo_comentario: string | null;
  created_by_email: string | null;
  contrato: string | null;
  fecha_venta: string | null;
  phones: LeadPhone[];
  history: Array<{ etapa_from: LeadStage | null; etapa_to: LeadStage; by_email: string | null; created_at: string }>;
  log: CrmAuditEntry[];
  tasks: CrmTask[];
}

export interface LeadRights {
  view: boolean;
  work: boolean;
  assign: boolean;
}

export interface LeadFiltersState {
  q: string;
  etapas: LeadStage[];
  owner: string;
  servicios: string[];
  tipo_canal: string;
  sem: '' | 'rojo' | 'amarillo' | 'verde' | 'gris' | 'na';
  fpp_from: string;
  fpp_to: string;
  alta_from: string;
  alta_to: string;
  sort: string;
  /** sin / con / venc / hoy - see the server's LeadFilters.tarea. */
  tarea: '' | 'sin' | 'con' | 'venc' | 'hoy';
}

export interface TitularInput {
  nombre: string;
  correo: string | null;
  ciudad: string | null;
}

export interface LeadInput {
  t1: TitularInput;
  t2: TitularInput | null;
  phones: LeadPhone[];
  fpp: string | null;
  servicio: string;
  medico_netsuite_id: string | null;
  medico_nombre: string | null;
  asistente: string | null;
  referido: string | null;
  notas: string | null;
}

export interface CreateLeadInput extends LeadInput {
  tipo_canal_id: number;
  canal_id: number;
  owner: string;
  calificado: boolean;
  criterios: [boolean, boolean];
  /** Optional first-contact task. */
  primera_tarea?: TaskInput;
}

export interface DuplicateMatch {
  source: 'crm' | 'anterior';
  ref: string;
  lead_id: number | null;
  nombre: string;
  vendedor: string | null;
  etapa: string;
  por: string;
  activo: boolean;
}

function json(token: string | null, method: string, body: unknown) {
  return { token, method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) };
}

export function leadsQuery(f: LeadFiltersState, page?: number): string {
  const q = new URLSearchParams();
  if (f.q.trim()) q.set('q', f.q.trim());
  q.set('etapas', f.etapas.join(','));
  if (f.owner) q.set('owner', f.owner);
  if (f.servicios.length) q.set('servicios', f.servicios.join(','));
  if (f.tipo_canal) q.set('tipo_canal', f.tipo_canal);
  if (f.tarea) q.set('tarea', f.tarea);
  if (f.sem) q.set('sem', f.sem);
  for (const k of ['fpp_from', 'fpp_to', 'alta_from', 'alta_to'] as const) if (f[k]) q.set(k, f[k]);
  q.set('sort', f.sort);
  if (page) q.set('page', String(page));
  return q.toString();
}

export async function fetchCrmMeta(token: string | null): Promise<CrmMeta> {
  return (await apiFetch<ApiSuccess<CrmMeta>>('/reports/crm/meta', { token })).data;
}

export async function fetchLeads(
  token: string | null,
  filters: LeadFiltersState,
  page: number,
): Promise<{ data: LeadListRow[]; total: number; byStage: Record<string, number>; page: number; pageSize: number }> {
  return apiFetch(`/reports/crm/leads?${leadsQuery(filters, page)}`, { token });
}

export async function fetchLeadsExport(token: string | null, filters: LeadFiltersState): Promise<Blob> {
  return apiFetchBlob(`/reports/crm/leads/export?${leadsQuery(filters)}`, { token });
}

export async function fetchLead(token: string | null, id: number): Promise<{ data: LeadDetail; rights: LeadRights; canBandeja: boolean }> {
  return apiFetch(`/reports/crm/leads/${id}`, { token });
}

export async function checkLeadDuplicates(token: string | null, phones: string[], names: string[], except?: number): Promise<{ data: DuplicateMatch[]; legacyOk: boolean }> {
  return apiFetch('/reports/crm/leads/duplicates', json(token, 'POST', { phones, names, except }));
}

export async function createLead(token: string | null, input: CreateLeadInput): Promise<{ id: number; folio: string; etapa: LeadStage; warnings: DuplicateMatch[]; legacyOk: boolean }> {
  return (await apiFetch<ApiSuccess<{ id: number; folio: string; etapa: LeadStage; warnings: DuplicateMatch[]; legacyOk: boolean }>>('/reports/crm/leads', json(token, 'POST', input))).data;
}

export async function updateLead(token: string | null, id: number, input: LeadInput): Promise<void> {
  await apiFetch(`/reports/crm/leads/${id}`, json(token, 'PUT', input));
}

export async function qualifyLead(token: string | null, id: number, criterios: [boolean, boolean]): Promise<void> {
  await apiFetch(`/reports/crm/leads/${id}/calificar`, json(token, 'POST', { criterios }));
}

export async function moveLeadStage(token: string | null, id: number, etapa: LeadStage): Promise<void> {
  await apiFetch(`/reports/crm/leads/${id}/etapa`, json(token, 'POST', { etapa }));
}

export async function cancelLead(token: string | null, id: number, motivo_id: number, comentario: string): Promise<void> {
  await apiFetch(`/reports/crm/leads/${id}/cancelar`, json(token, 'POST', { motivo_id, comentario }));
}

export async function reactivateLead(token: string | null, id: number, motivo: string, tarea: TaskInput): Promise<void> {
  await apiFetch(`/reports/crm/leads/${id}/reactivar`, json(token, 'POST', { motivo, tarea }));
}

/** owner = a vendedor id, or 'bandeja' to withdraw to the Callcenter queue. */
export async function assignLeads(token: string | null, ids: number[], owner: string, motivo?: string): Promise<{ moved: number }> {
  return (await apiFetch<ApiSuccess<{ moved: number }>>('/reports/crm/leads/assign', json(token, 'POST', { ids, owner, motivo }))).data;
}

export async function searchCrmMedicos(token: string | null, q: string): Promise<WorkPlanCatalogOption[]> {
  return (await apiFetch<ApiSuccess<WorkPlanCatalogOption[]>>(`/reports/crm/catalog/medicos?${new URLSearchParams({ q })}`, { token })).data;
}

/** FPP traffic light, same rules as the server: gris passed · rojo this month · amarillo next 3 months · verde later · na no FPP. */
export function semaforo(fpp: string | null, today: string): 'rojo' | 'amarillo' | 'verde' | 'gris' | 'na' {
  if (!fpp) return 'na';
  if (fpp < today) return 'gris';
  const [y, m] = today.split('-').map(Number);
  const monthEnd = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
  const in3 = new Date(Date.UTC(y, m + 3, 0)).toISOString().slice(0, 10);
  if (fpp <= monthEnd) return 'rojo';
  if (fpp <= in3) return 'amarillo';
  return 'verde';
}

export const SEM_LABEL = { rojo: 'Este mes', amarillo: 'Próximos 3 meses', verde: 'Más de 3 meses', gris: 'FPP pasada', na: 'Sin FPP (FCells / Renew)' } as const;

export function calificationCriteria(servicio: string, sinEmbarazo: string[]): [string, string] {
  return sinEmbarazo.includes(servicio) ? ['Solicitó información', 'Interesado en la inversión económica'] : ['Embarazo confirmado', 'Solicita / acepta recibir información'];
}

export function todayLocal(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City' }).format(new Date());
}

export function fd(fecha: string | null): string {
  if (!fecha) return '—';
  const [y, m, d] = fecha.slice(0, 10).split('-');
  return `${d}/${['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'][Number(m) - 1]}/${y}`;
}

// ---------------------------------------------------------------- tasks (M3)

export const TASK_TYPES = ['Llamada', 'WhatsApp', 'Cita presencial', 'Cita digital', 'Correo', 'Videollamada'] as const;
export const TASK_RESULTS = ['Contactado', 'No contestó', 'Pidió llamar después', 'Información enviada', 'Cita agendada', 'Sin interés'] as const;

export interface TaskInput {
  tipo: string;
  fecha: string;
  hora: string;
  nota: string | null;
}

export interface CrmTask {
  id: number;
  lead_id: number;
  folio: string;
  lead_nombre: string;
  lead_etapa: LeadStage;
  owner_vendedor_id: string | null;
  owner_nombre: string | null;
  tipo: string;
  fecha: string;
  hora: string;
  nota: string | null;
  estado: 'pendiente' | 'hecha' | 'cancelada';
  resultado: string | null;
  comentario: string | null;
  asignada_por_nombre: string | null;
  asignada_por_email: string | null;
  completed_at: string | null;
  vencida: boolean;
}

export interface TaskBoard {
  vencidas: CrmTask[];
  hoy: CrmTask[];
  proximas: CrmTask[];
  hechas_hoy: number;
}

export interface CalendarItem {
  kind: 'tarea' | 'plan';
  id: number;
  fecha: string;
  hora: string | null;
  titulo: string;
  detalle: string | null;
  estado: string;
  vencida: boolean;
  owner_vendedor_id: string | null;
  owner_nombre: string | null;
  lead_id: number | null;
}

export interface CrmAlerts {
  sin_tarea_24h: Array<{ id: number; folio: string; nombre: string; owner_nombre: string | null; created_at: string; canal: string | null }>;
  sin_tarea: number;
  vencidas: number;
  vencidas_por_asesor: Array<{ owner_vendedor_id: string | null; owner_nombre: string | null; vencidas: number }>;
}

export async function createTask(token: string | null, leadId: number, input: TaskInput & { owner?: string }): Promise<void> {
  await apiFetch(`/reports/crm/leads/${leadId}/tasks`, json(token, 'POST', input));
}

export async function finishTask(token: string | null, id: number, resultado: string, comentario: string, siguiente: TaskInput | null): Promise<void> {
  await apiFetch(`/reports/crm/tasks/${id}/finish`, json(token, 'POST', { resultado, comentario, siguiente }));
}

export async function fetchTaskBoard(token: string | null, owner: string): Promise<TaskBoard> {
  return (await apiFetch<ApiSuccess<TaskBoard>>(`/reports/crm/tasks${owner ? `?owner=${encodeURIComponent(owner)}` : ''}`, { token })).data;
}

export async function fetchCalendar(token: string | null, from: string, to: string, owner: string): Promise<CalendarItem[]> {
  const q = new URLSearchParams({ from, to });
  if (owner) q.set('owner', owner);
  return (await apiFetch<ApiSuccess<CalendarItem[]>>(`/reports/crm/calendar?${q}`, { token })).data;
}

export async function fetchCrmAlerts(token: string | null): Promise<CrmAlerts> {
  return (await apiFetch<ApiSuccess<CrmAlerts>>('/reports/crm/alerts', { token })).data;
}

export function addDays(fecha: string, n: number): string {
  const d = new Date(`${fecha}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
