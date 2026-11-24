/**
 * 融合 W4 · GIX 客户端与开发服务器转发（契约 §0.4、X6 §6.7、X7 §7.4–§7.5、X11）：GX-1–GX-5；履历标签的取数（A6）：GX-6。
 * fetch 换成记录请求的假实现，不起 GIX。
 */
import { describe, expect, it } from 'vitest'
import {
  GixError,
  createGixClient,
  gixClientFromEnv,
  gixProjectOf,
  gixProjectsFromEnv,
  gixUrlFromEnv,
  type DecisionRequest,
  type LeadRequest,
} from '../../src/integration/gix/client'
import { HISTORY_MAX_PATHS, historyPaths } from '../../src/integration/gix/paths'
import { deviationText, loadHistory, taskStateText, viaText } from '../../src/integration/gix/history'
import { forwardGix } from '../../vite/gixPlugin'

interface Call {
  url: string
  method: string
  body?: unknown
}

/** 按 URL 回预设的响应；记下每次调用 */
function fakeFetch(reply: (url: string) => { status: number; body: unknown } | Error) {
  const calls: Call[] = []
  const f = (async (url: string, init?: RequestInit) => {
    calls.push({ url, method: init?.method ?? 'GET', ...(init?.body ? { body: JSON.parse(String(init.body)) } : {}) })
    const r = reply(url)
    if (r instanceof Error) throw r
    return new Response(JSON.stringify(r.body), { status: r.status, headers: { 'Content-Type': 'application/json' } })
  }) as unknown as typeof fetch
  return { f, calls }
}

const DECISION: DecisionRequest = {
  schemaVersion: 1,
  kind: 'arch.decision-request',
  request_id: 'gix3:rule_change:5be0c1a9d2e4',
  type: 'rule_change',
  after: ['baseline'],
  project: 'gix3',
  repo: 'gix3',
  title: '允许「门的判定」读「证据」',
  situation: '……',
}
const LEAD: LeadRequest = {
  schemaVersion: 1,
  kind: 'arch.lead',
  request_id: 'gix3:fix:abc',
  type: 'fix',
  project: 'gix3',
  title: '门的判定不该直接读界面',
  text: '原话',
  source: { archProject: 'gix3', ref: 'model/gix3', anchors: ['d:core.gate->ui.release'], check: 'rule:x' },
}

describe('GX-1 一个端点一个函数，路径与 55 号接口约定一致', () => {
  it('直连：根地址为 <GIX_URL>/api/arch；GET 与 POST 各按契约拼', async () => {
    const { f, calls } = fakeFetch(() => ({ status: 200, body: { ok: 1 } }))
    const c = gixClientFromEnv({ GIX_URL: 'http://localhost:7390/' }, f)!
    await c.decision(DECISION)
    await c.decisionState('gix3:rule_change:5be0c1a9d2e4')
    await c.history({ project: 'gix3', paths: ['a/b.ts', 'c/**'], limit: 20, states: ['merged'] })
    await c.sketch('gix3#10031/plan/3').catch(() => null) // 假 GIX 没回 yaml：D-3 当取不到
    await c.lead(LEAD)
    await c.leadState('gix3:fix:abc')
    await c.pending('gix3')
    expect(calls.map(x => `${x.method} ${x.url}`)).toEqual([
      'POST http://localhost:7390/api/arch/decision',
      'GET http://localhost:7390/api/arch/decision/gix3%3Arule_change%3A5be0c1a9d2e4',
      'GET http://localhost:7390/api/arch/history?project=gix3&paths=a%2Fb.ts%2Cc%2F**&limit=20&states=merged',
      'GET http://localhost:7390/api/arch/sketch?ref=gix3%2310031%2Fplan%2F3',
      'POST http://localhost:7390/api/arch/lead',
      'GET http://localhost:7390/api/arch/lead/gix3%3Afix%3Aabc',
      'GET http://localhost:7390/api/arch/pending?archProject=gix3',
    ])
    expect(calls[0].body).toEqual(DECISION)
    expect(calls[4].body).toEqual(LEAD)
  })

  it('页面：根地址为同源 /api/gix，路径一一对应', async () => {
    const { f, calls } = fakeFetch(() => ({ status: 200, body: {} }))
    await createGixClient({ base: '/api/gix', fetch: f }).history({ project: 'gix3', paths: ['x.ts'] })
    expect(calls[0].url).toBe('/api/gix/history?project=gix3&paths=x.ts&limit=50')
  })
})

