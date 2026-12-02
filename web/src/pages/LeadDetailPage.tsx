import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { AppShell } from '../components/layout/AppShell';
import { LoadingState } from '../components/common/LoadingState';
import { ErrorState } from '../components/common/ErrorState';
import { LeadActionModal, type LeadAction } from '../components/crm/LeadActionModals';
import { NewTaskModal, TaskList } from '../components/crm/Tasks';
import { LeadHcCard } from '../components/crm/LeadHcCard';
import { DuplicatesBox, LeadFields } from '../components/crm/LeadForm';
import { leadFormErrors, leadFormFrom, leadInputFrom, useDuplicates, type LeadFormState } from '../components/crm/leadFormState';
import {
  ACTIVE_STAGES,
  CANCELLED_STAGES,
  FUNNEL,
  SEM_LABEL,
  STAGE_CRITERIA,
  STAGE_LABEL,
  STAGE_SCORE,
  fd,
  moveLeadStage,
  semaforo,
  todayLocal,
  updateLead,
  type CrmMeta,
  type LeadDetail,
  type LeadPhone,
  type LeadStage,
} from '../api/crmApi';
import { useCrmMeta, useCrmMutation, useLead } from '../hooks/useCrm';
import { StagePill } from '../components/crm/CrmBits';
import pageStyles from './WorkPlanPage.module.css';
import styles from '../components/crm/crm.module.css';

const STEPS: LeadStage[] = ['lead', 'contacto', 'accion', 'persuasion', 'cierre', 'venta'];

function Phones({ phones }: { phones: LeadPhone[] }) {
  if (!phones.length) return <span className={styles.muted}>—</span>;
  return (
    <span className={styles.contactLinks}>
      {phones.map((p) => (
        <span key={p.telefono} style={{ display: 'block' }}>
          <a href={`tel:${p.telefono}`}>{p.telefono}</a>
          <a href={`https://wa.me/52${p.telefono}`} target="_blank" rel="noopener noreferrer">
            WhatsApp
          </a>
          <span className={styles.muted}>
            {p.tipo}
            {p.principal ? ' · principal' : ''}
          </span>
        </span>
      ))}
    </span>
  );
}

function TitularCard({ title, nombre, correo, ciudad, phones }: { title: string; nombre: string | null; correo: string | null; ciudad: string | null; phones: LeadPhone[] }) {
  return (
    <div className={styles.pcard}>
      <div className={styles.pch}>{title}</div>
      <div className={styles.pcb}>
        {nombre ? (
          <div className={styles.kv}>
            <span>Nombre</span>
            <b>{nombre}</b>
            <span>Teléfonos</span>
            <Phones phones={phones} />
            <span>Correo</span>
            <span>{correo ? <a href={`mailto:${correo}`}>{correo}</a> : '—'}</span>
            <span>Ciudad</span>
            <span>{ciudad ?? '—'}</span>
          </div>
        ) : (
          <span className={styles.muted}>No registrado</span>
        )}
      </div>
    </div>
  );
}

function EditPanel({ lead, meta, onDone }: { lead: LeadDetail; meta: CrmMeta; onDone: () => void }) {
  const [f, setF] = useState<LeadFormState>(() => leadFormFrom(lead));
  const set = (p: Partial<LeadFormState>) => setF((s) => ({ ...s, ...p }));
  const [error, setError] = useState<string | null>(null);
  const dups = useDuplicates(f, lead.id);
  const save = useCrmMutation((token: string | null) => updateLead(token, lead.id, leadInputFrom(f)));
  const blocked = dups.matches.some((m) => m.activo);
  const lockedCanal = (
    <label className={pageStyles.field}>
      <span className={pageStyles.label}>Canal / tipo de canal</span>
      <input className={pageStyles.input} value={`${lead.tipo_canal} · ${lead.canal}`} disabled />
      <span className={styles.muted}>No editable</span>
    </label>
  );
  function submit() {
    const errs = leadFormErrors(f, meta);
    if (errs.length) return setError(`Falta o está mal: ${errs.join(', ')}.`);
    if (blocked) return setError('Esos datos ya están en otro folio abierto (ver arriba).');
    save.mutate(undefined, { onSuccess: onDone, onError: (e) => setError(e instanceof Error ? e.message : 'No se pudo guardar.') });
  }
  return (
    <div className={`${styles.pcard} ${styles.pcardEdit}`}>
      <div className={styles.pch}>Editando prospecto</div>
      <div className={styles.pcb}>
        <LeadFields f={f} set={set} meta={meta} canalSlot={lockedCanal} />
        <DuplicatesBox {...dups} />
        <div className={pageStyles.modalButtons}>
          {error ? <span className={pageStyles.error}>{error}</span> : null}
          <button type="button" className={pageStyles.secondaryButton} onClick={onDone} disabled={save.isPending}>
            Cancelar
          </button>
          <button type="button" className={pageStyles.primaryButton} onClick={submit} disabled={save.isPending || blocked}>
            {save.isPending ? 'Guardando...' : 'Guardar cambios'}
          </button>
        </div>
      </div>
    </div>
  );
}

