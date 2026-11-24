/**
 * 融合 W2 · T2.1：GD-1–GD-5（arch diff，契约 X4 §4.1）、SK-1–SK-4（sketch-check --sketch，§4.2，I5）、SL-1–SL-8（arch slice，X2）、
 * 检出缓存的位置与清理（A-1）、预检打出描述提交（A-2）。
 * 一个临时 git 仓库当被描述系统（同 gate.test.ts 的三层：界面 → 核心 → 地基），检出缓存经 ARCH_CHECKOUT_CACHE 放在临时目录里。
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { GateError, descriptionText, loadOne } from '../../scripts/agent/gate'
import { changedFiles, readExternalSketch, runDiff, runSketchCheck, runSlice } from '../../scripts/agent/diff'
import { CHECKOUT_CACHE_ENV, checkoutCacheDir, pruneCheckouts } from '../../scripts/checkout'
import { assignFiles, diffSides, governanceReport, parseDesignSketches, plannedCover, sliceOfModules, taskOverlay } from '../../src/model'
import { readTaskSource } from '../../vite/readTask'
import { readCodeDeps } from '../../vite/readDeps'
import { DEFAULT_GLOSSARY, lintExplain } from './explainLint'

const pkg = path.resolve(import.meta.dirname, '../..')
let ws: string
let repo: string
let modelRoot: string
let cache: string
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
    abstraction: 核心只放业务规则，子模块之间单向依赖
    children:
      - { id: core.x, name: 甲, responsibility: 甲, entry: src/core/x.ts, codeRefs: [src/core/x.ts] }
      - { id: core.y, name: 乙, responsibility: 乙, codeRefs: [src/core/y.ts] }
      - { id: core.z, name: 丙, responsibility: 丙, codeRefs: [src/core/z/**] }
  - { id: base, name: 地基, responsibility: 共用, abstraction: 地基不认识业务, codeRefs: [src/base/**] }
relations:
  - { id: r.ui-core, from: ui, to: core.x, type: commands, description: 界面调甲 }
  - { id: r.x-base, from: core.x, to: base, type: commands, description: 甲调地基 }
  - { id: r.x-y, from: core.x, to: core.y, type: commands, description: 甲调乙 }
  - { id: r.y-x, from: core.y, to: core.x, type: commands, description: 乙回调甲 }
interfaces:
  - { id: if.x, name: 甲的入口, owner: core.x }
`
const STRATA = `
strata:
  root:
    - { id: ui, name: 界面层, order: 1, asks: 人看到什么？, admits: 它只管呈现吗？, mayDependOn: [core, base], members: [ui] }
    - { id: core, name: 核心层, order: 2, asks: 规则是什么？, admits: 换掉界面仍然成立吗？, mayDependOn: [base], members: [core] }
    - { id: base, name: 地基层, order: 3, asks: 共用什么？, admits: 它不认识任何业务吗？, mayDependOn: [], members: [base] }
`
/** 外部草图：界面直接向地基查询（c0 没有、c2 代码里有）；核心下新加「丙」 */
const SKETCH = `
sketch:
  id: task-demo
  mount: core
  modules:
    - { id: core.x, name: 甲 }
    - { id: core.y, name: 乙 }
    - { id: core.w, name: 丁, responsibility: 新加的 }
  relations:
    - { id: r.ui-base, from: ui, to: base, type: queries }
    - { id: r.x-w, from: core.x, to: core.w, type: commands }
`

