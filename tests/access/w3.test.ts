/**
 * 融合 W3 · T3.2：SK-5（外部草图不套用「待重连」，联调 48 A-1）、SK-6（约定外，C-3）、TC-1–TC-4（arch turn-check，契约 X8）、
 * LB-1–LB-5（批量定位，X9 §9.1）、SV-1–SV-4（草图校验，X9 §9.2）、LG-1（写前判定的 ledger 位置）、TV-12（深链 sel 认草图实体，C-2）。
 * 一个临时 git 仓库当被描述系统（同 diff.test.ts：界面 → 核心 → 地基三层），检出缓存放在临时目录里。
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync, spawnSync } from 'node:child_process'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { computeDiff, readExternalSketch, runDiff, runSketchCheck, runSlice, toDeviations } from '../../scripts/agent/diff'
import { runTurnCheck } from '../../scripts/agent/turn'
import { runSketchValidate } from '../../scripts/agent/sketchValidate'
import { createService } from '../../scripts/agent/service'
import { CHECKOUT_CACHE_ENV } from '../../scripts/checkout'
import { readLedger } from '../../vite/governanceStore'
import { coarserRelation, loadModel, outOfScopeDeps, parseDesignSketches, sketchAnchorTarget, sliceOfDiff, unplannedDeviations } from '../../src/model'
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
/**
 * 约定草图挂在核心上：只写甲（乙、丙没写）。甲 → 地基（描述里有）、甲 → 乙（两端在本层、乙没写——旧口径算「待重连」静默跳过）、
 * 甲 → 丙（描述里没有）、甲 → 不存在的模块（没法核）
 */
const SKETCH = `
sketch:
  id: task-w3
  mount: core
  modules:
    - { id: core.x, name: 甲 }
  relations:
    - { id: r.s-base, from: core.x, to: base, type: commands }
    - { id: r.s-y, from: core.x, to: core.y, type: commands }
    - { id: r.s-z, from: core.x, to: core.z, type: queries }
    - { id: r.s-q, from: core.x, to: core.q, type: queries }
`

beforeAll(() => {
  ws = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'arch-w3-')))
  repo = path.join(ws, 'app')
  modelRoot = path.join(ws, 'model')
  cache = path.join(ws, 'checkouts')
  write(modelRoot, 'app/system.yaml', 'system: { id: app, name: App, source: { repo: app } }')
  write(modelRoot, 'app/modules.yaml', MODULES)
  write(modelRoot, 'app/intent/strata.yaml', STRATA)
  write(ws, 'sketch.yaml', SKETCH)
  fs.mkdirSync(repo, { recursive: true })
  git('init', '-q', '-b', 'main')
  // c0：甲引地基、乙
  write(repo, 'src/base/c.ts', 'export function c() { return 1 }\n')
  write(repo, 'src/core/y.ts', 'export function y() { return 2 }\n')
  write(repo, 'src/core/x.ts', "import { c } from '../base/c'\nimport { y } from './y'\nexport function x() { return c() + y() }\n")
  write(repo, 'src/ui/a.ts', "import { x } from '../core/x'\nexport function a() { return x() }\n")
  commit('c0')
  // c1：乙引地基（核心里、约定没写、也没描述）；地基引界面（越层、违规、成环）
  write(repo, 'src/core/y.ts', "import { c } from '../base/c'\nexport function y() { return c() }\n")
  write(repo, 'src/base/c.ts', "import { a } from '../ui/a'\nexport function c() { return 1 }\nexport const late = () => a()\n")
  commit('c1')
  git('checkout', '-q', commits.c0)
  git('checkout', '-q', '-b', 'work')
})

afterAll(() => {
  fs.rmSync(ws, { recursive: true, force: true })
})

const env = (extra: Record<string, string> = {}) => ({
  ARCH_MODEL_ROOT: modelRoot,
  ARCH_SOURCE_ROOT_APP: repo,
  ARCH_WORKSPACE_ROOT: ws,
  [CHECKOUT_CACHE_ENV]: cache,
  ...extra,
})
const now = () => new Date('2026-11-24T00:00:00Z')
const sketchFile = () => path.join(ws, 'sketch.yaml')

