import { parseStrategyLocally, type StrategySpec } from "./quant.ts";

interface EvaluationCase {
  prompt: string;
  expected: Partial<Pick<StrategySpec, "fastMa" | "slowMa" | "volumeRatio" | "maxPositions" | "stopLossPct" | "takeProfitPct" | "rebalance" | "universe">>;
}

export interface DslEvaluationReport {
  suite: "zh-strategy-dsl-v1";
  passedCases: number;
  totalCases: number;
  fieldAccuracy: number;
  failures: string[];
}

const CASES: EvaluationCase[] = [
  { prompt: "成长股使用 MA5 和 MA20，放量 1.3 倍，最多持有 2 只，止损 6%，止盈 18%，每天检查", expected: { universe: "growth", fastMa: 5, slowMa: 20, volumeRatio: 1.3, maxPositions: 2, stopLossPct: 6, takeProfitPct: 18, rebalance: "daily" } },
  { prompt: "大盘股 MA10 MA30，放量 1.2 倍，最大持有 3 只，每周调仓，止损 8%，止盈 22%", expected: { universe: "large_cap", fastMa: 10, slowMa: 30, volumeRatio: 1.2, maxPositions: 3, stopLossPct: 8, takeProfitPct: 22, rebalance: "weekly" } },
  { prompt: "MA7 和 MA28，最多持有 4 只，止损 5%，止盈 15%，每天检查", expected: { fastMa: 7, slowMa: 28, maxPositions: 4, stopLossPct: 5, takeProfitPct: 15, rebalance: "daily" } },
];

export function evaluateLocalDslParser(): DslEvaluationReport {
  let correct = 0;
  let expectedFields = 0;
  const failures: string[] = [];
  CASES.forEach((testCase, index) => {
    const actual = parseStrategyLocally(testCase.prompt);
    const mismatches = Object.entries(testCase.expected).filter(([key, value]) => actual[key as keyof StrategySpec] !== value);
    expectedFields += Object.keys(testCase.expected).length;
    correct += Object.keys(testCase.expected).length - mismatches.length;
    if (mismatches.length) failures.push(`案例 ${index + 1}: ${mismatches.map(([key]) => key).join(", ")}`);
  });
  return {
    suite: "zh-strategy-dsl-v1",
    passedCases: CASES.length - failures.length,
    totalCases: CASES.length,
    fieldAccuracy: expectedFields ? correct / expectedFields : 0,
    failures,
  };
}
