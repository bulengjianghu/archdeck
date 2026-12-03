/**
 * 架构台服务的守护进程（第二十九轮 r29-perf，O14）：由 `npm run serve -- up` 在后台起，不直接调用。
 * - 起一个开发服务器（vite，--strictPort），崩了就按退避（1 s → 2 s → … → 30 s，稳定跑满 60 s 后归零）重新拉起；
 * - 每 20 s 查一次健康（GET /__arch/health，10 s 超时），连续 3 次不通（约一分钟以上没响应，冷启动算代码事实不会这么久）就杀掉重起；
 * - 改了 vite.config、vite/ 下的插件时 vite 在进程内自己重启，端口不变、进程不退，守护不插手；页面经推送通道重连后自己刷新，地址栏（项目、视图）不变；
 * - 状态写 <运行目录>/<端口>.json（守护 pid、服务 pid、起了几次、最近一次健康），日志追加到 <运行目录>/<端口>.log（超过 20 MB 轮转一份 .1）；
 * - 收到 SIGTERM / SIGINT：先停服务再退出，删掉状态文件。
 * 参数：--port <端口> --host <地址> --dir <运行目录>；环境变量原样传给服务（ARCH_WORKSPACE_ROOT 等由 desk.mjs 推导好）。
 */
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const pkg = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const arg = (k, d) => {
  const i = process.argv.indexOf(`--${k}`)
  return i > 0 ? process.argv[i + 1] : d
}
const port = Number(arg('port'))
const host = arg('host', '127.0.0.1')
const dir = arg('dir')
if (!port || !dir) {
  console.error('supervise.mjs 由 desk.mjs 调用：--port <端口> --dir <运行目录> [--host <地址>]')
  process.exit(2)
}
const HEALTH_EVERY = Number(process.env.ARCH_SERVE_HEALTH_MS ?? 20_000)
const HEALTH_TIMEOUT = 10_000
const HEALTH_FAILS = 3
const LOG_MAX = 20 * 1024 * 1024
const stateFile = path.join(dir, `${port}.json`)
const logFile = path.join(dir, `${port}.log`)
fs.mkdirSync(dir, { recursive: true })

const state = { supervisor: process.pid, child: null, port, host, pkg, startedAt: new Date().toISOString(), restarts: 0, lastExit: null, lastHealth: null }
const save = () => fs.writeFileSync(stateFile, JSON.stringify(state, null, 2))
const say = line => {
  try {
    if (fs.existsSync(logFile) && fs.statSync(logFile).size > LOG_MAX) fs.renameSync(logFile, `${logFile}.1`)
    fs.appendFileSync(logFile, `[守护 ${new Date().toISOString()}] ${line}\n`)
  } catch {
    /* 日志写不进去不影响服务 */
  }
}

let child = null
let stopping = false
let backoff = 1000
let fails = 0
let upSince = 0

function start() {
  const out = fs.openSync(logFile, 'a')
  child = spawn(process.execPath, [path.join(pkg, 'node_modules/vite/bin/vite.js'), '--host', host, '--port', String(port), '--strictPort'], {
    cwd: pkg,
    env: process.env,
    stdio: ['ignore', out, out],
  })
  fs.closeSync(out)
  upSince = Date.now()
  fails = 0
  state.child = child.pid
  save()
  say(`起服务 pid ${child.pid}（第 ${state.restarts + 1} 次）`)
  child.on('exit', (code, signal) => {
    state.lastExit = { at: new Date().toISOString(), code, signal }
    state.child = null
    save()
    if (stopping) return
    // 稳定跑过一分钟的崩溃从 1 s 重新退避；起不来（端口被占等）越等越久，最多 30 s
    if (Date.now() - upSince > 60_000) backoff = 1000
    say(`服务退出（code ${code}，signal ${signal}），${backoff / 1000} s 后重起`)
    state.restarts++
    setTimeout(() => !stopping && start(), backoff)
    backoff = Math.min(backoff * 2, 30_000)
  })
}

let checking = false
async function health() {
  // 一次只查一个；查的过程中服务换了（重起）就丢掉这次结果
  if (!child || stopping || checking) return
  checking = true
  const me = child
  try {
    await check(me)
  } finally {
    checking = false
  }
}

async function check(me) {
  const ctl = new AbortController()
  const t = setTimeout(() => ctl.abort(), HEALTH_TIMEOUT)
  let ok = false
  try {
    const res = await fetch(`http://${host}:${port}/__arch/health`, { signal: ctl.signal })
    ok = res.ok && path.resolve((await res.json()).root ?? '') === pkg
  } catch {
    ok = false
  } finally {
    clearTimeout(t)
  }
  if (me !== child) return
  state.lastHealth = { at: new Date().toISOString(), ok }
  save()
  // 刚起的一分钟内不算（依赖预构建、首个请求）
  if (ok || Date.now() - upSince < 60_000) return void (fails = ok ? 0 : fails)
  fails++
  say(`健康检查不通（连续 ${fails} 次）`)
  if (fails >= HEALTH_FAILS) {
    say('服务无响应，杀掉重起')
    fails = 0
    me.kill('SIGKILL')
  }
}

function stop(sig) {
  if (stopping) return
  stopping = true
  say(`收到 ${sig}，停服务`)
  const done = () => {
    try {
      fs.rmSync(stateFile, { force: true })
    } catch {
      /* 忽略 */
    }
    process.exit(0)
  }
  if (!child) return done()
  child.once('exit', done)
  child.kill('SIGTERM')
  setTimeout(() => child?.kill('SIGKILL'), 5000).unref()
}

process.on('SIGTERM', () => stop('SIGTERM'))
process.on('SIGINT', () => stop('SIGINT'))
process.on('SIGHUP', () => say('收到 SIGHUP（终端关了），继续运行'))
start()
setInterval(() => void health(), HEALTH_EVERY)
