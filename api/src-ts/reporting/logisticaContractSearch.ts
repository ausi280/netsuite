import type { Request, Response } from 'express';
import type { Knex } from 'knex';
import knex from '../db/connection';

/**
 * Contract picker for the Logística form's "Recolección" request - the requester can look up an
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
    )
    // Active contracts first, then newest - a renewed folio ("-2") outranks its cancelled original.
    .orderByRaw("CASE WHEN C.custrecord_cryo_estatus = '1' THEN 0 ELSE 1 END, TRY_CAST(C.netsuite_id AS INT) DESC")
    .limit(SEARCH_LIMIT);

  const rows: LogisticaContractOption[] = await qb;
  return rows.map((row) => ({ ...row, estatus: row.estatus ? CONTRACT_STATUS_LABELS[row.estatus] ?? row.estatus : null }));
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
