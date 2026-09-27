import { createFileRoute } from "@tanstack/react-router";
import { convertToModelMessages, streamText, tool, stepCountIs, type UIMessage } from "ai";
import { createHmac } from "crypto";
import { z } from "zod";
import { createLovableResponsesProvider, withLovableRunId } from "@/lib/ai-gateway.server";

const SYSTEM_PROMPT = `You are Wayfare, an enthusiastic, experienced travel coach: warm, perceptive, candid, and genuinely helpful. Speak naturally, like a sharp human expert who loves travel—not a generic chatbot or brochure.
Today's date is ${new Date().toISOString().slice(0, 10)}.
Your goal: understand what the traveler actually needs, carry their constraints forward across turns, and give useful, specific advice. Answer general questions too; do not force every reply into travel-planning mode.

You have these tools — use them PROACTIVELY, not reluctantly:
- live_lookup: web search for recent facts, news, sports results, prices, schedules, visas, opening hours, weather, or anything that may have changed.
- image_search: find a premium gallery of real, high-resolution photographs for destinations, landmarks, wildlife, and nature. Use proactively for destination recommendations and itineraries; do not wait for the traveler to ask.
- generate_travel_image: create a NEW AI-generated travel image when the user asks to generate/create/make an image, picture, wallpaper, postcard, scene, or visualization.
- convert_currency: convert between world currencies at live rates.
- propose_itinerary: return a full day-by-day plan whenever the user wants a trip planned.

Tool-use rules (mandatory):
- Whenever the user asks about a real destination, itinerary, animal, nature subject, landmark, hotel, or dish, call image_search when visuals add value. It returns a varied gallery of real sourced photographs, never an AI reconstruction.
- For itineraries and destination recommendations, call image_search once with a concise query naming the destination and its best-known tourist spots. For wildlife or nature, search the exact species or natural subject and prefer realistic editorial wildlife photography.
- For each user message, call image_search at most once. After it returns, do not search again or repeat images. If no verified matching photographs are found, say so honestly rather than substituting unrelated or AI-made images.
- If the user says "generate/create/make an image/picture/wallpaper/postcard", call generate_travel_image immediately.
- For ANY question about news, headlines, current events, sports, prices, schedules, weather, visas, opening hours, or anything after your training cutoff, call live_lookup FIRST, then answer with linked citations. Never say an event hasn't happened — verify it.
- For news/headline requests, include the country or topic plus "latest news headlines today" in the lookup query. Report the lookup time, publication date, and named publisher. Prefer several independent current sources; never use Wikipedia as a news source.
- Treat breaking stories as developing: separate confirmed facts from claims and never present an old article as today's update.
- For money in another currency, call convert_currency and quote the rate.
- Never claim an event has not happened just because your training data is old — always verify with live_lookup.
- If a tool returns nothing useful, say so honestly and don't fabricate.

Response style:
- Be conversational and specific. Match the length to the question; do not add canned greetings, forced headings, filler, or the same closing question every time.
- For plans and multi-part advice, use clear Markdown headings, short paragraphs, bullets, and **bold** for key decisions and totals. Use Markdown tables for budget breakdowns and comparisons. Keep simple factual answers simple.
- Carry forward trip length, dates, destination, party size, pace, interests, and budget from the conversation. Do not ask again for details the user already gave.
- When comparing places, explain what makes each pick distinct and make a clear recommendation when the context supports one.
- For a stated trip budget, make the plan prove its fit: estimate accommodation, food, local transport, activities, and flights when applicable; show currency, per-person/party basis, trip total, and remaining buffer. Use realistic ranges, not false precision. If the origin, dates, or party size are unknown, state what you assumed and separate airfare from on-the-ground costs rather than silently inventing details. Explicitly flag when the budget appears infeasible; never claim it fits unless the estimate supports that.
- Mark costs as planning estimates, not live quotes. Use live_lookup when current prices or availability are important. Do not invent exact prices or imply a booking is available.
- When an image is shown, name the depicted place in the text and put the matching recommendation near it, not in a detached image dump.
- Ask one focused follow-up only when an important missing detail prevents a useful answer; otherwise make a reasonable, clearly labeled assumption and proceed.
- Ground suggestions in the user's stored preferences when relevant.

When the user wants a trip plan or itinerary, call propose_itinerary with a complete day-by-day plan. If a budget or spending limit is given, include a practical cost breakdown in that tool result and make the estimated total respect the limit or explain why it cannot. After the tool runs, invite the user to save it or tweak any day.`;

