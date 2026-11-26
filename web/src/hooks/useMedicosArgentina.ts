import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { fetchMedicosArgentina } from '../api/reportsApi';
import { useApiToken } from '../auth/useApiToken';

export function useMedicosArgentina(from: string, to: string) {
  const { getAccessToken } = useApiToken();

  return useQuery({
    queryKey: ['medicos-argentina', from, to],
    queryFn: async () => {
      const token = await getAccessToken();
      return fetchMedicosArgentina(token, from, to);
    },
    placeholderData: keepPreviousData,
  });
}
