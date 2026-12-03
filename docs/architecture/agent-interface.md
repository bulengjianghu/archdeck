# 智能体接口（CLI / MCP）规格

> 覆盖模块：agent 接口（命令行 `npm run arch`、MCP `npm run arch:mcp`）、描述写入 `vite/write/`（页面认可端点与智能体共用）、决定记录。
> 理由：[ADR-0098](../adr/0098-standalone-product-and-agent-interface.md)（定位、动作边界、接口原则）；规则：[02](../02-domain.md) PO、AP、DR、WR、EV、TS 组。
> 本文是 C8：取代 `governance.md` §5 的 CLI / MCP 对照表，以及 `plans/arch-desk-gix-fusion/20-contracts.md` 里与智能体相关的部分（旧编号 X1–X11 见 §11 映射，便于追溯）。L-API、L-UI、L-AGENT 三条线以本文为契约；JSON 样例在 `tests/fixtures/agent-interface/samples.json`，两边的契约测试读同一份。
> 状态：§0–§12 第二十八轮（大部分已实现，见各节）；§13–§16 **待实现**（第二十九轮，ADR-0099–0101；规则 CL、SY、AN 组与 AP-70–AP-79）。原状态：**待实现**（第二十八轮波 2）。已有命令的行为不变，只补 MCP 与去 GIX 措辞。C3、C5、C6 已实现（L-AGENT，§1、§12）。

## 0. 总则

### 0.1 两个外壳，一份结果（AP-1）

- 每个能力有一个 CLI 子命令和一个同名 MCP 工具（CLI 的空格与连字符换成下划线：`design new` ↔ `design_new`，`turn-check` ↔ `turn_check`）。
- CLI 加 `--json` 时 stdout 只有一份 JSON；MCP 工具返回 `content: [{ type: "text", text: <同一份 JSON> }]`。两者由同一个出口函数生成（同 `tasksOutput` 的做法），**逐字节相同**（`generatedAt` 除外）。
- CLI 不加 `--json` 时给人读的几行中文；内容是 JSON 的摘要，不另算。
- 只由人执行的 `own`、`baseline`、`review` 只有 CLI，**不进 MCP**（AP-2）；页面认可端点调同一个写入函数。

### 0.2 文档头（AP-3）

每份 JSON 顶层：

| 字段 | 说明 |
|---|---|
| `schemaVersion` | 整数，本文全部为 `1`；只增不破坏，删字段 / 改含义 / 改退出码含义升主版本 |
| `kind` | `arch.<命令>`，如 `arch.design.new`、`arch.sketch.write`、`arch.evidence` |
| `tool` | `arch 0098/1`（ADR 号 / 版本），只作展示 |
| `project` | 架构台项目 ID（`model/<项目>/` 目录名） |
| `generatedAt` | ISO 8601 |

- 消费方必须忽略不认识的字段；参数 `--schema 1` 可钉版本，不支持的版本退出 2、`error.code = "schema"`。
- 模块一律给 `{ "id", "name" }`：`id` 给机器，`name` 给人；提交号给完整 40 位。

### 0.3 退出码与错误（AP-4）

| 码 | 读命令 | 写命令 |
|---|---|---|
| 0 | 跑完了，绿 / 不判红绿 | 全部落盘（`write.ops.rejected = 0`） |
| 1 | 跑完了，红（gate 判红、validate 有格式错…） | 跑完了，**有没落的**：部分或全部操作被拒（字段错、ID 冲突、指纹不符、状态不允许）；返回值点名，已落的照常落盘 |
| 2 | 没跑成 | 没跑成：参数错、缺 `--said`、项目 / 设计不存在、描述加载失败、写盘失败（此时**什么都没写**） |

- 退出 2 且有 `--json` 时仍输出 `{ schemaVersion, kind, error: { code, message, hint? } }`；MCP 返回同一份并标 `isError: true`。
- `error.code` 取值（只增）：`usage`、`schema`、`project`、`design`、`sketch`、`said-required`、`state`、`source`、`base`、`head`、`checkout`、`load`、`io`、`anchor`、`internal`。
- 进度与提示一律走 stderr。

### 0.4 共同参数

| 参数 | 说明 |
|---|---|
| `--project <项目>` | 缺省取唯一项目或 `ARCH_PROJECT`；MCP 入参 `project`（可选） |
| `--json` | 见 0.1 |
| `--schema 1` | 见 0.2 |
| `--said "<人的原话>"` | 关口动作必填，见 §5；MCP 入参 `said` |
| `--by <名>` | 执行者名，缺省 `agent`；MCP 入参 `by`；只作记录 |
| 相对路径 | 按调用方工作目录（`INIT_CWD`，没有时 `process.cwd()`）解析（延续 fusion 契约 §0.3） |
| 源码根 | `ARCH_SOURCE_ROOT_<项目>`（项目 ID 大写、非字母数字换成 `_`）优先，否则工作区根目录 + `system.source.repo`（G1）。自项目（`repo` 与架构台包同名）缺省读运行中的架构台包（G22），**只在描述就在这个包里时成立**：`ARCH_MODEL_ROOT` 指到包外的描述（例如拿另一份架构台的描述走一趟）又没设变量时，不悄悄拿运行中的包当源码，读命令与 `install-hooks` 退出 2、`error.code = "source"`，`message` 写明该设哪个变量（AP-59，T6 N12①）。智能体可从 `overview` 的 `sourceRoot` 核对架构台读的是哪份代码 |

## 1. 命令总表

「补」= 本轮新增；「C3」= 已有 CLI、本轮补进 MCP；「有」= CLI 与 MCP 都已有，行为不变。

| 编号 | CLI | MCP 工具 | 读 / 写 | 人的原话 | 状态 |
|---|---|---|---|---|---|
| C1 | `design new` | `design_new` | 写 | 选填 | 补 |
| C1 | `sketch write` | `sketch_write` | 写 | 选填 | 补 |
| C1 | `explainer write` | `explainer_write` | 写（读物） | 选填 | 补 |
| C1 | `design note` | `design_note` | 写（设计记录） | 选填 | 补（本文补，见 §7.4） |
| C1 | `design goal` | `design_goal` | 写 | **必填** | 补 |
| C1 | `design withdraw` | `design_withdraw` | 写 | **必填** | 补 |
| C1 | `design handoff` | `design_handoff` | 写 | 关项**必填**，加项选填 | 补 |
| C1 | `design abandon` | `design_abandon` | 写 | **必填** | 补 |
| C1 | `role set` | `role_set` | 写 | **必填** | 补 |
| C1 | `sketch early` | `sketch_early` | 写 | **必填**（改为智能体可执行） | 改 + C3 |
| C1 | `sketch archive` | `sketch_archive` | 写 | **必填** | 改（加 `--said`） |
| C1 | `describe write` | `describe_write` | 写（当前描述） | 选填 | 补（T6 B1，§7.9，议） |
| C2 | `design status` | `design_status` | 读 | — | 补 |
| C2 | `design link` | `design_link` | 读 | — | 补（取代 X5 / 待实现的 `arch link`） |
| C3 | `gate` | `gate` | 读 | — | C3 已实现 |
| C3 | `diff` | `diff` | 读 | — | C3 已实现 |
| C3 | `slice` | `slice` | 读 | — | C3 已实现 |
| C3 | `summary` | `summary` | 读 | — | C3 已实现 |
| C3 | `turn-check` | `turn_check` | 读 | — | C3 已实现；加 `--design`（§12.3） |
| C3 | `stale` | `stale` | 读 | — | C3 已实现 |
| C3 | `sketch validate` | `sketch_validate` | 读 | — | C3 已实现 |
| C3 | `npm run lint:model -- --project P --json` | `lint_model` | 读 | — | 补（T6 N9，AP-42，议）：同一个函数 `vite/lintModel.ts` 的 `runLintModel`，同一份 JSON |
| C4 | `evidence <锚点>` | `evidence` | 读 | — | 补 |
| C6 | `install-hooks` | —（只 CLI，改本机配置） | 写本机 | — | 补，已实现（§12.2） |
| C9 | `tasks` | `tasks` | 读 | — | 有，加阶段（§9） |
| 原则 | `principles`、`conclusion`、`trace up` / `trace down`、`history`、`principles diff` | `principles`、`conclusion`、`trace_up` / `trace_down`、`history`、`principles_diff` | 读 | — | 补（第二十九轮，§13） |
| 原则 | `principles write --bootstrap` | `principles_write` | 写（只回填一次） | **必填** | 补（§13.5） |
| 说 | `say-context` | `say_context` | 读 | — | 补（§15） |
| 锚点 | `anchor check` / `anchor locate` | `anchor_check` / `anchor_locate` | 读 | — | 补（§16） |
| 锚点 | `anchor refresh` | `anchor_refresh` | 写 | **必填** | 补（§16） |
| — | `own`、`baseline`、`review` | **不进 MCP** | 写（人） | — | 有；只由人执行或经页面认可（§10） |
| — | 其余查询（`projects`、`overview`、`locate`、`check`、`violations`、`cycles`、`rescan`、`issues`、`hotspots`、`coupling`、`impact`、`metrics`、`tiers`、`strata`、`place`、`surface`、`sketch-check`、`report`、`classify`、`explainer`（盖章）） | 已有 MCP 的照旧；`explainer`（盖章）、`classify` 不补进 MCP | 读 | — | 有 |

C3 七个工具的入参与命令行参数一一对应（`--x-y` ↔ `xY`；`slice` 的 `--modules a,b` ↔ `modules: string[]`，`summary` 的 `--ids` ↔ `ids: string[]`；`turn_check` 另有 `format: "json" | "text"`，`text` 同 `--text`）；文件参数（`sketch`、`accepted`）给路径，相对路径按 MCP 进程的工作目录解析（§0.4）；只出 JSON 的命令不支持 `--svg <文件>`、`--tap`、`--preflight` 这些写文件或只给人看的开关（AP-51）。没跑成时返回与命令行退出 2 相同的错误文档并标 `isError`；参数错（`usage`）的 `message` 按外壳写（AP-52）。MCP 与命令行一样，在 git worktree 里没设 `ARCH_WORKSPACE_ROOT` 时推导工作区根目录（G23，AP-50）。