describe('SK-5 外部草图不套用「待重连」（联调 48 A-1）', () => {
  it('没写进草图、但在描述里的本层端点照常核；两边都没有的端点没法核，列进 parseIssues', () => {
    const r = runSketchCheck({ root: pkg, env: env(), project: 'app', base: '', sketch: sketchFile(), sketchShown: 'sketch.yaml', now })
    // 甲 → 乙在描述里有：一致；甲 → 丙描述里没有：缺关系（旧口径两条都静默跳过）
    expect(r.deviations.map(d => [d.key, d.severity])).toEqual([['missing-relation:r.s-z', 'warning']])
    expect(r.parseIssues).toEqual([
      { message: '关系「r.s-q」没核：端点 core.q 在描述和草图里都没有（检查挂载点与模块 ID，04 §3.10）', at: 'sketch.yaml#sketch.relations.3' },
    ])
    expect(r.consistent).toBe(false)
  })
})

describe('SK-6 约定外（联调 48 C-3）', () => {
  it('给了 --base：base→head 新增、在草图范围里、草图没覆盖的模块依赖列为 warning，键 unplanned:<从>><到>、锚点 d:<从>-><到>、目标两端', () => {
    const r = runSketchCheck({
      root: pkg,
      env: env(),
      project: 'app',
      base: commits.c0,
      against: commits.c1,
      sketch: sketchFile(),
      sketchShown: 'sketch.yaml',
      now,
    })
    expect(r).toMatchObject({ kind: 'arch.sketch-check', base: { ref: commits.c0, commit: commits.c0 } })
    const u = r.deviations.filter(d => d.code === 'sketch.unplanned')
    // 地基 → 界面两端都不在核心里：不算；乙 → 地基在核心里、草图没有：算
    expect(u).toEqual([
      {
        key: 'unplanned:core.y>base',
        code: 'sketch.unplanned',
        severity: 'warning',
        title: '约定外的新连线：「乙」→「地基」，约定里没有',
        message: '代码里新增了「乙」（core.y）→「地基」（base）的依赖（1 处），约定草图里没有对应的关系',
        target: {
          modules: [
            { id: 'core.y', name: '乙' },
            { id: 'base', name: '地基' },
          ],
        },
        anchor: 'd:core.y->base',
        rules: ['X4'],
      },
    ])
    expect(r.counts.warning).toBe(2)
  })

  it('没有 base 不出这一类；--accepted 降为 info；arch diff --sketch 同一份', () => {
    const none = runSketchCheck({ root: pkg, env: env(), project: 'app', base: '', against: commits.c1, sketch: sketchFile(), now })
    expect(none.deviations.some(d => d.code === 'sketch.unplanned')).toBe(false)
    write(ws, 'acc.yaml', '- { deviation: "unplanned:core.y>base", reason: 乙下个任务再拆 }\n')
    const ok = runSketchCheck({
      root: pkg,
      env: env(),
      project: 'app',
      base: commits.c0,
      against: commits.c1,
      sketch: sketchFile(),
      accepted: path.join(ws, 'acc.yaml'),
      now,
    })
    expect(ok.deviations.find(d => d.key === 'unplanned:core.y>base')).toMatchObject({ severity: 'info', accepted: { reason: '乙下个任务再拆' } })
    const d = runDiff({ root: pkg, env: env(), project: 'app', base: commits.c0, head: commits.c1, sketch: sketchFile(), now })
    expect(d.sketch!.deviations.filter(x => x.code === 'sketch.unplanned').map(x => x.key)).toEqual(['unplanned:core.y>base'])
  })

  it('纯函数：草图关系覆盖的（两端各落在关系两端的子树里）、提升到草图那一层后同一个的、两端都在范围外的都不算', () => {
    const index = loadModel([
      { path: 'system.yaml', text: 'system: { id: app, name: App }' },
      { path: 'modules.yaml', text: MODULES },
      {
        path: 'more.yaml',
        text: 'modules:\n  - { id: core.z.p, name: 丙一, parent: core.z, responsibility: x }\n  - { id: core.z.q, name: 丙二, parent: core.z, responsibility: x }\n',
      },
    ]).index
    const sketch = parseDesignSketches([{ design: 't', file: { path: 'designs/t/sketches/core.yaml', text: SKETCH } }])[0]
    const added = [
      { key: 'core.x->base', from: 'core.x', to: 'base' },
      { key: 'core.z.p->core.z.q', from: 'core.z.p', to: 'core.z.q' },
      { key: 'ui->base', from: 'ui', to: 'base' },
      { key: 'core.z.p->core.y', from: 'core.z.p', to: 'core.y' },
    ]
    expect(unplannedDeviations(index, sketch, added).map(d => d.key)).toEqual(['unplanned:core.z.p>core.y'])
    // TC-6（联调 64 C-2）：两端都在挂载点外的才是「不在约定范围」；一端在范围里的归约定外那一类；根挂载没有「之外」
    expect(outOfScopeDeps(index, sketch, [...added, { key: 'ui->base', from: 'ui', to: 'base' }]).map(d => d.key)).toEqual(['ui->base'])
    const rootSketch = parseDesignSketches([{ design: 't', file: { path: 'designs/t/sketches/root.yaml', text: 'sketch:\n  id: r\n  mount: root\n' } }])[0]
    expect(outOfScopeDeps(index, rootSketch, added)).toEqual([])
  })
})

