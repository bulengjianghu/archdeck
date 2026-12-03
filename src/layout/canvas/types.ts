/** 画布场景的对外类型（ADR-0013）：与 Vue Flow 的节点、边同形，经 src/layout/canvas.ts 再导出 */
import type { EditHalo, EditMarks } from './editMarks'
import type {
  ActorEntity,
  Bundle,
  Carrier,
  DepForm,
  DepTier,
  ElementEdge,
  ElementKind,
  GovernanceReport,
  LevelContrast,
  Impact,
  ModuleMetrics,
  StabilityBand,
  TaskNodeMark,
  StructureView,
  AssemblyOverlay,
  ActorKind,
  DepOverlay,
  EdgeFact,
  HeatKind,
  LevelEvolution,
  LevelFacts,
  ModelDiff,
  ModelIndex,
  ModuleEntity,
  NodeHeat,
  ScenarioLevelView,
  ViewEdge,
} from '@/model'
import type { Box, EdgeRoute, Point, PositionedView } from '../layout'
import type { StageOverlay, StaticMode, TempLine } from '../stage'
import type { RestMark } from './marks'
import type { LayerStatus } from '../tiers'
import type { PillSegment } from '../layout'
import type { ContrastLook, ContrastSegment, WeakDetail } from './contrast'

/** 画布节点的公共数据 */
export interface NodeData {
  /** C8、X56（线 H，ADR-0089）：草图里的改动晕与徽标（新 / 改 / 移）；浏览时不给 */
  edit?: { halo: EditHalo; badge: string }
  moduleId: string
  name: string
  module?: ModuleEntity
  childCount: number
  selected: boolean
  /** 结构视角有聚焦对象（悬停 / 选中）时，与它无关的节点变淡；回放按舞台显示 */
  dim: boolean
  /** 边界节点：外部模块所在路径 */
  path?: string
  /**
   * L58、L60（ADR-0086）：框外芯片——相对当前框的层序（上层 / 同层 / 下层，参与者不给）与量感：入（进当前框）、出（出当前框）、
   * 本体入 / 出（写在父模块本身的交互，1-7b）；只给非零的
   */
  /** background：事实态，条数是主张的交互，芯片只写「主张背景」（原型 11 号，审核 I4） */
  chip?: { side?: 'above' | 'same' | 'below'; inbound?: number; outbound?: number; bodyIn?: number; bodyOut?: number; background?: true }
  /** 带（层）专用 */
  /** 带：members 为这条带里的模块数（露出的、折叠的与共用件，原型「5 个模块」）；root 为根层的带（带名一行在上沿，原型 13 号） */
  band?: {
    abstraction?: string
    asks?: string
    admits?: string
    mayDependOn: string[]
    hiddenCount: number
    status?: LayerStatus
    inner?: number
    members?: number
    root?: boolean
    /** 带里没有块（单成员层的成员是叶子）：带名用整条带宽写全 */
    empty?: boolean
  }
  /** +N 占位块 */
  hiddenCount?: number
  /** O6：带内 +N 临时展开后，展开出来的模块数（占位块变为「收起」） */
  expanded?: number
  /** 设计版本：本模块相对对比基线新增或修改 */
  change?: 'added' | 'changed'
  /** 设计版本：涉及其子树或相关关系的变更条数 */
  touched?: number
  /** 外部参与者节点 */
  actor?: ActorEntity
  actorKind?: ActorKind
  /** 回放：步骤序号（结构图上的序号标记） */
  steps?: { n: number; frameId: string; current: boolean; muted?: boolean }[]
  /** 回放：分支点某个选项的预览 */
  preview?: { pointId: string; option: number; label: string }
  /** Y4：本层环的编号 */
  cycle?: number
  /** L42：所在的环组被选中（sel=y:<环编号>） */
  cycleSelected?: boolean
  /** ADR-0027：普通层次的核心模块（大块） */
  core?: boolean
  /** L14：边界角色记号（port 对外端口、adapter 适配器） */
  rim?: 'port' | 'adapter'
  /** O12：组装根角标（组装开关开启、本节点含组装根时） */
  assemblyRoot?: number
  /** L37：静息态超出上限、此刻收起的注记（悬停或选中该节点时为空） */
  restHidden?: readonly RestMark[]
  /** O11：本层框（父模块框、分层总览的带）常驻计数「共用件 N · 折叠 M」 */
  counts?: { shared: number; folded: number }
  /** O9：共用件架在本框 / 带内的纵向位置（相对框顶，px），画「共用件」字样 */
  shelfAt?: number
  /** O8：普通层次的「+N」占位（双击无动作；分层总览的占位双击下钻到层） */
  graphFold?: boolean
  /** 裁决 31、V21（ADR-0087）：对照态「内 N」——这个子模块子树内部的差异条数（无承载、缺段、未解释、新违规），点它下钻 */
  innerDiff?: number
  /** J5：热度角标（右下角三档色块）：档位、种类、热度值与次数 */
  heat?: NodeHeat & { kind: HeatKind }
  /**
   * L17 修订（ADR-0086，27 1.15）：不稳定度三档色条——对照 / 事实态「显示」里的可选叠加（缺省关）；节点上不再写「入 · 出」「表面 W」，
   * 入出挪到矩阵行列合计与面板「结构」一节
   */
  stability?: { band: StabilityBand; instability: number | null; ca: number; ce: number }
  /** K15b：结构视角查询影响面时，本节点在影响面（传入）/ 依赖面（传出）里的方向与最短距离；K15d：可能波及（possible）时标浅一档 */
  impact?: { direction: 'in' | 'out' | 'both'; distance: number; inCycle: boolean; possible?: true }
  /** K15：影响面的中心（选中的模块所在的节点） */
  impactSelf?: boolean
  /** L29：层带（层号与读法）或环组框（Y4 编号） */
  /** offset：层号文字离带左沿的距离（L30，避开节点与内部边） */
  tierBand?: { kind: 'band' | 'group'; label: string; offset?: number }
  /** ADR-0091（L69，D6）：选中按层收束时节点右上角的 ×n——和选中节点之间的关系条数 */
  bundleCount?: number
  /** ADR-0091（L68）：收成一束的带里相关的模块亮起 */
  bundleLit?: boolean
  /** TV-8（任务视角，契约 X2 §2.3）：本节点子树里的约定、实际改到的文件数、偏离与违规条数 */
  task?: TaskNodeMark
}

