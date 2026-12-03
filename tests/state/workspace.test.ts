/** 工作区规则（LY-3、LY-8–LY-12 与细化，ADR-0064；第二十三轮按情境固定排布，ADR-0067；第二十六轮看类标签、新排布表、占满、定位，ADR-0083）：视图区排布与开合是一个值，纯函数穷举 */
import { describe, expect, it } from 'vitest'
import {
  DEFAULT_ARRANGEMENTS,
  DEFAULT_SIDEBAR_WIDTH,
  DEFAULT_WIDTH,
  EMPTY_WORKSPACE,
  defaultSidebarOpen,
  docGroupOf,
  initialWorkspace,
  isResident,
  layoutContextOf,
  normalize,
  sectionOf,
  viewsShownOf,
  viewKey,
  workspaceTransition,
  type DocRef,
  type WorkspaceAction,
  type WorkspaceState,
} from '../../src/state/transition'

const src = (path: string, line?: number): DocRef => ({ kind: 'source', path, ...(line ? { line } : {}) })
const run = (s: WorkspaceState, ...actions: WorkspaceAction[]) => actions.reduce(workspaceTransition, s)
/** 各组的标签键；视图标签写类型名，预览位里的标签带 ~（IA-17：只有一个） */
const groups = (s: WorkspaceState) => s.groups.map(g => g.tabs.map(t => (t.kind === 'view' ? `${t.view}${isResident(s, t.id) ? '' : '~'}` : `${t.id}~`)))
const actives = (s: WorkspaceState) => s.groups.map(g => g.active)
const V = viewKey
const ctx = (context: WorkspaceState['context']): WorkspaceAction => ({ type: 'setContext', context })
/** LY-26：自由情境的一组（看 │ 读） */
const FREE = ['explainer', 'description', 'check']
const SC_TOP = ['sequence']
const READ = ['explainer', 'description', 'check']
/** LY-31（ADR-0092）：草图一组——对话在底部对话条、改动在侧栏页，不再占格 */
const SK = ['explainer', 'description']

describe('LY-11 排布由情境推出（固定排布表）', () => {
  it('LY-26 自由 = 一组〔输入输出 矩阵 │ 图解 描述 核对〕、下组空（折成一条，LY-10f），图解激活', () => {
    expect(groups(EMPTY_WORKSPACE)).toEqual([FREE, []])
    expect(actives(EMPTY_WORKSPACE)).toEqual([V('explainer'), null])
    expect(EMPTY_WORKSPACE.context).toBe('free')
  })
  it('LY-26 场景 = 上〔时序图 输入输出 矩阵〕下〔图解 描述 核对〕，时序图与图解激活，约 46/54', () => {
    const s = run(EMPTY_WORKSPACE, ctx('scenario'))
    expect(groups(s)).toEqual([SC_TOP, READ])
    expect(actives(s)).toEqual([V('sequence'), V('explainer')])
    expect(s.split).toBe(0.46)
  })
  it('LY-31（ADR-0092）草图编辑 = 一组〔图解 描述 核对 输入输出 矩阵〕、下组空，图解激活（对话、改动不再占格）', () => {
    const s = run(EMPTY_WORKSPACE, ctx('sketch'))
    expect(groups(s)).toEqual([SK, []])
    expect(actives(s)).toEqual([V('explainer'), null])
    expect(groups(initialWorkspace('sketch'))).toEqual(groups(s))
  })
  it('回到自由情境即回到自由的排布；同一情境无动作', () => {
    const s = run(EMPTY_WORKSPACE, ctx('scenario'), ctx('free'))
    expect(groups(s)).toEqual(groups(EMPTY_WORKSPACE))
    expect(workspaceTransition(s, ctx('free'))).toBe(s)
  })
  it('LY-11c 情境优先级：草图 > 场景 > 自由', () => {
    expect(layoutContextOf(false, false)).toBe('free')
    expect(layoutContextOf(true, false)).toBe('scenario')
    expect(layoutContextOf(true, true)).toBe('sketch')
    expect(layoutContextOf(false, true)).toBe('sketch')
  })
  it('LY-10a、IA-17 预览位开在排布表指定的组：三种情境都在上组末尾；换情境时随表移过去', () => {
    expect([docGroupOf('free'), docGroupOf('scenario'), docGroupOf('sketch')]).toEqual([0, 0, 0])
    const free = run(EMPTY_WORKSPACE, { type: 'open', doc: src('a.ts') })
    expect(groups(free)).toEqual([[...FREE, 'src:a.ts~'], []])
    expect(actives(free)).toEqual(['src:a.ts', null])
    const sc = run(free, ctx('scenario'))
    expect(groups(sc)).toEqual([[...SC_TOP, 'src:a.ts~'], READ])
    const sk = run(free, ctx('sketch'))
    expect(groups(sk)).toEqual([[...SK, 'src:a.ts~'], []])
  })
  it('LY-40 迁移：旧版留下的对话、问题、改动标签在规整时丢掉（不再是资料种类）', () => {
    const old = { id: 'dlg', kind: 'doc', doc: { kind: 'dialogue' }, preview: false } as unknown as WorkspaceState['groups'][0]['tabs'][0]
    const issues = { id: 'issues', kind: 'doc', doc: { kind: 'issues' }, preview: false } as unknown as WorkspaceState['groups'][0]['tabs'][0]
    const s = normalize({ ...EMPTY_WORKSPACE, groups: [{ tabs: [...EMPTY_WORKSPACE.groups[0].tabs, old, issues], active: 'dlg' }, EMPTY_WORKSPACE.groups[1]] })
    expect(groups(s)).toEqual([FREE, []])
    expect(actives(s)[0]).toBe(V('explainer'))
  })
})

