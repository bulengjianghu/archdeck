# h5p-arch-desk 架构总览

> 本文回答**系统怎么组成**：设计原则、分层与模块、依赖、技术栈、代码与运行形态。每个模块的机制、数据结构、接口与运行时序在专题文档（§7）里；概念与规则以 [02-domain.md](./02-domain.md) 为准，本文与专题只引用规则编号。
> 本文与专题描述**目标态**；尚未实现的模块标「待实现」，行为已实现但实现位置要调整的标「待重构」。本项目自身的架构描述 `model/h5p-arch-desk/` 反映当前代码（含场景「打开场景并回放」「在草图画布上设计一层并交给 AI」），可在架构台上逐层查看与回放。

## 0. 一句话

**本地架构工作台：看见 · 对照 · 守住。** 看见——AI 把项目代码压缩成模块级的架构描述，工具按层次画成可下钻、可点选、可回放执行链路的图，并让架构迭代先在图上设计评审、再开发；对照——开发服务器读本地源码，把描述与代码事实对照，问题汇总成返工清单交给人或 AI；守住——架构规则、环与棘轮门禁，agent 写前判定。

## 1. 设计原则

1. **描述与渲染分离，界面只看、问、认可**（ADR-0098）。描述文件是唯一真源。页面不编辑：草图、设计状态、元信息、角色等写操作只由智能体经 CLI / MCP 执行（`vite/write/` 一处写入口）；页面只写认可类（设计认可、认可偏差、写理由放行、确认、例外、忽略、own、baseline）与单个模块的重讲图解（PO-2、PO-5）；写后由文件变化推送、页面重新加载（PO-11）。
2. **规则与界面分离**。领域规则写成不依赖 Vue / DOM / 路由 / 计时器的纯函数，按规则清单穷举单测；界面只读状态、只发意图。
3. **每层只算本层**。任何时刻只计算并渲染当前层次的直接子模块与相关的边、帧；模型再大，单屏工作量不变。
4. **出错要说出来**。描述有错时明确报出文件与位置，不静默丢弃；描述来自 AI，错误报告就是给 AI 的返工清单。
5. **依赖单向**。外层依赖内层，内层不感知外层（§2）。
6. **按知识划分层次**。判别法：换一个前端（命令行、导出脚本、AI 查询），这条规则还需要吗？需要的是**关于被描述系统的知识**，放模型层（架构查询）；只在交互浏览时有意义的是**关于一次浏览会话的规则**，放视图状态层（会话规则）。纯不纯是技术属性，不是分层依据。
7. **状态是一个值，规则是纯函数，协调者只有一个**。互相约束的状态不拆成多个 store；状态只经纯的转移函数改变；与外界（路由、文件、布局）的交互由协调者经同步适配器完成，外界始终是状态的投影。

## 2. 分层

```mermaid
flowchart TB
    P["呈现层<br/>把状态画出来、把用户意图上交"]
    S["视图状态层<br/>一次浏览会话：看哪里、选中了什么、走到哪一步、怎么摆"]
    M["模型层<br/>被描述的系统：是什么、在某一层看起来怎样"]
    A["接入层<br/>把磁盘上的描述交给页面与命令行"]
    P --> S --> M
    A --> M
```

**四层三行**（ADR-0090）：根的分层是「呈现层 / 视图状态层 ∥ 接入层 / 模型层」——视图状态层与接入层 `order` 相同，是并列的层，画在同一行、彼此不许依赖（页面与接入层之间隔着 HTTP 进程边界，经 `channel:*` 的交互不是依赖）。

| 层 | 抽象原则 | 包含 | 不包含 | 可依赖 |
|---|---|---|---|---|
| 呈现层 | 只读视图状态、只发意图，不做投影、布局与规则计算 | Vue 组件、路由、交互事件、样式 | 投影规则、会话规则、布局算法、文件读取 | 视图状态层、模型层的契约子模块「类型与 Schema」（类型、枚举、名称查询与小谓词，U10） |
| 视图状态层 | 关于一次浏览会话的规则与协调；视图状态是一个值，会话规则是纯函数，协调者负责持有、派生与外界同步 | 视图状态与会话规则、URL 编解码、协调与同步适配器、布局与缓存；对话会话与编辑会话的 AI 回合、轮快照与三种撤回（第二十一轮，DL-1、DL-5） | DOM 渲染、关于被描述系统的知识、文件读取 | 模型层 |
| 模型层 | 关于被描述系统的知识，脱离工作台仍成立；输入描述、输出数据，不依赖 Vue / DOM / 布局库 | 描述格式与类型、加载与校验、索引、层次投影、场景投影、架构查询、版本对比、源码归属、架构治理、意图（草图核验、编辑与校验）、返工清单；改动项与恢复操作（第二十一轮，DL-2、DL-3） | Vue、DOM、布局、文件系统 | — |
| 接入层 | 只搬运文本与做摘要，不解释描述的含义 | 文件读取、人拥有的文件的追加写入与归档、草图整份写回、源码文件清单与导出解析、依赖提取、治理存储（基线、拦截记录、指纹）、开发服务器端点、变更通知、命令行、agent 接口（MCP）；agent 子进程管理（第二十一轮） | 解析规则、文件归属、界面 | 模型层 |

## 3. 模块

第二级模块。「专题」指向说明其机制的文档（§7）。

### 3.1 呈现层