/** L16、K14：结构边的形态——使用、组装、子类、端口实现（第八轮按形态，A2）；没有代码事实时的允许边（U16） */
export type DepEdgeKind = DepForm | 'allowed'

/** U15：违规红晕三档——新增或无基线（红晕）、已知（淡红晕）、已豁免（灰描边）；共享通道（L18） */
export type DepViolation = 'new' | 'known' | 'allowed'

/** L16：结构边（依赖边）的画法——结构视图私有的编码（UML 类图惯例），与交互边的 L10 互不相干 */
export interface DepEdgeLook {
  kind: DepEdgeKind
  /** 依赖边的档（K14）：交互使用深、值使用中、只引类型浅（明度） */
  tier?: DepTier
  /** 两端节点对应的模块 ID：选中落到 `sel=d:<fromModule>-><toModule>`（K10） */
  fromModule: string
  toModule: string
  /** 线宽的条数（共享通道「聚合条数」三档，L18）：束为束内元素级边条数（T0 裁决 1）；元素级边与允许边为 1 */
  deps: number
  /** 文件依赖条数（只进悬停与面板） */
  files?: number
  /** L21①：束内出现的形态（不止一种时束上加「×N 元素」角标） */
  forms?: DepForm[]
  /** L21①：「×N 元素」的 N（束内元素级边条数）；形态只有一种时不给 */
  elements?: number
  /** C6：元素级边接到的元素（越过入口、整模块为空） */
  element?: { name: string; kind: ElementKind }
  /** C3：越过入口（深层导入），接到节点本体并带记号 */
  bypass?: boolean
  /** C6：散开的束里接到节点本体的其余元素级边合成的一条（「×N 其余」） */
  rest?: boolean
  /** L22：承载叠加的一段（交互视角选中交互时临时画出并高亮） */
  carrier?: boolean
  violation?: DepViolation
  /** K17：未解释（K7 同口径） */
  unexplained?: boolean
  /** U17：逆稳定——两端的 I */
  against?: { from: number; to: number }
  /** F10、L42：向上——依赖违背算出的层（依赖方在被依赖方之下） */
  upward?: true
  /** L43（F11）：逐条的例外（L0）——画得最醒目（深色、线宽加半档）；其余为骨架（安静） */
  exception?: true
  /** 悬停说明：种类与档、条数、覆盖、规则判定 */
  /**
   * ADR-0091 L71（审核 F3）：事实态的收束——这条线是选中模块到另一个层模块的一束（≥ 2 个模块）：模块依赖条数、模块数、成员节点、选中键 b:
   */
  bundle?: { count: number; modules: number; members: string[]; pair: string }
  title: string
}

