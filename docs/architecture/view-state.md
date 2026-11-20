# 专题：视图状态与协调

> 回答：用户此刻在看什么；一次操作怎么改变它；它怎么与路由、描述文件、布局保持一致。
> 覆盖模块：视图状态层的 DeskState（协调者）与视图状态转移（会话规则）。原则见 [03-architecture.md](../03-architecture.md) 原则 6、7；规则见 [02-domain.md](../02-domain.md) 的 V、N、R、F6c、F6e、E3、E4、G9、G14、G16。

## 1. 视图状态

视图状态是**一个值**：层次、选中、开关、回放互相约束，不拆成多个 store。

```ts
interface ViewState {
  levelId: string
  selection: Selection | null        // 显式选中的对象 { kind: 'module' | 'relation' | 'edge' | 'actor' | 'file' | 'dep'; id }（文件的 id 为相对源码根目录的路径；dep 为代码依赖叠加线，id 为 `<依赖方模块>-><被依赖方模块>`，K10）；运行视角下为 null 即选中进度所在的步骤 / 场景
  hover: Selection | null            // 统一悬停（V19，ADR-0083）：所有地方只写这一个，读的一方经 targetsOf 换成本层的节点与边
  toggles: Toggles                   // showBoundaries · currentOnly · relationTypes · showDiff · compareTo · heat · coupling · assembly（showFacts 第二十六轮删除）
  playback: PlaybackState | null     // null = 没有场景
  lens?: 'contrast' | 'fact'         // 画布三态（V17）：缺省（不写）为主张；URL `v=c` / `v=f`，旧 `v=s` 解码为事实；与场景正交
  impactQuery?: ImpactQuery | null   // 影响面查询（K15b，ADR-0037；第二十六轮修订）：一次性，选中一变即去掉、切三态不清；不进 URL
}

interface PlaybackState {
  scenarioId: string
  frameId: string | null             // 进度（播放头）；null = 在开头（尚未开始）
  choices: Map<string, number>       // 分支点 → 已选选项
}
```

三态、主语与选中由状态推出，不另存字段（V2、V7、V17）：

```text
三态 = editing ≠ null ? 主张 : (lens ?? 主张)          // lensOf；可用性 lensAvailability(state, hasFacts)
选中 = selection ≠ null ? selection
       回放中：frameId ≠ null ? 步骤(frameId) : 场景(scenarioId)
       不在回放：无（面板显示当前父模块，N13）
```

**三态**（V17，ADR-0083；取代 ADR-0031 的视角模式）：`ViewState.lens`（主张不写），进 URL（`v=c` 对照、`v=f` 事实；旧链接 `v=s` 解码为事实），切换进历史（`transition/lens.ts` 的 `setLens`）；**不退出场景**、不清影响面查询，层次、节点位置与开关不变，只换线与记号。草图与没有代码事实的版本只有主张（`lensAvailability`，不可用的态切不过去、URL 按主张恢复）。选中映射（V12 修订）：只有依赖（`dep`）切到主张态时换成同一对节点同方向的交互边，找不到即清空（`droppedSelection` 交面板说明）；其余选中三态都有效。选中键另有束 `b:<视图节点>=><视图节点>` 与输入输出的伪端口 `p:<模块>#body` / `p:<模块>#from:<来源>`（V18，`transition/targets.ts`）。过渡函数 `legacyModeOf`、`viewpointOf` 已随线 G 删除，画布按三态画（ADR-0087）。DeskState 另派生事实与对照用的本层结构视图、影响面与指标（`desk.facts`，K14–K17、U15–U17）、一层的对照结果 `facts.contrast`（`levelContrast`，K26–K29；画布、页头、矩阵、核对同读）、逐处导航的位置（`browse/places.ts`，V24）、选中依赖的成员 `depSelection` 与二级图联动目标（`linkTargets`，V19）、输入输出与矩阵的投影；第八轮另派生表面、越过入口、承载、按显示偏好过滤的束与聚焦集合（`structureDisplay`）与按承载对齐的步骤证据等级（K18–K20、K5d、L20–L22、S18b）；画布上的表面展开第二十六轮撤掉，不再进布局（L20a② 作废）。依赖边（`dep`）即束，元素级边的选中同其束的键（L21⑥）。

