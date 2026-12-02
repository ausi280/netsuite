import { Suspense, lazy } from 'react';
import { AnimatePresence } from 'framer-motion';
import { Route, Routes, useLocation } from 'react-router-dom';
import { RequireAuth } from './auth/RequireAuth';
import { PageTransition } from './components/common/PageTransition';
import { LoadingState } from './components/common/LoadingState';
import { LoginPage } from './pages/LoginPage';
import { DashboardPage } from './pages/DashboardPage';
import { ReportPage } from './pages/ReportPage';
import { ReportDetailPage } from './pages/ReportDetailPage';
import { AdminUsersPage } from './pages/AdminUsersPage';
import { AdminPricingPage } from './pages/AdminPricingPage';
import { DomiciliacionPage } from './pages/DomiciliacionPage';
import { CommissionsPage } from './pages/CommissionsPage';
import { ProspectosPage } from './pages/ProspectosPage';
import { CuentasPage } from './pages/CuentasPage';
import { CobranzaCommissionsPage } from './pages/CobranzaCommissionsPage';
import { CobranzaGoalsPage } from './pages/CobranzaGoalsPage';
import { CobranzaIncentivesPage } from './pages/CobranzaIncentivesPage';
import { PostventaReportPage } from './pages/PostventaReportPage';
import { LogisticaReportPage } from './pages/LogisticaReportPage';
import { NotasReportPage } from './pages/NotasReportPage';
import { ColombiaRenovacionesPage } from './pages/ColombiaRenovacionesPage';
import { ContratosReportPage } from './pages/ContratosReportPage';
import { CommissionLevelsPage } from './pages/CommissionLevelsPage';
import { PaymentsHistoryPage } from './pages/PaymentsHistoryPage';
import { WorkPlanPage } from './pages/WorkPlanPage';
import { LeadsPage } from './pages/LeadsPage';
import { LeadDetailPage } from './pages/LeadDetailPage';
import { CrmTasksPage } from './pages/CrmTasksPage';
import { CrmCalendarPage } from './pages/CrmCalendarPage';
import { CrmDashboardPage } from './pages/CrmDashboardPage';
import { CrmMetasPage } from './pages/CrmMetasPage';
import { PublicHcPage } from './pages/PublicHcPage';
import { NotFoundPage } from './pages/NotFoundPage';

// recharts is a sizeable dependency only needed on these chart pages - lazy-loading it keeps the
// rest of the app's initial bundle lean for everyone who never opens them.
const PartidaAnalyticsPage = lazy(() =>
  import('./pages/PartidaAnalyticsPage').then((m) => ({ default: m.PartidaAnalyticsPage }))
);
const ZammadTicketsAnalyticsPage = lazy(() =>
  import('./pages/ZammadTicketsAnalyticsPage').then((m) => ({ default: m.ZammadTicketsAnalyticsPage }))
);
const MedicosArgentinaPage = lazy(() => import('./pages/MedicosArgentinaPage').then((m) => ({ default: m.MedicosArgentinaPage })));
const AreaCommissionsPage = lazy(() => import('./pages/AreaCommissionsPage').then((m) => ({ default: m.AreaCommissionsPage })));
const HrReportPage = lazy(() => import('./pages/HrReportPage').then((m) => ({ default: m.HrReportPage })));
const MarketingReportPage = lazy(() => import('./pages/MarketingReportPage').then((m) => ({ default: m.MarketingReportPage })));
const MarketingInputsPage = lazy(() => import('./pages/MarketingInputsPage').then((m) => ({ default: m.MarketingInputsPage })));
const ComercialReportPage = lazy(() => import('./pages/ComercialReportPage').then((m) => ({ default: m.ComercialReportPage })));
const AdministracionReportPage = lazy(() =>
  import('./pages/AdministracionReportPage').then((m) => ({ default: m.AdministracionReportPage }))
);
const LogisticaTicketPage = lazy(() => import('./pages/LogisticaTicketPage').then((m) => ({ default: m.LogisticaTicketPage })));

