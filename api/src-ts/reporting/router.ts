import type { NextFunction, Request, Response } from 'express';
import { Router } from 'express';
import { UnauthorizedError } from 'express-jwt';
import { MulterError } from 'multer';
import { buildEntraAuthMiddleware } from './auth/entraAuth';
import { buildPermissionsMiddleware } from './auth/permissionsMiddleware';
import { exportEntityRows, getEntityRowDetail, getPartidaAnalytics, listEntitySummaries, listEntityRows, listSubsidiaryOptions } from './controller';
import { listPricing, listUsers, updatePricingDiscount, updateUserPermissions, listPeopleforceManagersRoute } from './adminController';
import {
  getCommissionsExportRoute,
  getCommissionsPdfRoute,
  getCommissionsReportRoute,
  getContractDossierRoute,
  getEstadoCuentaPdfRoute,
  getContractNetSuiteNotesRoute,
  getContractNotasRoute,
} from './contractReportsController';
import { listVendedorOptionsRoute, updateContractRoute } from './contractEditController';
import {
  deleteCommissionTierRoute,
  setCommissionTierMetaRoute,
  listCommissionTiersRoute,
  listEmployeeLevelsRoute,
  updateEmployeeLevelRoute,
  upsertCommissionTierRoute,
} from './commissionLevelsController';
import {
  cloneWorkPlanRoute,
  createWorkPlanActivityRoute,
  deleteWorkPlanActivityRoute,
  exportWorkPlanRoute,
  exportWorkPlanTeamRoute,
  getVisitSignatureRoute,
  getWorkPlanPdfRoute,
  getWorkPlanRoute,
  getWorkPlanTeamRoute,
  getTeamGoalsRoute,
  registerVisitRoute,
  saveWorkPlanGoalsRoute,
  saveWorkPlanHeaderRoute,
  searchWorkPlanCatalogRoute,
  setWorkPlanActivityStateRoute,
  setWorkPlanApprovalRoute,
  updateWorkPlanActivityRoute,
} from './salesWorkPlanController';
import {
  assignLeadsRoute,
  cancelLeadRoute,
  checkDuplicatesRoute,
  createLeadRoute,
  exportLeadsRoute,
  getCrmMetaRoute,
  getLeadRoute,
  listLeadsRoute,
  moveLeadStageRoute,
  qualifyLeadRoute,
  reactivateLeadRoute,
  searchCrmMedicosRoute,
  updateLeadRoute,
} from './crmLeadsController';
import { createTaskRoute, finishTaskRoute, getAlertsRoute, getCalendarRoute, getTaskBoardRoute } from './crmTasksController';
import { getComercialDashboardLeadsRoute, getComercialDashboardRoute, getCrmDashboardLeadsRoute, getCrmDashboardRoute } from './crmDashboardController';
import { createHcLinkRoute, getHcFormRoute, getHcSignatureRoute, getLeadHcRoute, saveLeadHcRoute } from './crmClinicalHistoryController';
import { chargeDomiciledRoute } from './paymentsChargeController';
import { chargeDomiciliacionRoute, exportDomiciliacionRoute, getDomiciliacionRoute } from './domiciliacionController';
import { getAsistenciaRoute, getVacacionesRoute } from './asistenciaController';
import { getHrAnalyticsRoute, getHrDailyRoute, getHrEmployeesRoute, getHrLeaveRoute, getHrSummaryRoute } from './hrController';
import { createLogisticaTicketRoute, logisticaUpload } from './logisticaTicketController';
import { searchLogisticaContractsRoute } from './logisticaContractSearch';
import {
  exportLogisticaTicketsRoute,
  getLogisticaReportOptionsRoute,
  getLogisticaReportRoute,
  listLogisticaTicketsRoute,
  listMyLogisticaTicketsRoute,
} from './logisticaReportController';
import { exportProspectosRoute, listProspectosRoute } from './prospectosController';
import {
  exportMarketingLeadsRoute,
  getMarketingInputsRoute,
  getMarketingReportRoute,
  getMarketingTicketsRoute,
  listMarketingLeadsRoute,
  saveMarketingInputsRoute,
} from './marketingController';
import { getComercialReportRoute, getVentasRoute } from './comercialController';
import {
  exportTareasVencidasRoute,
  getTareasVencidasByMonthRoute,
  listTareaVencidaVendedoresRoute,
  listTareasVencidasRoute,
} from './tareasVencidasController';
import { exportCuentasRoute, listCuentasRoute } from './cuentasController';
import {
  exportCobranzaCommissionsRoute,
  getCobranzaCommissionsRoute,
  getCobranzaGoalsRoute,
  setCobranzaGoalDefaultRoute,
  setCobranzaGoalExclusionRoute,
  setCobranzaGoalOverrideRoute,
  setCobranzaAgentSchemeRoute,
  getCobranzaIncentivesRoute,
  saveCobranzaIncentivesRoute,
} from './cobranzaCommissionsController';
import { exportNotesReportRoute, listNotesReportRoute } from './notesReportController';
import { exportColombiaRenovacionesRoute, listColombiaRenovacionesRoute } from './colombiaRenovacionesController';
import { exportMedicosArgentinaRoute, getMedicosArgentinaRoute } from './medicosArgentinaController';
import {
  areaIdentitiesRoute,
  exportAreaCommissionsRoute,
  getAreaCommissionsRoute,
  saveAreaBudgetRoute,
  saveAreaIndicatorRoute,
  saveAreaMemberRoute,
  saveAreaValuesRoute,
} from './areaCommissionsController';
import { exportContratosReportRoute, listContratosReportRoute } from './contratosReportController';
import {
  exportPostventaRoute,
  getPostventaByAsuntoRoute,
  getPostventaByMonthRoute,
  getPostventaByOwnerRoute,
  getPostventaResueltosByMonthRoute,
  getPostventaSummaryRoute,
  listPostventaOwnersRoute,
  listPostventaTicketsRoute,
} from './postventaController';
import { getAdministracionReportRoute, getAnualidadesFlujoRoute, getAnualidadesRoute } from './administracionController';
import { getZammadTicketsByMonthRoute } from './zammadTicketsAnalyticsController';
import {
  exportReembolsosRoute,
  getReembolsosByCausaRoute,
  getReembolsosByMonthRoute,
  getReembolsosCerradosByMonthRoute,
  listReembolsoEmpresasRoute,
  listReembolsosRoute,
} from './reembolsosController';

