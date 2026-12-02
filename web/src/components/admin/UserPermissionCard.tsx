import { useEffect, useState } from 'react';
import type { AdminUserSummary, PeopleforceManager } from '../../api/types';
import type { PermissionKey } from '../../api/types';
import { entityColumns, entityOrder } from '../../config/entityColumns';
import { KNOWN_SUBSIDIARY_IDS, subsidiaryLabel } from '../../config/subsidiaries';
import { useUpdateUserPermissions } from '../../hooks/useAdminUsers';
import styles from './UserPermissionCard.module.css';

interface UserPermissionCardProps {
  user: AdminUserSummary;
  /** PeopleForce employees with active reports - options for the boss link. */
  managers: PeopleforceManager[];
}

function toggle<T>(list: T[], value: T): T[] {
  return list.includes(value) ? list.filter((v) => v !== value) : [...list, value];
}

/** What the Asistencia scope will be for this user, in plain words. */
function bossHint(email: string | null, linkedId: number | null, managers: PeopleforceManager[]): string {
  if (linkedId !== null) {
    const m = managers.find((x) => x.id === linkedId);
    return m ? `Verá a las ${m.reports} personas a cargo de ${m.name} (y sus equipos).` : 'Ese empleado ya no tiene personas activas a cargo.';
  }
  const auto = email ? managers.find((x) => x.email?.toLowerCase() === email.toLowerCase()) : undefined;
  return auto
    ? `Detectado por email: jefe de ${auto.reports} personas.`
    : 'Su email no es jefe en PeopleForce. Si sí lo es (con otro email), selecciónalo arriba.';
}

const dateFormatter = new Intl.DateTimeFormat('es-MX', { year: 'numeric', month: 'short', day: '2-digit' });