/** K9：事实状态——已证实或没有代码事实 / 未证实或部分证实 / 代码有描述无；不进线型（L10、ADR-0035），未证实写在标签位（L26） */
export type FactState = 'confirmed' | 'unconfirmed' | 'undescribed'

/** L10：箭头——同步实心、异步空心 */
export type EdgeArrow = 'closed' | 'open'

export interface RouteEdgeData {
  /** C8、X59（线 H）：草图里被改动的关系的改动晕；束里有因换带变了归类的关系时的注记「含换带 N」 */
  editHalo?: EditHalo
  editNote?: string
  route: EdgeRoute
  edge: ViewEdge
  /** L26：标签位——×N、把手与词表里的异常和修饰（` · ` 连接，含「+k」）；回放走过的边不标条数 */
  label: string
  /** L26②（ADR-0041）：标签位的段——异常段（警示色）在前、修饰段（中性）在后；不给时整串 label 为一段，按 warn 着色 */
  segments?: PillSegment[]
  /** 有标签：画成带边框的 pill（L26） */
  pill?: boolean
  /** 标签含异常（违规 / 向上 / 未证实 / 未解释 / 缺段 / 未建模）：有警示色的段 */
  warn?: boolean
  factState: FactState
  arrow: EdgeArrow
  /** 线宽档位：聚合条数 1 / 2–4 / ≥5 */
  weight: 1 | 2 | 3
  /** L12：边上有一条经端口（via: port:）的关系——目标端画插座记号 */
  port?: boolean
  /** L24：边上有经回调（via: channel:callback）的关系——标签位写「回调」 */
  callback?: boolean
  /** L24：经回调关系配对的正向关系 ID（悬停时这些关系所在的边减一档高亮，L25） */
  callbackPairs?: string[]
  /** 选中：强调色窄晕，不改线宽 */
  selected: boolean
  /** L25：鼠标悬停——衬边 + 投影、线加粗、提到最上层（画布局部状态，GraphCanvas 叠加） */
  hovered?: boolean
  /** F4（第二十九轮）：标签沿线找不到空位，收进悬停——只在悬停或选中这条线时写出来（不占位） */
  labelFolded?: true
  /** L24、L25：悬停回调边时它配对的正向边——减一档（只垫衬边） */
  hoverPair?: boolean
  dim: boolean
  /** 核心跨层边，只在悬停/选中时出现 */
  core?: boolean
  /** O10：共用件的边，只在悬停/选中一端时出现 */
  shelf?: boolean
  /** 设计版本：边包含新增或修改的关系 */
  change?: 'added' | 'changed'
  /** 回放：当前消息、走过、分支预览、时序图悬停预览 */
  play?: 'current' | 'walked' | 'preview' | 'hover'
  /** R15：选中步骤时，不属于选中 / 配对消息的走过的边淡为灰色 */
  muted?: boolean
  /** 当前消息与边的箭头方向相反（P10） */
  flowReverse?: boolean
  /** 本层没有视图边时的临时线：经由上层关系（P15）/ 结构中未建模（P11）；代码依赖叠加线（K9）；时间耦合的波浪线（J5） */
  temp?: TempLine['kind'] | 'code' | 'assembly' | 'carried' | 'chain'
  /** 悬停说明（D8：交互束内修饰不一致时列出各条；L22：缺段的说明） */
  title?: string
  /** L23（ADR-0041）：交互束内同步与异步不一致（标签位加「混合」，L26）；via 不一致由机制标签表达（L35） */
  mixed?: boolean
  /** K9：关系边的证实 */
  fact?: EdgeFact
  /** K9：边含违规 */
  violated?: boolean
  /** L11：本边水平段上的跳线点（与其他可见折线边的交叉） */
  jumps?: Point[]
  /** K9：代码依赖叠加线的内容 */
  overlay?: DepOverlay
  /** O12：组装叠加线的内容 */
  assembly?: AssemblyOverlay
  /**
   * V21（ADR-0087）：对照态的交互线——样子（安静 / 空心 / 缺段断口 / 差异 / 不判定灰显）、同方向违规的光晕档（新的红色光晕，已登记的不加光晕）、所在的处
   */
  lens?: { look: ContrastLook; violation?: 'new' | 'known'; place?: string }
  /** ADR-0091（L70）：收束的束或散开的一根——悬停时只给这些成员节点描黄（不加线），选中键 b: */
  bundleMembers?: string[]
  /** ADR-0091（L68）：收成一束（落在带边、标「×N · k 个模块」） */
  bundleCollapsed?: true
  /** V21、V22、V23：带色调的标签段（对照态的线、依赖差异线、承载链、芯片聚合）；有它时 EdgePill 按色调画，label 为整串 */
  tones?: ContrastSegment[]
  /** V22：对照态的依赖差异线（同方向没有交互线的未解释 / 违规依赖）：选中落到第一条模块依赖（d:） */
  contrastDep?: { deps: string[]; undescribed: number; violations: number; knownViolations: number; place: string }
  /** V23：承载链的一段（中性深灰，裁决 35）：第几段（①②…）与状态；缺段画成带文字的断口 */
  chain?: { no: number; state: 'complete' | 'module-level' | 'missing' }
  /** 不是线的标记（画在边层）：框外芯片的差异聚合（原型 12 号⑤）、承载链的第三个节点（V23，框边临时区或框外） */
  mark?:
    | { kind: 'chip'; at: Point; place?: string }
    | { kind: 'third'; box: Box; name: string; role: string }
    | { kind: 'future'; at: Point; steps: { n: number; frameId: string }[] }
    /** 审核 I4、原型 11 号⑦：事实态框边的「到上级 · N 条」入口——本层子模块指向上级（父模块本体及其祖先）的依赖，单击选中第一条 */
    | { kind: 'up'; at: Point; deps: string[] }
  /** 原型 1 号（ADR-0087）：带到带合成的一束里种类不止一种——线色为混合灰 */
  mixedKinds?: true
  /** 2-4、裁决 23（ADR-0087）：场景的后续步——这条边上还没走到的步骤；画成淡实线（不用虚线），步号空心 */
  future?: number[]
  /** L15、L16：结构视角的结构边（依赖边）；有它时由 DepEdge 按结构视图的编码画 */
  dep?: DepEdgeLook
}

