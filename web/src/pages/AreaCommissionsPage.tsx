import { useEffect, useMemo, useState } from 'react';
import {
  fetchAreaCommissionsCsv,
  type AreaIndicator,
  type AreaIndicatorInput,
  type AreaMember,
  type AreaMemberInput,
  type AreaMemberResult,
  type AreaScheme,
  type AreaSource,
} from '../api/areaCommissionsApi';
import { todayLocal } from '../api/crmApi';
import { useApiToken } from '../auth/useApiToken';
import { ErrorState } from '../components/common/ErrorState';
import { LoadingState } from '../components/common/LoadingState';
import { AppShell } from '../components/layout/AppShell';
import { MONTH_NAMES, money } from '../components/workplan/progress';
import { useAreaCommissions, useAreaIdentities, useSaveAreaBudget, useSaveAreaIndicator, useSaveAreaMember, useSaveAreaValues } from '../hooks/useAreaCommissions';
import { downloadBlob } from '../utils/downloadBlob';
import metas from '../components/crm/metas.module.css';
import headStyles from './CommissionsPage.module.css';
import ui from './WorkPlanPage.module.css';
import styles from './AreaCommissionsPage.module.css';

const int = new Intl.NumberFormat('es-MX', { maximumFractionDigits: 1 });
const fmt = (n: number | null, unidad: AreaIndicator['unidad']) => (n === null ? '—' : unidad === 'monto' ? money(n) : int.format(n));
/** '' -> null; NaN when not a number >= 0. */
const parseNum = (s: string): number | null => {
  const t = s.replace(/[$,\s]/g, '');
  if (t === '') return null;
  const n = Number(t);
  return Number.isFinite(n) && n >= 0 ? n : NaN;
};

