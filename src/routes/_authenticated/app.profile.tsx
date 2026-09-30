import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { LogOut } from "lucide-react";

const INTEREST_POOL = [
  "Food & drink", "History", "Nature & hikes", "Beaches", "Nightlife",
  "Museums", "Architecture", "Local markets", "Wellness", "Photography",
];

export const Route = createFileRoute("/_authenticated/app/profile")({
  head: () => ({ meta: [
    { title: "Travel preferences | Wayfare AI" },
    { name: "description", content: "Manage the travel preferences Wayfare uses to personalize recommendations." },
    { property: "og:title", content: "Travel preferences | Wayfare AI" },
    { property: "og:description", content: "Manage the travel preferences Wayfare uses to personalize recommendations." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary_large_image" },
  ] }),
  component: Profile,
});

function Profile() {
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [homeCity, setHomeCity] = useState("");
  const [style, setStyle] = useState("");
  const [pace, setPace] = useState("");
  const [budget, setBudget] = useState("");
  const [interests, setInterests] = useState<string[]>([]);
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    (async () => {
      const { data: u } = await supabase.auth.getUser();
      if (!u.user) return;
      setEmail(u.user.email ?? "");
      const [{ data: p }, { data: pref }] = await Promise.all([
        supabase.from("profiles").select("*").eq("id", u.user.id).maybeSingle(),
        supabase.from("preferences").select("*").eq("user_id", u.user.id).maybeSingle(),
      ]);
      setDisplayName(p?.display_name ?? "");
      setHomeCity(p?.home_city ?? "");
      setStyle(pref?.travel_style ?? "");
      setPace(pref?.pace ?? "");
      setBudget(pref?.budget_range ?? "");
      setInterests(pref?.interests ?? []);
      setNotes(pref?.notes ?? "");
    })();
  }, []);

  async function save() {
    setSaving(true);
    try {
      const { data: u } = await supabase.auth.getUser();
      if (!u.user) return;
      await supabase.from("profiles").update({ display_name: displayName, home_city: homeCity }).eq("id", u.user.id);
      await supabase.from("preferences").upsert({
        user_id: u.user.id,
        travel_style: style,
        pace,
        budget_range: budget,
        interests,
        notes,
      });
      toast.success("Preferences saved.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't save");
    } finally {
      setSaving(false);
    }
  }

  async function signOut() {
    await supabase.auth.signOut();
    navigate({ to: "/" });
  }

  return (
    <div className="mx-auto max-w-2xl px-5 pt-10">
      <h1 className="font-display text-4xl">You</h1>
      <p className="mt-1 text-sm text-muted-foreground">{email}</p>

      <section className="mt-8 space-y-3">
        <h2 className="font-display text-lg font-semibold">Profile</h2>
        <Field label="Display name">
          <input value={displayName} onChange={(e) => setDisplayName(e.target.value)} className={inputCls} />
        </Field>
        <Field label="Home city">
          <input value={homeCity} onChange={(e) => setHomeCity(e.target.value)} className={inputCls} />
        </Field>
      </section>

      <section className="mt-8 space-y-3">
        <h2 className="font-display text-lg font-semibold">Travel preferences</h2>
        <Field label="Travel style">
          <input value={style} onChange={(e) => setStyle(e.target.value)} className={inputCls} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Pace">
            <select value={pace} onChange={(e) => setPace(e.target.value)} className={inputCls}>
              <option value="">—</option>
              {["Relaxed", "Balanced", "Packed"].map((p) => (
                <option key={p}>{p}</option>
              ))}
            </select>
          </Field>
          <Field label="Budget">
            <select value={budget} onChange={(e) => setBudget(e.target.value)} className={inputCls}>
              <option value="">—</option>
              {["Shoestring", "Comfortable", "Premium", "Luxury"].map((b) => (
                <option key={b}>{b}</option>
              ))}
            </select>
          </Field>
        </div>
        <Field label="Interests">
          <div className="flex flex-wrap gap-2">
            {INTEREST_POOL.map((i) => {
              const active = interests.includes(i);
              return (
                <button
                  type="button"
                  key={i}
                  onClick={() =>
                    setInterests((cur) => (cur.includes(i) ? cur.filter((x) => x !== i) : [...cur, i]))
                  }
                  className={`rounded-full border px-3 py-1.5 text-xs transition ${
                    active ? "border-foreground bg-foreground text-background" : "border-border bg-card"
                  }`}
                >
                  {i}
                </button>
              );
            })}
          </div>
        </Field>
        <Field label="Anything else? (dietary, accessibility, deal-breakers)">
          <textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            rows={3}
            className={`${inputCls} resize-none`}
          />
        </Field>

        <button
          type="button"
          onClick={save}
          disabled={saving}
          className="mt-2 rounded-full bg-primary px-5 py-2.5 text-sm font-medium text-primary-foreground disabled:opacity-60"
        >
          {saving ? "Saving…" : "Save changes"}
        </button>
      </section>

      <section className="mt-10 border-t border-border pt-6">
        <button
          type="button"
          onClick={signOut}
          className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground"
        >
          <LogOut className="h-4 w-4" /> Sign out
        </button>
      </section>
    </div>
  );
}

const inputCls =
  "w-full rounded-xl border border-border bg-card px-4 py-2.5 text-sm outline-none focus:ring-2 focus:ring-ring";

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-medium text-muted-foreground">{label}</span>
      {children}
    </label>
  );
}
