/**
 * 画布索引（X60，ADR-0089）：当前版本作底 + 草图覆盖，只给草图画布投影用；校验、对比、改动清单仍用设计索引。
 * 夹具：fe.ui 下 a、b、c 三个模块各有一个孙模块；a → b 写在 fe.ui 这一层（草图拥有），a.x → b.y 在更深一层、core.api → fe.ui 在上一层、
 * 用户 → a 来自参与者（都是上下文）；fe.ui 声明两层（顶 a / 底 b、c）。
 */
import { describe, expect, it } from 'vitest'
import {
  applyDesignEdit,
  loadModel,
  projectLevel,
  seedFromBaseline,
  type DesignEditContext,
  type DesignEditOp,
  type ModelIndex,
  type RawFile,
  type SketchSet,
} from '../../src/model'
import { canvasIndex } from '../../src/model'
import { mountScope } from '../../src/model/intent/scope'
import { designIndex } from '../../src/state/desk/edit/derive'
import { begin } from '../../src/state/transition/session'

const FILES: Record<string, string> = {
  'system.yaml': 'system: { id: sys, name: S }',
  'intent/skeleton.yaml': `
sketch:
  id: skeleton
  mount: root
  lifetime: persistent
  closed: [fe, core]
  modules:
    - id: fe
      name: Front
      kind: layer
      children:
        - { id: fe.ui, name: UI, kind: subsystem }
    - id: core
      name: Core
      kind: layer
      children:
        - { id: core.api, name: Api, kind: subsystem }
`,
  'intent/strata.yaml': `
strata:
  fe.ui:
    - { id: top, name: 顶, order: 1, asks: 问, admits: 判, mayDependOn: [low], members: [fe.ui.a] }
    - { id: low, name: 底, order: 2, asks: 问, admits: 判, members: [fe.ui.b, fe.ui.c] }
`,
  'actors.yaml': 'actors:\n  - { id: actor.user, name: 用户, kind: user }\n',
  'modules/all.yaml': `
modules:
  - { id: fe.ui.a, name: A, parent: fe.ui, kind: component, responsibility: 甲的职责 }
  - { id: fe.ui.b, name: B, parent: fe.ui, kind: component }
  - { id: fe.ui.c, name: C, parent: fe.ui, kind: component }
  - { id: fe.ui.a.x, name: AX, parent: fe.ui.a, kind: component }
  - { id: fe.ui.b.y, name: BY, parent: fe.ui.b, kind: component }
  - { id: fe.ui.c.z, name: CZ, parent: fe.ui.c, kind: component }
relations:
  - { id: rel.a-b, from: fe.ui.a, to: fe.ui.b, type: queries }
  - { id: rel.ax-by, from: fe.ui.a.x, to: fe.ui.b.y, type: commands }
  - { id: rel.ax-cz, from: fe.ui.a.x, to: fe.ui.c.z, type: queries }
  - { id: rel.api-ui, from: core.api, to: fe.ui, type: notifies }
  - { id: rel.user-a, from: actor.user, to: fe.ui.a.x, type: commands }
`,
}
const raw: RawFile[] = Object.entries(FILES).map(([path, text]) => ({ path, text }))
const current: ModelIndex = loadModel(raw).index
const payload = raw.filter(f => f.path === 'system.yaml' || f.path.startsWith('intent/'))
const ctx: DesignEditContext = { design: 'd1', persistent: current.model.sketches, baseline: current }
const MOUNT = 'fe.ui'

function design(...ops: DesignEditOp[]) {
  const set: SketchSet = ops.reduce<SketchSet>(
    (s, op) => {
      const r = applyDesignEdit(s, op, ctx)
      if (!r.ok) throw new Error(r.reason)
      return r.design
    },
    { [MOUNT]: seedFromBaseline(MOUNT, current, { id: 'd1' }) },
  )
  const s = begin({ kind: 'design', design: 'd1' }, 'd1', Object.fromEntries(Object.entries(set).map(([m, def]) => [m, { file: `sketches/${m}.yaml`, hash: '', def }])))
  const idx = designIndex(payload, s, current)
  return { set, design: idx, canvas: canvasIndex(current, idx, set) }
}
const edit = (e: Extract<DesignEditOp, { op: 'edit' }>['edit']): DesignEditOp => ({ op: 'edit', sketch: MOUNT, edit: e })
const ids = (m: ReadonlyMap<string, unknown>) => [...m.keys()]

