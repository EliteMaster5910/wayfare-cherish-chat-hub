import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, type UIMessage } from "ai";
import { useEffect, useMemo, useRef, useState } from "react";
import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";
import { MapPin, Clock, BookmarkPlus, ImageIcon, Wand2, Camera, Download, Expand, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { useServerFn } from "@tanstack/react-start";
import { saveItinerary } from "@/lib/wayfare.functions";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import logo from "@/assets/wayfare-logo.png";
import {
  Conversation,
  ConversationContent,
  ConversationScrollButton,
} from "@/components/ai-elements/conversation";
import { Message, MessageContent, MessageResponse } from "@/components/ai-elements/message";
import {
  PromptInput,
  PromptInputFooter,
  PromptInputSubmit,
  PromptInputTextarea,
} from "@/components/ai-elements/prompt-input";
import { Shimmer } from "@/components/ai-elements/shimmer";
import { RealPlacePhotoImage, type ResolvedPlacePhoto } from "@/components/real-place-photo";

const searchSchema = z.object({ prompt: z.string().optional() });

export const Route = createFileRoute("/_authenticated/app/coach")({
  validateSearch: searchSchema,
  head: () => ({ meta: [
    { title: "Travel coach and photo galleries | Wayfare AI" },
    { name: "description", content: "Get thoughtful travel advice, real destination photographs, and personalized day-by-day itineraries." },
    { property: "og:title", content: "Travel coach and photo galleries | Wayfare AI" },
    { property: "og:description", content: "Get thoughtful travel advice, real destination photographs, and personalized day-by-day itineraries." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary_large_image" },
  ] }),
  component: Coach,
});

type Itinerary = {
  title: string;
  destination: string;
  mood?: string;
  pace?: string;
  budget?: string;
  summary?: string;
  cost_breakdown?: {
    currency: string;
    basis: string;
    accommodation: string;
    food: string;
    local_transport: string;
    activities: string;
    flights: string;
    total_estimated: string;
    notes: string;
  };
  days: {
    title: string;
    activities: {
      title: string;
      description?: string;
      location?: string;
      start_time?: string;
      duration_minutes?: number;
      category?: string;
    }[];
  }[];
};

type GeneratedImageOutput = {
  image_url?: string;
  caption?: string;
  prompt?: string;
  error?: string;
};

type PhotoSearchOutput = {
  photos?: ResolvedPlacePhoto[];
  query?: string;
  instruction?: string;
};

function Coach() {
  const { prompt } = Route.useSearch();
  const navigate = useNavigate();
  const [initial, setInitial] = useState<UIMessage[] | null>(null);
  const [prefs, setPrefs] = useState<Record<string, unknown> | null>(null);

  // Load conversation history + preferences once
  useEffect(() => {
    (async () => {
      const { data: u } = await supabase.auth.getUser();
      if (!u.user) return;
      const [{ data: msgs }, { data: p }] = await Promise.all([
        supabase
          .from("chat_messages")
          .select("id, role, content, parts, created_at")
          .eq("user_id", u.user.id)
          .order("created_at", { ascending: true })
          .limit(200),
        supabase
          .from("preferences")
          .select("travel_style, pace, budget_range, interests, dietary, accessibility, notes")
          .eq("user_id", u.user.id)
          .maybeSingle(),
      ]);
      setPrefs(p ?? null);
      const messages: UIMessage[] = (msgs ?? []).map((m) => ({
        id: m.id,
        role: m.role as UIMessage["role"],
        parts: (m.parts as UIMessage["parts"]) ?? [{ type: "text", text: m.content }],
      }));
      setInitial(messages);
    })();
  }, []);

  if (!initial) {
    return (
      <div className="mx-auto flex h-[80vh] max-w-2xl items-center justify-center px-5">
        <p className="text-sm text-muted-foreground">Loading your coach…</p>
      </div>
    );
  }
  return (
    <CoachChat
      initial={initial}
      prefs={prefs}
      initialPrompt={prompt}
      clearSearch={() => navigate({ to: "/app/coach", search: {} })}
    />
  );
}

function CoachChat({
  initial,
  prefs,
  initialPrompt,
  clearSearch,
}: {
  initial: UIMessage[];
  prefs: Record<string, unknown> | null;
  initialPrompt?: string;
  clearSearch: () => void;
}) {
  const transport = useMemo(
    () =>
      new DefaultChatTransport({
        api: "/api/chat",
        body: { preferences: prefs },
      }),
    [prefs],
  );
  const { messages, sendMessage, status, error } = useChat({
    messages: initial,
    transport,
  });

  const [input, setInput] = useState("");
  const taRef = useRef<HTMLTextAreaElement>(null);
  const savedIds = useRef<Set<string>>(new Set());

  // Focus textarea on mount
  useEffect(() => {
    taRef.current?.focus();
  }, []);

  // Auto-send initial prompt
  const promptSent = useRef(false);
  useEffect(() => {
    if (!initialPrompt || promptSent.current) return;
    promptSent.current = true;
    sendMessage({ text: initialPrompt });
    clearSearch();
  }, [initialPrompt, sendMessage, clearSearch]);

  // Persist newly arrived messages
  useEffect(() => {
    if (status === "streaming" || status === "submitted") return;
    (async () => {
      const { data: u } = await supabase.auth.getUser();
      if (!u.user) return;
      const newOnes = messages.filter((m) => !savedIds.current.has(m.id));
      if (newOnes.length === 0) return;
      const text = (m: UIMessage) =>
        m.parts
          .map((p) => (p.type === "text" ? p.text : ""))
          .join("")
          .trim();
      const isUuid = (value: string) =>
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
      const rows = newOnes
        .filter((m) => m.role === "user" || m.role === "assistant")
        .map((m) => ({
          id: isUuid(m.id) ? m.id : crypto.randomUUID(),
          user_id: u.user!.id,
          role: m.role,
          content: text(m) || "(tool call)",
          parts: JSON.parse(JSON.stringify(m.parts)) as never,
        }));

      if (rows.length === 0) return;
      const { error } = await supabase.from("chat_messages").upsert(rows, { onConflict: "id" });
      if (!error) newOnes.forEach((m) => savedIds.current.add(m.id));
    })();
  }, [messages, status]);

  function handleSubmit(textValue = input) {
    const text = textValue.trim();
    if (!text || status === "streaming" || status === "submitted") return;
    sendMessage({ text });
    setInput("");
    requestAnimationFrame(() => taRef.current?.focus());
  }

  const isLoading = status === "submitted" || status === "streaming";

  return (
    <div className="relative mx-auto flex h-screen max-w-2xl flex-col overflow-hidden px-4 pt-4">
      <div className="pointer-events-none absolute inset-x-[-30%] top-[-180px] -z-10 h-[380px] rounded-full bg-[radial-gradient(circle,var(--color-sun),transparent_65%)] opacity-45" />
      <header className="flex items-center justify-between pb-2">
        <div className="flex items-center gap-2">
          <img src={logo} alt="" width={24} height={24} className="h-6 w-6" />
          <div>
            <p className="font-display text-base font-semibold leading-none">Wayfare coach</p>
            <p className="text-[11px] text-muted-foreground">
              Visual trips, live facts, smart plans
            </p>
          </div>
        </div>
      </header>

      <Conversation className="-mx-4 flex-1">
        <ConversationContent className="gap-5 px-4 pb-28 pt-4">
          {messages.length === 0 && <EmptyState onPick={(p) => sendMessage({ text: p })} />}
          {messages.map((m) => (
            <MessageBubble key={m.id} message={m} savedIds={savedIds.current} />
          ))}
          {error && (
            <div role="alert" className="rounded-2xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-foreground">
              <p className="font-semibold">Wayfare coach is temporarily unavailable</p>
              <p className="mt-1 text-muted-foreground">{error.message}</p>
            </div>
          )}
          {isLoading && (
            <div className="flex items-center gap-2 rounded-2xl border border-border bg-card/85 px-3 py-2 text-sm text-muted-foreground shadow-sm backdrop-blur">
              <span className="relative inline-block h-2 w-2">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-accent opacity-60" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-accent" />
              </span>
              <Shimmer>Finding fresh facts and visuals…</Shimmer>
            </div>
          )}
        </ConversationContent>
        <ConversationScrollButton className="bottom-28" />
      </Conversation>

      <PromptInput
        onSubmit={({ text }) => handleSubmit(text)}
        className="sticky bottom-20 mb-2 mt-2 [&_[data-slot=input-group]]:overflow-hidden [&_[data-slot=input-group]]:rounded-3xl [&_[data-slot=input-group]]:border-border [&_[data-slot=input-group]]:bg-card/95 [&_[data-slot=input-group]]:shadow-xl [&_[data-slot=input-group]]:backdrop-blur"
      >
        <PromptInputTextarea
          ref={taRef}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Ask for photos, live news, currency, or a dream itinerary…"
          className="min-h-[58px] px-4 py-4 text-[15px] leading-6"
        />
        <PromptInputFooter className="justify-between px-3 pb-2">
          <span className="text-[11px] text-muted-foreground">
            Try: show me photos of Kyoto in autumn
          </span>
          <PromptInputSubmit
            status={status}
            disabled={!input.trim() || isLoading}
            className="rounded-full bg-accent text-accent-foreground shadow-sm hover:bg-accent/90"
          />
        </PromptInputFooter>
      </PromptInput>
    </div>
  );
}

function EmptyState({ onPick }: { onPick: (p: string) => void }) {
  const seeds = [
    "Show me Santorini at golden hour with real photos.",
    "Show me 3 beautiful places in Switzerland with photos.",
    "Convert 500 USD to euros for a Paris budget.",
    "Plan a 5-day Spain trip with food, beaches, and nightlife.",
  ];
  return (
    <div className="overflow-hidden rounded-3xl border border-border bg-card/90 p-5 text-center shadow-lg backdrop-blur">
      <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-accent text-accent-foreground shadow-sm">
        <Wand2 className="h-6 w-6" />
      </div>
      <h2 className="mt-3 font-display text-xl">What should we see first?</h2>
      <p className="mt-1 text-sm leading-6 text-muted-foreground">
        Ask for photo-rich recommendations, generated scenes, live travel facts, currency, or a full
        itinerary.
      </p>
      <div className="mt-4 grid gap-2">
        {seeds.map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => onPick(s)}
            className="rounded-2xl border border-border bg-background/80 px-3 py-2.5 text-left text-sm font-medium shadow-sm transition hover:border-accent hover:bg-sand"
          >
            {s}
          </button>
        ))}
      </div>
    </div>
  );
}

