import { useQuery } from '@tanstack/react-query';
import { fetchHrEmployees } from '../api/reportsApi';
import { useApiToken } from '../auth/useApiToken';

export function useHrEmployees(enabled = true) {
  const { getAccessToken } = useApiToken();

  return useQuery({
    queryKey: ['hrEmployees'],
    queryFn: async () => {
      const token = await getAccessToken();
      return fetchHrEmployees(token);
    },
    enabled,
    staleTime: 5 * 60 * 1000,
  });
}
