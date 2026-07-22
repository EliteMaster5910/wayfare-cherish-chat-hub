import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, type UIMessage } from "ai";
import { useEffect, useMemo, useRef, useState } from "react";
import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";
import ReactMarkdown from "react-markdown";
import { ArrowUp, MapPin, Clock, BookmarkPlus, ImageIcon, Wand2 } from "lucide-react";
import { toast } from "sonner";
import { useServerFn } from "@tanstack/react-start";
import { saveItinerary } from "@/lib/wayfare.functions";
import logo from "@/assets/wayfare-logo.png";

const searchSchema = z.object({ prompt: z.string().optional() });

export const Route = createFileRoute("/_authenticated/app/coach")({
  validateSearch: searchSchema,
  component: Coach,
});

type Itinerary = {
  title: string;
  destination: string;
  mood?: string;
  pace?: string;
  budget?: string;
  summary?: string;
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
  photos?: { title: string; url: string; source_page?: string; credit?: string }[];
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
  const { messages, sendMessage, status } = useChat({
    messages: initial,
    transport,
  });

  const [input, setInput] = useState("");
  const taRef = useRef<HTMLTextAreaElement>(null);
  const endRef = useRef<HTMLDivElement>(null);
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

  // Scroll to bottom on new messages
  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, status]);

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
      const rows = newOnes
        .filter((m) => m.role === "user" || m.role === "assistant")
        .map((m) => ({
          id: m.id,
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

  function handleSubmit(e?: React.FormEvent) {
    e?.preventDefault();
    const text = input.trim();
    if (!text || status === "streaming" || status === "submitted") return;
    sendMessage({ text });
    setInput("");
    requestAnimationFrame(() => taRef.current?.focus());
  }

  const isLoading = status === "submitted" || status === "streaming";

  return (
    <div className="relative mx-auto flex min-h-screen max-w-2xl flex-col overflow-hidden px-4 pt-4">
      <div className="pointer-events-none absolute inset-x-[-30%] top-[-180px] -z-10 h-[380px] rounded-full bg-[radial-gradient(circle,oklch(0.88_0.14_78_/_0.42),transparent_65%)]" />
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

      <div className="flex-1 space-y-5 py-4">
        {messages.length === 0 && <EmptyState onPick={(p) => sendMessage({ text: p })} />}
        {messages.map((m) => (
          <MessageBubble key={m.id} message={m} savedIds={savedIds.current} />
        ))}
        {isLoading && (
          <div className="flex items-center gap-2 rounded-2xl border border-border bg-card/85 px-3 py-2 text-sm text-muted-foreground shadow-sm backdrop-blur">
            <span className="relative inline-block h-2 w-2">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-accent opacity-60" />
              <span className="relative inline-flex h-2 w-2 rounded-full bg-accent" />
            </span>
            Building your answer…
          </div>
        )}
        <div ref={endRef} />
      </div>

      <form
        onSubmit={handleSubmit}
        className="sticky bottom-20 mb-2 mt-2 rounded-3xl border border-border bg-card/95 p-2 shadow-xl backdrop-blur"
      >
        <textarea
          ref={taRef}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              handleSubmit();
            }
          }}
          rows={1}
          placeholder="Ask for a trip, live fact, currency, or image…"
          className="block max-h-40 min-h-[44px] w-full resize-none rounded-2xl bg-transparent px-3 py-2.5 text-sm outline-none"
        />
        <div className="flex items-center justify-between px-2 pb-1">
          <span className="text-[11px] text-muted-foreground">
            Try: generate an image of Santorini
          </span>
          <button
            type="submit"
            disabled={!input.trim() || isLoading}
            className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-accent text-accent-foreground shadow-sm transition disabled:opacity-40"
            aria-label="Send"
          >
            <ArrowUp className="h-4 w-4" />
          </button>
        </div>
      </form>
    </div>
  );
}

function EmptyState({ onPick }: { onPick: (p: string) => void }) {
  const seeds = [
    "Generate an image of Santorini at golden hour.",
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
      <p className="mt-1 text-sm text-muted-foreground">
        Ask for photos, generated scenes, live travel facts, currency, or a full itinerary.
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

  // Assistant — no background bubble
  return (
    <div className="space-y-3">
      {text && (
        <div className="prose prose-sm max-w-none text-foreground prose-headings:mb-2 prose-headings:mt-3 prose-headings:font-display prose-headings:text-foreground prose-p:my-1.5 prose-p:leading-relaxed prose-strong:text-foreground prose-a:text-foreground prose-ul:my-2 prose-li:my-0.5 prose-img:my-3 prose-img:aspect-[4/3] prose-img:w-full prose-img:rounded-2xl prose-img:object-cover prose-img:shadow-md">
          <ReactMarkdown
            components={{
              p: ({ children }) => <p className="leading-relaxed">{children}</p>,
              ul: ({ children }) => <ul className="space-y-1.5 pl-5">{children}</ul>,
              li: ({ children }) => <li className="pl-1 leading-relaxed">{children}</li>,
              img: ({ src, alt }) => (
                <img
                  src={typeof src === "string" ? src : ""}
                  alt={alt ?? ""}
                  loading="lazy"
                  className="my-3 aspect-[4/3] w-full rounded-2xl object-cover shadow-md"
                />
              ),
            }}
          >
            {text}
          </ReactMarkdown>
        </div>
      )}
      {message.parts.map((part, i) => {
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
          if (!output?.photos?.length) return null;
          return <PhotoGrid key={i} photos={output.photos.slice(0, 3)} />;
        }
        return null;
      })}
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
      <img
        src={output.image_url}
        alt={output.caption ?? "Generated travel image"}
        loading="lazy"
        className="aspect-[4/3] w-full bg-muted object-cover"
      />
      <figcaption className="flex items-start gap-2 px-4 py-3 text-sm text-muted-foreground">
        <Wand2 className="mt-0.5 h-4 w-4 shrink-0 text-accent" />
        <span>{output.caption ?? "Generated travel image"}</span>
      </figcaption>
    </figure>
  );
}

function PhotoGrid({ photos }: { photos: NonNullable<PhotoSearchOutput["photos"]> }) {
  return (
    <div className="grid gap-2 sm:grid-cols-3">
      {photos.map((photo) => (
        <a
          key={photo.url}
          href={photo.source_page ?? photo.url}
          target="_blank"
          rel="noreferrer"
          className="group overflow-hidden rounded-2xl border border-border bg-card shadow-sm"
        >
          <img
            src={photo.url}
            alt={photo.title}
            loading="lazy"
            className="aspect-[4/3] w-full object-cover transition group-hover:scale-105"
          />
          <p className="line-clamp-2 px-3 py-2 text-xs font-medium text-foreground">
            {photo.title}
          </p>
        </a>
      ))}
    </div>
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
