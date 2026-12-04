/**
 * 回合钩子安装 `arch install-hooks`（C6，规格 docs/architecture/agent-interface.md §12；AP-54–AP-58）：
 * 把架构台自己的 scripts/hooks/arch-turn.mjs 装进被描述项目的智能体配置，Stop 判定、UserPromptSubmit 回灌，不借用任何外部部署目录。
 * - 装在哪（AP-55）：Claude 写被描述项目源码根（或 --dir）下的 `.claude/settings.local.json`（本机配置、不入库：命令里有本机的绝对路径）；
 *   给 --shared 写 `.claude/settings.json`。Codex 写 `.codex/hooks.json`（同一种 hooks 写法；Codex 0.171 起 hooks 特性缺省打开（旧开关 codex_hooks 已改名 hooks），但项目要被信任、每条钩子要人审过（hooks.state 记 trusted_hash）才跑——只提示不代改，第二十九轮 E8 用真 Codex 实测）。
 * - 幂等（AP-54）：已有命令里含 `arch-turn.mjs` 的条目算同名——完全相同不动（unchanged），不同就替换（updated），其余条目原样保留；
 *   配置文件不是合法 JSON 时没跑成（2），什么都不写。
 * - 不碰用户级配置（~/.claude、~/.codex）：只读一眼，发现用户级里也装了 arch-turn 钩子（如旧的部署目录装的）就在 warnings 里提示会说两遍。
 * - 只写本机配置，不写描述、不写决定记录（规格 §1：C6 只 CLI，不进 MCP）。
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { parse as parseYaml } from 'yaml'
import { GateError } from './gate'
import { resolveModelRoot } from '../../vite/readModelDir'
import { projectDirs } from '../../vite/modelProjects'
import { resolveSourceRoot, workspaceRoot } from '../../vite/readSource'
import type { SystemDef } from '../../src/model'

export type HookTarget = 'claude' | 'codex'
export const HOOK_SCRIPT = 'scripts/hooks/arch-turn.mjs'
/** 同名钩子的判别：命令里含脚本名（AP-54） */
const HOOK_MARK = 'arch-turn.mjs'
const STOP_TIMEOUT_S = 90
const PROMPT_TIMEOUT_S = 10

export interface InstallOptions {
  /** 架构台包根目录 */
  root: string
  env?: NodeJS.ProcessEnv
  project?: string
  target?: HookTarget
  /** 装到哪个项目目录；缺省为被描述项目的源码根所在的 git 顶层（没有 git 时就是源码根） */
  dir?: string
  /** Claude：写 settings.json（入库）而不是 settings.local.json */
  shared?: boolean
  /** 只算不写 */
  dryRun?: boolean
  /** 用户主目录（测试注入；缺省 os.homedir()） */
  home?: string
  now?: () => Date
}

export interface InstallDoc {
  schemaVersion: 1
  kind: 'arch.install-hooks'
  tool: string
  project: string
  generatedAt: string
  target: HookTarget
  /** 写的配置文件（绝对路径） */
  file: string
  outcome: 'installed' | 'updated' | 'unchanged'
  dryRun: boolean
  events: { event: 'Stop' | 'UserPromptSubmit'; command: string; timeout: number }[]
  /** 源码根相对项目目录（钩子按它找源码根） */
  sourceRel: string
  warnings: string[]
}

type HookEntry = { matcher?: string; hooks: { type: string; command: string; timeout?: number }[] }
type HookConfig = { hooks?: Record<string, HookEntry[]>; [k: string]: unknown }

