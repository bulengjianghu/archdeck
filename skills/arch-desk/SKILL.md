---
name: arch-desk
description: 用架构台（h5p-arch-desk）和人一起做架构设计并按设计实现：读一个项目的模块、层、规矩与影响面；改结构前建设计、用选项式讨论定取舍、写草图和图解、给人界面深链等人认可；认可后按阶段取任务单改代码、回合后核对、带人的原话收尾。项目有架构描述（架构台里有这个项目）时，凡是「拆 / 合 / 挪模块、加层、改依赖方向、新加一块能力、问某块代码属于哪、改了会牵动谁」都用它；只改一个函数内部、不动模块边界的小修不用。
---

# 架构台（arch-desk）

架构台把一个项目的代码压缩成模块级的架构描述，画成可下钻的图。**人在架构台界面上只做三件事：看、问、认可**；其余一切写入都由你经命令行或 MCP 做。你和人之间的分工：

| 谁 | 做什么 |
|---|---|
| 人 | 在和你的对话里提需求、在你给的选项里选、说「可以」「回到起草」「归档吧」；在界面上看图、看「依据 ›」、用「问一问」、点「认可」 |
| 你 | 读现状、建设计、写草图 / 设计记录 / 图解、给深链、读认可状态、按任务单改代码、核对、收尾 |

接口规格（命令、参数、返回值的权威说明）：`docs/architecture/agent-interface.md`（下称「规格」）。本技能只讲**什么时候用哪个、按什么次序**。

## 0. 接入

- **MCP**（推荐）：服务名 `arch-desk`，工具名 = 命令名把空格和连字符换成下划线（`design new` → `design_new`，`turn-check` → `turn_check`）。在被描述项目的 `.mcp.json` 里：
  ```json
  { "mcpServers": { "arch-desk": { "command": "npm", "args": ["--prefix", "<架构台包目录>", "run", "--silent", "arch:mcp"],
      "env": { "ARCH_PROJECT": "<项目 ID>", "ARCH_DESK_URL": "http://localhost:<架构台端口>" } } } }
  ```
  用 `--prefix` 而不是 `cwd`（客户端不一定认 `cwd`）；相对路径参数按你的工作目录解析。
- **命令行**：`npm --prefix <架构台包目录> run -s arch -- <命令> --project <项目> --json`。命令行和 MCP 是同一份结果（规格 §0.1）。
- **回合钩子**（可选，人装一次）：`npm --prefix <架构台包目录> run -s arch -- install-hooks --project <项目>`。装了以后，每回合开头可能多一段「【架构台 · 上一回合结束时的结构判定】…」——见第 6 节。
- `ARCH_DESK_URL` 没设时 `design link` 的 `url` 为 `null`，只给 `path`；告诉人「在架构台里打开 <path>」。

## 1. 三条硬规矩

1. **`--said` 只填人在对话里说过的原话**（MCP 入参 `said`）。原样照抄，不改写、不总结、不翻译、不替人编。人没说过就不要做这个动作——先问人。必须带原话的动作：`design goal`、`design withdraw`、`design abandon`、`design handoff --close`、`sketch early`（apply / revert）、`sketch archive`（非预览）、`role set`，以及 `design note` 里带 `keeps` 的决定和 `voidNote`（规格 §5）。缺了或不合法退出 2、什么都不写。
2. **不手改描述文件**。`model/<项目>/` 下的当前描述（`modules/`、`scenarios/`）、草图、`design.yaml`、`notes.yaml`、图解、`governance/` 一律经命令写（当前描述用 `describe write`）；手改会被拒、会让界面和记录对不上。
3. **不做人的决定**：`own`、`baseline`、`review` 只由人执行（MCP 里没有），设计「认可」、认可偏差、写理由放行只在界面上由人点。遇到 `owned.changed`、要更新基线、要认可时，告诉人去界面上看哪里、为什么，不要自己绕。

## 2. 读：先看清楚再动手

