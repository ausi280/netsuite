import type { Knex } from 'knex';
import { getVentas } from './comercialVentasRepository';
import { IVA_RATE } from './salesWorkPlanRepository';

/**
 * Comisiones por área (Post Venta, Call Center...): each esquema has indicadores, each person
 * assigned to it is measured on them every month, and the gerencia captures the $ ganado per
 * indicador by hand. See the migration 20261201000001_create_area_commissions.js.
 *
 * Every indicador has an automatic source (`fuente`) or is 'manual'. Automatic ones compute meta
 * and/or resultado per person; either can be overridden by hand for the month (area_commission_
 * values.meta / real - null = automatic). Results are per person, matched by the identities stored
 * on the member (Zammad owner, legacy Cryo.dbo usuarios / vendedores, new-CRM email).
 *
 * Cumplimiento = resultado / meta. An indicador "cumple" when that reaches its umbral_pct. A
 * 'candado' that doesn't cumple blocks the whole month: total = 0 ("No accede").
 *
 * Automatic sources:
 *  - pv_tickets_96h: Zammad "Postventa" tickets created in the month owned by the person. Meta =
 *    tickets; resultado = first response (else close) within 96 h of creation. Zammad only fills
 *    first_response when the agent replies through Zammad, so this can under-count.
 *  - pv_satisfaccion: same tickets, asunto Satisfacción al cliente / Información para el uso-retiro
 *    de mi muestra. Meta = tickets; resultado = closed before the month ended.
 *  - pv_reembolsos_atendidos: Cryo.dbo.ControlReembolsos closed (estatus 3) in the month
 *    (FechaActualizacion) by one of the person's legacy usuarios (IdUsuarioActualiza). Meta fixed.
 *  - pv_retencion: those closed with another option than a transfer - motivo 3 anualidades,
 *    4 nuevo contrato, 5 garantías. Meta fixed.
 *  - cc_leads_24h: the person's leads of the month - legacy prospectos captured in the month that
 *    are theirs (ID_Vendedor) or that they worked (a Tarea captured by their usuario), plus new-CRM
 *    leads they captured or have tasks on. Meta = leads; resultado = first task within 24 h.
 *  - cc_citas: of those leads, the active ones (not cancelled) are the meta; resultado = the ones
 *    passed on to an asesor (no longer the person's).
 *  - cc_ventas_directas: leads passed on to an asesor and sold within 5 days of their alta.
 *  - venta_core_global: company CORE facturado general of the month (Reporte Comercial, sin IVA)
 *    against the month's CORE budget (area_commission_budgets). Same for everyone.
 */

const SCHEMES = 'area_commission_schemes';
const INDICATORS = 'area_commission_indicators';
const MEMBERS = 'area_commission_members';
const VALUES = 'area_commission_values';
const BUDGETS = 'area_commission_budgets';

export const AREA_SOURCES = {
  manual: 'Captura manual',
  pv_tickets_96h: 'Zammad · tickets atendidos en 96 h',
  pv_satisfaccion: 'Zammad · satisfacción / retiro de muestra resueltos',
  pv_reembolsos_atendidos: 'Reembolsos cerrados en el mes',
  pv_retencion: 'Reembolsos cerrados sin transferencia',
  cc_leads_24h: 'Leads con tarea en 24 h',
  cc_citas: 'Leads activos que pasaron a un asesor',
  cc_ventas_directas: 'Ventas en 5 días o menos',
  venta_core_global: 'Facturado general CORE vs budget',
} as const;

export type AreaSource = keyof typeof AREA_SOURCES;

export function isAreaSource(value: unknown): value is AreaSource {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(AREA_SOURCES, value);
}

export interface AreaIndicator {
  id: number;
  scheme_id: number;
  orden: number;
  nombre: string;
  descripcion: string | null;
  tipo: 'candado' | 'indicador';
  fuente: AreaSource;
  unidad: 'numero' | 'monto';
  umbral_pct: number;
  meta_default: number | null;
  activo: boolean;
}

export interface AreaMember {
  id: number;
  scheme_id: number;
  nombre: string;
  email: string | null;
  zammad_owner: string | null;
  legacy_usuario_ids: number[];
  legacy_vendedor_ids: number[];
  activo: boolean;
}

