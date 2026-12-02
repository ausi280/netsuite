import Bottleneck from 'bottleneck';
import { getConfig, AppConfig } from './config';
import { createLogger } from './logger';
import db from './db/connection';
import { NetSuiteHttpClient } from './http/netsuiteHttpClient';
import { createRateLimiter } from './http/rateLimiter';
import { SyncStateRepository } from './repositories/syncStateRepository';
import { RawStoreRepository } from './repositories/rawStoreRepository';
import { CustomerRepository } from './repositories/customerRepository';
import { ContractRepository } from './repositories/contractRepository';
import { FamilyMemberRepository } from './repositories/familyMemberRepository';
import { ServiceRepository } from './repositories/serviceRepository';
import { InvoiceRepository } from './repositories/invoiceRepository';
import { PaymentRepository } from './repositories/paymentRepository';
import { PaymentInvoiceLinkRepository } from './repositories/paymentInvoiceLinkRepository';
import { FcellsInvoiceLineRepository } from './repositories/fcellsInvoiceLineRepository';
import { EmployeeRepository } from './repositories/employeeRepository';
import { ReceivableRepository } from './repositories/receivableRepository';
import { HospitalRepository } from './repositories/hospitalRepository';
import { PartidaRepository } from './repositories/partidaRepository';
import { ServiceTypeRepository } from './repositories/serviceTypeRepository';
import { ServicePackageRepository } from './repositories/servicePackageRepository';
import { SerialNumberRepository } from './repositories/serialNumberRepository';
import { MedicoRepository } from './repositories/medicoRepository';
import { MedicoColombiaRepository } from './repositories/medicoColombiaRepository';
import { VendorRepository } from './repositories/vendorRepository';
import { VendorTransactionRepository } from './repositories/vendorTransactionRepository';
import { VendorBillPaymentRepository } from './repositories/vendorBillPaymentRepository';
import { OtrosContratoRepository } from './repositories/otrosContratoRepository';
import { PeServicioRepository } from './repositories/peServicioRepository';
import { FcellsContratoRepository } from './repositories/fcellsContratoRepository';
import { ColombiaContractRepository } from './repositories/colombiaContractRepository';
import { ColombiaContractServiceRepository } from './repositories/colombiaContractServiceRepository';
import { CustomerAddressRepository } from './repositories/customerAddressRepository';
import { LeadRepository } from './repositories/leadRepository';
import { CurrencyRepository } from './repositories/currencyRepository';
import { ZammadTicketRepository } from './repositories/zammadTicketRepository';
import { CustomerSyncService } from './services/customerSyncService';
import { ContractSyncService } from './services/contractSyncService';
import { FamilyMemberSyncService } from './services/familyMemberSyncService';
import { ServiceSyncService } from './services/serviceSyncService';
import { InvoiceSyncService } from './services/invoiceSyncService';
import { PaymentSyncService } from './services/paymentSyncService';
import { PaymentInvoiceLinkSyncService } from './services/paymentInvoiceLinkSyncService';
import { FcellsInvoiceLineSyncService } from './services/fcellsInvoiceLineSyncService';
import { EmployeeSyncService } from './services/employeeSyncService';
import { ReceivableSyncService } from './services/receivableSyncService';
import { HospitalSyncService } from './services/hospitalSyncService';
import { PartidaSyncService } from './services/partidaSyncService';
import { ServiceTypeSyncService } from './services/serviceTypeSyncService';
import { ServicePackageSyncService } from './services/servicePackageSyncService';
import { SerialNumberSyncService } from './services/serialNumberSyncService';
import { MedicoSyncService } from './services/medicoSyncService';
import { MedicoColombiaSyncService } from './services/medicoColombiaSyncService';
import { VendorSyncService } from './services/vendorSyncService';
import { VendorTransactionSyncService } from './services/vendorTransactionSyncService';
import { VendorBillPaymentSyncService } from './services/vendorBillPaymentSyncService';
import { OtrosContratoSyncService } from './services/otrosContratoSyncService';
import { PeServicioSyncService } from './services/peServicioSyncService';
import { FcellsContratoSyncService } from './services/fcellsContratoSyncService';
import { ColombiaContractSyncService, ColombiaContractServiceSyncService } from './services/colombiaContractSyncService';
import { CustomerAddressSyncService } from './services/customerAddressSyncService';
import { LeadSyncService } from './services/leadSyncService';
import { CurrencySyncService } from './services/currencySyncService';
import { DomiciliacionPushService } from './services/domiciliacionPushService';
import { ZammadTicketSyncService } from './services/zammadTicketSyncService';
import { SyncOrchestrator } from './orchestrator/syncOrchestrator';
import { ZammadHttpClient } from './http/zammadHttpClient';
import { PeopleforceHttpClient } from './http/peopleforceHttpClient';
import { PeopleforceEmployeeSyncService, PeopleforceLeaveRequestSyncService } from './services/peopleforceSyncService';
import { getZammadConfig, getZammadDirectConfig, getPeopleforceConfig, type ZammadDirectConfig } from './config';
import type { EntitySyncService } from './services/types';