| 想知道 | 用 |
|---|---|
| 项目全貌、违规与环 | `overview`、`list_violations`、`list_cycles` |
| 某个文件 / 模块属于谁、能依赖谁、接口 | `locate`（路径、模块 ID 或模块名）；一组路径一次问 `locate_paths` |
| 写一条 import 之前能不能写 | `check_dependency`（denied 就不写） |
| 改它牵动谁 | `impact`、`metrics`、`surface` |
| 父模块的层、新模块放哪层 | `strata`、`place` |
| 某个结论的出处（模型片段、代码 file:line、规则原文） | `evidence <锚点>`（与界面「依据 ›」同一份；锚点语法见规格 §6） |
| 模块的名字、职责、深链 | `summary` |
| 设计的状态、检查单、决定记录、开着的交接项 | `design status` |
| 改完代码后的结构差异 / 新增问题 | `diff`、`gate`、`turn_check`、`rescan` |
| 当前描述写得对不对、有没有违规 | `lint_model` |
| 合入后哪些描述 / 图解过期 | `stale` |

## 3. 写：每次写都看返回值

写命令（规格 §7）：`design new`、`sketch write`、`design note`、`explainer write`、`design goal`、`design withdraw`、`design abandon`、`design handoff`、`sketch early`、`sketch archive`、`role set`、`describe write`。

**每次写都返回同一形状 J**（规格 §3）——读它，不要假设写成了：

- `outcome`：`applied` 全落 / `partial` 有落有拒 / `rejected` 一项没落。退出码 0 / 1；退出 2 = 没跑成、**什么都没写**（`error.code`、`error.message` 告诉你为什么）。
- `rejected[]` 逐条点名：`code` 是 `field`（看 `field`、`value`、`message`，改了重写这一条）、`id-conflict`（ID 在 `conflictWith` 那张草图里，换 ID 或改那边，**不要猜着改名**）、`fingerprint`（文件在你读之后被改过：重新 `design status` 取 sha1 再写）、`state`（设计已认可等，读 `message`）、`dependent`（它依赖的 `dependsOn` 那条没落，先修那条）、`refused`（模型层拒绝，读原因）。
- `hints.undescribed`（只 `sketch write` 有）：代码里有、草图里没有的模块对。只提示不拦；逐条判断是漏画了还是这次确实要去掉，告诉人。
- `write.seq` 是设计版本号，`decision.id` 是这次写的决定记录。人在界面「设计记录」里看得到每一条。

按操作写草图（`sketch write --ops`）时坏的一条只丢自己、其余照落；整份写入（`--file`）有字段错时整张不落、列出全部错字段。改正后**只重写没落的那些**。

### 写命令速查（命令行；MCP 同名工具、入参同名，`--after-merge` ↔ `afterMerge`）

```text
design new      --id <设计> --name <名称> [--mount <模块 ID>] [--goal …] [--lifetime until-implemented|persistent] [--supersedes <持久草图>]
                （挂载点缺省 root；根的直接子模块画在根草图里，不能当挂载点）
sketch write    --design D --ops <ops.json>          ops.json = { "ops": DesignEditOp[], "withdraw"?: [改动项号] }
sketch write    --design D --file <草图.yaml> --sketch <挂载点> [--expect <sha1>]
design note     --design D --ops <records.json>      records.json = [{ "op": "noteDecision", "question", "options", "choice", "why" }, …]
explainer write --module <ID> --file <图解.html> [--design D] [--notes <讲法.md>]
design goal     --design D --text <目标> --said "<原话>"
design withdraw | abandon --design D --said "<原话>"
design handoff  --design D --add "<要人做的事>" [--module <ID>] [--file <路径>] [--command <命令>] [--after-merge]
design handoff  --design D --close h<N> --outcome done|dropped --said "<原话>"
sketch early    --design D (--preview | --apply | --revert) [--said "<原话>"]        apply / revert 要原话
sketch archive  --design D [--preview] [--said "<原话>"]                             非预览要原话
role set        --module <ID> --role core|shared|bus|port|adapter|none --said "<原话>"
describe write  --path modules/<文件>.yaml (--file <本地文件> | --delete) [--expect <sha1>] [--source-commit <提交>] [--design D]
describe write  --files <files.json> [--source-commit <提交>] [--design D]      files.json = [{ "path", "file" | "yaml", "delete"?, "expect"? }]
design status | design link --design D [--select m:<模块>]；evidence '<锚点>'；tasks --design D [--stage n]
```

