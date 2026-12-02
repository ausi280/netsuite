import { apiFetch, apiFetchBlob } from './apiClient';
import type {
  AdministracionReport,
  AnualidadesReport,
  AnualidadesFlujoReport,
  AdminUserSummary,
  PeopleforceManager,
  ApiSuccess,
  ChargeDomiciledRequest,
  ChargeDomiciledResponse,
  ComercialReportResponse,
  ComercialVentasResponse,
  CobranzaCommissionContractGroup,
  CobranzaCommissionsResponse,
  CobranzaGoalsForMonth,
  CobranzaGoalsResponse,
  MarketingInputsResponse,
  MarketingTicketsResponse,
  MarketingMonthlyInputs,
  MarketingPais,
  CobranzaIncentiveConfig,
  CobranzaIncentivesResponse,
  IncentiveScheme,
  CommissionLevelTier,
  CommissionsResponse,
  ContractDossier,
  ContractNotasResponse,
  EmployeeLevel,
  EntitiesResponse,
  EntitySummary,
  HrAnalyticsResponse,
  HrBreakdownRow,
  HrDailyResponse,
  HrDailyRow,
  AsistenciaReport,
  AsistenciaResponse,
  HrEmployeesData,
  HrEmployeesResponse,
  HrDimension,
  HrLeaveReport,
  HrLeaveResponse,
  HrSummary,
  HrSummaryResponse,
  ContractNetSuiteNotesResponse,
  LogisticaTicketResponse,
  LogisticaContractOption,
  MyLogisticaTicketsResponse,
  MarketingReportResponse,
  NetSuiteNote,
  NotaCobranza,
  NotesReportResponse,
  NotesReportRow,
  ColombiaRenovacionesResponse,
  MedicosArgentinaReport,
  ColombiaRenovacionRow,
  PaginatedRows,
  PartidaAnalyticsResponse,
  PartidaBreakdownRow,
  PartidaDimension,
  PaymentRow,
  PostventaAsuntoRow,
  PostventaByAsuntoResponse,
  PostventaByMonthResponse,
  PostventaByOwnerResponse,
  PostventaOwnerRow,
  PostventaMonthRow,
  PostventaOwnerOption,
  PostventaOwnersResponse,
  PostventaResueltoMonthRow,
  PostventaResueltosByMonthResponse,
  PostventaSummary,
  PostventaSummaryResponse,
  PostventaTicketRow,
  PostventaTicketsResponse,
  LogisticaReportResponse,
  LogisticaReportOptionsResponse,
  ProspectoRow,
  MarketingLeadsResponse,
  ProspectosResponse,
  ReembolsoByCausaResponse,
  ReembolsoByMonthResponse,
  ReembolsoCausaRow,
  ReembolsoCerradosByMonthResponse,
  ReembolsoCierreMonthRow,
  ReembolsoEmpresaOption,
  ReembolsoEmpresasResponse,
  ReembolsoMonthRow,
  ReembolsoRow,
  ReembolsosResponse,
  TareaVencidaRow,
  TareaVencidaVendedoresResponse,
  TareaVendedorOption,
  TareasVencidasByMonthResponse,
  TareasVencidasResponse,
  CuentaRow,
  CuentasResponse,
  ContratoReportRow,
  ContratosReportResponse,
  ReportEntityKey,
  ReportRecord,
  SortDir,
  UpdateContractInput,
  UserPermissionUpdate,
  PricingRow,
  VendedorCommissionGroup,
  VendedorOption,
  ZammadTicketsByMonthResponse,
  ZammadTicketsMonthRow,
  WorkPlanActivityInput,
  WorkPlanCatalogOption,
  WorkPlanResponse,
  WorkPlanActivityState,
  WorkPlanTeamResponse,
  WorkPlanVisitInput,
} from './types';

export interface EntitiesResult {
  entities: EntitySummary[];
  isAdmin: boolean;
  canAccessHr: boolean;
  canAccessCommissions: boolean;
  canAccessWorkPlan: boolean;
  canAccessCrm: boolean;
  canAccessProspectos: boolean;
  canAccessCobranzaCommissions: boolean;
  contractsLimited?: boolean;
  canAccessPostventa: boolean;
  canAccessLogisticaReporte: boolean;
  canAccessAdministracion: boolean;
  canAccessMedicosArgentina: boolean;
  canAccessAreaCommissions?: boolean;
  canAccessAsistencia: boolean;
  canManagePricing: boolean;
  /** Cobranza · Domiciliación por cliente - same two-person allowlist as canManagePricing. */
  canAccessDomiciliacion?: boolean;
}

export interface EntityRowsParams {
  page: number;
  pageSize: number;
  search: string;
  sortBy: string;
  sortDir: SortDir;
  /** Zero or more subsidiary ids (OR'd) - sent as one comma-separated query param. */
  subsidiary: string[];
  /** Partidas-only status filter (custrecord_cryo_estatuspartida) - ignored by every other entity. */
  estatus?: string;
  /** vendor-transactions-only: narrows to one vendor's rows (the per-vendor drill-down view) - ignored by every other entity. */
  vendorId?: string;
  /** otros-contratos (its Fecha), contracts and fcells-contratos (Fecha de alta) only: YYYY-MM-DD, inclusive - ignored by every other entity. */
  dateFrom?: string;
  dateTo?: string;
  /** contracts-only: 'si' / 'no' on custrecord_cryo_saldo_inicial. */
  saldoInicial?: string;
  /** contracts-only: also return the factura inicial / Docs Completos columns. */
  factura?: boolean;
}

export async function fetchEntities(token: string | null): Promise<EntitiesResult> {
  const result = await apiFetch<EntitiesResponse>('/reports/entities', { token });
  return {
    entities: result.data,
    isAdmin: result.isAdmin,
    canAccessHr: result.canAccessHr,
    canAccessCommissions: result.canAccessCommissions,
    canAccessWorkPlan: result.canAccessWorkPlan,
    canAccessCrm: Boolean(result.canAccessCrm),
    canAccessProspectos: result.canAccessProspectos,
    canAccessCobranzaCommissions: result.canAccessCobranzaCommissions,
    contractsLimited: Boolean(result.contractsLimited),
    canAccessPostventa: result.canAccessPostventa,
    canAccessLogisticaReporte: Boolean(result.canAccessLogisticaReporte),
    canAccessAdministracion: Boolean(result.canAccessAdministracion),
    canAccessMedicosArgentina: Boolean(result.canAccessMedicosArgentina),
    canAccessAreaCommissions: Boolean(result.canAccessAreaCommissions),
    canAccessAsistencia: Boolean(result.canAccessAsistencia),
    canManagePricing: Boolean(result.canManagePricing),
    canAccessDomiciliacion: Boolean(result.canAccessDomiciliacion),
  };
}

/** Reporte Administración - anualidades by due-month cosecha and country, months as YYYY-MM. */
export async function fetchAnualidadesReport(token: string | null, from: string, to: string, empresa = ''): Promise<AnualidadesReport> {
  const query = new URLSearchParams({ from, to });
  if (empresa) query.set('empresa', empresa);
  const result = await apiFetch<{ success: boolean; data: AnualidadesReport }>(`/reports/administracion/anualidades?${query.toString()}`, { token });
  return result.data;
}

/** Reporte Administración - anualidades that start / are charged / end per month and country. */
export async function fetchAnualidadesFlujoReport(token: string | null, from: string, to: string, empresa = ''): Promise<AnualidadesFlujoReport> {
  const query = new URLSearchParams({ from, to });
  if (empresa) query.set('empresa', empresa);
  const result = await apiFetch<{ success: boolean; data: AnualidadesFlujoReport }>(`/reports/administracion/anualidades/flujo?${query.toString()}`, { token });
  return result.data;
}

export interface AdministracionReportParams {
  /** Empty = since the beginning (everything stored as of `to`). */
  from: string;
  to: string;
  churnFrom?: string;
  churnTo?: string;
}

/** Reporte Administración - storage counts for servicios dated within [from, to] plus abandonment
 * over the churn range (defaults server-side to Jan 1st of `to`'s year through `to`). */
