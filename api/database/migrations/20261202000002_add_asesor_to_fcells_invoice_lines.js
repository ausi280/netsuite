// The invoice's "Asesor" (NetSuite's standard transaction `employee` field, relabelled on the FCells
// invoice form) - the vendedor FCells commissions are paid to, ahead of the FCells contract's own.
exports.up = async function (knex) {
  await knex.schema.alterTable('netsuite_fcells_invoice_lines', function (table) {
    table.string('asesor_id', 50).nullable();
  });
};

exports.down = async function (knex) {
  await knex.schema.alterTable('netsuite_fcells_invoice_lines', function (table) {
    table.dropColumn('asesor_id');
  });
};
