// CRM M4 - historia clínica (formato DO-CA-012-RE03) per titular of a lead.
//
//  - crm_clinical_histories: one per lead and titular (t1 / t2). Answers are stored by question id
//    (see crmClinicalHistoryForm.ts) with the form version they were answered against. The
//    titular's signature is only possible once the lead is a client; changing a signed history
//    removes the signature (it has to be signed again).
//  - crm_hc_links: one-time links for the client to fill their own history without signing in.
//    Only the SHA-256 of the token is stored; a link expires and is spent on submit.
exports.up = async function (knex) {
  await knex.schema.createTable('crm_clinical_histories', function (table) {
    table.increments('id').primary();
    table.integer('lead_id').notNullable().references('id').inTable('crm_leads').onDelete('CASCADE');
    table.string('titular', 2).notNullable(); // 't1' | 't2'
    table.string('form_version', 40).notNullable();
    table.string('nombre').notNullable();
    table.date('fecha_nacimiento').nullable();
    table.string('grupo_sanguineo', 5).nullable();
    table.text('respuestas').notNullable(); // JSON { [questionId]: { r: 'Sí' | 'No', d?: string } }
    table.integer('afirmativas').notNullable().defaultTo(0);
    table.text('notas').nullable();
    table.string('modo', 10).notNullable(); // 'asesor' | 'link'
    table.text('firma').nullable(); // data:image/png;base64,...
    table.datetime('firmada_at').nullable();
    table.string('firmada_via', 10).nullable(); // 'asesor' (in person) | 'link'
    table.string('updated_by_email').nullable();
    table.timestamps(true, true);
    table.unique(['lead_id', 'titular']);
  });

  await knex.schema.createTable('crm_hc_links', function (table) {
    table.increments('id').primary();
    table.integer('lead_id').notNullable().references('id').inTable('crm_leads').onDelete('CASCADE').index();
    table.string('titular', 2).notNullable();
    table.string('token_hash', 64).notNullable().unique();
    table.datetime('expires_at').notNullable();
    table.datetime('used_at').nullable();
    table.datetime('revoked_at').nullable();
    table.string('created_by_email').nullable();
    table.datetime('created_at').notNullable().defaultTo(knex.fn.now());
  });
};

exports.down = async function (knex) {
  await knex.schema.dropTable('crm_hc_links');
  await knex.schema.dropTable('crm_clinical_histories');
};
