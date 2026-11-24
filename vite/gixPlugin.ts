/**
 * 开发服务器上的 GIX 转发（W4 接口约定 55；A2 画布角标、A5 核对卡去向、A9 设计拆成任务）：页面只跟同源的开发服务器说话，由这里带上 GIX_URL 转给 GIX。
 *   GET  /gix/status.json                 → { connected, url }（没设 GIX_URL 时 connected=false，页面显示「GIX 没接上」，55 §0）
 *   GET  /gix/<项目>/pending.json          → 55 §5 { count, url }
 *   POST /gix/<项目>/decision              → R1（X6），页面给请求的主体，这里补 schemaVersion、kind、project、repo
 *   POST /gix/<项目>/lead                  → R3 / R4（X11），这里补 schemaVersion、kind、GIX 项目 key、source.archProject
 *   POST /gix/<项目>/where                 → 批量查去向：{ decisions: [request_id], leads: [request_id] } → 各自最新回执，没发过为 null
 * 被描述项目在 GIX 里的项目 key：环境变量 GIX_PROJECT_<项目>（同 ARCH_SOURCE_ROOT_<项目> 的写法），缺省为 system.source.repo，再缺省为架构台项目 ID。
 * 只收同源的 JSON POST（与 /write/ 同一口径）；GIX 回什么状态码就转什么，连不上为 502。
 */
import type { IncomingMessage, ServerResponse } from 'node:http'
import {
  GIX_NOT_CONNECTED,
  GIX_SCHEMA,
  createGixClient,
  gixBaseUrl,
  type DecisionRequest,
  type GixClient,
  type GixResult,
  type LeadRequest,
} from '../src/model'

export interface GixRoutesOptions {
  /** 被描述项目的仓库名（system.source.repo，由描述读取提供；本模块不读磁盘） */
  repoOf: (project: string) => string | null
  env?: Record<string, string | undefined>
  /** 测试注入（假的 GIX 回应） */
  client?: GixClient | null
}

const envKey = (project: string) => project.toUpperCase().replace(/[^A-Z0-9]/g, '_')

/** 被描述项目在 GIX 里的项目 key：GIX_PROJECT_<项目> → system.source.repo → 架构台项目 ID */
export function gixProjectKey(project: string, env: Record<string, string | undefined>, repoOf: (project: string) => string | null): string {
  return env[`GIX_PROJECT_${envKey(project)}`]?.trim() || repoOf(project) || project
}

type Json = (res: ServerResponse, body: unknown, status?: number) => void
const sendJson: Json = (res, body, status = 200) => {
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.end(JSON.stringify(body))
}

const relay = <T>(res: ServerResponse, r: GixResult<T>) => (r.ok ? sendJson(res, r.data) : sendJson(res, { error: r.error }, r.status === 0 ? 502 : r.status))

const readBody = (req: IncomingMessage) =>
  new Promise<unknown>((resolve, reject) => {
    let raw = ''
    req.on('data', (c: Buffer) => {
      raw += c.toString('utf8')
      if (raw.length > 256 * 1024) req.destroy()
    })
    req.on('end', () => {
      try {
        resolve(JSON.parse(raw || '{}'))
      } catch (e) {
        reject(e)
      }
    })
    req.on('error', reject)
  })

const obj = (x: unknown): Record<string, unknown> => (x && typeof x === 'object' && !Array.isArray(x) ? (x as Record<string, unknown>) : {})
const strs = (x: unknown): string[] => (Array.isArray(x) ? x.filter((s): s is string => typeof s === 'string').slice(0, 200) : [])

/** 中间件本体：不是 /gix/ 开头交给下一个；单测直接调它 */
export function gixMiddleware(opts: GixRoutesOptions) {
  const env = opts.env ?? process.env
  const base = gixBaseUrl(env)
  const client = opts.client !== undefined ? opts.client : base ? createGixClient(base) : null
  return async (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    const [url] = (req.url ?? '').split('?')
    if (!url.startsWith('/gix/')) return next()
    if (url === '/gix/status.json') return sendJson(res, { connected: !!client, url: base })
    const m = /^\/gix\/([^/]+)\/(pending\.json|decision|lead|where)$/.exec(url)
    if (!m) return next()
    if (!client) return sendJson(res, { error: GIX_NOT_CONNECTED, connected: false }, 503)
    const project = decodeURIComponent(m[1])
    if (m[2] === 'pending.json') {
      if (req.method !== 'GET') return sendJson(res, { error: '只接受 GET' }, 405)
      return relay(res, await client.pending(project))
    }
    if (req.method !== 'POST') return sendJson(res, { error: '只接受 POST' }, 405)
    const origin = req.headers.origin
    if (origin && new URL(origin).host !== req.headers.host) return sendJson(res, { error: '只接受同源请求' }, 403)
    if (!String(req.headers['content-type'] ?? '').startsWith('application/json')) return sendJson(res, { error: '只接受 JSON' }, 415)
    let body: Record<string, unknown>
    try {
      body = obj(await readBody(req))
    } catch {
      return sendJson(res, { error: '正文不是 JSON' }, 400)
    }
    const rid = typeof body.request_id === 'string' ? body.request_id : ''
    if (m[2] !== 'where' && !rid.startsWith(`${project}:`)) return sendJson(res, { error: `request_id 要以「${project}:」开头` }, 400)
    if (m[2] === 'decision') {
      const reqBody = {
        ...body,
        schemaVersion: GIX_SCHEMA,
        kind: 'arch.decision-request',
        project,
        repo: gixProjectKey(project, env, opts.repoOf),
        after: strs(body.after),
      } as unknown as DecisionRequest
      return relay(res, await client.decision(reqBody))
    }
    if (m[2] === 'lead') {
      const src = obj(body.source)
      const reqBody = {
        ...body,
        schemaVersion: GIX_SCHEMA,
        kind: 'arch.lead',
        project: gixProjectKey(project, env, opts.repoOf),
        source: { ...src, archProject: project, anchors: strs(src.anchors) },
      } as unknown as LeadRequest
      return relay(res, await client.lead(reqBody))
    }
    // where：逐个查（核对卡一屏至多几十条）；404 = 没发过
    const decisions = strs(body.decisions)
    const leads = strs(body.leads)
    const pick = <T>(r: GixResult<T>) => (r.ok ? r.data : null)
    const [d, l] = await Promise.all([
      Promise.all(decisions.map(async x => [x, pick(await client.decisionState(x))] as const)),
      Promise.all(leads.map(async x => [x, pick(await client.leadState(x))] as const)),
    ])
    return sendJson(res, { decisions: Object.fromEntries(d), leads: Object.fromEntries(l) })
  }
}
