const env = require('../../config').env;
const PackageModel = require('../models/packageModel');
const axios = require('axios');
const OAuth = require('oauth-1.0a'); 
const crypto = require('crypto');
const knex = require('knex');
const pRetry = require('p-retry');

const netsuiteService = require('../services/netsuiteService');
const db = require('../../database');
const { shiftAnnuityDates, parseNsDate } = require('../services/contractAnnuityShift');

// Body param -> custrecord_cryo_tipodeserv id ('1' Sangre/SCU, '2' Tejido/TCU - same list the reports use).
const SERVICE_FECHA_FIELDS = [
  { param: 'fechaProcesamientoSangre', tipo: '1', label: 'Sangre' },
  { param: 'fechaProcesamientoTejido', tipo: '2', label: 'Tejido' },
];

// custrecord_cryo_sexo is a list field (customlist5147 "Sexo": H = Hombre, M = Mujer) - NetSuite
// stores the option's internal id, not the letter.
const SEXO_LIST_IDS = { H: '1', M: '2' };

class ErpController {

  constructor() {

    this.service = env.SERVICES.ERP;

    this.api = axios.create({
      baseURL: this.service.URL,
      headers: { 
        'Content-Type': 'application/json' 
      },
    });

  }

  syncNetsuiteData = async (req, res) => {
    try {
      const count = await netsuiteService.syncAndSaveData();
      const message = `Successfully synced ${count} records from NetSuite.`;

      if (res) {
        res.status(200).json({ success: true, message });
      }
      
      return { success: true, message };
    } catch (error) {
      console.error('Error syncing NetSuite data:', error);
      const message = 'An internal error occurred while syncing data from NetSuite.';
      
      if (res) {
        res.status(500).json({ success: false, message: error.message });
      }
      
      throw new Error(message);
    }
  }

  getEmployees = async (req, res) => {
    try {
      const employees = await netsuiteService.syncEmployees();
      return res.status(200).json({ success: true, count: employees.length, data: employees });
    } catch (error) {
      console.error('Error fetching employees from NetSuite:', error);
      return res.status(500).json({ success: false, message: error.message || 'Failed to fetch employees.' });
    }
  }

  runSuiteQL = async (req, res) => {
    try {
      const { q, queryKey, idField } = req.body;
      if (!q || typeof q !== 'string') {
        return res.status(400).json({ success: false, message: 'Missing or invalid "q" SuiteQL query in request body.' });
      }

      const rows = await netsuiteService.queryAndSaveSuiteQL(q, queryKey || 'suiteql', idField || 'id');
      return res.status(200).json({ success: true, count: rows.length, data: rows });
    } catch (error) {
      console.error('Error running SuiteQL query:', error);
      return res.status(500).json({ success: false, message: error.message || 'Failed to run SuiteQL query.' });
    }
  }

  /**
   * Resolves a customrecord1184 id from either an explicit contractId or a
   * contractName lookup against the record's `name` field. Throws on
   * zero or multiple matches rather than guessing.
   */
  #resolveContractId = async (contractId, contractName) => {
    if (contractId !== undefined && contractId !== null && contractId !== '') {
      return { id: String(contractId) };
    }

    // This account's NetSuite version doesn't support SuiteQL bound `params`
    // (added in NetSuite 2026.2), so the literal is escaped by doubling
    // single quotes, the standard SQL string-literal escape.
    const escapedName = String(contractName).replace(/'/g, "''");
    const matches = await netsuiteService.runSuiteQL(
      `SELECT id, name FROM customrecord1184 WHERE name = '${escapedName}'`,
    );

    if (matches.length === 0) {
      return { error: { status: 404, message: `No contract found with name "${contractName}".` } };
    }

    if (matches.length > 1) {
      return {
        error: {
          status: 409,
          message: `Multiple contracts found with name "${contractName}".`,
          candidateIds: matches.map((m) => m.id),
        },
      };
    }

    return { id: String(matches[0].id) };
  }