describe('A-2（联调 54）差异图里约定外的新增依赖本身标偏离', () => {
  it('d:<从>-><到> 那条线带 deviation（契约 X4 §4.2）；同一条线也违规时取红（SL-5），约定内的不带', () => {
    const { doc, index, ext } = computeDiff({
      root: pkg,
      env: env(),
      project: 'app',
      base: commits.c0,
      head: commits.c1,
      sketch: sketchFile(),
      sketchShown: 'sketch.yaml',
      now,
    })
    const devs = toDeviations(doc.sketch!)
    // 实际仓库里乙 → 地基也没描述（红）；去掉红标，看偏离本身
    const plain = { ...doc, deps: { ...doc.deps, added: doc.deps.added.map(d => ({ ...d, violation: false, cycle: false, undescribed: false })) } }
    const spec = sliceOfDiff(index, plain, { def: ext!.def, deviations: devs })
    const line = (a: string) => spec.lines.find(l => l.anchor === a)
    expect(line('d:core.y->base')).toMatchObject({ kind: 'dep', deviation: true })
    expect(line('d:base->ui')?.deviation).toBeUndefined()
    const svg = runSlice({
      root: pkg,
      env: env(),
      project: 'app',
      input: { mode: 'diff', base: commits.c0, head: commits.c1, sketch: sketchFile(), sketchShown: 'sketch.yaml' },
      now,
    }).svg
    expect(svg).toMatch(/<g class="ax-line ax-dep ax-added ax-violation" data-anchor="d:core\.y-&gt;base">/)
  }, 30_000)
})

