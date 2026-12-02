/**
 * C6（AP-53–AP-58，规格 §12）：回合钩子由架构台自己安装与运行，不依赖外部服务。
 * 安装只在临时目录与临时 HOME 里测，不碰用户的 ~/.claude、~/.codex。
 * 一个临时 git 仓库当被描述系统（同 w3：界面 → 核心 → 地基），一个已认可的设计 d1 只有一张挂在核心上的草图。
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { HOOK_SCRIPT, hookCommand, installHooks, mergeHooks } from '../../scripts/agent/installHooks'
import { runTurnCheck } from '../../scripts/agent/turn'
import { GateError } from '../../scripts/agent/gate'
import { CHECKOUT_CACHE_ENV } from '../../scripts/checkout'
import { runAsync } from './runAsync'

const pkg = path.resolve(import.meta.dirname, '../..')
const ws = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'arch-hooks-')))
const repo = path.join(ws, 'app')
const modelRoot = path.join(ws, 'model')
const home = path.join(ws, 'home')

const write = (base: string, rel: string, text: string) => {
  const full = path.join(base, rel)
  fs.mkdirSync(path.dirname(full), { recursive: true })
  fs.writeFileSync(full, text)
}
const git = (...args: string[]) =>
  execFileSync('git', args, { cwd: repo, stdio: ['ignore', 'pipe', 'pipe'] })
    .toString('utf8')
    .trim()

const MODULES = `
modules:
  - { id: ui, name: 界面, responsibility: 页面, codeRefs: [src/ui/**] }
  - id: core
    name: 核心
    responsibility: 业务规则
    children:
      - { id: core.x, name: 甲, responsibility: 甲, codeRefs: [src/core/x.ts] }
      - { id: core.y, name: 乙, responsibility: 乙, codeRefs: [src/core/y.ts] }
  - { id: base, name: 地基, responsibility: 共用, codeRefs: [src/base/**] }
relations:
  - { id: r.ui-core, from: ui, to: core.x, type: commands, description: 界面调甲 }
  - { id: r.x-base, from: core.x, to: base, type: commands, description: 甲调地基 }
  - { id: r.x-y, from: core.x, to: core.y, type: commands, description: 甲调乙 }
`
const STRATA = `
strata:
  root:
    - { id: ui, name: 界面层, order: 1, asks: 人看到什么？, admits: 它只管呈现吗？, mayDependOn: [core, base], members: [ui] }
    - { id: core, name: 核心层, order: 2, asks: 规则是什么？, admits: 换掉界面仍然成立吗？, mayDependOn: [base], members: [core] }
    - { id: base, name: 地基层, order: 3, asks: 共用什么？, admits: 它不认识任何业务吗？, mayDependOn: [], members: [base] }
`
const SKETCH = `
sketch:
  id: d1
  mount: core
  modules:
    - { id: core.x, name: 甲 }
    - { id: core.y, name: 乙 }
  relations:
    - { id: r.s-base, from: core.x, to: base, type: commands }
    - { id: r.s-y, from: core.x, to: core.y, type: commands }
`

const env = {
  ...process.env,
  ARCH_MODEL_ROOT: modelRoot,
  ARCH_SOURCE_ROOT_APP: repo,
  ARCH_WORKSPACE_ROOT: ws,
  [CHECKOUT_CACHE_ENV]: path.join(ws, 'checkouts'),
  HOME: home,
  ARCH_TURN_HOME: path.join(ws, 'turn'),
} as Record<string, string>
delete env.CLAUDE_PROJECT_DIR

beforeAll(() => {
  write(modelRoot, 'app/system.yaml', 'system: { id: app, name: App, source: { repo: app } }')
  write(modelRoot, 'app/modules.yaml', MODULES)
  write(modelRoot, 'app/intent/strata.yaml', STRATA)
  write(modelRoot, 'app/designs/d1/design.yaml', "design:\n  name: 甲乙约定\n  status: accepted\n  approval: { at: '2026-12-01', sketches: {} }\n")
  write(modelRoot, 'app/designs/d1/sketches/core.yaml', SKETCH)
  write(modelRoot, 'app/designs/d2/design.yaml', 'design:\n  name: 两张草图\n  status: draft\n')
  write(modelRoot, 'app/designs/d2/sketches/core.yaml', SKETCH.replace('id: d1', 'id: d2a'))
  write(modelRoot, 'app/designs/d2/sketches/ui.yaml', 'sketch:\n  id: d2b\n  mount: ui\n')
  fs.mkdirSync(home, { recursive: true })
  fs.mkdirSync(repo, { recursive: true })
  git('init', '-q', '-b', 'main')
  write(repo, 'src/base/c.ts', 'export function c() { return 1 }\n')
  write(repo, 'src/core/y.ts', 'export function y() { return 2 }\n')
  write(repo, 'src/core/x.ts', "import { c } from '../base/c'\nimport { y } from './y'\nexport function x() { return c() + y() }\n")
  write(repo, 'src/ui/a.ts', "import { x } from '../core/x'\nexport function a() { return x() }\n")
  git('add', '-A')
  git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'c0')
})
afterAll(() => fs.rmSync(ws, { recursive: true, force: true }))

const opts = (extra: Partial<Parameters<typeof installHooks>[0]> = {}) => ({ root: pkg, env, project: 'app', home, ...extra })
const read = (f: string) => JSON.parse(fs.readFileSync(f, 'utf8')) as { hooks: Record<string, { hooks: { command: string; timeout: number }[] }[]> }

describe('AP-54 安装与幂等', () => {
  it('Claude 缺省装进源码根所在 git 顶层的 .claude/settings.local.json：Stop 90 秒、UserPromptSubmit 10 秒，同一条命令', () => {
    const d = installHooks(opts())
    const file = path.join(repo, '.claude/settings.local.json')
    expect(d).toMatchObject({ kind: 'arch.install-hooks', target: 'claude', project: 'app', file, outcome: 'installed', sourceRel: '.' })
    const cmd = hookCommand(pkg, 'app', '.')
    expect(cmd).toBe(`node ${path.join(pkg, HOOK_SCRIPT)} --desk ${pkg} --project app`)
    const cfg = read(file)
    expect(cfg.hooks.Stop).toEqual([{ hooks: [{ type: 'command', command: cmd, timeout: 90 }] }])
    expect(cfg.hooks.UserPromptSubmit).toEqual([{ hooks: [{ type: 'command', command: cmd, timeout: 10 }] }])
  })

  it('重复安装不动文件（unchanged）', () => {
    const file = path.join(repo, '.claude/settings.local.json')
    const before = fs.readFileSync(file, 'utf8')
    const mtime = fs.statSync(file).mtimeMs
    expect(installHooks(opts()).outcome).toBe('unchanged')
    expect(fs.readFileSync(file, 'utf8')).toBe(before)
    expect(fs.statSync(file).mtimeMs).toBe(mtime)
  })

  it('已有同名钩子（命令含 arch-turn.mjs，如旧部署目录装的）比对后替换；别的钩子与键原样保留', () => {
    const file = path.join(repo, '.claude/settings.local.json')
    fs.writeFileSync(
      file,
      JSON.stringify({
        permissions: { allow: ['Bash(ls)'] },
        hooks: {
          Stop: [
            { hooks: [{ type: 'command', command: 'ARCH_DESK=/old node /old/deploy/hooks/arch-turn.mjs', timeout: 90 }] },
            { hooks: [{ type: 'command', command: 'echo other' }] },
          ],
          PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: 'echo pre' }] }],
        },
      }),
    )
    expect(installHooks(opts()).outcome).toBe('updated')
    const cfg = read(file) as ReturnType<typeof read> & { permissions: unknown }
    expect(cfg.permissions).toEqual({ allow: ['Bash(ls)'] })
    expect(cfg.hooks.Stop.map(e => e.hooks[0].command)).toEqual(['echo other', hookCommand(pkg, 'app', '.')])
    expect(cfg.hooks.PreToolUse).toEqual([{ matcher: 'Bash', hooks: [{ type: 'command', command: 'echo pre' }] }])
    expect(cfg.hooks.UserPromptSubmit).toHaveLength(1)
  })

  it('配置文件不是合法 JSON：没装成（load），文件不动', () => {
    const dir = path.join(ws, 'broken')
    write(dir, '.claude/settings.local.json', '{ nope')
    expect(() => installHooks(opts({ dir }))).toThrow(GateError)
    expect(fs.readFileSync(path.join(dir, '.claude/settings.local.json'), 'utf8')).toBe('{ nope')
  })

  it('mergeHooks：两个事件都已是同一条才算 unchanged', () => {
    const ev = [
      { event: 'Stop' as const, command: 'node /d/arch-turn.mjs', timeout: 90 },
      { event: 'UserPromptSubmit' as const, command: 'node /d/arch-turn.mjs', timeout: 10 },
    ]
    const once = mergeHooks({}, ev)
    expect(once.outcome).toBe('installed')
    expect(mergeHooks(once.cfg, ev).outcome).toBe('unchanged')
    expect(mergeHooks(once.cfg, [ev[0], { ...ev[1], timeout: 20 }]).outcome).toBe('updated')
  })
})

describe('AP-55 装在哪', () => {
  it('--shared 写 .claude/settings.json；--dry-run 只算不写', () => {
    const dir = path.join(ws, 'shared')
    fs.mkdirSync(dir, { recursive: true })
    const dry = installHooks(opts({ dir, shared: true, dryRun: true }))
    expect(dry).toMatchObject({ file: path.join(dir, '.claude/settings.json'), outcome: 'installed', dryRun: true })
    expect(fs.existsSync(dry.file)).toBe(false)
    installHooks(opts({ dir, shared: true }))
    expect(read(path.join(dir, '.claude/settings.json')).hooks.Stop).toHaveLength(1)
  })

  it('Codex 写 .codex/hooks.json，同一种 hooks 写法；提示项目钩子要人在 Codex 里审过才跑、旧版开关 hooks（旧名 codex_hooks）（不改用户级）', () => {
    const d = installHooks(opts({ target: 'codex' }))
    expect(d.file).toBe(path.join(repo, '.codex/hooks.json'))
    expect(read(d.file).hooks.Stop[0].hooks[0].command).toBe(hookCommand(pkg, 'app', '.'))
    expect(d.warnings.some(w => w.includes('钩子审核') && w.includes('hooks = true'))).toBe(true)
    expect(fs.existsSync(path.join(home, '.codex'))).toBe(false)
  })

  it('源码根是项目目录下的子目录时，钩子带 --source-rel', () => {
    const dir = path.join(ws, 'outer')
    fs.mkdirSync(path.join(dir, 'pkg'), { recursive: true })
    const d = installHooks(opts({ dir, env: { ...env, ARCH_SOURCE_ROOT_APP: path.join(dir, 'pkg') } }))
    expect(d.sourceRel).toBe('pkg')
    expect(d.events[0].command).toContain('--source-rel pkg')
  })

  it('AP-59（T6 N12①）：自项目的描述不在运行中的包内、又没设 ARCH_SOURCE_ROOT_*：没装成（source），写明该设的变量，不悄悄拿本包当源码', () => {
    const selfModel = path.join(ws, 'self-model')
    write(selfModel, 'h5p-arch-desk/system.yaml', 'system: { id: h5p-arch-desk, name: Desk, source: { repo: h5player-demo/packages/h5p-arch-desk } }')
    const run = (e: Record<string, string | undefined>) => () =>
      installHooks({
        root: pkg,
        env: { ...process.env, ARCH_MODEL_ROOT: selfModel, ARCH_WORKSPACE_ROOT: ws, ARCH_SOURCE_ROOT_H5P_ARCH_DESK: undefined, ...e },
        project: 'h5p-arch-desk',
        home,
        dryRun: true,
      })
    expect(run({})).toThrow(/ARCH_SOURCE_ROOT_H5P_ARCH_DESK/)
    const d = run({ ARCH_SOURCE_ROOT_H5P_ARCH_DESK: repo })()
    expect(d).toMatchObject({ project: 'h5p-arch-desk', file: path.join(repo, '.claude/settings.local.json'), sourceRel: '.' })
  })

  it('用户级配置里也有 arch-turn 钩子：只提示，不改用户级文件', () => {
    write(home, '.claude/settings.json', JSON.stringify({ hooks: { Stop: [{ hooks: [{ type: 'command', command: 'node /x/arch-turn.mjs' }] }] } }))
    const before = fs.readFileSync(path.join(home, '.claude/settings.json'), 'utf8')
    const d = installHooks(opts())
    expect(d.warnings.some(w => w.includes('用户级配置') && w.includes('说两遍'))).toBe(true)
    expect(fs.readFileSync(path.join(home, '.claude/settings.json'), 'utf8')).toBe(before)
    fs.rmSync(path.join(home, '.claude'), { recursive: true, force: true })
  })

  it('命令行 arch install-hooks --json：同一份文档；--target 不认识的退出 2', async () => {
    const dir = path.join(ws, 'cli')
    fs.mkdirSync(dir, { recursive: true })
    const run = (...a: string[]) =>
      runAsync(path.join(pkg, 'node_modules/.bin/vite-node'), ['scripts/arch.ts', '--', 'install-hooks', '--project', 'app', '--dir', dir, ...a, '--json'], {
        cwd: pkg,
        env,
      })
    const ok = await run()
    expect(ok.status).toBe(0)
    expect(JSON.parse(ok.stdout)).toMatchObject({ kind: 'arch.install-hooks', outcome: 'installed', file: path.join(dir, '.claude/settings.local.json') })
    const bad = await run('--target', 'vim')
    expect(bad.status).toBe(2)
    expect(JSON.parse(bad.stdout)).toMatchObject({ kind: 'arch.install-hooks', error: { code: 'usage' } })
  }, 60_000)
})

describe('AP-53 turn-check --design', () => {
  const base = { root: pkg, env, project: 'app' }
  it('auto：唯一已认可的设计（d1）那张草图当约定；显式给设计同样', () => {
    const t = runTurnCheck({ ...base, design: 'auto' })
    expect(t.design).toEqual({ id: 'd1', sketch: 'designs/d1/sketches/core.yaml' })
    expect(t.unplanned).toEqual([])
    expect(runTurnCheck({ ...base, design: 'd1' }).design).toEqual({ id: 'd1', sketch: 'designs/d1/sketches/core.yaml' })
  }, 60_000)

  it('显式设计有两张草图、或不存在：没跑成；与 --sketch 同给：参数错', () => {
    expect(() => runTurnCheck({ ...base, design: 'd2' })).toThrow(/2 张草图/)
    expect(() => runTurnCheck({ ...base, design: 'nope' })).toThrow(/设计不存在/)
    expect(() => runTurnCheck({ ...base, design: 'd1', sketch: '/x.yaml' })).toThrow(/二选一/)
  })

  it('auto 找不到唯一已认可的设计：不带约定照常判，design.note 写原因', () => {
    const envNone = { ...env, ARCH_MODEL_ROOT: path.join(ws, 'model-none') }
    fs.cpSync(modelRoot, envNone.ARCH_MODEL_ROOT, { recursive: true })
    fs.rmSync(path.join(envNone.ARCH_MODEL_ROOT, 'app/designs/d1'), { recursive: true })
    const t = runTurnCheck({ ...base, env: envNone, design: 'auto' })
    expect(t.design).toEqual({ id: null, sketch: null, note: '没有已认可的设计，这次不带约定草图' })
    expect(t.unplanned).toBeNull()
  }, 60_000)
})

describe('AP-56–AP-58 钩子脚本（真跑 npm run arch）', () => {
  const hook = (event: 'Stop' | 'UserPromptSubmit', sid = 's1') =>
    runAsync('node', [path.join(pkg, HOOK_SCRIPT), '--desk', pkg, '--project', 'app'], {
      cwd: ws,
      env: { ...env, CLAUDE_PROJECT_DIR: repo },
      input: JSON.stringify({ hook_event_name: event, session_id: sid, cwd: ws }),
    })

  it('Stop：约定外的连线存成待回灌并给人一条 systemMessage；下一回合开头交给智能体一次；工作树没变不再判', async () => {
    // 乙引地基：设计 d1 的草图里没有
    write(repo, 'src/core/y.ts', "import { c } from '../base/c'\nexport function y() { return c() }\n")
    const stop = await hook('Stop')
    expect(stop.status).toBe(0)
    const out = JSON.parse(stop.stdout) as { systemMessage: string }
    expect(out.systemMessage).toMatch(/^架构台判定（下一回合交给智能体）：架构台回合检查（app，本回合还没提交的改动）/)
    const prompt = await hook('UserPromptSubmit')
    const ctx = (JSON.parse(prompt.stdout) as { hookSpecificOutput: { hookEventName: string; additionalContext: string } }).hookSpecificOutput
    expect(ctx.hookEventName).toBe('UserPromptSubmit')
    expect(ctx.additionalContext).toContain('【架构台 · 上一回合结束时的结构判定】项目 app')
    expect(ctx.additionalContext).toContain('- 约定外的连线：「乙」→「地基」，设计的草图里没有')
    expect(ctx.additionalContext).not.toMatch(/GIX|开始门|放行门/)
    expect((await hook('UserPromptSubmit')).stdout).toBe('')
    expect((await hook('Stop')).stdout).toBe('')
    expect(fs.readFileSync(path.join(ws, 'turn/arch-turn.log'), 'utf8')).toContain('工作树和上次判定时一样')
  }, 120_000)

  it('不拦：架构台目录不对、不是 git 工作树时静默退出 0，什么都不输出', async () => {
    const bad = await runAsync('node', [path.join(pkg, HOOK_SCRIPT), '--desk', path.join(ws, 'nope'), '--project', 'app'], {
      env: { ...env, CLAUDE_PROJECT_DIR: repo },
      input: JSON.stringify({ hook_event_name: 'Stop', session_id: 's2' }),
    })
    expect([bad.status, bad.stdout]).toEqual([0, ''])
    const notGit = await runAsync('node', [path.join(pkg, HOOK_SCRIPT), '--desk', pkg, '--project', 'app'], {
      env: { ...env, CLAUDE_PROJECT_DIR: home },
      input: JSON.stringify({ hook_event_name: 'Stop', session_id: 's3' }),
    })
    expect([notGit.status, notGit.stdout]).toEqual([0, ''])
  })
})
