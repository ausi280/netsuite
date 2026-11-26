// Colombia "Inactivo" (custrecord_nso_cc_status = 6) counts as an abandono in the Administración churn
// table, but NetSuite keeps no date for when a contract went Inactivo (custrecord_nso_cc_date_end is the
// planned expiry, years ahead). From now on the contract sync stamps that date itself (see
// ColombiaContractRepository.upsertMany). Contracts already Inactivo today get 1900-01-01 = "Inactivo
// before tracking started", so they are never counted as a new abandono in any period.
exports.up = async function (knex) {
  await knex.schema.alterTable('netsuite_colombia_contracts', (table) => {
    table.date('inactivo_desde').nullable();
  });
  await knex('netsuite_colombia_contracts').where('custrecord_nso_cc_status', '6').update({ inactivo_desde: '1900-01-01' });
};

exports.down = async function (knex) {
  await knex.schema.alterTable('netsuite_colombia_contracts', (table) => {
    table.dropColumn('inactivo_desde');
  });
};
