import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import logo from "@/assets/wayfare-logo.png";

const TRAVEL_STYLES = ["Relaxed beach", "Culture & food", "Adventure", "City explorer", "Off the beaten path", "Romantic"];
const PACES = ["Relaxed", "Balanced", "Packed"];
const BUDGETS = ["Shoestring", "Comfortable", "Premium", "Luxury"];
const INTERESTS = [
  "Food & drink",
  "History",
  "Nature & hikes",
  "Beaches",
  "Nightlife",
  "Museums",
  "Architecture",
  "Local markets",
  "Wellness",
  "Photography",
];

export const Route = createFileRoute("/_authenticated/onboarding")({
  head: () => ({ meta: [
    { title: "Set your travel style | Wayfare AI" },
    { name: "description", content: "Share your travel interests so Wayfare can tailor destinations and itineraries to you." },
    { property: "og:title", content: "Set your travel style | Wayfare AI" },
    { property: "og:description", content: "Share your travel interests so Wayfare can tailor destinations and itineraries to you." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary_large_image" },
  ] }),
  component: Onboarding,
});

function Onboarding() {
  const navigate = useNavigate();
  const [step, setStep] = useState(0);
  const [style, setStyle] = useState<string>("");
  const [pace, setPace] = useState<string>("Balanced");
  const [budget, setBudget] = useState<string>("Comfortable");
  const [interests, setInterests] = useState<string[]>([]);
  const [homeCity, setHomeCity] = useState("");
  const [saving, setSaving] = useState(false);
  const [name, setName] = useState("");

  useEffect(() => {
    (async () => {
      const { data: u } = await supabase.auth.getUser();
      if (!u.user) return;
      const { data: p } = await supabase.from("profiles").select("display_name").eq("id", u.user.id).maybeSingle();
      if (p?.display_name) setName(p.display_name);
    })();
  }, []);

  function toggleInterest(i: string) {
    setInterests((cur) => (cur.includes(i) ? cur.filter((x) => x !== i) : [...cur, i]));
  }

  async function finish() {
    setSaving(true);
    try {
      const { data: u } = await supabase.auth.getUser();
      if (!u.user) return;
      await supabase
        .from("profiles")
        .update({ display_name: name, home_city: homeCity, onboarding_completed: true })
        .eq("id", u.user.id);
      await supabase.from("preferences").upsert({
        user_id: u.user.id,
        travel_style: style,
        pace,
        budget_range: budget,
        interests,
      });
      toast.success("You're all set.");
      navigate({ to: "/app" });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not save");
    } finally {
      setSaving(false);
    }
  }

  const steps = [
    {
      title: `Hey${name ? `, ${name.split(" ")[0]}` : ""}.`,
      sub: "A few quick taps so Wayfare can tailor your trips.",
      content: (
        <input
          value={homeCity}
          onChange={(e) => setHomeCity(e.target.value)}
          placeholder="Where do you call home? (e.g. Brooklyn)"
          className="w-full rounded-xl border border-border bg-card px-4 py-3 text-base"
        />
      ),
      canNext: true,
    },
    {
      title: "How do you travel?",
      sub: "Pick the one closest to your usual style.",
      content: <ChoiceGrid options={TRAVEL_STYLES} value={style} onChange={setStyle} />,
      canNext: !!style,
    },
    {
      title: "What's your pace?",
      sub: "We'll match the activity density of your days.",
      content: <ChoiceGrid options={PACES} value={pace} onChange={setPace} cols={3} />,
      canNext: !!pace,
    },
    {
      title: "Typical budget?",
      sub: "Used to right-size suggestions, not lock you in.",
      content: <ChoiceGrid options={BUDGETS} value={budget} onChange={setBudget} cols={2} />,
      canNext: !!budget,
    },
    {
      title: "What lights you up?",
      sub: "Pick anything that fits — the more the better.",
      content: (
        <div className="flex flex-wrap gap-2">
          {INTERESTS.map((i) => {
            const active = interests.includes(i);
            return (
              <button
                key={i}
                type="button"
                aria-pressed={active}
                onClick={() => toggleInterest(i)}
                style={
                  active
                    ? { backgroundColor: "var(--emerald)", color: "var(--emerald-foreground)" }
                    : undefined
                }
                className={`inline-flex items-center gap-2 rounded-full border px-4 py-2 text-sm font-medium transition ${
                  active
                    ? "border-emerald shadow-sm ring-2 ring-emerald/30"
                    : "border-border bg-card hover:bg-muted"
                }`}
              >
                {active ? (
                  <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-background/95 text-xs font-bold text-emerald">
                    ✓
                  </span>
                ) : null}
                {i}
              </button>
            );
          })}
        </div>
      ),
      canNext: interests.length > 0,
    },
  ];

  const current = steps[step];
  const isLast = step === steps.length - 1;

  return (
    <main className="min-h-screen bg-background">
      <div className="mx-auto flex min-h-screen max-w-md flex-col px-6 py-8">
        <div className="flex items-center gap-2">
          <img src={logo} alt="" width={28} height={28} className="h-7 w-7" />
          <span className="font-display font-semibold">Wayfare</span>
        </div>

        <div className="mt-6 flex gap-1.5">
          {steps.map((_, i) => (
            <div
              key={i}
              className={`h-1 flex-1 rounded-full transition ${
                i <= step ? "bg-foreground" : "bg-border"
              }`}
            />
          ))}
        </div>

        <div className="mt-10 flex-1">
          <h1 className="font-display text-3xl leading-tight">{current.title}</h1>
          <p className="mt-2 text-sm text-muted-foreground">{current.sub}</p>
          <div className="mt-6">{current.content}</div>
        </div>

        <div className="mt-6 flex items-center justify-between gap-3">
          {step > 0 ? (
            <button
              type="button"
              onClick={() => setStep(step - 1)}
              className="rounded-full px-4 py-2.5 text-sm text-muted-foreground hover:bg-muted"
            >
              Back
            </button>
          ) : (
            <span />
          )}
          <button
            type="button"
            disabled={!current.canNext || saving}
            onClick={() => (isLast ? finish() : setStep(step + 1))}
            className="rounded-full bg-primary px-6 py-2.5 text-sm font-medium text-primary-foreground disabled:opacity-50"
          >
            {isLast ? (saving ? "Saving…" : "Start planning") : "Continue"}
          </button>
        </div>
      </div>
    </main>
  );
}

function ChoiceGrid({
  options,
  value,
  onChange,
  cols = 2,
}: {
  options: string[];
  value: string;
  onChange: (v: string) => void;
  cols?: number;
}) {
  return (
    <div
      className="grid gap-2"
      style={{ gridTemplateColumns: `repeat(${cols}, minmax(0,1fr))` }}
    >
      {options.map((o) => {
        const active = value === o;
        return (
          <button
            key={o}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(o)}
            style={
              active
                ? { backgroundColor: "var(--emerald)", color: "var(--emerald-foreground)" }
                : undefined
            }
            className={`flex min-h-16 items-center justify-between gap-3 rounded-2xl border px-4 py-4 text-left text-sm font-medium transition ${
              active
                ? "border-emerald shadow-sm ring-2 ring-emerald/30"
                : "border-border bg-card hover:bg-muted"
            }`}
          >
            <span>{o}</span>
            {active ? (
              <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-background/95 text-sm font-bold text-emerald">
                ✓
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}
