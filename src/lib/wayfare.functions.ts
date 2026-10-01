import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";

const activitySchema = z.object({
  title: z.string(),
  description: z.string().optional(),
  location: z.string().optional(),
  start_time: z.string().optional(),
  duration_minutes: z.number().int().optional(),
  category: z.string().optional(),
});
const daySchema = z.object({
  title: z.string(),
  activities: z.array(activitySchema).min(1),
});
const itinerarySchema = z.object({
  title: z.string(),
  destination: z.string(),
  mood: z.string().optional(),
  pace: z.string().optional(),
  budget: z.string().optional(),
  summary: z.string().optional(),
  days: z.array(daySchema).min(1),
});

export const saveItinerary = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => itinerarySchema.parse(input))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const { data: trip, error: tripErr } = await supabase
      .from("trips")
      .insert({
        user_id: userId,
        title: data.title,
        destination: data.destination,
        mood: data.mood ?? null,
        pace: data.pace ?? null,
        budget: data.budget ?? null,
        summary: data.summary ?? null,
        status: "planning",
      })
      .select("id")
      .single();
    if (tripErr || !trip) throw new Error(tripErr?.message ?? "Could not save trip");

    for (let i = 0; i < data.days.length; i++) {
      const d = data.days[i];
      const { data: day, error: dayErr } = await supabase
        .from("itinerary_days")
        .insert({ trip_id: trip.id, day_number: i + 1, title: d.title })
        .select("id")
        .single();
      if (dayErr || !day) throw new Error(dayErr?.message ?? "Could not save day");
      const rows = d.activities.map((a, idx) => ({
        day_id: day.id,
        position: idx,
        title: a.title,
        description: a.description ?? null,
        location: a.location ?? null,
        start_time: a.start_time ?? null,
        duration_minutes: a.duration_minutes ?? null,
        category: a.category ?? null,
      }));
      const { error: actErr } = await supabase.from("activities").insert(rows);
      if (actErr) throw new Error(actErr.message);
    }
    return { id: trip.id };
  });
