/**
 * GIX 的同步适配器（W4 接口约定 55；A2、A5、A9）：页面经开发服务器的 /api/gix/* 转发（vite/gixPlugin.ts；带 archProject 的 POST 由开发服务器补齐载荷，59 §4）读 GIX 的状态、发 R1 / R3 / R4。
 * 外界是状态的投影：这里只搬运请求与回执，不判定、不处理；人的决定都在 GIX 里做（底稿 §14.1）。
 * 没设 GIX_URL（connected = false）时，所有「去 GIX」的入口显示「GIX 没接上」，不发请求（55 §0）。
 * 按项目缓存一份（画布角标、核对卡、设计信息条共用）。
 */
import { ref, shallowRef, type Ref, type ShallowRef } from 'vue'
import { GIX_NOT_CONNECTED, type DecisionReceipt, type LeadReceipt, type LeadState, type PendingSummary } from '@/model'
import type { DecisionBody, LeadBody } from '../desk/browse/todoRoutes'

export type GixSend<T> = { ok: true; data: T } | { ok: false; error: string }

/** 一个条目在 GIX 里的去向（卡或线索）；没发过为 undefined */
export type GixWhere = { kind: 'card'; card: string; state: string; url: string } | { kind: 'lead'; lead: string; state: string; task?: string; url?: string }

export interface GixLink {
  /** null = 还没问到；false = GIX 没接上 */
  connected: Ref<boolean | null>
  pending: ShallowRef<PendingSummary | null>
  /** request_id → 去向（只放查过或发过的） */
  where: ShallowRef<ReadonlyMap<string, GixWhere>>
  refresh(): Promise<void>
  lookup(input: { decisions: readonly string[]; leads: readonly string[] }): Promise<void>
  decide(body: DecisionBody): Promise<GixSend<DecisionReceipt>>
  lead(body: LeadBody): Promise<GixSend<LeadReceipt>>
}

type Fetch = typeof fetch

export function createGixLink(project: string, base: string, fetchImpl: Fetch = (...a) => fetch(...a)): GixLink {
  const connected = ref<boolean | null>(null)
  const pending = shallowRef<PendingSummary | null>(null)
  const where = shallowRef<ReadonlyMap<string, GixWhere>>(new Map())
  const p = encodeURIComponent(project)
  const getJson = async <T>(url: string, init?: RequestInit): Promise<{ ok: boolean; status: number; data: T | null }> => {
    try {
      const res = await fetchImpl(`${base}${url}`, { cache: 'no-store', ...init })
      return { ok: res.ok, status: res.status, data: (await res.json().catch(() => null)) as T | null }
    } catch {
      return { ok: false, status: 0, data: null }
    }
  }
  const post = <T>(url: string, body: unknown) =>
    getJson<T & { error?: unknown }>(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  const merge = (entries: [string, GixWhere][]) => {
    if (!entries.length) return
    const m = new Map(where.value)
    for (const [k, v] of entries) m.set(k, v)
    where.value = m
  }
  const toCard = (r: DecisionReceipt): GixWhere => ({ kind: 'card', card: r.card, state: r.state, url: r.url })
  const toLead = (r: LeadState | LeadReceipt): GixWhere => ({
    kind: 'lead',
    lead: r.lead,
    state: 'state' in r ? r.state : 'recorded',
    ...('task' in r && r.task ? { task: r.task } : {}),
    ...(r.url ? { url: r.url } : {}),
  })

  async function refresh() {
    const s = await getJson<{ connected: boolean }>('api/gix/status')
    connected.value = !!s.data?.connected
    if (!connected.value) return void (pending.value = null)
    const r = await getJson<PendingSummary>(`api/gix/pending?archProject=${p}`)
    pending.value = r.ok && r.data && typeof r.data.count === 'number' ? r.data : null
  }
  async function lookup(input: { decisions: readonly string[]; leads: readonly string[] }) {
    if (!connected.value || (!input.decisions.length && !input.leads.length)) return
    const r = await post<{ decisions: Record<string, DecisionReceipt | null>; leads: Record<string, LeadState | null> }>(
      `api/gix/where?archProject=${p}`,
      input,
    )
    if (!r.ok || !r.data) return
    merge([
      ...Object.entries(r.data.decisions ?? {}).flatMap(([k, v]) => (v ? [[k, toCard(v)] as [string, GixWhere]] : [])),
      ...Object.entries(r.data.leads ?? {}).flatMap(([k, v]) => (v ? [[k, toLead(v)] as [string, GixWhere]] : [])),
    ])
  }
  const errText = (e: unknown) =>
    typeof e === 'string' ? e : e && typeof e === 'object' && 'message' in e ? String((e as { message: unknown }).message) : null
  const fail = (r: { status: number; data: { error?: unknown } | null }) =>
    ({ ok: false, error: r.status === 503 || r.status === 0 ? GIX_NOT_CONNECTED : (errText(r.data?.error) ?? `HTTP ${r.status}`) }) as const
  async function decide(body: DecisionBody): Promise<GixSend<DecisionReceipt>> {
    if (connected.value === false) return { ok: false, error: GIX_NOT_CONNECTED }
    const r = await post<DecisionReceipt>(`api/gix/decision?archProject=${p}`, body)
    if (!r.ok || !r.data) return fail(r)
    merge([[body.request_id, toCard(r.data)]])
    void refresh()
    return { ok: true, data: r.data }
  }
  async function lead(body: LeadBody): Promise<GixSend<LeadReceipt>> {
    if (connected.value === false) return { ok: false, error: GIX_NOT_CONNECTED }
    const r = await post<LeadReceipt>(`api/gix/lead?archProject=${p}`, body)
    if (!r.ok || !r.data) return fail(r)
    merge([[body.request_id, toLead(r.data)]])
    void refresh()
    return { ok: true, data: r.data }
  }
  return { connected, pending, where, refresh, lookup, decide, lead }
}

const links = new Map<string, GixLink>()

/** 按项目共用一份；第一次取时去问一次连接与角标数 */
export function useGixLink(project: string): GixLink {
  let l = links.get(project)
  if (!l) {
    l = createGixLink(project, import.meta.env.BASE_URL)
    links.set(project, l)
    void l.refresh()
  }
  return l
}

/** 单测：清掉缓存；或给某个项目放一份接着假 GIX 的连接 */
export const resetGixLinks = () => links.clear()
export const setGixLink = (project: string, link: GixLink) => void links.set(project, link)

/** 去向的人话：「K-12 · 等你」「L-5」「media-platform#104」 */
export function whereLabel(w: GixWhere): string {
  if (w.kind === 'card')
    return `${w.card} · ${w.state === 'waiting' ? '等你' : w.state === 'decided' ? '已决定' : w.state === 'withdrawn' ? '已撤回' : w.state}`
  return w.task ?? w.lead
}