  updateContractFechas = async (req, res) => {
    try {
      const { contractId, contractName, fechaNacimiento, especimenNombre } = req.body;
      // fechaColecta and fechaProcesamiento are accepted as aliases for the same input -
      // callers have used both names; fechaColecta wins if both are somehow sent.
      const fechaColecta = req.body.fechaColecta || req.body.fechaProcesamiento;

      const hasId = contractId !== undefined && contractId !== null && contractId !== '';
      const hasName = contractName !== undefined && contractName !== null && contractName !== '';

      if (hasId === hasName) {
        return res.status(400).json({
          success: false,
          message: 'Provide exactly one of "contractId" or "contractName".',
        });
      }

      if (hasId && !/^\d+$/.test(String(contractId).trim())) {
        return res.status(400).json({ success: false, message: '"contractId" must be numeric.' });
      }

      const trimmedEspecimenNombre = typeof especimenNombre === 'string' ? especimenNombre.trim() : '';

      // sexo: "H" (hombre) or "M" (mujer), case-insensitive. Anything else is rejected rather than
      // ignored, so a typo never looks like a successful update.
      const hasSexo = req.body.sexo !== undefined && req.body.sexo !== null && req.body.sexo !== '';
      const sexo = hasSexo ? String(req.body.sexo).trim().toUpperCase() : null;
      if (hasSexo && !SEXO_LIST_IDS[sexo]) {
        return res.status(400).json({ success: false, message: '"sexo" must be "H" (hombre) or "M" (mujer).' });
      }

      // Per-service processing dates (custrecord_cryo_fecha_procesoserv lives on each
      // customrecord_cryo_servicios row, not on the contract) - Sangre and Tejido are processed on
      // different days, so each is optional and only the ones sent are written.
      const serviceFechas = SERVICE_FECHA_FIELDS
        .map((f) => ({ ...f, fecha: req.body[f.param] }))
        .filter((f) => f.fecha !== undefined && f.fecha !== null && f.fecha !== '');

      const badFecha = serviceFechas.find((f) => !/^\d{4}-\d{2}-\d{2}$/.test(String(f.fecha)));
      if (badFecha) {
        return res.status(400).json({ success: false, message: `"${badFecha.param}" must be a "YYYY-MM-DD" date.` });
      }

      if (!fechaNacimiento && !fechaColecta && !trimmedEspecimenNombre && !sexo && serviceFechas.length === 0) {
        return res.status(400).json({
          success: false,
          message: 'Provide at least one of "fechaNacimiento", "fechaColecta" (or "fechaProcesamiento"), "sexo", "especimenNombre", "fechaProcesamientoSangre" or "fechaProcesamientoTejido" to update.',
        });
      }

      const resolved = await this.#resolveContractId(contractId, contractName);
      if (resolved.error) {
        return res.status(resolved.error.status).json({
          success: false,
          message: resolved.error.message,
          ...(resolved.error.candidateIds ? { candidateIds: resolved.error.candidateIds } : {}),
        });
      }

      // Read the OLD confirmed birth date (needed below to compute the annuity day-shift) and/or
      // the linked espécimen id (custrecord_cryo_especimen, a customrecord_cryo_familia record)
      // before writing anything — both must be read before any write can invalidate them.
      let oldConf = null;
      let especimenId = null;
      if (fechaNacimiento || trimmedEspecimenNombre) {
        const [current] = await netsuiteService.runSuiteQL(
          `SELECT custrecord_cryo_fnacimientoconf, custrecord_cryo_especimen FROM customrecord1184 WHERE id = ${resolved.id}`,
        );
        oldConf = current?.custrecord_cryo_fnacimientoconf || null;
        especimenId = current?.custrecord_cryo_especimen || null;
      }

      if (trimmedEspecimenNombre && !especimenId) {
        return res.status(422).json({
          success: false,
          message: `Contract ${resolved.id} has no linked espécimen (custrecord_cryo_especimen) to rename.`,
        });
      }

      // Look the services up live (a just-created service may not be in the synced DB yet) and
      // reject a missing one before any write, so a bad request never leaves a half-applied update.
      let serviceTargets = [];
      if (serviceFechas.length > 0) {
        const tipos = serviceFechas.map((f) => f.tipo).join(', ');
        const services = await netsuiteService.runSuiteQL(
          `SELECT id, custrecord_cryo_tipodeserv FROM customrecord_cryo_servicios WHERE custrecord_cryo_idcontrato = ${resolved.id} AND isinactive = 'F' AND custrecord_cryo_tipodeserv IN (${tipos})`,
        );

        const missing = serviceFechas.find((f) => !services.some((s) => String(s.custrecord_cryo_tipodeserv) === f.tipo));
        if (missing) {
          return res.status(422).json({
            success: false,
            message: `Contract ${resolved.id} has no active ${missing.label} service to set "${missing.param}" on.`,
          });
        }

        // A few contracts carry more than one active service of the same type (twins / duplicates) -
        // the processing date applies to all of them.
        serviceTargets = serviceFechas.map((f) => ({
          ...f,
          ids: services.filter((s) => String(s.custrecord_cryo_tipodeserv) === f.tipo).map((s) => String(s.id)),
        }));
      }

      // Write the user-facing fields FIRST, before touching any partidas.
      // Updating a contract's partidas can bump the parent contract's own
      // internal revision in NetSuite, causing a later PATCH on the
      // contract to be rejected with a "record has changed" conflict even
      // though nothing here modified it concurrently — writing these fields
      // while the record is still untouched avoids that race for the
      // fields that matter most.
      const updated = {};
      if (fechaColecta) updated.custrecord_cryo_fechaprocesamientoi = fechaColecta;
      if (fechaNacimiento) {
        updated.custrecord_cryo_fnacimientoconf = fechaNacimiento;

        // Derived from the "YYYY-MM-DD" string directly (not a parsed Date) to sidestep
        // timezone/day-month-swap pitfalls. custrecord_cryo_mesnacimiento is zero-padded
        // ("08"), custrecord_cryo_mesnac_letra is not ("8") — matches the values NetSuite
        // itself already stores on existing contracts (see confirmed real records).
        const mesNacimiento = fechaNacimiento.split('-')[1];
        if (mesNacimiento) {
          updated.custrecord_cryo_mesnacimiento = mesNacimiento;
          updated.custrecord_cryo_mesnac_letra = String(parseInt(mesNacimiento, 10));
        }
      }

      const contractPatch = { ...updated };
      if (sexo) {
        contractPatch.custrecord_cryo_sexo = { id: SEXO_LIST_IDS[sexo] };
        updated.custrecord_cryo_sexo = sexo;
      }

      if (Object.keys(contractPatch).length > 0) {
        await this.#updateRecordWithRetry('customrecord1184', resolved.id, contractPatch);
      }

      let especimenUpdated = null;
      if (trimmedEspecimenNombre) {
        await this.#updateRecordWithRetry('customrecord_cryo_familia', especimenId, {
          custrecord_cryo_nombremiembro: trimmedEspecimenNombre,
        });
        especimenUpdated = { id: especimenId, nombre: trimmedEspecimenNombre };
      }

