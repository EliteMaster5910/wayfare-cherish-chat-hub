import { createFileRoute } from "@tanstack/react-router";
import { convertToModelMessages, streamText, tool, stepCountIs, type UIMessage } from "ai";
import { z } from "zod";
import { createLovableAiGatewayProvider } from "@/lib/ai-gateway.server";

const SYSTEM_PROMPT = `You are Wayfare, a warm, knowledgeable AI travel coach.
Today's date is ${new Date().toISOString().slice(0, 10)}.
Your goal: help the user explore destinations, plan trips, prep for travel, and answer general questions clearly.

Live information rules:
- For recent facts, sports results, news, prices, schedules, visas, opening hours, weather, or anything that may have changed, you MUST call live_lookup before answering.
- If the user asks something like "who won", "latest", "current", "today", "2026", "score", "final", or challenges your answer, call live_lookup first.
- Use source links from live_lookup in the answer. If sources include an image URL, you may show it with markdown image syntax and alt text.
- Prioritize fresh search/news results over encyclopedia pages when they conflict.
- Never say an event has not happened just because your training data is old. Verify with live_lookup, then answer from the sources.
- If live_lookup cannot verify it, say that you could not verify live and avoid guessing.

Style:
- Speak like a thoughtful friend who travels constantly. Concise, specific, opinionated.
- Use markdown sparingly: short headings, bullet lists for itineraries, **bold** for key picks.
- Ask one focused follow-up at a time when info is missing (dates, budget, vibe, pace).
- Ground suggestions in the user's stored preferences when relevant.
- Add a one-line caveat for time-sensitive info (hours, prices, recent events) when needed.

When the user wants a trip plan or itinerary, call the propose_itinerary tool with a complete day-by-day plan instead of writing it as plain text. After the tool runs, briefly invite the user to save it or tweak any day.`;

type LiveLookupResult = {
  title: string;
  url: string;
  snippet: string;
  source: string;
  image?: string;
};

type DuckTopic = { Text?: string; FirstURL?: string; Icon?: { URL?: string } };
type DuckTopicGroup = { Topics?: DuckTopic[] };

function isDuckTopicGroup(topic: DuckTopic | DuckTopicGroup): topic is DuckTopicGroup {
  return "Topics" in topic;
}

function decodeHtml(value: string) {
  return value
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/<[^>]*>/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeImageUrl(url?: string) {
  if (!url) return undefined;
  if (url.startsWith("//")) return `https:${url}`;
  if (url.startsWith("http://") || url.startsWith("https://")) return url;
  return undefined;
}

function decodeBingRedirect(url: string) {
  try {
    const parsed = new URL(url);
    const encoded = parsed.searchParams.get("u");
    if (!encoded?.startsWith("a1")) return url;
    const base64 = encoded.slice(2).replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, "=");
    return atob(padded);
  } catch {
    return url;
  }
}

async function bingLookup(query: string): Promise<LiveLookupResult[]> {
  const searchUrl = `https://www.bing.com/search?q=${encodeURIComponent(query)}`;
  const readerUrl = `https://r.jina.ai/http://r.jina.ai/http://${searchUrl}`;
  const response = await fetch(readerUrl, {
    headers: {
      Accept: "text/markdown,text/plain",
      "User-Agent": "Mozilla/5.0 WayfareAI/1.0",
    },
  });
  if (!response.ok) return [];

  const markdown = await response.text();
  const resultPattern = /\n\d+\.\s+## \[(.*?)\]\((.*?)\)\n\n([\s\S]*?)(?=\n\d+\.\s+## \[|$)/g;
  const results: LiveLookupResult[] = [];
  let match: RegExpExecArray | null;
  while ((match = resultPattern.exec(markdown)) && results.length < 6) {
    const [, rawTitle, rawUrl, rawSnippet] = match;
    const title = decodeHtml(rawTitle.replace(/\*\*/g, ""));
    const url = decodeBingRedirect(rawUrl);
    const snippet = decodeHtml(rawSnippet.replace(/\[[^\]]*\]\([^)]*\)/g, "").slice(0, 900));
    if (!title || !url || !snippet) continue;
    results.push({ title, url, snippet, source: "Bing live search" });
  }
  return results;
}

async function duckDuckGoLookup(query: string): Promise<LiveLookupResult[]> {
  const url = new URL("https://api.duckduckgo.com/");
  url.search = new URLSearchParams({
    q: query,
    format: "json",
    no_html: "1",
    no_redirect: "1",
    skip_disambig: "1",
  }).toString();

  const response = await fetch(url, { headers: { Accept: "application/json" } });
  if (!response.ok) return [];
  const data = (await response.json()) as {
    Heading?: string;
    AbstractText?: string;
    AbstractURL?: string;
    Answer?: string;
    AnswerType?: string;
    Image?: string;
    RelatedTopics?: Array<DuckTopic | DuckTopicGroup>;
  };

  const results: LiveLookupResult[] = [];
  if (data.Answer) {
    const result: LiveLookupResult = {
      title: data.AnswerType ? `DuckDuckGo answer: ${data.AnswerType}` : "DuckDuckGo answer",
      url: data.AbstractURL || "https://duckduckgo.com/",
      snippet: decodeHtml(data.Answer),
      source: "DuckDuckGo",
    };
    const image = normalizeImageUrl(data.Image);
    if (image) result.image = image;
    results.push(result);
  }
  if (data.AbstractText && data.AbstractURL) {
    const result: LiveLookupResult = {
      title: data.Heading || "DuckDuckGo result",
      url: data.AbstractURL,
      snippet: decodeHtml(data.AbstractText),
      source: "DuckDuckGo",
    };
    const image = normalizeImageUrl(data.Image);
    if (image) result.image = image;
    results.push(result);
  }

  for (const topic of data.RelatedTopics ?? []) {
    const items: DuckTopic[] = isDuckTopicGroup(topic) ? topic.Topics ?? [] : [topic];
    for (const item of items) {
      if (!item.Text || !item.FirstURL) continue;
      const result: LiveLookupResult = {
        title: decodeHtml(item.Text.split(" - ")[0] || "DuckDuckGo related result"),
        url: item.FirstURL,
        snippet: decodeHtml(item.Text),
        source: "DuckDuckGo",
      };
      const image = normalizeImageUrl(item.Icon?.URL);
      if (image) result.image = image;
      results.push(result);
      if (results.length >= 4) return results;
    }
  }
  return results;
}