| 模块 | 职责 | 状态 | 专题 |
|---|---|---|---|
| 应用外壳与路由 | 入口与 hash 路由：`/` 项目列表，`/p/<项目>` 当前版本，`/p/<项目>/d/<设计>/<轮次>` 设计版本；切换项目或版本时重建视图；持久草图版本 `/p/<项目>/i/<草图 ID>`（ADR-0024）；离开路由前问草图画布是否有未保存改动（X7a） | 已实现 | 工作台 |
| 项目列表（核心） | 项目卡片（健康度为主、规模为次，H-1、Q10；含核心模块的确认计数，Z5）与各项目的设计版本入口（有草图的设计标「偏差 N」，X4）。**第二十八轮（待实现）**：一行一个项目、本地状态三态、「待你认可 N」，不出现 GIX（IA-26–IA-28） | 已实现 | 工作台 |
| 项目视图（核心） | 一个项目一个版本的工作台（ADR-0064）：创建并注入协调者，布置两部分（LY-1）——左边系统：竖栏（`tree/SideRail.vue`，侧栏开关与三页图标，LY-3）+ 侧栏（停靠，顶上是项目菜单）+ 画布（画布页头 `CanvasHead`：面包屑、三态控件与场景胶囊、「显示 ▾」⌕ ⋯、视图区开关，LY-5；「⋯」里是「怎么读这张图」W-10 与快捷键；回放胶囊浮在画布底部）；右边视图区。竖栏顶格与三区页头同高 44px、底线连成一条，区与区之间只画 1px 线（LY-2）；竖栏、侧栏、视图区与页头是面板底，画布正文是唯一下沉的台面（LY-2a）；没有全宽工具栏、属性抽屉与导航浮层（LY-16）；视图区收起时画布右上角出「视图 · 主语名 ›」（LY-12）；持有舞台显示（交互关系显示方式、在画布上显示，V8、V9） | 已实现（第二十二轮） | 工作台 |
| 资料区 | 已由「视图区」取代（第二十二轮，ADR-0064），见下行；资料标签（源代码、对话、设计说明、问题）是视图区的一类标签 | 已取代 | 工作台 |
| 侧栏 | 系统的名词（LY-3、LY-31；描述里的模块仍是 `present.nav-tree`「导航树」）：顶部项目标题（项目菜单）；**三页（第二十七轮 ADR-0092 四页，W4 删除待办页，WB-1）**——模块（树，根行 = 系统，行尾 ⚠N 为子树待办数，T9、T10；右键「在此设计」「据此起草分层」）、场景（列表，回放中先列这个场景的步骤树，LY-4c；可按模块筛，LY-33）、文件（`tree/FileTree.vue`，单击文件选中所属模块、双击选中文件，LY-32），草图编辑时多「改动」（见「改动页签」行，LY-38）；页由项目视图持有（`SIDE_NAV`），别处经 `openSidePage` 切页；草图编辑时模块页是设计树（LY-4e，`sketch/SketchTree.vue`，数据为纯函数 `state/desk/designTree.ts`），由最左竖栏切换（`SideRail`，点当前页收起）；页内第一行是页名与「筛选 ▾」弹层（排序、只看有待办；范围、类别、发起者、模块，LY-4d、LY-33，`shared/sideFilters.ts`）；停靠、可收起、可拖宽、按本机记住，只由人开合；只发「选中」「打开场景」意图。**第二十八轮（待撤）**：右键「在此设计」「据此起草分层」撤掉（PO-2，新建设计归智能体）；竖栏按 IA-15 | 已实现（第二十二轮；三页：W4） | 工作台 |
| 视图区 | 主语的投影（LY-7–LY-15，`dock/`）：主语条 + 至多上下两组标签；视图标签（「看」类的输入输出、矩阵，「读」类的图解、描述、核对，LY-26）按类型各一个、跟随主语、常驻，情境标签（时序图）跟随场景、名带进度，资料标签（对话、源代码、设计说明、问题）不跟随、「+」打开（LY-8、LY-9）；标签是文字加下划线，「核对」名带要看的项数（LY-9b，核对行的纯派生在 `panel/checkRows.ts`、`panel/systemCheckRows.ts`，面板与标签名共用）；标签的组与次序由情境的固定排布表定、不可拖，下组空时折成一条（LY-10e、LY-10f，ADR-0067），1px 分隔可拖、整体收起；视图区或画布可占满（LY-27），视图区占满时画布收成窄栏、三态与对照计数挪到视图区页头（LY-28）；图解在沙箱 iframe 里（EX-3，`ExplainerDoc` / `explainerFrame.ts`）；只读工作区状态与主语、只发意图。**第二十八轮（ADR-0095，待实现）**：只有一个预览位（IA-17）；依据面板在预览位（EV-6）；设计情境常驻图解、检视（只读） | 已实现（第二十二轮；「看」类标签与占满：第二十六轮） | 工作台 |
| 对话条 | **第二十七轮（ADR-0092，LY-36）**：对话常驻视图区底部（`dock/DialogueBar.vue`，原「对话」资料标签）：收着时一行「对话 · ⌃ 展开」与输入框，展开占视图区下半、分隔可拖；主语芯片「关于：<主语> ✕」（DL-102）、新对话与旧对话（DL-103）、预填并展开 `dialogue.ask`（DL-104）、回答里的模块引用可悬停可单击（DL-105）。正文（`dock/DialogueDoc.vue`）：锚点条粘顶——下一句话带着哪张草图、哪个选中的框，历史消息标当时的锚点、单击定位；问答卡（段落按 Markdown 渲染；引用 `{模块, 字段}` 由架构台填原文、折叠成一行「模块 · 字段」点开看原文、单击定位，对不上的不显示；推断是段首小标签，DL-56；可画的方案每个一个「画成设计稿」，DL-58）；没收下的块原位说一句、原文可展开（DL-52）；输入框上方写当前模式的「模型 · 强度」（DL-59）；输入框钉底，「只问」徽标（当前版本）与停止按钮；贴图与梳理卡并排、不确定标记；「存为设计说明」；草图画布下自动打开并固定（DL-4、DL-5）；名称行「讨论 ›」走动作槽（`components/panel/nameActions.ts`，DL-17） ；草图里只有一个输入框（「改 / 问」合一，DL-72）、提议卡（`dock/ProposalCard.vue`，带这一轮写进设计记录的 `dock/RecordLines.vue`，DL-67）、交给人的「采纳为目标」（DL-70）、梳理卡旁「按这张图起草」；设计说明的预览标签（`dock/NoteDoc.vue`）；回答里的机制图（`dock/DiagramBlock.vue`，与图解同一沙箱 iframe，单击选中；被拒的只出原因，DL-40–DL-43）。**第二十八轮（待实现）**：只问（IA-23、PO-10）。**第二十八轮（待撤）**：「存为设计说明」「采纳为目标」「按这张图起草」「画成设计稿」等写入入口撤掉，改由智能体（`design note` 的 `saveDoc`、`design goal`、`sketch write`）；对话条只问 | 已实现（第二十一轮波 1：锚点条、问答卡、梳理卡、重讲结果卡、输入框与停止；波 2：改、提议卡、按图起草、存为设计说明；波 4 T4.0：机制图；第二十三轮：坏块原位说明、Markdown 与引用折叠、画成设计稿、模型与强度） | 工作台 |
| 版本切换与设计信息条 | 侧栏顶上的项目菜单（LY-2，原 TB-6：版本、编辑骨架、新建设计、所有项目）；当前版本、各设计的草图与各轮、改动过描述的提交之间切换（E5；草图排在 r1 之前，DV-5）；设计版本的轮次、状态、对比基线、变更计数、标出变更开关、基线漂移；草图版本的「拆成任务」（DV-10；W4 起经 GIX，WB-7）；提交版本的提交说明与对比基线（另一个提交或当前版本，E6）；**信息条三区**（ADR-0025）：身份区（kind 标签 + 名称 + 状态；草图下一条挂载点面包屑；「编辑中 ●」）、动作区（保存、撤销 / 重做、保存并拆成任务、说明、退出）、对比区（一个按钮，弹层放基线切换、计数、标出变更、漂移、全设计清单）；版本下拉只显示名称；已过时时「重新加载并重放」（SK-20、X7i、X20）；对比按钮上新增 / 修改始终显示、其余四类只在非 0 时显示，持久草图只有「相对当前版本」（X17）；「在此设计」的新建设计对话框带挂载点、有草稿设计时可「加到设计 <名>」（SK-14）。子模块：身份区、动作区、对比区、新建设计（`present.version.identity` / `actions` / `compare` / `new-design`）；二期的编辑信息条（`present.version.edit`）已移除；设计草图的信息条动作区（`infobar/ActionZone.vue`）：保存 · 放弃 · 撤销 / 重做 · 校验 · 认可 ▾（`AcceptDialog.vue` 认可前总览，DL-38），已认可时「回到起草 · 拆成任务」（R3，WB-7）；没有「归档」按钮与归档预览，三关不变、由合入事件触发（`arch sketch archive`，WB-8）。**第二十八轮（待实现）**：版本下拉取消、编辑骨架与新建设计入口移除（IA-14、IA-16）；设计页只读、进度步骤条（IA-36、IA-41） | 已实现 | 工作台 · 加载与版本 |
| 三态控件与场景胶囊 | 画布页头的三态控件「线：主张 ｜ 对照 · N 处 ｜ 事实」（`LensSwitch.vue`，V17、V24①；草图与没有代码事实的版本只有主张，草图里只写「线：主张」，LY-28）与场景胶囊（`ScenarioChip.vue`：只在回放中出现，「▶ 场景名 · 第 k 步 ✕」，点名字切到侧栏场景页，✕ 退出场景；场景只在侧栏选，LY-37）；切三态不退出场景（LY-6a 修订）；视图区占满时三态挪到视图区页头（LY-28）；对照态在画布左上角状态胶囊一行出页头计数与逐处导航「‹ 第 k 处 · 成员 m / n ›」（`ContrastBar.vue`，V24②③）。取代「结构 ｜ 交互」视角段（`PerspectiveSwitch`，第二十六轮删除）。**第二十八轮（ADR-0096，待实现）**：三段控件换「代码 ▾」（关 / 对照 / 只看依赖，默认关，CV-1） | 已实现（第二十六轮，ADR-0083、ADR-0087） | 工作台 |
| 场景列表 | 侧栏「场景」页（场景只在侧栏选，LY-37）：按层次 / 发起者筛选场景，选定即进入回放；有证据文件的标「测试 N」（S15），有无证据步骤的标「? N」（S17）；按 `kind` 默认只列主流程（R17） | 已实现（第二十二轮进侧栏） | 工作台 |
| 导航树 | 已由「侧栏」取代（第二十二轮，ADR-0064），见「侧栏」行：模块、文件两页并为模块页的两种树，步骤树进场景页，问题改为资料标签（LY-4a）；模块树、文件树与步骤树照旧与画布、时序图同步展开与高亮，单击 / 双击复用导航与回放的操作（T、G13、G14）。**第二十八轮（待实现）**：GIX 相关显示撤掉（PO-1） | 已取代 | 工作台 |
| 画布（核心） | 唯一的地图（ADR-0080）：节点与边，平移缩放、单击 / 双击 / 悬停、聚焦变淡、设计版本变更标记；**三态同一组节点位置**（V12、V17）——主张只画交互（实线，线色只表交互种类），事实只画依赖（虚线；依赖线在排好的节点上另行走线，L57），对照画差异（对得上安静、无承载空心、缺段带文字断口、违规徽标加线外光晕、已登记弱一档、未解释粗虚线，V20–V22）；选中交互时承载链各段临时画出（中性深灰）、第三个节点临时画在框边或框外，选中依赖时按承载链反查（V23、L22）；分层总览带到带每个方向一束（`canvas/bands.ts`），选中模块的一跳沿自然方向（`canvas/hops.ts`）；框外芯片按层序方位摆（上层在上、同层在右、下层在下、参与者在左，L58）、写「上层 · 入 N · 出 M」与本体（L60）；「+N 条未画」与线的预算提示（L61、L63）、根层带头「层内 N」（L62）；节点上的写字注记只剩身份和状态（L37 修订，表面点阵、端口记号、把手数、入出数撤到二级图与面板，L64）；回放中的舞台与回放叠加（V5、V8、V9；场景后续步淡实线空心步号，V25）；统一悬停（V19：画布、树、时序图、矩阵、输入输出写同一个悬停通道，悬停黄色光晕；二级图悬停 / 单击到画布由 `linkTargets` 换成本层的节点与束）；右上角的图例（图例行即开关、按三态取行，W-2、L45、L47、L48，ADR-0058）与悬停释义（L50）；模块上的「在此设计」入口（SK-14）；影响面高亮（K15）、规则叠加（U15）、没有代码事实时的允许依赖图（U16）；草图里同一张画布加编辑层（见「编辑层」行）。结构边的画法（`DepEdge` / `UmlMarker` / `depStyle`）、指标与影响面角标（`StructMarks`）、事实态图例（`StructureLegend` 等）为子模块。**第二十八轮（待实现）**：线按级常显、视口层、右上提示三类、左下状态行（IA-3–IA-10）；静息差异提示与描述为空引导（CV-9、CV-10） | 已实现（第二十六轮三态与减负） | 工作台 · 架构治理 |
| 草图画布 | 已由「编辑层」取代（第二十六轮，ADR-0089）：独立的草图画布（`SketchCanvas`、`SketchNode`、`StraightEdge`、`sketch/drag.ts`）删除，草图用浏览的画布加编辑层；草图下的设计树、面板、对话照旧 | 已取代 | 工作台 |
| 编辑层 | 草图 = 浏览的画布 + 编辑层（X56，ADR-0089；`components/edit/`）：`EditLayer.vue` 叠在画布之上，只负责拖动换带的手势与反馈——只在声明了分层的非根层开放，色块跟手、原位浅色描边、中性色细实线牵引、目标带高亮并预告向上关系的增减，拖起被拒时说明原因，松手发一条 `restratify`（X57，几何与判定在 `editDrag.ts`）；`EditMark.vue` 画改动晕与徽标（新 / 改 / 移，描边与徽标、不改线色，X59）；`EditTools.vue` 是除位置外的编辑工具（右键菜单：加关系、合并、拆分、降级 / 升级 / 移入、进入下一层、编辑字段、删除；页头「＋ 模块」「＋ 层」「引用外部模块」，Q1）；AI 回合中只读（横幅加「停止」、薄罩、工具置灰，DL-100、DL-101）；草图下的导航树只列本张（设计树）；空草图写「还没有子模块」与两个入口（SK-25）；键盘（Delete、⌘Z / ⇧⌘Z、⌘S）。每个手势只发 DeskState 编辑分组的一个操作，不写位置（X53）；连线选四类与机制、端口与实现者（X23、X24）。**第二十八轮（ADR-0098，待撤）**：界面不编辑，只留改动角标与删除淡影（IA-10）；编辑手势与工具随「GIX 拆分」线删除，不留开关（PO-9） | 已实现（第二十六轮） | 工作台 |
| 定位图导出 | 画布的静态导出（ADR-0094 C2、C5，契约 X2，`scripts/export/`，描述里是 `present.canvas.export`）：`arch slice` 起 vite-node 子进程跑它，把模型层算出的定位图内容（涉及的模块、一跳邻居、变化的线）交布局入口排布、依赖线另行走线，序列化成可内联进 GIX 图解的 `<svg>` 片段（无脚本、无外部资源、锚点 `m:` / `r:` / `d:`）；接入层只经子进程调它（P5） | 已实现（融合 W2 · SL-6–SL-8） | [governance](architecture/governance.md) §5 |
| 时序图（核心） | 回放中在「时序图」视图标签里按本层画泳道（按层次排序、同一父模块分组）、消息、组合框；单击消息指向该步，单击 `alt` 分支条件选该分支（F6e）；选中突出：只有选中的消息用选中样式，选中其他对象时突出相关泳道（R15、R16）；泳道头首尾固定，只在用户移动进度时滚动；无证据的消息标「?」（S17） | 已实现 | 工作台 · 场景 |
| 回放胶囊 | 浮在画布底部居中的胶囊（CD-7、CD-8，ADR-0057）：上一步 / 下一步、进度、路线编号与「选路线」，单击展开路线总览（F6f）与停在分支点时的分支选择（CD-9）；不提供自动播放 | 已实现 | 工作台 |
| 二级图（输入输出、矩阵） | 视图区的「看」类标签（ADR-0080 决策 2，LY-26；正文组件表 `views/registry.ts`）：**输入输出**（`views/IoDoc.vue`、`IoRows.vue`，IO-1–IO-8）——当前主语的端口行：一行一个端口、次序等于端口次序（K25），左调用方、中端口、右进到哪个子模块与调出；一层只画边界，「层内 N 条」定位矩阵；根层不提供；**矩阵**（`views/MatrixDoc.vue`、`MatrixView.vue`、`matrixCell.ts`，MX-1–MX-9）——本层加框外排成行列，跟随画布三态，自己只有「共变」开关与汇总粒度，向上的格标出，窄时细节放矩阵下方。二者不持有状态、不决定位置：单击 = 选中（`e:` / `b:` / `c:` / `p:`）、悬停写统一悬停通道（V19），读视图区的一次性定位（LY-29） | 已实现（第二十六轮线 D、E） | 工作台 |
| 源代码预览 | 只读显示预览文件的源码：语法高亮、行号；过大、二进制、源码清单读取失败时给提示（G17、G1）；可滚到指定行（S18） | 已实现 | 工作台 |
| 属性面板（核心） | 视图区「描述」「核对」两个标签的内容（第二十二轮，LY-13；抽屉删除，名称与 ID 在主语条）：每种对象是面板头一行操作 + 理解卡与清单（描述）、核对卡（核对）（V15、PC，ADR-0053；`PanelCard`、`CheckCard`；**第二十七轮（ADR-0093）**模块、层模块、系统的描述只留四块 `ModuleDescribe`（做什么 / 怎么分 / 守住什么 / 在别处看，PC-14–PC-18，守住什么的数据在 `state/desk/browse/guards.ts`），核对是一张卡 `ScopeCheckCard`（卡头件数 = `desk.todo.of(主语).count`，PC-19、PC-20），证据清单仍在 `ModuleCheck`，分项的纯函数在 `panelCheck.ts`；相关资料卡随 PC-9 作废，只剩参与者面板列由它触发的场景），协作行悬停高亮画布上的线（PC-5）。按选中显示属性：系统、模块（含文件、入口与导出）、关系、聚合边、参与者、文件、场景、步骤（作用、输入、输出在前）、代码依赖叠加线；回放中的运行信息（在描述标签的步骤节，V6）；步骤的「代码证据」与场景的「证据」（S15–S18）；交互关系可在画布上显示（V9）；「架构治理」一节（GV-7；选中带环编号的节点时列出所在的本层环及其构成，GV-9、Y5）；「意图」一节（每张活动草图的偏差计数与「查看偏差」，SK-4）；设计面板的草图核验（偏差、「认可偏差（写理由）」、「归档 / 晋升」，DV-11）；信息顺序先职责与交互、细节折叠（§4.3）；在这里发起人拥有的文件的追加写入（加例外、加入忽略、记录评审意见、认可偏差，B1–B4、X4；确认 / 复核并确认，含「自上次确认以来的改动」与「也确认子模块」，Z3、Z4）；**草图面板**（`present.panel.sketch`，ADR-0025）：草图画布下按选中显示父模块（原则可编辑，名称与职责只读）、模块（含 ID 字段、血缘、对外接口）、关系、引用节点、元信息，顶部两级校验、待重连与「本张」的两个核验数（SK-17、X10、X14、X16、X17）；设计面板列出多张草图与「改骨架」（SK-13）。二期的编辑表单（`present.panel.edit.*`）已移除；端口面板（K11）与「知识」行旁的子类 / 组装事实（K12、K13）；模块「结构」一节（Ca / Ce / I、影响面 / 依赖面清单、交互图互查，K15–K17）、依赖边面板的档、记号、覆盖数与规则判定（K14、K17、U15）——两者为子模块「结构视图面板」，只读 `desk.facts` 的派生；步骤面板「代码证据」的包含链（D-25）；**第八轮**：依赖边面板合为「文件依赖」一节、按元素分组（L21）；模块「表面」一节（W / B、元素清单、越过入口清单与建议，L20）；关系面板「承载」一节（K5d、L22）；步骤面板的包含链改为元素级（S18b、D-25） ；**第十二轮**：模块「拆分信号」一节（K21）、聚合边面板的向上说明（K22）；**第二十六轮**：选中束 `b:` 的「束」面板（`PairPanel`）、对照态「核对」先列本层的处（`ContrastPlaces`，核对行的纯派生 `contrastRows.ts`，V24）、选中依赖的反查——承载链命中与覆盖关系两样都写（`DepReverse`，L22 修订、V23）；节点上撤掉的入出数、只引类型计数等挪到面板（L64） | 已实现（含第八轮、第十二轮、第二十六轮） | 工作台 · 架构治理 |
| 导航 | 面包屑在画布页头（LY-5）；画布左上角是「我在哪」：GIX 角标「n 件在 GIX 处理 ↗」（W4 WB-2、WB-3，`state/sync/gix.ts`）、源码胶囊 G22、版本胶囊（C6）、⌘K 搜索面板（TB-4）、「显示 ▾」菜单（有非默认设置时带点，TB-3）（没有画布记号的显示设置：边界节点、只看现状、热度口径；事实态另有只看交互使用、只看未解释、不稳定度色条（L64）；回放中为交互关系的显示方式，L49，`display/DisplayMenu.vue`）；有记号的开关（关系类型、组装、热度、只引类型）在图例行上、按三态取行（L45、ADR-0087）；代码事实开关随三态撤掉（K9 修订），时间耦合线撤到矩阵「共变」（MX-6）；问题清单加「表面」类别（U18、U19）。**第二十八轮**：其中 GIX 相关部分待撤（PO-1，GIX 拆分线） | 已实现（含第八轮；第二十二轮面包屑进画布页头） | 工作台 |
| 待办页 | **已删除（W4，WB-1）**：全项目要人处理的事在 GIX「等你」；原四个入口改为 `shared/GixWaitingLink.vue`；`tree/todoSource.ts` 留给模块树 ⚠N（描述里归 `present.nav-tree.modules`）。**第二十八轮**：其中 GIX 相关部分待撤（PO-1，GIX 拆分线） | 已删除（W4） | 工作台 |
| 改动页签 | **第二十七轮回到侧栏**（ADR-0092，LY-38）：草图编辑时竖栏末尾的「改动」页（认可后叫「任务单」，`tree/ChangesTab.vue`；第二十四轮至第二十六轮是视图区下组的资料标签，LY-17）：顶部认可前检查单（LY-18、LY-22，`tree/ChecklistCard.vue` · `state/desk/edit/checklist.ts`；八类含基线之后已变 DL-92、记录与草图不一致 DL-93，交接按去向列 DL-91、结项落盘 DL-90；「认可」只看它 DL-94，被拦时展开它 LY-21）；任务模式下待做项就地认可偏差（LY-23，`tree/AcceptDeviation.vue`）；每行 #n · 类别 · 一句话 · 第几轮 · 谁 · 撤回（DL-3），顶部计数、筛选、撤回本轮；单击行画布居中、单击徽标激活这个标签并滚到；认可后标签名变「任务单」、切任务模式——多一列状态（✓ / 待做 / 不核验，由核验推出，DL-36）、复制给 agent 与导出 Markdown（与 `arch tasks` 逐字相同，共用 `model/changes/designTasks.ts`，LY-20）、撤回变灰（DL-34），顶部标任务单有效与否、认可已撤回时标出（DL-38）；换带是模块粒度的一项（X51）、AI 回合中清单只读（DL-100）；画布上的改动晕与徽标在编辑层（`edit/EditMark.vue`，X59）、提议卡在对话标签（`dock/ProposalCard.vue`）。**第二十八轮（待实现）**：检查单只读、底部「认可」；任务单按阶段分组、认可偏差就地；写理由放行（IA-34–IA-35、TS-5、DL-109） | 已实现（第二十一轮波 2；任务模式：波 3；挪到视图区、检查单、导出 Markdown：第二十四轮；认可门槛唯一、两类新把关、就地认可偏差：第二十五轮 B 线） | 工作台 |
| 呈现共用件 | 多个呈现子系统共用、自身不依赖其他呈现子系统的叶子：界面文案（领域枚举的中文显示名；命令行也要用的规则名属于模型层的契约，U10）、代码高亮（签名与源代码预览共用）、「以资料标签预览」的注入键（项目视图提供、面板取用）、侧栏当前页的注入键（`navTab.ts`） | 已实现 | 工作台 |

