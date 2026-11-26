import type { Knex } from 'knex';
import { mexicoToday } from './asistenciaRepository';
import { VISIT_TYPE, ensurePlan } from './salesWorkPlanRepository';

/**
 * Registro de visita médica - what the vendedor captures at the doctor's office: médico, visit
 * type, a note, the doctor's signature and the location it was registered from. The date and time
 * are always "now" in Mexico City, never typed. A visit completes its planned activity in the Plan
 * de trabajo; one that wasn't planned is added to the plan already realizada, marked fuera de plan.
 */

export const VISIT_KINDS = ['Médico', 'Médico y asistente'] as const;
/** A signature PNG well past this size is not a signature - the client downsizes it to ~600x200. */
export const MAX_SIGNATURE_LENGTH = 90_000;

export interface VisitInput {
  vendedorId: string;
  /** The planned activity this visit completes - null to let the server match it or add it as fuera de plan. */
  activityId: number | null;
  medico_netsuite_id: string | null;
  medico_nombre: string | null;
  hospital_netsuite_id: string | null;
  hospital_nombre: string | null;
  tipo_visita: string;
  nota: string;
  firma: string;
  lat: number | null;
  lng: number | null;
  precision_m: number | null;
  registradoPor: string | null;
}

export interface Visit {
  id: number;
  activity_id: number | null;
  fecha: string;
  hora: string;
  medico_nombre: string | null;
  hospital_nombre: string | null;
  tipo_visita: string;
  nota: string;
  lat: number | null;
  lng: number | null;
  precision_m: number | null;
  fuera_plan: boolean;
  registrado_por: string | null;
}

export interface VisitResult {
  visitId: number;
  activityId: number;
  fueraPlan: boolean;
  fecha: string;
  hora: string;
}

export function mexicoNowTime(): string {
  return new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Mexico_City', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date());
}

