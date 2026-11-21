/** LY-15：视图区里的引用悬停提示，接 DeskState（层次视图里可见的节点、祖先链、悬停意图） */
import { useDesk } from '@/state/inject'
import { createRefPeek } from './refHover'

/** V19（ADR-0083）：只写统一悬停这一个通道（原 peek 注入删除），画布按悬停突出 */
export function useRefPeek() {
  const desk = useDesk()
  return createRefPeek({
    pathOf: id => desk.index.value?.pathOf.get(id),
    visible: () => new Set(desk.view.value?.nodes.map(n => n.id) ?? []),
    setHover: id => desk.setHover(id ? { kind: 'module', id } : null),
    setRelationHover: id => desk.setHover(id ? { kind: 'relation', id } : null),
  })
}
