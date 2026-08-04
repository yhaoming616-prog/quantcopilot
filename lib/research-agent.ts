import type { BacktestStudy, StrategySpec } from "./quant.ts";
import type { DslDiagnostic } from "./dsl.ts";

export type AgentId = "strategy_planner" | "dsl_reviewer" | "backtest_runner" | "statistical_critic" | "research_coordinator";
export type AgentStatus = "completed" | "needs_review" | "blocked";
export type ArtifactKind = "user_intent" | "strategy_program" | "dsl_diagnostics" | "backtest_study" | "audit_report" | "research_decision";

export interface ResearchArtifact {
  id: string;
  kind: ArtifactKind;
  producer: AgentId | "user";
  summary: string;
  immutable: true;
}

export interface AgentNode {
  id: AgentId;
  label: string;
  role: string;
  status: AgentStatus;
  permissions: string[];
  inputs: string[];
  outputs: string[];
}

export interface ResearchEdge {
  from: AgentId | "user";
  to: AgentId;
  artifact: ArtifactKind;
}

export interface ResearchStep {
  tool: "interpret" | "validate_dsl" | "run_backtest" | "audit" | "conclude";
  agent: AgentId;
  status: AgentStatus;
  summary: string;
}

export interface ResearchProtocol {
  experimentBudget: { used: number; max: number };
  testSet: { visibleTo: AgentId[]; mutableBy: AgentId[] };
  execution: { deterministic: true; acceptsArbitraryCode: false; canTrade: false };
}

export interface ResearchAgentReport {
  policy: "single-pass-no-test-set-tuning";
  experimentBudget: number;
  runId: string;
  protocol: ResearchProtocol;
  agents: AgentNode[];
  edges: ResearchEdge[];
  artifacts: ResearchArtifact[];
  steps: ResearchStep[];
  recommendation: string;
}

function runId(strategy: StrategySpec): string {
  const source = `${strategy.name}|${strategy.fastMa}|${strategy.slowMa}|${strategy.volumeRatio}|${strategy.maxPositions}`;
  let hash = 5381;
  for (const char of source) hash = (hash * 33) ^ char.charCodeAt(0);
  return `run-${(hash >>> 0).toString(16).padStart(8, "0")}`;
}

/** Validates the orchestration protocol separately from financial results. */
export function validateResearchProtocol(report: ResearchAgentReport): string[] {
  const violations: string[] = [];
  if (report.protocol.experimentBudget.used > report.protocol.experimentBudget.max) violations.push("实验预算超限");
  if (report.protocol.execution.acceptsArbitraryCode) violations.push("执行器不能接受任意代码");
  if (report.protocol.execution.canTrade) violations.push("研究工作流不能具备交易权限");
  if (report.protocol.testSet.mutableBy.length) violations.push("样本外数据不能参与策略修改");
  const ids = new Set(report.artifacts.map((artifact) => artifact.id));
  report.agents.forEach((agent) => agent.inputs.concat(agent.outputs).forEach((id) => {
    if (!ids.has(id)) violations.push(`${agent.id} 引用了不存在的工件 ${id}`);
  }));
  return violations;
}

/**
 * A deterministic orchestration layer: each role receives immutable artifacts
 * and minimal permissions. The backtest runner is intentionally not an LLM.
 */