export async function fetchAdministracionReport(token: string | null, params: AdministracionReportParams): Promise<AdministracionReport> {
  const query = new URLSearchParams({ to: params.to });
  if (params.from) query.set('from', params.from);
  if (params.churnFrom) query.set('churnFrom', params.churnFrom);
  if (params.churnTo) query.set('churnTo', params.churnTo);
  const result = await apiFetch<{ success: boolean; data: AdministracionReport }>(`/reports/administracion?${query.toString()}`, { token });
  return result.data;
}

export interface PostventaFiltersParams {
  dateFrom?: string;
  dateTo?: string;
  ownerId?: string;
  /** Cryo empresa id - the same one the Reembolsos section filters by (mapped to Zammad's empresa
   * server-side). */
  empresaId?: string;
}

function postventaQueryParams(params: PostventaFiltersParams): URLSearchParams {
  const query = new URLSearchParams();
  if (params.dateFrom) query.set('dateFrom', params.dateFrom);
  if (params.dateTo) query.set('dateTo', params.dateTo);
  if (params.ownerId) query.set('ownerId', params.ownerId);
  if (params.empresaId) query.set('empresaId', params.empresaId);
  return query;
}

/** Postventa status tiles (new/en proceso/cerrado/resuelto) - see
 * api/src-ts/reporting/postventaRepository.ts. */
export async function fetchPostventaSummary(token: string | null, params: PostventaFiltersParams): Promise<PostventaSummary> {
  const query = postventaQueryParams(params);
  const result = await apiFetch<PostventaSummaryResponse>(`/reports/postventa/summary?${query.toString()}`, { token });
  return result.data;
}

/** Distinct real owners (never the unassigned sentinel) for the Postventa owner filter dropdown. */
export async function fetchPostventaOwners(token: string | null): Promise<PostventaOwnerOption[]> {
  const result = await apiFetch<PostventaOwnersResponse>('/reports/postventa/owners', { token });
  return result.data;
}

/** The four counts per (año, mes) of created_at_zammad, for the Postventa status-by-month chart. */
export async function fetchPostventaByMonth(token: string | null, params: PostventaFiltersParams): Promise<PostventaMonthRow[]> {
  const query = postventaQueryParams(params);
  const result = await apiFetch<PostventaByMonthResponse>(`/reports/postventa/by-month?${query.toString()}`, { token });
  return result.data;
}

/** The four status counts per agent (plus "Sin asignar"), for the Postventa by-agent chart. */
export async function fetchPostventaByOwner(token: string | null, params: PostventaFiltersParams): Promise<PostventaOwnerRow[]> {
  const query = postventaQueryParams(params);
  const result = await apiFetch<PostventaByOwnerResponse>(`/reports/postventa/by-owner?${query.toString()}`, { token });
  return result.data;
}

/** Ticket counts per normalized asunto across the filtered range, for the Postventa by-asunto chart. */
export async function fetchPostventaByAsunto(token: string | null, params: PostventaFiltersParams): Promise<PostventaAsuntoRow[]> {
  const query = postventaQueryParams(params);
  const result = await apiFetch<PostventaByAsuntoResponse>(`/reports/postventa/by-asunto?${query.toString()}`, { token });
  return result.data;
}

/** Resuelto-state ticket counts per (año, mes) of their own "fecha resuelto" (close_at_zammad), for
 * the Postventa resolution-volume chart. */
export async function fetchPostventaResueltosByMonth(token: string | null, params: PostventaFiltersParams): Promise<PostventaResueltoMonthRow[]> {
  const query = postventaQueryParams(params);
  const result = await apiFetch<PostventaResueltosByMonthResponse>(`/reports/postventa/resueltos-by-month?${query.toString()}`, { token });
  return result.data;
}

export interface PostventaTicketsParams extends PostventaFiltersParams {
  page: number;
  pageSize: number;
}

