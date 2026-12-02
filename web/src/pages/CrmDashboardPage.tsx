import { Link } from 'react-router-dom';
import { AppShell } from '../components/layout/AppShell';
import { LeadsDashboardSection } from '../components/crm/LeadsDashboardSection';
import { useCrmMeta } from '../hooks/useCrm';
import headStyles from './CommissionsPage.module.css';

/** CRM · Dashboard de leads for the caller's own scope (vendedor / gerente's team / everyone). */
export function CrmDashboardPage() {
  const meta = useCrmMeta();
  const scope = meta.data?.scope;
  return (
    <AppShell breadcrumbs={[{ label: 'Reportes', to: '/' }, { label: 'CRM · Prospectos', to: '/crm/leads' }, { label: 'Dashboard' }]}>
      <div className={headStyles.heading}>
        <div>
          <h1 className={headStyles.title}>Dashboard de leads</h1>
          <p className={headStyles.subtitle}>
            {scope === 'all' ? 'Toda la empresa' : scope === 'team' ? 'Tú y tu equipo' : 'Tus leads'} · incluye el CRM anterior y el nuevo mientras conviven.
          </p>
        </div>
        <div className={headStyles.actions}>
          <Link to="/crm/leads" className={headStyles.actionButton}>
            Prospectos
          </Link>
          <Link to="/crm/tareas" className={headStyles.actionButton}>
            Tareas
          </Link>
          <Link to="/crm/calendario" className={headStyles.actionButton}>
            Calendario
          </Link>
          <Link to="/crm/metas" className={headStyles.actionButton}>
            Metas
          </Link>
        </div>
      </div>
      <LeadsDashboardSection kind="crm" />
    </AppShell>
  );
}
