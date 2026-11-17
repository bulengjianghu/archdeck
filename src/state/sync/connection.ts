/**
 * DL-95（ADR-0077）：与架构台服务的连通性——同步适配器，只把外界（开发服务器的 HMR 推送通道、探测请求）投影成一个值。
 * 状态是一个值、只经纯转移函数改变：推送通道断开即「没有响应」（服务停了 TCP 立刻关，远小于 3 秒）；断开期间每秒探测一次，
 * 通了或推送通道重连即恢复（Vite 客户端随后会整页刷新，页面重新读描述）。没有推送通道时（构建产物）按间隔探测。
 */
import { ref, type Ref } from 'vue'

export type Connection = 'up' | 'down'
export type ConnectionEvent = 'disconnect' | 'connect' | 'probe-ok' | 'probe-fail'

/** DL-95：连通性的转移——断开与探测失败即 down，重连与探测成功即 up */
export function connectionTransition(_prev: Connection, event: ConnectionEvent): Connection {
  return event === 'disconnect' || event === 'probe-fail' ? 'down' : 'up'
}

/** 推送通道（开发态为 import.meta.hot）的连接事件 */
export interface ConnectionEvents {
  on(event: 'vite:ws:disconnect' | 'vite:ws:connect', cb: () => void): void
  off?(event: 'vite:ws:disconnect' | 'vite:ws:connect', cb: () => void): void
}

export interface ConnectionOptions {
  /** 探测一次：服务有回应为 true */
  probe: () => Promise<boolean>
  /** 断开期间的探测间隔（毫秒） */
  retryMs?: number
  /** 没有推送通道时的常规探测间隔（毫秒） */
  pollMs?: number
}

/** 探测：请求页面根地址，2 秒内有任何 HTTP 回应即为通 */
export const httpProbe =
  (base: string, timeoutMs = 2000) =>
  async (): Promise<boolean> => {
    const ctl = new AbortController()
    const t = setTimeout(() => ctl.abort(), timeoutMs)
    try {
      await fetch(base, { method: 'HEAD', cache: 'no-store', signal: ctl.signal })
      return true
    } catch {
      return false
    } finally {
      clearTimeout(t)
    }
  }

export function watchConnection(events: ConnectionEvents | undefined, opts: ConnectionOptions): { state: Ref<Connection>; dispose: () => void } {
  const state = ref<Connection>('up')
  const { retryMs = 1000, pollMs = 2000 } = opts
  let timer: ReturnType<typeof setTimeout> | null = null
  let disposed = false
  const apply = (e: ConnectionEvent) => {
    state.value = connectionTransition(state.value, e)
    schedule()
  }
  // 断开期间按 retryMs 探测；没有推送通道时一直按 pollMs 探测；有推送通道且连着时不探测
  const schedule = () => {
    if (timer) clearTimeout(timer)
    timer = null
    if (disposed) return
    const wait = state.value === 'down' ? retryMs : events ? null : pollMs
    if (wait === null) return
    timer = setTimeout(async () => {
      const ok = await opts.probe()
      if (!disposed) apply(ok ? 'probe-ok' : 'probe-fail')
    }, wait)
  }
  const onDown = () => apply('disconnect')
  const onUp = () => apply('connect')
  events?.on('vite:ws:disconnect', onDown)
  events?.on('vite:ws:connect', onUp)
  schedule()
  return {
    state,
    dispose() {
      disposed = true
      if (timer) clearTimeout(timer)
      events?.off?.('vite:ws:disconnect', onDown)
      events?.off?.('vite:ws:connect', onUp)
    },
  }
}
