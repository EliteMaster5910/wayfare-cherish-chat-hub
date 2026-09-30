import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { ResolvedPlacePhoto } from "@/components/real-place-photo";
import logo from "@/assets/wayfare-logo.png";
import norwayImg from "@/assets/norway.jpg";
import scotlandImg from "@/assets/scotland.jpg";
import switzerlandImg from "@/assets/switzerland.jpg";
import spainImg from "@/assets/spain.jpg";
import indiaImg from "@/assets/india.jpg";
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
  { name: "Switzerland", tag: "Alps & lakes", img: switzerlandImg },
  { name: "France", tag: "Romance & art", img: "https://images.unsplash.com/photo-1502602898657-3e91760cbb34?w=800&auto=format&fit=crop&q=70" },
  { name: "Scotland", tag: "Castles & highlands", img: scotlandImg },
  { name: "Norway", tag: "Fjords & aurora", img: norwayImg },
  { name: "India", tag: "Culture & color", img: indiaImg },
  { name: "Spain", tag: "Beaches & fiestas", img: spainImg },
];


export const Route = createFileRoute("/_authenticated/app/")({
  head: () => ({
    meta: [
      { title: "Explore real destinations | Wayfare AI" },
      { name: "description", content: "Discover destinations with real travel photographs and personalized trip ideas." },
      { property: "og:title", content: "Explore real destinations | Wayfare AI" },
      { property: "og:description", content: "Discover destinations with real travel photographs and personalized trip ideas." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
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
    <div className="relative min-h-screen overflow-hidden">
      {/* Warm sand background — no blue */}
      <div aria-hidden className="pointer-events-none absolute inset-0 -z-10 bg-gradient-to-br from-amber-50 via-background to-orange-50/60" />
      <div aria-hidden className="pointer-events-none absolute -top-24 -right-24 -z-10 h-72 w-72 rounded-full bg-accent/30 blur-3xl" />
      <div aria-hidden className="pointer-events-none absolute top-1/3 -left-24 -z-10 h-80 w-80 rounded-full bg-amber-200/40 blur-3xl" />
      <div aria-hidden className="pointer-events-none absolute bottom-0 right-0 -z-10 h-72 w-72 rounded-full bg-amber-100/60 blur-3xl" />

      <div className="mx-auto max-w-2xl px-5 pt-8 pb-16">
        <header className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <img src={logo} alt="Wayfare" width={28} height={28} className="h-7 w-7" />
            <span className="font-display text-xl font-semibold tracking-tight">Wayfare</span>
          </div>
          <Link
            to="/app/coach"
            className="inline-flex items-center gap-1.5 rounded-full bg-accent px-4 py-2 text-xs font-bold uppercase tracking-wider text-accent-foreground shadow-lg shadow-accent/40 ring-1 ring-accent-foreground/10"
          >
            <Sparkles className="h-3.5 w-3.5" /> Ask coach
          </Link>
        </header>

        <h1 className="mt-8 font-display text-4xl font-semibold leading-[1.05] text-foreground">
          {name ? `Where to next,` : "Where to"} <br />
          <span className="italic font-light">{name ? `${name}?` : "next?"}</span>
        </h1>
        <p className="mt-3 text-sm text-muted-foreground">
          Pick a mood — Wayfare will start a plan you can shape.
        </p>

        <section className="mt-7 grid grid-cols-2 gap-3">
          {MOODS.map((m) => (
            <Link
              key={m.label}
              to="/app/coach"
              search={{ prompt: m.prompt }}
              className="group relative aspect-square overflow-hidden rounded-3xl shadow-md transition hover:shadow-xl"
            >
              <img
                src={m.img}
                alt={m.label}
                loading="lazy"
                className="absolute inset-0 h-full w-full object-cover transition duration-500 group-hover:scale-110"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/20 to-transparent" />
              <div className="absolute inset-x-3 bottom-3 flex items-center gap-2 rounded-full bg-black/55 px-3 py-1.5 backdrop-blur-md ring-1 ring-white/20">
                <span className="text-base leading-none">{m.emoji}</span>
                <span className="truncate text-xs font-bold text-white">{m.label}</span>
              </div>
            </Link>
          ))}
        </section>


        <section className="mt-10">
          <div className="mb-4 flex items-baseline justify-between">
            <h2 className="font-display text-xl font-bold text-foreground">Quiet trending picks</h2>
            <span className="text-[10px] font-bold uppercase tracking-widest text-foreground/50">Curated weekly</span>
          </div>
          <div className="grid grid-cols-2 gap-4">
            {DESTINATIONS.map((d) => (
              <Link
                key={d.name}
                to="/app/coach"
                search={{ prompt: `Help me plan a trip to ${d.name}.` }}
                className="group flex flex-col gap-2"
              >
                <div className="aspect-[4/5] overflow-hidden rounded-[28px] border-2 border-white shadow-lg">
                  <ResolvedPlacePhoto
                    locationName={d.name}
                    country={d.name}
                    backupSrc={d.img}
                    className="transition duration-500 group-hover:scale-105"
                  />
                </div>
                <div className="px-1">
                  <p className="text-sm font-bold text-foreground">{d.name}</p>
                  <p className="text-[11px] text-foreground/50">{d.tag}</p>
                </div>
              </Link>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}