describe('TC-1–TC-4 回合后判定 arch turn-check（契约 X8）', () => {
  it('缺省 base = HEAD：工作树里还没提交的改动——新增违规、环度上升、没描述的依赖、约定外的连线各一行；只读', () => {
    write(repo, 'src/core/y.ts', "import { c } from '../base/c'\nexport function y() { return c() }\n")
    write(repo, 'src/base/c.ts', "import { a } from '../ui/a'\nexport function c() { return 1 }\nexport const late = () => a()\n")
    const before = git('status', '--porcelain')
    try {
      const t = runTurnCheck({ root: pkg, env: env(), project: 'app', sketch: sketchFile(), sketchShown: 'sketch.yaml', now })
      expect(t).toMatchObject({ kind: 'arch.turn-check', base: { ref: 'HEAD', commit: commits.c0 }, head: { ref: 'worktree' } })
      expect(t.counts).toEqual({ violations: 1, undescribed: 2, cyclesAdded: 1, unplanned: 1, outOfScope: 1, plannedNewModules: 0 })
      expect(t.clean).toBe(false)
      expect(t.lines[0]).toBe(
        '架构台回合检查（app，本回合还没提交的改动）：新增了 1 处违反架构规矩、环度上升、2 条没描述的依赖、1 条约定外的连线。只是提示、不拦；合入前的架构检查（gate）会相对目标分支再判一次。',
      )
      expect(t.lines).toContain('- 约定外的连线：「乙」→「地基」，设计的草图里没有。要么撤掉，要么请人说一句、回到起草（design withdraw）改草图')
      expect(t.lines.find(l => l.startsWith('- 违反架构规矩'))).toBe(
        '- 违反架构规矩：「地基」→「界面」——「地基层」不可依赖「界面层」（可依赖：无）。原则：它不认识任何业务吗？（例：src/base/c.ts:1）。请撤掉这条依赖或改走允许的方向',
      )
      expect(t.lines.filter(l => l.startsWith('- 没描述的依赖'))).toHaveLength(2)
      // TC-6（联调 64 C-2）：地基 → 界面两端都在挂载点（核心）之外——不算约定外，只补最后一句；它违规的那一行照常
      expect(t.outOfScope).toEqual([{ key: 'base->ui', from: { id: 'base', name: '地基' }, to: { id: 'ui', name: '界面' }, anchor: 'd:base->ui' }])
      expect(t.lines.at(-1)).toBe(
        '- 不在约定范围：1 条（「地基」→「界面」）。约定草图挂在「核心」，挂载点之外的新连线不判约定外；如果是这次任务要做的，请人说一句、回到起草，把草图挂到它们的公共父模块上',
      )
      expect(git('status', '--porcelain')).toBe(before)
    } finally {
      git('checkout', '--', '.')
    }
  })

  it('没有改动：一行结论；没给草图时不提约定外', () => {
    const t = runTurnCheck({ root: pkg, env: env(), project: 'app', now })
    expect(t.lines).toEqual(['架构台回合检查（app，本回合还没提交的改动）：没有新增违反架构规矩、没描述的依赖。'])
    expect(t.unplanned).toBeNull()
    expect(t.outOfScope).toBeNull()
    expect(t.clean).toBe(true)
  })

  it('TC-6：只有挂载点之外的新依赖时——结论照常是「没有新增」，另补一句「不在约定范围」；不干净（--text 有输出），约定外仍为 0', () => {
    // 界面 → 地基：两端都在核心之外，描述里也没有这条交互（没描述的依赖另有一行）；换成描述里有的依赖时只剩这一句
    write(repo, 'src/ui/a.ts', "import { x } from '../core/x'\nimport { c } from '../base/c'\nexport function a() { return x() + c() }\n")
    try {
      const t = runTurnCheck({ root: pkg, env: env(), project: 'app', sketch: sketchFile(), sketchShown: 'sketch.yaml', now })
      expect(t.counts).toMatchObject({ unplanned: 0, outOfScope: 1 })
      expect(t.unplanned).toEqual([])
      expect(t.clean).toBe(false)
      expect(t.lines.at(-1)).toMatch(/^- 不在约定范围：1 条（「界面」→「地基」）。/)
      expect(t.lines.some(l => l.startsWith('- 约定外的连线'))).toBe(false)
      const bare = runTurnCheck({ root: pkg, env: env(), project: 'app', now })
      expect(bare.outOfScope).toBeNull()
      expect(bare.lines.some(l => l.includes('不在约定范围'))).toBe(false)
    } finally {
      git('checkout', '--', '.')
    }
  })

  it('命令行：任何时候都不拦——有提示也是 0；环境问题 2（钩子忽略）；--text 是缺省', () => {
    const run = (args: string[], e: Record<string, string>) =>
      spawnSync(path.join(pkg, 'node_modules', '.bin', 'vite-node'), ['scripts/arch.ts', '--', ...args], {
        cwd: pkg,
        env: { ...process.env, ...e },
        encoding: 'utf8',
      })
    const ok = run(['turn-check', '--project', 'app', '--base', commits.c0, '--text'], { ...env(), ARCH_SOURCE_ROOT_APP: repo })
    expect(ok.status).toBe(0)
    // TC-5（联调 54 G-2）：干净时 --text 的 stdout 为空，钩子不说话；--json 照旧给文档
    expect(ok.stdout).toBe('')
    const okJson = run(['turn-check', '--project', 'app', '--base', commits.c0, '--json'], { ...env(), ARCH_SOURCE_ROOT_APP: repo })
    expect(JSON.parse(okJson.stdout)).toMatchObject({ kind: 'arch.turn-check', clean: true })
    git('checkout', '-q', commits.c1)
    try {
      const red = run(['turn-check', '--project', 'app', '--base', commits.c0], env())
      expect(red.status).toBe(0)
      expect(red.stdout).toMatch(/^架构台回合检查（app，相对 [0-9a-f]+ 的改动）：新增了 1 处违反架构规矩/)
    } finally {
      git('checkout', '-q', 'work')
    }
    const bad = run(['turn-check', '--project', 'app'], { ...env(), ARCH_SOURCE_ROOT_APP: path.join(ws, 'nope') })
    expect(bad.status).toBe(2)
    expect(bad.stdout).toBe('')
  }, 60_000)
})

