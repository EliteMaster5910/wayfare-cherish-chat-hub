# Strict real-photo resolution for the travel coach

## What will change
- Remove AI-generated imagery from the coach so landmark, destination, wildlife, and nature requests always use sourced photographs.
- Add one `getPlaceImage(locationName, country?)` resolver that normalizes misspellings and extracts the exact subject before searching.
- Use a strict three-tier flow: exact high-resolution photo search, broader city/region/category search only when exact results are empty, then a stable bundled scenic fallback so the chat never shows a broken or blank image.
- Update the coach instructions so it never writes image URLs itself and must use the verified photo tool for every visual request.
- Replace failed-image and retry states with an automatic fallback image, a loading shimmer, consistent cropping, and visible source credit.
- Cache successful resolutions on the server and in the browser session so repeated requests reuse the same verified result.

## Accuracy and safety
- Exact-place results will be checked against the resolved place name/address and rejected when their titles do not meaningfully match the request.
- Wildlife and nature requests will use exact species/category searches and will never be sent to a place-only provider.
- Broader and generic fallbacks will be labeled honestly; they will not be presented as photographs of the requested landmark.
- Existing AI image generation routes and coach controls will no longer be reachable from the chatbot.

## Technical details
- Create a server-only photo resolver shared by the chat tool and photo endpoint, using configured real-photo providers plus Google Places where appropriate.
- Add bounded request timeouts, URL/content validation, deduplication, quality thresholds, and deterministic cache keys.
- Return structured photo metadata including URL, title, credit, match level, and fallback URL so the UI can recover without another AI request.
- Validate exact landmark, animal, fallback, repeated-query, fullscreen, mobile, and build behavior.
