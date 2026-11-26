// CRM M2 - leads (the new CRM that replaces the legacy Cryo.dbo CRM).
//
// During the transition both CRMs run side by side: every NEW lead is captured here, existing ones
// are finished in the legacy CRM (no migration). To keep reports comparable, the catalogs are
// seeded from the legacy CRM's active values (empresa 1), keeping their legacy ids.
//
//  - crm_catalog: tipos de canal, canales (parent = tipo) and motivos de cancelación.
//  - crm_leads: one folio per lead, titular 1 (mother) and optional titular 2. owner_vendedor_id
//    NULL = the Callcenter queue ("bandeja"). Names are also stored normalized (no accents, lower
//    case) for the duplicate check.
//  - crm_lead_phones: every phone of either titular, 10 digits, typed.
//  - crm_lead_stage_history: each stage change, for time-in-stage reporting.
const seed = require('../seed-data/crm_catalogs_legacy.json');

exports.up = async function (knex) {
  await knex.schema.createTable('crm_catalog', function (table) {
    table.increments('id').primary();
    table.string('kind', 30).notNullable(); // 'tipo_canal' | 'canal' | 'motivo'
    table.integer('legacy_id').nullable(); // Cryo.dbo id it was seeded from
    table.string('nombre', 150).notNullable();
    table.integer('parent_id').nullable(); // canal -> its tipo_canal
    table.boolean('digital').notNullable().defaultTo(false); // tipo_canal: online (Internet) vs offline
    table.boolean('activo').notNullable().defaultTo(true);
    table.integer('orden').notNullable().defaultTo(0);
    table.index(['kind', 'activo']);
  });

  await knex.schema.createTable('crm_leads', function (table) {
    table.increments('id').primary();
    table.string('folio', 20).nullable().unique(); // 'L-2026-000123', set right after insert
    table.string('etapa', 20).notNullable(); // lead | contacto | accion | persuasion | cierre | venta | no_calificado | baja
    table.boolean('calificado').notNullable().defaultTo(false);
    table.string('owner_vendedor_id').nullable().index(); // netsuite_employees.netsuite_id; NULL = bandeja Callcenter
    table.string('created_by_email').nullable();
    table.string('created_by_name').nullable();
    table.string('created_by_vendedor_id').nullable().index();
    table.date('fecha_alta').notNullable().index();
    table.date('fpp').nullable().index(); // NULL for FCells / Renew (no pregnancy)
    table.string('servicio', 50).notNullable();
    table.integer('tipo_canal_id').notNullable();
    table.integer('canal_id').notNullable();
    table.string('medico_netsuite_id').nullable();
    table.string('medico_nombre').nullable();
    table.string('asistente').nullable();
    table.string('referido').nullable();
    table.text('notas').nullable();
    table.integer('motivo_id').nullable(); // why it was cancelled (no_calificado / baja)
    table.text('motivo_comentario').nullable();
    table.datetime('cancelado_at').nullable();
    table.string('contrato').nullable(); // set when converted to venta (M6)
    table.date('fecha_venta').nullable();
    table.string('t1_nombre').notNullable();
    table.string('t1_nombre_norm').notNullable().index();
    table.string('t1_correo').nullable();
    table.string('t1_ciudad').nullable();
    table.string('t2_nombre').nullable();
    table.string('t2_nombre_norm').nullable().index();
    table.string('t2_correo').nullable();
    table.string('t2_ciudad').nullable();
    table.timestamps(true, true);
    table.index(['etapa']);
  });

  await knex.schema.createTable('crm_lead_phones', function (table) {
    table.increments('id').primary();
    table.integer('lead_id').notNullable().references('id').inTable('crm_leads').onDelete('CASCADE').index();
    table.string('titular', 2).notNullable(); // 't1' | 't2'
    table.string('tipo', 30).notNullable(); // Celular, Casa, Trabajo, WhatsApp, Otro
    table.string('telefono', 10).notNullable().index();
    table.boolean('principal').notNullable().defaultTo(false);
  });

  await knex.schema.createTable('crm_lead_stage_history', function (table) {
    table.increments('id').primary();
    table.integer('lead_id').notNullable().references('id').inTable('crm_leads').onDelete('CASCADE').index();
    table.string('etapa_from', 20).nullable();
    table.string('etapa_to', 20).notNullable();
    table.string('by_email').nullable();
    table.datetime('created_at').notNullable().defaultTo(knex.fn.now());
  });

  // Seed catalogs. Tipos first, so canales can point at their new ids.
  const tipoIds = new Map();
  for (const [i, t] of seed.tipos_canal.entries()) {
    const [row] = await knex('crm_catalog').insert({ kind: 'tipo_canal', legacy_id: t.legacy_id, nombre: t.nombre, digital: t.digital, orden: i }).returning('id');
    tipoIds.set(t.legacy_id, typeof row === 'object' ? row.id : row);
  }
  const canales = seed.canales.map((c, i) => ({ kind: 'canal', legacy_id: c.legacy_id, nombre: c.nombre, parent_id: tipoIds.get(c.tipo_legacy_id), orden: i }));
  const motivos = seed.motivos.map((m, i) => ({ kind: 'motivo', legacy_id: m.legacy_id, nombre: m.nombre, orden: i }));
  for (const rows of [canales, motivos]) {
    for (let i = 0; i < rows.length; i += 100) await knex('crm_catalog').insert(rows.slice(i, i + 100));
  }
};

exports.down = async function (knex) {
  await knex.schema.dropTable('crm_lead_stage_history');
  await knex.schema.dropTable('crm_lead_phones');
  await knex.schema.dropTable('crm_leads');
  await knex.schema.dropTable('crm_catalog');
};
