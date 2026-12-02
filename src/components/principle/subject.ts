/**
 * 原则类主语的显示（IA-86）：主语条的名字与灰色编号、正文第一行的副标题（R10：编号退为灰色）。纯函数，只读 desk.principles 给的数。
 */
import { conclusionLabel, shortDate, type PrinciplesGroup } from '@/state/desk/browse/principles'
import type { Subject } from '@/state/useDeskState'

export interface PrincipleSubjectText {
  name: string
  gid: string
  sub: string
}

const STATUS_TEXT = { current: '现行', target: '目标（已认可未实现）', 'old-version': '旧版本', superseded: '已取代' } as const

export function principleSubject(P: PrinciplesGroup, s: Subject | null, project?: string): PrincipleSubjectText | null {
  if (!s) return null
  switch (s.kind) {
    case 'principles':
      return { name: '全部原则', gid: '', sub: project ?? '' }
    case 'goal': {
      const g = P.goalById.value.get(s.id)
      return { name: g?.name ?? s.id, gid: s.id, sub: g ? '目标' : '目标 · 找不到（可能已改名或删除）' }
    }
    case 'principle': {
      const p = P.principleById.value.get(s.id)
      return { name: p?.name ?? s.id, gid: s.id, sub: p ? '原则 · 系统级' : '原则 · 找不到（可能已改名或删除）' }
    }
    case 'conclusion': {
      const c = P.conclusionById.value.get(s.id)
      if (!c) return { name: s.id, gid: conclusionLabel(s.id), sub: '决策结论' }
      const st = c.status === 'current' && c.version > 1 ? `现行第 ${c.version} 版` : STATUS_TEXT[c.status]
      return { name: c.text || c.name, gid: conclusionLabel(c.id, c.label), sub: `决策结论 · ${st} · 主题：${P.themeName(c.theme)}` }
    }
    case 'design': {
      const e = P.eventOf(s.id)
      return { name: `设计 · ${e ? e.title.split('：')[0] : s.id}`, gid: '', sub: e ? `${shortDate(e.at)} · ${e.commit ? '已实现' : '已认可'}` : '' }
    }
    default:
      return null
  }
}
