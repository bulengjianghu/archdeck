# 专题：架构治理

> 回答：代码依赖从哪里来；描述的关系对不对；架构规则怎么判、门禁怎么卡；agent 怎么在写代码前询问。
> 覆盖模块：接入层的「依赖提取」「治理存储」「agent 接口」；模型层的「架构治理」「返工清单」「确认」。规则见 [02-domain.md](../02-domain.md) 的 K、U、Y、Q（返工清单 Q7–Q9）、Z（人确认层）；决策见 [ADR-0015](../adr/0015-architecture-governance.md)、[ADR-0023](../adr/0023-sketch-reviewed-and-evolution.md)；界面见[工作台界面](./workbench.md)；归属与入口复用[源码接入与归属](./source.md)。

## 1. 分工

```text
本地源码根目录                         接入层：只读语法，不判断归属与规则
   │ readCodeDeps（K1–K3，按修改时间缓存）
   ▼
CodeDeps { deps: FileDep[], external, parsed }   +  governance/baseline.json · ledger.jsonl（治理存储）
   │  开发服务器端点 source/<项目>/facts.json；命令行与 agent 接口直接调用
   ▼
governanceReport(index, own, tree, deps, baseline)      模型层：纯函数
   ├ liftDeps → ModuleDep（K4）
   ├ confirmRelations · undescribedDeps（K5–K7）
   ├ evaluateRules → Violation（U2–U6）
   ├ cycles · cyclicity（Y1–Y3）
   └ gate → Issue（U8）
   │
   ├─ DeskState：levelFacts（K9、Y4、Y5）→ 画布叠加与面板
   ├─ lint:model：问题与摘要
   └─ agent 接口：locate · describeModule · checkDependency · summarizeLedger（Q1–Q4）
```

- 「这条依赖违不违规」「这条关系是真是假」是关于被描述系统的知识，换成命令行、MCP 同样需要，所以全部在模型层（原则 6）；页面、`lint:model`、agent 接口三处结果一致（Q6）。
- 接入层只做两件事：读懂 TypeScript 的导入语法，以及读写 `governance/` 下的两个文件。
- git 历史（修改热度、缺陷热度、时间耦合）是与代码事实并列的第三类事实，见[演化事实](./evolution.md)（ADR-0023）；返工清单多一类「时间耦合」（J6）。

## 2. 依赖提取（接入层，`vite/readDeps.ts`）

| 函数 | 做什么 | 规则 |
|---|---|---|
| `readCodeDeps(root, files, packages)` | 对清单中的脚本文件逐个解析（Vue 取 `<script>` 块），收集导入语句；说明符解析与再导出穿透见下；按绝对路径的修改时间与大小缓存每个文件的解析结果 | K1–K3 |
| `readPathAliases(root, files)` · `createResolver(root, files, packages)` | 读出清单中各 `tsconfig*.json` 的 `paths`，交给模型层的 `specResolver`（[source.md §3](source.md)）解析；解析不到返回 `null`（外部依赖） | K2 |
| `importTargetKinds(imp, via, exportsOf)` · `importTargets(via, names, exportsOf)` · `resolveImport(…, from, spec, names?)` | 一条导入的目标与种类：命名导入沿再导出链追到声明文件（复用导出解析的 `exportsResolver`，带本次的说明符解析，裸说明符与先导入再本地导出也追，最多 5 层），每个名字按写法（`type X`）或声明（`interface` / `type`）判为类型，只承接类型名的目标为 `type`；其余以经由文件为目标、取整条语句的种类；每个目标另记落到它的导入名 `names`、是否被类的 implements / extends 引用 `heritage` 与继承子句明细 `inherits`（导入名、子句种类 `implements` / `extends`、穿透后的声明种类；默认导入的基类按默认导出解析，供 K5c、K12）、是否引用了实现 `uses`（值导入的名字声明为函数、类或变量，且在值位置被引用：解析导入时 `parseImports` 记下没有在值位置出现的导入名 `inert`——只在类型位置、`instanceof` 右侧或只本地再导出 `export { x }` / `export default x`；Vue 模板里出现的名字算引用；`export … from` 记 `reexport`，都不记 `uses`）、其中是否有交互使用 `invokes`（`parseImports` 记下被引用却从没被调用的名字 `reads` 与引用方式——`member` 只作成员读取的基、`bare` 其余；成员读取为纯值读取，`bare` 的名字声明为函数、类、默认导出或 `callable` 的变量时算交互，常量不算；调用、`new`、`extends`、成员调用、模板标签与模板里的调用都是交互）与交互使用的种类 `invokeKinds`（`call`；`extends`；组装使用 `new`、`factory`——调用名为 `create*` / `make*` / `build*` 或以 `Factory` 结尾，成员调用只认命名空间导入或 `*Factory` 对象、`register`——作为实参交给 `register*` / `provide` / `bind` / `use`；`Error` 类的 `new` 不算组装，T0 裁决 6、T4 裁决 6）（写进文件依赖，`uses` 供 K5c 的证据分档与 U11、U12，`invokes` 中只有 `call` 的算 K7，组装种类供 K13）；`importTargets` 只取目标，`resolveImport` 供写前判定按说明符解析 | K1a、K3 |

- 路径补全与包入口只有一套，在模型层（`completePath`、`packageEntry`，K2）：入口文件（G10）、导出解析（G11）与这里共用，模块入口与依赖的经由文件口径一致。
- 一个文件的解析结果：`{ line, spec, kind, names, types, heritage }[]`（`types` 为写成只引类型的名字，`heritage` 为本文件类声明的 `implements` / `extends` 引用到的导入名及子句种类，ADR-0022、ADR-0029），与文件内容一起缓存；目标解析每次按当前清单做（清单变了结果跟着变）。
- 性能（实测）：h5player 1657 个脚本文件首次提取 1.7 秒、缓存命中 0.2 秒；本项目约 170 个文件 0.16 秒。之后只重解析变化的文件。
- 分类用的源码事实在 `vite/readClassifyFacts.ts`（`readClassifyCode`，只给命令行 `arch classify`）：调用点的结果是否被使用、被调函数签名的返回形态、目标文件是否持有状态（ADR-0029 §5）。

## 3. 治理存储（接入层，`vite/governanceStore.ts`）

| 函数 | 做什么 | 规则 |
|---|---|---|
| `governanceDir(modelRoot, project)` | `model/<项目>/governance/` | — |
| `readBaseline(dir)` / `writeBaseline(dir, baseline)` | 读写 `baseline.json`（格式化 JSON，键排序，便于评审差异） | U7 |
| `readLedger(dir, limit?)` / `appendLedger(dir, entry, file?)` / `ledgerFileFor(env)` | 读（入库的 `ledger.jsonl` 与本机的 `ledger.local.jsonl` 按时间合起来，最近 N 行）/ 追加，一行一个 JSON；`check_dependency`、`rescan`（agent 接口）按 `ledgerFileFor` 写本机那份（`ARCH_LEDGER=tracked` 时写入库那份，LG-1），`reviewed` 等页面写入写入库那份（Z6） | Q4、Z6、LG-1 |
| `sourceCommit(root)` | 源码根目录的 `git rev-parse HEAD`，失败为 `undefined` | U7 |
| `readOwned(dir)` / `writeOwned(dir, record)` | 读写 `owned.json`：`{ updatedAt, files: { 路径: SHA-1 } }`，键排序 | X6 |
| `ownedHashes(projectDir)` | 列出项目下人拥有的文件（`isOwnedFile`）并算指纹，交给模型层 `compareOwned` | X6 |
| `registerOwned(modelRoot, project)` | 命令行 `arch own`：把全部人拥有文件的指纹写进 `owned.json`（由人执行，或 GIX 卡上有人的决定记录后由执行机执行，ADR-0094） | X6 |
| `touchOwned(modelRoot, project, file)` | 写入端点写完一个人拥有的文件后更新它的指纹（没有 `owned.json` 时新建，只含这一项） | X6 |

- `readModelDir` 跳过项目下的 `governance/`（与 `designs/` 同），它不属于描述。

## 4. 架构治理（模型层，`src/model/governance/`）

