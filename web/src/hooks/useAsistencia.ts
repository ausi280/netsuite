import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { fetchAsistencia } from '../api/reportsApi';
import { useApiToken } from '../auth/useApiToken';

export function useAsistencia(from: string, to: string, managerId: number | null) {
  const { getAccessToken } = useApiToken();

  return useQuery({
    queryKey: ['asistencia', from, to, managerId],
    queryFn: async () => {
      const token = await getAccessToken();
      return fetchAsistencia(token, from, to, managerId);
    },
    staleTime: 2 * 60 * 1000,
    // Keeps the current week on screen while the next one loads.
    placeholderData: keepPreviousData,
  });
}