      const serviciosUpdated = [];
      for (const target of serviceTargets) {
        for (const serviceId of target.ids) {
          await this.#updateRecordWithRetry('customrecord_cryo_servicios', serviceId, {
            custrecord_cryo_fecha_procesoserv: target.fecha,
          });
          serviciosUpdated.push({ id: serviceId, tipo: target.label, fechaProcesamiento: target.fecha });
        }
      }

      let warning = null;

      if (fechaNacimiento) {
        const oldConfDate = parseNsDate(oldConf);
        const isSameDate = oldConfDate && oldConfDate.getTime() === new Date(`${fechaNacimiento}T00:00:00Z`).getTime();

        if (!isSameDate) {
          const newAnchor = await shiftAnnuityDates(resolved.id, fechaNacimiento, oldConf);
          if (newAnchor) {
            // This PATCH still comes after the partida writes above, so it
            // remains exposed to the same conflict. Retry it same as above,
            // but don't fail the whole request if it doesn't clear in
            // time — fechaNacimiento/fechaColecta already saved above.
            try {
              await this.#updateRecordWithRetry('customrecord1184', resolved.id, { custrecord_cryo_fecha_ini_ultima_a: newAnchor });
              updated.custrecord_cryo_fecha_ini_ultima_a = newAnchor;
            } catch (error) {
              warning = `fechaNacimiento/fechaColecta saved, but the annuity anchor date could not be updated: ${error.message}`;
              console.error(`Contract ${resolved.id}:`, warning);
            }
          }
        }
      }

      return res.status(200).json({
        success: true,
        contractId: resolved.id,
        updated,
        ...(especimenUpdated ? { especimenUpdated } : {}),
        ...(serviciosUpdated.length > 0 ? { serviciosUpdated } : {}),
        ...(warning ? { warning } : {}),
      });
    } catch (error) {
      console.error('Error updating contract fechas:', error);
      return res.status(500).json({ success: false, message: error.message || 'Failed to update contract fechas.' });
    }
  }

  /**
   * Resolves a netsuite_contracts row from the already-synced local DB (NOT live NetSuite, unlike
   * #resolveContractId above) - a pure read like "does this contract have debt" is both faster and
   * safer to answer from the synced mirror than round-tripping to NetSuite's API, and it's the
   * only place a folioSistemaAnterior lookup is even possible at all (that column isn't something
   * #resolveContractId's live SuiteQL path looks up).
   */
  #resolveContractRow = async (contractId, contractName, folioSistemaAnterior) => {
    const qb = db('netsuite_contracts').select('netsuite_id', 'name', 'custrecord_cryo_contratosistemaanterior as folio_sistema_anterior');

    if (contractId !== undefined && contractId !== null && contractId !== '') {
      qb.where('netsuite_id', String(contractId));
    } else if (contractName !== undefined && contractName !== null && contractName !== '') {
      qb.where('name', String(contractName));
    } else {
      qb.where('custrecord_cryo_contratosistemaanterior', String(folioSistemaAnterior));
    }

    const matches = await qb;

    if (matches.length === 0) {
      return { error: { status: 404, message: 'No contract found for the given identifier.' } };
    }

    if (matches.length > 1) {
      return {
        error: {
          status: 409,
          message: 'Multiple contracts found for the given identifier.',
          candidateIds: matches.map((m) => m.netsuite_id),
        },
      };
    }

    return { row: matches[0] };
  }

  /**
   * POST /erp/contracts/debt - answers "does this contract have outstanding debt", identified by
   * exactly one of contractId (NetSuite internal id), contractName (NetSuite's own `name` field,
   * e.g. "MX-CC-2026-000196-1"), or folioSistemaAnterior (the legacy CryoCell folio).
   *
   * Adeudo total = the sum of every "Vencido" (custrecord_cryo_estatuspartida = '4') partida on
   * the contract whose own date has already passed - the SAME business rule already confirmed by
   * the user and used in the Cuentas report (api/src-ts/reporting/cuentasRepository.ts), NOT
   * Cryo.dbo.Contrato.TotalAdeudo (confirmed stale/wrong for this - see that file's comment).
   */
  getContractDebt = async (req, res) => {
    try {
      const { contractId, contractName, folioSistemaAnterior } = req.body;

      const provided = [contractId, contractName, folioSistemaAnterior].filter(
        (v) => v !== undefined && v !== null && v !== '',
      );

      if (provided.length !== 1) {
        return res.status(400).json({
          success: false,
          message: 'Provide exactly one of "contractId", "contractName", or "folioSistemaAnterior".',
        });
      }

      const resolved = await this.#resolveContractRow(contractId, contractName, folioSistemaAnterior);
      if (resolved.error) {
        return res.status(resolved.error.status).json({
          success: false,
          message: resolved.error.message,
          ...(resolved.error.candidateIds ? { candidateIds: resolved.error.candidateIds } : {}),
        });
      }

      const PARTIDA_ESTATUS_VENCIDO = '4';
      const [row] = await db('netsuite_partidas')
        .where('custrecord_cryo_numcontrato', resolved.row.netsuite_id)
        .andWhere('isinactive', 'F')
        .select(
          db.raw(
            `SUM(CASE WHEN custrecord_cryo_estatuspartida = ? AND TRY_CONVERT(date, custrecord_cryo_fechapartida, 103) < CAST(GETDATE() AS date) THEN TRY_CONVERT(decimal(18,2), custrecord_cryo_importepartida) END) as adeudo_total`,
            [PARTIDA_ESTATUS_VENCIDO],
          ),
        );

      const adeudoTotal = row && row.adeudo_total !== null ? Number(row.adeudo_total) : 0;

      return res.status(200).json({
        success: true,
        contractId: resolved.row.netsuite_id,
        contractName: resolved.row.name,
        folioSistemaAnterior: resolved.row.folio_sistema_anterior,
        tieneAdeudo: adeudoTotal > 0,
        adeudoTotal,
      });
    } catch (error) {
      console.error('Error checking contract debt:', error);
      return res.status(500).json({ success: false, message: error.message || 'Failed to check contract debt.' });
    }
  }

  /** Retries a NetSuite record PATCH on the known "record has changed" conflict; aborts immediately on anything else. */
  #updateRecordWithRetry = async (recordType, id, body) => {
    return pRetry(async () => {
      try {
        await netsuiteService.updateRecord(recordType, id, body);
      } catch (error) {
        if (error.message && error.message.includes('ha cambiado')) {
          throw error;
        }
        throw new pRetry.AbortError(error);
      }
    }, {
      retries: 3,
      minTimeout: 500,
      factor: 2,
      onFailedAttempt: (error) => {
        console.warn(`${recordType} ${id} update conflict, retrying (${error.retriesLeft} left)`);
      },
    });
  }

}

module.exports = new ErpController();
