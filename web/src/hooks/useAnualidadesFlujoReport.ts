import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { fetchAnualidadesFlujoReport } from '../api/reportsApi';
import { useApiToken } from '../auth/useApiToken';

/** `empresa` = one subsidiaria key ('' = every empresa). */
export function useAnualidadesFlujoReport(from: string, to: string, empresa = '') {
  const { getAccessToken } = useApiToken();

  return useQuery({
    queryKey: ['anualidades-flujo-report', from, to, empresa],
    queryFn: async () => {
      const token = await getAccessToken();
      return fetchAnualidadesFlujoReport(token, from, to, empresa);
    },
    placeholderData: keepPreviousData,
    // Ranks every partida per anualidad (~25s) - no need to refetch often.
    staleTime: 10 * 60 * 1000,
  });
}