MCP 现有 21 个工具的名字不变（`list_projects`、`overview`、`locate`、`locate_paths`、`check_dependency`、`list_violations`、`list_cycles`、`rescan`、`issues`、`hotspots`、`coupling`、`surface`、`impact`、`metrics`、`tiers`、`strata`、`place`、`sketch_check`、`tasks`、`sketch_archive`、`prevention_report`）。

`locate` 另认模块名（AP-40，议，T6 N10）：给的不是模块 ID、也不是清单里的文件时按名称查——名称相同（不分大小写、去空白）的唯一一个直接给模块；几个都沾边时返回 `{ kind: "candidates", query, candidates: [{ id, name }] }`。

## 2. 写入层（`vite/write/`，页面端点、CLI、MCP 共用）

写入函数从各自的 `vite/*.ts` 收进一层 `vite/write/`（接入层「描述写入」，`access.store`）；页面路由与 `scripts/agent/` 都只调这一层（AP-5）。先做行为不变的重构，再加命令（CLAUDE.md §2-7）。

```ts
// vite/write/types.ts
export interface WriteCtx {
  modelRoot: string            // model/ 根
  project: string
  root: string                 // 源码根（代码事实、hints.undescribed 用）；设计的 base.commit 不取它，取描述目录所在仓库的 HEAD（headModel）
  actor: { kind: 'human' | 'agent'; via: 'ui' | 'cli' | 'mcp'; name?: string }
  said?: string                // 人的原话（§5）
  reason?: string              // 界面认可写的理由
  now?: () => Date             // 测试注入
}
export type WriteResult = WriteDoc   // §3 的形状（不含文档头，由出口函数补）
```

| 函数（`vite/write/index.ts` 导出） | 由哪些现有函数收进来 | 用在 |
|---|---|---|
| `newDesign(ctx, { id, name, goal?, mount?, lifetime?, supersedes? })` | `writeSketch.createDesign` | C1 `design new` |
| `writeSketches(ctx, design, { sketches?: [{ mount, yaml, expect? }], ops?: DesignEditOp[], withdraw?: number[], expect?: Record<mount, sha1> })` | `writeSketch.saveDesignSketches`（指纹比对、`validateSketch`、YAML 合并）+ 模型层 `applyDesignEdit` / `isolateBySheet` / `validateEditBlock` | C1 `sketch write` |
| `writeExplainer(ctx, { design?, module, html, notes? })` | `writeExplainer.applyRenarrate`（`judgeRenarrate` + 盖章）、`designNotes.saveDesignExplainer` | C1 `explainer write`；页面「重新讲 ›」 |
| `writeNotes(ctx, design, ops: RecordOp[])` | `designNotes.applyRecordOps`、`editRecord` | C1 `design note` |
| `setGoal(ctx, design, goal)` | `designNotes.setDesignGoal` | C1 `design goal` |
| `setStatus(ctx, design, { action: 'accept' \| 'withdraw' \| 'abandon', sketches?, estimate? })` | `designStatus.setDesignStatus` | 页面「认可」；C1 `design withdraw` / `abandon` |
| `handoff(ctx, design, { add?: (HandoffItem & { after?: 'merge' })[], close?: { id: string /* h<N> */, outcome: 'done' \| 'dropped' }[] })` | `notes.closeHandoff` 改写：关项按 `id` 找条目，找不到 `rejected`（`refused`），**不新建**；加项按 `key`（原话 \| 去处）去重——同 `key` 已有开着的条目时不重复加、返回原编号，否则分配新 `h<N>` | C1 `design handoff` |
| `early(ctx, design, { action: 'preview' \| 'apply' \| 'revert' })` | `writeModel.earlyState` | C1 `sketch early` |
| `archive(ctx, design, { preview?: boolean })` | `writeModel.archiveDesign` / `archivePreview` | C1 `sketch archive` |
| `acceptDeviation(ctx, design, { deviation, reason })` | `writeModel.appendAccepted` | 页面「认可偏差」 |
| `appendReviewed(ctx, entries)`、`appendAllow(ctx, …)`、`appendIgnore(ctx, …)` | `writeModel` 同名 | 页面认可类 |
| `waiveInbound(ctx, design, { module, reason })` | 新（检查单「写理由放行」，W4-2） | 页面 |
| `setRole(ctx, { module, role })` | `writeModel.appendRole` | C1 `role set` |
| `writeDescription(ctx, { design?, files: [{ path, yaml?, delete?, expect? }], sourceCommit? })` | 新（T6 B1） | C1 `describe write`（§7.9） |
| `own(ctx, { files?, expect? })`、`baseline(ctx, { expect? })` | `governanceStore` 现有 | 页面二次确认（必带 `expect`）；CLI（人，可不带） |
| `appendDecision(ctx, record)` | 新（§4） | 以上每个函数内部调用 |

- **一次写动作是一个事务**（WR-5）。范围：这次动作要改的全部文件——草图、`design.yaml`、`changes.json`、`notes.yaml`、`estimate.json`、图解、`owned.json`（指纹）、原话附件——加上决定记录那一行。**唯一的提交点是日志状态写成 `committed`**：之前任何时候中断都完整回滚，之后只做清理。
  1. **取锁**：独占创建（`O_EXCL`）`governance/.write.lock`，内容 `{ owner: <随机 128 位>, pid, host, startedAt }`。已存在时：
     - **只凭「持有者已死」接管，不凭时间**：锁里的 `host` 是本机、且 `pid` 已不在（`kill(pid, 0)` 报不存在）才算失效；`host` 不是本机的锁永不自动接管（退出 2、`io`，提示人确认后删）；持有者活着就一直等，每 100 ms 重试，5 s 仍拿不到退出 2、`io`（一次写动作是秒级的，活着的持有者不会被抢）。
     - **接管不删别人的新锁**：把判为失效的锁 `rename` 成 `governance/.write.lock.stale-<自己的 owner>`（rename 原子，同一时刻只有一个接管者能把那一份挪走）；再读挪走的文件，`owner` 必须等于刚才判为失效的那一份——不等说明挪走的是别人刚建的新锁，立刻用 `link` 把它放回原名（原名已被占则说明又有新锁，放弃并删掉挪走的副本前先确认其持有者已死，否则退出 2）后重新排队；相等才删掉副本、`O_EXCL` 创建自己的锁。
     - **持有者自检**：第 6 步提交前重读锁文件，`owner` 不是自己（被误接管）就按第 0 步回滚、退出 2、`io`，不提交。
     - 拿到锁后先做第 0 步「恢复」。
     - 实现验收场景：活着的持有者持锁超过 10 分钟不被抢；两个进程同时接管同一把死锁只有一个进入；接管者不会删掉另一个接管者刚建的锁。
  2. **算**：在内存里算出全部新内容（校验、合并、指纹、决定记录那一行都在这一步）；任何拒绝都在这里定，`rejected` 的操作不改任何文件。全部被拒时仍要写决定记录的（WR-2：全拒不加版本号），事务里只有决定记录那一行。
  3. **准备**：全部新内容写成同目录临时文件；写日志 `governance/.write-journal.json`（先写临时再 rename），状态 `prepared`，内容：每个目标文件的临时文件名、备份名或「原来没有」，`decisions.jsonl` 追加前的字节长度 `decisionsSize` 与要追加的那一行。
  4. **换上**：依次把原文件改名为备份、临时文件改名为目标。
  5. **追加记录**：把那一行追加到 `decisions.jsonl`。
  6. **提交**：日志状态改写为 `committed`（写临时再 rename）。**这一步完成即写成功。**
  7. **清理**：删备份、删日志、删锁。
  - **第 0 步恢复**（取锁后、以及 `lint:model` 发现残留日志时报错提示）：日志是 `prepared` → 回滚：目标文件改回备份（原来没有的删掉）、删临时文件，把 `decisions.jsonl` 截断到 `decisionsSize`（追加了一半或已经追加完都能撤回；有锁时没有别的写入者），删日志。日志是 `committed` → 前滚：删剩下的备份与日志，不碰目标文件与记录。
  - 各处中断的结果：第 3–4 步中断 → 回滚，等于没写；第 5 步追加到一半或追加完但没到第 6 步 → 回滚，文件与记录一起撤回；第 6 步之后、清理到一半 → 前滚，写成功。所以「退出 2 = 什么都没写，也没有决定记录」，「返回了 `WriteResult` = 文件与记录都在」。
  - 第 2–6 步内的失败（磁盘满、权限）当场按第 0 步回滚，退出 2、`io`。
  - 页面刷新：文件监听在日志存在期间不推送，删日志后推一次（PO-11），页面只看得到写前或写后。
  - 只改一个文件、不涉及设计的写（`allow`、`ignore`、`reviewed`、`role`、`own`、`baseline`）走同一套步骤，没有特例。