export function App() {
  const location = useLocation();

  return (
    <AnimatePresence mode="wait">
      <Routes location={location} key={location.pathname}>
        <Route
          path="/login"
          element={
            <PageTransition>
              <LoginPage />
            </PageTransition>
          }
        />
        {/* Public - the client's one-time historia clínica link, no sign-in. */}
        <Route path="/hc/:token" element={<PublicHcPage />} />
        <Route
          path="/"
          element={
            <RequireAuth>
              <PageTransition>
                <DashboardPage />
              </PageTransition>
            </RequireAuth>
          }
        />
        <Route
          path="/reports/:entityKey"
          element={
            <RequireAuth>
              <PageTransition>
                <ReportPage />
              </PageTransition>
            </RequireAuth>
          }
        />
        <Route
          path="/reports/partidas/graphs"
          element={
            <RequireAuth>
              <PageTransition>
                <Suspense fallback={<LoadingState label="Cargando gráficos..." />}>
                  <PartidaAnalyticsPage />
                </Suspense>
              </PageTransition>
            </RequireAuth>
          }
        />
        <Route
          path="/reports/zammad-tickets/graphs"
          element={
            <RequireAuth>
              <PageTransition>
                <Suspense fallback={<LoadingState label="Cargando gráficos..." />}>
                  <ZammadTicketsAnalyticsPage />
                </Suspense>
              </PageTransition>
            </RequireAuth>
          }
        />
        <Route
          path="/reports/contracts/commissions"
          element={
            <RequireAuth>
              <PageTransition>
                <CommissionsPage />
              </PageTransition>
            </RequireAuth>
          }
        />
        <Route
          path="/crm/leads"
          element={
            <RequireAuth>
              <PageTransition>
                <LeadsPage />
              </PageTransition>
            </RequireAuth>
          }
        />
        <Route
          path="/crm/metas"
          element={
            <RequireAuth>
              <PageTransition>
                <CrmMetasPage />
              </PageTransition>
            </RequireAuth>
          }
        />
        <Route
          path="/crm/dashboard"
          element={
            <RequireAuth>
              <PageTransition>
                <CrmDashboardPage />
              </PageTransition>
            </RequireAuth>
          }
        />
        <Route
          path="/crm/tareas"
          element={
            <RequireAuth>
              <PageTransition>
                <CrmTasksPage />
              </PageTransition>
            </RequireAuth>
          }
        />
        <Route
          path="/crm/calendario"
          element={
            <RequireAuth>
              <PageTransition>
                <CrmCalendarPage />
              </PageTransition>
            </RequireAuth>
          }
        />
        <Route
          path="/crm/leads/:id"
          element={
            <RequireAuth>
              <PageTransition>
                <LeadDetailPage />
              </PageTransition>
            </RequireAuth>
          }
        />
        <Route
          path="/reports/plan-trabajo"
          element={
            <RequireAuth>
              <PageTransition>
                <WorkPlanPage />
              </PageTransition>
            </RequireAuth>
          }
        />
        <Route
          path="/reports/notas"
          element={
            <RequireAuth>
              <PageTransition>
                <NotasReportPage />
              </PageTransition>
            </RequireAuth>
          }
        />
        <Route
          path="/reports/colombia-renovaciones"
          element={
            <RequireAuth>
              <PageTransition>
                <ColombiaRenovacionesPage />
              </PageTransition>
            </RequireAuth>
          }
        />
        <Route
          path="/reports/contratos-report"
          element={
            <RequireAuth>
              <PageTransition>
                <ContratosReportPage />
              </PageTransition>
            </RequireAuth>
          }
        />
        <Route
          path="/reports/cuentas"
          element={
            <RequireAuth>
              <PageTransition>
                <CuentasPage />
              </PageTransition>
            </RequireAuth>
          }
        />
        <Route
          path="/reports/cobranza-domiciliacion"
          element={
            <RequireAuth>
              <PageTransition>
                <DomiciliacionPage />
              </PageTransition>
            </RequireAuth>
          }
        />
        <Route
          path="/reports/cobranza-comisiones"
          element={
            <RequireAuth>
              <PageTransition>
                <CobranzaCommissionsPage />
              </PageTransition>
            </RequireAuth>
          }
        />
        <Route
          path="/reports/cobranza-comisiones/metas"
          element={
            <RequireAuth>
              <PageTransition>
                <CobranzaGoalsPage />
              </PageTransition>
            </RequireAuth>
          }
        />
        <Route
          path="/reports/cobranza-comisiones/incentivos"
          element={
            <RequireAuth>
              <PageTransition>
                <CobranzaIncentivesPage />
              </PageTransition>
            </RequireAuth>
          }
        />
        <Route
          path="/reports/postventa"
          element={
            <RequireAuth>
              <PageTransition>
                <PostventaReportPage />
              </PageTransition>
            </RequireAuth>
          }
        />
        <Route
          path="/reports/prospectos"
          element={
            <RequireAuth>
              <PageTransition>
                <ProspectosPage />
              </PageTransition>
            </RequireAuth>
          }
        />
        <Route
          path="/reports/marketing"
          element={
            <RequireAuth>
              <PageTransition>
                <Suspense fallback={<LoadingState label="Cargando reporte de marketing..." />}>
                  <MarketingReportPage />
                </Suspense>
              </PageTransition>
            </RequireAuth>
          }
        />
        <Route
          path="/reports/marketing/captura"
          element={
            <RequireAuth>
              <PageTransition>
                <Suspense fallback={<LoadingState label="Cargando..." />}>
                  <MarketingInputsPage />
                </Suspense>
              </PageTransition>
            </RequireAuth>
          }
        />
        <Route
          path="/reports/comercial"
          element={
            <RequireAuth>
              <PageTransition>
                <Suspense fallback={<LoadingState label="Cargando reporte comercial..." />}>
                  <ComercialReportPage />
                </Suspense>
              </PageTransition>
            </RequireAuth>
          }
        />
        <Route
          path="/reports/contracts/commission-levels"
          element={
            <RequireAuth>
              <PageTransition>
                <CommissionLevelsPage />
              </PageTransition>
            </RequireAuth>
          }
        />
        <Route
          path="/reports/hr"
          element={
            <RequireAuth>
              <PageTransition>
                <Suspense fallback={<LoadingState label="Cargando HR Report..." />}>
                  <HrReportPage />
                </Suspense>
              </PageTransition>
            </RequireAuth>
          }
        />
        <Route
          path="/reports/logistica/reporte"
          element={
            <RequireAuth>
              <PageTransition>
                <LogisticaReportPage />
              </PageTransition>
            </RequireAuth>
          }
        />
        <Route
          path="/reports/logistica"
          element={
            <RequireAuth>
              <PageTransition>
                <Suspense fallback={<LoadingState label="Cargando..." />}>
                  <LogisticaTicketPage />
                </Suspense>
              </PageTransition>
            </RequireAuth>
          }
        />
        <Route
          path="/reports/comisiones-areas"
          element={
            <RequireAuth>
              <PageTransition>
                <Suspense fallback={<LoadingState label="Cargando..." />}>
                  <AreaCommissionsPage />
                </Suspense>
              </PageTransition>
            </RequireAuth>
          }
        />
        <Route
          path="/reports/medicos-argentina"
          element={
            <RequireAuth>
              <PageTransition>
                <Suspense fallback={<LoadingState label="Cargando..." />}>
                  <MedicosArgentinaPage />
                </Suspense>
              </PageTransition>
            </RequireAuth>
          }
        />
        <Route
          path="/reports/administracion"
          element={
            <RequireAuth>
              <PageTransition>
                <Suspense fallback={<LoadingState label="Cargando..." />}>
                  <AdministracionReportPage />
                </Suspense>
              </PageTransition>
            </RequireAuth>
          }
        />
        <Route
          path="/reports/payments"
          element={
            <RequireAuth>
              <PageTransition>
                <PaymentsHistoryPage />
              </PageTransition>
            </RequireAuth>
          }
        />
        <Route
          path="/admin/users"
          element={
            <RequireAuth>
              <PageTransition>
                <AdminUsersPage />
              </PageTransition>
            </RequireAuth>
          }
        />
        <Route
          path="/admin/pricing"
          element={
            <RequireAuth>
              <PageTransition>
                <AdminPricingPage />
              </PageTransition>
            </RequireAuth>
          }
        />
        <Route
          path="/reports/:entityKey/:id"
          element={
            <RequireAuth>
              <PageTransition>
                <ReportDetailPage />
              </PageTransition>
            </RequireAuth>
          }
        />
        <Route
          path="*"
          element={
            <PageTransition>
              <NotFoundPage />
            </PageTransition>
          }
        />
      </Routes>
    </AnimatePresence>
  );
}
