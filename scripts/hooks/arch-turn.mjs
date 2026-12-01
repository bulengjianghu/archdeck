#!/usr/bin/env node
// 架构台回合钩子（C6，规格 docs/architecture/agent-interface.md §12；AP-54–AP-58）：智能体一回合结束时，让架构台对本回合的改动做一次只读判定，
// 把结论在下一回合开头交给智能体。不依赖任何外部服务，只依赖 Node（≥ 18）、npm 与 git。由 `npm run arch -- install-hooks` 安装，不用手改。
//
// 两个事件，同一个脚本（Claude Code 与 Codex 的 hooks 同一种写法）：
//   Stop：一回合结束。跑 `npm --prefix <架构台> run -s arch -- turn-check --project <项目> --design auto --text`
//     （约定取唯一一个已认可设计的草图，没有就不带约定，AP-53），把文字结论存成本会话的待回灌，并用 systemMessage 给人看一眼。
//     **任何情况下都不拦**：不输出 decision、永远 exit 0。
//   UserPromptSubmit：下一回合开始时，有待回灌就作为 additionalContext 交给智能体（只交一次），然后删掉。
//     Stop 钩子没有「不拦又让智能体看到」的写法（decision=block 会让它接着干），所以放到下一回合开头交。
//
// 参数（安装时写进命令行）：--desk <架构台包目录> --project <项目 ID> [--source-rel <源码根相对项目目录的路径>]
//   源码根 = ($CLAUDE_PROJECT_DIR 或钩子输入的 cwd) + --source-rel；在 worktree 里开的会话判的就是那个 worktree（AP-56）。
// 静默跳过（不打扰、不报错，只写日志）：架构台目录不在；npm 不在；命令退出码 2（没跑成）或 126 / 127；超时；
//   源码根不是 git 工作树；工作树（HEAD + 改动）和本会话上次判定时一样（不重复回灌同样的话，AP-57）。
// 环境变量：ARCH_TURN_HOME（缺省 ~/.arch-desk/turn，放待回灌、指纹和日志）；ARCH_TURN_DRY_RUN=1 只把要回灌的话打到 stderr、不存。

import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

/** 架构台命令（规格 §12：超时 60 s、截前 4000 字、退出 2 静默） */
export const TURN_CHECK = {
  bin: 'npm',
  args: o => ['--prefix', o.desk, 'run', '-s', 'arch', '--', 'turn-check', '--project', o.project, '--design', 'auto', '--text'],
  /** 没跑成（§0.3 的 2）与命令不在（126 / 127）：静默跳过 */
  skipCodes: [2, 126, 127],
  timeoutMs: 60_000,
  maxChars: 4000,
  sourceRootVar: project =>
    `ARCH_SOURCE_ROOT_${String(project)
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '_')}`,
}

/** 命令行参数：--desk、--project、--source-rel */
export function parseArgs(argv) {
  const o = { desk: '', project: '', sourceRel: '' }
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--desk') o.desk = argv[++i] ?? ''
    else if (argv[i] === '--project') o.project = argv[++i] ?? ''
    else if (argv[i] === '--source-rel') o.sourceRel = argv[++i] ?? ''
  }
  return o
}

export function resolveConf(argv = process.argv.slice(2), env = process.env) {
  const a = parseArgs(argv)
  const home = env.ARCH_TURN_HOME || path.join(env.HOME || homedir(), '.arch-desk', 'turn')
  return { ...a, home, log: path.join(home, 'arch-turn.log'), dry: env.ARCH_TURN_DRY_RUN === '1' }
}

function log(conf, msg) {
  try {
    mkdirSync(conf.home, { recursive: true })
    appendFileSync(conf.log, `${new Date().toISOString()} ${msg}\n`)
  } catch {
    /* 日志写不了也不挡 */
  }
}

const safeId = sid =>
  String(sid)
    .replace(/[^A-Za-z0-9_-]/g, '_')
    .slice(0, 120)
const pendingFile = (conf, sid) => path.join(conf.home, `${safeId(sid)}.txt`)
const stateFile = (conf, sid) => path.join(conf.home, `${safeId(sid)}.state`)

/** 工作树指纹：HEAD + 改动清单（含未跟踪）+ 差异；不是 git 工作树为 null */
export function treePrint(cwd) {
  const g = args => spawnSync('git', args, { cwd, encoding: 'utf8', timeout: 5000 })
  const head = g(['rev-parse', 'HEAD'])
  if (head.status !== 0) return null
  const st = g(['status', '--porcelain=v1', '-z', '--untracked-files=normal'])
  const diff = g(['diff', 'HEAD'])
  return createHash('sha1')
    .update(`${head.stdout}\0${st.stdout ?? ''}\0${diff.stdout ?? ''}`)
    .digest('hex')
}

/** 源码根：钩子所在项目目录（$CLAUDE_PROJECT_DIR，没有时用输入的 cwd）+ --source-rel */
export const sourceRootOf = (conf, input, env = process.env) => path.resolve(env.CLAUDE_PROJECT_DIR || input.cwd || process.cwd(), conf.sourceRel || '.')

