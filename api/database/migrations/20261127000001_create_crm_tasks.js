// CRM M3 - follow-up tasks on leads (seguimiento de venta).
//
// A task belongs to a lead and to whoever must do it (normally the lead's owner; NULL = the
// Callcenter queue, like the lead). Pending tasks move with the lead when it's reassigned and are
// cancelled when the lead is cancelled or sold. Finishing one records its result.
exports.up = async function (knex) {
  await knex.schema.createTable('crm_tasks', function (table) {
    table.increments('id').primary();
    table.integer('lead_id').notNullable().references('id').inTable('crm_leads').onDelete('CASCADE').index();
    table.string('owner_vendedor_id').nullable(); // netsuite_employees.netsuite_id; NULL = bandeja Callcenter
    table.string('tipo', 40).notNullable(); // Llamada, WhatsApp, Cita presencial, Cita digital, Correo, Videollamada
    table.date('fecha').notNullable();
    table.string('hora', 5).notNullable(); // HH:MM
    table.text('nota').nullable();
    table.string('estado', 20).notNullable().defaultTo('pendiente'); // pendiente | hecha | cancelada
    table.string('resultado', 60).nullable();
    table.text('comentario').nullable();
    table.string('asignada_por_email').nullable();
    table.string('asignada_por_nombre').nullable();
    table.datetime('completed_at').nullable();
    table.string('completed_by_email').nullable();
    table.timestamps(true, true);
    table.index(['owner_vendedor_id', 'estado', 'fecha']);
    table.index(['estado', 'fecha']);
  });
};

exports.down = async function (knex) {
  await knex.schema.dropTable('crm_tasks');
};
