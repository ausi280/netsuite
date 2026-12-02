import type { SyncEntityName } from '../config/types';

/**
 * The read-only reporting entities exposed at /api/reports/:entity. Kebab-case
 * to match REST path conventions; each maps to one netsuite_* table via
 * entityRegistry.ts.
 */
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
 * (each backed by ENTITY_REGISTRY, with generic list/detail/CSV routes) plus 'hr' and
 * 'prospectos', which are gated the same way but aren't generic paginated tables (see
 * hrAnalyticsRepository.ts / prospectosRepository.ts) so they have no ENTITY_REGISTRY entry of
 * their own - 'prospectos' pulls from the legacy Cryo.dbo database, not a synced netsuite_* table.
 * 'commissions' is different again: it's not a standalone grant, but an ADDITIONAL gate on top of
 * 'contracts' - having 'contracts' alone no longer shows every vendedor's commissions, it only
 * does once 'commissions' is granted too (see isCommissionsFullAccessAllowed in
 * contractReportsController.ts). A 'commissions'-only grant with no 'contracts' does nothing.
 * 'commissions_amounts' is a THIRD, further gate on top of both - without it, a full-access caller
 * still sees every vendedor/contract/Docs Completos status, but every dollar figure is nulled out
 * server-side (see redactCommissionAmounts in commissionsRepository.ts) - for someone reviewing/
 * approving paperwork completeness who shouldn't see commission amounts. Never affects a
 * self-vendedor viewing their own commissions - they always see their own real amounts.
 * 'tareas_vencidas' is its own standalone grant (same shape as 'hr'/'prospectos', NOT an
 * additional gate on top of 'prospectos') for the Tareas Vencidas sub-report embedded in the
 * Comercial page - see tareasVencidasController.ts.
 * 'cobranza_commissions' is likewise its own standalone grant (same shape as 'hr'/'prospectos'/
 * 'tareas_vencidas', NOT an additional gate on top of 'partidas') for the Cobranza Commissions
 * sub-report reached from the Partidas report - see cobranzaCommissionsController.ts.
 * 'cobranza_goals' is a further gate on top of 'cobranza_commissions' - it lets the caller capture
 * (edit) the monthly Dueño/Cobrador goals; without it, goals are view-only. See
 * isCobranzaGoalsEditAllowed in cobranzaCommissionsController.ts.
 * 'marketing_inputs' is a further gate on top of 'prospectos' - it lets the caller capture the
 * Reporte de Marketing's monthly inversión digital and funnel metas; without it they're view-only.
 * See marketingController.ts.
 * 'postventa' is likewise its own standalone grant for the bespoke Postventa status-tiles report
 * (new/en proceso/cerrado/resuelto counts over zammad_tickets, group "Postventa" only) - NOT an
 * additional gate on top of 'zammad-tickets', which is the separate, generic Zammad Tickets table
 * view (every group) - see postventaController.ts.
 * 'administracion' is its own standalone grant for the Reporte Administración (storage counts and
 * abandonment from NetSuite servicios) - see administracionController.ts.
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
  /** Médicos Argentina - doctors' monthly fees with their bank data (see medicosArgentinaController.ts). */
  | 'medicos_argentina'
  /** Comisiones por área (Post Venta, Call Center...): people, indicadores, budget and $ ganado (see areaCommissionsController.ts). */
  | 'comisiones_areas'
  | 'asistencia'
  /** CRM (Callcenter): see every lead and the Callcenter queue, assign / reassign / withdraw leads - without a gerente's metas / approval powers (see commercialScope.ts). */
  | 'crm_all';

export interface SortConfig {
  column: string;
  dir: 'asc' | 'desc';
}

/**
 * Describes one reporting entity's read shape. `sortableColumns` and
 * `searchableColumns` are allow-lists — the only place request-supplied
 * column names are validated against, so no query-param value ever reaches
 * SQL unescaped/unchecked.
 */
export interface EntityConfig {
  key: ReportEntityKey;
  table: string;
  idColumn: string;
  /** null for entities that don't have a corresponding sync watermark row. */
  syncEntityName: SyncEntityName | null;
  label: string;
  listColumns: string[];
  sortableColumns: string[];
  searchableColumns: string[];
  defaultSort: SortConfig;
  /** Column holding the NetSuite subsidiary internal id, when this entity has one synced. */
  subsidiaryColumn?: string;
}

export interface Paginated<T> {
  data: T[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export interface EntitySummary {
  key: ReportEntityKey;
  label: string;
  rowCount: number;
  lastSyncedAt: string | null;
  lastRunStatus: string | null;
}