const norm = (s: string | null | undefined) =>
  (s ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();

interface PlannedVisitRow {
  id: number;
  fecha: string;
  medico_netsuite_id: string | null;
  medico_nombre: string | null;
  hospital_netsuite_id: string | null;
  hospital_nombre: string | null;
  estado: string;
  tipo: string;
}

/**
 * The planned (still planeada) visita médica this visit completes: the one asked for, or else the
 * plan's visit to the same médico closest to today. Null = not in the plan.
 */
async function findPlannedVisit(trx: Knex, planId: number, input: VisitInput, today: string): Promise<PlannedVisitRow | null> {
  const rows = (await trx('sales_work_plan_activities')
    .where({ plan_id: planId, tipo: VISIT_TYPE, estado: 'planeada' })
    .select('id', 'medico_netsuite_id', 'medico_nombre', 'hospital_netsuite_id', 'hospital_nombre', 'estado', 'tipo')
    .select(trx.raw('CONVERT(varchar(10), fecha, 23) as fecha'))) as PlannedVisitRow[];

  if (input.activityId !== null) return rows.find((r) => r.id === input.activityId) ?? null;

  const sameMedico = (r: PlannedVisitRow) =>
    (input.medico_netsuite_id && r.medico_netsuite_id === input.medico_netsuite_id) ||
    (input.medico_nombre && norm(r.medico_nombre) === norm(input.medico_nombre));
  const days = (fecha: string) => Math.abs(Date.parse(`${fecha}T12:00:00Z`) - Date.parse(`${today}T12:00:00Z`));
  return rows.filter(sameMedico).sort((a, b) => days(a.fecha) - days(b.fecha))[0] ?? null;
}

/** Registers today's visit on the vendedor's current-month plan (creating the plan if needed). */
export async function registerVisit(db: Knex, input: VisitInput): Promise<VisitResult | { error: string }> {
  const fecha = mexicoToday();
  const hora = mexicoNowTime();
  const [year, month] = fecha.split('-').map(Number);

  return db.transaction(async (trx) => {
    const planId = await ensurePlan(trx, input.vendedorId, year, month);
    const planned = await findPlannedVisit(trx, planId, input, fecha);
    if (input.activityId !== null && !planned) return { error: 'Esa visita ya no está pendiente en tu plan de este mes.' };

    // A planned visit keeps the médico/hospital it was planned with unless the vendedor picked another.
    const medico_netsuite_id = input.medico_netsuite_id ?? planned?.medico_netsuite_id ?? null;
    const medico_nombre = input.medico_nombre ?? planned?.medico_nombre ?? null;
    const hospital_netsuite_id = input.hospital_netsuite_id ?? planned?.hospital_netsuite_id ?? null;
    const hospital_nombre = input.hospital_nombre ?? planned?.hospital_nombre ?? null;
    if (!medico_nombre && !hospital_nombre) return { error: 'Elige el médico visitado.' };

    let activityId: number;
    if (planned) {
      activityId = planned.id;
    } else {
      const [inserted] = await trx('sales_work_plan_activities')
        .insert({
          plan_id: planId,
          fecha,
          hora,
          tipo: VISIT_TYPE,
          medico_netsuite_id,
          medico_nombre,
          hospital_netsuite_id,
          hospital_nombre,
          motivo: 'Seguimiento',
          requerimientos: '[]',
          notas: null,
          estado: 'realizada',
          fuera_plan: true,
          realizada_at: new Date(),
        })
        .returning('id');
      activityId = typeof inserted === 'object' ? inserted.id : inserted;
    }

    const [visit] = await trx('sales_visits')
      .insert({
        plan_id: planId,
        activity_id: activityId,
        vendedor_id: input.vendedorId,
        fecha,
        hora,
        medico_netsuite_id,
        medico_nombre,
        hospital_netsuite_id,
        hospital_nombre,
        tipo_visita: input.tipo_visita,
        nota: input.nota,
        firma: input.firma,
        lat: input.lat,
        lng: input.lng,
        precision_m: input.precision_m,
        fuera_plan: !planned,
        registrado_por: input.registradoPor,
      })
      .returning('id');
    const visitId = typeof visit === 'object' ? visit.id : visit;

    await trx('sales_work_plan_activities')
      .where('id', activityId)
      .update({ estado: 'realizada', realizada_at: new Date(), visita_id: visitId, updated_at: new Date() });

    return { visitId, activityId, fueraPlan: !planned, fecha, hora };
  });
}

/** The plan's visits, newest first - without the signature image (see getVisitSignature). */
export async function listPlanVisits(db: Knex, planId: number): Promise<Visit[]> {
  const rows = (await db('sales_visits')
    .where('plan_id', planId)
    .orderBy('fecha', 'desc')
    .orderBy('hora', 'desc')
    .select('id', 'activity_id', 'hora', 'medico_nombre', 'hospital_nombre', 'tipo_visita', 'nota', 'lat', 'lng', 'precision_m', 'fuera_plan', 'registrado_por')
    .select(db.raw('CONVERT(varchar(10), fecha, 23) as fecha'))) as Array<Omit<Visit, 'fuera_plan' | 'lat' | 'lng'> & { fuera_plan: boolean | number; lat: string | number | null; lng: string | number | null }>;
  return rows.map((r) => ({
    ...r,
    lat: r.lat === null ? null : Number(r.lat),
    lng: r.lng === null ? null : Number(r.lng),
    fuera_plan: Boolean(r.fuera_plan),
  }));
}

export async function getVisitForAccess(db: Knex, visitId: number): Promise<{ vendedor_id: string; firma: string } | undefined> {
  return db('sales_visits').where('id', visitId).select('vendedor_id', 'firma').first();
}

/** Registered visits per vendedor in a month - the "real" side of the visitas meta. */
export async function countVisitsByVendedor(db: Knex, vendedorIds: string[], year: number, month: number): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  if (vendedorIds.length === 0) return out;
  const from = `${year}-${String(month).padStart(2, '0')}-01`;
  const to = month === 12 ? `${year + 1}-01-01` : `${year}-${String(month + 1).padStart(2, '0')}-01`;
  for (let i = 0; i < vendedorIds.length; i += 1000) {
    const rows = (await db('sales_visits')
      .whereIn('vendedor_id', vendedorIds.slice(i, i + 1000))
      .andWhere('fecha', '>=', from)
      .andWhere('fecha', '<', to)
      .groupBy('vendedor_id')
      .select('vendedor_id')
      .count({ n: '*' })) as Array<{ vendedor_id: string; n: number | string }>;
    rows.forEach((r) => out.set(r.vendedor_id, Number(r.n)));
  }
  return out;
}