### 3.2 视图状态层

| 模块 | 职责 | 状态 | 专题 |
|---|---|---|---|
| DeskState（核心） | 协调者（第二十七轮 ADR-0090：不再分层，直接子模块为同步适配器 `state.desk.sync`（路由、模型源、布局、源码、草图写回、GIX——W4 `state/sync/gix.ts` 经开发服务器 `/api/gix/*` 读 GIX 的连接与去向、发 R1 / R3 / R4，WB-2–WB-7）与三个会话组，次序规则「会话组不依赖同步适配器」；跨组动作 `draftStrata`（据此起草分层，ST-13）与待办 `todo`（ADR-0093）在协调者上；会话组为浏览 `desk/browse/`（持有视图状态，写入口 `dispatch` → 派生）、编辑 `desk/edit/`（持有编辑会话，写入口编辑操作 → 派生 / 写回，X45）、对话三个会话组；第二十二轮：没有选中自动打开资料的协调，LY-16；`desk.workspace` 按情境推出排布，人改过的经同步适配器记在本机，LY-11；主语 `subject`，LY-7）：持有视图状态、唯一写入口 `dispatch`、派生要画的数据；同步适配器（路由、模型源、布局、源码）；设计版本的对比基线与差异（草图作为版本的一种，DV-10；设计的草图另有基线 `base.commit` 那一版，持久草图的偏差相对当前版本、交给 AI 时的改动摘要相对去掉它贡献后的当前版本，X17）；文件归属与源码警告；代码事实同步与治理报告、选中节点所在的本层环（K8、U8、U9、Y5）；确认状态的派生与确认的写入意图（Z3、Z4）；演化事实同步与本层投影、选中的耦合线（J1、J5、J7）；活动草图的核验结果（X4）；步骤的代码证据与场景汇总（S16、S17）。对外核心平铺，领域派生分 `run` / `files` / `versions` / `facts` / `review` / `evolution` / `intent` / `evidence` 八组（ADR-0013）；**编辑分组 `edit`**（ADR-0024、ADR-0025）：编辑会话按**设计**一份（各张草图与各自读取时的指纹、当前张、一条设计级撤销栈、已过时）是一个值，由纯函数改变；命令含合并、拆分、降级、升级、移入、换带（`restratify`，X51）、下钻、引用外部模块（位置类操作第二十六轮删除，X53）；派生画布索引（X60）与编辑层记号（X59）、两级校验、两个对比计数（本张 / 全设计）、超七、待重连、脏；按设计保存与「保存并交给 AI」（X7、X7g、X7i、X13、X14、X17、X20）。编辑态下核心的 `index` 为画布索引（当前版本作底 + 草图覆盖，只给画布、面板、对话锚点），设计索引（`desk.edit.index`）给校验、对比、改动清单、任务单、认可、归档（X60）；草图与浏览共用投影与布局（X56）；组装开关与端口选中（O12、L13）；三态 `lens`（URL `v=c` / `v=f`，V17）与对照、事实的派生（`desk.facts`：一层的对照结果 `contrast`（四处同源，K26）、输入输出与矩阵的投影、二级图联动目标、逐处导航 `browse/places.ts`（V24）、本层结构视图、指标、影响面，面板用的结构边文件依赖、逆稳定、交互图互查，K14–K17、U15–U17）（V17）。**第二十八轮**：其中 GIX 相关部分待撤（PO-1，GIX 拆分线） | 已实现 | 视图状态 · 架构治理 |
| 视图状态转移（核心） | 会话规则的纯函数（第二十六轮：三态与场景独立，`transition/lens.ts`，V17；主语派生 `subjectOf`，LY-7；工作区规则为两组 × 两类标签，LY-8–LY-12）：三态与选中（V）与选中突出（R15、R16）、导航（N）、回放（R、F6c、F6e、V7）、URL 编解码（含文件选中，G16）；**编辑规则**：选草图即进入草图画布、退出回到进入前的版本、互斥与离开确认、下钻与面包屑、改名与删除后的跟随（X7a、X7h）；端口选中的 URL `sel=p:`（L13）；三态的切换、可用性与不变式，切换时的选中映射（视图边 ↔ 依赖边、端口 → 定义模块）、URL `v=c` / `v=f`（V12、V17；子模块 `transition/lens.ts`）；选中键补齐（束 `b:`、伪端口 `p:…#body`）、统一悬停 `targetsOf` 与二级图联动目标 `linkTargets`（V18、V19；`transition/targets.ts`）；**工作区规则**：视图区排布是另一个值，见「工作区状态」行 | 已实现（第二十二轮；三态与选中键：第二十六轮） | 视图状态 |
| 工作区状态 | `transition/workspace.ts`：视图区排布（两组的标签序列、激活、分隔比例）、视图区与侧栏的开合与宽度是一个值，纯转移（打开 / 激活 / 关闭 / 换情境 / 规整）；排布由情境的固定排布表推出（LY-11、LY-10e），换情境时按情境恢复激活（LY-11e）；分隔比例、宽度与开合经同步适配器 `sync/workspaceMemory.ts` 记在本机；第二十六轮：「看 │ 读」分隔与新排布表（LY-26）、占满 `fill`（LY-27）、一次性定位 `locate`（LY-29）；第二十七轮：对话条的展开与高度 `dialogue`（LY-36）、闪带信号 `flash`（I8 `flashBand`）、资料只剩源代码与设计说明，本机记忆 `v: 2` 迁移（LY-39、LY-40） | 已实现（第二十二轮；对话条与闪带：第二十七轮） | 视图状态与协调 |
| 对话会话 | 对话会话是一个值（`state/desk/dialogue/`；DeskState 会话层的成员，与浏览、编辑并列，设计 sketch-editor2）：转录（每条消息带当时的锚点）、锚点、运行状态（空闲 / 运行 / 排队）、排队的输入；只经纯转移函数改变（发送、排队、停止、换锚点、换视角各一条规则）；换选中锚点变、转录不变；当前版本上的会话不保存，设计里的随设计保存（含提议卡结果的补记）、打开设计时读回（DL-5、DL-12、DL-51）。下一层（设计 dialogue-layers，第二十一轮波 4 自项目走通）：会话的值与转移 `state.ts` · 锚点 `anchor.ts` · 对外端口 `ports.ts` · 卡片派生 `views.ts`，协调者 `index.ts`；agent 通道的同步适配器 `state/sync/agent.ts`。**第二十八轮（待实现）**：只有问与重讲（PO-10） | 已实现（第二十一轮波 1；波 4 拆层与读回；收尾 S3 提议卡结果落盘） | 视图状态 |
| 待办（desk.todo） | 待办的唯一数据源（第二十七轮 ADR-0093，`state/desk/browse/todo.ts`，I7）：返工清单的 error / warning 全是待办——需复核进待确认、其余进待修，info 与合成的提示（热度排名、逆稳定、超长文件、「N 条不变式没有检查」）进提示、不计入件数；给出全项目、某模块子树与模块树计数三种读法，每条带跳转目标；模块树 ⚠N、核对卡头读同一份（TD-1–TD-12）；每条的去向（R1 / R4）与「拆成任务」的 R3 主体在同组的 `todoRoutes.ts`（WB-4–WB-7）。描述「怎么分」「守住什么」的数据在同组的 `guards.ts`（PC-15、PC-16）。**第二十八轮（ADR-0097，待实现）**：分组键（模块对 / 根因，TD-19）；处、条、件定义（TD-13） | 已实现（第二十七轮） | 视图状态 |
| 轮快照 | 编辑会话的轮快照与 AI 回合（`state/transition/rounds.ts`、`edit/commands/changes.ts`）：AI 每轮开始记一份草图集合；AI 一轮提议一次性应用为设计级撤销的一步（DL-1），撤回最近一轮 = 一步撤销、撤回更早一轮 = 恢复到该轮开始前的快照（后续轮次也碰过的框列出并确认）；撤回一项 = 恢复到基线；改动项的编号表随保存写回（DL-22–DL-26）；AI 回合中编辑分组只读（DL-28）。**第二十八轮（ADR-0098，待撤）**：编辑会话与 AI 回合撤掉 | 已实现（第二十一轮波 2） | 视图状态 |
| Layout（核心） | 画布排布（一个布局引擎，ADR-0081：浏览、草图、三态共用，elk 与 Worker 第二十六轮退出；结果按视图内容、行与列数缓存）：行 `rowsFor`（声明了分层的一层一行、并列的层同一行，L65；没分层的按位置函数 `levelPositions` 排、不画带、不写深度，L66；「未归层」排最下，L55，`rows.ts`）；普通层次的行引擎（带内次序 = 声明顺序、宽度只换行、块宽随名字，L56，`rowLayout.ts`）与分层总览（`layered.ts`，O1–O7）；父模块框与共用件架（`frame.ts`）；框外芯片按层序方位摆（L58，`routes.ts`）；依赖线不进布局，在排好的节点上另行走线（`routeOverlay`，L57，`overlay.ts`）；层带与环组框的几何（`tiers.ts`，L28、L29）；线的预算（`budget.ts`，L63）；时序图排布（泳道层次顺序与分组，P9、P13；消息的证据等级，S17）；舞台叠加（走过的边、当前消息、经由上层与未建模的临时线、分支预览的坐标）与舞台显示（V5、V8、V9）；画布场景 `canvasScene`（节点与边的数据、显隐、变淡、回放态与选中突出，ADR-0013；`canvas/`：对照态的线集合与画法 `contrast.ts`（V20–V22）、带到带的一束 `bands.ts`、选中按层收束与束的走线 `bundles.ts`（L68–L72，ADR-0091）、选中一跳 `hops.ts`、悬停 `hover.ts`（L25、V19）、事实态的结构边与反查 `structure.ts`（L15、L22）、编辑层的记号 `editMarks.ts`（X59，浏览时为空）、节点注记 `marks.ts`（L37）；热度角标，J5）；草图与浏览同一份布局（草图的行借打开时当前版本的依赖深度，X56）——草图专用的布局（`layout/sketch*.ts`）、表面展开进布局（L20a②）、结构边与交互边的并集布局（L15）第二十六轮删除 | 已实现（第二十六轮，ADR-0081） | 结构投影 · 场景 · 工作台 |