- 命令行的文件参数（`--ops`、`--file`）相对路径按你的工作目录解析（经 `npm --prefix` 调用时同样）；MCP 直接传内容（`ops` 数组、`yaml` 全文、`html` 全文），不用文件。
- 按操作写的操作：单张草图上的用 `{ "op": "edit", "sketch": "<挂载点>", "edit": { "op": "addModule", "parent": "core", "name": "乙", "id": "core.y" } }`（另有 `updateModule { id, patch }`、`connect { from, to, type }`、`removeRelation { id }`…）；跨草图的 `move`、`merge`、`split`、`remove` 直接写在顶层。设计记录的操作：`noteDecision`（可带 `closes`、`supersedes`、`keeps`）、`noteLineage`、`noteOpen`、`closeOpen`、`voidNote { id, reason }`、`setStage { task, stage, why? }`、`saveDoc { title, text, module? }`。

## 4. 选项式讨论（定结构的标准做法）

人提了需求、而落法不止一种时，不要自己挑一种直接画。按这个节奏推进：

1. **给 2–3 个选项**，每个一句话说做法，再说取舍（改动面、牵动谁、难撤回的地方、和现有规矩的关系）；有倾向就标「推荐」并给一句理由。需要时附 `slice` 定位图或深链让人对着图看。一次只问一个问题；术语有歧义先定义。
2. **等人选**。人说「A」「按推荐」「A，但是……」都算选定；含糊时追问，不替人定。
3. **记决定**：`design note`，`noteDecision { question, options, choice, why }`（`why` 写人说的理由或取舍；推翻了旧决定带 `supersedes: [d<N>]`；回答了一条待定带 `closes: q<N>`）。**第二十九轮起每条决定写根**：`basis { basedOn: [原则或结论], revises?, supersedesConclusions?, conclusion? }`，并用 `changes: [改动项键]` 说明它覆盖哪些改动（规格 §13.5、04 §5）；没有根的决定认可前会被拦下（`npm run arch -- principles` 查可引用的原则与结论）。关键决定先问人的判断、认可前陪人说一说，见技能 `arch-say-first`。
4. **落图**：`sketch write`，按返回值 J 改到全落。界面随文件变化实时刷新，告诉人「已画进设计，界面上可以看到」，必要时给 `design link` 深链。
5. **主动抛下一个问题**，直到结构定下来；还没想清楚的记 `noteOpen`（带选项与推荐），别悬在对话里。

一个设计里至少要有一次「给选项 → 人选 → 记决定 → 落图 → 界面刷新」。

## 5. 一次设计任务的流程

