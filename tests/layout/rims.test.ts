/**
 * L14 边界角色的位置（ADR-0030，ADR-0039 修订）：port 压在父模块框上边（用户一侧）、adapter 压在左边（外部系统一侧，A7）；常显、不折叠进「+N」（O8 的例外）；
 * 普通层次不进行（L55）、布局后摆在框线上，边按需正交走线；分层总览里是带内的块——port 压在带的上边、adapter 在带内最左一列（标题栏旁）。
 */
import { describe, expect, it } from 'vitest'
import { loadModel, projectLevel } from '../../src/model'
import {
  BAND,
  ROOT_BAND,
  bandTextBoxes,
  isRootBands,
  type Box,
  LAYOUT_VERSION,
  compassOf,
  edgeRoute,
  isOutsideEdge,
  layoutLayered,
  layoutView,
  rowsFor,
} from '../../src/layout/layout'
import { sampleFiles } from '../fixtures/sample'
import { PROJECTS, frozenProject } from './clarity/frozen'
import { levelIds } from './clarity/scenes'
import { PILOT_FROZEN } from '../pilot-fixture'

const ZONE = `
modules:
  - { id: infra.zone, parent: infra, name: Zone, responsibility: x }
  - { id: infra.zone.c0, parent: infra.zone, name: C0, role: core, responsibility: x }
  - { id: infra.zone.api, parent: infra.zone, name: API, responsibility: x }
  - { id: infra.zone.ext, parent: infra.zone, name: Ext, responsibility: x }
${Array.from({ length: 8 }, (_, i) => `  - { id: infra.zone.n${i}, parent: infra.zone, name: N${i}, responsibility: x }`).join('\n')}
relations:
  - { id: z1, from: infra.zone.api, to: infra.zone.c0, type: commands }
  - { id: z2, from: infra.zone.c0, to: infra.zone.ext, type: commands }
  - { id: z3, from: infra.zone.n0, to: infra.zone.c0, type: queries }
`
const ROLES = 'roles:\n  infra.zone.api: port\n  infra.zone.ext: adapter\n  infra.zone: port\n  infra.mus: adapter\n'
const { index } = loadModel(sampleFiles({ 'modules/zone.yaml': ZONE, 'intent/roles.yaml': ROLES }))

describe('L14 普通层次', () => {
  const view = projectLevel(index, 'infra.zone')

  it('port / adapter 标在视图节点上（rim），常显、不折叠进「+N」；其余普通模块照常折叠（O8）', () => {
    expect(view.nodes.find(n => n.id === 'infra.zone.api')!.rim).toBe('port')
    expect(view.nodes.find(n => n.id === 'infra.zone.ext')!.rim).toBe('adapter')
    expect(view.fold!.members).toHaveLength(8)
    expect(view.fold!.members).not.toContain('infra.zone.api')
    expect(compassOf(view.nodes.find(n => n.id === 'infra.zone.api')!)).toBe('rim-top')
    expect(compassOf(view.nodes.find(n => n.id === 'infra.zone.ext')!)).toBe('rim-left')
  })

  it('不进行；它们的边是框外边（按需正交走线），内部节点上照常排端口（朝对端方位）', async () => {
    const rows = rowsFor(view, null)
    expect(rows.flatMap(r => r.members)).not.toContain('infra.zone.api')
    expect(rows.flatMap(r => r.members)).not.toContain('infra.zone.ext')
    const e = view.edges.find(x => x.relationIds.includes('z1'))!
    const e2 = view.edges.find(x => x.relationIds.includes('z2'))!
    const pv = await layoutView(view)
    const c0 = pv.nodes.get('infra.zone.c0')!
    // port 在上：进 c0 的端口在顶边；adapter 在左：出 c0 的端口在左边
    expect(pv.ports!.get(`${e.id}#in`)!.y).toBeCloseTo(c0.y)
    expect(pv.ports!.get(`${e2.id}#out`)!.x).toBeCloseTo(c0.x)
    expect(pv.edges.has(e.id)).toBe(false)
    expect(isOutsideEdge(view, e)).toBe(true)
  })

  it('布局后 port 的中心压在父模块框的上边、在所有内部节点之上；adapter 的中心压在左边、在所有内部节点之左；边能走线；布局版本已升级', async () => {
    const pv = await layoutView(view)
    const f = pv.parentFrame!
    const api = pv.nodes.get('infra.zone.api')!
    const ext = pv.nodes.get('infra.zone.ext')!
    expect(api.y + api.h / 2).toBeCloseTo(f.y)
    expect(ext.x + ext.w / 2).toBeCloseTo(f.x)
    const inner = ['infra.zone.c0', `more:infra.zone`].map(id => pv.nodes.get(id)!)
    for (const b of inner) {
      expect(api.y + api.h).toBeLessThan(b.y)
      expect(ext.x + ext.w).toBeLessThan(b.x)
    }
    const z1 = view.edges.find(x => x.relationIds.includes('z1'))!
    const z2 = view.edges.find(x => x.relationIds.includes('z2'))!
    // port 的出边从它的底边出发（朝框内）；adapter 的进边从它的右边（朝框内）进入
    const r1 = edgeRoute(pv, z1)!
    expect(r1.points[0].y).toBeCloseTo(api.y + api.h)
    const r2 = edgeRoute(pv, z2)!
    expect(r2.points[r2.points.length - 1].x).toBeCloseTo(ext.x + ext.w)
    expect(LAYOUT_VERSION).toBe('L65-wrap-1')
  })
})

