import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { fetchCalendar, fetchCrmAlerts, fetchCrmMeta, fetchLead, fetchLeads, fetchTaskBoard, type LeadFiltersState } from '../api/crmApi';
import { useApiToken } from '../auth/useApiToken';

export function useCrmMeta() {
  const { getAccessToken } = useApiToken();
  return useQuery({
    queryKey: ['crm-meta'],
    queryFn: async () => fetchCrmMeta(await getAccessToken()),
    staleTime: 5 * 60 * 1000,
  });
}

export function useLeads(filters: LeadFiltersState, page: number) {
  const { getAccessToken } = useApiToken();
  return useQuery({
    queryKey: ['crm', 'leads', filters, page],
    queryFn: async () => fetchLeads(await getAccessToken(), filters, page),
    placeholderData: keepPreviousData,
  });
}

export function useLead(id: number) {
  const { getAccessToken } = useApiToken();
  return useQuery({
    queryKey: ['crm', 'lead', id],
    queryFn: async () => fetchLead(await getAccessToken(), id),
    enabled: Number.isInteger(id) && id > 0,
  });
}

export function useTaskBoard(owner: string) {
  const { getAccessToken } = useApiToken();
  return useQuery({ queryKey: ['crm', 'tasks', owner], queryFn: async () => fetchTaskBoard(await getAccessToken(), owner), placeholderData: keepPreviousData });
}

export function useCalendar(from: string, to: string, owner: string) {
  const { getAccessToken } = useApiToken();
  return useQuery({ queryKey: ['crm', 'calendar', from, to, owner], queryFn: async () => fetchCalendar(await getAccessToken(), from, to, owner), placeholderData: keepPreviousData });
}

export function useCrmAlerts() {
  const { getAccessToken } = useApiToken();
  return useQuery({ queryKey: ['crm', 'alerts'], queryFn: async () => fetchCrmAlerts(await getAccessToken()), refetchInterval: 5 * 60 * 1000 });
}

/** Any CRM change refreshes every CRM view (leads, tasks, calendar, alerts) and the plan, whose
 * prospectos count the leads. The catalogs (crm-meta) don't change. */
export function useCrmMutation<TVars, TResult = void>(fn: (token: string | null, vars: TVars) => Promise<TResult>) {
  const { getAccessToken } = useApiToken();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (vars: TVars) => fn(await getAccessToken(), vars),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['crm'] });
      queryClient.invalidateQueries({ queryKey: ['work-plan'] });
    },
  });
}