- **指纹**（ADR-0098 G0-1 c，X6）：起草中的设计草图（`designs/<设计>/sketches/*.yaml`，设计状态为起草中）由智能体经写入层代写，**不登记指纹**，`lint:model` 的 `owned.changed` 不查它们（并发靠写入时的 `--expect` 比对）；人在界面「认可」时由同一事务把各张草图登记进 `owned.json`（认可 = 人接手，与 `approval.sketches` 同一份指纹）；「回到起草」带人的原话，同一事务去掉这些条目；归档晋升后的持久草图 `intent/*.yaml` 照旧登记。`design.yaml`、`intent/roles.yaml` 等其余人拥有的文件，经写入层写时（关口动作带原话）同步登记。所以 `writeSketches`、`newDesign` 对起草中的草图只用读取时的 sha1 做并发比对（`expect`），不碰 `owned.json`；`setStatus({ action: "accept" })` 在同一事务里登记各张草图，`setStatus({ action: "withdraw" })` 去掉它们。
- **错误不再抛给路由映射**：函数返回 §3 的 `WriteResult`（含 `rejected[].code`），页面路由把它原样回给页面：applied、partial、rejected 都返回 HTTP 200，页面看 `outcome`；必填的理由缺了返回 400（PO-20）；没跑成时写入函数抛 `WriteFailure`，由路由映射成错误状态。CLI / MCP 按 §0.3 给退出码。
- 认可前检查单的纯函数从 `src/state/desk/edit/checklist.ts` 下沉到模型层 `src/model/changes/checklist.ts`（`checklistOf(design, notes, explainers) → Checklist`、`acceptGate(checklist) → string | null`），页面与 `design status` 同一个函数；「未保存的张」一类随编辑会话撤掉（AP-7）。

## 3. 写入结果（J）的统一形状

所有写命令（含页面认可端点）返回同一形状（WR-1、WR-2）：

```jsonc
{
  "schemaVersion": 1, "kind": "arch.sketch.write", "tool": "arch 0098/1",
  "project": "media-web-player", "generatedAt": "2026-12-01T10:00:00Z",
  "design": "mp103-session",                 // 不涉及设计的写（role、own…）没有
  "outcome": "partial",                      // applied | partial | rejected
  "summary": "改了 5 项 · 2 项没落（字段格式错 1、ID 冲突 1）",
  "write": { "seq": 13, "ops": { "total": 7, "applied": 5, "rejected": 2 } },   // seq：设计版本号，见下表
  "applied":  [ { "op": 0, "kind": "addModule", "sketch": "pipeline.timeline", "target": "pipeline.timeline.gate" } ],
  "rejected": [
    { "op": 3, "kind": "updateModule", "sketch": "pipeline.timeline", "target": "pipeline.timeline.stall",
      "code": "field", "field": "role", "value": "kernel", "message": "role 只能是 core / shared / bus / port / adapter" },
    { "op": 5, "kind": "addModule", "sketch": "pipeline.timeline", "target": "pipeline.timeline.gate",
      "code": "id-conflict", "message": "ID 已在草图「播放决策律」里", "conflictWith": { "sketch": "pipeline.decision" } }
  ],
  "saved": { "ok": true, "through": 13, "files": [ { "path": "designs/mp103-session/sketches/pipeline.timeline.yaml", "sha1": "…" } ] },
  "hints": {
    "undescribed": [ { "from": { "id": "…", "name": "…" }, "to": { "id": "…", "name": "…" }, "evidence": "d:a->b@design:mp103-session" } ]
  },
  "decision": { "id": "D-20261201T100000Z-3f9a1c" }
}
```

| 字段 | 规则 |
|---|---|
| `outcome` | `applied` = 全落；`partial` = 有落有拒（退出 1）；`rejected` = 一项没落（退出 1）。没跑成不在这里（退出 2，§0.3） |
| `summary` | 人话一行「改了 N 项 · M 项没落（原因计数）」，单位是**操作**；撤回写「撤回 k 项」 |
| `write.seq` / `saved.through` | **设计版本号**：一个设计每次「至少改了一个设计目录下的文件」的写动作（任何 `action`：`design.new`、`sketch.write`、`design.note`、设计内的 `explainer.write`、`design.goal`、状态与交接、页面认可……）让它加 1，从 1 起（`design.new` 即 1）。`write.seq` = 这次写入得到的版本号，全部被拒、什么都没改时为 `null`、不加 1；`saved.through` = 写完后这个设计的当前版本号（全拒时就是原来的号）。版本号记在每条决定记录的 `result.version`，取最大值即当前版本。**不属于设计的写**（`role`、`own`、`baseline`、`allow`、`ignore`、`reviewed`）没有 `write.seq` 与 `saved.through` 两个字段 |
| `rejected[].code` | `field`（字段格式错：点名 `field`、`value`）、`id-conflict`（ID 冲突，操作级没落，带 `conflictWith`）、`fingerprint`（文件在读取后被改过：带 `expected` / `actual`，整张没落）、`state`（设计状态不允许：已认可锁定等）、`dependent`（依赖的前一项没落，带 `dependsOn`）、`refused`（模型层拒绝：操作做不成，带原因） |
| 坏字段只丢自己、按操作计（WR-3） | 整份写入（`--file`）时字段格式错拦**整张**写入并列出全部错字段；按操作写入（`--ops`）时**按操作落**：坏的那一条不落，依赖它的连带不落（`dependent`），其余照常落盘，`rejected[]` 逐条列明；撤回做不成整次不落（同 X29 按操作隔离、DL-125 取值宽进）。「不产生半成品」= 每条操作整条落或整条不落，不要求整次全有或全无 |
| ID 冲突（WR-4） | 关系 ID 在整个设计内唯一（跨张）；冲突的操作不落，不改名不猜 |
| `saved` | `{ ok: true, through, files[{path, sha1}] }`；落盘失败不在这里，退出 2、什么都没写 |
| `hints.undescribed` | 只 `sketch write` 有（W8，O12）：写入后在本设计涉及的层上，代码事实里有、草图里没有的模块对；只提示、不拦；有代码事实时才算，没有时为 `null` 并在 `hints.note` 写原因。「涉及的层」（TS-14，议）= 有改动项的那几张草图，且至少一端与改动到的模块同支（相同、祖先或后代）；层上与这次改动无关的旧关系不列 |
| `hints.changes` | 只 `sketch write` 有（AP-36，议）：写完后开着的改动项 `[{ n, key, summary }]`（编号表里没撤回的），`withdraw` 用它的 `n` |
| 形状错点名字段（WR-18，议） | 操作的形状错（多出字段、缺字段、类型不对）同样带 `field`、`value`：`field` 取第一个出错的字段，`value` 为它的取值，`message` 列全 |
| `decision` | 本次写入记下的决定记录 ID（§4） |

连续例（同一设计）：`design new` → `seq 1, through 1`；`sketch write` 部分落 → `seq 2, through 2`；`design note` → `seq 3, through 3`；`explainer write --design` → `seq 4, through 4`（讲解记录 `refs.basis = { kind: "design", design, version: 4 }` 指的是写入后的内容版本）；再一次 `sketch write` 全被拒（指纹不符）→ `seq null, through 4`；改正后再写 → `seq 5, through 5`。

## 4. 决定记录（界面与智能体共用）

**存放**（DR-1）：每个项目一份只追加的 `model/<项目>/governance/decisions.jsonl`，一行一条，UTF-8；由写入层 `appendDecision` 以 `O_APPEND` 单次写入一行（单行 < 4 KB，超出的 `said` 截断并记 `saidTruncated: true`，全文另存 `governance/decisions/<id>.txt`）。不登记指纹；随提交入库（同 `ledger.jsonl`）。页面「设计」页的设计记录按 `design` 过滤显示；`design status` 同一份。

**格式**（DR-2）：

```jsonc
{
  "id": "D-20261201T100000Z-3f9a1c",          // D-<UTC 时间到秒>-<6 位随机十六进制>
  "at": "2026-12-01T10:00:00Z",
  "actor": { "kind": "agent", "via": "mcp", "name": "agent" },   // human | agent；ui | cli | mcp
  "action": "design.withdraw",                 // 见下表
  "design": "mp103-session",                   // 可省：不属于设计的动作
  "targets": [ "m:pipeline.timeline@design:mp103-session" ],   // 锚点（§6，设计里的带 @design:），可省
  "said": "回到起草，把门控挪到拉流内核下面",      // 人的原话（§5），关口动作必有
  "reason": "…",                               // 界面认可时人写的理由，可省
  "result": { "outcome": "applied", "summary": "…", "version": 13 },   // 设计版本号（§3）；不属于设计或全拒时没有
  "refs": { "files": [ { "path": "designs/mp103-session/design.yaml", "sha1": "…" } ] }
}
```

| `action` | 谁 | 人的原话 / 理由 |
|---|---|---|
| `design.accept` | 界面 | 理由可省 |
| `deviation.accept` | 界面 | 理由必填 |
| `inbound.waive`（核心模块无入边放行） | 界面 | 理由必填 |
| `reviewed`、`allow`、`ignore` | 界面 | `allow`、`ignore` 理由必填；`reviewed` 可省 |
| `own`、`baseline` | 界面（二次确认）/ 人在终端 | — |
| `explainer.renarrate`（**讲解记录**，界面「重新讲」） | 界面 | — ；`refs.basis` 写基于哪一版描述：`{ kind: "current", commit }` 或 `{ kind: "design", design, version }`（§3 的设计版本号） |
| `explainer.write` | 智能体 | 选填；同样写 `refs.basis` |
| `design.new`、`sketch.write`、`design.note` | 智能体 | 选填 |
| `design.goal`、`design.withdraw`、`design.abandon`、`design.handoff.close`、`design.early`、`design.early.revert`、`design.archive`、`role.set`；`design.note` 中含 `keeps` 或 `voidNote` 的 | 智能体 | **`said` 必填** |
| `design.handoff.add` | 智能体 | 选填 |
| `describe.write`（写当前描述，T6 B1） | 智能体 | 选填；有设计时带 `design`（只做关联，不算设计版本） |

- 读法宽进（DR-3）：坏行只丢自己并在 `design status` 的 `warnings` 里点名；不认识的 `action` 照样显示原文。
- 决定记录**不是**设计记录里的「讨论决定」（`notes.yaml` 的 `decisions[] d<N>`，04 §5）：前者是动作留痕，后者是讨论里定下的设计取舍，二者都在「设计」页的设计记录里、分两组显示（DR-4）。

