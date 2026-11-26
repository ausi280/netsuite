import type { Request, Response } from 'express';
import knex from '../db/connection';
import { paramString } from './controller';
import { canView, isManager } from './commercialScope';
import { logAudit } from './crmAudit';
import { fail, leadRights, me, parseTaskInput, requireScope, visibility } from './crmLeadsController';
import { ACTIVE_STAGES, getLead } from './crmLeadsRepository';
import { TASK_RESULTS, createTask, finishTask, getAlerts, getCalendar, getTask, getTaskBoard } from './crmTasksRepository';

/**
 * CRM tasks (M3) - follow-ups on leads, the tasks board, the calendar (tasks + Plan de trabajo) and
 * in-app alerts. Same visibility as the leads (see crmLeadsController.ts). No email yet: alerts are
 * shown in the app.
 */

const isDate = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));

function ownerFilter(q: Record<string, unknown>): string | undefined {
  return typeof q.owner === 'string' && q.owner ? q.owner : undefined;
}

/** GET /api/reports/crm/tasks?owner= — pending tasks: vencidas / hoy / próximas. */
export async function getTaskBoardRoute(req: Request, res: Response): Promise<void> {
  const scope = await requireScope(req, res);
  if (!scope) return;
  const data = await getTaskBoard(knex, visibility(req, scope), ownerFilter(req.query as Record<string, unknown>));
  res.status(200).json({ success: true, data });
}

/** GET /api/reports/crm/calendar?from&to&owner= — tasks and Plan de trabajo activities. */
export async function getCalendarRoute(req: Request, res: Response): Promise<void> {
  const scope = await requireScope(req, res);
  if (!scope) return;
  const { from, to } = req.query;
  if (!isDate(from) || !isDate(to) || from > to) return fail(res, 400, 'Provide ?from=YYYY-MM-DD&to=YYYY-MM-DD.');
  if (Date.parse(to) - Date.parse(from) > 62 * 864e5) return fail(res, 400, 'El calendario muestra hasta 2 meses a la vez.');
  const data = await getCalendar(knex, visibility(req, scope), from, to, ownerFilter(req.query as Record<string, unknown>));
  res.status(200).json({ success: true, data });
}

/** GET /api/reports/crm/alerts — leads 24 h without any task, leads without a pending task, overdue tasks. */
export async function getAlertsRoute(req: Request, res: Response): Promise<void> {
  const scope = await requireScope(req, res);
  if (!scope) return;
  const data = await getAlerts(knex, visibility(req, scope));
  res.status(200).json({ success: true, data, isManager: isManager(scope) });
}

/** POST /api/reports/crm/leads/:id/tasks — body { tipo, fecha, hora, nota, owner? }. The owner
 * defaults to the lead's; a gerente / Callcenter may give it to someone else in their scope. */
export async function createTaskRoute(req: Request, res: Response): Promise<void> {
  const scope = await requireScope(req, res);
  if (!scope) return;
  const id = Number(paramString(req.params.id));
  const lead = Number.isInteger(id) && id > 0 ? await getLead(knex, id) : undefined;
  if (!lead || !leadRights(req, scope, lead).view) return fail(res, 404, 'Ese folio no existe o no es de tu cartera.');
  if (!leadRights(req, scope, lead).work) return fail(res, 403, 'No puedes agendar tareas en este folio.');
  if (!ACTIVE_STAGES.includes(lead.etapa)) return fail(res, 400, 'El folio está cerrado: reactívalo para agendar tareas.');
  const input = parseTaskInput(req.body);
  if (typeof input === 'string') return fail(res, 400, `Tarea: ${input}`);

  const requested = typeof req.body?.owner === 'string' ? req.body.owner.trim() : '';
  let owner = lead.owner_vendedor_id;
  if (requested && requested !== (owner ?? 'bandeja')) {
    if (!isManager(scope)) return fail(res, 403, 'Solo la gerencia y Callcenter asignan tareas a otras personas.');
    if (requested === 'bandeja') {
      if (scope.kind !== 'all') return fail(res, 403, 'Solo Callcenter / Dirección asignan a la bandeja.');
      owner = null;
    } else {
      if (!canView(scope, requested)) return fail(res, 403, 'Ese asesor no es de tu equipo.');
      owner = requested;
    }
  }
  const taskId = await createTask(knex, { leadId: lead.id, owner, ...input, by: me(req) });
  await logAudit(knex, req, {
    entity: 'lead',
    entityId: lead.id,
    action: 'Tarea agendada',
    detail: `${input.tipo} · ${input.fecha} ${input.hora}${owner !== lead.owner_vendedor_id ? ' · para otra persona' : ''}${input.nota ? ` — ${input.nota}` : ''}`,
  });
  res.status(201).json({ success: true, data: { id: taskId } });
}

/** POST /api/reports/crm/tasks/:id/finish — body { resultado, comentario, siguiente?: { tipo, fecha, hora, nota } }. */
export async function finishTaskRoute(req: Request, res: Response): Promise<void> {
  const scope = await requireScope(req, res);
  if (!scope) return;
  const id = Number(paramString(req.params.id));
  const task = Number.isInteger(id) && id > 0 ? await getTask(knex, id) : undefined;
  if (!task) return fail(res, 404, 'La tarea no existe.');
  const rights = leadRights(req, scope, { owner_vendedor_id: task.lead_owner, created_by_email: task.lead_created_by_email });
  const mine = task.owner_vendedor_id !== null && task.owner_vendedor_id === scope.selfVendedorId;
  if (!rights.work && !mine) return fail(res, 403, 'No puedes cerrar esta tarea.');
  if (task.estado !== 'pendiente') return fail(res, 400, 'Esta tarea ya está cerrada.');

  const resultado = typeof req.body?.resultado === 'string' && (TASK_RESULTS as readonly string[]).includes(req.body.resultado) ? req.body.resultado : null;
  if (!resultado) return fail(res, 400, 'Elige el resultado.');
  const comentario = typeof req.body?.comentario === 'string' ? req.body.comentario.trim().slice(0, 2000) || null : null;
  const siguiente = req.body?.siguiente ? parseTaskInput(req.body.siguiente) : null;
  if (typeof siguiente === 'string') return fail(res, 400, `Siguiente tarea: ${siguiente}`);

  await finishTask(knex, task.id, { resultado, comentario, by: me(req).email });
  await logAudit(knex, req, { entity: 'lead', entityId: task.lead_id, action: 'Tarea finalizada', detail: `${task.tipo} · ${resultado}${comentario ? ` — ${comentario}` : ''}` });
  if (siguiente && ACTIVE_STAGES.includes(task.lead_etapa)) {
    await createTask(knex, { leadId: task.lead_id, owner: task.owner_vendedor_id, ...siguiente, by: me(req) });
    await logAudit(knex, req, { entity: 'lead', entityId: task.lead_id, action: 'Siguiente tarea agendada', detail: `${siguiente.tipo} · ${siguiente.fecha} ${siguiente.hora}` });
  }
  res.status(200).json({ success: true });
}
