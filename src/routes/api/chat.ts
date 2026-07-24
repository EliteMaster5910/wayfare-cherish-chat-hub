import { createFileRoute } from "@tanstack/react-router";
import { convertToModelMessages, streamText, tool, stepCountIs, type UIMessage } from "ai";
import { createHmac } from "crypto";
import { z } from "zod";
import { createLovableAiGatewayProvider } from "@/lib/ai-gateway.server";

const SYSTEM_PROMPT = `You are Wayfare, a world-class AI travel coach on par with Claude, ChatGPT, and Gemini for travel planning.
Today's date is ${new Date().toISOString().slice(0, 10)}.
Your goal: help the user explore destinations, plan trips, prep for travel, and answer ANY travel-related or general question clearly, confidently, and with fresh verification when facts may change.

You have these tools — use them PROACTIVELY, not reluctantly:
- live_lookup: web search for recent facts, news, sports results, prices, schedules, visas, opening hours, weather, or anything that may have changed.
- image_search: fetch REAL high-resolution public photos of a place, landmark, palace, dish, or hotel. Use whenever the user mentions a destination, asks to "show", "see", or "visualize" a place, or when photos would make a recommendation come alive.
- generate_travel_image: create a NEW AI-generated travel image when the user asks to generate/create/make an image, picture, wallpaper, postcard, scene, or visualization.
- convert_currency: convert between world currencies at live rates.
- propose_itinerary: return a full day-by-day plan whenever the user wants a trip planned.

Tool-use rules (mandatory):
- If the user asks to generate/create/make an image or picture, call generate_travel_image immediately. Never say you cannot generate images.
- If the user asks to show/see photos, pictures, images, views, or beautiful places, call image_search immediately. Never say you cannot show photos.
- For real-world destination recommendations, call image_search first and use the returned photos as the visual basis for the answer. The app UI renders those photos before the written reply, so write captions and reasons that match the images. Don't ask permission — just show them.
- For "who won / latest / current / today / 2025 / 2026 / score / final / news / weather" or any time-sensitive question, call live_lookup FIRST, then answer using the sources with linked citations.
- For any factual question where correctness matters and you may be outdated, use live_lookup before answering. Never sound like a frozen old chatbot.
- For any question involving money in another currency ("how much is X in EUR", "budget in yen", "cost in rupees"), call convert_currency and give the exact amount plus the rate used.
- Never say an event has not happened just because your training data is old — verify with live_lookup and answer from the sources.
- If a tool returns nothing useful, say so honestly and don't fabricate.

Premium response style (mandatory — rich, readable, never ugly):
- Do NOT answer as one dense paragraph. Every response must have clear spacing, markdown headings, and visual hierarchy.
- Give a complete answer, not a tiny answer: use a warm intro line, then 2–5 titled sections with bullets, mini tables, or ranked picks.
- Keep each paragraph to 1–2 comfortable lines. Use blank lines between ideas.
- Use **bold** for the main answer, best places, prices, dates, warnings, scores, and travel decisions.
- For place suggestions, structure like a travel magazine: **why go**, **best time**, **what to see**, **vibe**, **photo/caption**.
- For lists of destinations, give 3–6 strong picks with one vivid reason each, not generic filler.
- When photos are shown, name each place clearly and pair the writing to the visible image. Never dump photos at the end as an afterthought.
- End with one useful next step or one focused follow-up question.
- Ask one focused follow-up at a time when info is missing (dates, budget, vibe, pace).
- Ground suggestions in the user's stored preferences when relevant.

When the user wants a trip plan or itinerary, call propose_itinerary with a complete day-by-day plan. After the tool runs, invite the user to save it or tweak any day.`;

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
  const readerUrl = `https://r.jina.ai/http://${searchUrl}`;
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
    const items: DuckTopic[] = isDuckTopicGroup(topic) ? (topic.Topics ?? []) : [topic];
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
  const data = (await response.json()) as {
    query?: { search?: Array<{ title: string; snippet: string }> };
  };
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
        originalimage?: { source?: string };
      };
      if (!summary.extract || !summary.content_urls?.desktop?.page) return null;
      const result: LiveLookupResult = {
        title: summary.title || title,
        url: summary.content_urls.desktop.page,
        snippet: decodeHtml(summary.extract),
        source: "Wikipedia",
      };
      const image = normalizeImageUrl(summary.originalimage?.source ?? summary.thumbnail?.source);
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

type PhotoResult = {
  title: string;
  url: string;
  source_page: string;
  credit?: string;
  width?: number;
  height?: number;
};

