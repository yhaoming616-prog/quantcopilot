"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  DEFAULT_STRATEGY,
  normalizeStrategy,
  parseStrategyLocally,
  runBacktestStudy,
  type BacktestStudy,
  type EquityPoint,
  type StrategySpec,
} from "@/lib/quant";
import { evaluateLocalDslParser } from "@/lib/dsl-evaluation";

const EXAMPLES = [
  "大盘股中做10日和30日均线趋势，放量1.2倍，最多持有3只，止损8%，每周调仓",
  "成长股短线策略，使用MA5和MA20，最多持有2只，每日检查，止损6%止盈18%",
  "做一个低换手趋势策略，最多持有4只，止损10%，每周调仓",
];

interface Experiment {
  id: string;
  name: string;
  createdAt: string;
  returnPct: number;
  drawdownPct: number;
  credibility: number;
}

function percent(value: number, digits = 1) {
  return `${value >= 0 ? "+" : ""}${(value * 100).toFixed(digits)}%`;
}

function EquityChart({ points }: { points: EquityPoint[] }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || points.length < 2) return;
    const draw = () => {
      const rect = canvas.getBoundingClientRect();
      const ratio = window.devicePixelRatio || 1;
      canvas.width = rect.width * ratio;
      canvas.height = rect.height * ratio;
      const context = canvas.getContext("2d");
      if (!context) return;
      context.scale(ratio, ratio);
      context.clearRect(0, 0, rect.width, rect.height);
      const padding = { left: 8, right: 8, top: 14, bottom: 18 };
      const values = points.flatMap((point) => [point.equity, point.benchmark]);
      const min = Math.min(...values) * 0.97;
      const max = Math.max(...values) * 1.03;
      const x = (index: number) => padding.left + index / (points.length - 1) * (rect.width - padding.left - padding.right);
      const y = (value: number) => padding.top + (max - value) / (max - min) * (rect.height - padding.top - padding.bottom);

      context.strokeStyle = "rgba(255,255,255,.08)";
      context.lineWidth = 1;
      for (let row = 0; row < 4; row += 1) {
        const yy = padding.top + row / 3 * (rect.height - padding.top - padding.bottom);
        context.beginPath();
        context.moveTo(padding.left, yy);
        context.lineTo(rect.width - padding.right, yy);
        context.stroke();
      }
      const line = (key: "equity" | "benchmark", color: string, width: number) => {
        context.beginPath();
        points.forEach((point, index) => {
          const xx = x(index);
          const yy = y(point[key]);
          if (index === 0) context.moveTo(xx, yy);
          else context.lineTo(xx, yy);
        });
        context.strokeStyle = color;
        context.lineWidth = width;
        context.lineJoin = "round";
        context.stroke();
      };
      line("benchmark", "rgba(177,190,184,.48)", 1.5);
      line("equity", "#d7ff5f", 2.4);
    };
    draw();
    window.addEventListener("resize", draw);
    return () => window.removeEventListener("resize", draw);
  }, [points]);

  return <canvas ref={canvasRef} className="equity-canvas" aria-label="策略净值与基准净值曲线" />;
}

function NumberField({
  label,
  value,
  suffix,
  min,
  max,
  onChange,
}: {
  label: string;
  value: number;
  suffix?: string;
  min: number;
  max: number;
  onChange: (value: number) => void;
}) {
  return (
    <label className="field">
      <span>{label}</span>
      <div className="field-input">
        <input
          type="number"
          value={value}
          min={min}
          max={max}
          onChange={(event) => onChange(Number(event.target.value))}
        />
        {suffix && <small>{suffix}</small>}
      </div>
    </label>
  );
}

