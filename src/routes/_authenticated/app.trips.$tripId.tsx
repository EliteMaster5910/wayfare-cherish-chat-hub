import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { ArrowLeft, MapPin, Clock, Trash2 } from "lucide-react";
import { toast } from "sonner";

type Activity = {
  id: string;
  position: number;
  title: string;
  description: string | null;
  location: string | null;
  start_time: string | null;
  duration_minutes: number | null;
  category: string | null;
};
type Day = { id: string; day_number: number; title: string | null; activities: Activity[] };
type Trip = {
  id: string;
  title: string;
  destination: string;
  summary: string | null;
  mood: string | null;
  pace: string | null;
  budget: string | null;
  status: string;
};

export const Route = createFileRoute("/_authenticated/app/trips/$tripId")({
  head: () => ({ meta: [
    { title: "Trip details | Wayfare AI" },
    { name: "description", content: "Review and refine a saved Wayfare itinerary." },
    { property: "og:title", content: "Trip details | Wayfare AI" },
    { property: "og:description", content: "Review and refine a saved Wayfare itinerary." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary_large_image" },
  ] }),
  component: TripDetail,
});

function TripDetail() {
  const { tripId } = Route.useParams();
  const navigate = useNavigate();
  const [trip, setTrip] = useState<Trip | null>(null);
  const [days, setDays] = useState<Day[]>([]);

  useEffect(() => {
    (async () => {
      const { data: t } = await supabase
        .from("trips")
        .select("id, title, destination, summary, mood, pace, budget, status")
        .eq("id", tripId)
        .maybeSingle();
      if (!t) return;
      setTrip(t);
      const { data: d } = await supabase
        .from("itinerary_days")
        .select("id, day_number, title, activities(id, position, title, description, location, start_time, duration_minutes, category)")
        .eq("trip_id", tripId)
        .order("day_number");
      const sorted = (d ?? []).map((x) => ({
        ...x,
        activities: (x.activities ?? []).slice().sort((a: Activity, b: Activity) => a.position - b.position),
      }));
      setDays(sorted as Day[]);
    })();
  }, [tripId]);

  async function removeActivity(id: string) {
    const before = days;
    setDays((cur) => cur.map((d) => ({ ...d, activities: d.activities.filter((a) => a.id !== id) })));
    const { error } = await supabase.from("activities").delete().eq("id", id);
    if (error) {
      setDays(before);
      toast.error("Couldn't remove");
    }
  }

  async function deleteTrip() {
    if (!confirm("Delete this trip?")) return;
    const { error } = await supabase.from("trips").delete().eq("id", tripId);
    if (error) toast.error(error.message);
    else navigate({ to: "/app/trips" });
  }

  if (!trip) {
    return (
      <div className="mx-auto max-w-2xl px-5 pt-10 text-sm text-muted-foreground">Loading…</div>
    );
  }

  return (
    <div className="mx-auto max-w-2xl px-5 pt-6">
      <div className="flex items-center justify-between">
        <Link
          to="/app/trips"
          className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="h-4 w-4" /> Trips
        </Link>
        <button
          type="button"
          onClick={deleteTrip}
          className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-destructive"
        >
          <Trash2 className="h-3.5 w-3.5" /> Delete
        </button>
      </div>

      <header className="mt-6">
        <h1 className="font-display text-3xl leading-tight">{trip.title}</h1>
        <p className="mt-1 inline-flex items-center gap-1 text-sm text-muted-foreground">
          <MapPin className="h-3.5 w-3.5" /> {trip.destination}
          {trip.pace ? ` · ${trip.pace}` : ""}
          {trip.budget ? ` · ${trip.budget}` : ""}
        </p>
        {trip.summary && <p className="mt-3 text-sm text-foreground/80">{trip.summary}</p>}
      </header>

      <Link
        to="/app/coach"
        search={{ prompt: `Help me refine my trip "${trip.title}" to ${trip.destination}.` }}
        className="mt-4 inline-flex rounded-full border border-border bg-card px-4 py-2 text-xs font-medium hover:bg-muted"
      >
        Refine with coach →
      </Link>

      <ol className="mt-6 space-y-4">
        {days.map((d, i) => (
          <li key={d.id} className="rounded-2xl border border-border bg-card p-4">
            <p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
              Day {d.day_number ?? i + 1}
            </p>
            <p className="font-display text-lg font-semibold">{d.title}</p>
            <ul className="mt-3 space-y-3">
              {d.activities.map((a) => (
                <li key={a.id} className="flex gap-3 text-sm">
                  <span className="mt-0.5 inline-flex h-6 w-12 shrink-0 items-center justify-center rounded-md bg-muted text-[11px] text-muted-foreground">
                    {a.start_time ?? "—"}
                  </span>
                  <span className="flex-1">
                    <span className="font-medium">{a.title}</span>
                    {a.location && <span className="ml-1 text-xs text-muted-foreground">· {a.location}</span>}
                    {a.duration_minutes != null && (
                      <span className="ml-1 inline-flex items-center gap-0.5 text-xs text-muted-foreground">
                        · <Clock className="h-3 w-3" /> {a.duration_minutes}m
                      </span>
                    )}
                    {a.description && <p className="text-xs text-muted-foreground">{a.description}</p>}
                  </span>
                  <button
                    type="button"
                    onClick={() => removeActivity(a.id)}
                    className="text-xs text-muted-foreground hover:text-destructive"
                    aria-label="Remove activity"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ol>
    </div>
  );
}
