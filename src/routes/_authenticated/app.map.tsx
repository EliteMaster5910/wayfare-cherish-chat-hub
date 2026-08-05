import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { ArrowLeft, Car, LocateFixed, MapPin, Search } from "lucide-react";
import { Button } from "@/components/ui/button";

type Place = {
  name: string;
  subtitle: string;
  coordinates: { lat: number; lng: number };
};

const FEATURED_PLACES: Place[] = [
  { name: "Lauterbrunnen", subtitle: "Swiss Alps", coordinates: { lat: 46.5935, lng: 7.9081 } },
  { name: "Lofoten", subtitle: "Norway", coordinates: { lat: 68.208, lng: 13.5527 } },
  { name: "Jaipur", subtitle: "India", coordinates: { lat: 26.9124, lng: 75.7873 } },
  { name: "Seville", subtitle: "Spain", coordinates: { lat: 37.3891, lng: -5.9845 } },
];

type GoogleMap = { setCenter: (point: Place["coordinates"]) => void; setZoom: (zoom: number) => void };
type GoogleMarker = { setMap: (map: GoogleMap | null) => void };
type GoogleMapsApi = {
  Map: new (node: HTMLElement, options: Record<string, unknown>) => GoogleMap;
  Marker: new (options: Record<string, unknown>) => GoogleMarker;
  InfoWindow: new (options: Record<string, unknown>) => { open: (options: Record<string, unknown>) => void };
  importLibrary: (name: string) => Promise<Record<string, new () => HTMLElement>>;
};

declare global {
  interface Window {
    google?: { maps: GoogleMapsApi };
    initWayfareGoogleMap?: () => void;
  }
}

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
  const autocompleteRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<GoogleMap | null>(null);
  const markerRef = useRef<GoogleMarker | null>(null);
  const [query, setQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [message, setMessage] = useState("Search Google Maps or pick a destination");
  const [selectedPlace, setSelectedPlace] = useState<Place | null>(null);
  const [mapReady, setMapReady] = useState(false);

  useEffect(() => {
    const browserKey = import.meta.env.VITE_LOVABLE_CONNECTOR_GOOGLE_MAPS_BROWSER_KEY;
    const trackingId = import.meta.env.VITE_LOVABLE_CONNECTOR_GOOGLE_MAPS_TRACKING_ID;
    let cancelled = false;

    const initialize = async () => {
      if (cancelled || !containerRef.current || !window.google) return;
      const maps = window.google.maps;
      mapRef.current = new maps.Map(containerRef.current, {
        center: { lat: 28, lng: 10 }, zoom: 2, mapTypeControl: true,
        streetViewControl: true, fullscreenControl: true, gestureHandling: "greedy",
      });
      setMapReady(true);

      const places = await maps.importLibrary("places");
      const Autocomplete = places.PlaceAutocompleteElement;
      if (!Autocomplete || !autocompleteRef.current) return;
      const autocomplete = new Autocomplete();
      autocomplete.setAttribute("placeholder", "Search places on Google Maps");
      autocomplete.className = "w-full";
      autocomplete.addEventListener("gmp-select", async (event: Event) => {
        const detail = (event as CustomEvent<{ placePrediction?: { toPlace: () => { fetchFields: (options: Record<string, unknown>) => Promise<void>; displayName?: string; formattedAddress?: string; location?: { lat: () => number; lng: () => number } } } }>).detail;
        const place = detail.placePrediction?.toPlace();
        if (!place) return;
        await place.fetchFields({ fields: ["displayName", "formattedAddress", "location"] });
        if (!place.location) return;
        showPlace({
          name: place.displayName || "Selected place",
          subtitle: place.formattedAddress || "Google Maps",
          coordinates: { lat: place.location.lat(), lng: place.location.lng() },
        });
      });
      autocompleteRef.current.replaceChildren(autocomplete);
    };

    if (!browserKey) {
      setMessage("Google Maps connection is unavailable");
      return;
    }
    if (window.google) void initialize();
    else {
      window.initWayfareGoogleMap = () => void initialize();
      const script = document.createElement("script");
      script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(browserKey)}&libraries=places&loading=async&callback=initWayfareGoogleMap&channel=${encodeURIComponent(trackingId || "wayfare")}`;
      script.async = true;
      script.defer = true;
      document.head.appendChild(script);
    }
    return () => {
      cancelled = true;
      markerRef.current?.setMap(null);
      mapRef.current = null;
      delete window.initWayfareGoogleMap;
    };
  }, []);

  function showPlace(place: Place) {
    const map = mapRef.current;
    const maps = window.google?.maps;
    if (!map || !maps) return;
    markerRef.current?.setMap(null);
    const marker = new maps.Marker({ position: place.coordinates, map, title: place.name });
    markerRef.current = marker;
    new maps.InfoWindow({ content: `<strong>${place.name}</strong><br>${place.subtitle}` }).open({ map, anchor: marker });
    map.setCenter(place.coordinates);
    map.setZoom(13);
    setSelectedPlace(place);
    setMessage(`${place.name} · ${place.subtitle}`);
  }

  async function searchPlace() {
    const value = query.trim();
    if (!value || searching) return;
    setSearching(true);
    setMessage("Searching Google Maps…");
    try {
      const geocoder = new (window.google?.maps as GoogleMapsApi & { Geocoder?: new () => { geocode: (request: Record<string, unknown>) => Promise<{ results: Array<{ formatted_address: string; geometry: { location: { lat: () => number; lng: () => number } } }> }> } }).Geocoder?.();
      if (!geocoder) throw new Error("Google Maps is loading");
      const { results } = await geocoder.geocode({ address: value });
      const result = results[0];
      if (!result) {
        setMessage("No matching place found");
        return;
      }
      showPlace({
        name: result.formatted_address.split(",")[0] || value,
        subtitle: result.formatted_address,
        coordinates: { lat: result.geometry.location.lat(), lng: result.geometry.location.lng() },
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
      <div ref={containerRef} className="absolute inset-0" aria-label="Interactive Google travel map" />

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
            <div ref={autocompleteRef} className="min-w-0 flex-1 px-2" />
            {!mapReady && <span className="px-2 text-xs text-muted-foreground">Loading…</span>}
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
            {selectedPlace && (
              <Button asChild size="sm" className="ml-auto h-7 rounded-full">
                <a href={`https://www.google.com/maps/dir/?api=1&destination=${selectedPlace.coordinates.lat},${selectedPlace.coordinates.lng}`} target="_blank" rel="noreferrer">
                  <Car className="h-3.5 w-3.5" /> Directions
                </a>
              </Button>
            )}
          </div>
          <div className="flex gap-2 overflow-x-auto pb-1">
            {FEATURED_PLACES.map((place) => (
                <Button key={place.name} type="button" variant="outline" onClick={() => showPlace(place)} className="h-auto shrink-0 flex-col items-start gap-0 rounded-xl px-3 py-2">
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