import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef } from 'react';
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
  SystemStats,
  UserStats,
  NotificationLogEntry,
  NotificationSettings,
  UpdateNotificationSettings,
  Widget,
  WidgetCount,
  WidgetInput,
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
  notifySettings: ['notify-settings'] as const,
  notifyLog: ['notify-log'] as const,
  widgets: ['widgets'] as const,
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

export function useMarkReleaseNotesSeen() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (version: string) =>
      api<UserSettings>('POST', '/settings/release-notes-seen', { version }),
    onSuccess: (settings) => {
      qc.setQueryData<Me | null>(keys.me, (me) => (me ? { ...me, settings } : me));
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
    void qc.invalidateQueries({ queryKey: keys.counts });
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

// ---- Benachrichtigungen ------------------------------------------------------------

export function useNotificationSettings() {
  return useQuery({
    queryKey: keys.notifySettings,
    queryFn: () => api<NotificationSettings>('GET', '/notifications/settings'),
  });
}

export function useNotificationLog() {
  return useQuery({
    queryKey: keys.notifyLog,
    queryFn: () => api<NotificationLogEntry[]>('GET', '/notifications/log'),
  });
}

export function useNotificationMutations() {
  const qc = useQueryClient();
  // Nur die Antwort der jüngsten Änderung übernehmen (ältere könnten neuere überschreiben).
  const latest = useRef(0);
  return {
    update: useMutation({
      mutationFn: (patch: UpdateNotificationSettings) =>
        api<NotificationSettings>('PATCH', '/notifications/settings', patch),
      // Schalter und Regler sofort übernehmen, bei Fehler zurücksetzen.
      onMutate: (patch) => {
        const seq = ++latest.current;
        const previous = qc.getQueryData<NotificationSettings>(keys.notifySettings);
        if (previous) {
          const { aiEnabled, aiThreshold, keywords } = patch;
          qc.setQueryData<NotificationSettings>(keys.notifySettings, {
            ...previous,
            ...(aiEnabled !== undefined ? { aiEnabled } : {}),
            ...(aiThreshold !== undefined ? { aiThreshold } : {}),
            ...(keywords !== undefined ? { keywords } : {}),
          });
        }
        return { previous, seq };
      },
      onError: (_error, _patch, context) => {
        if (context?.previous && context.seq === latest.current) {
          qc.setQueryData(keys.notifySettings, context.previous);
        }
      },
      onSuccess: (data, _patch, context) => {
        if (context?.seq === latest.current) qc.setQueryData(keys.notifySettings, data);
      },
    }),
    test: useMutation({
      mutationFn: () => api<{ ok: boolean; error: string | null }>('POST', '/notifications/test'),
      onSettled: () => qc.invalidateQueries({ queryKey: keys.notifyLog }),
    }),
  };
}

// ---- Widgets ------------------------------------------------------------------------

export function useWidgets() {
  return useQuery({ queryKey: keys.widgets, queryFn: () => api<Widget[]>('GET', '/widgets') });
}

export function useWidgetCount(id: number | null) {
  return useQuery({
    queryKey: [...keys.widgets, id, 'count'],
    queryFn: () => api<WidgetCount>('GET', `/widgets/${id}/count`),
    enabled: id !== null,
  });
}

export function useWidgetMutations() {
  const qc = useQueryClient();
  const invalidate = () => qc.invalidateQueries({ queryKey: keys.widgets });
  return {
    create: useMutation({
      mutationFn: (input: WidgetInput) => api<Widget>('POST', '/widgets', input),
      onSuccess: invalidate,
    }),
    update: useMutation({
      mutationFn: ({ id, ...input }: WidgetInput & { id: number }) =>
        api<Widget>('PUT', `/widgets/${id}`, input),
      onSuccess: invalidate,
    }),
    remove: useMutation({
      mutationFn: (id: number) => api<void>('DELETE', `/widgets/${id}`),
      onSuccess: invalidate,
    }),
  };
}

// ---- Statistik ------------------------------------------------------------------

export function useStats(from: string, to: string) {
  return useQuery({
    queryKey: ['stats', from, to],
    queryFn: () => api<UserStats>('GET', `/stats?from=${from}&to=${to}`),
    placeholderData: (previous) => previous,
  });
}

export function useSystemStats(from: string, to: string, enabled: boolean) {
  return useQuery({
    queryKey: ['stats-system', from, to],
    queryFn: () => api<SystemStats>('GET', `/stats/system?from=${from}&to=${to}`),
    enabled,
  });
}