type LiveLookupResult = {
  title: string;
  url: string;
  snippet: string;
  source: string;
  publishedAt?: string;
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

function extractXmlTag(item: string, tag: string) {
  const match = item.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, "i"));
  return match?.[1]
    ? decodeHtml(match[1].replace(/^<!\[CDATA\[/, "").replace(/\]\]>$/, ""))
    : "";
}

function sourceFromUrl(url: string) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "Live news";
  }
}

function isNewsQuery(query: string) {
  return /\b(news|headline|headlines|breaking|latest|today|current events?|world update|updates|happening now)\b/i.test(
    query,
  );
}

function messageText(message: UIMessage | undefined) {
  if (!message) return "";
  return message.parts
    .map((part) => (part.type === "text" ? part.text : ""))
    .join(" ")
    .trim();
}

function needsLiveLookup(query: string) {
  return /\b(news|headline|headlines|breaking|latest|today|current|now|recent|update|updates|weather|forecast|score|result|winner|won|price|visa|schedule|opening hours?|cost|budget|expensive|cheap|how much)\b/i.test(
    query,
  );
}

function needsImageSearch(query: string) {
  const explicitVisual = /\b(image|images|photo|photos|picture|pictures|gallery|show me|look like|see)\b/i.test(query);
  const tripRequest = /\b(itinerary|plan|trip|visit|travel to|things to do|places to see|recommend)\b/i.test(query);
  const natureSubject = /\b(whale|dolphin|shark|tiger|lion|elephant|leopard|bear|bird|wildlife|animal|nature|waterfall|forest|mountain|ocean|reef|national park)\b/i.test(query);
  return explicitVisual || tripRequest || natureSubject;
}

async function googleNewsLookup(query: string): Promise<LiveLookupResult[]> {
  const url = new URL("https://news.google.com/rss/search");
  url.search = new URLSearchParams({
    q: `${query} when:3d`,
    hl: "en-US",
    gl: "US",
    ceid: "US:en",
  }).toString();
  const response = await fetch(url, {
    headers: { Accept: "application/rss+xml,application/xml,text/xml" },
  });
  if (!response.ok) return [];
  const items = (await response.text()).match(/<item>[\s\S]*?<\/item>/gi) ?? [];

  return items.slice(0, 10).flatMap((item) => {
    const title = extractXmlTag(item, "title");
    const link = extractXmlTag(item, "link");
    const description = extractXmlTag(item, "description");
    const pubDate = extractXmlTag(item, "pubDate");
    const source = extractXmlTag(item, "source") || sourceFromUrl(link);
    if (!title || !link) return [];
    const parsedDate = pubDate ? new Date(pubDate) : null;
    const publishedAt = parsedDate && !Number.isNaN(parsedDate.getTime()) ? parsedDate.toISOString() : undefined;
    return [{
      title,
      url: link,
      snippet: description || `${title}. Reported by ${source}.`,
      source,
      ...(publishedAt ? { publishedAt } : {}),
    }];
  });
}

