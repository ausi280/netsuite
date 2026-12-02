// Types matching the fixed backend reporting API contract (api/src-ts/reporting/*).
// Do not add fields speculatively - keep this in sync with the actual contract only.

export type ReportEntityKey =
  | 'contracts'
  | 'customers'
  | 'family-members'
  | 'employees'
  | 'hospitals'
  | 'partidas'
  | 'services'
  | 'serial-numbers'
  | 'medicos'
  | 'medicos-colombia'
  | 'fiscal-updates'
  | 'payments'
  | 'vendors'
  | 'vendor-transactions'
  | 'otros-contratos'
  | 'fcells-contratos'
  | 'zammad-tickets';

/**
 * Every key grantable via the per-user allowedEntities permission list: every ReportEntityKey
 * (each with a generic list/detail/CSV table view) plus 'hr' and 'prospectos', which are gated the
 * same way but have no generic table of their own (see HrDimension / ProspectoRow below).
 * 'commissions' is different again: not a standalone grant, but an ADDITIONAL gate on top of
 * 'contracts' - 'contracts' alone no longer shows every vendedor's commissions, only once
 * 'commissions' is granted too (see EntitiesResponse.canAccessCommissions below).
 * 'commissions_amounts' is a THIRD, further gate on top of both - without it, a full-access caller
 * still sees every vendedor/contract and its Docs Completos status, but every dollar figure comes
 * back null (see CommissionsResponse.canSeeAmounts) - for someone reviewing/approving paperwork
 * completeness who shouldn't see commission amounts. Never affects a self-vendedor viewing their
 * own commissions.
 * 'tareas_vencidas' is its own standalone grant (same shape as 'hr'/'prospectos', NOT an
 * additional gate on top of 'prospectos') for the Tareas Vencidas sub-report embedded in the
 * Comercial page - see api/src-ts/reporting/tareasVencidasController.ts.
 * 'cobranza_commissions' is likewise its own standalone grant (NOT an additional gate on top of
 * 'partidas') for the Cobranza Commissions sub-report reached from the Partidas report - see
 * api/src-ts/reporting/cobranzaCommissionsController.ts.
 * 'cobranza_goals' is a further gate on top of 'cobranza_commissions' - lets the caller capture
 * (edit) the monthly Dueño/Cobrador goals; without it, goals are view-only.
 * 'marketing_inputs' is a further gate on top of 'prospectos' - lets the caller capture the
 * Reporte de Marketing's monthly inversión digital and funnel metas; without it they're view-only.
 * 'postventa' is likewise its own standalone grant for the bespoke Postventa status-tiles report
 * (new/en proceso/cerrado/resuelto counts over zammad_tickets, group "Postventa" only) - NOT an
 * additional gate on top of 'zammad-tickets', the separate generic Zammad Tickets table view
 * (every group) - see api/src-ts/reporting/postventaController.ts.
 */
export type PermissionKey =
  | ReportEntityKey
  | 'hr'
  | 'prospectos'
  | 'commissions'
  | 'commissions_amounts'
  | 'tareas_vencidas'
  | 'cobranza_commissions'
  | 'cobranza_goals'
  | 'marketing_inputs'
  | 'postventa'
  | 'logistica_reporte'
  | 'administracion'
  | 'medicos_argentina'
  | 'comisiones_areas'
  | 'asistencia'
  | 'crm_all';

export interface EntitySummary {
  key: ReportEntityKey;
  label: string;
  rowCount: number;
  lastSyncedAt: string | null;
  lastRunStatus: string | null;
}

export type SortDir = 'asc' | 'desc';

export interface ReportRow {
  [column: string]: unknown;
}

