import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import logo from "@/assets/wayfare-logo.png";
import { ArrowRight, Sparkles } from "lucide-react";

const MOODS = [
  {
    label: "Relaxing",
    emoji: "🌴",
    prompt: "I want a relaxing trip with slow mornings, good food, and beach time.",
    img: "https://images.unsplash.com/photo-1507525428034-b723cf961d3e?w=800&auto=format&fit=crop&q=70",
  },
  {
    label: "Adventurous",
    emoji: "🏔️",
    prompt: "Plan an adventurous trip with hikes, outdoor activities, and a bit of adrenaline.",
    img: "https://images.unsplash.com/photo-1464822759023-fed622ff2c3b?w=800&auto=format&fit=crop&q=70",
  },
  {
    label: "Romantic",
    emoji: "🥂",
    prompt: "I'm planning a romantic getaway — cozy stays, sunset moments, memorable dinners.",
    img: "https://images.unsplash.com/photo-1530789253388-582c481c54b0?w=800&auto=format&fit=crop&q=70",
  },
  {
    label: "Budget-friendly",
    emoji: "💸",
    prompt: "I want a budget-friendly trip that still feels rich and authentic.",
    img: "https://images.unsplash.com/photo-1502920917128-1aa500764cbd?w=800&auto=format&fit=crop&q=70",
  },
  {
    label: "Cultural",
    emoji: "🏛️",
    prompt: "Plan a culture-heavy trip with museums, history, and local food traditions.",
    img: "https://images.unsplash.com/photo-1552832230-c0197dd311b5?w=800&auto=format&fit=crop&q=70",
  },
  {
    label: "Off-the-grid",
    emoji: "🧭",
    prompt: "I want somewhere off the beaten path with very few tourists.",
    img: "https://images.unsplash.com/photo-1418065460487-3e41a6c84dc5?w=800&auto=format&fit=crop&q=70",
  },
];

const DESTINATIONS = [
  { name: "Lisbon, Portugal", tag: "Food & coast", img: "https://images.unsplash.com/photo-1555881400-74d7acaacd8b?w=800&auto=format&fit=crop&q=70" },
  { name: "Oaxaca, Mexico", tag: "Culture & food", img: "https://images.unsplash.com/photo-1568454537842-d933259bb258?w=800&auto=format&fit=crop&q=70" },
  { name: "Kyoto, Japan", tag: "Quiet & traditional", img: "https://images.unsplash.com/photo-1493780474015-ba834fd0ce2f?w=800&auto=format&fit=crop&q=70" },
  { name: "Reykjavík, Iceland", tag: "Adventure", img: "https://images.unsplash.com/photo-1500036631187-49ab66c5e1f6?w=800&auto=format&fit=crop&q=70" },
  { name: "Marrakech, Morocco", tag: "Color & markets", img: "https://images.unsplash.com/photo-1597212720158-e21260f3cb9d?w=800&auto=format&fit=crop&q=70" },
  { name: "Tulum, Mexico", tag: "Beach & wellness", img: "https://images.unsplash.com/photo-1518105779142-d975f22f1b0a?w=800&auto=format&fit=crop&q=70" },
];


export const Route = createFileRoute("/_authenticated/app/")({
  component: Explore,
});