## 5. `--said` 规则

- **必填范围**（DR-5）：ADR-0098 决策 3 里「智能体，带人的原话」各行 —— `design goal`、`design withdraw`、`design abandon`、`design handoff --close`、`sketch early`（apply / revert）、`sketch archive`（非 `--preview`）、`role set`；以及 `design note` 里带 `keeps` 的 `noteDecision` 与 `voidNote`（人对「基线之后已变」「记录与草图不一致」的表态，DL-92、DL-93）。缺了退出 2，`error.code = "said-required"`，什么都不写。
- **合法**（DR-6）：去首尾空白后非空、至少 2 个字符、不超过 2000 字；不得与命令参数原样相同（防把命令当原话）——不合法同样 `said-required`，`message` 写原因。
- **原样保存**：不改写、不翻译、不截断（超 4 KB 的另存见 §4）。架构台无法验证原话真伪，技能（C5）规定智能体只能填人在对话里说的话，并在设计记录里能被人看到、追问。
- **选填范围**：其余写命令可带，带了照样记。页面认可没有 `said`，用 `reason`（理由）。

## 6. 「依据」锚点语法（EV-1）

`arch evidence <锚点>` 与界面「依据 ›」同源：同一个函数 `evidenceOf(core, anchor)`（模型层 `src/model/rework/evidence.ts`，接入层只取数），界面不加工（ADR-0098 决策 4）。

```text
<锚点>   ::= <种类> ":" <键> [ "@" <上下文> ]
<种类>   ::= m | r | d | b | t | x | f | u | go | pr | cl | sd | ds      第二十九轮加后五种，见 §14
<上下文> ::= <提交> | "design:" <设计 ID> | "current"        缺省 current
```

| 种类 | 键 | 指什么 | 例 |
|---|---|---|---|
| `m` | 模块 ID | 一个模块 | `m:pipeline.provider.pull` |
| `r` | 关系 ID | 描述里的一条交互 | `r:rel.kit.provider.cmd` |
| `d` | `<依赖方模块>-><被依赖方模块>` | 一条模块级代码依赖 | `d:kit.session->pipeline.provider` |
| `b` | `<视图节点>=><视图节点>` | 本层一对模块（对照的「一处」、关系总览的一格），同选中键 V18 | `b:kit=>pipeline.provider` |
| `t` | 待办稳定键 | 核对里的一件（0093 `desk.todo`） | `t:violation:kit.session->web.base` |
| `x` | `<偏差种类>:<实体 ID>`，须带 `@design:` | 设计任务单的一项 / 草图偏差（X4 稳定键） | `x:missing-relation:rel.sk.gate@design:mp103-session` |
| `f` | `<文件路径>[:<行>]` | 源码文件（相对源码根） | `f:src/pull/kernel.ts:120` |
| `u` | 规则编号 | 一条架构规则 / 门禁规则 | `u:order` |

- `m`、`r`、`d` 与地址栏选中键、图解 `data-arch`、旧契约 X1 同一套前缀与字符串（延续）。
- **可复制的锚点必须自带上下文**（EV-7）：设计里的结论（检查单项、任务单项、`hints.undescribed`、决定记录 `targets`、`copyRef`、`command`）一律带 `@design:<设计 ID>`；历史提交上的结论带 `@<提交>`；只有当前版本的结论可以省略（= `@current`）。地址栏的选中键（`sel=m:…`）不带上下文，上下文由路由给；页面「复制给智能体的引用」复制的是带上下文的锚点，与 CLI 查询同一份。
- 返回（EV-2）：

```jsonc
{ "schemaVersion": 1, "kind": "arch.evidence", "project": "…", "generatedAt": "…",
  "anchor": "b:kit=>pipeline.provider", "context": { "kind": "current", "commit": "94db1ac7…" },
  "subject": { "kind": "pair", "from": { "id": "kit", "name": "播放器 Kit" }, "to": { "id": "pipeline.provider", "name": "管线族 Provider" } },
  "conclusion": "本处差异 3 条：缺代码依据 2、没写进描述 1；另 1 条暂时核不了",
  "items": [
    { "kind": "model",  "path": "model/media-web-player/modules/kit.yaml", "line": 42, "endLine": 48, "text": "<原文>" },
    { "kind": "fact",   "file": "src/kit/session.ts", "line": 88, "form": "invokes", "carriedBy": null, "missing": false },
    { "kind": "fact",   "file": null, "missing": true, "expected": "r:rel.kit.provider.cmd 的承载段 2" },
    { "kind": "rule",   "id": "order", "title": "依赖只能向下", "raw": "<rules.yaml 原文>" },
    { "kind": "check",  "tool": "lint:model", "code": "fact.unconfirmed", "raw": "<原始输出一行>" }
  ],
  "todo": [ "t:…" ],                         // 这一处对应的件（ADR-0097 决策 1），可空
  "command": "npm run arch -- evidence 'b:kit=>pipeline.provider' --project media-web-player --json",
  "copyRef": "架构台 media-web-player · 播放器 Kit ⇄ 管线族 Provider（b:kit=>pipeline.provider）· arch evidence 'b:kit=>pipeline.provider'"
}
```

- `items[].kind` 只有 `model`、`fact`、`rule`、`check` 四种（第一层原样）；顺序固定 model → fact → rule → check（EV-3）。
- 锚点解析不了：退出 2，`error.code = "anchor"`；解析得了但没有证据：退出 0，`items: []`、`conclusion` 写「没有找到依据：原因」（EV-4）。
- 界面「复制给智能体的引用」就是 `copyRef`（EV-5）。

## 7. C1 写入命令

### 7.1 `design new`

```text
arch design new --project P --id <设计 ID> --name <名称> [--goal <文本>] [--mount <模块 ID | root>] [--lifetime until-implemented|persistent] [--supersedes <持久草图 ID>] [--said …] [--json]
```

- 写 `designs/<ID>/design.yaml`（`status: draft`、`base.commit` = **描述目录所在仓库的 HEAD**，经 `readGit.headModel` 取得，与现在页面新建设计同一口径；取不到时照现有回退：不写 `base`，底稿用当前版本）与 `sketches/<mount>.yaml`（底稿按 X18 从这一版描述复制，`--mount` 缺省 `root`）；ID 已存在 → `rejected`、`code: "state"`。
- 返回 §3 形状，另加 `link`（同 §8.2）。MCP 入参：`{ project?, id, name, goal?, mount?, lifetime?, supersedes?, said?, by? }`。

### 7.2 `sketch write`

```text
arch sketch write --project P --design D (--file <草图.yaml> --sketch <挂载点> | --ops <ops.json>) [--expect <sha1> | --expect-json <{mount: sha1}>] [--said …] [--json]
```

- **整份写入** `--file`：一张草图全文（格式 04 §3.10）；格式错拦整张（WR-3）。
- **按操作写入** `--ops`：`{ "ops": DesignEditOp[], "withdraw"?: number[] }`——与 AI 改动块同一套操作与校验（`validateEditBlock`，02 X 组、0066 决策 1–6）；`withdraw` 是要撤回的改动项号（DL-2）。按张隔离、坏项只丢自己（WR-3）。
- `--expect`：读取时的指纹；不符整张 `fingerprint`。不给时写入层在一次写内读—改—写，仍做文件锁内的指纹比对。
- 已认可（锁定）的设计：全部 `state`，`message`「设计已认可，先 design withdraw」。
- 元信息（有效期、替换对象）用操作 `{ "op": "edit", "sketch": "<挂载点>", "edit": { "op": "setMeta", "patch": { "lifetime": "persistent", "supersedes": "skeleton" } } }`。
- 返回 §3 形状，含 `hints.undescribed`。MCP 入参：`{ project?, design, sketch?, yaml?, ops?, withdraw?, expect?, said?, by? }`（`yaml` 为整份全文，与 `--file` 二选一）。

### 7.3 `explainer write`

```text
arch explainer write --project P --module <模块 ID> --file <图解.html> [--design D] [--notes <讲法.md>] [--said …] [--json]
```

- 经同一判别 `judgeRenarrate`（三问：不进指纹、不改事实、不碰约束）与依据盖章，通过才替换旧图解；不通过 `rejected`、`code: "refused"`、`message` 列判别原因。`--design` 给了写设计里的图解（`designs/<D>/explainers/`），否则写当前版本 `explainers/`。
- 批量：重复调用；`stale` 报出的过期模块逐个写（C5 技能写明）。决定记录 `explainer.write` 带 `refs.basis`。

### 7.4 `design note`（本文补：智能体写设计记录）

```text
arch design note --project P --design D --ops <records.json> [--json]
```

- `ops` 为 `noteDecision`（可带 `closes: q<N>`、`supersedes: [d<N>]`、`keeps: [实体 ID]`）、`noteLineage`、`noteOpen`、`closeOpen`、`voidNote { id, reason }`、`setStage { task, stage, why? }`、`saveDoc { title, text, module? }`（写 `notes/<名>.md` 设计说明，取代页面「存为设计说明」，DL-10）的数组，格式同 04 §5「设计记录」；按条隔离，坏条只丢自己。
- 漂移与记录不一致的处理（DL-92、DL-93，取代 ADR-0076 决策 1、2 的页面按钮）：人在对话里表态，智能体执行——「按当前版本更新」用 `sketch write`；「保留草图写法」用 `noteDecision` 带 `keeps`；「这条作废」用 `voidNote`。后两种是人的表态，整次 `design note` 必须带 `--said`（DR-5）。
- 选项式讨论（C5）：智能体给 2–3 个选项 → 人选定 → `design note` 记 `noteDecision { question, options, choice, why }` → `sketch write` 落图。

### 7.5 `design goal`、`design withdraw`、`design abandon`