export interface PaginatedRows<T = ReportRow> {
  success: true;
  data: T[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  /** Only meaningful for 'payments' - whether this caller may actually charge (the "Cobrar"
   * button), as opposed to merely viewing the list (which a self cobrador/dueño may do without the
   * explicit 'payments' grant). Always true for every other entity. */
  canCharge?: boolean;
}

export interface ReportRecord {
  [column: string]: unknown;
  raw_data: Record<string, unknown>;
}

export interface ApiSuccess<T> {
  success: true;
  data: T;
}

export type PartidaDimension = 'month' | 'status' | 'subsidiary' | 'servicetype';

export interface PartidaBreakdownRow {
  key: string;
  /** NetSuite currency internal id (e.g. "1" for MXN), or null if the partida has no currency set. */
  currency: string | null;
  count: number;
  sum: number;
}

export interface PartidaAnalyticsResponse {
  success: true;
  dimension: PartidaDimension;
  data: PartidaBreakdownRow[];
}

export interface EntitiesResponse {
  success: true;
  data: EntitySummary[];
  isAdmin: boolean;
  canAccessHr: boolean;
  /** True for isAdmin/'contracts'-granted callers, but ALSO for a "self-vendedor" - someone with
   * neither grant whose Entra email matches a netsuite_employees row that has sold at least one
   * contract/otros-contrato as vendedor. That second group only ever sees their own commissions
   * (enforced server-side), never the full contracts entity. */
  canAccessCommissions: boolean;
  /** Plan de trabajo: gerentes (full commissions access) and vendedores planning their own month. */
  canAccessWorkPlan: boolean;
  /** CRM leads - same people as the Plan de trabajo (vendedores, gerentes, Callcenter, Dirección). */
  canAccessCrm?: boolean;
  canAccessProspectos: boolean;
  canAccessCobranzaCommissions: boolean;
  /** Contratos reached only through cobranza access (Comisiones de cobranza): list, contract view
   * and estado de cuenta - no export, edit, notes or other Contratos reports. */
  contractsLimited?: boolean;
  canAccessPostventa: boolean;
  /** Reporte de tickets de Logística - the standalone 'logistica_reporte' grant (or admin). */
  canAccessLogisticaReporte?: boolean;
  /** Reporte Administración - the standalone 'administracion' grant (or admin). */
  canAccessAdministracion: boolean;
  /** Médicos Argentina - the standalone 'medicos_argentina' grant (or admin); shows bank data. */
  canAccessMedicosArgentina: boolean;
  /** Comisiones por área (Post Venta, Call Center) - the 'comisiones_areas' grant (or admin). */
  canAccessAreaCommissions?: boolean;
  /** Reporte Asistencia - HR/admin/'asistencia' grant (whole company), or any PeopleForce manager (own team). */
  canAccessAsistencia?: boolean;
  /** "Descuentos por años" - a fixed allowlist of two people on the API (not implied by isAdmin). */
  canManagePricing: boolean;
  /** Cobranza · Domiciliación por cliente - same two-person allowlist as canManagePricing. */
  canAccessDomiciliacion?: boolean;
}

export interface AdministracionStatusCount {
  estatus: string;
  label: string;
  blood: number;
  tissue: number;
}

export interface AdministracionBrandStorage {
  subsidiaria: string;
  brand: string;
  country: string;
  /** One entry per servicio status - each status is its own count, never summed. */
  byStatus: AdministracionStatusCount[];
}

export interface AdministracionFcellsCount {
  subsidiaria: string;
  country: string;
  category: string;
  status: string;
  n: number;
}

export interface AdministracionPlacentaCount {
  subsidiaria: string;
  country: string;
  status: string;
  n: number;
}

/** One LATAM brand's abandonos row - a null figure is shown as "--" (no cancellation date to count
 * abandonos by, or the brand doesn't process Sangre/Tejido/ADN); `nota` says which. */
export interface AdministracionChurnRow {
  subsidiaria: string;
  brand: string;
  country: string;
  inicio: number | null;
  abandonos: number | null;
  tasaAbandono: number | null;
  nuevos: number | null;
  final: number | null;
  tasaCrecimiento: number | null;
  abandonosVsNuevos: number | null;
  nota: string | null;
}

export interface AdministracionReport {
  storage: {
    /** Start of the date range, null = since the beginning. */
    from: string | null;
    cutoff: string;
    brands: AdministracionBrandStorage[];
    fcells: AdministracionFcellsCount[];
    placenta: AdministracionPlacentaCount[];
  };
  churn: { from: string; to: string; rows: AdministracionChurnRow[] };
}

/** Anualidades LATAM by "cosecha" (due month) and country - see getAnualidadesReport in
 * api/src-ts/reporting/administracionRepository.ts. Money is USD at NetSuite's current rate. */
export interface AnualidadCosechaRow {
  country: string;
  /** YYYY-MM */
  month: string;
  units: number;
  unitsPaid: number;
  amountUsd: number;
  amountPaidUsd: number;
}

export interface AnualidadesReport {
  from: string;
  to: string;
  dueLimit: string;
  rule: string;
  rows: AnualidadCosechaRow[];
}

/** Anualidades that start / are charged / end per month and country - see getAnualidadesFlujoReport
 * in api/src-ts/reporting/administracionRepository.ts. USD at NetSuite's current rate. */
export interface AnualidadFlujoRow {
  country: string;
  /** YYYY-MM */
  month: string;
  inician: number;
  inicianUsd: number;
  cobran: number;
  cobranUsd: number;
  terminan: number;
  terminanUsd: number;
}

export interface AnualidadesFlujoReport {
  from: string;
  to: string;
  rows: AnualidadFlujoRow[];
}

// Plan de trabajo - see api/src-ts/reporting/salesWorkPlanRepository.ts.
export const WORK_PLAN_ACTIVITY_TYPES = ['Visita médica', 'Evento', 'Curso psicoprofiláctico', 'Plática doulas', 'Capacitación enfermería'] as const;
export const WORK_PLAN_VISIT_TYPE = 'Visita médica';

export interface WorkPlanActivityInput {
  fecha: string;
  hora: string | null;
  tipo: string;
  medico_netsuite_id: string | null;
  medico_nombre: string | null;
  hospital_netsuite_id: string | null;
  hospital_nombre: string | null;
  especialidad: string | null;
  motivo: string | null;
  evento_nombre: string | null;
  sede: string | null;
  asistentes: number | null;
  requerimientos: string[];
  notas: string | null;
}

export type WorkPlanActivityState = 'planeada' | 'realizada' | 'cancelada';
export const WORK_PLAN_VISIT_KINDS = ['Médico', 'Médico y asistente'] as const;

export interface WorkPlanActivity extends WorkPlanActivityInput {
  id: number;
  estado: WorkPlanActivityState;
  /** A visit registered without having been planned. */
  fuera_plan: boolean;
  /** 'YYYY-MM-DD HH:MM:SS' */
  realizada_at: string | null;
  visita_id: number | null;
}

export interface WorkPlanGoal {
  visitas: number;
  prospectos: number;
  /** Venta en unidades (CORE contracts) - null = not assigned. */
  unidades: number | null;
  desde_year: number;
  desde_month: number;
  set_by: string | null;
  updated_at: string;
}

export interface WorkPlanMetaProgress {
  meta: number | null;
  /** null = the legacy CRM couldn't be read ("sin dato"). */
  real: number | null;
}

export interface WorkPlanProgress {
  visitas: WorkPlanMetaProgress & { planeadas: number };
  prospectos: WorkPlanMetaProgress;
  venta_core: WorkPlanMetaProgress;
  venta_genetica: WorkPlanMetaProgress;
  /** CORE "facturado general": every CORE sale in full (multi-year packages included), sin IVA - no meta. */
  venta_core_facturado: WorkPlanMetaProgress;
  /** CORE contracts sold vs the unidades meta. */
  venta_unidades: WorkPlanMetaProgress;
}

export interface WorkPlanVisit {
  id: number;
  activity_id: number | null;
  fecha: string;
  hora: string;
  medico_nombre: string | null;
  hospital_nombre: string | null;
  tipo_visita: string;
  nota: string;
  lat: number | null;
  lng: number | null;
  precision_m: number | null;
  fuera_plan: boolean;
  registrado_por: string | null;
}

export interface CrmAuditEntry {
  id: number;
  entity: string;
  entity_id: string;
  action: string;
  detail: string | null;
  user_email: string | null;
  user_name: string | null;
  created_at: string;
}

export interface WorkPlan {
  plan_id: number | null;
  vendedor_id: string;
  vendedor_nombre: string;
  year: number;
  month: number;
  puesto: string | null;
  /** "Objetivo del mes": free title the gerencia sets for this month. */
  titulo: string | null;
  /** Free-text objetivos set by the gerencia for this month. */
  objetivos: string[];
  /** Venta goals from the vendedor's niveles (first tier, with IVA) - never captured by hand. */
  venta: {
    nivel_contratos: string | null;
    nivel_otros_contratos: string | null;
    core: number | null;
    genetica: number | null;
  };
  aprobacion: { por: string | null; nombre: string | null; at: string } | null;
  /** Changes the vendedor made after approval - the approval is withdrawn until the gerencia approves them. */
  cambios_desde_aprobacion: number;
  /** Those changes, oldest first (bitácora entries) - empty when there are none. */
  cambios_pendientes: CrmAuditEntry[];
  activities: WorkPlanActivity[];
  /** Meta in force this month (visitas / prospectos) - null when the gerencia hasn't set one. */
  goal: WorkPlanGoal | null;
  /** Gerente only. */
  goal_history: WorkPlanGoal[];
  progress: WorkPlanProgress;
  /** False when the legacy CRM couldn't be read (prospectos/venta real unknown). */
  legacy_ok: boolean;
  visits: WorkPlanVisit[];
  log: CrmAuditEntry[];
}

export interface WorkPlanTeamRow {
  vendedor_id: string;
  nombre: string;
  plan_id: number | null;
  aprobacion_at: string | null;
  aprobado_por_nombre: string | null;
  cambios_desde_aprobacion: number;
  actividades: number;
  otras_actividades: number;
  visitas_vencidas: number;
  goal: WorkPlanGoal | null;
  progress: WorkPlanProgress;
}

export interface WorkPlanTeamResponse {
  success: true;
  data: WorkPlanTeamRow[];
  legacyOk: boolean;
  today: string;
}

export interface WorkPlanVisitInput {
  activity_id: number | null;
  medico_netsuite_id: string | null;
  medico_nombre: string | null;
  hospital_netsuite_id: string | null;
  hospital_nombre: string | null;
  tipo_visita: string;
  nota: string;
  firma: string;
  lat: number | null;
  lng: number | null;
  precision_m: number | null;
}

export interface WorkPlanVendedor {
  netsuite_id: string;
  nombre: string;
  nivel_contratos: string | null;
  nivel_otros_contratos: string | null;
}

export interface WorkPlanResponse {
  success: true;
  /** Null for a gerente who hasn't picked a vendedor yet. */
  data: WorkPlan | null;
  /** Dirección or a gerente with a team - sees the team view and picks vendedores. */
  isGerente: boolean;
  vendedores: WorkPlanVendedor[];
  /** 'YYYY-MM-DD' in Mexico City. */
  today: string;
  /** The caller's own vendedor id, if they sell. */
  selfVendedorId: string | null;
  /** Acts as this vendedor's gerente: metas, objetivos, approval. Absent when data is null. */
  canManage?: boolean;
  /** Own plan, current month - can register visits. */
  canRegisterVisits?: boolean;
}

export interface WorkPlanCatalogOption {
  netsuite_id: string;
  nombre: string;
}

// Postventa status tiles - see api/src-ts/reporting/postventaRepository.ts for exactly how each
// bucket is defined.
export interface PostventaSummary {
  nuevos: number;
  enProceso: number;
  cerrados: number;
  resueltos: number;
}

export interface PostventaSummaryResponse {
  success: true;
  data: PostventaSummary;
}

export interface PostventaOwnerOption {
  owner_id: string;
  owner_name: string;
}

export interface PostventaOwnersResponse {
  success: true;
  data: PostventaOwnerOption[];
}

export interface PostventaMonthRow {
  anio: number;
  mes: number;
  nuevos: number;
  enProceso: number;
  cerrados: number;
  resueltos: number;
}

/** Same four counts as PostventaMonthRow, per agent (owner) instead of per month - see
 * api/src-ts/reporting/postventaRepository.ts's getPostventaByOwner. */
export interface PostventaOwnerRow {
  /** null for the "Sin asignar" row. */
  owner_id: string | null;
  owner_label: string;
  nuevos: number;
  enProceso: number;
  cerrados: number;
  resueltos: number;
  total: number;
}

export interface PostventaByOwnerResponse {
  success: true;
  data: PostventaOwnerRow[];
}

export interface PostventaByMonthResponse {
  success: true;
  data: PostventaMonthRow[];
}

export interface PostventaAsuntoRow {
  asunto: string;
  cantidad: number;
  /** The same count split by agent ("Sin asignar" for unassigned) - sums to `cantidad`. */
  por_agente: Array<{ agente: string; cantidad: number }>;
}

export interface PostventaByAsuntoResponse {
  success: true;
  data: PostventaAsuntoRow[];
}

// Resuelto-state ticket counts per (año, mes) of their own close_at_zammad ("fecha resuelto") -
// see api/src-ts/reporting/postventaRepository.ts's getPostventaResueltosByMonth.
export interface PostventaResueltoMonthRow {
  anio: number;
  mes: number;
  resueltos: number;
}

export interface PostventaResueltosByMonthResponse {
  success: true;
  data: PostventaResueltoMonthRow[];
}

// Zammad Tickets by-month chart (all groups) - creados/primeraAtencion/cerrados counted
// independently per month, NOT mutually exclusive buckets like Postventa's estado - see
// api/src-ts/reporting/zammadTicketsAnalyticsRepository.ts.
export interface ZammadTicketsMonthRow {
  anio: number;
  mes: number;
  creados: number;
  primeraAtencion: number;
  cerrados: number;
}

export interface ZammadTicketsByMonthResponse {
  success: true;
  data: ZammadTicketsMonthRow[];
}

export type PostventaEstado = 'nuevo' | 'enProceso' | 'cerrado' | 'resuelto';

export interface PostventaTicketRow {
  id: number;
  number: string | null;
  title: string | null;
  asunto: string | null;
  state_name: string | null;
  priority_name: string | null;
  owner_name: string | null;
  customer_email: string | null;
  foliocontrato: string | null;
  telefono: string | null;
  empresa: string | null;
  created_at_zammad: string | null;
  first_response_at_zammad: string | null;
  close_at_zammad: string | null;
  updated_at_zammad: string | null;
  estado_resumen: PostventaEstado;
  /** The ticket's contract's latest reembolso status (matched by folio against the Reembolsos data),
   * or null when it has none. */
  reembolso_estatus: ReembolsoBucket | null;
}

/** Reporte de tickets de Logística - the Postventa report over the Zammad "Operaciones::Logística"
 * group (see api/src-ts/reporting/logisticaReportController.ts). byAsunto is by tipo de solicitud. */
export interface LogisticaReportResponse {
  success: true;
  summary: PostventaSummary;
  byMonth: PostventaMonthRow[];
  byOwner: PostventaOwnerRow[];
  byAsunto: PostventaAsuntoRow[];
  resueltosByMonth: PostventaResueltoMonthRow[];
}

export interface LogisticaReportOptionsResponse {
  success: true;
  owners: PostventaOwnerOption[];
  marcas: string[];
}

export interface PostventaTicketsResponse {
  success: true;
  data: PostventaTicketRow[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

// Reembolsos (Cryo.dbo.ControlReembolsos cash-refund workflow) - lives under the Postventa page,
// see api/src-ts/reporting/reembolsosRepository.ts for the full classification rules.
export type ReembolsoBucket =
  | 'pendiente'
  | 'sinReembolso'
  | 'aplicadoTransferencia'
  | 'aplicadoAnualidades'
  | 'aplicadoNuevoContrato'
  | 'aplicadoGarantias'
  | 'otro';

export interface ReembolsoEmpresaOption {
  empresa_id: string;
  nombre: string;
}

export interface ReembolsoEmpresasResponse {
  success: true;
  data: ReembolsoEmpresaOption[];
}

export interface ReembolsoMonthRow {
  anio: number;
  mes: number;
  bucket: ReembolsoBucket;
  monto: number;
}

export interface ReembolsoByMonthResponse {
  success: true;
  data: ReembolsoMonthRow[];
}

export interface ReembolsoCausaRow {
  causa: string;
  monto: number;
}

export interface ReembolsoByCausaResponse {
  success: true;
  data: ReembolsoCausaRow[];
}

// Closed reembolsos (any non-pendiente bucket) per (año, mes) of their own fecha cierre - see
// api/src-ts/reporting/reembolsosRepository.ts's getReembolsosCerradosByMonth.
export interface ReembolsoCierreMonthRow {
  anio: number;
  mes: number;
  cantidad: number;
  monto: number;
}

export interface ReembolsoCerradosByMonthResponse {
  success: true;
  data: ReembolsoCierreMonthRow[];
}

export interface ReembolsoRow {
  id_reembolso_producto: number;
  folio: string | null;
  empresa_id: string;
  empresa: string;
  producto: string;
  causa: string;
  bucket: ReembolsoBucket;
  anio: number;
  mes: number;
  monto: number;
}

export interface ReembolsosResponse {
  success: true;
  data: ReembolsoRow[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

// HR Report - backed by peopleforce_employees, synced from the PeopleForce API. Deliberately NOT a ReportEntityKey: it
// has no generic paginated list/detail/CSV export (the table holds employee PII - names,
// birthdays - and nothing asked for a raw browsable table of that), just this bespoke aggregate
// analytics endpoint, gated via the 'hr' PermissionKey same as any other report. See
// api/src-ts/reporting/hrController.ts.
export type HrDimension = 'brand' | 'department' | 'gender' | 'country' | 'status' | 'age' | 'seniority' | 'hiremonth';

export interface HrBreakdownRow {
  key: string;
  count: number;
}

export interface HrSummary {
  total: number;
  active: number;
  inactive: number;
}

export interface HrSummaryResponse {
  success: true;
  data: HrSummary;
}

/** Vacaciones y Ausencias - see api/src-ts/reporting/hrLeaveRepository.ts. Days are per calendar
 * day (half days count 0.5); "upcoming" are approved or pending leaves running today or starting
 * within 30 days. */
export interface HrLeaveSummary {
  vacationDays: number;
  employeesWithVacation: number;
  pendingRequests: number;
  onLeaveToday: number;
}

export interface HrLeaveUpcomingRow {
  employee: string | null;
  department: string | null;
  leave_type: string | null;
  state: string | null;
  starts_on: string | null;
  ends_on: string | null;
  amount: number | null;
  unit: string | null;
}

export interface HrLeaveReport {
  year: number;
  years: number[];
  summary: HrLeaveSummary;
  vacationByMonth: HrBreakdownRow[];
  vacationByDepartment: HrBreakdownRow[];
  requestsByType: HrBreakdownRow[];
  requestsByState: HrBreakdownRow[];
  upcoming: HrLeaveUpcomingRow[];
}

export interface HrLeaveResponse {
  success: true;
  data: HrLeaveReport;
}

/** One day of peopleforce_daily_snapshots - see getHrDailyHistory in hrLeaveRepository.ts. */
export interface HrDailyRow {
  /** yyyy-MM-dd */
  date: string;
  active: number;
  onLeave: number;
}

export interface HrDailyResponse {
  success: true;
  data: HrDailyRow[];
}

export interface HrAnalyticsResponse {
  success: true;
  dimension: HrDimension;
  activeOnly: boolean;
  data: HrBreakdownRow[];
}

export interface AdminUserSummary {
  oid: string;
  email: string | null;
  displayName: string | null;
  isAdmin: boolean;
  allowedEntities: PermissionKey[];
  allowedSubsidiaries: string[];
  /** Admin link to a PeopleForce employee (Asistencia team scope); null = matched by sign-in email. */
  peopleforceId: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface UserPermissionUpdate {
  isAdmin: boolean;
  allowedEntities: PermissionKey[];
  allowedSubsidiaries: string[];
  peopleforceId: number | null;
}

/** A PeopleForce employee with active reports - options for the admin "jefe en PeopleForce" picker. */
export interface PeopleforceManager {
  id: number;
  name: string;
  email: string | null;
  country: string | null;
  reports: number;
}

/** One app_pricing row as the admin pricing screen sees it - discount is a percentage (0-50). */
export interface PricingRow {
  id: number;
  years: number;
  discount: number | null;
  notas: string | null;
}

export interface ContractDossierHeader {
  netsuite_id: string;
  name: string | null;
  folio_sistema_anterior: string | null;
  numero_contrato: string | null;
  estatus: string | null;
  isinactive: string | null;
  fecha_inicio: string | null;
  subsidiaria_id: string | null;
  moneda: string | null;
  tipo_cambio: string | null;
  saldo_inicial: string | null;
  total: number | null;
  total_adeudos: number | null;
  total_partidas: number | null;
  titular_id: string | null;
  titular_nombre: string | null;
  titular_email: string | null;
  padres_id: string | null;
  padres_nombre: string | null;
  hijo_id: string | null;
  hijo_nombre: string | null;
  vendedor_id: string | null;
  vendedor_nombre: string | null;
  cobrador_id: string | null;
  cobrador_nombre: string | null;
}

export interface ContractDossier {
  contract: ContractDossierHeader;
  services: ReportRow[];
  annuities: ReportRow[];
}

/** One employee, for the "Vendedor" edit field's picker (GET /reports/contracts/vendedores). */
export interface VendedorOption {
  netsuite_id: string;
  entityid: string | null;
}

/** Body for PATCH /reports/contracts/:id - either key may be omitted to leave that field
 * untouched; null clears it. Writes to NetSuite first, then mirrors into the local DB. */
export interface UpdateContractInput {
  custrecord_cryo_contratosistemaanterior?: string | null;
  custrecord_cryo_vendedor?: string | null;
}

export interface UpdateContractResponse {
  success: true;
  data: { netsuite_id: string } & UpdateContractInput;
}

/** One service (Sangre/Tejido/ADN/Placenta/etc.) on a contract, with the processing-sale amount
 * that feeds into the contract's total_servicios. */
export interface ServiceCommissionLine {
  netsuite_id: string;
  /** NetSuite service-type list id - resolve via serviceTypeLabel() for display (e.g. '15' = Placenta). */
  tipo: string | null;
  /** Null when the caller lacks the 'commissions_amounts' grant (see CommissionsResponse.canSeeAmounts). */
  precio_procesamiento: number | null;
  /** True when this line's tipo is Placenta or ADN - the two services that trigger the contract's
   * flat 3% bonus (see ContractCommission.placenta_adn_bonus). */
  is_bonus_service: boolean;
}

/** One year's worth of "Anualidad" partidas (storage prepaid in advance) on a contract - the whole
 * year pays a single flat $100 bonus, not one per service-type line; "Procesamiento" partidas (the
 * processing sale itself, already covered by ServiceCommissionLine) never count here. */
export interface AnualidadYearLine {
  anio: string;
  /** How many service-type Anualidad lines (SCU/TCU/ADN/etc.) exist for this año - informational
   * only, since the $100 bonus is paid once per year regardless of this count. */
  count: number;
  /** Always $100 - one flat bonus for the year, not count * that amount. Null when redacted (see
   * ServiceCommissionLine.precio_procesamiento). */
  monto: number | null;
}

export interface ContractCommission {
  netsuite_id: string;
  name: string | null;
  numero_contrato: string | null;
  fecha_inicio: string | null;
  estatus: string | null;
  subsidiaria_id: string | null;
  moneda: string | null;
  titular_nombre: string | null;
  /** custrecord_cryo_contratosistemaanterior - the legacy CryoCell folio, when this contract has one. */
  folio_sistema_anterior: string | null;
  /** Pagado services only - an active service with any other payment status is excluded here
   * (and from total_servicios), never shown as if it counted. */
  services: ServiceCommissionLine[];
  /** Distinct custrecord_cryo_statuspagoserv codes (same list as PARTIDA_STATUS_LABELS) among this
   * contract's ACTIVE services that are NOT Pagado, so excluded from `services`/total_servicios/
   * the commission figures below. Lets the UI explain why a contract shows no services/commission
   * when it actually has some, just unpaid (e.g. "Vencido") - instead of looking identical to a
   * contract with zero services at all. Empty when every active service is Pagado, or the
   * contract genuinely has no active services. Never redacted (a status, not a dollar amount). */
  non_paid_service_statuses: string[];
  /** Sum of every active service's precio_procesamiento on this contract, Placenta/ADN included -
   * the base both the tiered commission and the special bonus are computed from. Null when
   * redacted (see ServiceCommissionLine.precio_procesamiento). */
  total_servicios: number | null;
  /** True when the contract has a Placenta and/or ADN service (expanded from Placenta-only on
   * 2026-09-30). Never redacted - a status flag, not a dollar amount. */
  has_bonus_service: boolean;
  /** Whether this contract's paperwork is complete in the legacy system (Mexico subsidiaries
   * only - always true elsewhere). Display-only - does NOT affect any commission figure below,
   * which is always computed the same regardless of this flag. Never redacted - the whole point
   * of a 'commissions' grant without 'commissions_amounts' is to see and act on this flag without
   * seeing dollar amounts. */
  docs_completos: boolean;
  /** total_servicios * 3%, only when has_bonus_service - 0 otherwise. Paid once even when both
   * Placenta and ADN are present, never doubled. A fixed business rule ("no matter what" nivel),
   * not one of the configurable commission_level_tiers. Null when redacted. */
  placenta_adn_bonus: number | null;
  /** total_servicios * the vendedor's resolved tier_percentage / 100. Null when redacted. */
  tier_commission: number | null;
  anualidades: AnualidadYearLine[];
  /** Null when redacted. */
  anualidad_bonus_total: number | null;
  /** Null when redacted. */
  total_commission: number | null;
}

/** An "Otros Contratos" sale (a distinct sample-collection record type, not a regular contract) -
 * its linked Servicio package's price feeds the same tiered commission as a contract's services
 * total, with no Placenta or anualidad bonus equivalent. */
export interface OtrosContratoCommission {
  netsuite_id: string;
  name: string | null;
  fecha: string | null;
  servicio_nombre: string | null;
  /** Null when redacted (see ServiceCommissionLine.precio_procesamiento). */
  monto: number | null;
  moneda: string | null;
  /** monto * the vendedor's resolved tier_percentage / 100. Null when redacted. */
  tier_commission: number | null;
}

export interface VendedorCommissionGroup {
  vendedor_id: string;
  vendedor_nombre: string | null;
  /** The vendedor's Contratos nivel - independent from nivel_otros_contratos; Contratos and Otros
   * Contratos sales don't sum together for tier resolution. */
  nivel_contratos: string | null;
  /** This vendedor's TOTAL contracts-services sum for the period, across every subsidiary - NOT
   * limited by any subsidiary/currency filter on this request, and NOT combined with the Otros
   * Contratos total below. */
  /** Null when redacted (see ServiceCommissionLine.precio_procesamiento). */
  total_ventas_contratos_periodo: number | null;
  /** The tiered rate resolved from total_ventas_contratos_periodo under nivel_contratos - applied
   * uniformly to every one of this vendedor's contracts below. Null if the vendedor has no
   * nivel_contratos, or that nivel has no tier covering this amount. */
  tier_percentage_contratos: number | null;
  /** The vendedor's Otros Contratos nivel - independent from nivel_contratos. */
  nivel_otros_contratos: string | null;
  /** This vendedor's TOTAL otros-contratos sales sum for the period, across every subsidiary - NOT
   * limited by any subsidiary/currency filter on this request, and NOT combined with
   * total_ventas_contratos_periodo. */
  /** Null when redacted. */
  total_ventas_otros_contratos_periodo: number | null;
  /** The tiered rate resolved from total_ventas_otros_contratos_periodo under
   * nivel_otros_contratos - applied uniformly to every one of this vendedor's otros-contratos
   * below. Null if the vendedor has no nivel_otros_contratos, or that nivel has no tier covering
   * this amount. */
  tier_percentage_otros_contratos: number | null;
  contracts: ContractCommission[];
  contracts_count: number;
  /** Sum of every contract's total_commission - paid as its own transaction, separate from
   * otros_contratos_commission (contracts and otros-contratos are two distinct payouts, on two
   * independent tiers). Null when redacted. */
  contracts_commission: number | null;
  otros_contratos: OtrosContratoCommission[];
  otros_contratos_count: number;
  /** Sum of every otros-contrato's tier_commission - its own separate transaction from
   * contracts_commission. Null when redacted. */
  otros_contratos_commission: number | null;
  /** FCells sales (FCells invoice lines, tied to the FCells contract and its vendedor) - their own third commission, under
   * nivel_fcells, never also listed in otros_contratos. */
  nivel_fcells: string | null;
  total_ventas_fcells_periodo: number | null;
  tier_percentage_fcells: number | null;
  fcells: OtrosContratoCommission[];
  fcells_count: number;
  fcells_commission: number | null;
  /** contracts_commission + otros_contratos_commission + fcells_commission - shown for convenience,
   * not itself a payout. Null when redacted. */
  total_commission: number | null;
}

export interface EmployeeLevel {
  netsuite_id: string;
  entityid: string | null;
  email: string | null;
  isinactive: boolean | null;
  /** Independent from nivel_otros_contratos - Contratos and Otros Contratos sales don't sum
   * together for tier resolution, so each has its own nivel. */
  nivel_contratos: string | null;
  nivel_otros_contratos: string | null;
  /** FCells sales' own nivel - independent from the other two. */
  nivel_fcells: string | null;
}

export interface CommissionLevelTier {
  id: number;
  nivel: string;
  min_amount: number;
  percentage: number;
  /** This tier is the nivel's monthly sales goal (Metas / Plan de trabajo) - at most one per nivel. */
  es_meta: boolean;
}

export interface CommissionsResponse {
  success: true;
  data: VendedorCommissionGroup[];
  month: number;
  year: number;
  /** True when this response is scoped to one "self-vendedor" caller's own sales (see
   * EntitiesResponse.canAccessCommissions) rather than every vendedor. */
  isSelfVendedor: boolean;
  /** False only for a full-access caller without 'commissions_amounts' - every dollar figure in
   * `data` is then null (see redactCommissionAmounts on the backend). Always true for a
   * self-vendedor - this never hides someone's own commissions. */
  canSeeAmounts: boolean;
}

// Cobranza Commissions - which partidas got paid this month, grouped by contract and, within each
// contract, by año - see api/src-ts/reporting/cobranzaCommissionsRepository.ts. A first pass: lists
// which partidas were paid and by/for whom, no commission amount/rate computed yet.
export interface CobranzaCommissionPartidaRow {
  netsuite_id: string;
  concepto: string | null;
  servtipo: string | null;
  anio: string | null;
  importe: string | null;
  moneda: string | null;
  estatus: string | null;
  iniciovigencia: string | null;
  finvigencia: string | null;
  fecha_limite_pago: string | null;
  invoice_tranid: string | null;
  /** The invoice's own `total` (tax included) - NOT custrecord_cryo_importepagado, which disagreed
   * with the real invoice total on ~69% of October partidas (confirmed live) - repeated across
   * every partida that invoice covers, so summing this across partidas requires deduping by
   * `invoice_tranid` first (one count per distinct invoice). */
  importe_pagado: string | number | null;
  /** True when this contract also has a procesamiento (enrollment/processing fee) partida paid in
   * the same month - this partida was part of the contract's initial billing package, not an
   * ongoing renewal. Excluded from accumulated sums, but still shown, labeled "Paquete Inicial de
   * Anualidades". */
  es_paquete_inicial: boolean;
}

export interface CobranzaCommissionYearGroup {
  anio: string;
  partidas: CobranzaCommissionPartidaRow[];
}

export type AsignacionTipo = 'dueno' | 'cobrador' | 'bolsa' | 'bolsa_domiciliado' | 'paquete_inicial';

export interface CobranzaCommissionContractGroup {
  contract_id: string;
  contract_name: string | null;
  folio_sistema_anterior: string | null;
  subsidiaria_id: string | null;
  dueno_id: string | null;
  dueno_nombre: string | null;
  cobrador_id: string | null;
  cobrador_nombre: string | null;
  /** The resolved assignee's display name (a Dueño's or Cobrador's name), or the literal "Bolsa" /
   * "Paquete inicial de anualidades" label - see
   * api/src-ts/reporting/cobranzaCommissionsRepository.ts. Use `asignado_tipo` to tell these apart
   * programmatically rather than matching this string. */
  asignado_a: string;
  asignado_tipo: AsignacionTipo;
  /** The resolved Dueño's/Cobrador's employee netsuite_id - null for Bolsa / Paquete inicial. */
  asignado_id: string | null;
  /** Paid this month by a domiciliated-card payment (forma de pago 110/111) - assigned to "Bolsa
   * Domiciliado". */
  pagado_domiciliado: boolean;
  years: CobranzaCommissionYearGroup[];
  partidas_count: number;
}

export interface CobranzaCommissionsResponse {
  success: true;
  data: CobranzaCommissionContractGroup[];
  month: number;
  year: number;
}

/** A collection-call note from the pre-NetSuite CryoCell system (table NotasCobranza). */
export interface NotaCobranza {
  fecha: string | null;
  usuario: string | null;
  nota: string | null;
  urgente: boolean;
}

export interface ContractNotasResponse {
  success: true;
  data: NotaCobranza[];
  /** The legacy folio these notes were looked up by, or null if this contract has none (created directly in NetSuite). */
  folio: string | null;
}

/** A NetSuite-native Note (the note.nl UI page), via the "Get notes" RESTlet. */
export interface NetSuiteNote {
  id: string;
  title: string | null;
  note: string | null;
  author: string | null;
  date: string | null;
  direction: string | null;
  noteType: string | null;
  urgente: boolean;
}

export interface ContractNetSuiteNotesResponse {
  success: true;
  data: NetSuiteNote[];
}

/** A MercadoPago payment log row (app_payments, owned by the separate `payment` project - shared DB, read-only here). */
export interface PaymentRow {
  id: number;
  payment_id: string;
  transaction_amount: number;
  payer_email: string | null;
  payment_method_id: string | null;
  installments: number | null;
  description: string | null;
  status: string;
  status_detail: string | null;
  /** Raw JSON string - contains contractId/customerId/subsidiariaId/domiciliar/domiciliationInfo, parsed client-side same as the original page did. */
  payloadRequest: string;
  created_at: string;
  /** Resolved via netsuite_contracts - the original page only ever showed the raw internal id. */
  contract_name: string | null;
  /** custrecord_cryo_contratosistemaanterior - the linked contract's legacy CryoCell folio, when it has one. */
  folio_sistema_anterior: string | null;
  /** 'pending' | 'completed' | 'error' - whether this payment's domiciliación has been pushed to the
   * contract's "pago automático" in NetSuite (see domiciliacionPushService.ts); null = not a domiciliación. */
  domiciliacion_synced: string | null;
  /** The linked contract's own subsidiary id (custrecord_cryo_subsidiariacontrato) - null if the contract couldn't be resolved. */
  subsidiary_id: string | null;
}

/**
 * One row of the "Prospectos" CRM lead-funnel report - reproduces the sales team's own
 * hand-written SSMS query against the legacy Cryo.dbo database (Prospecto joined to its
 * Lead/Etapa/Ciudad/TipoCanal/Canal/Vendedor/Contrato), filtered by a FechaCaptura date range.
 * See api/src-ts/reporting/prospectosRepository.ts.
 */
export interface ProspectoRow {
  madre_completo: string | null;
  padre_completo: string | null;
  fecha_probable: string | null;
  telefonos: string | null;
  ciudad: string | null;
  tipo_canal: string | null;
  canal: string | null;
  estatus: string | null;
  id_prospecto: number;
  fecha_captura: string | null;
  mes: number | null;
  etapa: string | null;
  motivo: string | null;
  activo: boolean | null;
  vendedor: string | null;
  id_empresa: number | null;
  tareas: number;
  /** ':D' when this prospecto converted to a contract, ':(' otherwise. */
  contrato: string;
  fecha_cierre_tarea: string | null;
  nota_tarea: string | null;
  fecha_venta: string | null;
  folio_contrato: string | null;
  mes_cancelacion: number | null;
  /** Which CRM it comes from while both run side by side. */
  origen: 'anterior' | 'nuevo';
  /** New-CRM folio - null for prospects of the CRM anterior. */
  folio: string | null;
  /** Unique across both CRMs (their ids overlap). */
  row_key: string;
}

export interface ProspectosResponse {
  success: true;
  data: ProspectoRow[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  /** How many of total come from the new CRM. */
  totalNuevo?: number;
}

/** One (year, month) bucket of "Reporte de Marketing"'s sales-by-month chart - a "sale" is any
 * Prospecto with a matched Contrato, bucketed by the CONTRACT's own FechaVenta (not the
 * prospecto's capture date), split online/offline by the prospecto's own channel. See the
 * file-level comment in api/src-ts/reporting/marketingRepository.ts for exactly which
 * Cryo.dbo.TipoCanal ids count as "online" (confirmed live, per empresa). */
export interface MarketingSalesByMonthRow {
  anio: number;
  mes: number;
  online: number;
  offline: number;
  total: number;
}

export type ProspectoQualificationCategory =
  | 'Prospecto'
  | 'Contactado: datos incompletos'
  | 'En intento'
  | 'No contactado'
  | 'No calificado'
  | 'Lead inválido';

export interface ProspectoQualificationSummary {
  prospecto: number;
  datos_incompletos: number;
  en_intento: number;
  no_contactado: number;
  no_calificado: number;
  lead_invalido: number;
  total: number;
}

/** One (year, month, canal) bucket of the qualification chart, by Prospecto.FechaCaptura - same
 * year/month bucketing convention as MarketingSalesByMonthRow, further split online/offline. */
export interface QualificationByMonthRow extends ProspectoQualificationSummary {
  anio: number;
  mes: number;
  canal: 'online' | 'offline';
}

export interface MarketingReportResponse {
  success: true;
  salesByMonth: MarketingSalesByMonthRow[];
  qualification: {
    summary: ProspectoQualificationSummary;
    byMonth: QualificationByMonthRow[];
    /** No calificado leads per mandatory filter. México only - Argentina isn't on the workbook's filters. */
    filterFailures: { f1: number; f2: number; f3: number } | null;
  };
  /** Captured months (inversión digital + funnel metas) the date range touches - see
   * api/src-ts/reporting/marketingInputsRepository.ts. Months never captured are absent. */
  funnelInputs: MarketingMonthlyInputs[];
  /** The 'marketing_inputs' grant - may open the capture page. */
  canEditInputs: boolean;
}

/** Country of the Reporte de Marketing - México (legacy CRM) or Argentina (NetSuite). */
/** Core (CryoWeb contracts) and genetics (NetSuite Otros Contratos) sales of one ejecutivo in one zona -
 * see api/src-ts/reporting/comercialVentasRepository.ts. Amounts in MXN with IVA. */
export interface VentasZonaEjecutivoRow {
  zona: string;
  ejecutivo: string;
  core_unidades: number;
  core_monto: number;
  genetica_unidades: number;
  genetica_monto: number;
}

export interface ComercialVentasResponse {
  success: true;
  rows: VentasZonaEjecutivoRow[];
  /** Sales left out because their amount comes to $0. */
  core_sin_monto: number;
  genetica_sin_monto: number;
}

export type MarketingPais = 'MX' | 'AR';

/** One lead of the classification grid, with why it landed in its category. intentos, fecha_probable,
 * ciudad and vendedor are México only. */
export interface MarketingLeadRow {
  id: string;
  fecha_captura: string | null;
  lead: string | null;
  empresa: string;
  canal: 'online' | 'offline';
  canal_nombre: string | null;
  etapa: string | null;
  intentos: number | null;
  fecha_probable: string | null;
  ciudad: string | null;
  vendedor: string | null;
  motivo: string | null;
  categoria: ProspectoQualificationCategory;
  razon: string;
}

export interface MarketingLeadsResponse {
  success: true;
  data: MarketingLeadRow[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

/** Hand-captured monthly figures for one country's funnel - that country's currency for money,
 * counts for the metas. */
export interface MarketingMonthlyInputs {
  year: number;
  month: number;
  inversion_digital: number | null;
  meta_inversion_digital: number | null;
  meta_leads_digital: number | null;
  meta_leads_offline: number | null;
  meta_prospectos: number | null;
  meta_ventas_digital: number | null;
  meta_ventas_total: number | null;
}

export interface MarketingInputsResponse {
  success: true;
  data: MarketingMonthlyInputs[];
  canEdit: boolean;
}

/** Online (Internet TipoCanal) vs offline (everything else) - same split
 * api/src-ts/reporting/marketingRepository.ts uses for the Marketing report. */
export type ProspectoCanal = 'online' | 'offline';

/** One (year, month, tareas count, activo state, canal, how many prospectos match) bucket - see
 * api/src-ts/reporting/comercialRepository.ts. Year is included alongside month since the default
 * date range already crosses a year boundary. `activo` and `canal` are both part of the grouping
 * key (not separate aggregates) so the frontend's Activos/Todos switch and Online/Offline split
 * can filter by summing only the rows matching the selected state. */
export interface TareasCountRow {
  anio: number;
  mes: number;
  tareas: number;
  activo: boolean;
  canal: ProspectoCanal;
  cantidad: number;
}

/** Same bucket shape, split per vendedor - one row per (vendedor, año, mes, tareas, activo, canal)
 * combination actually present in the period, not a full cross-product (a vendedor with no
 * prospecto at some tareas count simply has no row for it, rather than a zero-cantidad row). */
export interface TareasByVendedorRow extends TareasCountRow {
  id_vendedor: number;
  vendedor: string | null;
}

/** "Comercial" - how many Tarea (follow-up task) rows each prospecto accumulated, both overall
 * and per vendedor, over a FechaCaptura date range - same Prospecto/Lead/Vendedor data as
 * /reports/prospectos and /reports/marketing. */
export interface ComercialReportResponse {
  success: true;
  global: TareasCountRow[];
  porVendedor: TareasByVendedorRow[];
}

/**
 * "Tareas Vencidas" - Cryo.dbo.Tarea rows that are overdue and were never properly closed on time
 * (FechaFinal < today AND (FechaCierre IS NULL OR FechaCierre < FechaFinal)) - a Comercial
 * sub-report, same Prospecto/Lead/Vendedor join every other Comercial/Prospectos/Marketing report
 * uses. See api/src-ts/reporting/tareasVencidasRepository.ts.
 */
export interface TareaVencidaRow {
  id_tarea: number;
  tipo_tarea: string | null;
  fecha_inicial: string | null;
  /** The task's own deadline - always in the past for every row this report returns. */
  fecha_final: string | null;
  /** Null (never closed) or earlier than fecha_final. */
  fecha_cierre: string | null;
  nota: string | null;
  activo: boolean;
  id_vendedor: number;
  vendedor: string | null;
  id_prospecto: number;
  madre_completo: string | null;
  padre_completo: string | null;
  telefonos: string | null;
  /** Which CRM it comes from while both run side by side. */
  origen?: 'anterior' | 'nuevo';
  /** New-CRM folio - null for the CRM anterior. */
  folio?: string | null;
  /** Unique across both CRMs (their ids overlap). */
  row_key?: string;
}

export interface TareasVencidasResponse {
  success: true;
  data: TareaVencidaRow[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

/** Distinct (id_vendedor, vendedor) pairs for the Tareas Vencidas vendedor filter dropdown - same
 * duplicate-prone raw Vendedor rows as the Comercial report's own dropdown, deduped the same way
 * client-side (see web/src/utils/comercial.ts's normalizeVendedorName/listVendedores). */
export interface TareaVendedorOption {
  id_vendedor: number;
  vendedor: string | null;
}

export interface TareaVencidaVendedoresResponse {
  success: true;
  data: TareaVendedorOption[];
}

/** One (año, mes, how many matching Tarea rows) bucket - see
 * api/src-ts/reporting/tareasVencidasRepository.ts's getTareasVencidasByMonth. */
export interface TareaVencidaMonthRow {
  anio: number;
  mes: number;
  cantidad: number;
}

/** Same bucket shape, split per vendedor - one row per (vendedor, año, mes) combination actually
 * present (a vendedor/month with zero matching tareas simply has no row). */
export interface TareaVencidaByVendedorMonthRow extends TareaVencidaMonthRow {
  id_vendedor: number;
  vendedor: string | null;
}

export interface TareasVencidasByMonthResponse {
  success: true;
  global: TareaVencidaMonthRow[];
  porVendedor: TareaVencidaByVendedorMonthRow[];
}

/**
 * One row of the "Cuentas" per-contract account/collections detail sheet, reached from the
 * Partidas report. Sourced ENTIRELY from NetSuite, by design - no legacy Cryo.dbo/CryoCell
 * database dependency at all, so every non-null field here is directly verifiable against the
 * live NetSuite account. See the file-level comment in
 * api/src-ts/reporting/cuentasRepository.ts for exactly which column comes from where
 * (zona/estatus_cliente/estatus_cobranza/metal/pago_automatico/no_molestar/referencia_cie all
 * live on the same NetSuite contract record, under its "Clasificadores" tab, confirmed live via
 * SuiteQL - NOT a different custom type).
 *
 * Adeudo total and Pagado Hasta SCU/TCU/ADN come from netsuite_partidas (Adeudo = sum of overdue
 * "Vencido" partidas whose own date has passed; Pagado Hasta = the most recently PAID partida's
 * own date, per service type via custrecord_cryo_servtipo). Interés = sum of
 * custrecord_cryo_interes across every active partida on the contract, no status/date filter
 * (unlike Adeudo, this field is populated across every partida status, not just Vencido). Link
 * Pago = `https://renovaciones.cryo-cell.com.mx/dashboard/{token}`, token =
 * custrecord_nso_token. Teléfono celular (Titular 2) = the same family_members row's
 * custrecord_cryo_telefonocelular - the only phone field that table has (one per family member).
 * Teléfono 1-10 = the titular's own numbered "Teléfono N" custom entity fields on
 * netsuite_customers (confirmed by the user) - plain numbered fields with no attempt at semantic
 * relabeling (no "Cel Mamá"/"Tel Casa" distinction), replacing the old guessed Cryo.dbo-style
 * columns that never had a confirmed source. Field ids are irregular (Teléfono 1/2 carry a
 * doubled "custentitycustentity_" prefix; Teléfono 5 is `custentity3`, an auto-numbered id) - see
 * api/src-ts/reporting/cuentasRepository.ts for the full explanation. Fields typed as always-null
 * here (fp_dx, pagado_hasta_dx) have NO confirmed NetSuite source - see
 * CuentasResponse.unavailableColumns, which the page surfaces as a note instead of silently
 * rendering blank cells that look like real (missing) data. Referencia SAP, SuperPromo and
 * TokenSAT used to be always-null placeholders here too; removed from the report entirely at the
 * user's request.
 */
export interface CuentaRow {
  netsuite_id: string;
  contrato: string | null;
  folio_sistema_anterior: string | null;
  subsidiaria_id: string | null;
  titular_nombre: string | null;
  titular_email: string | null;
  titular_telefono: string | null;
  telefono_1: string | null;
  telefono_2: string | null;
  telefono_3: string | null;
  telefono_4: string | null;
  telefono_5: string | null;
  telefono_6: string | null;
  telefono_7: string | null;
  telefono_8: string | null;
  telefono_9: string | null;
  telefono_10: string | null;
  fecha_nacimiento_confirmada: string | null;
  mes_nacimiento: number | null;
  titular2_nombre: string | null;
  titular2_email: string | null;
  titular2_telefono: string | null;
  numero_anos: number | null;
  adeudo_total: number | null;
  interes: number | null;
  costo_anualidad: number | null;
  tipo_servicio: string | null;
  nombre_hijo: string | null;
  referencia_cie: string | null;
  zona: string | null;
  fp_scu: string | null;
  fp_tcu: string | null;
  fp_dx: null;
  fp_adn: string | null;
  pago_automatico: boolean | null;
  estatus_cliente: string | null;
  estatus_cobranza: string | null;
  metal: string | null;
  link_pago: string | null;
  pagado_hasta_scu: string | null;
  pagado_hasta_tcu: string | null;
  pagado_hasta_dx: null;
  pagado_hasta_adn: string | null;
  dueno: string | null;
  no_molestar: boolean | null;
}

export interface CuentasResponse {
  success: true;
  data: CuentaRow[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  unavailableColumns: Array<{ key: keyof CuentaRow; label: string }>;
}

/**
 * One row of the "Reporte de Notas" report - a NetSuite-native Note attached to a Contrato, date-
 * filtered across EVERY contract (not per-contract like the dossier's Notes tab). Not backed by
 * our synced SQL tables at all - see api/src-ts/reporting/notesReportRepository.ts for why (Notes
 * reject SuiteQL/N-search filtering on their own "attached to" fields in this account), so this
 * always calls NetSuite directly through a RESTlet, same as the per-contract lookup.
 */
export type NotesReportSistema = 'Sistema Anterior' | 'NetSuite';

export interface NotesReportRow {
  contrato: string | null;
  /** The contract's legacy folio (custrecord_cryo_contratosistemaanterior) regardless of which
   * system this row came from - for a "Sistema Anterior" row this is simply its own Folio. */
  folio_sistema_anterior: string | null;
  fecha_creacion: string | null;
  usuario: string | null;
  titulo: string | null;
  nota: string | null;
  /** Which system this note came from - "Sistema Anterior" (pre-NetSuite CryoCell NotasCobranza)
   * or "NetSuite" (NetSuite-native Notes) - confirmed by the user. */
  sistema: NotesReportSistema;
}

/** One renewed service on a Colombia renewal invoice - see
 * api/src-ts/reporting/colombiaRenovacionesRepository.ts for each field's NetSuite source. Dates
 * are "YYYY-MM-DD". */
export interface ColombiaRenovacionRow {
  contrato: string | null;
  titular1_nombre: string | null;
  titular1_cedula: string | null;
  titular2_nombre: string | null;
  /** Always null - NetSuite's family-member record has no cédula field. */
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

export interface ColombiaRenovacionesResponse {
  success: true;
  data: ColombiaRenovacionRow[];
}

export interface NotesReportResponse {
  success: true;
  data: NotesReportRow[];
  /** True when the date range matched more notes than the backend's safety cap could fetch in one
   * request - narrow the range to see the rest. */
  truncated: boolean;
}

/**
 * One row of "Reporte Contratos" - a wide, one-row-per-contract export mirroring a legacy
 * reference spreadsheet's exact column set, sourced entirely from NetSuite. See the file-level
 * comment in api/src-ts/reporting/contratosReportRepository.ts for exactly which column comes
 * from where, and ContratosReportResponse.unavailableColumns for the columns with no confirmed
 * NetSuite source (checked against the full customrecord1184 field list, not merely unchecked).
 */
export interface ContratoReportRow {
  netsuite_id: string;
  contrato: string | null;
  folio_sistema_anterior: string | null;
  fecha_alta: string | null;
  estado_contrato: string | null;
  titular_contrato: string | null;
  especimen: string | null;
  titular2: string | null;
  fecha_nacimiento: string | null;
  fecha_procesamiento: string | null;
  vendedor: string | null;
  cobrador_dueno: string | null;
  scu: boolean;
  estado_sangre: string | null;
  costo_anualidad_sangre: number | null;
  pagado_hasta_sangre: string | null;
  tcu: boolean;
  estado_tejido: string | null;
  costo_anualidad_tejido: number | null;
  pagado_hasta_tejido: string | null;
  medico: string | null;
  telefono_titular: string | null;
  correo_titular: string | null;
  zona: string | null;
  subsidiaria: string | null;
  costo_dx: null;
  costo_adn: number | null;
  costo_placenta: number | null;
  mes_nacimiento: number | null;
  telefono_1: string | null;
  telefono_2: string | null;
  telefono_3: string | null;
  telefono_4: string | null;
  telefono_5: string | null;
  telefono_6: string | null;
  telefono_7: string | null;
  telefono_8: string | null;
  telefono_9: string | null;
  telefono_10: string | null;
  correo_titular2: string | null;
  zona_franquicia: string | null;
  tipo: null;
  razon_social: string | null;
  rfc_fac: string | null;
  dir_fac: string | null;
  col_fac: string | null;
  cp_fac: string | null;
  pais_fac: string | null;
  estado_fac: string | null;
  ciudades_fac: string | null;
  usocfdi: string | null;
  regimen_fiscal: string | null;
  referencia_cie: string | null;
  referencia_sap: string | null;
  zona_franquicia_asociado: string | null;
  token: string | null;
  fecha_venta: null;
  estatus_cliente: string | null;
  estatus_cobranza: string | null;
  metal: string | null;
  pago_automatico: boolean | null;
  /** True = a contract migrated with its opening balance (only anualidades, no processing invoice). */
  saldo_inicial: boolean | null;
  /** The factura inicial fields below are only filled when requested with factura=1. */
  factura_inicial: string | null;
  factura_sin_iva: number | null;
  factura_con_iva: number | null;
  /** Null outside Mexico. */
  docs_completos: boolean | null;
}

export interface ContratosReportResponse {
  success: true;
  data: ContratoReportRow[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  unavailableColumns: Array<{ key: keyof ContratoReportRow; label: string }>;
}

export interface ChargeDomiciledRequest {
  originalPaymentId: string;
  amount: string;
  reference: string;
  subsidiariaId: number;
  contractId: number;
  customerId: number;
  payer: { email: string };
  summary: { description: string };
}

export interface ChargeDomiciledResponse {
  id?: string | number;
  status?: string;
  status_detail?: string;
  authorization_code?: string | number;
  message?: string;
}

/** Response from POST /reports/logistica/ticket - see api/src-ts/reporting/logisticaTicketController.ts. */
export interface LogisticaTicketResponse {
  success: true;
  ticket: string;
  message: string;
}

/** One Mexican contract from GET /reports/logistica/contratos?q= (the Recolección contract picker). */
export interface LogisticaContractOption {
  netsuite_id: string;
  name: string;
  folio_sistema_anterior: string | null;
  estatus: string | null;
  titular_nombre: string | null;
  titular_telefono: string | null;
  padres_nombre: string | null;
  padres_celular: string | null;
  /** Paquete contratado option from its active NetSuite services (SCU, SCU+TCU, ...). */
  paquete: string | null;
  /** Titular's address, one line. */
  domicilio: string | null;
  /** YYYY-MM-DD, from CryoWeb. */
  fecha_probable_parto: string | null;
}

export interface ApiError {
  success: false;
  message: string;
}

export type ApiResult<T> = ApiSuccess<T> | ApiError;

// Monthly collections goals (metas) per Dueño/Cobrador - a month-wide default plus per-employee
// overrides, see api/src-ts/reporting/cobranzaGoalsRepository.ts.
export interface CobranzaGoalPerson {
  employee_id: string;
  nombre: string;
  /** This person's own override for the month, or null when they inherit the month's default. */
  override_amount: number | null;
  /** override_amount ?? default_amount (null when neither is set). */
  goal_amount: number | null;
  /** The agent's incentive esquema this month, or null - see IncentiveScheme. */
  scheme: IncentiveScheme | null;
}

export interface CobranzaGoalExcludedPerson {
  employee_id: string;
  nombre: string;
}

export interface CobranzaGoalsForMonth {
  year: number;
  month: number;
  default_amount: number | null;
  people: CobranzaGoalPerson[];
  /** Permanently left out of goals (every month) - never given a goal, never charted. */
  excluded: CobranzaGoalExcludedPerson[];
  /** The month the exclusions shown were stored for - this month once edited, else the earlier
   * month they're carried over from (null when none were ever set). */
  exclusion_source: { year: number; month: number } | null;
  /** The month the esquemas shown were stored for - this month once configured, else the earlier
   * month they're carried over from (null when none were ever set). */
  scheme_source: { year: number; month: number } | null;
}

export interface CobranzaGoalsResponse {
  success: true;
  data: CobranzaGoalsForMonth;
  can_edit: boolean;
  can_view_all: boolean;
}

// Monthly cobranza incentive configuration - see api/src-ts/reporting/cobranzaIncentivesRepository.ts.
/** Rate columns of the % recuperado tier table (percent values, 1.22 = 1.22%). */
export const INCENTIVE_RATE_COLUMNS = [
  { key: 'rate_ccell', label: 'CCELL' },
  { key: 'rate_bcu', label: 'BCU' },
  { key: 'rate_bscu', label: 'BSCU' },
  { key: 'rate_fcells', label: 'FCELLS' },
  { key: 'rate_gte_ccell', label: 'GTE CCELL' },
  { key: 'rate_sup_bcu', label: 'SUP. BCU' },
  { key: 'rate_sup_fcells', label: 'SUP. FCELLS' },
] as const;

export type IncentiveRateKey = (typeof INCENTIVE_RATE_COLUMNS)[number]['key'];

/** An agent's esquema - one of the tier table's rate columns, or 'proyecto' (paid from the proyecto
 * amount thresholds instead). */
export type IncentiveScheme = 'ccell' | 'bcu' | 'bscu' | 'fcells' | 'gte_ccell' | 'sup_bcu' | 'sup_fcells' | 'proyecto';

export const INCENTIVE_SCHEME_LABELS: Record<IncentiveScheme, string> = {
  ccell: 'CCELL',
  bcu: 'BCU',
  bscu: 'BSCU',
  fcells: 'FCELLS',
  gte_ccell: 'GTE CCELL',
  sup_bcu: 'SUP. BCU',
  sup_fcells: 'SUP. FCELLS',
  proyecto: 'Proyecto',
};

export type CobranzaIncentiveTier = {
  /** Lower bound of % recuperado (70 = 70%) - runs up to the next tier's min_pct. */
  min_pct: number;
  /** "% de incentivo" as captured ("50%", "90 al 100%"...). */
  incentive_label: string | null;
} & Record<IncentiveRateKey, number | null>;

export interface CobranzaProyectoIncentiveTier {
  min_amount: number;
  /** 8.5 = 8.5% */
  rate_pct: number;
}

export interface CobranzaIncentiveConfig {
  year: number;
  month: number;
  tiers: CobranzaIncentiveTier[];
  proyecto_tiers: CobranzaProyectoIncentiveTier[];
}

export interface CobranzaIncentivesResponse {
  success: true;
  data: CobranzaIncentiveConfig;
  /** Latest earlier configured month - only when this month has nothing captured yet. */
  copy_source: CobranzaIncentiveConfig | null;
  can_edit: boolean;
}

/** The Marketing group's Zammad tickets - same buckets/breakdowns as Postventa's (see
 * api/src-ts/reporting/marketingController.ts getMarketingTicketsRoute). cerradosByMonth reuses the
 * resueltos-by-month row shape, counting Cerrado tickets by close date. */
export interface MarketingTicketsResponse {
  success: true;
  summary: PostventaSummary;
  byMonth: PostventaMonthRow[];
  byOwner: PostventaOwnerRow[];
  byAsunto: PostventaAsuntoRow[];
  cerradosByMonth: PostventaResueltoMonthRow[];
}

/** Headcount/HHRR dashboard - anonymized per-employee facts (see getHrEmployeeFacts in
 * api/src-ts/reporting/hrAnalyticsRepository.ts). Dates are yyyy-MM-dd. */
export interface HrEmployeeFact {
  country: string | null;
  gender: string | null;
  brand: string | null;
  department: string | null;
  hire: string | null;
  end: string | null;
  term: 'Voluntario' | 'Involuntario' | 'Mutuo acuerdo' | null;
}

export interface HrIncapacityRow {
  country: string | null;
  year: number;
  days: number;
}

export interface HrEmployeesData {
  employees: HrEmployeeFact[];
  incapacities: HrIncapacityRow[];
}

export interface HrEmployeesResponse {
  success: true;
  data: HrEmployeesData;
}

/** Reporte Asistencia - see api/src-ts/reporting/asistenciaRepository.ts. Times are HH:mm, employee local time. */
export interface AsistenciaDay {
  in: string;
  out: string | null;
  outNextDay: boolean;
  lunchOut: string | null;
  lunchIn: string | null;
  ho: boolean;
  /** Tipo de registro: "Home Office" (remote check type), "Oficina · CryoHoldco" (Sesame office), another check type's name, or "Sin oficina". */
  tipo: string;
  workedMin: number;
  origin: string | null;
}

export interface AsistenciaSchedule {
  name: string;
  start: string | null;
  minutes: number;
}

export interface AsistenciaEmployee {
  id: string;
  name: string;
  dept: string;
  manager: string | null;
}

export interface AsistenciaReport {
  scope: { mode: 'company' | 'team'; managerId: number | null; label: string };
  managers: Array<{ id: number; name: string }>;
  from: string;
  to: string;
  today: string;
  employees: AsistenciaEmployee[];
  days: Record<string, Record<string, AsistenciaDay>>;
  schedules: Record<string, Record<string, AsistenciaSchedule | null>>;
  leave: Record<string, Record<string, string>>;
  dayVolume: Record<string, number>;
}

export interface AsistenciaResponse {
  success: true;
  data: AsistenciaReport;
}

/** Médicos Argentina (api/src-ts/reporting/medicosArgentinaRepository.ts). */
export interface MedicoArContract {
  netsuiteId: string;
  numero: string | null;
  fechaAlta: string;
  cliente: string | null;
  estatus: string;
  vendedor: string | null;
}

export interface MedicoArRow {
  medicoId: string;
  nombre: string;
  cuit: string | null;
  condicionFacturacion: string | null;
  cbu: string | null;
  alias: string | null;
  visitadora: string | null;
  contratos: number;
  tarifa: number;
  total: number;
  contracts: MedicoArContract[];
}

export interface MedicoArMonth {
  month: string;
  medicos: MedicoArRow[];
  totalContratos: number;
  totalPagar: number;
}

export interface MedicosArgentinaReport {
  from: string;
  to: string;
  tarifas: Array<{ min: number; label: string; rate: number }>;
  months: MedicoArMonth[];
}

/** One of the signed-in user's own Logística tickets (GET /reports/logistica/mis-tickets). */
export interface MyLogisticaTicket {
  id: string;
  number: string | null;
  marca: string | null;
  tipo: string | null;
  /** Zammad state as-is: Abierto / En Proceso / Resuelto / Cerrado. */
  estado: string | null;
  estado_resumen: 'nuevo' | 'enProceso' | 'cerrado' | 'resuelto';
  prioridad: string | null;
  responsable: string | null;
  guia: string | null;
  paqueteria: string | null;
  costo_guia: number | null;
  zona: string | null;
  folio: string | null;
  fecha_posible_parto: string | null;
  urgente: boolean;
  creado: string | null;
  actualizado: string | null;
  cerrado: string | null;
}

export interface MyLogisticaTicketsResponse {
  success: true;
  tickets: MyLogisticaTicket[];
  syncedAt: string | null;
}