/** Comisiones por área: indicadores per person (Post Venta, Call Center...), auto + manual. */
export function AreaCommissionsPage() {
  const today = todayLocal();
  const [ym, setYm] = useState({ year: Number(today.slice(0, 4)), month: Number(today.slice(5, 7)) });
  const [schemeId, setSchemeId] = useState<number | null>(null);
  const [config, setConfig] = useState(false);
  const [exporting, setExporting] = useState(false);
  const { getAccessToken } = useApiToken();
  const { data, isLoading, isError, error, refetch, isFetching } = useAreaCommissions(ym.year, ym.month);
  const month = data?.data;

  const shift = (d: number) =>
    setYm(({ year, month: m }) => {
      const n = m + d;
      return n < 1 ? { year: year - 1, month: 12 } : n > 12 ? { year: year + 1, month: 1 } : { year, month: n };
    });

  const schemes = month?.schemes ?? [];
  const scheme = schemes.find((s) => s.id === schemeId) ?? schemes[0];
  const members = (month?.members ?? []).filter((m) => m.scheme_id === scheme?.id);

  async function exportCsv() {
    setExporting(true);
    try {
      downloadBlob(await fetchAreaCommissionsCsv(await getAccessToken(), ym.year, ym.month), `comisiones-areas-${ym.year}-${String(ym.month).padStart(2, '0')}.csv`);
    } finally {
      setExporting(false);
    }
  }

  return (
    <AppShell breadcrumbs={[{ label: 'Reportes', to: '/' }, { label: 'Comisiones por área' }]}>
      <div className={headStyles.heading}>
        <div>
          <h1 className={headStyles.title}>Comisiones por área</h1>
          <p className={headStyles.subtitle}>Indicadores del mes por persona. Los automáticos se calculan solos y cualquier valor se puede capturar a mano.</p>
        </div>
        <div className={headStyles.actions}>
          <button type="button" className={headStyles.actionButton} onClick={exportCsv} disabled={exporting || !month}>
            {exporting ? 'Exportando...' : 'Excel (CSV)'}
          </button>
          <button type="button" className={headStyles.actionButton} onClick={() => setConfig((c) => !c)}>
            {config ? 'Ver comisiones' : 'Personas e indicadores'}
          </button>
        </div>
      </div>

      <div className={metas.bar}>
        <span className={metas.month}>
          <button type="button" className={metas.navBtn} onClick={() => shift(-1)} aria-label="Mes anterior">
            ‹
          </button>
          {MONTH_NAMES[ym.month - 1]} {ym.year}
          <button type="button" className={metas.navBtn} onClick={() => shift(1)} aria-label="Mes siguiente">
            ›
          </button>
        </span>
        {schemes.length > 0 ? (
          <span className={styles.tabs} role="tablist">
            {schemes.map((s) => (
              <button key={s.id} type="button" role="tab" aria-selected={s.id === scheme?.id} className={`${styles.tab} ${s.id === scheme?.id ? styles.tabActive : ''}`} onClick={() => setSchemeId(s.id)}>
                {s.nombre}
              </button>
            ))}
          </span>
        ) : null}
        <span className={styles.spacer} />
        {month ? <BudgetEditor key={`${ym.year}-${ym.month}`} year={ym.year} month={ym.month} budget={month.core_budget} facturado={month.core_facturado} /> : null}
        {isFetching && !isLoading ? <span className={metas.muted}>actualizando...</span> : null}
      </div>

      {isLoading ? <LoadingState label="Calculando indicadores (Zammad, reembolsos, CRM y venta)..." /> : null}
      {isError ? <ErrorState message={error instanceof Error ? error.message : 'No se pudieron cargar las comisiones.'} onRetry={() => refetch()} /> : null}

      {month && scheme && config ? <ConfigView scheme={scheme} members={month.members.filter((m) => m.scheme_id === scheme.id)} sources={data?.sources} /> : null}

      {month && scheme && !config ? (
        <div className={styles.cards}>
          {members.length === 0 ? <p className={metas.muted}>No hay personas asignadas a {scheme.nombre}. Agrégalas en "Personas e indicadores".</p> : null}
          {members.map((m) => (
            <MemberCard key={`${m.id}-${ym.year}-${ym.month}`} member={m} scheme={scheme} year={ym.year} month={ym.month} />
          ))}
        </div>
      ) : null}

      <p className={ui.hint}>
        Cumplimiento = resultado ÷ meta; el indicador cumple cuando llega al mínimo. Si un candado no se cumple, el total del mes es $0. Los valores capturados a mano reemplazan al automático solo en ese mes
        (déjalos vacíos para volver al automático). El $ ganado se captura a mano.
      </p>
    </AppShell>
  );
}

// ------------------------------------------------------------------ budget

function BudgetEditor({ year, month, budget, facturado }: { year: number; month: number; budget: number | null; facturado: number | null }) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(budget === null ? '' : String(budget));
  const save = useSaveAreaBudget();
  const value = parseNum(text);

  if (!editing) {
    return (
      <span className={styles.budget}>
        Budget CORE: <b>{budget === null ? 'sin capturar' : money(budget)}</b>
        {facturado !== null ? (
          <>
            · facturado <b>{money(facturado)}</b>
            {budget ? ` (${Math.round((facturado / budget) * 100)}%)` : ''}
          </>
        ) : null}
        <button type="button" className={ui.secondaryButton} onClick={() => setEditing(true)}>
          {budget === null ? 'Capturar' : 'Cambiar'}
        </button>
      </span>
    );
  }
  return (
    <span className={styles.budget}>
      Budget CORE {MONTH_NAMES[month - 1].toLowerCase()} (sin IVA):
      <input className={styles.cellInput} value={text} onChange={(e) => setText(e.target.value)} placeholder="2360010" autoFocus />
      <button type="button" className={ui.secondaryButton} onClick={() => setEditing(false)} disabled={save.isPending}>
        Cancelar
      </button>
      <button
        type="button"
        className={ui.primaryButton}
        disabled={save.isPending || Number.isNaN(value)}
        onClick={() => save.mutate({ year, month, budget: value }, { onSuccess: () => setEditing(false) })}
      >
        Guardar
      </button>
      {save.isError ? <span className={ui.error}>No se pudo guardar.</span> : null}
    </span>
  );
}

