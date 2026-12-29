// The 5 tools Gemini can use. Gemini only picks a tool; this code does the work.
import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.45.6";

export interface Run {
  db: SupabaseClient;
  businessId: string;
  /** Real names. Gemini only sees "Customer 1", "Customer 2"... */
  customers: string[];
  /** Everything Gemini was told. Numbers it writes must come from here. */
  facts: string;
  /** Messages for customers, waiting for the owner to send them. */
  messages: { customer: string; text: string }[];
}

const text = (description: string) => ({ type: "string", description });

export const READ_TOOLS = [
  {
    name: "get_forecast",
    description: "How many of each dish to prepare on a date, calculated from past sales.",
    parameters: { type: "object", properties: { date: text("YYYY-MM-DD") }, required: ["date"] },
  },
  { name: "get_weekly_sales", description: "How many of each dish sold this week and last week." },
  { name: "find_missing_customers", description: "Regular customers who have not come for more than 14 days, with their favourite dish." },
];

export const ACTION_TOOLS = [
  {
    name: "notify_restaurant",
    description: "Send a notification to the restaurant's dashboard.",
    parameters: { type: "object", properties: { title: text("Short title"), message: text("1 or 2 sentences") }, required: ["title", "message"] },
  },
  {
    name: "write_customer_message",
    description: "Write a WhatsApp message for one missing customer. Write {name} where the name goes.",
    parameters: { type: "object", properties: { customer: text("Example: Customer 1"), message: text("1 or 2 sentences with {name}") }, required: ["customer", "message"] },
  },
];

export async function runTool(name: string, args: Record<string, string>, run: Run): Promise<unknown> {
  const { db, businessId, customers, messages } = run;

  switch (name) {
    case "get_forecast":
      return getData(db.rpc("agent_forecast", { p_business_id: businessId, p_date: args.date }));

    case "get_weekly_sales":
      return getData(db.rpc("agent_weekly_sales", { p_business_id: businessId }));

    case "find_missing_customers": {
      const rows = await getData(db.rpc("agent_missing_customers", { p_business_id: businessId }));
      run.customers = rows.map((row) => row.name);
      return rows.map((row, i) => ({ ...row, name: `Customer ${i + 1}` })); // hide the real name
    }

    case "notify_restaurant":
      checkNumbers(`${args.title} ${args.message}`, run.facts);
      await getData(db.from("notifications").insert({ business_id: businessId, type: "ai_agent", title: args.title, message: args.message }));
      return "Notification sent";

    case "write_customer_message": {
      checkNumbers(args.message, run.facts);
      const customer = customers[Number(args.customer.replace("Customer ", "")) - 1];
      if (!customer) throw new Error("Unknown customer. Use find_missing_customers first.");
      messages.push({ customer, text: args.message.replace("{name}", () => customer) });
      return "Message ready for the owner to send";
    }

    default:
      throw new Error(`There is no tool called ${name}`);
  }
}

/** Stops the LLM from inventing numbers: each one must be in the facts. */
export function checkNumbers(written: string, facts: string) {
  const known = facts.match(/\d+(\.\d+)?/g) ?? [];
  const invented = (written.match(/\d+(\.\d+)?/g) ?? []).filter((number) => !known.includes(number));
  if (invented.length > 0) throw new Error(`Not in the data: ${invented.join(", ")}. Use only numbers from the tools.`);
}

// deno-lint-ignore no-explicit-any
async function getData(query: PromiseLike<{ data: any; error: { message: string } | null }>): Promise<any[]> {
  const { data, error } = await query;
  if (error) {
    console.error("ai-agent database:", error.message);
    throw new Error("The data could not be read");
  }
  return data;
}