describe('LY-10e 固定：不可拖、不可跨组', () => {
  it('规整按排布表把每个标签放回表定的组与次序（不管原来在哪），去重', () => {
    const t = EMPTY_WORKSPACE.groups[0].tabs
    const messy = normalize({
      ...EMPTY_WORKSPACE,
      groups: [
        { tabs: [{ id: 'src:a.ts', kind: 'doc', doc: src('a.ts') }, t[2], t[2]], active: t[2].id },
        { tabs: [t[1], t[0]], active: t[0].id },
      ],
    })
    expect(groups(messy)).toEqual([[...FREE, 'src:a.ts~'], []])
    expect(actives(messy)).toEqual([V('check'), null])
  })
  it('IA-17 规整时预览位只留最后一个（旧状态里多出来的丢掉）', () => {
    const s = normalize({
      ...EMPTY_WORKSPACE,
      groups: [
        {
          tabs: [...EMPTY_WORKSPACE.groups[0].tabs, { id: 'src:a.ts', kind: 'doc', doc: src('a.ts') }, { id: V('matrix'), kind: 'view', view: 'matrix' }],
          active: 'src:a.ts',
        },
        EMPTY_WORKSPACE.groups[1],
      ],
    })
    expect(groups(s)).toEqual([[...FREE, 'matrix~'], []])
    expect(actives(s)).toEqual([V('explainer'), null])
  })
  it('没有挪动标签的意图（move 已删）：未知意图类型不改状态的类型层面保证由 WorkspaceAction 联合给出', () => {
    // @ts-expect-error move 已删（LY-10 修订，ADR-0067）
    const a: WorkspaceAction = { type: 'move', id: V('check'), group: 1, index: 0 }
    expect(a.type).toBe('move')
  })
  it('常驻的视图标签丢了会补回表里的位置；不该在的时序图移出', () => {
    const bare: WorkspaceState = {
      ...EMPTY_WORKSPACE,
      groups: [
        { tabs: [], active: null },
        { tabs: [], active: null },
      ],
    }
    expect(groups(normalize(bare))).toEqual([FREE, []])
    expect(groups(normalize({ ...bare, context: 'scenario' }))).toEqual([SC_TOP, READ])
    const stray = normalize({
      ...EMPTY_WORKSPACE,
      groups: [
        { tabs: [...EMPTY_WORKSPACE.groups[0].tabs, { id: V('sequence'), kind: 'view', view: 'sequence' }], active: V('sequence') },
        EMPTY_WORKSPACE.groups[1],
      ],
    })
    expect(groups(stray)).toEqual([FREE, []])
    expect(actives(stray)).toEqual([V('explainer'), null])
  })
  it('LY-10f 下组没有标签时 active 为空（呈现层折成一条）；自由情境开关资料后下组仍空', () => {
    const s = run(EMPTY_WORKSPACE, { type: 'open', doc: src('a.ts') }, { type: 'close', id: 'src:a.ts' })
    expect(groups(s)).toEqual([FREE, []])
    expect(actives(s)[1]).toBeNull()
  })
})