/** One user's editable permission card: admin toggle + entity/subsidiary checklists, saved on demand. */
export function UserPermissionCard({ user, managers }: UserPermissionCardProps) {
  const [isAdmin, setIsAdmin] = useState(user.isAdmin);
  const [entities, setEntities] = useState<PermissionKey[]>(user.allowedEntities);
  const [subsidiaries, setSubsidiaries] = useState<string[]>(user.allowedSubsidiaries);
  const [peopleforceId, setPeopleforceId] = useState<number | null>(user.peopleforceId);
  const [justSaved, setJustSaved] = useState(false);

  const mutation = useUpdateUserPermissions();

  // Resync local edit state if the server data changes underneath us (e.g. another admin edited it).
  useEffect(() => {
    setIsAdmin(user.isAdmin);
    setEntities(user.allowedEntities);
    setSubsidiaries(user.allowedSubsidiaries);
    setPeopleforceId(user.peopleforceId);
  }, [user.isAdmin, user.allowedEntities, user.allowedSubsidiaries, user.peopleforceId]);

  const isDirty =
    isAdmin !== user.isAdmin ||
    peopleforceId !== user.peopleforceId ||
    entities.length !== user.allowedEntities.length ||
    entities.some((e) => !user.allowedEntities.includes(e)) ||
    subsidiaries.length !== user.allowedSubsidiaries.length ||
    subsidiaries.some((s) => !user.allowedSubsidiaries.includes(s));

  function handleSave() {
    setJustSaved(false);
    mutation.mutate(
      { oid: user.oid, update: { isAdmin, allowedEntities: entities, allowedSubsidiaries: subsidiaries, peopleforceId } },
      { onSuccess: () => setJustSaved(true) },
    );
  }

  return (
    <div className={styles.card}>
      <div className={styles.header}>
        <span className={styles.name}>{user.displayName || '(sin nombre)'}</span>
        <span className={styles.email}>{user.email || user.oid}</span>
      </div>
      <p className={styles.meta}>Registrado el {dateFormatter.format(new Date(user.createdAt))}</p>

      <label className={styles.adminRow}>
        <input type="checkbox" checked={isAdmin} onChange={(event) => setIsAdmin(event.target.checked)} />
        <span className={styles.adminLabel}>Super administrador</span>
        <span className={styles.adminHint}>(ve todo, ignora las listas de abajo)</span>
      </label>

      <div className={`${styles.sections} ${isAdmin ? styles.sectionsDisabled : ''}`}>
        <div>
          <p className={styles.sectionTitle}>Reportes permitidos</p>
          <div className={styles.checkList}>
            {entityOrder.map((key) => (
              <label className={styles.checkItem} key={key}>
                <input type="checkbox" checked={entities.includes(key)} onChange={() => setEntities((prev) => toggle(prev, key))} />
                {entityColumns[key].label}
              </label>
            ))}
            <label className={styles.checkItem}>
              <input type="checkbox" checked={entities.includes('hr')} onChange={() => setEntities((prev) => toggle(prev, 'hr'))} />
              HR Report
            </label>
            <label className={styles.checkItem}>
              <input
                type="checkbox"
                checked={entities.includes('prospectos')}
                onChange={() => setEntities((prev) => toggle(prev, 'prospectos'))}
              />
              Prospectos
            </label>
            <label className={styles.checkItem}>
              <input
                type="checkbox"
                checked={entities.includes('commissions')}
                onChange={() => setEntities((prev) => toggle(prev, 'commissions'))}
              />
              Comisiones (todos los vendedores - requiere Contratos)
            </label>
            <label className={styles.checkItem}>
              <input
                type="checkbox"
                checked={entities.includes('commissions_amounts')}
                onChange={() => setEntities((prev) => toggle(prev, 'commissions_amounts'))}
              />
              Comisiones - ver montos (requiere Comisiones; sin esto, ve todo excepto los montos)
            </label>
            <label className={styles.checkItem}>
              <input
                type="checkbox"
                checked={entities.includes('tareas_vencidas')}
                onChange={() => setEntities((prev) => toggle(prev, 'tareas_vencidas'))}
              />
              Tareas Vencidas (sección del Reporte Comercial)
            </label>
            <label className={styles.checkItem}>
              <input
                type="checkbox"
                checked={entities.includes('cobranza_commissions')}
                onChange={() => setEntities((prev) => toggle(prev, 'cobranza_commissions'))}
              />
              Comisiones de Cobranza (sección del Reporte Partidas)
            </label>
            <label className={styles.checkItem}>
              <input
                type="checkbox"
                checked={entities.includes('cobranza_goals')}
                onChange={() => setEntities((prev) => toggle(prev, 'cobranza_goals'))}
              />
              Capturar metas de cobranza (requiere Comisiones de Cobranza)
            </label>
            <label className={styles.checkItem}>
              <input
                type="checkbox"
                checked={entities.includes('marketing_inputs')}
                onChange={() => setEntities((prev) => toggle(prev, 'marketing_inputs'))}
              />
              Capturar inversión y metas de Marketing (requiere Prospectos)
            </label>
            <label className={styles.checkItem}>
              <input
                type="checkbox"
                checked={entities.includes('postventa')}
                onChange={() => setEntities((prev) => toggle(prev, 'postventa'))}
              />
              Postventa (reporte de tickets por estatus)
            </label>
            <label className={styles.checkItem}>
              <input
                type="checkbox"
                checked={entities.includes('logistica_reporte')}
                onChange={() => setEntities((prev) => toggle(prev, 'logistica_reporte'))}
              />
              Logística (reporte de tickets por estatus)
            </label>
            <label className={styles.checkItem}>
              <input
                type="checkbox"
                checked={entities.includes('administracion')}
                onChange={() => setEntities((prev) => toggle(prev, 'administracion'))}
              />
              Reporte Administración (almacenamiento y abandonos)
            </label>
            <label className={styles.checkItem}>
              <input
                type="checkbox"
                checked={entities.includes('medicos_argentina')}
                onChange={() => setEntities((prev) => toggle(prev, 'medicos_argentina'))}
              />
              Médicos Argentina (pagos a médicos, incluye CBU y datos fiscales)
            </label>
            <label className={styles.checkItem}>
              <input
                type="checkbox"
                checked={entities.includes('comisiones_areas')}
                onChange={() => setEntities((prev) => toggle(prev, 'comisiones_areas'))}
              />
              Comisiones por área (Post Venta, Call Center: indicadores y $ ganado)
            </label>
            <label className={styles.checkItem}>
              <input
                type="checkbox"
                checked={entities.includes('asistencia')}
                onChange={() => setEntities((prev) => toggle(prev, 'asistencia'))}
              />
              Reporte Asistencia - toda la empresa (los jefes ya ven a su equipo sin permiso)
            </label>
            <label className={styles.checkItem}>
              <input type="checkbox" checked={entities.includes('crm_all')} onChange={() => setEntities((prev) => toggle(prev, 'crm_all'))} />
              CRM Callcenter - ver todos los leads y la bandeja, asignar y retirar leads (vendedores y gerentes ya ven lo suyo sin permiso)
            </label>
          </div>
        </div>
        <div>
          <p className={styles.sectionTitle}>Subsidiarias permitidas</p>
          <div className={styles.checkList}>
            {KNOWN_SUBSIDIARY_IDS.map((id) => (
              <label className={styles.checkItem} key={id}>
                <input type="checkbox" checked={subsidiaries.includes(id)} onChange={() => setSubsidiaries((prev) => toggle(prev, id))} />
                {subsidiaryLabel(id)}
              </label>
            ))}
          </div>
        </div>
      </div>

      <div className={styles.bossRow}>
        <p className={styles.sectionTitle}>Jefe en PeopleForce (Reporte Asistencia - ve a su equipo)</p>
        <select
          className={styles.bossSelect}
          value={peopleforceId ?? ''}
          onChange={(event) => setPeopleforceId(event.target.value === '' ? null : Number(event.target.value))}
        >
          <option value="">Automático (por email de inicio de sesión)</option>
          {peopleforceId !== null && !managers.some((m) => m.id === peopleforceId) ? (
            <option value={peopleforceId}>Empleado #{peopleforceId} (ya no tiene equipo activo)</option>
          ) : null}
          {managers.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name} · {m.country ?? '—'} · {m.reports} a cargo · {m.email ?? 'sin email'}
            </option>
          ))}
        </select>
        <span className={styles.bossHint}>{bossHint(user.email, peopleforceId, managers)}</span>
      </div>

      <div className={styles.footer}>
        <button type="button" className={styles.saveButton} onClick={handleSave} disabled={!isDirty || mutation.isPending}>
          {mutation.isPending ? 'Guardando...' : 'Guardar'}
        </button>
        {justSaved && !isDirty ? <span className={styles.savedNote}>Guardado ✓</span> : null}
        {mutation.isError ? (
          <span className={styles.errorNote}>{mutation.error instanceof Error ? mutation.error.message : 'No se pudo guardar.'}</span>
        ) : null}
      </div>
    </div>
  );
}