/**
 * Assembles the read-only reporting API router: Entra ID access-token auth
 * on every route, the endpoints described in the reporting API contract
 * (entity summaries, subsidiary filter options, paged rows, single-row detail),
 * and a JSON-error translator for express-jwt's UnauthorizedError so callers
 * always get `{ success: false, message }` instead of express-jwt's default
 * HTML error page.
 *
 * Building this (via buildEntraAuthMiddleware -> getAzureAdConfig) throws if
 * AZURE_AD.TENANT_ID/CLIENT_ID aren't configured yet; server.js wraps the
 * call to this function in a try/catch so that's non-fatal to the rest of
 * the app.
 */
export function buildReportingRouter(): Router {
  const router = Router();

  router.use(buildEntraAuthMiddleware());
  // Runs after auth so req.auditUser.oid is available; loads req.permissions (deny-all if the
  // signed-in user has no report_user_permissions row) for the route handlers below to enforce.
  router.use(buildPermissionsMiddleware());

  router.get('/entities', listEntitySummaries);
  // Must be registered before /:entity/:id, or that route would swallow "admin" as an entity key
  // and "users" as an id value.
  router.get('/admin/users', listUsers);
  router.patch('/admin/users/:oid', updateUserPermissions);
  router.get('/admin/peopleforce-managers', listPeopleforceManagersRoute);
  router.get('/admin/pricing', listPricing);
  router.patch('/admin/pricing/:id', updatePricingDiscount);
  // Must be registered before /:entity/:id, or that route would swallow "commissions"/"vendedores" as an id value.
  router.get('/contracts/commissions', getCommissionsReportRoute);
  router.get('/contracts/commissions/export', getCommissionsExportRoute);
  router.get('/contracts/commissions/pdf', getCommissionsPdfRoute);
  router.get('/contracts/vendedores', listVendedorOptionsRoute);
  router.get('/contracts/:id/dossier', getContractDossierRoute);
  router.get('/contracts/:id/estado-cuenta', getEstadoCuentaPdfRoute);
  router.get('/contracts/:id/notas', getContractNotasRoute);
  router.get('/contracts/:id/netsuite-notes', getContractNetSuiteNotesRoute);
  // PATCH on a distinct HTTP method from every GET route above, so no ordering concern here -
  // edits custrecord_cryo_contratosistemaanterior and/or custrecord_cryo_vendedor and pushes them
  // to NetSuite (see contractEditController.ts).
  router.patch('/contracts/:id', updateContractRoute);
  // Must be registered before /:entity/:id, or that route would swallow "charge-domiciled" as an id value.
  router.post('/payments/charge-domiciled', chargeDomiciledRoute);
  router.get('/cobranza/domiciliacion', getDomiciliacionRoute);
  router.get('/cobranza/domiciliacion/export', exportDomiciliacionRoute);
  router.post('/cobranza/domiciliacion/charge', chargeDomiciliacionRoute);
  // Must be registered before /:entity/:id, or that route would swallow "commission-levels" as an id value.
  router.get('/commission-levels/employees', listEmployeeLevelsRoute);
  router.patch('/commission-levels/employees/:id', updateEmployeeLevelRoute);
  router.get('/commission-levels/tiers', listCommissionTiersRoute);
  router.post('/commission-levels/tiers', upsertCommissionTierRoute);
  router.delete('/commission-levels/tiers/:id', deleteCommissionTierRoute);
  router.put('/commission-levels/tiers/:id/meta', setCommissionTierMetaRoute);
  // Plan de trabajo (vendedores' monthly visit/event plan) - bespoke, app-owned tables. Must be
  // registered before /:entity/:id, or that route would swallow "work-plans" as an entity key.
  router.get('/work-plans', getWorkPlanRoute);
  router.put('/work-plans/header', saveWorkPlanHeaderRoute);
  router.post('/work-plans/activities', createWorkPlanActivityRoute);
  router.put('/work-plans/activities/:id', updateWorkPlanActivityRoute);
  router.delete('/work-plans/activities/:id', deleteWorkPlanActivityRoute);
  router.post('/work-plans/clone', cloneWorkPlanRoute);
  router.get('/work-plans/pdf', getWorkPlanPdfRoute);
  router.get('/work-plans/catalog/:catalog', searchWorkPlanCatalogRoute);
  router.get('/work-plans/team', getWorkPlanTeamRoute);
  router.get('/work-plans/team/export', exportWorkPlanTeamRoute);
  router.get('/work-plans/export', exportWorkPlanRoute);
  router.put('/work-plans/goals', saveWorkPlanGoalsRoute);
  router.put('/work-plans/approval', setWorkPlanApprovalRoute);
  router.put('/work-plans/activities/:id/estado', setWorkPlanActivityStateRoute);
  router.post('/work-plans/visits', registerVisitRoute);
  router.get('/work-plans/visits/:id/firma', getVisitSignatureRoute);
  // CRM leads (M2) - app-owned tables. Must be registered before /:entity/:id as well.
  router.get('/crm/meta', getCrmMetaRoute);
  router.get('/crm/catalog/medicos', searchCrmMedicosRoute);
  router.get('/crm/leads', listLeadsRoute);
  router.get('/crm/leads/export', exportLeadsRoute);
  router.post('/crm/leads/duplicates', checkDuplicatesRoute);
  router.post('/crm/leads/assign', assignLeadsRoute);
  router.post('/crm/leads', createLeadRoute);
  router.get('/crm/leads/:id', getLeadRoute);
  router.put('/crm/leads/:id', updateLeadRoute);
  router.post('/crm/leads/:id/calificar', qualifyLeadRoute);
  router.post('/crm/leads/:id/etapa', moveLeadStageRoute);
  router.post('/crm/leads/:id/cancelar', cancelLeadRoute);
  router.post('/crm/leads/:id/reactivar', reactivateLeadRoute);
  router.post('/crm/leads/:id/tasks', createTaskRoute);
  router.get('/crm/tasks', getTaskBoardRoute);
  router.post('/crm/tasks/:id/finish', finishTaskRoute);
  router.get('/crm/calendar', getCalendarRoute);
  router.get('/crm/alerts', getAlertsRoute);
  router.get('/crm/dashboard', getCrmDashboardRoute);
  router.get('/crm/dashboard/leads', getCrmDashboardLeadsRoute);
  router.get('/crm/metas', getTeamGoalsRoute);
  router.get('/crm/hc/form', getHcFormRoute);
  router.get('/crm/leads/:id/hc', getLeadHcRoute);
  router.put('/crm/leads/:id/hc/:titular', saveLeadHcRoute);
  router.post('/crm/leads/:id/hc/:titular/link', createHcLinkRoute);
  router.get('/crm/leads/:id/hc/:titular/firma', getHcSignatureRoute);
  // HR Report is a bespoke, admin-only, feature (PeopleForce employees, synced
  // into peopleforce_employees) - not part of the generic entity registry, so these must be registered before
  // /:entity/analytics, or that route would swallow "hr" as an entity key and 404 (it isn't a
  // registered ReportEntityKey).
  router.get('/hr/summary', getHrSummaryRoute);
  router.get('/hr/analytics', getHrAnalyticsRoute);
  router.get('/hr/leave', getHrLeaveRoute);
  router.get('/hr/daily', getHrDailyRoute);
  router.get('/hr/employees', getHrEmployeesRoute);
  router.get('/asistencia/vacaciones', getVacacionesRoute);
  router.get('/asistencia', getAsistenciaRoute);
  // Logística ticket form (Zammad) - open to any signed-in user, no allowedEntities gate. Must be
  // registered before /:entity/export, or that route would swallow "logistica" as an entity key.
  router.post('/logistica/ticket', logisticaUpload.array('attachment', 10), createLogisticaTicketRoute);
  router.get('/logistica/contratos', searchLogisticaContractsRoute);
  // The signed-in user's own Logística tickets (status, guía, paquetería) - open to everyone, like the form.
  router.get('/logistica/mis-tickets', listMyLogisticaTicketsRoute);
  // Reporte de tickets de Logística - unlike the form, gated by the 'logistica_reporte' grant.
  router.get('/logistica/reporte', getLogisticaReportRoute);
  router.get('/logistica/reporte/opciones', getLogisticaReportOptionsRoute);
  router.get('/logistica/reporte/tickets', listLogisticaTicketsRoute);
  router.get('/logistica/reporte/export', exportLogisticaTicketsRoute);
  // Prospectos (legacy Cryo.dbo CRM lead funnel) is likewise bespoke, not a generic ENTITY_REGISTRY
  // entity - must be registered before /:entity/export, or that route would swallow "prospectos" as
  // an entity key and 404 (it isn't a registered ReportEntityKey).
  router.get('/prospectos', listProspectosRoute);
  router.get('/prospectos/export', exportProspectosRoute);
  // Reporte de Marketing (sales-by-month online/offline split + prospecto qualification funnel,
  // built on the same Prospecto data as /prospectos) - likewise bespoke, must be registered before
  // /:entity/export, or that route would swallow "marketing" as an entity key and 404.
  router.get('/marketing', getMarketingReportRoute);
  router.get('/marketing/inputs', getMarketingInputsRoute);
  router.put('/marketing/inputs', saveMarketingInputsRoute);
  router.get('/marketing/tickets', getMarketingTicketsRoute);
  router.get('/marketing/leads', listMarketingLeadsRoute);
  router.get('/marketing/leads/export', exportMarketingLeadsRoute);
  // Comercial (tareas-per-prospecto distribution, global and per vendedor) - built on the same
  // Prospecto data as /prospectos - likewise bespoke, must be registered before /:entity/export,
  // or that route would swallow "comercial" as an entity key and 404.
  router.get('/comercial/dashboard', getComercialDashboardRoute);
  router.get('/comercial/dashboard/leads', getComercialDashboardLeadsRoute);
  router.get('/comercial', getComercialReportRoute);
  router.get('/comercial/ventas', getVentasRoute);
  // Tareas Vencidas (overdue, never-properly-closed Tarea rows - FechaInicial < today AND
  // (FechaCierre IS NULL OR FechaCierre < FechaInicial)) - a Comercial sub-report, same Prospecto/
  // Lead/Vendedor join. Must be registered before /:entity/:id, or that route would swallow
  // "comercial" as an entity key and "tareas-vencidas" as an id value.
  router.get('/comercial/tareas-vencidas', listTareasVencidasRoute);
  router.get('/comercial/tareas-vencidas/vendedores', listTareaVencidaVendedoresRoute);
  router.get('/comercial/tareas-vencidas/export', exportTareasVencidasRoute);
  router.get('/comercial/tareas-vencidas/by-month', getTareasVencidasByMonthRoute);
  // Cuentas (per-contract account/collections detail, reached from the Partidas report) is
  // likewise bespoke, not a generic ENTITY_REGISTRY entity - must be registered before
  // /:entity/export, or that route would swallow "cuentas" as an entity key and 404.
  router.get('/cuentas', listCuentasRoute);
  router.get('/cuentas/export', exportCuentasRoute);
  // Cobranza Commissions (which partidas got paid this month, grouped by contract/año - reached
  // from the Partidas report) is likewise bespoke, not a generic ENTITY_REGISTRY entity - must be
  // registered before /:entity/export, or that route would swallow "cobranza-comisiones" as an
  // entity key and 404.
  router.get('/cobranza-comisiones', getCobranzaCommissionsRoute);
  router.get('/cobranza-comisiones/export', exportCobranzaCommissionsRoute);
  router.get('/cobranza-comisiones/metas', getCobranzaGoalsRoute);
  router.put('/cobranza-comisiones/metas/default', setCobranzaGoalDefaultRoute);
  router.put('/cobranza-comisiones/metas/employees/:id', setCobranzaGoalOverrideRoute);
  router.put('/cobranza-comisiones/metas/employees/:id/exclusion', setCobranzaGoalExclusionRoute);
  router.put('/cobranza-comisiones/metas/employees/:id/esquema', setCobranzaAgentSchemeRoute);
  router.get('/cobranza-comisiones/incentivos', getCobranzaIncentivesRoute);
  router.put('/cobranza-comisiones/incentivos', saveCobranzaIncentivesRoute);
  // Reporte de Notas (NetSuite-native Notes across every contract, date-filtered) is likewise
  // bespoke, not a generic ENTITY_REGISTRY entity - must be registered before /:entity/export, or
  // that route would swallow "notas" as an entity key and 404.
  router.get('/notas', listNotesReportRoute);
  router.get('/notas/export', exportNotesReportRoute);
  // Renovaciones Colombia (live NetSuite query, date-filtered) - bespoke, same reason as /notas.
  router.get('/colombia-renovaciones', listColombiaRenovacionesRoute);
  router.get('/colombia-renovaciones/export', exportColombiaRenovacionesRoute);
  // Comisiones por área (Post Venta, Call Center...) - bespoke, before /:entity/export.
  router.get('/area-commissions', getAreaCommissionsRoute);
  router.get('/area-commissions/export', exportAreaCommissionsRoute);
  router.get('/area-commissions/identities', areaIdentitiesRoute);
  router.put('/area-commissions/budget', saveAreaBudgetRoute);
  router.post('/area-commissions/members', saveAreaMemberRoute);
  router.put('/area-commissions/members/:id', saveAreaMemberRoute);
  router.put('/area-commissions/members/:id/values', saveAreaValuesRoute);
  router.post('/area-commissions/indicators', saveAreaIndicatorRoute);
  router.put('/area-commissions/indicators/:id', saveAreaIndicatorRoute);
  router.get('/medicos-argentina', getMedicosArgentinaRoute);
  router.get('/medicos-argentina/export', exportMedicosArgentinaRoute);
  // Reporte Contratos (wide per-contract export mirroring a legacy reference spreadsheet) is
  // likewise bespoke, not a generic ENTITY_REGISTRY entity - must be registered before
  // /:entity/export, or that route would swallow "contratos-report" as an entity key and 404.
  router.get('/contratos-report', listContratosReportRoute);
  router.get('/contratos-report/export', exportContratosReportRoute);
  // Postventa status tiles (zammad_tickets, "Postventa" group only) is likewise bespoke, not a
  // generic ENTITY_REGISTRY entity - must be registered before /:entity/export, or that route
  // would swallow "postventa" as an entity key and 404.
  // Reporte Administración ('administracion' grant) - before /:entity/:id like every bespoke report.
  router.get('/administracion', getAdministracionReportRoute);
  router.get('/administracion/anualidades', getAnualidadesRoute);
  router.get('/administracion/anualidades/flujo', getAnualidadesFlujoRoute);
  router.get('/postventa/summary', getPostventaSummaryRoute);
  router.get('/postventa/owners', listPostventaOwnersRoute);
  router.get('/postventa/by-month', getPostventaByMonthRoute);
  router.get('/postventa/by-asunto', getPostventaByAsuntoRoute);
  router.get('/postventa/by-owner', getPostventaByOwnerRoute);
  router.get('/postventa/resueltos-by-month', getPostventaResueltosByMonthRoute);
  // Reembolsos (Cryo.dbo.ControlReembolsos cash-refund workflow) lives under the Postventa page
  // too, same 'postventa' grant - must be registered before /:entity/:id, or that route would
  // swallow "postventa" as an entity key and "reembolsos" as an id value.
  router.get('/postventa/reembolsos/empresas', listReembolsoEmpresasRoute);
  router.get('/postventa/reembolsos/by-month', getReembolsosByMonthRoute);
  router.get('/postventa/reembolsos/by-causa', getReembolsosByCausaRoute);
  router.get('/postventa/reembolsos/cerrados-by-month', getReembolsosCerradosByMonthRoute);
  router.get('/postventa/reembolsos/export', exportReembolsosRoute);
  router.get('/postventa/reembolsos', listReembolsosRoute);
  router.get('/postventa/tickets', listPostventaTicketsRoute);
  router.get('/postventa/export', exportPostventaRoute);
  // Zammad Tickets by-month chart (all groups - the generic entity's own "Ver gráficos" view, see
  // ReportPage.tsx) - must be registered before /:entity/:id, or that route would swallow
  // "zammad-tickets" as an entity key and "by-month" as an id value.
  router.get('/zammad-tickets/by-month', getZammadTicketsByMonthRoute);
  // Must be registered before /:entity/:id, or that route would swallow "subsidiaries"/"analytics"/"export" as an id value.
  router.get('/:entity/subsidiaries', listSubsidiaryOptions);
  router.get('/:entity/analytics', getPartidaAnalytics);
  router.get('/:entity/export', exportEntityRows);
  router.get('/:entity/:id', getEntityRowDetail);
  router.get('/:entity', listEntityRows);

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  router.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (err instanceof UnauthorizedError) {
      res.status(401).json({ success: false, message: err.message || 'Invalid or missing access token.' });
      return;
    }
    if (err instanceof MulterError) {
      const message = err.code === 'LIMIT_FILE_SIZE' ? 'Cada archivo adjunto debe pesar 10 MB o menos.' : err.message;
      res.status(400).json({ success: false, message });
      return;
    }
    next(err);
  });

  return router;
}
