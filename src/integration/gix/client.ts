/**
 * GIX 客户端（融合 W4，契约 §0.4、X6 §6.7、X7 §7.4–§7.5、X11；55 号接口约定）：架构台调 GIX 的全部端点，一个端点一个函数。
 * - 页面用 `gixClient`：同源的 `/api/gix/<端点>`，由开发服务器（vite/gixPlugin.ts）补上 GIX_URL 转发——浏览器不直接跨域调 GIX。
 * - 开发服务器与命令行用 `gixClientFromEnv(env)`：直连 `<GIX_URL>/api/arch/<端点>`；没设 GIX_URL 为 null（「GIX 没接上」，不发请求）。
 * 两边路径一一对应（`/api/gix/X` ↔ `/api/arch/X`），所以同一个 createGixClient 换个根地址即可。载荷只搬运，不解释。
 */

export const GIX_SCHEMA = 1
/** 页面侧的转发根（开发服务器的同源前缀） */
export const GIX_PROXY_BASE = '/api/gix'
/** GIX 侧的根（拼在 GIX_URL 后） */
export const GIX_API_PREFIX = '/api/arch'

/** 取不到的原因：unconnected 没设 GIX_URL；not-found GIX 回 404；http 其余非 2xx；network GIX 不可达 */
export type GixErrorCode = 'unconnected' | 'not-found' | 'http' | 'network'

export class GixError extends Error {
  constructor(
    readonly code: GixErrorCode,
    message: string,
    readonly status?: number,
  ) {
    super(message)
  }
}

/** 「GIX 没接上」——没设 GIX_URL 时所有去 GIX 的入口都这样显示（§0.4） */
export const GIX_UNCONNECTED_TEXT = 'GIX 没接上'

/** GET /api/gix/status（只在开发服务器上有）：connected = 设了 GIX_URL（不探活）；projects = 架构台项目 → GIX 项目 key */
export interface GixStatus {
  schemaVersion: number
  connected: boolean
  url: string | null
  projects: Record<string, string>
}

/** X6 §6.2（载荷由发起方按契约拼，这里不收窄） */
export interface DecisionRequest {
  schemaVersion: number
  kind: 'arch.decision-request'
  request_id: string
  type: 'confirm_owned' | 'rule_change' | 'arch_issue'
  project: string
  repo: string
  title: string
  situation: string
  [k: string]: unknown
}

/** X6 §6.4 / §6.7 */
export interface DecisionReceipt {
  schemaVersion: number
  kind: 'arch.decision-receipt'
  request_id: string
  card: string
  state: 'waiting' | 'decided' | 'withdrawn' | (string & {})
  url: string
  duplicate?: boolean
  decision?: { option: string; words?: string; by?: string; at?: string }
  exec?: Record<string, unknown> | null
}

/** X7 §7.1 / §7.4：project 是 GIX 项目 key */
export interface HistoryQuery {
  project: string
  paths: readonly string[]
  states?: readonly ('merged' | 'open' | 'closed')[]
  since?: string
  limit?: number
}

/** X7 §7.2 的一条 */
export interface HistoryTask {
  task: string
  title: string
  state: 'merged' | 'open' | 'closed' | (string & {})
  mergedAt?: string | null
  updatedAt?: string | null
  mr?: { iid: number; url: string; head: string } | null
  matched: string[]
  contract?: { goal: string; done: string[]; items: number } | null
  deviations?: { count: number; structural: number } | null
  areas?: { name: string; anchor?: string }[]
  url: string
}

export interface HistoryDoc {
  schemaVersion: number
  kind: 'arch.history'
  tasks: HistoryTask[]
  truncated: boolean
}

/** X7 §7.5 */
export interface SketchDoc {
  schemaVersion: number
  kind: 'arch.sketch'
  ref: string
  task?: string
  yaml: string
}

/** X11 §11.1 */
export interface LeadRequest {
  schemaVersion: number
  kind: 'arch.lead'
  request_id: string
  type: 'design' | 'fix'
  project: string
  title: string
  text: string
  source: { archProject: string; ref: string; anchors: string[]; design?: string; check?: string }
}

/** X11 §11.2 */
export interface LeadReceipt {
  schemaVersion: number
  kind: 'arch.lead-receipt'
  request_id: string
  lead: string
  url: string
  duplicate: boolean
}

/** X11 §11.3 */
export interface LeadState {
  schemaVersion?: number
  kind?: 'arch.lead-state'
  request_id?: string
  lead: string
  state: string
  task?: string | null
  url?: string
}

