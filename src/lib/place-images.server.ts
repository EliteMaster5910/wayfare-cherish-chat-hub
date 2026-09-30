export type PlaceImage = {
  url: string;
  credit: string;
  title: string;
  matchLevel: "exact" | "broad" | "fallback";
  fallbackUrl: string;
  width?: number;
  height?: number;
};

const FALLBACK_URL = "/travel-photo-fallback.jpg";
const CACHE_TTL_MS = 1000 * 60 * 60 * 12;
const REQUEST_TIMEOUT_MS = 6500;
const cache = new Map<string, { expiresAt: number; photos: PlaceImage[] }>();
const pending = new Map<string, Promise<PlaceImage[]>>();

const SPELLING_FIXES: Array<[RegExp, string]> = [
  [/\b(sesk|iskon|isckon|iscon|iskcon)\b/gi, "ISKCON"],
  [/\bmandir\b/gi, "Temple"],
  [/\bmasjid\b/gi, "Mosque"],
  [/\b(qila|killa)\b/gi, "Fort"],
];

const REQUEST_WORDS =
  /\b(show|give|find|display|send|want|need|see|me|us|an?|the|some|real|best|great|beautiful|hd|high[- ]quality|photo(?:graph)?s?|pictures?|images?|pics?|of|please|can|could|you)\b/gi;
const PLACE_TYPE_WORDS = new Set([
  "temple", "mandir", "mosque", "masjid", "church", "cathedral", "fort", "palace",
  "hotel", "restaurant", "museum", "park", "beach", "lake", "mountain", "waterfall",
]);
const GENERIC_WORDS = new Set([
  "tourism", "travel", "photography", "scenic", "building", "exterior", "facade", "view",
  "wildlife", "nature", "underwater", "actual", "verified", "official", "location",
]);

function normalizeEntity(value: string) {
  let normalized = value.replace(/[?!.,;:]+/g, " ").replace(REQUEST_WORDS, " ");
  for (const [pattern, replacement] of SPELLING_FIXES) normalized = normalized.replace(pattern, replacement);
  return normalized.replace(/\s+/g, " ").trim().slice(0, 160);
}

function meaningfulTokens(value: string) {
  return normalizeEntity(value)
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length > 2 && !GENERIC_WORDS.has(token) && !PLACE_TYPE_WORDS.has(token));
}

function isWildlifeOrNature(value: string) {
  return /\b(whale|dolphin|shark|tiger|lion|elephant|leopard|bear|bird|wildlife|animal|nature|reef|ocean|forest|waterfall|mountain)\b/i.test(value);
}

function broaderScope(entity: string, country?: string) {
  if (isWildlifeOrNature(entity)) {
    return /\bwhale\b/i.test(entity) ? "ocean wildlife" : "wildlife nature";
  }
  const words = normalizeEntity(entity).split(" ");
  const placeTypeIndex = words.findIndex((word) => PLACE_TYPE_WORDS.has(word.toLowerCase()));
  const tail = placeTypeIndex >= 0 ? words.slice(placeTypeIndex + 1) : words.slice(-2);
  const localScope = tail.join(" ").trim();
  if (localScope && localScope.toLowerCase() !== country?.trim().toLowerCase()) return localScope;
  return normalizeEntity(country ?? "") || localScope || entity;
}

function fallback(entity: string): PlaceImage {
  return {
    url: FALLBACK_URL,
    fallbackUrl: FALLBACK_URL,
    title: `${entity} travel inspiration`,
    credit: "Wayfare scenic fallback · not the requested landmark",
    matchLevel: "fallback",
    width: 1600,
    height: 1067,
  };
}

