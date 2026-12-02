import { apiFetch, apiFetchBlob } from './apiClient';
import type { ApiSuccess, CrmAuditEntry, WorkPlanCatalogOption, WorkPlanTeamRow, WorkPlanVendedor } from './types';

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

// ---------------------------------------------------------------- historia clínica (M4)

export type Titular = 't1' | 't2';

export interface HcQuestion {
  id: string;
  texto: string;
}

export interface HcSection {
  id: string;
  titulo: string;
  intro?: string;
  detalle?: string;
  soloMadre?: boolean;
  preguntas: HcQuestion[];
}

export interface HcForm {
  version: string;
  notas: string[];
  detalle_default: string;
  grupos_sanguineos: string[];
  secciones: HcSection[];
}

export interface HcAnswer {
  r: 'Sí' | 'No';
  d?: string;
}

export interface ClinicalHistory {
  titular: Titular;
  form_version: string;
  nombre: string;
  fecha_nacimiento: string | null;
  grupo_sanguineo: string | null;
  respuestas: Record<string, HcAnswer>;
  afirmativas: number;
  notas: string | null;
  modo: 'asesor' | 'link';
  firmada: boolean;
  firmada_at: string | null;
  firmada_via: string | null;
  updated_at: string;
  updated_by_email: string | null;
}

export interface LeadHc {
  histories: Partial<Record<Titular, ClinicalHistory>>;
  links: Partial<Record<Titular, { expires_at: string; created_at: string }>>;
  es_cliente: boolean;
  titulares: { t1: string; t2: string | null };
}

export interface HcInput {
  nombre: string;
  fecha_nacimiento: string | null;
  grupo_sanguineo: string | null;
  respuestas: Record<string, HcAnswer>;
  notas: string | null;
  firma?: string | null;
}

export async function fetchHcForm(token: string | null, titular: Titular): Promise<HcForm> {
  return (await apiFetch<ApiSuccess<HcForm>>(`/reports/crm/hc/form?titular=${titular}`, { token })).data;
}

export async function fetchLeadHc(token: string | null, leadId: number): Promise<LeadHc> {
  return (await apiFetch<ApiSuccess<LeadHc>>(`/reports/crm/leads/${leadId}/hc`, { token })).data;
}

export async function saveLeadHc(token: string | null, leadId: number, titular: Titular, input: HcInput): Promise<{ created: boolean; firmaRetirada: boolean; firmada: boolean }> {
  return (await apiFetch<ApiSuccess<{ created: boolean; firmaRetirada: boolean; firmada: boolean }>>(`/reports/crm/leads/${leadId}/hc/${titular}`, json(token, 'PUT', input))).data;
}

export async function createHcLink(token: string | null, leadId: number, titular: Titular): Promise<{ path: string; expires_at: string }> {
  return (await apiFetch<ApiSuccess<{ path: string; expires_at: string }>>(`/reports/crm/leads/${leadId}/hc/${titular}/link`, json(token, 'POST', {}))).data;
}

export async function fetchHcSignature(token: string | null, leadId: number, titular: Titular): Promise<Blob> {
  return apiFetchBlob(`/reports/crm/leads/${leadId}/hc/${titular}/firma`, { token });
}

// The client's link - public, no sign-in (see the API's buildPublicRouter).
export interface PublicHc {
  form: HcForm;
  titular: Titular;
  nombre: string;
  firma_requerida: boolean;
  previo: { fecha_nacimiento: string | null; grupo_sanguineo: string | null; respuestas: Record<string, HcAnswer>; notas: string | null } | null;
}

export async function fetchPublicHc(linkToken: string): Promise<PublicHc> {
  return (await apiFetch<ApiSuccess<PublicHc>>(`/public/hc/${encodeURIComponent(linkToken)}`, { token: null })).data;
}

export async function submitPublicHc(linkToken: string, input: HcInput): Promise<void> {
  await apiFetch(`/public/hc/${encodeURIComponent(linkToken)}`, json(null, 'POST', input));
}

// ---------------------------------------------------------------- dashboard de leads (M5)

export interface AsesorStats {
  key: number;
  akey: string;
  vendedor: string;
  leads_activos: number;
  online: number;
  offline: number;
  tareas_por_prospecto: number | null;
  sin_tarea: number;
  vencidas: number;
  por_vencer: number;
  al_dia: number;
  fpp_vencida: number;
  captados: number;
  convertidos: number;
  conversion: number | null;
  ventas: number;
  monto: number;
  dias_mediana: number | null;
  dias_promedio: number | null;
}

