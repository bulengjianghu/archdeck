# ADR-0105：对话 AI 的后端改为 GLM

- 状态：已采纳
- 日期：2026-12-04
- 决策人：项目负责人
- 关联：ADR-0063（对话形态与 agent 子进程边界）、ADR-0065、DA-11、DL-18、DL-59

## 背景

对话能力（问一问 / 说一说 / 重讲）的缺省后端是本机的 Claude Code CLI（stream-json 协议适配）。本机已卸载 Claude Code，且不再使用 Claude 的模型——缺省后端起不来，对话能力整体失效。DA-11 的边界（服务端喂上下文包、子进程只说薄协议行、写文件由服务端完成）不变，要换的只是后端。

本机的 GLM 接入条件：BigModel Coding Plan 密钥（本机已有）；BigModel 的 Anthropic 兼容端点 `https://open.bigmodel.cn/api/anthropic` 在 gix3 已验证可用（模型串小写，如 `glm-5.3`）；GLM-5.3 系的推理强度档位为 low / high / max。

## 选项

| 选项 | 优点 | 缺点 |
|---|---|---|
| A. 继续找claude 兼容 CLI，经 `ANTHROPIC_BASE_URL` 指到 BigModel | 零代码改动 | 依赖一个本机已不存在的 CLI；密钥要过环境变量，而接入层 safeEnv 会剥掉一切像密钥的变量 |
| B. 薄协议包装进程直连 BigModel HTTP（Anthropic 兼容端点） | 契约现成（stdin 上下文包 → stdout 薄协议行）；密钥走文件不经环境；流式、模型与强度都可控 | 自己维护端点适配（SSE 翻译、字段兼容降级） |
| C. 用应用内置的 zcode CLI | 现成 | 路径在应用包里、随应用自动更新，不是稳定接口 |

## 结论

采用 B：新增 `scripts/agent/glm-agent.mjs`（薄协议的 GLM 包装进程），`agentConfigFromEnv` 缺省后端由 claude CLI 改为它；`ARCH_AGENT_COMMAND` 覆盖与测试用假 agent 的契约不变。删除 claude 的 stream-json 适配（`claudeArgs` / `claudeLines` / `profileArgs` 与 `~/.claude/settings.json` 的读取）。

请求形状（已对端点实测确认）：`POST {ARCH_GLM_BASE_URL:-https://open.bigmodel.cn/api/anthropic}/v1/messages`，`Authorization: Bearer <密钥>`，`stream: true`；模型缺省 `glm-5.3-flash`；推理强度缺省 high，经 `thinking: { type: 'enabled', budget_tokens }` 传（low 4096 / high 16384 / max 32768，archdeck 档位 low/medium→low、high→high、xhigh/max→max）；SSE 的 `text_delta` 按行翻译成薄协议（`{` 开头的行原样透传）、`thinking_delta` 跳过、流结束补 `{"type":"done"}`（模型自己说了就不补）。

密钥只从文件读：`ARCH_GLM_KEY_FILE` → `~/.archdeck/glm-api-key` → 兜底解析 `~/.zcode/v2/provider_config.json` 的 bigmodel-api key；永不经环境变量（safeEnv 会剥）、不进日志。带图请求被端点拒收时去图重试一次并先输出一行说明。

## 后果

1. 「本机缺省」显示改为本机 GLM 缺省档（glm-5.3-flash · high，全局 `ARCH_AGENT_MODEL` / `ARCH_AGENT_EFFORT` 可覆盖）；`/agent/config` 的 local 字段同义。
2. 薄协议后端不回报模型名，`done` 事件的 `agent` 字段只报配置了按模式的模型与强度时才有。
3. 对话后端没有工具：包里的 queries 只读查询不再可调用（pack 本就带 skeleton / explainer / facts 摘要）；写入仍只有服务端的重讲落盘，DA-11 边界不变。
4. e2e 与单测的假 agent 契约不变；claude 适配的用例换成包装进程的本地 http 桩用例（tests/access/glmAgent.test.ts）。
5. `install-hooks` 的 claude / codex 目标是「被描述仓库里的编码智能体」的写前判定钩子，不经对话后端，保持不变（本机没有装过）。