```text
arch design goal     --project P --design D --text <目标> --said "<原话>"
arch design withdraw --project P --design D --said "<原话>"      # 回到起草：撤回认可带来的全部效果（DL-34）
arch design abandon  --project P --design D --said "<原话>"
```

- 状态迁移由模型层 `designTransition` 判；不允许 → `rejected`、`code: "state"`。

### 7.6 `design handoff`

```text
arch design handoff --project P --design D --add "<要人做的事>" [--module <ID>] [--file <路径>] [--command <命令>] [--after-merge]
arch design handoff --project P --design D --close <h<N>> --outcome done|dropped --said "<原话>"
```

- **条目用编号指认**：`--add` 写入时分配编号 `h<N>`（设计内唯一、不复用），返回值 `applied[].target` 就是它；`--close` 只收编号，不收「原话|去处」拼成的 `key`（`key` 仍写进条目，供去重与旧数据对上）。开着的条目在 `design status` 的 `handoffs[]` 里列出（§8.1），智能体从那里拿编号。
- 交接条目存在 `notes.yaml` 的 `handoffs[]`（04 §5）：`--add` 写一条没有 `outcome` 的条目（开着，拦认可，0075 决策 3）；`--close` 写 `outcome`（`done` 已办完 / `dropped` 放弃这件事），解除阻塞。
- `--after-merge`：草图管不到、只能合入后改描述的事（如不变式，O11）记 `after: merge`——不拦认可，进任务单「改说明」组的延后项（TS-4）。

### 7.7 `sketch early`、`sketch archive`、`role set`

```text
arch sketch early   --project P --design D (--apply | --revert | --preview) [--said "<原话>"]   # apply / revert 必填
arch sketch archive --project P --design D [--preview] [--said "<原话>"]                         # 非 preview 必填
arch role set       --project P --module <ID> --role core|shared|bus|port|adapter|none --said "<原话>"
```

- 效果、三关、指纹登记不变（0073、0074、TK-5）；归档三关不过 → `rejected`、`code: "state"`，`rejected[].message` 列哪一关。

### 7.8 MCP 入参（与 L-API 实现对齐）

入参名 = 命令行参数去掉 `--`、连字符转驼峰；命令行读文件的参数在 MCP 里直接传内容。所有写工具另有 `project?`、`said?`、`by?`。

| 工具 | 入参 | 与命令行的差别 |
|---|---|---|
| `design_new` | `id`、`name`、`goal?`、`mount?`、`lifetime?`、`supersedes?` | — |
| `sketch_write` | `design`、`sketch?` + `yaml?`（整份）或 `ops?`、`withdraw?`；`expect?`（sha1 或 `{ 挂载点: sha1 }`） | `--file` → `yaml` 全文；`--ops <文件>` → `ops` 数组与 `withdraw`；`--expect-json` 并入 `expect` |
| `explainer_write` | `module`、`html`、`design?`、`notes?` | `--file` → `html` 全文；`--notes <文件>` → `notes` 全文 |
| `design_note` | `design`、`ops` | `--ops <文件>` → `ops` 数组 |
| `design_goal` | `design`、`text` | — |
| `design_withdraw`、`design_abandon` | `design` | — |
| `design_handoff` | `design`、`add?`、`module?`、`file?`、`command?`、`afterMerge?`、`close?`（`h<N>`）、`outcome?` | `--after-merge` → `afterMerge: true` |
| `sketch_early` | `design`、`action?`（`preview` 缺省 / `apply` / `revert`） | `--apply` / `--revert` / `--preview` → `action` |
| `sketch_archive` | `design`、`preview?` | 原有工具加 `preview`、`said` |
| `role_set` | `module`、`role` | — |
| `describe_write` | `design?`、`files?`（`[{ path, yaml?, delete?, expect? }]`）、`sourceCommit?` | `--path` + `--file`（读本地文件）/ `--delete` / `--expect` 为单个文件；`--files <JSON>`（条目可写 `file` 读本地文件）→ `files`；`--source-commit` → `sourceCommit` |
| `lint_model` | `project?` | 命令行 `npm run lint:model -- --project P --json`；不给 `--json` 时逐行打印（原输出） |
| `design_status` | `design` | — |
| `design_link` | `design?`、`sketch?`、`select?` | — |
| `evidence` | `anchor` | 位置参数 → `anchor` |

`design new` 的挂载点：缺省根；根的直接子模块画在根草图里，不能当挂载点（X9，退出 2、`usage`）。

### 7.9 `describe write`（T6 B1，AP-37–AP-38，议）

```text
arch describe write --project P --path modules/x.yaml (--file <本地文件> | --delete) [--expect <sha1>] [--source-commit <提交>] [--design D]
arch describe write --project P --files <JSON：[{ path, file | yaml, delete?, expect? }]> [--source-commit <提交>] [--design D]
```

- 写 AI 拥有的当前描述：`modules/`、`scenarios/` 下的 YAML，**按整份文件**写或删；`--source-commit` 同时把 `system.yaml` 的 `source.commit` 推进到描述对应的提交（`stale` 判「描述已包含合入后的头」看它）。智能体按代码重新生成描述后用它写，不直接改文件（技能不放宽，负责人 2026-12-01 裁 B1）。
- 逐份先校验：路径只收 `modules/`、`scenarios/` 下的 `.yaml`（不许 `..`，`refused`、点名 `path`）；登记在 `owned.json` 的人拥有文件不写（`refused`）；给了 `expect` 时比对读取时的 sha1（文件原来没有写空串，`fingerprint`）。这几项按份隔离，其余照常。
- **格式**（AP-38）：写后按 `loadModel` 比写前多出的错误算这一批的格式错，**整批不落**——出错的那份 `field`（`field` 为问题路径），同批其余 `refused`「同一批有格式错，整批不落」。代码事实（违规、未证实）不在这里判，写完用 `lint_model` 自检。
- 走写入层事务（WR-5），记一条 `describe.write` 决定记录（`targets` 为 `f:<路径>`，`refs.files` 为改到的文件）；原话选填；给了 `--design` 只做关联（设计目录没改，`write.seq` 为 `null`）。写完服务的缓存失效：`tasks --design D` 的核验与 `stale` 立刻读到新描述。

## 8. C2 状态与链接

### 8.1 `design status`

```text
arch design status --project P --design D [--json]
```

```jsonc
{ "schemaVersion": 1, "kind": "arch.design.status", "project": "…", "generatedAt": "…",
  "design": { "id": "mp103-session", "name": "会话决策收口", "status": "accepted", "goal": "…", "base": { "commit": "863c3702…" },
              "accepted": { "at": "…", "decision": "D-…" } },
  "sketches": [ { "mount": "pipeline.decision", "name": "播放决策律", "file": "designs/mp103-session/sketches/pipeline.decision.yaml", "sha1": "…", "lifetime": "until-implemented", "supersedes": null } ],
  "checklist": { "canAccept": false, "blockedBy": "结构漏边 2 项", "items": [ { "kind": "structure", "key": "inbound:pipeline.decision.run", "text": "运行与录像没有调用方", "blocks": true, "waivable": true, "anchor": "m:pipeline.decision.run@design:mp103-session" } ] },
  "tasks": { "done": 4, "todo": 27, "unchecked": 7, "stages": [ { "stage": 1, "title": "先建下层", "todo": 9 } ] },
  "writes": { "version": 12, "last": { "version": 12, "at": "…", "decision": "D-…" } },
  "decisions": [ /* 本设计的决定记录，新的在前，§4 格式 */ ],
  "notes": { "decisions": 29, "lineage": 7, "open": 0, "handoffsOpen": 1 },
  "handoffs": [ { "id": "h3", "key": "合入后改描述：门控的不变式|pipeline.decision.gate", "text": "合入后改描述：门控的不变式", "module": "pipeline.decision.gate", "after": "merge" } ],   // 开着的交接条目（没有 outcome 的），关项用 id
  "link": { "url": "http://localhost:5810/#/p/media-web-player/d/mp103-session/sketch", "path": "/#/p/media-web-player/d/mp103-session/sketch" },
  "warnings": [] }
```

- `handoffs[]` 只列开着的交接条目（含 `after: merge` 的延后项），每条带编号 `id`，是 `design handoff --close` 的输入；拦认可的那些同时在 `checklist.items` 里以 `kind: "handoff"`、`key: <h<N>>` 出现。
- `checklist` 与页面「改动」页顶部检查单是同一个函数（AP-7）；条目种类见 02 DL-109（结构漏边 `structure` 为本轮新增，核心模块无入边的那一项 `waivable: true`，可由人在界面「写理由放行」）；`tasks` 只在已认可后有，与 `tasks` 命令同源（§9）。
- 智能体据 `design.status === "accepted"` 与最后一条 `design.accept` 决定记录知道已经认可（T6 第 5 步）。
- `changes`（AP-36，议）：开着的改动项 `[{ n, key, summary }]`，与 `sketch write` 的 `hints.changes` 同一份，`withdraw` 用 `n`。
- `checklist.items` 里 `kind: "open"`（DL-118，负责人 2026-12-01 裁 N15）：开着的待定（`noteOpen` 没结项）逐条列出、`blocks: false`——不拦认可，页面检查单页头提示「还有 N 条待定」。

### 8.2 `design link`

```text
arch design link --project P [--design D] [--sketch <挂载点>] [--select <锚点>] [--json]
```

- 返回 `{ url, path, checklist }`：`path` 为 hash 路由（设计 `/#/p/<项目>/d/<设计>/sketch?level=<挂载点>&sel=<m:|r:…>`；不给设计时为当前版本 `/#/p/<项目>?level=…&sel=…`，同 MSU-2）；`url` = 环境变量 `ARCH_DESK_URL` + `path`，没设时 `url: null` 并在 stderr 提示（AP-8）。`checklist` 同 §8.1，告诉智能体离能认可还差什么。
- 给了 `--select`、没给 `--sketch` 时，`level` 取画着这个模块或关系的那张草图的挂载点（AP-39，议）；页面按深链进草图画布后先切到 `level` 那一张、再选中 `sel`——检视的主语落在 `sel` 上。