1. **读现状、判断影响面**：`overview` → `locate` / `locate_paths` → `impact` → `strata` / `place`。先用一两句话告诉人「这件事会不会大面积改架构、为什么」。
2. **建设计**：`design new --id <设计 ID> --name <名称> [--mount <模块 ID>] [--goal …]`（挂载点缺省根；只动某个子模块内部时挂在那个子模块上）。底稿从当前版本复制。目标是人说的就带 `--said`；之后改目标用 `design goal --text … --said "<原话>"`。
3. **选项式讨论，落图**：第 4 节，反复到结构定下来。草图写法见 04 §3.10，操作见上面的速查。写前可 `sketch validate`、写后 `sketch_check --design` 自检。
4. **写图解**：给新模块或改动大的模块 `explainer write --module <ID> --file <图解.html> --design <设计>`（不通过判别时 `refused`，按原因改）。
5. **请人看**：`design link --design <设计> [--select m:<模块>]`，把链接给人，并说清 `checklist` 里还差什么（`canAccept`、`blockedBy`）。检查单里要人做的事用 `design handoff --add "<要人做的事>"` 记下，合入后才能做的加 `--after-merge`。
6. **等认可**：人在界面上看、问、点「认可」。你用 `design status` 读：`design.status === "accepted"`、最新一条 `design.accept` 决定记录。没认可之前不要开始改代码。人要改设计：带原话 `design withdraw` 回到起草，回第 3 步。
7. **实现**：`tasks --design <设计> --stage 1` 起按阶段取任务单（先建下层 → 搬关系 → 删旧），照「待做」改代码；写 import 前 `check_dependency`；改完一块就按第 8 节「改完代码以后」更新当前描述——任务单核验对照的是当前描述，不更新它 ✓ 永远出不来。✓ 由核验推出，不手工勾，也不为了变 ✓ 去改草图或规矩。
8. **每回合后**：`turn_check --design auto`（或看钩子回灌的判定）。约定外的连线：撤掉，或请人说一句后 `design withdraw` 改草图；违规与环度上升：改代码；没描述的依赖：撤掉或请人补描述。
9. **核对**：`tasks`（全 ✓ 或剩下的偏差由人在界面认可）、`gate --base <目标分支>`（`verdict: red` 不提交）。
10. **收尾**（都要人的原话）：交接项 `design handoff --close h<N> --outcome done|dropped --said …`；归档 `sketch archive --design <设计> --preview` 看三关，人说可以后 `sketch archive --design <设计> --said "<原话>"`；`stale --base <合入前> --head <合入后>` 有过期图解就按第 4 步重写。

## 6. 回合钩子的判定

新回合开头的「【架构台 · 上一回合结束时的结构判定】…」是架构台对你上一回合未提交改动的只读判定（约定取唯一一个已认可设计的草图）。**只提示、不拦，不用为它停下来问人**：照第 5 节第 8 步处理；判定没变化时不会重复出现。

## 7. 常见错误

- 把自己的话、总结或推测填进 `--said` —— 不行，只有人的原话。
- 没看 J 就告诉人「画好了」—— `partial` / `rejected` 时界面上没有那几项。
- 返回 `id-conflict` 时自己给新模块改个名 —— 不行，先问人或换明确的 ID。
- 认可前就按草图改代码 —— 草图在认可前会变，先等 `accepted`。
- 想让界面替人「点一下」—— 界面没有写入口，认可只能人点；你给链接、说清差什么。

## 8. 这些情况怎么办

遇到下面的情况，照这里做；**不要去读架构台自己的源码或规格找原因**（返回值里已经写了原因，读不懂就把返回值原样给人看）。

**落图被拒（`partial` / `rejected`）**
- 逐条读 `rejected[]`：`code` 说是哪一类（第 3 节），`message` 说为什么；字段错（含多出字段、缺字段、类型不对）带 `field` / `value`，指出哪个字段取了什么值。按它改了**只重写被拒的那几条**。
- 再看 `hints`：`changes` 是这个设计现在开着的改动项 `[{ n, key, summary }]`；`undescribed` 是本设计涉及的层上、代码里有而草图里没有的模块对。
- 同一条连拒两次、原因看不懂：停下来，把那一条和 `message` 原样告诉人，问怎么落；不要换着写法乱试。

**要撤回一条改动（`withdraw`）**
- 改动项号从 `design status` 的 `changes[]` 或上一次 `sketch write` 返回的 `hints.changes` 取（两处同一份），按 `summary` / `key` 认出是哪一条，用它的 `n`：`sketch write --design D --ops <文件>`，文件内容 `{ "withdraw": [n] }`（MCP：`sketch_write { design, withdraw: [n] }`）。
- 不要去读 `designs/<设计>/changes.json`。

