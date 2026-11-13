/** 工作区规则（LY-3、LY-8–LY-12 与细化，ADR-0064；第二十三轮按情境固定排布，ADR-0067）：视图区排布与开合是一个值，纯函数穷举 */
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
  viewKey,
  workspaceTransition,
  type DocRef,
  type WorkspaceAction,
  type WorkspaceState,
} from '../../src/state/transition'

const src = (path: string, line?: number): DocRef => ({ kind: 'source', path, ...(line ? { line } : {}) })
const run = (s: WorkspaceState, ...actions: WorkspaceAction[]) => actions.reduce(workspaceTransition, s)
/** 各组的标签键；视图标签写类型名，预览的资料标签带 ~ */
const groups = (s: WorkspaceState) => s.groups.map(g => g.tabs.map(t => (t.kind === 'view' ? t.view : `${t.id}${t.preview ? '~' : ''}`)))
const actives = (s: WorkspaceState) => s.groups.map(g => g.active)
const V = viewKey
const ctx = (context: WorkspaceState['context']): WorkspaceAction => ({ type: 'setContext', context })

describe('LY-11 排布由情境推出（固定排布表）', () => {
  it('自由 = 上〔图解 描述 核对〕、下组空（折成一条，LY-10f），图解激活', () => {
    expect(groups(EMPTY_WORKSPACE)).toEqual([['explainer', 'description', 'check'], []])
    expect(actives(EMPTY_WORKSPACE)).toEqual([V('explainer'), null])
    expect(EMPTY_WORKSPACE.context).toBe('free')
  })
  it('场景 = 上〔时序图〕下〔图解 描述 核对〕，时序图与图解激活，约 46/54', () => {
    const s = run(EMPTY_WORKSPACE, ctx('scenario'))
    expect(groups(s)).toEqual([['sequence'], ['explainer', 'description', 'check']])
    expect(actives(s)).toEqual([V('sequence'), V('explainer')])
    expect(s.split).toBe(0.46)
  })
  it('LY-11a、LY-11d、LY-17 草图编辑 = 上〔对话 图解〕下〔描述 核对 改动〕，对话固定、激活', () => {
    const s = run(EMPTY_WORKSPACE, ctx('sketch'))
    expect(groups(s)).toEqual([
      ['dlg', 'explainer'],
      ['description', 'check', 'changes'],
    ])
    expect(actives(s)).toEqual(['dlg', V('description')])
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
  it('LY-10a 资料标签开在排布表指定的组：自由开在下组，场景、草图开在上组；换情境时随表移过去', () => {
    expect([docGroupOf('free'), docGroupOf('scenario'), docGroupOf('sketch')]).toEqual([1, 0, 0])
    const free = run(EMPTY_WORKSPACE, { type: 'open', doc: src('a.ts'), pin: true })
    expect(groups(free)).toEqual([['explainer', 'description', 'check'], ['src:a.ts']])
    expect(actives(free)).toEqual([V('explainer'), 'src:a.ts'])
    const sc = run(free, ctx('scenario'))
    expect(groups(sc)).toEqual([
      ['sequence', 'src:a.ts'],
      ['explainer', 'description', 'check'],
    ])
    const sk = run(free, ctx('sketch'))
    expect(groups(sk)).toEqual([
      ['dlg', 'explainer', 'src:a.ts'],
      ['description', 'check', 'changes'],
    ])
  })
  it('对话：自由里是普通资料（开在下组）；进草图占表里的格；离开草图随草图排布移出', () => {
    const free = run(EMPTY_WORKSPACE, { type: 'open', doc: { kind: 'dialogue' }, pin: true })
    expect(groups(free)[1]).toEqual(['dlg'])
    const sk = run(free, ctx('sketch'))
    expect(groups(sk)[0]).toEqual(['dlg', 'explainer'])
    expect(groups(run(sk, ctx('free')))).toEqual(groups(EMPTY_WORKSPACE))
  })
})

describe('LY-10e 固定：不可拖、不可跨组', () => {
  it('规整按排布表把每个标签放回表定的组与次序（不管原来在哪），去重', () => {
    const t = EMPTY_WORKSPACE.groups[0].tabs
    const messy = normalize({
      ...EMPTY_WORKSPACE,
      groups: [
        { tabs: [{ id: 'src:a.ts', kind: 'doc', doc: src('a.ts'), preview: false }, t[2], t[2]], active: t[2].id },
        { tabs: [t[1], t[0]], active: t[0].id },
      ],
    })
    expect(groups(messy)).toEqual([['explainer', 'description', 'check'], ['src:a.ts']])
    expect(actives(messy)).toEqual([V('check'), 'src:a.ts'])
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
    expect(groups(normalize(bare))).toEqual([['explainer', 'description', 'check'], []])
    expect(groups(normalize({ ...bare, context: 'scenario' }))).toEqual([['sequence'], ['explainer', 'description', 'check']])
    const stray = normalize({
      ...EMPTY_WORKSPACE,
      groups: [
        { tabs: [...EMPTY_WORKSPACE.groups[0].tabs, { id: V('sequence'), kind: 'view', view: 'sequence' }], active: V('sequence') },
        EMPTY_WORKSPACE.groups[1],
      ],
    })
    expect(groups(stray)).toEqual([['explainer', 'description', 'check'], []])
    expect(actives(stray)).toEqual([V('explainer'), null])
  })
  it('LY-10f 下组没有标签时 active 为空（呈现层折成一条）；资料都关掉后下组回到空', () => {
    const s = run(EMPTY_WORKSPACE, { type: 'open', doc: src('a.ts'), pin: true }, { type: 'close', id: 'src:a.ts' })
    expect(groups(s)).toEqual([['explainer', 'description', 'check'], []])
    expect(actives(s)[1]).toBeNull()
  })
})

describe('LY-9 常驻', () => {
  it('图解、描述、核对（主语标签）始终常驻、不可关；时序图在场景情境常驻', () => {
    for (const c of ['free', 'scenario', 'sketch'] as const) {
      const s = run(EMPTY_WORKSPACE, ctx(c))
      for (const v of ['explainer', 'description', 'check'] as const) {
        expect(isResident(s, V(v))).toBe(true)
        expect(workspaceTransition(s, { type: 'close', id: V(v) })).toBe(s)
      }
    }
    expect(isResident(EMPTY_WORKSPACE, V('sequence'))).toBe(false)
    const sc = run(EMPTY_WORKSPACE, ctx('scenario'))
    expect(isResident(sc, V('sequence'))).toBe(true)
    expect(workspaceTransition(sc, { type: 'close', id: V('sequence') })).toBe(sc)
    expect(isResident(EMPTY_WORKSPACE, 'src:a.ts')).toBe(false)
  })
  it('LY-9a 退出场景时时序图移出；资料标签照样可关', () => {
    const s = run(EMPTY_WORKSPACE, ctx('scenario'), ctx('free'))
    expect(groups(s).flat()).not.toContain('sequence')
    const f = run(EMPTY_WORKSPACE, { type: 'open', doc: src('a.ts'), pin: true }, { type: 'close', id: 'src:a.ts' })
    expect(groups(f)).toEqual(groups(EMPTY_WORKSPACE))
  })
  it('LY-17（D5）草图里的对话、改动常驻不可关；离开草图移出（改动只在草图里）', () => {
    const sk = run(EMPTY_WORKSPACE, ctx('sketch'))
    expect([isResident(sk, 'dlg'), isResident(sk, 'changes')]).toEqual([true, true])
    expect(workspaceTransition(sk, { type: 'close', id: 'dlg' })).toBe(sk)
    expect(workspaceTransition(sk, { type: 'close', id: 'changes' })).toBe(sk)
    const free = run(sk, ctx('free'))
    expect(groups(free).flat()).not.toContain('changes')
    expect(groups(free).flat()).not.toContain('dlg')
    expect(isResident(free, 'dlg')).toBe(false)
    // 激活改动后离开再回来：恢复到改动（LY-11e）
    const back = run(sk, { type: 'activate', id: 'changes' }, ctx('free'), ctx('sketch'))
    expect(actives(back)).toEqual(['dlg', 'changes'])
  })
})

describe('LY-9c、LY-11e 进出场景的激活', () => {
  it('进场景：时序图在上组且激活（ADR-0067：对「不做自动打开」的有意例外）', () => {
    const s = run(EMPTY_WORKSPACE, { type: 'activate', id: V('check') }, ctx('scenario'))
    expect(actives(s)[0]).toBe(V('sequence'))
  })
  it('场景中人切到别的标签不被拉回：换步、换场景都不改情境，工作区不动', () => {
    const s = run(EMPTY_WORKSPACE, ctx('scenario'), { type: 'open', doc: src('a.ts'), pin: true })
    expect(actives(s)[0]).toBe('src:a.ts')
    expect(run(s, ctx('scenario'))).toBe(s)
  })
  it('退出场景后回到进场景前选中的标签（各组）', () => {
    const before = run(
      EMPTY_WORKSPACE,
      { type: 'open', doc: src('a.ts'), pin: true },
      { type: 'open', doc: src('b.ts'), pin: true },
      { type: 'activate', id: V('description') },
    )
    expect(actives(before)).toEqual([V('description'), 'src:b.ts'])
    const out = run(before, ctx('scenario'), { type: 'activate', id: V('check') }, { type: 'activate', id: 'src:a.ts' }, ctx('free'))
    expect(actives(out)).toEqual([V('description'), 'src:b.ts'])
  })
  it('再进同一情境恢复上次离开时的激活；场景的上组例外，总是时序图', () => {
    const sc = run(EMPTY_WORKSPACE, ctx('scenario'), { type: 'activate', id: V('check') }, ctx('free'), ctx('scenario'))
    expect(actives(sc)).toEqual([V('sequence'), V('check')])
    const sk = run(EMPTY_WORKSPACE, ctx('sketch'), { type: 'activate', id: V('explainer') }, ctx('free'), ctx('sketch'))
    expect(actives(sk)[0]).toBe(V('explainer'))
  })
  it('记下的激活标签已不在（资料关了）时取表的缺省', () => {
    const s = run(EMPTY_WORKSPACE, { type: 'open', doc: src('a.ts'), pin: true }, ctx('scenario'), { type: 'close', id: 'src:a.ts' }, ctx('free'))
    expect(actives(s)).toEqual([V('explainer'), null])
  })
})

describe('LY-8 标签', () => {
  it('资料标签每份一个：再打开只激活它，源代码更新目标行', () => {
    const s = run(
      EMPTY_WORKSPACE,
      { type: 'open', doc: src('a.ts'), pin: true },
      { type: 'open', doc: src('b.ts'), pin: true },
      { type: 'open', doc: src('a.ts', 12) },
    )
    expect(groups(s)[1]).toEqual(['src:a.ts', 'src:b.ts'])
    expect(actives(s)[1]).toBe('src:a.ts')
    const t = s.groups[1].tabs.find(x => x.id === 'src:a.ts')
    expect(t?.kind === 'doc' && t.doc).toEqual(src('a.ts', 12))
  })
  it('LY-8a 预览：不固定地打开替换该组的预览标签；固定地打开或双击即固定；视图标签没有预览', () => {
    const s = run(EMPTY_WORKSPACE, { type: 'open', doc: src('a.ts') }, { type: 'open', doc: src('b.ts') })
    expect(groups(s)[1]).toEqual(['src:b.ts~'])
    const pinned = run(s, { type: 'pin', id: 'src:b.ts' }, { type: 'open', doc: src('c.ts') })
    expect(groups(pinned)[1]).toEqual(['src:b.ts', 'src:c.ts~'])
    expect(groups(run(pinned, { type: 'open', doc: src('c.ts'), pin: true }))[1]).toEqual(['src:b.ts', 'src:c.ts'])
    expect(workspaceTransition(EMPTY_WORKSPACE, { type: 'pin', id: V('description') })).toBe(EMPTY_WORKSPACE)
  })
  it('关闭后激活同位置的右邻，没有则左邻', () => {
    const two = run(EMPTY_WORKSPACE, { type: 'open', doc: src('a.ts'), pin: true }, { type: 'open', doc: src('b.ts'), pin: true })
    expect(actives(run(two, { type: 'activate', id: 'src:a.ts' }, { type: 'close', id: 'src:a.ts' }))[1]).toBe('src:b.ts')
    expect(actives(run(two, { type: 'close', id: 'src:b.ts' }))[1]).toBe('src:a.ts')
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
