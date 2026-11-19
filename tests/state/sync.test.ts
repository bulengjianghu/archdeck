/** 同步适配器：用假路由、假布局、假事件源测试 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { nextTick, shallowRef } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import { createRouterSync } from '../../src/state/sync/router'
import { createLayoutSync } from '../../src/state/sync/layout'
import { watchModelChanges, type ChangeEvents } from '../../src/state/sync/modelSource'
import type { LevelView } from '../../src/model'
import type { LayoutTiers, OverlayLinks, PositionedView } from '../../src/layout/layout'

const tick = () => new Promise(r => setTimeout(r, 0))

async function makeRouter(url: string) {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', component: { render: () => null } },
      { path: '/p/:project', component: { render: () => null } },
    ],
  })
  await router.push(url)
  return router
}

describe('路由同步', () => {
  it('写入：相同则不导航；push 进历史，replace 不进', async () => {
    const router = await makeRouter('/p/demo')
    const restored: unknown[] = []
    const sync = createRouterSync(router, { project: 'demo' }, q => restored.push(q))
    sync.write({}, 'push')
    await tick()
    expect(router.currentRoute.value.fullPath).toBe('/p/demo')
    sync.write({ level: 'a' }, 'push')
    await tick()
    sync.write({ level: 'a', sel: 'm:x' }, 'replace')
    await tick()
    expect(sync.query()).toEqual({ level: 'a', sel: 'm:x' })
    expect(restored).toEqual([]) // 自己发起的导航不回写
    router.back()
    await new Promise(r => setTimeout(r, 20))
    expect(restored).toEqual([{}])
  })

  it('外部改地址 → restore；离开本项目时不回写', async () => {
    const router = await makeRouter('/p/demo')
    const restored: unknown[] = []
    createRouterSync(router, { project: 'demo' }, q => restored.push(q))
    await router.push('/p/demo?level=b')
    expect(restored).toEqual([{ level: 'b' }])
    await router.push('/p/other?level=c')
    await router.push('/')
    expect(restored).toHaveLength(1)
  })
})

describe('布局同步', () => {
  it('只采用最后一次请求的结果', async () => {
    const view = shallowRef<LevelView | null>(null)
    const resolvers: ((pv: PositionedView) => void)[] = []
    const { positioned, pending } = createLayoutSync(view, () => new Promise(r => resolvers.push(r)))
    const v1 = { mode: 'graph', parentId: 'a', nodes: [], edges: [] } as LevelView
    const v2 = { ...v1, parentId: 'b' }
    view.value = v1
    await nextTick()
    view.value = v2
    await nextTick()
    expect(pending.value).toBe(true)
    resolvers[1]({ view: v2 } as PositionedView)
    resolvers[0]({ view: v1 } as PositionedView)
    await tick()
    expect(positioned.value?.view.parentId).toBe('b')
    expect(pending.value).toBe(false)
    view.value = null
    await nextTick()
    expect(positioned.value).toBeNull()
  })

  it('C1（ADR-0081）：行（tiers）变化重新布局；依赖线变化不重排节点，只在同一份布局上重走依赖线', async () => {
    const v = { mode: 'graph', parentId: 'a', nodes: [], edges: [] } as LevelView
    const view = shallowRef<LevelView | null>(v)
    const tiers = shallowRef<LayoutTiers | null>(null)
    const overlay = shallowRef<OverlayLinks | null>(null)
    const calls: (LayoutTiers | null | undefined)[] = []
    const { positioned } = createLayoutSync(
      view,
      async (x, _o, t) => {
        calls.push(t)
        return { view: x, nodes: new Map(), edges: new Map(), coreEdges: new Map() } as PositionedView
      },
      shallowRef({}),
      tiers,
      {},
      overlay,
    )
    tiers.value = { tier: { x: 0 }, count: 1, groups: [], isolated: [], banded: false }
    await nextTick()
    await tick()
    expect(calls).toEqual([tiers.value])
    const before = positioned.value
    overlay.value = { edges: [{ id: 'bundle:a->b', from: 'a', to: 'b' }] }
    await nextTick()
    expect(calls).toHaveLength(1)
    expect(positioned.value!.nodes).toBe(before!.nodes)
  })
})

describe('L52 布局失败不留旧层（第二十三轮 R8）', () => {
  afterEach(() => vi.useRealTimers())
  const v1 = { mode: 'graph', parentId: 'a', nodes: [], edges: [] } as unknown as LevelView
  const v2 = { ...v1, parentId: 'b' } as LevelView

  it('布局抛错：清掉旧层、写原因、pending 归假；重试成功后回填、原因清空', async () => {
    const view = shallowRef<LevelView | null>(v1)
    let broken = false
    const sync = createLayoutSync(view, async x => {
      if (broken) throw new Error('elk 加载失败')
      return { view: x } as PositionedView
    })
    sync.retry()
    await tick()
    expect(sync.positioned.value?.view.parentId).toBe('a')
    broken = true
    view.value = v2
    await nextTick()
    await tick()
    expect(sync.positioned.value).toBeNull()
    expect(sync.failure.value).toBe('elk 加载失败')
    expect(sync.pending.value).toBe(false)
    broken = false
    sync.retry()
    expect(sync.failure.value).toBeNull()
    await tick()
    expect(sync.positioned.value?.view.parentId).toBe('b')
  })

  it('超过约 1 秒没回填：slow 为真并清掉旧层；回填后 slow 归假', async () => {
    vi.useFakeTimers()
    const view = shallowRef<LevelView | null>(v1)
    const resolvers: ((pv: PositionedView) => void)[] = []
    const sync = createLayoutSync(view, () => new Promise(r => resolvers.push(r)))
    sync.retry()
    resolvers[0]({ view: v1 } as PositionedView)
    await vi.advanceTimersByTimeAsync(0)
    expect(sync.positioned.value?.view.parentId).toBe('a')
    view.value = v2
    await nextTick()
    await vi.advanceTimersByTimeAsync(500)
    expect(sync.slow.value).toBe(false)
    expect(sync.positioned.value?.view.parentId).toBe('a')
    await vi.advanceTimersByTimeAsync(600)
    expect(sync.slow.value).toBe(true)
    expect(sync.positioned.value).toBeNull()
    resolvers[1]({ view: v2 } as PositionedView)
    await vi.advanceTimersByTimeAsync(0)
    expect([sync.slow.value, sync.positioned.value?.view.parentId]).toEqual([false, 'b'])
  })

  it('一直不返回：到超时按失败处理；迟到的结果不再采用', async () => {
    vi.useFakeTimers()
    const view = shallowRef<LevelView | null>(v1)
    let late: ((pv: PositionedView) => void) | undefined
    const sync = createLayoutSync(view, () => new Promise(r => (late = r)), undefined, undefined, { slowMs: 100, timeoutMs: 1000 })
    sync.retry()
    await vi.advanceTimersByTimeAsync(1000)
    expect(sync.failure.value).toMatch(/超时/)
    expect([sync.positioned.value, sync.pending.value, sync.slow.value]).toEqual([null, false, false])
    late!({ view: v1 } as PositionedView)
    await vi.advanceTimersByTimeAsync(0)
    expect(sync.positioned.value).toBeNull()
  })
})

describe('模型源同步', () => {
  it('只响应本项目的变更通知，可取消订阅', () => {
    const handlers = new Set<(d: { project?: string }) => void>()
    const events: ChangeEvents = { on: (_e, cb) => handlers.add(cb), off: (_e, cb) => handlers.delete(cb) }
    let n = 0
    const stop = watchModelChanges(events, 'demo', () => n++)
    for (const h of handlers) h({ project: 'other' })
    for (const h of handlers) h({ project: 'demo' })
    expect(n).toBe(1)
    stop()
    expect(handlers.size).toBe(0)
    expect(watchModelChanges(undefined, 'demo', () => n++)).toBeTypeOf('function')
  })
})
