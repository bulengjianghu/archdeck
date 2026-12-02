# ADR-0094：与 GIX 融合——架构台退为架构能力，人只在 GIX 拍板

> **已被 [ADR-0098](./0098-standalone-product-and-agent-interface.md) 部分取代**（2026-12-01，第二十八轮定位变更）：架构台与 GIX 脱钩；决策 1、5 等取代，决策 3、4、6 延续，决策 2 的 C1–C7 转为智能体接口；逐条处置见 ADR-0098「取代表」。本文原样留痕。

- 状态：已采纳·部分实现（融合 W0；负责人 2026-11-23 裁 D1–D8「按建议」，2026-11-24 答 Q1–Q5）。W1 T1.1 已实现：I1 按提交取事实、`arch gate`（C3，02 GT-1–GT-9）；W2 T2.1 已实现：`arch diff`（C4，GD-1–GD-5）、`sketch-check --sketch`（I5，SK-1–SK-4）、`arch slice`（C2、C5，SL-1–SL-8）；W2 T2.3 已实现：任务视角（X5 深链的接收端，02 TV-1–TV-10）；W2 补丁（44 号裁决）已实现：D8 任务视角消费 `diffSides` / `checkSketchAgainstHead`（与 `arch diff`、`sketch-check --sketch` 同一口径）、D6 用词统一为「约定」、X5 缺 `base` 用 head 的父提交；W3 T3.2 已实现：C1 批量定位（02 LB-1–LB-5）、C2 草图校验（SV-1–SV-4）、回合后判定 `arch turn-check`（TC-1–TC-4，契约 X8）、写前判定的 ledger 本机不进提交（LG-1）、约定外（SK-6）与 W2 收尾（SK-5、GT-10、SL-9、TV-11、TV-12）；其余接口待 W4
- 日期：2026-11-24
- 决策人：项目负责人
- 裁决：契约待定 P1–P3、P5–P10 由主会话 2026-11-24 裁定并写入本文与契约；P4 待负责人定
- 修订：CLAUDE.md §4「只由人执行的两条命令」；02 U7、X6、L53；`docs/architecture/governance.md` 命令表；04 §4
- 关联：ADR-0015（架构治理）、ADR-0019（人拥有的写入）、ADR-0020（本地工作台）、ADR-0023（草图与指纹）、ADR-0090（次序规则、不变式的 `rule`）、ADR-0093（待办只有一份数据）
- 方案与契约（工作区 `plans/arch-desk-gix-fusion/`）：底稿 `00-fusion-draft.md`（§13、§14 为定论）、实施拆分 `10-implementation-plan.md`、契约 `20-contracts.md`（X1–X9）

## 背景

1. 架构台能证明一次改动「结构没变坏」，却没有触发点：写前判定靠智能体主动问，`ledger.jsonl` 只有 1 条；人要签的东西（`arch own`、基线、上百条「议」）堆在终端和 markdown 里。
2. GIX（work4/gix3，两道门：开始门、放行门）管工作怎么流动，能证明「行为对」，却看不到结构变坏——架构台第一次描述 gix-next 就发现内核 8 个子模块成环，GIX 的门都没拦。
3. 两边独立长出来的概念大多同构（底稿 §2）：图解骨架 ↔ 结构图、约定 ↔ 草图、偏离 ↔ 草图偏差、检查项 ↔ 棘轮门禁、方向题 ↔「议」。

## 决策

### 1. 边界

- **架构台不存流程**：任务、约定、检查项、运行、证据、卡、「等你」都不在架构台。
- **GIX 不存系统结构**：架构描述（模块、关系、层、场景、规矩、草图、讲解、基线、指纹）归架构台，GIX 只读切片与判定结果（GIX「不做知识库」不变）。
- **人只在 GIX 决定**：确认归属、规矩改动、新基线、「议」都经 GIX 的卡；架构台不再单独处理「人要做的决定」和「要派的活」。架构台保留为看懂系统、画草图、评审设计的地方（D7：对外以 GIX 为主）。
- 前提：不考虑没有 GIX、只有架构台的用法（底稿 §14）。

### 2. 相互调用

