<!--
  架构台（arch-desk）给 Codex 的片段：把下面「## 架构台」整节贴进被描述项目的 AGENTS.md。
  与 skills/arch-desk/SKILL.md（Claude）同一套规矩；完整说明以 SKILL.md 与 docs/architecture/agent-interface.md 为准。
  接入：~/.codex/config.toml 或项目 .codex/config.toml 加
    [mcp_servers.arch-desk]
    command = "npm"
    args = ["--prefix", "<架构台包目录>", "run", "--silent", "arch:mcp"]
    env = { ARCH_PROJECT = "<项目 ID>", ARCH_DESK_URL = "http://localhost:<架构台端口>" }
  回合钩子（可选）：npm --prefix <架构台包目录> run -s arch -- install-hooks --project <项目> --target codex
    （写 .codex/hooks.json；还要在 config.toml 的 [features] 里打开 codex_hooks = true）
-->

## 架构台

本项目有架构描述，由架构台（arch-desk）维护。**人在架构台界面上只看、问、认可；一切写入由你经 MCP（服务 `arch-desk`，工具名 = 命令名把空格和连字符换成下划线）或命令行 `npm --prefix <架构台包目录> run -s arch -- <命令> --project <项目> --json` 做。** 命令与返回值以架构台的 `docs/architecture/agent-interface.md` 为准。

**什么时候用**：拆 / 合 / 挪模块、加层、改依赖方向、新加一块能力，或者要回答「这段代码属于哪、改了牵动谁」时。只改函数内部、不动模块边界的小修不用。

**硬规矩**

1. `said`（`--said`）只填人在对话里说过的原话，原样照抄；人没说过就先问。必须带原话：`design goal`、`design withdraw`、`design abandon`、`design handoff --close`、`sketch early`（apply / revert）、`sketch archive`（非预览）、`role set`、`design note` 里带 `keeps` 的决定与 `voidNote`。
2. 不手改 `model/<项目>/` 下任何文件，一律经命令写（当前描述 `modules/`、`scenarios/` 用 `describe_write`）。
3. `own`、`baseline`、`review`、设计认可、认可偏差、写理由放行只由人做（界面上点或人自己敲）；你只告诉人去哪看、为什么。

**读**：`overview`、`locate` / `locate_paths`、`check_dependency`（写 import 前问）、`impact`、`strata` / `place`、`evidence <锚点>`（结论的出处）、`summary`、`design_status`、`diff`、`gate`、`turn_check`、`stale`、`lint_model`（当前描述写得对不对）。

**写，每次都读返回值 J**：`outcome` 为 `applied` / `partial` / `rejected`（退出 0 / 1；退出 2 = 什么都没写，看 `error`）。`rejected[]` 每条有 `code`：`field`（按 `field` / `value` / `message` 改）、`id-conflict`（看 `conflictWith`，不要猜着改名）、`fingerprint`（重新 `design_status` 取 sha1）、`state`、`dependent`、`refused`。只重写没落的那些。`sketch_write` 的 `hints.undescribed` 是代码里有、草图里没有的模块对：逐条判断后告诉人。

**写法要点**：命令行的 `--ops`、`--file` 相对路径按你的工作目录解析；MCP 直接传内容（`ops` 数组、`yaml`、`html`）。草图按操作写：`{ "op": "edit", "sketch": "<挂载点>", "edit": { "op": "addModule", "parent": "<父>", "name": "<名>", "id": "<ID>" } }`、`connect { from, to, type }`、`updateModule { id, patch }`；设计记录：`[{ "op": "noteDecision", "question", "options", "choice", "why" }]`。`design_new` 的挂载点缺省根，根的直接子模块画在根草图里。

**选项式讨论**（定结构的标准做法）：落法不止一种时，给 2–3 个选项，每个一句做法加取舍，有倾向标「推荐」→ 等人选（含糊就追问）→ `design_note` 记 `noteDecision { question, options, choice, why }`（推翻旧决定带 `supersedes`）→ `sketch_write` 落图到全落 → 告诉人界面已刷新（可给 `design_link`）→ 抛下一个问题；没想清楚的记 `noteOpen`。

**流程**

1. 读现状，先用一两句话说影响面。
2. `design_new`（`id`、`name`、`mount`，目标是人说的就带 `said`）。
3. 选项式讨论 → `design_note` → `sketch_write`，反复到结构定下来；写前 `sketch_validate`、写后 `sketch_check` 自检。
4. `explainer_write` 给新模块 / 大改动写图解（设计内带 `design`）。
5. `design_link` 把深链给人，说清检查单还差什么；要人做的事 `design_handoff` 的 `add`（合入后才做的带 `afterMerge: true`；关项用 `close: "h<N>"`、`outcome`、`said`）。
6. 等人在界面认可：`design_status` 读到 `design.status = accepted` 才开始写代码；人要改就带原话 `design_withdraw`，回第 3 步。
7. `tasks`（`stage` 从 1 起）按阶段取任务单改代码；改完一块就 `describe_write` 按代码整份更新当前描述（`files: [{ path, yaml | delete, expect }]`，新文件 `expect` 为空串；代码已提交带 `sourceCommit`；格式错整批不落）→ `lint_model` 0 错误 → `tasks` 看 ✓（核验对照当前描述，不更新永远不 ✓）。✓ 由核验推出，不手工勾、不为变 ✓ 改草图或规矩。
8. 每回合后 `turn_check`（`design: auto`）或看回合钩子回灌的「【架构台 · 上一回合结束时的结构判定】」：约定外的连线撤掉或请人说一句后回到起草；违规、环度上升改代码；只提示、不用停下来问人。
9. 核对：`tasks` 全 ✓（剩下的偏差由人在界面认可），`gate` 不红。
10. 收尾（要原话）：`design_handoff` 关项、`sketch_archive`（先 `preview`）；合入后 `stale` 有过期图解就重写。

**这些情况怎么办**（照做，不要去读架构台的源码或规格找原因）

- 落图被拒：读 `rejected[]` 的 `code` / `message` / `field` / `value`，只重写被拒的；`hints.changes` 是开着的改动项 `[{ n, key, summary }]`。同一条连拒两次就把它和 `message` 原样给人看、问怎么落。
- 撤回改动：`sketch_write { design, withdraw: [n] }`，号从 `design_status` 的 `changes[]` 或 `hints.changes` 取，不读 `changes.json`。
- 连参与者：`connect { from: "<模块>", to: "actor.<参与者>", type }`，参与者不用画进草图；删掉的到参与者的线用 `withdraw` 撤回。
- `addStratum` 的 `at` 是插到层列表里的位置（从 0 数，缺省最后），不是层号；放进已有的层用 `setStratum { id, stratum }`。先 `strata` 看顺序。
- `gate` / `stale` 的 `base` 是改动之前的提交，不是 `HEAD`：目标分支 → `origin/<分支>` → `git merge-base HEAD <分支>` → 开工前的提交；都没有就问人合入哪个分支。
- 按中文名找模块：`locate` 认模块名；几个沾边时返回 `kind: "candidates"`，挑对的或问人；拿到 ID 再 `summary` 确认。
- `overview` 的 `sourceRoot` 不是你在改的代码：停手，请人设 `ARCH_SOURCE_ROOT_<项目>`。