### 3.3 模型层

| 模块 | 职责 | 状态 | 专题 |
|---|---|---|---|
| 类型与 Schema（核心） | 模型层的契约：描述文件的格式（JSON Schema，含顶层键 `sketch`）与各阶段的数据类型声明（加载、索引、投影、版本对比在 `types.ts`，场景投影、源码归属、架构治理、意图、返工清单、确认、演化事实分别在 `scenario/`、`source/`、`governance/`、`intent/`、`rework/`、`review/`、`evolution/` 下的 `types.ts`）、领域枚举、只查表的名称查询与小谓词（`names.ts`：`moduleName`、`isLong`、`RULE_LABELS`；`design.ts`：`isArchived`；`intent/types.ts`：`isSketchFile`、`isOwnedFile`；`contract.ts`：描述契约的取值与回退 `summaryOf`、`purposeOf`、`invariantsOf`，M30，ADR-0053）；不含投影与计算，呈现层对模型层只依赖它（U10）；四类交互、`via` 四形态、`implementedBy`、场景 `kind`、`role: port / adapter`（ADR-0029、ADR-0030） | 已实现 | 加载与版本 |
| 加载流水线（核心） | Loader → Validator → Indexer（入口 `loadModel` 在模型层自己的入口 `src/model/index.ts`）；分层声明的读入、旧写法 `kind: layer` 的迁移与校验、索引 `strata` / `stratumOf`（M26、ST-6，ADR-0052）；场景的步骤与绑定取「场景语义」（ADR-0051）；规则 M、S5–S13；草图文件先入、对草图实体的补充与重定义（X1）；`role` 的旧写法迁移与 `intent/roles.yaml` 作为来源（M16）；`calls` / `implements` / 平铺 `via` 的迁移期映射、`via` 目标与修饰的校验、`implementedBy` 与 `kind`（M11、M13、M16–M20） | 已实现 | 加载与版本 |
| Projector（核心） | 层次投影与分层总览（L、O），端点映射 `mapEndpoint`，最近可见层次，层次顺序 `hierarchyKey`（P9、L4），最近公共祖先 `lowestCommonAncestor`（N3、S9）；任意层次的分级（`role`）：普通模块折叠「+N」、共用件架、「共用 ×N」角标与本层框计数（O8–O11，ADR-0027）；端口实体与边界角色的投影、组装叠加的投影（L13、L14、O12）；`mapEndpoint` 与分级、折叠对依赖边的复用，共用件在事实态的计数口径（L15、O13；「共用 ×N」角标第二十六轮撤到「+N 条未画」或矩阵，L64）；框外芯片的层序方位 `side`、入出与本体计数（L60）、「+N 条未画」的投影 `undrawn`（L61） | 已实现 | 结构投影 |
| 场景语义（步骤与回放计划） | 把场景文本变成可信、可回放的语义模型：步骤树、消息与关系绑定（S12、S13、S19）、回放计划（帧树，F1–F7）；加载流水线的 Validator / Indexer 只依赖这一半，不依赖场景投影（ADR-0051） | 已实现 | 场景 |
| 场景投影（核心） | 投影半区（L3，ADR-0051）：读「场景语义」的回放计划与绑定，算回放路径（含路线与直选分支，F6e、F6f）、帧的层次投影、参与查询、步骤大纲、时序模型（泳道层次顺序与所属，P9、P13）（S、F、P、R7、R13、T5、T6）；四类绑定与通知一律异步（S12、S13、S19）、查询副作用（U13） | 已实现 | 场景 |
| 版本对比 | 设计版本相对对比基线的差异与涉及变更数（E1、E2）；草图的变更按血缘分类（合并 / 拆分 / 改 ID / 移动，带 `from`），计数六类（X11、X17，ADR-0025） | 已实现 | 加载与版本 |
| 源码归属 | 文件按 `codeRefs` 归属模块、未归属与冲突、忽略清单、入口文件、导出与 `provides` 的对应、文件在当前层次的投影、目录树（G3–G14、G18）；路径补全、包入口与说明符解析（K2，入口、导出解析与依赖提取共用） | 已实现 | 源码 |
| 架构治理 | 文件依赖提升为模块依赖、关系证实与未解释的交互（K4–K7；ADR-0026 口径）；**第二十七轮（ADR-0090）**：次序判定 U20 与次序规则 / 不变式的状态（`governance/orders.ts`：`orderStatus`、`invariantStatus`、`uncheckedInvariants`，ST-14）、位置函数 `levelPositions` 与 `claimDeps`（`governance/position.ts`，I4）、据此起草 `needsDraft` / `draftStrata` / `draftPrompt`（`governance/draftStrata.ts`，ST-13）；疑似共用件与共用件反向依赖（U11、U12，ADR-0027）；端口面板（K11）；规则校验、违规与例外（U2–U6）；环与环度（Y）；基线门禁（U8）；本层投影与本层环的构成（K9、Y4、Y5）；agent 查询：定位、写前判定、拦截报告（Q1、Q2、Q4）；步骤的候选调用点与证据等级（S16）；端口实现者证据与端口面板（K5c、K11）、经端口的证实（K5b）、K7 的三种新覆盖、子类与组装事实（K12、K13）、端口孤立（U14）；**结构视图**（子模块，`governance/structure.ts`，ADR-0031）：结构视图的依赖边、影响面、指标——`levelDeps`（依赖边投影、种类与档、覆盖数、规则判定，K14、K17、U15）与分层总览核心模块的跨层依赖 `chipDeps`（O13）、`impactOf` / `levelImpact`（影响面闭包与本层投影，K15）、`structureMetrics` / `moduleMetrics`（Ca / Ce / I，K16）、稳定依赖方向（U17）、交互图互查（K17）、没有代码事实时的允许依赖图（U16）、三态切换的边映射（V12）；数据类型归「类型与 Schema」；**第八轮**：结构视图改为元素级边与束（`formOf`、`ElementEdge`、`Bundle`，`StructureEdge` 成为束，K14、L21）；**模块表面**（子模块，`governance/surface.ts`，ADR-0032）：表面元素与匹配、依赖接到元素、越过入口（`surfaceOf`、`surfaceEdges`、`bypassesOf`，K18）、表面指标 W / B / 元素扇入（`surfaceMetrics`，并入 `structureMetrics`，K19）、越过入口与热表面未声明（U18、U19）；**承载判定**：交互的承载模板与齐全 / 缺段 / 无承载三档、K5 回退（K20、K5d），通道契约（M21）；写了 via 的承载缺口为 info `carrier.gap`；**按依赖分层与拆分信号**（子模块，`governance/tiers.ts`，ADR-0038）：本层值依赖定层、环合组、孤立另列（`levelTiers`，L28）、向上的边是否控制反转（K22）、拆分信号（`splitSignals`，K21）与它们的 info 提醒（`tierIssues`）；**端口次序**（子模块 `src/model/ports/order.ts`，`portOrder`：组序 = 子层带序再按声明顺序、本体最后，只由描述决定，K25；输入输出与承载链读它）；**一层的对照结果**（`governance/contrast.ts`，`levelContrast`：交互判定与不判定的原因、依赖的未解释 / 违规 / 承载链命中、处与条数，K26–K29；画布、页头、矩阵、核对四处同源）；归属冲突造成的无承载判为不判定（K27） | 已实现（含第八轮、第十二轮、第二十六轮） | 架构治理 |
| 演化事实 | git 历史提升为模块的修改热度、缺陷热度与时间耦合（J1–J4）；本层投影、热度前 N、无依赖的耦合对（J5、J6、J8）；热度排名 `heatRank`（TD-6，`evolution/rank.ts`）；与架构治理同属第三类事实的对照（ADR-0023） | 已实现 | 演化事实 |
| 意图 | 草图核验 `sketchCheck`（X2、X4）：草图与持久草图的矛盾检查、按口径比对版本、应用认可偏差；归档判定 `archiveVerdict`（一致与否、归档还是晋升，X3）与草图覆盖的模块 `sketchModules`（供确认层写确认记录）；指纹比对 `compareOwned`（X6）。输入是草图定义与模型索引，不碰文件系统。三个子模块（ADR-0024）：**核验与生命周期**（一期已有：`sketchCheck`、矛盾检查 `sketchContradictions`、`archiveVerdict`、`compareOwned`）、**草图编辑**（`applyEdit`：寻址与 ID 生成、层、模块、移动与改 ID、关系与接口、底稿，X7b–X7e；ADR-0025 起输入输出为设计的草图集合，新增**合并 / 拆分 / 降级 / 升级 / 移入**、跨草图的**前缀级联**与血缘，底稿改为按挂载点从基线复制、下一层草图按「基线子树 + 血缘」推出，X7j、X7k、X11、X12、X18）、**草图校验**（`validateSketch`，复用矛盾检查，X7f；ADR-0025 起分两级：格式错误与语义提示，挂载点约束、本层成环、待重连，X9、X14、X16）；核验按挂载点取范围、矛盾只比同挂载点，两个对比（相对基线 / 相对当前版本）共用核验函数（X4、X17）；设计级编辑 `applyDesignEdit`、两级校验、按血缘的两个对比（ADR-0025）；草图连线类型与端口实现者的核验（X23、X24）；位置类编辑第二十六轮删除（草图不存坐标，X53）；换带按基线次序插回（`setStratum`，X58）；**画布索引**（`intent/canvasIndex.ts`，`canvasIndex`：当前版本作底 + 草图覆盖，只给画布投影，X60）。**第二十八轮（待实现）**：决定记录的格式与读法 `src/model/intent/decisions.ts`（DR-2、DR-3） | 已实现 | 架构治理 |
| 返工清单 | 把描述问题、源码归属、代码事实、违规、未建模的步骤、无证据的步骤（S17）、需复核的模块、草图偏差与指纹不符汇总为按根因聚合的返工项，每条带文件行号、规则编号与建议动作；描述契约的覆盖计数（`contractCoverage`，M31）；渲染给 agent 的 Markdown（Q7–Q9、Z3）；项目健康度计数（Q10、Z5；入度最高的共用件，Q15）。只读其他模型子模块的结果，不新增事实；未分类、查询副作用、端口孤立三类（Q7、Q8）；模块拆分与分层一类（K21、K22）。**第二十八轮（待实现）**：依据 `evidenceOf(core, anchor)`（`src/model/rework/evidence.ts`，EV-1–EV-4），界面「依据 ›」与 `arch evidence` 同源；已认可设计的预期偏差改为分流（TD-18） | 已实现 | 架构治理 |
| 改动项与恢复操作 | 对话起草的模型层（`src/model/changes/`）：相对设计基线的变更按血缘聚合为改动项（X11、X17）、稳定编号表 `designs/<设计>/changes.json` 的编号分配（撤回留空不复用，DL-3）；编辑操作的外部表示（AI 产出的 JSON 操作序列 → 设计级操作，一轮一步）与按轮快照（DL-1）；恢复到基线的逆向操作序列与级联（DL-2）；影响面按血缘回溯基线模块的估算口径（复用治理 `impactOf`，DL-7）；换带是模块粒度的改动项（键 `stratum:<模块>`，X51）与因换带变了归类的关系（X52）；本回合与全部同源、发出一句时作为附件（DL-98、DL-99）；AI 新框不再安放位置（DL-6 第二十六轮作废）；任务单（`tasks.ts`：核验偏差按实体归到改动项号、状态由核验推出、对不上号单列与 Markdown 出口，DL-36、DL-37）。**第二十八轮（待实现）**：认可前检查单下沉到这里 `src/model/changes/checklist.ts`（AP-7，含结构漏边 DL-109）；任务单建议阶段（TS-1–TS-3） | 已实现（第二十一轮波 2；任务单：波 3） | 架构治理 |
| 对话的模型 | 对话的模型层（`src/model/dialogue/`，自描述 `model.review.dialogue`：挂在人确认层下，因为重讲判别与引用都要用题解的查找与检查）：薄协议（DL-11）与逐行读法（`reader.ts`：坏块只丢自己、机制图后跟原样 SVG 段，DL-52、DL-53）、上下文包（DL-14；回答的写法 DL-55、可画的方案 DL-57）、引用解析（DL-13）、梳理卡（DL-15）、重讲的三问判别与讲法要求合并（DL-8）、画成设计稿的输入（`draw.ts`，DL-58）、模型与推理强度的配置（`profile.ts`，DL-59） | 已实现（第二十一轮波 1；第二十三轮 A 线） | 人确认层 |
| 确认 | 人确认层的架构查询：模块（与系统本身，Z7）的确认摘要与指纹 `reviewHash`（Z2，含原则 `abstraction`，ADR-0042）、确认状态与差异（Z3）、确认范围（Z4，任意层次的核心）、健康度计数（Z5）；纯函数，页面、命令行与草图归档共用 | 已实现 | 架构治理 |
| 图解 | 图解的架构查询（ADR-0055）：查找（`explainer` 字段或约定路径，M32、EX-1）、↑ ↓ 导航（EX-4）、按项记的依据指纹与过期改动（EX-6、EX-7，复用确认的指纹算法）、引用原文（EX-2）、检查（EX-8）；只做有限的 HTML 文本解析、不依赖 DOM；纯函数在 `src/model/explainer/`，页面（`desk.explainers`）与命令行 `arch explainer`（EX-9）共用；设计里的图解（ADR-0069，`explainer/design.ts`）：存放与目标、设计优先回落当前版本、按设计的索引解析引用、`d1` 依据与可能过期、归档复制计划、有图解的模块集合（EX-11–EX-19），页面 `desk.designExplainers`（`state/desk/browse/explainers.ts`；草图里的图解标签 `dock/DesignExplainerDoc.vue`、一轮说完写图解块），接入层 `vite/designNotes.ts`（与设计说明同处：写盘、上下文包图解段的材料）与 `archiveDesign`（复制） | 已实现（设计里的图解：第二十四轮 B 线） | 工作台 |

