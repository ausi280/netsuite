import type { Knex } from 'knex';
import { SERVICIO_STATUS_LABELS } from './administracionRepository';

/**
 * Médicos Argentina: what each referring doctor (contract's custrecord_cryo_ginecoloco, a
 * customrecord_cryo_medicos) earns per month for the Biocells contracts they brought in.
 *
 * - Month = the contract's Fecha de alta (custrecord_cryo_finicio) - what Argentina pays doctors by. Always
 *   filled, unlike the processing date, which is entered weeks later.
 * - The doctor's contract count in that month picks the tier, and EVERY contract that month is paid at
 *   that tier's rate: 1 -> $84.000, 2 -> $89.600 c/u, 3 or more -> $98.000 c/u (ARS).
 * - Bank / tax data and the visitadora come from the médico record (CBU, ALIAS, CUIT, Condición de
 *   Facturación, Ejecutivos de Cuenta Médicos).
 */
export const AR_SUBSIDIARIA = '20';

/** ARS per contract, by how many contracts the doctor had that month (highest matching `min` wins). */
export const MEDICO_AR_TARIFAS: Array<{ min: number; label: string; rate: number }> = [
  { min: 1, label: '1 contrato', rate: 84000 },
  { min: 2, label: '2 contratos', rate: 89600 },
  { min: 3, label: '3 o más contratos', rate: 98000 },
];

export function tarifaFor(contratos: number): number {
  let rate = 0;
  for (const t of MEDICO_AR_TARIFAS) if (contratos >= t.min) rate = t.rate;
  return rate;
}

// NetSuite lists (values confirmed with SuiteQL): customlistcustomlist_cryo_ejec_cta_med and
// customlistcustomlist_cryo_cond_fact. A value added later shows as "#id" until it's added here.
const VISITADORAS: Record<string, string> = {
  '1': 'Bassini Mariana',
  '2': 'Muller Florencia',
  '3': 'Salvador Natalia',
  '4': 'Malfatti Silvina',
};
const CONDICION_FACTURACION: Record<string, string> = {
  '1': 'Responsable Inscripto',
  '2': 'Monotributista/Consumidor final',
};

export interface MedicoArContract {
  netsuiteId: string;
  numero: string | null;
  fechaAlta: string; // YYYY-MM-DD (Fecha de alta)
  cliente: string | null;
  estatus: string;
  vendedor: string | null;
}

export interface MedicoArRow {
  medicoId: string;
  nombre: string;
  cuit: string | null;
  condicionFacturacion: string | null;
  cbu: string | null;
  alias: string | null;
  visitadora: string | null;
  contratos: number;
  tarifa: number;
  total: number;
  contracts: MedicoArContract[];
}

export interface MedicoArMonth {
  month: string; // YYYY-MM
  medicos: MedicoArRow[];
  totalContratos: number;
  totalPagar: number;
}

export interface MedicosArgentinaReport {
  from: string;
  to: string;
  tarifas: typeof MEDICO_AR_TARIFAS;
  months: MedicoArMonth[];
}

interface Row {
  contract_id: string;
  numero: string | null;
  contract_name: string | null;
  fecha: Date | string;
  estatus: string | null;
  cliente: string | null;
  vendedor: string | null;
  medico_id: string;
  medico_nombre: string | null;
  cuit: string | null;
  cbu: string | null;
  alias: string | null;
  condicion: string | null;
  ejecutivo: string | null;
}

const isoDate = (value: Date | string): string => (value instanceof Date ? value.toISOString().slice(0, 10) : String(value).slice(0, 10));
const lastDayOfMonth = (ym: string): string => {
  const [y, m] = ym.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
};

