/**
 * 认可前检查单已下沉到模型层 src/model/changes/checklist.ts（第二十八轮 AP-7）。旧位置只留转交（经模型入口），
 * 调用方改读模型层后删（L-UI）。用本地绑定转交，不用 `export … from`：呈现层只许依赖视图状态层，转交让它们的依赖仍落在这一层。
 */
import * as m from '@/model'

/** 第二十八轮（AP-7、DL-109）：页面检查单多一类「结构漏边」（与 design status 同一个 structureLeaks），可写理由放行的带 waivable */
export type CheckKind = m.CheckKind | 'structure'
export type CheckItem = Omit<m.CheckItem, 'kind'> & { kind: CheckKind; waivable?: boolean }
export type Checklist = Omit<m.Checklist, 'items' | 'counts'> & { items: CheckItem[]; counts: Partial<Record<CheckKind, number>> & m.Checklist['counts'] }
export type HandoffEntry = m.HandoffEntry
export type ChecklistInput = m.ChecklistInput
export type HandoffFate = m.HandoffFate

export const CHECK_KINDS: readonly CheckKind[] = [...m.CHECK_KINDS.filter(k => k !== 'explainer' && k !== 'open'), 'structure', 'open', 'explainer']
export const CHECK_KIND_LABELS: Record<CheckKind, string> = { ...m.CHECK_KIND_LABELS, structure: '结构漏边' }
export const CHECK_REMINDERS: ReadonlySet<CheckKind> = m.CHECK_REMINDERS
export const HANDOFF_FATE_LABELS = m.HANDOFF_FATE_LABELS
export const unassignedOf = m.unassignedOf
export const handoffKey = m.handoffKey
export const handoffFate = m.handoffFate
export const triageHandoffs = m.triageHandoffs
export const handoffOutcomeText = m.handoffOutcomeText
export const checklist = m.checklist
/** DL-94：「认可」能不能点——与检查单同一份（第一条拦的条目），含「结构漏边」 */
export function acceptGate(c: Checklist | null): string | null {
  if (!c) return '只有设计的草图能认可'
  if (c.green) return null
  const first = c.items.find(x => !CHECK_REMINDERS.has(x.kind))
  return first ? `认可前还差 ${c.blocking} 项：${CHECK_KIND_LABELS[first.kind]} · ${first.text}` : null
}
export const structureLeaks = m.structureLeaks
export const handoffEntries = m.handoffEntries