describe('GX-2 GIX_URL 与项目对应', () => {
  it('没设或为空为 null，不建客户端（「GIX 没接上」不发请求）；GIX_PROJECTS 缺省同名', () => {
    expect(gixUrlFromEnv({})).toBeNull()
    expect(gixUrlFromEnv({ GIX_URL: '  ' })).toBeNull()
    expect(gixClientFromEnv({})).toBeNull()
    const projects = gixProjectsFromEnv({ GIX_PROJECTS: 'h5p-arch-desk:arch, bad ,gix3:gix3' })
    expect(projects).toEqual({ 'h5p-arch-desk': 'arch', gix3: 'gix3' })
    expect(gixProjectOf(projects, 'h5p-arch-desk')).toBe('arch')
    expect(gixProjectOf(projects, 'h5player')).toBe('h5player')
  })
})

describe('GX-3 取不到的原因', () => {
  it('404 为 not-found，unconnected 原样认，其余非 2xx 为 http，抛出为 network', async () => {
    const make = (r: { status: number; body: unknown } | Error) => createGixClient({ base: '/api/gix', fetch: fakeFetch(() => r).f })
    const code = async (p: Promise<unknown>) =>
      p.then(
        () => null,
        (e: GixError) => [e.code, e.message],
      )
    expect(await code(make({ status: 404, body: { error: { message: '没有' } } }).sketch('x'))).toEqual(['not-found', '没有'])
    expect(await code(make({ status: 503, body: { error: { code: 'unconnected', message: 'GIX 没接上' } } }).pending('p'))).toEqual([
      'unconnected',
      'GIX 没接上',
    ])
    expect(await code(make({ status: 400, body: { error: 'bad_input' } }).lead(LEAD))).toEqual(['http', 'bad_input'])
    expect(await code(make(new Error('ECONNREFUSED')).pending('p'))).toEqual(['network', 'GIX 不可达：ECONNREFUSED'])
  })
})

describe('GX-4 开发服务器转发（浏览器不直接跨域调 GIX）', () => {
  it('status 不发请求；没设 GIX_URL 回 503 unconnected 不发请求；未登记的端点 404', async () => {
    const { f, calls } = fakeFetch(() => ({ status: 200, body: {} }))
    expect(await forwardGix({ GIX_PROJECTS: 'a:b' }, 'GET', '/status', undefined, f)).toEqual({
      status: 200,
      body: { schemaVersion: 1, connected: false, url: null, projects: { a: 'b' } },
    })
    expect(await forwardGix({}, 'GET', '/history?project=x&paths=y', undefined, f)).toMatchObject({ status: 503, body: { error: { code: 'unconnected' } } })
    expect(await forwardGix({ GIX_URL: 'http://g' }, 'GET', '/cards', undefined, f)).toMatchObject({ status: 404 })
    expect(calls).toEqual([])
  })

  it('接通：/api/gix/X → <GIX_URL>/api/arch/X，带查询串与 POST body；状态码与 body 原样带回；不可达 502', async () => {
    const { f, calls } = fakeFetch(url => (url.includes('sketch') ? { status: 404, body: { error: '没有' } } : { status: 200, body: { card: 'K-1' } }))
    expect(await forwardGix({ GIX_URL: 'http://g:7390' }, 'POST', '/decision', JSON.stringify(DECISION), f)).toEqual({ status: 200, body: { card: 'K-1' } })
    expect(await forwardGix({ GIX_URL: 'http://g:7390' }, 'GET', '/sketch?ref=a%23b', undefined, f)).toEqual({ status: 404, body: { error: '没有' } })
    expect(calls.map(c => `${c.method} ${c.url}`)).toEqual(['POST http://g:7390/api/arch/decision', 'GET http://g:7390/api/arch/sketch?ref=a%23b'])
    expect(calls[0].body).toEqual(DECISION)
    const down = fakeFetch(() => new Error('ECONNREFUSED'))
    expect(await forwardGix({ GIX_URL: 'http://g:7390' }, 'GET', '/pending?archProject=x', undefined, down.f)).toMatchObject({
      status: 502,
      body: { error: { code: 'gix' } },
    })
  })
})

