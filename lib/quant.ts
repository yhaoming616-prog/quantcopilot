import { compileStrategyProgram, type DslDiagnostic, type StrategyProgram } from "./dsl.ts";
import { runResearchAgent, type ResearchAgentReport } from "./research-agent.ts";

export type Universe = "demo_a_share" | "large_cap" | "growth";
export type Rebalance = "daily" | "weekly";

export interface StrategySpec {
  name: string;
  universe: Universe;
  fastMa: number;
  slowMa: number;
  volumeRatio: number;
  maxPositions: number;
  stopLossPct: number;
  takeProfitPct: number;
  rebalance: Rebalance;
  commissionBps: number;
  slippageBps: number;
  initialCapital: number;
  rationale: string;
  assumptions: string[];
}

export interface EquityPoint {
  date: string;
  equity: number;
  benchmark: number;
}

export interface Trade {
  symbol: string;
  name: string;
  entryDate: string;
  exitDate: string;
  entryPrice: number;
  exitPrice: number;
  shares: number;
  pnl: number;
  returnPct: number;
  reason: string;
}

export interface Metrics {
  totalReturn: number;
  annualizedReturn: number;
  maxDrawdown: number;
  sharpe: number;
  volatility: number;
  winRate: number;
  tradeCount: number;
  turnover: number;
  outOfSampleReturn: number;
}

export interface AuditItem {
  status: "pass" | "warn" | "fail";
  title: string;
  detail: string;
}

export interface BacktestStudy {
  strategy: StrategySpec;
  program: StrategyProgram;
  dslDiagnostics: DslDiagnostic[];
  strategyFingerprint: string;
  equity: EquityPoint[];
  trades: Trade[];
  events: BacktestEvent[];
  execution: ExecutionSummary;
  metrics: Metrics;
  audits: AuditItem[];
  sensitivity: Array<{ slowMa: number; totalReturn: number; maxDrawdown: number }>;
  credibilityScore: number;
  narrative: string[];
  agent: ResearchAgentReport;
}

export interface BacktestEvent {
  sequence: number;
  date: string;
  type: "signal" | "order_submitted" | "fill" | "reject" | "risk";
  symbol?: string;
  side?: "buy" | "sell";
  detail: string;
}

export interface ExecutionSummary {
  submittedOrders: number;
  filledOrders: number;
  rejectedOrders: number;
  totalFees: number;
  tPlusOneProtected: number;
}

interface Bar {
  date: string;
  previousClose: number;
  open: number;
  close: number;
  high: number;
  low: number;
  volume: number;
}

interface Asset {
  symbol: string;
  name: string;
  universe: Universe[];
  bars: Bar[];
}

interface Position {
  shares: number;
  entryPrice: number;
  entryDate: string;
  entryIndex: number;
}

interface PendingOrder {
  symbol: string;
  side: "buy" | "sell";
  reason: string;
  signalDate?: string;
  executeIndex?: number;
}

interface SimulationResult {
  strategy: StrategySpec;
  equity: EquityPoint[];
  trades: Trade[];
  metrics: Metrics;
  events: BacktestEvent[];
  execution: ExecutionSummary;
}

const ASSET_DEFS = [
  { symbol: "600101.SH", name: "华辰制造", base: 18, drift: 0.00045, vol: 0.017, phase: 0.2, universes: ["demo_a_share", "large_cap"] },
  { symbol: "000202.SZ", name: "远景消费", base: 12, drift: 0.00022, vol: 0.012, phase: 1.1, universes: ["demo_a_share", "large_cap"] },
  { symbol: "300303.SZ", name: "星河科技", base: 28, drift: 0.00062, vol: 0.025, phase: 2.3, universes: ["demo_a_share", "growth"] },
  { symbol: "688404.SH", name: "瀚海芯片", base: 42, drift: 0.00052, vol: 0.029, phase: 3.4, universes: ["demo_a_share", "growth"] },
  { symbol: "601505.SH", name: "安澜能源", base: 9, drift: 0.00018, vol: 0.014, phase: 4.6, universes: ["demo_a_share", "large_cap"] },
  { symbol: "002606.SZ", name: "云启软件", base: 16, drift: 0.00038, vol: 0.023, phase: 5.5, universes: ["demo_a_share", "growth"] },
] as const;

