/**
 * GIX 的 HTTP 客户端（W4 接口约定 55 §0–§5；契约 X6、X11）：架构台 → GIX 只发请求，决定与流程归 GIX（底稿 §14.3）。
 * 只有载荷类型、幂等键与调用函数，不依赖 node，也不依赖 vue：开发服务器（vite/gixPlugin.ts）用它转发，页面用它的类型与 request_id。
 * GIX 的根地址由开发服务器的环境变量 GIX_URL 给出；没设时「去 GIX」的入口一律显示「GIX 没接上」，不发请求（55 §0）。
 *
 * 公共模块由 fx-a7 另写一份（src/integration/gix/），合并时由主会话合成一份；这里只放 A2、A5、A9 用到的最小集合。
 */

export const GIX_SCHEMA = 1
export const GIX_NOT_CONNECTED = 'GIX 没接上'

// ── R1 说明书决定请求（X6 §6.2、§6.4；55 §1） ──

export type DecisionType = 'confirm_owned' | 'rule_change' | 'arch_issue'

export interface DecisionFile {
  path: string
  change: 'added' | 'modified' | 'removed'
  diff: string
}

export interface DecisionRequest {
  schemaVersion: 1
  kind: 'arch.decision-request'
  request_id: string
  type: DecisionType
  /** 架构台项目 ID */
  project: string
  /** 被描述项目在 GIX 里的仓库名 */
  repo: string
  task?: string
  title: string
  situation: string
  files?: DecisionFile[]
  effects?: { newViolations: number; resolvedViolations: number; cyclicity: { before: unknown; after: unknown }; text: string }
  after: ('own' | 'baseline')[]
  options?: { id: string; label: string; effect: string; pros?: string; cons: string; verify: string }[]
  wrong_cost?: string
  suggestion?: { option: string; reason: string }
  anchors?: string[]
  deeplink?: { path: string; query: string }
  source?: { arch_item?: string; at?: string }
}

export type DecisionCardState = 'waiting' | 'decided' | 'withdrawn'

export interface DecisionReceipt {
  schemaVersion: number
  kind: 'arch.decision-receipt'
  request_id: string
  card: string
  state: DecisionCardState
  url: string
  duplicate?: boolean
  decision?: { option: string; words?: string; by?: string; at?: string }
}

// ── X11 R3 / R4 从架构台记线索（55 §4） ──

export type LeadType = 'design' | 'fix'

export interface LeadRequest {
  schemaVersion: 1
  kind: 'arch.lead'
  request_id: string
  type: LeadType
  /** GIX 项目 key */
  project: string
  title: string
  text: string
  source: { archProject: string; ref: string; anchors: string[]; design?: string; check?: string }
}

export interface LeadReceipt {
  schemaVersion: number
  kind: 'arch.lead-receipt'
  request_id: string
  lead: string
  url: string
  duplicate?: boolean
}

/** GET /api/arch/lead/<request_id>：线索的状态，立了项带任务号 */
export interface LeadState {
  lead: string
  state: string
  task?: string
  url?: string
}

// ── A2 画布角标（55 §5） ──

export interface PendingSummary {
  count: number
  url: string
}

// ── 幂等键 ──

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

// ── 调用 ──

export type GixResult<T> = { ok: true; data: T } | { ok: false; status: number; error: string }

export interface GixClient {
  decision(req: DecisionRequest): Promise<GixResult<DecisionReceipt>>
  decisionState(requestId: string): Promise<GixResult<DecisionReceipt>>
  lead(req: LeadRequest): Promise<GixResult<LeadReceipt>>
  leadState(requestId: string): Promise<GixResult<LeadState>>
  pending(archProject: string): Promise<GixResult<PendingSummary>>
}

type Fetch = (
  url: string,
  init?: { method?: string; headers?: Record<string, string>; body?: string },
) => Promise<{
  ok: boolean
  status: number
  json(): Promise<unknown>
}>

/** 根地址规整：去掉末尾的 /；空串或没设为 null（= GIX 没接上） */
export function gixBaseUrl(env: Record<string, string | undefined>): string | null {
  const u = env.GIX_URL?.trim()
  return u ? u.replace(/\/+$/, '') : null
}

export function createGixClient(baseUrl: string, fetchImpl: Fetch = globalThis.fetch as unknown as Fetch): GixClient {
  const call = async <T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<GixResult<T>> => {
    try {
      const res = await fetchImpl(`${baseUrl}${path}`, {
        method,
        ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
      })
      const data = (await res.json().catch(() => null)) as (T & { error?: unknown }) | null
      if (res.ok && data) return { ok: true, data }
      const err = data && typeof data === 'object' && 'error' in data ? data.error : null
      const msg =
        typeof err === 'string'
          ? err
          : err && typeof err === 'object' && 'message' in err
            ? String((err as { message: unknown }).message)
            : `HTTP ${res.status}`
      return { ok: false, status: res.status, error: msg }
    } catch (e) {
      return { ok: false, status: 0, error: `${GIX_NOT_CONNECTED}：${e instanceof Error ? e.message : String(e)}` }
    }
  }
  const id = (s: string) => encodeURIComponent(s)
  return {
    decision: req => call('POST', '/api/arch/decision', req),
    decisionState: rid => call('GET', `/api/arch/decision/${id(rid)}`),
    lead: req => call('POST', '/api/arch/lead', req),
    leadState: rid => call('GET', `/api/arch/lead/${id(rid)}`),
    pending: p => call('GET', `/api/arch/pending?archProject=${id(p)}`),
  }
}
