/** 工作区的本机记忆（LY-3、LY-10b、LY-12a；LY-11b 作废，ADR-0067）：同步适配器读回与写回 */
import { describe, expect, it } from 'vitest'
import { nextTick, shallowRef } from 'vue'
import { EMPTY_WORKSPACE, workspaceTransition, type WorkspaceAction, type WorkspaceState } from '../../src/state/transition'
import { WORKSPACE_KEY, attachWorkspaceMemory, readWorkspaceMemory, type WorkspaceMemory } from '../../src/state/sync/workspaceMemory'

const store = (init: Record<string, string> = {}, width = 1280): WorkspaceMemory & { data: Record<string, string> } => {
  const data = { ...init }
  return { data, get: k => data[k] ?? null, set: (k, v) => void (data[k] = v), windowWidth: () => width }
}

describe('读回', () => {
  it('没有记忆：侧栏按窗口宽度推出（LY-3：≥ 1440 展开），其余缺省', () => {
    expect(readWorkspaceMemory(store({}, 1440))).toEqual({ type: 'restore', splits: {}, sidebar: { open: true, width: 232 } })
    expect(readWorkspaceMemory(store({}, 1280)).sidebar).toEqual({ open: false, width: 232 })
  })
  it('坏 JSON、形状不对的项丢弃', () => {
    expect(readWorkspaceMemory(store({ [WORKSPACE_KEY]: '{oops' })).splits).toEqual({})
    const r = readWorkspaceMemory(store({ [WORKSPACE_KEY]: JSON.stringify({ splits: { free: 'x' }, collapsed: 'yes', width: 0.3 }) }))
    expect(r.splits).toEqual({})
    expect(r.collapsed).toBeUndefined()
    expect(r.width).toBe(0.3)
  })
  it('LY-11b 作废：旧版记下的排布只取分隔比例，标签的摆法不读回', () => {
    const old = { memory: { scenario: { groups: [['check', 'sequence']], active: ['check'], split: 0.3 } } }
    expect(readWorkspaceMemory(store({ [WORKSPACE_KEY]: JSON.stringify(old) })).splits).toEqual({ scenario: 0.3 })
  })
})

describe('接上状态', () => {
  it('启动读回一次；调分隔、收起视图区、开侧栏即写回；再启动按记下的，标签仍按排布表', async () => {
    const st = store()
    const state = shallowRef<WorkspaceState>(EMPTY_WORKSPACE)
    const dispatch = (a: WorkspaceAction) => void (state.value = workspaceTransition(state.value, a))
    attachWorkspaceMemory(st, state, dispatch)
    dispatch({ type: 'setSplit', split: 0.3 })
    dispatch({ type: 'activate', id: 'view:check' })
    dispatch({ type: 'setCollapsed', collapsed: true })
    dispatch({ type: 'setSidebar', open: true })
    await nextTick()
    const saved = JSON.parse(st.data[WORKSPACE_KEY])
    expect(saved.splits).toEqual({ free: 0.3 })
    expect(saved.memory).toBeUndefined()
    expect([saved.collapsed, saved.sidebar.open]).toEqual([true, true])

    const again = shallowRef<WorkspaceState>(EMPTY_WORKSPACE)
    attachWorkspaceMemory(st, again, a => void (again.value = workspaceTransition(again.value, a)))
    expect(again.value.split).toBe(0.3)
    expect(again.value.groups[0].active).toBe('view:explainer')
    expect([again.value.collapsed, again.value.sidebar.open]).toEqual([true, true])
  })
})

describe('LY-40 迁移（第二十七轮，ADR-0092）', () => {
  it('旧形状（没有 v）读进来丢掉草图情境的分隔比例（草图排布从两组变一组），其余保留', () => {
    const old = { splits: { free: 0.4, sketch: 0.7, scenario: 0.5 }, collapsed: true, width: 0.3 }
    const r = readWorkspaceMemory(store({ [WORKSPACE_KEY]: JSON.stringify(old) }))
    expect(r.splits).toEqual({ free: 0.4, scenario: 0.5 })
    expect([r.collapsed, r.width]).toEqual([true, 0.3])
    // 旧版排布里的草图比例同样丢掉
    expect(readWorkspaceMemory(store({ [WORKSPACE_KEY]: JSON.stringify({ memory: { sketch: { split: 0.6 } } }) })).splits).toEqual({})
  })
  it('新形状往返：写回带 v: 2 与对话条高度；读回保留草图比例与高度（不读展开）', async () => {
    const st = store()
    const state = shallowRef<WorkspaceState>(EMPTY_WORKSPACE)
    const dispatch = (a: WorkspaceAction) => void (state.value = workspaceTransition(state.value, a))
    attachWorkspaceMemory(st, state, dispatch)
    dispatch({ type: 'setContext', context: 'sketch' })
    dispatch({ type: 'setSplit', split: 0.35 })
    dispatch({ type: 'setDialogueBar', open: true, height: 0.6 })
    await nextTick()
    const saved = JSON.parse(st.data[WORKSPACE_KEY])
    expect(saved.v).toBe(2)
    expect(saved.dialogue).toEqual({ height: 0.6 })
    const r = readWorkspaceMemory(st)
    expect(r.splits?.sketch).toBe(0.35)
    expect(r.dialogueHeight).toBe(0.6)
    expect(workspaceTransition(EMPTY_WORKSPACE, r).dialogue).toEqual({ open: false, height: 0.6 })
  })
})
