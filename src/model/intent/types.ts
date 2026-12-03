/**
 * 意图的数据类型与小谓词（X1–X6，docs/architecture/governance.md §4.4）：属于模型层的契约，呈现层、命令行与 MCP 直接引用。
 * 草图定义本身（SketchDef、SketchEntity）在 ../types.ts，与描述文件的形状放在一起。
 */
import type { IssueSeverity, ModelIndex, ModuleDef, RelationType, SketchDef, SketchEntity, SketchLifetime, SourceLoc } from '../types'

/** X9：设计的草图目录 designs/<设计>/sketches/ */
export const SKETCHES_DIR = 'sketches'

/** X1：草图文件——持久草图 intent/*.yaml 与设计的 sketches/<mount>.yaml；它们先于其他文件进入 Loader */
export const isSketchFile = (path: string): boolean => /(^|\/)intent\/[^/]+\.ya?ml$/.test(path) || /(^|\/)sketches\/[^/]+\.ya?ml$/.test(path)

/** X9：设计草图的文件名 = 挂载点 ID（根挂载为 root.yaml） */
export const sketchFileName = (mount: string): string => `${mount}.yaml`

/** X9：设计草图相对项目描述目录的路径 */
export const designSketchPath = (design: string, mount: string): string => `designs/${design}/${SKETCHES_DIR}/${sketchFileName(mount)}`

/** X9：设计草图文件名推出的挂载点（不是 sketches/<mount>.yaml 时为 undefined） */
export const mountOfSketchFile = (path: string): string | undefined => /(?:^|\/)sketches\/([^/]+)\.ya?ml$/.exec(path)?.[1]

/**
 * X6：人拥有的文件（04 §1 的拥有者表）——草图、架构规则、忽略清单、设计元信息、确认层。
 * 路径相对项目描述目录（含 designs/<设计>/…）。
 */
export const isOwnedFile = (path: string): boolean =>
  /^intent\/[^/]+\.ya?ml$/.test(path) ||
  /^designs\/[^/]+\/design\.ya?ml$/.test(path) ||
  /^designs\/[^/]+\/sketches\/[^/]+\.ya?ml$/.test(path) ||
  /^(rules|source-ignore|reviewed)\.ya?ml$/.test(path) ||
  // M34（第二十九轮）：原则目录人拥有、登记指纹（同骨架）
  /^principles\/(goals|principles)\.ya?ml$/.test(path) ||
  /^principles\/conclusions\/[^/]+\.ya?ml$/.test(path)

/** 核验的偏差种类（X4） */
export type SketchDeviationCode =
  | 'sketch.contradiction'
  | 'sketch.missing-module'
  | 'sketch.extra-child'
  | 'sketch.field'
  | 'sketch.missing-relation'
  | 'sketch.missing-interface'
  | 'sketch.interface-owner'
  | 'sketch.missing-implementer'
  | 'sketch.not-applied'
  | 'sketch.not-removed'
  /** SK-6（联调 48 C-3）：base→head 之间代码里新增、约定草图没覆盖的模块依赖（只在外部草图带 base 时出，warning） */
  | 'sketch.unplanned'

export type SketchSeverity = IssueSeverity | 'info'

/** 一条偏差（X4）：稳定键 `<种类>:<实体 ID>`，重新核验后不变 */
export interface SketchDeviation {
  key: string
  code: SketchDeviationCode
  severity: SketchSeverity
  /** 规则编号（02 §2.21） */
  rules: string[]
  message: string
  detail?: string
  /** 所在实体，供页面定位 */
  target: { modules?: string[]; relation?: string; interface?: string }
  /** 草图里的位置 */
  at?: SourceLoc
  /** 已认可（design.yaml 的 accepted）：提醒降为 info，不计入偏差数 */
  accepted?: { reason: string; at?: string }
}

/** 认可的偏差（X4）：记在 design.yaml 的 accepted */
export interface AcceptedDeviation {
  deviation: string
  reason: string
  at?: string
}

/**
 * 没核的草图关系（SK-5）：设计草图里待重连的（X16，pending）；外部草图里端点在版本和草图里都没有的（unknown-end，接入层列进 parseIssues）
 */
export interface SketchSkipped {
  relation: string
  reason: 'pending' | 'unknown-end'
  /** unknown-end：找不到的端点 */
  ends: string[]
  at?: SourceLoc
}