选中是唯一的主语（ADR-0012）。步骤与场景不存进 `selection`：运行视角下 `selection` 为空即「选中进度所在的步骤」，进度在开头时即「选中场景」。不变式「选中的步骤就是进度所在的一步」（V7）因此由表示本身保证——单步、指向、拖动进度只需移动 `frameId` 并清空 `selection`；选中其他对象只设 `selection`，进度不动；取消选中（V4）就回到进度所在的步骤。

URL 与此一致，编码不需区分：选中步骤时只有 `step`；选中场景时既无 `sel` 也无 `step`；选中其他对象时 `sel` 与表示进度的 `step` 并存。

选中突出（R15、R16）同样由状态推出：

```text
突出 = 不在回放：无
       选中步骤：selected = 它所在的可见消息，paired = 配对帧（F7）所在的可见消息；本层不可见时为空
       选中模块 / 文件（归属模块）/ 关系（两端）/ 视图边（两端）/ 参与者：lanes = lanesOf(…)，即突出的泳道
       选中场景：无
```

时序图按 `selected` 画选中样式、按 `paired` 加浅色「配对」标记、按 `lanes` 突出泳道头与生命线；`selected` 为空时进度所在消息只在序号旁加小标记。交互图只在 `selected` 不为空时把不属于 `selected` / `paired` 的走过的边变灰。

舞台的交互关系显示方式（V8）与「在画布上显示」（V9）只属于画布这块界面，留在呈现层，不进视图状态与 URL。

源码（文件清单、归属）与代码事实（文件依赖、基线、拦截记录）不是视图状态：它们是关于被描述系统的数据，像模型索引一样由协调者持有、由源码同步取得。

- **工作区状态**（LY，ADR-0064，`transition/workspace.ts`；第二十六轮 ADR-0083 加 `fill`（占满，LY-27）、`locate`（视图区的一次性定位，LY-29）与「看」类标签 `io`、`matrix`、新排布表 LY-26）：视图区的排布与开合是另一个值 `WorkspaceState`——`context`（情境：自由 / 场景 / 草图，由视图状态与编辑会话推出，LY-11c）、`groups`（恒为上下两组，每组标签序列与激活标签，下组可空；标签分两类：视图标签 `{ kind: 'view', view }` 与资料标签 `{ kind: 'doc', doc, preview }`，LY-8）、`split`（分隔比例）、`collapsed`（视图区收起，LY-12）、`sidebar`（开关与宽度，LY-3）、`splits`（人调过的各情境分隔比例，LY-10b）、`lastActive`（离开各情境时的激活，会话内，LY-11e）；第二十三轮删去 `memory`（人改过的排布，LY-11b 作废，ADR-0067）。只经纯函数 `workspaceTransition(state, action)` 改变（打开资料 / 激活 / 固定 / 关闭 / 分隔 / 换情境 / 视图区与侧栏开合与宽度；`move` 已删），每次转移之后统一 `normalize`：按情境的固定排布表 `DEFAULT_ARRANGEMENTS` 放置一切——视图标签常驻在表定的位置、有场景时时序图常驻、无场景时移出、资料标签接在表指定的资料组（LY-9、LY-10e、LY-10a）。它不并进 `ViewState`，不进 URL 与浏览器历史；视图标签跟随主语，没有「打开资料」的协调——协调者只把情境（场景开 / 关、草图进 / 出）与「选中另一个文件」翻译成 `setContext` 与打开源代码预览，并把各情境的分隔比例、侧栏与视图区的开合宽度经 `sync/workspaceMemory.ts` 读写本机。
- **主语**（LY-7、LY-7a，`subjectOf(state, index)`）：选中的对象；没有选中时是进度所在的步骤 / 场景（回放中，V7），否则是当前层次的父模块（根层即系统）。视图区的每个视图标签都是（主语, 标签类型）的纯函数，不另存状态。