describe('GX-5 履历的路径：多了收成目录 glob，仍多只发前面的', () => {
  const all = [...Array.from({ length: 600 }, (_, i) => `pkg/a/f${i}.ts`), 'pkg/a2/x.ts', 'pkg/b/y.ts', 'pkg/b/z.ts']
  it('不超上限原样发', () => {
    expect(historyPaths(['pkg/b/y.ts', 'pkg/b/y.ts'], all)).toEqual({ paths: ['pkg/b/y.ts'], collapsed: false, truncated: false, files: 1 })
  })
  it('超过 500 条：整目录归这个模块的收成最高一级的 <目录>/**；没整个归的文件照列', () => {
    const mine = [...all.filter(f => f.startsWith('pkg/a/')), 'pkg/b/y.ts']
    expect(historyPaths(mine, all)).toEqual({ paths: ['pkg/a/**', 'pkg/b/y.ts'], collapsed: true, truncated: false, files: 601 })
  })
  it('收完仍超出：只发前面的，标 truncated', () => {
    const many = Array.from({ length: HISTORY_MAX_PATHS + 10 }, (_, i) => `d${i}/f.ts`)
    const r = historyPaths(many, [...many, ...many.map(f => f.replace('f.ts', 'g.ts'))])
    expect(r.truncated).toBe(true)
    expect(r.collapsed).toBe(true)
    expect(r.paths.length).toBeLessThanOrEqual(HISTORY_MAX_PATHS)
    expect(encodeURIComponent(r.paths.join(',')).length).toBeLessThanOrEqual(6000)
  })
})

describe('GX-6 履历标签的取数（A6）', () => {
  const st =
    (connected: boolean, projects: Record<string, string> = {}) =>
    async () => ({ schemaVersion: 1, connected, url: connected ? 'http://g' : null, projects })
  const TASK = { task: 'arch#7', title: '门按证据', state: 'merged', matched: ['src/a.ts'], url: 'http://g/t/7', deviations: { count: 2, structural: 1 } }
  it('没设 GIX_URL：「GIX 没接上」，不发请求', async () => {
    const { f, calls } = fakeFetch(() => ({ status: 200, body: {} }))
    const v = await loadHistory({ archProject: 'p', module: 'm', files: ['a.ts'], all: ['a.ts'] }, createGixClient({ base: '/api/gix', fetch: f }), st(false))
    expect(v).toMatchObject({ state: 'unconnected' })
    expect((v as { text: string }).text).toMatch(/^GIX 没接上/)
    expect(calls).toEqual([])
  })
  it('主语不是模块、模块没有文件：各给一句，不发请求', async () => {
    const { f, calls } = fakeFetch(() => ({ status: 200, body: {} }))
    const c = createGixClient({ base: '/api/gix', fetch: f })
    expect((await loadHistory({ archProject: 'p', module: null, files: [], all: [] }, c, st(true))).state).toBe('no-module')
    expect((await loadHistory({ archProject: 'p', module: 'm', files: [], all: [] }, c, st(true))).state).toBe('no-files')
    expect(calls).toEqual([])
  })
  it('接通：模块的文件换成路径、项目按 GIX_PROJECTS 换成 GIX 项目 key 去查；偏离写成一句', async () => {
    const { f, calls } = fakeFetch(() => ({ status: 200, body: { schemaVersion: 1, kind: 'arch.history', tasks: [TASK], truncated: false } }))
    const v = await loadHistory(
      { archProject: 'h5p-arch-desk', module: 'm', files: ['src/a.ts', 'src/b.ts'], all: ['src/a.ts', 'src/b.ts'] },
      createGixClient({ base: '/api/gix', fetch: f }),
      st(true, { 'h5p-arch-desk': 'arch' }),
    )
    expect(calls[0].url).toBe('/api/gix/history?project=arch&paths=src%2Fa.ts%2Csrc%2Fb.ts&limit=50')
    expect(v).toMatchObject({ state: 'ok', project: 'arch', tasks: [TASK], truncated: false })
    expect(deviationText(TASK)).toBe('偏离 2 处（结构 1）')
    expect(deviationText({ deviations: { count: 0, structural: 0 } })).toBe('无偏离')
  })
  it('E-8（59 §4）：created_via 为 post_merge 的任务标「合入后自建」，其余没有标签', () => {
    expect(viaText({ created_via: 'post_merge' })).toBe('合入后自建')
    expect(viaText({ created_via: 'intake' })).toBeNull()
    // 联调 64 收尾复走 G-11：凭描述提交收尾（merged、没有合入请求）写「完成」
    expect(taskStateText({ state: 'merged', mr: null })).toBe('完成')
    expect(taskStateText({ state: 'merged', mr: { iid: 1, url: 'u', head: 'h' } })).toBe('已合入')
    expect(taskStateText({ state: 'open', mr: null })).toBe('进行中')
    expect(viaText({ created_via: null })).toBeNull()
    expect(viaText({})).toBeNull()
  })
  it('GIX 回错：取不到履历与原因', async () => {
    const { f } = fakeFetch(() => ({ status: 500, body: { error: { message: '库连不上' } } }))
    expect(
      await loadHistory({ archProject: 'p', module: 'm', files: ['a.ts'], all: ['a.ts'] }, createGixClient({ base: '/api/gix', fetch: f }), st(true)),
    ).toEqual({
      state: 'error',
      text: '取不到履历：库连不上',
    })
  })
})
