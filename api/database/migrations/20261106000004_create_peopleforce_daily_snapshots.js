// One row per active employee per day (Mexico City date), written by the hourly PeopleForce
// employee sync - each run rewrites that day's rows, so the last run of the day is what stays.
// PeopleForce itself only keeps current state; this table is the day-by-day history (headcount,
// who was where, who was on leave) the HR report reads trends from.
exports.up = async function (knex) {
  await knex.schema.createTable('peopleforce_daily_snapshots', (table) => {
    table.increments('id').primary();
    table.date('snapshot_date').notNullable().index();
    table.integer('employee_id').notNullable(); // peopleforce_employees.peopleforce_id
    table.string('division_name').nullable(); // brand
    table.string('department_name').nullable();
    table.string('location_name').nullable(); // country
    table.string('gender_name', 50).nullable();
    table.string('position_name').nullable();
    table.string('job_level_name').nullable();
    table.boolean('on_leave').notNullable().defaultTo(false); // approved leave covering that day
    table.string('leave_type_name').nullable();
    table.datetime('captured_at').notNullable().defaultTo(knex.fn.now());
    table.unique(['snapshot_date', 'employee_id']);
  });
};

exports.down = async function (knex) {
  await knex.schema.dropTableIfExists('peopleforce_daily_snapshots');
};