function MessageBubble({ message, savedIds }: { message: UIMessage; savedIds: Set<string> }) {
  const text = message.parts
    .map((p) => (p.type === "text" ? p.text : ""))
    .join("")
    .trim();

  if (message.role === "user") {
    return (
      <div className="flex justify-end">
        <div className="max-w-[85%] rounded-3xl rounded-br-md bg-primary px-4 py-2.5 text-sm text-primary-foreground">
          {text}
        </div>
      </div>
    );
  }

  // Assistant — render parts in stream order so photo galleries appear before/alongside the answer.
  return (
    <Message from="assistant" className="max-w-full space-y-4">
      {message.parts.map((part, i) => {
        if (part.type === "text") {
          return (
            <MessageContent key={i} className="w-full text-[15px] leading-7">
              <MessageResponse className="max-w-none space-y-4 [&_a]:font-semibold [&_a]:text-foreground [&_blockquote]:border-l-4 [&_blockquote]:border-accent [&_blockquote]:pl-4 [&_h1]:font-display [&_h1]:text-2xl [&_h2]:mt-6 [&_h2]:font-display [&_h2]:text-xl [&_h3]:mt-5 [&_h3]:font-display [&_h3]:text-lg [&_img]:my-4 [&_img]:aspect-[4/3] [&_img]:w-full [&_img]:rounded-3xl [&_img]:object-cover [&_img]:shadow-lg [&_li]:my-1.5 [&_ol]:my-3 [&_ol]:space-y-2 [&_ol]:pl-5 [&_p]:my-3 [&_p]:leading-7 [&_strong]:font-semibold [&_ul]:my-3 [&_ul]:space-y-2 [&_ul]:pl-5">
                {part.text}
              </MessageResponse>
            </MessageContent>
          );
        }
        if (part.type === "tool-propose_itinerary") {
          const it =
            (part as { output?: Itinerary; input?: Itinerary }).output ??
            (part as { input?: Itinerary }).input;
          if (!it) return null;
          return (
            <ItineraryCard key={i} itinerary={it} messageId={message.id} savedIds={savedIds} />
          );
        }
        if (part.type === "tool-generate_travel_image") {
          const output = (part as { output?: GeneratedImageOutput }).output;
          return <GeneratedImageCard key={i} output={output} />;
        }
        if (part.type === "tool-image_search") {
          const output = (part as { output?: PhotoSearchOutput }).output;
          if (output && !output.photos?.length) {
            return <PhotoUnavailable key={i} query={output.query} />;
          }
          if (!output?.photos?.length) return null;
          return <PhotoGrid key={i} photos={output.photos.slice(0, 6)} />;
        }
        if (part.type === "tool-get_place_image") {
          const output = (part as { output?: PhotoSearchOutput }).output;
          if (output && !output.photos?.length) {
            return <PhotoUnavailable key={i} query={output.query} />;
          }
          if (!output?.photos?.length) return null;
          return <PhotoGrid key={i} photos={output.photos.slice(0, 6)} />;
        }
        return null;
      })}
    </Message>
  );
}