**模型层不分层、守三条次序规则**（ADR-0090，取代 ADR-0052 的四个次层）：层是模块，模型层的 12 个模块都是它的直接子模块，没有成员多于一个的层；原来的方向约束写成 `intent/strata.yaml` 的 `orders`（判定 U20，规则所在 `order:model/<ID>`）：

| 次序规则 | 写法 | 守住什么 |
|---|---|---|
| `desc-not-explain` 描述不依赖解释 | 加载流水线、场景语义、意图、版本对比、确认 不得依赖 Projector、场景投影、源码归属、架构治理、演化事实 | 描述产出可信模型、解释消费它，数据流不倒流 |
| `siblings-not-deliver` 兄弟不依赖交付 | 其余模块不得依赖返工清单 | 交付只组合别人的结果、不被别人用 |
| `base-types` 契约不依赖任何兄弟 | 类型与 Schema 是底座（ST-12），在未分层的投影里上共用件架 | 共同词汇只能有一份 |

- **方向规则**：跨层只能沿 `mayDependOn`（U2，任意层级生效），并列的层彼此不许依赖（ST-9）；次序规则按最近公共祖先下两端所在的子模块判（U20）；没有规则约束的兄弟可以互相调用；向上只有两种合法——控制反转（回调 / 通知 / `via`），或登记为例外。
- **入口**：`src/model/index.ts` 归模型层自身（`entry` + `codeRefs`）：`loadModel` 串起 Loader → Validator → Indexer 并汇总问题，其余能力再导出；它是导出面，不含知识，不属于任何子模块（ADR-0052 撤掉了门面模块）。外部经它访问模型层（`rules.yaml` 的访问面），关系接到 `model` 本身。
- **代码落点**：`src/model/scenario/semantics/` 是描述一侧的语义半区（`steps.ts`、`bind.ts`、`plan.ts`、入口 `index.ts`），`src/model/scenario/` 的其余文件是解释一侧的投影半区；访问面在 `rules.yaml` 的 `model.scenario.exposes` 声明只经语义入口。
- **其他父模块**（ADR-0090，`intent/strata.yaml`）：只剩两处分层——接入层（三个入口 ModelSource 插件 ∥ 命令行校验 ∥ agent 接口 / 存取件 `access.store`）、视图状态层（DeskState / 状态规则 ∥ Layout）；其余原来的分层改写成次序规则：呈现层（页面不依赖外壳、区块不依赖页面与外壳、共用件是底座）、属性面板（节 → 对象面板 → 分派单向、内容块是底座）、接入层（agent 不依赖 model-source）、DeskState（会话组不依赖同步适配器 `state.desk.sync`）、浏览（派生不依赖写入口）、编辑（派生、写回不依赖写入口）、架构治理（组合 → 读法 → 判定 → 事实、事实是底座）、草图编辑（单张草图的操作族不依赖设计级、寻址是底座）。没分层的层次按位置函数（`levelPositions`：有代码按代码依赖，没有按交互推出）从上往下排，不画带；依赖深度是证据，「据此起草」（ST-13）可把它变成分层草案。

