import { NextResponse } from 'next/server';
import { buildProvidersPayload } from './shared';

export const dynamic = 'force-dynamic';

export async function GET(): Promise<NextResponse> {
  try {
    return NextResponse.json(await buildProvidersPayload());
  } catch {
    return NextResponse.json({ error: 'PROVIDERS_UNAVAILABLE', message: 'Provider status could not be loaded.' }, { status: 500 });
  }
}