**连参与者（`actor.*`）的线**
- 参与者（宿主应用、外部系统、用户）可以做线的一端，不用（也不能）先画进草图：`{ "op": "edit", "sketch": "<挂载点>", "edit": { "op": "connect", "from": "<模块 ID>", "to": "actor.<参与者>", "type": "commands" } }`。
- 删掉了到参与者的线（`removeRelation`）想撤回：照上面按号 `withdraw` 那条删除，线就回来了。

**加层：`addStratum` 的 `at` 是插入位置，不是层号**
- `at` 是插到这个父模块现有层列表里的第几个位置（从 0 数，缺省放最后）；插进去以后，它后面的层整体往后挪、重新编号。
- 想把模块放进**已有的**层，用 `setStratum { id: <模块 ID>, stratum: <层 ID> }`，不要再加一层。
- 写之前先 `strata` 看现有的层和顺序；写错了按号 `withdraw`，或整份写入（`--file` 带 `--expect`）改回来。

**改完代码以后：更新当前描述 → 自检 → 核对**

任务单的 ✓ 和 `stale` 对照的是**当前描述**（`modules/`、`scenarios/`），代码改了描述不跟上，✓ 永远出不来。仍然不手改，用 `describe write`：

1. 按代码改好整份描述文件（按 04 的写法），再写：
   ```text
   describe write --path modules/<文件>.yaml --file <改好的 YAML> --expect <读时的 sha1> [--source-commit <提交>] [--design D]
   describe write --files <files.json> [--source-commit <提交>] [--design D]
                  files.json = [{ "path": "modules/x.yaml", "file": "<本地文件>" | "yaml": "<全文>", "delete"?: true, "expect"?: "<sha1>" }]
   ```
   - 按**整份文件**写或删，只收 `modules/`、`scenarios/` 下的 `.yaml`；新文件的 `expect` 写空串。MCP：`describe_write { files: [{ path, yaml | delete, expect? }], sourceCommit?, design? }`。
   - 描述对应的代码已提交就带 `--source-commit <提交>`（推进 `system.yaml` 的 `source.commit`，`stale` 看它）；有设计时带 `--design`（只做关联）。
   - 读 J：格式错时**整批不落**（出错的那份 `field`，其余 `refused`「同一批有格式错」），改好后整批重写；`fingerprint` 就重读再写；人拥有的文件（`owned.json` 里的）`refused`，交给人。
2. 自检：`lint_model`（命令行 `npm --prefix <架构台包目录> run -s lint:model -- --project <项目> --json`）。写入只判格式，违规、未证实这类代码事实在这里看；0 个错误才算写好。
3. 核对：`tasks --design <设计>` 看哪些变成 ✓、还差什么；合入后 `stale --base <合入前> --head <合入后>`，过期的描述照第 1 步更新、过期的图解用 `explainer write` 重写。

**目标分支不存在时，`gate` / `stale` 的 base 怎么取**
- `--base` 是「你这次改动之前」的那个提交，不是 `HEAD`（`HEAD..HEAD` 永远是绿的，什么也没查）。
- 按顺序找：目标分支（如 `main`）→ 远端的（`origin/main`）→ `git merge-base HEAD <目标分支>` → 你开始改代码之前的那个提交（`git log` 里找）。
- 都没有时，问人「合入哪个分支」，不要自己定一个。返回 `error.code: "base"` 就是 base 不对。

**按中文名找模块**
- `locate` 认模块名：`locate "拉流内核"`。名称相同（不分大小写、去空白）的唯一一个直接给模块；几个沾边时返回 `kind: "candidates"` 和 `candidates: [{ id, name }]`，挑对的那个，拿不准就把候选列给人问。
- 拿到 ID 再 `summary --ids <ID>` 确认名字和职责。

**`overview` 的 `sourceRoot` 不是你在改的代码**
- 先停手，告诉人「架构台读的源码在 X，不是这里」，请人设 `ARCH_SOURCE_ROOT_<项目>`（项目 ID 大写，非字母数字换成 `_`）。
- 描述不在架构台包里、又没设这个变量时，架构台会直接报错（`source`）并写明该设哪个变量，不会去猜。