describe('LB-1–LB-5 批量定位（契约 X9 §9.1）', () => {
  const svc = () => createService({ root: pkg, client: 'cli', env: env() })
  it('路径落到模块（还不存在的按归属规则预测）、跨层、动入口、头一回有代码、没有归属；每个模块附影响面', () => {
    const r = svc().locateBatch(['src/core/x.ts', './src/base/c.ts', path.join(repo, 'src/core/z/new.ts'), 'README.md'], 'app')
    expect(r.paths).toEqual([
      { path: 'src/core/x.ts', status: 'owned', owners: [{ id: 'core.x', name: '甲' }] },
      { path: 'src/base/c.ts', status: 'owned', owners: [{ id: 'base', name: '地基' }] },
      { path: 'src/core/z/new.ts', status: 'new', owners: [{ id: 'core.z', name: '丙' }] },
      { path: 'README.md', status: 'new', owners: [] },
    ])
    expect(r.unowned).toEqual(['README.md'])
    expect(r.modules.map(m => [m.module.id, m.entry, m.empty, m.layers.map(l => l.layer.id)])).toEqual([
      ['base', false, false, ['base']],
      ['core.x', true, false, ['core']],
      ['core.z', false, true, ['core']],
    ])
    expect(r.modules.find(m => m.module.id === 'core.x')!.impact.dependents).toBeGreaterThan(0)
    expect(r.crossesLayer).toBe(true)
    expect(r.layers).toEqual([
      {
        parent: { id: 'app', name: 'App' },
        layers: [
          { id: 'base', name: '地基层', modules: [{ id: 'base', name: '地基' }] },
          {
            id: 'core',
            name: '核心层',
            modules: [
              { id: 'core.x', name: '甲' },
              { id: 'core.z', name: '丙' },
            ],
          },
        ],
      },
    ])
    expect(r.touchesInterface).toBe(true)
    expect(r.interfaces).toEqual([{ id: 'if.x', name: '甲的入口', owner: { id: 'core.x', name: '甲' } }])
    expect(r.restratify).toBe(false)
    expect(r.structuralHard.map(h => h.kind)).toEqual(['cross-layer', 'interface', 'new-module'])
    expect(r.summary).toBe('涉及 3 个模块；跨层（地基层 / 核心层）；动了对外入口；1 条路径没有归属')
  })

  it('同一层里的不算跨层；源码根外的绝对路径报错', () => {
    const r = svc().locateBatch(['src/core/y.ts', 'src/core/z/z.ts'], 'app')
    expect(r.crossesLayer).toBe(false)
    expect(r.structuralHard.map(h => h.kind)).toEqual(['new-module'])
    expect(() => svc().locateBatch(['/etc/passwd'], 'app')).toThrow(/不在源码根/)
  })
})

