// Loads Argentina's contract status changes (Suspendido / Cancelado, with their date) into
// argentina_contract_status_changes - NetSuite has no cancellation date for Argentina, so this file
// is what lets the Reporte Administración count Biocells abandonos. Replaces the whole table on every
// run: re-run it with a newer export (the full history, not just the new rows).
//
// Usage:
//   node scripts/importArgentinaStatusChanges.js                           (database/data/argentina_status_changes.csv, production)
//   node scripts/importArgentinaStatusChanges.js --file=C:/path/export.csv
//   node scripts/importArgentinaStatusChanges.js --env=development
//
// Expected columns: CNTCOD,Estado netsuite,FECHAESTAD (date DD/MM/YYYY).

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

const ESTADOS = { suspendido: 'Suspendido', cancelado: 'Cancelado' };

/** DD/MM/YYYY -> YYYY-MM-DD. */
function parseDate(value, lineNo) {
  const match = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(value);
  if (!match) throw new Error(`Line ${lineNo}: unexpected date "${value}"`);
  return `${match[3]}-${match[2].padStart(2, '0')}-${match[1].padStart(2, '0')}`;
}

function parseCsv(file) {
  const lines = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/).filter((l) => l.trim() !== '');
  const header = lines.shift().split(',').map((h) => h.trim().toUpperCase());
  const idx = { cntcod: header.indexOf('CNTCOD'), estado: header.findIndex((h) => h.startsWith('ESTADO')), fecha: header.findIndex((h) => h.startsWith('FECHA')) };
  if (idx.cntcod === -1 || idx.estado === -1 || idx.fecha === -1) throw new Error(`Expected CNTCOD, Estado and FECHA columns (found: ${header.join(', ')})`);

  const seen = new Set();
  const rows = [];
  lines.forEach((line, i) => {
    const cols = line.split(',').map((c) => c.trim());
    const estado = ESTADOS[(cols[idx.estado] || '').toLowerCase()];
    if (!estado) throw new Error(`Line ${i + 2}: unknown estado "${cols[idx.estado]}"`);
    const row = { cntcod: cols[idx.cntcod], estado, fecha: parseDate(cols[idx.fecha], i + 2) };
    if (!/^\d+$/.test(row.cntcod)) throw new Error(`Line ${i + 2}: unexpected CNTCOD "${row.cntcod}"`);
    // The export repeats some changes verbatim - keep one.
    const key = `${row.cntcod}|${row.estado}|${row.fecha}`;
    if (seen.has(key)) return;
    seen.add(key);
    rows.push(row);
  });
  return rows;
}

async function main() {
  const args = parseArgs();
  const env = args.env || 'production';
  const file = path.resolve(args.file || path.join(__dirname, '../database/data/argentina_status_changes.csv'));
  const rows = parseCsv(file);
  const db = buildDb(env);

  try {
    console.log(`Database: ${config.DB[env].DATABASE} (${env})`);
    await db.transaction(async (trx) => {
      await trx('argentina_contract_status_changes').del();
      await db.batchInsert('argentina_contract_status_changes', rows, 500).transacting(trx);
    });

    const summary = await db('argentina_contract_status_changes').select('estado').count({ n: '*' }).min({ desde: 'fecha' }).max({ hasta: 'fecha' }).groupBy('estado');
    const unmatched = await db.raw(
      `SELECT DISTINCT H.cntcod FROM argentina_contract_status_changes H
       WHERE NOT EXISTS (SELECT 1 FROM netsuite_contracts C WHERE C.custrecord_cryo_subsidiariacontrato = '20'
                           AND LTRIM(RTRIM(C.custrecord_cryo_contratosistemaanterior)) = H.cntcod)`,
    );
    console.log(`Imported ${rows.length} status changes from ${file}`);
    console.table(summary.map((r) => ({ ...r, n: Number(r.n) })));
    if (unmatched.length) console.log(`No NetSuite contract for CNTCOD: ${unmatched.map((r) => r.cntcod).join(', ')}`);
  } finally {
    await db.destroy();
  }
}

main().catch((err) => {
  console.error(err.message || err);
  process.exit(1);
});