- **影响面查询**（ADR-0037，K15b①；第二十六轮修订，ADR-0083）：`ViewState.impactQuery`（`{ mode: 'in' | 'out' | 'both'; types?: true }`，没有即「不看」）是会话里的一次性查询，不是偏好——动作 `queryImpact` 在三态都可设（选中模块时，草图里不可设）；`transition` 在每个动作之后统一检查，选中（种类或 ID）变了、进出场景就去掉它（S2-1），**切三态不清**（看交互还是依赖跟随当前态）；不进 URL、不记在本地，刷新即无。画布与面板都只读它。
- **统一悬停**（V19，ADR-0083）：`ViewState.hover` 是一个选中对象；画布（节点、边）、模块树、步骤树（写这一步的关系）、时序图、视图区引用（`useRefPeek`）、协作行、矩阵、输入输出都只写它（动作 `hover`），`targetsOf(sel, view)` 把它换成当前视图里的节点与视图边——画布据此高亮那条边或那个节点（别处写来的模块悬停加 LY-15a 的虚线描边）。悬停不改主语、不进 URL。
- **事实态的显示偏好**（ADR-0031、ADR-0032；第二十六轮：`surfaceAlways` 由不稳定度色条 `stability` 取代，ADR-0086，下文关于表面展开的部分作废）：`useDisplayPrefs` 按项目记在本地、不进视图状态与 URL，画布与面板共用一份——第七轮 `typeOnly`（只引类型显示）、`valuesOnly`（只看值依赖；第十一轮起只作用于指标与逆稳定，影响面查询有自己的「含只引类型」）（L19a；第七轮的 `impactMode` 第十一轮改为上面的 `impactQuery`，本地记着的旧值忽略）；第八轮另加 `invokesOnly`（只看交互使用，缺省关）、`uncoveredOnly`（只看未解释，缺省关）、`surfaceAlways`（总是展开表面，缺省关）（L21、L20）；`surfaceAlways` 经意图 `setSurfaceAlways` 交给 DeskState（表面展开并进布局同步），其余三个开关作为 `structureDisplay(filter)` 的参数。表面展开（选中模块或交互时，L20、L23；选中束不展开）由选中推出，不是独立的状态；展开引起的本层重排不属于视角切换（V12）。表面元素没有自己的选中种类，单击元素即选中其模块并请求面板定位到该元素（`focusSurfaceElement`，呈现层的一次浏览提示，不进视图状态与 URL，L20④）。
- **端口、组装与场景类别**（ADR-0029、ADR-0030）：选中多一种「端口」（`sel=p:<接口 ID>`，L13、V2）；「组装」叠加开关同热度开关，按项目记在本地、不进 URL（O12）；场景列表的「主流程 / 全部」切换记在本地（R17）。

## 2. 协调者：DeskState

每个项目的每个版本一份，在项目视图组件中创建并注入，生命周期随组件。

**组织**（设计 sketch-editor2，负责人 2026-11-16 认可）：领域优先、领域内按角色分层。上层是 5 个各组共用的同步适配器（§4）；下层是会话，一个值一个会话组、各是它唯一的赋值处——**浏览**（`src/state/desk/browse/`，持有 `ViewState`：写入口 `actions.ts` → 派生 `projection.ts`、`run.ts` 与各领域派生）、**编辑**（`src/state/desk/edit/`，持有 `EditSession`：写入口 `commands/` → 派生 `derive.ts` / 写回 `save.ts`，§7）、**对话**（`src/state/desk/dialogue/`）。会话的值与纯转移都在状态规则（`src/state/transition/`）里。`useDeskState.ts` 只接线：组之间的接缝（进出草图、重新加载、设计索引）、工作区、设计说明与设计记录。

