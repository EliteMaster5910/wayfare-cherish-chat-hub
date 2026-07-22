import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, type UIMessage } from "ai";
import { useEffect, useMemo, useRef, useState } from "react";
import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";
import ReactMarkdown from "react-markdown";
import { ArrowUp, MapPin, Clock, BookmarkPlus, Sparkles } from "lucide-react";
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
  return <CoachChat initial={initial} prefs={prefs} initialPrompt={prompt} clearSearch={() => navigate({ to: "/app/coach", search: {} })} />;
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
        m.parts.map((p) => (p.type === "text" ? p.text : "")).join("").trim();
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
    <div className="mx-auto flex min-h-screen max-w-2xl flex-col px-4 pt-4">
      <header className="flex items-center justify-between pb-2">
        <div className="flex items-center gap-2">
          <img src={logo} alt="" width={24} height={24} className="h-6 w-6" />
          <div>
            <p className="font-display text-base font-semibold leading-none">Wayfare coach</p>
            <p className="text-[11px] text-muted-foreground">Always-on travel companion</p>
          </div>
        </div>
      </header>

      <div className="flex-1 space-y-5 py-4">
        {messages.length === 0 && <EmptyState onPick={(p) => sendMessage({ text: p })} />}
        {messages.map((m) => (
          <MessageBubble key={m.id} message={m} savedIds={savedIds.current} />
        ))}
        {isLoading && (
          <div className="flex items-center gap-2 pl-1 text-sm text-muted-foreground">
            <span className="relative inline-block h-2 w-2">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-accent opacity-60" />
              <span className="relative inline-flex h-2 w-2 rounded-full bg-accent" />
            </span>
            Thinking…
          </div>
        )}
        <div ref={endRef} />
      </div>

      <form
        onSubmit={handleSubmit}
        className="sticky bottom-20 mb-2 mt-2 rounded-3xl border border-border bg-card p-2 shadow-lg"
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
          placeholder="Tell me about your trip… (dates, vibe, budget)"
          className="block max-h-40 min-h-[44px] w-full resize-none rounded-2xl bg-transparent px-3 py-2.5 text-sm outline-none"
        />
        <div className="flex items-center justify-between px-2 pb-1">
          <span className="text-[11px] text-muted-foreground">Shift+Enter for new line</span>
          <button
            type="submit"
            disabled={!input.trim() || isLoading}
            className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-primary text-primary-foreground transition disabled:opacity-40"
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
    "Plan a 4-day relaxing trip to Lisbon under $1,200.",
    "Where should I go in October if I want sun and great food?",
    "Help me build a 7-day Japan itinerary, first time visiting.",
  ];
  return (
    <div className="rounded-3xl border border-dashed border-border p-6 text-center">
      <Sparkles className="mx-auto h-6 w-6 text-accent" />
      <h2 className="mt-2 font-display text-xl">Let's plan something good.</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        Describe how you want to feel, where you're thinking, or just ask for ideas.
      </p>
      <div className="mt-4 flex flex-col gap-2">
        {seeds.map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => onPick(s)}
            className="rounded-xl border border-border bg-card px-3 py-2 text-left text-sm hover:bg-muted"
          >
            {s}
          </button>
        ))}
      </div>
    </div>
  );
}

function MessageBubble({
  message,
  savedIds,
}: {
  message: UIMessage;
  savedIds: Set<string>;
}) {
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
        <div className="prose prose-sm max-w-none text-foreground prose-headings:font-display prose-headings:text-foreground prose-strong:text-foreground prose-a:text-foreground prose-img:rounded-2xl prose-img:my-3 prose-img:w-full">
          <ReactMarkdown
            components={{
              img: ({ src, alt }) => (
                <img
                  src={typeof src === "string" ? src : ""}
                  alt={alt ?? ""}
                  loading="lazy"
                  className="my-3 w-full rounded-2xl object-cover shadow-md"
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
          const it = (part as { output?: Itinerary; input?: Itinerary }).output ?? (part as { input?: Itinerary }).input;
          if (!it) return null;
          return <ItineraryCard key={i} itinerary={it} messageId={message.id} savedIds={savedIds} />;
        }
        return null;
      })}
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
            <p className="text-[11px] font-medium uppercase tracking-wider text-accent-foreground/70">Proposed trip</p>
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
        {itinerary.summary && <p className="mt-2 text-sm text-foreground/80">{itinerary.summary}</p>}
      </div>
      <ol className="divide-y divide-border">
        {itinerary.days.map((d, i) => (
          <li key={i} className="p-4">
            <p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">Day {i + 1}</p>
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
