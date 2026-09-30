import { createFileRoute, Outlet, Link, useLocation } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Compass, MessageCircle, Map, MapPinned, User } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useNavigate } from "@tanstack/react-router";
import logo from "@/assets/wayfare-logo.png";

export const Route = createFileRoute("/_authenticated/app")({
  head: () => ({ meta: [
    { title: "Your travel workspace | Wayfare AI" },
    { name: "description", content: "Explore destinations, plan trips, and talk with your Wayfare travel coach." },
    { property: "og:title", content: "Your travel workspace | Wayfare AI" },
    { property: "og:description", content: "Explore destinations, plan trips, and talk with your Wayfare travel coach." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary_large_image" },
  ] }),
  component: AppShell,
});

function AppShell() {
  const navigate = useNavigate();
  const location = useLocation();
  const [checked, setChecked] = useState(false);

  // Redirect to onboarding if not completed yet
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const { data: user } = await supabase.auth.getUser();
      if (!user.user) return;
      const { data: profile } = await supabase
        .from("profiles")
        .select("onboarding_completed")
        .eq("id", user.user.id)
        .maybeSingle();
      if (cancelled) return;
      if (!profile?.onboarding_completed && !location.pathname.startsWith("/onboarding")) {
        navigate({ to: "/onboarding" });
      } else {
        setChecked(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [location.pathname, navigate]);

  if (!checked) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background">
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <img src={logo} alt="" width={24} height={24} className="h-6 w-6 animate-pulse" />
          Loading your trips…
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background pb-24">
      <Outlet />
      <BottomNav />
    </div>
  );
}

function BottomNav() {
  const items = [
    { to: "/app" as const, label: "Explore", icon: Compass, exact: true },
    { to: "/app/coach" as const, label: "Coach", icon: MessageCircle },
    { to: "/app/map" as const, label: "Map", icon: MapPinned },
    { to: "/app/trips" as const, label: "Trips", icon: Map },
    { to: "/app/profile" as const, label: "You", icon: User },
  ];
  return (
    <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-background/85 shadow-[0_-8px_24px_-12px_rgba(0,0,0,0.15)] backdrop-blur-xl supports-[backdrop-filter]:bg-background/70">
      <div className="mx-auto flex max-w-2xl items-stretch justify-around px-2 py-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
        {items.map((item) => (
          <Link
            key={item.to}
            to={item.to}
            activeOptions={{ exact: item.exact }}
            className="group flex flex-1 flex-col items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-medium text-muted-foreground [&.active]:text-foreground"
          >
            <item.icon className="h-5 w-5 transition group-[.active]:text-accent" />
            {item.label}
          </Link>
        ))}
      </div>
    </nav>
  );
}
