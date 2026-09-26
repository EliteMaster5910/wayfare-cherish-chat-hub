# Premium live travel assistant and image galleries

## What will change
- Strengthen the assistant so current events, sports results, prices, schedules, weather, and other changing facts are checked against live sources before it answers.
- Trigger visual search automatically for destination recommendations and itineraries, including requests such as a five-day Jaipur plan.
- Return a varied set of real, high-resolution photographs instead of one repeated image. Destination galleries will prioritize distinct tourist spots; wildlife and nature galleries will prioritize authentic editorial-quality photography.
- Keep generated imagery only for explicit create/generate requests. Real places, animals, and natural subjects will use sourced photographs and will never be silently replaced by AI images.
- Replace the single-image card with a polished responsive gallery, including clear captions and an in-app fullscreen viewer.

## Technical details
- Expand the existing image search pipeline to classify place, itinerary, wildlife, and nature requests; query multiple exact subjects; deduplicate results; and return up to six strong matches.
- Use the existing Google Places and open licensed-photo providers, with quality, size, relevance, and duplicate filtering. No external source page needs to open when viewing an image.
- Adjust tool routing so itinerary and visual destination questions perform one gallery search, then continue into the structured itinerary or answer without image loops.
- Preserve bounded retry and error behavior for live lookups and AI requests, and surface safe provider errors in the chat.
- Validate desktop and mobile layouts, image opening, itinerary rendering, and the latest build status.

## Scope note
“National Geographic-style” will be treated as a visual quality target—dramatic, realistic editorial wildlife photography—not as a claim that photographs come from National Geographic.