beforeAll(() => {
  ws = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'arch-diff-')))
  repo = path.join(ws, 'app')
  modelRoot = path.join(ws, 'model')
  cache = path.join(ws, 'checkouts')
  write(modelRoot, 'app/system.yaml', 'system: { id: app, name: App, source: { repo: app } }')
  write(modelRoot, 'app/modules.yaml', MODULES)
  write(modelRoot, 'app/intent/strata.yaml', STRATA)
  write(ws, 'sketch.yaml', SKETCH)
  write(ws, 'accepted.yaml', '- { deviation: "missing-relation:r.x-w", reason: 丁下一个任务再接 }\n')
  write(ws, 'bad.yaml', 'modules: []\n')
  fs.mkdirSync(repo, { recursive: true })
  git('init', '-q', '-b', 'main')
  // c0：只有描述过的、合规的依赖
  write(repo, 'src/base/c.ts', 'export function c() { return 1 }\n')
  write(repo, 'src/core/y.ts', 'export function y() { return 2 }\n')
  write(repo, 'src/core/x.ts', "import { c } from '../base/c'\nimport { y } from './y'\nexport function x() { return c() + y() }\n")
  write(repo, 'src/ui/a.ts', "import { x } from '../core/x'\nexport function a() { return x() }\n")
  write(repo, 'README.md', '# app\n')
  commit('c0')
  // c1：地基引界面（跨层、成环、没描述、违规）；改了甲的入口；丙头一回有代码；另有一个没归属的文件
  write(repo, 'src/base/c.ts', "import { a } from '../ui/a'\nexport function c() { return 1 }\nexport const late = () => a()\n")
  write(repo, 'src/core/x.ts', "import { c } from '../base/c'\nimport { y } from './y'\nexport function x() { return c() + y() + 1 }\n")
  write(repo, 'src/core/z/z.ts', 'export const z = 3\n')
  write(repo, 'src/misc.ts', 'export const m = 0\n')
  commit('c1')
  // c2（从 c0）：界面直接用地基——层允许、没有关系描述
  git('checkout', '-q', '-b', 'undescribed', commits.c0)
  write(repo, 'src/ui/a.ts', "import { x } from '../core/x'\nimport { c } from '../base/c'\nexport function a() { return x() + c() }\n")
  commit('c2')
  // c3（从 c0）：甲与乙的依赖变方向（甲不再引乙，乙引甲）
  git('checkout', '-q', '-b', 'reverse', commits.c0)
  write(repo, 'src/core/x.ts', "import { c } from '../base/c'\nexport function x() { return c() }\n")
  write(repo, 'src/core/y.ts', "import { x } from './x'\nexport function y() { return 2 }\nexport const back = () => x()\n")
  commit('c3')
  git('checkout', '-q', 'main')
})

afterAll(() => {
  fs.rmSync(ws, { recursive: true, force: true })
})

const env = () => ({ ARCH_MODEL_ROOT: modelRoot, ARCH_SOURCE_ROOT_APP: repo, ARCH_WORKSPACE_ROOT: ws, [CHECKOUT_CACHE_ENV]: cache })
const now = () => new Date('2026-11-24T00:00:00Z')
const diff = (base: string, head?: string) => runDiff({ root: pkg, env: env(), project: 'app', base, head, now })

describe('GD-1 动了哪些模块', () => {
  it('按文件归属给出动到的模块（文件数降序）与增删行数；没归属的文件单列；忽略的、不在源码清单里的不算', () => {
    const d = diff(commits.c0, commits.c1)
    expect(d).toMatchObject({ schemaVersion: 1, kind: 'arch.diff', project: 'app', tool: 'arch 0094/1', sketch: null })
    expect(d.base).toEqual({ ref: commits.c0, commit: commits.c0 })
    expect(d.head).toEqual({ ref: commits.c1, commit: commits.c1 })
    expect(d.modules.touched.map(t => [t.module.id, t.module.name, t.files])).toEqual([
      ['base', '地基', ['src/base/c.ts']],
      ['core.x', '甲', ['src/core/x.ts']],
      ['core.z', '丙', ['src/core/z/z.ts']],
    ])
    expect(d.modules.touched[0]).toMatchObject({ added: 2, removed: 0 })
    expect(d.modules.unowned).toEqual(['src/misc.ts'])
  })

  it('改动清单按源码根相对路径；head 缺省比工作树', () => {
    expect(changedFiles(repo, commits.c0, commits.c2)).toEqual([{ file: 'src/ui/a.ts', added: 2, removed: 1 }])
    const d = diff(commits.c0)
    expect(d.head.ref).toBe('worktree')
    expect(d.head.commit).toBe(commits.c1)
    expect(d.modules.touched.map(t => t.module.id)).toEqual(['base', 'core.x', 'core.z'])
  })
})

