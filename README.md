# Humanizero

Humanizero rewrites AI-generated text so it reads like a person wrote it, while keeping its meaning, facts, numbers, quotations, citations, names, point of view and formatting.

It is general-purpose: articles and essays, academic and scientific writing, business email, personal and reflective writing, stories, social posts, educational and technical content.

Live: https://humanizer-orcin.vercel.app

## How it works

1. **Intake** (`/api/intake/{text,docx,pdf,url}`) parses the input into sections and returns them to the browser. Nothing is stored on the server; uploads are limited to 4 MB / about 15 pages, and web pages are fetched behind an SSRF guard.
2. **Humanize** (`POST /api/humanize`, Server-Sent Events) is stateless. The browser sends the document with explicit consent; the server:
   - splits it into ~400–600-word chunks at paragraph boundaries (`src/modules/refinement-engine/chunker.ts`);
   - builds a general-purpose editing prompt for the chosen **type of writing** (auto-detect, general, academic, scientific, business, personal, story, social, technical, educational) and **intensity** (light, balanced, thorough) (`profiles.ts`, `prompt-builder.ts`);
   - streams each chunk through the AI orchestrator (Gemini, OpenAI, Anthropic or an OpenAI-compatible endpoint, with failover);
   - checks every rewrite (`output-validator.ts`) for changed/added numbers, citations, quotes and links, lost names or first-person voice, lost formatting, invented evidence claims, refusals, leaked prompt markup and unchanged output, and notes removed negations, hedges and conditions;
   - retries once with a corrective instruction; if facts would still change, the original wording is kept and the user is told why.
3. **Results** are stored only in the browser (localStorage), shown side by side with per-part status and review notes, and can be copied or exported to Word (`POST /api/export/docx`).

## Configuration

Copy `.env.example` to `.env.local`. At least one provider key is required; without one, the app reports that no provider is configured.

| Variable | Purpose |
|---|---|
| `SH_AI_GEMINI_API_KEY`, `SH_AI_OPENAI_API_KEY`, `SH_AI_ANTHROPIC_API_KEY` | Provider keys (server-side only) |
| `SH_AI_OPENAI_COMPATIBLE_BASE_URL`, `SH_AI_OPENAI_COMPATIBLE_API_KEY` | Custom OpenAI-compatible endpoint |
| `SH_AI_*_DEFAULT_MODEL` | Model per provider (defaults: `gemini-3.5-flash-lite`, `gpt-4o`, `claude-opus-5-5`) |
| `SH_AI_PRIMARY_PROVIDER`, `SH_AI_FALLBACK_PROVIDERS` | Provider order (defaults to the configured providers) |
| `SH_MAX_WORDS` | Per-request word limit (default 7500) |
| `SH_HUMANIZE_PER_MINUTE`, `SH_RATE_LIMIT_PER_MINUTE` | Best-effort per-instance rate limits |

## Development

```bash
npm ci
npm run dev
```

## Testing

```bash
npm test            # engine, validator, orchestrator, parsers, export and API route tests (no network)
npm run type-check
npm run lint
npm run build
```

Unit tests never call real AI providers. Live quality checks are run against a deployment with `audit/harness.py` (not committed).

## Privacy

- The server keeps no copy of uploaded files, pasted text or results.
- Text is sent to the configured third-party AI provider for rewriting; that provider's data policy applies.
- Documents are saved in the user's browser and can be deleted at any time.

## License

All rights reserved © Dr. Raouf Roshdy.
