import { createFileRoute, useNavigate, Link, redirect } from "@tanstack/react-router";
import { useState } from "react";
import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";
import logo from "@/assets/wayfare-logo.png";
import { toast } from "sonner";

const searchSchema = z.object({
  mode: z.enum(["signin", "signup"]).optional(),
});

export const Route = createFileRoute("/auth")({
  validateSearch: searchSchema,
  beforeLoad: async () => {
    // Signed-in users never need the auth page (e.g. returning from OAuth).
    if (typeof window === "undefined") return;
    const { data } = await supabase.auth.getSession();
    if (data.session) throw redirect({ to: "/app" });
  },
  head: () => ({ meta: [
    { title: "Sign in or create an account | Wayfare AI" },
    { name: "description", content: "Sign in to plan personalized trips and save your Wayfare itineraries." },
    { property: "og:title", content: "Sign in or create an account | Wayfare AI" },
    { property: "og:description", content: "Sign in to plan personalized trips and save your Wayfare itineraries." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary_large_image" },
  ] }),
  component: AuthPage,
});

function AuthPage() {
  const { mode } = Route.useSearch();
  const navigate = useNavigate();
  const [tab, setTab] = useState<"signin" | "signup">(mode ?? "signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleEmail(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    try {
      if (tab === "signup") {
        const { error } = await supabase.auth.signUp({
          email,
          password,
          options: {
            emailRedirectTo: window.location.origin,
            data: { display_name: name || email.split("@")[0] },
          },
        });
        if (error) throw error;
        toast.success("Welcome aboard — let's set you up.");
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
      }
      navigate({ to: "/app" });
    } catch (err) {
      const raw = err instanceof Error ? err.message : "Something went wrong";
      let msg = raw;
      if (/pwned|weak.?password/i.test(raw)) {
        msg = "That password has appeared in known data breaches. Try a longer, unique one (mix letters, numbers, symbols).";
      } else if (/invalid login credentials/i.test(raw)) {
        msg = "Email or password is incorrect. If you haven't signed up yet, create an account first.";
      } else if (/user already registered/i.test(raw)) {
        msg = "An account with that email already exists — try signing in instead.";
      }
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  }

  async function handleGoogle() {
    setLoading(true);
    try {
      // skipBrowserRedirect keeps control here: if Supabase rejects the sign-in
      // (e.g. the Google provider has no OAuth secret configured), we show a
      // toast on this page instead of navigating to a raw Supabase error page.
      const { data, error } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo: window.location.origin,
          skipBrowserRedirect: true,
        },
      });
      if (error) {
        toast.error(
          /missing oauth secret|unsupported provider/i.test(error.message)
            ? "Google sign-in is not configured yet. Enable the Google provider in your Supabase Auth settings (add its Client ID and Secret), then try again."
            : error.message,
        );
        setLoading(false);
        return;
      }
      if (data.url) window.location.href = data.url;
      // On success Supabase has taken over navigation to Google.
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not sign in with Google");
      setLoading(false);
    }
  }

  return (
    <div className="grid min-h-screen lg:grid-cols-2">
      <div className="hidden bg-[oklch(0.71_0.15_232)] lg:block">
        <div className="flex h-full flex-col justify-between p-12 text-white">
          <Link to="/" className="flex items-center gap-2">
            <img src={logo} alt="" width={32} height={32} className="h-8 w-8 brightness-0 invert" />
            <span className="font-display text-xl font-semibold">Wayfare</span>
          </Link>
          <blockquote>
            <p className="font-display text-3xl leading-tight">
              "Felt like texting a friend who happens to know every corner of every city."
            </p>
            <p className="mt-4 text-sm opacity-80">— Wayfare beta tester</p>
          </blockquote>
          <div className="text-xs opacity-70">Your travel coach, always available.</div>
        </div>
      </div>

      <div className="flex items-center justify-center p-6">
        <div className="w-full max-w-sm">
          <Link to="/" className="mb-6 flex items-center gap-2 lg:hidden">
            <img src={logo} alt="" width={28} height={28} className="h-7 w-7" />
            <span className="font-display text-lg font-semibold">Wayfare</span>
          </Link>
          <h1 className="font-display text-3xl">
            {tab === "signin" ? "Welcome back." : "Let's plan something."}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {tab === "signin"
              ? "Pick up your trip planning where you left off."
              : "Create an account to save trips and personalize your coach."}
          </p>

          <button
            type="button"
            onClick={handleGoogle}
            disabled={loading}
            className="mt-6 flex w-full items-center justify-center gap-2 rounded-full border border-border bg-card px-4 py-2.5 text-sm font-medium hover:bg-muted disabled:opacity-60"
          >
            <GoogleIcon /> Continue with Google
          </button>

          <div className="my-5 flex items-center gap-3 text-xs text-muted-foreground">
            <div className="h-px flex-1 bg-border" /> or <div className="h-px flex-1 bg-border" />
          </div>

          <form onSubmit={handleEmail} className="space-y-3">
            {tab === "signup" && (
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Display name"
                className="w-full rounded-xl border border-border bg-card px-4 py-2.5 text-sm outline-none focus:ring-2 focus:ring-ring"
              />
            )}
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className="w-full rounded-xl border border-border bg-card px-4 py-2.5 text-sm outline-none focus:ring-2 focus:ring-ring"
            />
            <input
              type="password"
              required
              minLength={tab === "signup" ? 10 : 6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={tab === "signup" ? "Password (min 10 chars, avoid common words)" : "Password"}
              className="w-full rounded-xl border border-border bg-card px-4 py-2.5 text-sm outline-none focus:ring-2 focus:ring-ring"
            />
            {tab === "signup" && (
              <p className="text-xs text-muted-foreground">
                Use at least 10 characters. We block passwords found in known data breaches.
              </p>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full rounded-full bg-primary px-4 py-2.5 text-sm font-medium text-primary-foreground disabled:opacity-60"
            >
              {loading ? "..." : tab === "signin" ? "Sign in" : "Create account"}
            </button>
          </form>

          <p className="mt-6 text-center text-sm text-muted-foreground">
            {tab === "signin" ? "New here?" : "Already have an account?"}{" "}
            <button
              type="button"
              onClick={() => setTab(tab === "signin" ? "signup" : "signin")}
              className="font-medium text-foreground underline-offset-2 hover:underline"
            >
              {tab === "signin" ? "Create an account" : "Sign in"}
            </button>
          </p>
        </div>
      </div>
    </div>
  );
}

function GoogleIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden>
      <path fill="#4285F4" d="M17.64 9.2c0-.64-.06-1.25-.17-1.84H9v3.48h4.84a4.14 4.14 0 0 1-1.8 2.71v2.26h2.92c1.71-1.57 2.68-3.88 2.68-6.61z" />
      <path fill="#34A853" d="M9 18c2.43 0 4.47-.8 5.96-2.18l-2.92-2.26c-.8.54-1.83.86-3.04.86-2.34 0-4.32-1.58-5.03-3.7H.96v2.32A9 9 0 0 0 9 18z" />
      <path fill="#FBBC05" d="M3.97 10.72A5.41 5.41 0 0 1 3.68 9c0-.6.1-1.18.29-1.72V4.96H.96A9 9 0 0 0 0 9c0 1.45.35 2.83.96 4.04l3.01-2.32z" />
      <path fill="#EA4335" d="M9 3.58c1.32 0 2.5.45 3.44 1.35l2.58-2.58C13.46.89 11.42 0 9 0A9 9 0 0 0 .96 4.96l3.01 2.32C4.68 5.16 6.66 3.58 9 3.58z" />
    </svg>
  );
}