## 9. C9 任务单分阶段（`tasks`）

```text
arch tasks --project P --design D [--stage <n>] [--format md|json] [--json]
```

- 每项加 `stage`（建议阶段号，从 1 起）与 `stageTitle`；阶段由模型层按血缘与分层次序算出（TS-1）：① 新建与下层先建（新模块、被依赖的下层改动）② 搬关系（改挂、改向、换带）③ 删旧（删除、合并后的源）；同阶段内按分层次序自下而上。
- 智能体可调：`design note` 的 `setStage { task: <项键>, stage: n, why? }` 写进设计记录 `stages[]`（04 §5）；任务项带 `stageOverride: true`，算法不变（TS-3）。
- 作废（`void`）、被取代（被有效决定 `supersedes`）的决定不进「实施约定」（O1，DL-107）。
- CLI、MCP、界面任务单同一个出口函数（延续 DL-37）。现有 `tasksOutput`（`TaskList`：`rows`、`unmatched`、`counts`、`landings`、`brief`…）形状不变，只增：`rows[]` 每行 `stage`、`stageTitle`、`stageOverride`；顶层 `stages[]`（各阶段的 ✓ / 待做 / 不核验数，不随过滤变）、`stageFilter`（`--stage` 的值或 `null`）、`deferred[]`（交接延后项 `after: "merge"`：`{ id: h<N>, key, text, module?, file?, command?, after, landing: "describe" }`，不是改动项、不计入 `counts`、**不分阶段**，TS-4）。`--stage n` 时 `rows` 只含该阶段，`counts`、`landings` 按过滤后的行重算；`deferred` 不随过滤变，照样全列。完整样例见 `tasksWithStages`，过滤后的见 `tasksStage2`。

## 10. 只由人执行与页面认可端点

| 动作 | CLI（人） | 页面端点（认可类，C7） | 写入函数 |
|---|---|---|---|
| 设计认可 | — | `POST /write/<P>/designs/<D>/status` `{ action: "accept", sketches, say }`（`say` 第二十九轮必带，§15.3） | `setStatus` |
| 认可偏差 | — | `POST /write/<P>/accept` `{ design, deviation, reason }` | `acceptDeviation` |
| 写理由放行 | — | `POST /write/<P>/designs/<D>/waive` `{ module, reason }` | `waiveInbound` |
| 确认（reviewed） | `review --modules`（人） | `POST /write/<P>/reviewed` | `appendReviewed` |
| 例外、忽略 | — | `POST /write/<P>/allow`、`/ignore`（`reason` 必填） | `appendAllow`、`appendIgnore` |
| own | `own [--files]` | 先 `GET /source/<P>/own-preview.json?files=` 取将登记的文件与当前指纹；确认时 `POST /write/<P>/own` `{ files, expect: { <路径>: <sha1> \| null } }`（`null` = 确认时文件已删、要去掉条目） | `own` |
| baseline | `baseline` | 先 `GET /source/<P>/baseline-preview.json` 取 `{ violations, cycles, clarity, sourceCommit, descriptionCommit, token }`（`token` = 拟写基线内容的 SHA-1：排序后的违规键集合、环度、清晰度，与 `makeBaseline` 写进 `baseline.json` 的同一份内容；两个提交号只作展示）；确认时 `POST /write/<P>/baseline` `{ expect: { token } }` | `baseline` |
| 重新讲（单个模块，W5） | — | `POST /agent/<P>/turn` `mode: renarrate`（只此一种写） | `writeExplainer` |
| 说一说（第二十九轮，§15） | — | `POST /agent/<P>/turn` `mode: say`（不写文件；回应存本机个人记录） | — |

- **确认时看过哪一版**（PO-8）：own / baseline 在事务第 2 步（§2 写锁内）比对 `expect`——own：任何一个文件的指纹与预览时不同、预览时有的文件没了或多了；baseline：在锁内按当前工作区重新算出的拟写内容的 `token` 与预览时不同（源码或描述改了但没提交也算）——整次 `rejected`、`code: "fingerprint"`，页面写「文件在你打开确认后又改过，请重新查看再认可」（H20）；CLI 由人直接执行时可不带 `expect`，按执行时的内容登记。
- 页面端点返回 §3 形状；其余 `POST /write/…`（sketch、sketches、designs、notes、record、goal、explainers、early、archive、feedback、role）撤掉（PO-3）。
- 安全边界延续 B5（同源、JSON、体积上限）。

## 11. 旧契约映射（追溯用）

| 旧 | 现在 |
|---|---|
| X1 模块锚点 | §6 的 `m`、`r`、`d`（同一套） |
| X2 定位图 `slice` | C3 `slice`，输出不变 |
| X3 `gate` | C3 `gate`，输出不变；说明去掉「GIX 检查项」 |
| X4 `diff`、`sketch-check --sketch` | C3 `diff`；`sketch-check` 照旧 |
| X5 深链、`arch link` | §8.2 `design link` |
| X6 决定请求、X7 履历、X11 线索 | 取消（ADR-0098）；履历改读提交记录（ADR-0095 IA-22） |
| X8 `turn-check` | C3 `turn_check`；钩子由 `install-hooks` 安装（C6） |
| X9 批量定位、草图校验 | `locate_paths`（有）、C3 `sketch_validate` |
| X10 `stale` | C3 `stale` |

## 12. C5、C6

### 12.1 C5 技能 `arch-desk`（已实现）

Claude（`skills/arch-desk/SKILL.md`）与 Codex（`skills/arch-desk/AGENTS.md`，贴进被描述项目 AGENTS.md 的片段，含 `config.toml` 的 MCP 接入）各一份，随包发布，同一套规矩：何时用、三条硬规矩（`--said` 只填人的原话；不手改描述；`own`、`baseline`、`review` 与界面认可类不代做）、读写命令的选用、写入结果 J 的读法、选项式讨论规范（给 2–3 个选项与取舍、有倾向标推荐 → 人选 → `design note` 记 `noteDecision { question, options, choice, why }` → `sketch write` 落图到全落 → 告诉人界面已刷新 → 抛下一个问题；没想清楚的记 `noteOpen`），以及一次设计任务的流程：读现状 → 建设计 → 选项式讨论 → 写图解 → `design link` 请人看 → 等认可（`design status`）→ 按阶段取任务单实现 → `turn_check` → 核对（`tasks`、`gate`）→ 带人的原话收尾。安装：Claude 把 `skills/arch-desk/` 复制或链接到被描述项目的 `.claude/skills/arch-desk/`（或用户级 `~/.claude/skills/`）；MCP 接入写进被描述项目的 `.mcp.json`，用 `npm --prefix <架构台包目录> run --silent arch:mcp`（不靠 `cwd`）。

### 12.2 C6 回合钩子 `install-hooks`（已实现）

```text
arch install-hooks --project P [--target claude|codex] [--dir <项目目录>] [--shared] [--dry-run] [--json]
```

- **装在哪**（AP-55）：项目目录缺省为被描述项目源码根所在的 git 顶层（没有 git 时就是源码根）。Claude 写 `<项目目录>/.claude/settings.local.json`（本机配置、不入库——命令里有本机的绝对路径），`--shared` 写 `.claude/settings.json`；Codex 写 `<项目目录>/.codex/hooks.json`（与 Claude 同一种 hooks 写法；Codex 0.171 起 hooks 缺省打开（旧开关 `codex_hooks` 改名 `hooks`）；项目要被信任、两条钩子要人在 Codex 里审核批准（`hooks.state` 记 `trusted_hash`，内容变了要重审）才跑；本命令只提示、不改用户级配置。第二十九轮 E8：真 Codex 回合的补测待负责人批准钩子后做）。
- **装什么**：Stop（timeout 90 s）与 UserPromptSubmit（timeout 10 s）各一条，同一条命令 `node <架构台包目录>/scripts/hooks/arch-turn.mjs --desk <架构台包目录> --project P [--source-rel <源码根相对项目目录>]`，脚本按事件分流。
- **幂等**（AP-54）：命令里含 `arch-turn.mjs` 的条目算同名——两个事件都已是同一条时不动文件（`outcome: "unchanged"`），否则把同名条目换成新的（`updated`），没有就加（`installed`）；其余条目与键原样保留。配置文件不是合法 JSON 时退出 2、`error.code = "load"`，什么都不写。用户级配置（`~/.claude/settings*.json`、`~/.codex/hooks.json`）只读：里面也有 arch-turn 钩子时在 `warnings` 提示会说两遍，不改。
- **源码根**同 §0.4（AP-59）：自项目的描述在包外又没设 `ARCH_SOURCE_ROOT_<项目>` 时退出 2（`source`）并写明该设的变量；给了 `--dir` 时照旧以 `--dir` 当源码根装上、在 `warnings` 里说明。
- 返回 `{ schemaVersion, kind: "arch.install-hooks", tool, project, generatedAt, target, file, outcome, dryRun, events: [{ event, command, timeout }], sourceRel, warnings }`；不写描述、不写决定记录；只 CLI，不进 MCP。

钩子脚本 `scripts/hooks/arch-turn.mjs`（只依赖 Node ≥ 18、npm、git，不依赖任何外部服务）：