export const DEFAULT_STRATEGY: StrategySpec = {
  name: "均线放量趋势",
  universe: "demo_a_share",
  fastMa: 10,
  slowMa: 30,
  volumeRatio: 1.15,
  maxPositions: 3,
  stopLossPct: 8,
  takeProfitPct: 22,
  rebalance: "weekly",
  commissionBps: 3,
  slippageBps: 8,
  initialCapital: 1_000_000,
  rationale: "用中短期趋势与成交量确认过滤弱信号，等权持仓并限制单笔损失。",
  assumptions: ["收盘后生成信号，下一交易日开盘成交", "使用合成前复权日线", "不允许融资、做空或同日反转"],
};

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function normalizeStrategy(input: Partial<StrategySpec>): StrategySpec {
  const merged = { ...DEFAULT_STRATEGY, ...input };
  const fastMa = Math.round(clamp(Number(merged.fastMa) || 10, 3, 60));
  const slowMa = Math.round(clamp(Number(merged.slowMa) || 30, fastMa + 3, 180));
  return {
    ...merged,
    fastMa,
    slowMa,
    volumeRatio: clamp(Number(merged.volumeRatio) || 1, 0.5, 5),
    maxPositions: Math.round(clamp(Number(merged.maxPositions) || 3, 1, 6)),
    stopLossPct: clamp(Number(merged.stopLossPct) || 8, 1, 30),
    takeProfitPct: clamp(Number(merged.takeProfitPct) || 22, 2, 100),
    commissionBps: clamp(Number(merged.commissionBps) || 3, 0, 30),
    slippageBps: clamp(Number(merged.slippageBps) || 8, 0, 100),
    initialCapital: clamp(Number(merged.initialCapital) || 1_000_000, 100_000, 100_000_000),
    assumptions: Array.isArray(merged.assumptions) ? merged.assumptions.slice(0, 6) : DEFAULT_STRATEGY.assumptions,
  };
}

export function parseStrategyLocally(query: string): StrategySpec {
  const numbers = [...query.matchAll(/(\d+)\s*日(?:均线|MA)/gi)].map((match) => Number(match[1]));
  const maTokens = [...query.matchAll(/MA\s*(\d+)/gi)].map((match) => Number(match[1]));
  const periods = [...numbers, ...maTokens].filter((value, index, values) => values.indexOf(value) === index);
  const positionMatch = query.match(/(?:最多|持有|选择)\s*(\d+)\s*只/);
  const stopMatch = query.match(/止损[^\d]*(\d+(?:\.\d+)?)\s*%?/);
  const takeMatch = query.match(/止盈[^\d]*(\d+(?:\.\d+)?)\s*%?/);
  const volumeMatch = query.match(/(?:量比|放量)[^\d]*(\d+(?:\.\d+)?)/);
  const lower = query.toLowerCase();
  const sortedPeriods = periods.sort((a, b) => a - b);

  return normalizeStrategy({
    name: query.includes("低波") ? "低波趋势探索" : query.includes("成长") ? "成长趋势探索" : "AI生成趋势策略",
    universe: query.includes("成长") || query.includes("创业板") || query.includes("科创")
      ? "growth"
      : query.includes("大盘") || query.includes("沪深300")
        ? "large_cap"
        : "demo_a_share",
    fastMa: sortedPeriods[0] ?? (lower.includes("短线") ? 5 : 10),
    slowMa: sortedPeriods[1] ?? (lower.includes("短线") ? 20 : 30),
    volumeRatio: volumeMatch ? Number(volumeMatch[1]) : query.includes("放量") ? 1.2 : 1,
    maxPositions: positionMatch ? Number(positionMatch[1]) : 3,
    stopLossPct: stopMatch ? Number(stopMatch[1]) : 8,
    takeProfitPct: takeMatch ? Number(takeMatch[1]) : 22,
    rebalance: query.includes("每日") || query.includes("每天") ? "daily" : "weekly",
    rationale: "本地策略解析器将自然语言约束映射为白名单DSL；所有收益与风险指标均由确定性回测计算。",
    assumptions: [
      "未识别的描述不会转成任意代码",
      "信号使用当日收盘数据，订单延迟到下一交易日开盘",
      "当前使用合成日线，仅用于验证研究流程",
    ],
  });
}

