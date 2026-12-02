import { it } from 'vitest'
import { check, countFindings, KINDS } from './checker'
import { PROJECTS, frozenProject } from './frozen'
import { levelIds, loadProject, levelScenesFor } from './scenes'
import { projectLevel } from '../../../src/model'
it('diag2', async () => {
  for (const p of PROJECTS) {
    const project = process.env.CLARITY_LIVE ? loadProject(p) : frozenProject(p)
    const buckets: Record<string, any[]> = { rootFocus: [], rootCore: [], chip: [] }
    for (const level of levelIds(project.index)) {
      const sc = await levelScenesFor(project as any, level, 'interaction')
      if (!sc) continue
      const layered = projectLevel(project.index, level).mode === 'layered'
      sc.forEach((s, i) => {
        if (i === 0) return
        const f = check({ ...s, crossings: false }).map(x => ({ ...x, ids: [level, ...x.ids] }))
        const b = !layered ? 'chip' : s.lines.some(l => l.id.startsWith('core:')) ? 'rootCore' : 'rootFocus'
        buckets[b].push(...f)
      })
    }
    for (const [b, f] of Object.entries(buckets)) { const c = countFindings(f); console.log('DIAG2', p, b, KINDS.map(k => `${k}=${c[k]}`).join(' ')) }
  }
}, 600000)
