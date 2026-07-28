import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_STRATEGY,
  normalizeStrategy,
  parseStrategyLocally,
  runBacktestStudy,
} from "../lib/quant.ts";

test("natural language maps into the bounded strategy DSL", () => {
  const strategy = parseStrategyLocally(
    "成长股使用MA5和MA20，放量1.3倍，最多持有2只，止损6%止盈18%，每天检查",
  );
  assert.equal(strategy.universe, "growth");
  assert.equal(strategy.fastMa, 5);
  assert.equal(strategy.slowMa, 20);
  assert.equal(strategy.volumeRatio, 1.3);
  assert.equal(strategy.maxPositions, 2);
  assert.equal(strategy.stopLossPct, 6);
  assert.equal(strategy.takeProfitPct, 18);
  assert.equal(strategy.rebalance, "daily");
});

test("invalid parameters are clamped before execution", () => {
  const strategy = normalizeStrategy({
    ...DEFAULT_STRATEGY,
    fastMa: 80,
    slowMa: 5,
    maxPositions: 99,
    stopLossPct: -10,
  });
  assert.equal(strategy.fastMa, 60);
  assert.equal(strategy.slowMa, 63);
  assert.equal(strategy.maxPositions, 6);
  assert.equal(strategy.stopLossPct, 1);
});

test("backtest returns an auditable study rather than a bare return number", () => {
  const study = runBacktestStudy(DEFAULT_STRATEGY);
  assert.ok(study.equity.length > 250);
  assert.ok(study.trades.length > 0);
  assert.ok(study.metrics.maxDrawdown <= 0);
  assert.equal(study.sensitivity.length, 3);
  assert.ok(study.audits.some((item) => item.title === "无未来数据成交" && item.status === "pass"));
  assert.ok(study.audits.some((item) => item.title === "数据为合成样本" && item.status === "warn"));
  assert.ok(study.credibilityScore < 100);
  assert.ok(study.trades.every((trade) => trade.exitDate > trade.entryDate));
});