/** Prospecto en pantalla completa (360): datos, titulares, etapas, acciones y bitácora. */
export function LeadDetailPage() {
  const id = Number(useParams().id);
  const { data, isLoading, isError, error, refetch } = useLead(id);
  const meta = useCrmMeta();
  const [action, setAction] = useState<LeadAction | null>(null);
  const [editing, setEditing] = useState(false);
  const [newTask, setNewTask] = useState(false);
  const [stageError, setStageError] = useState<string | null>(null);
  const move = useCrmMutation((token, etapa: LeadStage) => moveLeadStage(token, id, etapa));
  const today = todayLocal();
  const L = data?.data;
  const rights = data?.rights;

  const crumbs = [
    { label: 'Reportes', to: '/' },
    { label: 'CRM · Prospectos', to: '/crm/leads' },
    { label: L?.folio ?? 'Folio' },
  ];
  if (isLoading || meta.isLoading)
    return (
      <AppShell breadcrumbs={crumbs}>
        <LoadingState label="Cargando folio..." />
      </AppShell>
    );
  if (isError || !L || !meta.data)
    return (
      <AppShell breadcrumbs={crumbs}>
        <ErrorState message={error instanceof Error ? error.message : 'No se pudo cargar el folio.'} onRetry={() => refetch()} />
      </AppShell>
    );

  const m = meta.data;
  const active = ACTIVE_STAGES.includes(L.etapa);
  const pending = L.tasks.filter((t) => t.estado === 'pendiente').sort((a, b) => `${a.fecha}${a.hora}`.localeCompare(`${b.fecha}${b.hora}`));
  const next0 = pending[0];
  const cancelled = CANCELLED_STAGES.includes(L.etapa);
  const fi = FUNNEL.indexOf(L.etapa);
  const prev = fi >= 1 ? FUNNEL[fi - 1] : null;
  const next = fi >= 0 && fi < FUNNEL.length - 1 ? FUNNEL[fi + 1] : null;
  const stepIdx = STEPS.indexOf(L.etapa);
  const s = semaforo(L.fpp, today);
  const dias = Math.round((Date.parse(today) - Date.parse(L.fecha_alta)) / 864e5);
  const doMove = (etapa: LeadStage) => {
    setStageError(null);
    move.mutate(etapa, { onError: (e) => setStageError(e instanceof Error ? e.message : 'No se pudo mover.') });
  };

  return (
    <AppShell breadcrumbs={crumbs}>
      <div className={styles.head}>
        <div className={styles.headTop}>
          <div className={styles.headTitle}>
            <span className={styles.muted}>
              {L.folio} · {L.etapa === 'venta' ? 'Cliente' : L.calificado ? 'Prospecto' : 'Lead'} · {L.servicio}
            </span>
            <h1>{L.t1_nombre}</h1>
          </div>
          <StagePill etapa={L.etapa} />
          {L.calificado && L.etapa !== 'venta' ? <span className={`${styles.pill} ${styles.qual}`}>✓ Calificado</span> : null}
          <Link to="/crm/leads" className={pageStyles.secondaryButton} style={{ textDecoration: 'none' }}>
            ← Prospectos
          </Link>
        </div>
        {cancelled ? (
          <p style={{ margin: '10px 0 0' }}>
            <b>Motivo:</b> {L.motivo}
            {L.motivo_comentario ? ` — ${L.motivo_comentario}` : ''}
          </p>
        ) : (
          <div className={styles.stepper}>
            {STEPS.map((st, i) => (
              <div key={st} className={`${styles.step} ${stepIdx > i ? styles.stepDone : ''} ${stepIdx === i ? styles.stepCur : ''}`} title={STAGE_CRITERIA[st] ?? ''}>
                {STAGE_LABEL[st]}
              </div>
            ))}
          </div>
        )}
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 12.5 }}>
          <span>Score</span>
          <div className={styles.score} style={{ flex: 1 }}>
            <i style={{ width: `${L.score}%` }} />
          </div>
          <b>{L.score}/100</b>
        </div>

        {rights?.work && !editing ? (
          <div className={styles.actions}>
            {L.etapa === 'lead' ? (
              <button type="button" className={pageStyles.primaryButton} onClick={() => setAction('calificar')}>
                ✓ Es calificado
              </button>
            ) : null}
            {prev ? (
              <button type="button" className={pageStyles.secondaryButton} onClick={() => doMove(prev)} disabled={move.isPending}>
                ‹ {STAGE_LABEL[prev]}
              </button>
            ) : null}
            {next ? (
              <button type="button" className={pageStyles.primaryButton} onClick={() => doMove(next)} disabled={move.isPending} title={`${STAGE_CRITERIA[next]} · score ${STAGE_SCORE[next]}`}>
                Avanzar a {STAGE_LABEL[next]} ({STAGE_SCORE[next]}) ›
              </button>
            ) : null}
            {L.etapa === 'cierre' ? (
              <button type="button" className={pageStyles.secondaryButton} disabled title="Convertir a venta llega en el módulo de contratos (M6)">
                Convertir a venta (próximamente)
              </button>
            ) : null}
            {active || L.etapa === 'venta' ? (
              <button type="button" className={pageStyles.secondaryButton} onClick={() => setEditing(true)}>
                Editar prospecto
              </button>
            ) : null}
            {rights.assign && active ? (
              <button type="button" className={pageStyles.secondaryButton} onClick={() => setAction('reasignar')}>
                Reasignar
              </button>
            ) : null}
            {active ? (
              <button type="button" className={pageStyles.dangerButton} onClick={() => setAction('cancelar')}>
                Cancelar folio
              </button>
            ) : null}
            {cancelled ? (
              <button type="button" className={pageStyles.primaryButton} onClick={() => setAction('reactivar')}>
                ↺ Reactivar {L.calificado ? '(vuelve a Contacto)' : '(vuelve a Lead)'}
              </button>
            ) : null}
            {stageError ? <span className={pageStyles.error}>{stageError}</span> : null}
          </div>
        ) : null}
        {rights && !rights.work ? <p className={styles.muted} style={{ marginTop: 8 }}>Solo lectura: lo capturaste tú, pero ya no está en tu cartera.</p> : null}
      </div>

      <div className={styles.grid360}>
        <div className={styles.col}>
          {editing ? (
            <EditPanel lead={L} meta={m} onDone={() => setEditing(false)} />
          ) : (
            <>
              <div className={styles.pcard}>
                <div className={styles.pch}>Prospecto</div>
                <div className={styles.pcb}>
                  <div className={styles.kv}>
                    {L.fpp ? (
                      <>
                        <span>FPP</span>
                        <span>
                          <i className={`${styles.dot} ${styles[`sem_${s}`]}`} />
                          {fd(L.fpp)} · <span className={styles.muted}>{SEM_LABEL[s]}</span>
                        </span>
                      </>
                    ) : (
                      <>
                        <span>Fecha de registro</span>
                        <span>
                          <i className={`${styles.dot} ${styles.sem_na}`} />
                          {fd(L.fecha_alta)} <span className={styles.muted}>({L.servicio}: sin FPP)</span>
                        </span>
                      </>
                    )}
                    <span>Servicio</span>
                    <span>{L.servicio}</span>
                    <span>Canal / tipo</span>
                    <span>
                      {L.canal} · {L.tipo_canal}
                      <span className={styles.lock}>fijo</span>
                    </span>
                    <span>Médico</span>
                    <span>{L.medico_nombre ?? '—'}</span>
                    <span>Asistente</span>
                    <span>{L.asistente ?? '—'}</span>
                    <span>Referido por</span>
                    <span>{L.referido ?? '—'}</span>
                    <span>Asesor</span>
                    <span>{L.owner_nombre ?? <span className={`${styles.pill} ${styles.st_cierre}`}>Bandeja Callcenter</span>}</span>
                    <span>Registró</span>
                    <span>
                      {L.created_by_name ?? L.created_by_email ?? '—'} · {fd(L.fecha_alta)}
                    </span>
                    {L.notas ? (
                      <>
                        <span>Notas</span>
                        <span style={{ whiteSpace: 'pre-wrap' }}>{L.notas}</span>
                      </>
                    ) : null}
                  </div>
                </div>
              </div>
              <TitularCard title="Titular 1 · Madre" nombre={L.t1_nombre} correo={L.t1_correo} ciudad={L.t1_ciudad} phones={L.phones.filter((p) => p.titular === 't1')} />
              <TitularCard title="Titular 2 · Padre" nombre={L.t2_nombre} correo={L.t2_correo} ciudad={L.t2_ciudad} phones={L.phones.filter((p) => p.titular === 't2')} />
              <LeadHcCard lead={L} canWork={Boolean(rights?.work)} />
            </>
          )}
        </div>
        <div className={styles.col}>
          <div className={styles.pcard}>
            <div className={styles.pch}>Seguimiento de venta</div>
            <div className={styles.pcb}>
              <div className={styles.kv}>
                <span>Estatus</span>
                <span>{active ? 'Abierto' : L.etapa === 'venta' ? 'Venta' : 'Cerrado'}</span>
                <span>Etapa</span>
                <span>
                  <StagePill etapa={L.etapa} /> · score {L.score}
                </span>
                <span>Captación</span>
                <span>
                  {fd(L.fecha_alta)} · hace {dias} día(s)
                </span>
                <span>Próximo contacto</span>
                <span className={next0?.vencida ? styles.overText : undefined}>
                  {next0 ? `${next0.tipo} · ${fd(next0.fecha)} ${next0.hora}${next0.vencida ? ' · VENCIDA' : ''}` : active ? <span className={styles.overText}>Sin tarea</span> : '—'}
                </span>
                <span>Tareas pendientes</span>
                <span>{pending.length}</span>
              </div>
            </div>
          </div>
          <div className={styles.pcard}>
            <div className={styles.pch}>
              <span>Seguimientos ({L.tasks.length})</span>
              {rights?.work && active ? (
                <button type="button" className={pageStyles.primaryButton} onClick={() => setNewTask(true)}>
                  + Tarea
                </button>
              ) : null}
            </div>
            <div className={styles.pcb}>
              {active && !pending.length ? <p className={styles.overText} style={{ marginTop: 0 }}>Este folio no tiene tarea pendiente.</p> : null}
              <TaskList tasks={L.tasks} showLead={false} showOwner empty="Sin tareas." />
            </div>
          </div>
          <div className={styles.pcard}>
            <div className={styles.pch}>Historial de etapas</div>
            <div className={styles.pcb}>
              {L.history.map((h, i) => (
                <div className={styles.log} key={i}>
                  <b>{h.etapa_from ? `${STAGE_LABEL[h.etapa_from]} → ${STAGE_LABEL[h.etapa_to]}` : `Alta en ${STAGE_LABEL[h.etapa_to]}`}</b>
                  <div className={styles.muted}>
                    {h.created_at} · {h.by_email ?? '—'}
                  </div>
                </div>
              ))}
            </div>
          </div>
          <details className={styles.pcard} open>
            <summary className={styles.pch} style={{ cursor: 'pointer' }}>
              Bitácora ({L.log.length})
            </summary>
            <div className={styles.pcb}>
              {L.log.map((e) => (
                <div className={styles.log} key={e.id}>
                  <b>{e.action}</b>
                  {e.detail ? ` · ${e.detail}` : ''}
                  <div className={styles.muted}>
                    {e.created_at} · {e.user_name ?? e.user_email ?? '—'}
                  </div>
                </div>
              ))}
            </div>
          </details>
        </div>
      </div>

      {newTask && L ? <NewTaskModal leadId={L.id} folio={L.folio} meta={m} defaultOwner={L.owner_vendedor_id} onClose={() => setNewTask(false)} /> : null}
      {action ? <LeadActionModal action={action} lead={L} meta={m} onClose={() => setAction(null)} /> : null}
    </AppShell>
  );
}
