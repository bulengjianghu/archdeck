/**
 * R3（第二轮，L-89，契约「第二轮补充」）：约定新建的模块不报偏离——约定草图里写了、描述里还没有，base→head 新加的源码文件落在它的父模块下的，
 * 列进 plannedNewModules，只提示；sketch-check 的 missing-module 降为 info（带 plannedNew），连到它的 missing-relation 按文件依赖降为 info。
 * 不是约定里的、或约定了却没落代码的，照旧报。
 * 一个临时 git 仓库当被描述系统：界面 → 核心（核心本体认 src/core/**，子模块甲只认 x.ts）→ 地基。
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { gateTap, gateText, runGate } from '../../scripts/agent/gate'
import { readExternalSketch, runSketchCheck } from '../../scripts/agent/diff'
import { runTurnCheck } from '../../scripts/agent/turn'
import { buildIndex, load, plannedNewModules } from '../../src/model'
import { parseTap } from './tapParse'

const pkg = path.resolve(import.meta.dirname, '../..')
let ws: string
let repo: string
let modelRoot: string
const commits: Record<string, string> = {}
const now = () => new Date('2026-11-25T00:00:00Z')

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
    codeRefs: [src/core/**]
    children:
      - { id: core.x, name: 甲, responsibility: 甲, codeRefs: [src/core/x.ts] }
  - { id: base, name: 地基, responsibility: 共用, codeRefs: [src/base/**] }
relations:
  - { id: r.ui-core, from: ui, to: core.x, type: commands, description: 界面调甲 }
  - { id: r.x-base, from: core.x, to: base, type: commands, description: 甲调地基 }
`
/** 约定：核心下新建「挡门项」，甲向它查询（同任务 B 的形状：新模块没写文件，挂在父模块上） */
const SKETCH = `sketch:
  id: t-blockers
  mount: core
  modules:
    - { id: core.blockers, name: 挡门项, kind: component, responsibility: 算挡门项 }
  relations:
    - { id: r.x-blockers, from: core.x, to: core.blockers, type: queries, description: 甲按挡门项说 }
`

beforeAll(() => {
  ws = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'arch-plannednew-')))
  repo = path.join(ws, 'app')
  modelRoot = path.join(ws, 'model')
  write(modelRoot, 'app/system.yaml', 'system: { id: app, name: App, source: { repo: app } }')
  write(modelRoot, 'app/modules.yaml', MODULES)
  write(ws, 'sketch.yaml', SKETCH)
  fs.mkdirSync(repo, { recursive: true })
  git('init', '-q', '-b', 'main')
  write(repo, 'src/base/c.ts', 'export function c() { return 1 }\n')
  write(repo, 'src/core/x.ts', "import { c } from '../base/c'\nexport function x() { return c() }\n")
  write(repo, 'src/ui/a.ts', "import { x } from '../core/x'\nexport function a() { return x() }\n")
  commit('c0')
  // c1：按约定新建挡门项（新文件归父模块「核心」），甲调它
  write(repo, 'src/core/blockers.ts', 'export function blockers() { return [] }\n')
  write(repo, 'src/core/x.ts', "import { c } from '../base/c'\nimport { blockers } from './blockers'\nexport function x() { return c() + blockers().length }\n")
  commit('c1')
  // c2（从 c0）：约定了挡门项，新文件却落在地基下（父模块下没有新文件 = 没做）
  git('checkout', '-q', '-b', 'elsewhere', commits.c0)
  write(repo, 'src/base/q.ts', 'export const q = 1\n')
  commit('c2')
  git('checkout', '-q', 'main')
})

afterAll(() => {
  fs.rmSync(ws, { recursive: true, force: true })
  const cache = path.join(fs.realpathSync(os.tmpdir()), 'h5p-arch-desk-checkout')
  for (const c of Object.values(commits)) fs.rmSync(path.join(cache, `app-${c.slice(0, 12)}-git`), { recursive: true, force: true })
})

const env = () => ({ ARCH_MODEL_ROOT: modelRoot, ARCH_SOURCE_ROOT_APP: repo, ARCH_WORKSPACE_ROOT: ws })
const sketchArg = () => {
  const ext = readExternalSketch(path.join(ws, 'sketch.yaml'), 'sketch.yaml')
  return { entity: ext.entities[0], file: ext.file, sha1: ext.sha1 }
}
const EXPECTED = [{ id: 'core.blockers', name: '挡门项', parent: 'core', files: ['src/core/blockers.ts'] }]

describe('R3 约定新建的模块：arch gate --sketch', () => {
  it('约定内新模块：列进 plannedNewModules、计数，不判红；summary、TAP、文本各一句', () => {
    const d = runGate({ root: pkg, env: env(), project: 'app', base: commits.c0, head: commits.c1, sketch: sketchArg(), now })
    expect(d.verdict).toBe('green')
    expect(d.plannedNewModules).toEqual(EXPECTED)
    expect(d.counts).toMatchObject({ violations: 0, undescribed: 0, plannedNewModules: 1 })
    expect(d.summary).toContain('约定新建的模块 1 个，合入后说明书补上')
    const tap = gateTap(d)
    expect(tap).toContain('约定新建的模块 1 个，合入后说明书补上')
    expect(tap).toContain("message: '挡门项（core.blockers）'")
    expect(parseTap(tap).every(c => c.status === 'passed')).toBe(true)
    expect(gateText(d)).toContain('挡门项（core.blockers），在「core」下：src/core/blockers.ts')
  })
  it('约定了、代码没落在父模块下 → 不列；不给草图 → 空数组（同以前）', () => {
    const d = runGate({ root: pkg, env: env(), project: 'app', base: commits.c0, head: commits.c2, sketch: sketchArg(), now })
    expect(d.plannedNewModules).toEqual([])
    expect(d.counts.plannedNewModules).toBe(0)
    const plain = runGate({ root: pkg, env: env(), project: 'app', base: commits.c0, head: commits.c1, now })
    expect(plain.plannedNewModules).toEqual([])
    expect(plain.summary).not.toContain('约定新建')
  })
})

