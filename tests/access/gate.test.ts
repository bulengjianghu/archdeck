/**
 * GT-1–GT-7（契约 X3，ADR-0094 I1、I2）：arch gate——在两个提交上各取一次代码事实、同一份描述各自实算再比。
 * 一个临时 git 仓库当被描述系统，三层（界面 → 核心 → 地基），核心下两个不分层的子模块用来造环。
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync, spawnSync } from 'node:child_process'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { GateError, gatePreflight, gateTap, gateText, runGate } from '../../scripts/agent/gate'
import { readExternalSketch } from '../../scripts/agent/diff'
import { cachedCheckout, headCommit, resolveCommit } from '../../scripts/checkout'
import { parseTap } from './tapParse'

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
    abstraction: 核心只放业务规则，子模块之间单向依赖
    children:
      - { id: core.x, name: 甲, responsibility: 甲, codeRefs: [src/core/x.ts] }
      - { id: core.y, name: 乙, responsibility: 乙, codeRefs: [src/core/y.ts] }
  - { id: base, name: 地基, responsibility: 共用, abstraction: 地基不认识业务, codeRefs: [src/base/**] }
relations:
  - { id: r.ui-core, from: ui, to: core.x, type: commands, description: 界面调甲 }
  - { id: r.x-base, from: core.x, to: base, type: commands, description: 甲调地基 }
  - { id: r.x-y, from: core.x, to: core.y, type: commands, description: 甲调乙 }
  - { id: r.y-x, from: core.y, to: core.x, type: commands, description: 乙回调甲 }
`
const STRATA = `
strata:
  root:
    - { id: ui, name: 界面层, order: 1, asks: 人看到什么？, admits: 它只管呈现吗？, mayDependOn: [core, base], members: [ui] }
    - { id: core, name: 核心层, order: 2, asks: 规则是什么？, admits: 换掉界面仍然成立吗？, mayDependOn: [base], members: [core] }
    - { id: base, name: 地基层, order: 3, asks: 共用什么？, admits: 它不认识任何业务吗？, mayDependOn: [], members: [base] }
`

beforeAll(() => {
  ws = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'arch-gate-')))
  repo = path.join(ws, 'app')
  modelRoot = path.join(ws, 'model')
  write(modelRoot, 'app/system.yaml', 'system: { id: app, name: App, source: { repo: app } }')
  write(modelRoot, 'app/modules.yaml', MODULES)
  write(modelRoot, 'app/intent/strata.yaml', STRATA)
  fs.mkdirSync(repo, { recursive: true })
  git('init', '-q', '-b', 'main')
  // c0：只有描述过的、合规的依赖
  write(repo, 'src/base/c.ts', 'export function c() { return 1 }\n')
  write(repo, 'src/core/y.ts', 'export function y() { return 2 }\n')
  write(repo, 'src/core/x.ts', "import { c } from '../base/c'\nimport { y } from './y'\nexport function x() { return c() + y() }\n")
  write(repo, 'src/ui/a.ts', "import { x } from '../core/x'\nexport function a() { return x() }\n")
  commit('c0')
  // c1：地基引界面（跨层，同时成环、也没描述）
  write(repo, 'src/base/c.ts', "import { a } from '../ui/a'\nexport function c() { return 1 }\nexport const late = () => a()\n")
  commit('c1')
  // c2：只动无关的文件（存量问题还在）
  write(repo, 'src/base/d.ts', 'export const d = 4\n')
  commit('c2')
  // c3（从 c0）：乙回调甲——描述过、不跨层，只新增环
  git('checkout', '-q', '-b', 'cycle', commits.c0)
  write(repo, 'src/core/y.ts', "import { x } from './x'\nexport function y() { return 2 }\nexport const back = () => x()\n")
  commit('c3')
  // c4（从 c0）：界面直接用地基——层允许、没有关系描述
  git('checkout', '-q', '-b', 'undescribed', commits.c0)
  write(repo, 'src/ui/a.ts', "import { x } from '../core/x'\nimport { c } from '../base/c'\nexport function a() { return x() + c() }\n")
  commit('c4')
  git('checkout', '-q', 'main')
})

afterAll(() => {
  fs.rmSync(ws, { recursive: true, force: true })
  // 按提交缓存的检出（I1）：这些提交只属于本次的临时仓库，删掉
  const cache = path.join(fs.realpathSync(os.tmpdir()), 'h5p-arch-desk-checkout')
  for (const c of Object.values(commits)) fs.rmSync(path.join(cache, `app-${c.slice(0, 12)}-git`), { recursive: true, force: true })
})

const env = () => ({ ARCH_MODEL_ROOT: modelRoot, ARCH_SOURCE_ROOT_APP: repo, ARCH_WORKSPACE_ROOT: ws })
const gate = (base: string, head: string) => runGate({ root: pkg, env: env(), project: 'app', base, head, now: () => new Date('2026-11-24T00:00:00Z') })

describe('I1 按提交取一份源码', () => {
  it('按提交缓存的检出：停在那个提交、借对象库；同一提交再取直接复用；ref 解析成完整提交号', () => {
    const dir = cachedCheckout({ liveRoot: repo, commit: commits.c0, name: `gate-test-${path.basename(ws)}` })
    expect(headCommit(dir)).toBe(commits.c0)
    expect(fs.readFileSync(path.join(dir, 'src/base/c.ts'), 'utf8')).not.toContain('ui/a')
    expect(cachedCheckout({ liveRoot: repo, commit: commits.c0, name: `gate-test-${path.basename(ws)}` })).toBe(dir)
    expect(resolveCommit(repo, 'main')).toBe(commits.c2)
    expect(() => resolveCommit(repo, 'nope')).toThrow(/解析不到提交「nope」/)
    fs.rmSync(dir, { recursive: true, force: true })
  })
})

describe('GT-1 新增违规', () => {
  it('base 无违规、head 新增跨层依赖 → 红：违规键、两端人话名、机器说明、原则原文与出处、证据、锚点', () => {
    const d = gate(commits.c0, commits.c1)
    expect(d).toMatchObject({ schemaVersion: 1, kind: 'arch.gate', project: 'app', verdict: 'red', violationsKnown: 0 })
    expect(d.base).toEqual({ ref: commits.c0, commit: commits.c0 })
    expect(d.head).toEqual({ ref: commits.c1, commit: commits.c1 })
    expect(d.violations).toHaveLength(1)
    const v = d.violations[0]
    expect(v).toMatchObject({
      key: 'layer:base:base->ui',
      kind: 'layer',
      from: { id: 'base', name: '地基' },
      to: { id: 'ui', name: '界面' },
      anchor: 'd:base->ui',
      more: 0,
    })
    expect(v.rule).toContain('「地基层」不可依赖「界面层」')
    // GT-3：层规则给依赖方所在层的判定问与问题，原文照抄
    expect(v.principles).toEqual([
      { source: 'stratum', text: '它不认识任何业务吗？', at: 'model/app/intent/strata.yaml#strata.root.2.admits' },
      { source: 'stratum', text: '共用什么？', at: 'model/app/intent/strata.yaml#strata.root.2.asks' },
    ])
    expect(v.evidence).toEqual([{ from: 'src/base/c.ts', line: 1, to: 'src/ui/a.ts' }])
    expect(d.counts.violations).toBe(1)
    expect(d.summary).toMatch(/^新增 1 处违反架构规矩/)
  })

  it('只有存量问题 → 绿：base 已有的违规、环、未描述依赖都不拦，只计 known', () => {
    const d = gate(commits.c1, commits.c2)
    expect(d.verdict).toBe('green')
    expect(d.violations).toEqual([])
    expect(d.violationsKnown).toBe(1)
    expect(d.cycles.grew).toBe(false)
    expect(d.undescribed).toEqual([])
    expect(d.counts).toEqual({ violations: 0, cyclesAdded: 0, undescribed: 0, plannedUndescribed: 0, plannedNewModules: 0, owned: 0 })
    expect(d.summary).toBe('没有新增违反架构规矩；环没有增加；没有新增没描述的依赖')
  })
})

describe('GT-10 消掉的违规（联调 48 A-3）', () => {
  it('base 有、head 没有了的未豁免违规计 violationsRemoved，不影响红绿；summary 与 TAP 各多一句「消掉 N 处」', () => {
    const d = gate(commits.c1, commits.c0)
    expect(d.violations).toEqual([])
    expect(d.violationsRemoved).toBe(1)
    expect(d.verdict).toBe('green')
    expect(d.summary).toMatch(/消掉 1 处违反架构规矩$/)
    const cases = parseTap(gateTap(d)).filter(c => c.classname === '违反架构规矩')
    expect(cases.map(c => [c.status, c.name])).toEqual([
      ['passed', '违反架构规矩 > 没有新增'],
      ['passed', '违反架构规矩 > 消掉 1 处（目标分支上有、这次没有了）'],
    ])
    expect(gate(commits.c1, commits.c2).violationsRemoved).toBe(0)
  })
})

describe('GT-2 环度上升', () => {
  it('新增环 → 红：环度两边对比、新出现的环、背景为成员公共父模块的 abstraction（fallback）；没有违规与未描述依赖', () => {
    const d = gate(commits.c0, commits.c3)
    expect(d.verdict).toBe('red')
    expect(d.violations).toEqual([])
    expect(d.undescribed).toEqual([])
    expect(d.cycles).toMatchObject({ base: { modules: 0 }, head: { modules: 4 }, grew: true })
    expect(d.cycles.added).toEqual([
      {
        members: [
          { id: 'core.x', name: '甲' },
          { id: 'core.y', name: '乙' },
        ],
        principles: [
          { source: 'abstraction', text: '核心只放业务规则，子模块之间单向依赖', at: 'model/app/modules.yaml#modules.1.abstraction', fallback: true },
        ],
      },
    ])
    expect(d.counts.cyclesAdded).toBe(1)
  })

  it('跨根层的环：公共祖先是根，背景改给各成员所在父模块的原则（去重）', () => {
    const d = gate(commits.c0, commits.c1)
    expect(d.cycles.grew).toBe(true)
    const texts = d.cycles.added.flatMap(c => c.principles.map(p => p.text))
    expect(texts).toContain('核心只放业务规则，子模块之间单向依赖')
    expect(new Set(texts).size).toBe(texts.length)
  })
})

describe('GT-4 新增未描述依赖', () => {
  it('新增未描述依赖 → 红：模块对键、证据、父模块原则标 fallback（没有父模块原则时为空）', () => {
    const d = gate(commits.c0, commits.c4)
    expect(d.verdict).toBe('red')
    expect(d.violations).toEqual([])
    expect(d.cycles.grew).toBe(false)
    expect(d.undescribed).toEqual([
      {
        key: 'ui->base',
        from: { id: 'ui', name: '界面' },
        to: { id: 'base', name: '地基' },
        evidence: [{ from: 'src/ui/a.ts', line: 2, to: 'src/base/c.ts' }],
        more: 0,
        principles: [],
        anchor: 'd:ui->base',
      },
    ])
  })

  it('核心里的依赖没描述时，背景取父模块「核心」的 abstraction', () => {
    // 在临时分支上加一条核心 → 地基的未描述依赖（乙 → 地基）
    git('checkout', '-q', '-b', 'undescribed-core', commits.c0)
    write(repo, 'src/core/y.ts', "import { c } from '../base/c'\nexport function y() { return 2 + c() }\n")
    commit('c5')
    git('checkout', '-q', 'main')
    const d = gate(commits.c0, commits.c5)
    expect(d.undescribed.map(u => u.key)).toEqual(['core.y->base'])
    expect(d.undescribed[0].principles).toEqual([
      { source: 'abstraction', text: '核心只放业务规则，子模块之间单向依赖', at: 'model/app/modules.yaml#modules.1.abstraction', fallback: true },
    ])
  })
})

describe('GT-12 约定内的新连线（--sketch，联调 54 C-1(a)）', () => {
  const sketchOf = (name: string, yaml: string) => {
    write(ws, name, yaml)
    const ext = readExternalSketch(path.join(ws, name), name)
    return { entity: ext.entities[0], file: ext.file, sha1: ext.sha1 }
  }
  const run = (base: string, head: string, sketch?: ReturnType<typeof sketchOf>) =>
    runGate({ root: pkg, env: env(), project: 'app', base, head, now: () => new Date('2026-11-24T00:00:00Z'), ...(sketch ? { sketch } : {}) })
  it('草图关系覆盖的新增未描述依赖另列 plannedUndescribed，不判红；summary 与 TAP 写「约定内的新连线，描述待跟上 N 条」', () => {
    const sk = sketchOf('gate-sk.yaml', 'sketch:\n  id: t-ui-base\n  mount: root\n  relations:\n    - { id: r.ui-base, from: ui, to: base, type: queries }\n')
    const d = run(commits.c0, commits.c4, sk)
    expect(d.verdict).toBe('green')
    expect(d.undescribed).toEqual([])
    expect(d.plannedUndescribed.map(u => [u.key, u.anchor])).toEqual([['ui->base', 'd:ui->base']])
    expect(d.counts).toMatchObject({ undescribed: 0, plannedUndescribed: 1 })
    expect(d.summary).toContain('约定内的新连线，描述待跟上 1 条')
    expect(d.sketch).toEqual({ id: 't-ui-base', file: 'gate-sk.yaml', sha1: sk.sha1 })
    const tap = gateTap(d)
    expect(tap).toContain('ok 2 - 约定内的新连线，描述待跟上 1 条')
    expect(parseTap(tap).every(c => c.status === 'passed')).toBe(true)
    expect(gateText(d)).toContain('约定内的新连线，描述待跟上 1 条')
  })
  it('草图关系更深（新模块挂在描述里的模块下）也算覆盖；没覆盖的照旧判红；不给草图同以前', () => {
    // 草图把界面拆出一个新子模块去连地基：ui.k 的祖先是 ui，覆盖 ui -> base
    const deep = sketchOf(
      'gate-deep.yaml',
      'sketch:\n  id: t-deep\n  mount: ui\n  modules:\n    - { id: ui.k, name: 界面一, responsibility: 拆出 }\n  relations:\n    - { id: r.k-base, from: ui.k, to: base, type: queries }\n',
    )
    expect(run(commits.c0, commits.c4, deep).counts).toMatchObject({ undescribed: 0, plannedUndescribed: 1 })
    const other = sketchOf(
      'gate-other.yaml',
      'sketch:\n  id: t-other\n  mount: core\n  relations:\n    - { id: r.y-base, from: core.y, to: base, type: queries }\n',
    )
    const red = run(commits.c0, commits.c4, other)
    expect(red.verdict).toBe('red')
    expect(red.undescribed.map(u => u.key)).toEqual(['ui->base'])
    expect(red.plannedUndescribed).toEqual([])
    const plain = run(commits.c0, commits.c4)
    expect(plain.verdict).toBe('red')
    expect(plain.sketch).toBeUndefined()
  })
})

describe('GT-5 人拥有文件未登记', () => {
  it('描述里有 owned.changed → 红', () => {
    const gov = path.join(modelRoot, 'app/governance')
    write(gov, 'owned.json', JSON.stringify({ updatedAt: 'x', files: { 'intent/strata.yaml': 'stale' } }))
    try {
      const d = gate(commits.c1, commits.c2)
      expect(d.verdict).toBe('red')
      expect(d.owned).toEqual([{ file: 'intent/strata.yaml', state: 'changed' }])
      expect(d.summary).toContain('1 个人拥有的文件改了没登记')
    } finally {
      fs.rmSync(gov, { recursive: true, force: true })
    }
  })
})

describe('GT-6 只读', () => {
  it('不写 ledger、基线与指纹，不改源码工作树', () => {
    const before = git('status', '--porcelain')
    const head = git('rev-parse', 'HEAD')
    gate(commits.c0, commits.c1)
    runGate({ root: pkg, env: env(), project: 'app', base: commits.c0 })
    expect(fs.existsSync(path.join(modelRoot, 'app/governance'))).toBe(false)
    expect(git('status', '--porcelain')).toBe(before)
    expect(git('rev-parse', 'HEAD')).toBe(head)
  })

  it('不给 --head 时 head 是源码根的工作树（ref 为 worktree，提交号取工作树的 HEAD）', () => {
    const d = runGate({ root: pkg, env: env(), project: 'app', base: commits.c0 })
    expect(d.head).toEqual({ ref: 'worktree', commit: commits.c2 })
    expect(d.verdict).toBe('red')
  })
})

describe('GT-7 没跑成 → 2（GateError）与预检', () => {
  const code = (f: () => unknown) => {
    try {
      f()
    } catch (e) {
      if (e instanceof GateError) return e.code
      throw e
    }
    return 'ok'
  }
  it('base 解析不到、项目不存在、源码根不是 git 工作树、源码根不存在、--schema 不支持、缺 --base', () => {
    expect(code(() => runGate({ root: pkg, env: env(), project: 'app', base: 'no-such-ref' }))).toBe('base')
    expect(code(() => runGate({ root: pkg, env: env(), project: 'nope', base: 'main' }))).toBe('project')
    const plain = path.join(ws, 'plain')
    write(plain, 'src/a.ts', 'export const a = 1\n')
    expect(code(() => gatePreflight({ root: pkg, env: { ...env(), ARCH_SOURCE_ROOT_APP: plain }, project: 'app', base: 'main' }))).toBe('source')
    expect(code(() => gatePreflight({ root: pkg, env: { ...env(), ARCH_SOURCE_ROOT_APP: path.join(ws, 'missing') }, project: 'app', base: 'main' }))).toBe(
      'source',
    )
    expect(code(() => gatePreflight({ root: pkg, env: env(), project: 'app', base: 'main', schema: 2 }))).toBe('schema')
    expect(code(() => gatePreflight({ root: pkg, env: env(), project: 'app', base: '' }))).toBe('usage')
    expect(code(() => runGate({ root: pkg, env: env(), project: 'app', base: 'main', head: 'nope' }))).toBe('head')
  })

  it('描述加载失败、没有受支持的语言', () => {
    const bad = path.join(ws, 'model-bad')
    fs.cpSync(modelRoot, bad, { recursive: true })
    write(bad, 'app/modules.yaml', 'modules: [ {')
    expect(code(() => gatePreflight({ root: pkg, env: { ...env(), ARCH_MODEL_ROOT: bad }, project: 'app', base: 'main' }))).toBe('model')
    const py = path.join(ws, 'py')
    write(py, 'main.py', 'print(1)\n')
    execFileSync('git', ['init', '-q'], { cwd: py })
    expect(code(() => gatePreflight({ root: pkg, env: { ...env(), ARCH_SOURCE_ROOT_APP: py }, project: 'app', base: 'HEAD' }))).toBe('language')
  })

  it('预检通过：给出项目、源码根、base 的提交号与描述的提交（A-2）', () => {
    expect(gatePreflight({ root: pkg, env: env(), project: 'app', base: 'main', schema: 1 })).toEqual({
      project: 'app',
      liveRoot: repo,
      baseCommit: commits.c2,
      description: headCommit(pkg),
    })
  })
})

describe('GT-7 TAP（契约 §3.7）', () => {
  it('每类一条套件、每个条目一个用例；没有条目的类一条通过的用例；message 为第一条原则原文；GIX parseTap 读得出', () => {
    const red = gateTap(gate(commits.c0, commits.c1))
    expect(red.split('\n').slice(0, 10)).toEqual([
      'TAP version 13',
      '1..4',
      '# Subtest: 违反架构规矩',
      '    not ok 1 - 地基 → 界面：「地基层」不可依赖「界面层」（可依赖：无）',
      '      ---',
      "      message: '原则：它不认识任何业务吗？'",
      '      ...',
      '    1..1',
      'not ok 1 - 违反架构规矩',
      '# Subtest: 环',
    ])
    const cases = parseTap(red)
    expect(cases.map(c => `${c.classname}|${c.status}`)).toEqual([
      '违反架构规矩|failed',
      ...cases.filter(c => c.classname === '环').map(() => '环|failed'),
      '没描述的依赖|failed',
      '人拥有的文件|passed',
    ])
    expect(cases[0].failure?.message).toBe('原则：它不认识任何业务吗？')
    const green = parseTap(gateTap(gate(commits.c1, commits.c2)))
    expect(green.map(c => `${c.name}|${c.status}`)).toEqual([
      '违反架构规矩 > 没有新增|passed',
      '环 > 没有新增的环|passed',
      '没描述的依赖 > 没有新增|passed',
      '人拥有的文件 > 都已登记|passed',
    ])
  })
})

describe('GT-7 命令行：退出码 0 / 1 / 2、--json、--tap 按调用方目录、--preflight', () => {
  const cli = (...args: string[]) =>
    spawnSync(path.join(pkg, 'node_modules/.bin/vite-node'), ['scripts/arch.ts', '--', 'gate', '--project', 'app', ...args], {
      cwd: pkg,
      env: { ...process.env, ...env(), INIT_CWD: ws },
      encoding: 'utf8',
    })
  it('绿 0、红 1（stdout 只有一份 JSON、TAP 写到调用方目录）、没跑成 2（--json 仍给 error）、预检 0 / 2', () => {
    const green = cli('--base', commits.c1, '--head', commits.c2, '--schema', '1', '--json')
    expect(green.status).toBe(0)
    expect(JSON.parse(green.stdout).verdict).toBe('green')
    const red = cli('--base', commits.c0, '--head', commits.c1, '--schema', '1', '--json', '--tap', 'out.tap')
    expect(red.status).toBe(1)
    expect(JSON.parse(red.stdout).counts.violations).toBe(1)
    expect(fs.readFileSync(path.join(ws, 'out.tap'), 'utf8')).toMatch(/^TAP version 13/)
    const bad = cli('--base', 'no-such-ref', '--schema', '1', '--json')
    expect(bad.status).toBe(2)
    expect(JSON.parse(bad.stdout)).toMatchObject({ schemaVersion: 1, kind: 'arch.gate', error: { code: 'base' } })
    expect(bad.stderr).toContain('no-such-ref')
    expect(cli('--base', 'main', '--schema', '2', '--json').status).toBe(2)
    expect(cli('--base', 'main', '--preflight').status).toBe(0)
    expect(cli('--base', 'no-such-ref', '--preflight').status).toBe(2)
    // 起 6 个命令行子进程：与其它起命令行的用例同样给 60 秒（全量并发下 20 秒曾超时，第二十八轮 L-AGENT）
  }, 60_000)
  it('GT-12：--sketch 按调用方目录读；约定覆盖的新依赖 0（绿），读不到草图 2', () => {
    write(ws, 'cli-sk.yaml', 'sketch:\n  id: t-cli\n  mount: root\n  relations:\n    - { id: r.ui-base, from: ui, to: base, type: queries }\n')
    const ok = cli('--base', commits.c0, '--head', commits.c4, '--sketch', 'cli-sk.yaml', '--json', '--tap', 'planned.tap')
    expect(ok.status).toBe(0)
    expect(JSON.parse(ok.stdout)).toMatchObject({ verdict: 'green', counts: { plannedUndescribed: 1 } })
    expect(fs.readFileSync(path.join(ws, 'planned.tap'), 'utf8')).toContain('约定内的新连线，描述待跟上 1 条')
    const missing = cli('--base', commits.c0, '--head', commits.c4, '--sketch', 'nope.yaml', '--json')
    expect(missing.status).toBe(2)
    expect(JSON.parse(missing.stdout)).toMatchObject({ error: { code: 'sketch' } })
  }, 60_000)
})