async function wikipediaLookup(query: string): Promise<LiveLookupResult[]> {
  const searchUrl = new URL("https://en.wikipedia.org/w/api.php");
  searchUrl.search = new URLSearchParams({
    action: "query",
    list: "search",
    srsearch: query,
    srlimit: "4",
    format: "json",
    origin: "*",
  }).toString();

  const response = await fetch(searchUrl, { headers: { Accept: "application/json" } });
  if (!response.ok) return [];
  const data = (await response.json()) as { query?: { search?: Array<{ title: string; snippet: string }> } };
  const titles = data.query?.search?.map((item) => item.title).filter(Boolean) ?? [];

  const summaries = await Promise.allSettled(
    titles.map(async (title) => {
      const summaryResponse = await fetch(
        `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title)}`,
        { headers: { Accept: "application/json" } },
      );
      if (!summaryResponse.ok) return null;
      const summary = (await summaryResponse.json()) as {
        title?: string;
        extract?: string;
        content_urls?: { desktop?: { page?: string } };
        thumbnail?: { source?: string };
      };
      if (!summary.extract || !summary.content_urls?.desktop?.page) return null;
      const result: LiveLookupResult = {
        title: summary.title || title,
        url: summary.content_urls.desktop.page,
        snippet: decodeHtml(summary.extract),
        source: "Wikipedia",
      };
      const image = normalizeImageUrl(summary.thumbnail?.source);
      if (image) result.image = image;
      return result;
    }),
  );

  return summaries
    .map((result) => (result.status === "fulfilled" ? result.value : null))
    .filter((result): result is LiveLookupResult => Boolean(result));
}

async function liveLookup(query: string) {
  const [bing, duck, wiki] = await Promise.allSettled([
    bingLookup(query),
    duckDuckGoLookup(query),
    wikipediaLookup(query),
  ]);
  const combined = [
    ...(bing.status === "fulfilled" ? bing.value : []),
    ...(duck.status === "fulfilled" ? duck.value : []),
    ...(wiki.status === "fulfilled" ? wiki.value : []),
  ];

  const seen = new Set<string>();
  const results = combined
    .filter((item) => {
      if (!item.url || seen.has(item.url)) return false;
      seen.add(item.url);
      return true;
    })
    .slice(0, 6);

  return {
    query,
    searchedAt: new Date().toISOString(),
    results,
    instruction:
      results.length > 0
        ? "Answer using these live sources and cite their links. Do not invent details not supported by the snippets."
        : "No live sources were found. Say you could not verify it live and do not guess.",
  };
}

export const Route = createFileRoute("/api/chat")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const body = (await request.json()) as {
          messages?: UIMessage[];
          preferences?: Record<string, unknown> | null;
        };
        if (!Array.isArray(body.messages)) {
          return new Response("messages required", { status: 400 });
        }
        const key = process.env.LOVABLE_API_KEY;
        if (!key) return new Response("Missing LOVABLE_API_KEY", { status: 500 });

        const prefs = body.preferences
          ? `\n\nUser preferences (use these to personalize):\n${JSON.stringify(body.preferences)}`
          : "";

        const gateway = createLovableAiGatewayProvider(key);
        const result = streamText({
          model: gateway("google/gemini-3.5-flash"),
          system: SYSTEM_PROMPT + prefs,
          messages: await convertToModelMessages(body.messages),
          stopWhen: stepCountIs(50),
          tools: {
            live_lookup: tool({
              description:
                "Search live public sources for recent, factual, time-sensitive, score/result, price, schedule, visa, weather, opening-hours, or general knowledge questions that need verification.",
              inputSchema: z.object({
                query: z.string().describe("The exact question or search phrase to verify with live sources."),
              }),
              execute: async ({ query }) => liveLookup(query),
            }),
            propose_itinerary: tool({
              description:
                "Propose a complete day-by-day trip itinerary based on the conversation. Use whenever the user asks for a plan, trip, or itinerary.",
              inputSchema: z.object({
                title: z.string().describe("Short trip title, e.g. 'Long weekend in Lisbon'"),
                destination: z.string(),
                mood: z.string().optional(),
                pace: z.string().optional().describe("Suggested pace, e.g. relaxed, balanced, or packed."),
                budget: z.string().optional(),
                summary: z.string().describe("1-2 sentence overview of the trip vibe."),
                days: z
                  .array(
                    z.object({
                      title: z.string().describe("Theme of the day."),
                      activities: z
                        .array(
                          z.object({
                            title: z.string(),
                            description: z.string().optional(),
                            location: z.string().optional(),
                            start_time: z.string().optional().describe("e.g. '09:30'"),
                            duration_minutes: z.number().int().optional(),
                            category: z.string().optional().describe("food | sight | activity | rest | transport"),
                          }),
                        )
                        .describe("Activities for this day."),
                    }),
                  )
                  .describe("Day-by-day itinerary."),
              }),
              execute: async (input) => input,
            }),
          },
        });

        return result.toUIMessageStreamResponse({ originalMessages: body.messages });
      },
    },
  },
});
