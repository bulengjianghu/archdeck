/**
 * GIX 客户端（融合 W4，契约 §0.4、X6 §6.7、X7 §7.4–§7.5、X11；55 号接口约定）：架构台调 GIX 的全部端点，一个端点一个函数。
 * - 页面用 `gixClient`：同源的 `/api/gix/<端点>`，由开发服务器（vite/gixPlugin.ts）补上 GIX_URL 转发——浏览器不直接跨域调 GIX。
 * - 开发服务器与命令行用 `gixClientFromEnv(env)`：直连 `<GIX_URL>/api/arch/<端点>`；没设 GIX_URL 为 null（「GIX 没接上」，不发请求）。
 * 两边路径一一对应（`/api/gix/X` ↔ `/api/arch/X`），所以同一个 createGixClient 换个根地址即可。载荷只搬运，不解释。
 * 另有幂等键（`requestId` / `contentHash`）与「不抛错」的结果写法（`GixResult` / `gixResult`），由 W4 两条线合并而来（59 §4）。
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
/** 同上（fx-a6 那份的名字，页面组件用它） */
export const GIX_NOT_CONNECTED = GIX_UNCONNECTED_TEXT

/** GET /api/gix/status（只在开发服务器上有）：connected = 设了 GIX_URL（不探活）；projects = 架构台项目 → GIX 项目 key */
export interface GixStatus {
  schemaVersion: number
  connected: boolean
  url: string | null
  projects: Record<string, string>
}

export type DecisionType = 'confirm_owned' | 'rule_change' | 'arch_issue'
/** X6 §6.2 的执行项：own 登记人拥有的文件；baseline 改基线；review 写描述复核记录（59 §3 C-1） */
export type DecisionAfter = 'own' | 'baseline' | 'review'

export interface DecisionFile {
  path: string
  change: 'added' | 'modified' | 'removed'
  /** 可以为空：执行机在描述仓库里自己算 git diff（59 §3 C-2） */
  diff: string
}

/** X6 §6.2 */
export interface DecisionRequest {
  schemaVersion: number
  kind: 'arch.decision-request'
  request_id: string
  type: DecisionType
  /** 架构台项目 ID */
  project: string
  /** 被描述项目在 GIX 里的项目 key */
  repo: string
  task?: string
  title: string
  situation: string
  files?: DecisionFile[]
  effects?: { newViolations: number; resolvedViolations: number; cyclicity: { before: unknown; after: unknown }; text: string }
  after: DecisionAfter[]
  /** after 含 review 时必填：要写复核记录的模块 ID */
  modules?: string[]
  options?: { id: string; label: string; effect: string; pros?: string; cons: string; verify: string }[]
  wrong_cost?: string
  suggestion?: { option: string; reason: string }
  anchors?: string[]
  deeplink?: { path: string; query: string }
  source?: { arch_item?: string; at?: string }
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
  /** 任务的来路（GIX 只增字段，59 §4 E-8）：post_merge = 合入后检查自建（G11） */
  created_via?: string | null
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
  version?: number
  /** 版本在、但那版没有草图时为 null（D-3）：架构台和 404 一样当「取不到」 */
  yaml: string | null
}

export type LeadType = 'design' | 'fix'

/** X11 §11.1 */
export interface LeadRequest {
  schemaVersion: number
  kind: 'arch.lead'
  request_id: string
  type: LeadType
  /** GIX 项目 key */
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
  task_state?: string | null
  task_url?: string | null
}

/** §0.4 画布角标 */
export interface PendingDoc {
  schemaVersion?: number
  count: number
  url: string
  breakdown?: { cards: number; leads: number; tasks: number }
}
/** 同上（fx-a6 那份的名字） */
export type PendingSummary = PendingDoc

// ── 幂等键（fx-a6） ──

/** 内容哈希前 12 位（两轮 FNV-1a 32 位拼成 16 位十六进制再截）：页面与开发服务器算出同一个，同一内容重发 GIX 返回原来那份回执 */
export function contentHash(text: string): string {
  let a = 0x811c9dc5
  let b = 0x01000193 ^ 0x5bd1e995
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i)
    a = Math.imul(a ^ c, 0x01000193) >>> 0
    b = Math.imul(b ^ c ^ (i & 0xff), 0x01000193) >>> 0
  }
  return (a.toString(16).padStart(8, '0') + b.toString(16).padStart(8, '0')).slice(0, 12)
}

/** X6 §6.2：`<项目>:<type>:<内容哈希前 12 位>`；X11 沿用同一写法 */
export const requestId = (project: string, type: string, content: string) => `${project}:${type}:${contentHash(content)}`

// ── 不抛错的结果写法（fx-a6）：status 0 = 不可达 ──

export type GixResult<T> = { ok: true; data: T } | { ok: false; status: number; error: string }

/** 把客户端的调用包成 GixResult（不抛）：GixError 的 status 原样带回，不可达为 0，没接上为 503 */
export async function gixResult<T>(p: Promise<T>): Promise<GixResult<T>> {
  try {
    return { ok: true, data: await p }
  } catch (e) {
    if (e instanceof GixError) return { ok: false, status: e.code === 'network' ? 0 : e.code === 'unconnected' ? 503 : (e.status ?? 500), error: e.message }
    return { ok: false, status: 0, error: e instanceof Error ? e.message : String(e) }
  }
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
    /** X7 §7.5：约定草图原文；取不到为 GixError('not-found')——任务或版本不存在（404），或那版没有草图（200、yaml: null，D-3） */
    sketch: async (ref: string) => {
      const doc = await call<SketchDoc>(`/sketch?ref=${enc(ref)}`)
      if (doc?.yaml == null) throw new GixError('not-found', `「${ref}」那一版没有约定草图`, 200)
      return doc as SketchDoc & { yaml: string }
    },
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

/** 同 gixUrlFromEnv（fx-a6 那份的名字） */
export const gixBaseUrl = (env: Record<string, string | undefined>) => gixUrlFromEnv(env)

/** 架构台项目 → GIX 项目 key（缺省同名） */
export const gixProjectOf = (projects: Readonly<Record<string, string>>, archProject: string) => projects[archProject] ?? archProject

const envKey = (project: string) => project.toUpperCase().replace(/[^A-Z0-9]/g, '_')

/**
 * 被描述项目在 GIX 里的项目 key（开发服务器用，59 §4 合并两线的写法）：
 * GIX_PROJECTS 里写了的 → GIX_PROJECT_<项目>（写法同 ARCH_SOURCE_ROOT_<项目>）→ system.source.repo → 架构台项目 ID
 */
export function gixProjectKey(project: string, env: Record<string, string | undefined>, repoOf: (project: string) => string | null = () => null): string {
  return gixProjectsFromEnv(env)[project] ?? (env[`GIX_PROJECT_${envKey(project)}`]?.trim() || repoOf(project) || project)
}

/** 开发服务器与命令行用：直连 GIX；没设 GIX_URL 为 null */
export function gixClientFromEnv(env: Record<string, string | undefined>, f?: typeof fetch): GixClient | null {
  const url = gixUrlFromEnv(env)
  return url ? createGixClient({ base: `${url}${GIX_API_PREFIX}`, fetch: f }) : null
}