export interface PostventaTicketsResult {
  data: PostventaTicketRow[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

/** The Postventa detail table - see api/src-ts/reporting/postventaRepository.ts. */
export async function fetchPostventaTickets(token: string | null, params: PostventaTicketsParams): Promise<PostventaTicketsResult> {
  const query = postventaQueryParams(params);
  query.set('page', String(params.page));
  query.set('pageSize', String(params.pageSize));
  const result = await apiFetch<PostventaTicketsResponse>(`/reports/postventa/tickets?${query.toString()}`, { token });
  return { data: result.data, page: result.page, pageSize: result.pageSize, total: result.total, totalPages: result.totalPages };
}

/** CSV of every matching Postventa ticket in the filtered range (unpaginated), same convention as
 * fetchTareasVencidasExportCsv. */
export async function fetchPostventaExportCsv(token: string | null, params: PostventaFiltersParams): Promise<Blob> {
  const query = postventaQueryParams(params);
  return apiFetchBlob(`/reports/postventa/export?${query.toString()}`, { token });
}

/** Reporte de tickets de Logística - same filters as Postventa's, with marca instead of empresa. */
export interface LogisticaReportParams {
  dateFrom?: string;
  dateTo?: string;
  ownerId?: string;
  marca?: string;
}

function logisticaQueryParams(params: LogisticaReportParams): URLSearchParams {
  const query = new URLSearchParams();
  if (params.dateFrom) query.set('dateFrom', params.dateFrom);
  if (params.dateTo) query.set('dateTo', params.dateTo);
  if (params.ownerId) query.set('ownerId', params.ownerId);
  if (params.marca) query.set('marca', params.marca);
  return query;
}

export async function fetchLogisticaReport(token: string | null, params: LogisticaReportParams): Promise<LogisticaReportResponse> {
  return apiFetch<LogisticaReportResponse>(`/reports/logistica/reporte?${logisticaQueryParams(params).toString()}`, { token });
}

export async function fetchLogisticaReportOptions(token: string | null): Promise<LogisticaReportOptionsResponse> {
  return apiFetch<LogisticaReportOptionsResponse>('/reports/logistica/reporte/opciones', { token });
}

export async function fetchLogisticaTickets(
  token: string | null,
  params: LogisticaReportParams & { page: number; pageSize: number },
): Promise<PostventaTicketsResponse> {
  const query = logisticaQueryParams(params);
  query.set('page', String(params.page));
  query.set('pageSize', String(params.pageSize));
  return apiFetch<PostventaTicketsResponse>(`/reports/logistica/reporte/tickets?${query.toString()}`, { token });
}

export async function fetchLogisticaExportCsv(token: string | null, params: LogisticaReportParams): Promise<Blob> {
  return apiFetchBlob(`/reports/logistica/reporte/export?${logisticaQueryParams(params).toString()}`, { token });
}

/** Same date range as the Postventa tickets filter (on the reembolso's incidencia date) - the
 * Postventa page drives both sections from one filter bar. */
export interface ReembolsoFiltersParams {
  dateFrom?: string;
  dateTo?: string;
  empresaId?: string;
}

function reembolsoQueryParams(params: ReembolsoFiltersParams): URLSearchParams {
  const query = new URLSearchParams();
  if (params.dateFrom) query.set('dateFrom', params.dateFrom);
  if (params.dateTo) query.set('dateTo', params.dateTo);
  if (params.empresaId) query.set('empresaId', params.empresaId);
  return query;
}

/** Every empresa with at least one Reembolso on file, for the Reembolsos filter dropdown - see
 * api/src-ts/reporting/reembolsosRepository.ts. */
export async function fetchReembolsoEmpresas(token: string | null): Promise<ReembolsoEmpresaOption[]> {
  const result = await apiFetch<ReembolsoEmpresasResponse>('/reports/postventa/reembolsos/empresas', { token });
  return result.data;
}

/** Monto per (mes, bucket) for the Reembolsos by-month chart. */
export async function fetchReembolsosByMonth(token: string | null, params: ReembolsoFiltersParams): Promise<ReembolsoMonthRow[]> {
  const query = reembolsoQueryParams(params);
  const result = await apiFetch<ReembolsoByMonthResponse>(`/reports/postventa/reembolsos/by-month?${query.toString()}`, { token });
  return result.data;
}

/** Monto per causa de reembolso for the Reembolsos by-causa chart. */
export async function fetchReembolsosByCausa(token: string | null, params: ReembolsoFiltersParams): Promise<ReembolsoCausaRow[]> {
  const query = reembolsoQueryParams(params);
  const result = await apiFetch<ReembolsoByCausaResponse>(`/reports/postventa/reembolsos/by-causa?${query.toString()}`, { token });
  return result.data;
}

/** Count + monto of closed reembolsos per (año, mes) of their own fecha cierre, for the Reembolsos
 * Cerrados por Mes chart. */
export async function fetchReembolsosCerradosByMonth(token: string | null, params: ReembolsoFiltersParams): Promise<ReembolsoCierreMonthRow[]> {
  const query = reembolsoQueryParams(params);
  const result = await apiFetch<ReembolsoCerradosByMonthResponse>(`/reports/postventa/reembolsos/cerrados-by-month?${query.toString()}`, { token });
  return result.data;
}

export interface ReembolsosParams extends ReembolsoFiltersParams {
  page: number;
  pageSize: number;
}

export interface ReembolsosResult {
  data: ReembolsoRow[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

/** The Reembolsos detail table - see api/src-ts/reporting/reembolsosRepository.ts. */
export async function fetchReembolsos(token: string | null, params: ReembolsosParams): Promise<ReembolsosResult> {
  const query = reembolsoQueryParams(params);
  query.set('page', String(params.page));
  query.set('pageSize', String(params.pageSize));
  const result = await apiFetch<ReembolsosResponse>(`/reports/postventa/reembolsos?${query.toString()}`, { token });
  return { data: result.data, page: result.page, pageSize: result.pageSize, total: result.total, totalPages: result.totalPages };
}

/** CSV of every matching Reembolso in the filtered date range (unpaginated), same convention as
 * fetchPostventaExportCsv. */
export async function fetchReembolsosExportCsv(token: string | null, params: ReembolsoFiltersParams): Promise<Blob> {
  const query = reembolsoQueryParams(params);
  return apiFetchBlob(`/reports/postventa/reembolsos/export?${query.toString()}`, { token });
}

export interface ZammadTicketsFiltersParams {
  dateFrom?: string;
  dateTo?: string;
}

/** Zammad Tickets by-month chart (all groups) - creados/primeraAtencion/cerrados counts per
 * (año, mes). See api/src-ts/reporting/zammadTicketsAnalyticsRepository.ts. */
export async function fetchZammadTicketsByMonth(token: string | null, params: ZammadTicketsFiltersParams): Promise<ZammadTicketsMonthRow[]> {
  const query = new URLSearchParams();
  if (params.dateFrom) query.set('dateFrom', params.dateFrom);
  if (params.dateTo) query.set('dateTo', params.dateTo);
  const result = await apiFetch<ZammadTicketsByMonthResponse>(`/reports/zammad-tickets/by-month?${query.toString()}`, { token });
  return result.data;
}

export async function fetchEntityRows(
  token: string | null,
  entityKey: ReportEntityKey,
  params: EntityRowsParams
): Promise<PaginatedRows> {
  const query = new URLSearchParams({
    page: String(params.page),
    pageSize: String(params.pageSize),
  });
  if (params.search) query.set('search', params.search);
  if (params.sortBy) query.set('sortBy', params.sortBy);
  if (params.sortDir) query.set('sortDir', params.sortDir);
  if (params.subsidiary.length > 0) query.set('subsidiary', params.subsidiary.join(','));
  if (params.estatus) query.set('estatus', params.estatus);
  if (params.vendorId) query.set('vendorId', params.vendorId);
  if (params.dateFrom) query.set('dateFrom', params.dateFrom);
  if (params.dateTo) query.set('dateTo', params.dateTo);
  if (params.saldoInicial) query.set('saldoInicial', params.saldoInicial);
  if (params.factura) query.set('factura', '1');

  return apiFetch<PaginatedRows>(`/reports/${entityKey}?${query.toString()}`, { token });
}

export type EntityExportParams = Omit<EntityRowsParams, 'page' | 'pageSize'>;

/** CSV of every row matching the current search/subsidiary/sort filters (unpaginated - the whole filtered set). */
export async function fetchEntityExportCsv(
  token: string | null,
  entityKey: ReportEntityKey,
  params: EntityExportParams
): Promise<Blob> {
  const query = new URLSearchParams();
  if (params.search) query.set('search', params.search);
  if (params.sortBy) query.set('sortBy', params.sortBy);
  if (params.sortDir) query.set('sortDir', params.sortDir);
  if (params.subsidiary.length > 0) query.set('subsidiary', params.subsidiary.join(','));
  if (params.estatus) query.set('estatus', params.estatus);
  if (params.vendorId) query.set('vendorId', params.vendorId);
  if (params.dateFrom) query.set('dateFrom', params.dateFrom);
  if (params.dateTo) query.set('dateTo', params.dateTo);
  if (params.saldoInicial) query.set('saldoInicial', params.saldoInicial);
  if (params.factura) query.set('factura', '1');

  return apiFetchBlob(`/reports/${entityKey}/export?${query.toString()}`, { token });
}

/** Distinct subsidiary ids for this entity's filter dropdown - empty for entities with no subsidiary column synced. */
/** `scope: 'commissions'` (contracts only) adds the subsidiarias of Otros Contratos and FCells sales. */
export async function fetchSubsidiaryOptions(token: string | null, entityKey: ReportEntityKey, scope?: 'commissions'): Promise<string[]> {
  const result = await apiFetch<ApiSuccess<string[]>>(`/reports/${entityKey}/subsidiaries${scope ? `?scope=${scope}` : ''}`, { token });
  return result.data;
}

/** Aggregated count+sum breakdown for the partidas graphs page, grouped by dimension AND currency
 * (this account mixes MXN/USD/EUR/COP/ARS/PEN/BRL). Only 'partidas' supports this today. */
export async function fetchPartidaAnalytics(
  token: string | null,
  dimension: PartidaDimension
): Promise<PartidaBreakdownRow[]> {
  const result = await apiFetch<PartidaAnalyticsResponse>(`/reports/partidas/analytics?dimension=${dimension}`, {
    token,
  });
  return result.data;
}

/** Admin-only: total/active/inactive headcount from PeopleForce (peopleforce_employees). 403s for a non-admin caller. */
export async function fetchHrSummary(token: string | null): Promise<HrSummary> {
  const result = await apiFetch<HrSummaryResponse>('/reports/hr/summary', { token });
  return result.data;
}

/** Admin-only: headcount grouped by one HR dimension - see HrDimension for the supported set. */
export async function fetchHrAnalytics(token: string | null, dimension: HrDimension, activeOnly: boolean): Promise<HrBreakdownRow[]> {
  const result = await apiFetch<HrAnalyticsResponse>(`/reports/hr/analytics?dimension=${dimension}&activeOnly=${activeOnly}`, {
    token,
  });
  return result.data;
}

/** Admin-only: vacations and other leave from PeopleForce for one year and country ('LATAM' = all). */
export async function fetchHrLeave(token: string | null, year: number, country = 'LATAM'): Promise<HrLeaveReport> {
  const result = await apiFetch<HrLeaveResponse>(`/reports/hr/leave?year=${year}&country=${encodeURIComponent(country)}`, { token });
  return result.data;
}

/** Admin-only: active headcount and people on leave per day over the last `days` days, for one country ('LATAM' = all). */
export async function fetchHrDaily(token: string | null, days: number, country = 'LATAM'): Promise<HrDailyRow[]> {
  const result = await apiFetch<HrDailyResponse>(`/reports/hr/daily?days=${days}&country=${encodeURIComponent(country)}`, { token });
  return result.data;
}

/** Creates a Zammad ticket for one Logística request - `formData` carries marca, tipoSolicitud,
 * campos (JSON-stringified dynamic subform values), comentarios and attachment[] files. No
 * Content-Type header is set here on purpose - the browser fills in the multipart boundary itself
 * when the body is a FormData instance. */
export async function submitLogisticaTicket(token: string | null, formData: FormData): Promise<{ ticket: string; message: string }> {
  const result = await apiFetch<LogisticaTicketResponse>('/reports/logistica/ticket', {
    token,
    method: 'POST',
    body: formData,
  });
  return { ticket: result.ticket, message: result.message };
}

/** Mexican contracts matching every word of q (folio, contract name, titular or padre) - for the
 * Logística Recolección contract picker. */
export async function searchLogisticaContracts(token: string | null, q: string): Promise<LogisticaContractOption[]> {
  const result = await apiFetch<ApiSuccess<LogisticaContractOption[]>>(`/reports/logistica/contratos?q=${encodeURIComponent(q)}`, { token });
  return result.data;
}

/** Admin-only: every registered user (auto-provisioned on first login) and their current access. 403s for a non-admin caller. */
export async function fetchAdminUsers(token: string | null): Promise<AdminUserSummary[]> {
  const result = await apiFetch<ApiSuccess<AdminUserSummary[]>>('/reports/admin/users', { token });
  return result.data;
}

/** Admin-only: PeopleForce employees who manage someone (for the user card's boss picker). */
export async function fetchPeopleforceManagers(token: string | null): Promise<PeopleforceManager[]> {
  const result = await apiFetch<ApiSuccess<PeopleforceManager[]>>('/reports/admin/peopleforce-managers', { token });
  return result.data;
}

/** Admin-only: overwrites one user's isAdmin/allowedEntities/allowedSubsidiaries/peopleforceId. */
export async function updateAdminUserPermissions(token: string | null, oid: string, update: UserPermissionUpdate): Promise<void> {
  await apiFetch(`/reports/admin/users/${encodeURIComponent(oid)}`, {
    token,
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(update),
  });
}

/** Admin-only: app_pricing years + discount. */
export async function fetchPricing(token: string | null): Promise<PricingRow[]> {
  const result = await apiFetch<ApiSuccess<PricingRow[]>>('/reports/admin/pricing', { token });
  return result.data;
}

/** Admin-only: sets one app_pricing row's discount (percentage, 0-50) and notas (empty = cleared). */
export async function updatePricingDiscount(token: string | null, id: number, discount: number, notas: string): Promise<void> {
  await apiFetch(`/reports/admin/pricing/${id}`, {
    token,
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ discount, notas }),
  });
}

/** Rich single-contract view (resolved names, its services, its annuities/partidas). */
export async function fetchContractDossier(token: string | null, id: string): Promise<ContractDossier> {
  const result = await apiFetch<ApiSuccess<ContractDossier>>(`/reports/contracts/${encodeURIComponent(id)}/dossier`, { token });
  return result.data;
}

/** Every employee (id + name), for the "Vendedor" edit field's picker. */
export async function fetchVendedorOptions(token: string | null): Promise<VendedorOption[]> {
  const result = await apiFetch<ApiSuccess<VendedorOption[]>>('/reports/contracts/vendedores', { token });
  return result.data;
}

/** Edits custrecord_cryo_contratosistemaanterior and/or custrecord_cryo_vendedor - writes to
 * NetSuite first, then mirrors into the local DB (see contractEditController.ts). */
export async function updateContract(token: string | null, id: string, input: UpdateContractInput): Promise<void> {
  await apiFetch(`/reports/contracts/${encodeURIComponent(id)}`, {
    token,
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}

export interface CommissionsResult {
  groups: VendedorCommissionGroup[];
  /** True when the caller is a "self-vendedor" (see EntitiesResult.canAccessCommissions) - the
   * response is scoped to their own sales only, never every vendedor's. */
  isSelfVendedor: boolean;
  /** False only for a full-access caller without 'commissions_amounts' - every dollar figure in
   * `groups` is then null. Always true for a self-vendedor. */
  canSeeAmounts: boolean;
}

/** CSV of the same commissions grid fetchCommissions returns, flattened to one row per
 * contract/otros-contrato (see api/src-ts/reporting/commissionsExport.ts) - same auth/scoping, so
 * a self-vendedor's export contains only their own rows too. */
export async function fetchCommissionsExportCsv(
  token: string | null,
  month: number,
  year: number,
  subsidiary?: string[],
  currency?: string,
  vendedor?: string
): Promise<Blob> {
  const query = new URLSearchParams({ month: String(month), year: String(year) });
  if (subsidiary && subsidiary.length > 0) query.set('subsidiary', subsidiary.join(','));
  if (currency) query.set('currency', currency);
  if (vendedor) query.set('vendedor', vendedor);
  return apiFetchBlob(`/reports/contracts/commissions/export?${query.toString()}`, { token });
}

/** "Estado de cuenta de Comisiones" PDF for the same commissions grid, one page per vendedor (see
 * api/src-ts/reporting/commissionsPdf.ts) - same auth/scoping, so a self-vendedor's PDF has
 * exactly their own single page. */
export async function fetchCommissionsPdf(
  token: string | null,
  month: number,
  year: number,
  subsidiary?: string[],
  currency?: string,
  vendedor?: string
): Promise<Blob> {
  const query = new URLSearchParams({ month: String(month), year: String(year) });
  if (subsidiary && subsidiary.length > 0) query.set('subsidiary', subsidiary.join(','));
  if (currency) query.set('currency', currency);
  if (vendedor) query.set('vendedor', vendedor);
  return apiFetchBlob(`/reports/contracts/commissions/pdf?${query.toString()}`, { token });
}

/** Customer-facing "Estado de Cuenta" PDF for a single contract - see
 * api/src-ts/reporting/estadoCuentaPdf.ts. */
export async function fetchEstadoCuentaPdf(token: string | null, contractId: string): Promise<Blob> {
  return apiFetchBlob(`/reports/contracts/${encodeURIComponent(contractId)}/estado-cuenta`, { token });
}

/** New-contract salesperson commissions grid for one calendar month, optionally narrowed to one or
 * more subsidiaries, a currency, and/or (full-access callers only - ignored for a self-vendedor,
 * who's already scoped to just themselves) one vendedor. */
export async function fetchCommissions(
  token: string | null,
  month: number,
  year: number,
  subsidiary?: string[],
  currency?: string,
  vendedor?: string
): Promise<CommissionsResult> {
  const query = new URLSearchParams({ month: String(month), year: String(year) });
  if (subsidiary && subsidiary.length > 0) query.set('subsidiary', subsidiary.join(','));
  if (currency) query.set('currency', currency);
  if (vendedor) query.set('vendedor', vendedor);
  const result = await apiFetch<CommissionsResponse>(`/reports/contracts/commissions?${query.toString()}`, { token });
  return { groups: result.data, isSelfVendedor: result.isSelfVendedor, canSeeAmounts: result.canSeeAmounts };
}

/** Collection-call notes from the pre-NetSuite CryoCell system (NotasCobranza), keyed off the
 * contract's legacy folio. `folio: null` in the result means this contract was created directly
 * in NetSuite and has no legacy history. */
export async function fetchContractNotas(token: string | null, id: string): Promise<{ notas: NotaCobranza[]; folio: string | null }> {
  const result = await apiFetch<ContractNotasResponse>(`/reports/contracts/${encodeURIComponent(id)}/notas`, { token });
  return { notas: result.data, folio: result.folio };
}

/** NetSuite-native notes (the note.nl UI page) for a contract, via the "Get notes" RESTlet. */
export async function fetchContractNetSuiteNotes(token: string | null, id: string): Promise<NetSuiteNote[]> {
  const result = await apiFetch<ContractNetSuiteNotesResponse>(`/reports/contracts/${encodeURIComponent(id)}/netsuite-notes`, { token });
  return result.data;
}

export interface PaymentsListParams {
  page: number;
  pageSize: number;
  search: string;
  /** The NetSuite subsidiary id(s) of the payment's linked contract - not payloadRequest's own copy. */
  subsidiary?: string[];
  /** Both "YYYY-MM-DD" - filters on the payment's created_at, inclusive of the entire dateTo day. */
  dateFrom?: string;
  dateTo?: string;
}

/** Payments grid rows - a dedicated fetcher (not fetchEntityRows) since this list has no sort, just
 * page/pageSize/search/subsidiary/date-range. */
export async function fetchPaymentsList(token: string | null, params: PaymentsListParams): Promise<PaginatedRows<PaymentRow>> {
  const query = new URLSearchParams({
    page: String(params.page),
    pageSize: String(params.pageSize),
  });
  if (params.search) query.set('search', params.search);
  if (params.subsidiary && params.subsidiary.length > 0) query.set('subsidiary', params.subsidiary.join(','));
  if (params.dateFrom) query.set('dateFrom', params.dateFrom);
  if (params.dateTo) query.set('dateTo', params.dateTo);

  return apiFetch<PaginatedRows<PaymentRow>>(`/reports/payments?${query.toString()}`, { token });
}

/** Payments CSV - same search/subsidiary/date-range filters as fetchPaymentsList, every page. */
export async function fetchPaymentsExportCsv(
  token: string | null,
  params: Pick<PaymentsListParams, 'search' | 'subsidiary' | 'dateFrom' | 'dateTo'>,
): Promise<Blob> {
  const query = new URLSearchParams();
  if (params.search) query.set('search', params.search);
  if (params.subsidiary && params.subsidiary.length > 0) query.set('subsidiary', params.subsidiary.join(','));
  if (params.dateFrom) query.set('dateFrom', params.dateFrom);
  if (params.dateTo) query.set('dateTo', params.dateTo);

  return apiFetchBlob(`/reports/payments/export?${query.toString()}`, { token });
}

/** Proxies the "cobro domiciliado" action to the live payment.cryoholdco.com API through our own
 * backend - this app never talks to MercadoPago/that API directly. */
export async function chargeDomiciled(token: string | null, body: ChargeDomiciledRequest): Promise<ChargeDomiciledResponse> {
  return apiFetch<ChargeDomiciledResponse>('/reports/payments/charge-domiciled', {
    token,
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

/** Every employee with their currently assigned commission nivel (A/B/C/...), for the "assign
 * niveles" admin screen. */
export async function fetchEmployeeLevels(token: string | null): Promise<EmployeeLevel[]> {
  const result = await apiFetch<ApiSuccess<EmployeeLevel[]>>('/reports/commission-levels/employees', { token });
  return result.data;
}

export interface EmployeeLevelsInput {
  nivel_contratos: string | null;
  nivel_otros_contratos: string | null;
  nivel_fcells: string | null;
}

/** Assigns (or clears, with null) every one of an employee's niveles at once - Contratos, Otros
 * Contratos and FCells sales don't sum together for tier resolution, so each has its own nivel. */
export async function updateEmployeeLevel(token: string | null, employeeId: string, input: EmployeeLevelsInput): Promise<void> {
  await apiFetch('/reports/commission-levels/employees/' + encodeURIComponent(employeeId), {
    token,
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}

/** Every nivel's commission-rate tiers, for the "configure niveles" admin screen. */
export async function fetchCommissionTiers(token: string | null): Promise<CommissionLevelTier[]> {
  const result = await apiFetch<ApiSuccess<CommissionLevelTier[]>>('/reports/commission-levels/tiers', { token });
  return result.data;
}

export interface UpsertCommissionTierInput {
  /** Omit to create a new tier; provide to edit an existing one. */
  id?: number;
  nivel: string;
  min_amount: number;
  percentage: number;
}

export async function upsertCommissionTier(token: string | null, input: UpsertCommissionTierInput): Promise<void> {
  await apiFetch('/reports/commission-levels/tiers', {
    token,
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}

/** Marks the tier as its nivel's meta (the nivel's other tiers are unmarked), or unmarks it. */
export async function setCommissionTierMeta(token: string | null, id: number, esMeta: boolean): Promise<void> {
  await apiFetch(`/reports/commission-levels/tiers/${id}/meta`, {
    token,
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ es_meta: esMeta }),
  });
}

export async function deleteCommissionTier(token: string | null, id: number): Promise<void> {
  await apiFetch(`/reports/commission-levels/tiers/${id}`, { token, method: 'DELETE' });
}

export async function fetchEntityRecord(
  token: string | null,
  entityKey: ReportEntityKey,
  id: string
): Promise<ReportRecord> {
  const result = await apiFetch<ApiSuccess<ReportRecord>>(
    `/reports/${entityKey}/${encodeURIComponent(id)}`,
    { token }
  );
  return result.data;
}

export interface ProspectosParams {
  dateFrom: string;
  dateTo: string;
  page: number;
  pageSize: number;
}

export interface ProspectosResult {
  data: ProspectoRow[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  /** How many of total come from the new CRM. */
  totalNuevo: number;
}

/** "Prospectos" CRM lead-funnel report - see api/src-ts/reporting/prospectosRepository.ts. */
export async function fetchProspectos(token: string | null, params: ProspectosParams): Promise<ProspectosResult> {
  const query = new URLSearchParams({
    dateFrom: params.dateFrom,
    dateTo: params.dateTo,
    page: String(params.page),
    pageSize: String(params.pageSize),
  });
  const result = await apiFetch<ProspectosResponse>(`/reports/prospectos?${query.toString()}`, { token });
  return { data: result.data, page: result.page, pageSize: result.pageSize, total: result.total, totalPages: result.totalPages, totalNuevo: result.totalNuevo ?? 0 };
}

/** CSV of every prospecto captured in the date range (unpaginated - the whole filtered set), same convention as fetchEntityExportCsv. */
export async function fetchProspectosExportCsv(token: string | null, dateFrom: string, dateTo: string): Promise<Blob> {
  const query = new URLSearchParams({ dateFrom, dateTo });
  return apiFetchBlob(`/reports/prospectos/export?${query.toString()}`, { token });
}

/** "Reporte de Marketing" - sales-by-month (online/offline split) + prospecto qualification
 * funnel, built on the same Prospecto data as fetchProspectos - see
 * api/src-ts/reporting/marketingRepository.ts. */
export async function fetchMarketingReport(
  token: string | null,
  pais: MarketingPais,
  dateFrom: string,
  dateTo: string,
  /** Argentina only - one brand id, or '' for all. */
  marca = '',
): Promise<MarketingReportResponse> {
  const query = new URLSearchParams({ dateFrom, dateTo, pais });
  if (marca) query.set('marca', marca);
  return apiFetch<MarketingReportResponse>(`/reports/marketing?${query.toString()}`, { token });
}

export interface MarketingLeadsFilters {
  pais: MarketingPais;
  dateFrom: string;
  dateTo: string;
  /** Argentina only - one brand id, or '' for all. */
  marca: string;
  /** '' = every category / channel. */
  categoria: string;
  canal: string;
}

function marketingLeadsQuery(filters: MarketingLeadsFilters): URLSearchParams {
  const { pais, dateFrom, dateTo, marca, categoria, canal } = filters;
  const query = new URLSearchParams({ pais, dateFrom, dateTo });
  if (marca) query.set('marca', marca);
  if (categoria) query.set('categoria', categoria);
  if (canal) query.set('canal', canal);
  return query;
}

/** One page of the lead classification grid - each lead with its category and why. */
export async function fetchMarketingLeads(token: string | null, filters: MarketingLeadsFilters, page: number, pageSize: number): Promise<MarketingLeadsResponse> {
  const query = marketingLeadsQuery(filters);
  query.set('page', String(page));
  query.set('pageSize', String(pageSize));
  return apiFetch<MarketingLeadsResponse>(`/reports/marketing/leads?${query.toString()}`, { token });
}

/** CSV of the whole filtered lead classification grid, same convention as fetchProspectosExportCsv. */
export async function fetchMarketingLeadsExportCsv(token: string | null, filters: MarketingLeadsFilters): Promise<Blob> {
  return apiFetchBlob(`/reports/marketing/leads/export?${marketingLeadsQuery(filters).toString()}`, { token });
}

/** The Marketing group's Zammad tickets for the date range (by creation date). */
export async function fetchMarketingTickets(token: string | null, dateFrom: string, dateTo: string): Promise<MarketingTicketsResponse> {
  const query = new URLSearchParams({ dateFrom, dateTo });
  return apiFetch<MarketingTicketsResponse>(`/reports/marketing/tickets?${query.toString()}`, { token });
}

/** All 12 months of a year's hand-captured inversión digital / funnel metas (uncaptured = all null). */
export async function fetchMarketingInputs(token: string | null, pais: MarketingPais, year: number): Promise<MarketingInputsResponse> {
  const query = new URLSearchParams({ year: String(year), pais });
  return apiFetch<MarketingInputsResponse>(`/reports/marketing/inputs?${query.toString()}`, { token });
}

/** Replaces one month's inversión digital / funnel metas. */
export async function saveMarketingInputs(token: string | null, pais: MarketingPais, input: MarketingMonthlyInputs): Promise<void> {
  await apiFetch('/reports/marketing/inputs', {
    token,
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...input, pais }),
  });
}

/** "Comercial" - tareas-per-prospecto distribution, global and per vendedor - see
 * api/src-ts/reporting/comercialRepository.ts. */
export async function fetchComercialReport(token: string | null, dateFrom: string, dateTo: string): Promise<ComercialReportResponse> {
  const query = new URLSearchParams({ dateFrom, dateTo });
  return apiFetch<ComercialReportResponse>(`/reports/comercial?${query.toString()}`, { token });
}

/** Core and genetics sales in the date range, per zona and ejecutivo - see
 * api/src-ts/reporting/comercialVentasRepository.ts. */
export async function fetchComercialVentas(token: string | null, dateFrom: string, dateTo: string): Promise<ComercialVentasResponse> {
  const query = new URLSearchParams({ dateFrom, dateTo });
  return apiFetch<ComercialVentasResponse>(`/reports/comercial/ventas?${query.toString()}`, { token });
}

export interface TareasVencidasParams {
  dateFrom: string;
  dateTo: string;
  /** Underlying raw Vendedor ids a merged dropdown entry maps to - see
   * web/src/utils/comercial.ts's normalizeVendedorName. Empty/omitted means every vendedor. */
  vendedorIds: number[];
  page: number;
  pageSize: number;
  /** The Comercial page's Activos/Todos switch, applied here too - filters to Tarea.Activo = true. */
  activoOnly: boolean;
}

export interface TareasVencidasResult {
  data: TareaVencidaRow[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

function tareasVencidasQueryParams(
  params: Pick<TareasVencidasParams, 'dateFrom' | 'dateTo' | 'vendedorIds' | 'activoOnly'>,
): URLSearchParams {
  const query = new URLSearchParams({ dateFrom: params.dateFrom, dateTo: params.dateTo });
  if (params.vendedorIds.length > 0) query.set('vendedorIds', params.vendedorIds.join(','));
  if (params.activoOnly) query.set('activo', '1');
  return query;
}

/** "Tareas Vencidas" - overdue, never-properly-closed Tarea rows - see
 * api/src-ts/reporting/tareasVencidasRepository.ts. */
export async function fetchTareasVencidas(token: string | null, params: TareasVencidasParams): Promise<TareasVencidasResult> {
  const query = tareasVencidasQueryParams(params);
  query.set('page', String(params.page));
  query.set('pageSize', String(params.pageSize));
  const result = await apiFetch<TareasVencidasResponse>(`/reports/comercial/tareas-vencidas?${query.toString()}`, { token });
  return { data: result.data, page: result.page, pageSize: result.pageSize, total: result.total, totalPages: result.totalPages };
}

/** Distinct (id_vendedor, vendedor) pairs for the Tareas Vencidas vendedor filter dropdown. */
export async function fetchTareaVencidaVendedores(token: string | null, dateFrom: string, dateTo: string): Promise<TareaVendedorOption[]> {
  const query = new URLSearchParams({ dateFrom, dateTo });
  const result = await apiFetch<TareaVencidaVendedoresResponse>(`/reports/comercial/tareas-vencidas/vendedores?${query.toString()}`, { token });
  return result.data;
}

/** CSV of every matching Tarea in the filtered range (unpaginated), same convention as fetchProspectosExportCsv. */
export async function fetchTareasVencidasExportCsv(
  token: string | null,
  params: Pick<TareasVencidasParams, 'dateFrom' | 'dateTo' | 'vendedorIds' | 'activoOnly'>,
): Promise<Blob> {
  const query = tareasVencidasQueryParams(params);
  return apiFetchBlob(`/reports/comercial/tareas-vencidas/export?${query.toString()}`, { token });
}

/** Counts grouped by (año, mes), globally and per vendedor, for the Tareas Vencidas global/por-
 * vendedor charts - always unfiltered by vendedor, see getTareasVencidasByMonthRoute. */
export async function fetchTareasVencidasByMonth(
  token: string | null,
  dateFrom: string,
  dateTo: string,
  activoOnly: boolean,
): Promise<Pick<TareasVencidasByMonthResponse, 'global' | 'porVendedor'>> {
  const query = new URLSearchParams({ dateFrom, dateTo });
  if (activoOnly) query.set('activo', '1');
  const result = await apiFetch<TareasVencidasByMonthResponse>(`/reports/comercial/tareas-vencidas/by-month?${query.toString()}`, { token });
  return { global: result.global, porVendedor: result.porVendedor };
}

export interface CuentasParams {
  page: number;
  pageSize: number;
  search: string;
  subsidiary: string[];
}

export interface CuentasResult {
  data: CuentaRow[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  unavailableColumns: Array<{ key: keyof CuentaRow; label: string }>;
}

function buildCuentasQuery(params: Pick<CuentasParams, 'search' | 'subsidiary'> & Partial<Pick<CuentasParams, 'page' | 'pageSize'>>): URLSearchParams {
  const query = new URLSearchParams();
  if (params.page) query.set('page', String(params.page));
  if (params.pageSize) query.set('pageSize', String(params.pageSize));
  if (params.search) query.set('search', params.search);
  if (params.subsidiary.length > 0) query.set('subsidiary', params.subsidiary.join(','));
  return query;
}

/** "Cuentas" per-contract account/collections detail sheet, reached from the Partidas report -
 * see api/src-ts/reporting/cuentasRepository.ts. */
export async function fetchCuentas(token: string | null, params: CuentasParams): Promise<CuentasResult> {
  const query = buildCuentasQuery(params);
  const result = await apiFetch<CuentasResponse>(`/reports/cuentas?${query.toString()}`, { token });
  return {
    data: result.data,
    page: result.page,
    pageSize: result.pageSize,
    total: result.total,
    totalPages: result.totalPages,
    unavailableColumns: result.unavailableColumns,
  };
}

/** CSV of every cuenta matching the current search/subsidiary filters (unpaginated - the whole filtered set). */
export async function fetchCuentasExportCsv(token: string | null, params: Pick<CuentasParams, 'search' | 'subsidiary'>): Promise<Blob> {
  const query = buildCuentasQuery(params);
  return apiFetchBlob(`/reports/cuentas/export?${query.toString()}`, { token });
}

function buildCobranzaCommissionsQuery(month: number, year: number, subsidiary?: string[]): URLSearchParams {
  const query = new URLSearchParams({ month: String(month), year: String(year) });
  if (subsidiary && subsidiary.length > 0) query.set('subsidiary', subsidiary.join(','));
  return query;
}

export interface CobranzaCommissionsResult {
  data: CobranzaCommissionContractGroup[];
  month: number;
  year: number;
}

/** Cobranza Commissions - which partidas got paid this month, grouped by contract/año - reached
 * from the Partidas report, see api/src-ts/reporting/cobranzaCommissionsRepository.ts. */
export async function fetchCobranzaCommissions(
  token: string | null,
  month: number,
  year: number,
  subsidiary?: string[]
): Promise<CobranzaCommissionsResult> {
  const query = buildCobranzaCommissionsQuery(month, year, subsidiary);
  const result = await apiFetch<CobranzaCommissionsResponse>(`/reports/cobranza-comisiones?${query.toString()}`, { token });
  return { data: result.data, month: result.month, year: result.year };
}

/** CSV of the same cobranza commissions data fetchCobranzaCommissions returns, one row per partida. */
export async function fetchCobranzaCommissionsExportCsv(
  token: string | null,
  month: number,
  year: number,
  subsidiary?: string[]
): Promise<Blob> {
  const query = buildCobranzaCommissionsQuery(month, year, subsidiary);
  return apiFetchBlob(`/reports/cobranza-comisiones/export?${query.toString()}`, { token });
}

export interface NotesReportResult {
  data: NotesReportRow[];
  truncated: boolean;
}

/** "Reporte de Notas" - every NetSuite-native Note attached to a Contrato whose own date falls
 * within [dateFrom, dateTo] ("YYYY-MM-DD"), across every contract - see
 * api/src-ts/reporting/notesReportRepository.ts. Not paginated on our side - the backend already
 * bounds how much it fetches per request (see `truncated`). */
export async function fetchNotesReport(token: string | null, dateFrom: string, dateTo: string): Promise<NotesReportResult> {
  const query = new URLSearchParams({ dateFrom, dateTo });
  const result = await apiFetch<NotesReportResponse>(`/reports/notas?${query.toString()}`, { token });
  return { data: result.data, truncated: result.truncated };
}

/** CSV of the same notes report (unpaginated - the whole filtered set), same convention as fetchProspectosExportCsv. */
export async function fetchNotesReportExportCsv(token: string | null, dateFrom: string, dateTo: string): Promise<Blob> {
  const query = new URLSearchParams({ dateFrom, dateTo });
  return apiFetchBlob(`/reports/notas/export?${query.toString()}`, { token });
}

/** "Renovaciones Colombia" - one row per renewed service on every Colombia renewal invoice dated
 * within [dateFrom, dateTo] ("YYYY-MM-DD"), queried live from NetSuite - see
 * api/src-ts/reporting/colombiaRenovacionesRepository.ts. */
export async function fetchColombiaRenovaciones(token: string | null, dateFrom: string, dateTo: string): Promise<ColombiaRenovacionRow[]> {
  const query = new URLSearchParams({ dateFrom, dateTo });
  const result = await apiFetch<ColombiaRenovacionesResponse>(`/reports/colombia-renovaciones?${query.toString()}`, { token });
  return result.data;
}

/** CSV of the same report, with the column headers Colombia's spreadsheet uses. */
export async function fetchColombiaRenovacionesExportCsv(token: string | null, dateFrom: string, dateTo: string): Promise<Blob> {
  const query = new URLSearchParams({ dateFrom, dateTo });
  return apiFetchBlob(`/reports/colombia-renovaciones/export?${query.toString()}`, { token });
}

/** Médicos Argentina - doctors' monthly fees for [from, to] (months, YYYY-MM). */
export async function fetchMedicosArgentina(token: string | null, from: string, to: string): Promise<MedicosArgentinaReport> {
  const query = new URLSearchParams({ from, to });
  const result = await apiFetch<ApiSuccess<MedicosArgentinaReport>>(`/reports/medicos-argentina?${query.toString()}`, { token });
  return result.data;
}

/** CSV of the same report - one row per contract, with the doctor's payment columns. */
export async function fetchMedicosArgentinaExportCsv(token: string | null, from: string, to: string): Promise<Blob> {
  const query = new URLSearchParams({ from, to });
  return apiFetchBlob(`/reports/medicos-argentina/export?${query.toString()}`, { token });
}

export interface ContratosReportParams {
  page: number;
  pageSize: number;
  search: string;
  subsidiary: string[];
  /** Fecha de alta range, YYYY-MM-DD - '' for an open end. */
  dateFrom: string;
  dateTo: string;
  /** 'si' | 'no' | '' (both). */
  saldoInicial: string;
  /** "Mostrar factura inicial" - fills the factura/Docs Completos columns. */
  factura: boolean;
}

export interface ContratosReportResult {
  data: ContratoReportRow[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  unavailableColumns: Array<{ key: keyof ContratoReportRow; label: string }>;
}

function buildContratosReportQuery(
  params: Omit<ContratosReportParams, 'page' | 'pageSize'> & Partial<Pick<ContratosReportParams, 'page' | 'pageSize'>>,
): URLSearchParams {
  const query = new URLSearchParams();
  if (params.page) query.set('page', String(params.page));
  if (params.pageSize) query.set('pageSize', String(params.pageSize));
  if (params.search) query.set('search', params.search);
  if (params.subsidiary.length > 0) query.set('subsidiary', params.subsidiary.join(','));
  if (params.dateFrom) query.set('dateFrom', params.dateFrom);
  if (params.dateTo) query.set('dateTo', params.dateTo);
  if (params.saldoInicial) query.set('saldoInicial', params.saldoInicial);
  if (params.factura) query.set('factura', '1');
  return query;
}

/** "Reporte Contratos" - wide per-contract export - see api/src-ts/reporting/contratosReportRepository.ts. */
export async function fetchContratosReport(token: string | null, params: ContratosReportParams): Promise<ContratosReportResult> {
  const query = buildContratosReportQuery(params);
  const result = await apiFetch<ContratosReportResponse>(`/reports/contratos-report?${query.toString()}`, { token });
  return {
    data: result.data,
    page: result.page,
    pageSize: result.pageSize,
    total: result.total,
    totalPages: result.totalPages,
    unavailableColumns: result.unavailableColumns,
  };
}

/** CSV of every contrato matching the current filters (unpaginated - the whole filtered set). */
export async function fetchContratosReportExportCsv(token: string | null, params: Omit<ContratosReportParams, 'page' | 'pageSize'>): Promise<Blob> {
  const query = buildContratosReportQuery(params);
  return apiFetchBlob(`/reports/contratos-report/export?${query.toString()}`, { token });
}

export interface CobranzaGoalsResult {
  goals: CobranzaGoalsForMonth;
  /** Whether the caller may capture goals (the 'cobranza_goals' grant). */
  canEdit: boolean;
  /** Full cobranza access - lists every Dueño/Cobrador, not just those in the caller's own report. */
  canViewAll: boolean;
}

/** The month's default collections goal plus every Dueño/Cobrador's effective goal. */
export async function fetchCobranzaGoals(token: string | null, month: number, year: number): Promise<CobranzaGoalsResult> {
  const query = new URLSearchParams({ month: String(month), year: String(year) });
  const result = await apiFetch<CobranzaGoalsResponse>(`/reports/cobranza-comisiones/metas?${query.toString()}`, { token });
  return { goals: result.data, canEdit: result.can_edit, canViewAll: result.can_view_all };
}

export interface CobranzaGoalDefaultInput {
  month: number;
  year: number;
  amount: number | null;
  /** True drops every individual override for the month - "apply this value to everyone". */
  clear_overrides: boolean;
}

export async function setCobranzaGoalDefault(token: string | null, input: CobranzaGoalDefaultInput): Promise<void> {
  await apiFetch('/reports/cobranza-comisiones/metas/default', {
    token,
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}

export interface CobranzaGoalOverrideInput {
  month: number;
  year: number;
  /** null removes the override, so the person inherits the month's default again. */
  amount: number | null;
}

export async function setCobranzaGoalOverride(token: string | null, employeeId: string, input: CobranzaGoalOverrideInput): Promise<void> {
  await apiFetch('/reports/cobranza-comisiones/metas/employees/' + encodeURIComponent(employeeId), {
    token,
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}

export interface CobranzaGoalExclusionInput {
  month: number;
  year: number;
  excluded: boolean;
}

/** Removes a person from (or restores them to) the cobranza goals list for that month only. */
export async function setCobranzaGoalExclusion(token: string | null, employeeId: string, input: CobranzaGoalExclusionInput): Promise<void> {
  await apiFetch('/reports/cobranza-comisiones/metas/employees/' + encodeURIComponent(employeeId) + '/exclusion', {
    token,
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}

/** Sets one agent's incentive esquema for that month only (null clears it). */
export async function setCobranzaAgentScheme(
  token: string | null,
  employeeId: string,
  input: { month: number; year: number; scheme: IncentiveScheme | null },
): Promise<void> {
  await apiFetch('/reports/cobranza-comisiones/metas/employees/' + encodeURIComponent(employeeId) + '/esquema', {
    token,
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}

export interface CobranzaIncentivesResult {
  config: CobranzaIncentiveConfig;
  copySource: CobranzaIncentiveConfig | null;
  /** Whether the caller may capture incentives (the 'cobranza_goals' grant). */
  canEdit: boolean;
}

/** The month's incentive tables (% recuperado tiers + proyecto thresholds). */
export async function fetchCobranzaIncentives(token: string | null, month: number, year: number): Promise<CobranzaIncentivesResult> {
  const query = new URLSearchParams({ month: String(month), year: String(year) });
  const result = await apiFetch<CobranzaIncentivesResponse>(`/reports/cobranza-comisiones/incentivos?${query.toString()}`, { token });
  return { config: result.data, copySource: result.copy_source, canEdit: result.can_edit };
}

/** Replaces the month's whole incentive configuration. */
export async function saveCobranzaIncentives(token: string | null, input: CobranzaIncentiveConfig): Promise<void> {
  await apiFetch('/reports/cobranza-comisiones/incentivos', {
    token,
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}

/** Plan de trabajo for one month. A vendedor always gets their own (vendedor is ignored); a gerente
 * passes the vendedor to look at, or nothing to just get the vendedor list. */
export async function fetchWorkPlan(token: string | null, month: number, year: number, vendedor?: string): Promise<WorkPlanResponse> {
  const query = new URLSearchParams({ month: String(month), year: String(year) });
  if (vendedor) query.set('vendedor', vendedor);
  return apiFetch<WorkPlanResponse>(`/reports/work-plans?${query.toString()}`, { token });
}

export interface WorkPlanTarget {
  month: number;
  year: number;
  /** Gerente only - ignored for a vendedor. */
  vendedor?: string;
}

export interface WorkPlanHeaderInput {
  puesto: string | null;
  objetivos: string[];
  titulo?: string | null;
}

function jsonRequest(token: string | null, method: string, body: unknown) {
  return { token, method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) };
}

/** Gerente only: the plan's puesto, "Objetivo del mes" title (omit to keep it) and free-text objetivos. */
export async function saveWorkPlanHeader(token: string | null, target: WorkPlanTarget, input: WorkPlanHeaderInput): Promise<void> {
  await apiFetch('/reports/work-plans/header', jsonRequest(token, 'PUT', { ...target, ...input }));
}

export async function createWorkPlanActivity(token: string | null, target: WorkPlanTarget, input: WorkPlanActivityInput): Promise<void> {
  await apiFetch('/reports/work-plans/activities', jsonRequest(token, 'POST', { ...target, ...input }));
}

export async function updateWorkPlanActivity(token: string | null, id: number, input: WorkPlanActivityInput): Promise<void> {
  await apiFetch(`/reports/work-plans/activities/${id}`, jsonRequest(token, 'PUT', input));
}

export async function deleteWorkPlanActivity(token: string | null, id: number): Promise<void> {
  await apiFetch(`/reports/work-plans/activities/${id}`, { token, method: 'DELETE' });
}

/** Copies another month's activities into the target month (same weekday of the same week). */
export async function cloneWorkPlan(token: string | null, target: WorkPlanTarget, from: { month: number; year: number }): Promise<{ copied: number }> {
  const result = await apiFetch<ApiSuccess<{ copied: number }>>(
    '/reports/work-plans/clone',
    jsonRequest(token, 'POST', { ...target, from_month: from.month, from_year: from.year }),
  );
  return result.data;
}

export async function fetchWorkPlanPdf(token: string | null, target: WorkPlanTarget): Promise<Blob> {
  const query = new URLSearchParams({ month: String(target.month), year: String(target.year) });
  if (target.vendedor) query.set('vendedor', target.vendedor);
  return apiFetchBlob(`/reports/work-plans/pdf?${query.toString()}`, { token });
}

function workPlanQuery(target: WorkPlanTarget): string {
  const query = new URLSearchParams({ month: String(target.month), year: String(target.year) });
  if (target.vendedor) query.set('vendedor', target.vendedor);
  return query.toString();
}

export async function fetchWorkPlanExport(token: string | null, target: WorkPlanTarget): Promise<Blob> {
  return apiFetchBlob(`/reports/work-plans/export?${workPlanQuery(target)}`, { token });
}

/** Gerente / Dirección: one row per vendedor of their team. */
export async function fetchWorkPlanTeam(token: string | null, month: number, year: number): Promise<WorkPlanTeamResponse> {
  return apiFetch<WorkPlanTeamResponse>(`/reports/work-plans/team?${workPlanQuery({ month, year })}`, { token });
}

export async function fetchWorkPlanTeamExport(token: string | null, month: number, year: number): Promise<Blob> {
  return apiFetchBlob(`/reports/work-plans/team/export?${workPlanQuery({ month, year })}`, { token });
}

/** Gerente only: monthly metas, applied from the target month on. */
export async function saveWorkPlanGoals(token: string | null, target: WorkPlanTarget, goal: { visitas: number; prospectos: number; unidades?: number | null }): Promise<void> {
  await apiFetch('/reports/work-plans/goals', jsonRequest(token, 'PUT', { ...target, ...goal }));
}

export async function setWorkPlanApproval(token: string | null, target: WorkPlanTarget, aprobado: boolean): Promise<void> {
  await apiFetch('/reports/work-plans/approval', jsonRequest(token, 'PUT', { ...target, aprobado }));
}

export async function setWorkPlanActivityState(token: string | null, id: number, estado: WorkPlanActivityState): Promise<void> {
  await apiFetch(`/reports/work-plans/activities/${id}/estado`, jsonRequest(token, 'PUT', { estado }));
}

export async function registerWorkPlanVisit(
  token: string | null,
  input: WorkPlanVisitInput,
): Promise<{ visitId: number; activityId: number; fueraPlan: boolean; fecha: string; hora: string }> {
  const result = await apiFetch<ApiSuccess<{ visitId: number; activityId: number; fueraPlan: boolean; fecha: string; hora: string }>>(
    '/reports/work-plans/visits',
    jsonRequest(token, 'POST', input),
  );
  return result.data;
}

export async function fetchWorkPlanVisitSignature(token: string | null, visitId: number): Promise<Blob> {
  return apiFetchBlob(`/reports/work-plans/visits/${visitId}/firma`, { token });
}

/** NetSuite médicos / hospitales matching q, scoped to the vendedor's subsidiarias. */
export async function searchWorkPlanCatalog(
  token: string | null,
  catalog: 'medicos' | 'hospitales',
  q: string,
  vendedor?: string,
): Promise<WorkPlanCatalogOption[]> {
  const query = new URLSearchParams({ q });
  if (vendedor) query.set('vendedor', vendedor);
  const result = await apiFetch<ApiSuccess<WorkPlanCatalogOption[]>>(`/reports/work-plans/catalog/${catalog}?${query.toString()}`, { token });
  return result.data;
}

/** Admin-only: anonymized per-employee facts + approved medical leave for the Headcount/HHRR dashboard. */
export async function fetchHrEmployees(token: string | null): Promise<HrEmployeesData> {
  const result = await apiFetch<HrEmployeesResponse>('/reports/hr/employees', { token });
  return result.data;
}

export interface VacacionesRow {
  id: number;
  name: string;
  area: string;
  manager: string | null;
  location: string | null;
  hired_on: string | null;
  policy: string | null;
  tomados: number;
  pendientes: number | null;
  total: number | null;
  /** Estimated (Mexico 18-month policy) - null when nothing expires / not applicable. */
  vencimiento: { dias: number; fecha: string } | null;
  permisos: Array<{ tipo: string; cantidad: number; unidad: string }>;
}

export interface VacacionesReport {
  year: number;
  today: string;
  scope: { mode: 'company' | 'team'; managerId: number | null; label: string };
  managers: Array<{ id: number; name: string }>;
  rows: VacacionesRow[];
}

/** HR report "Vacaciones" - same scoping as Asistencia (the caller's team, or the company / a chosen team for HR). */
export async function fetchVacaciones(token: string | null, year: number, managerId: number | null): Promise<VacacionesReport> {
  const q = `year=${year}${managerId ? `&managerId=${managerId}` : ''}`;
  const result = await apiFetch<{ success: true; data: VacacionesReport }>(`/reports/asistencia/vacaciones?${q}`, { token });
  return result.data;
}

/** Reporte Asistencia for [from, to] - the server scopes it to the caller's team (or the whole
 * company / a chosen manager's team for HR and admins). */
export async function fetchAsistencia(token: string | null, from: string, to: string, managerId: number | null): Promise<AsistenciaReport> {
  const q = `from=${from}&to=${to}${managerId ? `&managerId=${managerId}` : ''}`;
  const result = await apiFetch<AsistenciaResponse>(`/reports/asistencia?${q}`, { token });
  return result.data;
}

/** The signed-in user's own Logística tickets - status, guía, paquetería (Zammad sync, every 15 min). */
export async function fetchMyLogisticaTickets(token: string | null): Promise<MyLogisticaTicketsResponse> {
  return apiFetch<MyLogisticaTicketsResponse>('/reports/logistica/mis-tickets', { token });
}