/** `from` / `to` are months (YYYY-MM), both inclusive. Newest month first; doctors by total, then name. */
export async function getMedicosArgentinaReport(db: Knex, from: string, to: string): Promise<MedicosArgentinaReport> {
  const fecha = `TRY_CONVERT(date, C.custrecord_cryo_finicio, 103)`;
  const rows = (await db('netsuite_contracts as C')
    .join('netsuite_medicos as M', 'M.netsuite_id', 'C.custrecord_cryo_ginecoloco')
    .leftJoin('netsuite_customers as CUST', 'CUST.netsuite_id', 'C.custrecord_cryo_titularcontrato')
    .leftJoin('netsuite_employees as VEND', 'VEND.netsuite_id', 'C.custrecord_cryo_vendedor')
    .where('C.custrecord_cryo_subsidiariacontrato', AR_SUBSIDIARIA)
    .whereRaw(`ISNULL(C.isinactive, 'F') <> 'T'`)
    .whereRaw(`${fecha} BETWEEN ? AND ?`, [`${from}-01`, lastDayOfMonth(to)])
    .select(
      'C.netsuite_id as contract_id',
      'C.custrecord_cryo_numerocontrato as numero',
      'C.name as contract_name',
      db.raw(`${fecha} as fecha`),
      'C.custrecord_cryo_estatus as estatus',
      'CUST.companyname as cliente',
      'VEND.entityid as vendedor',
      'M.netsuite_id as medico_id',
      'M.name as medico_nombre',
      'M.custrecord_cryo_cuit as cuit',
      db.raw(`JSON_VALUE(M.raw_data, '$.custrecordcustrecord_cryo_cbu') as cbu`),
      db.raw(`JSON_VALUE(M.raw_data, '$.custrecordcustrecord_cryo_alias') as alias`),
      db.raw(`JSON_VALUE(M.raw_data, '$.custrecordcustrecord_cryo_condicion_fact') as condicion`),
      db.raw(`JSON_VALUE(M.raw_data, '$.custrecordcustomlist_cryo_ejec_cta_med') as ejecutivo`),
    )
    .orderBy('fecha', 'asc')) as Row[];

  const byMonth = new Map<string, Map<string, MedicoArRow>>();
  for (const r of rows) {
    const fechaIso = isoDate(r.fecha);
    const month = fechaIso.slice(0, 7);
    const medicos = byMonth.get(month) ?? new Map<string, MedicoArRow>();
    byMonth.set(month, medicos);
    const medico =
      medicos.get(r.medico_id) ??
      ({
        medicoId: r.medico_id,
        nombre: (r.medico_nombre ?? '').trim() || `Médico #${r.medico_id}`,
        cuit: r.cuit,
        condicionFacturacion: r.condicion ? CONDICION_FACTURACION[r.condicion] ?? `#${r.condicion}` : null,
        cbu: r.cbu,
        alias: r.alias,
        visitadora: r.ejecutivo ? VISITADORAS[r.ejecutivo] ?? `#${r.ejecutivo}` : null,
        contratos: 0,
        tarifa: 0,
        total: 0,
        contracts: [],
      } satisfies MedicoArRow);
    medico.contracts.push({
      netsuiteId: r.contract_id,
      // The record name is the real contract code (AR-BI-2026-020155-3); numerocontrato is just its suffix.
      numero: r.contract_name ?? r.numero,
      fechaAlta: fechaIso,
      cliente: r.cliente,
      estatus: SERVICIO_STATUS_LABELS[r.estatus ?? ''] ?? (r.estatus ? `Estatus ${r.estatus}` : 'Sin estatus'),
      vendedor: r.vendedor,
    });
    medicos.set(r.medico_id, medico);
  }

  const months: MedicoArMonth[] = Array.from(byMonth.entries())
    .sort(([a], [b]) => (a < b ? 1 : -1))
    .map(([month, medicosMap]) => {
      const medicos = Array.from(medicosMap.values()).map((m) => {
        const contratos = m.contracts.length;
        const tarifa = tarifaFor(contratos);
        return { ...m, contratos, tarifa, total: contratos * tarifa };
      });
      medicos.sort((a, b) => b.total - a.total || a.nombre.localeCompare(b.nombre, 'es'));
      return {
        month,
        medicos,
        totalContratos: medicos.reduce((s, m) => s + m.contratos, 0),
        totalPagar: medicos.reduce((s, m) => s + m.total, 0),
      };
    });

  return { from, to, tarifas: MEDICO_AR_TARIFAS, months };
}
