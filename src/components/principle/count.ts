/** IA-91：原则情境里「核对 ⚠N」的数——主语相关的原则类待修 + 待确认（与核对正文同一批） */
import { principlesOfTodo } from '@/state/desk/browse/principles'
import type { DeskState } from '@/state/useDeskState'

export function principleCheckCount(desk: DeskState): number {
  const P = desk.principles
  const s = desk.subject.value
  const all = P.counted.value
  if (!s || s.kind === 'principles') return all.length
  if (s.kind === 'principle') return all.filter(t => principlesOfTodo(t).includes(s.id)).length
  if (s.kind === 'goal') {
    const ps = new Set((P.doc.value?.principles ?? []).filter(p => p.for.includes(s.id)).map(p => p.id))
    return all.filter(t => principlesOfTodo(t).some(p => ps.has(p))).length
  }
  if (s.kind === 'conclusion') {
    const c = P.conclusion(s.id)
    return P.itemsOfConclusion(s.id, c.status === 'ok' ? (c.value.todo ?? []) : []).length
  }
  return 0
}
