/**
 * LY-25（第二十四轮走查 W11）：连不上架构台服务时，对话的出错写明「服务没在运行」——
 * 传输在 fetch 抛错（请求没到达）时给出错原文加前缀；服务回了错误（HTTP 状态）不算连不上。
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AGENT_UNREACHABLE, isUnreachable, unreachableDetail } from '../../src/state/desk/dialogue'
import { httpAgentTransport } from '../../src/state/sync/agent'

const req = { session: 's', turn: 't1', mode: 'ask' as const, anchor: { kind: 'system' as const }, text: '问', images: [] }

afterEach(() => vi.unstubAllGlobals())

describe('LY-25 连不上服务的出错', () => {
  it('fetch 抛错（端口连不上）：出错带前缀，判为连不上，原文去掉前缀', async () => {
    vi.stubGlobal('fetch', async () => {
      throw new TypeError('Failed to fetch')
    })
    const r = await httpAgentTransport('/', undefined).turn('p', req as never)
    expect(r).toEqual({ ok: false, error: `${AGENT_UNREACHABLE}Failed to fetch` })
    if (r.ok) return
    expect(isUnreachable(r.error)).toBe(true)
    expect(unreachableDetail(r.error)).toBe('Failed to fetch')
  })
  it('服务回了错误（HTTP 409）：照原样，不算连不上', async () => {
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ error: '已有一轮在进行' }), { status: 409 }))
    const r = await httpAgentTransport('/', undefined).turn('p', req as never)
    expect(r).toEqual({ ok: false, error: '已有一轮在进行' })
    if (!r.ok) expect(isUnreachable(r.error)).toBe(false)
  })
})