export interface LeadsDashboardData {
  totals: AsesorStats;
  offline_por_tipo: Array<{ tipo: string; n: number }>;
  por_asesor: AsesorStats[];
  vencidas: Array<{ source: 'anterior' | 'nuevo'; ref: string; lead_id: number | null; nombre: string; vendedor: string; desde: string }>;
  ventas_por_canal: Array<{ tipo_canal: string; online: boolean; ventas: number; monto: number; items: Array<{ source: 'anterior' | 'nuevo'; ref: string; lead_id: number | null; nombre: string; vendedor: string; fecha: string; monto: number | null }> }>;
  por_crm: { anterior: number; nuevo: number };
  legacy_ok: boolean;
}

/** The caller's own scope (CRM). */
export async function fetchCrmDashboard(token: string | null, from: string, to: string): Promise<LeadsDashboardData> {
  return (await apiFetch<ApiSuccess<LeadsDashboardData>>(`/reports/crm/dashboard?${new URLSearchParams({ from, to })}`, { token })).data;
}

/** Whole company (Reporte Comercial). */
export async function fetchComercialDashboard(token: string | null, from: string, to: string): Promise<LeadsDashboardData> {
  return (await apiFetch<ApiSuccess<LeadsDashboardData>>(`/reports/comercial/dashboard?${new URLSearchParams({ dateFrom: from, dateTo: to })}`, { token })).data;
}

export type DrillMetric = 'activos' | 'online' | 'offline' | 'sin_tarea' | 'con_tarea' | 'vencidas' | 'al_dia' | 'fpp_vencida' | 'captados' | 'convertidos' | 'ventas';
export interface DrillQuery {
  metric: DrillMetric;
  tipo?: string;
  asesor?: string;
}
export interface DrillRow {
  source: 'anterior' | 'nuevo';
  ref: string;
  lead_id: number | null;
  nombre: string;
  vendedor: string;
  tipo_canal: string;
  online: boolean;
  captura?: string;
  fpp?: string | null;
  estatus?: 'sin_tarea' | 'vencida' | 'por_vencer' | 'al_dia' | null;
  proxima?: string | null;
  hechas?: number;
  convertido?: boolean;
  fecha?: string;
  monto?: number | null;
  dias?: number | null;
}

/** The leads (or sales) behind one dashboard number. */
export async function fetchDashboardLeads(token: string | null, kind: 'crm' | 'comercial', from: string, to: string, q: DrillQuery): Promise<{ rows: DrillRow[]; legacy_ok: boolean }> {
  const p = new URLSearchParams(kind === 'crm' ? { from, to } : { dateFrom: from, dateTo: to });
  p.set('metric', q.metric);
  if (q.tipo) p.set('tipo', q.tipo);
  if (q.asesor) p.set('asesor', q.asesor);
  const path = kind === 'crm' ? '/reports/crm/dashboard/leads' : '/reports/comercial/dashboard/leads';
  return (await apiFetch<ApiSuccess<{ rows: DrillRow[]; legacy_ok: boolean }>>(`${path}?${p}`, { token })).data;
}

// ---------------------------------------------------------------- metas del equipo

export interface TeamGoalsRow extends WorkPlanTeamRow {
  puesto: string | null;
  set_by_nombre: string | null;
}
export interface TeamGoalsResponse {
  success: true;
  data: TeamGoalsRow[];
  /** Gerente / Dirección: can change the metas. */
  canEdit: boolean;
  /** Whole-company viewers only: CORE sales by sellers without a meta (franquicias, comisionistas /
   * "por definir") - they count toward the team's facturado general. null = not applicable. */
  sinMeta?: Array<{ ejecutivo: string; tipo: 'comisionista' | 'franquicia'; zonas: string[]; unidades: number; monto: number }> | null;
  legacyOk: boolean;
  today: string;
}

export async function fetchTeamGoals(token: string | null, month: number, year: number): Promise<TeamGoalsResponse> {
  return apiFetch<TeamGoalsResponse>(`/reports/crm/metas?${new URLSearchParams({ month: String(month), year: String(year) })}`, { token });
}