describe('GD-2 模块依赖的增减与变方向', () => {
  it('新增依赖标跨层、违规、成环、没描述，锚点 d:<从>-><到>；反过来比就是消失', () => {
    const d = diff(commits.c0, commits.c1)
    expect(d.deps.added).toEqual([
      {
        key: 'base->ui',
        from: { id: 'base', name: '地基' },
        to: { id: 'ui', name: '界面' },
        files: 1,
        crossesLayer: true,
        undescribed: true,
        violation: true,
        cycle: true,
        anchor: 'd:base->ui',
      },
    ])
    expect(d.deps.removed).toEqual([])
    const back = diff(commits.c1, commits.c0)
    expect(back.deps.added).toEqual([])
    expect(back.deps.removed.map(x => [x.key, x.violation, x.cycle])).toEqual([['base->ui', true, false]])
  })

  it('同层允许的新依赖：不跨层、不违规，只是没描述', () => {
    expect(diff(commits.c0, commits.c2).deps.added.map(x => [x.key, x.crossesLayer, x.violation, x.undescribed, x.cycle])).toEqual([
      ['ui->base', true, false, true, false],
    ])
  })

  it('变方向的模块对只列在 reversed，不再算进增减', () => {
    const d = diff(commits.c0, commits.c3)
    expect(d.deps.reversed.map(x => x.key)).toEqual(['core.y->core.x'])
    expect(d.deps.added).toEqual([])
    expect(d.deps.removed).toEqual([])
  })
})

describe('GD-3、GD-4、GD-5 环度、未描述、场景与接口、难撤回', () => {
  it('环度变化与未描述依赖的增减沿用 arch gate 的口径', () => {
    const d = diff(commits.c0, commits.c1)
    expect(d.cycles.grew).toBe(true)
    expect(d.cycles.base.modules).toBe(0)
    expect(d.cycles.head.modules).toBeGreaterThan(0)
    expect(d.undescribed).toEqual({ added: 1, removed: 0 })
    expect(d.violations).toEqual({ added: 1, known: 0, removed: 0 })
    expect(d.summary).toBe('动了 3 个模块；模块依赖新增 1、消失 0；环度上升')
  })

  it('动了入口文件的模块列出它的接口；难撤回：跨层的新依赖、动对外入口、头一回有代码的模块', () => {
    const d = diff(commits.c0, commits.c1)
    expect(d.interfaces).toEqual([{ id: 'if.x', name: '甲的入口', owner: { id: 'core.x', name: '甲' }, change: 'touched' }])
    expect(d.structuralHard).toEqual([
      { kind: 'cross-layer', text: '新增跨层依赖：「地基」→「界面」', anchor: 'd:base->ui' },
      { kind: 'interface', text: '改了「甲」的对外入口', anchor: 'm:core.x' },
      { kind: 'new-module', text: '「丙」头一回有了代码', anchor: 'm:core.z' },
    ])
  })

  it('取不到 base 是没跑成（GateError base）', () => {
    expect(() => diff('nope')).toThrow(GateError)
  })
})

