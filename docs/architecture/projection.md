# 专题：结构投影与布局

> 回答：给定一个层次，要画哪些节点和边、摆在哪里。
> 覆盖模块：模型层的 Projector；视图状态层的 Layout（画布部分，时序图排布见[场景投影与回放](./scenario.md)，舞台显示见[工作台界面 §4](./workbench.md#4-画布)）。规则见 [02-domain.md](../02-domain.md) 的 L、O、A2 / A7、N12、P9。

## 1. Projector：层次投影

`projectLevel(index, parentId, opts) → LevelView`。给定当前父模块 P：

1. **节点** = P 的可见直接子模块。
2. **端点映射** `mapEndpoint`：把关系两端各自映射到「P 下的直接子模块」——
   - `local`：落在 P 的子树内，记下对应的子模块，以及是否恰好是该子模块（`exact`）；
   - `external`：在 P 外，提升为「最近公共祖先下、它那一侧的子模块」作为边界节点；
   - `actor`：外部参与者，在任何层次都映射为它自己（L6）；
   - `skip`：端点就是 P 本身或其祖先。
3. **按映射结果归类**（L1–L4）：两端映射到不同子模块 → 两端都 `exact` 为直接边，否则并入聚合边；映射到同一子模块 → 不画；一端在外 → 边界边（受开关控制）；两端都在外 → 不画。
4. **合并**（L5）：普通层次与分层总览都按 `(from, to, type)` 分边，同一对节点之间不同类型的关系各成一条；同类型内聚合，条数即 `relationIds.length`，同步 / 异步汇总为 `sync` / `async` / `mixed`。
5. **可见性**（L7、L8）：「只看现状」时 `status: target` 的模块及其后代不可见；关系类型筛选只过滤交互图的边。

**分层总览**（O1–O4）：P 的可见子模块全是层时 `mode = layered`：

- 按 `order` 生成带，带上该层 `role: core`（旧写法 `core: true`，M16）的子模块，共用件（`role: shared` / `bus`）作 `shared` 节点（带 `layerId`）进该层 `Band.shelf`（O9），其余计入 `hiddenCount`（显示为 `+N`）；`expandedBands` 中的层（O6，临时展开）全部非共用件子模块都按核心模块露出，`hiddenCount` 为 0、`expanded` 记展开数。
- 布局（`layoutLayered(view, { bandColumns })`）：带内每行的模块块数由画布宽度换算（`bandColumnsFor`，3–8，O7），带宽按列数撑满；缓存键含列数。
- 层与层之间的边按上面的规则算出，作为带间的聚合边。
- 再对每个核心模块算一次跨层关系，端点落到对方层内的核心模块；对方不是核心模块时落到对方所在的层；两端都没落到核心模块的与层间边重复，不记录。结果放在 `coreEdges`，默认不画。

**分级**（O8–O11，ADR-0027）：普通层次（`mode` 不是 `layered`）同样按 `role` 分三类——核心（`ViewNode.core`，大块）与普通作为 `module` 节点参与布局；普通模块超过 7 个（`FOLD_LIMIT`）且本层有核心模块时全部并入一个 `more:<父模块>` 占位节点（`role: more`，带 `hiddenCount` / `expanded`；与它们相连的边按 L5 聚合到占位上，两端都折叠的不画；`expandedBands` 以父模块 ID 记临时展开；`LevelView.fold` 记占位与成员，`alias` 记成员 → 占位，端点映射之后经 `viewNodeOf` 落到占位——场景落点、代码事实、演化、文件高亮共用）；没有核心模块时不折叠，给 `foldHint`（普通模块数）。共用件作 `shared` 节点、ID 列入 `LevelView.shelf`（父模块框底部一行，不参与行引擎布局）；一端是共用件的边（任一方向、任一类型，含边界边与参与者的边）列入 `shelfEdges`、不进 `edges`，非共用件节点带 `sharedCount`（连到的共用件个数；画布上的「共用 ×N」角标第二十六轮撤掉，数量在矩阵与面板，O10 修订）。分层总览的 `shelfEdges` 由核心跨层边同一遍算出：端点落到共用件时代表为共用件，核心与共用件之间（跨层或同层）的进 `shelfEdges`，共用件与自己所在的带之间不画。`shelfOf(view)` 给出本层全部共用件节点（普通层次的 `shelf` 与各带的 `shelf`），场景投影（P18）与画布共用。

**参与者**（L6 / A2）：某一层出现与本层子树有关系的参与者（根层为全部有关系的参与者），参与者与本层子模块之间的关系按上面的规则投影成边（不受边界节点开关影响，受关系类型筛选）；分层总览中入口落在核心模块上时另记一条核心跨层边。

**架构查询**：

- `nearestVisibleLevel(index, levelId, opts)` 返回在给定可见性下最近的可见层次（N12），供导航规则在「只看现状」隐藏当前层次时回退。
- `hierarchyKey(index, id)` 返回模块在层次顺序中的排序键（P9、L4）：从根到该模块的路径上每一级一项，层为 `[0, order]`，其他模块为 `[1, 描述顺序]`；按键逐项比较即得层次顺序，前缀相同的较短者在前（祖先在后代之前）。参与者没有排序键。
- `lowestCommonAncestor(index, a, b)` 返回两个模块路径的最近公共祖先（不存在的模块按根算）：定位关系跳到它（N3），场景所在层次由全部帧端点逐个求得（S9）。与端点映射、层次顺序同为树上的纯查询，放在 Projector，场景投影因此只依赖 Projector、不依赖加载流水线。
- 边界节点在 `LevelView.nodes` 中按 `hierarchyKey` 排序输出，Layout 按此顺序排边界节点行，时序图泳道用同一个键，两张图的外部模块顺序因此一致。

**边 ID** 由 `edgeId(from, to, type)` 生成：`<from>-><to>:<type>`。同样的输入得到同样的 ID，重新加载后选中仍然有效；场景投影用同一规则把帧定位到视图边（按帧绑定关系的类型选边，P17）。

复杂度：一次投影遍历一遍关系，`O(关系数 × 层深)`，千级模块为毫秒级。

- **四类交互与边界**（ADR-0029、ADR-0030）：视图边按 (from, to, type) 分（L5），类型为四类交互（迁移期的未分类单成一类）；视图节点带边界角色 `rim`（`port` / `adapter`，L14），它们同核心常显、不折叠进「+N」；插座（L12）由画布场景按视图边的原始关系判定，不进 `LevelView`（节点端口记号第二十六轮撤掉，端口在面板与输入输出，L13 修订）；组装叠加（O12）由架构治理的 `levelAssembly` 按 `mapEndpoint` 投影，与代码依赖叠加线同一路径。

**框外芯片与「+N 条未画」**（第二十六轮，ADR-0086）：边界节点带层序方位 `side`（`above / same / below`，按**顶层的层**比：与当前框同在根的一个层为同层，R1）与入出、本体条数（`inbound / outbound / bodyIn / bodyOut`，L60），布局、矩阵与输入输出读同一份；`LevelView.undrawn` 按子模块对给出静息时没有线代表的本层关系（带内直连、两端都折进「+N」，L61）；草图里总是画出的被改动关系在 `editEdges`（X59），不进布局。

**事实态复用本节的层次投影**（ADR-0031；第二十六轮三态，V17）：模块依赖（K4）按 `mapEndpoint` 投影到本层，一对节点同方向一条束、束内为元素级边（L15、K14、L21），一端是边界节点的束跨界折叠（L21③）；普通模块折叠时依赖边并到「+N」占位块，共用件的依赖按 O13 计，反向依赖、违规、在环中的照常画。依赖边的投影由架构治理的子模块「结构视图」（`levelDeps`，分层总览核心模块的跨层依赖 `chipDeps`）给出，不进 `LevelView`；**依赖线不进布局**，在排好的节点上另行走线（§2「依赖线」，L57；并集布局与画布上的表面展开第二十六轮作废），UML 端点记号由画布场景（`layout/canvas/structure.ts`）按 L16 画；对照态的线集合由 `layout/canvas/contrast.ts` 按一层的对照结果（K26）落成（V20–V22）。

## 2. Layout：画布排布

`layoutView(view, opts, tiers) → Promise<PositionedView>`（C1，ADR-0081）：**浏览与草图同一个引擎**，节点位置只由视图、行与每行个数（`opts.bandColumns`，画布宽度给出）决定；依赖线不进布局，事实态、对照态的依赖线在排好的节点上另行走线（`routeOverlay`，C2）。三态切换时 `view` 与 `tiers` 不变，所以节点不动（V12 由构造保证）。

**行**（`rowsFor(view, tiers)`，`rows.ts`，L55）：声明了分层的层（分层总览）按声明——一层一行；没声明的按依赖深度（`tiers`，模型层 `levelTiers`，L28）——一层号一行，孤立的一行「无依赖」，tiers 里没有的（草图新加的模块）一行「未归层」排最下；`tiers` 为 null（没有代码事实、也没有基点版本）时全部一行。行内次序 = 声明顺序（`childrenOf`；分层成员在索引里已归一到这个次序），不排序（L56）；新模块在声明末尾，自然排在行尾；宽度只决定换行。行只给 H 的拖动换带一个 `draggable`（声明的层、非根）。

**第二十七轮（ADR-0090、ADR-0091）**：层是模块——分层总览里 `order` 相同的并列层画在同一行、左右并排（带同高、带宽按内容，L65）；没分层的层次不画带、不写「深度 N」，节点按位置函数 `levelPositions`（模型层 `governance/position.ts`：有代码事实按代码依赖，没有按声明的交互推出，`channel:*` 不推；浏览、草图、L30 同一个）从上往下排，`rowsFor` 的依赖行只作来源标记（L66）；只有多成员的带（草图里的旧写法 `s:<层键>`）可拖（L67）；未分层时底座与共用件同上共用件架（O9 修订）。**选中按层收束**（`canvas/bundles.ts`，L68–L72）：选中或悬停一个带内模块时，它和本层别的节点之间的关系按对端所在的带分组，相关模块 ≥ 2 个的每个方向一束落到那条带的边上（「×N · k 个模块」，节点右上角 ×n），悬停一束只描黄成员、单击一束散成逐条线；三态同一套收束，束取成员所在线的最重结论；走线朝对端一侧出，相邻行直达、隔行沿父模块框内侧左沿绕行、让开带的文字区（`layered.ts` 的 `bandLines` / `bandTextBoxes`）。

| 模式 | 排布 |
|---|---|
| `layered` | 分层总览（`layered.ts`）：按层序自上而下分带，带内核心模块按声明顺序横向排开（含 `+N` 占位，O2a 修订：不再按与上方带相连的边数重排），共用件在带底一行；相邻层间的边走带间空隙里的竖巷，跨多层的走右侧通道（O3）；带两侧端口统一分配（O3a、O16）；核心跨层边相邻层画曲线、跨多层走核心车道（O3b）。带间空隙按轨道撑开（`gapTracks`，O14、O15）。标签最后统一放（`placeLabelBoxes`，L33） |
| `graph` | 普通层次的行引擎（`rowLayout.ts`，L55、L56）：每行按 `perRow`（= bandColumns）换成若干排、每排居中，列宽取本层最宽的块。走线（Q2：依赖深度的行不是分类，同行、跨行都画模块对模块的线）——向下的边源底边出、目标顶边进；向上的边源顶边出、目标底边进；同一排的两端在同一侧（上方或下方空隙，取横段少的一侧）；跨多排的在源侧空隙横到一条竖巷（避开中间各排的节点与端口短桩），竖到目标侧空隙再横到目标。端口沿节点边按对端的横向位置排开。空隙里的横段按区间着色分轨，轨道次序服从通道布线的竖向约束（接上方的竖段与接下方的竖段同一 x 时前者的轨道在上）；空隙高度按轨道数撑开（最小 72）。最后整体再分一次轨（L32）、按实际文字放标签（L33）。布局后：父模块框包住内部节点（留 28）与内部走线（留 12），共用件架（`placeShelf`，`frame.ts`），边界角色压框线（`placeRims`，L14），框外芯片与参与者按方位摆（`placeOutside`，L58）；有 `tiers` 时在结果上算层带与环组框（L29，`tierGeometry`） |
| 框外芯片 | L58（第二十六轮）：上层芯片一行在父模块框上方、同层一列在框右侧、下层一行在框下方（间隔 72），各按视图顺序；层序取投影给的 `ViewNode.side`（线 F，`above / same / below`，没有时按下层）；系统框包住父模块框与全部芯片并留 44。到芯片的线不参与布局，要画时由 `edgeRoute` 按需走线；内部节点那一端朝芯片方位（上层顶边、同层右边、下层底边），朝左 / 右时本排在那一侧还有兄弟就改走顶边（进）/ 底边（出），不横穿兄弟 |
| 外部参与者 | A7（第二十六轮修订）：参与者与系统外一律在系统框左侧一列，按所连节点的纵向位置排序（`placeActors`）；参与者的线常显 |
| 依赖线 | `routeOverlay(positioned, links)`（`overlay.ts`，C2、L57）：在固定的节点上走正交线——对端在下 / 上走底 / 顶边，同一排走侧边（中间隔着块或挨得太近时两端都走底边绕下方空隙）；通道由 `detour` 挑、整体 `allocateTracks` 分轨（框线与已有的线只占不动）、标签按 `OverlayLink.label`（实际文字尺寸，不给时按 ×N）避让；按节点表与线集合记忆。分层总览里带是容器，带的文字区是障碍。由画布场景按三态的线集合调用（事实态的依赖束、对照态的依赖差异线、草图总是画出的改动关系），过渡期的 `withOverlay` 已删除 |

- 轨道分配（`outsideRoutes`，画布场景每次按当前画出来的框外边调用）：这一组一起走线，再由 `allocateTracks` 分轨——内部边与框线只占不动，挪动后不穿节点（L32）；`placeLabelBoxes` 按实际尺寸放标签（L33）；按布局与可见集记忆。
- 框外元素的走线（`detour`）：出端口 → 短桩（14）→ 横到一条竖直通道 → 竖直 → 横到目标短桩（`ARRIVE` 38）→ 进入目标；通道取起终点、节点间空隙中线与外侧中三段都不穿节点、总长加拥挤代价最小的（`BusyLines`）；`clampStub` 不让短桩伸进对面的节点。
- 缓存：`cacheKey` = 版本（`LAYOUT_VERSION`）+ 列数 + 模式 + 父模块 + 节点 ID + 交互边 ID 与条数 + 普通层次的 `tiers`；依赖线、表面展开、端口记号都不进键（ADR-0081）。上限 64 项。
- 跳线（L11，`routing.ts` 的 `jumpsOf`）：画布场景对画出来的折线关系边求交叉，水平段跳过竖直段。
- 文件分工（`src/layout/`）：`layout.ts` 入口与缓存（外部只经它引用）、`rows.ts` 行、`rowLayout.ts` 普通层次行引擎、`layered.ts` 分层总览、`overlay.ts` 依赖线另行走线、`frame.ts` 父模块框留白与共用件架、`routes.ts` 手工走线与方位（参与者、芯片、标签与线宽档）、`routing.ts` 跳线、走线、分轨与标签避让、`tiers.ts` 层带与环组框、`geometry.ts` 几何类型。elk 已退出（第二十六轮删 `graph.ts`）。几何检查器（`tests/layout/clarity/`）在三个项目所有层次上数五类问题，计数作回归（L30：主张、主张无代码事实、事实、对照四组，L59）。
- 布局同步（`state/sync/layout.ts`）用序号丢弃过期结果；依赖线变化只重走依赖线、不重排节点（见[视图状态与协调](./view-state.md)）。
- **边界角色**：普通层次的 `port` / `adapter` 不进行，布局后压在父模块框的上边 / 左边（`placeRims`，L14），边按框外边按需走线；分层总览里 port 压在带的上边、adapter 在带内最左一列。端口记号与表面点阵随 1-7 撤掉，布局不再为它们留位（L11、L13 修订，L20a② 作废）。

## 3. 数据结构

```ts
interface ProjectOptions {
  showBoundaries: boolean
  relationTypes?: readonly RelationType[]   // 为空表示不过滤
  currentOnly?: boolean                     // 隐藏 status: target
}

interface LevelView {
  mode: 'graph' | 'layered'
  parentId: string
  nodes: ViewNode[]          // role: module | boundary | layer | core | actor | shared | more（actor 带 actorKind；module 可带 core；sharedCount）
  edges: ViewEdge[]
  bands?: Band[]             // 仅 layered
  coreEdges?: ViewEdge[]     // 仅 layered，聚焦时显示
  shelf?: string[]           // 仅 graph：共用件架（O9）
  shelfEdges?: ViewEdge[]    // 共用件的边，悬停 / 选中一端时显示（O10）
  fold?: { id: string; members: string[]; expanded: boolean }  // 仅 graph：「+N」占位（O8）
  foldHint?: number          // 仅 graph：没有核心、普通超过 7 个时的提示数
  alias?: Record<string, string>  // 折叠成员 → 占位（viewNodeOf）
  undrawn?: { from: string; to: string; relationIds: string[] }[]   // 「+N 条未画」（L61）
  editEdges?: ViewEdge[]     // 草图里总是画出的被改动关系（X59），不进布局
}

interface ViewEdge {
  id: string                 // edgeId 规则，重新加载后不变
  kind: 'direct' | 'aggregate'
  from: string; to: string
  type: RelationType
  relationIds: string[]      // 条数 = relationIds.length
  mode: 'sync' | 'async' | 'mixed'
}

interface Band { layerId: string; order: number; coreModuleIds: string[]; hiddenCount: number; expanded?: number; shelf: string[] }

interface PositionedView {
  view: LevelView
  nodes: Map<string, Box>               // { x, y, w, h }
  edges: Map<string, EdgeRoute>         // { points, curve?, label? }
  coreEdges: Map<string, EdgeRoute>
  frame?: Box                           // 有参与者时内部结构的边界框
}
```

## 4. 接口

```ts
projectLevel(index: ModelIndex, parentId: string, opts?: ProjectOptions): LevelView
  // 层次不存在或被「只看现状」隐藏时抛错；调用方先用 nearestVisibleLevel 取合法层次
mapEndpoint(index, parentId, id): { kind: 'local' | 'external' | 'actor' | 'skip'; node?: string; exact?: boolean }
nearestVisibleLevel(index, levelId, opts): string
hierarchyKey(index: ModelIndex, id: string): number[]   // 每级两项：[是否非层, order 或描述顺序]
compareKeys(a: number[], b: number[]): number
lowestCommonAncestor(index: ModelIndex, a: string, b: string): string   // 最近公共祖先：定位关系（N3）与场景所在层次（S9）共用
edgeId(from: string, to: string, type: string): string
layoutView(view: LevelView, opts?: LayoutOptions, tiers?: LayoutTiers | null): Promise<PositionedView>
rowsFor(view: LevelView, tiers: LayoutTiers | null): LayoutRow[]            // 行（L55）
routeOverlay(positioned: PositionedView, links: OverlayLink[]): Map<string, EdgeRoute>   // 依赖线另行走线（L57）
contentBounds(pv: PositionedView): Box | null        // 画布适应时取内容外框
```
