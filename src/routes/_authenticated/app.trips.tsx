import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Plus, MapPin } from "lucide-react";

type Trip = {
  id: string;
  title: string;
  destination: string;
  mood: string | null;
  pace: string | null;
  budget: string | null;
  status: string;
  created_at: string;
};

export const Route = createFileRoute("/_authenticated/app/trips")({
  head: () => ({ meta: [
    { title: "Saved trips | Wayfare AI" },
    { name: "description", content: "Review and continue planning your saved Wayfare trips." },
    { property: "og:title", content: "Saved trips | Wayfare AI" },
    { property: "og:description", content: "Review and continue planning your saved Wayfare trips." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary_large_image" },
  ] }),
  component: Trips,
});

function Trips() {
  const [trips, setTrips] = useState<Trip[] | null>(null);

  useEffect(() => {
    (async () => {
      const { data: u } = await supabase.auth.getUser();
      if (!u.user) return;
      const { data } = await supabase
        .from("trips")
        .select("id, title, destination, mood, pace, budget, status, created_at")
        .eq("user_id", u.user.id)
        .order("created_at", { ascending: false });
      setTrips(data ?? []);
    })();
  }, []);

  return (
    <div className="mx-auto max-w-2xl px-5 pt-10">
      <div className="flex items-end justify-between">
        <div>
          <h1 className="font-display text-4xl">Your trips</h1>
          <p className="mt-1 text-sm text-muted-foreground">Everything you've planned with Wayfare.</p>
        </div>
        <Link
          to="/app/coach"
          className="inline-flex items-center gap-1 rounded-full bg-foreground px-3 py-1.5 text-xs font-medium text-background"
        >
          <Plus className="h-4 w-4" /> New trip
        </Link>
      </div>

      <div className="mt-6 space-y-3">
        {trips === null && <p className="text-sm text-muted-foreground">Loading…</p>}
        {trips && trips.length === 0 && (
          <div className="rounded-3xl border border-dashed border-border p-8 text-center">
            <p className="font-display text-lg">No trips yet.</p>
            <p className="mt-1 text-sm text-muted-foreground">Chat with the coach to draft your first itinerary.</p>
            <Link
              to="/app/coach"
              className="mt-4 inline-flex rounded-full bg-primary px-5 py-2 text-sm font-medium text-primary-foreground"
            >
              Start a plan
            </Link>
          </div>
        )}
        {trips?.map((t) => (
          <Link
            key={t.id}
            to="/app/trips/$tripId"
            params={{ tripId: t.id }}
            className="block rounded-2xl border border-border bg-card p-4 transition hover:border-foreground"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="font-display text-lg font-semibold leading-tight">{t.title}</p>
                <p className="mt-1 inline-flex items-center gap-1 text-xs text-muted-foreground">
                  <MapPin className="h-3 w-3" /> {t.destination}
                  {t.pace ? ` · ${t.pace}` : ""}
                  {t.budget ? ` · ${t.budget}` : ""}
                </p>
              </div>
              <span className="rounded-full bg-muted px-2 py-1 text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
                {t.status}
              </span>
            </div>
          </Link>
        ))}
      </div>
    </div>
  );
}
