/**
 * 融合 W4 · C6：合入后过期检查 `arch stale`（MS-1–MS-4，契约 X10）。
 * 一个临时 git 仓库当被描述系统：c0 全部文件；c1 改界面、甲；c2 改地基、乙下面的丁。
 * 图解：系统根、核心、乙记了依据（一致），界面的图解没记依据（EX-7 算已过期）。
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync, spawnSync } from 'node:child_process'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { runStale, staleText } from '../../scripts/agent/stale'
import { GateError } from '../../scripts/agent/gate'
import { CHECKOUT_CACHE_ENV } from '../../scripts/checkout'
import { readProject } from '../../vite/readModelDir'
import { explainerBasis, formatBasis, loadModel, staleModules, writeBasisMeta } from '../../src/model'

const pkg = path.resolve(import.meta.dirname, '../..')
let ws: string
let repo: string
let modelRoot: string
const commits: Record<string, string> = {}

const write = (base: string, rel: string, text: string) => {
  const full = path.join(base, rel)
  fs.mkdirSync(path.dirname(full), { recursive: true })
  fs.writeFileSync(full, text)
}
const git = (...args: string[]) =>
  execFileSync('git', args, { cwd: repo, stdio: ['ignore', 'pipe', 'pipe'] })
    .toString('utf8')
    .trim()
const commit = (name: string) => {
  git('add', '-A')
  git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', name)
  commits[name] = git('rev-parse', 'HEAD')
}

const MODULES = `
modules:
  - { id: ui, name: 界面, responsibility: 页面, codeRefs: [src/ui/**] }
  - id: core
    name: 核心
    responsibility: 业务规则
    children:
      - { id: core.x, name: 甲, responsibility: 甲, codeRefs: [src/core/x.ts] }
      - id: core.y
        name: 乙
        responsibility: 乙
        children:
          - { id: core.y.d, name: 丁, responsibility: 丁, codeRefs: [src/core/y/**] }
  - { id: base, name: 地基, responsibility: 共用, codeRefs: [src/base/**] }
relations:
  - { id: r.ui-core, from: ui, to: core.x, type: commands, description: 界面调甲 }
  - { id: r.x-y, from: core.x, to: core.y.d, type: commands, description: 甲调丁 }
`
const PAGE = '<!doctype html><html><head><title>t</title></head><body><p>图</p></body></html>'

/** 描述的 source.commit 设为 commit（null 为不写）；系统根、核心、乙的图解按现在的描述记依据，界面的不记 */
function describe_(commitOf: string | null) {
  const dir = path.join(modelRoot, 'app')
  fs.rmSync(dir, { recursive: true, force: true })
  write(dir, 'system.yaml', `system: { id: app, name: App, source: { repo: app${commitOf ? `, commit: ${commitOf}` : ''} } }`)
  write(dir, 'modules.yaml', MODULES)
  for (const id of ['app', 'core', 'core.y', 'ui']) write(dir, `explainers/${id}.html`, PAGE)
  const { index } = loadModel(readProject(modelRoot, 'app', pkg)!.files)
  for (const id of ['app', 'core', 'core.y']) write(dir, `explainers/${id}.html`, writeBasisMeta(PAGE, formatBasis(explainerBasis(index, id))))
}

beforeAll(() => {
  ws = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'arch-stale-')))
  repo = path.join(ws, 'app')
  modelRoot = path.join(ws, 'model')
  fs.mkdirSync(repo, { recursive: true })
  git('init', '-q', '-b', 'main')
  write(repo, 'src/base/c.ts', 'export const c = 1\n')
  write(repo, 'src/core/x.ts', 'export const x = 1\n')
  write(repo, 'src/core/y/d.ts', 'export const d = 1\n')
  write(repo, 'src/ui/a.ts', 'export const a = 1\n')
  write(repo, 'README.md', 'app\n')
  commit('c0')
  write(repo, 'src/ui/a.ts', 'export const a = 2\n')
  write(repo, 'src/core/x.ts', 'export const x = 2\n')
  commit('c1')
  write(repo, 'src/base/c.ts', 'export const c = 2\n')
  write(repo, 'src/core/y/d.ts', 'export const d = 2\n')
  write(repo, 'README.md', 'app 2\n')
  commit('c2')
})

afterAll(() => {
  fs.rmSync(ws, { recursive: true, force: true })
})

const env = () => ({ ARCH_MODEL_ROOT: modelRoot, ARCH_SOURCE_ROOT_APP: repo, ARCH_WORKSPACE_ROOT: ws, [CHECKOUT_CACHE_ENV]: path.join(ws, 'checkouts') })
const now = () => new Date('2026-11-24T00:00:00Z')
const stale = (base: string, head: string) => runStale({ root: pkg, env: env(), project: 'app', base, head, schema: 1, now })
const rows = (d: ReturnType<typeof stale>) => d.modules.map(m => [m.id, m.reasons.join('+'), m.paths.length])

