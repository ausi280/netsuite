import { AppShell } from '../components/layout/AppShell';
import { TileGrid } from '../components/tiles/TileGrid';
import { LoadingState } from '../components/common/LoadingState';
import { ErrorState } from '../components/common/ErrorState';
import { useEntities } from '../hooks/useEntities';
import styles from './DashboardPage.module.css';

export function DashboardPage() {
  const { data, isLoading, isError, error, refetch } = useEntities();
  const entities = data?.entities;
  const canAccessHr = data?.canAccessHr;
  const canAccessCommissions = data?.canAccessCommissions;
  const canAccessProspectos = data?.canAccessProspectos;
  const canAccessPostventa = data?.canAccessPostventa;
  const canAccessCobranzaCommissions = data?.canAccessCobranzaCommissions;

  return (
    <AppShell>
      <div className={styles.heading}>
        <h1 className={styles.title}>Reportes</h1>
        <p className={styles.subtitle}>Datos sincronizados desde NetSuite, agrupados por entidad.</p>
      </div>
      {isLoading ? <LoadingState label="Cargando entidades..." /> : null}
      {isError ? (
        <ErrorState
          message={error instanceof Error ? error.message : 'No se pudieron cargar las entidades.'}
          onRetry={() => refetch()}
        />
      ) : null}
      {!isLoading && !isError && entities ? (
        // The Logística tile is always shown (no allowedEntities gate), so TileGrid always has at
        // least one tile - no "no entidades" empty state to fall back to any more.
        <TileGrid
          entities={entities}
          canAccessHr={canAccessHr}
          canAccessCommissions={canAccessCommissions}
          canAccessWorkPlan={data?.canAccessWorkPlan}
          canAccessCrm={data?.canAccessCrm}
          canAccessProspectos={canAccessProspectos}
          canAccessPostventa={canAccessPostventa}
          canAccessCobranzaCommissions={canAccessCobranzaCommissions}
          canAccessAdministracion={data?.canAccessAdministracion}
          canAccessMedicosArgentina={data?.canAccessMedicosArgentina}
          canAccessAreaCommissions={data?.canAccessAreaCommissions}
          canAccessAsistencia={data?.canAccessAsistencia}
          canAccessDomiciliacion={data?.canAccessDomiciliacion}
        />
      ) : null}
    </AppShell>
  );
}
