import axios from 'axios';
import type { Logger } from '../logger';
import type { RetryConfig } from '../config/types';
import { withRetry } from './retry';

/**
 * Zammad's /api/v1/tickets/search response, confirmed live against production with
 * `expand=true`: a PLAIN ARRAY of full ticket objects (NOT the {tickets, tickets_count, assets}
 * id+asset-bundle shape search endpoints often use) - every reference field comes back already
 * resolved to a readable string alongside its id (group_id + group, state_id + state,
 * priority_id + priority, owner_id + owner, organization_id + organization, customer_id +
 * customer as an email, created_by/updated_by as emails). asunto/foliocontrato/telefono/empresa
 * are this org's own custom ticket fields (same ones logisticaTicketController.ts/
 * zammad-relay.php's Postventa form write on create).
 */
export interface RawZammadTicket {
  id: number;
  number?: string;
  title?: string;
  type?: string;
  group_id?: number;
  group?: string;
  state_id?: number;
  state?: string;
  priority_id?: number;
  priority?: string;
  organization_id?: number | null;
  organization?: string | null;
  owner_id?: number;
  owner?: string;
  customer_id?: number;
  customer?: string;
  created_by?: string;
  updated_by?: string;
  asunto?: string;
  foliocontrato?: string;
  telefono?: string;
  empresa?: string;
  created_at?: string;
  updated_at?: string;
  /** Set once an agent first replies - confirmed live that ~62% of synced tickets have this. */
  first_response_at?: string | null;
  /** Set once the ticket reaches a closed state - confirmed live on ~87% of synced tickets. */
  close_at?: string | null;
  [key: string]: unknown;
}

export interface ZammadSearchParams {
  query: string;
  page: number;
  perPage: number;
}

export interface ZammadHttpClientConfig {
  relayUrl: string;
  relaySecret: string;
  timeoutMs?: number;
  /** ZAMMAD.MODE = "direct": call {directUrl}/api/v1/tickets/search with directToken instead of
   * the relay (same switch logisticaTicketController.ts uses for ticket creation). */
  mode?: 'relay' | 'direct';
  directUrl?: string | null;
  directToken?: string | null;
  /** In direct mode, retry through the relay only when Zammad gave no HTTP response at all. */
  fallbackToRelay?: boolean;
}

/**
 * This app cannot reach tickets.cryoholdco.com directly (see getZammadConfig()'s doc comment) -
 * every call goes through the PHP relay (logistica-tickets-relay/zammad-relay.php), whose GET
 * branch forwards the query string verbatim to Zammad's /api/v1/tickets/search. The relay holds
 * the real Zammad token; this client only ever sends the shared X-Relay-Secret.
 */
export class ZammadHttpClient {
  constructor(
    private readonly config: ZammadHttpClientConfig,
    private readonly retryConfig: RetryConfig,
    private readonly logger: Logger,
  ) {}

  async searchTickets(params: ZammadSearchParams): Promise<RawZammadTicket[]> {
    return withRetry(
      async () => {
        const query = {
          query: params.query,
          page: params.page,
          per_page: params.perPage,
          sort_by: 'updated_at',
          order_by: 'asc',
          expand: true,
        };
        const timeout = this.config.timeoutMs ?? 30000;
        const viaRelay = () =>
          axios.get<RawZammadTicket[]>(this.config.relayUrl, {
            params: query,
            headers: { 'X-Relay-Secret': this.config.relaySecret },
            timeout,
          });

        let response;
        if (this.config.mode === 'direct' && this.config.directUrl && this.config.directToken) {
          try {
            response = await axios.get<RawZammadTicket[]>(`${this.config.directUrl}/api/v1/tickets/search`, {
              params: query,
              headers: { Authorization: `Token token=${this.config.directToken}` },
              timeout,
            });
          } catch (error: any) {
            // A real Zammad response (auth error, 4xx/5xx) is final; only a dropped connection falls back.
            if (error?.response || this.config.fallbackToRelay === false || !this.config.relayUrl) throw error;
            this.logger.warn({ error: error?.code ?? error?.message }, 'Direct Zammad search got no response, falling back to relay');
            response = await viaRelay();
          }
        } else {
          response = await viaRelay();
        }
        // Anything but a ticket array (e.g. a relay/Zammad error object) must fail the run - quietly
        // treating it as "no tickets" would let the sync report success while ingesting nothing.
        if (!Array.isArray(response.data)) {
          throw new Error(`Unexpected Zammad search response: ${JSON.stringify(response.data).slice(0, 300)}`);
        }
        return response.data;
      },
      this.retryConfig,
      this.logger,
    );
  }
}