describe('MS-1 描述过期：改到的路径在 source.commit 之后也改过', () => {
  it('描述停在 c1、合入 c0..c2：只有 c1 之后改的地基、丁算描述过期；没归属的 README 不报', () => {
    describe_(commits.c1)
    const d = stale(commits.c0, commits.c2)
    expect(d).toMatchObject({
      schemaVersion: 1,
      kind: 'arch.stale',
      project: 'app',
      base: { ref: commits.c0, commit: commits.c0 },
      head: { ref: commits.c2, commit: commits.c2 },
      description: { source: 'arch-desk', sourceCommit: commits.c1, covered: false },
      changed: 5,
    })
    // MS-2：系统根（地基是直接子模块）、乙（丁是直接子模块）图解过期；核心（丁是孙模块）不连带；界面的图解没记依据，改到界面算过期
    expect(rows(d)).toEqual([
      ['app', 'explainer', 4],
      ['ui', 'explainer', 1],
      ['core.y', 'explainer', 1],
      ['core.y.d', 'description', 1],
      ['base', 'description', 1],
    ])
    expect(d.modules.find(m => m.id === 'core.y')).toMatchObject({ name: '乙', explainers: ['explainers/core.y.html'], paths: ['src/core/y/d.ts'] })
    expect(d.modules.find(m => m.id === 'base')!.explainers).toEqual([])
    expect(d.count).toBe(5)
    expect(d.summary).toBe('这次合入让 5 个模块的描述或图解过期：描述 2、图解 3')
  })

  it('MS-3 描述已包含合入后的头：描述一条都不算，只剩本来就过期的图解', () => {
    describe_(commits.c2)
    const d = stale(commits.c0, commits.c2)
    expect(d.description.covered).toBe(true)
    expect(rows(d)).toEqual([['ui', 'explainer', 1]])
    expect(staleText(d)).toContain('已包含合入后的头')
  })

  it('MS-3 描述没写 source.commit：改到的全算；图解按本身或直接子模块连带', () => {
    describe_(null)
    const d = stale(commits.c0, commits.c2)
    expect(d.description).toMatchObject({ sourceCommit: null, covered: false })
    expect(rows(d)).toEqual([
      ['app', 'explainer', 4],
      ['ui', 'description+explainer', 1],
      ['core', 'explainer', 2],
      ['core.x', 'description', 1],
      ['core.y', 'explainer', 1],
      ['core.y.d', 'description', 1],
      ['base', 'description', 1],
    ])
  })

  it('没改到有归属的源码：count 为 0', () => {
    describe_(commits.c0)
    const d = staleModules({
      index: loadModel(readProject(modelRoot, 'app', pkg)!.files).index,
      own: { owners: new Map() },
      changed: ['README.md'],
      describedStale: new Set(['README.md']),
      explainers: new Map(),
    })
    expect(d.modules).toEqual([])
  })
})

describe('MS-4 没判成：退出码 2', () => {
  it('缺 --head 为 usage，head 解析不了为 head，base 解析不了为 base', () => {
    describe_(commits.c1)
    const code = (f: () => unknown) => {
      try {
        f()
      } catch (e) {
        return (e as GateError).code
      }
      return null
    }
    expect(code(() => stale(commits.c0, ''))).toBe('usage')
    expect(code(() => stale(commits.c0, 'nope'))).toBe('head')
    expect(code(() => stale('nope', commits.c2))).toBe('base')
  })

  it('命令行：判完是 0（有过期也是 0），stdout 只有一份 JSON；没判成 2 且 --json 给 error', () => {
    describe_(commits.c1)
    const run = (args: string[]) =>
      spawnSync(path.join(pkg, 'node_modules', '.bin', 'vite-node'), ['scripts/arch.ts', '--', ...args], {
        cwd: pkg,
        env: { ...process.env, ...env() },
        encoding: 'utf8',
      })
    const ok = run(['stale', '--project', 'app', '--base', commits.c0, '--head', commits.c2, '--schema', '1', '--json'])
    expect(ok.status).toBe(0)
    expect(JSON.parse(ok.stdout)).toMatchObject({ kind: 'arch.stale', count: 5 })
    const bad = run(['stale', '--project', 'app', '--base', commits.c0, '--head', 'nope', '--json'])
    expect(bad.status).toBe(2)
    expect(JSON.parse(bad.stdout)).toMatchObject({ kind: 'arch.stale', error: { code: 'head' } })
    const schema = run(['stale', '--project', 'app', '--base', commits.c0, '--head', commits.c2, '--schema', '2', '--json'])
    expect(schema.status).toBe(2)
  })
})

describe('EX-22 arch explainer --origin（A7）', () => {
  it('把来历写进图解的 arch-origin，不碰 arch-basis；没给模块报错', async () => {
    const { createService } = await import('../../scripts/agent/service')
    const { readBasisMeta, readOriginMeta, parseOrigin } = await import('../../src/model')
    describe_(commits.c1)
    const file = path.join(modelRoot, 'app', 'explainers', 'core.html')
    const before = readBasisMeta(fs.readFileSync(file, 'utf8'))
    const svc = createService({ root: pkg, client: 'cli', env: env() })
    const r = svc.explainers('app', 'core', false, { task: 'app#7', at: '2026-11-24' })
    expect(r.explainers[0]).toMatchObject({ module: 'core', origin: { task: 'app#7' }, stale: false, written: false })
    const html = fs.readFileSync(file, 'utf8')
    expect(readBasisMeta(html)).toBe(before)
    expect(parseOrigin(readOriginMeta(html))).toEqual({ task: 'app#7', at: '2026-11-24' })
    expect(svc.explainers('app', 'core').explainers[0].origin).toEqual({ task: 'app#7', at: '2026-11-24' })
    expect(() => svc.explainers('app', undefined, false, { task: 'app#7' })).toThrow(/要给模块/)
  })
})
