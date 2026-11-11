import axios from 'axios';
import type { Logger } from '../logger';
import type { RetryConfig } from '../config/types';
import { withRetry } from './retry';

/**
 * PeopleForce list endpoints (employees, leave_requests, ...), confirmed live: every one returns
 * `{ data: [...], metadata: { pagination: { page, pages, count, items } } }`, paged with `?page=N`
 * (page size is fixed server-side - 50 for employees, 100 for leave_requests). Auth is the
 * X-API-KEY header.
 */
export interface PeopleforcePage<T> {
  data: T[];
  metadata?: { pagination?: { page: number; pages: number; count: number; items: number } };
}

export interface PeopleforceHttpClientConfig {
  url: string;
  apiKey: string;
  timeoutMs?: number;
}

export class PeopleforceHttpClient {
  constructor(
    private readonly config: PeopleforceHttpClientConfig,
    private readonly retryConfig: RetryConfig,
    private readonly logger: Logger,
  ) {}

  async getPage<T>(path: string, page: number, params: Record<string, string> = {}): Promise<PeopleforcePage<T>> {
    return withRetry(
      async () => {
        const response = await axios.get<PeopleforcePage<T>>(`${this.config.url}/${path}`, {
          params: { ...params, page },
          headers: { 'X-API-KEY': this.config.apiKey, Accept: 'application/json' },
          timeout: this.config.timeoutMs ?? 30000,
        });
        return response.data;
      },
      this.retryConfig,
      this.logger,
    );
  }

  /** Every record of a list endpoint, walking pages until metadata.pagination.pages. */
  async listAll<T>(path: string, params: Record<string, string> = {}): Promise<T[]> {
    const all: T[] = [];
    let page = 1;
    while (true) {
      const body = await this.getPage<T>(path, page, params);
      const rows = body.data ?? [];
      all.push(...rows);
      const pages = body.metadata?.pagination?.pages ?? 1;
      if (rows.length === 0 || page >= pages) break;
      page += 1;
    }
    return all;
  }
}
