import { normalizeStrategy, type StrategySpec } from "@/lib/quant";

export const runtime = "edge";

const schema = {
  type: "object",
  additionalProperties: false,
  required: [
    "name", "universe", "fastMa", "slowMa", "volumeRatio", "maxPositions",
    "stopLossPct", "takeProfitPct", "rebalance", "commissionBps",
    "slippageBps", "initialCapital", "rationale", "assumptions",
  ],
  properties: {
    name: { type: "string" },
    universe: { type: "string", enum: ["demo_a_share", "large_cap", "growth"] },
    fastMa: { type: "integer", minimum: 3, maximum: 60 },
    slowMa: { type: "integer", minimum: 6, maximum: 180 },
    volumeRatio: { type: "number", minimum: 0.5, maximum: 5 },
    maxPositions: { type: "integer", minimum: 1, maximum: 6 },
    stopLossPct: { type: "number", minimum: 1, maximum: 30 },
    takeProfitPct: { type: "number", minimum: 2, maximum: 100 },
    rebalance: { type: "string", enum: ["daily", "weekly"] },
    commissionBps: { type: "number", minimum: 0, maximum: 30 },
    slippageBps: { type: "number", minimum: 0, maximum: 100 },
    initialCapital: { type: "number", minimum: 100000, maximum: 100000000 },
    rationale: { type: "string" },
    assumptions: { type: "array", items: { type: "string" }, maxItems: 6 },
  },
};

function extractOutputText(data: {
  output?: Array<{ content?: Array<{ type?: string; text?: string }> }>;
}): string | null {
  for (const item of data.output ?? []) {
    for (const content of item.content ?? []) {
      if (content.type === "output_text" && content.text) return content.text;
    }
  }
  return null;
}

export async function POST(request: Request) {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    return Response.json({ error: "OPENAI_API_KEY is not configured" }, { status: 503 });
  }
  const body = await request.json() as { query?: string };
  const query = body.query?.trim();
  if (!query || query.length > 1200) {
    return Response.json({ error: "Invalid strategy description" }, { status: 400 });
  }

  const response = await fetch("https://api.openai.com/v1/responses", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: process.env.OPENAI_MODEL || "gpt-5.6-luna",
      reasoning: { effort: "low" },
      input: [
        {
          role: "system",
          content:
            "Convert the user's Chinese quantitative strategy idea into the supplied bounded DSL. " +
            "Never invent unsupported indicators or arbitrary code. Use conservative defaults when details are missing. " +
            "The engine is daily-only, long-only, and executes signals at the next trading day's open. " +
            "Explain assumptions explicitly and do not claim expected profits.",
        },
        { role: "user", content: query },
      ],
      text: {
        format: {
          type: "json_schema",
          name: "quant_strategy_spec",
          strict: true,
          schema,
        },
      },
    }),
  });

  if (!response.ok) {
    const errorText = await response.text();
    return Response.json({ error: "Model request failed", detail: errorText.slice(0, 500) }, { status: 502 });
  }
  const data = await response.json();
  const outputText = extractOutputText(data);
  if (!outputText) return Response.json({ error: "Model returned no structured output" }, { status: 502 });
  const strategy = normalizeStrategy(JSON.parse(outputText) as Partial<StrategySpec>);
  return Response.json({ strategy, source: "openai" });
}