// ------------------------------------------------------------------ month card

interface RowDraft {
  meta: string;
  real: string;
  monto: string;
}

function MemberCard({ member, scheme, year, month }: { member: AreaMemberResult; scheme: AreaScheme; year: number; month: number }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<Record<number, RowDraft>>({});
  const [error, setError] = useState<string | null>(null);
  const save = useSaveAreaValues();
  const indicators = new Map(scheme.indicators.map((i) => [i.id, i]));
  const str = (n: number | null) => (n === null ? '' : String(n));

  function start() {
    setDraft(Object.fromEntries(member.results.map((r) => [r.indicator_id, { meta: str(r.meta_manual), real: str(r.real_manual), monto: str(r.monto) }])));
    setError(null);
    setEditing(true);
  }

  function submit() {
    const values = member.results.map((r) => {
      const d = draft[r.indicator_id];
      return { indicator_id: r.indicator_id, meta: parseNum(d.meta), real: parseNum(d.real), monto: parseNum(d.monto), nota: r.nota };
    });
    if (values.some((v) => [v.meta, v.real, v.monto].some((n) => Number.isNaN(n)))) {
      setError('Captura números iguales o mayores a 0.');
      return;
    }
    save.mutate({ memberId: member.id, year, month, values }, { onSuccess: () => setEditing(false), onError: (e) => setError(e instanceof Error ? e.message : 'No se pudo guardar.') });
  }

  const set = (id: number, key: keyof RowDraft, value: string) => setDraft((d) => ({ ...d, [id]: { ...d[id], [key]: value } }));

  return (
    <div className={styles.card}>
      <div className={styles.cardHead}>
        <span className={styles.name}>{member.nombre}</span>
        {!member.activo ? <span className={metas.muted}>(inactivo)</span> : null}
        <span className={styles.spacer} />
        {editing ? (
          <>
            {error ? <span className={ui.error}>{error}</span> : null}
            <button type="button" className={ui.secondaryButton} onClick={() => setEditing(false)} disabled={save.isPending}>
              Cancelar
            </button>
            <button type="button" className={ui.primaryButton} onClick={submit} disabled={save.isPending}>
              {save.isPending ? 'Guardando...' : 'Guardar'}
            </button>
          </>
        ) : (
          <button type="button" className={ui.secondaryButton} onClick={start}>
            Capturar
          </button>
        )}
      </div>
      <div className={styles.scroll}>
        <table className={styles.table}>
          <thead>
            <tr>
              <th>Indicador</th>
              <th>Mínimo</th>
              <th>Meta</th>
              <th>Resultado</th>
              <th>Cumplimiento</th>
              <th>$ ganado</th>
            </tr>
          </thead>
          <tbody>
            {member.results.map((r) => {
              const ind = indicators.get(r.indicator_id);
              if (!ind) return null;
              const candado = ind.tipo === 'candado';
              const d = draft[r.indicator_id];
              const tone = r.cumple === null ? styles.none : r.cumple ? styles.good : styles.bad;
              return (
                <tr key={r.indicator_id} className={candado ? styles.candado : undefined}>
                  <td>
                    {ind.nombre}
                    {r.detalle ? <span className={styles.detail}>{r.detalle}</span> : null}
                    {r.nota ? <span className={styles.detail}>Nota: {r.nota}</span> : null}
                  </td>
                  <td>{ind.umbral_pct}%</td>
                  <td>
                    {editing ? (
                      <input className={styles.cellInput} value={d.meta} onChange={(e) => set(r.indicator_id, 'meta', e.target.value)} placeholder={r.meta_auto === null ? 'meta' : `auto ${r.meta_auto}`} />
                    ) : (
                      <>
                        {candado && r.meta === null ? 'Candado' : fmt(r.meta, ind.unidad)}
                        {r.meta_manual !== null ? <span className={styles.tag}>manual</span> : null}
                      </>
                    )}
                  </td>
                  <td>
                    {editing ? (
                      <input className={styles.cellInput} value={d.real} onChange={(e) => set(r.indicator_id, 'real', e.target.value)} placeholder={r.real_auto === null ? 'resultado' : `auto ${r.real_auto}`} />
                    ) : (
                      <>
                        {fmt(r.real, ind.unidad)}
                        {r.real_manual !== null ? <span className={styles.tag}>manual</span> : null}
                      </>
                    )}
                  </td>
                  <td className={tone}>{r.pct === null ? '—' : `${int.format(r.pct)}%`}</td>
                  <td>
                    {candado ? (
                      <span className={tone}>{r.cumple === null ? 'Por evaluar' : r.cumple ? 'Accede' : 'No accede'}</span>
                    ) : editing ? (
                      <input className={styles.cellInput} value={d.monto} onChange={(e) => set(r.indicator_id, 'monto', e.target.value)} placeholder="$" />
                    ) : r.monto === null ? (
                      '-'
                    ) : (
                      money(r.monto)
                    )}
                  </td>
                </tr>
              );
            })}
            <tr className={styles.totalRow}>
              <td colSpan={5} style={{ textAlign: 'right' }}>
                Total Comisión{member.accede === false ? ' · no accede (candado)' : ''}
              </td>
              <td>{money(member.total)}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ configuration

function ConfigView({ scheme, members, sources }: { scheme: AreaScheme; members: AreaMember[]; sources?: Record<AreaSource, string> }) {
  const [member, setMember] = useState<AreaMember | 'new' | null>(null);
  const [indicator, setIndicator] = useState<AreaIndicator | 'new' | null>(null);
  return (
    <div className={styles.configGrid}>
      <section className={styles.card}>
        <div className={styles.cardHead}>
          <span className={styles.name}>Personas · {scheme.nombre}</span>
          <span className={styles.spacer} />
          <button type="button" className={ui.secondaryButton} onClick={() => setMember('new')}>
            Agregar persona
          </button>
        </div>
        <table className={styles.list}>
          <thead>
            <tr>
              <th>Nombre</th>
              <th>Identidades</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {members.map((m) => (
              <tr key={m.id}>
                <td>
                  {m.nombre}
                  {!m.activo ? <span className={metas.muted}> (inactivo)</span> : null}
                </td>
                <td className={metas.muted}>
                  {[m.zammad_owner ? `Zammad: ${m.zammad_owner}` : null, m.legacy_usuario_ids.length ? `${m.legacy_usuario_ids.length} usuario(s) CRM anterior` : null, m.email ? `CRM nuevo: ${m.email}` : null]
                    .filter(Boolean)
                    .join(' · ') || 'sin identidades'}
                </td>
                <td>
                  <button type="button" className={ui.secondaryButton} onClick={() => setMember(m)}>
                    Editar
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className={styles.card}>
        <div className={styles.cardHead}>
          <span className={styles.name}>Indicadores · {scheme.nombre}</span>
          <span className={styles.spacer} />
          <button type="button" className={ui.secondaryButton} onClick={() => setIndicator('new')}>
            Agregar indicador
          </button>
        </div>
        <table className={styles.list}>
          <thead>
            <tr>
              <th>Indicador</th>
              <th>Mínimo</th>
              <th>Meta fija</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {scheme.indicators.map((i) => (
              <tr key={i.id}>
                <td>
                  {i.tipo === 'candado' ? <b>{i.nombre}</b> : i.nombre}
                  {!i.activo ? <span className={metas.muted}> (inactivo)</span> : null}
                  <span className={styles.detail}>{sources?.[i.fuente] ?? i.fuente}</span>
                </td>
                <td>{i.umbral_pct}%</td>
                <td>{i.meta_default === null ? '—' : fmt(i.meta_default, i.unidad)}</td>
                <td>
                  <button type="button" className={ui.secondaryButton} onClick={() => setIndicator(i)}>
                    Editar
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      {member ? <MemberModal scheme={scheme} member={member === 'new' ? null : member} onClose={() => setMember(null)} /> : null}
      {indicator ? <IndicatorModal scheme={scheme} indicator={indicator === 'new' ? null : indicator} sources={sources} onClose={() => setIndicator(null)} /> : null}
    </div>
  );
}

function Modal({ title, onClose, busy, children }: { title: string; onClose: () => void; busy: boolean; children: React.ReactNode }) {
  return (
    <div className={ui.backdrop} onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <div className={ui.modal} role="dialog" aria-modal="true" aria-label={title} style={{ width: 'min(640px, 100%)' }}>
        <div className={ui.modalHead}>
          <h3 className={ui.modalTitle}>{title}</h3>
          <button type="button" className={ui.close} onClick={onClose} aria-label="Cerrar">
            ×
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

function MemberModal({ scheme, member, onClose }: { scheme: AreaScheme; member: AreaMember | null; onClose: () => void }) {
  const [form, setForm] = useState<AreaMemberInput>(
    member ?? { scheme_id: scheme.id, nombre: '', email: null, zammad_owner: null, legacy_usuario_ids: [], legacy_vendedor_ids: [], activo: true },
  );
  const [q, setQ] = useState('');
  const [debounced, setDebounced] = useState('');
  useEffect(() => {
    const t = setTimeout(() => setDebounced(q.trim()), 350);
    return () => clearTimeout(t);
  }, [q]);
  const identities = useAreaIdentities(debounced, true);
  const save = useSaveAreaMember();
  const zammad = identities.data?.zammad ?? [];
  const usuarios = useMemo(() => identities.data?.usuarios ?? [], [identities.data]);

  const add = (u: { id_usuario: number; id_vendedor: number | null }) =>
    setForm((f) => ({
      ...f,
      legacy_usuario_ids: f.legacy_usuario_ids.includes(u.id_usuario) ? f.legacy_usuario_ids : [...f.legacy_usuario_ids, u.id_usuario],
      legacy_vendedor_ids: u.id_vendedor && !f.legacy_vendedor_ids.includes(u.id_vendedor) ? [...f.legacy_vendedor_ids, u.id_vendedor] : f.legacy_vendedor_ids,
    }));
  const text = (key: 'nombre' | 'email' | 'zammad_owner') => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setForm((f) => ({ ...f, [key]: e.target.value || (key === 'nombre' ? '' : null) }));

  return (
    <Modal title={member ? `Editar · ${member.nombre}` : `Agregar persona · ${scheme.nombre}`} onClose={onClose} busy={save.isPending}>
      <div className={styles.formGrid}>
        <label className={ui.field}>
          <span className={ui.label}>Nombre *</span>
          <input className={ui.input} value={form.nombre} onChange={text('nombre')} autoFocus />
        </label>
        <label className={ui.field}>
          <span className={ui.label}>Usuario de Zammad (tickets)</span>
          <select className={ui.input} value={form.zammad_owner ?? ''} onChange={text('zammad_owner')}>
            <option value="">Sin tickets</option>
            {[...new Set([...(form.zammad_owner ? [form.zammad_owner] : []), ...zammad])].map((z) => (
              <option key={z} value={z}>
                {z}
              </option>
            ))}
          </select>
        </label>
        <label className={ui.field}>
          <span className={ui.label}>Correo en el CRM nuevo</span>
          <input className={ui.input} value={form.email ?? ''} onChange={text('email')} placeholder="nombre@cryoholdco.com" />
        </label>
        <label className={ui.field}>
          <span className={ui.label}>Estado</span>
          <select className={ui.input} value={form.activo ? '1' : '0'} onChange={(e) => setForm((f) => ({ ...f, activo: e.target.value === '1' }))}>
            <option value="1">Activo</option>
            <option value="0">Inactivo</option>
          </select>
        </label>
      </div>

      <div className={ui.field} style={{ marginTop: 12 }}>
        <span className={ui.label}>Usuarios del sistema anterior (reembolsos y CRM anterior) - una persona suele tener uno por empresa</span>
        <div className={styles.chips}>
          {form.legacy_usuario_ids.map((id) => (
            <span key={`u${id}`} className={styles.chip}>
              usuario {id}
              <button type="button" aria-label="Quitar" onClick={() => setForm((f) => ({ ...f, legacy_usuario_ids: f.legacy_usuario_ids.filter((x) => x !== id) }))}>
                ×
              </button>
            </span>
          ))}
          {form.legacy_vendedor_ids.map((id) => (
            <span key={`v${id}`} className={styles.chip}>
              vendedor {id}
              <button type="button" aria-label="Quitar" onClick={() => setForm((f) => ({ ...f, legacy_vendedor_ids: f.legacy_vendedor_ids.filter((x) => x !== id) }))}>
                ×
              </button>
            </span>
          ))}
          {!form.legacy_usuario_ids.length && !form.legacy_vendedor_ids.length ? <span className={metas.muted}>Ninguno</span> : null}
        </div>
        <input className={ui.input} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar por nombre o correo (mín. 3 letras)" />
        {debounced.length >= 3 ? (
          <div className={styles.results}>
            {identities.isFetching ? <div className={styles.result}>Buscando...</div> : null}
            {!identities.isFetching && usuarios.length === 0 ? <div className={styles.result}>Sin resultados</div> : null}
            {usuarios.map((u) => (
              <div key={u.id_usuario} className={styles.result}>
                <span>
                  {u.nombre} <span className={metas.muted}>· {u.correo ?? 'sin correo'} · usuario {u.id_usuario}{u.id_vendedor ? ` · vendedor ${u.id_vendedor}` : ''}{u.activo ? '' : ' · inactivo'}</span>
                </span>
                <button type="button" className={ui.secondaryButton} onClick={() => add(u)} disabled={form.legacy_usuario_ids.includes(u.id_usuario)}>
                  Agregar
                </button>
              </div>
            ))}
          </div>
        ) : null}
      </div>

      <div className={ui.modalButtons}>
        {save.isError ? <span className={ui.error}>{save.error instanceof Error ? save.error.message : 'No se pudo guardar.'}</span> : null}
        <button type="button" className={ui.secondaryButton} onClick={onClose} disabled={save.isPending}>
          Cancelar
        </button>
        <button type="button" className={ui.primaryButton} disabled={save.isPending || !form.nombre.trim()} onClick={() => save.mutate({ id: member?.id ?? null, input: form }, { onSuccess: onClose })}>
          {save.isPending ? 'Guardando...' : 'Guardar'}
        </button>
      </div>
    </Modal>
  );
}

function IndicatorModal({ scheme, indicator, sources, onClose }: { scheme: AreaScheme; indicator: AreaIndicator | null; sources?: Record<AreaSource, string>; onClose: () => void }) {
  const [form, setForm] = useState<AreaIndicatorInput>(
    indicator ?? {
      scheme_id: scheme.id,
      orden: scheme.indicators.length + 1,
      nombre: '',
      descripcion: null,
      tipo: 'indicador',
      fuente: 'manual',
      unidad: 'numero',
      umbral_pct: 100,
      meta_default: null,
      activo: true,
    },
  );
  const [meta, setMeta] = useState(form.meta_default === null ? '' : String(form.meta_default));
  const [umbral, setUmbral] = useState(String(form.umbral_pct));
  const save = useSaveAreaIndicator();
  const metaNum = parseNum(meta);
  const umbralNum = parseNum(umbral);
  const valid = form.nombre.trim() && !Number.isNaN(metaNum) && umbralNum !== null && !Number.isNaN(umbralNum);

  return (
    <Modal title={indicator ? `Editar indicador` : `Agregar indicador · ${scheme.nombre}`} onClose={onClose} busy={save.isPending}>
      <div className={styles.formGrid}>
        <label className={ui.field} style={{ gridColumn: '1 / -1' }}>
          <span className={ui.label}>Nombre *</span>
          <input className={ui.input} value={form.nombre} onChange={(e) => setForm((f) => ({ ...f, nombre: e.target.value }))} autoFocus />
        </label>
        <label className={ui.field}>
          <span className={ui.label}>Tipo</span>
          <select className={ui.input} value={form.tipo} onChange={(e) => setForm((f) => ({ ...f, tipo: e.target.value as AreaIndicator['tipo'] }))}>
            <option value="indicador">Indicador</option>
            <option value="candado">Candado (si no se cumple, no hay comisión)</option>
          </select>
        </label>
        <label className={ui.field}>
          <span className={ui.label}>Fuente</span>
          <select className={ui.input} value={form.fuente} onChange={(e) => setForm((f) => ({ ...f, fuente: e.target.value as AreaSource }))}>
            {Object.entries(sources ?? { manual: 'Captura manual' }).map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label className={ui.field}>
          <span className={ui.label}>Mínimo de cumplimiento (%)</span>
          <input className={ui.input} value={umbral} onChange={(e) => setUmbral(e.target.value)} />
        </label>
        <label className={ui.field}>
          <span className={ui.label}>Meta fija mensual</span>
          <input className={ui.input} value={meta} onChange={(e) => setMeta(e.target.value)} placeholder="Vacía = la calcula la fuente" />
        </label>
        <label className={ui.field}>
          <span className={ui.label}>Unidad</span>
          <select className={ui.input} value={form.unidad} onChange={(e) => setForm((f) => ({ ...f, unidad: e.target.value as AreaIndicator['unidad'] }))}>
            <option value="numero">Número</option>
            <option value="monto">Monto ($)</option>
          </select>
        </label>
        <label className={ui.field}>
          <span className={ui.label}>Orden</span>
          <input className={ui.input} type="number" value={form.orden} onChange={(e) => setForm((f) => ({ ...f, orden: Number(e.target.value) || 0 }))} />
        </label>
        <label className={ui.field}>
          <span className={ui.label}>Estado</span>
          <select className={ui.input} value={form.activo ? '1' : '0'} onChange={(e) => setForm((f) => ({ ...f, activo: e.target.value === '1' }))}>
            <option value="1">Activo</option>
            <option value="0">Inactivo</option>
          </select>
        </label>
        <label className={ui.field} style={{ gridColumn: '1 / -1' }}>
          <span className={ui.label}>Regla / descripción</span>
          <input className={ui.input} value={form.descripcion ?? ''} onChange={(e) => setForm((f) => ({ ...f, descripcion: e.target.value || null }))} />
        </label>
      </div>
      <p className={ui.hint}>Cambiar la meta fija aplica a todos los meses que no tengan una meta capturada a mano.</p>
      <div className={ui.modalButtons}>
        {save.isError ? <span className={ui.error}>{save.error instanceof Error ? save.error.message : 'No se pudo guardar.'}</span> : null}
        <button type="button" className={ui.secondaryButton} onClick={onClose} disabled={save.isPending}>
          Cancelar
        </button>
        <button
          type="button"
          className={ui.primaryButton}
          disabled={save.isPending || !valid}
          onClick={() => save.mutate({ id: indicator?.id ?? null, input: { ...form, meta_default: metaNum, umbral_pct: umbralNum ?? 100 } }, { onSuccess: onClose })}
        >
          {save.isPending ? 'Guardando...' : 'Guardar'}
        </button>
      </div>
    </Modal>
  );
}
