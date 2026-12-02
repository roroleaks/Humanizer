# Humanization Engine

Stateless pipeline used by `POST /api/humanize`:

1. `planChunks` splits each section into ~400–600-word chunks at paragraph boundaries
   (over-long paragraphs are split at sentences into equal parts and re-joined with a space).
2. `buildSystemPrompt` / `buildUserPrompt` create a general-purpose humanizer prompt for the
   selected text profile (`profiles.ts`) and intensity. The text is sent once, inside `<text>` tags.
3. Each chunk streams through the AI orchestrator. The output is sanitized and checked by
   `validateRewrite` (numbers, citations, quotes, URLs, names, point of view, formatting,
   invented evidence, refusals, leaked prompt markup, unchanged output, negations/hedges/conditions).
4. Critical or major issues trigger one corrective retry. If critical issues remain, the original
   text is kept (`reverted`); the browser is told exactly why.

Nothing is stored on the server.