export interface Bootstrapped {
  orchestrator: SyncOrchestrator;
  config: AppConfig;
  /** Shared NetSuite HTTP client (OAuth1-signed, rate-limited, retried) - exposed so callers
   * outside the sync pipeline (e.g. the reporting API's contract-edit endpoint) can also read/write
   * NetSuite without constructing a second client. */
  http: NetSuiteHttpClient;
}

let cached: Bootstrapped | null = null;

/** Composition root: config -> logger -> http -> repositories -> services -> orchestrator. Memoized. */
export function bootstrap(): Bootstrapped {
  if (cached) return cached;

  const config = getConfig();
  const rateLimiter = createRateLimiter(config.erp.SYNC.RATE_LIMIT);
  const http = new NetSuiteHttpClient(config.erp, rateLimiter, createLogger('http'));

  const syncState = new SyncStateRepository(db);
  const rawStore = new RawStoreRepository(db);
  const overlapMinutes = config.erp.SYNC.OVERLAP_BUFFER_MINUTES;

  const services: EntitySyncService[] = [
    new CustomerSyncService(db, http, syncState, rawStore, new CustomerRepository(db), overlapMinutes),
    new ContractSyncService(db, http, syncState, rawStore, new ContractRepository(db), overlapMinutes),
    new FamilyMemberSyncService(db, http, syncState, rawStore, new FamilyMemberRepository(db), overlapMinutes),
    new ServiceSyncService(db, http, syncState, rawStore, new ServiceRepository(db), overlapMinutes),
    new InvoiceSyncService(db, http, syncState, rawStore, new InvoiceRepository(db), overlapMinutes),
    new PaymentSyncService(db, http, syncState, rawStore, new PaymentRepository(db), overlapMinutes),
    new EmployeeSyncService(db, http, syncState, rawStore, new EmployeeRepository(db), overlapMinutes),
    new ReceivableSyncService(db, http, syncState, rawStore, new ReceivableRepository(db)),
    new HospitalSyncService(db, http, syncState, rawStore, new HospitalRepository(db), overlapMinutes),
    new PartidaSyncService(db, http, syncState, rawStore, new PartidaRepository(db), overlapMinutes),
    new ServiceTypeSyncService(db, http, syncState, rawStore, new ServiceTypeRepository(db), overlapMinutes),
    new ServicePackageSyncService(db, http, syncState, rawStore, new ServicePackageRepository(db), overlapMinutes),
    new SerialNumberSyncService(db, http, syncState, rawStore, new SerialNumberRepository(db), overlapMinutes),
    new MedicoSyncService(db, http, syncState, rawStore, new MedicoRepository(db), overlapMinutes),
    new MedicoColombiaSyncService(db, http, syncState, rawStore, new MedicoColombiaRepository(db), overlapMinutes),
    new VendorSyncService(db, http, syncState, rawStore, new VendorRepository(db), overlapMinutes),
    new VendorTransactionSyncService(db, http, syncState, rawStore, new VendorTransactionRepository(db), overlapMinutes),
    new VendorBillPaymentSyncService(db, http, syncState, rawStore, new VendorBillPaymentRepository(db)),
    new PeServicioSyncService(db, http, syncState, rawStore, new PeServicioRepository(db), overlapMinutes),
    new OtrosContratoSyncService(db, http, syncState, rawStore, new OtrosContratoRepository(db), overlapMinutes),
    new FcellsContratoSyncService(db, http, syncState, rawStore, new FcellsContratoRepository(db), overlapMinutes),
    new ColombiaContractSyncService(db, http, syncState, rawStore, new ColombiaContractRepository(db), overlapMinutes),
    new ColombiaContractServiceSyncService(db, http, syncState, rawStore, new ColombiaContractServiceRepository(db), overlapMinutes),
    new CustomerAddressSyncService(db, http, syncState, rawStore, new CustomerAddressRepository(db), overlapMinutes),
    new PaymentInvoiceLinkSyncService(db, http, syncState, rawStore, new PaymentInvoiceLinkRepository(db), overlapMinutes),
    new FcellsInvoiceLineSyncService(db, http, syncState, rawStore, new FcellsInvoiceLineRepository(db), overlapMinutes),
    new LeadSyncService(db, http, syncState, rawStore, new LeadRepository(db), overlapMinutes),
    new CurrencySyncService(db, http, syncState, rawStore, new CurrencyRepository(db), overlapMinutes),
    new DomiciliacionPushService(db, http, syncState, config.erp.PAGO_AUTOMATICO_RESTLET),
  ];

  // Zammad isn't configured in every environment (ZAMMAD.RELAY_URL/RELAY_SECRET in config/env.json
  // - see getZammadConfig()'s doc comment) - unlike every NetSuite service above, a missing config
  // here must not crash bootstrap() for the other 22 entities, the server, and the CLI alike.
  try {
    const zammadConfig = getZammadConfig();
    // MODE "direct" without URL/TOKEN throws - keep syncing through the relay instead of dropping the sync.
    let zammadDirect: Pick<ZammadDirectConfig, 'mode' | 'url' | 'token' | 'fallbackToRelay'>;
    try {
      zammadDirect = getZammadDirectConfig();
    } catch (error: any) {
      createLogger('bootstrap').warn({ error: error?.message ?? String(error) }, 'Zammad direct mode misconfigured - zammadTicket sync will use the relay');
      zammadDirect = { mode: 'relay', url: null, token: null, fallbackToRelay: true };
    }
    const zammadHttp = new ZammadHttpClient(
      {
        relayUrl: zammadConfig.relayUrl,
        relaySecret: zammadConfig.relaySecret,
        timeoutMs: config.erp.SYNC.HTTP_TIMEOUT_MS,
        mode: zammadDirect.mode,
        directUrl: zammadDirect.url,
        directToken: zammadDirect.token,
        fallbackToRelay: zammadDirect.fallbackToRelay,
      },
      config.erp.SYNC.RETRY,
      createLogger('http:zammad'),
    );
    services.push(
      new ZammadTicketSyncService(
        db,
        zammadHttp,
        syncState,
        rawStore,
        new ZammadTicketRepository(db),
        overlapMinutes,
        config.erp.SYNC.PAGE_SIZE,
      ),
    );
  } catch (error: any) {
    createLogger('bootstrap').warn(
      { error: error?.message ?? String(error) },
      'Zammad not configured - skipping zammadTicket sync registration',
    );
  }

  // PeopleForce (HR) - same "optional source" handling as Zammad above: no PEOPLEFORCE.API_KEY in
  // config/env.json just skips these two syncs.
  try {
    const peopleforceConfig = getPeopleforceConfig();
    const peopleforceHttp = new PeopleforceHttpClient(
      { url: peopleforceConfig.url, apiKey: peopleforceConfig.apiKey, timeoutMs: config.erp.SYNC.HTTP_TIMEOUT_MS },
      config.erp.SYNC.RETRY,
      createLogger('http:peopleforce'),
    );
    services.push(
      new PeopleforceEmployeeSyncService(db, peopleforceHttp, syncState),
      new PeopleforceLeaveRequestSyncService(db, peopleforceHttp, syncState),
    );
  } catch (error: any) {
    createLogger('bootstrap').warn(
      { error: error?.message ?? String(error) },
      'PeopleForce not configured - skipping peopleforce sync registration',
    );
  }

  const entityLimiter = new Bottleneck({ maxConcurrent: config.erp.SYNC.MAX_CONCURRENT_ENTITIES });
  const orchestrator = new SyncOrchestrator(services, entityLimiter);

  cached = { orchestrator, config, http };
  return cached;
}