export interface AreaScheme {
  id: number;
  clave: string;
  nombre: string;
  activo: boolean;
  indicators: AreaIndicator[];
}

export interface AreaIndicatorResult {
  indicator_id: number;
  /** Automatic values (null = none / not available). */
  meta_auto: number | null;
  real_auto: number | null;
  /** Manual overrides for the month (null = use the automatic one). */
  meta_manual: number | null;
  real_manual: number | null;
  /** Effective values. */
  meta: number | null;
  real: number | null;
  pct: number | null;
  /** null = can't tell (no meta / no resultado). */
  cumple: boolean | null;
  monto: number | null;
  nota: string | null;
  /** How the automatic value was obtained, or why it's missing. */
  detalle: string | null;
}

export interface AreaMemberResult extends AreaMember {
  results: AreaIndicatorResult[];
  /** false = a candado isn't met; null = a candado can't be evaluated yet. */
  accede: boolean | null;
  total: number;
}

export interface AreaMonthResult {
  year: number;
  month: number;
  schemes: AreaScheme[];
  members: AreaMemberResult[];
  core_budget: number | null;
  core_facturado: number | null;
}

// ------------------------------------------------------------------ helpers

const num = (v: unknown): number | null => (v === null || v === undefined || v === '' ? null : Number(v));

function parseIds(value: string | null): number[] {
  if (!value) return [];
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.map(Number).filter((n) => Number.isInteger(n) && n > 0) : [];
  } catch {
    return [];
  }
}

function monthBounds(year: number, month: number): { from: string; next: string; to: string } {
  const pad = (n: number) => String(n).padStart(2, '0');
  const from = `${year}-${pad(month)}-01`;
  const next = month === 12 ? `${year + 1}-01-01` : `${year}-${pad(month + 1)}-01`;
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return { from, next, to: `${year}-${pad(month)}-${pad(last)}` };
}

const HOUR = 3600 * 1000;
const time = (v: Date | string | null): number | null => {
  if (!v) return null;
  const t = new Date(v).getTime();
  return Number.isNaN(t) ? null : t;
};

interface Auto {
  meta: number | null;
  real: number | null;
  detalle: string | null;
}

const NO_DATA = (detalle: string): Auto => ({ meta: null, real: null, detalle });

// ------------------------------------------------------------------ config reads

function toIndicator(r: Record<string, unknown>): AreaIndicator {
  return {
    id: Number(r.id),
    scheme_id: Number(r.scheme_id),
    orden: Number(r.orden),
    nombre: String(r.nombre),
    descripcion: (r.descripcion as string | null) ?? null,
    tipo: r.tipo === 'candado' ? 'candado' : 'indicador',
    fuente: isAreaSource(r.fuente) ? r.fuente : 'manual',
    unidad: r.unidad === 'monto' ? 'monto' : 'numero',
    umbral_pct: Number(r.umbral_pct),
    meta_default: num(r.meta_default),
    activo: Boolean(r.activo),
  };
}

function toMember(r: Record<string, unknown>): AreaMember {
  return {
    id: Number(r.id),
    scheme_id: Number(r.scheme_id),
    nombre: String(r.nombre),
    email: (r.email as string | null) ?? null,
    zammad_owner: (r.zammad_owner as string | null) ?? null,
    legacy_usuario_ids: parseIds(r.legacy_usuario_ids as string | null),
    legacy_vendedor_ids: parseIds(r.legacy_vendedor_ids as string | null),
    activo: Boolean(r.activo),
  };
}

export async function getSchemes(db: Knex): Promise<AreaScheme[]> {
  const [schemes, indicators] = await Promise.all([
    db(SCHEMES).orderBy('orden').select('id', 'clave', 'nombre', 'activo') as Promise<Array<Record<string, unknown>>>,
    db(INDICATORS).orderBy('scheme_id').orderBy('orden').orderBy('id').select('*') as Promise<Array<Record<string, unknown>>>,
  ]);
  const inds = indicators.map(toIndicator);
  return schemes.map((s) => ({
    id: Number(s.id),
    clave: String(s.clave),
    nombre: String(s.nombre),
    activo: Boolean(s.activo),
    indicators: inds.filter((i) => i.scheme_id === Number(s.id)),
  }));
}