GIX → 架构台（执行机在有源码的机器上调，只读或只算不存）：

| 编号 | 调用 | 用在 | 契约 |
|---|---|---|---|
| C1 | 路径 → 模块（定位、影响面、是否跨层 / 动对外接口 / 改分层） | 开始门架构落点、难撤回 | X1、X9 §9.1（X4 `structuralHard` 同种类） |
| C2 | 校验草图 + 渲染落点图 | 开始门 | X9 §9.2（落点图同 X2 `--sketch`） |
| C3 | 架构检查 `arch gate`（守卫型：相对目标分支不新增违规、环、未描述依赖；附原则原文） | 放行门检查项，拦 | X3 |
| C4 | 结构差异 + 草图核对 → 偏离（稳定键 `sketch:<键>`） | 放行门「和约定对照」，只提示 | X4 |
| C5 | 渲染差异图 | 放行门 | X2 `--diff` |
| C6 | 合入后：哪些模块的描述 / 讲解过期 | 触发自建任务 | （W4 定） |
| C7 | 生成深链 | 门上「在架构台里看」 | X5 |

架构台 → GIX（经 GIX 的工具接口，只发请求，决定与流程归 GIX）：

| 编号 | 调用 | 用在 | 契约 |
|---|---|---|---|
| R1 | 请人决定：确认归属、规矩改动审批、架构议题（方向题格式） | GIX「等你」的「说明书」组 | X6 |
| R2 | 读任务履历（按文件路径查改过它的任务、约定摘要、偏离数） | 架构台模块「履历」 | X7 |
| R3 | 设计拆任务：设计版本 → GIX 立项 | 设计信息条 | （W4 定） |
| R4 | 说明书待修 → GIX 自建任务 | 核对里的「待修」 | （W4 定） |

**对外接口以 `plans/arch-desk-gix-fusion/20-contracts.md` 为准**：每份 JSON 带 `schemaVersion`，只增不破坏，破坏即升主版本；退出码 0 绿 / 1 红 / 2 没跑成；给人看的地方只用模块人话名称，模块 ID 放出处。锚点 `m:<模块 ID>` 与架构台地址的选中键、图解的 `data-arch` 同一个模块 ID；GIX 的 `ANCHOR_RE` 在 W1 T1.2 放宽为超集以收下它（裁 P1）。违规附原则原文；环与未描述依赖附父模块的 `abstraction`，标 fallback（裁 P9）。深链里的约定草图经履历同一组只读接口从 GIX 取（裁 P6）。

### 3. 门禁拦、偏离不拦

- 违反「一直是」的约束（骨架、持久草图、分层与次序规则、`rules.yaml`、环与棘轮）是**检查项**，拦合入；GIX 检查类别「架构」，守卫型（前后都应绿，判据是相对目标分支不新增），不要求改前红。
- 违反「这一次」的约定（任务级草图）是**偏离**，只提示（GIX R2 不破）。同一引擎、同一份描述。
- 试点期架构检查非必过、只在负责人点名的任务上登记（Q4）；证据级别为执行机（Q5）。

### 4. 实现约定

