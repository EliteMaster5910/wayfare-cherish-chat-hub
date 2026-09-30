import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { getPlaceImages } from "@/lib/place-images.server";

const querySchema = z.object({
  locationName: z.string().trim().min(1).max(160),
  country: z.string().trim().max(100).optional(),
});

export const Route = createFileRoute("/api/place-images")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const url = new URL(request.url);
        const parsed = querySchema.safeParse({
          locationName: url.searchParams.get("locationName"),
          country: url.searchParams.get("country") || undefined,
        });
        if (!parsed.success) {
          return Response.json({ error: "A place name is required." }, { status: 400 });
        }
        const photos = await getPlaceImages(parsed.data.locationName, parsed.data.country);
        return Response.json(
          { photos },
          { headers: { "Cache-Control": "public, max-age=3600, stale-while-revalidate=86400" } },
        );
      },
    },
  },
});