export async function getMembers(db: Knex): Promise<AreaMember[]> {
  return ((await db(MEMBERS).orderBy('nombre').select('*')) as Array<Record<string, unknown>>).map(toMember);
}

// ------------------------------------------------------------------ automatic sources

/** Zammad Postventa tickets of the month owned by the person. */
async function postventaTickets(db: Knex, owner: string, year: number, month: number) {
  const { from, next } = monthBounds(year, month);
  return (await db('zammad_tickets')
    .where('group_name', 'Postventa')
    .whereRaw('LOWER(owner_name) = ?', [owner.trim().toLowerCase()])
    .where('created_at_zammad', '>=', from)
    .andWhere('created_at_zammad', '<', next)
    .select('asunto', 'created_at_zammad', 'first_response_at_zammad', 'close_at_zammad')) as Array<{
    asunto: string | null;
    created_at_zammad: Date | string | null;
    first_response_at_zammad: Date | string | null;
    close_at_zammad: Date | string | null;
  }>;
}

const SATISFACCION_ASUNTOS = ['postventa::satisfacción al cliente', 'postventa::información para el uso/retiro de mi muestra'];

/** Reembolsos closed in the month by the person's legacy usuarios: total and by motivo de cierre. */
async function reembolsosCerrados(legacyDb: Knex, usuarioIds: number[], year: number, month: number) {
  const { from, next } = monthBounds(year, month);
  return (await legacyDb('Cryo.dbo.ControlReembolsos as T0')
    .whereIn('T0.IdUsuarioActualiza', usuarioIds)
    .where('T0.IdEstatusReembolso', 3)
    .where('T0.FechaActualizacion', '>=', from)
    .andWhere('T0.FechaActualizacion', '<', next)
    .select('T0.IdReembolso as id', 'T0.IdMotivoCierre as motivo')) as Array<{ id: number; motivo: number | null }>;
}

const RETENCION_MOTIVOS = new Set([3, 4, 5]);

interface CcLead {
  captured: number | null;
  firstTask: number | null;
  passed: boolean;
  active: boolean;
  /** days from alta to venta (null = not sold). */
  ventaDias: number | null;
}

