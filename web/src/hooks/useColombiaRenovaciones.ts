import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { fetchColombiaRenovaciones } from '../api/reportsApi';
import { useApiToken } from '../auth/useApiToken';

export function useColombiaRenovaciones(dateFrom: string, dateTo: string) {
  const { getAccessToken } = useApiToken();

  return useQuery({
    queryKey: ['colombia-renovaciones', dateFrom, dateTo],
    queryFn: async () => {
      const token = await getAccessToken();
      return fetchColombiaRenovaciones(token, dateFrom, dateTo);
    },
    placeholderData: keepPreviousData,
  });
}
