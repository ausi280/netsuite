// PeopleForce HR data, pulled straight from its public API (app.peopleforce.io/api/public/v2)
// into this database - replaces reading DwhCryoholdcoLatam_Prod.dbo.Peopleforce_S_Employee for the
// HR report. Employees include terminated staff (status=all), with their termination date.
// Only the fields the reports use get their own column; the rest stays in raw_data.
exports.up = async function (knex) {
  await knex.schema.createTable('peopleforce_employees', (table) => {
    table.increments('id').primary();
    table.integer('peopleforce_id').notNullable().unique();
    table.string('employee_number', 50).nullable();
    table.string('first_name').nullable();
    table.string('middle_name').nullable();
    table.string('last_name').nullable();
    table.string('full_name').nullable();
    table.string('email').nullable();
    table.boolean('active').nullable().index();
    table.integer('gender_id').nullable();
    table.string('gender_name', 50).nullable();
    table.date('date_of_birth').nullable();
    table.date('hired_on').nullable();
    table.date('probation_ends_on').nullable();
    table.date('termination_effective_on').nullable();
    table.integer('termination_type_id').nullable();
    table.integer('termination_reason_id').nullable();
    table.integer('position_id').nullable();
    table.string('position_name').nullable();
    table.string('job_level_name').nullable();
    table.string('employment_type_name').nullable();
    table.integer('location_id').nullable(); // country (México, Colombia, ...)
    table.string('location_name').nullable();
    table.integer('division_id').nullable(); // brand (CRYO-CELL, CRYOHOLDCO, ...)
    table.string('division_name').nullable();
    table.integer('department_id').nullable();
    table.string('department_name').nullable();
    table.integer('reporting_to_id').nullable();
    table.datetime('created_at_pf').nullable();
    table.datetime('updated_at_pf').nullable();
    table.json('raw_data').nullable();
    table.timestamps(true, true);
  });

  await knex.schema.createTable('peopleforce_leave_requests', (table) => {
    table.increments('id').primary();
    table.integer('peopleforce_id').notNullable().unique();
    table.integer('employee_id').nullable().index(); // peopleforce_employees.peopleforce_id
    table.integer('leave_type_id').nullable().index();
    table.string('leave_type_name').nullable(); // Vacaciones, Registro de Incapacidad, ...
    table.string('policy_name').nullable();
    table.string('activity_type', 50).nullable();
    table.string('state', 30).nullable(); // approved, pending, rejected, ...
    table.decimal('amount', 10, 2).nullable();
    table.decimal('hours', 10, 2).nullable();
    table.string('tracking_time_in', 20).nullable(); // days / hours
    table.date('starts_on').nullable().index();
    table.date('ends_on').nullable();
    table.string('comment', 2000).nullable();
    table.datetime('created_at_pf').nullable();
    table.datetime('updated_at_pf').nullable();
    table.json('raw_data').nullable();
    table.timestamps(true, true);
  });
};

exports.down = async function (knex) {
  await knex.schema.dropTableIfExists('peopleforce_leave_requests');
  await knex.schema.dropTableIfExists('peopleforce_employees');
};
