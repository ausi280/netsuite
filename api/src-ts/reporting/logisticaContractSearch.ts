import type { Request, Response } from 'express';
import type { Knex } from 'knex';
import knex from '../db/connection';
import { getLegacyDb } from '../db/legacyDbConnection';

/**
 * Contract picker for the Logística form's "Recolección" and "Envío de KIT Cliente" requests - the requester can look up an
 * existing NetSuite contract (by folio del sistema anterior, contract name or titular/padre name)
 * and have the Id Cliente and contact fields filled in, or keep typing a folio by hand.
 * Mexican contracts only (name prefix "MX-") - the Logística flow is Mexico-only.
 */
export interface LogisticaContractOption {
  netsuite_id: string;
  name: string;
  folio_sistema_anterior: string | null;
  estatus: string | null;
  titular_nombre: string | null;
  titular_telefono: string | null;
  padres_nombre: string | null;
  padres_celular: string | null;
  /** The Paquete contratado dropdown option its active NetSuite services add up to - see paqueteOf. */
  paquete: string | null;
  /** The titular's address (Customer address book), one line. */
  domicilio: string | null;
  /** YYYY-MM-DD - the contract's custrecord_cryo_fechanacimiento (fecha probable / de nacimiento),
   * else CryoWeb Contrato.FechaProbable. */
  fecha_probable_parto: string | null;
}

/** Paquete contratado options (keep in sync with PAQUETES in web/src/config/logisticaTickets.ts),
 * from the contract's active service types: 1 SCU, 2 TCU, 15 Placenta, 4 Diente / 14 Pulpa dental.
 * ADN doesn't change the option; anything else is "Otro". */
function paqueteOf(tipos: Set<string>): string | null {
  if (tipos.size === 0) return null;
  const scu = tipos.has('1');
  const tcu = tipos.has('2');
  if (scu && tcu && tipos.has('15')) return 'SCU+TCU+Placenta';
  if (scu && tcu) return 'SCU+TCU';
  if (scu && !tipos.has('15')) return 'SCU';
  if (!scu && !tcu && (tipos.has('4') || tipos.has('14'))) return 'Diente';
  return 'Otro';
}