### 3.4 接入层

接入层分两行（ADR-0090）：三个入口——ModelSource 插件、命令行校验、agent 接口——并列在上（次序规则：agent 不依赖 ModelSource）；描述读取、git 读取、描述写入、源码读取、依赖提取、源码历史读取、治理存储收进存取件 `access.store`（描述里的 ID 为 `access.store.*`，没有自己的文件），在下、供三个入口共用。

| 模块 | 职责 | 状态 | 专题 |
|---|---|---|---|
| ModelSource 插件（核心） | 开发服务器端点（描述与源码）与按项目的变更推送；GIX 转发 `vite/gixPlugin.ts`（`/api/gix/*`，带上 `GIX_URL` 与项目 key 转给 GIX，GX-1、GX-4、WB-3、WB-9；在 vite.config 里另挂）；本工具只有开发服务器这一种运行形态，没有构建态输出（ADR-0007 修订）。**第二十八轮（ADR-0098，待实现）**：写端点收窄到认可类与重讲（PO-3，agent-interface §10）；GIX 转发与 `?ref=` 待撤（PO-1） | 已实现 | 加载与版本 · 源码 |
| 描述读取（核心） | 发现项目与设计版本，读取描述文件（YAML / JSON，含 `intent/`），发现设计的草图并作为版本提供（`system.yaml` + 持久草图 + 各张草图 + 引用的外部模块，附当前版本、设计基线与「交给 AI」的指令，DV-10），为设计各轮附上草图、为当前版本附上已定稿设计的草图（X4），生成项目摘要（含各设计的偏差计数）；开发服务器为摘要附上健康度（`readHealth`：源码清单、代码事实与基线，Q10）；设计的轮次从目录发现、每轮说明读该轮的 `revision.yaml`、`design.yaml` 只取人拥有的内容（E8）；草图版本的载荷附草图文件指纹；持久草图版本（ADR-0024）；设计的草图为 `sketches/*.yaml`（每个挂载点一张；旧草图的 `layout` 节只读忽略，X53；一期 `sketch.yaml` 已迁移、不再读取），载荷附设计基线（`base.commit`）的描述供底稿与相对基线；「交给 AI」的指令为各张草图全文 + 相对基线的变更摘要（按血缘）（X9、X18、X20） | 已实现 | 加载与版本 |
| git 读取 | 列出改动过项目描述的提交、读描述在某个提交时的快照并附对比基线（`git log` / `ls-tree` / `show`，参数不经 shell，E5、E6） | 已实现 | 加载与版本 |
| 描述写入 | 只追加人拥有的内容：评审意见与认可偏差（`design.yaml`）、例外（`rules.yaml`）、忽略项（`source-ignore.yaml`）、模块角色（`intent/roles.yaml`，U11 一键认可）、确认记录（`reviewed.yaml`，同一模块更新那一条，支持批量，Z1、Z6），用 YAML 文档模型保留注释；归档 / 晋升（改设计状态、晋升时整份替换持久草图、归档时经确认层的 `appendReviewed` 写确认记录，X3）；设计状态的认可 / 回到起草 / 放弃（`vite/designStatus.ts`：`design.yaml` 的 `status` 与认可记录 `approval`，迁移表在意图层，DL-32、DL-33）与已锁定设计的草图写回、对话「改」的拒绝（DL-34）；写后更新指纹（X6）；端点由 ModelSource 插件挂载，只收同源 JSON POST（B1–B6）。两个子模块（ADR-0024）：**追加写入**（一期已有的追加、归档 / 晋升，YAML 文档的打开与保存；记录评审意见时按需新建轮次条目，E8）与**草图写回**（整份写回：指纹比对 → 服务端校验 → 文档合并 → 更新指纹；新建设计，B6、X7i；按设计一次写若干张 `sketches/<mount>.yaml`，含新文件、级联改名与删除（只限本设计的 `sketches/`，B7），不写 `layout`（X53）；新建设计按挂载点从仓库 HEAD 复制底稿，X18）。**第二十八轮（待实现）**：写入函数收成一层 `vite/write/`（页面认可端点、CLI、MCP 共用，AP-5），统一返回写入结果（WR-1）、原子落盘（WR-5）、每次写入追加决定记录 `governance/decisions.jsonl`（DR-1） | 已实现 | 加载与版本 |
| 源码读取 | 解析源码根目录、列出文件清单与包入口、读取单个文件、用 TypeScript 解析导出，端点由 ModelSource 插件挂载（G1、G2、G11、G17） | 已实现 | 源码 |
| 命令行校验 | `npm run lint:model`，含设计版本的每一轮；当前版本附带归属警告（G9）、治理门禁（U8）、指纹比对（X6）与活动草图的核验（X4），读不到源码为错误（G1）；未分类计数（M17） | 已实现 | 加载与版本 · 架构治理 |
| 依赖提取 | 用 TypeScript 语法解析提取文件依赖、读 tsconfig paths 并经源码归属的说明符解析（K2）、穿透再导出（含先导入再本地导出与裸说明符，K3）；每条记引用了实现（`uses`）与交互使用（`invokes`，纯值读取不算，K7 的口径）；按修改时间缓存；端点由 ModelSource 插件挂载（K1–K3）；heritage 种类与组装使用（K1、K12、K13） | 已实现 | 架构治理 |
| 源码历史读取 | 读源码仓库的 `git log --numstat`（参数经 execFile），按 HEAD 与窗口缓存，只保留源码清单内的文件；端点 `source/<项目>/history.json` 由 ModelSource 插件挂载（J1） | 已实现 | 演化事实 |
| 治理存储 | 读写项目下 `governance/`：基线（只由命令行生成）、拦截记录（追加）、人拥有文件的指纹 `owned.json`（命令行登记、写入端点更新，X6）；读源码根目录的 git 提交（U7、Q4） | 已实现 | 架构治理 |
| agent 接口 | 查询核心（加载描述、源码、事实，调用模型层；每次查询前比对输入，变了就重建）与两种外壳：命令行 `npm run arch`、MCP 服务器 `npm run arch:mcp`（Q1–Q9，含返工清单 `issues`）；草图核验 `sketch-check` 与归档 `sketch archive`（X3、X4、X8）；任务单 `tasks`（命令行与 MCP 同一个出口函数，DL-37）；命令行另有 `own`（X6）；`sketch-check` 不带 `--project` 时由设计 ID 推出项目（Q11）；`sketch-check` 按挂载点与血缘、多草图逐张报告并附两个对比（相对基线 / 相对当前版本），`sketch list <设计>` 列出各张草图（X17、X20）；分类建议 `classify`：未分类关系的查询 / 委托建议、置信度与依据，`--write` 只改类型与说明（ADR-0029 §5，M17）；结构查询 `impact` / `metrics`（Q14）；第八轮：表面查询 `surface`（Q16），`metrics` 加 W / B（Q14a）。**第二十八轮（待实现）**：智能体写入命令 C1、状态与链接 C2、依据 C4、任务单分阶段 C9（`scripts/agent/write*.ts`、`design.ts`、`evidence.ts`），既有命令补进 MCP（C3），`install-hooks`（C6）；规格 [architecture/agent-interface.md](./architecture/agent-interface.md) | 已实现（含第八轮） | 架构治理 |
| agent 子进程 | AI 子进程管理（`vite/agentProcess.ts`，一轮的接入 `vite/agentTurn.ts`，重讲落盘 `vite/writeExplainer.ts`）：起停 claude 命令行（命令可配、流式 JSON 输出模式、只读工具集、工作目录限定在被描述项目与架构台自己的目录、不传密钥，ADR-0020 定位不变）；超时可配、到时视同停止；中途「停止」= 终止子进程、这一轮什么都不落；崩溃出一条错误事件、会话与草图不受影响；不符合薄协议的产出只丢自己（逐行读法记成 invalid 块，DL-52）；模型与推理强度按模式由环境变量配，起 claude 时加 `--model` / `--effort`，实际用的随「说完」报出（DL-59）；输出按一层薄协议（`{type:'text'}` 文本 / `{type:'block'}` 结构化块 / `{type:'done'}` 结束）经现有推送通道流转到页面；端点 `POST /agent/<项目>/turn`、`/stop`（波 1）、`/outcome`（补记提议卡结果进设计的转录，DL-51，收尾 S3）、`GET /agent/config`（各模式的模型与推理强度，DL-59）；自动化测试一律用假 agent（`scripts/agent/fake-agent.mjs`，剧本在 `scripts/agent/scripts/`：正常 / 超时 / 崩溃 / 非法产出，另有梳理卡与重讲；按输入里的「#名字」挑），真实 claude 只由人手动走查，回答写法的回放用 `scripts/agent/replay.ts`（DL-55）。**第二十八轮（ADR-0098 PO-10，待实现）**：只剩「问」与单个模块的「重讲」两种模式，`edit` 模式与改动块应用撤掉 | 已实现（第二十一轮波 1；DL-11、DL-18；第二十三轮 DL-52、DL-59） | 工作台 |