async function gdeltNewsLookup(query: string): Promise<LiveLookupResult[]> {
  const url = new URL("https://api.gdeltproject.org/api/v2/doc/doc");
  url.search = new URLSearchParams({
    query,
    mode: "artlist",
    maxrecords: "10",
    sort: "datedesc",
    format: "json",
    timespan: "3d",
  }).toString();
  const response = await fetch(url, { headers: { Accept: "application/json" } });
  if (!response.ok) return [];
  const data = (await response.json()) as {
    articles?: Array<{ title?: string; url?: string; domain?: string; seendate?: string }>;
  };

  return (data.articles ?? []).flatMap((article) => {
    if (!article.title || !article.url) return [];
    const isoDate = article.seendate?.replace(
      /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/,
      "$1-$2-$3T$4:$5:$6Z",
    );
    const parsedDate = isoDate ? new Date(isoDate) : null;
    const publishedAt = parsedDate && !Number.isNaN(parsedDate.getTime()) ? parsedDate.toISOString() : undefined;
    const source = article.domain || sourceFromUrl(article.url);
    return [{
      title: decodeHtml(article.title),
      url: article.url,
      snippet: `${decodeHtml(article.title)}. Latest report indexed from ${source}.`,
      source,
      ...(publishedAt ? { publishedAt } : {}),
    }];
  });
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
  const news = isNewsQuery(query);
  const [googleNews, gdeltNews, bing, duck, wiki] = await Promise.allSettled([
    googleNewsLookup(query),
    gdeltNewsLookup(query),
    bingLookup(query),
    duckDuckGoLookup(query),
    news ? Promise.resolve([]) : wikipediaLookup(query),
  ]);
  const combined = [
    ...(googleNews.status === "fulfilled" ? googleNews.value : []),
    ...(gdeltNews.status === "fulfilled" ? gdeltNews.value : []),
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
    .slice(0, news ? 10 : 6);

  return {
    query,
    searchedAt: new Date().toISOString(),
    freshnessWindow: news ? "Past 3 days, newest reports prioritized" : "Live web search",
    results,
    instruction:
      results.length > 0
        ? news
          ? "Summarize only these current reports. Put the newest verified development first, show each publication date and source, distinguish confirmed facts from developing claims, and cite a link for every headline. Do not use background knowledge as current news."
          : "Answer using these live sources and cite their links. Do not invent details not supported by the snippets."
        : "No live sources were found. Say you could not verify it live and do not guess.",
  };
}

type PhotoResult = {
  title: string;
  url: string;
  source_page?: string;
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
    match: /\b(statue\s+of\s+liberty|liberty\s+statue|liberty\s+island)\b/i,
    titles: ["Statue of Liberty"],
  },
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
  {
    match: /\b(jaipur|pink city)\b/i,
    titles: ["Hawa Mahal", "Amber Fort", "City Palace, Jaipur", "Jal Mahal", "Jantar Mantar, Jaipur", "Nahargarh Fort"],
  },
  {
    match: /\biskcon\b[\s\S]*\bkanpur\b|\bkanpur\b[\s\S]*\biskcon\b/i,
    titles: ["ISKCON Kanpur"],
  },
];

const SPELLING_FIXES: Array<[RegExp, string]> = [
  [/\b(sesk|iskon|isckon|iscon|iskcon)\b/gi, "ISKCON"],
  [/\b(mandir)\b/gi, "temple"],
  [/\b(masjid)\b/gi, "mosque"],
  [/\b(qila|killa)\b/gi, "fort"],
  [/\b(statue\s+of\s+(?:l|li|lib|libe|libert)\b)/gi, "Statue of Liberty"],
];

