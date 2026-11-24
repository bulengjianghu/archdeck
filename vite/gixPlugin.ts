/**
 * GIX 转发（融合 W4，契约 §0.4）：页面只调同源 `/api/gix/<端点>`，开发服务器补上 GIX_URL 转发到 `<GIX_URL>/api/arch/<端点>`——浏览器不直接跨域调 GIX。
 * - `GET /api/gix/status` → `{ schemaVersion, connected, url, projects }`：connected = 设了 GIX_URL（不探活）；projects = 架构台项目 → GIX 项目 key。
 * - 没设 GIX_URL：其余端点回 503 `{ error: { code: "unconnected", message: "GIX 没接上…" } }`，不发请求。
 * - GIX 不可达回 502 `{ error: { code: "gix", … } }`；GIX 的状态码与 body 原样带回（404 等）。
 * 只转发 55 号接口约定里的端点（decision、history、sketch、lead、pending），其余 404。
 *
 * 带 `?archProject=<项目>` 的 POST（W4 两线合并，59 §4，原 fx-a6 的 `/gix/<项目>/…`）：
 * - `POST /api/gix/decision?archProject=` 页面只给请求主体，这里补 schemaVersion、kind、project（架构台项目）、repo（GIX 项目 key）；
 * - `POST /api/gix/lead?archProject=` 补 schemaVersion、kind、project（GIX 项目 key）、source.archProject；
 * - `POST /api/gix/where?archProject=` 本地端点：`{ decisions: [request_id], leads: [request_id] }` → 各自最新回执，没发过（404）为 null；
 * 这三个只收同源的 JSON，request_id 要以「<项目>:」开头。
 * GIX 项目 key：GIX_PROJECTS → GIX_PROJECT_<项目> → system.source.repo → 架构台项目 ID（gixProjectKey）。
 */
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Plugin } from 'vite'
import { GIX_API_PREFIX, GIX_PROXY_BASE, GIX_SCHEMA, GIX_UNCONNECTED_TEXT, gixProjectKey, gixProjectsFromEnv, gixUrlFromEnv } from '../src/model'

/** 能转发的端点（首段） */
const ENDPOINTS = new Set(['decision', 'history', 'sketch', 'lead', 'pending'])

export interface Forwarded {
  status: number
  body: unknown
}

export interface GixPluginOptions {
  env?: Record<string, string | undefined>
  /** 被描述项目的仓库名（system.source.repo，由描述读取提供；本模块不读磁盘） */
  repoOf?: (project: string) => string | null
  /** 架构台项目（status 的 projects 按它们逐个换算） */
  projects?: () => readonly string[]
  /** 同源检查用的 Host / Origin（中间件填，单测可省） */
  origin?: string | null
  host?: string | null
  contentType?: string
}

const err = (status: number, code: string, message: string): Forwarded => ({ status, body: { error: { code, message } } })
const obj = (x: unknown): Record<string, unknown> => (x && typeof x === 'object' && !Array.isArray(x) ? (x as Record<string, unknown>) : {})
const strs = (x: unknown): string[] => (Array.isArray(x) ? x.filter((s): s is string => typeof s === 'string').slice(0, 200) : [])

async function call(url: string, method: string, body: string | undefined, f: typeof fetch): Promise<Forwarded> {
  let res: Response
  try {
    res = await f(url, {
      method,
      ...(method === 'POST' ? { headers: { 'Content-Type': 'application/json' }, body: body ?? '' } : {}),
    })
  } catch (e) {
    return err(502, 'gix', `GIX（${url.split(GIX_API_PREFIX)[0]}）不可达：${e instanceof Error ? e.message : String(e)}`)
  }
  const text = await res.text()
  let parsed: unknown
  try {
    parsed = text ? JSON.parse(text) : null
  } catch {
    parsed = { error: { code: 'gix', message: `GIX 回的不是 JSON（HTTP ${res.status}）` } }
  }
  return { status: res.status, body: parsed }
}

/** status 的 projects：GIX_PROJECTS 里写了的，加上每个架构台项目换算出的 key */
function projectsOf(env: Record<string, string | undefined>, opts: GixPluginOptions): Record<string, string> {
  const out: Record<string, string> = { ...gixProjectsFromEnv(env) }
  for (const p of opts.projects?.() ?? []) out[p] = gixProjectKey(p, env, opts.repoOf)
  return out
}