### 3.5 模块边界的判据

- **模型层不 import Vue、DOM、布局代码、文件系统**。
- **呈现层不直接调用模型层的计算**，只读视图状态的派生数据并调用 DeskState 的操作；对模型层只依赖契约子模块「类型与 Schema」（类型、枚举、名称查询与小谓词），由 `rules.yaml` 的依赖白名单校验（U10）。界面文案（枚举的中文显示名）在呈现层的「呈现共用件」。
- **跨呈现子系统共用的件放「呈现共用件」**，它只当叶子、不依赖其他呈现子系统；注入键放共用件而不放提供方，否则取用方依赖提供方、提供方又渲染取用方，成环（Y4）。
- **模型层回答「被描述的系统是什么」，视图状态层回答「用户此刻在看什么」**（原则 6）。例：「重新加载后某个旧层次最近仍存在的祖先」是模型层查询；「重新加载后保不保留选中」是会话规则。
- **Projector 不知道坐标，Layout 不知道层次规则**，两者通过 `LevelView` 交接；场景投影与时序图排布同理，通过 `SequenceModel` 交接。
- **会话规则不碰外界**：路由、文件、布局只出现在同步适配器里。

## 4. 主要依赖

| 关系 | 经由 | 说明 |
|---|---|---|
| 呈现 → DeskState | 派生数据（只读）、`dispatch` 与操作 | 用户意图上交，面板与画布只按 ID 查询显示 |
| DeskState → 视图状态转移 | `transition(state, action, ctx)` | 唯一写入口 |
| 视图状态转移 → 模型层 | 架构查询（`nearestExisting`、`nearestVisibleLevel`、`lowestCommonAncestor`、`stepAfter`、`choicesFor` 等） | 会话规则遇到关于被描述系统的问题一律问模型层 |
| DeskState → 模型层 | `loadModel`、`projectLevel`、`planScenario` / `resolvePath` / `routeOf` / `projectScenario`、`pairReturns`、`participation` / `scenarioModules`、`outlineScenario`、`diffModels` | 派生 |
| DeskState → Layout | `layoutView`（异步，经布局同步适配器；输入只有视图、行 `rowsFor` 与列数）、`routeOverlay`（依赖线在排好的节点上另行走线）、`layoutSequence`、`stageOverlay`（同步） | 坐标；依赖线变化不重排节点（L57） |
| 画布 → Layout | `canvasScene`（内部调用 `stageDisplay`，显示用的纯函数） | 画布的节点与边，含舞台上每个节点与边隐藏、淡化还是显示（V5、V8、V9）；显示方式与临时显示来自项目视图，不进视图状态 |
| 场景投影 → Projector | `mapEndpoint`、`edgeId`、`hierarchyKey` | 画布与时序图共用同一套端点规则（P1）与层次顺序（P9、L4） |
| 源码归属 → Projector | `mapEndpoint` | 选中文件在当前层次的投影与帧、关系同一套规则（G14） |
| DeskState → 源码归属 | `assignFiles`、`moduleFiles`、`moduleEntry`、`matchExports`、`fileNodes`、`sourceIssues`、`fileTree` | 派生 |
| 项目视图 → ModelSource | HTTP 端点 `source/<项目>.json`、`source/<项目>/file.json`、`source/<项目>/exports.json`（`httpSourceFetcher`，注入给源码同步） | 与 `fetchModel` 一样，外界地址只在呈现层出现；文件清单与内容按需取，不推送 |
| 命令行校验 → 源码读取、源码归属 | `readSourceTree`、`sourceIssues` | 与页面报出同样的归属警告 |
| 源码读取、依赖提取 → 源码归属 | `resolveRelative`、`specResolver`、`joinPath` | 导出解析（G11）、依赖提取（K2）与入口文件（G10）同一套路径补全与包入口 |
| 命令行校验、agent 接口 → 依赖提取、治理存储、架构治理 | `readCodeDeps`、`readBaseline`、`appendLedger`、`governanceReport`、`checkDependency` | 与页面同一套治理计算（K8、U8、Q6） |
| agent 接口 → 返工清单 | `reworkList`、`reworkMarkdown` | 命令行与 MCP 的 `issues` 同一份结果（Q9） |
| DeskState → 演化事实 | `evolutionStats`、`levelEvolution` | 派生；历史经源码同步按需取（`source/<项目>/history.json`，J1） |
| 演化事实 → 源码归属、架构治理、Projector | `moduleLines`、`within`、`mapEndpoint` | 归属与行数（J2、J3）、有无依赖（J4）与本层投影（J5）复用同一套规则 |
| 返工清单 → 演化事实 | `isolatedCouplings` | 无依赖无关系的耦合对（J6） |
| DeskState、命令行校验、agent 接口 → 意图 | `sketchCheck`、`checkSketches`、`archiveVerdict`、`compareOwned` | 页面、`lint:model` 与 `sketch-check` 同一套核验（X4）；归档前的判定与命令行同一函数（X3） |
| 编辑层、编辑工具、草图面板、版本切换 → DeskState（编辑分组） | 编辑操作 `edit(op)`、`merge` / `split` / `demote` / `promote` / `moveIn` / `restratify` / `addReference` / `remove`、`openChild` / `openMount`、`undo` / `redo`、`save` / `saveAndHandToAi` / `exit` / `createDesign` | 只发意图；一个用户动作一个编辑操作（X7）；二期的画布、属性面板编辑入口已移除 |
| DeskState（编辑分组）→ 草图布局 | `sketchScene`（当前张的节点、直线边与层带）、`sketchPositions`（写位置时补齐当前显示的位置） | 没有 `layout` 时显示一次网格布局、不写回；第一次拖动把整张的位置作为一步写入（X15） |
| DeskState（编辑分组）→ 意图 | `applyDesignEdit`、`deriveChildSketch`、`validateSketch`、`compareDesign`、`dropOrphanReferences` | 设计级编辑、推出下一层、两级校验、两个对比、保存前丢掉没有关系的引用（X7b–X7f、X14、X17、X18、X19） |
| DeskState（编辑分组）→ 描述写入（草图写回） | HTTP `POST /write/<项目>/sketch`（持久草图）、`/write/<项目>/designs/<设计>/sketches`（按设计，多张、改名、删除）、`/write/<项目>/designs`（新建，只发挂载点） | 整份写回与新建设计，带读取时的指纹（B6、B7、X7i、X20） |
| 描述写入（草图写回）→ 意图、描述写入（追加写入） | `validateSketch`、`seedFromBaseline`、`dropOrphanReferences`、`openDoc` / `save` | 服务端逐张再校验、新建设计的底稿；YAML 文档的读写只有一份 |
| 描述写入 → 意图、确认 | `archiveVerdict`、`sketchModules`、`reviewEntries`（写入用同一文件里确认层的 `appendReviewed`） | 归档时先核验当前版本，一致才写；确认记录的指纹与摘要按确认层的口径，来源 `sketch:<设计 ID>`（X3、Z6） |
| 返工清单 → 加载流水线、源码归属、架构治理、场景投影、意图 | 校验问题、`SourceOwnership`、`GovernanceReport`、`bindRelation`、`SketchCheck` | 只汇总已有结果；未建模的步骤与回放同一套绑定（S13、P11）；草图偏差一条一个根因（X4） |
| 命令行校验、agent 接口 → 治理存储 | `readOwned`、`ownedHashes` | 指纹比对的输入（X6） |
| DeskState → 架构治理 | `governanceReport`、`levelFacts`、`levelContrast`、`portOrder` | 派生；事实经源码同步按需取（`source/<项目>/facts.json`）；对照结果一处算出，画布、页头、矩阵、核对同读（K26） |
| DeskState → 二级图的投影 | `matrixProjection`、`layerInnerCounts`、`ioProjection` | 矩阵、输入输出与根层带头「层内 N」同一份投影（MX、IO、L62） |
| 架构治理 → 源码归属、Projector | `moduleEntry`、`matchRef`、`mapEndpoint` | 访问面的入口（U4）与本层投影（K9、Y4）复用同一套规则 |
| 接入层 → 模型层 | `loadModel` | 项目摘要与命令行校验 |
| 模型源同步 → ModelSource | HTTP 端点、`arch-model:changed` 事件 | 加载与重新加载 |

## 5. 技术栈

| 关注点 | 选择 | 理由 | 未选 |
|---|---|---|---|
| 框架 / 构建 / 测试 | Vue 3 + Vite + TypeScript + Vitest | 与 h5player-demo 其他包一致 | — |
| 画布 | Vue Flow | 每层只有几十个节点，DOM 渲染足够；节点承载多行文字、标记、计数，写 Vue 组件最直接；平移缩放选中现成。画布封装在 GraphCanvas 后，将来上千节点的视图可局部换实现 | AntV X6（Vue 桥接繁琐）、AntV G6 / Cytoscape（命令式、无 Vue 绑定） |
| 自动布局 | 自写的行引擎与分层总览排布（第二十六轮起，ADR-0081），结果按视图内容、行与列数缓存 | 位置只由视图、行与声明顺序决定：浏览、草图、三态同一组位置，稳定可预期；elk 为减交叉换位，与此冲突 | elkjs（第二十六轮退出）、dagre |
| 时序图 | 自研 Vue + SVG | 需要逐步指向、与画布联动、按层次投影参与者；规则简单（泳道排序、消息累加、组合框包住子消息） | Mermaid（整张 SVG 难以交互，仅可作导出） |
| 描述格式 | YAML（场景也可 JSON，同一解析器）+ JSON Schema（ajv） | 长文本友好、AI 易读写；一份 Schema 同时用于编辑器提示与运行时校验；跨文件引用由 Validator 校验 | — |
| 状态 | Vue `shallowRef` + `computed` 实现「一个值 + 纯转移 + 一个协调者」 | 状态只有一个值、写入口只有一个，Pinia 无额外收益；将来撤销可直接在 `dispatch` 上记录历史 | Pinia |
| 路由 | vue-router（hash 模式） | 层次、选中、场景、步骤进 URL，复制链接即可打开同一画面 | — |
| Markdown / 高亮 | markdown-it（禁用原始 HTML）/ Shiki（按需加载语法：签名用 TS，源代码预览按扩展名加载 TS / TSX / JS / Vue / JSON / YAML / Markdown / CSS / HTML / Shell） | 与签名高亮同一套主题，明暗一致 | marked / highlight.js、Monaco（只读预览用不到编辑器，体积大） |
| 导出解析 | TypeScript 编译器 API（Node 侧，只做语法树，不做类型检查） | 已是开发依赖；语法树足以拿到名称与声明文本，毫秒级 | ts-morph（额外依赖）、类型检查器（慢，依赖工程配置） |
| glob 匹配 | 自研纯函数（`*`、`**`、`?`、`{a,b}`） | 模型层不依赖文件系统与 Node 库；规则简单，可穷举单测 | minimatch / picomatch（需打进页面） |
| MCP 服务器 | `@modelcontextprotocol/sdk`（stdio）+ `zod` | 官方 SDK，Claude Code、Cursor 等 agent 直接接入；只在 Node 侧，不打进页面 | 自写 JSON-RPC（协议细节多） |
| 依赖提取 | TypeScript 编译器 API（只做语法树） | 与导出解析同一套；不依赖工程配置、不做类型检查 | dependency-cruiser（不穿透 barrel 到声明文件，另起一套解析）、类型检查器（慢） |
| 包管理 | npm，独立 `package-lock.json` | 与 auto_test 一致 | — |
| 代码规范 | ESLint（flat config：`@eslint/js`、typescript-eslint、eslint-plugin-vue）+ Prettier（按现有风格） | ESLint 查正确性，Prettier 只管格式，互不重叠（ADR-0013） | 只靠 type-check |
| 浏览器端 E2E | Playwright（`@playwright/test`，本机 Chrome，自带开发服务器） | 覆盖 jsdom 测不到的界面行为；自动等待，对 SVG 友好（ADR-0013） | Cypress、Vitest 浏览器模式 |
| 打包拆分 | 项目视图按路由懒加载；Vue Flow、Markdown、高亮各自成块 | 首页不加载画布（ADR-0013） | — |

