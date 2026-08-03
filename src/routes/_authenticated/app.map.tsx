import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { ArrowLeft, LocateFixed, MapPin, Search } from "lucide-react";
import { Button } from "@/components/ui/button";

type Place = {
  name: string;
  subtitle: string;
  coordinates: [number, number];
};

const FEATURED_PLACES: Place[] = [
  { name: "Lauterbrunnen", subtitle: "Swiss Alps", coordinates: [7.9081, 46.5935] },
  { name: "Lofoten", subtitle: "Norway", coordinates: [13.5527, 68.208] },
  { name: "Jaipur", subtitle: "India", coordinates: [75.7873, 26.9124] },
  { name: "Seville", subtitle: "Spain", coordinates: [-5.9845, 37.3891] },
];

export const Route = createFileRoute("/_authenticated/app/map")({
  head: () => ({
    meta: [
      { title: "Explore Travel Map | Wayfare AI" },
      { name: "description", content: "Explore destinations worldwide on Wayfare's interactive travel map." },
      { property: "og:title", content: "Explore Travel Map | Wayfare AI" },
      { property: "og:description", content: "Explore destinations worldwide on Wayfare's interactive travel map." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: TravelMap,
});

function TravelMap() {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<import("maplibre-gl").Map | null>(null);
  const markerRef = useRef<import("maplibre-gl").Marker | null>(null);
  const [query, setQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [message, setMessage] = useState("Tap a place or search anywhere");

  useEffect(() => {
    let cancelled = false;
    void import("maplibre-gl").then((maplibregl) => {
      if (cancelled || !containerRef.current) return;
      const map = new maplibregl.Map({
        container: containerRef.current,
        style: "https://tiles.openfreemap.org/styles/liberty",
        center: [10, 28],
        zoom: 1.4,
        attributionControl: false,
      });
      map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), "top-right");
      map.addControl(new maplibregl.AttributionControl({ compact: true }), "bottom-right");
      mapRef.current = map;
    });
    return () => {
      cancelled = true;
      mapRef.current?.remove();
      mapRef.current = null;
    };
  }, []);

  async function showPlace(place: Place) {
    const map = mapRef.current;
    if (!map) return;
    const maplibregl = await import("maplibre-gl");
    markerRef.current?.remove();
    markerRef.current = new maplibregl.Marker({ color: "var(--accent)" })
      .setLngLat(place.coordinates)
      .setPopup(new maplibregl.Popup({ offset: 24 }).setHTML(`<strong>${place.name}</strong><br>${place.subtitle}`))
      .addTo(map);
    markerRef.current.togglePopup();
    map.flyTo({ center: place.coordinates, zoom: 10, duration: 1400 });
    setMessage(`${place.name} · ${place.subtitle}`);
  }

  async function searchPlace() {
    const value = query.trim();
    if (!value || searching) return;
    setSearching(true);
    setMessage("Searching the map…");
    try {
      const response = await fetch(
        `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&q=${encodeURIComponent(value)}`,
        { headers: { Accept: "application/json" } },
      );
      const results = (await response.json()) as Array<{ display_name: string; lat: string; lon: string }>;
      const result = results[0];
      if (!result) {
        setMessage("No matching place found");
        return;
      }
      await showPlace({
        name: result.display_name.split(",")[0] || value,
        subtitle: result.display_name.split(",").slice(1, 3).join(",").trim(),
        coordinates: [Number(result.lon), Number(result.lat)],
      });
    } catch {
      setMessage("Map search is temporarily unavailable");
    } finally {
      setSearching(false);
    }
  }

  function locateMe() {
    if (!navigator.geolocation) {
      setMessage("Location is not available on this device");
      return;
    }
    setMessage("Finding your location…");
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => void showPlace({ name: "You are here", subtitle: "Current location", coordinates: [coords.longitude, coords.latitude] }),
      () => setMessage("Allow location access to find yourself on the map"),
      { enableHighAccuracy: true, timeout: 10000 },
    );
  }

  return (
    <main className="relative h-[calc(100dvh-5rem)] overflow-hidden bg-muted">
      <div ref={containerRef} className="absolute inset-0" aria-label="Interactive world travel map" />

      <header className="absolute inset-x-0 top-0 z-10 bg-gradient-to-b from-foreground/70 to-transparent px-4 pb-10 pt-[max(1rem,env(safe-area-inset-top))]">
        <div className="mx-auto flex max-w-2xl items-center gap-3">
          <Button asChild size="icon" variant="secondary" className="shrink-0 rounded-full bg-card/95 shadow-lg">
            <Link to="/app" aria-label="Back to Explore"><ArrowLeft /></Link>
          </Button>
          <form
            className="flex min-w-0 flex-1 items-center rounded-full bg-card/95 p-1.5 pl-4 shadow-xl backdrop-blur"
            onSubmit={(event) => { event.preventDefault(); void searchPlace(); }}
          >
            <Search className="h-4 w-4 shrink-0 text-muted-foreground" />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search a city, beach or landmark"
              className="min-w-0 flex-1 bg-transparent px-3 text-sm outline-none placeholder:text-muted-foreground"
            />
            <Button type="submit" size="sm" disabled={!query.trim() || searching} className="rounded-full">
              {searching ? "Finding…" : "Go"}
            </Button>
          </form>
          <Button type="button" size="icon" variant="secondary" onClick={locateMe} className="shrink-0 rounded-full bg-card/95 shadow-lg" aria-label="Show my location">
            <LocateFixed />
          </Button>
        </div>
      </header>

      <section className="absolute inset-x-0 bottom-3 z-10 mx-auto max-w-2xl px-4">
        <div className="rounded-2xl border border-card/50 bg-card/95 p-3 shadow-2xl backdrop-blur-xl">
          <div className="mb-3 flex items-center gap-2 px-1 text-xs font-medium text-muted-foreground">
            <MapPin className="h-3.5 w-3.5 text-accent" /> {message}
          </div>
          <div className="flex gap-2 overflow-x-auto pb-1">
            {FEATURED_PLACES.map((place) => (
              <Button key={place.name} type="button" variant="outline" onClick={() => void showPlace(place)} className="h-auto shrink-0 flex-col items-start gap-0 rounded-xl px-3 py-2">
                <span className="text-xs font-semibold">{place.name}</span>
                <span className="text-[10px] font-normal text-muted-foreground">{place.subtitle}</span>
              </Button>
            ))}
          </div>
        </div>
      </section>
    </main>
  );
}