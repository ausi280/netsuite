// es_meta marks the tier of each nivel that is the vendedor's monthly sales goal (the Metas report
// and the Plan de trabajo read it - see getVentaObjetivos). At most one per nivel; the API keeps it
// that way (setMetaTier clears the rest of the nivel in the same transaction).
//
// Backfill with the rule the commercial area gave (2026-11-27): CORE niveles -> 4th tier,
// otros contratos niveles (the ones used as employee_details.nivel_otros_contratos) -> 3rd tier.
exports.up = async function(knex) {
  const has = await knex.schema.hasColumn('commission_level_tiers', 'es_meta');
  if (!has) {
    await knex.schema.alterTable('commission_level_tiers', (table) => {
      table.boolean('es_meta').notNullable().defaultTo(false);
    });
  }

  await knex.raw(`
    WITH ordered AS (
      SELECT id, nivel, ROW_NUMBER() OVER (PARTITION BY nivel ORDER BY min_amount) AS n
      FROM commission_level_tiers
    )
    UPDATE T SET es_meta = 1
    FROM commission_level_tiers T
    JOIN ordered O ON O.id = T.id
    WHERE O.n = CASE WHEN O.nivel IN (SELECT DISTINCT nivel_otros_contratos FROM employee_details WHERE nivel_otros_contratos IS NOT NULL)
                     THEN 3 ELSE 4 END
      AND NOT EXISTS (SELECT 1 FROM commission_level_tiers X WHERE X.nivel = T.nivel AND X.es_meta = 1)
  `);
};

exports.down = async function(knex) {
  const has = await knex.schema.hasColumn('commission_level_tiers', 'es_meta');
  if (has) {
    await knex.schema.alterTable('commission_level_tiers', (table) => {
      table.dropColumn('es_meta');
    });
  }
};
