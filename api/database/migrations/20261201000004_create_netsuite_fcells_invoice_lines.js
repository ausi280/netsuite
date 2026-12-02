// FCells product lines of FCells' customer invoices (FV-FCELLS-..., subsidiaria 12) - the amount of
// an FCells sale. The FCells contract record (netsuite_fcells_contratos) carries no amount; its
// paciente is the invoice's customer, which is how the commissions report ties a line to the
// contract and its vendedor. Synced by fcellsInvoiceLineSyncService.ts.
exports.up = function (knex) {
  return knex.schema.createTable('netsuite_fcells_invoice_lines', function (table) {
    table.increments('id').primary();
    table.string('invoice_id').notNullable().index();
    table.string('line_id').notNullable();
    table.string('tranid', 60).nullable();
    table.date('trandate').nullable().index();
    table.string('customer_id').nullable().index();
    table.string('item_id').nullable();
    table.decimal('amount', 18, 2).nullable(); // positive, without IVA
    table.decimal('quantity', 18, 4).nullable();
    table.string('currency').nullable();
    table.string('status', 10).nullable();
    table.string('voided', 1).nullable();
    table.unique(['invoice_id', 'line_id']);
    table.timestamps(true, true);
  });
};

exports.down = function (knex) {
  return knex.schema.dropTable('netsuite_fcells_invoice_lines');
};
