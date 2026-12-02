import { useState } from 'react';
import type { WorkPlan, WorkPlanMetaProgress } from '../../api/types';
import type { WorkPlanTarget } from '../../api/reportsApi';
import { useSaveWorkPlanGoals, useSaveWorkPlanHeader } from '../../hooks/useWorkPlan';
import pageStyles from '../../pages/WorkPlanPage.module.css';
import { MONTH_NAMES, expectedPace, money, overallPercent, paceTone, percent, type PaceTone } from './progress';
import styles from './workplan.module.css';

const TONE: Record<PaceTone, string> = { good: styles.good, warn: styles.warn, bad: styles.bad, none: styles.none };

export function ProgressRing({ pct, tone, size = 96 }: { pct: number | null; tone: PaceTone; size?: number }) {
  const r = 42;
  const c = 2 * Math.PI * r;
  const v = Math.min(pct ?? 0, 100);
  return (
    <svg viewBox="0 0 100 100" width={size} height={size} role="img" aria-label={pct === null ? 'Sin dato' : `${pct}%`}>
      <circle cx="50" cy="50" r={r} fill="none" strokeWidth="10" className={styles.ringTrack} />
      <circle
        cx="50"
        cy="50"
        r={r}
        fill="none"
        strokeWidth="10"
        strokeLinecap="round"
        strokeDasharray={`${(c * v) / 100} ${c}`}
        transform="rotate(-90 50 50)"
        className={TONE[tone]}
      />
      <text x="50" y="57" textAnchor="middle" fontSize="21" fontWeight="700" className={styles.ringText}>
        {pct === null ? '—' : `${pct}%`}
      </text>
    </svg>
  );
}

function Meter({ label, p, pace, format, extra }: { label: string; p: WorkPlanMetaProgress; pace: number; format: (n: number) => string; extra?: string }) {
  const pct = percent(p);
  return (
    <div className={styles.ring}>
      <ProgressRing pct={pct} tone={paceTone(pct, pace)} />
      <span className={styles.ringLabel}>{label}</span>
      <span className={styles.ringValue}>
        {p.real === null ? 'Sin dato' : <b>{format(p.real)}</b>}
        {p.meta !== null ? ` de ${format(p.meta)}` : ' · sin meta'}
      </span>
      {extra ? <span className={styles.muted}>{extra}</span> : null}
    </div>
  );
}

/**
 * Metas vs real for the month (visitas, prospectos, venta CORE / Genética), against the pace the
 * month should be at by today, plus how many visits are planned vs the meta. A gerente also sets
 * the visitas / prospectos metas here.
 */