describe('LY-9 常驻', () => {
  it('IA-17 常驻：自由、场景是图解、描述、核对，设计是图解、检视；时序图在场景常驻；输入输出、关系总览、履历不常驻', () => {
    for (const c of ['free', 'scenario', 'sketch'] as const) {
      const s = run(EMPTY_WORKSPACE, ctx(c))
      for (const v of c === 'sketch' ? (['explainer', 'description'] as const) : (['explainer', 'description', 'check'] as const)) {
        expect(isResident(s, V(v))).toBe(true)
        expect(workspaceTransition(s, { type: 'close', id: V(v) })).toBe(s)
      }
      for (const v of ['io', 'matrix', 'history'] as const) expect(isResident(s, V(v))).toBe(false)
    }
    expect(isResident(run(EMPTY_WORKSPACE, ctx('sketch')), V('check'))).toBe(false)
    expect(isResident(EMPTY_WORKSPACE, V('sequence'))).toBe(false)
    const sc = run(EMPTY_WORKSPACE, ctx('scenario'))
    expect(isResident(sc, V('sequence'))).toBe(true)
    expect(workspaceTransition(sc, { type: 'close', id: V('sequence') })).toBe(sc)
    expect(isResident(EMPTY_WORKSPACE, 'src:a.ts')).toBe(false)
  })
  it('LY-9a 退出场景时时序图移出；资料标签照样可关', () => {
    const s = run(EMPTY_WORKSPACE, ctx('scenario'), ctx('free'))
    expect(groups(s).flat()).not.toContain('sequence')
    const f = run(EMPTY_WORKSPACE, { type: 'open', doc: src('a.ts') }, { type: 'close', id: 'src:a.ts' })
    expect(groups(f)).toEqual(groups(EMPTY_WORKSPACE))
  })
  it('LY-31（ADR-0092）草图里没有常驻资料（对话、改动移出视图区）；离开再回来恢复上次的激活（LY-11e）', () => {
    const sk = run(EMPTY_WORKSPACE, ctx('sketch'))
    expect([isResident(sk, 'dlg'), isResident(sk, 'changes')]).toEqual([false, false])
    const back = run(sk, { type: 'activate', id: V('description') }, ctx('free'), ctx('sketch'))
    expect(actives(back)).toEqual([V('description'), null])
  })
})

describe('LY-9c、LY-11e 进出场景的激活', () => {
  it('进场景：时序图在上组且激活（ADR-0067：对「不做自动打开」的有意例外）', () => {
    const s = run(EMPTY_WORKSPACE, { type: 'activate', id: V('check') }, ctx('scenario'))
    expect(actives(s)[0]).toBe(V('sequence'))
  })
  it('场景中人切到别的标签不被拉回：换步、换场景都不改情境，工作区不动', () => {
    const s = run(EMPTY_WORKSPACE, ctx('scenario'), { type: 'open', doc: src('a.ts') })
    expect(actives(s)[0]).toBe('src:a.ts')
    expect(run(s, ctx('scenario'))).toBe(s)
  })
  it('退出场景后回到进场景前选中的标签', () => {
    const before = run(EMPTY_WORKSPACE, { type: 'open', doc: src('a.ts') }, { type: 'activate', id: V('check') })
    expect(actives(before)).toEqual([V('check'), null])
    const out = run(before, ctx('scenario'), { type: 'activate', id: V('description') }, { type: 'activate', id: 'src:a.ts' }, ctx('free'))
    expect(actives(out)).toEqual([V('check'), null])
  })
  it('再进同一情境恢复上次离开时的激活；场景的上组例外，总是时序图', () => {
    const sc = run(EMPTY_WORKSPACE, ctx('scenario'), { type: 'activate', id: V('check') }, ctx('free'), ctx('scenario'))
    expect(actives(sc)).toEqual([V('sequence'), V('check')])
    const sk = run(EMPTY_WORKSPACE, ctx('sketch'), { type: 'activate', id: V('description') }, ctx('free'), ctx('sketch'))
    expect(actives(sk)[0]).toBe(V('description'))
  })
  it('记下的激活标签已不在（资料关了）时取表的缺省', () => {
    const s = run(EMPTY_WORKSPACE, { type: 'open', doc: src('a.ts') }, ctx('scenario'), { type: 'close', id: 'src:a.ts' }, ctx('free'))
    expect(actives(s)).toEqual([V('explainer'), null])
  })
})

