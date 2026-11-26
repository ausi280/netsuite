import type { Request } from 'express';
import type { Knex } from 'knex';
import { descendantsOf, loadPeopleforce, resolveManagerId } from './asistenciaRepository';
import { resolveSelfPlanVendedorId } from './salesWorkPlanRepository';

/**
 * Who a signed-in user may see and manage in the commercial CRM (Plan de trabajo, leads, and tasks
 * later):
 *
 *  - 'all'  every vendedor and the Callcenter queue. Two flavors:
 *           - Dirección / admin (manager: true): same grant the gerencia already used for the
 *             commissions report - admin, or 'contracts' + 'commissions'. Also sets metas and
 *             approves plans.
 *           - Callcenter (manager: false): the 'crm_all' grant. Sees and assigns every lead, but
 *             doesn't set metas or approve plans.
 *  - 'team' (Gerente de zona): the vendedores who report to them in PeopleForce, directly or
 *           through other managers (same tree as the Asistencia report), matched to NetSuite
 *           employees by email. No grant needed - having a team is enough.
 *  - 'self' (Vendedor): only their own records.
 *
 * A gerente who also sells keeps a self plan of their own, but can't approve it or set its metas:
 * that belongs to their own boss (see canManage).
 */

export type CommercialScope =
  | { kind: 'all'; manager: boolean; selfVendedorId: string | null }
  | { kind: 'team'; vendedorIds: Set<string>; selfVendedorId: string | null }
  | { kind: 'self'; selfVendedorId: string };

/** Mirrors isCommissionsFullAccessAllowed (contractReportsController.ts) - inlined to stay free of
 * that module's import chain, since controller.ts imports this file. */
function hasDireccionAccess(req: Request): boolean {
  const p = req.permissions;
  return Boolean(p && (p.isAdmin || (p.allowedEntities.has('contracts') && p.allowedEntities.has('commissions'))));
}

function hasCallcenterAccess(req: Request): boolean {
  return Boolean(req.permissions?.allowedEntities.has('crm_all'));
}

async function teamVendedorIds(db: Knex, managerId: number): Promise<Set<string>> {
  const people = await loadPeopleforce(db);
  const ids = descendantsOf(people, managerId);
  const emails = [...new Set(people.filter((p) => ids.has(p.id) && p.email).map((p) => p.email as string))];
  const out = new Set<string>();
  for (let i = 0; i < emails.length; i += 1000) {
    const chunk = emails.slice(i, i + 1000);
    const rows = (await db('netsuite_employees')
      .whereRaw(`LOWER(email) IN (${chunk.map(() => '?').join(',')})`, chunk)
      .select('netsuite_id')) as Array<{ netsuite_id: string }>;
    rows.forEach((r) => out.add(r.netsuite_id));
  }
  return out;
}

// One resolution per request - several helpers of the same request may ask.
const perRequest = new WeakMap<Request, Promise<CommercialScope | null>>();

export function resolveCommercialScope(db: Knex, req: Request): Promise<CommercialScope | null> {
  let pending = perRequest.get(req);
  if (!pending) {
    pending = computeScope(db, req);
    perRequest.set(req, pending);
  }
  return pending;
}

async function computeScope(db: Knex, req: Request): Promise<CommercialScope | null> {
  const email = req.auditUser?.username ?? null;
  const selfVendedorId = await resolveSelfPlanVendedorId(db, email);
  if (hasDireccionAccess(req)) return { kind: 'all', manager: true, selfVendedorId };
  if (hasCallcenterAccess(req)) return { kind: 'all', manager: false, selfVendedorId };

  const managerId = await resolveManagerId(db, { oid: req.auditUser?.oid ?? null, email }).catch(() => null);
  if (managerId !== null) {
    const vendedorIds = await teamVendedorIds(db, managerId);
    if (selfVendedorId) vendedorIds.delete(selfVendedorId);
    if (vendedorIds.size > 0) return { kind: 'team', vendedorIds, selfVendedorId };
  }

  return selfVendedorId ? { kind: 'self', selfVendedorId } : null;
}

/** May see this vendedor's records. */
export function canView(scope: CommercialScope, vendedorId: string): boolean {
  if (scope.kind === 'all') return true;
  if (scope.selfVendedorId === vendedorId) return true;
  return scope.kind === 'team' && scope.vendedorIds.has(vendedorId);
}

/** May act as this vendedor's gerente (metas, approval) - never on their own plan, unless Dirección. */
export function canManage(scope: CommercialScope, vendedorId: string): boolean {
  if (scope.kind === 'all') return scope.manager;
  return scope.kind === 'team' && scope.vendedorIds.has(vendedorId);
}

/** Sees other people's records (team views, lead assignment). */
export function isManager(scope: CommercialScope): boolean {
  return scope.kind !== 'self';
}

/** Vendedor ids this scope covers - null = everyone. */
export function scopeVendedorIds(scope: CommercialScope): string[] | null {
  if (scope.kind === 'all') return null;
  const ids = scope.kind === 'team' ? [...scope.vendedorIds] : [];
  if (scope.selfVendedorId) ids.push(scope.selfVendedorId);
  return ids;
}
