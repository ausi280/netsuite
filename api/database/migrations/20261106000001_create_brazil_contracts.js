// Brazil (CordVida / CordCell) contracts, which aren't in NetSuite yet - loaded from the brands' own
// export by scripts/importBrazilContracts.js and read by the Reporte Administración. Drop this
// table once Brazil is migrated to NetSuite.
exports.up = async function (knex) {
  await knex.schema.createTable('brazil_contracts', (table) => {
    table.increments('id').primary();
    table.string('marca', 20).notNullable(); // CORDVIDA | CORDCELL
    table.integer('id_contrato').notNullable(); // the brand's own id - CordVida and CordCell overlap
    table.string('contrato', 60).notNullable();
    table.string('estatus', 20).notNullable(); // ATIVO | CANCELADO | ENCERRADO
    table.date('fecha_venta').nullable();
    table.date('fecha_cancelacion').nullable();
    table.string('productos', 500).nullable();
    table.string('tipo', 10).notNullable(); // Sangre | Tejido
    table.datetime('imported_at').notNullable().defaultTo(knex.fn.now());
    table.unique(['marca', 'id_contrato']);
  });
};

exports.down = async function (knex) {
  await knex.schema.dropTableIfExists('brazil_contracts');
};
