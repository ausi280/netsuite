import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  deleteCommissionTier,
  setCommissionTierMeta,
  fetchCommissionTiers,
  fetchEmployeeLevels,
  updateEmployeeLevel,
  upsertCommissionTier,
  type EmployeeLevelsInput,
  type UpsertCommissionTierInput,
} from '../api/reportsApi';
import { useApiToken } from '../auth/useApiToken';

export function useEmployeeLevels() {
  const { getAccessToken } = useApiToken();

  return useQuery({
    queryKey: ['employeeLevels'],
    queryFn: async () => {
      const token = await getAccessToken();
      return fetchEmployeeLevels(token);
    },
  });
}

export function useUpdateEmployeeLevel() {
  const { getAccessToken } = useApiToken();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({ employeeId, input }: { employeeId: string; input: EmployeeLevelsInput }) => {
      const token = await getAccessToken();
      await updateEmployeeLevel(token, employeeId, input);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['employeeLevels'] });
    },
  });
}

export function useCommissionTiers() {
  const { getAccessToken } = useApiToken();

  return useQuery({
    queryKey: ['commissionTiers'],
    queryFn: async () => {
      const token = await getAccessToken();
      return fetchCommissionTiers(token);
    },
  });
}

export function useUpsertCommissionTier() {
  const { getAccessToken } = useApiToken();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (input: UpsertCommissionTierInput) => {
      const token = await getAccessToken();
      await upsertCommissionTier(token, input);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['commissionTiers'] });
    },
  });
}

export function useDeleteCommissionTier() {
  const { getAccessToken } = useApiToken();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (id: number) => {
      const token = await getAccessToken();
      await deleteCommissionTier(token, id);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['commissionTiers'] });
    },
  });
}

/** Marks a tier as its nivel's meta. The venta meta of Metas / Plan de trabajo comes from it, so those refresh too. */
export function useSetCommissionTierMeta() {
  const { getAccessToken } = useApiToken();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({ id, esMeta }: { id: number; esMeta: boolean }) => {
      const token = await getAccessToken();
      await setCommissionTierMeta(token, id, esMeta);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['commissionTiers'] });
      queryClient.invalidateQueries({ queryKey: ['work-plan'] });
    },
  });
}