describe('X60 画布索引：刚复制出的设计 = 当前版本', () => {
  it('模块、关系、接口、参与者、分层逐项相同（含次序），什么都不丢', () => {
    const { canvas } = design()
    const c = canvas.index
    expect(ids(c.modules)).toEqual(ids(current.modules))
    expect(ids(c.relations)).toEqual(ids(current.relations))
    expect([...c.relations.values()].map(r => [r.from, r.to])).toEqual([...current.relations.values()].map(r => [r.from, r.to]))
    expect(ids(c.actors)).toEqual(ids(current.actors))
    expect([...c.childrenOf.entries()]).toEqual([...current.childrenOf.entries()])
    expect(c.strata.get(MOUNT)!.map(s => [s.id, s.members])).toEqual(current.strata.get(MOUNT)!.map(s => [s.id, s.members]))
    expect(canvas.dropped).toEqual({ modules: [], relations: [], interfaces: [] })
    // 设计索引本身缺上下文（D1–D3）：孙模块、参与者、上一层的关系
    const { design: d } = design()
    expect(d.relations.has('rel.ax-by')).toBe(false)
    expect(d.actors.has('actor.user')).toBe(false)
  })

  it('草图没写的字段取底里的（职责）', () => {
    expect(design().canvas.index.modules.get('fe.ui.a')!.responsibility).toBe('甲的职责')
  })
})

describe('X60 两套索引的边界：草图范围内的模块、关系集合相同', () => {
  const cases: [string, DesignEditOp[]][] = [
    ['未改动', []],
    ['删关系', [edit({ op: 'removeRelation', id: 'rel.a-b' })]],
    ['删模块', [{ op: 'remove', sketch: MOUNT, id: 'fe.ui.c' }]],
    ['新增模块与关系', [edit({ op: 'addModule', parent: MOUNT, name: 'D', id: 'fe.ui.d' }), edit({ op: 'setStratum', id: 'fe.ui.d', stratum: 'low' }), edit({ op: 'connect', from: 'fe.ui.a', to: 'fe.ui.d', type: 'queries' })]],
    ['改 ID', [{ op: 'rename', sketch: MOUNT, id: 'fe.ui.a', newId: 'fe.ui.alpha' }]],
    ['合并', [{ op: 'merge', sketch: MOUNT, ids: ['fe.ui.b', 'fe.ui.c'], name: 'BC', id: 'fe.ui.bc' }]],
    ['拆分', [{ op: 'split', sketch: MOUNT, id: 'fe.ui.c', parts: [{ name: 'C1', id: 'fe.ui.c1' }, { name: 'C2', id: 'fe.ui.c2' }] }]],
  ]
  for (const [name, ops] of cases)
    it(name, () => {
      const { design: d, canvas } = design(...ops)
      const a = mountScope(canvas.index, MOUNT)
      const b = mountScope(d, MOUNT)
      expect(a.modules.sort()).toEqual(b.modules.sort())
      expect(a.relations.sort()).toEqual(b.relations.sort())
    })
})

describe('X60 草图的删除、改动在画布上生效；上下文按血缘接上，接不上的丢掉并计数', () => {
  it('删关系：草图那一层的关系不再画；更深一层的照旧', () => {
    const { canvas } = design(edit({ op: 'removeRelation', id: 'rel.a-b' }))
    expect(canvas.index.relations.has('rel.a-b')).toBe(false)
    expect(canvas.index.relations.has('rel.ax-by')).toBe(true)
    const v = projectLevel(canvas.index, MOUNT)
    expect(v.edges.flatMap(e => e.relationIds)).not.toContain('rel.a-b')
  })

  it('删模块：连同子树去掉；连到子树的关系丢掉并计数', () => {
    const { canvas } = design({ op: 'remove', sketch: MOUNT, id: 'fe.ui.c' })
    expect(canvas.index.modules.has('fe.ui.c')).toBe(false)
    expect(canvas.index.modules.has('fe.ui.c.z')).toBe(false)
    expect(canvas.dropped.modules).toEqual(['fe.ui.c', 'fe.ui.c.z'])
    expect(canvas.dropped.relations).toEqual(['rel.ax-cz'])
    expect(projectLevel(canvas.index, MOUNT).nodes.map(n => n.id)).not.toContain('fe.ui.c')
  })

  it('改 ID：子树跟着换前缀，更深一层与参与者的关系接到新 ID 上', () => {
    const { canvas } = design({ op: 'rename', sketch: MOUNT, id: 'fe.ui.a', newId: 'fe.ui.alpha' })
    const c = canvas.index
    expect(c.modules.has('fe.ui.a')).toBe(false)
    expect(c.modules.get('fe.ui.alpha.x')?.parentId).toBe('fe.ui.alpha')
    expect(c.relations.get('rel.ax-by')).toMatchObject({ from: 'fe.ui.alpha.x', to: 'fe.ui.b.y' })
    expect(c.relations.get('rel.user-a')).toMatchObject({ from: 'actor.user', to: 'fe.ui.alpha.x' })
    expect(canvas.dropped.relations).toEqual([])
  })

  it('合并：来源成为「结果.来源短名」子模块（X12），孙模块与关系跟着走', () => {
    const { canvas } = design({ op: 'merge', sketch: MOUNT, ids: ['fe.ui.b', 'fe.ui.c'], name: 'BC', id: 'fe.ui.bc' })
    const c = canvas.index
    expect(c.childrenOf.get('fe.ui.bc')?.sort()).toEqual(['fe.ui.bc.b', 'fe.ui.bc.c'])
    expect(c.modules.get('fe.ui.bc.b.y')?.parentId).toBe('fe.ui.bc.b')
    expect(c.relations.get('rel.ax-by')).toMatchObject({ from: 'fe.ui.a.x', to: 'fe.ui.bc.b.y' })
    expect(c.strata.get(MOUNT)!.flatMap(s => s.members)).toContain('fe.ui.bc')
  })

  it('拆分：来源接不上（一对多），连同子树去掉并计数', () => {
    const { canvas } = design({ op: 'split', sketch: MOUNT, id: 'fe.ui.c', parts: [{ name: 'C1', id: 'fe.ui.c1' }, { name: 'C2', id: 'fe.ui.c2' }] })
    const c = canvas.index
    expect(c.modules.has('fe.ui.c1') && c.modules.has('fe.ui.c2')).toBe(true)
    expect(c.modules.has('fe.ui.c.z')).toBe(false)
    expect(canvas.dropped.relations).toEqual(['rel.ax-cz'])
  })

  it('新增模块排在后面、没有更深一层；新增关系排在后面', () => {
    const { canvas } = design(edit({ op: 'addModule', parent: MOUNT, name: 'D', id: 'fe.ui.d' }), edit({ op: 'setStratum', id: 'fe.ui.d', stratum: 'low' }), edit({ op: 'connect', from: 'fe.ui.a', to: 'fe.ui.d', type: 'queries' }))
    const c = canvas.index
    expect(ids(c.modules).at(-1)).toBe('fe.ui.d')
    expect(c.childrenOf.get('fe.ui.d')).toEqual([])
    const last = [...c.relations.values()].at(-1)!
    expect([last.from, last.to]).toEqual(['fe.ui.a', 'fe.ui.d'])
    expect(c.strata.get(MOUNT)!.find(s => s.id === 'low')!.members).toEqual(['fe.ui.b', 'fe.ui.c', 'fe.ui.d'])
  })
})

