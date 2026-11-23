/**
 * DeskState 的图解派生（desk.explainers，EX-1–EX-7，ADR-0055）：哪些模块有图解、图解原文与要填入的引用、↑ ↓ 导航、依据是否过期。
 * 都是模型层纯函数的投影，随索引变化重算；呈现层只读这里，不直接调模型层（U10）。
 */
import { computed, nextTick, shallowRef, watch, type ShallowRef } from 'vue'
import {
  DESIGN_EXPLAINER,
  designExplainerModules,
  designExplainerTarget,
  diagramExplainerHtml,
  explainerRequest,
  judgeExplainerBlock,
  noteRefs,
  resolveDesignExplainer,
  stampDesignBasis,
  type AgentBlock,
  type Anchor,
  type DesignNotes,
  explainerHtml,
  explainerModules,
  explainerNav,
  explainerRefs,
  explainerStatus,
  type ExplainerNav,
  type ExplainerRef,
  type ExplainerStatus,
  type ModelIndex,
} from '@/model'
import type { Selection } from '../../transition'
import type { ModelWriter } from '../ports'

export interface ExplainersInputs {
  index: ShallowRef<ModelIndex | null>
}

const NO_NAV: ExplainerNav = { up: null, down: [] }

export function createExplainers({ index }: ExplainersInputs) {
  /** EX-1：有图解的模块 → 路径 */
  const modules = computed(() => (index.value ? explainerModules(index.value) : new Map<string, string>()))
  /** EX-7：各图解的依据状态（只算有图解的模块） */
  const statuses = computed(() => {
    const idx = index.value
    const out = new Map<string, ExplainerStatus>()
    if (idx) for (const id of modules.value.keys()) out.set(id, explainerStatus(idx, id)!)
    return out
  })
  const has = (id: string) => modules.value.has(id)
  const status = (id: string): ExplainerStatus | null => statuses.value.get(id) ?? null
  const html = (id: string): string | null => (index.value ? explainerHtml(index.value, id) : null)
  const refs = (id: string): Record<string, ExplainerRef> => (index.value ? explainerRefs(index.value, id) : {})
  const nav = (id: string): ExplainerNav => (index.value ? explainerNav(index.value, id) : NO_NAV)
  return { modules, has, status, html, refs, nav }
}

export type DeskExplainers = ReturnType<typeof createExplainers>

/** 呈现层用的形状（由派生推出，呈现层不直接引用模型层的类型，U10） */
export type ExplainerRefView = ReturnType<DeskExplainers['refs']>[string]
export type BasisChangeKind = NonNullable<ReturnType<DeskExplainers['status']>>['changes'][number]['kind']

// ── 设计里的图解 ──

/**
 * DeskState 的设计图解分组（desk.designExplainers，R1，ADR-0069）：草图里「图解」标签显示哪一份（EX-12、EX-13）、引用（EX-14）、
 * 可能过期（EX-15）、设计里有图解的模块（EX-17，给认可前检查单），以及写入意图——对话里的图解块（DL-81）、机制图「存为图解」（EX-18）。
 * 依据由这里按设计的索引（会话里含没保存的改动）盖好再交给写入端口；写后重新加载，标签随载荷立即显示。
 * 只在设计的草图里有；当前版本上的图解仍是 desk.explainers（行为不变）。
 */
export interface DesignExplainersInputs {
  /** 打开的设计（不是设计的草图为 null） */
  design: string | null
  /** 载荷里设计的图解：目标 → HTML */
  files: ShallowRef<Record<string, string>>
  /** 草图里 DeskState 的 index 就是设计的索引 */
  index: ShallowRef<ModelIndex | null>
  /** 当前版本（回落用，带它的图解） */
  current: () => ModelIndex | null
  /** 在设计的草图画布里 */
  active: () => boolean
  selection: () => Selection | null
  /** EX-12（第二十五轮修订）：当前张的挂载点（根张为 root；不在草图里为 null） */
  sheet?: () => string | null
  writer: ModelWriter
  reload: () => Promise<void>
  /** EX-19：设计记录（R5 的 notes.yaml，解析后）；没有接上时为空 */
  record?: () => DesignNotes | null
}

/** DL-84：一块图解写没写成（只记本次会话里到达的；恢复的转录没有） */
export type ExplainerWriteOutcome = { ok: true; target: string; file: string } | { ok: false; target: string; reasons: string[] }