describe('L14 分层总览', () => {
  it('port / adapter 同核心模块常显在带内（不计入 +N）；port 压在带的上边，adapter 在带内最左一列（紧贴标题栏），不占核心模块的行', () => {
    const view = projectLevel(index, 'sys')
    const zone = view.nodes.find(n => n.id === 'infra.zone')!
    expect(zone).toMatchObject({ role: 'core', rim: 'port' })
    expect(view.nodes.find(n => n.id === 'infra.mus')).toMatchObject({ role: 'core', rim: 'adapter' })
    expect(view.bands!.find(b => b.layerId === 'infra')!.hiddenCount).toBe(0)
    const pv = layoutLayered(view)
    const band = pv.nodes.get('infra')!
    const z = pv.nodes.get('infra.zone')!
    const mus = pv.nodes.get('infra.mus')!
    expect(z.y + z.h / 2).toBeCloseTo(band.y)
    // 紧贴带的左沿（根层的带没有左侧标签列，ROOT_BAND.left），在所有核心模块之左（外部系统一侧，A7）
    expect(mus.x).toBeCloseTo(band.x + ROOT_BAND.left + BAND.chipGap / 2)
    expect(mus.x + mus.w).toBeLessThan(Math.min(...['infra.player', 'infra.framework'].map(id => pv.nodes.get(id)!.x)))
    expect(mus.w).toBe(ROOT_BAND.chip.w)
    // 核心模块在 port 之下
    const core = pv.nodes.get('infra.player')!
    expect(core.y).toBeGreaterThanOrEqual(z.y + z.h)
  })
})

describe('L14、ADR-0081「密度」：边界角色不盖住带名', () => {
  // 量的是「三个冻结项目」的全部层次：冻结的试点项目源码不在本机（缺 ARCH_WORKSPACE_ROOT 指向上游检出）时跳过（用例保留，环境配好即全量）
  it.skipIf(!PILOT_FROZEN)(
    '三个冻结项目的全部分层总览里，port / adapter 的块（连同骑在上沿的标签）不与任何带名文字区相交',
    async () => {
      const hit = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
      let checked = 0
      for (const p of PROJECTS) {
        const { index } = frozenProject(p)
        for (const level of levelIds(index)) {
          const view = projectLevel(index, level)
          if (view.mode !== 'layered') continue
          const pv = layoutLayered(view)
          const texts = (view.bands ?? []).flatMap(b => bandTextBoxes(pv.nodes.get(b.layerId)!, false, isRootBands(view)))
          for (const n of view.nodes.filter(x => x.rim && x.role === 'core')) {
            const box = pv.nodes.get(n.id)!
            // RimTag 骑在块上沿之上约 8 px
            const withTag = { ...box, y: box.y - 8, h: box.h + 8 }
            for (const t of texts) expect(hit(withTag, t), `${p} ${level} ${n.id}`).toBe(false)
            checked++
          }
        }
      }
      expect(checked).toBeGreaterThan(0)
    },
    60000,
  )
})