/** 带 archProject 的 POST：补齐载荷后转发；where 在本地逐个查 */
async function scoped(
  env: Record<string, string | undefined>,
  url: string,
  head: string,
  project: string,
  raw: string | undefined,
  opts: GixPluginOptions,
  f: typeof fetch,
): Promise<Forwarded> {
  if (opts.origin) {
    let ok = false
    try {
      ok = new URL(opts.origin).host === opts.host
    } catch {
      ok = false
    }
    if (!ok) return err(403, 'origin', '只接受同源请求')
  }
  if (opts.contentType !== undefined && !opts.contentType.startsWith('application/json')) return err(415, 'usage', '只接受 JSON')
  let body: Record<string, unknown>
  try {
    body = obj(JSON.parse(raw || '{}'))
  } catch {
    return err(400, 'usage', '正文不是 JSON')
  }
  const key = gixProjectKey(project, env, opts.repoOf)
  const rid = typeof body.request_id === 'string' ? body.request_id : ''
  if (head !== 'where' && !rid.startsWith(`${project}:`)) return err(400, 'usage', `request_id 要以「${project}:」开头`)
  const api = `${url}${GIX_API_PREFIX}`
  if (head === 'decision') {
    const out = {
      ...body,
      schemaVersion: GIX_SCHEMA,
      kind: 'arch.decision-request',
      project,
      repo: key,
      after: strs(body.after),
      ...(body.modules !== undefined ? { modules: strs(body.modules) } : {}),
    }
    return call(`${api}/decision`, 'POST', JSON.stringify(out), f)
  }
  if (head === 'lead') {
    const src = obj(body.source)
    const out = { ...body, schemaVersion: GIX_SCHEMA, kind: 'arch.lead', project: key, source: { ...src, archProject: project, anchors: strs(src.anchors) } }
    return call(`${api}/lead`, 'POST', JSON.stringify(out), f)
  }
  // where：逐个查（核对卡一屏至多几十条）；404 = 没发过（C-4）
  const pick = (r: Forwarded) => (r.status >= 200 && r.status < 300 ? r.body : null)
  const [d, l] = await Promise.all([
    Promise.all(strs(body.decisions).map(async x => [x, pick(await call(`${api}/decision/${encodeURIComponent(x)}`, 'GET', undefined, f))] as const)),
    Promise.all(strs(body.leads).map(async x => [x, pick(await call(`${api}/lead/${encodeURIComponent(x)}`, 'GET', undefined, f))] as const)),
  ])
  return { status: 200, body: { decisions: Object.fromEntries(d), leads: Object.fromEntries(l) } }
}

/**
 * 一次转发（纯逻辑 + 注入的 fetch，单测用）：rest 是 `/api/gix` 之后的部分（以 / 开头，含查询串）
 */
export async function forwardGix(
  env: Record<string, string | undefined>,
  method: string,
  rest: string,
  body: string | undefined,
  f: typeof fetch = globalThis.fetch,
  opts: GixPluginOptions = {},
): Promise<Forwarded> {
  const url = gixUrlFromEnv(env)
  const [p, qs = ''] = rest.split('?')
  if (p === '/status') return { status: 200, body: { schemaVersion: GIX_SCHEMA, connected: !!url, url, projects: projectsOf(env, opts) } }
  const head = p.split('/')[1] ?? ''
  const archProject = method === 'POST' && p === `/${head}` ? new URLSearchParams(qs).get('archProject') : null
  if (!ENDPOINTS.has(head) && !(head === 'where' && archProject)) return err(404, 'usage', `没有这个 GIX 端点：${p}`)
  if (!url) return err(503, 'unconnected', `${GIX_UNCONNECTED_TEXT}（开发服务器没设 GIX_URL）`)
  if (archProject) return scoped(env, url, head, archProject, body, opts, f)
  return call(`${url}${GIX_API_PREFIX}${rest}`, method, body, f)
}

const readBody = (req: IncomingMessage) =>
  new Promise<string>((resolve, reject) => {
    let data = ''
    req.setEncoding('utf8')
    req.on('data', c => {
      data += c
      if (data.length > 256 * 1024) req.destroy()
    })
    req.on('end', () => resolve(data))
    req.on('error', reject)
  })

export function gixPlugin(opts: GixPluginOptions = {}): Plugin {
  const env = opts.env ?? process.env
  return {
    name: 'arch-gix',
    configureServer(server) {
      server.middlewares.use(async (req: IncomingMessage, res: ServerResponse, next: () => void) => {
        const url = req.url ?? ''
        if (!url.startsWith(`${GIX_PROXY_BASE}/`)) return next()
        const method = req.method === 'POST' ? 'POST' : 'GET'
        const out = await forwardGix(env, method, url.slice(GIX_PROXY_BASE.length), method === 'POST' ? await readBody(req) : undefined, globalThis.fetch, {
          ...opts,
          origin: req.headers.origin ?? null,
          host: req.headers.host ?? null,
          contentType: method === 'POST' ? String(req.headers['content-type'] ?? '') : undefined,
        })
        res.statusCode = out.status
        res.setHeader('Content-Type', 'application/json; charset=utf-8')
        res.setHeader('Cache-Control', 'no-store')
        res.end(JSON.stringify(out.body))
      })
    },
  }
}