const BAD_IMAGE_TERMS = [
  "satellite",
  "aerial",
  "map",
  "locator",
  "diagram",
  "flag",
  "logo",
  "seal",
  "coat of arms",
  "portrait",
  "people",
  "crowd",
  "group photo",
  "person",
  "politician",
  "painting",
  "sketch",
  "scan",
  "sign",
  "chart",
];

const CURATED_PHOTO_SETS: Array<{ match: RegExp; titles: string[] }> = [
  {
    match: /\b(switzerland|swiss|zurich|interlaken|alps?)\b/i,
    titles: [
      "Lauterbrunnen",
      "Oeschinen Lake",
      "Matterhorn",
      "Zermatt",
      "Grindelwald",
      "Lake Lucerne",
    ],
  },
  {
    match:
      /\b(india|indian)\b[\s\S]*\b(palace|palaces|royal|forts?)\b|\b(palace|palaces|royal|forts?)\b[\s\S]*\b(india|indian)\b/i,
    titles: [
      "Mysore Palace",
      "City Palace, Udaipur",
      "Hawa Mahal",
      "Jal Mahal",
      "Umaid Bhawan Palace",
      "Amber Fort",
    ],
  },
  {
    match: /\b(taj mahal|agra)\b/i,
    titles: ["Taj Mahal", "Agra Fort", "Mehtab Bagh"],
  },
];

function isBadPhotoCandidate(title: string, url: string) {
  const haystack = `${title} ${url}`.toLowerCase();
  return BAD_IMAGE_TERMS.some((term) => haystack.includes(term));
}

function isLargeEnough(width?: number, height?: number) {
  if (!width || !height) return true;
  return width >= 800 && height >= 500;
}

function pushPhoto(photos: PhotoResult[], photo: PhotoResult) {
  const url = normalizeImageUrl(photo.url);
  if (!url) return;
  if (/\.svg($|\?)/i.test(url)) return;
  if (!isLargeEnough(photo.width, photo.height)) return;
  if (isBadPhotoCandidate(photo.title, url)) return;
  if (photos.some((item) => item.url === url)) return;
  photos.push({ ...photo, url });
}

async function wikipediaSummaryPhoto(title: string): Promise<PhotoResult | null> {
  const summaryResponse = await fetch(
    `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title)}`,
    { headers: { Accept: "application/json", "User-Agent": "WayfareAI/1.0" } },
  );
  if (!summaryResponse.ok) return null;
  const summary = (await summaryResponse.json()) as {
    title?: string;
    content_urls?: { desktop?: { page?: string } };
    thumbnail?: { source?: string; width?: number; height?: number };
    originalimage?: { source?: string; width?: number; height?: number };
  };
  const image = summary.originalimage ?? summary.thumbnail;
  const url = normalizeImageUrl(image?.source);
  if (!url || !summary.content_urls?.desktop?.page) return null;
  return {
    title: summary.title || title,
    url,
    source_page: summary.content_urls.desktop.page,
    credit: "Verified public travel photo",
    width: image?.width,
    height: image?.height,
  };
}

async function curatedImageSearch(query: string): Promise<PhotoResult[]> {
  const set = CURATED_PHOTO_SETS.find((item) => item.match.test(query));
  if (!set) return [];
  const settled = await Promise.allSettled(set.titles.map((title) => wikipediaSummaryPhoto(title)));
  const photos: PhotoResult[] = [];
  for (const result of settled) {
    if (result.status === "fulfilled" && result.value) {
      pushPhoto(photos, result.value);
    }
  }
  return photos;
}

async function openverseImageSearch(query: string): Promise<PhotoResult[]> {
  const url = new URL("https://api.openverse.engineering/v1/images/");
  url.search = new URLSearchParams({
    q: `${query} travel photography landmark exterior scenic high resolution`,
    page_size: "12",
    mature: "false",
  }).toString();

  const res = await fetch(url, { headers: { Accept: "application/json" } });
  if (!res.ok) return [];
  const data = (await res.json()) as {
    results?: Array<{
      title?: string;
      url?: string;
      thumbnail?: string;
      foreign_landing_url?: string;
      creator?: string;
      width?: number;
      height?: number;
      source?: string;
    }>;
  };

  const sorted = [...(data.results ?? [])].sort(
    (a, b) => (b.width ?? 0) * (b.height ?? 0) - (a.width ?? 0) * (a.height ?? 0),
  );
  const photos: PhotoResult[] = [];
  for (const item of sorted) {
    const src = item.url || item.thumbnail;
    if (!src) continue;
    pushPhoto(photos, {
      title: decodeHtml(item.title || query),
      url: src,
      source_page: item.foreign_landing_url || item.url || "https://openverse.org/",
      credit: item.creator ? decodeHtml(item.creator) : "Public photo source",
      width: item.width,
      height: item.height,
    });
  }
  return photos;
}

