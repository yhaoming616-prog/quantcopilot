# QuantCopilot Web

AI辅助量化策略实验室的可部署Web产品。

## 能力

- 中文自然语言生成受约束策略DSL。
- DeepSeek JSON Output / OpenAI Structured Outputs 可选接入；无密钥时本地解析。
- 日线、仅做多、次日开盘成交的确定性回测。
- 佣金、滑点、卖出税费、样本外区间和参数敏感性。
- 回测可信度审计、交易明细和本地实验历史。

## 研究内核升级

- **事件驱动回测**：每次运行保留信号、订单提交、成交、拒单和风险事件；撮合遵守次日开盘、T+1、100 股整手及涨跌停开盘拒单模型。
- **DSL 2.0**：自然语言结果会被编译为版本化 AST，具有稳定指纹和静态诊断；模型不能直接运行任意代码。
- **受约束研究 Agent**：仅登记一次实验，不允许根据样本外区间自动搜索参数；输出可复核的研究步骤与结论。
- **自然语言评测集**：内置 `zh-strategy-dsl-v1`，持续检查本地解析器将中文需求映射到 DSL 的字段准确率。
- **Multi-Agent 研究协议**：Strategy Planner、DSL Reviewer、Backtest Runner、Statistical Critic 与 Research Coordinator 通过不可变工件协作；回测执行器不调用模型、不接收任意代码，也没有交易权限。

这些能力仍使用合成行情，目的是验证研究工作流与工程约束，而非验证真实收益。

当前行情为确定性合成数据，仅用于验证研究流程，不构成投资建议。

## 运行

```bash
npm install
npm run dev
```

测试：

```bash
npm test
```

如需真实 LLM 解析，将 `.env.example` 复制为 `.env.local`，设置服务器端
`DEEPSEEK_API_KEY`（优先）或 `OPENAI_API_KEY`。不要把密钥提交到 Git。