| 函数 | 做什么 | 规则 |
|---|---|---|
| `liftDeps(index, own, deps)` | 文件依赖两端取归属模块，去掉同模块与祖先后代，按 `A->B` 合并为 `ModuleDep`；一端未归属或已忽略的计入 `skipped`，一端是归属冲突文件的不提升、列入 `conflicted`；另记祖先与后代之间的模块对 `nested`（K6 判定两端有无依赖用）；返回 `{ moduleDeps, skipped, conflicted, nested }` | K4 |
| `hostOf(index, direct, id)` · `confirmRelations(index, moduleDeps, direct, nested, implementers)` | 宿主：自身或最近的、有直接归属文件的祖先。每条关系（四类交互，迁移期的未分类同查询 / 委托）：端点有参与者或目标态 → `skipped`；`via: port:<P>` 时发起方子树 → P 的定义模块有依赖、且接收方是 P 已证实的实现者 → `confirmed` 并带 `port`（经端口，K5b），否则 `skipped` 带 `via`；写了其余 `via` → `skipped` 并带 `via`（面板标「不判定：经 …」）；两端宿主相同 → `skipped` 并带 `host`（概念拆分，同文件，面板说明）；有 `from` 子树 → `to` 子树的模块依赖（`notifies`、`streams` 两向）→ `confirmed`，带依据的模块依赖键与知识方向 `knows`；否则 `unconfirmed`，两端之间（模块依赖与 K4 未提升的祖先后代依赖 `nested`，不论方向）没有任何依赖时带 `isolated`。`unconfirmedWarns(r, c)`：交互关系 `isolated` 时报 `fact.unconfirmed`；`unconfirmedReason(r)` 给问题、返工项共用的说明 | K5、K5a、K5b、K6 |
| `confirmImplementers(index, moduleDeps, direct, nested)` · `implementerWarns(c)` · `implementerReason(c)` | 端口实现者（ADR-0029）：描述的 `implementedBy` 每项——实现者子树 → 定义模块子树的文件依赖里有类 `implements` / `extends` 解析到该接口、或引用了接口名 → 已证实；只引了数据类型 → 结构性实现（`structural`，info）；引用了实现 → 证据像使用（`likeDepends`）；否则未证实。代码事实里有、描述没写的实现者（只认继承子句解析到接口名）列为「仅代码事实」。结果在报告的 `implementers`（端口 → 实现者）；未证实报 `fact.unconfirmed`、证据像使用报 `fact.like-depends`，结构性实现只进返工清单 | K5c、K6 |
| `heritageFacts(index, moduleDeps)` · `assemblyFacts(moduleDeps)` | 子类事实：类 `extends` 解析到别的模块的**类**（不是端口），含默认导入的基类 → 「A 继承 B」（报告的 `subclasses`）；组装事实：值位置的 `new` / 工厂 / 注册 → 「A 组装 B」，按模块聚合、带方式与文件证据（报告的 `assembly`）；组装根 = 模块级组装图入度 0、出度 ≥ 1（`assemblyRoots`，按最深模块算） | K12、K13 |
| `undescribedDeps(index, moduleDeps, implementers)` | 未解释的交互：有调用类的交互使用（文件依赖的 `invokes`，种类含 `call` 或没记种类）、且没有交互关系（四类，迁移期含未分类）覆盖的模块依赖（端点相同或互为祖先后代、方向一致，`notifies`、`streams` 不论方向）；只引类型（含枚举）的、纯值读取（只有 `uses` 没有 `invokes`）的、只有继承或只有组装使用的（子类 / 组装事实承载）、依赖方是被依赖方子树内某端口的实现者的（K5c）不算；info | K7 |
| `unclassifiedRelations(index)` · `isCoreBetween(index, r)` · `coresOf(index, id)` | 描述查询：未分类关系与其中「核心之间」的——两端各自是核心或在核心子树内、且不在同一核心子树内（T0 裁决 12）；`lint:model` 摘要、治理面板与返工清单共用 | M17 |
| `portEntry(index, report, portId)` · `portPanel(index, report, moduleId)` · `portIssues(index, report)`（`ports.ts`） | 端口面板：一个接口的定义模块（`portOwner`）· 实现者（给了报告时取 `implementers`，带证据档并含「仅代码事实」的；否则为描述的 `implementedBy`）· 使用者（经端口 `via: port:<P>`，或直接以它为 `interface`、发起方在定义模块子树外的交互关系，带证实状态），`isPort` 为「被经端口引用或有实现者」（T0 裁决 4）；`portPanel` 为模块声明的每个接口（`moduleInterfaces`，G12）各一份；端口孤立：算端口而没有任何实现者 → warning `port.no-implementer`，有实现者没有使用者 → info `port.no-user`，定义模块或全部实现者是目标态的不报，没有代码事实时只按描述 | K11、U14 |
| `judge(index, rules, entryOf, dep)` | 一条（依赖方模块，被依赖方模块，经由文件及其归属）对全部规则的判定：层规则、次序规则（U20，`orderJudgement`：最近公共祖先下两端所在子模块命中某条规则的禁止对，ADR-0090）、白名单、访问面，返回命中的 `{ kind, at, reason }` 与是否有规则约束；`allow` 匹配的标为已豁免 | U2–U5 |
| `evaluateRules(index, own, moduleDeps, entryOf)` | 对每条模块依赖的每条文件证据 `judge`，按 `<种类>:<规则所在>:<A>-><B>` 合并为 `Violation` | U6 |
| `stronglyConnected(edges)` · `valueDeps(moduleDeps)` · `moduleCycles` · `fileCycles` | Tarjan 强连通分量，返回规模 ≥ 2 的分量，成员按名称排序；环只按值依赖：`valueDeps` 只留含 `value` 文件依赖的模块依赖（证据也只留 `value`），文件环只取 `value` 文件依赖——模块环、文件环、本层环（Y4、Y5）与写前判定的环影响（Q2）同一口径 | Y1 |
| `cyclicity(cycles)` | 未容忍的环的 Σ 规模² | Y2、Y3 |
| `governanceReport(index, own, tree, deps, baseline)` | 组合以上：事实、比对、端口实现者、子类与组装事实、违规（带基线状态）、模块环与文件环、环度、门禁问题（含端口孤立）与摘要 | K4–K7、K5c、K12、K13、U8、U14、Y |
| `compareGate({ index, base, head, headIssues, modelDir })`（`branchGate.ts`） | 架构检查的比较：同一份描述下 base 与 head 两份报告相比，只对新增开火——新增违规（未豁免的键）、环度上升与新出现的环、新增未描述依赖、`owned.changed`；每条附原则原文（层的判定问与问题、次序规则原文、规则的 `reason`、引用该规则的不变式），环与未描述依赖附父模块的 `abstraction`（`fallback`）；给出红绿、一句摘要与各类计数 | GT-1–GT-5 |
| `compareDiff({ index, base, head, gate, changes, ownersHead, ownersBase, entryOf })`（`branchDiff.ts`） | 结构差异：同一份描述下两份报告加改动的文件——动到的模块（按归属）、新增 / 消失 / 变方向的模块依赖（跨层、违规、成环、没描述）、环度与未描述依赖的增减、涉及的场景与接口、难撤回的改动；不判红绿 | GD-1–GD-5 |
| `diffSides({ index, base, head, changes, entryOf })`（`branchDiff.ts`） | 结构差异的唯一入口：两边的报告、归属与源码清单 → 按 GD-1 过滤改动的文件 → `compareGate` 与 `compareDiff`；`arch diff` 与任务视角（desk.task）都走它，「改到的模块 / 新增违规」同一口径 | GD-1–GD-5、TV-4、TV-6（D8） |
| `checkSketchAgainstHead(index, sketch, { accepted, head })`（`rework/sketchAgainst.ts`，交付） | 外部草图对 head 的核验：`sketchCheck`（持久草图矛盾、端口实现者取 head 的代码事实）+ SK-3 降级（缺关系而代码已有依赖 → info、`satisfiedBy`）；`sketch-check --sketch` / `diff --sketch` 与任务视角共用 | SK-2、SK-3、TV-5（D8） |
| `sliceOfModules` / `sliceOfSketch` / `sliceOfDiff`、`sliceAnchors`（`slice.ts`） | 定位图的内容（`SliceSpec`，类型在 `types.ts`）：画哪些模块（涉及、一跳邻居、约定要加的）与哪些线（现有交互、约定、新增 / 消失的依赖），偏离黄、违规红的标记；排布与 SVG 交给定位图导出（`scripts/export/`，子进程） | SL-1–SL-5 |
| `levelFacts(index, view, report)` | 当前层次：视图边的证实标记与违规；未解释的交互与违规投影成的叠加线；本层的环编号；每个本层环的构成（环内节点按视图顺序，环内每条本层依赖带同方向视图边与投影来的模块依赖，均只取值依赖 `valueDeps`）——与环编号同一次投影得出，不另取事实 | K9、Y4、Y5 |
| `depsBetween(index, view, report, from, to)` | 叠加线选中时的内容：投影到这对节点的模块依赖、违规与文件证据 | K10 |
| `levelAssembly(index, view, report)` | 组装叠加：组装事实按 `mapEndpoint` 投影到本层（同 K9 的叠加线：分层总览落到带、普通层次落到子模块、折叠的落在「+N」、外部的落在边界节点），两端为本层不同节点的成为叠加线、同一对节点合并（单击落到这对节点的代码依赖，`depsBetween` 同一投影）；组装根聚合到本层最深的可见节点（T1 裁决 9） | O12 |
| `rulesFor(index, moduleId)` | 对一个模块生效的规则：所在各级层的 `mayDependOn`、路径上各级的次序规则（`orders`，第二十七轮）、祖先链上的白名单与访问面 | Q1、U20 |
| `orderStatus(report, rule)` · `invariantStatus(index, report, inv)` · `uncheckedInvariants(index, root)`（`orders.ts`） | 「守住什么」的检查状态：次序规则、层规则与写了 `rule` 的不变式给 ok / violated，没有代码事实或没写 `rule` 的为 unchecked；子树里没检查的不变式条数（裁决 34、35） | ST-14 |
| `claimDeps(index, view)` · `levelPositions(index, view, report)`（`position.ts`） | 未分层的层次里节点的上下位置：有代码事实取本层值依赖，没有时由声明的交互按机制推出（跨进程不推）；环同行、「+N」取成员最上一行；只定位置、不进判定（ADR-0090 §4） | L28 修订 |
| `describeModule(index, own, report, entryOf, id)` · `locate(…, file)` | agent 用的模块 / 文件说明：路径与各级职责、生效的规则、接口签名、入口、出入关系与违规 | Q1 |
| `checkDependency(index, own, report, entryOf, from, targets)` | 写前判定：对每个目标 `judge`，取最严；环影响为在值依赖的模块图（`valueDeps`）上加边后重算包含两端的强连通分量；附覆盖关系与目标模块语义 | Q2 |
| `stepEvidence(frame, index, own, deps, entryOf)` · `scenarioEvidence(plan, …)` | 步骤的候选调用点与证据等级（按名字匹配 / 按模块依赖 / 无证据 / 不判定）、场景各等级计数；算法见[场景投影与回放 §10](./scenario.md#10-步骤的代码证据) | S16 |
| `summarizeLedger(entries)` | 按判定统计次数；扫描的违规数与环度首末值 | Q4 |
| `classifyRelation(index, report, relation, code?)` · `classifyRelations(…)`（`classify.ts`） | 查询 / 委托的分类建议（ADR-0029 §5「分类是主张」）：按第一问「被调方拥有后果吗」打分，证据为代码事实（交互种类、调用点的结果是否被使用、被调函数签名的返回形态、目标文件的状态持有，`code` 由接入层 `readClassifyCode` 提取）、描述（目标是共用件、目标会发出通知、接口签名、目标模块名）与名字（被调函数名、成员名、说明里的动词）；输出建议类型、置信度（高 / 中 / 低）、依据，只有继承或只有组装的标 `factOnly`；平分或没有证据时按委托、低置信度。`interactionDescription` 把说明改为交互口吻（查询「A 向 B 取：…」，委托「A 交给 B：…」） | M17 |


**结构视图的架构查询**（`governance/structure.ts`，ADR-0031）：只读代码事实与规则，不读关系来定边——`levelDeps`（模块依赖投影到本层：束 `Bundle` 与元素级边 `ElementEdge`——形态与档、交互覆盖数、规则判定，K14、K17、U15）、`impactOf`（影响面闭包，按距离、在环标出、可只看值依赖，K15）、`structureMetrics`（Ca / Ce / I，按系统内不同模块数，K16）、稳定依赖方向提示（U17）、没有代码事实时由 `mayDependOn` 投影的允许依赖图（U16）；另有分层总览核心模块的跨层依赖 `chipDeps`（O13，同样一对节点一条束）、交互图互查 `isolatedInteractions`（K17）、三态切换的边映射 `hasStructureEdge` / `interactionEdgeBetween`（V12）；健康度另列入度最高的共用件（`topSharedFanIn`，Q15）。第八轮（ADR-0031 修订，已实现）：形态逐元素判定（`formOf`，在 `surface.ts`，K14a），元素级边 `ElementEdge`（依赖方模块 → 被依赖方的表面元素：`form`、`tier`、`files`、`element`，越过入口时 `element` 为空并带越过标记）与束 `Bundle`（一对节点同方向一条：最强形态与形态集合、最强档、文件依赖条数、元素数、越过入口数、束内元素级边——线宽按其条数）；第七轮的按种类结构边（`StructureEdge`、`fileKinds`、`structureEdgeFiles`、`typeOnly` 计数）已删除；覆盖数、规则判定、逆稳定按束（K17、U15a、U17a），面板的「文件依赖」按元素分组（L21⑥）；过滤、聚焦、跨界折叠与表面展开作为 `desk.facts` 的派生（`structureDisplay`、`expansion`）交给呈现层（L20a、L21a）。结构视图的数据类型（`Bundle`、`ElementEdge`、`ImpactEntry`、`ModuleMetrics` 等）在 `governance/types.ts`，属「类型与 Schema」：呈现层只依赖类型，计算结果经 DeskState 的 `facts` 取用（U10）。

**一层的对照结果与端口次序**（第二十六轮，[ADR-0082](../adr/0082-port-order-and-level-contrast.md)）：`levelContrast(index, view, report, carriers, baseline)`（`governance/contrast.ts`）一处给出本层交互的判定（含不判定的原因）、依赖的未解释 / 违规（按条，新旧可混）/ 承载链命中 / 覆盖关系、计数与「处」（视图节点对，新的在前、已登记的在后，各处 `counts` 相加 = 页头）与「内 N」——画布线、页头、矩阵、核对四处只读它（K26、K28、K29）；归属冲突造成的无承载在判定层改为不判定（`carrierOf` / `carriersOf`，命令行、MCP、`lint:model` 同口径，K27）。承载链段内的候选元素按被接方的端口次序取（`carrierOf` 的可选参数 `CarrierPorts`，由 DeskState 用 `portOrder` 传入，治理不反向依赖端口次序）。报告另给 `nested`（祖先与后代之间的依赖键，K4 本不提升），供事实态「到上级 · N 条」入口用。端口次序 `portOrder(index, moduleId, surface, own?)`（`src/model/ports/order.ts`，K25）：组序 = 子层带序再按声明顺序、本体最后，组内按种类再按名字，只由描述决定，输入输出与承载链共用。

**模块表面**（`governance/surface.ts`，ADR-0032，第八轮已实现）：只读代码事实（文件依赖的导入名、入口、导出）与描述的接口——`surfaceOf`（模块的表面元素：入口导出 ∪ 声明的接口，按 `matchExports` 的三态与端口 / 操作 / 类型 / 数据四类，K18）、`elementSlots`（文件依赖按导入名接到元素，不按名称穿透的接到模块本体，K18）、`bypassesOf`（经由文件不是入口的越过入口清单，K18、U18）、`surfaceMetrics`（W / B / 元素扇入，并入 `structureMetrics`，K19）、`surfaceIssues`（U18 越过入口——已命中 U4 访问面违规的文件依赖不再报；U19 热表面未声明——阈值常量 `HOT_SURFACE_MODULES = 3`，共用件豁免）；U18 / U19 进返工清单「表面」类（info），不进门禁。agent 接口加 `surface`（Q16）。设计版本没有代码事实时只给声明的接口（K8）。

**承载判定**（`governance/carrier.ts`，ADR-0032 D，第八轮已实现）：对每条交互关系按 `via` 取承载模板（直接 / 经端口 / 经总线 / 直接通知 / 经通道，K20），在元素级边上逐段核对，给齐全 / 缺段 / 无承载三档与缺的段；元素对不上而模块依赖存在时回退为 K5 的「已证实（模块级）」；`channel:<名>` 没写契约模块（M21）时为外部承载、不判定（K5d、K5b）。没写 `via` 的关系 `fact.unconfirmed` 的文本由此列出缺的段（K6）；写了 `via` 的承载为缺段 / 无承载 / 外部时报 info `carrier.gap`（进返工清单「未证实的关系」类）；步骤证据等级由承载判定导出（`alignedLevel`，在类型与 Schema，S18b）；关系面板「承载」一节、交互视角的承载叠加（L22）与步骤面板的元素级包含链（S18b）都取它的结果，经 `desk.facts` 派生，呈现层不直接调用模型层。

**按依赖分层与拆分信号**（`governance/tiers.ts`，ADR-0038，第十二轮已实现）：分层是被描述系统的知识，布局只消费层号——`levelValueDeps`（本层值依赖，与 Y4 的 `levelFacts` 共用）→ `tierNodes(nodes, pairs)`（强连通分量合组、到汇点的最长链定高度、入度为 0 的提到顶层、孤立的另列，L28）→ `levelTiers(index, view, report)`（参与分层的节点、环组的 Y4 编号、向上的交互边与是否控制反转 `isInversion`、直接交互却无值依赖的节点对、大环与本层无依赖的提示，L29、K21③、K22）；`splitSignals(index, own, parentId)`（子模块不占文件、兄弟共用文件，K21①②）；`tierFindings` / `tierIssues`（逐个普通层次以「+N」展开的投影 `tierView` 算一遍，出 `split.*` 与 `tier.upward` 的 info，并入 `governanceReport.issues`，返工清单按 `tierFindings` 定位）。agent 接口 `tiers(level)`（命令行 `arch tiers`，MCP `tiers`）。

### 4.1 数据结构

```ts
interface FileDep {
  from: string; to: string; via: string; kind: 'value' | 'type'; line: number; names?: string[]
  heritage?: true; uses?: true; invokes?: true
  invokeKinds?: ('call' | 'extends' | 'new' | 'factory' | 'register')[]                 // K7 只看 call，K13 看后三种
  inherits?: { name: string; clause: 'implements' | 'extends'; decl?: string }[]    // K5c、K12
}
interface CodeDeps { deps: FileDep[]; external: Record<string, number>; parsed: number }
interface ModuleDep { key: string; from: string; to: string; files: FileDep[] }      // key = `${from}->${to}`
type RuleKind = 'layer' | 'deps' | 'exposes'
interface Violation {
  key: string; kind: RuleKind; at: string; from: string; to: string; reason: string
  files: FileDep[]; status: 'new' | 'known' | 'open' | 'allowed'; allowReason?: string
}
interface Cycle { members: string[]; tolerated: boolean }
interface Baseline { createdAt: string; commit?: string; violations: string[]; cyclicity: { modules: number; files: number } }
interface GovernanceReport {
  moduleDeps: Map<string, ModuleDep>; skipped: number; conflicted: FileDep[]; external: Record<string, number>
  relations: Map<string, { status: 'confirmed' | 'unconfirmed' | 'skipped'; deps: string[]; host?: string; isolated?: boolean; via?: string; port?: string }>
  implementers: Map<string, PortFacts>                     // 端口 → 实现者（证据档、仅代码事实，K5c）
  subclasses: SubclassFact[]; assembly: AssemblyFact[]; assemblyRoots: string[]   // K12、K13
  undescribed: ModuleDep[]; violations: Violation[]
  moduleCycles: Cycle[]; fileCycles: Cycle[]; cyclicity: { modules: number; files: number }
  baseline: Baseline | null
  gate: { newViolations: number; knownViolations: number; resolved: number; cycleGrew: boolean }
  issues: Issue[]
}
type Verdict = 'allowed' | 'denied' | 'unconstrained'
// Y5：本层环的构成（契约类型，呈现层直接引用）
interface LevelCycleEdge { from: string; to: string; fromModule: string; toModule: string; edgeId?: string; deps: ModuleDep[] }
interface LevelCycle { id: number; nodes: { id: string; module: string }[]; edges: LevelCycleEdge[] }
// levelFacts 的结果：{ edgeFacts, violatedEdges, overlays, cycles: Map<节点, 环编号>, levelCycles: LevelCycle[] }
```

### 4.2 返工清单（模型层，`src/model/rework/`）

工具擅长发现问题，返工清单让问题带着「在哪、为什么、怎么改」离开工具：页面侧栏待办页、命令行与 MCP 用同一份结果。

| 函数 | 做什么 | 规则 |
|---|---|---|
| `reworkList({ index, issues, source?, report?, evolution?, sketches?, deps?, carriers? })` | 汇总（第十四轮另有「层的符合性」类 `conformance`：K24 已确认的声明层与实算不符，info；第八轮另有「表面」类 `surface`：U18 / U19 的 info 透传；第十二轮另有「模块拆分与分层」类 `split`：`tierFindings` 的 K21 / K22 info，按父模块或边定位；`carrier.gap` 归 `unconfirmed`，info；无证据的步骤按承载对齐，S18b。另有第六轮的三类：核心之间的未分类 `unclassified`，其余只计数，M17；查询副作用 `query-side-effect`，一对（查询，委托 / 通知）一个根因并带两处步骤，U13；端口孤立 `port`，一个端口一个根因，U14；端口实现者的未证实与证据像使用归 `unconfirmed`，结构性实现为 info，建议「从 `implementedBy` 去掉并按交互改写」，K5c、Q8）：校验问题（跳过归属、证据、门禁、事实与 S5a 未建模，它们由下列材料重新算；`owned.*` 归入类别 `owned`）、归属（冲突按匹配的 codeRefs 组合，`detail` 注明一端是这组文件、因冲突未计入的依赖条数（`report.conflicted`，K4）；未归属按目录；entry 不存在）、不在清单里的场景证据文件（`missingEvidence`，归描述问题，S15）、违规（按基线状态 · 种类 · 规则所在 · 被依赖方）、环度上升与可收紧基线、报警的未证实关系（`unconfirmedWarns`）、未解释的交互、未建模的步骤（`bindRelation` 绑定不到关系的消息步骤，按两端聚合）、无证据的步骤（给了文件依赖 `deps` 时，`scenarioEvidence` 为 `none` 的步骤按两端与方向聚合，S17）、草图偏差（`sketches`：每张活动草图的 `SketchCheck`，一条偏差一个根因，已认可的不进清单，X4）；排序后给出各严重度与类别的计数 | Q7、Q8 |
| `reworkMarkdown(list, title, { modelDir, sourceRoot, limit })` · `reworkItemMarkdown(item, opts)` | 给 agent 的指令：摘要、每条的规则、位置、受影响（缺省最多 20 处）、建议与 YAML 片段；描述文件路径加模型目录前缀 | Q9 |

```ts
type ReworkCategory = 'description' | 'violation' | 'shared' | 'cycle' | 'ownership' | 'unconfirmed' | 'port' | 'surface' | 'query-side-effect' | 'undescribed' | 'unclassified' | 'unmodeled' | 'review' | 'coupling' | 'sketch' | 'owned' | 'unevidenced' | 'split'   // port：端口孤立（U14）；query-side-effect：查询有副作用（U13）；unclassified：核心之间的未分类（M17）；shared：共用件反向依赖（U12）；review：需复核（Z3）；coupling：时间耦合（J6）；sketch：草图偏差（X4）；owned：指纹不符（X6）；unevidenced：步骤无证据（S17）
interface ReworkLoc { in: 'description' | 'source'; file: string; line?: number; note?: string }
interface ReworkAction { kind: ReworkActionKind; text: string; file?: string; snippet?: string }
interface ReworkItem {
  id: string /* `<类别>:<根因键>`，稳定 */; category: ReworkCategory; severity: 'error' | 'warning' | 'info'
  rules: string[]; code: string; title: string; detail?: string; status?: ViolationStatus
  at?: ReworkLoc /* 根因所在 */; affected: ReworkLoc[]; actions: ReworkAction[]
  target: { modules?: string[]; relation?: string; dep?: string; file?: string; scenario?: string } // 页面定位
}
interface ReworkList { items: ReworkItem[]; counts: Record<Severity, number>; byCategory: Record<ReworkCategory, number>; facts: boolean }
```

- 聚合的判据是「改一处能消掉几条」：同一组重叠的 codeRefs、同一目录的漏写、越过同一条边界依赖同一个模块（常见于契约放错了层）、同一对端点之间缺的关系。h5player 的 178 条违规由此收成 13 条。
- 建议动作只给方向与片段，不替人决定：加例外、收紧基线、认可偏差、登记指纹由架构师决定（U5、U7、X4、X6）。


### 4.3 确认（模型层，`src/model/review/`）

人确认层（Z1–Z7，ADR-0023、ADR-0042）：架构师看过并认可了什么——模块，以及系统本身的定位与核心原则（Z7）。记录在人拥有的 `reviewed.yaml`（写法见 [04 §3.9](../04-description-format.md)），指纹与状态判定是纯函数，页面、命令行与草图归档同一份。

| 函数 | 做什么 | 规则 |
|---|---|---|
| `reviewSummary(index, moduleId)` | 架构师应当理解的部分：`responsibility`（去首尾空白）、`abstraction`（原则，按行规整；层与模块都算）、`includes` / `excludes`（声明顺序）、`mayDependOn`（排序）、`provides`（按 ID 排序的 `{ id, signature }`，接口不存在时 `signature` 为空）、`children`（直接子模块 ID，排序）；`moduleId` 为系统 ID 时只有 `description`（简介，按行规整，Z7）。`isReviewable(index, id)`：模块或系统 | Z2、Z7 |
| `reviewHash(index, moduleId)` · `summaryHash(summary)` | 摘要规范化拼接后的 64 位哈希（两段 32 位 cyrb 混合，16 位十六进制）；内容相同必得相同指纹；原则与简介有值时才以带标签的项追加在原六项之后，没写原则的模块指纹与纳入前相同（ADR-0042） | Z2 |
| `reviewStatus(index, entry, moduleId)` → `'reviewed' \| 'stale' \| 'unreviewed'` | 有记录且指纹一致 / 有记录、指纹不一致 / 没有记录 | Z3 |
| `reviewDiff(before, now)` | 两份摘要的差异：简介、职责与原则按行增删、`includes` / `excludes` / `mayDependOn` 按项增删、接口按 ID 增 / 删 / 改（带前后签名）、子模块按 ID 增删 | Z3 |
| `reviewScope(index)` | 默认提供确认的模块：核心模块（任意层次的 `role: core`，ADR-0027）与第二级模块（根的子模块的子模块） | Z4 |
| `sharedSuggestions(index, moduleDeps)`（`governance/roles.ts`） | 疑似共用件：没有 `role`（自身与祖先都不是共用件）的非层模块，入度来自 ≥2 层或 ≥3 兄弟（只算值使用）、子树没有指向外部的运行时关系、子树不在任何场景帧上（`scenariosOf`）、`kind: library` 或 ID / 名称含 shared / util / labels / contracts，每个带四条依据；`sharedReverse(index, moduleDeps)`：共用件子树对子树外、不在任何共用件子树内的模块的值依赖；两者都进治理报告（`sharedSuggestions`、`sharedReverse`），反向依赖另报 warning `role.shared-reverse`（ADR-0027） | U11、U12 |
| `reviewStates(index)` | 每个模块与系统本身的 `{ status, entry?, diff? }`；记录来自 `index.model.reviewed`（Validator 已去掉引用不存在模块（且不是系统 ID）的记录并按模块去重，Z1） | Z1、Z3、Z7 |
| `reviewCounts(index)` | 范围内的 `{ scope, reviewed, stale }`，根层健康度与项目卡片同一口径；不含系统（Z7） | Z5 |
| `reviewEntries(index, ids, { source, note?, at? })` | 为一组模块生成当天的确认记录（hash、summary），页面「确认」与草图归档都用它构造写入 | Z4、Z6 |

- 返工清单（§4.2）多一类 `review`（「需复核」）：一个需复核的模块一条，warning，规则 Z3，`detail` 为差异摘要，建议动作 `{ kind: 'review', text: '在面板上复核并确认' }`——人的动作，没有 `snippet`。`lint:model` 不列它，只在摘要给出「确认：已确认 a / b · 需复核 c」。
- `projectHealth` 另给 `reviewed: { scope, reviewed, stale }`（Z5），它只读描述，读不到代码事实时也有；有共用件时给 `shared`（Q13，`sharedHealth(index, own, report, lines?, history?)`：共用件个数、反向依赖条数、行数占比（G19，阈值 `sourceLimits.sharedRatio`，缺省 0.2）、近窗口修改占比（J2 口径，阈值 0.3）与是否超阈值）；开发服务器的 `readHealth` 在有共用件时读 git 历史（按 HEAD 缓存），根层面板在演化事实加载后才有修改占比。
- 写入：`POST write/<项目>/reviewed`（[加载与版本 §2.2](./loading-and-versions.md#22-写入人拥有的文件vitewritemodeltsb1b5adr-0019)）与 `appendReviewed(modelRoot, project, entries, root?, { origin?, design? })`：逐条按 `module`（模块或系统 ID）更新已有记录或追加；每条 `hash` 必须等于当前 `reviewHash`，不符整次拒绝；写后在 `ledger.jsonl` 追加 `{ at, tool: 'reviewed', origin, modules, design? }`（`origin`：端点为 `page`、归档为 `archive`、其余 Node 侧调用缺省 `cli`，Z6）；`entries` 的字段 `module`、`at`、`hash`、`summary`、`source`、`note?`；草图归档（X 组）调用同一个函数一次写多条。

### 4.4 意图（模型层，`src/model/intent/`）

草图是架构师的意图（02 §1.10）；核验回答「版本有没有按意图来」，与「这条依赖违不违规」一样是关于被描述系统的知识，页面、`lint:model` 与 agent 接口同一份结果。

| 函数 | 做什么 | 规则 |
|---|---|---|
| `isSketchFile(path)` · `isOwnedFile(path)` | 契约小谓词：`intent/*.yaml` 与 `designs/<设计>/sketches/*.yaml` 是草图文件；人拥有的文件清单（草图、`rules.yaml`、`source-ignore.yaml`、`designs/*/design.yaml`、`reviewed.yaml`、`principles/**`（第二十九轮，ADR-0099）） | X1、X6 |
| `flattenSketch(def)` | 草图定义展开为实体清单：模块（带父 ID：嵌套位置、`parent`，否则根）、关系、接口、数据结构，每条记住写了哪些字段 | X2 |
| `sketchCheck(sketch, index, { persistent?, accepted?, design?, baseline? })` | 核验（相对当前版本，v2 口径见下文）：先查与持久草图的矛盾（同挂载点、未声明 `supersedes` → `sketch.contradiction`）；再逐项比对版本——缺模块 `sketch.missing-module`、封闭子树多出的直接子模块 `sketch.extra-child`、字段不一致 `sketch.field`（error）；关系没有对应 `sketch.missing-relation`（两端 + 类型，版本里两端落在草图两端子树内也算）、接口不存在 / `owner` 不同 `sketch.missing-interface` / `sketch.interface-owner`（warning）。每条偏差带稳定键 `<种类>:<实体 ID>`、所在实体与建议；`accepted` 里的 warning 降为 info 并带理由；结果 `SketchCheck { sketch, deviations, counts, consistent }`，`consistent` = 零 error 且提醒都已认可 | X2、X4 |
| `parseDesignSketches(files)` · `checkSketches(index, designSketches, accepted?)` | 载荷附带的设计草图解析为草图实体（记所属设计）；对一个版本有约束力的草图逐张核验：版本自带的持久草图（`index.model.sketches` 里 `lifetime` 为 `persistent` 的）+ 载荷附带的设计草图，持久草图另作矛盾检查的依据；返回每张的 `SketchCheck`，`accepted` 按设计给出 | X3、X4 |
| `archiveVerdict(check)` | 归档判定（输入为 `checkSketches` 给出的那张设计草图的核验结果）：核验一致才能归档；结局按 `supersedes` 为「晋升」、否则「归档」；持久草图不能归档 | X3 |
| `sketchModules(sketch, index)` | 归档时写确认记录的对象：草图覆盖的、版本里存在的模块；记录本身（指纹、摘要）由确认层的 `reviewEntries` 按它的口径生成，经 `appendReviewed` 写入（`archiveDesign` 直接调用） | X3 |
| `compareOwned(record, hashes)` | 指纹比对：已登记的文件内容不符或已不存在 → error `owned.changed`；人拥有的文件未登记 → warning `owned.unregistered`；没有记录 → warning `owned.none` | X6 |

意图分三个子模块（ADR-0024、ADR-0025）：**核验与生命周期**（`check.ts` · `lifecycle.ts` · `owned.ts` · `lineage.ts` · `scope.ts`，即上表与下表的对比；矛盾检查另以 `sketchContradictions(sketch, persistent)` 导出，只比同挂载点，供草图校验共用）、**草图编辑**与**草图校验**（下表，格式 v2 已实现）。

| 函数 | 做什么 | 规则 |
|---|---|---|
| `applyEdit(sketch, op, ctx)`（`edit/apply.ts`） | 单张草图的纯函数编辑：输入草图定义、一个编辑操作 `EditOp`（层；模块；移动与改 ID；关系与接口；元信息；ADR-0025 起加挂载点原则 `setAbstraction`、引用 `addReference`；DL-44 指定层 `setStratum`，第二十六轮换带按基线次序插回 X58；位置类 `moveNode` / `relabel` / `autoArrange` / `setStratumGap` 第二十六轮删除，AI 出了按「不许」拒绝）与上下文（持久草图、范围外可引用的模块 `known`），输出新草图与影响 `{ created, renamed, removed }`，或拒绝原因；按操作族分 `locate` · `layers` · `modules` · `move` · `relations` · `layout` · `seed` | X7b–X7e、X15、X19、DL-44 |
| `applyDesignEdit(sketches, op, ctx)`（`edit/design.ts`） | 设计级编辑：输入输出为一个设计的全部草图（按挂载点）；`DesignEditOp` 为单张操作（`edit`）或跨草图的**合并 / 拆分 / 降级 / 升级 / 移入 / 搬移（`move`，X27）/ 改 ID / 删除**；操作写到会话里没有的那一张时按 X18 推出再应用（X26）；移动不改写关系端点，不再合本层的关系搬到该在的那一张（X7d，ADR-0066）；ID 变了一律前缀级联（子草图改挂载点与模块 ID，被改写的记 `from`，关系两端、接口 `owner`、`closed` 随之改写），`from` 沿血缘求闭包；影响另列涉及的草图、改挂载点的草图、删掉与新出现的草图 | X7b、X7d、X7e、X7j、X7k、X11、X12、X26、X27 |
| `seedFromBaseline(mount, baseline, { id })` · `deriveChildSketch(mount, baseline, sketches, { id })`（`edit/seed.ts`） | 底稿从基线复制挂载点的一层（结构字段与显式写在本层的关系，不带文字；根挂载 `supersedes` 骨架）；下一层草图不存在时由「基线子树 + 血缘」推出 | X18 |
| `referenceNodes` · `addReference` · `layoutForSave`（`edit/layout.ts`） | 引用节点由关系派生（引用在会话里以 `layout.modules` 的键占位）；保存前整节去掉 `layout`、列出没有关系而丢掉的引用（第二十六轮起草图不存坐标，X53；网格布局 `gridLayout` 与合并、拆分时带位置的逻辑随之删除） | X19、X53 |
| `idImpact(sketch, id, newParent, current?)` | 移动前的影响：草图内改写的 ID 与引用条数、当前版本里仍引用旧 ID 的实体条数 | X7d |
| `validateSketch(sketch, { persistent, file, index?, design? })`（`validate.ts`） | 两级：`errors`（schema、ID、不在挂载点下、挂载点是层、文件名与 `mount` 不一致、引用不存在、缺名称、关系不在本层，拦保存）与 `warnings`（根草图层依赖成环、同挂载点矛盾、待重连，拦交给 AI 与定稿）；`hints`（超七、没写职责）不进两级；另给 `pending`（待重连的关系） | X7f、X9、X13、X14、X16 |
| `compareSketch(sketch, target, { mode, lineage? })` · `compareDesign(sketches, target, mode)` · `changeSummary`（`check.ts`） | 两个对比共用：按挂载点取对象版本的同一范围（`mountScope`，`scope.ts`），按血缘（`lineage.ts`：`sketchLineage`、`prefixMap`、`lineageKind`）读作新增 / 修改 / 合并 / 拆分 / 改 ID / 移动 / 删除；`baseline` 比结构与写了的文字，`current` 只比结构；全设计 = 各张并集，血缘按全设计算；摘要措辞「合并 A、B 为 N」 | X11、X12、X17 |

`sketchCheck` 的 v2 口径：按挂载点取范围（封闭与「多出」只看挂载点与本层模块的直接子模块，本层模块的看挂在它上的草图），矛盾只比同挂载点（X10），缺模块的措辞按血缘，另报血缘的来源仍在原处（`sketch.not-applied`）与给了基线时「草图删掉、版本里还在」（`sketch.not-removed`）；`checkSketches` 按设计分组传全设计的血缘与可选的基线。`diffModels(base, target, { lineage })` 给了血缘时变更条目带 `kind: merged / split / renamed / moved` 与 `from` / `to`，被吸收的来源、级联改名的后代与只因血缘改了端点的关系不另列。

```ts
interface SketchDeviation {
  key: string                           // `<种类>:<实体 ID>`，稳定
  code: 'sketch.contradiction' | 'sketch.missing-module' | 'sketch.extra-child' | 'sketch.field' | 'sketch.missing-relation' | 'sketch.missing-interface' | 'sketch.interface-owner' | 'sketch.missing-implementer' // …
  severity: 'error' | 'warning' | 'info'; rules: string[]
  message: string; detail?: string
  target: { modules?: string[]; relation?: string; interface?: string }
  at?: SourceLoc                        // 草图里的位置
  accepted?: { reason: string; at?: string }
}
interface SketchCheck { sketch: string; design?: string; deviations: SketchDeviation[]; counts: { error: number; warning: number; info: number }; consistent: boolean }
```

- 四类交互与端口（ADR-0029）：`sketchCheck` 的关系按两端与类型对应，迁移期的未分类与查询 / 委托视为对应（X23）；草图声明的端口实现者在版本的 `implementedBy` 与代码事实的实现者（K5c，给了时）里都没有即 `sketch.missing-implementer`（X24）。相对基线的对比另比关系的 `via` / `mode` / `pull` 与接口的 `implementedBy`（写了才比）；相对当前版本不比类型与机制（X17，T3 裁决 5）。

## 5. agent 接口（接入层，`scripts/agent/`、`scripts/arch.ts`、`scripts/arch-mcp.ts`）

> **第二十八轮（ADR-0098）**：命令与 MCP 工具的契约（参数、`--json`、退出码、写入命令、决定记录、依据锚点）以 [agent-interface.md](./agent-interface.md) 为准，本节的对照表只作现状说明、不再维护；表里「执行条件见 ADR-0094」改为 ADR-0098 决策 3（own / baseline 由人在界面认可或在终端执行）。

查询核心 `createService({ modelRoot, root })`：按项目加载描述、源码清单、依赖、基线，算出 `GovernanceReport` 并缓存。每次查询前重新列出源码清单，比对输入的指纹（描述文本、清单与其中每个文件的修改时间与大小、基线文件的修改时间），有变化就重建（依赖提取按文件缓存，只重解析变了的文件），所以 MCP 长驻时新建文件、新加依赖后无需 `rescan` 即可 `locate`、`check`。`rescan` 总是重建，并与本会话上一次扫描（还没扫描过时为首次加载的结果）、与基线比较。两种外壳只做参数解析与输出格式。

| 命令行 `npm run arch -- …` | MCP 工具 | 说明 | 写拦截记录 |
|---|---|---|---|
| `projects` | `list_projects` | 项目与源码状态 | — |
| `locate <文件或模块>` | `locate` | Q1 | — |
| `check <from> <to>` | `check_dependency` | Q2；`to` 可为导入说明符 | ✅（本机写 `ledger.local.jsonl`，执行机 `ARCH_LEDGER=tracked` 写 `ledger.jsonl`，LG-1） |
| `violations [--new]` | `list_violations` | 违规与基线状态 | — |
| `cycles` | `list_cycles` | 模块环、文件环、环度与基线 | — |
| `rescan` | `rescan` | Q3 | ✅（同上，LG-1） |
| `issues [--category <类别>]` | `issues`（`format`、`category`） | 返工清单（Q7–Q9），命令行缺省 Markdown、`--json` 为 JSON | — |
| `report` | `prevention_report` | Q4 | — |
| `gate --base <ref> [--head <ref>] [--sketch <文件>] [--schema 1] [--json] [--tap <文件>] [--preflight]` | — | 架构检查（GT-1–GT-7、GT-12，契约 X3）：见下文；`--sketch` 时约定内的新连线另列 `plannedUndescribed`、约定新建且代码已落在父模块下的模块列 `plannedNewModules`（GT-13），都不判红；0 绿 / 1 红 / 2 没跑成 | —（只读） |
| `diff --base <ref> [--head <ref>] [--sketch <文件> [--accepted <文件>]] [--schema 1] [--json]` | — | 结构差异（GD-1–GD-5，契约 X4 §4.1）：见下文；0 算完 / 2 没算成，不判红绿 | —（只读） |
| `sketch-check --sketch <文件> [--base <ref>] [--accepted <文件>] [--against head\|<ref>] [--schema 1] [--json]` | — | 外部草图核验（SK-1–SK-6，契约 X4 §4.2，I5）：核 head 的加载结果，偏差带稳定键；给了 `--base` 另出约定外（`sketch.unplanned`）；0 核完 / 2 没核成，不判红绿 | —（只读） |
| `locate --batch <路径…> [--from <文件>\|-] [--schema 1] [--json]` | `locate_paths` | 批量定位（LB-1–LB-5，契约 X9 §9.1，C1）：涉及的模块、跨层、动接口、改分层、难撤回、影响面；0 算完 / 2 没算成 | —（只读） |
| `sketch validate --sketch <文件> [--svg [<文件>]] [--schema 1] [--json]` | — | 草图校验（SV-1–SV-6，契约 X9 §9.2，C2）：草图本身（含新模块种类与兄弟不一致的提醒 SV-6）、约定要改什么、难撤回，可附落点图；0 能用 / 1 有格式错误 / 2 没跑成 | —（只读） |
| `summary --ids <a,b,…> [--sketch <文件>] [--schema 1] [--json]` | — | 模块摘要（MSU-1–MSU-5，契约「第三轮补充」S2）：名字、一句话职责、所在的层、父模块、选中它的深链与项目首页，给 GIX 图例；只加载描述；0 算完 / 2 没算成 | —（只读） |
| `explainer [<模块>] [--write] [--origin <任务号> [--origin-url <地址>] [--origin-via post_merge]]` | — | 图解依据状态（EX-9）；`--origin` 写来历 `arch-origin`（EX-22，不进依据） | 只写图解的 meta |
| `turn-check [--base <ref>] [--sketch <文件>] [--text \| --json]` | — | 回合后判定（TC-1–TC-6，契约 X8）：干净时 `--text` 的 stdout 为空；给了草图时挂载点之外的新依赖补一句「不在约定范围」（TC-6）；缺省看工作树里还没提交的改动，几行中文提示；0 判完了 / 2 环境问题，不拦 | —（只读） |
| `stale --base <ref> --head <ref> [--schema 1] [--json]` | — | 合入后过期检查（MS-1–MS-4，契约 X10，C6）：这次合入让哪些模块的描述或图解过期；0 判完 / 2 没判成 | —（只读） |
| `slice (--modules a,b \| --sketch <文件> \| --diff <base>..<head> [--sketch <文件>]) [--svg [<文件>] \| --json] [--title <标题>]` | — | 定位图（SL-1–SL-8，契约 X2）：内联 SVG 片段与锚点；0 出图 / 2 没出成 | —（只读） |
| `baseline` | —（Q5） | 生成基线，由人执行，或 GIX 卡上有人的决定记录后由执行机执行（ADR-0094） | — |
| `own [--files <逗号分隔>] [--json]` | —（X6） | 登记人拥有文件的指纹 `governance/owned.json`（`--files` 只登记这些，OW-1），由人执行，或 GIX 卡上有人的决定记录后由执行机执行（ADR-0094） | — |
| `review --modules <逗号分隔> [--note <说明>] [--json]` | —（X6 `after: review`） | 描述复核落盘（RV-1）：按当前描述算 hash 写 `reviewed.yaml`，口径同页面「确认」；执行条件同 `own`（ADR-0094），MCP 不暴露 | ✅（`reviewed`，来源 `cli`） |
| `sketch-check [--design <设计>] [--revision <轮次>]` | `sketch_check` | X4：活动草图对当前版本（缺省）或设计某一轮的核验，命令行缺省给人看的文本、`--json` 为结构化结果 | — |
| `tasks --design <设计> [--json]` | `tasks`（`design`、`format`） | TK-2–TK-4、DL-36、DL-37：任务单——改动项原号、怎样算做到、状态由核验推出（✓ / 待做 / 不核验）、对不上号单列；命令行缺省 Markdown、`--json` 为 JSON，两端走同一个出口函数 `tasksOutput` | — |
| `sketch archive --design <设计>`（位置参数兼容） | `sketch_archive` | X3、X8：归档 / 晋升，与页面同一函数 `archiveDesign`；不一致即拒绝 | — |
| `classify [--design <设计> [--revision <轮次>] \| --all-designs] [--core-only] [--override <文件>] [--write]` | — | 未分类关系的查询 / 委托建议（`classifyRelation`）：关系、两端、建议类型、置信度与依据；设计各轮没有代码事实，同 ID 的关系沿用当前版本的分类；`--override` 为人工核对后的覆盖（关系 ID → 类型）；`--write` 只改描述文件里 `type` 与 `description` 两个值（没有说明的补一个），草图（人拥有）只改 `type`，草图写了说明的关系各处都不改说明 | — |

- 查询核心加载时一并比对指纹（`compareOwned`），`owned.*` 问题进 `issues`。

- 每个工具都有可选参数 `project`（Q6）。命令行默认输出给人看的文本，`--json` 输出与 MCP 相同的 JSON。
- MCP 服务器经 stdio 通信，stdout 只留给协议；日志写 stderr。
- 接入：在 agent 的 MCP 配置里加入 `npm --prefix <本包路径> run -s arch:mcp`；本包根目录的 `.mcp.json` 是示例（在本仓库里自举）。

**架构检查**（ADR-0094，契约 X3，`scripts/agent/gate.ts`）：GIX 放行门的检查项「架构」在被描述项目的 MR 头提交 worktree 里调用（`ARCH_SOURCE_ROOT_<项目>="$PWD" npm --prefix "$ARCH_DESK" run -s arch -- gate --project <项目> --base <目标分支> --schema 1 --json --tap <文件>`，预检同一命令加 `--preflight` 放进 `setup`）。流程：预检（`gatePreflight`：项目、描述加载、源码根是 git 工作树、语言、base 可解析）→ base 按提交检出（`scripts/checkout.ts` 的 `cachedCheckout`：`--shared` 克隆、稀疏检出、按提交缓存于系统临时目录 `h5p-arch-desk-checkout/`、原子落盘；冻结夹具 L54 用同一函数）→ 两边各建一个查询核心（环境里 `ARCH_SOURCE_ROOT_<项目>` 分别指到检出与 head 的工作树），各 `load(p, true)` 一次 → 模型层 `compareGate` → JSON / TAP（`gateTap`）/ 文本。只读：不写 ledger、基线、指纹，不改源码仓库（GT-6）。描述两边共用架构台检出里的那份（I1）。检出缓存的目录可由 `ARCH_CHECKOUT_CACHE` 指定，每次检出后按最近使用清理（7 天 / 24 份，1 小时内用过的不删，GT-8）；预检与没跑成时 stderr 带「描述 arch-desk@<提交>」（GT-9）。

**结构差异、外部草图与定位图**（ADR-0094，契约 X2、X4，`scripts/agent/diff.ts`）：`arch diff` 复用 gate 的「预检 + 检出 + 两次加载」（`loadSides`），另取 `git diff --numstat --no-renames` 的改动文件（`scripts/checkout.ts` 的 `changedBetween`，任务视角的开发服务器端点同一条），交模型层 `diffSides`（compareGate + compareDiff）；`sketch-check --sketch` 只加载一边（`loadOne`，`--against` 缺省工作树），外部草图包成 `{design, file}`，交模型层 `checkSketchAgainstHead` 核验，缺关系而代码里已有依赖的降为 info（SK-3）。任务视角（`vite/readTask.ts` + `desk.task`）消费同两个模型函数，不另算（D8）。`arch slice` 由模型层 `sliceOf*` 算出内容（纯数据），再起 vite-node 子进程跑定位图导出 `scripts/export/slice-cli.ts`（`present.canvas.export`）：内容经 stdin，`layoutSlice` 换成普通层次视图交 `layoutView`、依赖线交 `routeOverlay`，`sliceSvg` 序列化后写进临时文件交回（经管道的大输出会被 vite-node 退出时截断）。接入层不引布局（P5）。四条命令都只读。外部草图按 SK-5 不套用「待重连」（意图的 `sketchCheck` / `compareSketch` / `validateSketch` 的 `external`），给了 base 时另由交付的 `unplannedDeviations` 出约定外（SK-6，`diff --sketch`、任务视角同一份）。

**开始门与回合后判定**（ADR-0094 C1、C2、T3.2，契约 X8、X9）：`arch locate --batch` 与 MCP `locate_paths` 走查询核心的 `locateBatch`（模型层 `locatePaths` + 影响面 `impactOf`）；`arch sketch validate`（`scripts/agent/sketchValidate.ts`）只加载工作树一边，`validateSketch` + `compareSketch` 相对基线的口径 + 难撤回，`--svg` 复用 `sliceOfSketch` 与导出子进程；`arch turn-check`（`scripts/agent/turn.ts`）走 `computeDiff`（base 缺省 `HEAD`，head 是工作树），取 compareGate 的新增与 SK-6 的约定外，另用模型层 `outOfScopeDeps` 挑出两端都在挂载点外的新依赖补一句（TC-6），拼成几行中文。三条都只读。

**合入后过期与 GIX 接入**（ADR-0094 C6、R1–R4，契约 X6、X7、X10、X11 与 §0.4）：`arch stale`（`scripts/agent/stale.ts`）只用 `git diff --name-only` 与 `git merge-base` 取改到的路径与描述生成之后也改过的路径，判定在模型层 `staleModules`（MS-1–MS-4）。架构台调 GIX 全部经 `src/integration/gix/client.ts`：页面走开发服务器的同源转发 `/api/gix/*`（`vite/gixPlugin.ts`，补 `GIX_URL`），开发服务器自己（任务视角的约定草图）直连；没设 `GIX_URL` 时一律「GIX 没接上」、不发请求（GX-1–GX-7）。

**结构查询**（ADR-0031）：命令行 `impact <模块> [--direction in|out] [--values-only]` 与 MCP 工具 `impact` 返回影响面（K15；传入闭包的模块带 `possible` 即可能波及，K15d）与该模块的 Ca / Ce / I（K16），`metrics` 返回本层或全系统的指标（Q14）；只读，不写拦截记录。

## 6. 运行时序

```mermaid
sequenceDiagram
    participant Agent as coding agent
    participant MCP as arch-mcp
    participant Svc as 查询核心
    participant Model as 架构治理（模型层）
    participant Store as governance/
    Agent->>MCP: check_dependency(src/a.ts, "../state/x")
    MCP->>Svc: check(project, from, to)
    Svc->>Svc: importTargets（K2、K3）
    Svc->>Model: checkDependency(index, own, report, entryOf, from, targets)
    Model-->>Svc: denied · 规则与理由 · 环影响 · 目标语义
    Svc->>Store: appendLedger
    Svc-->>MCP: 结果
    MCP-->>Agent: denied：模型层不可依赖视图状态层；应经由 …
```

## 7. 页面

**事实与对照的派生**（ADR-0031；第二十六轮三态）：DeskState 的 `facts` 分组在事实、对照态下另派生本层的结构视图 `structure`（有代码事实时为 `levelDeps`，否则为允许依赖图）、全系统指标 `metrics` / `valueMetrics` 与模块明细 `metricsOf`、模块的影响面 `impactOf`（传入闭包按 `cuttableDep` 标可能波及，K15d）以及面板用的 `edgeFiles`、`againstOf`、`isolatedOf`，与 `levelFacts` 同源；`levelFacts` 在对照、事实态下给出（代码事实开关第二十六轮撤掉，K9 修订）；一层的对照结果 `facts.contrast` 由 `levelContrast` 算出、四处同读。

- `source/<项目>/facts.json`：`{ deps, baseline, ledger }`（拦截记录取最近 2000 行）；源码清单读取失败时 404，事实状态为 `error` 并带原因（K8、G1）。
- DeskState 的 `facts` 分组：源码清单就绪后取事实；`report = governanceReport(…)`；`level = levelFacts(…)`（只在交互视角、「代码事实」开启时用于画布，开关缺省开启；违规只取基线外的，K9）；`selectedCycle`：选中的模块（本层节点或边界节点）所在的本层环（Y5）；返工清单（`desk.rework`，与描述、归属一起汇总）进待办页（U9、W-6）。「刷新源码」同时重新取事实。
- 画布：`canvasScene` 多两个输入——视图边的证实与违规标记、叠加线（坐标由 `linkRoute` 算，不参与布局）；节点数据多 `cycle` 编号（K9、Y4）。
- 选中 `{ kind: 'dep', id: '<A>-><B>' }`：URL `sel=d:`，面板 `DepPanel`（K10）；运行视角下按选中关系的方式突出两端泳道。
- 本层环可解释（Y5）：模块面板「架构治理」一节列出 `selectedCycle`，单击一条本层依赖即 `select`——有 `edgeId` 时选中视图边（`sel=e:`），否则选中代码依赖（`sel=d:`），画布按已有的选中规则高亮视图边或叠加线。
- 人确认层（Z）：DeskState 的 `review` 分组——`states`（每个模块的状态与差异，`reviewStates`）、`counts`（Z5）、`scope`（Z4）、`canReview`（只对当前版本）；写入意图 `review.confirm(ids, note?)` 经 `ModelWriter.reviewed` 发 `POST write/<项目>/reviewed`，结果由文件变化推送回来（N5）。模块面板（`ReviewSection.vue`）：标题旁状态标记、需复核时「自上次确认以来的改动」、底部「确认 / 复核并确认」与「也确认子模块」；模块树需复核标记与「只看需复核」；根层健康度与项目卡片「核心模块已确认 a / b · 需复核 c」；返工清单「需复核」项。
- 意图（X3、X4）：DeskState 的 `intent` 组——活动草图、每张的 `sketchCheck`、归档判定；系统面板「意图」一节（`IntentSection.vue`）列每张活动草图的偏差计数与「查看偏差」（切到待办页）；设计面板的「草图核验」（偏差清单、提醒级偏差的「认可偏差（写理由）」→ `desk.write.accept`、一致时的「归档」/「晋升」→ `desk.write.archive`）；草图版本的设计信息条「交给 AI」。
