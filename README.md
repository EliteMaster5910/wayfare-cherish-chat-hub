# Wayfare AI

Wayfare AI is a personal travel coach. Describe how you want to feel, chat with
the coach, and get a tailored day-by-day itinerary in minutes — backed by
verified real-place photography, live lookups, and live currency conversion.

## Stack

- [TanStack Start](https://tanstack.com/start) (file routes, server handlers) + Vite
- React 19, TanStack Router, TanStack Query
- Supabase (auth + database)
- Tailwind CSS v4
- AI SDK v6 with OpenAI Responses (gpt-4.1 by default, configurable via `OPENAI_MODEL`)
- Bun package manager

## Development

Requires Node.js 20+ (or Bun 1.2+) and a Supabase project.

```sh
bun install
bun run dev
```

The dev server binds to `0.0.0.0:8080` by default (`HOST`/`PORT` env vars override).

## Environment variables

Create a `.env` file (see `.env.example` if present) or configure these in your
hosting environment settings:

### Required

| Variable | Description |
| --- | --- |
| `VITE_SUPABASE_URL` | Supabase project URL (`https://<ref>.supabase.co`) |
| `VITE_SUPABASE_ANON_KEY` | Supabase anon (public) key. `VITE_SUPABASE_PUBLISHABLE_KEY` is accepted as a fallback |
| `OPENAI_API_KEY` | OpenAI API key for the travel coach (`/api/chat`). Without it the coach returns a clear error instead of a reply |

### Optional

| Variable | Description |
| --- | --- |
| `OPENAI_BASE_URL` | Point the coach at any OpenAI-compatible endpoint |
| `OPENAI_MODEL` | Responses-API model for the coach (default `gpt-4.1`) |
| `GOOGLE_MAPS_API_KEY` | Server-side Google Places API key (real-place photos in the coach). Without it, other photo providers are used and a labeled scenic fallback is shown |
| `VITE_GOOGLE_MAPS_BROWSER_KEY` | Browser-restricted Google Maps JS API key for the interactive map page |
| `VITE_GOOGLE_MAPS_TRACKING_ID` | Google Maps channel/tracking ID for the map page |
| `UNSPLASH_ACCESS_KEY` / `PEXELS_API_KEY` | Extra photo providers for place imagery |

## Supabase setup

- Enable **Email** and **Google** providers under Authentication → Providers.
- Google Sign-In redirects use your Supabase callback URL
  (`https://<ref>.supabase.co/auth/v1/callback`); register that with Google Cloud
  as documented by Supabase.
- Add your local/preview/production origins to Authentication → URL Configuration
  (redirect allow-list) so email and OAuth flows complete natively.

## Production build

```sh
bun run build
```

Outputs a standard Vite build (client assets plus the TanStack Start server
bundle) in `dist/`. Deploy on any Node.js host; the server entry is
`src/server.ts`, wired through `vite.config.ts`.
