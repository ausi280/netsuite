// CRM M0 + Plan de trabajo M1 (the new CRM that replaces the legacy Cryo.dbo CRM starts here).
//
//  - crm_audit_log: the "bitácora" every CRM action writes to - who, when, what. Generic
//    (entity + entity_id) so leads/tasks reuse it later.
//  - sales_goals: numeric monthly metas per vendedor (visitas médicas, prospectos), set by the
//    gerencia. A row applies from its year/month onwards until a later row replaces it, so a meta
//    stays fixed month after month and earlier months keep the meta they had (history). Venta
//    objetivos still come from the vendedor's niveles (see salesWorkPlanRepository.ts).
//  - sales_work_plans: gerencia approval of the month's plan - a vendedor's change after approval
//    withdraws it until the gerencia approves the changes.
//  - sales_work_plan_activities: status (planeada / realizada / cancelada), "fuera de plan" for a
//    visit registered without having been planned, and the visit that completed it.
//  - sales_visits: a registered visita médica - doctor's signature (PNG data URL) and the
//    location the vendedor registered it from.
exports.up = async function (knex) {
  await knex.schema.createTable('crm_audit_log', function (table) {
    table.increments('id').primary();
    table.string('entity', 50).notNullable(); // 'work_plan', 'work_plan_activity', 'sales_goal', 'visit'...
    table.string('entity_id', 100).notNullable();
    table.string('action', 100).notNullable();
    table.text('detail').nullable(); // human-readable summary
    table.string('user_email').nullable();
    table.string('user_name').nullable();
    table.datetime('created_at').notNullable().defaultTo(knex.fn.now());
    table.index(['entity', 'entity_id']);
  });

  await knex.schema.createTable('sales_goals', function (table) {
    table.increments('id').primary();
    table.string('vendedor_id').notNullable(); // netsuite_employees.netsuite_id
    table.integer('year').notNullable(); // applies from this month on
    table.integer('month').notNullable();
    table.integer('visitas').notNullable().defaultTo(0);
    table.integer('prospectos').notNullable().defaultTo(0);
    table.string('set_by').nullable(); // email
    table.unique(['vendedor_id', 'year', 'month']);
    table.timestamps(true, true);
  });

  await knex.schema.alterTable('sales_work_plans', function (table) {
    table.string('aprobado_por').nullable(); // email
    table.string('aprobado_por_nombre').nullable();
    table.datetime('aprobado_at').nullable();
    // Changes the vendedor made after the plan was approved - each one withdraws the approval and
    // counts here until the gerencia approves again (then back to 0).
    table.integer('cambios_desde_aprobacion').notNullable().defaultTo(0);
  });

  await knex.schema.alterTable('sales_work_plan_activities', function (table) {
    table.string('estado', 20).notNullable().defaultTo('planeada');
    table.boolean('fuera_plan').notNullable().defaultTo(false);
    table.datetime('realizada_at').nullable();
    table.integer('visita_id').nullable();
  });

  await knex.schema.createTable('sales_visits', function (table) {
    table.increments('id').primary();
    table.integer('plan_id').notNullable().references('id').inTable('sales_work_plans').index();
    table.integer('activity_id').nullable(); // not a FK: the activity row may be edited/cloned, the visit is the record
    table.string('vendedor_id').notNullable().index();
    table.date('fecha').notNullable();
    table.string('hora', 5).notNullable();
    table.string('medico_netsuite_id').nullable();
    table.string('medico_nombre').nullable();
    table.string('hospital_netsuite_id').nullable();
    table.string('hospital_nombre').nullable();
    table.string('tipo_visita', 50).notNullable(); // 'Médico' | 'Médico y asistente'
    table.text('nota').notNullable();
    table.text('firma').notNullable(); // data:image/png;base64,...
    table.decimal('lat', 9, 6).nullable();
    table.decimal('lng', 9, 6).nullable();
    table.integer('precision_m').nullable();
    table.boolean('fuera_plan').notNullable().defaultTo(false);
    table.string('registrado_por').nullable(); // email
    table.timestamps(true, true);
  });
};

exports.down = async function (knex) {
  await knex.schema.dropTable('sales_visits');
  await knex.schema.alterTable('sales_work_plan_activities', function (table) {
    table.dropColumn('estado');
    table.dropColumn('fuera_plan');
    table.dropColumn('realizada_at');
    table.dropColumn('visita_id');
  });
  await knex.schema.alterTable('sales_work_plans', function (table) {
    table.dropColumn('aprobado_por');
    table.dropColumn('aprobado_por_nombre');
    table.dropColumn('aprobado_at');
    table.dropColumn('cambios_desde_aprobacion');
  });
  await knex.schema.dropTable('sales_goals');
  await knex.schema.dropTable('crm_audit_log');
};