describe('SK-1–SK-4 外部草图核验（I5）', () => {
  const check = (against?: string, accepted?: string) =>
    runSketchCheck({
      root: pkg,
      env: env(),
      project: 'app',
      base: '',
      sketch: path.join(ws, 'sketch.yaml'),
      sketchShown: '.gix/sketch.yaml',
      ...(accepted ? { accepted: path.join(ws, accepted) } : {}),
      ...(against ? { against } : {}),
      now,
    })

  it('偏差带稳定键 <种类>:<实体 ID>、人话标题只用名字、锚点；对 head 的加载结果核，不判红绿', () => {
    const r = check(commits.c0)
    expect(r).toMatchObject({ schemaVersion: 1, kind: 'arch.sketch-check', project: 'app' })
    expect(r.sketch).toMatchObject({ id: 'task-demo', mount: 'core', file: '.gix/sketch.yaml' })
    expect(r.sketch.sha1).toMatch(/^[0-9a-f]{40}$/)
    expect(r.against).toEqual({ ref: commits.c0, commit: commits.c0 })
    expect(r.deviations.map(d => [d.key, d.severity, d.title, d.anchor])).toEqual(
      [
        ['missing-module:core.w', 'error', '约定要有「丁」，现在没有', 'm:core.w'],
        ['extra-child:core.y', expect.any(String), expect.stringContaining('多出了'), 'm:core'],
        ['missing-relation:r.ui-base', 'warning', '约定里有「界面」到「地基」的交互，现在没有', 'r:r.ui-base'],
        ['missing-relation:r.x-w', 'warning', '约定里有「甲」到「丁」的交互，现在没有', 'r:r.x-w'],
      ].filter(x => r.deviations.some(d => d.key === x[0])),
    )
    expect(r.deviations.every(d => !/core\.|r\.ui/.test(d.title))).toBe(true)
    expect(r.consistent).toBe(false)
  })

  it('重新核验键不变；head 的代码里已有依赖、只是描述没跟上的关系降为 info 并附依赖条数（SK-3）', () => {
    const a = check(commits.c0)
    const b = check(commits.c2)
    expect(b.deviations.map(d => d.key)).toEqual(a.deviations.map(d => d.key))
    const rel = b.deviations.find(d => d.key === 'missing-relation:r.ui-base')!
    expect(rel).toMatchObject({ severity: 'info', satisfiedBy: { code: 1 } })
    expect(rel.title).toContain('代码里已有依赖，描述还没跟上')
  })

  it('--accepted 的提醒降为 info 并带理由；缺省核工作树', () => {
    const r = check(undefined, 'accepted.yaml')
    expect(r.against).toEqual({ ref: 'worktree', commit: commits.c1 })
    expect(r.deviations.find(d => d.key === 'missing-relation:r.x-w')).toMatchObject({ severity: 'info', accepted: { reason: '丁下一个任务再接' } })
  })

  it('不是草图（没有顶层 sketch:）、读不到是没核成（GateError sketch）', () => {
    expect(() => readExternalSketch(path.join(ws, 'bad.yaml'))).toThrow(/没有顶层 sketch/)
    expect(() => readExternalSketch(path.join(ws, 'missing.yaml'))).toThrow(GateError)
  })
})

/** 内联进 GIX 图解页（带高度回报脚本）后核对 */
const lint = (svg: string) =>
  lintExplain(
    `<!doctype html><html><head><title>图解</title></head><body><div class="wrap"><p>这次的结构。</p>${svg}</div><script>parent.postMessage({ type: 'gix-height', h: 1 }, '*')</script></body></html>`,
    {
      glossary: DEFAULT_GLOSSARY,
    },
  )

