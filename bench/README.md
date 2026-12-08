# AI bench

Compares AI providers on the test set (docs/ai-providers-design.md §15).
It makes real calls with your keys and never queues or sends anything.

1. Add keys to `.env.test` (gitignored), one per provider you want to compare:

       STRIKER_AI_GEMINI_KEY=...
       STRIKER_AI_GROQ_KEY=...
       STRIKER_AI_MISTRAL_KEY=...
       STRIKER_AI_OPENROUTER_KEY=...
       STRIKER_AI_CLOUDFLARE_KEY=...          # an API token with the "Workers AI" template
       STRIKER_AI_CLOUDFLARE_ACCOUNT_ID=...   # 32 characters, from the Cloudflare dashboard
       # paid, optional: STRIKER_AI_CEREBRAS_KEY, STRIKER_AI_OPENAI_KEY, STRIKER_AI_ANTHROPIC_KEY, STRIKER_AI_GEMINI_PAID_KEY

   Optional: `STRIKER_AI_<ID>_MODEL=...` to try another model, and
   `STRIKER_BENCH_PROVIDERS=groq,gemini` to run only some.
2. Optional: copy `tests/fixtures/ai-test-set.local.example.json` to
   `tests/fixtures/ai-test-set.local.json` and fill in 2 companies from your
   shortlist (gitignored, never committed).
3. Run `npm run bench:ai`. Sites are read once into `bench/pages.local.json`
   (delete it to re-read), so every provider sees the same pages.
4. Read `bench/results.local.json`, fill in each `rating` (1–5), and send
   me the summary table: it feeds the quality and speed on the provider
   cards and "Use recommended".

Columns: **confirmed** facts (passed every check and stated directly),
**kept** facts (passed the quote checks), **invented** facts (dropped
because the quote wasn't on the page or the fact said more than its quote),
**line** (the personal line passed its check or not), **seconds**.
