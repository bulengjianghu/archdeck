import { it } from 'vitest'
import { check, countFindings, KINDS } from './checker'
import { PROJECTS, frozenProject } from './frozen'
import { levelIds, loadProject, levelScenesFor } from './scenes'
it('diag', async () => {
  for (const p of PROJECTS) {
    const project = process.env.CLARITY_LIVE ? loadProject(p) : frozenProject(p)
    for (const [tag, pr, persp] of [['facts', project, 'interaction'], ['bare', { ...project, report: null }, 'interaction'], ['struct', project, 'structure']] as const) {
      const rest: any[] = [], focus: any[] = [], kindsByScene: Record<string, number> = {}
      for (const level of levelIds(pr.index)) {
        const sc = await levelScenesFor(pr as any, level, persp as any)
        if (!sc) continue
        sc.forEach((s, i) => {
          const f = check(i === 0 ? s : { ...s, crossings: false }).map(x => ({ ...x, ids: [level, ...x.ids] }))
          ;(i === 0 ? rest : focus).push(...f)
        })
      }
      const r = countFindings(rest), all = countFindings([...rest, ...focus])
      console.log('DIAG', p, tag, 'rest', KINDS.map(k => `${k}=${r[k]}`).join(' '), '| all', KINDS.map(k => `${k}=${all[k]}`).join(' '))
    }
  }
}, 600000)
