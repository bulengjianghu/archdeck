/**
 * 个人记录与履历的同步适配器（SY-9；15 交接 §3.4）：/me/<项目>/*（只本机）与 data 线的 GET /api/history（读不到为空）。
 * 只搬运请求，不改会话的值（说与猜的值只经 sayTransition 改变）。
 */
import type { PersonalPort, SayHistoryEvent } from '../desk/say'

export function httpPersonal(base: string): PersonalPort {
  const me = (project: string, rest: string) => `${base}me/${encodeURIComponent(project)}/${rest}`
  return {
    async append(project, rec) {
      await fetch(me(project, 'records'), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(rec) })
    },
    async read(project, kind) {
      const res = await fetch(me(project, `records${kind ? `?kind=${encodeURIComponent(kind)}` : ''}`)).catch(() => null)
      if (!res?.ok) return []
      const data = (await res.json().catch(() => null)) as { records?: { at: string; kind: string }[] } | null
      return data?.records ?? []
    },
    async visit(project) {
      const res = await fetch(me(project, 'visit'), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }).catch(() => null)
      if (!res?.ok) return null
      return ((await res.json().catch(() => null)) as { previous?: string | null } | null)?.previous ?? null
    },
  }
}

/** 履历（AP-72，data 线 /api/history）：事件列表；端点还没有或读不到时为空 */
export function httpHistory(base: string, project: string): () => Promise<SayHistoryEvent[]> {
  return async () => {
    const res = await fetch(`${base}api/history?project=${encodeURIComponent(project)}`).catch(() => null)
    if (!res?.ok) return []
    const data = (await res.json().catch(() => null)) as { events?: SayHistoryEvent[] } | SayHistoryEvent[] | null
    return Array.isArray(data) ? data : (data?.events ?? [])
  }
}

/** 往下追（AP-71，data 线 /api/trace?dir=down）：锚点落到的模块 ID；端点还没有或读不到时为空 */
export function httpTrace(base: string, project: string): (anchor: string) => Promise<string[]> {
  return async anchor => {
    const res = await fetch(`${base}api/trace?project=${encodeURIComponent(project)}&anchor=${encodeURIComponent(anchor)}&dir=down`).catch(() => null)
    if (!res?.ok) return []
    const data = (await res.json().catch(() => null)) as { modules?: { id: string }[] } | null
    return (data?.modules ?? []).map(m => m.id)
  }
}
