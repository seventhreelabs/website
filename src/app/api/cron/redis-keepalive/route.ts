import { keepRedisAlive } from "@/services/redis-keepalive";

export const dynamic = "force-dynamic";

/**
 * Daily Vercel cron (vercel.json). With CRON_SECRET set, Vercel sends it as
 * `Authorization: Bearer …` and nothing else gets in; without it only Vercel's
 * cron user agent is accepted (spoofable, but the job is one harmless write).
 */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  const allowed = secret
    ? request.headers.get("authorization") === `Bearer ${secret}`
    : (request.headers.get("user-agent") ?? "").startsWith("vercel-cron/");
  if (!allowed) return new Response("Unauthorized", { status: 401 });

  const result = await keepRedisAlive();
  return Response.json(result, { status: result.ok ? 200 : 503 });
}