function businessDates(count: number): string[] {
  const dates: string[] = [];
  const date = new Date("2024-01-02T00:00:00Z");
  while (dates.length < count) {
    const day = date.getUTCDay();
    if (day !== 0 && day !== 6) dates.push(date.toISOString().slice(0, 10));
    date.setUTCDate(date.getUTCDate() + 1);
  }
  return dates;
}

function generateAssets(): Asset[] {
  const dates = businessDates(360);
  return ASSET_DEFS.map((definition) => {
    let previousClose = definition.base;
    const bars = dates.map((date, index) => {
      const cyclical = Math.sin(index / 18 + definition.phase) * 0.004;
      const micro = Math.sin(index * 1.71 + definition.phase) * definition.vol * 0.55;
      const regime = index > 115 && index < 185 ? -0.0011 : index > 255 ? 0.00065 : 0;
      const overnight = Math.sin(index * 0.73 + definition.phase) * 0.0032;
      const priorClose = previousClose;
      const open = priorClose * (1 + overnight);
      const close = Math.max(2, priorClose * (1 + definition.drift + cyclical + micro + regime));
      const high = Math.max(open, close) * (1 + Math.abs(micro) * 0.3 + 0.002);
      const low = Math.min(open, close) * (1 - Math.abs(micro) * 0.25 - 0.002);
      const volumeBase = 1_500_000 + definition.phase * 130_000;
      const volume = Math.round(volumeBase * (1 + Math.abs(micro) * 16 + 0.35 * Math.sin(index / 8 + definition.phase)));
      previousClose = close;
      return {
        date,
        previousClose: Number(priorClose.toFixed(2)),
        open: Number(open.toFixed(2)),
        close: Number(close.toFixed(2)),
        high: Number(high.toFixed(2)),
        low: Number(low.toFixed(2)),
        volume,
      };
    });
    return { symbol: definition.symbol, name: definition.name, universe: [...definition.universes] as Universe[], bars };
  });
}

function mean(values: number[]): number {
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0;
}

function standardDeviation(values: number[]): number {
  const average = mean(values);
  return Math.sqrt(mean(values.map((value) => (value - average) ** 2)));
}

function sma(bars: Bar[], endIndex: number, period: number, field: "close" | "volume"): number | null {
  if (endIndex < period - 1) return null;
  return mean(bars.slice(endIndex - period + 1, endIndex + 1).map((bar) => bar[field]));
}

function metricsFromCurve(
  equity: EquityPoint[],
  trades: Trade[],
  tradedNotional: number,
  initialCapital: number,
): Metrics {
  if (equity.length < 2) {
    return { totalReturn: 0, annualizedReturn: 0, maxDrawdown: 0, sharpe: 0, volatility: 0, winRate: 0, tradeCount: 0, turnover: 0, outOfSampleReturn: 0 };
  }
  const returns = equity.slice(1).map((point, index) => point.equity / equity[index].equity - 1);
  const totalReturn = equity.at(-1)!.equity / equity[0].equity - 1;
  const annualizedReturn = (1 + totalReturn) ** (252 / Math.max(1, returns.length)) - 1;
  const volatility = standardDeviation(returns) * Math.sqrt(252);
  const sharpe = volatility > 0 ? mean(returns) * 252 / volatility : 0;
  let peak = equity[0].equity;
  let maxDrawdown = 0;
  equity.forEach((point) => {
    peak = Math.max(peak, point.equity);
    maxDrawdown = Math.min(maxDrawdown, point.equity / peak - 1);
  });
  const split = Math.floor(equity.length * 0.7);
  const outOfSampleReturn = equity.at(-1)!.equity / equity[Math.max(0, split)].equity - 1;
  return {
    totalReturn,
    annualizedReturn,
    maxDrawdown,
    sharpe,
    volatility,
    winRate: trades.length ? trades.filter((trade) => trade.pnl > 0).length / trades.length : 0,
    tradeCount: trades.length,
    turnover: tradedNotional / initialCapital,
    outOfSampleReturn,
  };
}