/** The person's Call Center leads of the month, from both CRMs. */
async function callCenterLeads(db: Knex, legacyDb: Knex, member: AreaMember, year: number, month: number): Promise<{ leads: CcLead[]; errors: string[] }> {
  const { from, next } = monthBounds(year, month);
  const leads: CcLead[] = [];
  const errors: string[] = [];
  const V = member.legacy_vendedor_ids;
  const U = member.legacy_usuario_ids;

  if (V.length || U.length) {
    try {
      const qb = legacyDb('Cryo.dbo.Prospecto as p')
        .leftJoin('Cryo.dbo.Contrato as c', 'c.ID_Contrato', 'p.ID_Contrato')
        .where('p.FechaCaptura', '>=', from)
        .andWhere('p.FechaCaptura', '<', next)
        .andWhere((w) => {
          if (V.length) w.orWhereIn('p.ID_Vendedor', V);
          if (U.length)
            w.orWhereExists(
              legacyDb('Cryo.dbo.Tarea as t')
                .innerJoin('Cryo.dbo.Lead as l', 'l.ID_Lead', 't.ID_Lead')
                .whereRaw('l.ID_Prospecto = p.ID_Prospecto')
                .whereIn('t.ID_UsuarioCaptura', U)
                .select(legacyDb.raw('1')),
            );
        })
        .select('p.FechaCaptura as captured', 'p.ID_Vendedor as vendedor', 'p.Activo as activo', 'p.FechaCancela as cancela', 'c.FechaVenta as venta')
        .select(
          legacyDb.raw(
            '(SELECT MIN(t.FechaCaptura) FROM Cryo.dbo.Tarea t INNER JOIN Cryo.dbo.Lead l ON l.ID_Lead = t.ID_Lead WHERE l.ID_Prospecto = p.ID_Prospecto) as first_task',
          ),
        );
      const rows = (await qb) as Array<{ captured: Date | string; vendedor: number | null; activo: boolean | number | null; cancela: Date | string | null; venta: Date | string | null; first_task: Date | string | null }>;
      const mine = new Set(V);
      for (const r of rows) {
        const captured = time(r.captured);
        const venta = time(r.venta);
        leads.push({
          captured,
          firstTask: time(r.first_task),
          passed: r.vendedor !== null && !mine.has(Number(r.vendedor)),
          active: Boolean(r.activo) && !r.cancela,
          ventaDias: venta !== null && captured !== null ? Math.floor((venta - new Date(new Date(captured).toISOString().slice(0, 10)).getTime()) / (24 * HOUR)) : null,
        });
      }
    } catch (error) {
      console.error('area commissions: legacy CRM unavailable', error);
      errors.push('CRM anterior no disponible');
    }
  }

  if (member.email) {
    const email = member.email.trim().toLowerCase();
    const rows = (await db('crm_leads as L')
      .where('L.fecha_alta', '>=', from)
      .andWhere('L.fecha_alta', '<', next)
      .andWhere((w) =>
        w
          .whereRaw('LOWER(L.created_by_email) = ?', [email])
          .orWhereExists(
            db('crm_tasks as T')
              .whereRaw('T.lead_id = L.id')
              .andWhere((x) => x.whereRaw('LOWER(T.asignada_por_email) = ?', [email]).orWhereRaw('LOWER(T.completed_by_email) = ?', [email]))
              .select(db.raw('1')),
          ),
      )
      .select('L.created_at', 'L.fecha_alta', 'L.owner_vendedor_id', 'L.etapa', 'L.fecha_venta')
      .select(db.raw('(SELECT MIN(T.created_at) FROM crm_tasks T WHERE T.lead_id = L.id) as first_task'))) as Array<{
      created_at: Date | string;
      fecha_alta: Date | string;
      owner_vendedor_id: string | null;
      etapa: string;
      fecha_venta: Date | string | null;
      first_task: Date | string | null;
    }>;
    for (const r of rows) {
      const alta = time(r.fecha_alta);
      const venta = r.etapa === 'venta' ? time(r.fecha_venta) : null;
      leads.push({
        captured: time(r.created_at),
        firstTask: time(r.first_task),
        passed: r.owner_vendedor_id !== null,
        active: r.etapa !== 'no_calificado' && r.etapa !== 'baja',
        ventaDias: venta !== null && alta !== null ? Math.floor((venta - alta) / (24 * HOUR)) : null,
      });
    }
  }
  return { leads, errors };
}

/** Lazily computes each source once per member (several indicadores share one query). */
class MemberSources {
  private tickets?: Promise<Awaited<ReturnType<typeof postventaTickets>> | null>;
  private reembolsos?: Promise<Awaited<ReturnType<typeof reembolsosCerrados>> | null>;
  private cc?: Promise<{ leads: CcLead[]; errors: string[] }>;

  constructor(
    private db: Knex,
    private legacyDb: Knex,
    private member: AreaMember,
    private year: number,
    private month: number,
    private core: { budget: number | null; facturado: number | null },
  ) {}

  private getTickets() {
    if (!this.member.zammad_owner) return Promise.resolve(null);
    this.tickets ??= postventaTickets(this.db, this.member.zammad_owner, this.year, this.month);
    return this.tickets;
  }

  private getReembolsos() {
    if (!this.member.legacy_usuario_ids.length) return Promise.resolve(null);
    this.reembolsos ??= reembolsosCerrados(this.legacyDb, this.member.legacy_usuario_ids, this.year, this.month).catch((error) => {
      console.error('area commissions: reembolsos unavailable', error);
      return null;
    });
    return this.reembolsos;
  }

  private getCc() {
    this.cc ??= callCenterLeads(this.db, this.legacyDb, this.member, this.year, this.month);
    return this.cc;
  }

