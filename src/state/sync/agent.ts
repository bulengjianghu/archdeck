/**
 * 对话的同步适配器（DA-11）：页面经开发服务器的 POST /agent/<项目>/turn、/stop 起停一轮（/outcome 补记提议卡结果，DL-51；GET /agent/config 取模型与推理强度，DL-59），agent 的输出经推送通道 `arch-agent:event` 回来。
 * 外界是状态的投影：这里只搬运请求与事件，不改对话会话（会话只经 dialogueTransition 改变）。
 */
import type { AgentSettings } from '@/model'
import { AGENT_UNREACHABLE, type AgentPush, type AgentTransport, type AgentTurnRequest } from '../desk/dialogue'

export const AGENT_EVENT = 'arch-agent:event'

/** 推送的来源：开发态为 import.meta.hot */
export interface AgentEvents {
  on(event: typeof AGENT_EVENT, cb: (data: AgentPush & { project?: string }) => void): void
  off(event: typeof AGENT_EVENT, cb: (data: AgentPush & { project?: string }) => void): void
}

export function httpAgentTransport(base: string, events: AgentEvents | undefined): AgentTransport {
  const post = async (url: string, body: unknown) => {
    const res = await fetch(`${base}${url}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    const data = (await res.json().catch(() => ({}))) as { error?: string }
    return res.ok ? ({ ok: true } as const) : ({ ok: false, error: data.error ?? `HTTP ${res.status}` } as const)
  }
  return {
    turn: (project: string, request: AgentTurnRequest) =>
      // LY-25：fetch 抛错 = 请求没到达服务（服务没在运行、端口连不上），加前缀让出错卡说清
      post(`agent/${encodeURIComponent(project)}/turn`, request).catch(e => ({
        ok: false as const,
        error: `${AGENT_UNREACHABLE}${e instanceof Error ? e.message : String(e)}`,
      })),
    stop: async (project: string, turn: string) => void (await post(`agent/${encodeURIComponent(project)}/stop`, { turn }).catch(() => null)),
    outcome: async (project, record) => void (await post(`agent/${encodeURIComponent(project)}/outcome`, record).catch(() => null)),
    // DL-59：对话的模型与推理强度
    settings: async () => {
      const res = await fetch(`${base}agent/config`).catch(() => null)
      return res?.ok ? ((await res.json().catch(() => null)) as AgentSettings | null) : null
    },
    subscribe(project, cb) {
      if (!events) return () => {}
      const on = (data: AgentPush & { project?: string }) => {
        if (data.project !== project) return
        const { project: _p, ...event } = data
        cb(event as AgentPush)
      }
      events.on(AGENT_EVENT, on)
      return () => events.off(AGENT_EVENT, on)
    },
  }
}