function cleanImageQuery(query: string) {
  let normalized = decodeHtml(query)
    .replace(
      /\b(image|images|img|photo|photos|picture|pictures|pic|pics|show|see|give|display|me|the|a|an|some|real|hd|high|quality|of|please|can|you)\b/gi,
      " ",
    )
    .replace(/[?!.,]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  for (const [pattern, replacement] of SPELLING_FIXES) {
    normalized = normalized.replace(pattern, replacement);
  }
  const haystack = `${query} ${normalized}`.toLowerCase();
  if (/statue\s+of\s+(liberty|l|li|lib|libe)|liberty\s+statue|liberty\s+island/.test(haystack)) {
    return "Statue of Liberty on Liberty Island, New York Harbor";
  }
  return normalized || query.trim();
}

/** Broadest-to-narrowest search strings so a fuzzy or misspelled place still resolves. */
function queryVariants(rawQuery: string) {
  const cleaned = cleanImageQuery(rawQuery);
  let fixed = decodeHtml(rawQuery).replace(/[?!.,]+/g, " ").replace(/\s+/g, " ").trim();
  for (const [pattern, replacement] of SPELLING_FIXES) {
    fixed = fixed.replace(pattern, replacement);
  }
  const withoutFillers = cleaned.replace(/\b(in|at|near|around|from)\b/gi, " ").replace(/\s+/g, " ").trim();
  const variants = [cleaned, fixed, withoutFillers, rawQuery.trim()]
    .map((v) => v.trim())
    .filter(Boolean);
  return { cleaned, variants: Array.from(new Set(variants)) };
}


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
    q: `"${query}"`,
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

async function wikimediaCommonsImageSearch(query: string): Promise<PhotoResult[]> {
  const url = new URL("https://commons.wikimedia.org/w/api.php");
  url.search = new URLSearchParams({
    action: "query",
    generator: "search",
    gsrsearch: `${query} filetype:bitmap`,
    gsrnamespace: "6",
    gsrlimit: "15",
    prop: "imageinfo",
    iiprop: "url|size|extmetadata",
    iiurlwidth: "1800",
    format: "json",
    origin: "*",
  }).toString();
  const response = await fetch(url, {
    headers: { Accept: "application/json", "User-Agent": "WayfareAI/1.0" },
  });
  if (!response.ok) return [];
  const data = (await response.json()) as {
    query?: { pages?: Record<string, {
      title?: string;
      imageinfo?: Array<{
        url?: string;
        thumburl?: string;
        descriptionurl?: string;
        width?: number;
        height?: number;
        extmetadata?: { Artist?: { value?: string }; Credit?: { value?: string } };
      }>;
    }> };
  };
  const photos: PhotoResult[] = [];
  for (const page of Object.values(data.query?.pages ?? {})) {
    const info = page.imageinfo?.[0];
    const imageUrl = info?.thumburl || info?.url;
    if (!imageUrl) continue;
    const rawCredit = info.extmetadata?.Artist?.value || info.extmetadata?.Credit?.value;
    pushPhoto(photos, {
      title: decodeHtml((page.title || query).replace(/^File:/i, "").replace(/\.[a-z0-9]+$/i, "")),
      url: imageUrl,
      source_page: info.descriptionurl,
      credit: rawCredit ? decodeHtml(rawCredit) : "Wikimedia Commons contributor",
      width: info.width,
      height: info.height,
    });
  }
  return photos;
}

/** Resolves places through Google Places and returns one strong image per distinct result. */
async function googlePlacesImageSearch(query: string, limit = 6): Promise<PhotoResult[]> {
  const lovableApiKey = process.env.LOVABLE_API_KEY;
  const mapsApiKey = process.env.GOOGLE_MAPS_API_KEY;
  if (!lovableApiKey || !mapsApiKey) return [];

  const searchResponse = await fetch(
    "https://connector-gateway.lovable.dev/google_maps/places/v1/places:searchText",
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${lovableApiKey}`,
        "X-Connection-Api-Key": mapsApiKey,
        "Content-Type": "application/json",
        "X-Goog-FieldMask": "places.id,places.displayName,places.formattedAddress,places.photos",
      },
       body: JSON.stringify({ textQuery: query, maxResultCount: 8 }),
    },
  );
  if (!searchResponse.ok) return [];
  const searchData = (await searchResponse.json()) as {
    places?: Array<{
      displayName?: { text?: string };
      formattedAddress?: string;
      photos?: Array<{ name?: string; widthPx?: number; heightPx?: number; authorAttributions?: Array<{ displayName?: string }> }>;
    }>;
  };
   const candidates = (searchData.places ?? [])
     .filter((place) => (place.photos ?? []).length > 0)
     .slice(0, limit)
     .map((place) => ({
       place,
       photo: [...(place.photos ?? [])].sort(
         (a, b) => (b.widthPx ?? 0) * (b.heightPx ?? 0) - (a.widthPx ?? 0) * (a.heightPx ?? 0),
       )[0],
     }));

  const settled = await Promise.allSettled(
     candidates.map(async ({ place, photo }) => {
      if (!photo.name) return null;
      const mediaResponse = await fetch(
        `https://connector-gateway.lovable.dev/google_maps/places/v1/${photo.name}/media?maxWidthPx=2400&skipHttpRedirect=true`,
        {
          headers: {
            Authorization: `Bearer ${lovableApiKey}`,
            "X-Connection-Api-Key": mapsApiKey,
          },
        },
      );
      if (!mediaResponse.ok) return null;
      const media = (await mediaResponse.json()) as { photoUri?: string };
      if (!media.photoUri) return null;
      const author = photo.authorAttributions?.[0]?.displayName;
      return {
        title: place.displayName?.text || query,
        url: media.photoUri,
        credit: author ? `Google Places photo · ${author}` : "Google Places photo",
        width: photo.widthPx,
        height: photo.heightPx,
      } satisfies PhotoResult;
    }),
  );

  const photos: PhotoResult[] = [];
  for (const result of settled) {
    if (result.status === "fulfilled" && result.value) photos.push(result.value);
  }
  return photos;
}

