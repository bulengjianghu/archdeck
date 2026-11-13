/** 设计树（LY-4e，第二十三轮 R6，ADR-0067）：按系统层次、标出有草图的模块与改动数 / 未保存、缺省展开、画着它的那一张 */
import { describe, expect, it } from 'vitest'
import { loadModel, ROOT_MOUNT } from '../../src/model'
import { designTree, sheetOf, treeTarget } from '../../src/state/desk/designTree'

const { index } = loadModel([
  { path: 'system.yaml', text: 'system: { id: sys, name: 系统S }' },
  {
    path: 'm.yaml',
    text: `modules:
  - id: core
    name: Core
    kind: layer
    order: 1
    children:
      - id: core.a
        name: A
        children:
          - { id: core.a.x, name: X, children: [{ id: core.a.x.p, name: P }] }
          - { id: core.a.y, name: Y }
      - { id: core.b, name: B, children: [{ id: core.b.q, name: Q }] }
  - id: edge
    name: Edge
    kind: layer
    order: 2
    children:
      - { id: edge.c, name: C, children: [{ id: edge.c.r, name: R }] }
`,
  },
])
const sheet = (mount: string, current = false, changes = 0, dirty = false) => ({ mount, current, changes, dirty })
const ids = (rows: { id: string; depth: number }[]) => rows.map(r => `${'  '.repeat(r.depth)}${r.id}`)

describe('LY-4e 画着它的那一张', () => {
  it('层与第二级画在根草图上；更深的画在父模块那一张；不在索引里的按 ID 推', () => {
    expect(['core', 'core.a', 'edge.c'].map(id => sheetOf(index, id))).toEqual([ROOT_MOUNT, ROOT_MOUNT, ROOT_MOUNT])
    expect(sheetOf(index, 'core.a.x')).toBe('core.a')
    expect(sheetOf(index, 'core.a.x.p')).toBe('core.a.x')
    expect(sheetOf(index, 'core.a.new')).toBe('core.a')
    expect(sheetOf(index, 'zz')).toBe(ROOT_MOUNT)
    expect(sheetOf(index, ROOT_MOUNT)).toBe(ROOT_MOUNT)
  })
})

describe('LY-4e 设计树', () => {
  it('按系统层次列出；缺省展开到每一张草图的挂载点与当前张，其余收起', () => {
    const rows = designTree({ index, sheets: [sheet('core.a', true), sheet('edge.c')], current: 'core.a' })
    expect(ids(rows)).toEqual(['root', '  core', '    core.a', '      core.a.x', '      core.a.y', '    core.b', '  edge', '    edge.c', '      edge.c.r'])
    expect(rows[0].name).toBe('系统S')
    expect(rows.find(r => r.id === 'core.b')).toMatchObject({ parent: true, expanded: false })
  })
  it('有草图的模块带记号：改动数、未保存、当前张；画在当前张上的标 here', () => {
    const rows = designTree({ index, sheets: [sheet('core.a', true, 3, true), sheet('edge.c', false, 1)], current: 'core.a' })
    const by = (id: string) => rows.find(r => r.id === id)!
    expect(by('core.a').sheet).toEqual({ mount: 'core.a', current: true, changes: 3, dirty: true })
    expect(by('edge.c').sheet).toMatchObject({ changes: 1, dirty: false, current: false })
    expect(by('core.b').sheet).toBeNull()
    expect([by('core.a.x').here, by('core.a.x').sheetOf]).toEqual([true, 'core.a'])
    expect([by('edge.c.r').here, by('edge.c.r').sheetOf]).toEqual([false, 'edge.c'])
    expect([by('core.a').here, by('core.a').sheetOf]).toEqual([false, ROOT_MOUNT])
  })
  it('当前为根草图：层展开（根草图画到第二级），层与第二级都 here', () => {
    const rows = designTree({ index, sheets: [sheet(ROOT_MOUNT, true)], current: ROOT_MOUNT })
    expect(ids(rows)).toEqual(['root', '  core', '    core.a', '    core.b', '  edge', '    edge.c'])
    expect(rows.filter(r => r.here).map(r => r.id)).toEqual(['core', 'core.a', 'core.b', 'edge', 'edge.c'])
    expect(rows[0].sheet?.current).toBe(true)
  })
  it('选中的模块展开到它；人点的展开 / 收起优先于缺省', () => {
    const sel = designTree({ index, sheets: [sheet('core.a', true)], current: 'core.a', selected: 'edge.c.r' })
    expect(ids(sel)).toContain('      edge.c.r')
    const toggled = new Map([
      ['core.a', false],
      ['core.b', true],
    ])
    const rows = designTree({ index, sheets: [sheet('core.a', true)], current: 'core.a', toggled })
    expect(ids(rows)).not.toContain('      core.a.x')
    expect(ids(rows)).toContain('      core.b.q')
  })
  it('框线节点（frame:*）不在设计的索引里，不进树', () => {
    const rows = designTree({ index, sheets: [sheet(ROOT_MOUNT, true)], current: ROOT_MOUNT, toggled: new Map([['core.a', true]]) })
    expect(rows.some(r => r.id.startsWith('frame:'))).toBe(false)
  })
})

describe('LY-4e 第二十四轮改判（R3）单击去哪', () => {
  it('有自己草图的模块（有子模块，或设计里有挂在它身上的一张）：进它那一张、无选中', () => {
    expect(treeTarget(index, 'core.a', false)).toEqual({ mount: 'core.a', select: false })
    expect(treeTarget(index, 'core.a.x', false)).toEqual({ mount: 'core.a.x', select: false })
    // 设计里新加的、索引里还没有子模块，但已有自己那一张
    expect(treeTarget(index, 'core.a.y', true)).toEqual({ mount: 'core.a.y', select: false })
    const rows = designTree({ index, sheets: [sheet('core.a', true)], current: 'core.a' })
    expect(rows.find(r => r.id === 'core.a')!.go).toEqual({ mount: 'core.a', select: false })
  })
  it('叶子模块：去父模块那张并选中它；层去根草图并选中；根行 = 根草图、无选中', () => {
    expect(treeTarget(index, 'core.a.y', false)).toEqual({ mount: 'core.a', select: true })
    expect(treeTarget(index, 'core.a.x.p', false)).toEqual({ mount: 'core.a.x', select: true })
    expect(treeTarget(index, 'core', false)).toEqual({ mount: ROOT_MOUNT, select: true })
    expect(treeTarget(index, ROOT_MOUNT, true)).toEqual({ mount: ROOT_MOUNT, select: false })
    const rows = designTree({ index, sheets: [sheet('core.a', true)], current: 'core.a' })
    expect(rows.find(r => r.id === 'core.a.y')!.go).toEqual({ mount: 'core.a', select: true })
  })
  it('空推出张（SK-23）不进树的「草图」记号', () => {
    const rows = designTree({ index, sheets: [sheet('core.a'), { ...sheet('core.a.y', true), blank: true }], current: 'core.a.y' })
    expect(rows.find(r => r.id === 'core.a.y')!.sheet).toBeNull()
    expect(rows.find(r => r.id === 'core.a')!.sheet).not.toBeNull()
  })
})