export type CanvasNodeType = 'frame' | 'tier' | 'module' | 'boundary' | 'band' | 'core' | 'more' | 'shared' | 'actor' | 'step' | 'preview'

/** 与 Vue Flow 的节点同形 */
export interface CanvasNode {
  id: string
  type: CanvasNodeType
  position: { x: number; y: number }
  data: NodeData
  zIndex: number
  width: number
  height: number
  style: { width: string; height: string; pointerEvents?: 'none' }
  selectable: false
  /** 编辑态下模块与带可拖动（移动、排序）、可连线（X7） */
  draggable: boolean
  connectable: boolean
  class?: string
}

/** 与 Vue Flow 的边同形；箭头由 RouteEdge 按 data.arrow 自画（L10）；结构边（type 'dep'）由 DepEdge 按 data.dep 画（L16） */
export interface CanvasEdge {
  id: string
  source: string
  target: string
  type: 'route' | 'dep' | 'mark'
  zIndex: number
  data: RouteEdgeData
}

export interface CanvasInput {
  /** C8（线 H，ADR-0089）：草图的编辑记号；浏览时不给 */
  edit?: EditMarks | null
  positioned: PositionedView | null
  index: ModelIndex | null
  selection: { kind: string; id: string } | null
  /** 悬停：视图节点 ID，或 `step:<帧 ID>`（悬停时序图消息） */
  hover: string | null
  /** 回放的舞台叠加；结构视角为 null */
  stage: StageOverlay | null
  scenarioView: ScenarioLevelView | null
  /** 选中突出：选中步骤所在的可见消息与配对消息（R15、R16）；选中的不是步骤时 selected 为 null */
  emphasis: { selected: number | null; paired: ReadonlySet<number> } | null
  /** 参与本场景的舞台节点（V5） */
  participants: ReadonlyMap<string, 'path' | 'other'>
  /** 交互关系显示方式与「在画布上显示」的节点（V8、V9） */
  mode: StaticMode
  reveal: readonly string[]
  /** 设计版本且开启「标出变更」时的差异；否则为 null */
  diff: ModelDiff | null
  /** G14：选中文件在本层投影的节点 */
  fileHits: ReadonlySet<string> | null
  /** 停在分支点时的分支点 ID（分支预览用） */
  branchPointId: string | null
  /** K9、Y4：结构视角下开启「代码事实」时的本层投影；否则为 null */
  facts?: LevelFacts | null
  /** J5：结构视角下开启热度或时间耦合时的本层投影；否则为 null */
  evolution?: LevelEvolution | null
  /** O12：结构视角下开启「组装」时的组装叠加线；否则为空 */
  assembly?: readonly AssemblyOverlay[] | null
  /** O12：本层节点 ID → 落在它上面的组装根个数（「组装根」角标）；开关关闭时为空 */
  assemblyRoots?: ReadonlyMap<string, number> | null
  /** L62（ADR-0086）：根层层带头「层内 N」——带视图节点 ID → 矩阵对角的条数（facts.bandInner）；不给时不写 */
  bandInner?: ReadonlyMap<string, number> | null
  /** L36：声明的层（分层总览的带）的状态记号，按层模块的确认状态（Z3）；不给时不画 */
  layerStatus?: ReadonlyMap<string, LayerStatus> | null
  /** ADR-0031：结构视角的输入；交互视角与回放为 null（照交互图画） */
  structure?: StructureInput | null
  /** K22、L26（ADR-0041）：本层向上、又有不是控制反转的关系的视图边 → 这些关系（标签位写「向上」）；结构视角不给 */
  upward?: ReadonlyMap<string, readonly string[]> | null
  /** L22、V23：选中一条交互（主张、对照态）或场景当前步（对照、事实态）时它的承载（不判定或没有代码事实时为 null） */
  carrier?: Carrier | null
  /** V17（ADR-0083）：三态；缺省主张。回放中仍按交互画（舞台），对照 / 事实态只多当前步的承载链（裁决 26） */
  lens?: 'claim' | 'contrast' | 'fact'
  /** 审核 M3（ADR-0091）：选中一束（b:）之前聚焦的模块（画布记着上一次选中的模块）；两端都能聚焦时以它为聚焦端。没有为 null */
  bundleFocus?: string | null
  /** V20–V22（ADR-0087）：对照态的对照结果（facts.contrast，四处同源）、它用的治理报告与弱承载细分开关；画布场景在（带到带合束后的）视图上算线集合；其余态为 null */
  contrast?: { result: LevelContrast; report: Pick<GovernanceReport, 'violations' | 'moduleDeps'>; weak: WeakDetail } | null
  /**
   * L22 修订（ADR-0087）：模块依赖 → 承载链命中它的交互（K20，facts.contrast.deps 的 carries）。对照 / 事实态选中一条依赖时按它反查撑着的交互（不是按覆盖关系 K17）
   */
  depCarries?: ReadonlyMap<string, { carries: readonly string[] }> | null
  /** V12、C3：选中的一处（b:<from>=><to>）；没有为 null */
  pair?: string | null
  /**
   * 27 U、裁决 8③（ADR-0087）：主张、对照态节点上的影响面（K15b 的查询结果——主张态按交互、对照态按依赖，facts.queried）与对照态可选的不稳定度色条；
   * 事实态这些在 structure 里给；回放不给
   */
  lensMarks?: { impact: Impact | null; impactMode: 'in' | 'out' | 'both'; metrics: ReadonlyMap<string, ModuleMetrics> | null; stability: boolean } | null
  /**
   * V21⑱（审核 S1、I2）：二级图（矩阵、输入输出、面板）的悬停与选中在本层的联动目标（DeskState 的 linkTargets 算，同一份映射）——
   * `focus` 保持一跳与选中样子的节点（选中端口时的所属模块），`pairs` 本层的束 `<视图节点>=><视图节点>`：
   * 画着的加光晕（悬停黄、选中强调色），没画的临时画出来。回放不用
   */
  link?: { hover: CanvasLink | null; select: CanvasLink | null } | null
  /** TV-8：任务视角的节点标记（desk.task.nodeMarks）；不是任务视角为 null */
  task?: ReadonlyMap<string, TaskNodeMark> | null
}