describe('LY-8 标签', () => {
  it('同一份资料再打开只激活它，源代码更新目标行', () => {
    const s = run(EMPTY_WORKSPACE, { type: 'open', doc: src('a.ts') }, { type: 'activate', id: V('check') }, { type: 'open', doc: src('a.ts', 12) })
    expect(groups(s)[0]).toEqual([...FREE, 'src:a.ts~'])
    expect(actives(s)[0]).toBe('src:a.ts')
    const t = s.groups[0].tabs.find(x => x.id === 'src:a.ts')
    expect(t?.kind === 'doc' && t.doc).toEqual(src('a.ts', 12))
  })
  it('IA-17（W6）一个预览位：资料、依据、看接口来去、关系总览、履历都开在这里，新开的替换旧的；没有固定', () => {
    const s = run(EMPTY_WORKSPACE, { type: 'open', doc: src('a.ts') }, { type: 'open', doc: src('b.ts') })
    expect(groups(s)[0]).toEqual([...FREE, 'src:b.ts~'])
    const m = run(s, { type: 'openView', view: 'matrix' })
    expect(groups(m)[0]).toEqual([...FREE, 'matrix~'])
    expect(actives(m)[0]).toBe(V('matrix'))
    const e = run(m, { type: 'open', doc: { kind: 'evidence', anchor: 'r:x' } })
    expect(groups(e)[0]).toEqual([...FREE, 'evidence:r:x~'])
    expect(groups(run(e, { type: 'openView', view: 'io' }, { type: 'openView', view: 'history' }))[0]).toEqual([...FREE, 'history~'])
    // @ts-expect-error pin 已删（IA-17：不设固定）
    const a: WorkspaceAction = { type: 'pin', id: 'src:b.ts' }
    expect(a.type).toBe('pin')
  })
  it('IA-17 设计里预览位只开文档与依据（D 表）：看接口来去、关系总览、履历不开；进设计时原有的这几种移出', () => {
    const sk = run(EMPTY_WORKSPACE, ctx('sketch'))
    expect(run(sk, { type: 'openView', view: 'matrix' })).toBe(sk)
    expect(groups(run(sk, { type: 'open', doc: { kind: 'evidence', anchor: 'm:a@design:d' } }))[0]).toEqual([...SK, 'evidence:m:a@design:d~'])
    expect(groups(run(EMPTY_WORKSPACE, { type: 'openView', view: 'io' }, ctx('sketch')))[0]).toEqual(SK)
  })
  it('预览能关；关后激活左邻（常驻标签）', () => {
    const s = run(EMPTY_WORKSPACE, { type: 'openView', view: 'matrix' }, { type: 'close', id: V('matrix') })
    expect(groups(s)[0]).toEqual(FREE)
    expect(actives(s)[0]).toBe(V('check'))
  })
})

