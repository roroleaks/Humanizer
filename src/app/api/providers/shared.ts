import { AIProviderName } from '@/contracts/ai-provider';
import {
  orchestrator,
  defaultCircuitBreaker,
  getModelFor,
  PROVIDER_LABELS,
  PROVIDER_PRIVACY_URLS,
} from '@/modules/ai-orchestrator';

const ALL: AIProviderName[] = ['gemini', 'openai', 'anthropic', 'openai_compatible'];

export async function buildProvidersPayload() {
  const configured = orchestrator.getConfiguredProviders();
  const health = configured.length ? await orchestrator.getProviderHealth() : [];
  const chain = orchestrator.getOrchestrationChain();
  return {
    providers: ALL.map((name) => ({
      name,
      displayName: PROVIDER_LABELS[name],
      model: getModelFor(name),
      configured: configured.includes(name),
      health: health.find((h) => h.name === name) || null,
      circuitState: defaultCircuitBreaker.getState(name),
      dataPolicyUrl: PROVIDER_PRIVACY_URLS[name] || null,
    })),
    orchestration: {
      primary: configured.includes(chain.primary) ? chain.primary : configured[0] || null,
      fallbacks: chain.fallbacks.filter((p) => configured.includes(p) && p !== chain.primary),
    },
  };
}