function Explore() {
  const [name, setName] = useState("");
  useEffect(() => {
    (async () => {
      const { data: u } = await supabase.auth.getUser();
      if (!u.user) return;
      const { data: p } = await supabase.from("profiles").select("display_name").eq("id", u.user.id).maybeSingle();
      setName(p?.display_name?.split(" ")[0] ?? "");
    })();
  }, []);

  return (
    <div className="mx-auto max-w-2xl px-5 pt-10">
      <header className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <img src={logo} alt="Wayfare" width={28} height={28} className="h-7 w-7" />
          <span className="font-display text-lg font-semibold">Wayfare</span>
        </div>
        <Link
          to="/app/coach"
          className="inline-flex items-center gap-1 rounded-full bg-foreground px-3 py-1.5 text-xs font-medium text-background"
        >
          <Sparkles className="h-3.5 w-3.5" /> Ask coach
        </Link>
      </header>

      <h1 className="mt-8 font-display text-4xl leading-tight">
        {name ? `Where to next, ${name}?` : "Where to next?"}
      </h1>
      <p className="mt-2 text-sm text-muted-foreground">
        Pick a mood — Wayfare will start a plan you can shape.
      </p>

      <section className="mt-6 grid grid-cols-2 gap-3">
        {MOODS.map((m) => (
          <Link
            key={m.label}
            to="/app/coach"
            search={{ prompt: m.prompt }}
            className="group flex flex-col gap-1 rounded-2xl border border-border bg-card p-4 transition hover:border-foreground"
          >
            <span className="text-2xl">{m.emoji}</span>
            <span className="font-display text-lg font-semibold">{m.label}</span>
            <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
              Start a plan <ArrowRight className="h-3 w-3 transition group-hover:translate-x-0.5" />
            </span>
          </Link>
        ))}
      </section>

      <section className="mt-10">
        <div className="mb-3 flex items-baseline justify-between">
          <h2 className="font-display text-xl font-semibold">Quiet trending picks</h2>
          <span className="text-xs text-muted-foreground">Curated weekly</span>
        </div>
        <div className="grid grid-cols-2 gap-3">
          {DESTINATIONS.map((d) => (
            <Link
              key={d.name}
              to="/app/coach"
              search={{ prompt: `Help me plan a trip to ${d.name}.` }}
              className="group overflow-hidden rounded-2xl border border-border bg-card"
            >
              <div className="relative h-32 w-full overflow-hidden">
                <img
                  src={d.img}
                  alt={d.name}
                  loading="lazy"
                  width={400}
                  height={256}
      <section className="mt-6 grid grid-cols-2 gap-3">
        {MOODS.map((m) => (
          <Link
            key={m.label}
            to="/app/coach"
            search={{ prompt: m.prompt }}
            className="group relative flex h-40 flex-col justify-end overflow-hidden rounded-2xl border border-border bg-card shadow-sm transition hover:shadow-md"
          >
            <img
              src={m.img}
              alt={m.label}
              loading="lazy"
              className="absolute inset-0 h-full w-full object-cover transition duration-500 group-hover:scale-105"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/25 to-transparent" />
            <div className="relative p-3 text-white">
              <span className="text-xl drop-shadow">{m.emoji}</span>
              <p className="font-display text-lg font-semibold leading-tight drop-shadow">{m.label}</p>
              <span className="inline-flex items-center gap-1 text-[11px] opacity-90">
                Start a plan <ArrowRight className="h-3 w-3 transition group-hover:translate-x-0.5" />
              </span>
            </div>
          </Link>
        ))}
      </section>

      <section className="mt-10">
        <div className="mb-3 flex items-baseline justify-between">
          <h2 className="font-display text-xl font-semibold">Quiet trending picks</h2>
          <span className="text-xs text-muted-foreground">Curated weekly</span>
        </div>
        <div className="grid grid-cols-2 gap-3">
          {DESTINATIONS.map((d) => (
            <Link
              key={d.name}
              to="/app/coach"
              search={{ prompt: `Help me plan a trip to ${d.name}.` }}
              className="group overflow-hidden rounded-2xl border border-border bg-card shadow-sm transition hover:shadow-md"
            >
              <div className="relative h-32 w-full overflow-hidden">
                <img
                  src={d.img}
                  alt={d.name}
                  loading="lazy"
                  width={400}
                  height={256}
                  className="h-full w-full object-cover transition duration-500 group-hover:scale-105"
                />
              </div>
              <div className="p-3">
                <p className="text-sm font-semibold">{d.name}</p>
                <p className="text-xs text-muted-foreground">{d.tag}</p>
              </div>
            </Link>
          ))}
        </div>
      </section>
    </div>
  );
}

