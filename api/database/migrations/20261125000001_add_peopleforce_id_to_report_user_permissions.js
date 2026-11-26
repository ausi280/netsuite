// Admin override for "which PeopleForce boss is this user": managers are normally found by matching
// their sign-in email to peopleforce_employees.email, but some bosses are in PeopleForce under a local
// company email (bancodecelulas.com, biocells.com.ar, ...) while they sign in with @cryoholdco.com.
// NULL = automatic (match by email).
exports.up = async function (knex) {
  await knex.schema.alterTable('report_user_permissions', (table) => {
    table.integer('peopleforce_id').nullable();
  });
};

exports.down = async function (knex) {
  await knex.schema.alterTable('report_user_permissions', (table) => {
    table.dropColumn('peopleforce_id');
  });
};
