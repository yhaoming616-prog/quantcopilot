import type { StrategySpec } from "./quant.ts";

export type DslNode =
  | { kind: "all"; children: DslNode[] }
  | { kind: "ma_trend"; fast: number; slow: number }
  | { kind: "price_above_ma"; period: number }
  | { kind: "price_below_ma"; period: number }
  | { kind: "volume_ratio"; lookback: number; minimum: number }
  | { kind: "position_pnl"; comparison: "lte" | "gte"; thresholdPct: number };

export interface StrategyProgram {
  version: "2.0";
  name: string;
  universe: StrategySpec["universe"];
  entry: DslNode;
  exit: { kind: "any"; children: DslNode[] };
  execution: {
    timing: "next_open";
    longOnly: true;
    lotSize: 100;
    tPlusOne: true;
    maxPositions: number;
  };
}

export interface DslDiagnostic {
  severity: "info" | "warning" | "error";
  code: string;
  message: string;
}

export interface CompiledStrategy {
  program: StrategyProgram;
  diagnostics: DslDiagnostic[];
  fingerprint: string;
}

function stableFingerprint(program: StrategyProgram): string {
  const text = JSON.stringify(program);
  let hash = 2166136261;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return `dsl2-${(hash >>> 0).toString(16).padStart(8, "0")}`;
}

/** Converts the bounded UI schema into a serializable, inspectable strategy AST. */
export function compileStrategyProgram(strategy: StrategySpec): CompiledStrategy {
  const diagnostics: DslDiagnostic[] = [];
  if (strategy.fastMa >= strategy.slowMa) {
    diagnostics.push({ severity: "error", code: "MA_ORDER", message: "快均线必须小于慢均线。" });
  }
  if (strategy.rebalance !== "daily") {
    diagnostics.push({ severity: "info", code: "SCHEDULED_REVIEW", message: "策略只在预定调仓日审查新信号。" });
  }
  if (strategy.stopLossPct >= strategy.takeProfitPct) {
    diagnostics.push({ severity: "warning", code: "ASYMMETRIC_EXIT", message: "止损阈值不低于止盈阈值，盈亏结构可能不理想。" });
  }

  const program: StrategyProgram = {
    version: "2.0",
    name: strategy.name,
    universe: strategy.universe,
    entry: {
      kind: "all",
      children: [
        { kind: "ma_trend", fast: strategy.fastMa, slow: strategy.slowMa },
        { kind: "price_above_ma", period: strategy.slowMa },
        { kind: "volume_ratio", lookback: 5, minimum: strategy.volumeRatio },
      ],
    },
    exit: {
      kind: "any",
      children: [
        { kind: "position_pnl", comparison: "lte", thresholdPct: -strategy.stopLossPct },
        { kind: "position_pnl", comparison: "gte", thresholdPct: strategy.takeProfitPct },
        { kind: "price_below_ma", period: strategy.fastMa },
      ],
    },
    execution: {
      timing: "next_open",
      longOnly: true,
      lotSize: 100,
      tPlusOne: true,
      maxPositions: strategy.maxPositions,
    },
  };
  return { program, diagnostics, fingerprint: stableFingerprint(program) };
}
