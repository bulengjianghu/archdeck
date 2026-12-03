/**
 * 原则与结论的页面只读端点（第二十九轮 ADR-0099–0101；15 §3.4，AP-70–AP-75、AN-7）：
 * 每个端点返回与对应命令 `--json` 同一份文档（scripts/agent/principles.ts 的出口，AP-1）；页面不加工（ADR-0098 决策 4）。
 * 没跑成（exit 2）回 400，结论 / 锚点不存在回 404，正文仍是 `{ schemaVersion, kind, error }`。
 */
import type { Connect } from 'vite'
import type { ArchService } from '../scripts/agent/service'
import type { CommandOut, Input } from '../scripts/agent/write'

type Out = (svc: ArchService, i: Input) => CommandOut

/** 路径 → 出口与参数映射 */
const ROUTES: Record<string, (q: URLSearchParams) => { out: keyof typeof import('../scripts/agent/principles'); input: Input }> = {
  '/api/principles': q => ({ out: 'principlesOut', input: { theme: q.get('theme'), status: q.get('status'), design: q.get('design') } }),
  '/api/conclusion': q => ({ out: 'conclusionOut', input: { id: q.get('id'), version: q.get('version'), design: q.get('design') } }),
  '/api/trace': q => ({ out: 'traceOut', input: { anchor: q.get('anchor'), dir: q.get('dir') } }),
  '/api/history': q => ({ out: 'historyOut', input: { anchor: q.get('anchor'), theme: q.get('theme'), since: q.get('since') } }),
  '/api/principles/diff': q => ({ out: 'principlesDiffOut', input: { base: q.get('base') } }),
  '/api/anchors': q => ({ out: 'anchorCheckOut', input: { doc: q.get('doc') } }),
  '/api/anchors/locate': q => ({ out: 'anchorLocateOut', input: { anchor: q.get('anchor') } }),
  '/api/say/context': q => ({ out: 'sayContextOut', input: { design: q.get('design') } }),
}

/** 第二十九轮的只读端点（GET）；svc 由插件惰性建（与 /write 同一个服务与缓存） */
export function principlesRoutes(svc: () => Promise<ArchService>): Connect.NextHandleFunction {
  return (req, res, next) => {
    const [url, qs] = (req.url ?? '').split('?')
    const route = ROUTES[url]
    if (!route || req.method !== 'GET') return next()
    const q = new URLSearchParams(qs ?? '')
    const { out, input } = route(q)
    const clean: Input = Object.fromEntries(Object.entries({ project: q.get('project'), ...input }).filter(([, v]) => v !== null && v !== ''))
    const send = (status: number, body: unknown) => {
      res.statusCode = status
      res.setHeader('Content-Type', 'application/json; charset=utf-8')
      res.setHeader('Cache-Control', 'no-store')
      res.end(JSON.stringify(body))
    }
    Promise.all([svc(), import('../scripts/agent/principles')])
      .then(([s, m]) => {
        const o = (m[out] as Out)(s, clean)
        const code = (o.doc as { error?: { code?: string } }).error?.code
        send(o.exit === 2 ? (code === 'anchor' ? 404 : 400) : 200, o.doc)
      })
      .catch(e => send(500, { error: e instanceof Error ? e.message : String(e) }))
  }
}