  async compute(source: AreaSource): Promise<Auto> {
    const { next } = monthBounds(this.year, this.month);
    switch (source) {
      case 'manual':
        return { meta: null, real: null, detalle: null };
      case 'pv_tickets_96h': {
        const t = await this.getTickets();
        if (!t) return NO_DATA('Falta el usuario de Zammad de la persona.');
        const ok = t.filter((x) => {
          const c = time(x.created_at_zammad);
          const a = time(x.first_response_at_zammad) ?? time(x.close_at_zammad);
          return c !== null && a !== null && a - c <= 96 * HOUR;
        }).length;
        return { meta: t.length, real: ok, detalle: `${t.length} tickets nuevos · ${ok} con primera respuesta o cierre en ≤96 h (Zammad)` };
      }
      case 'pv_satisfaccion': {
        const t = await this.getTickets();
        if (!t) return NO_DATA('Falta el usuario de Zammad de la persona.');
        const mine = t.filter((x) => SATISFACCION_ASUNTOS.includes((x.asunto ?? '').trim().toLowerCase()));
        const end = new Date(`${next}T00:00:00Z`).getTime();
        const done = mine.filter((x) => {
          const cl = time(x.close_at_zammad);
          return cl !== null && cl < end;
        }).length;
        return { meta: mine.length, real: done, detalle: `${mine.length} solicitudes del mes · ${done} resueltas antes de fin de mes` };
      }
      case 'pv_reembolsos_atendidos': {
        const r = await this.getReembolsos();
        if (!r) return NO_DATA(this.member.legacy_usuario_ids.length ? 'Control de reembolsos no disponible.' : 'Falta el usuario del sistema anterior de la persona.');
        return { meta: null, real: r.length, detalle: `${r.length} reembolsos cerrados en el mes` };
      }
      case 'pv_retencion': {
        const r = await this.getReembolsos();
        if (!r) return NO_DATA(this.member.legacy_usuario_ids.length ? 'Control de reembolsos no disponible.' : 'Falta el usuario del sistema anterior de la persona.');
        const ret = r.filter((x) => x.motivo !== null && RETENCION_MOTIVOS.has(Number(x.motivo))).length;
        return { meta: null, real: ret, detalle: `${ret} de ${r.length} cerrados con anualidades, nuevo contrato o garantías` };
      }
      case 'cc_leads_24h': {
        const { leads, errors } = await this.getCc();
        if (!leads.length && errors.length) return NO_DATA(errors.join(' · '));
        const ok = leads.filter((l) => l.captured !== null && l.firstTask !== null && l.firstTask - l.captured <= 24 * HOUR).length;
        const sin = leads.filter((l) => l.firstTask === null).length;
        return { meta: leads.length, real: ok, detalle: `${leads.length} leads · ${ok} con tarea en ≤24 h · ${sin} sin tarea${errors.length ? ` · ${errors.join(' · ')}` : ''}` };
      }
      case 'cc_citas': {
        const { leads, errors } = await this.getCc();
        if (!leads.length && errors.length) return NO_DATA(errors.join(' · '));
        const active = leads.filter((l) => l.active);
        const passed = active.filter((l) => l.passed).length;
        return { meta: active.length, real: passed, detalle: `${active.length} leads activos · ${passed} pasaron a un asesor` };
      }
      case 'cc_ventas_directas': {
        const { leads, errors } = await this.getCc();
        if (!leads.length && errors.length) return NO_DATA(errors.join(' · '));
        const ventas = leads.filter((l) => l.passed && l.ventaDias !== null && l.ventaDias <= 5).length;
        return { meta: null, real: ventas, detalle: `${ventas} ventas en ≤5 días desde el alta` };
      }
      case 'venta_core_global':
        return {
          meta: this.core.budget,
          real: this.core.facturado,
          detalle: this.core.budget === null ? 'Captura el budget CORE del mes.' : this.core.facturado === null ? 'Reporte Comercial no disponible.' : 'Facturado general CORE de la compañía, sin IVA',
        };
    }
  }
}

/** Company CORE facturado general of the month, sin IVA (Reporte Comercial, multi-year included). */
async function coreFacturado(db: Knex, legacyDb: Knex, year: number, month: number): Promise<number | null> {
  try {
    const { from, to } = monthBounds(year, month);
    const { rows } = await getVentas(db, legacyDb, from, to, null);
    return Math.round((rows.reduce((s, r) => s + r.core_monto, 0) / IVA_RATE) * 100) / 100;
  } catch (error) {
    console.error('area commissions: ventas unavailable', error);
    return null;
  }
}