/** X2 §2.2 的硬约束 */
function expectFragment(svg: string) {
  expect(svg.startsWith('<svg ')).toBe(true)
  expect(svg.endsWith('</svg>')).toBe(true)
  expect(svg.match(/<svg[\s>]/g)).toHaveLength(1)
  expect(svg).not.toMatch(/<script|\son\w+=|javascript:|data-ref|@import|url\((?!#)/i)
  expect(svg).toMatch(/class="ax-slice" viewBox="0 0 \d+ \d+" width="100%" style="max-width:\d+px" role="img" aria-label="[^"]+"/)
  // SL-9（联调 48 A-4）：最大宽度 = 自然宽度 × 1.25，结点少时不放大到满宽
  const [, w, mw] = /viewBox="0 0 (\d+) \d+" width="100%" style="max-width:(\d+)px"/.exec(svg)!
  expect(Number(mw)).toBe(Math.ceil(Number(w) * 1.25))
  const r = lint(svg)
  expect(r.problems).toEqual([])
  expect(r.ok).toBe(true)
}

describe('D8 任务视角与 arch diff 同一口径（44 号裁决）', () => {
  /** 按任务视角（desk.task）的取法拼出叠加：base 载荷来自开发服务器的 readTaskSource，head 的事实是 head 检出的加载结果，base 的报告按同一份描述现算 */
  function taskViewOf(base: string, head: string, sketchText?: string, withPlanned = false) {
    const payload = readTaskSource(modelRoot, 'app', pkg, { base, head }, readCodeDeps, env())!
    const h = loadOne({ root: pkg, env: env(), project: 'app', base: '' }, head).side.loaded
    const baseOwn = assignFiles(h.index, payload.base.files, h.index.model.sourceIgnore)
    const baseReport = governanceReport(h.index, baseOwn, payload.base, payload.base.deps, null)
    const branch = diffSides({
      index: h.index,
      base: { report: baseReport, own: baseOwn, files: payload.base.files },
      head: { report: h.report, own: h.own, files: h.files },
      changes: payload.changed,
      entryOf: h.entryOf,
      ...(withPlanned && sketchText
        ? { planned: plannedCover(h.index, parseDesignSketches([{ design: 'task', file: { path: 'designs/task/sketches/t.yaml', text: sketchText } }])[0].def) }
        : {}),
    })
    const sketch = sketchText ? parseDesignSketches([{ design: 'task', file: { path: 'designs/task/sketches/t.yaml', text: sketchText } }])[0] : null
    return taskOverlay({ index: h.index, branch, sketch, headReport: h.report })
  }
  for (const [from, to] of [
    ['c0', 'c1'],
    ['c0', 'c2'],
    ['c0', 'c3'],
  ])
    it(`${from}..${to}：改到的模块（含文件数）、没归属的文件、新增违规 / 未描述 / 新环与 arch diff 一致`, () => {
      const d = diff(commits[from], commits[to])
      const o = taskViewOf(commits[from], commits[to])
      expect(Object.fromEntries([...o.modules].filter(([, m]) => m.files).map(([id, m]) => [id, m.files]))).toEqual(
        Object.fromEntries(d.modules.touched.map(t => [t.module.id, t.files.length])),
      )
      expect(o.unowned).toEqual(d.modules.unowned)
      expect(o.violations.filter(v => v.kind === 'rule')).toHaveLength(d.violations.added)
      expect(o.violations.filter(v => v.kind === 'undescribed')).toHaveLength(d.undescribed.added)
      expect(o.violations.filter(v => v.kind === 'cycle')).toHaveLength(d.cycles.added.length)
    })
  it('偏离与 sketch-check --sketch 同一份：error / warning 的键一致，SK-3 降为 info 的两边都不算偏离', () => {
    const ext = runSketchCheck({ root: pkg, env: env(), project: 'app', base: '', sketch: path.join(ws, 'sketch.yaml'), against: commits.c2, now })
    const o = taskViewOf(commits.c0, commits.c2, SKETCH)
    expect(o.deviations.map(x => x.key).sort()).toEqual(
      ext.deviations
        .filter(x => x.severity !== 'info')
        .map(x => x.key)
        .sort(),
    )
    expect(ext.deviations.find(x => x.key === 'missing-relation:r.ui-base')).toMatchObject({ severity: 'info', satisfiedBy: { code: 1 } })
  })
  it('联调 64 A-1：任务视角带约定：没有「没描述的依赖」违规，架构检查不判红', () => {
    const o = taskViewOf(commits.c0, commits.c2, SKETCH, true)
    expect(o.violations.filter(v => v.kind === 'undescribed')).toEqual([])
    expect(o.verdict).toBe('green')
    expect(taskViewOf(commits.c0, commits.c2, SKETCH).violations.filter(v => v.kind === 'undescribed')).toHaveLength(1)
  })
})

describe('联调 64 A-1：约定内的新连线在差异与任务视角里不算没描述（同 gate --sketch）', () => {
  it('arch diff --sketch：约定覆盖的 ui → base 标 planned、不标 undescribed，未描述增量不计它；不给草图同以前', () => {
    const d = runDiff({ root: pkg, env: env(), project: 'app', base: commits.c0, head: commits.c2, sketch: path.join(ws, 'sketch.yaml'), now })
    expect(d.deps.added.map(x => [x.key, x.undescribed, x.planned])).toEqual([['ui->base', false, true]])
    expect(d.undescribed.added).toBe(0)
    const plain = diff(commits.c0, commits.c2)
    expect(plain.deps.added.map(x => [x.key, x.undescribed, x.planned])).toEqual([['ui->base', true, undefined]])
  })
})

describe('SL-1–SL-8 定位图', () => {
  const slice = (input: Parameters<typeof runSlice>[0]['input'], title?: string) =>
    runSlice({ root: pkg, env: env(), project: 'app', input, ...(title ? { title } : {}), now })

  it('SL-2 模块输入（纯函数）：涉及 + 一跳邻居（按最近公共祖先下的子模块提升）+ 现有关系；邻居之间不画线', () => {
    const { side } = loadOne({ root: pkg, env: env(), project: 'app', base: '' }, commits.c0)
    const spec = sliceOfModules(side.loaded.index, ['core.x'])
    expect(spec.nodes.map(n => [n.id, n.role])).toEqual([
      ['base', 'neighbor'],
      ['core.x', 'touched'],
      ['core.y', 'neighbor'],
      ['ui', 'neighbor'],
    ])
    expect(spec.lines.map(l => [l.anchor, l.from, l.to, l.state])).toEqual([
      ['r:r.ui-core', 'ui', 'core.x', 'existing'],
      ['r:r.x-base', 'core.x', 'base', 'existing'],
      ['r:r.x-y', 'core.x', 'core.y', 'existing'],
      ['r:r.y-x', 'core.y', 'core.x', 'existing'],
    ])
    expect(() => sliceOfModules(side.loaded.index, ['nope'])).toThrow(/模块不存在：nope/)
  })

  it('--modules：快照；锚点列全；过 GIX explain_lint', { timeout: 60_000 }, () => {
    const d = slice({ mode: 'modules', modules: ['core.x'] })
    expect(d).toMatchObject({
      schemaVersion: 1,
      kind: 'arch.slice',
      project: 'app',
      input: { mode: 'modules', modules: ['core.x'] },
      title: '「甲」和相邻的模块',
    })
    expect(d.anchors).toEqual(['m:base', 'm:core.x', 'm:core.y', 'm:ui', 'r:r.ui-core', 'r:r.x-base', 'r:r.x-y', 'r:r.y-x'])
    for (const a of d.anchors) expect(d.svg).toContain(`data-anchor="${a}"`)
    expect(d.legend.map(l => l.class)).toContain('ax-violation')
    expectFragment(d.svg)
    expect(d.svg).toMatchSnapshot()
  })

  it('--sketch（落点图）：新加的模块与关系画目标态（约定角标，不用虚线），偏差标黄；快照；过 explain_lint', { timeout: 60_000 }, () => {
    const d = slice({ mode: 'sketch', sketch: path.join(ws, 'sketch.yaml'), sketchShown: 'sketch.yaml' })
    expect(d.anchors).toEqual(expect.arrayContaining(['m:core.w', 'r:r.x-w', 'r:r.ui-base']))
    expect(d.svg).toMatch(/<g class="ax-node ax-target[^"]*" data-anchor="m:core\.w">/)
    expect(d.svg).toMatch(/<g class="ax-line ax-relation ax-target ax-deviation" data-anchor="r:r\.x-w">/)
    expect(d.svg).toContain('>约定<')
    expect(d.svg).not.toContain('stroke-dasharray')
    expectFragment(d.svg)
    expect(d.svg).toMatchSnapshot()
  })

  it('--diff（差异图）：变化的依赖、违规标红（一条线同时偏离与违规取红）、叠落点；快照；过 explain_lint', { timeout: 60_000 }, () => {
    const d = slice(
      { mode: 'diff', base: commits.c0, head: commits.c1, sketch: path.join(ws, 'sketch.yaml'), sketchShown: 'sketch.yaml' },
      '这次改动在结构上做了什么',
    )
    expect(d.input).toEqual({ mode: 'diff', base: commits.c0, head: commits.c1, sketch: 'sketch.yaml' })
    expect(d.anchors).toEqual(expect.arrayContaining(['m:base', 'm:core.x', 'm:core.z', 'm:ui', 'd:base->ui', 'm:core.w']))
    expect(d.svg).toMatch(/<g class="ax-line ax-dep ax-added ax-violation" data-anchor="d:base-&gt;ui">/)
    expect(d.svg).toContain('>越层<')
    expectFragment(d.svg)
    expect(d.svg).toMatchSnapshot()
  })

  it('没出成：不存在的模块、只支持一跳', () => {
    expect(() => slice({ mode: 'modules', modules: ['nope'] })).toThrow(/模块不存在/)
    expect(() => runSlice({ root: pkg, env: env(), project: 'app', input: { mode: 'modules', modules: ['ui'] }, hops: 2 })).toThrow(/--hops 只支持 1/)
  })
})

describe('A-1 检出缓存的位置与清理；A-2 描述提交', () => {
  it('ARCH_CHECKOUT_CACHE 指定缓存目录；缺省在系统临时目录', () => {
    expect(checkoutCacheDir({ [CHECKOUT_CACHE_ENV]: cache })).toBe(cache)
    expect(checkoutCacheDir({})).toBe(path.join(fs.realpathSync(os.tmpdir()), 'h5p-arch-desk-checkout'))
    // 上面的 diff 已经把检出放进了指定目录
    expect(fs.readdirSync(cache).some(n => n === `app-${commits.c0.slice(0, 12)}-git`)).toBe(true)
  })

  it('超过 7 天没用的删、超过份数删最旧的；1 小时内用过的不删；落盘残留的 .part-* 过时也删', () => {
    const dir = fs.mkdtempSync(path.join(ws, 'prune-'))
    const T = Date.parse('2026-11-24T00:00:00Z')
    const day = 24 * 3600_000
    const make = (name: string, ageMs: number) => {
      fs.mkdirSync(path.join(dir, name))
      const t = new Date(T - ageMs)
      fs.utimesSync(path.join(dir, name), t, t)
    }
    make('p-aaaaaaaaaaaa-git', 8 * day)
    make('p-bbbbbbbbbbbb-git', 3 * day)
    make('p-cccccccccccc-git', 2 * day)
    make('p-dddddddddddd-git', 10 * 60_000)
    make('p-eeeeeeeeeeee-git.part-x1', 2 * 3600_000)
    make('p-ffffffffffff-git.part-x2', 60_000)
    make('other', 30 * day)
    fs.writeFileSync(path.join(dir, 'note.txt'), '')
    expect(pruneCheckouts(dir, { now: T, maxEntries: 2 })).toEqual(['p-aaaaaaaaaaaa-git', 'p-bbbbbbbbbbbb-git', 'p-eeeeeeeeeeee-git.part-x1'])
    expect(fs.readdirSync(dir).sort()).toEqual(['note.txt', 'other', 'p-cccccccccccc-git', 'p-dddddddddddd-git', 'p-ffffffffffff-git.part-x2'])
    expect(pruneCheckouts(path.join(dir, 'missing'))).toEqual([])
  })

  it('描述 arch-desk@<提交>', () => {
    expect(descriptionText(pkg)).toMatch(/^描述 arch-desk@[0-9a-f]{12}$/)
  })
})
