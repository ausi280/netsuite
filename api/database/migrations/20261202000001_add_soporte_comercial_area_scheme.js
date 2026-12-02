// Comisiones por área: the "Soporte Comercial" esquema, as the gerencia's monthly sheet has it.
// Every indicador but the last is captured by hand (its data lives in other systems); the last is
// the same company CORE facturado vs budget the other esquemas use. Metas change month to month,
// so none has a meta_default. Editable from the page afterwards.
exports.up = async function (knex) {
  const existing = await knex('area_commission_schemes').where({ clave: 'soportecomercial' }).first();
  if (existing) return;
  const [row] = await knex('area_commission_schemes').insert({ clave: 'soportecomercial', nombre: 'Soporte Comercial', orden: 3 }).returning('id');
  const scheme_id = typeof row === 'object' ? row.id : row;
  const ind = (orden, nombre, tipo, fuente, umbral_pct, descripcion, unidad = 'numero') => ({
    scheme_id,
    orden,
    nombre,
    tipo,
    fuente,
    umbral_pct,
    meta_default: null,
    descripcion,
    unidad,
  });
  await knex('area_commission_indicators').insert([
    ind(1, 'Candado: reporte semanal', 'candado', 'manual', 100, 'Solicitudes atendidas dentro de tiempo, sin demora en el reporte semanal - captura manual (meta = solicitudes, resultado = atendidas a tiempo).'),
    ind(2, 'Cumplimiento funciones', 'indicador', 'manual', 100, 'Funciones del mes cumplidas - captura manual.'),
    ind(3, 'Registros sin incidencias', 'indicador', 'manual', 90, 'Registros capturados sin incidencias - captura manual.'),
    ind(4, 'Seguimiento incidencias', 'indicador', 'manual', 100, 'Incidencias con seguimiento - captura manual.'),
    ind(5, 'Cumplimiento venta (meta global CORE)', 'indicador', 'venta_core_global', 100, 'Facturado general CORE de la compañía (sin IVA) contra el budget del mes.', 'monto'),
  ]);
};

exports.down = async function (knex) {
  const scheme = await knex('area_commission_schemes').where({ clave: 'soportecomercial' }).first();
  if (!scheme) return;
  const members = knex('area_commission_members').where({ scheme_id: scheme.id }).select('id');
  await knex('area_commission_values').whereIn('member_id', members).del();
  await knex('area_commission_members').where({ scheme_id: scheme.id }).del();
  await knex('area_commission_indicators').where({ scheme_id: scheme.id }).del();
  await knex('area_commission_schemes').where({ id: scheme.id }).del();
};