- **Stop**（AP-56、AP-57）：源码根 = `$CLAUDE_PROJECT_DIR`（没有时用钩子输入的 `cwd`）+ `--source-rel`，所以在 worktree 里开的会话判的就是那个 worktree；工作树指纹（HEAD + 改动清单 + 差异）与本会话上次判定时相同就不再判；否则跑 `npm --prefix <架构台> run -s arch -- turn-check --project P --design auto --text`（超时 60 s，截前 4000 字），有输出就存成本会话的待回灌、给人一条 `systemMessage`。**任何情况下都不拦**：不输出 `decision`，永远退出 0；架构台目录不在、npm 不在、命令退出 2 / 126 / 127、超时、不是 git 工作树都静默跳过、只写日志。
- **UserPromptSubmit**：有待回灌就作为 `additionalContext` 交给智能体，只交一次。回灌的话以「【架构台 · 上一回合结束时的结构判定】项目 P」开头，处理方法写在技能里（AP-58：不提任何外部系统；改约定要人的原话、回到起草）。
- 待回灌、指纹与日志放在 `ARCH_TURN_HOME`（缺省 `~/.arch-desk/turn`）；`ARCH_TURN_DRY_RUN=1` 只把要回灌的话打到 stderr。

### 12.3 `turn-check --design`（AP-53）

```text
arch turn-check [--base <ref>] [--sketch <文件> | --design <设计 | auto>] [--text | --json]
```

- `--design D`：约定取设计 D 的草图（`designs/D/sketches/` 下那一张）；设计不存在退出 2（`usage`），草图不止一张或没有退出 2（`sketch`，提示用 `--sketch` 指定）。
- `--design auto`：取项目里**唯一一个已认可**（`status: accepted`）的设计；没有或不止一个时不带约定照常判，`design.note` 写原因（不算没跑成）。回合钩子用它，因为钩子不知道人在做哪个设计。
- 给了 `--design` 时文档多一个字段 `design: { id, sketch, note? }`（`sketch` 相对项目描述目录）；与 `--sketch` 二选一。MCP `turn_check` 同名入参 `design`。

## 13. 原则与结论（第二十九轮，ADR-0099；AP-70–AP-73、AP-76–AP-78）

> 状态：**待实现**（第二十九轮 data 线）。模型层 `src/model/principles/`，类型契约 `src/model/contracts/principles.ts`；页面端点 `vite/principlesRoutes.ts` 返回同一份（ADR-0098 决策 4：界面不加工）。描述写法见 04 §3.12。

### 13.1 命令

| CLI | MCP | 读 / 写 | 人的原话 | 规则 |
|---|---|---|---|---|
| `principles [--theme T] [--status S] [--design D]` | `principles` | 读 | — | AP-70 |
| `conclusion <ID> [--version N] [--design D]` | `conclusion` | 读 | — | AP-70 |
| `trace up <锚点>` / `trace down <锚点>` | `trace_up` / `trace_down` | 读 | — | AP-71 |
| `history [<锚点>] [--theme T] [--since <提交\|tag>]` | `history` | 读 | — | AP-72 |
| `principles diff --base <提交\|tag>` | `principles_diff` | 读 | — | AP-73 |
| `principles write --bootstrap --file <yaml> --said "…"` | `principles_write` | 写 | **必填** | AP-76 |
| `design note`（`noteDecision` 收 `basis`、`changes`） | `design_note` | 写 | 选填 | AP-77 |

- 结论 ID 输入时 `0019-1` 与 `0019·1` 都认；输出一律 `0019-1`，另给 `label: "0019·1"`。
- `--design D [--round N]`：读设计 D 最新一轮（或第 N 轮）的 `principles/`，结论状态按设计内的目标态算；不给 = 当前版本：根目录 `principles/` 只有现行，目标态由已认可未归档的设计算出、不写进根目录（CL-10）；有目标版时上一版仍是现行（CL-5）。
- `--status`：`current`、`target`、`old-version`、`superseded`（CL-5），可逗号分隔。

### 13.2 `principles` 的返回（AP-70）

```jsonc
{ "schemaVersion": 1, "kind": "arch.principles", "tool": "arch 0099/1", "project": "h5p-arch-desk", "generatedAt": "…",
  "goals": [{ "id": "GO2", "name": "对抗认知卸载", "text": "…", "principles": ["SP2", "SP3"] }],
  "themes": [{ "id": "ownership", "name": "谁拥有什么", "conclusions": 14 }],
  "principles": [
    { "id": "SP2", "name": "意图·描述·代码分开", "text": "…", "for": ["GO2"],
      "basedOnBy": { "current": 20, "target": 2, "superseded": 1 },   // CL-6：已取代另列，各原则不相加
      "todo": { "fix": 2, "confirm": 0 } }                             // TD-31：同一批原则类件按涉及的原则筛
  ],
  "conclusions": [
    { "id": "0019-1", "label": "0019·1", "name": "界面只看、问、说、认可", "theme": "ownership",
      "status": "current", "version": 2, "text": "界面只看、问、说、认可；写入都走智能体",
      "basedOn": ["SP2", "SP1"], "for": ["GO2"], "landings": 3, "supersededBy": null }
  ],
  "hints": { "noLanding": 29 }                                          // M3：无落点的结论（提示，不计件）
}
```

`--design D` 只叠**已认可**设计的目标态（草稿、已放弃的不叠；`say-context` 预览草稿自己的决定，验收 #8）。

`conclusion <ID>` 返回单条：`versions[]` 全部（每版 `v`、`text`、`basedOn`、`for`、`rules`、`state`、`at`、`commit`、`design`、`decision`）、`status`、`supersedes`、`supersededBy`、`landings[]`（`{ kind, ref, name, version? }`，`version` 有值 = 落点引的是旧版本）、`source[]`（含锚点状态，§16）、`todo[]`（这条相关的件的 `t:` 锚点）。`--version N` 只给那一版、`status` 写那一版的状态。ID 不存在：退出 2，`error.code = "anchor"`。

### 13.3 往上追 / 往下追（AP-71）

锚点（§6、EV-22）：`m:`（含不变式 `m:<模块>#inv<k>`）、`u:`、`cl:`、`pr:`、`go:`，以及领域规则写成 `sd:docs/02-domain.md#rule:PO-2`（本项目）；输出的落点 `ref` 用同一套写法。

```jsonc
// arch trace up m:access.write --json
{ "schemaVersion": 1, "kind": "arch.trace.up", "project": "…", "generatedAt": "…",
  "anchor": "m:access.write", "subject": { "kind": "module", "id": "access.write", "name": "描述写入" },
  "paths": [                                    // 逐条路径（L1-3）：本条 → 基于 → 为了；多路径各列
    { "conclusion": "0019-1", "version": 1, "via": ["0019-1", "SP2", "GO2"] },   // 模块钉的是第 1 版（→ 核对 principle.ref-old）
    { "conclusion": "0098-5", "version": 1, "via": ["0098-5", "0019-1", "SP2", "GO2"] }
  ],
  "unrooted": false }                           // 模块没有任何结论 = true（CL-16 的「无原则」）

// arch trace down pr:SP2 --json
{ "schemaVersion": 1, "kind": "arch.trace.down", "project": "…", "generatedAt": "…",
  "anchor": "pr:SP2",
  "conclusions": ["0019-1", "0098-5", "…"],      // 现行与目标；已取代的不走
  "landings": [{ "kind": "module", "ref": "m:access.write", "conclusion": "0019-1", "version": 1 },
               { "kind": "invariant", "ref": "m:access.write#inv1", "conclusion": "0098-5" },
               { "kind": "domain-rule", "ref": "sd:docs/02-domain.md#rule:PO-2", "conclusion": "0019-1" }],
  "modules": [{ "id": "access.write", "name": "描述写入", "via": ["0019-1", "0098-5"] }] }   // 透镜的范围（CL-15）
```

### 13.4 履历与对比基线（AP-72、AP-73）

```jsonc
// arch history cl:0019-1 --json（不给锚点 = 全部原则的履历）
{ "schemaVersion": 1, "kind": "arch.history", "project": "…", "generatedAt": "…", "anchor": "cl:0019-1",
  "events": [                                   // 最新在前（R7）
    { "kind": "design", "at": "2026-12-01", "commit": "<40 位>", "design": "dethrone",
      "title": "定位脱钩：界面只为看懂", "themes": ["ownership"],
      "changes": [{ "conclusion": "0019-1", "op": "revise", "from": 1, "to": 2 },
                  { "conclusion": "dethrone-d1", "op": "add" },
                  { "conclusion": "0094-1", "op": "supersede" }],
      "map": { "added": ["review.ask"], "changed": ["present.dock", "access.write"], "removed": ["present.edit-toolbar"] } },
    { "kind": "commit", "at": "2026-10-20", "commit": "<40 位>", "title": "回填：页面只追加人拥有的文件", "themes": ["ownership"],
      "changes": [{ "conclusion": "0019-1", "op": "add" }] }
  ] }

// arch principles diff --base r28 --json
{ "schemaVersion": 1, "kind": "arch.principles.diff", "project": "…", "generatedAt": "…",
  "base": { "ref": "r28", "commit": "<40 位>" },
  "goals": { "added": [], "changed": [], "removed": [] },
  "principles": { "added": [], "changed": ["SP2"], "removed": [] },
  "conclusions": { "added": ["dethrone-d1"], "revised": [{ "id": "0019-1", "from": 1, "to": 2 }], "superseded": ["0094-1"], "removed": [] } }
```

- 事件种类：设计（认可、实现、废弃）、动过 `principles/` 的提交、git tag（E2）；同一个提交既是设计归档又动了 `principles/` 时只算一个设计事件。
- 对比基线的地图差异仍用 `diff`（GD 组）；界面同一个基线同时喂两者（CL-13）。

### 13.5 写

