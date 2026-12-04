/**
 * 冷启动（第二十九轮 r29-perf，O17 与 87 §5 第 9 项）：
 * - 项目列表第一段只读描述（不带健康度），第二段（?local=1）带健康度与本地状态，并发的第二段共用一次计算；
 * - 导入摘要与 git 历史的磁盘缓存：重启（新的模块实例）后从磁盘读，结果与现算相同；解析代码的指纹进文件名；
 * - 健康检查端点给出包目录。
 */
import { EventEmitter } from 'node:events'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MP103_MODEL_ROOT, MP103_PROJECT } from '../fixtures/mp103'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'arch-cold-start-'))
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }))

type Mw = (req: EventEmitter & Record<string, unknown>, res: Record<string, unknown>, next: () => void) => void
async function mountPlugin(modelRoot: string) {
  const { archModelPlugin } = await import('../../vite/archModelPlugin')
  const mws: Mw[] = []
  const plugin = archModelPlugin({ modelRoot, root: path.resolve(import.meta.dirname, '../..') })
  ;(plugin.configureServer as (s: unknown) => void)({
    watcher: { add() {}, on() {} },
    ws: { send() {} },
    httpServer: null,
    middlewares: { use: (fn: Mw) => mws.push(fn) },
  })
  return (url: string) =>
    new Promise<{ status: number; body: unknown }>(resolve => {
      let k = 0
      const res = {
        statusCode: 200,
        setHeader() {},
        end(text: string) {
          resolve({ status: res.statusCode, body: JSON.parse(text) })
        },
      }
      const req = Object.assign(new EventEmitter(), { url, method: 'GET', headers: { host: 'localhost' }, destroy() {} })
      const next = () => {
        const mw = mws[k++]
        if (!mw) return resolve({ status: 404, body: {} })
        mw(req as never, res as never, next)
      }
      next()
    })
}

describe('O17：项目列表分两段', () => {
  const modelRoot = path.join(tmp, 'model')
  fs.cpSync(path.join(MP103_MODEL_ROOT, MP103_PROJECT), path.join(modelRoot, MP103_PROJECT), { recursive: true })
  // 源码指到不存在的目录：健康度与本地状态都写「读不到源码」——这里只验两段各带什么，不验代码事实（免得读 6500 个文件）。
  // ARCH_MODEL_ROOT 整根接管（G24）：挡住工作区扫描，不让环境里设了的 ARCH_WORKSPACE_ROOT 把试点项目混进这棵私有的临时模型根
  beforeEach(() => {
    vi.stubEnv('ARCH_MODEL_ROOT', modelRoot)
    vi.stubEnv('ARCH_SOURCE_ROOT_MEDIA_WEB_PLAYER', path.join(tmp, 'no-source'))
  })
  afterEach(() => vi.unstubAllEnvs())

  it('第一段不带健康度（不读代码事实）；第二段带健康度与本地状态；摘要的其余字段两段相同', async () => {
    const call = await mountPlugin(modelRoot)
    const fast = (await call('/projects.json')).body as Record<string, unknown>[]
    const full = (await call('/projects.json?local=1')).body as Record<string, unknown>[]
    expect(fast.map(p => p.id)).toEqual([MP103_PROJECT])
    expect(fast[0].health).toBeUndefined()
    expect(fast[0].local).toBeUndefined()
    expect((full[0].health as { note?: string }).note).toMatch(/不存在/)
    expect((full[0].local as { state: string }).state).toBe('unchecked')
    const strip = (p: Record<string, unknown>) => {
      const { health: _h, local: _l, designs: _d, awaiting: _a, ...rest } = p
      return rest
    }
    expect(strip(full[0])).toEqual(strip(fast[0]))
  })

  it('同时来的两个第二段请求共用一次计算，结果相同', async () => {
    const call = await mountPlugin(modelRoot)
    const [a, b] = await Promise.all([call('/projects.json?local=1'), call('/projects.json?local=1')])
    expect(a.body).toEqual(b.body)
  })

  it('O14：健康检查给出包目录与模型根目录', async () => {
    const call = await mountPlugin(modelRoot)
    const h = (await call('/__arch/health')).body as Record<string, unknown>
    expect(h.ok).toBe(true)
    expect(path.resolve(h.root as string)).toBe(path.resolve(import.meta.dirname, '../..'))
    expect(h.modelRoot).toBe(modelRoot)
  })
})