export interface CanvasLink {
  focus: string | null
  pairs: readonly string[]
}

/**
 * B1–B4、C6：结构视角画布要画的束（desk.facts.structureDisplay 的结果；同形，Layout 不依赖视图状态层的类型）
 */
export interface StructureDisplayInput {
  shown: readonly Bundle[]
  elementEdges: readonly ElementEdge[]
  hidden: { type: number; value: number; covered: number; cross: number; reducible?: number; cycle?: number }
  /** L42（F9）：依赖方节点 → 静息态没画出来的可推出束 */
  direct?: ReadonlyMap<string, readonly Bundle[]>
  /** L42（F10）：环编号 → 环内静息态收起的束数 */
  cycleHidden?: ReadonlyMap<number, number>
  /** F10：依赖违背算出的层（「向上」）的束 */
  upward?: ReadonlySet<string>
  cross: ReadonlyMap<string, { in: number; out: number }>
  reach: ReadonlyMap<string, 'sibling' | 'cross' | 'outer'>
  anomalies: ReadonlySet<string>
  focus: { bundle: string; nodes: readonly [string, string] | string[]; bundles: ReadonlySet<string>; deps?: readonly string[] } | null
  expanded: ReadonlyMap<string, ReadonlySet<string> | null>
}

/** 结构视角（ADR-0031）画什么：本层结构视图与显示偏好、指标、影响面、本层的环 */
export interface StructureInput {
  /** 本层的结构边（有代码事实）或允许依赖图（U16）；代码事实还在读取时为 null（不画边，画布角说明） */
  view: StructureView | null
  /** B1–B4、C6：按显示偏好过滤后的束、收起计数、跨界折叠、聚焦与展开（desk.facts.structureDisplay）；没有代码事实时为 null */
  display?: StructureDisplayInput | null
  /** Codex 审核第 4 条：选中依赖（d:）的成员（desk.facts.depSelection，与面板反查同一个函数）；本层没有画它的束时据此临时画出当前线 */
  pick?: { deps: readonly string[] } | null
  /** L15：只引类型的依赖边是否画出（缺省收起，显示偏好 typeOnly）；展开后的元素级边同样随它（T0 裁决 11） */
  typeOnly: boolean
  /** B1：只看交互使用（展开后的元素级边同样随它） */
  invokesOnly?: boolean
  /** B4：只看未解释（跨界折叠的目标清单与计数同口径） */
  uncoveredOnly?: boolean
  /** L17：各模块的 Ca / Ce / I（没有代码事实时为 null）；节点上只用来画可选的不稳定度色条（stability） */
  metrics: ReadonlyMap<string, ModuleMetrics> | null
  /** L17 修订（ADR-0086）：「显示」里打开了不稳定度色条（缺省关） */
  stability?: boolean
  /** K15b：面板显式查询的影响面（全系统，视图状态 impactQuery）；不看、没有选中模块或没有代码事实时为 null */
  impact: Impact | null
  /** K15b：查询的方向——影响面（传入）、依赖面（传出）或两者；impact 为 null 时不用 */
  impactMode: 'in' | 'out' | 'both'
  /** Y4：本层的环（节点 → 编号），结构视角常显 */
  cycles: ReadonlyMap<string, number> | null
  /** O13③：分层总览中核心模块的跨层依赖（聚焦核心模块时画）要用的模块依赖与违规；没有代码事实时为 null */
  report?: Pick<GovernanceReport, 'moduleDeps' | 'violations' | 'nested'> | null
  /** 画布角的说明（没有代码事实、正在读取） */
  note?: string | null
}

export interface CanvasScene {
  nodes: CanvasNode[]
  edges: CanvasEdge[]
  /**
   * 结构视角：画布角的留痕与说明——只看交互使用时收起的值使用（B1）、只看未解释时收起的已解释（B4），没有代码事实时的说明（U16）；其余视角不给。
   * 第二十六轮（ADR-0086，27 P）：只引类型、另直连、环内、框外代码依赖、时间耦合的计数不再占画布角，去处见 ADR-0086「撤掉 → 去处」
   */
  structure?: { valueHidden: number; coveredHidden: number; note: string | null }
  /** V5：回放隐藏了静态内容时只按这些节点适应画布；否则为 null（取全部内容） */
  visibleIds: Set<string> | null
  /** V21⑱：统一悬停经联动目标落到的画布边（加黄色悬停光晕）；没有为空 */
  hoverEdges?: string[]
}