export function runResearchAgent(
  strategy: StrategySpec,
  study: Pick<BacktestStudy, "metrics" | "credibilityScore" | "audits">,
  diagnostics: DslDiagnostic[],
): ResearchAgentReport {
  const blocking = diagnostics.some((item) => item.severity === "error");
  const warnings = study.audits.filter((item) => item.status !== "pass").length;
  const id = runId(strategy);
  const recommendation = blocking
    ? "先修复 DSL 语义问题，再重新登记实验；不进行自动参数搜索。"
    : study.metrics.outOfSampleReturn < 0
      ? "样本外表现为负：保留策略假设，但建议在独立时间段验证，不调参追逐当前结果。"
      : "结果可作为研究线索；在接入真实点时数据前，不可用于交易决策。";
  const artifacts: ResearchArtifact[] = [
    { id: "intent", kind: "user_intent", producer: "user", summary: `已冻结策略意图：${strategy.name}`, immutable: true },
    { id: "program", kind: "strategy_program", producer: "strategy_planner", summary: "白名单 DSL 2.0 AST", immutable: true },
    { id: "diagnostics", kind: "dsl_diagnostics", producer: "dsl_reviewer", summary: `${diagnostics.length} 条静态诊断`, immutable: true },
    { id: "study", kind: "backtest_study", producer: "backtest_runner", summary: `${study.metrics.tradeCount} 笔已平仓交易`, immutable: true },
    { id: "audit", kind: "audit_report", producer: "statistical_critic", summary: `可信度 ${study.credibilityScore}/100`, immutable: true },
    { id: "decision", kind: "research_decision", producer: "research_coordinator", summary: recommendation, immutable: true },
  ];
  const agents: AgentNode[] = [
    { id: "strategy_planner", label: "Strategy Planner", role: "冻结自然语言意图并生成受限 DSL", status: "completed", permissions: ["read:user_intent", "write:strategy_program"], inputs: ["intent"], outputs: ["program"] },
    { id: "dsl_reviewer", label: "DSL Reviewer", role: "静态检查、前视引用与参数边界审查", status: blocking ? "needs_review" : "completed", permissions: ["read:strategy_program", "write:dsl_diagnostics", "deny:code_execution"], inputs: ["program"], outputs: ["diagnostics"] },
    { id: "backtest_runner", label: "Backtest Runner", role: "确定性订单事件回放与资产核算", status: blocking ? "blocked" : "completed", permissions: ["read:strategy_program", "read:dsl_diagnostics", "write:backtest_study", "deny:model_calls", "deny:trade_execution"], inputs: ["program", "diagnostics"], outputs: ["study"] },
    { id: "statistical_critic", label: "Statistical Critic", role: "检查样本外、参数敏感性和交易摩擦", status: warnings ? "needs_review" : "completed", permissions: ["read:backtest_study", "write:audit_report", "deny:parameter_mutation"], inputs: ["study"], outputs: ["audit"] },
    { id: "research_coordinator", label: "Research Coordinator", role: "生成不调参的研究结论与下一步验证建议", status: "needs_review", permissions: ["read:audit_report", "write:research_decision", "deny:test_set_tuning"], inputs: ["audit"], outputs: ["decision"] },
  ];
  const edges: ResearchEdge[] = [
    { from: "user", to: "strategy_planner", artifact: "user_intent" },
    { from: "strategy_planner", to: "dsl_reviewer", artifact: "strategy_program" },
    { from: "dsl_reviewer", to: "backtest_runner", artifact: "dsl_diagnostics" },
    { from: "backtest_runner", to: "statistical_critic", artifact: "backtest_study" },
    { from: "statistical_critic", to: "research_coordinator", artifact: "audit_report" },
  ];
  const steps: ResearchStep[] = [
    { tool: "interpret", agent: "strategy_planner", status: "completed", summary: `已将需求冻结为 ${strategy.name}，仅使用白名单指标与风险参数。` },
    { tool: "validate_dsl", agent: "dsl_reviewer", status: blocking ? "needs_review" : "completed", summary: blocking ? "DSL 存在阻断性语义错误。" : `DSL 静态检查完成，记录 ${diagnostics.length} 条诊断。` },
    { tool: "run_backtest", agent: "backtest_runner", status: blocking ? "blocked" : "completed", summary: blocking ? "未执行回测，等待 DSL 修复。" : `执行一次注册回测：${study.metrics.tradeCount} 笔已平仓交易，样本外收益 ${(study.metrics.outOfSampleReturn * 100).toFixed(1)}%。` },
    { tool: "audit", agent: "statistical_critic", status: warnings ? "needs_review" : "completed", summary: `可信度 ${study.credibilityScore}/100；${warnings} 项审计需要人工复核。` },
    { tool: "conclude", agent: "research_coordinator", status: "needs_review", summary: recommendation },
  ];
  return {
    policy: "single-pass-no-test-set-tuning",
    experimentBudget: 1,
    runId: id,
    protocol: {
      experimentBudget: { used: 1, max: 1 },
      testSet: { visibleTo: ["statistical_critic", "research_coordinator"], mutableBy: [] },
      execution: { deterministic: true, acceptsArbitraryCode: false, canTrade: false },
    },
    agents,
    edges,
    artifacts,
    steps,
    recommendation,
  };
}
