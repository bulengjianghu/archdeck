/**
 * GIX 客户端与开发服务器转发（W4 接口约定 55 §0–§5）：调用路径与载荷、幂等键、没设 GIX_URL 时不发请求、项目 key 的换算。GIX 是假的。
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { EventEmitter } from 'node:events'
import { describe, expect, it } from 'vitest'
import { contentHash, createGixClient, gixBaseUrl, requestId, type GixClient } from '../../src/integration/gix/client'
import { gixMiddleware, gixProjectKey } from '../../vite/gixPlugin'
import { readSourceRepo } from '../../vite/readModelDir'

describe('client', () => {
  it('GIX_URL 规整：去末尾 /；没设或空为 null（= GIX 没接上）', () => {
    expect(gixBaseUrl({ GIX_URL: 'http://localhost:7390/' })).toBe('http://localhost:7390')
    expect(gixBaseUrl({ GIX_URL: '  ' })).toBeNull()
    expect(gixBaseUrl({})).toBeNull()
  })
  it('request_id = <项目>:<type>:<内容哈希 12 位>，同内容同键', () => {
    expect(contentHash('a')).toMatch(/^[0-9a-f]{12}$/)
    expect(contentHash('a')).not.toBe(contentHash('b'))
    expect(requestId('gix3', 'fix', 'x')).toBe(`gix3:fix:${contentHash('x')}`)
  })
  it('五个端点的路径与方法；错误体 error 为字符串或 {message} 都取成一句；连不上为 status 0', async () => {
    const seen: string[] = []
    const fake = async (url: string, init?: { method?: string; body?: string }) => {
      seen.push(`${init?.method} ${url}`)
      if (url.includes('/decision/')) return { ok: false, status: 404, json: async () => ({ error: { code: 'not_found', message: '没有' } }) }
      if (url.endsWith('/lead')) return { ok: false, status: 400, json: async () => ({ error: '不支持的版本' }) }
      return { ok: true, status: 200, json: async () => ({ count: 2, url: 'u' }) }
    }
    const c = createGixClient('http://g', fake)
    expect(await c.pending('gix3')).toEqual({ ok: true, data: { count: 2, url: 'u' } })
    expect(await c.decisionState('gix3:x:1')).toEqual({ ok: false, status: 404, error: '没有' })
    expect(await c.lead({} as never)).toEqual({ ok: false, status: 400, error: '不支持的版本' })
    await c.decision({} as never)
    await c.leadState('a b')
    expect(seen).toEqual([
      'GET http://g/api/arch/pending?archProject=gix3',
      'GET http://g/api/arch/decision/gix3%3Ax%3A1',
      'POST http://g/api/arch/lead',
      'POST http://g/api/arch/decision',
      'GET http://g/api/arch/lead/a%20b',
    ])
    const down = createGixClient('http://g', async () => {
      throw new Error('ECONNREFUSED')
    })
    const r = await down.pending('x')
    expect(r.ok).toBe(false)
    expect(!r.ok && r.status).toBe(0)
  })
})

// ── 开发服务器转发 ──

function call(mw: ReturnType<typeof gixMiddleware>, method: string, url: string, body?: unknown) {
  return new Promise<{ status: number; body: unknown; next: boolean }>(resolve => {
    const req = Object.assign(new EventEmitter(), { method, url, headers: { 'content-type': 'application/json', host: 'localhost' } })
    const res = {
      statusCode: 200,
      setHeader() {},
      end(text: string) {
        resolve({ status: this.statusCode, body: JSON.parse(text), next: false })
      },
    }
    void mw(req as never, res as never, () => resolve({ status: 0, body: null, next: true }))
    queueMicrotask(() => {
      if (body !== undefined) req.emit('data', Buffer.from(JSON.stringify(body)))
      req.emit('end')
    })
  })
}

function modelRoot() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gix-plugin-'))
  fs.mkdirSync(path.join(dir, 'demo'))
  fs.writeFileSync(path.join(dir, 'demo', 'system.yaml'), 'system:\n  id: demo\n  name: Demo\n  source:\n    repo: demo-repo\n    commit: abc\n')
  return dir
}

const repoIn = (root: string) => (p: string) => readSourceRepo(root, p)

function fakeClient() {
  const sent: { kind: string; body: unknown }[] = []
  const client: GixClient = {
    decision: async b => (sent.push({ kind: 'decision', body: b }), { ok: true, data: { card: 'K-1', state: 'waiting', url: 'u' } as never }),
    decisionState: async id =>
      id.endsWith('seen') ? { ok: true, data: { card: 'K-9', state: 'decided', url: 'u' } as never } : { ok: false, status: 404, error: 'x' },
    lead: async b => (sent.push({ kind: 'lead', body: b }), { ok: true, data: { lead: 'L-1', url: 'u' } as never }),
    leadState: async () => ({ ok: false, status: 404, error: 'x' }),
    pending: async p => ({ ok: true, data: { count: p === 'demo' ? 4 : 0, url: 'w' } }),
  }
  return { client, sent }
}

describe('vite/gixPlugin', () => {
  it('项目 key：GIX_PROJECT_<项目> 优先，缺省 system.source.repo，再缺省项目 ID', () => {
    const root = modelRoot()
    const repoOf = (p: string) => readSourceRepo(root, p)
    expect(gixProjectKey('demo', {}, repoOf)).toBe('demo-repo')
    expect(gixProjectKey('demo', { GIX_PROJECT_DEMO: 'media-platform' }, repoOf)).toBe('media-platform')
    expect(gixProjectKey('nope', {}, repoOf)).toBe('nope')
  })
  it('没设 GIX_URL：status 回 connected=false，其余端点 503「GIX 没接上」；不是 /gix/ 的交给下一个', async () => {
    const mw = gixMiddleware({ repoOf: repoIn(modelRoot()), env: {} })
    expect((await call(mw, 'GET', '/gix/status.json')).body).toEqual({ connected: false, url: null })
    const r = await call(mw, 'GET', '/gix/demo/pending.json')
    expect(r.status).toBe(503)
    expect(r.body).toMatchObject({ error: 'GIX 没接上' })
    expect((await call(mw, 'GET', '/source/demo.json')).next).toBe(true)
  })
  it('R1：补 schemaVersion、kind、project、repo；R3/R4：补 GIX 项目 key 与 source.archProject；request_id 要以项目开头', async () => {
    const { client, sent } = fakeClient()
    const mw = gixMiddleware({ repoOf: repoIn(modelRoot()), env: { GIX_URL: 'http://g' }, client })
    expect((await call(mw, 'GET', '/gix/demo/pending.json')).body).toEqual({ count: 4, url: 'w' })
    const d = await call(mw, 'POST', '/gix/demo/decision', {
      request_id: 'demo:confirm_owned:abc',
      type: 'confirm_owned',
      title: 't',
      situation: 's',
      after: ['own'],
    })
    expect(d.body).toMatchObject({ card: 'K-1' })
    expect(sent[0].body).toMatchObject({ schemaVersion: 1, kind: 'arch.decision-request', project: 'demo', repo: 'demo-repo', after: ['own'] })
    await call(mw, 'POST', '/gix/demo/lead', { request_id: 'demo:fix:abc', type: 'fix', title: 't', text: 'x', source: { ref: 'current', anchors: ['m:a'] } })
    expect(sent[1].body).toMatchObject({ schemaVersion: 1, kind: 'arch.lead', project: 'demo-repo', source: { archProject: 'demo', anchors: ['m:a'] } })
    const bad = await call(mw, 'POST', '/gix/demo/lead', { request_id: 'other:fix:abc' })
    expect(bad.status).toBe(400)
    expect(sent).toHaveLength(2)
  })
  it('where：按 request_id 批量查，没发过为 null', async () => {
    const { client } = fakeClient()
    const mw = gixMiddleware({ repoOf: repoIn(modelRoot()), env: { GIX_URL: 'http://g' }, client })
    const r = await call(mw, 'POST', '/gix/demo/where', { decisions: ['demo:a:seen', 'demo:a:new'], leads: ['demo:fix:1'] })
    expect(r.body).toEqual({ decisions: { 'demo:a:seen': { card: 'K-9', state: 'decided', url: 'u' }, 'demo:a:new': null }, leads: { 'demo:fix:1': null } })
  })
})
