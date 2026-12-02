/**
 * 架构台常驻服务（第二十九轮 r29-perf，O14）：`npm run serve -- <命令> --port <端口>`
 *   up       后台起守护进程（scripts/serve/supervise.mjs）与开发服务器；终端、会话、应用关了都不停；崩了自动拉起；等到健康检查通了才返回
 *   down     停掉（只停本包目录用 up 起的那个端口；别人的服务——如 5800 正式服务——没有本包的状态文件，拒绝动它）
 *   restart  down 再 up
 *   status   列出本包目录起的全部常驻服务：端口、pid、起了几次、健康
 *   logs     打印日志末尾（-n 行数，缺省 60）
 * 保留端口（缺省 5800、7331，正式服务）一概不起、不停。
 *   plist    打印一份 launchd 的 LaunchAgent（登录自启、退出拉起）；只打印，要用由人自己放进 ~/Library/LaunchAgents
 * 环境：在 worktree 里没设 ARCH_WORKSPACE_ROOT 时推到主检出所在目录（同 G23 的做法），ARCH_SOURCE_ROOT_H5P_ARCH_DESK 缺省为本包目录（CLAUDE.md §4）；
 *   其余环境变量（ARCH_SOURCE_ROOT_*、GIX_URL、代理等）原样带给服务。端口也可用 ARCH_SERVE_PORT 给。
 * 运行目录（状态与日志）：ARCH_SERVE_DIR，缺省 node_modules/.cache/h5p-arch-desk/serve。
 */
