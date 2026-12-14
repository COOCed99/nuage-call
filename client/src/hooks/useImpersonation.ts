import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';

export interface ImpersonationUser {
  id: string;
  email: string;
  name: string;
}

export interface ImpersonationStatus {
  isImpersonating: boolean;
  originalUser?: ImpersonationUser;
  targetUser?: ImpersonationUser;
  startedAt?: string;
}

export interface SearchUser {
  id: string;
  email: string;
  name: string;
  firstName: string | null;
  lastName: string | null;
  profileImageUrl: string | null;
  memberships: {
    organization: string;
    role: string;
    status: string;
  }[];
}

async function fetchImpersonationStatus(): Promise<ImpersonationStatus> {
  const response = await fetch('/api/impersonation/status', {
    credentials: 'include',
  });
  if (!response.ok) {
    throw new Error('Failed to fetch impersonation status');
  }
  return response.json();
}

async function searchUsers(query: string): Promise<{ users: SearchUser[] }> {
  const response = await fetch(`/api/impersonation/users/search?q=${encodeURIComponent(query)}`, {
    credentials: 'include',
  });
  if (!response.ok) {
    throw new Error('Failed to search users');
  }
  return response.json();
}

async function startImpersonation(targetUserId: string, reason?: string): Promise<any> {
  const response = await fetch('/api/impersonation/start', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify({ targetUserId, reason }),
  });
  if (!response.ok) {
    const error = await response.json();
    throw new Error(error.error || 'Failed to start impersonation');
  }
  return response.json();
}

async function stopImpersonation(): Promise<any> {
  const response = await fetch('/api/impersonation/stop', {
    method: 'POST',
    credentials: 'include',
  });
  if (!response.ok) {
    const error = await response.json();
    throw new Error(error.error || 'Failed to stop impersonation');
  }
  return response.json();
}

export function useImpersonation() {
  const queryClient = useQueryClient();

  const statusQuery = useQuery({
    queryKey: ['impersonation-status'],
    queryFn: fetchImpersonationStatus,
    staleTime: 30000,
    refetchOnWindowFocus: true,
  });

  const startMutation = useMutation({
    mutationFn: ({ targetUserId, reason }: { targetUserId: string; reason?: string }) =>
      startImpersonation(targetUserId, reason),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['impersonation-status'] });
      queryClient.invalidateQueries({ queryKey: ['/api/auth/user'] });
      window.location.reload();
    },
  });

  const stopMutation = useMutation({
    mutationFn: stopImpersonation,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['impersonation-status'] });
      queryClient.invalidateQueries({ queryKey: ['/api/auth/user'] });
      window.location.reload();
    },
  });

  return {
    status: statusQuery.data,
    isLoading: statusQuery.isLoading,
    isImpersonating: statusQuery.data?.isImpersonating ?? false,
    originalUser: statusQuery.data?.originalUser,
    targetUser: statusQuery.data?.targetUser,
    startImpersonation: startMutation.mutate,
    stopImpersonation: stopMutation.mutate,
    isStarting: startMutation.isPending,
    isStopping: stopMutation.isPending,
    startError: startMutation.error,
    stopError: stopMutation.error,
  };
}

export function useUserSearch(query: string, enabled: boolean = true) {
  return useQuery({
    queryKey: ['impersonation-users', query],
    queryFn: () => searchUsers(query),
    enabled: enabled && query.length >= 1,
    staleTime: 60000,
  });
}
