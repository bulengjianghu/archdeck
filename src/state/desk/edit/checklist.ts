/**
 * 认可前检查单（LY-18，第二十四轮 R4，ADR-0070）：「这份设计做完没有」是事实，由页面算出、不靠 AI 估。纯函数，放在「改动」标签顶部。
 * 六类条目——未保存的张、校验（错误与语义提示，待重连另列）、待重连、未归层、「需要你做的事」还没勾的、没有图解的新模块（提醒，不拦）；
 * 每项带跳转目标（那一张 / 那个模块 / 那条关系 / 对话里的那一条）。除「没有图解」外都拦认可：全绿（没有拦的条目）时信息条上的「认可」高亮。
 * 「没有图解的新模块」的图解有无由调用方以参数传入（03 §2.3：B 线提供；C 线先传空集）。
 */
import { ROOT_MOUNT, locateAll, type SketchSet } from '@/model'
import { sketchStrata, stratumBandOf, UNSTRATIFIED } from '@/layout/layout'

export type CheckKind = 'unsaved' | 'invalid' | 'pending' | 'unassigned' | 'handoff' | 'explainer'

/** 次序即显示次序 */
export const CHECK_KINDS: readonly CheckKind[] = ['unsaved', 'invalid', 'pending', 'unassigned', 'handoff', 'explainer']

export const CHECK_KIND_LABELS: Record<CheckKind, string> = {
  unsaved: '未保存的张',
  invalid: '校验',
  pending: '待重连',
  unassigned: '未归层',
  handoff: '需要你做的事',
  explainer: '没有图解的新模块',
}

/** 只提醒、不拦认可的种类 */
export const CHECK_REMINDERS: ReadonlySet<CheckKind> = new Set(['explainer'])

export interface CheckItem {
  kind: CheckKind
  text: string
  /** 跳转：切到这一张 */
  mount?: string
  /** 跳转：选中这个模块 */
  module?: string
  /** 跳转：选中这条关系 */
  relation?: string
  /** 「需要你做的事」的键（勾选用） */
  handoff?: string
}

export interface Checklist {
  items: CheckItem[]
  /** 各类条数 */
  counts: Record<CheckKind, number>
  /** 拦认可的条数（除提醒外） */
  blocking: number
  /** 全绿：没有拦认可的条目 */
  green: boolean
}

export interface HandoffEntry {
  key: string
  text: string
  module?: string
  sheet?: string
}

export interface ChecklistInput {
  /** 有未保存改动的张（挂载点） */
  unsaved: readonly string[]
  /** 全设计的校验错误与语义提示（含待重连，这里按 code 分开） */
  issues: readonly { mount: string; code: string; message: string; target: { module?: string; relation?: string } }[]
  /** 未归层的模块（unassignedOf） */
  unassigned: readonly { mount: string; module: string }[]
  /** 对话里「需要你做的事」的全部条目 */
  handoffs: readonly HandoffEntry[]
  /** 已勾的条目键（只在本次会话，ADR-0066 Q7） */
  handoffDone: ReadonlySet<string>
  /** 新模块（相对基线新增的模块：ID、所在的那一张） */
  added: readonly { id: string; mount: string }[]
  /** 有图解的模块 ID（03 §2.3：参数传入） */
  explained: ReadonlySet<string>
  /** 名称 */
  nameOf: (id: string) => string
}

const sheetName = (m: string, nameOf: (id: string) => string) => (m === ROOT_MOUNT ? '根' : nameOf(m))

/** X31：声明了分层的非根张里没有归层的本层模块（挂载点的直接子模块） */
export function unassignedOf(sketches: SketchSet): { mount: string; module: string }[] {
  const out: { mount: string; module: string }[] = []
  for (const [mount, def] of Object.entries(sketches)) {
    if (mount === ROOT_MOUNT || !sketchStrata(def).length) continue
    for (const m of locateAll(def)) if (!m.nested && stratumBandOf(def, m.id) === UNSTRATIFIED) out.push({ mount, module: m.id })
  }
  return out
}

/** 「需要你做的事」条目的键：同一句话、同一个去处算一条（不同轮重复给出的不重复计） */
export const handoffKey = (it: { text: string; module?: string; sheet?: string; file?: string; command?: string }): string =>
  [it.text, it.module ?? it.sheet ?? it.file ?? it.command ?? ''].join('|')

export function checklist(i: ChecklistInput): Checklist {
  const name = i.nameOf
  const items: CheckItem[] = [
    ...i.unsaved.map(m => ({ kind: 'unsaved' as const, text: `「${sheetName(m, name)}」那张有未保存的改动`, mount: m })),
    ...i.issues
      .filter(x => x.code !== 'sketch.pending')
      .map(x => ({
        kind: 'invalid' as const,
        text: x.message,
        mount: x.mount,
        ...(x.target.module ? { module: x.target.module } : {}),
        ...(x.target.relation ? { relation: x.target.relation } : {}),
      })),
    ...i.issues
      .filter(x => x.code === 'sketch.pending')
      .map(x => ({
        kind: 'pending' as const,
        text: `关系「${x.target.relation ?? '?'}」待重连（「${sheetName(x.mount, name)}」那张）`,
        mount: x.mount,
        ...(x.target.relation ? { relation: x.target.relation } : {}),
      })),
    ...i.unassigned.map(x => ({
      kind: 'unassigned' as const,
      text: `${name(x.module)} 没有归层（「${sheetName(x.mount, name)}」那张）`,
      mount: x.mount,
      module: x.module,
    })),
    ...[...new Map(i.handoffs.map(h => [h.key, h])).values()]
      .filter(h => !i.handoffDone.has(h.key))
      .map(h => ({
        kind: 'handoff' as const,
        text: h.text,
        handoff: h.key,
        ...(h.sheet ? { mount: h.sheet } : {}),
        ...(h.module ? { module: h.module } : {}),
      })),
    ...i.added.filter(a => !i.explained.has(a.id)).map(a => ({ kind: 'explainer' as const, text: `${name(a.id)} 还没有图解`, mount: a.mount, module: a.id })),
  ]
  const counts = Object.fromEntries(CHECK_KINDS.map(k => [k, items.filter(x => x.kind === k).length])) as Record<CheckKind, number>
  const blocking = items.filter(x => !CHECK_REMINDERS.has(x.kind)).length
  return { items, counts, blocking, green: blocking === 0 }
}

/** 对话转录里全部「需要你做的事」的条目（AI 的回答里的 handoff 块） */
export function handoffEntries(
  transcript: readonly {
    role: string
    blocks?: readonly { kind: string; items?: readonly { text: string; module?: string; sheet?: string; file?: string; command?: string }[] }[]
  }[],
): HandoffEntry[] {
  return transcript.flatMap(e =>
    e.role === 'agent'
      ? (e.blocks ?? []).flatMap(b =>
          b.kind === 'handoff'
            ? (b.items ?? []).map(it => ({
                key: handoffKey(it),
                text: it.text,
                ...(it.module ? { module: it.module } : {}),
                ...(it.sheet ? { sheet: it.sheet } : {}),
              }))
            : [],
        )
      : [],
  )
}