/** §0.4 画布角标 */
export interface PendingDoc {
  schemaVersion?: number
  count: number
  url: string
}

export interface GixClientOptions {
  /** 根地址：页面为 GIX_PROXY_BASE，直连为 `<GIX_URL>/api/arch` */
  base: string
  fetch?: typeof fetch
}

const enc = encodeURIComponent

export function createGixClient(opts: GixClientOptions) {
  const base = opts.base.replace(/\/+$/, '')
  const call = async <T>(path: string, init?: { method: 'POST'; body: unknown }): Promise<T> => {
    const f = opts.fetch ?? globalThis.fetch
    let res: Response
    try {
      res = await f(`${base}${path}`, {
        ...(init ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(init.body) } : {}),
      })
    } catch (e) {
      throw new GixError('network', `GIX 不可达：${e instanceof Error ? e.message : String(e)}`)
    }
    const body = (await res.json().catch(() => null)) as (T & { error?: { code?: string; message?: string } | string }) | null
    if (!res.ok) {
      const err = body?.error
      const message = typeof err === 'string' ? err : (err?.message ?? `HTTP ${res.status}`)
      const code: GixErrorCode = typeof err === 'object' && err?.code === 'unconnected' ? 'unconnected' : res.status === 404 ? 'not-found' : 'http'
      throw new GixError(code, message, res.status)
    }
    return body as T
  }
  return {
    /** 开发服务器的接通状态（只在页面侧的转发上有） */
    status: () => call<GixStatus>('/status'),
    /** X6 §6.7：发说明书决定请求，同步回执 */
    decision: (req: DecisionRequest) => call<DecisionReceipt>('/decision', { method: 'POST', body: req }),
    /** X6 §6.7：查卡的最新状态 */
    decisionState: (requestId: string) => call<DecisionReceipt>(`/decision/${enc(requestId)}`),
    /** X7 §7.4：改过这些路径的任务 */
    history: (q: HistoryQuery) => {
      const qs = [`project=${enc(q.project)}`, `paths=${enc(q.paths.join(','))}`, `limit=${q.limit ?? 50}`]
      if (q.states?.length) qs.push(`states=${enc(q.states.join(','))}`)
      if (q.since) qs.push(`since=${enc(q.since)}`)
      return call<HistoryDoc>(`/history?${qs.join('&')}`)
    },
    /** X7 §7.5：约定草图原文；取不到为 GixError('not-found') */
    sketch: (ref: string) => call<SketchDoc>(`/sketch?ref=${enc(ref)}`),
    /** X11 §11.1：记线索（R3 / R4） */
    lead: (req: LeadRequest) => call<LeadReceipt>('/lead', { method: 'POST', body: req }),
    /** X11 §11.3：线索的去向 */
    leadState: (requestId: string) => call<LeadState>(`/lead/${enc(requestId)}`),
    /** §0.4：画布角标——这个架构台项目在 GIX 处理中的件数 */
    pending: (archProject: string) => call<PendingDoc>(`/pending?archProject=${enc(archProject)}`),
  }
}

export type GixClient = ReturnType<typeof createGixClient>

/** 页面用：经开发服务器转发 */
export const gixClient: GixClient = createGixClient({ base: GIX_PROXY_BASE })

/** GIX_URL（去掉末尾的 /）；没设或为空为 null */
export function gixUrlFromEnv(env: Record<string, string | undefined>): string | null {
  const u = env.GIX_URL?.trim()
  return u ? u.replace(/\/+$/, '') : null
}

/** GIX_PROJECTS=<架构台项目>:<GIX 项目 key>,…（X7 §7.4）；没写的项目同名 */
export function gixProjectsFromEnv(env: Record<string, string | undefined>): Record<string, string> {
  const out: Record<string, string> = {}
  for (const pair of (env.GIX_PROJECTS ?? '').split(',')) {
    const [a, b] = pair.split(':').map(s => s.trim())
    if (a && b) out[a] = b
  }
  return out
}

/** 架构台项目 → GIX 项目 key（缺省同名） */
export const gixProjectOf = (projects: Readonly<Record<string, string>>, archProject: string) => projects[archProject] ?? archProject

/** 开发服务器与命令行用：直连 GIX；没设 GIX_URL 为 null */
export function gixClientFromEnv(env: Record<string, string | undefined>, f?: typeof fetch): GixClient | null {
  const url = gixUrlFromEnv(env)
  return url ? createGixClient({ base: `${url}${GIX_API_PREFIX}`, fetch: f }) : null
}