依赖版本以 `package.json` 为准，引入时选已发布两周以上的稳定版。

## 6. 开发视图与物理视图

```text
packages/h5p-arch-desk/
  docs/                       需求、领域模型、架构（总览 + architecture/ 专题）、描述格式、ADR
  schema/arch-file.schema.json  描述文件格式的真源
  model/<项目>/               各项目的架构描述（ADR-0001）；intent/ 下为持久草图（骨架 skeleton.yaml，ADR-0023）与模块角色 roles.yaml（M16，ADR-0027）；designs/ 下为设计版本（ADR-0002），每个设计可有 sketches/<挂载点>.yaml（每个挂载点一张），每轮 r<N>/ 可有 revision.yaml（AI 拥有的本轮说明，ADR-0024）
  vite/                       接入层：archModelPlugin.ts（端点与推送）、readModelDir.ts（读取与摘要，含草图版本）、readGit.ts（描述的 git 历史）、readHealth.ts（健康度）、writeModel.ts（人拥有的文件的追加写入与归档）、writeSketch.ts（草图按设计写回与新建设计）、agentProcess.ts / agentTurn.ts（agent 子进程与一轮的接入，第二十一轮）、writeExplainer.ts（重讲落盘）、
                              readSource.ts（源码根目录、文件清单、文件、导出）、readDeps.ts（依赖提取）、
                              governanceStore.ts（基线、拦截记录与指纹）、readHistory.ts（源码历史读取）、gixPlugin.ts（GIX 转发 /api/gix/*，融合 W4；第二十八轮待撤）；write/（写入层，第二十八轮待实现，AP-5）
  scripts/lint-model.ts       命令行校验
  scripts/agent/service.ts    agent 接口的查询核心；scripts/arch.ts（命令行）、scripts/arch-mcp.ts（MCP 服务器）；契约命令 gate / diff / turn / sketchValidate / stale（ADR-0094）
  model/<项目>/governance/    基线 baseline.json、拦截记录 ledger.jsonl 与人拥有文件的指纹 owned.json（不属于描述，ADR-0015、ADR-0023）
  src/
    integration/gix/          （第二十八轮待撤，PO-1）GIX 接入（融合 W4，契约 §0.4）：client（gixClient，一个端点一个函数；载荷、幂等键 requestId、GixResult，经 `@/model` 入口取）· history（履历标签取数）· paths（模块换算成路径）
    model/                    模型层：types · names · load · validate · indexer · project · diff · design · matrix（矩阵投影）· io（输入输出投影）
      ports/                  端口次序：order（K25）
      scenario/               场景投影：types（契约）· bind · steps · plan · path · level · participation · outline · sequence
      source/                 源码归属：types（契约）· glob · ownership（归属、入口、导出对应、投影、目录树）
      governance/             架构治理：types · facts · rules · cycles · report · level · structure（结构视图）· surface（模块表面）· carrier（承载判定）· contrast（一层的对照结果）· query · ledger · ports · roles · evidence · classify
      intent/                 意图：types（契约：草图定义、偏差、isSketchFile、isOwnedFile）· check（sketchCheck、矛盾检查）· lifecycle（archiveVerdict、sketchModules）· approval（设计状态迁移表、锁定判定、认可指纹比对，DL-32–DL-35）· owned（compareOwned）；lineage（血缘与前缀映射）· scope（挂载点的范围）· canvasIndex（画布索引，X60）；edit/（草图编辑：apply · design（设计级：合并 / 拆分 / 降级 / 升级 / 移入 / 改 ID / 删除）· locate · layers · modules · move · relations · seed · layout）· validate（两级校验）
      rework/                 返工清单：types（契约）· list · markdown
      evolution/              演化事实：types（契约）· history · level
      changes/                改动项与恢复操作（第二十一轮）：血缘聚合 · 编号 · 恢复到基线 · 影响面估算 · 任务单（tasks）
    state/                    视图状态层：useDeskState（协调者）· inject
      transition/             会话规则：types · navigation · selected · playback · url · lens（三态与选中映射）· targets（选中键、统一悬停与联动目标）· edit（编辑规则）· workspace（工作区规则）· rounds · session
      desk/                   DeskState 的分组派生：run · files · versions · facts · review · evolution · intent · edit（编辑分组：session · derive · commands · save · changes · rounds · approval（认可与任务单，波 3））· dialogue（对话会话，第二十一轮）
      sync/                   同步适配器：router · modelSource · layout · source · gix（GIX 的连接、角标与去向，W4；第二十八轮待撤）
    layout/                   layout.ts（画布入口与缓存）· rows.ts（行）· rowLayout.ts（行引擎）· layered.ts（分层总览）· frame.ts（父模块框）· overlay.ts（依赖线另行走线）· routes.ts / routing.ts（走线）· tiers.ts · budget.ts · sequence.ts（时序图）· stage.ts（舞台叠加与显示）· canvas.ts 与 canvas/（画布场景：contrast · bands · hops · hover · structure · editMarks · marks 等）
    components/               呈现层（专题「工作台」列出组件分工）
  tests/                      单测（按层组织）、验收与 fixtures
  e2e/                        浏览器端 E2E（Playwright）
```

| 形态 | 描述从哪来 | 用途 |
|---|---|---|
| `npm run dev` | 实时读取 `model/`（`ARCH_MODEL_ROOT` 可覆盖），文件变化按项目推送刷新；源码按 G1 从本地源码根目录实时读取（不监听变化，进入项目、描述刷新或手动刷新时重新列出） | 本地查看；AI 改描述后立刻看到 |
| `npm run build` | 类型检查后打包，不读描述、不输出描述与源码 | 打包验证（分块、Worker、按需加载能打成产物）；产物不部署 |
| `npm run lint:model` | 同开发服务器的读取方式，逐项目、逐设计轮次校验；当前版本附带归属警告与治理门禁 | CI 与 AI 自检 |

## 7. 专题

| 专题 | 回答的问题 | 覆盖模块 |
|---|---|---|
| [描述加载与版本](./architecture/loading-and-versions.md) | 描述文件怎么变成可查询的模型；设计版本怎么读、怎么对比 | ModelSource 插件、描述读取、命令行校验、类型与 Schema、加载流水线、版本对比 |
| [结构投影与布局](./architecture/projection.md) | 某一层要画什么、怎么摆 | Projector、Layout（画布） |
| [视图状态与协调](./architecture/view-state.md) | 用户此刻在看什么、操作怎么改变它、怎么与路由 / 文件 / 布局保持一致 | DeskState、视图状态转移 |
| [场景投影与回放](./architecture/scenario.md) | 一个场景在某一层怎么走、单步与跳转怎么算 | 场景投影、时序图排布 |
| [源码接入与归属](./architecture/source.md) | 源码从哪读、文件属于哪个模块、入口导出什么、与描述对不对得上 | 源码读取、源码归属 |
| [架构治理](./architecture/governance.md) | 代码依赖从哪来、描述对不对、规则怎么判、门禁怎么卡、agent 怎么问；草图怎么核验、归档，指纹怎么比 | 依赖提取、治理存储、agent 接口、架构治理、意图 |
| [智能体接口](./architecture/agent-interface.md) | 智能体经 CLI / MCP 能做什么：每个命令的参数、返回、退出码；写入结果、决定记录、`--said`、依据锚点（第二十八轮，待实现） | agent 接口、描述写入（`vite/write/`）、决定记录 |
| [演化事实](./architecture/evolution.md) | git 历史从哪读、怎么提升为模块的热度与时间耦合、怎么叠加 | 源码历史读取、演化事实 |
| [工作台界面](./architecture/workbench.md) | 页面怎么布置、每个组件画什么、交互意图怎么上交 | 呈现层全部 |

## 8. 价值如何涌现

```text
项目代码（成千上万行）
  │  AI 生成：去掉函数、文件这一级，只留模块、职责、接口、关系、场景 —— 压缩信息量
  ▼
架构描述 ── Loader + Validator：引用完整，图上不会出现断线 —— 可信
  ▼
模型索引 ── Projector：先给分层总览，之后一次只给一层，深层关系提升为聚合边 —— 分层屏蔽又不丢联系
         └ 场景投影：同一条执行链路在每一层都有对应粒度的时序 —— 看见运行
  ▼
导航树 + 画布 + 时序图 + 面板 ── 目录定位、下钻、指向、逐步回放：需要细节时才展开 —— 由架构师决定看多深
  ▲
源码归属 ── 文件按 codeRefs 归属模块、入口导出与接口对照：图上的模块能落到真实文件，描述漏写的文件会报出来 —— 图与代码互相印证
  ▲
代码事实 ── 依赖提取 + 架构治理：关系被代码证实，规则默认拒绝、环度只许下降，agent 写前判定 —— 意图不被侵蚀
  ▼
架构师脑中的分层结构与运行路径
  │  草图：架构师只画核心与骨架，AI 展开其余；核验让草图成为 AI 不能违背的约束，归档把它转成「已理解」 —— 意图不被重新生成侵蚀
  │  设计版本：在当前架构上按草图展开、标出变更、多轮评审 —— 先在图上演进，再改代码
```

拿掉任意一环的后果：没有 AI 生成，描述很快过时；没有 Validator，图上出现断线、不再可信；没有分层投影，几百个节点平铺看不清；没有聚合边，高层看起来模块互不相关；没有场景投影，只能看到「谁连谁」看不到「依次怎么走」；没有设计版本，架构评审只能对着代码或文字进行；没有代码事实与门禁，描述与规则只是愿望，agent 会一点点把结构腐蚀成大泥球。
