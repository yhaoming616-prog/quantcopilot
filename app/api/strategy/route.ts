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

const systemPrompt =
  "Convert the user's Chinese quantitative strategy idea into a JSON object matching the supplied strategy DSL. " +
  "Never invent unsupported indicators or arbitrary code. Use conservative defaults when details are missing. " +
  "The engine is daily-only, long-only, and executes signals at the next trading day's open. " +
  "Explain assumptions explicitly and do not claim expected profits. Return JSON only.";

async function requestDeepSeek(apiKey: string, query: string) {
  const response = await fetch("https://api.deepseek.com/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: process.env.DEEPSEEK_MODEL || "deepseek-v4-flash",
      messages: [
        {
          role: "system",
          content:
            `${systemPrompt}\nJSON schema:\n${JSON.stringify(schema)}\n` +
            `Example JSON:\n${JSON.stringify({
              name: "均线量价策略",
              universe: "demo_a_share",
              fastMa: 10,
              slowMa: 30,
              volumeRatio: 1.5,
              maxPositions: 3,
              stopLossPct: 6,
              takeProfitPct: 18,
              rebalance: "daily",
              commissionBps: 3,
              slippageBps: 5,
              initialCapital: 1000000,
              rationale: "趋势与成交量确认",
              assumptions: ["日线多头策略", "次日开盘成交"],
            })}`,
        },
        { role: "user", content: query },
      ],
      response_format: { type: "json_object" },
      max_tokens: 1400,
      stream: false,
    }),
  });
  if (!response.ok) {
    const detail = await response.text();
    throw new Error(`DeepSeek request failed: ${detail.slice(0, 500)}`);
  }
  const data = await response.json() as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  return data.choices?.[0]?.message?.content ?? null;
}

async function requestOpenAI(apiKey: string, query: string) {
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
        { role: "system", content: systemPrompt },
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
    const detail = await response.text();
    throw new Error(`OpenAI request failed: ${detail.slice(0, 500)}`);
  }
  return extractOutputText(await response.json());
}

export async function POST(request: Request) {
  const deepSeekKey = process.env.DEEPSEEK_API_KEY;
  const openAIKey = process.env.OPENAI_API_KEY;
  if (!deepSeekKey && !openAIKey) {
    return Response.json(
      { error: "DEEPSEEK_API_KEY or OPENAI_API_KEY is not configured" },
      { status: 503 },
    );
  }
  const body = await request.json() as { query?: string };
  const query = body.query?.trim();
  if (!query || query.length > 1200) {
    return Response.json({ error: "Invalid strategy description" }, { status: 400 });
  }

  try {
    const source = deepSeekKey ? "deepseek" : "openai";
    const outputText = deepSeekKey
      ? await requestDeepSeek(deepSeekKey, query)
      : await requestOpenAI(openAIKey!, query);
    if (!outputText) {
      return Response.json({ error: "Model returned no structured output" }, { status: 502 });
    }
    const strategy = normalizeStrategy(JSON.parse(outputText) as Partial<StrategySpec>);
    return Response.json({ strategy, source });
  } catch (error) {
    return Response.json(
      {
        error: "Model request failed",
        detail: error instanceof Error ? error.message : "Unknown provider error",
      },
      { status: 502 },
    );
  }
}
