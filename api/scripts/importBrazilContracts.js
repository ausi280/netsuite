// Loads the Brazil (CordVida / CordCell) contracts export into brazil_contracts - Brazil isn't in
// NetSuite yet, so this file is the Reporte Administración's only source for it. Replaces the whole
// table on every run: re-run it with a newer export whenever the brands send one.
//
// Usage:
//   node scripts/importBrazilContracts.js                                  (database/data/brazil_contracts.csv, production)
//   node scripts/importBrazilContracts.js --file=C:/path/export.csv
//   node scripts/importBrazilContracts.js --env=development
//
// Expected columns: ID_CONTRATO,CONTRATO,MARCA,ESTATUS,FECHA_VENTA,FECHA_CANCELACIÓN,PRODUCTOS_CONTRATADOS
// (dates DD/MM/YYYY, "NULL" for empty).

const fs = require('fs');
const path = require('path');
const knex = require('knex');
const config = require('../config').env;

function parseArgs() {
  const args = {};
  for (const raw of process.argv.slice(2)) {
    const match = raw.match(/^--([^=]+)(?:=(.*))?$/);
    if (!match) continue;
    args[match[1]] = match[2] ?? true;
  }
  return args;
}

function buildDb(env) {
  const dbConfig = config.DB[env];
  if (!dbConfig) {
    console.error(`Unknown --env=${env} (expected "development" or "production").`);
    process.exit(1);
  }
  return knex({
    client: dbConfig.CLIENT,
    connection: {
      host: dbConfig.HOST,
      port: dbConfig.PORT,
      database: dbConfig.DATABASE,
      user: dbConfig.USER,
      password: dbConfig.PASSWORD,
    },
  });
}

const nullable = (value) => (value === undefined || value === '' || value.toUpperCase() === 'NULL' ? null : value);

/** DD/MM/YYYY -> YYYY-MM-DD. */
function parseDate(value) {
  const v = nullable(value);
  if (!v) return null;
  const match = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(v);
  if (!match) throw new Error(`Unexpected date "${v}"`);
  return `${match[3]}-${match[2].padStart(2, '0')}-${match[1].padStart(2, '0')}`;
}

// Each contract is one sample: "Coleta SCUP" is cord blood (Sangre), "Coleta TRT" is cord tissue
// (Tejido). Storage-only contracts (no Coleta) fall back to the name's TCUP marker - the product
// wins when they disagree, which CordCell's export often does.
function tipoOf(contrato, productos) {
  if (productos && /Coleta TRT/i.test(productos)) return 'Tejido';
  if (productos && /Coleta SCUP/i.test(productos)) return 'Sangre';
  return /TCUP/i.test(contrato) ? 'Tejido' : 'Sangre';
}

function parseCsv(file) {
  const lines = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/).filter((l) => l.trim() !== '');
  const header = lines.shift().split(',').map((h) => h.trim().toUpperCase());
  const expected = ['ID_CONTRATO', 'CONTRATO', 'MARCA', 'ESTATUS', 'FECHA_VENTA'];
  for (const col of expected) {
    if (!header.includes(col)) throw new Error(`Missing column ${col} (found: ${header.join(', ')})`);
  }
  const at = (name) => header.findIndex((h) => h.startsWith(name));
  const idx = {
    id: at('ID_CONTRATO'),
    contrato: at('CONTRATO'),
    marca: at('MARCA'),
    estatus: at('ESTATUS'),
    venta: at('FECHA_VENTA'),
    cancelacion: at('FECHA_CANCELACI'),
    productos: at('PRODUCTOS'),
  };

  return lines.map((line, i) => {
    const cols = line.split(',');
    if (cols.length !== header.length) throw new Error(`Line ${i + 2}: expected ${header.length} fields, got ${cols.length}`);
    const contrato = cols[idx.contrato].trim();
    const productos = nullable(cols[idx.productos]?.trim());
    return {
      marca: cols[idx.marca].trim().toUpperCase(),
      id_contrato: Number(cols[idx.id]),
      contrato,
      estatus: cols[idx.estatus].trim().toUpperCase(),
      fecha_venta: parseDate(cols[idx.venta]?.trim()),
      fecha_cancelacion: idx.cancelacion === -1 ? null : parseDate(cols[idx.cancelacion]?.trim()),
      productos,
      tipo: tipoOf(contrato, productos),
    };
  });
}

async function main() {
  const args = parseArgs();
  const env = args.env || 'production';
  const file = path.resolve(args.file || path.join(__dirname, '../database/data/brazil_contracts.csv'));
  const rows = parseCsv(file);
  const db = buildDb(env);

  try {
    console.log(`Database: ${config.DB[env].DATABASE} (${env})`);
    await db.transaction(async (trx) => {
      await trx('brazil_contracts').del();
      // SQL Server caps a statement at 2100 parameters - 8 columns × 200 rows stays under it.
      await db.batchInsert('brazil_contracts', rows, 200).transacting(trx);
    });

    const summary = await db('brazil_contracts').select('marca', 'tipo', 'estatus').count({ n: '*' }).groupBy('marca', 'tipo', 'estatus').orderBy(['marca', 'tipo', 'estatus']);
    console.log(`Imported ${rows.length} contracts from ${file}`);
    console.table(summary.map((r) => ({ ...r, n: Number(r.n) })));
  } finally {
    await db.destroy();
  }
}

main().catch((err) => {
  console.error(err.message || err);
  process.exit(1);
});
