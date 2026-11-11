import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { fetchAnualidadesReport } from '../api/reportsApi';
import { useApiToken } from '../auth/useApiToken';

export function useAnualidadesReport(from: string, to: string) {
  const { getAccessToken } = useApiToken();

  return useQuery({
    queryKey: ['anualidades-report', from, to],
    queryFn: async () => {
      const token = await getAccessToken();
      return fetchAnualidadesReport(token, from, to);
    },
    placeholderData: keepPreviousData,
    // Scans every partida (~10s) - no need to refetch often.
    staleTime: 10 * 60 * 1000,
  });
}
