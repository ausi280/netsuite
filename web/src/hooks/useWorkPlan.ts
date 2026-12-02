import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  cloneWorkPlan,
  createWorkPlanActivity,
  deleteWorkPlanActivity,
  fetchWorkPlan,
  fetchWorkPlanTeam,
  registerWorkPlanVisit,
  saveWorkPlanGoals,
  saveWorkPlanHeader,
  setWorkPlanActivityState,
  setWorkPlanApproval,
  updateWorkPlanActivity,
  type WorkPlanHeaderInput,
  type WorkPlanTarget,
} from '../api/reportsApi';
import type { WorkPlanActivityInput, WorkPlanActivityState, WorkPlanVisitInput } from '../api/types';
import { fetchTeamGoals } from '../api/crmApi';
import { useApiToken } from '../auth/useApiToken';

export function useWorkPlan(month: number, year: number, vendedor: string) {
  const { getAccessToken } = useApiToken();

  return useQuery({
    queryKey: ['work-plan', month, year, vendedor],
    queryFn: async () => {
      const token = await getAccessToken();
      return fetchWorkPlan(token, month, year, vendedor || undefined);
    },
  });
}

/** Every work-plan mutation invalidates all cached plans - a clone or edit can touch another month's view. */
function useWorkPlanMutation<TVars, TResult = void>(fn: (token: string | null, vars: TVars) => Promise<TResult>) {
  const { getAccessToken } = useApiToken();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (vars: TVars) => fn(await getAccessToken(), vars),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['work-plan'] });
    },
  });
}

export function useSaveWorkPlanHeader() {
  return useWorkPlanMutation((token, { target, input }: { target: WorkPlanTarget; input: WorkPlanHeaderInput }) =>
    saveWorkPlanHeader(token, target, input),
  );
}

/** Creates when `id` is absent, updates otherwise. */
export function useSaveWorkPlanActivity() {
  return useWorkPlanMutation((token, { target, id, input }: { target: WorkPlanTarget; id?: number; input: WorkPlanActivityInput }) =>
    id ? updateWorkPlanActivity(token, id, input) : createWorkPlanActivity(token, target, input),
  );
}

export function useDeleteWorkPlanActivity() {
  return useWorkPlanMutation((token, id: number) => deleteWorkPlanActivity(token, id));
}

export function useWorkPlanTeam(month: number, year: number, enabled: boolean) {
  const { getAccessToken } = useApiToken();

  return useQuery({
    queryKey: ['work-plan', 'team', month, year],
    queryFn: async () => fetchWorkPlanTeam(await getAccessToken(), month, year),
    enabled,
  });
}

export function useSaveWorkPlanGoals() {
  return useWorkPlanMutation((token, { target, goal }: { target: WorkPlanTarget; goal: { visitas: number; prospectos: number; unidades?: number | null } }) =>
    saveWorkPlanGoals(token, target, goal),
  );
}

export function useSetWorkPlanApproval() {
  return useWorkPlanMutation((token, { target, aprobado }: { target: WorkPlanTarget; aprobado: boolean }) => setWorkPlanApproval(token, target, aprobado));
}

export function useSetWorkPlanActivityState() {
  return useWorkPlanMutation((token, { id, estado }: { id: number; estado: WorkPlanActivityState }) => setWorkPlanActivityState(token, id, estado));
}

export function useRegisterWorkPlanVisit() {
  return useWorkPlanMutation((token, input: WorkPlanVisitInput) => registerWorkPlanVisit(token, input));
}

export function useCloneWorkPlan() {
  return useWorkPlanMutation((token, { target, from }: { target: WorkPlanTarget; from: { month: number; year: number } }) =>
    cloneWorkPlan(token, target, from),
  );
}

/** Metas del equipo (meta vs real per vendedor). Under 'work-plan' so saving a meta refreshes it. */
export function useTeamGoals(month: number, year: number) {
  const { getAccessToken } = useApiToken();
  return useQuery({
    queryKey: ['work-plan', 'metas', month, year],
    queryFn: async () => fetchTeamGoals(await getAccessToken(), month, year),
    placeholderData: keepPreviousData,
  });
}