/** 一张草图对一个版本的核验结果（X4） */
export interface SketchCheck {
  /** 草图 ID */
  sketch: string
  /** X9：挂载点 */
  mount?: string
  /** 设计的草图：所属设计 */
  design?: string
  lifetime: 'persistent' | 'until-implemented'
  supersedes?: string
  deviations: SketchDeviation[]
  /** 未认可的偏差按严重度计数；info 为已认可或本就只提示的 */
  counts: { error: number; warning: number; info: number }
  /** 一致：零 error 且提醒都已认可——归档与晋升的前提（X3） */
  consistent: boolean
  /** SK-5：没核的关系（有才给） */
  skipped?: SketchSkipped[]
}

/** X3：归档判定 */
export interface ArchiveVerdict {
  /** 能否归档；不能时 reason 说明 */
  ok: boolean
  /** 结局：归档（until-implemented）或晋升（supersedes） */
  outcome: 'archive' | 'promote'
  reason?: string
  check: SketchCheck
}

/** X6：人拥有文件的指纹记录 governance/owned.json */
export interface OwnedRecord {
  updatedAt: string
  /** 路径（相对项目描述目录）→ SHA-1 */
  files: Record<string, string>
}

export const SKETCH_DEVIATION_LABELS: Record<SketchDeviationCode, string> = {
  'sketch.contradiction': '与持久草图矛盾',
  'sketch.missing-module': '草图的模块不存在',
  'sketch.extra-child': '封闭子树多出子模块',
  'sketch.field': '字段与草图不一致',
  'sketch.missing-relation': '草图的关系没有对应',
  'sketch.missing-interface': '草图的接口不存在',
  'sketch.interface-owner': '接口的提供方与草图不同',
  'sketch.missing-implementer': '草图声明的实现者没有',
  'sketch.not-applied': '血缘的来源仍在原处',
  'sketch.not-removed': '草图删掉的仍在',
  'sketch.unplanned': '约定外的新连线',
}

// ── 草图的编辑与校验（X7、X7a–X7i，ADR-0024）──

/** 编辑目标：设计的草图或持久草图（X7a） */
export type SketchTarget = { kind: 'design'; design: string } | { kind: 'persistent'; id: string }

/** X25：层的可改字段；值为空串表示去掉（名称不能去掉） */
export interface StratumPatch {
  name?: string
  asks?: string
  admits?: string
  abstraction?: string
  singular?: string
  /** 改层 ID（非根；成员的 stratum、同一父模块下其他层的 mayDependOn 跟着改） */
  newId?: string
}

/** 模块可改的字段（X7、P-1、P-2）；值为 undefined 表示删掉该字段 */
export type ModulePatch = Partial<Pick<ModuleDef, 'name' | 'responsibility' | 'kind' | 'codeRefs' | 'abstraction' | 'includes' | 'excludes' | 'role' | 'adrs'>>

/** X7b：一个设计的全部草图（文件里的与会话里推出的），按挂载点 */
export type SketchSet = Readonly<Record<string, SketchDef>>

/** 一个编辑操作 = 一次用户意图 = 撤销的一步（X7b、X7g）；可序列化，保存冲突后可重放（X7i） */
/** X23：关系的修饰——机制（via，空串为直接 = 去掉）、同步性（空串去掉）、拉取 */
export interface RelationModifiers {
  via?: string
  mode?: 'sync' | 'async' | ''
  pull?: boolean
}

export type EditOp =
  | { op: 'addLayer'; name: string; id?: string; at: number }
  | { op: 'reorderLayer'; id: string; to: number }
  | { op: 'setMayDependOn'; id: string; layers: string[] }
  | { op: 'addModule'; parent: string; name: string; id?: string; kind?: string }
  | { op: 'updateModule'; id: string; patch: ModulePatch }
  | { op: 'setClosed'; id: string; closed: boolean }
  /** DL-44：给框指定所在层（父模块在本草图声明了 strata；写进层的 members） */
  | { op: 'setStratum'; id: string; stratum: string }
  /** X25（ADR-0066）：分层操作族——按（父模块键, 层 ID）寻址，根写 root；根的层即模块（加层连成员模块一起建、删层用 remove） */
  | { op: 'addStratum'; parent: string; name: string; id?: string; at?: number; asks?: string; admits?: string; abstraction?: string; members?: string[] }
  | { op: 'updateStratum'; parent: string; id: string; patch: StratumPatch }
  | { op: 'removeStratum'; parent: string; id: string; moveTo?: string }
  | { op: 'reorderStratum'; parent: string; id: string; to: number }
  | { op: 'setStratumDeps'; parent: string; id: string; mayDependOn: string[] }
  | { op: 'moveModule'; id: string; parent: string; newId?: string }
  /** 父不变的移动：只改短名（X7d） */
  | { op: 'renameModule'; id: string; newId: string }
  | { op: 'removeModule'; id: string }
  /** X23：连线时选类型（四类）与机制（via 四形态）、异步（查询 / 委托）与拉取（流） */
  | ({ op: 'connect'; from: string; to: string; type: RelationType; description?: string; interface?: string; /** DL-2：恢复基线的关系时沿用基线的 ID（缺省按 X7c 生成） */ id?: string } & RelationModifiers)
  | { op: 'updateRelation'; id: string; patch: { type?: RelationType; description?: string; interface?: string } & RelationModifiers }
  | { op: 'removeRelation'; id: string }
  | { op: 'addInterface'; owner: string; name: string; signature?: string }
  | { op: 'updateInterface'; id: string; patch: { name?: string; signature?: string } }
  | { op: 'removeInterface'; id: string }
  /** X24：声明 / 撤销端口的实现者（写进草图接口的 implementedBy；从模块拖线到端口记号即声明） */
  | { op: 'implement'; interface: string; module: string; remove?: boolean }
  | { op: 'setMeta'; patch: { lifetime?: SketchLifetime; supersedes?: string | null } }
  /** X10：挂载点模块对内的原则（根挂载不用） */
  | { op: 'setAbstraction'; text: string }
  /** X19、X22：把外部模块放上画布作为待连端点（会话里的占位，位置按所属层排布；保存时去掉，没有关系的提示丢弃） */
  | { op: 'addReference'; id: string }
  /** X19：删引用节点 = 删以它为端点的关系与它的位置 */
  | { op: 'removeReference'; id: string }

