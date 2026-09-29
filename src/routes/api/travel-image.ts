import { createFileRoute } from "@tanstack/react-router";
export const Route = createFileRoute("/api/travel-image")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        return Response.redirect(new URL("/travel-photo-fallback.jpg", request.url), 302);
      },
    },
  },
});
