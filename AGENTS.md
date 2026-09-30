# Project conventions

- Travel coach runs on standard OpenAI Responses (AI SDK v6, `@ai-sdk/openai`)
  using `OPENAI_API_KEY`; optionally override endpoint/model with
  `OPENAI_BASE_URL` / `OPENAI_MODEL`. No gateway proxies or run-id headers.
- All coach visuals use the shared real-photo resolver
  (`src/lib/place-images.server.ts` + `get_place_image` tool); AI-generated
  imagery is disabled to prevent inaccurate landmarks and wildlife.
- Server-only modules use the `.server.ts` suffix. Keep API keys server-side
  (`OPENAI_API_KEY`, `GOOGLE_MAPS_API_KEY`); only `VITE_`-prefixed vars are
  exposed to the browser.
- Auth is Supabase with standard env vars (`VITE_SUPABASE_URL`,
  `VITE_SUPABASE_ANON_KEY` or `VITE_SUPABASE_PUBLISHABLE_KEY`). Sessions persist
  in `window.localStorage`; no preview-domain tokens or storage shims.
- Package manager is Bun. TanStack Router's `src/routeTree.gen.ts` is
  auto-generated — never edit it by hand.
