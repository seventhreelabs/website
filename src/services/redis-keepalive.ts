import { touchRedis } from "@/lib/analyzer/rate-limit";

/**
 * Keeps the analyzer's Upstash database active (see touchRedis). Not a server
 * action on purpose: only the cron route calls it.
 */
export async function keepRedisAlive(): Promise<{ ok: boolean; at?: string }> {
  const at = await touchRedis();
  return at ? { ok: true, at } : { ok: false };
}
