import { useEffect, useState } from "react";
import fallbackPhoto from "@/assets/norway.jpg";
import { ImageIcon } from "lucide-react";

export type ResolvedPlacePhoto = {
  url: string;
  credit: string;
  title: string;
  matchLevel: "exact" | "broad" | "fallback";
  fallbackUrl: string;
  width?: number;
  height?: number;
};

const SESSION_TTL_MS = 12 * 60 * 60 * 1000;
const inflight = new Map<string, Promise<ResolvedPlacePhoto[]>>();

function cacheKey(locationName: string, country?: string) {
  return `wayfare:place-photos:${locationName.trim().toLowerCase()}|${country?.trim().toLowerCase() ?? ""}`;
}

async function resolvePhotos(locationName: string, country?: string): Promise<ResolvedPlacePhoto[]> {
  const key = cacheKey(locationName, country);
  try {
    const stored = sessionStorage.getItem(key);
    if (stored) {
      const cached = JSON.parse(stored) as { expiresAt: number; photos: ResolvedPlacePhoto[] };
      if (cached.expiresAt > Date.now() && Array.isArray(cached.photos) && cached.photos.length) {
        return cached.photos;
      }
      sessionStorage.removeItem(key);
    }
  } catch {
    // Storage may be unavailable; the request can still resolve normally.
  }

  const existing = inflight.get(key);
  if (existing) return existing;
  const request = (async () => {
    const params = new URLSearchParams({ locationName });
    if (country) params.set("country", country);
    const response = await fetch(`/api/place-images?${params.toString()}`);
    if (!response.ok) throw new Error("Could not load destination photos.");
    const result = (await response.json()) as { photos?: ResolvedPlacePhoto[] };
    const photos = Array.isArray(result.photos) ? result.photos : [];
    if (!photos.length) throw new Error("No destination photos were returned.");
    try {
      sessionStorage.setItem(key, JSON.stringify({ expiresAt: Date.now() + SESSION_TTL_MS, photos }));
    } catch {
      // Quota and private-browsing storage errors do not block image display.
    }
    return photos;
  })();
  inflight.set(key, request);
  try {
    return await request;
  } finally {
    inflight.delete(key);
  }
}

export function ResolvedPlacePhoto({
  locationName,
  country,
  backupSrc,
  className = "",
}: {
  locationName: string;
  country?: string;
  backupSrc?: string;
  className?: string;
}) {
  const [photo, setPhoto] = useState<ResolvedPlacePhoto | null>(null);

  useEffect(() => {
    let active = true;
    resolvePhotos(locationName, country)
      .then((photos) => {
        if (active) setPhoto(photos[0] ?? null);
      })
      .catch(() => {
        if (active) {
          setPhoto({
            url: backupSrc || fallbackPhoto,
            fallbackUrl: fallbackPhoto,
            title: locationName,
            credit: "Wayfare scenic fallback",
            matchLevel: "fallback",
          });
        }
      });
    return () => {
      active = false;
    };
  }, [backupSrc, country, locationName]);

  return (
    <div className={`relative h-full w-full overflow-hidden bg-muted ${className}`}>
      {photo ? (
        <RealPlacePhotoImage photo={photo} alt={photo.title || locationName} />
      ) : (
        <div aria-label="Loading destination photo" className="absolute inset-0 animate-pulse bg-muted" />
      )}
    </div>
  );
}

export function RealPlacePhotoImage({
  photo,
  alt,
  className = "",
}: {
  photo: ResolvedPlacePhoto;
  alt: string;
  className?: string;
}) {
  const [src, setSrc] = useState(photo.url);
  const [loaded, setLoaded] = useState(false);
  const [localFallback, setLocalFallback] = useState(false);
  const credit = photo.matchLevel === "fallback" ? "Scenic travel photo · not an exact match" : photo.credit;

  useEffect(() => {
    setSrc(photo.url);
    setLoaded(false);
    setLocalFallback(false);
  }, [photo.url]);

  function useFallback() {
    if (src !== photo.fallbackUrl) {
      setSrc(photo.fallbackUrl);
      setLoaded(false);
    } else if (src !== fallbackPhoto) {
      setSrc(fallbackPhoto);
      setLoaded(false);
      setLocalFallback(true);
    } else {
      setLoaded(true);
      setLocalFallback(true);
    }
  }

  return (
    <div className="relative h-full w-full overflow-hidden bg-muted">
      {!loaded && <div aria-hidden className="absolute inset-0 z-10 animate-pulse bg-muted" />}
      <img
        src={src}
        alt={alt}
        loading="lazy"
        onLoad={() => setLoaded(true)}
        onError={useFallback}
        className={`h-full w-full object-cover ${className}`}
      />
      {loaded && (
        <span className="absolute bottom-2 right-2 z-20 inline-flex max-w-[85%] items-center gap-1 truncate rounded-sm bg-foreground/75 px-2 py-1 text-[10px] font-medium text-background backdrop-blur-sm">
          {localFallback && <ImageIcon className="h-3 w-3 shrink-0" />}
          <span className="truncate">{credit}</span>
        </span>
      )}
    </div>
  );
}