function simulate(strategyInput: StrategySpec): SimulationResult {
  const strategy = normalizeStrategy(strategyInput);
  const assets = generateAssets().filter((asset) => asset.universe.includes(strategy.universe));
  const dateCount = assets[0].bars.length;
  const positions = new Map<string, Position>();
  const trades: Trade[] = [];
  const pending: PendingOrder[] = [];
  const equity: EquityPoint[] = [];
  const events: BacktestEvent[] = [];
  const execution: ExecutionSummary = { submittedOrders: 0, filledOrders: 0, rejectedOrders: 0, totalFees: 0, tPlusOneProtected: 0 };
  let cash = strategy.initialCapital;
  let tradedNotional = 0;
  const benchmarkStart = mean(assets.map((asset) => asset.bars[0].close));
  const record = (event: Omit<BacktestEvent, "sequence">) => events.push({ ...event, sequence: events.length + 1 });

  for (let index = 1; index < dateCount; index += 1) {
    const date = assets[0].bars[index].date;
    const bySymbol = new Map(assets.map((asset) => [asset.symbol, asset]));

    const orders = pending.splice(0);
    orders.filter((order) => order.side === "sell").forEach((order) => {
      const asset = bySymbol.get(order.symbol);
      const position = positions.get(order.symbol);
      if (!asset || !position) return;
      if (position.entryIndex >= index) {
        execution.tPlusOneProtected += 1;
        execution.rejectedOrders += 1;
        record({ date, type: "reject", symbol: order.symbol, side: "sell", detail: "T+1 约束：当日买入仓位不可卖出" });
        return;
      }
      const limitDown = asset.bars[index].previousClose * 0.9;
      if (asset.bars[index].open <= limitDown) {
        execution.rejectedOrders += 1;
        record({ date, type: "reject", symbol: order.symbol, side: "sell", detail: "跌停开盘，模拟成交失败" });
        return;
      }
      const executionPrice = asset.bars[index].open * (1 - strategy.slippageBps / 10_000);
      const notional = executionPrice * position.shares;
      const fees = notional * (strategy.commissionBps / 10_000 + 0.0005);
      cash += notional - fees;
      tradedNotional += notional;
      execution.filledOrders += 1;
      execution.totalFees += fees;
      record({ date, type: "fill", symbol: order.symbol, side: "sell", detail: `${order.reason}，以开盘价模型成交` });
      trades.push({
        symbol: asset.symbol,
        name: asset.name,
        entryDate: position.entryDate,
        exitDate: date,
        entryPrice: position.entryPrice,
        exitPrice: executionPrice,
        shares: position.shares,
        pnl: (executionPrice - position.entryPrice) * position.shares - fees,
        returnPct: executionPrice / position.entryPrice - 1,
        reason: order.reason,
      });
      positions.delete(order.symbol);
    });

    const openEquity = cash + assets.reduce((sum, asset) => {
      const position = positions.get(asset.symbol);
      return sum + (position ? position.shares * asset.bars[index].open : 0);
    }, 0);
    const slots = Math.max(0, strategy.maxPositions - positions.size);
    orders.filter((order) => order.side === "buy").slice(0, slots).forEach((order) => {
      const asset = bySymbol.get(order.symbol);
      if (!asset || positions.has(order.symbol)) return;
      const limitUp = asset.bars[index].previousClose * 1.1;
      if (asset.bars[index].open >= limitUp) {
        execution.rejectedOrders += 1;
        record({ date, type: "reject", symbol: order.symbol, side: "buy", detail: "涨停开盘，模拟成交失败" });
        return;
      }
      const executionPrice = asset.bars[index].open * (1 + strategy.slippageBps / 10_000);
      const budget = Math.min(cash, openEquity / strategy.maxPositions);
      const shares = Math.floor(budget / executionPrice / 100) * 100;
      if (shares < 100) return;
      const notional = executionPrice * shares;
      const fees = notional * strategy.commissionBps / 10_000;
      if (notional + fees > cash) return;
      cash -= notional + fees;
      tradedNotional += notional;
      execution.filledOrders += 1;
      execution.totalFees += fees;
      positions.set(order.symbol, { shares, entryPrice: executionPrice, entryDate: date, entryIndex: index });
      record({ date, type: "fill", symbol: order.symbol, side: "buy", detail: "次日开盘价模型成交" });
    });

    const closeEquity = cash + assets.reduce((sum, asset) => {
      const position = positions.get(asset.symbol);
      return sum + (position ? position.shares * asset.bars[index].close : 0);
    }, 0);
    const benchmarkLevel = mean(assets.map((asset) => asset.bars[index].close)) / benchmarkStart * strategy.initialCapital;
    equity.push({ date, equity: closeEquity, benchmark: benchmarkLevel });

    const isRebalanceDay = strategy.rebalance === "daily" || new Date(`${date}T00:00:00Z`).getUTCDay() === 5;
    if (!isRebalanceDay) continue;

    positions.forEach((position, symbol) => {
      const asset = bySymbol.get(symbol)!;
      const close = asset.bars[index].close;
      const fast = sma(asset.bars, index, strategy.fastMa, "close");
      const loss = close / position.entryPrice - 1;
      let reason = "";
      if (loss <= -strategy.stopLossPct / 100) reason = `收盘触发${strategy.stopLossPct}%止损`;
      else if (loss >= strategy.takeProfitPct / 100) reason = `收盘触发${strategy.takeProfitPct}%止盈`;
      else if (fast !== null && close < fast) reason = `收盘跌破MA${strategy.fastMa}`;
      if (reason) {
        pending.push({ symbol, side: "sell", reason, signalDate: date, executeIndex: index + 1 });
        execution.submittedOrders += 1;
        record({ date, type: "signal", symbol, side: "sell", detail: reason });
        record({ date, type: "order_submitted", symbol, side: "sell", detail: "订单延迟至下一交易日开盘执行" });
      }
    });

    const candidates = assets
      .filter((asset) => !positions.has(asset.symbol))
      .map((asset) => {
        const fast = sma(asset.bars, index, strategy.fastMa, "close");
        const slow = sma(asset.bars, index, strategy.slowMa, "close");
        const volumeAverage = sma(asset.bars, index - 1, 5, "volume");
        const bar = asset.bars[index];
        const volumeRatio = volumeAverage ? bar.volume / volumeAverage : 0;
        const eligible = fast !== null && slow !== null && fast > slow && bar.close > slow && volumeRatio >= strategy.volumeRatio;
        return { asset, eligible, strength: slow ? bar.close / slow - 1 : 0 };
      })
      .filter((candidate) => candidate.eligible)
      .sort((a, b) => b.strength - a.strength);

    const pendingBuys = new Set(pending.filter((order) => order.side === "buy").map((order) => order.symbol));
    candidates.forEach(({ asset }) => {
      if (!pendingBuys.has(asset.symbol)) {
        pending.push({ symbol: asset.symbol, side: "buy", reason: "趋势与成交量条件同时成立", signalDate: date, executeIndex: index + 1 });
        execution.submittedOrders += 1;
        record({ date, type: "signal", symbol: asset.symbol, side: "buy", detail: "入场 AST 条件成立" });
        record({ date, type: "order_submitted", symbol: asset.symbol, side: "buy", detail: "订单延迟至下一交易日开盘执行" });
      }
    });
  }

  const metrics = metricsFromCurve(equity, trades, tradedNotional, strategy.initialCapital);
  return { strategy, equity, trades, metrics, events, execution };
}