describe('LY-10b、LY-12、LY-3 分隔、开合与宽度', () => {
  it('分隔比例 0.2–0.8，按情境记下，回到这个情境即用它', () => {
    expect(run(EMPTY_WORKSPACE, { type: 'setSplit', split: 0.95 }).split).toBe(0.8)
    const s = run(EMPTY_WORKSPACE, ctx('scenario'), { type: 'setSplit', split: 0.1 })
    expect(s.split).toBe(0.2)
    expect(s.splits).toEqual({ scenario: 0.2 })
    expect(run(s, ctx('free')).split).toBe(DEFAULT_ARRANGEMENTS.free.split)
    expect(run(s, ctx('free'), ctx('scenario')).split).toBe(0.2)
  })
  it('视图区可整体收起，标签保留', () => {
    const s = run(EMPTY_WORKSPACE, { type: 'setCollapsed', collapsed: true })
    expect(s.collapsed).toBe(true)
    expect(s.groups).toBe(EMPTY_WORKSPACE.groups)
    expect(workspaceTransition(s, { type: 'setCollapsed', collapsed: true })).toBe(s)
  })
  it('视图区宽度 0.2–0.75，缺省 0.36', () => {
    expect(EMPTY_WORKSPACE.width).toBe(DEFAULT_WIDTH)
    expect(run(EMPTY_WORKSPACE, { type: 'setWidth', width: 0.9 }).width).toBe(0.75)
  })
  it('LY-3 侧栏：只由人开合，宽度 200–400；≥ 1440 缺省展开', () => {
    expect(EMPTY_WORKSPACE.sidebar).toEqual({ open: false, width: DEFAULT_SIDEBAR_WIDTH })
    const s = run(EMPTY_WORKSPACE, { type: 'setSidebar', open: true }, { type: 'setSidebar', width: 999 })
    expect(s.sidebar).toEqual({ open: true, width: 400 })
    expect(defaultSidebarOpen(1440)).toBe(true)
    expect(defaultSidebarOpen(1439)).toBe(false)
    expect(run(s, ctx('scenario'), { type: 'open', doc: src('a.ts') }).sidebar).toBe(s.sidebar)
  })
  it('读回本机记忆：分隔比例按当前情境取，开合宽度按读回的；标签不受影响', () => {
    const s = run(EMPTY_WORKSPACE, { type: 'restore', splits: { free: 0.5, sketch: 9 }, collapsed: true, width: 0.3, sidebar: { open: true, width: 260 } })
    expect(groups(s)).toEqual(groups(EMPTY_WORKSPACE))
    expect([s.split, s.splits.sketch]).toEqual([0.5, 0.8])
    expect([s.collapsed, s.width, s.sidebar]).toEqual([true, 0.3, { open: true, width: 260 }])
  })
})

describe('LY-26 看 / 读分段', () => {
  it('输入输出、矩阵、时序图是「看」；图解、描述、核对与资料是「读」（「做」的对话、改动移出标签，ADR-0092）', () => {
    const sec = (st: WorkspaceState) => st.groups.map(g => g.tabs.map(sectionOf))
    expect(sec(EMPTY_WORKSPACE)).toEqual([['read', 'read', 'read'], []])
    expect(sec(run(EMPTY_WORKSPACE, ctx('scenario'), { type: 'openView', view: 'io' }))).toEqual([
      ['see', 'see'],
      ['read', 'read', 'read'],
    ])
    expect(sec(run(EMPTY_WORKSPACE, ctx('sketch'), { type: 'open', doc: src('a.ts') }))).toEqual([['read', 'read', 'read'], []])
  })
  it('同时最多三块内容区：画布、上组、下组——排布表恒为两组', () => {
    for (const c of ['free', 'scenario', 'sketch'] as const) expect(DEFAULT_ARRANGEMENTS[c].groups).toHaveLength(2)
  })
})

describe('LY-27 占满', () => {
  it('视图区占满、画布占满；再点同一个即还原；不改宽度；互相切换', () => {
    const v = run(EMPTY_WORKSPACE, { type: 'setFill', fill: 'view' })
    expect(v.fill).toBe('view')
    expect(v.width).toBe(EMPTY_WORKSPACE.width)
    expect(viewsShownOf(v)).toBe(true)
    expect(run(v, { type: 'setFill', fill: 'view' }).fill).toBe('none')
    const c = run(v, { type: 'setFill', fill: 'canvas' })
    expect([c.fill, viewsShownOf(c)]).toEqual(['canvas', false])
    expect(run(c, { type: 'setFill', fill: 'none' }).fill).toBe('none')
    expect(workspaceTransition(EMPTY_WORKSPACE, { type: 'setFill', fill: 'none' })).toBe(EMPTY_WORKSPACE)
  })
  it('画布占满与收起视图区是同一件事：从画布占满展开视图区即还原；占满不改排布与激活标签', () => {
    const c = run(EMPTY_WORKSPACE, { type: 'openView', view: 'matrix' }, { type: 'setFill', fill: 'canvas' })
    const back = run(c, { type: 'setCollapsed', collapsed: false })
    expect([back.fill, back.collapsed, viewsShownOf(back)]).toEqual(['none', false, true])
    expect(actives(back)).toEqual([V('matrix'), null])
    const col = run(EMPTY_WORKSPACE, { type: 'setCollapsed', collapsed: true })
    expect(viewsShownOf(col)).toBe(false)
    expect(run(col, { type: 'setFill', fill: 'canvas' }, { type: 'setFill', fill: 'canvas' }).collapsed).toBe(false)
  })
})

