// AI agent. The loop is in runAgent():
//   1. Give Gemini a goal and a list of tools.
//   2. Gemini picks a tool, our code runs it, and Gemini gets the result.
//   3. Repeat until Gemini writes its final answer.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.6";
import { z } from "https://esm.sh/zod@3.23.8";
import { askGemini, type Message } from "./gemini.ts";
import { ACTION_TOOLS, checkNumbers, READ_TOOLS, type Run, runTool } from "./tools.ts";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const MAX_TURNS = 8;

const requestSchema = z.object({
  business_id: z.string().uuid(),
  question: z.string().trim().min(3).max(300).optional(), // no question = do the daily work
});

const DAILY_WORK = `Do today's work:
1. Check what to prepare tomorrow. Notify the restaurant with the weekday and the top 3 dishes with their "prepare" quantity.
2. Find the missing customers and write a message for each of them.
Then write a 2 sentence summary of what you did.`;

function getRules() {
  const next7Days = [0, 1, 2, 3, 4, 5, 6, 7].map((days) =>
    new Date(Date.now() + days * 86_400_000).toLocaleDateString("en-CA", { timeZone: "Asia/Karachi", weekday: "long", year: "numeric", month: "2-digit", day: "2-digit" })
  );
  return `You are the AI agent of a restaurant. Dates: today is ${next7Days[0]}, then ${next7Days.slice(1).join("; ")}.
- Get every fact and number from the tools. Never calculate or guess a number.
- If the tools cannot answer, say so.
- Write short, simple, plain text without markdown.
- If you are asked a question, answer it directly, in the language of the question.
- Write notifications and summaries in English.
- Only write_customer_message is for customers: use friendly Roman Urdu, invite them back, mention their favourite dish, offer no discount.`;
}

async function runAgent(run: Run, question?: string) {
  const rules = getRules();
  const goal = question ?? DAILY_WORK;
  const tools = question ? READ_TOOLS : [...READ_TOOLS, ...ACTION_TOOLS]; // a question can only read
  const chat: Message[] = [{ role: "user", parts: [{ text: goal }] }];
  const steps = [];
  run.facts = rules + goal;

  for (let turn = 0; turn < MAX_TURNS; turn++) {
    const reply = await askGemini(rules, chat, tools);
    chat.push(reply);
    const calls = reply.parts.flatMap((part) => part.functionCall ?? []);

    // No tool picked: this is the final answer.
    if (calls.length === 0) {
      const answer = reply.parts.map((part) => part.text ?? "").join("");
      try {
        checkNumbers(answer, run.facts);
        return { answer: showNames(answer, run.customers), steps, messages: run.messages };
      } catch (err) {
        chat.push({ role: "user", parts: [{ text: (err as Error).message }] });
        continue;
      }
    }

    // Run every tool Gemini picked and send the results back.
    const results = [];
    for (const { id, name, args = {} } of calls) {
      let result: unknown;
      try {
        if (!tools.some((tool) => tool.name === name)) throw new Error("This tool is not allowed");
        result = await runTool(name, args, run);
        run.facts += JSON.stringify(result);
      } catch (err) {
        result = `Error: ${(err as Error).message}`; // Gemini reads the error and corrects itself
      }
      steps.push({ tool: name, args, result });
      results.push({ functionResponse: { id, name, response: { result } } });
    }
    chat.push({ role: "user", parts: results });
  }
  throw new Error("The agent could not finish. Please try again.");
}

function showNames(answer: string, customers: string[]) {
  return customers.reduce((text, name, i) => text.replaceAll(`Customer ${i + 1}`, () => name), answer);
}

function respond(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS_HEADERS, "Content-Type": "application/json" } });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS_HEADERS });

  const input = requestSchema.safeParse(await req.json().catch(() => null));
  if (!input.success) return respond({ error: "Please write a question of 3 to 300 characters." }, 400);
  const { business_id: businessId, question } = input.data;

  // Security: is this person logged in, and is this their restaurant?
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const token = (req.headers.get("Authorization") ?? "").replace("Bearer ", "");
  const { data: login } = await db.auth.getUser(token);
  if (!login.user) return respond({ error: "Please log in." }, 401);
  const { data: isMember } = await db.rpc("is_business_member", { _user_id: login.user.id, _business_id: businessId });
  if (!isMember) return respond({ error: "This is not your restaurant." }, 403);

  // At most 20 runs in 10 minutes, to protect the Gemini quota.
  const { data: allowed } = await db.rpc("check_rate_limit", { p_bucket_key: `ai_agent:${businessId}`, p_max_hits: 20, p_window_seconds: 600 });
  if (!allowed) return respond({ error: "Too many runs. Please wait a few minutes." }, 429);

  try {
    return respond(await runAgent({ db, businessId, customers: [], facts: "", messages: [] }, question));
  } catch (err) {
    console.error("ai-agent:", err);
    return respond({ error: (err as Error).message }, 500);
  }
});
