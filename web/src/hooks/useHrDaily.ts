import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { fetchHrDaily } from '../api/reportsApi';
import { useApiToken } from '../auth/useApiToken';

export function useHrDaily(days: number) {
  const { getAccessToken } = useApiToken();

  return useQuery({
    queryKey: ['hrDaily', days],
    queryFn: async () => {
      const token = await getAccessToken();
      return fetchHrDaily(token, days);
    },
    staleTime: 60 * 1000,
    placeholderData: keepPreviousData,
  });
}