describe('O17：磁盘缓存', () => {
  const cache = path.join(tmp, 'cache')
  const src = path.join(tmp, 'src')
  beforeEach(() => {
    vi.stubEnv('ARCH_CACHE_DIR', cache)
    vi.resetModules()
  })
  afterEach(() => vi.unstubAllEnvs())

  it('缺省：单测里关闭；ARCH_CACHE_DIR=off 关闭；给了目录就用它', async () => {
    const { cacheDir } = await import('../../vite/diskCache')
    expect(cacheDir({ VITEST: 'true' })).toBeNull()
    expect(cacheDir({ ARCH_CACHE_DIR: 'off' })).toBeNull()
    expect(cacheDir({ ARCH_CACHE_DIR: cache })).toBe(cache)
    expect(cacheDir({})).toMatch(/node_modules[\\/]\.cache[\\/]archdeck$/)
  })

  it('导入摘要：重启后从磁盘读（文件名带解析代码的指纹），结果与现算相同；文件改了按修改时间重新解析', async () => {
    fs.mkdirSync(src, { recursive: true })
    fs.writeFileSync(path.join(src, 'a.ts'), "import { b } from './b'\nexport const a = b()\n")
    fs.writeFileSync(path.join(src, 'b.ts'), 'export const b = () => 1\n')
    const files = ['a.ts', 'b.ts']
    const first = (await import('../../vite/readDeps')).readCodeDeps(src, files, {})
    const written = fs.readdirSync(cache).filter(f => /^parse-[0-9a-f]{16}\.json$/.test(f))
    expect(written).toHaveLength(1)
    // 重启：新的模块实例读到磁盘上的摘要，结果逐项相同
    vi.resetModules()
    const again = (await import('../../vite/readDeps')).readCodeDeps(src, files, {})
    expect(again).toEqual(first)
    // 证明确实读的是磁盘：把磁盘上 a.ts 的摘要改成不导入任何东西，新实例照它给结果
    const file = path.join(cache, written[0])
    const data = JSON.parse(fs.readFileSync(file, 'utf8')) as Record<string, { imports: unknown[] }>
    data[path.join(src, 'a.ts')].imports = []
    fs.writeFileSync(file, JSON.stringify(data))
    vi.resetModules()
    expect((await import('../../vite/readDeps')).readCodeDeps(src, files, {}).deps).toEqual([])
    // a.ts 改了（大小变了）：不用磁盘上的旧摘要
    fs.writeFileSync(path.join(src, 'a.ts'), "import { b } from './b'\nexport const a = b() + 1\n")
    vi.resetModules()
    expect((await import('../../vite/readDeps')).readCodeDeps(src, files, {}).deps.map(d => d.to)).toEqual(['b.ts'])
  })

  it('git 历史：同一 HEAD 重启后从磁盘读，结果与现算相同', async () => {
    const repo = path.join(tmp, 'repo')
    fs.mkdirSync(repo, { recursive: true })
    const git = (...a: string[]) => execFileSync('git', a, { cwd: repo, stdio: ['ignore', 'pipe', 'ignore'] })
    git('init', '-q')
    git('config', 'user.email', 't@example.com')
    git('config', 'user.name', 't')
    fs.writeFileSync(path.join(repo, 'x.ts'), 'export const x = 1\n')
    git('add', '.')
    git('commit', '-qm', 'fix: 第一次')
    const { historyOptions } = await import('../../src/model')
    const opts = historyOptions(undefined)
    const first = (await import('../../vite/readHistory')).readSourceHistory(repo, ['x.ts'], opts)
    expect(first.status).toBe('ok')
    expect(fs.readdirSync(path.join(cache, 'history'))).toHaveLength(1)
    // 磁盘上的标题改掉，新实例照它给：读的是磁盘
    const f = path.join(cache, 'history', fs.readdirSync(path.join(cache, 'history'))[0])
    const data = JSON.parse(fs.readFileSync(f, 'utf8')) as { commits: { subject: string }[] }
    vi.resetModules()
    expect((await import('../../vite/readHistory')).readSourceHistory(repo, ['x.ts'], opts)).toEqual(first)
    data.commits[0].subject = '磁盘上的'
    fs.writeFileSync(f, JSON.stringify(data))
    vi.resetModules()
    const cached = (await import('../../vite/readHistory')).readSourceHistory(repo, ['x.ts'], opts)
    expect(cached.status === 'ok' && cached.commits[0].subject).toBe('磁盘上的')
    // 现算的窗口起点（since）按此刻到秒，和第一次不同；其余逐项相同
    const noSince = (h: typeof first) => ({ ...h, since: undefined })
    // R-23：合法 JSON、结构不对（空对象、commits 不是数组、提交缺字段、HEAD 对不上）都当没有缓存，现算，之后的请求照常
    for (const bad of [{}, { ...data, commits: 'x' }, { ...data, commits: [{ hash: 1 }] }, { ...data, head: 'deadbeef' }, []]) {
      fs.writeFileSync(f, JSON.stringify(bad))
      vi.resetModules()
      const m = await import('../../vite/readHistory')
      expect(noSince(m.readSourceHistory(repo, ['x.ts'], opts))).toEqual(noSince(first))
      expect(noSince(m.readSourceHistory(repo, ['x.ts'], opts))).toEqual(noSince(first))
    }
  })

  it('R-22：git 历史的缓存指纹带上模型层的缺陷判定（history.ts），那份规则改了缓存作废', async () => {
    const seen: string[] = []
    vi.doMock('../../vite/diskCache', async orig => {
      const real = (await orig()) as typeof import('../../vite/diskCache')
      return { ...real, sourceFingerprint: (rel: string) => (seen.push(rel), real.sourceFingerprint(rel)) }
    })
    await import('../../vite/readHistory')
    vi.doUnmock('../../vite/diskCache')
    expect(seen).toEqual(expect.arrayContaining(['vite/readHistory.ts', 'src/model/evolution/history.ts']))
  })

  it('R-23：导入摘要的磁盘条目结构不对就丢掉那一条（那个文件现解析），整份不是对象就整份不用', async () => {
    const dir = path.join(tmp, 'src23')
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, 'a.ts'), "import { b } from './b'\nexport const a = b()\n")
    fs.writeFileSync(path.join(dir, 'b.ts'), 'export const b = () => 1\n')
    const files = ['a.ts', 'b.ts']
    const first = (await import('../../vite/readDeps')).readCodeDeps(dir, files, {})
    const name = fs.readdirSync(cache).find(f => /^parse-/.test(f))!
    const file = path.join(cache, name)
    const data = JSON.parse(fs.readFileSync(file, 'utf8')) as Record<string, unknown>
    for (const bad of [
      { ...data, [path.join(dir, 'a.ts')]: { mtimeMs: 1, size: 1, imports: 'x' } },
      { ...data, [path.join(dir, 'a.ts')]: { ...(data[path.join(dir, 'a.ts')] as object), imports: [{ spec: 1 }] } },
      [],
      'x',
    ]) {
      fs.writeFileSync(file, JSON.stringify(bad))
      vi.resetModules()
      expect((await import('../../vite/readDeps')).readCodeDeps(dir, files, {})).toEqual(first)
    }
    const { isParseEntry } = await import('../../vite/readDeps')
    expect(isParseEntry(data[path.join(dir, 'a.ts')])).toBe(true)
    expect(isParseEntry({ mtimeMs: 1, size: 1, imports: [{ spec: 'x', line: 1, kind: 'value', names: [], types: [], inert: [2] }] })).toBe(false)
  })

  it('R-23 复核：嵌套数组逐个元素验——[null]、缺字段、类型错都整条丢掉、现解析，不抛错；真实解析结果都通过', async () => {
    const dir = path.join(tmp, 'src23b')
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, 'b.ts'), 'export class B {}\nexport const make = () => new B()\n')
    fs.writeFileSync(path.join(dir, 'a.ts'), "import { B, make } from './b'\nexport class A extends B {}\nexport const a = make\n")
    const files = ['a.ts', 'b.ts']
    const first = (await import('../../vite/readDeps')).readCodeDeps(dir, files, {})
    const name = fs.readdirSync(cache).find(f => /^parse-/.test(f))!
    const file = path.join(cache, name)
    const data = JSON.parse(fs.readFileSync(file, 'utf8')) as Record<string, { imports: Record<string, unknown>[] }>
    const a = data[path.join(dir, 'a.ts')]
    const imp = a.imports[0]
    const bads: Record<string, unknown>[] = [
      { ...imp, reads: [null] },
      { ...imp, reads: [{ how: 'bare' }] },
      { ...imp, reads: [{ name: 'B', how: 'x' }] },
      { ...imp, inherits: [null] },
      { ...imp, inherits: [{ name: 'B' }] },
      { ...imp, inherits: [{ name: 'B', clause: 'extends', local: 1 }] },
      { ...imp, forms: [null] },
      { ...imp, forms: [{ name: 'make', forms: 'call' }] },
      { ...imp, forms: [{ name: 'make', forms: ['fly'] }] },
      { ...imp, heritage: [null] },
      { ...imp, inert: [1] },
      { ...imp, kind: 'other' },
      { ...imp, line: '1' },
      { ...imp, reexport: false },
      { ...imp, names: [null] },
    ]
    const { isParseEntry } = await import('../../vite/readDeps')
    for (const bad of bads) {
      expect(isParseEntry({ ...a, imports: [bad] })).toBe(false)
      fs.writeFileSync(file, JSON.stringify({ ...data, [path.join(dir, 'a.ts')]: { ...a, imports: [bad] } }))
      vi.resetModules()
      expect((await import('../../vite/readDeps')).readCodeDeps(dir, files, {})).toEqual(first)
    }
    // 真实解析结果（本包源码，含 Vue、继承、各种用法）全部通过：校验不会把好缓存丢掉
    const self = path.resolve(import.meta.dirname, '../..')
    const real = ['vite/readDeps.ts', 'vite/archModelPlugin.ts', 'src/components/ProjectList.vue', 'src/components/DeskView.vue']
    vi.resetModules()
    ;(await import('../../vite/readDeps')).readCodeDeps(self, real, {})
    const all = JSON.parse(fs.readFileSync(file, 'utf8')) as Record<string, unknown>
    for (const rel of real) expect(isParseEntry(all[path.join(self, rel)])).toBe(true)
  })
})
