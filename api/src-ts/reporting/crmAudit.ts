import type { Request } from 'express';
import type { Knex } from 'knex';

/**
 * CRM bitácora (crm_audit_log) - every action on CRM records (work plans, visits, metas, and later
 * leads/tasks) leaves who/when/what here. Writing it never fails the action itself: a lost log line
 * is better than a vendedor's visit not being saved.
 */

export type AuditEntity =
  | 'work_plan'
  | 'work_plan_activity'
  | 'sales_goal'
  | 'visit'
  | 'lead'
  | 'area_commission'
  | 'area_commission_budget'
  | 'area_commission_member'
  | 'area_commission_indicator';

export interface AuditEntry {
  id: number;
  entity: string;
  entity_id: string;
  action: string;
  detail: string | null;
  user_email: string | null;
  user_name: string | null;
  created_at: string;
}

export interface AuditInput {
  entity: AuditEntity;
  entityId: string | number;
  action: string;
  detail?: string | null;
}

export async function logAudit(db: Knex, req: Request, entries: AuditInput | AuditInput[]): Promise<void> {
  const list = Array.isArray(entries) ? entries : [entries];
  if (list.length === 0) return;
  try {
    await db('crm_audit_log').insert(
      list.map((e) => ({
        entity: e.entity,
        entity_id: String(e.entityId),
        action: e.action.slice(0, 100),
        detail: e.detail ?? null,
        user_email: req.auditUser?.username ?? null,
        user_name: req.auditUser?.name ?? null,
      })),
    );
  } catch (error) {
    console.error('crm_audit_log insert failed', error);
  }
}

/** Bitácora actions that change a plan's content (and so need the gerencia's approval again). */
export const PLAN_CHANGE_ACTIONS = ['Actividad agregada', 'Actividad editada', 'Actividad eliminada', 'Actividad cancelada', 'Actividad reabierta', 'Actividades copiadas'];
export const PLAN_APPROVED_ACTION = 'Plan aprobado';

/** The plan's content changes since it was last approved (all of them if it never was), oldest first. */
export async function listPlanChangesSinceApproval(db: Knex, planId: number): Promise<AuditEntry[]> {
  const lastApproval = (await db('crm_audit_log')
    .where({ entity: 'work_plan', entity_id: String(planId), action: PLAN_APPROVED_ACTION })
    .max({ id: 'id' })
    .first()) as { id: number | null } | undefined;
  return (await db('crm_audit_log')
    .where({ entity: 'work_plan', entity_id: String(planId) })
    .whereIn('action', PLAN_CHANGE_ACTIONS)
    .andWhere('id', '>', lastApproval?.id ?? 0)
    .orderBy('id')
    .limit(200)
    .select('id', 'entity', 'entity_id', 'action', 'detail', 'user_email', 'user_name')
    .select(db.raw('CONVERT(varchar(19), created_at, 120) as created_at'))) as AuditEntry[];
}

/** Most recent first. `refs` = every (entity, id) pair that belongs to the record being viewed. */
export async function listAudit(db: Knex, refs: Array<{ entity: AuditEntity; entityId: string | number }>, limit = 100): Promise<AuditEntry[]> {
  if (refs.length === 0) return [];
  const rows = (await db('crm_audit_log')
    .where((qb) => {
      for (const ref of refs) qb.orWhere((w) => w.where('entity', ref.entity).andWhere('entity_id', String(ref.entityId)));
    })
    .orderBy('created_at', 'desc')
    .orderBy('id', 'desc')
    .limit(limit)
    .select('id', 'entity', 'entity_id', 'action', 'detail', 'user_email', 'user_name')
    // As stored ('YYYY-MM-DD HH:MM:SS', DB server time) - no JS Date timezone shift.
    .select(db.raw('CONVERT(varchar(19), created_at, 120) as created_at'))) as AuditEntry[];
  return rows;
}