| 编号 | 约定 | 理由 |
|---|---|---|
| I1 | **模块归属用 head 的描述**：比较两个提交时，两边的代码事实都按同一份描述（head 的那份）归属与判定。D6 试点期描述在架构台 `model/<项目>/`，「head 的描述」即架构台当时检出的那份；描述将来进被描述项目的仓库后，取该项目 head 提交上的那份 | 两边描述不同时，「新增违规」会因归属变化凭空出现；同一份描述下只有代码变化会产生新增 |
| I5 | **外部草图的核验对象是 I1 在 head 上的加载结果**（head 的代码事实 + head 的描述），不是磁盘上那版描述，也不要求合入前先按 head 的代码更新描述 | 描述落后是常态，按磁盘描述核会把「描述没跟上」当成偏离 |
| 导出走子进程 | 定位图（`arch slice`）由 vite-node 子进程跑 `scripts/` 下一个独立的导出脚本，脚本调布局并把结果序列化成 SVG；仿 `arch baseline` 调布局量具（`measureClarityProcess` → `tests/layout/clarity/measure-cli.ts`）的做法。接入层（命令行、MCP）不直接 import 布局 | 布局在视图状态层，和接入层同一行、彼此不许依赖。子进程不动分层、不改骨架，也就不需要 `arch own`（主会话 2026-11-24 裁 P5，取代「新开导出层放在模型层之上、接入层之下」的写法） |
| ledger | 写前判定（`check_dependency`）与重新扫描照旧记 ledger。**本机开发时写到 git 不跟踪的 `governance/ledger.local.jsonl`**（包的 `.gitignore` 忽略）；**执行机的环境给 `ARCH_LEDGER=tracked`**（GIX `config.yaml` 的 `runner.env`，与 `ARCH_DESK` 同处）时照旧写入库的 `governance/ledger.jsonl`，执行机的临时 worktree 本来就不是人的工作树。页面写入（确认、草图、提前生效、归档）的记录不变。读的时候两份按时间合起来（02 LG-1） | 衡量写前判定是否真的发生（ledger 条数 / 执行会话数），又不让本机开发把 ledger 写进提交；用环境变量而不是猜「是不是执行机」，执行机那边一行配置就能保持现状 |
| 只读 | `arch gate`、`arch diff`、`arch sketch-check --sketch`、`arch slice` 只读：不写 ledger、基线、指纹 | 门上的判定是证据，不是改动 |
| 新增怎么算 | 架构检查的「新增」= 同一份描述下 base 与 head 各自实算再比；不注入 base 提交上的 `baseline.json`。基线文件继续只管 `lint:model` 的棘轮 | 试点期基线在架构台仓库，base 提交上没有；同一份描述下只有代码变化会产生新增（裁 P2） |
| 预检 | 环境预检 `arch gate --preflight` 放在 GIX 检查项的 `setup`，失败算环境异常；`commands` 里退出 2 照旧算未通过，GIX 不按类别分叉 | GIX runner 只认 126/127 为环境异常（裁 P3） |
| 版本 | GIX 只钉 `--schema`；证据里记下 `$ARCH_DESK` 的提交，只记不钉 | 契约只增不破坏，破坏即升主版本（裁 P10） |

### 5. `arch own` / `arch baseline` 的执行条件（Q1）

- **GIX 卡上有人的决定记录后**，这两条命令可由执行机执行（含智能体驱动的执行机），提交说明写卡号（`GIX-Card: K-n`）；决定仍是人做的，执行机只负责落盘。
- 其余情况仍只由人执行；AI 与子智能体遇到 `owned.changed` 或需要（重新）生成基线时，经 R1 发请求（GIX 未接通前在报告里列出，交给人）。
- MCP 仍不暴露这两条命令。
- 卡上的决定只授权卡上写明的那几个文件与那一条命令。W4 给 `arch own` 加 `--files`，只登记卡上的文件；在那之前，卡外的文件有 `owned.changed` 就不执行（裁 P8）。
- 「接受新的结构基线」不单列，并进规矩改动审批（`rule_change`，`after: ["baseline"]`，裁 P7）。
- 执行机的提交落在哪个仓库、随哪个合入请求（D6 试点期描述在架构台仓库）待负责人定（契约待定 P4）：A 留在架构台仓库，执行机直接提交到描述分支并写卡号；B 把描述迁进被描述仓库，随合入请求提交。

### 6. 描述对象：gix3 取代 gix-next

- 删除 `model/gix-next/`（融合分支首个提交 f4404db5），试点描述对象改为 gix3（D5，`work4/gix3`）；gix-next 描述只作历史，留在 git 历史与 `gix-next/model` 分支。
- `gix-next/model` 分支、`wt/gix-model` worktree、`.claude/launch.json` 的 `arch-desk-gix` 配置，等负责人确认后再清。

## 后果

