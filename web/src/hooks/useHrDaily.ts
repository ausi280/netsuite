import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { fetchHrDaily } from '../api/reportsApi';
import { useApiToken } from '../auth/useApiToken';

/** `country` is the HHRR view selector: 'LATAM' (all) or a country key. */
export function useHrDaily(days: number, country = 'LATAM') {
  const { getAccessToken } = useApiToken();

  return useQuery({
    queryKey: ['hrDaily', days, country],
    queryFn: async () => {
      const token = await getAccessToken();
      return fetchHrDaily(token, days, country);
    },
    staleTime: 60 * 1000,
    placeholderData: keepPreviousData,
  });
}