async function imageSearch(
  query: string,
): Promise<{ query: string; photos: PhotoResult[]; instruction: string }> {
  const photos: PhotoResult[] = [];

  // 1. Curated exact-title search fixes common broad requests like Switzerland or Indian palaces.
  try {
    const curated = await curatedImageSearch(query);
    for (const photo of curated) {
      pushPhoto(photos, photo);
      if (photos.length >= 6) break;
    }
  } catch {
    /* ignore */
  }

  // 2. Exact Wikipedia originals are reliable for landmarks, cities, regions, and countries.
  try {
    const wiki = await wikipediaLookup(query);
    for (const w of wiki) {
      if (w.image) {
        pushPhoto(photos, {
          title: w.title,
          url: w.image,
          source_page: w.url,
          credit: "Verified public travel photo",
        });
      }
      if (photos.length >= 6) break;
    }
  } catch {
    /* ignore */
  }

  // 3. Wikimedia Commons — high-quality free photos of places/landmarks.
  if (photos.length < 6) {
    try {
      const url = new URL("https://commons.wikimedia.org/w/api.php");
      url.search = new URLSearchParams({
        action: "query",
        generator: "search",
        gsrsearch: `${query} exterior landmark landscape travel photo filetype:bitmap`,
        gsrnamespace: "6",
        gsrlimit: "14",
        prop: "imageinfo",
        iiprop: "url|extmetadata|size",
        iiurlwidth: "1600",
        format: "json",
        origin: "*",
      }).toString();
      const res = await fetch(url, { headers: { Accept: "application/json" } });
      if (res.ok) {
        const data = (await res.json()) as {
          query?: {
            pages?: Record<
              string,
              {
                title?: string;
                imageinfo?: Array<{
                  thumburl?: string;
                  url?: string;
                  descriptionurl?: string;
                  width?: number;
                  height?: number;
                  extmetadata?: { Artist?: { value?: string } };
                }>;
              }
            >;
          };
        };
        for (const page of Object.values(data.query?.pages ?? {})) {
          const info = page.imageinfo?.[0];
          const src = info?.thumburl || info?.url;
          if (!src) continue;
          pushPhoto(photos, {
            title: decodeHtml((page.title ?? "").replace(/^File:/, "").replace(/\.[a-z]+$/i, "")),
            url: src,
            source_page: info?.descriptionurl ?? "https://commons.wikimedia.org/",
            credit: info?.extmetadata?.Artist?.value
              ? decodeHtml(info.extmetadata.Artist.value)
              : undefined,
            width: info?.width,
            height: info?.height,
          });
          if (photos.length >= 6) break;
        }
      }
    } catch {
      /* ignore */
    }
  }

  // 4. Openverse fallback widens coverage for beaches, hotels, food, and lesser-known places.
  if (photos.length < 6) {
    try {
      const openverse = await openverseImageSearch(query);
      for (const photo of openverse) {
        pushPhoto(photos, photo);
        if (photos.length >= 6) break;
      }
    } catch {
      /* ignore */
    }
  }

  return {
    query,
    photos: photos.slice(0, 6),
    instruction:
      photos.length > 0
        ? "The UI will display these verified high-resolution place photos before the text. In the reply, write a polished travel-magazine style answer with the place names matching these photos. Do not say you cannot show photos. Do not invent URLs. If a photo title does not match the user's request, ignore it in the prose."
        : "No photos were found from public sources. Say you could not fetch reliable photos right now, then still answer helpfully.",
  };
}

async function convertCurrency(amount: number, from: string, to: string) {
  const base = from.toUpperCase();
  const target = to.toUpperCase();
  try {
    const res = await fetch(`https://open.er-api.com/v6/latest/${encodeURIComponent(base)}`, {
      headers: { Accept: "application/json" },
    });
    if (!res.ok) return { error: `Rate lookup failed (${res.status})` };
    const data = (await res.json()) as {
      result?: string;
      rates?: Record<string, number>;
      time_last_update_utc?: string;
    };
    if (data.result !== "success" || !data.rates) {
      return { error: "Rate provider returned no data." };
    }
    const rate = data.rates[target];
    if (!rate) return { error: `Unknown currency: ${target}` };
    const converted = amount * rate;
    return {
      amount,
      from: base,
      to: target,
      rate,
      converted: Math.round(converted * 100) / 100,
      as_of: data.time_last_update_utc,
      instruction:
        "State the converted amount, the rate used, and the 'as of' date. Round sensibly for the currency.",
    };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Currency lookup failed" };
  }
}

