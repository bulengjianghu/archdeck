/**
 * 任务视角的源码读取（TV-1、TV-4、TV-9，契约 X5，ADR-0094 I1）：提交上的源码清单（提交版本带事实）、base..head 改到的文件、base 的代码事实、草图文件的范围。
 * 一个临时 git 仓库当被描述系统；只读活仓库（检出缓存在系统临时目录）。
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { CheckoutError, changedFiles, readSketchFile, readSourceTreeAt, readTaskSource } from '../../vite/readTask'
import { readCodeDeps } from '../../vite/readDeps'
import { changedFiles as changedFilesForDiff } from '../../scripts/agent/diff'

let ws: string
let repo: string
let modelRoot: string
const commits: Record<string, string> = {}
const pkg = path.resolve(import.meta.dirname, '../..')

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
const env = () => ({ ...process.env, ARCH_WORKSPACE_ROOT: ws })

beforeAll(() => {
  ws = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'arch-task-')))
  repo = path.join(ws, 'app')
  modelRoot = path.join(ws, 'model')
  write(modelRoot, 'app/system.yaml', 'system: { id: app, name: App, source: { repo: app } }')
  write(
    modelRoot,
    'app/modules.yaml',
    'modules:\n  - { id: ui, name: 界面, responsibility: x, codeRefs: [src/ui/**] }\n  - { id: base, name: 地基, responsibility: x, codeRefs: [src/base/**] }\n',
  )
  fs.mkdirSync(repo, { recursive: true })
  git('init', '-q', '-b', 'main')
  write(repo, 'src/base/c.ts', 'export const c = 1\n')
  write(repo, 'src/base/old.ts', 'export const o = 0\n')
  write(repo, 'src/ui/a.ts', "import { c } from '../base/c'\nexport const a = c\n")
  commit('c0')
  write(repo, 'src/base/c.ts', "import { a } from '../ui/a'\nexport const c = 1\nexport const late = () => a\n")
  fs.rmSync(path.join(repo, 'src/base/old.ts'))
  write(repo, 'src/ui/新页面.ts', 'export const n = 2\n')
  commit('c1')
  // 工作树上还有没提交的改动：提交上的清单不受影响
  write(repo, 'src/ui/dirty.ts', 'export const d = 3\n')
  write(ws, 'plans/sketch.yaml', 'sketch: { id: t, mount: ui }\n')
  write(ws, 'plans/notes.txt', 'x')
})

afterAll(() => fs.rmSync(ws, { recursive: true, force: true }))

describe('TV-1 提交上的源码清单（提交版本带事实）', () => {
  it('读那个提交的检出：清单是当时的文件、附完整提交号，活仓库的工作树不受影响', () => {
    const t = readSourceTreeAt(modelRoot, 'app', pkg, 'main~1', env())!
    expect(t.status).toBe('local')
    if (t.status !== 'local') return
    expect(t.commit).toBe(commits.c0)
    expect(t.files.sort()).toEqual(['src/base/c.ts', 'src/base/old.ts', 'src/ui/a.ts'])
    expect(t.root).not.toBe(repo)
    expect(fs.existsSync(path.join(repo, 'src/ui/dirty.ts'))).toBe(true)
    expect(git('status', '--porcelain')).toBe('?? src/ui/dirty.ts')
  })
  it('解析不到的提交抛 CheckoutError；项目不存在为 null', () => {
    expect(() => readSourceTreeAt(modelRoot, 'app', pkg, 'nope', env())).toThrow(CheckoutError)
    expect(readSourceTreeAt(modelRoot, 'ghost', pkg, 'main', env())).toBeNull()
  })
})

describe('TV-4 base..head 改到的文件与 base 的代码事实', () => {
  it('新增 / 修改 / 删除，中文路径原样；与 arch diff 同一条取法（--numstat --no-renames，D8）', () => {
    const got = changedFiles(repo, commits.c0, commits.c1)
    expect(got.map(c => c.file)).toEqual(['src/base/c.ts', 'src/base/old.ts', 'src/ui/新页面.ts'])
    expect(got.find(c => c.file === 'src/base/old.ts')!.added).toBe(0)
    expect(got).toEqual(changedFilesForDiff(repo, commits.c0, commits.c1))
  })
  it('任务载荷：base 的清单与依赖是 base 那一版的（还没有 base → ui 的反向依赖），head 只给提交号', () => {
    const p = readTaskSource(modelRoot, 'app', pkg, { base: commits.c0.slice(0, 7), head: 'main' }, readCodeDeps, env())!
    expect(p.base.commit).toBe(commits.c0)
    expect(p.head).toEqual({ ref: 'main', commit: commits.c1 })
    expect(p.base.files).toContain('src/base/old.ts')
    expect(p.base.deps.deps.map(d => `${d.from}->${d.to}`)).toEqual(['src/ui/a.ts->src/base/c.ts'])
    expect(p.changed).toHaveLength(3)
  })
  it('X5 没带 base：深链解析成 <head>^，这里解析到 head 的父提交', () => {
    const p = readTaskSource(modelRoot, 'app', pkg, { base: 'main^', head: 'main' }, readCodeDeps, env())!
    expect(p.base.commit).toBe(commits.c0)
    expect(p.head.commit).toBe(commits.c1)
  })
})

describe('TV-9 深链带的草图文件', () => {
  it('工作区根目录下的 .yaml 才读；目录外、别的扩展名、不存在的拒绝', () => {
    expect(readSketchFile(pkg, 'plans/sketch.yaml', env())).toEqual({ path: 'plans/sketch.yaml', yaml: 'sketch: { id: t, mount: ui }\n' })
    expect(() => readSketchFile(pkg, 'plans/notes.txt', env())).toThrow(/只收/)
    expect(() => readSketchFile(pkg, '../outside.yaml', env())).toThrow(CheckoutError)
    expect(() => readSketchFile(pkg, 'plans/none.yaml', env())).toThrow(/不存在/)
  })
})