/**
 * X7b、X7d、X7j、X7k：设计级的编辑操作——输入输出为一个设计的全部草图，一个操作可以改多张（ADR-0025）。
 * 单张草图上的操作带 sketch（挂载点）；合并 / 拆分 / 降级 / 升级 / 移入 / 改 ID / 删除带跨草图的级联（X12、X7e）。
 * ID 可给完整 ID 或短名（短名时补挂载点前缀，X7c）。
 */
export type DesignEditOp =
  | { op: 'edit'; sketch: string; edit: EditOp }
  | { op: 'merge'; sketch: string; ids: string[]; name: string; id: string; kind?: string }
  | { op: 'split'; sketch: string; id: string; parts: { name: string; id: string }[] }
  | { op: 'demote'; sketch: string; id: string; target: string }
  | { op: 'promote'; sketch: string; id: string }
  | { op: 'moveIn'; id: string; layer: string }
  /** X27（ADR-0066）：搬到任意父模块下（换父、换张）；newId 为新短名（缺省沿用原短名） */
  | { op: 'move'; sketch: string; id: string; parent: string; newId?: string }
  | { op: 'rename'; sketch: string; id: string; newId: string }
  | { op: 'remove'; sketch: string; id: string }
  /**
   * DL-2：恢复到基线——删掉设计里的这些模块（级联同 remove），把这些基线模块按底稿（X18）放回它们在基线里的那一层（草图不在会话里时按 X18 推出），
   * 连同底稿里两端都在的关系；位置取被删模块的重心。撤回一项的逆向操作用它表示合并、拆分、移动、删除的恢复。
   */
  | { op: 'restore'; remove: { sketch: string; id: string }[]; restore: string[] }
  /**
   * DL-1：按轮快照恢复——把这些模块与关系恢复成快照里的样子（快照里没有的删掉），位置一并恢复；之后没有挂载点的草图删掉、快照里挂在恢复回来的模块上的草图放回。
   * 撤回更早一轮用它；快照只带被恢复的那几张草图。
   */
  | { op: 'restoreEntities'; snapshot: SketchSet; modules: string[]; relations: string[] }

/** 设计级编辑的影响：涉及哪几张草图（设计级撤销的一步记它们，X7g）、改了挂载点的草图（写回层据此改文件名，X12）、删掉的草图 */
export interface DesignEditEffects extends EditEffects {
  /** 改动过的草图（操作后的挂载点） */
  sketches: string[]
  /** 挂载点改了的草图：旧挂载点 → 新挂载点 */
  renamedSketches: [from: string, to: string][]
  /** 删掉的草图（挂载点） */
  removedSketches: string[]
  /** 新出现的草图（推出的或新建的） */
  createdSketches: string[]
}

export type DesignEditResult =
  | { ok: true; design: SketchSet; effects: DesignEditEffects }
  | { ok: false; code: EditRejectCode; reason: string }

/** 设计级编辑的上下文 */
export interface DesignEditContext {
  /** 设计 ID（新出现的草图的 ID） */
  design: string
  /** 持久草图 */
  persistent: readonly SketchEntity[]
  /** 设计的基线：血缘闭包（模块是否基线 ID）与推出下一层草图用；没有时把没写 from 的模块都当作基线模块 */
  baseline?: ModelIndex | null
}

