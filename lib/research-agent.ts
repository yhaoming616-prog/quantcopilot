import type { BacktestStudy, StrategySpec } from "./quant.ts";
import type { DslDiagnostic } from "./dsl.ts";

export interface ResearchStep {
  tool: "interpret" | "validate_dsl" | "run_backtest" | "audit" | "conclude";
  status: "completed" | "needs_review";
  summary: string;
}

export interface ResearchAgentReport {
  policy: "single-pass-no-test-set-tuning";
  experimentBudget: number;
  steps: ResearchStep[];
  recommendation: string;
}

/**
 * A deliberately bounded research agent. It explains one registered experiment
 * and never searches parameters against the held-out interval.
 */
export function runResearchAgent(
  strategy: StrategySpec,
  study: Pick<BacktestStudy, "metrics" | "credibilityScore" | "audits">,
  diagnostics: DslDiagnostic[],
): ResearchAgentReport {
  const blocking = diagnostics.some((item) => item.severity === "error");
  const warnings = study.audits.filter((item) => item.status !== "pass").length;
  const steps: ResearchStep[] = [
    {
      tool: "interpret",
      status: "completed",
      summary: `已将需求冻结为 ${strategy.name}，仅使用白名单指标与风险参数。`,
    },
    {
      tool: "validate_dsl",
      status: blocking ? "needs_review" : "completed",
      summary: blocking ? "DSL 存在阻断性语义错误。" : `DSL 静态检查完成，记录 ${diagnostics.length} 条诊断。`,
    },
    {
      tool: "run_backtest",
      status: "completed",
      summary: `执行一次注册回测：${study.metrics.tradeCount} 笔已平仓交易，样本外收益 ${(study.metrics.outOfSampleReturn * 100).toFixed(1)}%。`,
    },
    {
      tool: "audit",
      status: warnings ? "needs_review" : "completed",
      summary: `可信度 ${study.credibilityScore}/100；${warnings} 项审计需要人工复核。`,
    },
  ];
  const recommendation = blocking
    ? "先修复 DSL 语义问题，再重新登记实验；不进行自动参数搜索。"
    : study.metrics.outOfSampleReturn < 0
      ? "样本外表现为负：保留策略假设，但建议在独立时间段验证，不调参追逐当前结果。"
      : "结果可作为研究线索；在接入真实点时数据前，不可用于交易决策。";
  steps.push({ tool: "conclude", status: "needs_review", summary: recommendation });
  return { policy: "single-pass-no-test-set-tuning", experimentBudget: 1, steps, recommendation };
}