function PhotoUnavailable({ query }: { query?: string }) {
  return (
    <div className="flex items-start gap-3 rounded-2xl border border-border bg-card/90 p-4 text-sm shadow-sm">
      <ImageIcon className="mt-0.5 h-5 w-5 shrink-0 text-muted-foreground" />
      <div>
        <p className="font-semibold text-foreground">No verified real photo found</p>
        <p className="mt-1 text-muted-foreground">
          I won’t replace {query ? `“${query}”` : "this place"} with an inaccurate AI-made image.
        </p>
      </div>
    </div>
  );
}

function GeneratedImageCard({ output }: { output?: GeneratedImageOutput }) {
  if (!output?.image_url) {
    return (
      <div className="flex items-center gap-2 rounded-2xl border border-border bg-card/90 p-3 text-sm text-muted-foreground shadow-sm">
        <ImageIcon className="h-4 w-4 text-accent" />
        Creating your travel image…
      </div>
    );
  }

  return (
    <figure className="overflow-hidden rounded-3xl border border-border bg-card shadow-lg">
      <div className="flex items-center gap-2 border-b border-border bg-sand px-4 py-3 text-sm font-semibold text-foreground">
        <Wand2 className="h-4 w-4 text-accent-foreground" />
        Generated travel scene
      </div>
      <OpenableTravelImage
        src={output.image_url}
        alt={output.caption ?? "Generated travel image"}
      />
      <figcaption className="flex items-start gap-2 px-4 py-3 text-sm text-muted-foreground">
        <Wand2 className="mt-0.5 h-4 w-4 shrink-0 text-accent" />
        <span>{output.caption ?? "Generated travel image"}</span>
      </figcaption>
    </figure>
  );
}

