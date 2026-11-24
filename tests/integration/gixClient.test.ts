/**
 * GIX 客户端与开发服务器转发里由 fx-a6 带来的部分（W4 两线合并，59 §4）：幂等键、不抛错的结果写法、
 * 带 archProject 的 POST 补齐载荷、where 批量查、项目 key 的换算、D-3 草图 `yaml: null` 当取不到。GIX 是假的。
 * 通用转发与客户端本体见 tests/access/gixClient.test.ts。
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { GixError, contentHash, createGixClient, gixBaseUrl, gixProjectKey, gixResult, requestId } from '../../src/integration/gix/client'
import { forwardGix } from '../../vite/gixPlugin'
import { readSourceRepo } from '../../vite/readModelDir'

describe('client（fx-a6 部分）', () => {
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
  it('gixResult：成功为 data；GixError 的状态码带回，不可达为 0，没接上为 503', async () => {
    expect(await gixResult(Promise.resolve(1))).toEqual({ ok: true, data: 1 })
    expect(await gixResult(Promise.reject(new GixError('not-found', '没有', 404)))).toEqual({ ok: false, status: 404, error: '没有' })
    expect(await gixResult(Promise.reject(new GixError('network', 'x')))).toMatchObject({ ok: false, status: 0 })
    expect(await gixResult(Promise.reject(new GixError('unconnected', 'x')))).toMatchObject({ ok: false, status: 503 })
  })
  it('D-3：GIX 回 200 但 yaml: null（那版没有草图）与 404 同样是「取不到」', async () => {
    const f = (async () =>
      new Response(JSON.stringify({ schemaVersion: 1, kind: 'arch.sketch', ref: 'a#1/plan/2', yaml: null }), { status: 200 })) as typeof fetch
    const err = await createGixClient({ base: 'http://g/api/arch', fetch: f })
      .sketch('a#1/plan/2')
      .catch(e => e)
    expect(err).toBeInstanceOf(GixError)
    expect((err as GixError).code).toBe('not-found')
  })
})

function modelRoot() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gix-plugin-'))
  fs.mkdirSync(path.join(dir, 'demo'))
  fs.writeFileSync(path.join(dir, 'demo', 'system.yaml'), 'system:\n  id: demo\n  name: Demo\n  source:\n    repo: demo-repo\n    commit: abc\n')
  return dir
}

/** 假 GIX：记下收到的请求；decision/<…seen> 有回执，其余查询 404 */
function fakeGix() {
  const sent: { method: string; url: string; body: unknown }[] = []
  const f = (async (url: string, init?: RequestInit) => {
    const body = init?.body ? JSON.parse(String(init.body)) : undefined
    sent.push({ method: init?.method ?? 'GET', url, body })
    const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status })
    if (url.includes('/decision/')) return url.endsWith('seen') ? json({ card: 'K-9', state: 'decided', url: 'u' }) : json({ error: 'x' }, 404)
    if (url.includes('/lead/')) return json({ error: 'x' }, 404)
    if (url.endsWith('/decision')) return json({ card: 'K-1', state: 'waiting', url: 'u' })
    if (url.endsWith('/lead')) return json({ lead: 'L-1', url: 'u' })
    return json({ count: 4, url: 'w' })
  }) as typeof fetch
  return { f, sent }
}

describe('vite/gixPlugin（带 archProject 的端点）', () => {
  const root = modelRoot()
  const repoOf = (p: string) => readSourceRepo(root, p)
  const env = { GIX_URL: 'http://g' }
  it('项目 key：GIX_PROJECTS → GIX_PROJECT_<项目> → system.source.repo → 项目 ID', () => {
    expect(gixProjectKey('demo', {}, repoOf)).toBe('demo-repo')
    expect(gixProjectKey('demo', { GIX_PROJECT_DEMO: 'media-platform' }, repoOf)).toBe('media-platform')
    expect(gixProjectKey('demo', { GIX_PROJECTS: 'demo:mp', GIX_PROJECT_DEMO: 'x' }, repoOf)).toBe('mp')
    expect(gixProjectKey('nope', {}, repoOf)).toBe('nope')
  })
  it('status 的 projects 按架构台项目逐个换算', async () => {
    const r = await forwardGix({}, 'GET', '/status', undefined, undefined, { repoOf, projects: () => ['demo'] })
    expect(r.body).toMatchObject({ connected: false, projects: { demo: 'demo-repo' } })
  })
  it('没设 GIX_URL：带 archProject 的 POST 也是 503，不发请求', async () => {
    const { f, sent } = fakeGix()
    const r = await forwardGix({}, 'POST', '/decision?archProject=demo', '{}', f, { repoOf })
    expect(r.status).toBe(503)
    expect(sent).toHaveLength(0)
  })
  it('R1：补 schemaVersion、kind、project、repo；R3/R4：补 GIX 项目 key 与 source.archProject；request_id 要以项目开头', async () => {
    const { f, sent } = fakeGix()
    const d = await forwardGix(
      env,
      'POST',
      '/decision?archProject=demo',
      JSON.stringify({ request_id: 'demo:confirm_owned:abc', type: 'confirm_owned', title: 't', situation: 's', after: ['own'] }),
      f,
      { repoOf },
    )
    expect(d.body).toMatchObject({ card: 'K-1' })
    expect(sent[0]).toMatchObject({ method: 'POST', url: 'http://g/api/arch/decision' })
    expect(sent[0].body).toMatchObject({ schemaVersion: 1, kind: 'arch.decision-request', project: 'demo', repo: 'demo-repo', after: ['own'] })
    await forwardGix(
      env,
      'POST',
      '/lead?archProject=demo',
      JSON.stringify({ request_id: 'demo:fix:abc', type: 'fix', title: 't', text: 'x', source: { ref: 'r', anchors: ['m:a'] } }),
      f,
      { repoOf },
    )
    expect(sent[1].body).toMatchObject({ schemaVersion: 1, kind: 'arch.lead', project: 'demo-repo', source: { archProject: 'demo', anchors: ['m:a'] } })
    const bad = await forwardGix(env, 'POST', '/lead?archProject=demo', JSON.stringify({ request_id: 'other:fix:abc' }), f, { repoOf })
    expect(bad.status).toBe(400)
    expect(sent).toHaveLength(2)
  })
  it('只收同源的 JSON', async () => {
    const { f } = fakeGix()
    const body = JSON.stringify({ request_id: 'demo:fix:1' })
    expect((await forwardGix(env, 'POST', '/lead?archProject=demo', body, f, { origin: 'http://evil', host: 'localhost:5173' })).status).toBe(403)
    expect((await forwardGix(env, 'POST', '/lead?archProject=demo', body, f, { contentType: 'text/plain' })).status).toBe(415)
  })
  it('where：按 request_id 批量查，没发过（404）为 null；没有 archProject 的 where 是 404', async () => {
    const { f } = fakeGix()
    const r = await forwardGix(env, 'POST', '/where?archProject=demo', JSON.stringify({ decisions: ['demo:a:seen', 'demo:a:new'], leads: ['demo:fix:1'] }), f)
    expect(r.body).toEqual({ decisions: { 'demo:a:seen': { card: 'K-9', state: 'decided', url: 'u' }, 'demo:a:new': null }, leads: { 'demo:fix:1': null } })
    expect((await forwardGix(env, 'POST', '/where', '{}', f)).status).toBe(404)
  })
})
