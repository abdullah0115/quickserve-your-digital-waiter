// Sends the conversation to Gemini and returns its reply.
// If one model is busy, the next one is tried.
const MODELS = ["gemini-3.5-flash-lite", "gemini-3.6-flash", "gemini-3.8-flash"];

export interface Part {
  text?: string;
  functionCall?: { id?: string; name: string; args?: Record<string, string> };
  functionResponse?: { id?: string; name: string; response: unknown };
}
export interface Message { role: "user" | "model"; parts: Part[] }

export async function askGemini(rules: string, chat: Message[], tools: unknown[]): Promise<Message> {
  for (const model of MODELS) {
    try {
      const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": Deno.env.get("GEMINI_API_KEY")! },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: rules }] },
          contents: chat,
          tools: [{ functionDeclarations: tools }],
        }),
        signal: AbortSignal.timeout(20_000),
      });
      const reply = (await res.json()).candidates?.[0]?.content;
      if (reply?.parts) return reply;
      console.error(model, "gave no answer, status", res.status);
    } catch (err) {
      console.error(model, "failed:", err);
    }
  }
  throw new Error("Gemini is busy right now. Please try again in a minute.");
}
