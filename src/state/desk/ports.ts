/**
 * DeskState 的接线端口（ADR-0052）：写入口与派生按这些形状读写外界，同步适配器（state/sync/）实现它们。
 * 端口归协调者 state.desk 自己：子模块经协调者接线，派生与写入口不依赖同步适配器（DeskState 的分层：同步适配器 → 写入口 → 派生）。只有类型。
 */
import type { ApproveSay } from '@/model'
import type { ShallowRef } from 'vue'
import type { DecisionRecord, EvidenceDoc, WriteRejected } from '@/model'
import type {
  PageNoteOp,
  ArchivePreview,
  ChangeTable,
  ExportedSymbol,
  FactsPayload,
  ModelIndex,
  ModuleRole,
  ReviewedInput,
  RuleKind,
  SketchDef,
  SketchTarget,
  SketchValidationIssue,
  SourceFile,
  SourceHistory,
  SourcePayload,
} from '@/model'

/** DL-50：归档预览（写端点算）——呈现层的写入来源经这里取类型 */
export type { ArchivePreview }

/**
 * 一次写入的结果（页面一侧的形状）：成功带落盘的第一个文件与一句说明；没落时带原因，按规格 §3 的形状来的写入另带被拒的各项
 * （code 为 fingerprint 时页面写「文件在你打开确认后又改过，请重新查看再认可」，PO-8）。决定记录号在 decision。
 */
export type WriteOutcome =
  { ok: true; file: string; note?: string; decision?: string } | { ok: false; error: string; rejected?: readonly WriteRejected[]; decision?: string }

/** own 的预览（规格 §10）：将登记的文件与当前指纹（null = 文件已删、确认时去掉条目） */
export interface OwnPreview {
  files: { path: string; sha1: string | null; registered?: string | null }[]
}

/** baseline 的预览（规格 §10）：拟写基线的计数与描述提交；token = 拟写内容的 SHA-1（确认时带回） */
export interface BaselinePreview {
  violations: number
  cycles: number | { modules: number; files: number }
  clarity?: unknown
  sourceCommit?: string | null
  descriptionCommit?: string | null
  token: string
}

export type { DecisionRecord, WriteRejected }

/** B6、X7i：草图整份写回的结果——成功带新指纹；文件已在外部改动为 conflict；服务端校验不过带问题列表 */
export type SketchSaveOutcome = { ok: true; file: string; hash: string } | { ok: false; error: string; conflict?: true; issues?: SketchValidationIssue[] }

/** X20：按设计写回的一张草图——baseHash 为 null 是新文件（会话里推出并改过的）；renamedFrom 为级联改名前的挂载点 */
export interface DesignSketchWrite {
  mount: string
  sketch: SketchDef
  baseHash: string | null
  renamedFrom?: string
}

/** X20、X7i：按设计写回的结果——成功带每个文件的新指纹与丢掉的引用；任一文件已在外部改动为 conflict；服务端校验不过带问题列表 */
export type DesignSaveOutcome =
  | { ok: true; files: { mount: string; file: string; hash: string }[]; removed: string[]; dropped: { mount: string; ids: string[] }[] }
  | { ok: false; error: string; conflict?: true; issues?: SketchValidationIssue[] }

