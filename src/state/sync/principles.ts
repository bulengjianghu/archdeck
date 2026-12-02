/**
 * 原则数据的读取口（第二十九轮 IA-86；端点 15 §3.4，vite/principlesRoutes.ts）：`GET /api/<路径>?project=…`，返回与 `arch … --json` 同一份。
 * 同步适配器：只管 HTTP；404 交回给派生层当「没有」（项目还没有原则数据）。
 */
import type { PrinciplesReader } from '../desk/browse/principles'

export function httpPrinciplesReader(prefix = 'api'): PrinciplesReader {
  return {
    async get<T>(path: string, params: Record<string, string | undefined>) {
      const qs = new URLSearchParams()
      for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== '') qs.set(k, v)
      try {
        const r = await fetch(`${prefix}/${path}?${qs}`, { cache: 'no-store' })
        if (!r.ok) {
          let error = `${r.status} ${r.statusText}`
          try {
            const body = (await r.json()) as { error?: { message?: string } | string }
            error = typeof body.error === 'string' ? body.error : (body.error?.message ?? error)
          } catch {
            /* 不是 JSON：用状态行 */
          }
          return { ok: false as const, status: r.status, error }
        }
        // 服务还没接上这组端点时开发服务器回页面（index.html）：当作「没有」
        if (!(r.headers.get('content-type') ?? '').includes('json')) return { ok: false as const, status: 404, error: '服务还没有原则端点' }
        return { ok: true as const, value: (await r.json()) as T }
      } catch (e) {
        return { ok: false as const, status: 0, error: String(e) }
      }
    },
  }
}