function ResearchCommandCenter({
  agent,
  copied,
  onCopy,
}: {
  agent: BacktestStudy["agent"];
  copied: boolean;
  onCopy: () => void;
}) {
  const completed = agent.agents.filter((item) => item.status === "completed").length;
  return (
    <section className="command-center" id="agents" aria-label="Multi-Agent 研究指挥台">
      <div className="command-heading">
        <div>
          <span className="kicker">RESEARCH CONTROL PLANE</span>
          <h2>不是聊天群，而是<br /><em>可回放的研究系统。</em></h2>
          <p>每个角色只拿到完成任务所需的最小权限；所有交接以不可变工件完成，模型无法绕过 DSL 或污染样本外区间。</p>
        </div>
        <aside className="command-run-card">
          <span>当前登记实验</span><code>{agent.runId}</code>
          <div><b>{completed}</b><small>/ {agent.agents.length} 已完成</small></div>
          <p>预算 {agent.protocol.experimentBudget.used}/{agent.protocol.experimentBudget.max} · 禁止样本外调参</p>
        </aside>
      </div>
      <div className="command-flow" aria-label="Agent 工作流">
        {agent.agents.map((item, index) => (
          <article className={`command-agent ${item.status}`} key={item.id}>
            <span className="command-index">0{index + 1}</span>
            <span className="command-role">{item.label}</span>
            <h3>{item.role}</h3>
            <div className="permission-row">
              {item.permissions.filter((permission) => permission.startsWith("deny:")).map((permission) => (
                <span key={permission}>{permission.replace("deny:", "禁止 ")}</span>
              ))}
            </div>
            <small>{item.status === "completed" ? "已完成" : item.status === "blocked" ? "已阻断" : "等待人工复核"}</small>
          </article>
        ))}
      </div>
      <div className="command-bottom">
        <article className="protocol-panel">
          <span className="eyebrow">SYSTEM GUARDRAILS</span>
          <div className="guardrail-grid">
            <span><b>DSL</b> 白名单 AST</span>
            <span><b>Runner</b> 确定性、无模型</span>
            <span><b>OOS</b> 只读、不可调参</span>
            <span><b>Trade</b> 无实盘权限</span>
          </div>
          <button className="manifest-button" onClick={onCopy}>{copied ? "研究清单已复制" : "复制可回放清单"}</button>
        </article>
        <article className="artifact-panel">
          <div className="artifact-heading"><span className="eyebrow">ARTIFACT LINEAGE</span><small>{agent.artifacts.length} 个不可变工件</small></div>
          <div className="artifact-rail">
            {agent.artifacts.map((artifact) => (
              <div key={artifact.id}><code>{artifact.id}</code><span>{artifact.summary}</span></div>
            ))}
          </div>
        </article>
      </div>
    </section>
  );
}

