// Argentina (Biocells) contract status history - when each contract went Suspendido / Cancelado.
// NetSuite keeps no such date for Argentina, so this comes from the brand's own export, loaded by
// scripts/importArgentinaStatusChanges.js and read by the Reporte Administración (abandonos).
// cntcod = netsuite_contracts.custrecord_cryo_contratosistemaanterior.
exports.up = async function (knex) {
  await knex.schema.createTable('argentina_contract_status_changes', (table) => {
    table.increments('id').primary();
    table.string('cntcod', 20).notNullable();
    table.string('estado', 20).notNullable(); // Suspendido | Cancelado
    table.date('fecha').notNullable();
    table.datetime('imported_at').notNullable().defaultTo(knex.fn.now());
    table.index(['cntcod']);
  });
};

exports.down = async function (knex) {
  await knex.schema.dropTableIfExists('argentina_contract_status_changes');
};
