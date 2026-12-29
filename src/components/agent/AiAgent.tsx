// The AI Agent page of the dashboard. It calls the ai-agent edge function
// and shows what came back: the steps, the answer and the customer messages.
import { useState, type FormEvent } from "react";
import { CheckCircle, Loader2, MessageCircle, Sparkles, TriangleAlert } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";

interface Step { tool: string; args: Record<string, string>; result: string | Record<string, string | number>[] }
interface AgentResult { answer: string; steps: Step[]; messages: { customer: string; text: string }[] }

const STEP_LABELS: Record<string, string> = {
  get_forecast: "Calculated how much to prepare (8-week average + 10%)",
  get_weekly_sales: "Compared this week's sales with last week",
  find_missing_customers: "Looked for customers who stopped coming",
  notify_restaurant: "Sent a notification to the restaurant",
  write_customer_message: "Wrote a message for a customer",
};

const EXAMPLES = ["Is hafte kya kam bika?", "Sunday ke liye kitne burger tayyar karun?"];

export function AiAgent({ business }: { business: { id: string; slug: string } }) {
  const [working, setWorking] = useState(false);
  const [question, setQuestion] = useState("");
  const [result, setResult] = useState<AgentResult | null>(null);

  // No question = the agent does its daily work.
  async function runAgent(ask?: string) {
    setWorking(true);
    setResult(null);
    const { data, error } = await supabase.functions.invoke("ai-agent", { body: { business_id: business.id, question: ask } });
    if (error) {
      const reply = await error.context?.json?.().catch(() => null);
      toast.error(reply?.error ?? "The agent could not be reached. Please try again.");
    } else {
      setResult(data);
    }
    setWorking(false);
  }

  function submitQuestion(e: FormEvent) {
    e.preventDefault();
    runAgent(question);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center gap-4">
        <div className="flex-1">
          <h1 className="font-display text-3xl font-bold">AI Agent</h1>
          <p className="text-muted-foreground mt-1">Plans tomorrow's prep, notifies you, and writes to customers who stopped coming.</p>
        </div>
        <Button size="lg" onClick={() => runAgent()} disabled={working}>
          <Sparkles className="w-4 h-4 mr-2" /> Run agent
        </Button>
      </div>

      <Card><CardContent className="p-6">
        <form onSubmit={submitQuestion} className="flex gap-2">
          <Input value={question} onChange={(e) => setQuestion(e.target.value)} minLength={3} maxLength={300} required
            placeholder="Ask about your sales or customers" aria-label="Question for the agent" />
          <Button type="submit" variant="outline" disabled={working}>Ask</Button>
        </form>
        <div className="flex flex-wrap gap-2 mt-3">
          {EXAMPLES.map((example) => (
            <Button key={example} size="sm" variant="secondary" disabled={working} onClick={() => { setQuestion(example); runAgent(example); }}>{example}</Button>
          ))}
        </div>
      </CardContent></Card>

      {working && (
        <p className="flex items-center gap-2 text-muted-foreground" role="status">
          <Loader2 className="w-4 h-4 animate-spin" /> The agent is working. This takes about 10 seconds.
        </p>
      )}

      {result && (
        <>
          <Card><CardContent className="p-6">
            <h2 className="font-display text-lg font-semibold mb-2">Answer</h2>
            <p className="whitespace-pre-line">{result.answer}</p>
          </CardContent></Card>

          {result.messages.length > 0 && (
            <Card><CardContent className="p-6">
              <h2 className="font-display text-lg font-semibold">Messages for customers</h2>
              <p className="text-sm text-muted-foreground mt-0.5">Written by the agent. Nothing is sent until you press the button.</p>
              <ul className="divide-y">
                {result.messages.map((m) => (
                  <li key={m.customer} className="py-4">
                    <strong>{m.customer}</strong>
                    <p className="mt-1 mb-2">{m.text}</p>
                    <Button size="sm" variant="outline" asChild>
                      <a href={`https://wa.me/?text=${encodeURIComponent(`${m.text}\n${window.location.origin}/${business.slug}`)}`} target="_blank" rel="noreferrer">
                        <MessageCircle className="w-4 h-4 mr-1.5" /> Send on WhatsApp
                      </a>
                    </Button>
                  </li>
                ))}
              </ul>
            </CardContent></Card>
          )}

          <Card><CardContent className="p-6">
            <h2 className="font-display text-lg font-semibold">How the agent worked</h2>
            <p className="text-sm text-muted-foreground mt-0.5 mb-2">Gemini chose these tools itself. Open one to see the data.</p>
            <ol className="divide-y">
              {result.steps.map((step, i) => <StepRow key={i} step={step} number={i + 1} />)}
            </ol>
          </CardContent></Card>
        </>
      )}
    </div>
  );
}

function StepRow({ step, number }: { step: Step; number: number }) {
  const { tool, args, result } = step;
  const failed = typeof result === "string" && result.startsWith("Error");
  const Icon = failed ? TriangleAlert : CheckCircle;
  return (
    <li className="py-3">
      <details>
        <summary className="cursor-pointer text-sm font-medium">
          <Icon className={`inline w-4 h-4 mr-2 ${failed ? "text-destructive" : "text-secondary"}`} />
          {number}. {STEP_LABELS[tool] ?? tool} <code className="text-xs text-muted-foreground">{tool}</code>
        </summary>
        <div className="mt-3 rounded-xl bg-muted/60 p-4 text-sm overflow-x-auto">
          {Object.entries(args).map(([name, value]) => <p key={name}><span className="text-muted-foreground">{name}:</span> {value}</p>)}
          {typeof result === "string" ? <p>{result}</p> : <ResultTable rows={result} />}
        </div>
      </details>
    </li>
  );
}

function ResultTable({ rows }: { rows: Record<string, string | number>[] }) {
  if (rows.length === 0) return <p>Nothing found.</p>;
  const columns = Object.keys(rows[0]);
  return (
    <table className="w-full mt-2">
      <thead><tr>{columns.map((c) => <th key={c} className="text-left font-medium text-muted-foreground pr-3 pb-1">{c.replaceAll("_", " ")}</th>)}</tr></thead>
      <tbody>{rows.map((row, i) => <tr key={i}>{columns.map((c) => <td key={c} className="pr-3 py-1">{row[c]}</td>)}</tr>)}</tbody>
    </table>
  );
}