export function createDesignExplainers(i: DesignExplainersInputs) {
  const active = computed(() => !!i.design && i.active())
  /** EX-12：主语的目标（跟着主语：选中的模块，否则所在张的挂载模块，根张为设计图解） */
  const subject = computed(() => designExplainerTarget(i.selection(), i.index.value?.rootId ?? '', i.sheet?.() ?? null))
  /** EX-20：模块图解顶部「设计图解 ›」——临时看整份设计；主语一变（选中、换张）就回到主语的图解 */
  const overview = shallowRef(false)
  watch(subject, () => (overview.value = false))
  /** 标签显示的目标 */
  const target = computed(() => (overview.value ? DESIGN_EXPLAINER : subject.value))
  const input = () => {
    const idx = i.index.value
    return idx ? { design: idx, files: i.files.value, current: i.current() } : null
  }
  /** EX-13：标签显示的那一份 */
  const view = computed(() => {
    const inp = input()
    return active.value && inp ? resolveDesignExplainer(inp, target.value) : null
  })
  /** EX-17：设计里有图解的模块 ID（不含设计图解）——认可前检查单「没有图解的新模块」的数据（03 §2.3） */
  const modules = computed(() => designExplainerModules(i.files.value))
  /** DL-84：本次会话里写图解的结果，按「轮次:块下标」 */
  const outcomes = shallowRef<Record<string, ExplainerWriteOutcome>>({})

  async function write(target: string, html: string): Promise<ExplainerWriteOutcome> {
    const idx = i.index.value
    if (!i.design || !idx) return { ok: false, target, reasons: ['只在设计的草图里能写图解'] }
    if (!i.writer.saveExplainer) return { ok: false, target, reasons: ['没有写入通道'] }
    const r = await i.writer.saveExplainer({ design: i.design, target, html: stampDesignBasis(idx, target, html) })
    if (!r.ok) return { ok: false, target, reasons: [r.error] }
    await i.reload()
    return { ok: true, target, file: r.file }
  }

  /** DL-81：一轮说完时收下这一轮的图解块——判别、盖依据、写盘；结果按块记下 */
  async function accept(blocks: readonly AgentBlock[], turn: string): Promise<void> {
    if (!blocks.some(b => b.kind === 'explainer')) return
    // 同一轮的改动块先应用到编辑会话（DA-6）：等设计的索引跟上，依据按改完的设计盖
    await nextTick()
    const idx = i.index.value
    for (const [k, b] of blocks.entries()) {
      if (b.kind !== 'explainer') continue
      const v = idx ? judgeExplainerBlock(idx, b) : { ok: false as const, reasons: ['设计还没加载'] }
      const out = v.ok ? await write(v.target, v.html) : { ok: false as const, target: b.target, reasons: v.reasons }
      outcomes.value = { ...outcomes.value, [`${turn}:${k}`]: out }
    }
  }

  /** EX-18：机制图「存为图解」——目标按锚点（锚在框上为它，否则设计图解，同 EX-12） */
  function diagramTarget(anchor: Anchor): string {
    const idx = i.index.value
    return anchor.kind === 'module' && anchor.module !== idx?.rootId && anchor.module !== anchor.sheet && !!idx?.modules.has(anchor.module)
      ? anchor.module
      : DESIGN_EXPLAINER
  }
  const nameOf = (id: string) => (id === DESIGN_EXPLAINER ? '这份设计' : (i.index.value?.modules.get(id)?.name ?? id))
  async function saveDiagram(svg: string, caption: string, anchor: Anchor): Promise<ExplainerWriteOutcome> {
    const t = diagramTarget(anchor)
    return write(t, diagramExplainerHtml(svg, caption, t === DESIGN_EXPLAINER ? `${i.design ?? ''} · 设计图解` : nameOf(t)))
  }

  /** EX-19：设计图解里 data-note 引用的记录原文 */
  const notes = computed(() => noteRefs(i.record?.() ?? null))
  return {
    active,
    target,
    subject,
    overview,
    /** EX-20：看设计图解 / 回到主语的图解 */
    showDesign: (on = true) => void (overview.value = on && subject.value !== DESIGN_EXPLAINER),
    view,
    notes,
    modules,
    has: (id: string) => modules.value.has(id),
    outcome: (turn: string, k: number): ExplainerWriteOutcome | null => outcomes.value[`${turn}:${k}`] ?? null,
    accept,
    saveDiagram,
    diagramTarget,
    nameOf,
    /** DL-83：生成 / 重新生成这一份的那句话 */
    request: (t: string, again = false) => explainerRequest(t, nameOf(t), again),
  }
}

export type DeskDesignExplainers = ReturnType<typeof createDesignExplainers>
/** 呈现层用的形状（U10：呈现层不直接引用模型层的类型） */
export type DesignExplainerViewData = NonNullable<DeskDesignExplainers['view']['value']>
