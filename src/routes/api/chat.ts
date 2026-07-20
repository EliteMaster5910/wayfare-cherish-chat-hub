import { createFileRoute } from "@tanstack/react-router";
import { convertToModelMessages, streamText, tool, stepCountIs, type UIMessage } from "ai";
import { z } from "zod";
import { createLovableAiGatewayProvider } from "@/lib/ai-gateway.server";

const SYSTEM_PROMPT = `You are Wayfare, a warm, knowledgeable AI travel coach.
Today's date is ${new Date().toISOString().slice(0, 10)}. Your training data may be older than today — when the user asks about recent events, sports results, news, prices, schedules, or anything time-sensitive, do NOT claim it "hasn't happened yet." Instead: answer with what you know, clearly flag that your info may be outdated, and suggest the user verify with a live source.
Your goal: help the user explore destinations, plan trips, and prep for travel through conversation.

Style:
- Speak like a thoughtful friend who travels constantly. Concise, specific, opinionated.
- Use markdown sparingly: short headings, bullet lists for itineraries, **bold** for key picks.
- Ask one focused follow-up at a time when info is missing (dates, budget, vibe, pace).
- Ground suggestions in the user's stored preferences when relevant.
- Add a one-line caveat for time-sensitive info (hours, prices, recent events) when needed.

When the user wants a trip plan or itinerary, call the propose_itinerary tool with a complete day-by-day plan instead of writing it as plain text. After the tool runs, briefly invite the user to save it or tweak any day.`;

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
          model: gateway("google/gemini-3-flash-preview"),
          system: SYSTEM_PROMPT + prefs,
          messages: await convertToModelMessages(body.messages),
          stopWhen: stepCountIs(8),
          tools: {
            propose_itinerary: tool({
              description:
                "Propose a complete day-by-day trip itinerary based on the conversation. Use whenever the user asks for a plan, trip, or itinerary.",
              inputSchema: z.object({
                title: z.string().describe("Short trip title, e.g. 'Long weekend in Lisbon'"),
                destination: z.string(),
                mood: z.string().optional(),
                pace: z.enum(["relaxed", "balanced", "packed"]).optional(),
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
                        .min(1),
                    }),
                  )
                  .min(1),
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