describe('X60 负例：草图与当前版本分歧时，草图写了的关系以草图为准（不被当前版本同 ID 的关系吞掉）', () => {
  /** 当前版本相对设计的基线变了：rel.a-b 的端点改到更深一层（不再写在 fe.ui 这一层），另加一条 ID 恰好与草图新关系相同的上下文关系 */
  const CURRENT_FILES: RawFile[] = raw.map(f =>
    f.path === 'modules/all.yaml'
      ? {
          ...f,
          text: f.text
            .replace('{ id: rel.a-b, from: fe.ui.a, to: fe.ui.b, type: queries }', '{ id: rel.a-b, from: fe.ui.a.x, to: fe.ui.b.y, type: queries }')
            .concat('  - { id: rel.dup, from: core.api, to: fe.ui, type: notifies }\n'),
        }
      : f,
  )
  const drifted: ModelIndex = loadModel(CURRENT_FILES).index
  function designOn(cur: ModelIndex, ...ops: DesignEditOp[]) {
    const set: SketchSet = ops.reduce<SketchSet>(
      (s, op) => {
        const r = applyDesignEdit(s, op, ctx)
        if (!r.ok) throw new Error(r.reason)
        return r.design
      },
      { [MOUNT]: seedFromBaseline(MOUNT, current, { id: 'd1' }) },
    )
    const s = begin({ kind: 'design', design: 'd1' }, 'd1', { [MOUNT]: { file: `sketches/${MOUNT}.yaml`, hash: '', def: set[MOUNT] } })
    return canvasIndex(cur, designIndex(payload, s, cur), set, current)
  }

  it('当前版本把关系挪出了这一层：草图里仍写在这一层的那条照草图画（a → b），不画成当前版本的 a.x → b.y', () => {
    expect(drifted.relations.get('rel.a-b')).toMatchObject({ from: 'fe.ui.a.x', to: 'fe.ui.b.y' })
    const c = designOn(drifted).index
    expect(c.relations.get('rel.a-b')).toMatchObject({ from: 'fe.ui.a', to: 'fe.ui.b' })
    expect(projectLevel(c, MOUNT).edges.flatMap(e => e.relationIds)).toContain('rel.a-b')
  })

  it('当前版本后来有了同 ID 的关系：草图新加的那条（同 ID）以草图为准，不被吞掉', () => {
    const c = designOn(drifted, edit({ op: 'connect', from: 'fe.ui.a', to: 'fe.ui.c', type: 'commands', id: 'rel.dup' })).index
    expect(c.relations.get('rel.dup')).toMatchObject({ from: 'fe.ui.a', to: 'fe.ui.c', type: 'commands' })
    expect([...c.relations.keys()].filter(id => id === 'rel.dup')).toHaveLength(1)
  })

  it('草图删了的关系，当前版本把它挪出了这一层：也不画（删除以草图为准）', () => {
    const c = designOn(drifted, edit({ op: 'removeRelation', id: 'rel.a-b' })).index
    expect(c.relations.has('rel.a-b')).toBe(false)
  })
})