export function runBacktestStudy(input: StrategySpec): BacktestStudy {
  const base = simulate(input);
  const compiled = compileStrategyProgram(base.strategy);
  const variants = [Math.max(base.strategy.fastMa + 3, base.strategy.slowMa - 5), base.strategy.slowMa, base.strategy.slowMa + 5]
    .filter((value, index, values) => values.indexOf(value) === index)
    .map((slowMa) => {
      const result = simulate({ ...base.strategy, slowMa });
      return { slowMa, totalReturn: result.metrics.totalReturn, maxDrawdown: result.metrics.maxDrawdown };
    });
  const spread = Math.max(...variants.map((item) => item.totalReturn)) - Math.min(...variants.map((item) => item.totalReturn));
  const audits: AuditItem[] = [
    { status: "pass", title: "无未来数据成交", detail: "所有信号在收盘后生成，统一延迟到下一交易日开盘成交。" },
    { status: "pass", title: "交易摩擦已计入", detail: `双边佣金 ${base.strategy.commissionBps} bps、滑点 ${base.strategy.slippageBps} bps，卖出另计演示印花税。` },
    { status: "pass", title: "样本外区间已保留", detail: `最后30%时间段收益为 ${(base.metrics.outOfSampleReturn * 100).toFixed(1)}%，未用于解析策略参数。` },
    {
      status: spread > 0.15 ? "warn" : "pass",
      title: "参数敏感性",
      detail: `慢均线±5日的收益差为 ${(spread * 100).toFixed(1)} 个百分点；${spread > 0.15 ? "结果对参数较敏感。" : "局部参数变化未造成极端跳变。"}`,
    },
    { status: "warn", title: "数据为合成样本", detail: "当前用于验证产品流程，不能用于推断真实市场表现。" },
    { status: "warn", title: "固定股票池偏差", detail: "尚未接入历史成分股，真实数据阶段必须处理幸存者偏差与退市样本。" },
    {
      status: base.execution.rejectedOrders > 0 ? "warn" : "pass",
      title: "订单与交易约束",
      detail: `已记录 ${base.execution.submittedOrders} 笔订单、${base.execution.filledOrders} 笔成交、${base.execution.rejectedOrders} 笔拒单；应用 T+1、涨跌停开盘拒单与 100 股整手约束。`,
    },
    ...compiled.diagnostics.map((item) => ({
      status: item.severity === "error" ? "fail" : item.severity === "warning" ? "warn" : "pass" as "pass" | "warn" | "fail",
      title: `DSL ${item.code}`,
      detail: item.message,
    })),
  ];
  const credibilityScore = Math.max(0, Math.round(100 - audits.filter((item) => item.status === "warn").length * 12 - audits.filter((item) => item.status === "fail").length * 30));
  const narrative = [
    base.metrics.tradeCount < 20
      ? `仅完成 ${base.metrics.tradeCount} 笔平仓交易，样本偏少，暂不宜据此优化参数。`
      : `完成 ${base.metrics.tradeCount} 笔平仓交易，仍需用真实数据扩大市场阶段覆盖。`,
    base.metrics.maxDrawdown < -0.2
      ? "最大回撤超过20%，风险约束需要加强。"
      : "最大回撤处于演示阈值内，但合成数据不能代表真实尾部风险。",
    base.metrics.outOfSampleReturn < 0
      ? "样本外区间为负，策略可能依赖早期行情结构。"
      : "样本外区间保持正收益，但仍需滚动窗口和跨市场阶段验证。",
  ];
  const agent = runResearchAgent(base.strategy, { metrics: base.metrics, credibilityScore, audits }, compiled.diagnostics);
  return {
    ...base,
    program: compiled.program,
    dslDiagnostics: compiled.diagnostics,
    strategyFingerprint: compiled.fingerprint,
    audits,
    sensitivity: variants,
    credibilityScore,
    narrative,
    agent,
  };
}
