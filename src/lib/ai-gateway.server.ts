import { createOpenAI } from "@ai-sdk/openai";

export type OpenAiResponsesGateway = {
  model: ReturnType<ReturnType<typeof createOpenAI>["responses"]>;
};

/**
 * Creates a standard OpenAI provider for the travel coach.
 *
 * Reads `OPENAI_API_KEY` (and optionally `OPENAI_BASE_URL` for any
 * OpenAI-compatible endpoint) from the environment. No proxy-specific
 * headers, run IDs, or proprietary wrappers are involved.
 */
export function createCoachProvider(apiKey?: string): OpenAiResponsesGateway {
  const key = apiKey?.trim();
  if (!key) {
    throw new Error(
      "Missing OPENAI_API_KEY. Add it to your .env file or hosting environment settings.",
    );
  }

  const provider = createOpenAI({
    apiKey: key,
    ...(process.env.OPENAI_BASE_URL ? { baseURL: process.env.OPENAI_BASE_URL } : {}),
  });

  return {
    model: provider.responses(process.env.OPENAI_MODEL || "gpt-4.1"),
  };
}