function PhotoGrid({ photos }: { photos: NonNullable<PhotoSearchOutput["photos"]> }) {
  const gallery = photos.slice(0, 6);
  if (!gallery.length) return null;

  return (
    <div className="overflow-hidden rounded-3xl border border-border bg-card shadow-lg">
      <div className="flex items-center justify-between border-b border-border bg-sand px-4 py-3">
        <span className="inline-flex items-center gap-2 text-sm font-semibold text-foreground">
          <Camera className="h-4 w-4 text-accent-foreground" />
          Real photo gallery
        </span>
        <span className="text-[11px] text-muted-foreground">{gallery.length} photographs</span>
      </div>
      <div className="grid auto-rows-[9.5rem] grid-cols-2 gap-1.5 p-1.5 sm:auto-rows-[12rem] sm:grid-cols-3">
        {gallery.map((photo, index) => (
          <figure
            key={`${photo.url}-${index}`}
            className={`relative min-w-0 overflow-hidden rounded-xl bg-muted ${
              index === 0 && gallery.length > 2 ? "col-span-2 row-span-2" : ""
            }`}
          >
            <OpenableRealPlacePhoto photo={photo} />
            <figcaption className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-foreground/90 via-foreground/60 to-transparent p-3 pt-10">
              <p className="line-clamp-2 text-xs font-semibold text-background sm:text-sm">{photo.title}</p>
              {photo.matchLevel !== "exact" && <p className="mt-0.5 line-clamp-1 text-[10px] text-background/80">{photo.matchLevel === "broad" ? "Broader destination photo" : "Scenic fallback · not an exact match"}</p>}
            </figcaption>
          </figure>
        ))}
      </div>
    </div>
  );
}

