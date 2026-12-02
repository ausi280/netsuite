// Comisiones por área (Post Venta, Call Center...) - commissions paid on indicadores instead of a
// sale percentage. See api/src-ts/reporting/areaCommissionsRepository.ts.
//
//  - area_commission_schemes: one per área ("esquema").
//  - area_commission_indicators: the esquema's indicadores, in order. tipo 'candado' = gate (if it
//    isn't met the month pays nothing); fuente = the automatic calculator that gives meta/resultado
//    ('manual' = captured by hand). umbral_pct = minimum compliance (90 = 90%). meta_default = the
//    fixed meta that applies every month unless overridden (null when the meta is computed).
//  - area_commission_members: people paid by an esquema, with their identity in every source:
//    email (new CRM), zammad_owner (Zammad owner_name, an email), legacy usuarios / vendedores in
//    Cryo.dbo (JSON arrays - one person has one per empresa).
//  - area_commission_values: per person, indicador and month - meta / resultado overrides (null =
//    use the automatic one) and the $ ganado, captured by hand.
//  - area_commission_budgets: the month's global CORE budget (sin IVA) for "Cumplimiento venta".
exports.up = async function (knex) {
  await knex.schema.createTable('area_commission_schemes', function (table) {
    table.increments('id').primary();
    table.string('clave', 30).notNullable().unique();
    table.string('nombre', 100).notNullable();
    table.boolean('activo').notNullable().defaultTo(true);
    table.integer('orden').notNullable().defaultTo(0);
  });

  await knex.schema.createTable('area_commission_indicators', function (table) {
    table.increments('id').primary();
    table.integer('scheme_id').notNullable().references('id').inTable('area_commission_schemes').index();
    table.integer('orden').notNullable().defaultTo(0);
    table.string('nombre', 150).notNullable();
    table.string('descripcion', 500).nullable();
    table.string('tipo', 20).notNullable().defaultTo('indicador'); // candado | indicador
    table.string('fuente', 40).notNullable().defaultTo('manual');
    table.string('unidad', 20).notNullable().defaultTo('numero'); // numero | monto
    table.decimal('umbral_pct', 7, 2).notNullable().defaultTo(100);
    table.decimal('meta_default', 18, 2).nullable();
    table.boolean('activo').notNullable().defaultTo(true);
    table.timestamps(true, true);
  });

  await knex.schema.createTable('area_commission_members', function (table) {
    table.increments('id').primary();
    table.integer('scheme_id').notNullable().references('id').inTable('area_commission_schemes').index();
    table.string('nombre', 150).notNullable();
    table.string('email', 150).nullable();
    table.string('zammad_owner', 150).nullable();
    table.string('legacy_usuario_ids', 200).nullable(); // JSON array of Cryo.dbo.Usuario.ID_Usuario
    table.string('legacy_vendedor_ids', 200).nullable(); // JSON array of Cryo.dbo.Vendedor.ID_Vendedor
    table.boolean('activo').notNullable().defaultTo(true);
    table.timestamps(true, true);
  });

  await knex.schema.createTable('area_commission_values', function (table) {
    table.increments('id').primary();
    table.integer('member_id').notNullable().references('id').inTable('area_commission_members').onDelete('CASCADE');
    table.integer('indicator_id').notNullable().references('id').inTable('area_commission_indicators');
    table.integer('year').notNullable();
    table.integer('month').notNullable();
    table.decimal('meta', 18, 2).nullable();
    table.decimal('real', 18, 2).nullable();
    table.decimal('monto', 18, 2).nullable();
    table.string('nota', 500).nullable();
    table.string('updated_by', 150).nullable();
    table.unique(['member_id', 'indicator_id', 'year', 'month']);
    table.timestamps(true, true);
  });

  await knex.schema.createTable('area_commission_budgets', function (table) {
    table.increments('id').primary();
    table.integer('year').notNullable();
    table.integer('month').notNullable();
    table.decimal('core_budget', 18, 2).notNullable();
    table.string('updated_by', 150).nullable();
    table.unique(['year', 'month']);
    table.timestamps(true, true);
  });

  // Seed the two esquemas the gerencia described (editable from the page afterwards).
  const [pv] = await knex('area_commission_schemes').insert({ clave: 'postventa', nombre: 'Post Venta', orden: 1 }).returning('id');
  const [cc] = await knex('area_commission_schemes').insert({ clave: 'callcenter', nombre: 'Call Center', orden: 2 }).returning('id');
  const pvId = typeof pv === 'object' ? pv.id : pv;
  const ccId = typeof cc === 'object' ? cc.id : cc;
  const ind = (scheme_id, orden, nombre, tipo, fuente, umbral_pct, meta_default, descripcion, unidad = 'numero') => ({
    scheme_id,
    orden,
    nombre,
    tipo,
    fuente,
    umbral_pct,
    meta_default,
    descripcion,
    unidad,
  });
  await knex('area_commission_indicators').insert([
    ind(pvId, 1, 'Candado: atención en ≤96 h', 'candado', 'pv_tickets_96h', 90, null, 'Tickets de Postventa del mes (Zammad) atendidos en 96 horas o menos. Meta = tickets nuevos del mes.'),
    ind(pvId, 2, 'Reembolsos atendidos', 'indicador', 'pv_reembolsos_atendidos', 100, 24, 'Reembolsos cerrados en el mes por la persona (Control de reembolsos). Meta fija mensual.'),
    ind(pvId, 3, 'Satisfacción al cliente y solicitud de retiro de muestra', 'indicador', 'pv_satisfaccion', 90, null, 'Tickets de Satisfacción e Información de retiro de muestra del mes resueltos antes de terminar el mes. Meta = tickets del mes.'),
    ind(pvId, 4, 'Retención de flujo de reembolsos', 'indicador', 'pv_retencion', 100, 7, 'Reembolsos cerrados con otra opción que no sea transferencia (anualidades, nuevo contrato, garantías).'),
    ind(pvId, 5, 'Cumplimiento venta (meta global CORE)', 'indicador', 'venta_core_global', 100, null, 'Facturado general CORE de la compañía (sin IVA) contra el budget del mes.', 'monto'),
    ind(ccId, 1, 'Candado: leads atendidos en 24 h', 'candado', 'cc_leads_24h', 95, null, 'Leads del mes en su base con una tarea registrada en 24 horas o menos. Meta = leads del mes.'),
    ind(ccId, 2, '% de citas agendadas (lead calificado)', 'indicador', 'cc_citas', 70, null, 'Leads activos del mes (no cancelados) que pasaron del Call Center a un asesor.'),
    ind(ccId, 3, 'Ventas directas', 'indicador', 'cc_ventas_directas', 100, 3, 'Leads que pasaron a un asesor y se vendieron en 5 días o menos desde su alta.'),
    ind(ccId, 4, 'Volumen llamada diaria', 'indicador', 'manual', 100, 100, 'Promedio de llamadas diarias (Genesys) - captura manual.'),
    ind(ccId, 5, 'Cumplimiento venta (meta global CORE)', 'indicador', 'venta_core_global', 100, null, 'Facturado general CORE de la compañía (sin IVA) contra el budget del mes.', 'monto'),
  ]);
};

exports.down = async function (knex) {
  await knex.schema.dropTable('area_commission_budgets');
  await knex.schema.dropTable('area_commission_values');
  await knex.schema.dropTable('area_commission_members');
  await knex.schema.dropTable('area_commission_indicators');
  await knex.schema.dropTable('area_commission_schemes');
};
