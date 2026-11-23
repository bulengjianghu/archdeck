/** DL-95（ADR-0077）：连通性——推送通道断开即「没有响应」，断开期间探测，通了即恢复 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { connectionTransition, watchConnection, type ConnectionEvents } from '../../src/state/sync/connection'

function hub() {
  const cbs = new Map<string, Set<() => void>>()
  const events: ConnectionEvents = {
    on: (e, cb) => void (cbs.get(e) ?? cbs.set(e, new Set()).get(e)!).add(cb),
    off: (e, cb) => void cbs.get(e)?.delete(cb),
  }
  const emit = (e: string) => cbs.get(e)?.forEach(cb => cb())
  return { events, emit, size: () => [...cbs.values()].reduce((n, s) => n + s.size, 0) }
}

describe('DL-95 架构台服务没有响应', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('转移：断开与探测失败为 down，重连与探测成功为 up', () => {
    expect(connectionTransition('up', 'disconnect')).toBe('down')
    expect(connectionTransition('down', 'probe-fail')).toBe('down')
    expect(connectionTransition('down', 'probe-ok')).toBe('up')
    expect(connectionTransition('down', 'connect')).toBe('up')
  })

  it('推送通道断开立刻为 down（不等探测，远小于 3 秒）；连着时不探测', async () => {
    const h = hub()
    const probe = vi.fn(async () => false)
    const c = watchConnection(h.events, { probe })
    await vi.advanceTimersByTimeAsync(5000)
    expect(probe).not.toHaveBeenCalled()
    expect(c.state.value).toBe('up')
    h.emit('vite:ws:disconnect')
    expect(c.state.value).toBe('down')
    c.dispose()
  })

  it('断开期间每秒探测，通了即恢复、停止探测；重连同样恢复', async () => {
    const h = hub()
    let alive = false
    const probe = vi.fn(async () => alive)
    const c = watchConnection(h.events, { probe, retryMs: 1000 })
    h.emit('vite:ws:disconnect')
    await vi.advanceTimersByTimeAsync(2100)
    expect(probe).toHaveBeenCalledTimes(2)
    expect(c.state.value).toBe('down')
    alive = true
    await vi.advanceTimersByTimeAsync(1000)
    expect(c.state.value).toBe('up')
    await vi.advanceTimersByTimeAsync(5000)
    expect(probe).toHaveBeenCalledTimes(3)
    h.emit('vite:ws:disconnect')
    h.emit('vite:ws:connect')
    expect(c.state.value).toBe('up')
    c.dispose()
    expect(h.size()).toBe(0)
  })

  it('没有推送通道（构建产物）时按间隔探测，探测失败即 down', async () => {
    const c = watchConnection(undefined, { probe: async () => false, pollMs: 2000 })
    expect(c.state.value).toBe('up')
    await vi.advanceTimersByTimeAsync(2000)
    expect(c.state.value).toBe('down')
    c.dispose()
  })
})
