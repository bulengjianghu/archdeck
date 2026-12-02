/** IA-92：节点框上原则通道的 class（透镜描边、悬停光晕、差异填充）——节点组件只挂 class，样式在 NodeMarks.vue */
import type { DeskState } from '@/state/useDeskState'

export function principleClasses(desk: DeskState, moduleId: string | undefined): Record<string, boolean> {
  if (!moduleId) return {}
  const s = desk.principles.nodeState(moduleId)
  return {
    pnode: true,
    'lens-in': s.lens === 'in',
    'lens-out': s.lens === 'out',
    'p-hov': s.hov,
    ...(s.diff ? { [`pdiff-${s.diff}`]: true } : {}),
  }
}
