/** DL-92 基线之后已变（第二十五轮 R4.1，ADR-0076）：草图里出现、基线 → 当前版本结构改过、草图还是旧的 */
import { describe, expect, it } from 'vitest'
import { baselineDrift, type ModelIndex, type SketchDef } from '../../src/model'

/** 极简索引：用 buildIndex 太重，这里只填 baselineDrift 读的字段 */
function index(mods: Record<string, { parentId: string; kind?: string; role?: string }>, rels: Record<string, [string, string, string]>, ifs: Record<string, string> = {}): ModelIndex {
  return {
    rootId: 'sys',
    modules: new Map(Object.entries(mods).map(([id, m]) => [id, { id, name: id.toUpperCase(), kind: m.kind ?? 'component', role: m.role, parentId: m.parentId }])),
    relations: new Map(Object.entries(rels).map(([id, [from, to, type]]) => [id, { id, from, to, type }])),
    interfaces: new Map(Object.entries(ifs).map(([id, owner]) => [id, { id, name: id, owner }])),
  } as unknown as ModelIndex
}

const base = index(
  { core: { parentId: 'sys' }, 'core.a': { parentId: 'core' }, 'core.b': { parentId: 'core' }, 'core.c': { parentId: 'core' }, ui: { parentId: 'sys' }, 'ui.nav': { parentId: 'ui' } },
  { 'rel.ab': ['core.a', 'core.b', 'commands'], 'rel.bc': ['core.b', 'core.c', 'queries'], 'rel.gone': ['core.a', 'core.c', 'notifies'] },
  { 'if.a': 'core.a' },
)
const current = index(
  { core: { parentId: 'sys' }, 'core.a': { parentId: 'core', kind: 'service' }, 'core.b': { parentId: 'core' }, 'core.c': { parentId: 'core' }, ui: { parentId: 'sys' }, 'ui.nav': { parentId: 'ui' } },
  // rel.ab 的起点改到了 ui.nav；rel.bc 没变；rel.gone 去掉了
  { 'rel.ab': ['ui.nav', 'core.b', 'commands'], 'rel.bc': ['core.b', 'core.c', 'queries'] },
  { 'if.a': 'core.b' },
)
const sheet = (patch: Partial<SketchDef> = {}): SketchDef => ({
  id: 'd',
  mount: 'core',
  modules: [
    { id: 'core.a', name: 'A', kind: 'component' },
    { id: 'core.b', name: 'B' },
    { id: 'core.c', name: 'C' },
  ],
  relations: [
    { id: 'rel.ab', from: 'core.a', to: 'core.b', type: 'commands' },
    { id: 'rel.bc', from: 'core.b', to: 'core.c', type: 'queries' },
    { id: 'rel.gone', from: 'core.a', to: 'core.c', type: 'notifies' },
  ],
  interfaces: [{ id: 'if.a', name: 'IA', owner: 'core.a' }],
  ...patch,
})

describe('DL-92 baselineDrift', () => {
  it('列出草图里已过时的关系（改端点、已去掉）、模块字段（写了的 kind）与接口 owner；没变的不列', () => {
    const d = baselineDrift({ sketches: { core: sheet() }, baseline: base, current })
    expect(d.map(x => [x.key, x.fields])).toEqual([
      ['module:core.a', ['kind']],
      ['relation:rel.ab', ['from']],
      ['relation:rel.gone', ['gone']],
      ['interface:if.a', ['owner']],
    ])
    expect(d[1].message).toBe('关系 rel.ab 基线之后已改：当前版本是 UI.NAV → CORE.B（commands），草图还是 CORE.A → CORE.B（commands）')
  })
  it('草图已经是当前版本的样子、或没写那个字段：不列', () => {
    const s = sheet({
      modules: [{ id: 'core.a', name: 'A' }, { id: 'core.b', name: 'B' }, { id: 'core.c', name: 'C' }],
      relations: [{ id: 'rel.ab', from: 'ui.nav', to: 'core.b', type: 'commands' }],
      interfaces: [{ id: 'if.a', name: 'IA', owner: 'core.b' }],
    })
    expect(baselineDrift({ sketches: { core: s }, baseline: base, current })).toEqual([])
  })
  it('保留草图写法的（keeps）不列；基线与当前版本是同一份时为空', () => {
    const d = baselineDrift({ sketches: { core: sheet() }, baseline: base, current, kept: new Set(['rel.ab', 'rel.gone', 'core.a', 'if.a']) })
    expect(d).toEqual([])
    expect(baselineDrift({ sketches: { core: sheet() }, baseline: base, current: base })).toEqual([])
  })
  it('按当前版本更新：关系换端点（不在本张的端点加引用节点）、去掉的关系删掉、模块字段改掉；接口 owner 一步改不了', () => {
    const d = baselineDrift({ sketches: { core: sheet() }, baseline: base, current })
    expect(d.find(x => x.id === 'rel.ab')!.refresh).toEqual([
      { op: 'edit', sketch: 'core', edit: { op: 'removeRelation', id: 'rel.ab' } },
      { op: 'edit', sketch: 'core', edit: { op: 'addReference', id: 'ui.nav' } },
      { op: 'edit', sketch: 'core', edit: { op: 'connect', id: 'rel.ab', from: 'ui.nav', to: 'core.b', type: 'commands' } },
    ])
    expect(d.find(x => x.id === 'core.a')!.refresh).toEqual([{ op: 'edit', sketch: 'core', edit: { op: 'updateModule', id: 'core.a', patch: { kind: 'service' } } }])
    expect(d.find(x => x.id === 'if.a')!.refresh).toBeNull()
  })
})

