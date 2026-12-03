/**
 * 视图状态：用户此刻在看什么，一个值（docs/architecture/view-state.md §1）。
 * 只经 transition() 改变；视角、选中与主语由它推出，不另存字段（回放中 selection 为空即选中进度所在的步骤 / 场景，ADR-0012；主语 LY-7）。
 */
import type { EditEffects, HeatKind, LevelView, ModelIndex, RelationType, ScenarioLevelView, ScenarioPlan, SketchTarget } from '@/model'

export type Selection =
  | { kind: 'module'; id: string }
  | { kind: 'relation'; id: string }
  /** 视图里的一条边（多为聚合边），ID 见 edgeId() */
  | { kind: 'edge'; id: string }
  | { kind: 'actor'; id: string }
  /** 源码文件，id 为相对源码根目录的路径（G16） */
  | { kind: 'file'; id: string }
  /** 代码依赖叠加线，id 为 `<依赖方模块>-><被依赖方模块>`（本层两端节点的模块 ID，K10） */
  | { kind: 'dep'; id: string }
  /** 时间耦合（耦合线），id 为 `<A>~<B>`（两端模块 ID 按字典序，J7） */
  | { kind: 'couple'; id: string }
  /** 端口（接口 ID，L13、V2）：结构视角单击端口记号选中，面板显示端口面板（K11） */
  | { kind: 'port'; id: string }
  /** 本层的环组（Y4 环编号，L42，第十四轮 F10）：单击环编号选中，环内的束画出，面板列成员与环内的依赖 */
  | { kind: 'cycle'; id: string }
  /** 层（ADR-0052，V2）：id 为层的全局键 `<父模块>/<层 ID>`（根的层为层 ID）；单击多成员层的带选中，面板为层面板 */
  | { kind: 'stratum'; id: string }
  /**
   * V18（ADR-0083）：当前层次两个视图节点之间全部种类的关系（一束），id 为 `<视图节点 ID>=><视图节点 ID>`（pairKey）；
   * 主张态 = 交互，事实态 = 依赖，对照态 = 两者。矩阵的汇总格、对照态的「一处」
   */
  | { kind: 'pair'; id: string }
  /** 第二十九轮（ADR-0099，15 §3.6；IA-86）：目标 `go:`、原则 `pr:`、结论 `cl:`、一次设计（履历事件）`ds:`——主语不随层次换（不进层次判定） */
  | { kind: 'goal'; id: string }
  | { kind: 'principle'; id: string }
  | { kind: 'conclusion'; id: string }
  | { kind: 'design'; id: string }

/** IA-86：原则类主语（不随层次清空；视图区换成「支撑 · 履历 · 核对」或「改了什么」） */
export const PRINCIPLE_KINDS = ['goal', 'principle', 'conclusion', 'design'] as const
export type PrincipleKind = (typeof PRINCIPLE_KINDS)[number]
export const isPrincipleSelection = (s: { kind: string } | null | undefined): s is { kind: PrincipleKind; id: string } =>
  !!s && (PRINCIPLE_KINDS as readonly string[]).includes(s.kind)

export interface Toggles {
  showBoundaries: boolean
  currentOnly: boolean
  relationTypes: RelationType[]
  /** 设计版本：在图上标出相对对比基线的变更 */
  showDiff: boolean
  /** 设计版本的对比基线：当前版本或上一轮 */
  compareTo: 'current' | 'previous'
  /** J5：热度角标——关 / 修改热度 / 缺陷热度（单选，缺省关，按项目记在本地） */
  heat: 'off' | HeatKind
  /** J5：时间耦合的波浪线（缺省关，按项目记在本地） */
  coupling: boolean
  /** O12：组装叠加线与组装根角标（缺省关，按项目记在本地，不进 URL） */
  assembly: boolean
}

export interface PlaybackState {
  scenarioId: string
  /** 播放头（帧 ID）；null = 停在开头（尚未开始）。只由用户移动，没有自动播放（R1） */
  frameId: string | null
  /** 分支点 ID → 已选选项 */
  choices: ReadonlyMap<string, number>
}

/**
 * V17（ADR-0083）：画布的三态——主张（描述里的交互，实线）、对照（看差异）、事实（代码依赖，虚线）。
 * 取代 LY-6 的「结构 | 交互」视角与 K9 的事实叠加开关；缺省主张，只存非缺省值（URL `v=c` / `v=f`）。
 */
export type Lens = 'claim' | 'contrast' | 'fact'
export const LENSES: readonly Lens[] = ['claim', 'contrast', 'fact']

