import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  Category,
  CategoryInput,
  CategoryUpdate,
  CreatedToken,
  CreateFeedRequest,
  CreateUserRequest,
  EntryCounts,
  Feed,
  FeedCandidate,
  Me,
  TokenKind,
  TokenOverview,
  UpdateFeedRequest,
  UpdateSettingsRequest,
  UpdateUserRequest,
  UserSettings,
  UserSummary,
} from '@rss-gucker/shared';
import { api, ApiError } from './api';

export const keys = {
  me: ['me'] as const,
  categories: ['categories'] as const,
  feeds: ['feeds'] as const,
  entries: ['entries'] as const,
  counts: ['entry-counts'] as const,
  users: ['users'] as const,
  tokens: ['tokens'] as const,
};

export function useMe() {
  return useQuery({
    queryKey: keys.me,
    queryFn: async () => {
      try {
        return await api<Me>('GET', '/auth/me');
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) return null;
        throw error;
      }
    },
    staleTime: 5 * 60_000,
  });
}

export function useLogin() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { username: string; password: string }) =>
      api<Me>('POST', '/auth/login', input),
    onSuccess: (me) => {
      qc.clear();
      qc.setQueryData(keys.me, me);
    },
  });
}

export function useLogout() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api<void>('POST', '/auth/logout'),
    onSettled: () => {
      qc.clear();
      qc.setQueryData(keys.me, null);
    },
  });
}

export function useChangePassword() {
  return useMutation({
    mutationFn: (input: { currentPassword: string; newPassword: string }) =>
      api<void>('POST', '/auth/password', input),
  });
}

export function useUpdateSettings() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (patch: UpdateSettingsRequest) => api<UserSettings>('PATCH', '/settings', patch),
    onSuccess: (settings) => {
      qc.setQueryData<Me | null>(keys.me, (me) => (me ? { ...me, settings } : me));
      void qc.invalidateQueries({ queryKey: keys.feeds });
    },
  });
}

// ---- Kategorien ---------------------------------------------------------------

export function useCategories() {
  return useQuery({
    queryKey: keys.categories,
    queryFn: () => api<Category[]>('GET', '/categories'),
  });
}

export function useCategoryMutations() {
  const qc = useQueryClient();
  const invalidate = () => qc.invalidateQueries({ queryKey: keys.categories });
  return {
    create: useMutation({
      mutationFn: (input: CategoryInput) => api<Category>('POST', '/categories', input),
      onSuccess: invalidate,
    }),
    update: useMutation({
      mutationFn: ({ id, ...patch }: CategoryUpdate & { id: number }) =>
        api<Category>('PATCH', `/categories/${id}`, patch),
      onSuccess: invalidate,
    }),
    remove: useMutation({
      mutationFn: (id: number) => api<void>('DELETE', `/categories/${id}`),
      onSuccess: invalidate,
    }),
  };
}

// ---- Feeds --------------------------------------------------------------------

export function useFeeds() {
  return useQuery({
    queryKey: keys.feeds,
    queryFn: () => api<Feed[]>('GET', '/feeds'),
    refetchInterval: 60_000,
  });
}

export function useFeedMutations() {
  const qc = useQueryClient();
  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: keys.feeds });
    void qc.invalidateQueries({ queryKey: keys.categories });
    void qc.invalidateQueries({ queryKey: keys.entries });
  };
  return {
    discover: useMutation({
      mutationFn: (url: string) => api<FeedCandidate[]>('POST', '/feeds/discover', { url }),
    }),
    create: useMutation({
      mutationFn: (input: CreateFeedRequest) => api<Feed>('POST', '/feeds', input),
      onSuccess: invalidate,
    }),
    update: useMutation({
      mutationFn: ({ id, ...patch }: UpdateFeedRequest & { id: number }) =>
        api<Feed>('PATCH', `/feeds/${id}`, patch),
      onSuccess: invalidate,
    }),
    remove: useMutation({
      mutationFn: (id: number) => api<void>('DELETE', `/feeds/${id}`),
      onSuccess: invalidate,
    }),
    refresh: useMutation({
      mutationFn: (id: number) => api<Feed>('POST', `/feeds/${id}/refresh`),
      onSuccess: invalidate,
    }),
  };
}

// ---- Einträge -----------------------------------------------------------------

export function useEntryCounts() {
  return useQuery({
    queryKey: keys.counts,
    queryFn: () => api<EntryCounts>('GET', '/entries/counts'),
    refetchInterval: 60_000,
  });
}

// ---- Nutzer (Admin) -----------------------------------------------------------

export function useUsers() {
  return useQuery({
    queryKey: keys.users,
    queryFn: () => api<UserSummary[]>('GET', '/admin/users'),
  });
}

export function useUserMutations() {
  const qc = useQueryClient();
  const invalidate = () => qc.invalidateQueries({ queryKey: keys.users });
  return {
    create: useMutation({
      mutationFn: (input: CreateUserRequest) => api<UserSummary>('POST', '/admin/users', input),
      onSuccess: invalidate,
    }),
    update: useMutation({
      mutationFn: ({ id, ...patch }: UpdateUserRequest & { id: number }) =>
        api<UserSummary>('PATCH', `/admin/users/${id}`, patch),
      onSuccess: invalidate,
    }),
    resetPassword: useMutation({
      mutationFn: ({ id, password }: { id: number; password: string }) =>
        api<void>('POST', `/admin/users/${id}/password`, { password }),
      onSuccess: invalidate,
    }),
    remove: useMutation({
      mutationFn: (id: number) => api<void>('DELETE', `/admin/users/${id}`),
      onSuccess: invalidate,
    }),
  };
}

// ---- Tokens -------------------------------------------------------------------

export function useTokens() {
  return useQuery({ queryKey: keys.tokens, queryFn: () => api<TokenOverview>('GET', '/tokens') });
}

export function useTokenMutations() {
  const qc = useQueryClient();
  const invalidate = () => qc.invalidateQueries({ queryKey: keys.tokens });
  return {
    create: useMutation({
      mutationFn: (kind: TokenKind) => api<CreatedToken>('POST', `/tokens/${kind}`),
      onSuccess: invalidate,
    }),
    revoke: useMutation({
      mutationFn: (kind: TokenKind) => api<void>('DELETE', `/tokens/${kind}`),
      onSuccess: invalidate,
    }),
  };
}
