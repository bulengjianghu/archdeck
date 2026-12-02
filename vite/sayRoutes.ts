/**
 * 个人记录的页面端点（SY-9，15 交接 §3.4）：`GET /me/<项目>/records?kind=&limit=`、`POST /me/<项目>/records`、`POST /me/<项目>/visit`。
 * 只本机：请求不是从回环地址来的一律 403（走查服务即使对局域网开放，个人记录也不出本机）；跨站 403。
 * 在 archModelPlugin 里只注册一行（`server.middlewares.use(sayRoutes())`）。
 */
import type { IncomingMessage, ServerResponse } from 'node:http'
import { appendPersonal, lastVisit, PERSONAL_KINDS, PERSONAL_RECORD_LIMIT, personalHome, readPersonal, type PersonalKind } from './personalStore'

const json = (res: ServerResponse, body: unknown, status = 200) => {
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Cache-Control', 'no-store')
  res.end(JSON.stringify(body))
}

/** SY-34（议）：只本机——回环地址（IPv4 / IPv6 / 映射） */
export const isLoopback = (addr: string | undefined) => !!addr && (addr === '::1' || addr.startsWith('127.') || addr.startsWith('::ffff:127.'))

/** SY-34（R-12）：Host 的主机名只放行本机名（挡 DNS 重绑定：插件中间件在 vite 的 host 检查之前） */
export function isLocalHost(host: string | undefined): boolean {
  if (!host) return false
  let name: string
  try {
    name = new URL(`http://${host}`).hostname.toLowerCase()
  } catch {
    return false
  }
  return name === 'localhost' || name.endsWith('.localhost') || name === '127.0.0.1' || name === '[::1]'
}

/** SY-34（R-12）：跨站——Sec-Fetch-Site 存在且不是 same-origin / none；Origin 解析不了（含 `null`）或与 Host 不同 */
export function isCrossSite(headers: IncomingMessage['headers']): boolean {
  const site = headers['sec-fetch-site']
  if (typeof site === 'string' && site !== 'same-origin' && site !== 'none') return true
  const origin = headers.origin
  if (origin === undefined) return false
  try {
    return new URL(origin).host !== headers.host
  } catch {
    return true
  }
}

export function sayRoutes(opts: { home?: () => string } = {}) {
  const home = opts.home ?? (() => personalHome())
  return (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    const [url, qs] = (req.url ?? '').split('?')
    const m = /^\/me\/([^/]+)\/(records|visit)$/.exec(url ?? '')
    if (!m) return next()
    if (!isLoopback(req.socket.remoteAddress)) return json(res, { error: '个人记录只在本机可读写' }, 403)
    if (!isLocalHost(req.headers.host)) return json(res, { error: '个人记录只在本机可读写' }, 403)
    if (isCrossSite(req.headers)) return json(res, { error: '只接受同源请求' }, 403)
    const project = decodeURIComponent(m[1])
    if (!/^[\w.-]+$/.test(project)) return json(res, { error: '项目名不合法' }, 400)
    if (req.method === 'GET' && m[2] === 'records') {
      const q = new URLSearchParams(qs ?? '')
      const kind = q.get('kind') ?? undefined
      if (kind && !(PERSONAL_KINDS as readonly string[]).includes(kind)) return json(res, { error: `不认识的种类：${kind}` }, 400)
      const limit = Number(q.get('limit') ?? 0) || undefined
      return json(res, { records: readPersonal(project, { ...(kind ? { kind: kind as PersonalKind } : {}), ...(limit ? { limit } : {}) }, home()) })
    }
    if (req.method !== 'POST') return json(res, { error: '只接受 GET / POST' }, 405)
    if (!String(req.headers['content-type'] ?? '').startsWith('application/json')) return json(res, { error: '只接受 JSON' }, 415)
    let raw = ''
    req.on('data', (c: Buffer) => {
      raw += c.toString('utf8')
      if (raw.length > PERSONAL_RECORD_LIMIT) req.destroy()
    })
    req.on('end', () => {
      try {
        if (m[2] === 'visit') {
          // 来访：先读上一次，再记这一次（回到项目据此算「距上次来」）
          const previous = lastVisit(project, home())
          appendPersonal(project, { kind: 'visit' }, home())
          return json(res, { previous })
        }
        const body = JSON.parse(raw || '{}') as { kind?: string; at?: unknown }
        if (!body || typeof body !== 'object' || !(PERSONAL_KINDS as readonly string[]).includes(String(body.kind)) || body.kind === 'visit')
          return json(res, { error: '记录要有 kind（say / understanding / predict / recall / recall-later）' }, 400)
        const { at: _at, ...rest } = body
        return json(res, { record: appendPersonal(project, rest as { kind: PersonalKind }, home()) })
      } catch (e) {
        return json(res, { error: e instanceof Error ? e.message : String(e) }, 400)
      }
    })
  }
}
