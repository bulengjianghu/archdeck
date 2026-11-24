/**
 * GIX 转发（融合 W4，契约 §0.4）：页面只调同源 `/api/gix/<端点>`，开发服务器补上 GIX_URL 转发到 `<GIX_URL>/api/arch/<端点>`——浏览器不直接跨域调 GIX。
 * - `GET /api/gix/status` → `{ schemaVersion, connected, url, projects }`：connected = 设了 GIX_URL（不探活）；projects 来自 GIX_PROJECTS。
 * - 没设 GIX_URL：其余端点回 503 `{ error: { code: "unconnected", message: "GIX 没接上…" } }`，不发请求。
 * - GIX 不可达回 502 `{ error: { code: "gix", … } }`；GIX 的状态码与 body 原样带回（404 等）。
 * 只转发 55 号接口约定里的端点（decision、history、sketch、lead、pending），其余 404。
 */
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Plugin } from 'vite'
import { GIX_API_PREFIX, GIX_PROXY_BASE, GIX_SCHEMA, GIX_UNCONNECTED_TEXT, gixProjectsFromEnv, gixUrlFromEnv } from '../src/integration/gix/client'

/** 能转发的端点（首段） */
const ENDPOINTS = new Set(['decision', 'history', 'sketch', 'lead', 'pending'])

export interface Forwarded {
  status: number
  body: unknown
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
): Promise<Forwarded> {
  const url = gixUrlFromEnv(env)
  const [p] = rest.split('?')
  if (p === '/status') return { status: 200, body: { schemaVersion: GIX_SCHEMA, connected: !!url, url, projects: gixProjectsFromEnv(env) } }
  const head = p.split('/')[1] ?? ''
  if (!ENDPOINTS.has(head)) return { status: 404, body: { error: { code: 'usage', message: `没有这个 GIX 端点：${p}` } } }
  if (!url) return { status: 503, body: { error: { code: 'unconnected', message: `${GIX_UNCONNECTED_TEXT}（开发服务器没设 GIX_URL）` } } }
  let res: Response
  try {
    res = await f(`${url}${GIX_API_PREFIX}${rest}`, {
      method,
      ...(method === 'POST' ? { headers: { 'Content-Type': 'application/json' }, body: body ?? '' } : {}),
    })
  } catch (e) {
    return { status: 502, body: { error: { code: 'gix', message: `GIX（${url}）不可达：${e instanceof Error ? e.message : String(e)}` } } }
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

const readBody = (req: IncomingMessage) =>
  new Promise<string>((resolve, reject) => {
    let data = ''
    req.setEncoding('utf8')
    req.on('data', c => (data += c))
    req.on('end', () => resolve(data))
    req.on('error', reject)
  })

export function gixPlugin(env: Record<string, string | undefined> = process.env): Plugin {
  return {
    name: 'arch-gix',
    configureServer(server) {
      server.middlewares.use(async (req: IncomingMessage, res: ServerResponse, next: () => void) => {
        const url = req.url ?? ''
        if (!url.startsWith(`${GIX_PROXY_BASE}/`)) return next()
        const method = req.method === 'POST' ? 'POST' : 'GET'
        const out = await forwardGix(env, method, url.slice(GIX_PROXY_BASE.length), method === 'POST' ? await readBody(req) : undefined)
        res.statusCode = out.status
        res.setHeader('Content-Type', 'application/json; charset=utf-8')
        res.setHeader('Cache-Control', 'no-store')
        res.end(JSON.stringify(out.body))
      })
    },
  }
}