export async function getCoreBudget(db: Knex, year: number, month: number): Promise<number | null> {
  const row = (await db(BUDGETS).where({ year, month }).first('core_budget')) as { core_budget: string | number } | undefined;
  return row ? Number(row.core_budget) : null;
}

// ------------------------------------------------------------------ month computation

export async function getAreaMonth(db: Knex, legacyDb: Knex, year: number, month: number, onlyMemberIds: number[] | null = null): Promise<AreaMonthResult> {
  const [schemes, allMembers, values, budget] = await Promise.all([
    getSchemes(db),
    getMembers(db),
    db(VALUES).where({ year, month }).select('member_id', 'indicator_id', 'meta', 'real', 'monto', 'nota') as Promise<Array<Record<string, unknown>>>,
    getCoreBudget(db, year, month),
  ]);
  const members = allMembers.filter((m) => m.activo || values.some((v) => Number(v.member_id) === m.id)).filter((m) => !onlyMemberIds || onlyMemberIds.includes(m.id));
  const needsCore = schemes.some((s) => s.indicators.some((i) => i.activo && i.fuente === 'venta_core_global'));
  const facturado = needsCore && members.length ? await coreFacturado(db, legacyDb, year, month) : null;
  const core = { budget, facturado };
  const valueOf = new Map(values.map((v) => [`${v.member_id}:${v.indicator_id}`, v]));

  const results = await Promise.all(
    members.map(async (m): Promise<AreaMemberResult> => {
      const scheme = schemes.find((s) => s.id === m.scheme_id);
      const indicators = (scheme?.indicators ?? []).filter((i) => i.activo || valueOf.has(`${m.id}:${i.id}`));
      const sources = new MemberSources(db, legacyDb, m, year, month, core);
      const rows = await Promise.all(
        indicators.map(async (ind): Promise<AreaIndicatorResult> => {
          let auto: Auto;
          try {
            auto = await sources.compute(ind.fuente);
          } catch (error) {
            console.error(`area commissions: ${ind.fuente} failed`, error);
            auto = NO_DATA('No se pudo calcular.');
          }
          const v = valueOf.get(`${m.id}:${ind.id}`);
          const metaManual = num(v?.meta);
          const realManual = num(v?.real);
          const meta = metaManual ?? auto.meta ?? ind.meta_default;
          const real = realManual ?? auto.real;
          const pct = meta !== null && meta > 0 && real !== null ? Math.round((real / meta) * 1000) / 10 : null;
          return {
            indicator_id: ind.id,
            meta_auto: auto.meta ?? (ind.fuente === 'venta_core_global' ? null : ind.meta_default),
            real_auto: auto.real,
            meta_manual: metaManual,
            real_manual: realManual,
            meta,
            real,
            pct,
            cumple: pct === null ? null : pct >= ind.umbral_pct,
            monto: num(v?.monto),
            nota: (v?.nota as string | null) ?? null,
            detalle: auto.detalle,
          };
        }),
      );
      const candados = rows.filter((r) => indicators.find((i) => i.id === r.indicator_id)?.tipo === 'candado');
      const accede = candados.some((r) => r.cumple === false) ? false : candados.some((r) => r.cumple === null) ? null : true;
      const sum = rows.reduce((s, r) => s + (r.monto ?? 0), 0);
      return { ...m, results: rows, accede, total: accede === false ? 0 : Math.round(sum * 100) / 100 };
    }),
  );

  return { year, month, schemes, members: results, core_budget: budget, core_facturado: facturado };
}

// ------------------------------------------------------------------ writes

export interface AreaValueInput {
  indicator_id: number;
  meta: number | null;
  real: number | null;
  monto: number | null;
  nota: string | null;
}