describe('SV-1–SV-4 草图校验 arch sketch validate（契约 X9 §9.2）', () => {
  it('草图本身（不报待重连）、约定要改什么、难撤回；可附落点图（过 GIX explain_lint，带最大宽度）', () => {
    write(
      ws,
      'sk-ok.yaml',
      `
sketch:
  id: task-ok
  mount: core
  modules:
    - { id: core.w, name: 丁, responsibility: 新加的 }
  relations:
    - { id: r.y-w, from: core.y, to: core.w, type: commands }
    - { id: r.z-ui, from: core.z, to: ui, type: queries }
`,
    )
    const v = runSketchValidate({ root: pkg, env: env(), project: 'app', sketch: path.join(ws, 'sk-ok.yaml'), sketchShown: 'sk-ok.yaml', svg: true, now })
    expect(v.issues).toEqual([])
    expect(v).toMatchObject({ kind: 'arch.sketch-validate', ok: true, sketch: { id: 'task-ok', mount: 'core', file: 'sk-ok.yaml' } })
    expect(v.issues.filter(i => i.severity !== 'hint')).toEqual([])
    expect(v.changes.map(c => [c.kind, c.entity, c.id])).toEqual([
      ['added', 'module', 'core.w'],
      ['added', 'relation', 'r.y-w'],
      ['added', 'relation', 'r.z-ui'],
    ])
    expect(v.structuralHard).toEqual([
      { kind: 'cross-layer', text: '约定的交互「丙」→「界面」跨层（核心层 → 界面层，分层不允许）', anchor: 'r:r.z-ui', allowed: false },
      { kind: 'new-module', text: '约定新建模块「丁」', anchor: 'm:core.w' },
    ])
    expect(v.slice!.svg).toMatch(/style="max-width:\d+px"/)
    expect(v.slice!.anchors).toContain('m:core.w')
    const lint = lintExplain(
      `<!doctype html><html><head><title>图解</title></head><body><p>落点。</p>${v.slice!.svg}<script>parent.postMessage({ type: 'gix-height', h: 1 }, '*')</script></body></html>`,
      {
        glossary: DEFAULT_GLOSSARY,
      },
    )
    expect(lint.problems).toEqual([])
  }, 30_000)

  it('A-1（联调 54）：落点图只画约定的目标态，代码里还没有的约定关系不标「和约定对不上」', () => {
    // 草图里甲 → 丙在代码里没有：按代码核验是 missing-relation（SK-5），但落点图不拿它标黄
    const v = runSketchValidate({ root: pkg, env: env(), project: 'app', sketch: sketchFile(), sketchShown: 'sketch.yaml', svg: true, now })
    expect(v.slice!.svg).toContain('data-anchor="r:r.s-z"')
    expect(v.slice!.svg.match(/<g class="[^"]*" data-anchor=/g)!.join(' ')).not.toContain('ax-deviation')
  }, 30_000)

  it('A-4（联调 54）：约定要加 / 改的关系，from 端画「涉及」，to 端没写进草图的仍是相邻', () => {
    const v = runSketchValidate({ root: pkg, env: env(), project: 'app', sketch: path.join(ws, 'sk-ok.yaml'), sketchShown: 'sk-ok.yaml', svg: true, now })
    expect(v.slice!.svg).toMatch(/<g class="ax-node ax-touched" data-anchor="m:core\.y">/)
    expect(v.slice!.svg).toMatch(/<g class="ax-node ax-touched" data-anchor="m:core\.z">/)
    expect(v.slice!.svg).toMatch(/<g class="ax-node ax-neighbor" data-anchor="m:ui">/)
  }, 30_000)

  it('A-5（联调 54）：新增的关系被描述里更粗的关系覆盖时，「新增关系」注明是哪条；纯函数取最细的那条', () => {
    write(
      ws,
      'sk-fine.yaml',
      `
sketch:
  id: task-fine
  mount: core.x
  modules:
    - { id: core.x.k, name: 甲一, responsibility: 细分 }
  relations:
    - { id: r.k-base, from: core.x.k, to: base, type: commands }
`,
    )
    const v = runSketchValidate({ root: pkg, env: env(), project: 'app', sketch: path.join(ws, 'sk-fine.yaml'), sketchShown: 'sk-fine.yaml', now })
    const c = v.changes.find(x => x.id === 'r.k-base')!
    expect(c).toMatchObject({ kind: 'added', entity: 'relation', coveredBy: 'r.x-base' })
    expect(c.message).toContain('描述里已有更粗的「甲 → 地基」（r.x-base）覆盖')
    const { index } = loadModel([
      { path: 'system.yaml', text: 'system: { id: app, name: App }' },
      { path: 'modules.yaml', text: MODULES },
      { path: 'more.yaml', text: 'modules:\n  - { id: core.x.k, name: 甲一, parent: core.x, responsibility: x }\n' },
    ])
    expect(coarserRelation(index, { id: 's', from: 'core.x.k', to: 'base' })).toEqual({ relation: 'r.x-base', from: 'core.x', to: 'base' })
    expect(coarserRelation(index, { id: 's', from: 'core.x', to: 'base' })).toBeNull()
    expect(coarserRelation(index, { id: 's', from: 'core.y', to: 'base' })).toBeNull()
  }, 30_000)

  it('有格式错误 → ok 为 false（命令行退出码 1）；读不到草图是没跑成', () => {
    write(ws, 'sk-bad.yaml', 'sketch:\n  id: task-bad\n  mount: core\n  relations:\n    - { id: r.bad, from: ui, to: base, type: queries }\n')
    const v = runSketchValidate({ root: pkg, env: env(), project: 'app', sketch: path.join(ws, 'sk-bad.yaml'), now })
    expect(v.ok).toBe(false)
    expect(v.issues[0]).toMatchObject({ severity: 'error' })
    expect(() => runSketchValidate({ root: pkg, env: env(), project: 'app', sketch: path.join(ws, 'none.yaml') })).toThrow(/读不到草图文件/)
  })
})

describe('LG-1 写前判定的 ledger 位置（ADR-0094）', () => {
  it('本机写 git 不跟踪的 ledger.local.jsonl；ARCH_LEDGER=tracked 写入库的 ledger.jsonl；读的时候两份按时间合起来', () => {
    const gov = path.join(modelRoot, 'app', 'governance')
    createService({ root: pkg, client: 'cli', env: env() }).check('src/ui/a.ts', 'base', 'app')
    expect(fs.existsSync(path.join(gov, 'ledger.local.jsonl'))).toBe(true)
    expect(fs.existsSync(path.join(gov, 'ledger.jsonl'))).toBe(false)
    createService({ root: pkg, client: 'mcp', env: env({ ARCH_LEDGER: 'tracked' }) }).check('src/ui/a.ts', 'core.x', 'app')
    expect(fs.readFileSync(path.join(gov, 'ledger.jsonl'), 'utf8').trim().split('\n')).toHaveLength(1)
    const all = readLedger(gov)
    expect(all.map(e => (e.tool === 'check_dependency' ? e.to : ''))).toEqual(['base', 'core.x'])
    // 包的 .gitignore 忽略本机这份
    const ignored = spawnSync('git', ['check-ignore', '-q', 'model/x/governance/ledger.local.jsonl'], { cwd: pkg })
    expect(ignored.status).toBe(0)
  })
})

describe('TV-12 深链 sel 认约定草图里的实体（联调 48 C-2）', () => {
  it('草图关系 → 两端之间的依赖或在的那一端；草图模块 → 最近的在描述里的祖先；描述里本来有的给 null', () => {
    const { index } = loadModel([
      { path: 'system.yaml', text: 'system: { id: app, name: App }' },
      { path: 'modules.yaml', text: MODULES },
    ])
    const s = readExternalSketch(path.join(ws, 'sk-ok.yaml')).entities[0]
    expect(sketchAnchorTarget(index, s, 'r:r.z-ui')).toEqual({ kind: 'dep', id: 'core.z->ui' })
    expect(sketchAnchorTarget(index, s, 'r:r.y-w')).toEqual({ kind: 'module', id: 'core.y' })
    expect(sketchAnchorTarget(index, s, 'm:core.w')).toEqual({ kind: 'module', id: 'core' })
    expect(sketchAnchorTarget(index, s, 'm:core.x')).toBeNull()
    expect(sketchAnchorTarget(index, s, 'r:r.x-y')).toBeNull()
    expect(sketchAnchorTarget(index, s, 'r:nope')).toBeNull()
  })
})

describe('A-6（联调 64）sketch archive 的设计也认 --design（契约 X10 §10.5）', () => {
  it('--design <ID> 与位置参数同一条路；两样都没给是用法错误；都不写', () => {
    const run = (args: string[]) =>
      spawnSync(path.join(pkg, 'node_modules', '.bin', 'vite-node'), ['scripts/arch.ts', '--', ...args], {
        cwd: pkg,
        env: { ...process.env, ...env() },
        encoding: 'utf8',
      })
    const byFlag = run(['sketch', 'archive', '--design', 'nope', '--project', 'app'])
    const byPos = run(['sketch', 'archive', 'nope', '--project', 'app'])
    // 第二十八轮 C1：归档经写入层，没跑成写「没跑成（<code>）：…」（AP-4）
    expect([byFlag.status, byFlag.stderr.trim()]).toEqual([2, '没跑成（design）：设计不存在：nope'])
    expect([byPos.status, byPos.stderr.trim()]).toEqual([byFlag.status, byFlag.stderr.trim()])
    const none = run(['sketch', 'archive', '--project', 'app'])
    expect(none.status).toBe(2)
    expect(none.stderr).toMatch(/^没跑成（usage）：缺少 design/)
  }, 60_000)
})