/** NetSuite's addrtext with its empty parts dropped ("8 #  , COL. X, , Puebla" -> "8, COL. X, Puebla"). */
function cleanAddress(text: string | null): string | null {
  if (!text) return null;
  const parts = text
    .replace(/\r?\n/g, ', ')
    .split(',')
    .map((p) => p.replace(/\s*#\s*$/, '').replace(/\s+/g, ' ').trim())
    .filter(Boolean);
  return parts.length ? parts.join(', ') : null;
}

/** Shipping-like address first: labelled DOMICILIO, default shipping, then non-invoicing rows. */
function addressRank(a: { label: string | null; defaultshipping: string | null; custrecord_cryo_facturacion: string | null }): number {
  if ((a.label ?? '').toUpperCase().includes('DOMICILIO')) return 0;
  if (a.defaultshipping === 'T') return 1;
  return a.custrecord_cryo_facturacion === 'T' ? 3 : 2;
}

const CONTRACT_STATUS_LABELS: Record<string, string> = {
  '1': 'Activo', '7': 'Cancelado', '8': 'Suspendido', '11': 'Disposición', '13': 'Retirado del Tanque',
};

const SEARCH_LIMIT = 15;

function likeEvery(qb: Knex.QueryBuilder, column: string, words: string[]): Knex.QueryBuilder {
  // LIKE wildcards in the input are escaped as [x] (SQL Server's bracket syntax).
  for (const word of words) qb.andWhere(column, 'like', `%${word.replace(/[%_[]/g, (ch) => `[${ch}]`)}%`);
  return qb;
}

/**
 * Every word of q must appear in one of: contract name, folio del sistema anterior, titular name or
 * padre/contacto name. Each source is searched on its own table and only then joined - one OR
 * across the three joined tables (220k contracts x 317k customers x 514k family members, no
 * full-text index) ran past two minutes.
 */
export async function searchLogisticaContracts(db: Knex, q: string): Promise<LogisticaContractOption[]> {
  const words = q.split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];

  const mxContracts = (column: string) =>
    likeEvery(db('netsuite_contracts').where('name', 'like', 'MX-%').andWhere('isinactive', 'F'), column, words).limit(SEARCH_LIMIT).pluck('netsuite_id');
  // Titulares / padres resolve to contracts inside SQL (IN subquery -> semi-join on the indexed
  // titular/padres columns), so a common surname isn't cut off at some person count first.
  const mxContractsOf = (personTable: string, nameColumn: string, contractColumn: string) =>
    db('netsuite_contracts')
      .where('name', 'like', 'MX-%')
      .andWhere('isinactive', 'F')
      .whereIn(contractColumn, likeEvery(db(personTable), nameColumn, words).select('netsuite_id'))
      .orderByRaw("CASE WHEN custrecord_cryo_estatus = '1' THEN 0 ELSE 1 END, TRY_CAST(netsuite_id AS INT) DESC")
      .limit(SEARCH_LIMIT)
      .pluck('netsuite_id');

  const found = await Promise.all([
    mxContracts('name'),
    mxContracts('custrecord_cryo_contratosistemaanterior'),
    mxContractsOf('netsuite_customers', 'companyname', 'custrecord_cryo_titularcontrato'),
    mxContractsOf('netsuite_family_members', 'custrecord_cryo_nombremiembro', 'custrecord_cryo_padres'),
  ]);
  const contractIds = [...new Set(found.flat() as string[])];
  if (contractIds.length === 0) return [];

  const qb = db('netsuite_contracts as C')
    .leftJoin('netsuite_customers as CUST', 'CUST.netsuite_id', 'C.custrecord_cryo_titularcontrato')
    .leftJoin('netsuite_family_members as PADRES', 'PADRES.netsuite_id', 'C.custrecord_cryo_padres')
    .whereIn('C.netsuite_id', contractIds)
    .select(
      'C.netsuite_id',
      'C.name',
      'C.custrecord_cryo_contratosistemaanterior as folio_sistema_anterior',
      'C.custrecord_cryo_estatus as estatus',
      'CUST.companyname as titular_nombre',
      db.raw('COALESCE(CUST.phone, CUST.custentitycustentity_cryo_telefono1) as titular_telefono'),
      'PADRES.custrecord_cryo_nombremiembro as padres_nombre',
      'PADRES.custrecord_cryo_telefonocelular as padres_celular',
      'C.custrecord_cryo_titularcontrato as titular_id',
      'C.custrecord_cryo_fechanacimiento as fecha_nacimiento_ns',
    )
    // Active contracts first, then newest - a renewed folio ("-2") outranks its cancelled original.
    .orderByRaw("CASE WHEN C.custrecord_cryo_estatus = '1' THEN 0 ELSE 1 END, TRY_CAST(C.netsuite_id AS INT) DESC")
    .limit(SEARCH_LIMIT);

  const rows: Array<Omit<LogisticaContractOption, 'paquete' | 'domicilio' | 'fecha_probable_parto'> & { titular_id: string | null; fecha_nacimiento_ns: string | null }> = await qb;
  const ids = rows.map((r) => r.netsuite_id);
  const titulares = [...new Set(rows.map((r) => r.titular_id).filter((t): t is string => Boolean(t)))];

  const [services, addresses, fpp] = await Promise.all([
    db('netsuite_services').whereIn('custrecord_cryo_idcontrato', ids).andWhere('isinactive', 'F').select('custrecord_cryo_idcontrato as contrato', 'custrecord_cryo_tipodeserv as tipo') as Promise<
      Array<{ contrato: string; tipo: string | null }>
    >,
    titulares.length
      ? (db('netsuite_customer_addresses')
          .whereIn('customer_id', titulares)
          .select('customer_id', 'label', 'defaultshipping', 'custrecord_cryo_facturacion', 'addrtext') as Promise<
          Array<{ customer_id: string; label: string | null; defaultshipping: string | null; custrecord_cryo_facturacion: string | null; addrtext: string | null }>
        >)
      : Promise.resolve([]),
    fechasProbables(rows),
  ]);

  const tiposBy = new Map<string, Set<string>>();
  for (const s of services) if (s.tipo) (tiposBy.get(s.contrato) ?? tiposBy.set(s.contrato, new Set()).get(s.contrato)!).add(s.tipo);
  const addressBy = new Map<string, string>();
  for (const a of [...addresses].sort((x, y) => addressRank(x) - addressRank(y))) {
    const text = cleanAddress(a.addrtext);
    if (text && !addressBy.has(a.customer_id)) addressBy.set(a.customer_id, text);
  }

  return rows.map(({ titular_id, fecha_nacimiento_ns, ...row }) => ({
    ...row,
    estatus: row.estatus ? CONTRACT_STATUS_LABELS[row.estatus] ?? row.estatus : null,
    paquete: paqueteOf(tiposBy.get(row.netsuite_id) ?? new Set()),
    domicilio: titular_id ? addressBy.get(titular_id) ?? null : null,
    fecha_probable_parto: nsDate(fecha_nacimiento_ns) ?? fpp.get(row.name) ?? (row.folio_sistema_anterior ? fpp.get(row.folio_sistema_anterior) : undefined) ?? null,
  }));
}

/** NetSuite's DD/MM/YYYY text -> YYYY-MM-DD (null when not a date). */
function nsDate(value: string | null): string | null {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec((value ?? '').trim());
  return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : null;
}

/** CryoWeb Contrato.FechaProbable keyed by NetSuite name and by folio. Best effort - if CryoWeb is
 * unreachable the search still answers, just without the date. */
async function fechasProbables(rows: Array<{ name: string; folio_sistema_anterior: string | null }>): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const names = rows.map((r) => r.name).filter(Boolean);
  const folios = rows.map((r) => r.folio_sistema_anterior).filter((f): f is string => Boolean(f));
  try {
    const legacy = (await getLegacyDb()('Cryo.dbo.Contrato')
      .whereNotNull('FechaProbable')
      .andWhere((qb) => {
        qb.whereIn('NetSuite', names.length ? names : ['']);
        if (folios.length) qb.orWhereIn('Folio', folios);
      })
      .select('NetSuite as name', 'Folio as folio', getLegacyDb().raw('CONVERT(varchar(10), FechaProbable, 23) as fpp'))) as Array<{ name: string | null; folio: string | null; fpp: string | null }>;
    for (const r of legacy) {
      if (!r.fpp || r.fpp < '1901') continue;
      if (r.name && !out.has(r.name)) out.set(r.name, r.fpp);
      if (r.folio && !out.has(r.folio)) out.set(r.folio, r.fpp);
    }
  } catch (error: any) {
    console.warn(`[logistica] FechaProbable lookup failed: ${error?.message}`);
  }
  return out;
}

/** GET /api/reports/logistica/contratos?q= - open to any signed-in user, same as the form itself. */
export async function searchLogisticaContractsRoute(req: Request, res: Response): Promise<void> {
  const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 100) : '';
  if (q.length < 3) {
    res.status(200).json({ success: true, data: [] });
    return;
  }
  res.status(200).json({ success: true, data: await searchLogisticaContracts(knex, q) });
}