/** 跑架构台的 turn-check；返回 { skip, ran } 或 { code, text } */
export function runTurnCheck(conf, cwd) {
  if (!conf.desk || !existsSync(path.join(conf.desk, 'package.json'))) return { skip: `架构台目录（${conf.desk || '没给 --desk'}）下没有 package.json` }
  if (!conf.project) return { skip: '没给 --project' }
  const r = spawnSync(TURN_CHECK.bin, TURN_CHECK.args(conf), {
    cwd,
    encoding: 'utf8',
    timeout: TURN_CHECK.timeoutMs,
    maxBuffer: 4 * 1024 * 1024,
    env: { ...process.env, [TURN_CHECK.sourceRootVar(conf.project)]: cwd },
  })
  if (r.error)
    return {
      ran: r.error.code !== 'ENOENT',
      skip:
        r.error.code === 'ENOENT'
          ? `${TURN_CHECK.bin} 不在`
          : r.error.code === 'ETIMEDOUT'
            ? `超时（${TURN_CHECK.timeoutMs / 1000} 秒）`
            : String(r.error.message),
    }
  if (r.status === null) return { ran: true, skip: `被信号 ${r.signal} 结束` }
  if (TURN_CHECK.skipCodes.includes(r.status))
    return {
      ran: true,
      skip: `退出码 ${r.status}：${
        String(r.stderr || '')
          .trim()
          .split('\n')[0]
          ?.slice(0, 200) ?? ''
      }`,
    }
  const text = String(r.stdout || '').trim()
  return { code: r.status, text: text.length > TURN_CHECK.maxChars ? `${text.slice(0, TURN_CHECK.maxChars - 1)}…` : text }
}

/** 回灌给智能体的那段话（AP-58：不提任何外部系统；改约定要人的原话） */
export const feedbackText = (project, text) =>
  `【架构台 · 上一回合结束时的结构判定】项目 ${project}，只读、只提示，不拦：\n${text}\n——约定外的连线要么撤掉，要么请人说一句、回到起草（design withdraw）改草图；只是提示的不用为它停下。`

/** Stop：判定 → 存待回灌 + 给人一条 systemMessage；返回要写到 stdout 的 JSON（没有为 null） */
export function onStop(conf, input, env = process.env) {
  const sid = input.session_id
  if (!sid) return null
  const cwd = sourceRootOf(conf, input, env)
  const print = treePrint(cwd)
  if (!print) return (log(conf, `跳过 session=${sid}：${cwd} 不是 git 工作树`), null)
  let last = null
  try {
    last = readFileSync(stateFile(conf, sid), 'utf8').trim()
  } catch {
    /* 第一次 */
  }
  if (last === print) return (log(conf, `跳过 session=${sid}：工作树和上次判定时一样`), null)
  const r = runTurnCheck(conf, cwd)
  if ('skip' in r && !r.ran) return (log(conf, `跳过 session=${sid}：${r.skip}`), null)
  // 命令起过（含没跑成）就记下指纹：工作树不变就不再起命令
  try {
    mkdirSync(conf.home, { recursive: true })
    writeFileSync(stateFile(conf, sid), print)
  } catch {
    /* 下次再判一遍而已 */
  }
  if ('skip' in r) return (log(conf, `跳过 session=${sid}：${r.skip}`), null)
  if (!r.text) return (log(conf, `session=${sid}：退出码 ${r.code}，没有提示`), null)
  const fb = feedbackText(conf.project, r.text)
  log(conf, `session=${sid}：退出码 ${r.code}，回灌 ${r.text.length} 字`)
  if (conf.dry) {
    process.stderr.write(`${fb}\n`)
    return null
  }
  mkdirSync(conf.home, { recursive: true })
  writeFileSync(pendingFile(conf, sid), fb)
  return { systemMessage: `架构台判定（下一回合交给智能体）：${r.text.split('\n')[0].slice(0, 200)}` }
}

/** UserPromptSubmit：有待回灌就交给智能体（只交一次） */
export function onPrompt(conf, input) {
  const sid = input.session_id
  if (!sid) return null
  const f = pendingFile(conf, sid)
  let text
  try {
    text = readFileSync(f, 'utf8')
  } catch {
    return null
  }
  rmSync(f, { force: true })
  return text.trim() ? { hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext: text } } : null
}

function main() {
  const conf = resolveConf()
  let input = {}
  try {
    const raw = readFileSync(0, 'utf8')
    input = raw.trim() ? JSON.parse(raw) : {}
  } catch {
    return
  }
  const ev = input.hook_event_name
  const out = ev === 'UserPromptSubmit' ? onPrompt(conf, input) : ev === 'Stop' ? onStop(conf, input) : null
  if (out) process.stdout.write(JSON.stringify(out))
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  // 兜底：架构台命令超时之外再留一点，整体不超过 90 秒（安装时 Stop 的 timeout 写 90）
  const guard = setTimeout(() => process.exit(0), TURN_CHECK.timeoutMs + 20_000)
  guard.unref()
  try {
    main()
  } catch {
    /* 任何情况下都不拦 */
  }
  process.exit(0)
}