export function WorkPlanProgressCard({ plan, today, canManage, target }: { plan: WorkPlan; today: string; canManage: boolean; target: WorkPlanTarget }) {
  const pace = expectedPace(plan.year, plan.month, today);
  const isCurrent = today.startsWith(`${plan.year}-${String(plan.month).padStart(2, '0')}`);
  const overall = overallPercent(plan.progress);
  const v = plan.progress.visitas;
  const metaV = v.meta ?? 0;
  const max = Math.max(metaV, v.planeadas, v.real ?? 0, 1);
  const faltan = metaV - v.planeadas;
  const [editing, setEditing] = useState(false);

  return (
    <section className={pageStyles.card}>
      <MonthGoal plan={plan} canManage={canManage} target={target} />
      <div className={styles.headline}>
        <div>
          <div className={styles.eyebrow}>
            Cumplimiento · {MONTH_NAMES[plan.month - 1]} {plan.year}
          </div>
          <div className={`${styles.big} ${TONE[paceTone(overall, pace || 100)]}`}>{overall === null ? '—' : `${overall}%`}</div>
          <div className={styles.muted}>
            {isCurrent ? (
              <>
                Ritmo esperado hoy: <b>{pace}%</b> del mes
              </>
            ) : pace === 0 ? (
              'Mes por venir: el avance empieza a contar el día 1.'
            ) : (
              'Mes cerrado.'
            )}
          </div>
        </div>
        <div className={styles.muted} style={{ textAlign: 'right' }}>
          {plan.goal ? (
            <>
              Metas vigentes desde {MONTH_NAMES[plan.goal.desde_month - 1].toLowerCase()} {plan.goal.desde_year}
              {plan.goal.set_by ? (
                <>
                  <br />
                  por {plan.goal.set_by}
                </>
              ) : null}
            </>
          ) : (
            'Sin metas de visitas / prospectos asignadas.'
          )}
          {canManage && !editing ? (
            <div style={{ marginTop: 6 }}>
              <button type="button" className={pageStyles.secondaryButton} onClick={() => setEditing(true)}>
                {plan.goal ? 'Cambiar metas' : 'Asignar metas'}
              </button>
            </div>
          ) : null}
        </div>
      </div>

      <div className={styles.rings}>
        <Meter label="Visitas médicas" p={v} pace={pace} format={String} extra={`${v.planeadas} planeadas`} />
        <Meter label="Prospectos" p={plan.progress.prospectos} pace={pace} format={String} />
        <Meter label="Venta CORE" p={plan.progress.venta_core} pace={pace} format={money} />
        <Meter label="Venta Genética" p={plan.progress.venta_genetica} pace={pace} format={money} />
        <Meter label="Venta en unidades" p={plan.progress.venta_unidades} pace={pace} format={String} />
      </div>
      <div className={styles.muted} style={{ marginTop: 10 }}>
        Venta CORE · facturado general (incluye multianuales, sin IVA):{' '}
        <b>{plan.progress.venta_core_facturado.real === null ? 'sin dato' : money(plan.progress.venta_core_facturado.real)}</b>
      </div>

      {v.meta !== null ? (
        <>
          <div className={styles.muted} style={{ marginTop: 14 }}>
            Visitas planeadas <b>{v.planeadas}</b> · realizadas <b>{v.real ?? 0}</b> · meta <b>{metaV}</b>
          </div>
          <div className={styles.planBar} aria-hidden="true">
            <i className={styles.planBarPlanned} style={{ width: `${(v.planeadas / max) * 100}%` }} />
            <i className={styles.planBarDone} style={{ width: `${((v.real ?? 0) / max) * 100}%` }} />
            <span className={styles.planBarMeta} style={{ left: `calc(${(metaV / max) * 100}% - 1px)` }} title="Meta" />
          </div>
          <div className={styles.muted} style={{ marginTop: 4 }}>
            Barra clara = planeado · verde = realizado · línea = meta
          </div>
          {faltan > 0 ? (
            <div className={styles.alert}>Faltan {faltan} visitas por planear para cubrir la meta.</div>
          ) : (
            <div className={styles.ok}>✓ El plan cubre la meta de visitas.</div>
          )}
        </>
      ) : null}
      {!plan.legacy_ok ? <p className={pageStyles.hint}>No se pudo leer el CRM anterior: prospectos y venta aparecen "sin dato" por ahora.</p> : null}
      <p className={pageStyles.hint}>
        Visitas = registradas con firma y ubicación. Prospectos y venta salen del CRM anterior y del Reporte Comercial (la venta CORE se actualiza hasta el cierre del mes anterior). Venta meta = escalón del nivel marcado como meta en Niveles de comisión; meta y real sin IVA, y en CORE solo el procesamiento (sin anualidades adelantadas).
      </p>

      {editing ? <GoalEditor plan={plan} target={target} onDone={() => setEditing(false)} /> : null}
    </section>
  );
}

