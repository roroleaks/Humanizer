import { NextRequest, NextResponse } from 'next/server';
import { orchestrator } from '@/modules/ai-orchestrator';
import { rateLimiter } from '@/lib/rate-limiter';
import { clientIp } from '@/lib/intake';
import { buildProvidersPayload } from '../shared';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest): Promise<NextResponse> {
  if (!rateLimiter.check(`health-check:${clientIp(req)}`, { limit: 1, windowMs: 10000 }).allowed) {
    return NextResponse.json({ error: 'RATE_LIMITED', message: 'Health checks can run at most once every 10 seconds.' }, { status: 429 });
  }
  try {
    await orchestrator.triggerHealthCheck();
    return NextResponse.json(await buildProvidersPayload());
  } catch {
    return NextResponse.json({ error: 'HEALTH_CHECK_FAILED', message: 'Provider health could not be refreshed.' }, { status: 500 });
  }
}
