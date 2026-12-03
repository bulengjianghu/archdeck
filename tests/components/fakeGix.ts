/** 测试用：假的 GIX（开发服务器 /api/gix/* 的回应），记下页面发出的请求（W4 A2、A5、A9） */
import { createGixLink, setGixLink, type GixLink } from '../../src/state/sync/gix'
import type { DecisionReceipt, LeadState, PendingSummary } from '../../src/integration/gix/client'

export interface FakeGix {
  link: GixLink
  calls: { url: string; body: unknown }[]
  decisions: Map<string, DecisionReceipt>
  leads: Map<string, LeadState>
}

export async function fakeGix(project: string, opts: { connected?: boolean; pending?: PendingSummary } = {}): Promise<FakeGix> {
  const connected = opts.connected ?? true
  const calls: FakeGix['calls'] = []
  const decisions = new Map<string, DecisionReceipt>()
  const leads = new Map<string, LeadState>()
  let n = 0
  const res = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body }) as Response
  const fetchImpl = (async (url: string, init?: RequestInit) => {
    const body = init?.body ? JSON.parse(String(init.body)) : undefined
    calls.push({ url, body })
    url = url.split('?')[0]
    if (url.endsWith('api/gix/status')) return res({ connected, url: connected ? 'http://gix.test' : null })
    if (!connected) return res({ error: 'GIX 没接上' }, 503)
    if (url.endsWith('/pending')) return res(opts.pending ?? { count: 3, url: 'http://gix.test/waiting?arch=' + project })
    if (url.endsWith('/decision')) {
      const r: DecisionReceipt = {
        schemaVersion: 1,
        kind: 'arch.decision-receipt',
        request_id: body.request_id,
        card: `K-${++n}`,
        state: 'waiting',
        url: `http://gix.test/cards/K-${n}`,
      }
      decisions.set(body.request_id, r)
      return res(r)
    }
    if (url.endsWith('/lead')) {
      const lead = `L-${++n}`
      leads.set(body.request_id, { lead, state: 'open' })
      return res({ schemaVersion: 1, kind: 'arch.lead-receipt', request_id: body.request_id, lead, url: `http://gix.test/leads/${lead}`, duplicate: false })
    }
    if (url.endsWith('/where'))
      return res({
        decisions: Object.fromEntries((body.decisions as string[]).map(k => [k, decisions.get(k) ?? null])),
        leads: Object.fromEntries((body.leads as string[]).map(k => [k, leads.get(k) ?? null])),
      })
    return res({ error: 'not found' }, 404)
  }) as typeof fetch
  const link = createGixLink(project, '/', fetchImpl)
  setGixLink(project, link)
  await link.refresh()
  return { link, calls, decisions, leads }
}