function OpenableRealPlacePhoto({ photo }: { photo: ResolvedPlacePhoto }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <div className="absolute inset-0">
        <RealPlacePhotoImage photo={photo} alt={photo.title} />
      </div>
      <Button
        type="button"
        size="icon"
        variant="secondary"
        aria-label={`Open ${photo.title}`}
        title="Open photo"
        onClick={() => setOpen(true)}
        className="absolute right-2 top-2 z-20 rounded-full bg-card/90 shadow-lg backdrop-blur"
      >
        <Expand />
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="h-[92dvh] w-[94vw] max-w-5xl overflow-hidden border-0 bg-foreground p-0">
          <DialogTitle className="sr-only">{photo.title}</DialogTitle>
          <DialogDescription className="sr-only">Real travel photograph, credited to {photo.credit}</DialogDescription>
          <RealPlacePhotoImage photo={photo} alt={photo.title} />
        </DialogContent>
      </Dialog>
    </>
  );
}

function OpenableTravelImage({
  src,
  alt,
  overlay = false,
  compact = false,
}: {
  src: string;
  alt: string;
  overlay?: boolean;
  compact?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const imageSrc = attempt ? `${src}${src.includes("?") ? "&" : "?"}retry=${attempt}` : src;

  function retry() {
    setFailed(false);
    setLoading(true);
    setAttempt((value) => value + 1);
  }

  return (
    <>
      <div className={`relative w-full overflow-hidden bg-muted ${compact ? "h-full" : "aspect-[4/3]"}`}>
        {loading && !failed && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-muted text-sm text-muted-foreground">
            <span className="h-8 w-8 animate-spin rounded-full border-2 border-border border-t-accent" />
            Loading the HD photograph…
          </div>
        )}
        {failed ? (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-muted px-6 text-center">
            <ImageIcon className="h-7 w-7 text-muted-foreground" />
            <p className="text-sm font-medium">The image didn’t load.</p>
            <Button type="button" size="sm" variant="outline" onClick={retry}>
              <RefreshCw /> Retry
            </Button>
          </div>
        ) : (
          <img
            key={imageSrc}
            src={imageSrc}
            alt={alt}
            loading={compact ? "lazy" : "eager"}
            onLoad={() => setLoading(false)}
            onError={() => {
              setLoading(false);
              setFailed(true);
            }}
            className="h-full w-full object-cover"
          />
        )}
        {!loading && !failed && (
          <Button
            type="button"
            size="icon"
            variant="secondary"
            aria-label={`Open ${alt}`}
            title="Open image"
            onClick={() => setOpen(true)}
            className="absolute right-2 top-2 rounded-full bg-card/90 shadow-lg backdrop-blur"
          >
            <Expand />
          </Button>
        )}
        {overlay && <div className="pointer-events-none absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-foreground/80 to-transparent" />}
      </div>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="h-[92dvh] w-[94vw] max-w-5xl overflow-hidden border-0 bg-foreground p-0">
          <DialogTitle className="sr-only">{alt}</DialogTitle>
          <DialogDescription className="sr-only">Full-size travel image</DialogDescription>
          <img src={imageSrc} alt={alt} className="h-full w-full object-contain" />
          <Button
            asChild
            size="icon"
            variant="secondary"
            className="absolute bottom-4 right-4 rounded-full bg-card/90 shadow-lg"
            title="Download image"
          >
            <a href={imageSrc} download aria-label={`Download ${alt}`}>
              <Download />
            </a>
          </Button>
        </DialogContent>
      </Dialog>
    </>
  );
}

