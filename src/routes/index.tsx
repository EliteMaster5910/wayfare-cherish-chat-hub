import { createFileRoute, Link, redirect } from "@tanstack/react-router";
import heroCoast from "@/assets/hero-coast.jpg";
import logo from "@/assets/wayfare-logo.png";
import { Sparkles, MessageCircle, Compass, MapPin } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Wayfare AI — your personal travel coach" },
      {
        name: "description",
        content:
          "Plan trips by talking. Describe a vibe, get a personalized day-by-day itinerary, and refine it in conversation.",
      },
      { property: "og:title", content: "Wayfare AI — your personal travel coach" },
      { property: "og:description", content: "Conversational trip planning that learns your travel style." },
    ],
  }),
  beforeLoad: async () => {
    if (typeof window === "undefined") return;
    const { data } = await supabase.auth.getSession();
    if (data.session) throw redirect({ to: "/app" });
  },
  component: Landing,
});

function Landing() {
  return (
    <main className="min-h-screen bg-background text-foreground">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-6 py-5">
        <Link to="/" className="flex items-center gap-2">
          <img src={logo} alt="Wayfare" width={32} height={32} className="h-8 w-8" />
          <span className="font-display text-xl font-semibold">Wayfare</span>
        </Link>
        <div className="flex items-center gap-2">
          <Link
            to="/auth"
            className="rounded-full px-4 py-2 text-sm font-medium hover:bg-muted"
          >
            Sign in
          </Link>
          <Link
            to="/auth"
            search={{ mode: "signup" }}
            className="rounded-full bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:opacity-90"
          >
            Get started
          </Link>
        </div>
      </header>

      <section className="relative mx-auto max-w-6xl px-6 pt-6 pb-20">
        <div className="grid items-center gap-10 lg:grid-cols-2">
          <div>
            <span className="inline-flex items-center gap-2 rounded-full border border-border bg-card px-3 py-1 text-xs font-medium text-muted-foreground">
              <Sparkles className="h-3.5 w-3.5 text-accent" />
              Personal travel coach, in your pocket
            </span>
            <h1 className="mt-5 font-display text-5xl leading-[1.05] sm:text-6xl">
              Plan the trip you<br />
              actually want.
            </h1>
            <p className="mt-5 max-w-lg text-lg text-muted-foreground">
              Tell Wayfare how you want to feel — relaxed, curious, off the beaten path —
              and get a tailored day-by-day itinerary you can refine just by chatting.
            </p>
            <div className="mt-7 flex flex-wrap gap-3">
              <Link
                to="/auth"
                search={{ mode: "signup" }}
                className="rounded-full bg-primary px-6 py-3 text-sm font-medium text-primary-foreground"
              >
                Start planning free
              </Link>
              <Link
                to="/auth"
                className="rounded-full border border-border px-6 py-3 text-sm font-medium hover:bg-muted"
              >
                I already have an account
              </Link>
            </div>

            <div className="mt-10 grid gap-4 sm:grid-cols-3">
              <Feature icon={MessageCircle} title="Conversational" body="No forms. Just describe the trip in your own words." />
              <Feature icon={Compass} title="Mood-based" body="Discover by vibe, not just by destination name." />
              <Feature icon={MapPin} title="Editable plans" body="Swap, reorder, or regenerate any activity." />
            </div>
          </div>

          <div className="relative">
            <div className="overflow-hidden rounded-3xl shadow-2xl ring-1 ring-border">
              <img
                src={heroCoast}
                alt="Aerial view of a tropical coastline at golden hour"
                width={1536}
                height={1024}
                className="h-[520px] w-full object-cover"
              />
            </div>
            <div className="absolute -bottom-6 -left-6 hidden w-72 rounded-2xl bg-card p-4 shadow-xl ring-1 ring-border sm:block">
              <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">You</p>
              <p className="mt-1 text-sm text-foreground">
                "5 days somewhere warm, slow mornings, great food, under $1,500."
              </p>
              <p className="mt-3 text-xs font-medium uppercase tracking-wider text-accent">Wayfare</p>
              <p className="mt-1 text-sm text-foreground">
                "Try Oaxaca — let me sketch a 5-day plan."
              </p>
            </div>
          </div>
        </div>
      </section>
    </main>
  );
}

function Feature({ icon: Icon, title, body }: { icon: typeof Sparkles; title: string; body: string }) {
  return (
    <div>
      <Icon className="h-5 w-5 text-accent" />
      <p className="mt-2 text-sm font-semibold">{title}</p>
      <p className="mt-1 text-sm text-muted-foreground">{body}</p>
    </div>
  );
}