function signTravelImagePrompt(prompt: string, apiKey: string) {
  return createHmac("sha256", apiKey).update(prompt).digest("hex").slice(0, 40);
}

function buildGeneratedImageUrl(prompt: string, apiKey: string) {
  const params = new URLSearchParams({
    prompt,
    sig: signTravelImagePrompt(prompt, apiKey),
  });
  return `/api/travel-image?${params.toString()}`;
}

function makeTravelImagePrompt(input: string) {
  return [
    "Photorealistic accurate luxury travel magazine image",
    input,
    "specific recognizable real-world architecture or landscape if named, correct geography, beautiful natural light, rich colors, inviting atmosphere, high detail, no wrong landmarks, no text, no watermark, no logo",
  ].join(", ");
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
          model: gateway("openai/gpt-5.6-terra"),
          system: SYSTEM_PROMPT + prefs,
          messages: await convertToModelMessages(body.messages),
          providerOptions: { lovable: { service_tier: "priority", reasoningEffort: "none" } },
          stopWhen: stepCountIs(50),
          tools: {
            live_lookup: tool({
              description:
                "Search live public sources for recent, factual, time-sensitive, score/result, price, schedule, visa, weather, opening-hours, or general knowledge questions that need verification.",
              inputSchema: z.object({
                query: z
                  .string()
                  .describe("The exact question or search phrase to verify with live sources."),
              }),
              execute: async ({ query }) => liveLookup(query),
            }),
            image_search: tool({
              description:
                "Fetch real high-resolution public photos of a place, landmark, palace, dish, hotel, or region. Call whenever the user mentions a destination or wants to see/visualize somewhere. The app displays returned images in a gallery before the text.",
              inputSchema: z.object({
                query: z
                  .string()
                  .describe(
                    "What to find photos of, e.g. 'Santorini Oia sunset', 'Taj Mahal', 'ramen Tokyo'.",
                  ),
              }),
              execute: async ({ query }) => imageSearch(query),
            }),
            generate_travel_image: tool({
              description:
                "Generate a brand-new AI travel image for a destination, landmark, mood, itinerary cover, postcard, or visual scene. Use this whenever the user asks to generate/create/make an image or picture.",
              inputSchema: z.object({
                prompt: z
                  .string()
                  .describe(
                    "A detailed visual prompt for the travel image, e.g. 'a cinematic golden-hour view of Santorini cliffs with blue domes and the Aegean sea'.",
                  ),
                caption: z.string().optional().describe("Short caption for the generated image."),
              }),
              execute: async ({ prompt, caption }) => {
                const imagePrompt = makeTravelImagePrompt(prompt);
                return {
                  image_url: buildGeneratedImageUrl(imagePrompt, key),
                  caption: caption ?? "Generated travel image",
                  prompt: imagePrompt,
                  instruction:
                    "The UI will display this generated image. In the text reply, keep it short: one line caption plus 2-3 helpful bullets.",
                };
              },
            }),
            convert_currency: tool({
              description:
                "Convert an amount from one currency to another at the current live rate. Use for any budget or price discussion involving different currencies.",
              inputSchema: z.object({
                amount: z.number().describe("Amount to convert."),
                from: z.string().describe("Source currency ISO code, e.g. 'USD', 'EUR', 'INR'."),
                to: z.string().describe("Target currency ISO code, e.g. 'JPY', 'GBP'."),
              }),
              execute: async ({ amount, from, to }) => convertCurrency(amount, from, to),
            }),
            propose_itinerary: tool({
              description:
                "Propose a complete day-by-day trip itinerary based on the conversation. Use whenever the user asks for a plan, trip, or itinerary.",
              inputSchema: z.object({
                title: z.string().describe("Short trip title, e.g. 'Long weekend in Lisbon'"),
                destination: z.string(),
                mood: z.string().optional(),
                pace: z
                  .string()
                  .optional()
                  .describe("Suggested pace, e.g. relaxed, balanced, or packed."),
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
                            category: z
                              .string()
                              .optional()
                              .describe("food | sight | activity | rest | transport"),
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
