# QuantCopilot Web

AI辅助量化策略实验室的可部署Web产品。

## 能力

- 中文自然语言生成受约束策略DSL。
- OpenAI Structured Outputs可选接入；无密钥时本地解析。
- 日线、仅做多、次日开盘成交的确定性回测。
- 佣金、滑点、卖出税费、样本外区间和参数敏感性。
- 回测可信度审计、交易明细和本地实验历史。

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

如需真实LLM解析，将 `.env.example` 复制为 `.env.local` 并设置服务器端
`OPENAI_API_KEY`。不要把密钥提交到Git。
