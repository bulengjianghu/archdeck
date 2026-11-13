/**
 * DeskState 的设计图解分组（desk.designExplainers，R1，ADR-0069）：草图里「图解」标签显示哪一份（EX-12、EX-13）、引用（EX-14）、
 * 可能过期（EX-15）、设计里有图解的模块（EX-17，给认可前检查单），以及写入意图——对话里的图解块（DL-81）、机制图「存为图解」（EX-18）。
 * 依据由这里按设计的索引（会话里含没保存的改动）盖好再交给写入端口；写后重新加载，标签随载荷立即显示。
 * 只在设计的草图里有；当前版本上的图解仍是 desk.explainers（行为不变）。
 */
import { computed, nextTick, shallowRef, type ShallowRef } from 'vue'
import {
  DESIGN_EXPLAINER,
  designExplainerModules,
  designExplainerTarget,
  diagramExplainerHtml,
  explainerRequest,
  judgeExplainerBlock,
  resolveDesignExplainer,
  noteRefs,
  stampDesignBasis,
  type AgentBlock,
  type Anchor,
  type ModelIndex,
} from '@/model'
import type { DesignNotes } from '@/model/design/notes'
import type { Selection } from '../transition'
import type { ModelWriter } from './ports'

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
  writer: ModelWriter
  reload: () => Promise<void>
  /** EX-19：设计记录（R5 的 notes.yaml，解析后）；没有接上时为空 */
  record?: () => DesignNotes | null
}

/** DL-84：一块图解写没写成（只记本次会话里到达的；恢复的转录没有） */
export type ExplainerWriteOutcome = { ok: true; target: string; file: string } | { ok: false; target: string; reasons: string[] }

export function createDesignExplainers(i: DesignExplainersInputs) {
  const active = computed(() => !!i.design && i.active())
  /** EX-12：标签的目标 */
  const target = computed(() => designExplainerTarget(i.selection(), i.index.value?.rootId ?? ''))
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
