# QuickWaiterz AI Agent

An AI agent for restaurants. Gemini picks the tools, our code does the calculations and the work.

Demo: https://quickwaiterz-ai-demo.vercel.app (test site with sample orders)

| File | What it does |
|---|---|
| [`index.ts`](index.ts) | Login checks and the agent loop |
| [`tools.ts`](tools.ts) | The 5 tools and the number check |
| [`gemini.ts`](gemini.ts) | Calls the Gemini API |
| [`ai_agent.sql`](../../migrations/20261229020000_ai_agent.sql) | Forecast, weekly sales and missing customers |
| [`AiAgent.tsx`](../../../src/components/agent/AiAgent.tsx) | The dashboard page |
| [`scripts/ai-test`](../../../scripts/ai-test) | Sample orders and checks, for the test project only |

The Gemini key is a server secret (`GEMINI_API_KEY`) and is not in this repository.