| 职责 | 内容 |
|---|---|
| 持有 | `ViewState`（`shallowRef`）、加载后的模型索引与问题、设计信息与对比基线索引、源码清单 `SourcePayload` |
| 唯一写入口 | 浏览组的 `dispatch(action)`（`desk/browse/actions.ts`）：`transition(state, action, ctx)` 得到新状态与历史标注，写入；对外的操作都是构造动作并 dispatch 的包装 |
| 派生（`computed`，调用纯函数） | 选中 `selectedOf`（V2）与选中突出 `emphasisOf`（R15、R16，泳道取自时序模型的 `lanesOf`）与调用返回配对 `pairReturns`（F7）；路线 `routeOf`（F6f）；层次视图 `projectLevel`（运行视角下为舞台视图：不受显示开关影响并补齐场景端点，L9、P12）；打开场景时：回放计划 → 回放路径 → 本层帧投影与可见消息 → 时序模型 → 时序图坐标，以及步骤大纲 `outlineScenario` 与参与模块 `scenarioModules`（导航树用，T5、T6）；视角；选中对象（非步骤、非场景）的参与信息；设计版本的差异 `diffModels` 与基线漂移；源码：归属 `assignFiles`、目录树 `fileTree`、选中模块的文件 / 入口、选中文件的归属模块与本层投影 `fileNodes`（G14）、归属警告 `sourceIssues`（只在当前版本并入问题列表，G9）；架构治理：治理报告 `governanceReport`、交互视角开关开启时的本层投影 `levelFacts`（K9、Y4）、门禁错误 `gateIssues`（并入问题列表，U9）、选中叠加线的 `depsBetween`（K10）、拦截摘要 `summarizeLedger`（Q4）；人确认层：各模块的确认状态与差异 `reviewStates`、范围与计数（Z3–Z5） |
| 外界同步 | 交给四个同步适配器（§4） |
| 对外的形状 | 核心平铺：视图状态与直接推出的层次、选中、三态、开关、层次视图与坐标、`playback`，以及全部操作；领域派生分四组，代码在 `src/state/desk/`（ADR-0013）：`desk.run` 运行视角、`desk.files` 源码、`desk.versions` 设计版本、提交版本与对比、`desk.facts` 架构治理（ADR-0015）、`desk.review` 人确认层（Z） |

派生是一条 computed 链：层次或开关变化 → 层次视图 → 帧投影 → 时序模型 → 时序布局。画布与时序图因此不会不同步。层次视图只依赖层次、显示开关与打开的场景，悬停、选中、进度变化不会引起重新投影与重新排布（ADR-0009）。

## 3. 会话规则：视图状态转移

`transition(state, action, ctx) → { state, history: 'push' | 'replace' }`，纯函数，不依赖 Vue、路由；非法动作返回原状态。上下文 `ctx` 提供索引、打开的场景的回放计划、当前层次的舞台视图与本层帧投影。代码在 `src/state/transition/`：`navigation` · `selected` · `playback` · `url`。

| 子模块 | 规则 | 遇到关于被描述系统的问题时调用 |
|---|---|---|
| 三态与选中 | V1–V4、V7、V17–V19、R15、R16、G16：三态与选中由状态推出（`lensOf` / `lensAvailability` / `selectedOf`，`transition/lens.ts`；回放 = `playback`，与三态正交，DeskState 给 `lens` 与 `playing`）；选中键补齐与统一悬停（`transition/targets.ts`）；导航动作在运行视角下即「指向」，选中对象（下钻选中被下钻的模块）；取消选中即回到进度所在的步骤；选中突出 `emphasisOf` | `lanesOf`（R15、R16） |
| 导航 | N1–N13：下钻、跳转、返回上级、选中、定位、Esc / Backspace、重新加载与切换版本后的回退；跳转与定位只在层次改变时进历史（N10） | `nearestExisting`（N5、N11）、`nearestVisibleLevel`（N12）、`lowestCommonAncestor`（N3） |
| 回放 | R1、R5、R6、R10、R12、R13、V7、F6e：打开场景（停在开头、选中场景）、退出、单步与指向（选中那一步并移动进度）、选分支（任何分支点；进度不在新路径上时停在分支点之前；选中不变）；重新加载后场景失效则退出 | `stepAfter` / `stepBefore`（R7）、`landing`、`choicesFor`（R13）、`chooseBranch`（F6b）、`choicesForBranch` / `pointPrefix`（F6e）、`resolvePath`（F6） |
| URL 编解码 | N6、N10、F6c、R10、R12：状态 ↔ 查询参数；解码时丢弃无效值，恢复到最接近的合法状态：带有效步骤时停在该步；同一场景已打开且没带步骤时保留原进度；只有场景时停在开头 | `choiceList` / `choicesFromList`（F6c）、`planScenario` |