export async function saveMemberValues(db: Knex, memberId: number, year: number, month: number, values: AreaValueInput[], by: string | null): Promise<void> {
  await db.transaction(async (trx) => {
    for (const v of values) {
      const key = { member_id: memberId, indicator_id: v.indicator_id, year, month };
      const empty = v.meta === null && v.real === null && v.monto === null && !v.nota;
      const existing = (await trx(VALUES).where(key).first('id')) as { id: number } | undefined;
      if (empty) {
        if (existing) await trx(VALUES).where('id', existing.id).delete();
        continue;
      }
      const data = { meta: v.meta, real: v.real, monto: v.monto, nota: v.nota, updated_by: by, updated_at: new Date() };
      if (existing) await trx(VALUES).where('id', existing.id).update(data);
      else await trx(VALUES).insert({ ...key, ...data });
    }
  });
}

export async function saveCoreBudget(db: Knex, year: number, month: number, budget: number | null, by: string | null): Promise<void> {
  if (budget === null) {
    await db(BUDGETS).where({ year, month }).delete();
    return;
  }
  const existing = await db(BUDGETS).where({ year, month }).first('id');
  if (existing) await db(BUDGETS).where('id', existing.id).update({ core_budget: budget, updated_by: by, updated_at: new Date() });
  else await db(BUDGETS).insert({ year, month, core_budget: budget, updated_by: by });
}

export interface AreaMemberInput {
  scheme_id: number;
  nombre: string;
  email: string | null;
  zammad_owner: string | null;
  legacy_usuario_ids: number[];
  legacy_vendedor_ids: number[];
  activo: boolean;
}

export async function saveMember(db: Knex, id: number | null, input: AreaMemberInput): Promise<number> {
  const data = { ...input, legacy_usuario_ids: JSON.stringify(input.legacy_usuario_ids), legacy_vendedor_ids: JSON.stringify(input.legacy_vendedor_ids), updated_at: new Date() };
  if (id) {
    await db(MEMBERS).where('id', id).update(data);
    return id;
  }
  const [inserted] = await db(MEMBERS).insert(data).returning('id');
  return typeof inserted === 'object' ? inserted.id : inserted;
}

export interface AreaIndicatorInput {
  scheme_id: number;
  nombre: string;
  descripcion: string | null;
  tipo: 'candado' | 'indicador';
  fuente: AreaSource;
  unidad: 'numero' | 'monto';
  umbral_pct: number;
  meta_default: number | null;
  orden: number;
  activo: boolean;
}

export async function saveIndicator(db: Knex, id: number | null, input: AreaIndicatorInput): Promise<number> {
  if (id) {
    await db(INDICATORS).where('id', id).update({ ...input, updated_at: new Date() });
    return id;
  }
  const [inserted] = await db(INDICATORS).insert(input).returning('id');
  return typeof inserted === 'object' ? inserted.id : inserted;
}

export async function schemeExists(db: Knex, id: number): Promise<boolean> {
  return Boolean(await db(SCHEMES).where('id', id).first('id'));
}

// ------------------------------------------------------------------ identity pickers

/** Legacy Cryo.dbo usuarios matching a name / email - one person often has one per empresa. */
export async function searchLegacyUsers(legacyDb: Knex, q: string): Promise<Array<{ id_usuario: number; nombre: string; correo: string | null; id_vendedor: number | null; activo: boolean }>> {
  const qb = legacyDb('Cryo.dbo.Usuario').select('ID_Usuario as id_usuario', 'Nombre as nombre', 'Correo as correo', 'ID_Vendedor as id_vendedor', 'Activo as activo').orderBy('Activo', 'desc').orderBy('Nombre').limit(30);
  for (const word of q.split(/\s+/).filter(Boolean)) qb.where((w) => w.where('Nombre', 'like', `%${word}%`).orWhere('Correo', 'like', `%${word}%`));
  const rows = (await qb) as Array<{ id_usuario: number; nombre: string; correo: string | null; id_vendedor: number | null; activo: boolean | number }>;
  return rows.map((r) => ({ ...r, activo: Boolean(r.activo) }));
}

/** Zammad owners seen on Postventa tickets (owner_name is the agent's email). */
export async function listZammadOwners(db: Knex): Promise<string[]> {
  const rows = (await db('zammad_tickets').where('group_name', 'Postventa').whereNot('owner_id', '1').whereNotNull('owner_name').distinct('owner_name')) as Array<{ owner_name: string }>;
  return rows.map((r) => r.owner_name).sort();
}