async function fetchWithTimeout(input: RequestInfo | URL, init: RequestInit = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    return await fetch(input, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function validRemoteUrl(value?: string) {
  if (!value) return undefined;
  try {
    const url = new URL(value.startsWith("//") ? `https:${value}` : value);
    return url.protocol === "https:" && !/\.svg($|\?)/i.test(url.href) ? url.href : undefined;
  } catch {
    return undefined;
  }
}

function exactTitleMatch(entity: string, title: string) {
  const requested = meaningfulTokens(entity);
  if (!requested.length) return true;
  const candidate = title.toLowerCase();
  const matched = requested.filter((token) => candidate.includes(token));
  return requested.length <= 2 ? matched.length === requested.length : matched.length >= 2;
}

function uniqueHighQuality(photos: PlaceImage[], limit: number) {
  const seen = new Set<string>();
  return photos.filter((photo) => {
    if (seen.has(photo.url)) return false;
    seen.add(photo.url);
    if (photo.width && photo.height && (photo.width < 1000 || photo.height < 600)) return false;
    return true;
  }).slice(0, limit);
}

async function googlePlacesPhotos(entity: string, country?: string): Promise<PlaceImage[]> {
  if (isWildlifeOrNature(entity)) return [];
  const lovableApiKey = process.env["LOVABLE_API_KEY"];
  const mapsApiKey = process.env["GOOGLE_MAPS_API_KEY"];
  if (!lovableApiKey || !mapsApiKey) return [];
  const query = [entity, country].filter(Boolean).join(", ");
  const response = await fetchWithTimeout(
    "https://connector-gateway.lovable.dev/google_maps/places/v1/places:searchText",
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${lovableApiKey}`,
        "X-Connection-Api-Key": mapsApiKey,
        "Content-Type": "application/json",
        "X-Goog-FieldMask": "places.displayName,places.formattedAddress,places.photos",
      },
      body: JSON.stringify({ textQuery: query, maxResultCount: 3 }),
    },
  );
  if (!response.ok) return [];
  const data = (await response.json()) as {
    places?: Array<{
      displayName?: { text?: string };
      formattedAddress?: string;
      photos?: Array<{
        name?: string;
        widthPx?: number;
        heightPx?: number;
        authorAttributions?: Array<{ displayName?: string }>;
      }>;
    }>;
  };
  const place = (data.places ?? []).find((candidate) => {
    const identity = `${candidate.displayName?.text ?? ""} ${candidate.formattedAddress ?? ""}`;
    return exactTitleMatch(entity, identity);
  });
  if (!place) return [];
  const photos = [...(place.photos ?? [])]
    .sort((a, b) => (b.widthPx ?? 0) * (b.heightPx ?? 0) - (a.widthPx ?? 0) * (a.heightPx ?? 0))
    .slice(0, 6);
  const settled = await Promise.allSettled(photos.map(async (photo) => {
    if (!photo.name) return null;
    const media = await fetchWithTimeout(
      `https://connector-gateway.lovable.dev/google_maps/places/v1/${photo.name}/media?maxWidthPx=2400&skipHttpRedirect=true`,
      { headers: { Authorization: `Bearer ${lovableApiKey}`, "X-Connection-Api-Key": mapsApiKey } },
    );
    if (!media.ok) return null;
    const payload = (await media.json()) as { photoUri?: string };
    const url = validRemoteUrl(payload.photoUri);
    if (!url) return null;
    const author = photo.authorAttributions?.[0]?.displayName;
    return {
      url,
      fallbackUrl: FALLBACK_URL,
      title: place.displayName?.text || entity,
      credit: author ? `Google Places · ${author}` : "Google Places",
      matchLevel: "exact" as const,
      width: photo.widthPx,
      height: photo.heightPx,
    };
  }));
  return settled.flatMap((result) => result.status === "fulfilled" && result.value ? [result.value] : []);
}

async function unsplashPhotos(query: string, entity: string, matchLevel: "exact" | "broad") {
  const accessKey = process.env["UNSPLASH_ACCESS_KEY"];
  if (!accessKey) return [];
  const url = new URL("https://api.unsplash.com/search/photos");
  url.search = new URLSearchParams({ query, per_page: "12", orientation: "landscape", content_filter: "high" }).toString();
  const response = await fetchWithTimeout(url, { headers: { Authorization: `Client-ID ${accessKey}` } });
  if (!response.ok) return [];
  const data = (await response.json()) as { results?: Array<{ alt_description?: string; description?: string; width?: number; height?: number; urls?: { raw?: string; regular?: string }; user?: { name?: string } }> };
  return (data.results ?? []).flatMap((item) => {
    const title = item.alt_description || item.description || entity;
    const raw = validRemoteUrl(item.urls?.raw ?? item.urls?.regular);
    if (!raw || (matchLevel === "exact" && !exactTitleMatch(entity, title))) return [];
    const imageUrl = new URL(raw);
    imageUrl.searchParams.set("auto", "format");
    imageUrl.searchParams.set("fit", "crop");
    imageUrl.searchParams.set("w", "1800");
    imageUrl.searchParams.set("q", "88");
    return [{ url: imageUrl.href, fallbackUrl: FALLBACK_URL, title, credit: `Unsplash · ${item.user?.name || "photographer"}`, matchLevel, width: item.width, height: item.height } satisfies PlaceImage];
  });
}

