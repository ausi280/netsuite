// A vendedor's FCells nivel - FCells sales (FCells invoice lines, tied to the FCells contract and its vendedor) get their own
// tiered commission, independent from nivel_contratos and nivel_otros_contratos.
exports.up = async function (knex) {
  await knex.schema.alterTable('employee_details', (table) => {
    table.string('nivel_fcells', 50).nullable();
  });
};

exports.down = async function (knex) {
  await knex.schema.alterTable('employee_details', (table) => {
    table.dropColumn('nivel_fcells');
  });
};