export default function Home() {
  const [query, setQuery] = useState(EXAMPLES[0]);
  const [strategy, setStrategy] = useState<StrategySpec>(DEFAULT_STRATEGY);
  const [study, setStudy] = useState<BacktestStudy>(() => runBacktestStudy(DEFAULT_STRATEGY));
  const [mode, setMode] = useState<"local" | "openai" | "deepseek">("local");
  const [status, setStatus] = useState("可复现演示数据 · 本地DSL解析");
  const [running, setRunning] = useState(false);
  const [experiments, setExperiments] = useState<Experiment[]>([]);
  const [manifestCopied, setManifestCopied] = useState(false);

  useEffect(() => {
    const saved = window.localStorage.getItem("quantcopilot-experiments");
    if (saved) {
      try { setExperiments(JSON.parse(saved)); } catch { /* ignore invalid local cache */ }
    }
  }, []);

  const updateStrategy = (patch: Partial<StrategySpec>) => {
    const next = normalizeStrategy({ ...strategy, ...patch });
    setStrategy(next);
  };

  const saveExperiment = (result: BacktestStudy) => {
    const next: Experiment[] = [
      {
        id: `${Date.now()}`,
        name: result.strategy.name,
        createdAt: new Date().toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" }),
        returnPct: result.metrics.totalReturn,
        drawdownPct: result.metrics.maxDrawdown,
        credibility: result.credibilityScore,
      },
      ...experiments,
    ].slice(0, 6);
    setExperiments(next);
    window.localStorage.setItem("quantcopilot-experiments", JSON.stringify(next));
  };

  const generateAndRun = async () => {
    if (!query.trim()) return;
    setRunning(true);
    setStatus("AI正在将想法约束到安全策略DSL…");
    let parsed: StrategySpec | null = null;
    try {
      const response = await fetch("/api/strategy", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query }),
      });
      if (response.ok) {
        const data = await response.json() as {
          strategy: StrategySpec;
          source?: "openai" | "deepseek";
        };
        parsed = normalizeStrategy(data.strategy);
        const provider = data.source === "deepseek" ? "deepseek" : "openai";
        setMode(provider);
        setStatus(`${provider === "deepseek" ? "DeepSeek" : "OpenAI"}结构化输出 · 确定性回测`);
      }
    } catch {
      parsed = null;
    }
    if (!parsed) {
      parsed = parseStrategyLocally(query);
      setMode("local");
      setStatus("未配置模型密钥，已使用本地DSL解析 · 确定性回测");
    }
    const result = runBacktestStudy(parsed);
    setStrategy(parsed);
    setStudy(result);
    saveExperiment(result);
    setRunning(false);
  };

  const rerun = () => {
    const normalized = normalizeStrategy(strategy);
    const result = runBacktestStudy(normalized);
    setStrategy(normalized);
    setStudy(result);
    saveExperiment(result);
    const providerLabel = mode === "deepseek" ? "DeepSeek" : mode === "openai" ? "OpenAI" : "本地";
    setStatus(`${providerLabel}策略DSL · 参数已重新回测`);
  };

  const metricCards = useMemo(() => [
    { label: "累计收益", value: percent(study.metrics.totalReturn), tone: study.metrics.totalReturn >= 0 ? "positive" : "negative" },
    { label: "年化收益", value: percent(study.metrics.annualizedReturn), tone: study.metrics.annualizedReturn >= 0 ? "positive" : "negative" },
    { label: "最大回撤", value: percent(study.metrics.maxDrawdown), tone: "negative" },
    { label: "夏普比率", value: study.metrics.sharpe.toFixed(2), tone: study.metrics.sharpe >= 1 ? "positive" : "neutral" },
    { label: "样本外收益", value: percent(study.metrics.outOfSampleReturn), tone: study.metrics.outOfSampleReturn >= 0 ? "positive" : "negative" },
  ], [study]);
  const parserBenchmark = useMemo(() => evaluateLocalDslParser(), []);
  const copyResearchManifest = async () => {
    const manifest = {
      runId: study.agent.runId,
      strategyFingerprint: study.strategyFingerprint,
      protocol: study.agent.protocol,
      agents: study.agent.agents,
      artifacts: study.agent.artifacts,
    };
    await navigator.clipboard?.writeText(JSON.stringify(manifest, null, 2));
    setManifestCopied(true);
    window.setTimeout(() => setManifestCopied(false), 1800);
  };

  return (
    <main className="app-shell">
      <header className="topbar">
        <div className="brand"><span className="brand-mark">Q</span><span>QuantCopilot</span></div>
        <nav aria-label="主导航">
          <a href="#workbench">策略工作台</a>
          <a href="#agents">研究Agent</a>
          <a href="#audit">可信度审计</a>
          <a href="#trades">交易记录</a>
        </nav>
        <div className="runtime-pill"><i className={mode} />{mode === "openai" ? "AI在线" : "离线可用"}</div>
      </header>

      <section className="hero" id="workbench">
        <div className="hero-copy">
          <span className="kicker">AI辅助 · 计算可证 · 风险优先</span>
          <h1>把策略想法，变成<br /><em>可审计的实验。</em></h1>
          <p>AI负责理解与结构化，回测引擎负责每一个数字。不给收益承诺，只给可复现的证据。</p>
        </div>
        <div className="prompt-card">
          <div className="prompt-header">
            <span>描述你的策略</span>
            <small>{status}</small>
          </div>
          <textarea value={query} onChange={(event) => setQuery(event.target.value)} rows={4} aria-label="策略自然语言描述" />
          <div className="example-row">
            {EXAMPLES.map((example, index) => (
              <button key={example} className={query === example ? "active" : ""} onClick={() => setQuery(example)}>
                示例 {index + 1}
              </button>
            ))}
          </div>
          <button className="primary-button" onClick={generateAndRun} disabled={running}>
            {running ? "正在生成并审计…" : "生成策略并运行回测"} <span>→</span>
          </button>
        </div>
      </section>

      <ResearchCommandCenter agent={study.agent} copied={manifestCopied} onCopy={copyResearchManifest} />

      <section className="workspace">
        <aside className="strategy-panel">
          <div className="section-heading">
            <div><span className="section-index">01</span><h2>策略DSL</h2></div>
            <span className="safe-badge">白名单参数</span>
          </div>
          <div className="dsl-meta">
            <span>DSL {study.program.version}</span><code>{study.strategyFingerprint}</code>
            <small>先静态校验，再提交订单事件流</small>
          </div>
          <label className="field full">
            <span>策略名称</span>
            <input value={strategy.name} onChange={(event) => updateStrategy({ name: event.target.value })} />
          </label>
          <label className="field full">
            <span>股票池</span>
            <select value={strategy.universe} onChange={(event) => updateStrategy({ universe: event.target.value as StrategySpec["universe"] })}>
              <option value="demo_a_share">演示A股全池</option>
              <option value="large_cap">大盘风格</option>
              <option value="growth">成长风格</option>
            </select>
          </label>
          <div className="field-grid">
            <NumberField label="快速均线" value={strategy.fastMa} suffix="日" min={3} max={60} onChange={(fastMa) => updateStrategy({ fastMa })} />
            <NumberField label="慢速均线" value={strategy.slowMa} suffix="日" min={6} max={180} onChange={(slowMa) => updateStrategy({ slowMa })} />
            <NumberField label="最低量比" value={strategy.volumeRatio} suffix="×" min={0.5} max={5} onChange={(volumeRatio) => updateStrategy({ volumeRatio })} />
            <NumberField label="最大持仓" value={strategy.maxPositions} suffix="只" min={1} max={6} onChange={(maxPositions) => updateStrategy({ maxPositions })} />
            <NumberField label="止损" value={strategy.stopLossPct} suffix="%" min={1} max={30} onChange={(stopLossPct) => updateStrategy({ stopLossPct })} />
            <NumberField label="止盈" value={strategy.takeProfitPct} suffix="%" min={2} max={100} onChange={(takeProfitPct) => updateStrategy({ takeProfitPct })} />
          </div>
          <label className="field full">
            <span>调仓频率</span>
            <select value={strategy.rebalance} onChange={(event) => updateStrategy({ rebalance: event.target.value as StrategySpec["rebalance"] })}>
              <option value="weekly">每周五检查</option>
              <option value="daily">每日检查</option>
            </select>
          </label>
          <div className="cost-strip">
            <span>佣金 {strategy.commissionBps} bps</span>
            <span>滑点 {strategy.slippageBps} bps</span>
            <span>次日开盘成交</span>
          </div>
          <button className="secondary-button" onClick={rerun}>应用参数并保存实验</button>
          <div className="ai-note"><strong>AI说明</strong><p>{strategy.rationale}</p></div>
        </aside>

        <div className="results-panel">
          <div className="section-heading">
            <div><span className="section-index">02</span><h2>回测结果</h2></div>
            <span className="data-badge">SYNTHETIC · DAILY</span>
          </div>
          <div className="metric-grid">
            {metricCards.map((metric) => (
              <article className="metric-card" key={metric.label}>
                <span>{metric.label}</span><strong className={metric.tone}>{metric.value}</strong>
              </article>
            ))}
          </div>
          <div className="chart-card">
            <div className="chart-head">
              <div><h3>策略净值</h3><p>初始资金 ¥{strategy.initialCapital.toLocaleString()}</p></div>
              <div className="legend"><span className="strategy-line">策略</span><span className="benchmark-line">等权基准</span></div>
            </div>
            <EquityChart points={study.equity} />
          </div>
          <div className="result-lower">
            <article className="compact-card">
              <span>完成交易</span><strong>{study.metrics.tradeCount}</strong><small>胜率 {(study.metrics.winRate * 100).toFixed(0)}%</small>
            </article>
            <article className="compact-card">
              <span>累计换手</span><strong>{study.metrics.turnover.toFixed(1)}×</strong><small>已计成本与滑点</small>
            </article>
            <article className="compact-card credibility-card">
              <span>可信度评分</span><strong>{study.credibilityScore}<small>/100</small></strong><small>流程可信，不代表策略有效</small>
            </article>
          </div>
        </div>
      </section>

      <section className="audit-section" id="audit">
        <div className="section-heading wide">
          <div><span className="section-index">03</span><h2>回测可信度审计</h2></div>
          <p>先审计过程，再讨论收益。</p>
        </div>
        <div className="audit-grid">
          {study.audits.map((audit) => (
            <article className={`audit-item ${audit.status}`} key={audit.title}>
              <span className="audit-icon">{audit.status === "pass" ? "✓" : audit.status === "warn" ? "!" : "×"}</span>
              <div><h3>{audit.title}</h3><p>{audit.detail}</p></div>
            </article>
          ))}
        </div>
        <div className="agent-grid">
          <article className="agent-card">
            <div className="agent-heading"><span className="eyebrow">RESEARCH AGENT</span><strong>单次登记研究</strong></div>
            <p>{study.agent.recommendation}</p>
            <small>策略：{study.agent.policy} · 实验预算：{study.agent.experimentBudget}</small>
          </article>
          <article className="agent-card benchmark-card">
            <div className="agent-heading"><span className="eyebrow">NL → DSL EVAL</span><strong>{parserBenchmark.passedCases}/{parserBenchmark.totalCases} 案例</strong></div>
            <p>本地中文解析基准字段准确率 {(parserBenchmark.fieldAccuracy * 100).toFixed(0)}%。评测集与回测引擎分离，防止“自证正确”。</p>
            <small>{parserBenchmark.failures.length ? parserBenchmark.failures.join("；") : "全部基准案例通过"}</small>
          </article>
        </div>
        <div className="agent-trace">
          {study.agent.steps.map((step, index) => (
            <article key={step.tool} className={step.status}>
              <span>{String(index + 1).padStart(2, "0")}</span>
              <div><strong>{step.tool}</strong><small>{step.agent}</small><p>{step.summary}</p></div>
            </article>
          ))}
        </div>
        <div className="robustness">
          <div>
            <span className="eyebrow">局部参数敏感性</span>
            <h3>慢均线不是“魔法数字”</h3>
            <p>自动测试当前慢均线前后5日，避免只展示最优单点。</p>
          </div>
          <div className="sensitivity-bars">
            {study.sensitivity.map((item) => (
              <div className="sensitivity-row" key={item.slowMa}>
                <span>MA {item.slowMa}</span>
                <div><i style={{ width: `${Math.max(6, Math.min(100, 50 + item.totalReturn * 160))}%` }} /></div>
                <strong>{percent(item.totalReturn)}</strong>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="detail-grid" id="trades">
        <div className="trades-card">
          <div className="section-heading">
            <div><span className="section-index">04</span><h2>最近交易</h2></div>
          </div>
          <div className="table-wrap">
            <table>
              <thead><tr><th>标的</th><th>买入</th><th>卖出</th><th>收益</th><th>退出原因</th></tr></thead>
              <tbody>
                {study.trades.slice(-7).reverse().map((trade) => (
                  <tr key={`${trade.symbol}-${trade.entryDate}-${trade.exitDate}`}>
                    <td><strong>{trade.name}</strong><small>{trade.symbol}</small></td>
                    <td>{trade.entryDate.slice(5)}<small>¥{trade.entryPrice.toFixed(2)}</small></td>
                    <td>{trade.exitDate.slice(5)}<small>¥{trade.exitPrice.toFixed(2)}</small></td>
                    <td className={trade.returnPct >= 0 ? "positive" : "negative"}>{percent(trade.returnPct)}</td>
                    <td>{trade.reason}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
        <aside className="experiments-card">
          <div className="section-heading"><div><span className="section-index">05</span><h2>实验历史</h2></div></div>
          {experiments.length === 0 ? (
            <p className="empty-state">修改策略并运行，实验会保存在当前设备。</p>
          ) : experiments.map((experiment, index) => (
            <div className="experiment" key={experiment.id}>
              <span>V{experiments.length - index}</span>
              <div><strong>{experiment.name}</strong><small>{experiment.createdAt} · 可信度 {experiment.credibility}</small></div>
              <b className={experiment.returnPct >= 0 ? "positive" : "negative"}>{percent(experiment.returnPct)}</b>
            </div>
          ))}
          <div className="research-note">
            <span>研究结论</span>
            {study.narrative.map((item) => <p key={item}>{item}</p>)}
          </div>
        </aside>
      </section>

      <footer>
        <div><span className="brand-mark small">Q</span><strong>QuantCopilot</strong></div>
        <p>研究工具，不构成投资建议。当前结果来自合成数据。</p>
      </footer>
    </main>
  );
}
