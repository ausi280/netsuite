import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  fetchAreaCommissions,
  fetchAreaIdentities,
  saveAreaBudget,
  saveAreaIndicator,
  saveAreaMember,
  saveAreaValues,
  type AreaIndicatorInput,
  type AreaMemberInput,
  type AreaValueInput,
} from '../api/areaCommissionsApi';
import { useApiToken } from '../auth/useApiToken';

export function useAreaCommissions(year: number, month: number) {
  const { getAccessToken } = useApiToken();
  return useQuery({
    queryKey: ['area-commissions', year, month],
    queryFn: async () => fetchAreaCommissions(await getAccessToken(), year, month),
    placeholderData: keepPreviousData,
  });
}

export function useAreaIdentities(q: string, enabled: boolean) {
  const { getAccessToken } = useApiToken();
  return useQuery({
    queryKey: ['area-commissions-identities', q],
    queryFn: async () => fetchAreaIdentities(await getAccessToken(), q),
    enabled,
    staleTime: 60_000,
  });
}

/** Every write refreshes every cached month - config changes (people, indicadores) touch them all. */
function useAreaMutation<TVars>(fn: (token: string | null, vars: TVars) => Promise<void>) {
  const { getAccessToken } = useApiToken();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (vars: TVars) => fn(await getAccessToken(), vars),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['area-commissions'] }),
  });
}

export const useSaveAreaValues = () =>
  useAreaMutation((token, v: { memberId: number; year: number; month: number; values: AreaValueInput[] }) => saveAreaValues(token, v.memberId, v.year, v.month, v.values));

export const useSaveAreaBudget = () => useAreaMutation((token, v: { year: number; month: number; budget: number | null }) => saveAreaBudget(token, v.year, v.month, v.budget));

export const useSaveAreaMember = () => useAreaMutation((token, v: { id: number | null; input: AreaMemberInput }) => saveAreaMember(token, v.id, v.input));

export const useSaveAreaIndicator = () => useAreaMutation((token, v: { id: number | null; input: AreaIndicatorInput }) => saveAreaIndicator(token, v.id, v.input));
