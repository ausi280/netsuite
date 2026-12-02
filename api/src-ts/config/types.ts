export interface EntitySyncConfig {
  ENABLED: boolean;
  CRON: string;
}

export type SyncEntityName =
  | 'customer'
  | 'contract'
  | 'familyMember'
  | 'service'
  | 'invoice'
  | 'payment'
  | 'employee'
  | 'receivable'
  | 'hospital'
  | 'partida'
  | 'serviceType'
  | 'servicePackage'
  | 'serialNumber'
  | 'medico'
  | 'medicoColombia'
  | 'vendor'
  | 'vendorTransaction'
  | 'vendorBillPayment'
  | 'otrosContrato'
  | 'peServicio'
  | 'fcellsContrato'
  | 'colombiaContract'
  | 'colombiaContractService'
  | 'customerAddress'
  | 'zammadTicket'
  | 'peopleforceEmployee'
  | 'peopleforceLeaveRequest'
  | 'paymentInvoiceLink'
  | 'fcellsInvoiceLine'
  | 'lead'
  | 'currency'
  | 'domiciliacion';

export interface RetryConfig {
  MAX_ATTEMPTS: number;
  MIN_TIMEOUT_MS: number;
  MAX_TIMEOUT_MS: number;
}

export interface RateLimitConfig {
  MAX_CONCURRENT_REQUESTS: number;
  MIN_TIME_MS: number;
}

export interface ErpSyncConfig {
  OVERLAP_BUFFER_MINUTES: number;
  MAX_CONCURRENT_ENTITIES: number;
  PAGE_SIZE: number;
  HTTP_TIMEOUT_MS: number;
  RETRY: RetryConfig;
  RATE_LIMIT: RateLimitConfig;
  LOG_LEVEL: string;
  CUSTOMER: EntitySyncConfig;
  CONTRACT: EntitySyncConfig;
  FAMILY_MEMBER: EntitySyncConfig;
  SERVICE: EntitySyncConfig;
  INVOICE: EntitySyncConfig;
  PAYMENT: EntitySyncConfig;
  EMPLOYEE: EntitySyncConfig;
  RECEIVABLE: EntitySyncConfig;
  HOSPITAL: EntitySyncConfig;
  PARTIDA: EntitySyncConfig;
  SERVICE_TYPE: EntitySyncConfig;
  SERVICE_PACKAGE: EntitySyncConfig;
  SERIAL_NUMBER: EntitySyncConfig;
  MEDICO: EntitySyncConfig;
  MEDICO_COLOMBIA: EntitySyncConfig;
  VENDOR: EntitySyncConfig;
  VENDOR_TRANSACTION: EntitySyncConfig;
  VENDOR_BILL_PAYMENT: EntitySyncConfig;
  OTROS_CONTRATO: EntitySyncConfig;
  PE_SERVICIO: EntitySyncConfig;
  FCELLS_CONTRATO: EntitySyncConfig;
  COLOMBIA_CONTRACT: EntitySyncConfig;
  COLOMBIA_CONTRACT_SERVICE: EntitySyncConfig;
  CUSTOMER_ADDRESS: EntitySyncConfig;
  ZAMMAD_TICKET: EntitySyncConfig;
  PEOPLEFORCE_EMPLOYEE: EntitySyncConfig;
  PEOPLEFORCE_LEAVE_REQUEST: EntitySyncConfig;
  PAYMENT_INVOICE_LINK: EntitySyncConfig;
  FCELLS_INVOICE_LINE: EntitySyncConfig;
  LEAD: EntitySyncConfig;
  CURRENCY: EntitySyncConfig;
  DOMICILIACION: EntitySyncConfig;
}

export interface ErpConfig {
  URL: string;
  CONSUMER_KEY: string;
  CONSUMER_SECRET: string;
  ACCESS_TOKEN: string;
  TOKEN_SECRET: string;
  REALM: string;
  SYNC: ErpSyncConfig;
  /** contractPagoAutomaticoRestlet.js deployment - null until it's deployed (SCRIPT left empty). */
  PAGO_AUTOMATICO_RESTLET: { SCRIPT: string; DEPLOY: string } | null;
}

export interface AppConfig {
  nodeEnv: string;
  erp: ErpConfig;
}