/** "Objetivo del mes": a free title the gerencia writes for the month; the vendedor only reads it. */
function MonthGoal({ plan, canManage, target }: { plan: WorkPlan; canManage: boolean; target: WorkPlanTarget }) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(plan.titulo ?? '');
  const save = useSaveWorkPlanHeader();
  if (!plan.titulo && !canManage) return null;

  function submit() {
    save.mutate({ target, input: { puesto: plan.puesto, objetivos: plan.objetivos, titulo: text.trim() || null } }, { onSuccess: () => setEditing(false) });
  }

  return (
    <div className={styles.monthGoal}>
      <div style={{ flex: '1 1 320px', minWidth: 0 }}>
        <div className={styles.eyebrow}>Objetivo del mes</div>
        {editing ? (
          <div className={styles.monthGoalForm} style={{ marginTop: 6 }}>
            <input
              className={pageStyles.input}
              style={{ flex: '1 1 260px' }}
              value={text}
              maxLength={200}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && submit()}
              placeholder="Ej. Cerrar 5 unidades CORE y abrir 2 hospitales nuevos"
              autoFocus
            />
            <button type="button" className={pageStyles.secondaryButton} onClick={() => setEditing(false)} disabled={save.isPending}>
              Cancelar
            </button>
            <button type="button" className={pageStyles.primaryButton} onClick={submit} disabled={save.isPending}>
              {save.isPending ? 'Guardando...' : 'Guardar'}
            </button>
            {save.isError ? <span className={pageStyles.error}>{save.error instanceof Error ? save.error.message : 'No se pudo guardar.'}</span> : null}
          </div>
        ) : plan.titulo ? (
          <div className={styles.monthGoalText}>{plan.titulo}</div>
        ) : (
          <div className={styles.muted} style={{ marginTop: 4 }}>
            Sin objetivo asignado para {MONTH_NAMES[plan.month - 1].toLowerCase()}.
          </div>
        )}
      </div>
      {canManage && !editing ? (
        <button
          type="button"
          className={pageStyles.secondaryButton}
          onClick={() => {
            setText(plan.titulo ?? '');
            setEditing(true);
          }}
        >
          {plan.titulo ? 'Cambiar objetivo' : 'Asignar objetivo'}
        </button>
      ) : null}
    </div>
  );
}

function GoalEditor({ plan, target, onDone }: { plan: WorkPlan; target: WorkPlanTarget; onDone: () => void }) {
  const [visitas, setVisitas] = useState(String(plan.goal?.visitas ?? ''));
  const [prospectos, setProspectos] = useState(String(plan.goal?.prospectos ?? ''));
  const [unidades, setUnidades] = useState(plan.goal?.unidades === null || plan.goal?.unidades === undefined ? '' : String(plan.goal.unidades));
  const [error, setError] = useState<string | null>(null);
  const save = useSaveWorkPlanGoals();

  function submit() {
    const goal = { visitas: Number(visitas), prospectos: Number(prospectos), unidades: unidades === '' ? null : Number(unidades) };
    const nums = goal.unidades === null ? [goal.visitas, goal.prospectos] : [goal.visitas, goal.prospectos, goal.unidades];
    if (visitas === '' || prospectos === '' || !nums.every((n) => Number.isInteger(n) && n >= 0)) {
      setError('Captura números enteros iguales o mayores a 0.');
      return;
    }
    save.mutate({ target, goal }, { onSuccess: onDone, onError: (e) => setError(e instanceof Error ? e.message : 'No se pudo guardar.') });
  }

  return (
    <div>
      <div className={styles.goalForm}>
        <label>
          Visitas médicas por mes
          <input className={pageStyles.input} type="number" min={0} value={visitas} onChange={(e) => setVisitas(e.target.value)} />
        </label>
        <label>
          Prospectos por mes
          <input className={pageStyles.input} type="number" min={0} value={prospectos} onChange={(e) => setProspectos(e.target.value)} />
        </label>
        <label>
          Unidades por mes
          <input className={pageStyles.input} type="number" min={0} value={unidades} onChange={(e) => setUnidades(e.target.value)} placeholder="Sin meta" />
        </label>
        <button type="button" className={pageStyles.secondaryButton} onClick={onDone}>
          Cancelar
        </button>
        <button type="button" className={pageStyles.primaryButton} onClick={submit} disabled={save.isPending}>
          {save.isPending ? 'Guardando...' : 'Guardar metas'}
        </button>
        {error ? <span className={pageStyles.error}>{error}</span> : null}
      </div>
      <p className={pageStyles.hint}>
        Aplica desde {MONTH_NAMES[plan.month - 1].toLowerCase()} {plan.year} y se mantiene igual los meses siguientes hasta que la cambies. Usa 0 cuando no aplique.
      </p>
      {plan.goal_history.length > 0 ? (
        <p className={pageStyles.hint}>
          Historial:{' '}
          {plan.goal_history
            .map((g) => `${MONTH_NAMES[g.desde_month - 1].slice(0, 3).toLowerCase()} ${g.desde_year}: ${g.visitas} visitas · ${g.prospectos} prospectos`)
            .join(' | ')}
        </p>
      ) : null}
    </div>
  );
}
