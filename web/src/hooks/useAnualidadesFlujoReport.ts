import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { fetchAnualidadesFlujoReport } from '../api/reportsApi';
import { useApiToken } from '../auth/useApiToken';

export function useAnualidadesFlujoReport(from: string, to: string) {
  const { getAccessToken } = useApiToken();

  return useQuery({
    queryKey: ['anualidades-flujo-report', from, to],
    queryFn: async () => {
      const token = await getAccessToken();
      return fetchAnualidadesFlujoReport(token, from, to);
    },
    placeholderData: keepPreviousData,
    // Ranks every partida per anualidad (~25s) - no need to refetch often.
    staleTime: 10 * 60 * 1000,
  });
}