function ItineraryCard({
  itinerary,
  messageId,
  savedIds,
}: {
  itinerary: Itinerary;
  messageId: string;
  savedIds: Set<string>;
}) {
  const save = useServerFn(saveItinerary);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(savedIds.has(`saved:${messageId}`));

  async function handleSave() {
    setSaving(true);
    try {
      const res = await save({ data: itinerary });
      savedIds.add(`saved:${messageId}`);
      setSaved(true);
      toast.success("Trip saved to your library.", {
        action: { label: "Open", onClick: () => (window.location.href = `/app/trips/${res.id}`) },
      });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't save trip");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="overflow-hidden rounded-2xl border border-border bg-card">
      <div className="border-b border-border bg-gradient-to-br from-[oklch(0.96_0.025_85)] to-card px-4 py-3">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-[11px] font-medium uppercase tracking-wider text-accent-foreground/70">
              Proposed trip
            </p>
            <h3 className="font-display text-lg font-semibold leading-tight">{itinerary.title}</h3>
            <p className="mt-1 inline-flex items-center gap-1 text-xs text-muted-foreground">
              <MapPin className="h-3 w-3" /> {itinerary.destination}
              {itinerary.pace ? ` · ${itinerary.pace}` : ""}
              {itinerary.budget ? ` · ${itinerary.budget}` : ""}
            </p>
          </div>
          <button
            type="button"
            disabled={saving || saved}
            onClick={handleSave}
            className="inline-flex shrink-0 items-center gap-1 rounded-full bg-foreground px-3 py-1.5 text-xs font-medium text-background disabled:opacity-60"
          >
            <BookmarkPlus className="h-3.5 w-3.5" />
            {saved ? "Saved" : saving ? "Saving…" : "Save trip"}
          </button>
        </div>
        {itinerary.summary && (
          <p className="mt-2 text-sm text-foreground/80">{itinerary.summary}</p>
        )}
      </div>
      {itinerary.cost_breakdown && (
        <section className="border-b border-border bg-muted/40 px-4 py-4" aria-label="Estimated trip budget">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
            <h4 className="font-display text-base font-semibold">Estimated trip budget</h4>
            <span className="text-xs text-muted-foreground">{itinerary.cost_breakdown.currency} · {itinerary.cost_breakdown.basis}</span>
          </div>
          <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
            <div><dt className="text-xs text-muted-foreground">Stay</dt><dd className="font-medium">{itinerary.cost_breakdown.accommodation}</dd></div>
            <div><dt className="text-xs text-muted-foreground">Food</dt><dd className="font-medium">{itinerary.cost_breakdown.food}</dd></div>
            <div><dt className="text-xs text-muted-foreground">Local transport</dt><dd className="font-medium">{itinerary.cost_breakdown.local_transport}</dd></div>
            <div><dt className="text-xs text-muted-foreground">Activities</dt><dd className="font-medium">{itinerary.cost_breakdown.activities}</dd></div>
            <div className="col-span-2"><dt className="text-xs text-muted-foreground">Flights</dt><dd className="font-medium">{itinerary.cost_breakdown.flights}</dd></div>
          </dl>
          <div className="mt-3 flex flex-wrap items-baseline justify-between gap-2 border-t border-border pt-3">
            <span className="text-sm font-semibold">Estimated total</span>
            <span className="font-display text-lg font-bold">{itinerary.cost_breakdown.total_estimated}</span>
          </div>
          <p className="mt-2 text-xs leading-5 text-muted-foreground">{itinerary.cost_breakdown.notes}</p>
        </section>
      )}
      <ol className="divide-y divide-border">
        {itinerary.days.map((d, i) => (
          <li key={i} className="p-4">
            <p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
              Day {i + 1}
            </p>
            <p className="font-display text-base font-semibold">{d.title}</p>
            <ul className="mt-2 space-y-2">
              {d.activities.map((a, j) => (
                <li key={j} className="flex gap-3 text-sm">
                  <span className="mt-0.5 inline-flex h-6 w-12 shrink-0 items-center justify-center rounded-md bg-muted text-[11px] text-muted-foreground">
                    {a.start_time ?? "—"}
                  </span>
                  <span>
                    <span className="font-medium">{a.title}</span>
                    {a.location && (
                      <span className="ml-1 text-xs text-muted-foreground">· {a.location}</span>
                    )}
                    {a.duration_minutes && (
                      <span className="ml-1 inline-flex items-center gap-0.5 text-xs text-muted-foreground">
                        · <Clock className="h-3 w-3" /> {a.duration_minutes}m
                      </span>
                    )}
                    {a.description && (
                      <p className="text-xs text-muted-foreground">{a.description}</p>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ol>
    </div>
  );
}