const quote = (s: string) => (/^[\w@%+=:,./-]+$/.test(s) ? s : `'${s.replace(/'/g, `'\\''`)}'`)

/** 钩子命令行（Stop 与 UserPromptSubmit 同一条，脚本按事件分流） */
export function hookCommand(desk: string, project: string, sourceRel: string): string {
  return [
    'node',
    quote(path.join(desk, HOOK_SCRIPT)),
    '--desk',
    quote(desk),
    '--project',
    quote(project),
    ...(sourceRel && sourceRel !== '.' ? ['--source-rel', quote(sourceRel)] : []),
  ].join(' ')
}

const gitTop = (dir: string): string | null => {
  let d = path.resolve(dir)
  for (;;) {
    if (fs.existsSync(path.join(d, '.git'))) return d
    const up = path.dirname(d)
    if (up === d) return null
    d = up
  }
}

/** 把同名条目换成新的、其余保留；返回新配置与结果 */
export function mergeHooks(cfg: HookConfig, wanted: InstallDoc['events']): { cfg: HookConfig; outcome: InstallDoc['outcome'] } {
  const hooks: Record<string, HookEntry[]> = { ...(cfg.hooks ?? {}) }
  let had = false
  let same = true
  for (const w of wanted) {
    const list = Array.isArray(hooks[w.event]) ? hooks[w.event] : []
    const ours = list.filter(e => e.hooks?.some(h => typeof h.command === 'string' && h.command.includes(HOOK_MARK)))
    const entry: HookEntry = { hooks: [{ type: 'command', command: w.command, timeout: w.timeout }] }
    if (ours.length) had = true
    if (!(ours.length === 1 && JSON.stringify(ours[0]) === JSON.stringify(entry))) same = false
    hooks[w.event] = [...list.filter(e => !ours.includes(e)), entry]
  }
  if (had && same) return { cfg, outcome: 'unchanged' }
  return { cfg: { ...cfg, hooks }, outcome: had ? 'updated' : 'installed' }
}

/** 用户级配置里也装了 arch-turn 钩子：提示（不改） */
function userLevelWarnings(home: string, target: HookTarget): string[] {
  const files = target === 'claude' ? ['.claude/settings.json', '.claude/settings.local.json'] : ['.codex/hooks.json']
  const out: string[] = []
  for (const f of files) {
    const full = path.join(home, f)
    try {
      if (fs.readFileSync(full, 'utf8').includes(HOOK_MARK))
        out.push(`用户级配置 ${full} 里也有 arch-turn 钩子（多半是旧的部署目录装的）：两处都会判，结论会说两遍；要去掉请人自己改那个文件`)
    } catch {
      /* 没有就不提示 */
    }
  }
  if (target === 'codex')
    out.push(
      'Codex 的项目钩子要人在 Codex 里审过才跑：在项目目录开一次 codex，信任这个项目，并在启动时的钩子审核里批准这两条（钩子内容变了要重审）；旧版 Codex 还要在 ~/.codex/config.toml 的 [features] 打开 hooks = true（旧名 codex_hooks）。本命令不改用户级配置',
    )
  return out
}

export function installHooks(opts: InstallOptions): InstallDoc {
  const env = opts.env ?? process.env
  const target = opts.target ?? 'claude'
  if (target !== 'claude' && target !== 'codex') throw new GateError('usage', `--target 只能是 claude 或 codex：${String(target)}`)
  const modelRoot = resolveModelRoot(opts.root, env)
  const registry = projectDirs(modelRoot, env)
  const ids = [...registry.keys()]
  const project = opts.project ?? env.ARCH_PROJECT ?? (ids.length === 1 ? ids[0] : undefined)
  if (!project) throw new GateError('project', `请指定项目：${ids.join('、')}`)
  if (!ids.includes(project)) throw new GateError('project', `项目不存在：${project}（可选：${ids.join('、')}）`)
  let system: SystemDef = { id: project, name: project } as SystemDef
  try {
    const raw = parseYaml(fs.readFileSync(path.join(registry.get(project)!, 'system.yaml'), 'utf8')) as { system?: SystemDef } | null
    if (raw?.system) system = raw.system
  } catch {
    /* 读不到 system.yaml：下面按没写 repo 报错 */
  }
  const src = resolveSourceRoot(project, system, workspaceRoot(opts.root, env), env, opts.root, modelRoot)
  if (src.status !== 'local' && !opts.dir) throw new GateError('source', `${src.reason}；也可以用 --dir 指定装到哪个项目目录`)
  const sourceRoot = src.status === 'local' ? src.root : path.resolve(opts.dir!)
  const dir = path.resolve(opts.dir ?? gitTop(sourceRoot) ?? sourceRoot)
  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) throw new GateError('usage', `项目目录不存在：${dir}`)
  const rel = path.relative(dir, sourceRoot)
  const sourceRel = rel.startsWith('..') || path.isAbsolute(rel) ? '.' : rel || '.'
  const desk = path.resolve(opts.root)
  const command = hookCommand(desk, project, sourceRel)
  const events: InstallDoc['events'] = [
    { event: 'Stop', command, timeout: STOP_TIMEOUT_S },
    { event: 'UserPromptSubmit', command, timeout: PROMPT_TIMEOUT_S },
  ]
  const file = target === 'claude' ? path.join(dir, '.claude', opts.shared ? 'settings.json' : 'settings.local.json') : path.join(dir, '.codex', 'hooks.json')
  let cfg: HookConfig = {}
  if (fs.existsSync(file)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(file, 'utf8') || '{}') as unknown
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('顶层不是对象')
      cfg = parsed as HookConfig
    } catch (e) {
      throw new GateError('load', `${file} 不是合法的 JSON（${e instanceof Error ? e.message : String(e)}），没有改动；请人先修好它`)
    }
  }
  const merged = mergeHooks(cfg, events)
  const warnings = userLevelWarnings(opts.home ?? env.HOME ?? os.homedir(), target)
  if (src.status !== 'local') warnings.push(`源码根解析不了（${src.reason}），钩子按 --dir 当源码根`)
  if (!opts.dryRun && merged.outcome !== 'unchanged') {
    fs.mkdirSync(path.dirname(file), { recursive: true })
    const tmp = `${file}.tmp-${process.pid}`
    fs.writeFileSync(tmp, `${JSON.stringify(merged.cfg, null, 2)}\n`)
    fs.renameSync(tmp, file)
  }
  return {
    schemaVersion: 1,
    kind: 'arch.install-hooks',
    tool: 'arch 0098/1',
    project,
    generatedAt: (opts.now?.() ?? new Date()).toISOString(),
    target,
    file,
    outcome: merged.outcome,
    dryRun: !!opts.dryRun,
    events,
    sourceRel,
    warnings,
  }
}

export function installText(d: InstallDoc): string {
  const verb = { installed: '已安装', updated: '已更新', unchanged: '已是最新，没有改动' }[d.outcome]
  const lines = [`回合钩子（${d.target}，项目 ${d.project}）${d.dryRun ? '（只预览，没写）' : ''}：${verb}`, `  配置文件 ${d.file}`]
  for (const e of d.events) lines.push(`  ${e.event}（${e.timeout} 秒）：${e.command}`)
  for (const w of d.warnings) lines.push(`  提示：${w}`)
  // 第二十九轮（ADR-0100）：随包发布的技能，本命令不装，提示人复制或链接（agent-interface §15）
  lines.push(
    d.target === 'claude'
      ? '  技能：把 skills/archdeck、skills/arch-say-first 复制或链接到项目的 .claude/skills/'
      : '  技能：把 skills/archdeck/AGENTS.md 贴进项目的 AGENTS.md',
  )
  return lines.join('\n')
}