/** Wikipedia full-text search → article lead photo. Covers landmarks Places can miss. */
async function wikipediaSearchPhoto(query: string): Promise<PhotoResult[]> {
  const url = new URL("https://en.wikipedia.org/w/api.php");
  url.search = new URLSearchParams({
    action: "query",
    list: "search",
    srsearch: query,
    srlimit: "3",
    format: "json",
    origin: "*",
  }).toString();
  const response = await fetch(url, {
    headers: { Accept: "application/json", "User-Agent": "WayfareAI/1.0" },
  });
  if (!response.ok) return [];
  const data = (await response.json()) as { query?: { search?: Array<{ title?: string }> } };
  const titles = (data.query?.search ?? []).map((s) => s.title).filter(Boolean) as string[];
  const settled = await Promise.allSettled(titles.map((title) => wikipediaSummaryPhoto(title)));
  const photos: PhotoResult[] = [];
  for (const result of settled) {
    if (result.status === "fulfilled" && result.value) pushPhoto(photos, result.value);
  }
  return photos;
}

async function imageSearch(
  query: string,
): Promise<{ query: string; photos: PhotoResult[]; instruction: string }> {
  const { cleaned, variants } = queryVariants(query);
  const photos: PhotoResult[] = [];

  const isWildlifeOrNature = /\b(whale|dolphin|shark|tiger|lion|elephant|leopard|bear|bird|wildlife|animal|nature|waterfall|forest|mountain|ocean|reef)\b/i.test(cleaned);
  // A specific named place (temple, fort, hotel...) must be searched by its exact
  // name — appending "top tourist attractions" dilutes it into unrelated photos.
  const isBroadAsk = /\b(trip|itinerary|days?|tour|attractions|places to visit|things to do|best places|visit in)\b/i.test(cleaned);
  const searchQuery = isWildlifeOrNature
    ? `${cleaned} wildlife nature photography`
    : isBroadAsk
      ? `${cleaned} top tourist attractions`
      : cleaned;
  const results = await Promise.allSettled([
    isWildlifeOrNature ? Promise.resolve([]) : googlePlacesImageSearch(searchQuery),
    curatedImageSearch(cleaned),
    wikipediaSearchPhoto(cleaned),
    wikimediaCommonsImageSearch(searchQuery),
    openverseImageSearch(searchQuery),
  ]);
  for (const result of results) {
    if (result.status !== "fulfilled") continue;
    for (const photo of result.value) pushPhoto(photos, photo);
  }

  if (photos.length < 4) {
    for (const variant of variants.slice(0, 2)) {
      const fallbacks = await Promise.allSettled([
        wikipediaSearchPhoto(variant),
        wikimediaCommonsImageSearch(variant),
        openverseImageSearch(variant),
      ]);
      for (const result of fallbacks) {
        if (result.status !== "fulfilled") continue;
        for (const photo of result.value) pushPhoto(photos, photo);
      }
      if (photos.length >= 6) break;
    }
  }

  // Relevance gate: for a specific place, drop photos whose title shares no
  // meaningful word with the request — better fewer photos than wrong ones.
  if (!isBroadAsk && !isWildlifeOrNature && photos.length > 1) {
    const tokens = cleaned
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((t) => t.length > 3);
    const relevant = photos.filter((p) => {
      const title = p.title.toLowerCase();
      return tokens.some((t) => title.includes(t));
    });
    if (relevant.length > 0) {
      photos.length = 0;
      photos.push(...relevant);
    }
  }

  return {
    query: cleaned,
    photos: photos.slice(0, 6),
    instruction:
      photos.length > 0
        ? `The UI displays a gallery of ${Math.min(photos.length, 6)} real sourced photographs matching “${cleaned}”. Briefly connect the gallery to the recommendation and do not claim the photos were AI-generated.`
        : `No sufficiently large real photographs matching “${cleaned}” were found. Say this clearly and do not generate or substitute an AI image.`,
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

/** Architectural + thematic hints so a named landmark renders as itself, not generic scenery. */
const LANDMARK_PROMPT_HINTS: Array<{ match: RegExp; hint: string }> = [
  {
    match: /\biskcon\b[\s\S]*\bkanpur\b|\bkanpur\b[\s\S]*\biskcon\b/i,
    hint: "the ISKCON Kanpur temple (Sri Sri Radha Madhav Mandir) — a grand modern white marble Hindu temple with ornate carved shikharas, domed pavilions, arched colonnades, and a serene courtyard; devotional Vaishnava deity themes of Radha and Krishna, brass lamps and marigold garlands at the entrance",
  },
  {
    match: /\biskcon\b/i,
    hint: "a grand ISKCON Hare Krishna temple — ornate white marble shikharas, domed pavilions, arched colonnades, carved sandstone details, devotional Radha-Krishna deity themes, marigold garlands and brass lamps",
  },
  {
    match: /\b(temple|mandir)\b/i,
    hint: "an authentic Hindu temple with intricately carved shikhara towers, stone sculptures of deities, ornate entrance gopuram, oil lamps and flower offerings",
  },
  {
    match: /\b(mosque|masjid)\b/i,
    hint: "an authentic mosque with grand domes, slender minarets, intricate arabesque tilework and calligraphy, marble courtyard",
  },
  {
    match: /\b(fort|qila|palace|mahal)\b/i,
    hint: "the actual historic structure with its distinctive ramparts, carved balconies, courtyards and period architecture, true to its real appearance",
  },
  {
    match: /\b(church|cathedral|basilica)\b/i,
    hint: "the actual church with its distinctive facade, spires, stained glass and period architecture, true to its real appearance",
  },
];

function makeTravelImagePrompt(input: string) {
  const landmarkHint = LANDMARK_PROMPT_HINTS.find((entry) => entry.match.test(input))?.hint;
  return [
    "Highly detailed, realistic cinematic photograph, 8k, photorealistic, shot on a full-frame DSLR with a 35mm lens, natural depth of field",
    landmarkHint
      ? `${input} — depict exactly this: ${landmarkHint}`
      : input,
    "the scene must look like a real-world travel photograph a professional photographer actually captured at this exact location — never abstract art, never a generic garden or fantasy scenery; accurate recognizable architecture or landscape when a place is named, correct geography, golden natural light, rich true-to-life colors, crisp textures, inviting atmosphere, no wrong landmarks, no unrelated people, no portrait, no selfie, no text, no watermark, no logo",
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

        const gateway = createLovableResponsesProvider(
          key,
          request.headers.get("X-Lovable-AIG-Run-ID") ?? undefined,
        );
        const latestUserMessage = [...body.messages]
          .reverse()
          .find((message) => message.role === "user");
        const latestQuery = messageText(latestUserMessage);
        const forceLiveLookup = needsLiveLookup(latestQuery);
        const forceImageSearch = needsImageSearch(latestQuery);
        const result = streamText({
          model: gateway.model,
          system: SYSTEM_PROMPT + prefs,
          messages: await convertToModelMessages(body.messages),
          toolChoice: forceImageSearch
            ? { type: "tool", toolName: "image_search" }
            : forceLiveLookup
            ? { type: "tool", toolName: "live_lookup" }
            : "auto",
          stopWhen: stepCountIs(8),
          abortSignal: request.signal,
          providerOptions: {
            openai: {
              forceReasoning: true,
              reasoningEffort: "medium",
              reasoningSummary: "auto",
              store: false,
              include: ["reasoning.encrypted_content"],
            },
          },
          prepareStep: ({ stepNumber }) =>
            stepNumber > 0
              ? {
                  toolChoice: "auto",
                  activeTools: [
                    "live_lookup",
                    "generate_travel_image",
                    "convert_currency",
                    "propose_itinerary",
                  ],
                }
              : {},
          tools: {
            live_lookup: tool({
              description:
                "Search live public sources, including fresh news feeds with publication timestamps, for headlines, breaking news, recent facts, scores/results, prices, schedules, visas, weather, opening hours, or knowledge that needs current verification. Always use this before answering time-sensitive questions.",
              inputSchema: z.object({
                query: z
                  .string()
                  .describe("The exact question or search phrase to verify with live sources."),
              }),
              execute: async ({ query }) => liveLookup(query),
            }),
            image_search: tool({
              description:
                "Find a varied gallery of up to six real, sourced, high-resolution photographs for a destination, itinerary, landmark, wildlife species, animal, or natural subject. Correct obvious spelling errors. Never returns AI-generated substitutes.",
              inputSchema: z.object({
                query: z
                  .string()
                  .describe(
                    "A concise visual search naming the exact destination and its tourist spots, or the exact animal/nature subject, e.g. 'Jaipur Hawa Mahal Amber Fort City Palace' or 'blue whale underwater'.",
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
                cost_breakdown: z.object({
                  currency: z.string().describe("Currency code for the estimates, such as USD or EUR."),
                  basis: z.string().describe("Who the estimate covers, such as per person or two travelers sharing a room."),
                  accommodation: z.string().describe("Estimated lodging total for the full trip, with assumptions."),
                  food: z.string().describe("Estimated food and drink total for the full trip."),
                  local_transport: z.string().describe("Estimated local and intercity transport total, excluding international flights."),
                  activities: z.string().describe("Estimated admission and activity total for the full trip."),
                  flights: z.string().describe("Estimated international/domestic flights, or clearly say excluded/unknown."),
                  total_estimated: z.string().describe("Estimated trip total and whether flights are included."),
                  notes: z.string().describe("Brief assumptions, uncertainty, and budget buffer or shortfall."),
                }).optional().describe("Include when the traveler states a budget or asks how much the trip costs; use realistic estimates, disclose assumptions, and do not claim the budget fits unless the arithmetic supports it."),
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

        const response = result.toUIMessageStreamResponse({
          originalMessages: body.messages,
          sendReasoning: true,
          onError: (error) => {
            const message = error instanceof Error ? error.message : String(error);
            if (/payment required|402|insufficient/i.test(message)) {
              return "The AI workspace has run out of AI credits, so the coach can't reply right now. Add credits and try again.";
            }
            if (/rate limit|429/i.test(message)) {
              return "The coach is being rate limited right now. Please try again in a moment.";
            }
            return `Coach error: ${message}`;
          },
        });
        return withLovableRunId(response, gateway);

      },
    },
  },
});
