import { it } from 'vitest'
import { check } from './checker'
import { PROJECTS, frozenProject } from './frozen'
import { levelIds, loadProject, levelScenesFor } from './scenes'
import { projectLevel } from '../../../src/model'
it('diag4', async () => {
  for (const p of PROJECTS) {
    const project = process.env.CLARITY_LIVE ? loadProject(p) : frozenProject(p)
    const t: Record<string, number> = {}
    for (const level of levelIds(project.index)) {
      const sc = await levelScenesFor(project as any, level, 'interaction')
      if (!sc?.[0]) continue
      const v = projectLevel(project.index, level)
      const actors = new Set(v.nodes.filter(n => n.role === 'actor').map(n => n.id))
      const kind = (id: string) => { const l = sc[0].lines.find(x => x.id === id)!; return l.ends.some(e => actors.has(e)) ? 'actor' : l.curve ? 'curve' : 'inner' }
      for (const f of check(sc[0]).filter(f => f.kind === 'cross')) { const k = [kind(f.ids[0]), kind(f.ids[1])].sort().join('-'); t[k] = (t[k] ?? 0) + 1; t[level] = (t[level] ?? 0) + 1 }
    }
    console.log('DIAG4', p, JSON.stringify(Object.entries(t).sort((a, b) => b[1] - a[1]).slice(0, 12)))
  }
}, 600000)
