// Colombia contracts - a separate NetSuite record from customrecord1184 ("Contrato Colombia",
// customrecord_nso_contract_colombia) - and their servicios (customrecord_nso_contract_services,
// Sangre/Tejido/ADN/Biorepositorio). Only the fields the reports use get their own column; the
// rest stays in raw_data.
exports.up = async function (knex) {
  await knex.schema.createTable('netsuite_colombia_contracts', (table) => {
    table.increments('id').primary();
    table.string('netsuite_id').notNullable().unique();
    table.string('name').nullable();
    table.string('created').nullable(); // raw NetSuite locale date text (DD/MM/YYYY), display only
    table.string('lastmodified').nullable(); // raw NetSuite locale date text, display only
    table.datetime('lastmodifieddate_dt').nullable().index(); // parsed, used for incremental-sync watermark
    table.json('links').nullable();
    table.string('isinactive').nullable();
    table.string('custrecord_nso_cc_marca_contrato_co').nullable().index(); // 11 Stem, 10 RedCord
    table.string('custrecord_nso_cc_subsidiary').nullable().index(); // 17 Cryoholdco Colombia, 18 RedCord de Colombia
    table.string('custrecord_nso_cc_status').nullable(); // 1 Activo, 2 Vencido, 4 Renovado, 6 Inactivo (considerado Abandono)
    table.string('custrecord_nso_cc_contract_number').nullable();
    table.string('custrecord_nso_cc_contracted_service').nullable();
    table.string('custrecord_nso_cc_holder_contract').nullable();
    table.string('custrecord_nso_cc_specimen').nullable();
    table.string('custrecord_nso_cc_seller').nullable();
    table.string('custrecord_nso_cc_date_added').nullable();
    table.string('custrecord_nso_cc_date_start').nullable();
    table.string('custrecord_nso_cc_date_end').nullable();
    table.string('custrecord_nso_cc_date_processing').nullable();
    table.string('custrecord_nso_cc_total_sale_amount').nullable();
    table.string('custrecord_nso_cc_currency').nullable();
    table.json('raw_data').nullable();
    table.timestamps(true, true);
  });

  await knex.schema.createTable('netsuite_colombia_contract_services', (table) => {
    table.increments('id').primary();
    table.string('netsuite_id').notNullable().unique();
    table.string('name').nullable();
    table.string('created').nullable();
    table.string('lastmodified').nullable();
    table.datetime('lastmodifieddate_dt').nullable().index();
    table.json('links').nullable();
    table.string('isinactive').nullable();
    table.string('custrecord_nso_cs_join_serv_to_master').nullable().index(); // netsuite_colombia_contracts.netsuite_id
    table.string('custrecord_nso_cs_contracted_service').nullable(); // 1 Sangre, 2 Tejido, 3 ADN, 10 Biorepositorio, 11 ADN triple play
    table.string('custrecord_nso_cs_service_status').nullable(); // 1 Activo, 2 Vencido, 3 Renovado, 5 Inactivo, 6 Cancelado
    table.string('custrecord_nso_cs_start_date').nullable();
    table.string('custrecord_nso_cs_end_date').nullable();
    table.string('custrecord_nso_cs_years_validity').nullable();
    table.json('raw_data').nullable();
    table.timestamps(true, true);
  });
};

exports.down = async function (knex) {
  await knex.schema.dropTableIfExists('netsuite_colombia_contract_services');
  await knex.schema.dropTableIfExists('netsuite_colombia_contracts');
};