export interface ModelWriter {
  // ── 第二十八轮（ADR-0098 决策 3，规格 §10）：页面只写认可类，下面这些是现存的页面端点 ──
  allow(input: { from: string; to: string; rule?: RuleKind; reason: string }): Promise<WriteOutcome>
  /** Z1、Z6：一条或多条确认记录，同一模块更新那一条 */
  reviewed(input: { entries: ReviewedInput[] }): Promise<WriteOutcome>
  /** X4：认可一条偏差 */
  accept(input: { design: string; deviation: string; reason: string }): Promise<WriteOutcome>
  /** 忽略项必须写理由（W7） */
  ignore(input: { pattern: string; reason: string }): Promise<WriteOutcome>
  /** W4-2：核心模块没有入边时写理由放行（检查单这一项解除阻塞） */
  waive(input: { design: string; module: string; reason: string }): Promise<WriteOutcome>
  /** PO-8：own 先预览（文件与指纹），确认时带 expect */
  ownPreview(input: { files?: string[] }): Promise<{ ok: true; preview: OwnPreview } | { ok: false; error: string }>
  own(input: { files: string[]; expect: Record<string, string | null>; reason?: string }): Promise<WriteOutcome>
  /** PO-8：baseline 先预览（计数与 token），确认时带 expect.token */
  baselinePreview(): Promise<{ ok: true; preview: BaselinePreview } | { ok: false; error: string }>
  baseline(input: { expect: { token: string }; reason?: string }): Promise<WriteOutcome>
  /** DR 组：项目级决定记录（按设计过滤），只读 */
  decisions(input: { design?: string }): Promise<{ ok: true; records: DecisionRecord[]; warnings: string[] } | { ok: false; error: string }>
  /** IA-20、EV-1（C4）：「依据 ›」——锚点的依据，与 `arch evidence` 同一个出口（接入层 scripts/agent/evidence.ts）；只读。没有服务端时不给 */
  evidence?(input: { anchor: string }): Promise<{ ok: true; doc: EvidenceDoc } | { ok: false; error: string }>
  // ── 撤掉的写入（没有页面端点；入口已撤，实现一律拒绝。死代码删除另排，PO-9）──
  feedback(input: { design: string; revision: string; text: string }): Promise<WriteOutcome>
  /** U11、M16：在 intent/roles.yaml 认可一个模块的角色（ADR-0027） */
  role(input: { module: string; role: ModuleRole }): Promise<WriteOutcome>
  /** X3：归档 / 晋升 */
  archive(input: { design: string }): Promise<WriteOutcome>
  /**
   * X50（R2.4）：提前生效——preview 列将写的（与生效中的记录），apply 写人拥有的意图文件并登记、ledger 记 early，revert 按记录还原；
   * 人点了才调；重复 apply / revert 是空操作。可选：没有写入来源时没有这个按钮
   */
  early?(input: { design: string; action: EarlyAction }): Promise<{ ok: true; state: EarlyState } | { ok: false; error: string }>
  /** DL-50：归档预览（三关、估与实际；不写文件） */
  archivePreview(input: { design: string }): Promise<{ ok: true; preview: ArchivePreview } | { ok: false; error: string }>
  /** DL-33：设计状态——页面只有认可（带页面读到的各张草图指纹与可选的理由）；回到起草、放弃归智能体（带人的原话），这里一律拒绝 */
  designStatus(input: {
    design: string
    action: 'accept' | 'withdraw' | 'abandon'
    sketches?: Record<string, string>
    /** DL-49：认可时读到的影响面 */
    estimate?: { modules: string[]; fresh: boolean }
    /** 认可的理由（写进决定记录，可空） */
    reason?: string
    /** DR-25、SY-7（ADR-0100）：认可前说一说——最终一轮、轮数、理解缺口、标待定的改动（规格 §15.3） */
    say?: ApproveSay
  }): Promise<WriteOutcome>
  /** B6：草图整份写回，带读取时的指纹 */
  saveSketch(input: { target: SketchTarget; sketch: SketchDef; baseHash: string }): Promise<SketchSaveOutcome>
  /** X20：按设计写回若干张草图（新文件、改名、删除），带各自读取时的指纹 */
  saveDesignSketches(input: {
    design: string
    sketches: DesignSketchWrite[]
    removed?: { mount: string; baseHash: string }[]
    changes?: ChangeTable
  }): Promise<DesignSaveOutcome>
  /** DL-10：存为设计说明（designs/<设计>/notes/，AI 拥有、不登记指纹） */
  saveNote(input: { design: string; title: string; text: string; module?: string }): Promise<{ ok: true; file: string } | { ok: false; error: string }>
  /** DL-68：人在设计面板上改 / 删设计记录的一条（notes.yaml，AI 拥有、不登记指纹）；返回改后的全文 */
  editRecord(input: {
    design: string
    update?: { id: string; patch: Record<string, unknown> }
    remove?: string
    /** DL-90：检查单上的交接结项、作废、保留草图写法 */
    op?: PageNoteOp
  }): Promise<{ ok: true; text: string } | { ok: false; error: string }>
  /** DL-70：采纳 AI 给的目标草稿——写 design.yaml 的 goal 并登记指纹 */
  setGoal(input: { design: string; goal: string }): Promise<WriteOutcome>
  /** DL-81（R1）：写一份设计里的图解（页面已判别、盖好依据）；没有实现时不能写 */
  saveExplainer?(input: { design: string; target: string; html: string }): Promise<{ ok: true; file: string } | { ok: false; error: string }>
  /** B6、05 裁决 3：新建设计（design.yaml 与草图）——给挂载点时底稿由服务端从基线（仓库 HEAD）复制；也可直接给草图 */
  createDesign(input: { id: string; name: string; goal?: string; mount?: string; sketch?: SketchDef }): Promise<WriteOutcome>
}

/** 对比基线加载后的结果 */
export interface Baseline {
  label: string
  index: ModelIndex
}

export interface Baselines {
  current?: Baseline
  previous?: Baseline
  base?: Baseline
  own?: Baseline
}

export type Resource<T> = { status: 'loading' } | { status: 'ok'; value: T } | { status: 'missing' } | { status: 'error'; message: string }

/** 源码同步对派生的一面：清单、代码事实、历史（null = 没有），刷新与按需取文件、导出、提交说明 */
export interface SourceSyncPort {
  /** null = 正在取清单 */
  tree: ShallowRef<SourcePayload | null>
  facts: ShallowRef<Resource<FactsPayload> | null>
  history: ShallowRef<Resource<SourceHistory> | null>
  refresh(): Promise<void>
  file(path: string): ShallowRef<Resource<SourceFile>>
  exports(path: string): ShallowRef<Resource<ExportedSymbol[]>>
  /** 还在路上的导出清单请求数（按需取，表面与束随之重算；0 = 已取到的都到了，E2E 等它再读计数） */
  exportsPending: ShallowRef<number>
  commit(hash: string): ShallowRef<Resource<{ hash: string; message: string }>>
}

/** X50：提前生效的动作 */
export type EarlyAction = 'preview' | 'apply' | 'revert'

/** X50：提前生效的状态——将写的每一处、生效中的记录、这次写了 / 还原了的文件 */
export interface EarlyState {
  plan: { file: string; what: string }[]
  active: { at: string; what: string[] } | null
  done?: { files: string[]; noop: boolean }
}
