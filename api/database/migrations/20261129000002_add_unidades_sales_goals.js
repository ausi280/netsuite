// Venta en unidades: a monthly meta of CORE contracts sold, set by the gerencia like visitas and
// prospectos (same "applies from this month on" rows). NULL = no meta assigned (existing rows).
exports.up = async function(knex) {
  if (!(await knex.schema.hasColumn('sales_goals', 'unidades'))) {
    await knex.schema.alterTable('sales_goals', (table) => {
      table.integer('unidades').nullable();
    });
  }
};

exports.down = async function(knex) {
  if (await knex.schema.hasColumn('sales_goals', 'unidades')) {
    await knex.schema.alterTable('sales_goals', (table) => {
      table.dropColumn('unidades');
    });
  }
};