- 架构台的待办页、「交给 AI」「归档」等派活与决定入口在 W4 移除或改指 GIX（A1、A2、A5、A9）；核对卡保留，只读，每条标「在 GIX：卡 / 任务」。
- 新增命令：`arch gate`、`arch diff`、`arch slice`、`arch link`，`sketch-check` 增 `--sketch`；JSON 一旦被 GIX 检查项依赖就锁死，改动按契约升版本。
- 架构台只支持 TS 事实：架构检查只在有描述、语言受支持的项目上启用，其余项目这一组为空、不报缺。
- 新增的风险是误拦（描述不准导致假违规）：试点两周记误拦与漏拦，再定是否由负责人在 GIX 规则页加「有描述的项目必须有架构检查」。
- 本 ADR 只定边界与约定；各接口的实现与验收按 `10-implementation-plan.md` 的 W1–W4 分波进行，实现后把状态改为「已实现」并补修订节。

## 实现状态

| 接口 | 状态 | 位置 |
|---|---|---|
| I1 按提交取事实 | 已实现（W1 T1.1）：`scripts/checkout.ts`（`cachedCheckout`、`resolveCommit`，冻结夹具共用）；两次加载各建一个查询核心，源码根经 `ARCH_SOURCE_ROOT_<项目>` 指到检出 | `scripts/checkout.ts`、`scripts/agent/gate.ts` |
| C3 `arch gate`（X3） | 已实现（W1 T1.1）：02 GT-1–GT-7；模型层 `compareGate`，接入层 `runGate` / `gatePreflight` / `gateTap` | `src/model/governance/branchGate.ts`、`scripts/agent/gate.ts`、`scripts/arch.ts` |
| C3 收尾（联调 33 A-1、A-2） | 已实现（W2 T2.1）：`ARCH_CHECKOUT_CACHE` 与按最近使用清理（GT-8）；预检与没跑成时打出「描述 arch-desk@<提交>」（GT-9） | `scripts/checkout.ts`、`scripts/agent/gate.ts` |
| C4 结构差异 `arch diff`（X4 §4.1） | 已实现（W2 T2.1）：02 GD-1–GD-5；模型层 `compareDiff`，接入层复用 gate 的检出与两次加载 | `src/model/governance/branchDiff.ts`、`scripts/agent/diff.ts` |
| I5 外部草图 `sketch-check --sketch`（X4 §4.2） | 已实现（W2 T2.1）：02 SK-1–SK-4；核 head 的加载结果；草图核验只看描述，代码里已有依赖的缺关系降为 info（SK-3，议） | `scripts/agent/diff.ts` |
| C2、C5 定位图 `arch slice`（X2） | 已实现（W2 T2.1）：02 SL-1–SL-8；内容在模型层 `sliceOf*`，排布与 SVG 在子进程跑的定位图导出（`present.canvas.export`，呈现层，按 P5 不改骨架）；过 GIX `explain_lint`（测试副本） | `src/model/governance/slice.ts`、`scripts/export/`、`scripts/agent/diff.ts` |
| 任务视角（X5 深链的接收端，原型 A3） | 已实现（W2 T2.3；W2 补丁 D8：实际与违规消费 `diffSides`、偏离消费 `checkSketchAgainstHead`，与 `arch diff` / `sketch-check --sketch` 同一份；缺 `base` 用 head 的父提交）：02 TV-1–TV-10。路由 `/p/<项目>/t/<任务号>`；当前描述叠在 head 提交的代码事实上（源码端点带 `at=<提交>` 走 I1 的检出，所以本视图有事实）；base 的事实与 base..head 改到的文件由 `/source/<项目>/task.json` 给，base 的治理报告在页面按同一份描述现算、与 head 一起交给 `compareGate`；约定草图先支持深链带文件路径（工作区根目录下）或内联原文，X7 的 `sketch=` 引用留桩（端点回 501） | `src/model/rework/taskView.ts`、`src/state/desk/browse/task.ts`、`src/state/transition/taskLink.ts`、`vite/readTask.ts`、`src/components/infobar/TaskBar.vue` |
| C1 批量定位、C2 草图校验（X9） | 已实现（W3 T3.2）：02 LB-1–LB-5、SV-1–SV-4；`arch locate --batch` / MCP `locate_paths`，`arch sketch validate [--svg]` | `src/model/governance/batchLocate.ts`、`scripts/agent/sketchValidate.ts`、`scripts/agent/service.ts` |
| 回合后判定 `arch turn-check`（X8，T3.2 hook 的架构台一侧） | 已实现（W3 T3.2）：02 TC-1–TC-4；只读、只提示，0 判完了 / 2 环境问题；GIX 的 Stop 钩子挂载归 GIX | `scripts/agent/turn.ts` |
| ledger 本机不进提交 | 已实现（W3 T3.2）：02 LG-1 | `vite/governanceStore.ts`、`scripts/agent/service.ts`、`.gitignore` |
| W2 收尾（49 号裁决） | 已实现（W3）：外部草图不套用待重连（SK-5，A-1）、约定外（SK-6，C-3）、消掉的违规（GT-10，A-3）、定位图最大宽度（SL-9，A-4）、只改 hash 参数也重新进入（TV-11，A-2）、`sel` 认草图实体（TV-12，C-2）；`model/gix3` 推到 580d491（A-5、A-6） | `src/model/intent/check.ts`、`src/model/rework/sketchAgainst.ts`、`src/model/governance/branchGate.ts`、`scripts/export/svg.ts`、`src/App.vue`、`src/state/sync/router.ts` |
| R1、R3、R4 的架构台一侧与界面收尾 A1、A2、A5、A9 | 已实现（W4 fx-a6）：02 WB-1–WB-9；待办页删除、画布角标读 GIX、核对卡只读并标去向（R1 决定卡 / R4 线索）、设计信息条「拆成任务」（R3）、归档按钮删除（触发入口 `arch sketch archive`）；GIX 一侧端点见接口约定 55，归 T4.1 | `src/integration/gix/client.ts`、`vite/gixPlugin.ts`、`src/state/sync/gix.ts`、`src/state/desk/browse/todoRoutes.ts` |
| C6 合入后过期检查 `arch stale`（X10）、R2 履历、A6–A8、GIX 客户端 | 已实现（W4 fx-a7）：02 MS-1–MS-4、GX-1–GX-7、EX-22、GT-11、LY-41；客户端与转发在 W4 合并时以 fx-a7 为底、并入 fx-a6 的幂等键与带 `archProject` 的 POST（59 §4，02 WB-9） | `scripts/agent/stale.ts`、`src/model/governance/stale.ts`、`src/integration/gix/`、`vite/gixPlugin.ts`、`src/components/views/HistoryDoc.vue` |
| W4 合并与补丁（59 号裁决） | 已实现（W4 fx-a8）：联调 54 A-1–A-6（SL-10、SV-5）、`gate --sketch` 约定内的新连线不判红（GT-12，C-1(a)；执行机的检查不写 ledger，C-2）、`turn-check` 干净时不说话（TC-5，G-2）、`own --files`（OW-1，P8）、`review --modules`（RV-1，57 C-1；执行条件同 own、MCP 不暴露）、草图 `yaml: null` 当取不到（GX-7，D-3）、「合入后自建」（GX-8，E-8）、X11 `source.ref` 写描述的 `source.commit`（WB-10，C-7）；契约 X3、X6、X7、X8、X10（含 §10.5 合入后尝试归档，C-8）、X11 同步 | `scripts/agent/gate.ts`、`scripts/agent/turn.ts`、`src/model/rework/sketchAgainst.ts`、`src/model/governance/slice.ts`、`vite/governanceStore.ts`、`scripts/agent/service.ts` |
| 收官修补（65 号裁决） | 已实现（fx-a9）：约定外只在挂载点以下判，`turn-check` 对挂载点之外的新依赖补一句「不在约定范围」、不进偏离卡（TC-6、SK-6 补述，C-2）；合入后自建任务以描述分支上带 `GIX-Task: <任务号>` 的提交为完成证据、同时重试归档（MS-5，契约 X10 §10.6，C-1；GIX 侧实现）；`owned.changed` 说法中性（X6，A-4）；已认可设计的动作区「拆成任务」主色、「回到起草」降次要并隔开（WB-11，A-5）；`sketch archive --design`（WB-8，A-6） | `scripts/agent/turn.ts`、`src/model/rework/sketchAgainst.ts`、`src/model/intent/owned.ts`、`src/components/infobar/ActionZone.vue` |
| C7 `arch link` | 待实现（契约 X5；GIX 现由自己拼深链） | — |