describe('R3 约定新建的模块：sketch-check --sketch --base（L-89 的根）', () => {
  const check = (head: string, base = commits.c0) =>
    runSketchCheck({ root: pkg, env: env(), project: 'app', base, sketch: path.join(ws, 'sketch.yaml'), sketchShown: 'sketch.yaml', against: head, now })
  it('约定内新模块：missing-module 降为 info 带 plannedNew，连到它的 missing-relation 按文件依赖降为 info；不出偏离', () => {
    const r = check(commits.c1)
    const mm = r.deviations.find(d => d.key === 'missing-module:core.blockers')!
    expect(mm).toMatchObject({
      severity: 'info',
      anchor: 'm:core.blockers',
      title: '约定新建的「挡门项」已落在「核心」下，合入后说明书补上',
      plannedNew: { parent: { id: 'core', name: '核心' }, files: ['src/core/blockers.ts'] },
    })
    const rel = r.deviations.find(d => d.key === 'missing-relation:r.x-blockers')!
    expect(rel).toMatchObject({ severity: 'info', satisfiedBy: { code: 1 } })
    expect(rel.title).toContain('代码里已有依赖，描述还没跟上')
    expect(r.deviations.filter(d => d.severity !== 'info')).toEqual([])
    expect(r.counts.error).toBe(0)
    expect(r.consistent).toBe(true)
    expect(r.plannedNewModules).toEqual(EXPECTED)
  })
  it('约定了却没落代码 → 照报 missing-module（error）与 missing-relation（warning）', () => {
    const r = check(commits.c2)
    expect(r.deviations.find(d => d.key === 'missing-module:core.blockers')).toMatchObject({ severity: 'error' })
    expect(r.deviations.find(d => d.key === 'missing-module:core.blockers')!.plannedNew).toBeUndefined()
    expect(r.deviations.find(d => d.key === 'missing-relation:r.x-blockers')).toMatchObject({ severity: 'warning' })
    expect(r.consistent).toBe(false)
    expect(r.plannedNewModules).toEqual([])
  })
  it('没给 --base：算不出新加的文件，同以前照报；plannedNewModules 为空数组', () => {
    const r = runSketchCheck({ root: pkg, env: env(), project: 'app', base: '', sketch: path.join(ws, 'sketch.yaml'), against: commits.c1, now })
    expect(r.deviations.find(d => d.key === 'missing-module:core.blockers')).toMatchObject({ severity: 'error' })
    expect(r.plannedNewModules).toEqual([])
  })
})

describe('R3 约定新建的模块：arch turn-check --sketch', () => {
  it('带着 plannedNewModules 与计数，不加提示行；没给草图为 null', () => {
    git('checkout', '-q', commits.c1)
    try {
      const t = runTurnCheck({ root: pkg, env: env(), project: 'app', base: commits.c0, sketch: path.join(ws, 'sketch.yaml'), sketchShown: 'sketch.yaml', now })
      expect(t.plannedNewModules).toEqual(EXPECTED)
      expect(t.counts.plannedNewModules).toBe(1)
      expect(t.lines.join('\n')).not.toContain('挡门项')
      const plain = runTurnCheck({ root: pkg, env: env(), project: 'app', base: commits.c0, now })
      expect(plain.plannedNewModules).toBeNull()
      expect(plain.counts.plannedNewModules).toBe(0)
    } finally {
      git('checkout', '-q', 'main')
    }
  })
})

describe('R3 plannedNewModules（模型层，纯函数）', () => {
  const index = buildIndex(
    load([
      { path: 'system.yaml', text: 'system: { id: s, name: S }' },
      { path: 'modules.yaml', text: MODULES },
    ]).model,
  )
  const def = (yaml: string) => {
    const ext = readExternalSketch((write(ws, 'pure.yaml', yaml), path.join(ws, 'pure.yaml')))
    return ext.def
  }
  const owners = new Map<string, string[]>([
    ['src/core/blockers.ts', ['core']],
    ['src/core/gate-rules.ts', ['core']],
    ['src/core/util.ts', ['core']],
    ['src/core/x.ts', ['core.x']],
    ['src/base/q.ts', ['base']],
  ])
  it('同一个父模块下新建两个：路径含 ID 最后一段的分给它，分不到的列给两个；已有子模块的新文件、别处的新文件不算', () => {
    const d = def(
      'sketch:\n  id: two\n  mount: core\n  modules:\n    - { id: core.blockers, name: 挡门项, responsibility: 甲 }\n    - { id: core.rules, name: 规则, responsibility: 乙 }\n',
    )
    const out = plannedNewModules(index, d, {
      owners,
      added: ['src/core/blockers.ts', 'src/core/gate-rules.ts', 'src/core/util.ts', 'src/core/x.ts', 'src/base/q.ts'],
    })
    expect(out).toEqual([
      { id: 'core.blockers', name: '挡门项', parent: 'core', files: ['src/core/blockers.ts', 'src/core/util.ts'] },
      { id: 'core.rules', name: '规则', parent: 'core', files: ['src/core/gate-rules.ts', 'src/core/util.ts'] },
    ])
  })
  it('描述里已有的模块、父链接不到描述的不算', () => {
    const d = def('sketch:\n  id: known\n  mount: core\n  modules:\n    - { id: core.x, name: 甲, responsibility: 甲 }\n')
    expect(plannedNewModules(index, d, { owners, added: ['src/core/util.ts'] })).toEqual([])
  })
})