describe('C7 定位', () => {
  const target = { view: 'matrix' as const, rows: ['state.desk.browse'], note: '带内直连 4 条' }
  it('在预览位打开关系总览并记下定位；画布占满、收起时先露出视图区', () => {
    const s = run(EMPTY_WORKSPACE, { type: 'setFill', fill: 'canvas' }, { type: 'locate', target })
    expect(actives(s)[0]).toBe(V('matrix'))
    expect(s.locate).toEqual(target)
    expect(viewsShownOf(s)).toBe(true)
    const sk = run(EMPTY_WORKSPACE, ctx('sketch'), { type: 'locate', target })
    expect(actives(sk)).toEqual([V('explainer'), null]) // IA-17：设计里没有关系总览
  })
  it('用户再操作即清：换标签、关标签、换情境、打开资料；locate null 也清', () => {
    const s = run(EMPTY_WORKSPACE, { type: 'locate', target })
    expect(run(s, { type: 'activate', id: V('check') }).locate).toBeNull()
    expect(run(s, ctx('scenario')).locate).toBeNull()
    expect(run(s, { type: 'open', doc: src('a.ts') }).locate).toBeNull()
    expect(run(s, { type: 'locate', target: null }).locate).toBeNull()
    // 分隔、宽度这类调整不算「再操作」
    expect(run(s, { type: 'setWidth', width: 0.5 }).locate).toEqual(target)
  })
})

describe('LY-36 对话条（ADR-0092）', () => {
  it('缺省收着、高度 0.5；展开 / 收起；高度夹在 0.25–0.75；没变化返回原状态', () => {
    expect(EMPTY_WORKSPACE.dialogue).toEqual({ open: false, height: 0.5 })
    const o = run(EMPTY_WORKSPACE, { type: 'setDialogueBar', open: true })
    expect(o.dialogue.open).toBe(true)
    expect(run(o, { type: 'setDialogueBar', height: 0.9 }).dialogue.height).toBe(0.75)
    expect(run(o, { type: 'setDialogueBar', height: 0.1 }).dialogue.height).toBe(0.25)
    expect(workspaceTransition(o, { type: 'setDialogueBar', open: true })).toBe(o)
    expect(run(o, { type: 'setDialogueBar', open: false }).dialogue.open).toBe(false)
  })
  it('展开是人的动作：视图区收起、画布占满时一并露出视图区；收起不动视图区', () => {
    const c = run(EMPTY_WORKSPACE, { type: 'setFill', fill: 'canvas' }, { type: 'setDialogueBar', open: true })
    expect(viewsShownOf(c)).toBe(true)
    const col = run(EMPTY_WORKSPACE, { type: 'setCollapsed', collapsed: true }, { type: 'setDialogueBar', open: true })
    expect(col.collapsed).toBe(false)
  })
  it('换情境不动对话条（进草图不自动展开，Q7）', () => {
    const s = run(EMPTY_WORKSPACE, ctx('sketch'), ctx('scenario'))
    expect(s.dialogue).toEqual(EMPTY_WORKSPACE.dialogue)
  })
  it('restore 读回本机记下的高度（夹住），不读展开', () => {
    expect(run(EMPTY_WORKSPACE, { type: 'restore', dialogueHeight: 0.9 }).dialogue).toEqual({ open: false, height: 0.75 })
  })
})

describe('I8 flashBand（ADR-0092）', () => {
  it('每次请求序号加一（画布按序号变化闪一下），不改排布与选中', () => {
    const a = run(EMPTY_WORKSPACE, { type: 'flashBand', band: 'state' })
    const b = run(a, { type: 'flashBand', band: 'state' })
    expect([a.flash, b.flash]).toEqual([
      { band: 'state', seq: 1 },
      { band: 'state', seq: 2 },
    ])
    expect(groups(b)).toEqual(groups(EMPTY_WORKSPACE))
  })
})
