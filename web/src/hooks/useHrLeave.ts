import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { fetchHrLeave } from '../api/reportsApi';
import { useApiToken } from '../auth/useApiToken';

/** `country` is the HHRR view selector: 'LATAM' (all) or a country key. */
export function useHrLeave(year: number, country = 'LATAM') {
  const { getAccessToken } = useApiToken();

  return useQuery({
    queryKey: ['hrLeave', year, country],
    queryFn: async () => {
      const token = await getAccessToken();
      return fetchHrLeave(token, year, country);
    },
    staleTime: 60 * 1000,
    // Keeps the previous year's charts on screen while the next one loads.
    placeholderData: keepPreviousData,
  });
}