/** 编辑的影响：供选中跟随（X7h）与二次确认的提示（X7d、X7e） */
export interface EditEffects {
  created: string[]
  renamed: [from: string, to: string][]
  removed: string[]
}

export type EditRejectCode = 'not-found' | 'id-taken' | 'id-prefix' | 'id-format' | 'duplicate-relation' | 'ancestor' | 'persistent' | 'invalid' | 'root-only' | 'too-few'

export type EditResult = { ok: true; sketch: SketchDef; effects: EditEffects } | { ok: false; code: EditRejectCode; reason: string }

/** 编辑的上下文：持久草图（引用范围与「设计草图不能动持久草图的实体」） */
export interface EditContext {
  persistent: readonly SketchEntity[]
  /** 编辑的是设计的草图（false：编辑的是持久草图本身） */
  designSketch: boolean
  /** X19：范围外可引用的模块（基线、当前版本或设计的其他草图里有的）；不给时只认本草图与持久草图 */
  known?: (id: string) => boolean
  /** X58（ADR-0089）：基线里模块所在父模块下这条带的成员次序（撤回换带、拖回原带按它插回）；不给或基线没有时排带尾 */
  strataBase?: (id: string, stratum: string) => readonly string[] | undefined
}

/** 移动前的影响预览（X7d） */
export interface IdImpact {
  renamed: [from: string, to: string][]
  /** 草图内改写的引用条数（关系两端、接口 owner、closed、mayDependOn） */
  references: number
  /** 当前版本里仍引用旧 ID 的实体（AI 生成） */
  outside: { modules: number; relations: number; interfaces: number; messages: number }
  rejected?: string
}

export type SketchValidationCode =
  | 'sketch.schema'
  | 'sketch.id'
  | 'sketch.id-dup'
  | 'sketch.id-prefix'
  | 'sketch.mount'
  | 'sketch.file'
  | 'sketch.nested'
  | 'sketch.parent'
  | 'sketch.scope'
  | 'sketch.name'
  | 'sketch.ref'
  | 'sketch.ref-moved'
  | 'sketch.ancestor'
  | 'sketch.layer-cycle'
  | 'sketch.stratum'
  | 'sketch.contradiction'
  | 'sketch.pending'
  | 'sketch.over-seven'
  | 'sketch.empty'
  /** X23：关系类型不是四类（迁移期的 calls 除外）、mode / pull 用在不对的类型上 */
  | 'sketch.relation-type'
  /** X23：via 不合四形态（旧的平铺取值只提示） */
  | 'sketch.via'
  /** X23：迁移期的 calls——「待分类」，只提示 */
  | 'sketch.unclassified'
  /** X61（O4，第二十八轮 1a）：同一个关系 ID 在设计的另一张草图里指一条不同的边（两端或类型不同） */
  | 'sketch.relation-id-conflict'
  /** O4（同上）：同一对端点、同一类型的边在设计里画了不止一条（ID 不同） */
  | 'sketch.duplicate-relation'

/**
 * X14 两级：error 为格式错误（拦保存）；warning 为语义提示（不拦保存，拦「保存并交给 AI」与定稿）；
 * hint 只提示、不进两级（超七 X13、没写职责）。
 */
export type SketchValidationSeverity = 'error' | 'warning' | 'hint'

export interface SketchValidationIssue {
  severity: SketchValidationSeverity
  code: SketchValidationCode
  message: string
  /** 定位到实体（P-6） */
  target: { module?: string; relation?: string; interface?: string }
  /** 草图里的位置，如 sketch.modules.2.children.0 */
  path?: string
}

/** 草图本身的校验结果（X7f、X14）：ok = 没有 error，能保存；ready = 也没有 warning，能交给 AI 与定稿 */
export interface SketchValidation {
  ok: boolean
  ready: boolean
  errors: SketchValidationIssue[]
  warnings: SketchValidationIssue[]
  hints: SketchValidationIssue[]
  /** 三者合在一起（error、warning、hint 的顺序） */
  issues: SketchValidationIssue[]
  /** X16：待重连的关系 */
  pending: string[]
}

/**
 * DL-21a：草图里 updateModule 的 patch 收的字段（编辑操作族的契约）。放在类型契约里，
 * 让对话的提示词（model.review.dialogue，只许依赖契约）与操作的形状校验（changes/ops.ts）共用一张表
 */
export const SKETCH_PATCH_KEYS: readonly string[] = ['name', 'responsibility', 'kind', 'codeRefs', 'abstraction', 'includes', 'excludes', 'role', 'adrs']