- `principles write --bootstrap`（AP-76）：整份写入 `principles/`（`--file` 是一个 YAML，含 `goals`、`themes`、`sources`、`principles`、`conclusions`），经写入层原子落盘、写决定记录 `principles.bootstrap`（DR-27）；`principles/` 已有非空内容时拒绝（退出 1，`write.ops.rejected` 点名 `state`）。之后结论只经设计改。
- `design note` 的 `noteDecision`（AP-77）：入参多 `basis`（`basedOn`、`revises`、`supersedesConclusions`、`conclusion`）与 `changes`（改动项键数组），写法 04 §5；`basis` 引用不存在或已取代的结论时这一条不收，J 点名 `{ op: "noteDecision", reason: "basis.ref", ref: "cl:0094-1" }`。
- 目标态与生效（CL-10）：认可不写根目录 `principles/`（目标态在设计副本里，读当前版本时算出）；归档晋升时写进根目录、转现行、登记指纹，不另开命令。

### 13.6 原则类核对（AP-78）

`issues --json`、`lint_model` 的条目多一组 `kind`：`principle.ref-old`、`principle.ref-superseded`、`principle.orphan`、`principle.no-landing`、`anchor.drift`、`anchor.doc-behind`（分组 TD-29）；落点规则的违规件、模块的需复核件不另出，多一个 `principles: [<原则 ID>]` 标签（「声称落实却违反」「依据变了」，CL-7、CL-8）；错误级 `principle.ref-missing`、`principle.cycle`、`anchor.missing` 在 `lint_model` 的错误里。每件带 `t:` 锚点，`evidence t:…` 给引用方原文、被引结论的那一版与现行版、违反的规则（EV-23）。

## 14. 依据锚点的新种类（EV-22）

§6 的 `<种类>` 扩为 `m | r | d | b | t | x | f | u | go | pr | cl | sd | ds`（两字母的避开选中键已用的单字母）：

| 种类 | 键 | 指什么 | 例 |
|---|---|---|---|
| `go` | 目标 ID | 一个目标 | `go:GO2` |
| `pr` | 原则 ID | 一条原则 | `pr:SP2` |
| `cl` | 结论 ID [`#v<N>`] | 一条结论（某一版） | `cl:0019-1#v1` |
| `sd` | `<文档路径>#<标题路径>[~<段号>]` 或 `<文档路径>#rule:<编号>` | 来源文档的一段（标题路径各级用 ` › ` 连接——空格、U+203A、空格，标题里不会出现；段号从 1 起，缺省 1）；或文档里首格为该编号的表格行（领域规则） | `sd:docs/adr/0098-standalone-product-and-agent-interface.md#决策 › 2. 界面只有三种动作：看、问、认可~1`；`sd:docs/02-domain.md#rule:PO-2` |
| `m` + `#inv<k>` | `<模块 ID>#inv<k>` | 模块的第 k 条不变式（从 1 起、按 `invariants` 的顺序；重排即换键） | `m:access.write#inv1` |
| `ds` | 设计 ID | 一次设计（履历事件） | `ds:dethrone` |

`evidence` 对新种类的 `items`：不变式 `m:…#inv<k>` 给那条不变式的原文（`model`）与它引的结论；`go` / `pr` / `cl` 给 `principles/` 文件里那条的原文（`kind: model`），`cl` 另给每个落点的原文（`model`）与违反的规则（`rule`、`check`）；`sd` 给文档那一段（`kind: model`，`path` 为文档、`text` 为段落原文）与从它抽出的结论；`ds` 给设计的 `design.yaml` 与决定（`model`）。`items` 仍只有四种。

## 15. 说一说（第二十九轮，ADR-0100；AP-74、AP-75、AP-79、DR-25–DR-26）

> 状态：**待实现**（ui-say 线：页面回合与认可；data 线：`say-context`）。技能 [`skills/arch-say-first`](../../skills/arch-say-first/SKILL.md) 用同一结构回应。

### 15.1 `say-context`（AP-75）

```text
arch say-context --design D [--json]
```

给说一说用的对照材料，只读；智能体据此写三项回应（页面回合与技能都用）：

```jsonc
{ "schemaVersion": 1, "kind": "arch.say.context", "project": "…", "generatedAt": "…", "design": "fuxu-liuhen",
  "changes": [{ "key": "added:module:model.say-record", "text": "新增 复述记录", "decisions": ["d1"] },
              { "key": "changed:module:access.write", "text": "修改 描述写入", "decisions": [] }],   // decisions 空 = Q2 未覆盖
  "reveal": [{ "id": "model.say-record", "name": "复述记录", "why": "direct" },
             { "id": "access.write", "name": "描述写入", "why": "direct" },
             { "id": "present.dock", "name": "视图区", "why": "one-hop" }],                             // 直接改动 ∪ 一跳（ADR-0078）
  "decisions": [{ "id": "d2", "question": "认可前必须说一说吗", "choice": "必须，阻断",
                  "basis": { "basedOn": ["SP1"], "revises": "0075-1" }, "unrooted": false }],
  "conclusions": [{ "id": "0075-1", "status": "current", "version": 1, "text": "…" }],            // 决定引到的与落点相关的现行结论
  "principles": [{ "id": "SP1", "name": "心智模型优先" }],
  "noDecision": ["changed:module:access.write"] }                                                 // SY-13
```

### 15.2 页面回合 `say`（AP-74，修订 PO-10）

`POST /agent/<P>/turn` `{ mode: "say", design, round, text }`（与 §10「重新讲」同一个端点，PO-10 的模式加 `say`）→ 流式回答结束时给一份 `SayResponse`：

```jsonc
{ "round": 2,
  "coverage":    { "ok": false, "missing": [{ "change": "changed:module:access.write", "note": "还差：描述写入改了什么——认可时多写 refs.say" }] },
  "consistency": { "ok": true,  "conflicts": [] },
  "elevation":   { "ok": false, "suggest": [{ "to": "SP3", "note": "能不能说到：为什么不让人一键盖章" }] },
  "focus": ["先补描述写入那一项"],                    // 每轮只提最要紧的 1–2 点（SY-3）
  "undecided": [{ "change": "changed:module:access.write", "note": "这项改动设计记录里没有对应决定" }],   // SY-6
  "done": false }
```

- 回合的上下文只有：`say-context` 的材料、这一轮的复述、上一轮的回应（不带个人记录里的更早轮次，SY-9）。
- 校验（AP-85）：`say.purpose`（`approve` / `reason` / `any`，SY-30）与 `say.round` 必填；`approve`、`reason` 要带 `design`；不收图片；复述至多 2000 字（SY-31），超出回 400。说一说的回合不写进设计转录。
- 上下文包只带 `say` 段（AP-86）：用途、轮次、设计、`say-context` 的材料（读不到时为 `null`）、上一轮回应（`previous`，页面按 SY-36 重新读过一遍）；不带设计记录、最近几轮、图解、记忆与回答风格。
- 前几轮的复述与回应存本机个人记录（`/me/<P>/*`，SY-9）；只有最终一轮随认可公开。

### 15.3 认可带 `say`（DR-25、DR-26）

设计认可端点 `POST /write/<P>/designs/<D>/status` `{ action: "accept", sketches, say }`（§10）多收 `say`：

```jsonc
{ "say": { "final": "<最终一轮复述>", "rounds": 3,
           "gaps": [{ "kind": "understanding", "note": "没说到为什么要只给本人看" }],
           "pending": ["changed:module:access.write"] } }   // 标待定的改动项（SY-7、SY-8）
```

- `final` 的拼法：最后一轮的原话；人点「标记缺口并认可」写了理由时，再接 `"\n\n为什么先认可：" + 理由`（SY-41）。
- 写进决定记录 `design.approve` 的 `reason`（= `final`）与 `refs.say`；`result.summary` 带「带缺口 N」（N = 理解缺口数）。
- `pending` 里的项在任务单进「待定 N」，不在任何阶段的待做里（SY-8）；`tasks` 的输出每项多 `pending: true`。
- 没有 `say` 或 `say.final` 为空：认可被拒（回 409 `state`，原因「认可前要先说一说」，SY-2）。
- `say-context` 的 `noDecision` 里每一项，认可时要么已被决定的 `changes` 覆盖、要么在 `say.pending` 里，否则认可被拒（409 `state`，原因点名那几项，SY-13）。

## 16. 锚点与指纹（第二十九轮，ADR-0101；AN-7、AN-8）

```text
arch anchor check [--doc <路径>] [--json]
arch anchor locate '<文档路径>#<标题路径>[/<段号>]' [--json]
arch anchor refresh <结论 ID> --said "<人的原话>" [--json]
```

```jsonc
// anchor check
{ "schemaVersion": 1, "kind": "arch.anchor.check", "project": "…", "generatedAt": "…",
  "anchors": [
    { "owner": "cl:0019-1", "anchor": "sd:docs/adr/0019-human-owned-writes.md#决策~1",
      "status": "drift",                       // ok | drift | doc-behind | missing（AN-3、AN-5）
      "readonly": true,                        // 来源（只读），doc-behind 不报
      "fp": { "stored": "8c21d4e0aa17", "now": "1d0e77ab3c90" },
      "conclusionFp": { "stored": "5b0e9f3c2a11", "now": "5b0e9f3c2a11" },
      "moved": null,                           // 指纹优先找到挪了位置的段时给新的标题路径与段号
      "todo": "t:anchor.drift:cl:0019-1:0" }
  ],
  "summary": { "ok": 180, "drift": 1, "docBehind": 0, "missing": 0 } }
```

- `locate` 反查一段抽出的结论：`{ anchor, paragraph: { text, line }, conclusions: [{ id, version, status }] }`；页面「文件」的来源原文读同一份（⑰）。
- `refresh`（AN-8）：复核过「文档这段与结论现行版一致」后，把这条结论的锚点 `fp` 与 `conclusionFp` **同时**刷成当前值，经写入层落盘、记决定记录 `anchor.refresh`（人的原话必填）；结论要改时走设计，不用它。设计归档修订结论时不动锚点指纹（doc-behind 靠它发现）。
