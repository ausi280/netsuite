import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { fetchHrLeave } from '../api/reportsApi';
import { useApiToken } from '../auth/useApiToken';

export function useHrLeave(year: number) {
  const { getAccessToken } = useApiToken();

  return useQuery({
    queryKey: ['hrLeave', year],
    queryFn: async () => {
      const token = await getAccessToken();
      return fetchHrLeave(token, year);
    },
    staleTime: 60 * 1000,
    // Keeps the previous year's charts on screen while the next one loads.
    placeholderData: keepPreviousData,
  });
}
