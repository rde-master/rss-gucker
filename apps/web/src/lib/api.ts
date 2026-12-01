import { healthResponseSchema, type HealthResponse } from '@rss-gucker/shared';

export async function fetchHealth(): Promise<HealthResponse> {
  const res = await fetch('/api/health', { headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error(`Status ${res.status}`);
  return healthResponseSchema.parse(await res.json());
}