| 查询参数 | 含义 | 进历史 |
|---|---|---|
| `level` | 当前层次（根层省略） | 下钻、跳转：是 |
| `sel` | 选中，`m:` / `r:` / `e:` / `a:` / `f:` 前缀（`f:` 后为文件路径，G16），另有 `d:` 依赖、`p:` 端口（含伪端口 `#body` / `#from:`）、`b:` 束、`c:` 耦合（V18、J7）；选中步骤或场景时没有 | 否 |
| `sc` | 场景（有即回放中） | 打开场景：是 |
| `v` | 三态：`c` 对照、`f` 事实，主张不写；旧 `v=s` 解码为事实（V17） | 是 |
| `step` | 进度帧 ID；没有 `sel` 时即选中这一步；与 `sel` 都没有时选中场景 | 否 |
| `alt` | 已选分支：路径上依次经过的分支点的选项序号，以 `.` 连接（如 `0.1`） | 否 |

## 4. 同步适配器

外界始终是状态的投影；外界的变化转成动作交给 `dispatch`。每个适配器都可用假对象单测。

| 适配器 | 状态 → 外界 | 外界 → 动作 |
|---|---|---|
| 路由同步 | 地址 = `encode(state)`，按历史标注 push / replace | 后退、前进、改地址、打开分享链接 → `decode` → `restore` |
| 模型源同步 | — | 取描述文件 → `loaded`；本项目 `arch-model:changed` → 重新取 → `reloaded` |
| 布局同步 | 层次视图、行或列数变化 → 调用 `layoutView`（依赖线不进布局，另由画布场景 `routeOverlay` 走线，L57） | 布局完成 → 回填定位结果（序号过期则丢弃） |
| 源码同步 | — | 进入项目、描述重新加载、用户刷新 → 经注入的 `SourceFetcher`（项目视图注入 `httpSourceFetcher`）取 `source/<项目>.json`（404 或取数失败为 `error`，带原因，G1）；文件内容与导出按路径按需取、按清单版本缓存（[源码接入与归属 §2.1](./source.md#21-端点)）；清单取到后随代码事实一起取 git 历史 `source/<项目>/history.json`（J1） |

**路由回声**：路由导航是异步的。自己发起的导航完成前，路由变化一律视为回声、不回写状态；否则双击（两次选中 + 一次下钻）时旧地址会覆盖新层次。离开本项目或本版本的路由时也不回写。

## 5. 关键时序

### 5.1 打开项目或版本

```mermaid
sequenceDiagram
    participant U as 架构师
    participant DS as DeskState
    participant MS as 模型源同步
    participant M as 模型层
    participant RS as 路由同步
    participant LS as 布局同步

    U->>DS: 打开 /p/<项目>[/d/<设计>/<轮次>]?level=&sel=
    DS->>MS: 取描述
    MS->>M: loadModel（设计版本另加载对比基线）
    MS->>DS: dispatch(loaded)
    RS->>DS: dispatch(restore(URL))
    DS->>DS: 派生层次视图（设计版本另派生差异）
    LS->>DS: 布局完成，回填
    DS-->>U: 画出本层；面板显示选中的对象
```

### 5.2 下钻、选中、定位

- **双击下钻**：`dispatch(drill X)` → N1 判定可下钻 → 层次 = X、清空选中（N2）→ 进历史（N10）→ 派生、布局（命中缓存则立即返回）→ 画布适应。
- **单击选中**：`dispatch(select)`，不重新投影、不重新布局，只替换地址。
- **定位关系**（聚合边面板中点原始关系）：`dispatch(revealRelation r)` → 层次 = 两端的最近公共祖先 → 选中 r（N3）。

### 5.3 描述变化或切换版本

AI 改写描述 → ModelSource 推送 → 模型源同步重新取并 `dispatch(reloaded)` → 导航规则保留层次与选中，失效时退到最近仍存在的祖先（N5）→ 重新派生；问题页签的返工清单随之重算。切换版本时路由带上当前 `level` / `sel`，新版本按同样规则恢复（N11）。

### 5.4 运行视角

**指向某一步（R13）**——时序图消息、交互图步骤序号、步骤树、运行信息里的步骤都走这一条：

```mermaid
sequenceDiagram
    participant U as 架构师
    participant UI as 时序图 / 画布 / 步骤树 / 面板
    participant DS as DeskState
    participant T as 视图状态转移
    participant M as 场景投影（模型层）
    participant RS as 路由同步

    U->>UI: 单击第 7 步
    UI->>DS: dispatch(seek 7)
    DS->>T: transition(state, seek, ctx)
    T->>M: choicesFor(计划, 已选分支, 7) · landing(本层投影, 7)
    M-->>T: 所需分支选择 · 落点帧
    T-->>DS: frameId、choices；selection = null（选中第 7 步）
    DS->>DS: 派生：回放路径 → 本层可见消息 → 时序模型
    DS-->>UI: 两图与步骤树定位到第 7 步，已走过的边 = 从头单步到第 7 步
    RS->>RS: 地址 = encode(新状态)，替换
```

- **回放中双击下钻**（V3、R6、R7）：`drill` 在运行视角下选中被下钻的模块；层次视图变化 → 帧重新投影，本层可见消息变细；`frameId` 不变，两图停在同一帧。
- **单步到分支点**（F6）：`dispatch(next)` 走到下一条可见消息；其后已无可见消息（路径在未选分支处截止）时回放控制条展开全部选项，「下一步」不可用 → `dispatch(chooseBranch)` → 路径延长，继续单步。
- **直选分支**（F6e）：时序图的分支条件、路线总览、步骤树的分支标题都发 `dispatch(chooseBranch)` → 分支点不在路径上时 `choicesForBranch` 补齐到达它的选择 → 进度仍在新路径上则不动，否则停在 `pointPrefix` 的最后一帧（取其可见消息的第一帧），没有则回到开头；选中不变（选中的是步骤时随进度移到新落点，V7）。
- **取消选中**（V4）：Esc 或单击空白 → `selection = null`，即选中进度所在的步骤（在开头时为场景）；已经是它时 Esc 无动作（N9）。单步、拖动进度同样清空 `selection`，选中移动后的那一步（V7）。
- **返回上级**（N8）：`goUp` 在父层选中退出来的模块，运行视角下原来选中的步骤或文件随之取消，进度不动。

## 6. 动作与接口

```ts
type ViewAction =
  | { type: 'loaded' | 'reloaded' } | { type: 'restore'; query: Record<string, string> }
  | { type: 'drill'; id } | { type: 'goTo'; id; select? } | { type: 'goUp' }
  | { type: 'select'; selection } | { type: 'revealRelation'; id } | { type: 'revealModule'; id }
  | { type: 'hover'; id } | { type: 'toggle'; patch: Partial<Toggles> }
  | { type: 'openScenario'; id } | { type: 'closeScenario' }
  | { type: 'next' } | { type: 'prev' } | { type: 'seek'; frameId }
  | { type: 'chooseBranch'; pointId; option }

createDeskState(fetchModel: () => Promise<ModelPayload>, options?: { project?: string; version?: VersionRef; source?: SourceFetcher }): DeskState
// SourceFetcher: { tree(): Promise<SourcePayload>; file(path): Promise<SourceFile | null>; exports(path): Promise<ExportedSymbol[] | null> }；缺省为没有源码来源（清单为 `error`，只看描述的测试用），项目视图注入 `httpSourceFetcher`
// DeskState（ADR-0013）：
//   核心：state（只读）· status · loadError · index · issues · allIssues · modelDir · levelId · levelPath · selection · selected · hoverId
//         lens · playing · toggles · view · positioned · levelVersion · playback · project · version
//   操作：dispatch · init · reload · attachRouter · watchChanges · pressKey
//         drillInto · goTo · goUp · select · selectFile · revealRelation · revealModule · setHover · setToggles
//         openScenario · closeScenario · next · prev · seek · chooseBranch
//   run：scenario · plan · path · scenarioView · home · currentIndex · walked · frame · branchPoint · frameLevel · overlay
//        sequence · positionedSequence · pairs · route · emphasis · stageParticipants · participation · outline · participants
//   files：payload · ownership · tree · lines · maxLines · selected · owners · hits · moduleFiles · warnings
//          filesOf(id) · entryOf(id) · exportMatch(id, symbols) · entryModulesOf(path) · file(path) · exports(path) · refresh()
//   versions：designs · design · revision · commits · commit · baseCommit · baselines · baseline · diff · drift

transition(state: ViewState, action: ViewAction, ctx: TransitionContext): { state: ViewState; history: 'push' | 'replace' }
// TransitionContext: { index: ModelIndex; plan?: ScenarioPlan; levelView?: LevelView; scenarioView?: ScenarioLevelView }
lensOf(state): 'claim' | 'contrast' | 'fact'      // 草图里恒为主张（V17）
lensAvailability(state, hasFacts): Record<Lens, string | null>   // 不可用的态给原因
emphasisOf(state, ctx: EmphasisContext): Emphasis | null                               // 选中突出（R15、R16）；不在回放为 null
// EmphasisContext: { index; levelView; scenarioView; sequence; pairs: ReturnPairs | null; fileOwners: readonly string[] }
// Emphasis: { selected: number | null; paired: ReadonlySet<number>; lanes: ReadonlySet<string> }   // 选中消息、配对消息（可见消息序号）、突出的泳道（视图节点 ID）
selectedOf(state): Selected | null                     // Selected = Selection | { kind: 'step'; id: frameId } | { kind: 'scenario'; id }；null = 不在回放且无选中
encodeView(state: ViewState, index: ModelIndex, plan?: ScenarioPlan): Record<string, string>
// 解码即 transition(state, { type: 'restore', query }, ctx)：丢弃无效值，恢复到最接近的合法状态
keyIntent(state, index, key: 'Escape' | 'Backspace'): ViewAction | 'leave' | null      // N7、N9：Esc 只取消选中，Backspace 返回上级；'leave' = 回项目列表
```

## 7. 草图的会话（ADR-0025；第二十六轮 ADR-0089）

> 状态：已实现。草图下的会话按**设计**一份、一条设计级撤销栈；第二十六轮起草图 = 浏览的画布 + 编辑层（X56）：同一个投影、布局引擎与画法，草图不存坐标（X53），独立的草图画布与草图布局已删除。

打开草图版本即进入编辑态（X7a）。状态分两处，各管各的：

| 状态 | 在哪 | 为什么 |
|---|---|---|
| 正在编辑什么 `editing: SketchTarget \| null`（`{ kind: 'design'; design }` 或 `{ kind: 'persistent'; id }`）；层次 `levelId` 为当前张的挂载点（根挂载为系统根） | 视图状态 `ViewState` | 与视角、文件选中互斥，要和它们在同一个值里由转移函数约束；下钻与面包屑只换层次（`openSketch`，不进浏览器历史）；不进 URL |
| 编辑会话 `EditSession`：一个设计的全部草图（文件里读到的与会话里推出的）、各文件读取时的指纹、当前张、一条设计级撤销栈、已过时 | DeskState 的 `edit` 组：由写入口编辑操作（`desk/edit/commands/`）持有并唯一赋值（X45），值的类型与纯转移在状态规则 `transition/session.ts`、`transition/rounds.ts` | 一次编辑会话的内容，与浏览的层次、选中只经「影响」相互作用；不进 URL，换成命令行也不需要（原则 3） |

- **会话规则**（`transition/edit.ts`）：`enterEdit { target, level }` / `exitEdit`（退出回到进入草图之前的版本由呈现层经路由完成，#20b）与互斥（X7a：其下打开场景、模型画布的层次导航、选中文件 / 依赖线 / 耦合线 / 聚合边、打开代码事实与演化叠加为无效动作）；`openSketch { level }`（下钻与面包屑切张）；`edited { effects, previousPath, level }`——改名（含前缀级联）换成新 ID、删除清空选中、新建 / 合并 / 拆分选中结果、撤销到别的张时层次跟过去（X7h、X7g）；`leaveGuard(脏) → 放行 / 需要确认`。信息条「退出」有未保存改动时三选保存 / 放弃 / 取消；切换版本、回项目列表、浏览器前进后退同样三选（X7a）；关闭页面受 `beforeunload` 限制为浏览器的两选确认。
- **编辑会话的纯函数**（`transition/session.ts`）：`begin(target, id, 读到的各张与指纹)`、`open(mount)`（下一层草图不存在时按「基线子树 + 血缘」推出，X18；不进撤销栈，推出且未改动的不算脏）、`apply(ops)`（调用模型层 `applyDesignEdit(草图集合, op, ctx)`，几个操作原子地成一步，记前后的文档与当前张）、`splitImpact(op)`（拆分前的二次确认范围，不改会话：随原模块删掉的下一层草图与模块数，下一层还没出现时按基线推出计入，X7k）、`renameImpact(op)`（表单改 ID 提交前的影响，不改会话：试算设计级改名，列后代数、关系数、随之改名的下一层草图、当前版本里的引用；`renameHasImpact` 为假时直接应用，X7d）、`undo` / `redo`（深度上限 200）、`saved`、`reloaded`、`replay`、`discard`。「脏」= 任一张与读取时不同（推出的与此刻推出的结果比结构，X20；`layout` 不参与比较，X53）。
- **派生**（`desk/edit/derive.ts`）：两套索引（X60）——**设计索引** `designIndex`（各张草图序列化后与 `system.yaml`、持久草图、引用的外部模块一起加载，给校验、对比、改动清单、任务单、认可、归档）与**画布索引** `canvasIndex`（当前版本作底 + 草图覆盖，编辑态下 DeskState 的 `index`，给画布投影、面板、对话锚点，当前版本到达后重算）；草图的行 `sketchTiers`（没声明分层的层借当前版本的依赖深度，新模块进「未归层」，L28⑤）；编辑层的记号（改动晕与徽标、总是画出的被改动关系 `editEdges`，X59）；各张的两级校验（X14）、待重连（X16）；两个对比（相对基线 / 相对当前版本，本张与全设计，X17；持久草图只有相对当前版本，即偏差、同 `sketchCheck`；另派生交给 AI 时的改动摘要 `handoff`，对象为去掉它贡献后的当前版本，只进「说明」、不进计数）；改动项（换带一项一模块，X51）与本回合（DL-98、DL-99）；脏、能否撤销 / 重做、面包屑。位置类的会话状态（`hideReferences`、`setArea`、草图布局 `sketchScene`）第二十六轮删除。
- **写回**（`desk/edit/save.ts`）：只被编辑操作调用，把写入结果（写了哪些与新指纹、冲突、校验失败）交还它，自己不给会话赋值——写后会话由编辑操作经 `afterSave` / `markStale` 算出并赋值（X45）。保存整个设计，经注入的 `ModelWriter.saveDesignSketches` 一次发出改过的草图与各自指纹（推出且改过的为新文件、级联改名的带 `renamedFrom`、删掉的列入 `removed`），写前丢掉没有关系的引用并列出（X19）；只拦格式错误；409 → 已过时，可重新加载并重放（X7i）；持久草图走单张写回。`saveAndHandToAi` = 没有格式错误与语义提示时先保存、重新读入，再取载荷里的指令（X20）。

```ts
interface EditSession {
  target: { kind: 'design'; design: string } | { kind: 'persistent'; id: string }
  id: string                                           // 设计 ID 或持久草图 ID
  read: Record<string /* 读取时的 mount */, { file: string; hash: string; def: SketchDef }>
  doc: { sketches: Record<string /* mount */, SketchDef>; origin: Record<string, string>; born: Record<string, SketchDef> }
  mount: string                                        // 当前张
  past: Step[]; future: Step[]                         // Step: { ops: DesignEditOp[]; before; after; effects; mountBefore; mountAfter }
  stale: boolean
}
// desk.edit：{ session, active, mount, sketch, scene, validation(s), designErrors, designWarnings, pending, overSevens, vsBaseline, vsCurrent, comparison,
//   compareMode, twoBases, dirty, canUndo, canRedo, breadcrumb, sheets, parent, notice, saving,
//   enter, exit, run, edit(op), addModule, connect, merge, split, demote, promote, moveIn, restratify, rename, addReference,
//   setAbstraction, remove, previewRemove, openChild, openMount, undo, redo, save, saveAndHandToAi, discard, replayOnReload, createDesign, canLeave }
```
