import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { fetchLogisticaReport, fetchLogisticaReportOptions, fetchLogisticaTickets } from '../api/reportsApi';
import type { LogisticaReportParams } from '../api/reportsApi';
import { useApiToken } from '../auth/useApiToken';

/** Status tiles plus every chart of the Logística tickets report, in one request. */
export function useLogisticaReport(params: LogisticaReportParams) {
  const { getAccessToken } = useApiToken();
  return useQuery({
    queryKey: ['logistica-report', params],
    queryFn: async () => fetchLogisticaReport(await getAccessToken(), params),
    placeholderData: keepPreviousData,
  });
}

/** Dueño and marca dropdown options. */
export function useLogisticaReportOptions() {
  const { getAccessToken } = useApiToken();
  return useQuery({
    queryKey: ['logistica-report-options'],
    queryFn: async () => fetchLogisticaReportOptions(await getAccessToken()),
    staleTime: 5 * 60 * 1000,
  });
}

export function useLogisticaTickets(params: LogisticaReportParams & { page: number; pageSize: number }) {
  const { getAccessToken } = useApiToken();
  return useQuery({
    queryKey: ['logistica-tickets', params],
    queryFn: async () => fetchLogisticaTickets(await getAccessToken(), params),
    placeholderData: keepPreviousData,
  });
}