export interface ViewState {
  /** 当前层次（父模块 ID）；未加载时为空串 */
  levelId: string
  selection: Selection | null
  /**
   * V19（ADR-0083）：统一的悬停通道——画布、树、时序图、矩阵、输入输出、面板都写这一个值；只是预览，不改主语、不进 URL。
   * 读的一方用 targetsOf 换成当前视图里的节点与边
   */
  hover: Selection | null
  toggles: Toggles
  /** 回放中的场景（LY-6）；null = 没有场景 */
  playback: PlaybackState | null
  /** V17：三态；缺省（undefined）= 主张，只存对照 / 事实。草图与没有代码事实的版本强制主张（lensAvailability） */
  lens?: Lens
  /** 草图画布（X7a，ADR-0025）：打开的草图版本的编辑目标——进入草图即编辑；与回放互斥，不进 URL。缺省（undefined）同 null */
  editing?: SketchTarget | null
  /** K15b（ADR-0037；第二十六轮修订，ADR-0083）：影响面查询——一次性，选中一变即去掉，切三态不清（transition 统一判定）；不进 URL。缺省（undefined）同 null =「不看」 */
  impactQuery?: ImpactQuery | null
  /**
   * IA-87（第二十九轮，M5 描边通道）：地图「按原则看」透镜——锚点 `pr:` / `cl:` / `go:`，或 `todo`（只看有核对的）；URL `lens=`。
   * 选中原则类主语时随之设为它（✕ 只关透镜、主语不变）；选中别的种类即清。缺省（undefined）同 null
   */
  plens?: string | null
  /** IA-88（E1、R1）：全局对比基线（提交短号或 tag）；URL `cmp=`。地图与支撑链同一个基线。缺省（undefined）同 null */
  cmp?: string | null
}

/** K15b：影响面查询——方向（影响面 = 传入、依赖面 = 传出、两者）；types 为「含只引类型」（缺省只看值依赖） */
export interface ImpactQuery {
  mode: 'in' | 'out' | 'both'
  types?: true
}

export type Query = Record<string, string | undefined>

export type ViewAction =
  /** 重新加载描述：previousPath 是旧模型中当前层次的路径（N5） */
  | { type: 'reloaded'; previousPath: readonly string[] }
  /** 按 URL 查询参数恢复（首次打开、后退 / 前进、分享链接） */
  | { type: 'restore'; query: Query }
  | { type: 'drill'; id: string }
  | { type: 'goTo'; id: string; select?: Selection | null }
  | { type: 'goUp' }
  | { type: 'select'; selection: Selection | null }
  | { type: 'revealRelation'; id: string }
  | { type: 'revealModule'; id: string }
  /** V19：统一悬停（null = 不悬停） */
  | { type: 'hover'; target: Selection | null }
  /** K15b：设定或撤掉影响面查询（null =「不看」）；三态都可设（看交互还是依赖跟随当前态），选中模块时生效 */
  | { type: 'queryImpact'; query: ImpactQuery | null }
  /** IA-87：设定 / 关掉「按原则看」透镜（null = 关） */
  | { type: 'setPrincipleLens'; anchor: string | null }
  /** IA-88：设定 / 退出对比基线（null = 退出）；进历史 */
  | { type: 'setCompare'; base: string | null }
  | { type: 'toggle'; patch: Partial<Toggles> }
  /** V17、V12：切三态（不退出场景、不清影响面查询；选中按 V12 映射）；进历史 */
  | { type: 'setLens'; lens: Lens; select?: Selection }
  | { type: 'openScenario'; id: string }
  | { type: 'closeScenario' }
  | { type: 'next' }
  | { type: 'prev' }
  /** 指向某一步；null = 回到开头 */
  | { type: 'seek'; frameId: string | null }
  | { type: 'chooseBranch'; pointId: string; option: number }
  /** X7a：进入草图画布（level 为当前张挂载点的层次：根挂载为系统根）/ 退出 */
  | { type: 'enterEdit'; target: SketchTarget; level: string }
  | { type: 'exitEdit' }
  /** X7h：一次编辑（或撤销 / 重做）的影响；previousPath 是编辑前当前层次的路径，level 是编辑后当前张的层次 */
  | { type: 'edited'; effects: EditEffects; previousPath: readonly string[]; level: string }
  /** X7h：下钻 / 面包屑返回切到另一张草图（level 为它的挂载点层次）；不进浏览器历史 */
  | { type: 'openSketch'; level: string }

export interface TransitionContext {
  index: ModelIndex
  /** 回放：打开的场景的回放计划、当前层次的舞台视图、回放路径在当前层次的投影 */
  plan?: ScenarioPlan | null
  levelView?: LevelView | null
  scenarioView?: ScenarioLevelView | null
  /** X7a：打开的版本是草图版本（设计的草图、持久草图），可进入编辑态 */
  editable?: boolean
  /** V12：本层这对节点（以两端的模块 ID 指明）之间有没有结构边（K14）；没有代码事实时不给，关系与视图边切到结构视角即清空 */
  structurePair?: (fromModule: string, toModule: string) => boolean
  /** V17：当前版本有没有代码事实（没有时对照、事实不可用）；不给时按「有」处理 */
  hasFacts?: boolean
}

export interface TransitionResult {
  state: ViewState
  /** 地址变化进不进浏览器历史（N10、R10） */
  history: 'push' | 'replace'
  /** V12：模式切换时映射不过去而被清空的选中（面板据此说明原因） */
  dropped?: Selection
  /** CV-5：被清空的原因（两端折进同一节点 / 一端不在本层） */
  droppedReason?: 'same-node' | 'off-level'
}

export const DEFAULT_TOGGLES = (relationTypes: readonly RelationType[]): Toggles => ({
  showBoundaries: true,
  currentOnly: false,
  relationTypes: [...relationTypes],
  showDiff: true,
  compareTo: 'current',
  heat: 'off',
  coupling: false,
  assembly: false,
})