async function pexelsPhotos(query: string, entity: string, matchLevel: "exact" | "broad") {
  const apiKey = process.env["PEXELS_API_KEY"];
  if (!apiKey) return [];
  const url = new URL("https://api.pexels.com/v1/search");
  url.search = new URLSearchParams({ query, per_page: "12", orientation: "landscape", size: "large" }).toString();
  const response = await fetchWithTimeout(url, { headers: { Authorization: apiKey } });
  if (!response.ok) return [];
  const data = (await response.json()) as { photos?: Array<{ alt?: string; width?: number; height?: number; photographer?: string; src?: { large2x?: string; landscape?: string } }> };
  return (data.photos ?? []).flatMap((item) => {
    const title = item.alt || entity;
    const url = validRemoteUrl(item.src?.large2x ?? item.src?.landscape);
    if (!url || (matchLevel === "exact" && !exactTitleMatch(entity, title))) return [];
    return [{ url, fallbackUrl: FALLBACK_URL, title, credit: `Pexels · ${item.photographer || "photographer"}`, matchLevel, width: item.width, height: item.height } satisfies PlaceImage];
  });
}

async function openversePhotos(query: string, entity: string, matchLevel: "exact" | "broad") {
  const url = new URL("https://api.openverse.engineering/v1/images/");
  url.search = new URLSearchParams({ q: `"${query}"`, page_size: "20", mature: "false" }).toString();
  const response = await fetchWithTimeout(url, { headers: { Accept: "application/json" } });
  if (!response.ok) return [];
  const data = (await response.json()) as { results?: Array<{ title?: string; url?: string; thumbnail?: string; creator?: string; width?: number; height?: number }> };
  return (data.results ?? []).flatMap((item) => {
    const title = item.title || entity;
    const url = validRemoteUrl(item.url ?? item.thumbnail);
    if (!url || (matchLevel === "exact" && !exactTitleMatch(entity, title))) return [];
    return [{ url, fallbackUrl: FALLBACK_URL, title, credit: `Openverse · ${item.creator || "public contributor"}`, matchLevel, width: item.width, height: item.height } satisfies PlaceImage];
  });
}

async function providerSearch(entity: string, country: string | undefined, matchLevel: "exact" | "broad") {
  const scope = matchLevel === "exact" ? entity : broaderScope(entity, country);
  const query = matchLevel === "exact"
    ? `${entity} ${country || ""} tourism photography`.trim()
    : `${scope} travel scenic`;
  const settled = await Promise.allSettled([
    googlePlacesPhotos(entity, country),
    unsplashPhotos(query, entity, matchLevel),
    pexelsPhotos(query, entity, matchLevel),
    openversePhotos(query, entity, matchLevel),
  ]);
  const photos = settled.flatMap((result) => result.status === "fulfilled" ? result.value : []);
  const ordered = [...photos.filter((photo) => photo.credit.startsWith("Google Places")), ...photos.filter((photo) => !photo.credit.startsWith("Google Places"))];
  return uniqueHighQuality(ordered, 6);
}

export async function getPlaceImages(locationName: string, country?: string): Promise<PlaceImage[]> {
  const entity = normalizeEntity(locationName) || "scenic travel";
  const normalizedCountry = country ? normalizeEntity(country) : undefined;
  const key = `${entity.toLowerCase()}|${normalizedCountry?.toLowerCase() ?? ""}`;
  const cached = cache.get(key);
  if (cached && cached.expiresAt > Date.now()) return cached.photos;
  const inflight = pending.get(key);
  if (inflight) return inflight;

  const task = (async () => {
    try {
      const exact = await providerSearch(entity, normalizedCountry, "exact");
      if (exact.length) return exact;
      const broad = await providerSearch(entity, normalizedCountry, "broad");
      if (broad.length) return broad;
    } catch {
      // Provider failures always resolve to the bundled, renderable scenic photo.
    }
    return [fallback(entity)];
  })();
  pending.set(key, task);
  try {
    const photos = await task;
    cache.set(key, { expiresAt: Date.now() + CACHE_TTL_MS, photos });
    return photos;
  } finally {
    pending.delete(key);
  }
}

export async function getPlaceImage(
  locationName: string,
  country?: string,
): Promise<{ url: string; credit: string }> {
  const [photo] = await getPlaceImages(locationName, country);
  return photo ? { url: photo.url, credit: photo.credit } : { url: FALLBACK_URL, credit: "Wayfare scenic fallback" };
}