import { createFileRoute } from "@tanstack/react-router";
import { createHmac } from "crypto";

function signPrompt(prompt: string, apiKey: string) {
  return createHmac("sha256", apiKey).update(prompt).digest("hex").slice(0, 40);
}

function svgFallback(message: string) {
  const safe = message.replace(
    /[<>&"]/g,
    (char) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;" })[char] ?? char,
  );
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">
    <defs>
      <linearGradient id="bg" x1="0" x2="1" y1="0" y2="1">
        <stop offset="0" stop-color="#f4c66c"/>
        <stop offset="0.55" stop-color="#fff4d7"/>
        <stop offset="1" stop-color="#79c7d4"/>
      </linearGradient>
    </defs>
    <rect width="1024" height="1024" fill="url(#bg)"/>
    <circle cx="824" cy="188" r="92" fill="#fff7d8" opacity="0.92"/>
    <path d="M0 705 C190 595 322 618 512 704 C690 785 820 766 1024 662 L1024 1024 L0 1024 Z" fill="#12324a" opacity="0.78"/>
    <path d="M0 780 C206 690 392 754 552 812 C718 872 850 856 1024 790 L1024 1024 L0 1024 Z" fill="#0f6f78" opacity="0.72"/>
    <text x="512" y="478" text-anchor="middle" font-family="Arial, sans-serif" font-size="42" font-weight="700" fill="#162337">Wayfare image</text>
    <text x="512" y="535" text-anchor="middle" font-family="Arial, sans-serif" font-size="26" fill="#162337">${safe}</text>
  </svg>`;
}

function imageResponseFromSvg(message: string, status = 200) {
  return new Response(svgFallback(message), {
    status,
    headers: {
      "Content-Type": "image/svg+xml; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

export const Route = createFileRoute("/api/travel-image")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const apiKey = process.env["LOVABLE_API_KEY"];
        if (!apiKey) return imageResponseFromSvg("Image service is not configured", 500);

        const url = new URL(request.url);
        const prompt = url.searchParams.get("prompt")?.trim() ?? "";
        const sig = url.searchParams.get("sig")?.trim() ?? "";

        if (!prompt || prompt.length > 900) {
          return imageResponseFromSvg("Image prompt is invalid", 400);
        }
        if (sig !== signPrompt(prompt, apiKey)) {
          return imageResponseFromSvg("Image link is invalid", 401);
        }

        try {
          const response = await fetch("https://ai.gateway.lovable.dev/v1/images/generations", {
            method: "POST",
            headers: {
              Authorization: `Bearer ${apiKey}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              model: "google/gemini-3.1-flash-lite-image",
              contents: [{ role: "user", parts: [{ text: prompt }] }],
              generationConfig: { responseModalities: ["TEXT", "IMAGE"] },
            }),
          });

          if (!response.ok) {
            return imageResponseFromSvg("Could not generate this image", response.status);
          }

          const data = (await response.json()) as { data?: Array<{ b64_json?: string }> };
          const b64 = data.data?.[0]?.b64_json;
          if (!b64) return imageResponseFromSvg("No image was returned", 502);

          const bytes = Uint8Array.from(atob(b64), (char) => char.charCodeAt(0));
          return new Response(bytes, {
            headers: {
              "Content-Type": "image/png",
              "Cache-Control": "public, max-age=604800, immutable",
            },
          });
        } catch {
          return imageResponseFromSvg("Image generation failed", 500);
        }
      },
    },
  },
});
