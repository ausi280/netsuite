import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { fetchMyLogisticaTickets, submitLogisticaTicket } from '../api/reportsApi';
import { useApiToken } from '../auth/useApiToken';

export function useSubmitLogisticaTicket() {
  const { getAccessToken } = useApiToken();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (formData: FormData) => {
      const token = await getAccessToken();
      return submitLogisticaTicket(token, formData);
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['logistica', 'mis-tickets'] }),
  });
}

/** The signed-in user's own Logística tickets. */
export function useMyLogisticaTickets() {
  const { getAccessToken } = useApiToken();

  return useQuery({
    queryKey: ['logistica', 'mis-tickets'],
    queryFn: async () => fetchMyLogisticaTickets(await getAccessToken()),
    staleTime: 60 * 1000,
    refetchInterval: 5 * 60 * 1000,
  });
}
