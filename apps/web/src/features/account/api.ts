/**
 * Server state of the "Conta" page: the profile of the user (`GET /v1/users/me`) and its update
 * (`PUT /v1/users/me`). Notices plan, step 6: the switch `urgentNoticeEmail`.
 * The hooks give the query client of the container, so that the page also works without a provider.
 */
import { useMutation, useQuery } from '@tanstack/react-query';
import { UserProfile } from '@personallife/contracts';
import { getContainer, type Container } from '../../services/container.ts';

export const PROFILE_PATH = '/v1/users/me';

export const accountKeys = {
  profile: ['users', 'me'] as const,
};

export function useProfile(container: Container = getContainer()) {
  return useQuery(
    {
      queryKey: accountKeys.profile,
      queryFn: () => container.http.get(PROFILE_PATH, { schema: UserProfile }),
    },
    container.queryClient,
  );
}

/** Turns the urgent notice e-mail on or off. The API needs the current name in the body. */
export function useSetUrgentNoticeEmail(container: Container = getContainer()) {
  return useMutation(
    {
      mutationFn: (input: { name: string; urgentNoticeEmail: boolean }) =>
        container.http.put(PROFILE_PATH, input, { schema: UserProfile }),
      onSuccess: (profile) => {
        container.queryClient.setQueryData(accountKeys.profile, profile);
      },
    },
    container.queryClient,
  );
}