import { execFileSync, spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const pkg = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const dir = path.resolve(process.env.ARCH_SERVE_DIR ?? path.join(pkg, 'node_modules/.cache/h5p-arch-desk/serve'))
const argv = process.argv.slice(2).filter(a => a !== '--')
const cmd = argv[0]
const opt = (k, d) => {
  const i = argv.findIndex(a => a === `--${k}` || (k.length === 1 && a === `-${k}`))
  return i > 0 ? argv[i + 1] : d
}
const port = Number(opt('port', process.env.ARCH_SERVE_PORT ?? 0))
const host = opt('host', '127.0.0.1')
const stateOf = p => {
  try {
    return JSON.parse(fs.readFileSync(path.join(dir, `${p}.json`), 'utf8'))
  } catch {
    return null
  }
}
const alive = pid => {
  if (!pid) return false
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}
const sleep = ms => new Promise(r => setTimeout(r, ms))
async function health(p, h = host, timeout = 3000) {
  const ctl = new AbortController()
  const t = setTimeout(() => ctl.abort(), timeout)
  try {
    const res = await fetch(`http://${h}:${p}/__arch/health`, { signal: ctl.signal })
    return res.ok ? await res.json() : { ok: false, status: res.status }
  } catch (e) {
    return { ok: false, error: e.name === 'AbortError' ? `${timeout / 1000} s 没有回应` : (e.cause?.code ?? e.message) }
  } finally {
    clearTimeout(t)
  }
}
const listening = p => {
  try {
    return execFileSync('lsof', ['-tiTCP:' + p, '-sTCP:LISTEN'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim().length > 0
  } catch {
    return false
  }
}

/** 同 scripts/workspace.ts 的 deriveWorkspaceRoot（G23）：链接的 worktree 里取主检出所在目录 */
function deriveWorkspaceRoot() {
  try {
    const git = args => execFileSync('git', args, { cwd: pkg, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
    const top = path.resolve(pkg, git(['rev-parse', '--show-toplevel']))
    const mainTop = path.dirname(path.resolve(pkg, git(['rev-parse', '--git-common-dir'])))
    return mainTop === top ? null : path.dirname(mainTop)
  } catch {
    return null
  }
}

function serveEnv() {
  const env = { ...process.env }
  if (!env.ARCH_WORKSPACE_ROOT) {
    const derived = deriveWorkspaceRoot()
    if (derived) env.ARCH_WORKSPACE_ROOT = derived
  }
  env.ARCH_SOURCE_ROOT_H5P_ARCH_DESK ??= pkg
  return env
}

/** 保留端口：正式服务（5800 架构台、7331 GIX）由 .gix-live/ 的脚本管，这里一概不起、不停；ARCH_SERVE_RESERVED 可改（逗号分隔） */
const RESERVED = (process.env.ARCH_SERVE_RESERVED ?? '5800,7331').split(',').map(Number).filter(Boolean)

function needPort() {
  if (!port) {
    console.error('要给端口：--port <端口>（或 ARCH_SERVE_PORT）')
    process.exit(2)
  }
  if (RESERVED.includes(port)) {
    console.error(`${port} 是保留端口（正式服务），这个脚本不起也不停它；换个端口，或改 ARCH_SERVE_RESERVED`)
    process.exit(2)
  }
}

async function up() {
  needPort()
  const st = stateOf(port)
  if (st && alive(st.supervisor)) {
    console.log(`${port} 已在常驻（守护 pid ${st.supervisor}）：http://${st.host}:${port}/`)
    return
  }
  if (listening(port)) {
    const h = await health(port)
    console.error(
      h.root && path.resolve(h.root) === pkg
        ? `${port} 上已有本包起的服务，但不是常驻的（终端里前台起的？）——先停掉它再 up`
        : `${port} 被别的服务占着${h.root ? `（${h.root}）` : ''}，换个端口`,
    )
    process.exit(1)
  }
  fs.mkdirSync(dir, { recursive: true })
  const env = serveEnv()
  const sup = spawn(process.execPath, [path.join(pkg, 'scripts/serve/supervise.mjs'), '--port', String(port), '--host', host, '--dir', dir], {
    cwd: pkg,
    env,
    detached: true,
    stdio: 'ignore',
  })
  sup.unref()
  const t0 = Date.now()
  while (Date.now() - t0 < 90_000) {
    await sleep(500)
    const h = await health(port)
    if (h.ok) {
      console.log(`常驻服务已起：http://${host}:${port}/   （守护 pid ${sup.pid}，${((Date.now() - t0) / 1000).toFixed(1)} s）`)
      console.log(`  ARCH_WORKSPACE_ROOT=${env.ARCH_WORKSPACE_ROOT ?? '（缺省：本包往上三级）'}`)
      console.log(`  日志：${path.join(dir, `${port}.log`)}；停：npm run serve -- down --port ${port}`)
      return
    }
    if (!alive(sup.pid)) break
  }
  console.error(`没起来，看日志：${path.join(dir, `${port}.log`)}`)
  process.exit(1)
}

async function down() {
  needPort()
  const st = stateOf(port)
  if (!st || !alive(st.supervisor)) {
    fs.rmSync(path.join(dir, `${port}.json`), { force: true })
    console.log(`${port} 没有本包起的常驻服务${listening(port) ? '（端口上有别的服务，不动它）' : ''}`)
    return
  }
  process.kill(st.supervisor, 'SIGTERM')
  for (let i = 0; i < 40 && alive(st.supervisor); i++) await sleep(250)
  if (alive(st.supervisor)) process.kill(st.supervisor, 'SIGKILL')
  if (st.child && alive(st.child)) process.kill(st.child, 'SIGKILL')
  console.log(`停了 ${port}`)
}

async function status() {
  const ports = fs.existsSync(dir)
    ? fs
        .readdirSync(dir)
        .filter(f => /^\d+\.json$/.test(f))
        .map(f => Number(f.slice(0, -5)))
    : []
  if (!ports.length) return console.log('本包目录没有常驻服务')
  for (const p of ports.sort()) {
    const st = stateOf(p)
    if (!st) continue
    const h = alive(st.supervisor) ? await health(p, st.host) : { ok: false, error: '守护进程不在' }
    console.log(
      `${p}  ${h.ok ? '健康' : `不通（${h.error ?? h.status}）`}  守护 ${st.supervisor}${alive(st.supervisor) ? '' : '（已退出）'}  服务 ${st.child ?? '—'}  ` +
        `重起 ${st.restarts} 次  起于 ${st.startedAt}${h.ok ? `  已跑 ${h.uptimeSec} s` : ''}`,
    )
  }
}

function logs() {
  needPort()
  const f = path.join(dir, `${port}.log`)
  if (!fs.existsSync(f)) return console.log(`没有日志：${f}`)
  const n = Number(opt('n', 60))
  console.log(
    fs
      .readFileSync(f, 'utf8')
      .split('\n')
      .slice(-n - 1)
      .join('\n'),
  )
}

function plist() {
  needPort()
  const env = serveEnv()
  const keep = Object.entries(env).filter(([k]) => /^(ARCH_|GIX_|HTTPS?_PROXY$|NO_PROXY$|PATH$)/.test(k))
  const label = `local.h5p-arch-desk.${port}`
  const x = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
  console.log(`<?xml version="1.0" encoding="UTF-8"?>
<!-- 放到 ~/Library/LaunchAgents/${label}.plist 后：launchctl load -w 那个文件。launchd 自己拉起，所以直接起 vite，不经守护进程 -->
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>${label}</string>
  <key>WorkingDirectory</key><string>${x(pkg)}</string>
  <key>ProgramArguments</key><array>
    <string>${x(process.execPath)}</string><string>${x(path.join(pkg, 'node_modules/vite/bin/vite.js'))}</string>
    <string>--host</string><string>${x(host)}</string><string>--port</string><string>${port}</string><string>--strictPort</string>
  </array>
  <key>EnvironmentVariables</key><dict>
${keep.map(([k, v]) => `    <key>${k}</key><string>${x(v)}</string>`).join('\n')}
  </dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ThrottleInterval</key><integer>5</integer>
  <key>StandardOutPath</key><string>${x(path.join(dir, `${port}.log`))}</string>
  <key>StandardErrorPath</key><string>${x(path.join(dir, `${port}.log`))}</string>
</dict></plist>`)
}

const cmds = { up, down, restart: async () => (await down(), await up()), status, logs, plist }
if (!cmds[cmd]) {
  console.error('用法：npm run serve -- up|down|restart|status|logs|plist --port <端口> [--host 127.0.0.1] [-n 行数]')
  process.exit(2)
}
await cmds[cmd]()
