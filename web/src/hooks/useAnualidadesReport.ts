import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { fetchAnualidadesReport } from '../api/reportsApi';
import { useApiToken } from '../auth/useApiToken';

/** `empresa` = one subsidiaria key ('' = every empresa). */
export function useAnualidadesReport(from: string, to: string, empresa = '') {
  const { getAccessToken } = useApiToken();

  return useQuery({
    queryKey: ['anualidades-report', from, to, empresa],
    queryFn: async () => {
      const token = await getAccessToken();
      return fetchAnualidadesReport(token, from, to, empresa);
    },
    placeholderData: keepPreviousData,
    // Scans every partida (~10s) - no need to refetch often.
    staleTime: 10 * 60 * 1000,
  });
}
