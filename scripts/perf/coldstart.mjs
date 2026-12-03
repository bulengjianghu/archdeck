/**
 * 冷启动量测（第二十九轮 r29-perf，O17）：起一个全新的开发服务器，用本机 Chrome 打开项目，记各阶段时间。
 * 用法：node scripts/perf/coldstart.mjs <端口> <项目> [--via-list] [--wipe-deps] [--keep]
 *   --via-list：先开项目列表再点「打开 →」（人常走的路）；缺省直接开深链 #/p/<项目>
 *   --wipe-deps：先删 node_modules/.vite（依赖预构建缓存），量真正的冷启动
 * 环境变量照 CLAUDE.md §4 带（ARCH_WORKSPACE_ROOT、ARCH_SOURCE_ROOT_*）。只读，不写 model/。
 */
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

const pkg = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const [port, project, ...flags] = process.argv.slice(2)
const has = f => flags.includes(f)
if (!port || !project) {
  console.error('用法：node scripts/perf/coldstart.mjs <端口> <项目> [--via-list] [--wipe-deps] [--keep]')
  process.exit(2)
}
if (has('--wipe-deps')) fs.rmSync(path.join(pkg, 'node_modules/.vite'), { recursive: true, force: true })

const t0 = Date.now()
const ms = () => Date.now() - t0
const marks = []
const mark = (name, extra = '') => {
  marks.push({ name, at: ms(), extra })
  console.log(`${String(ms()).padStart(6)} ms  ${name}${extra ? '  ' + extra : ''}`)
}

const vite = spawn('npx', ['vite', '--host', '127.0.0.1', '--port', port, '--strictPort'], { cwd: pkg, env: process.env, stdio: ['ignore', 'pipe', 'pipe'] })
let log = ''
const ready = new Promise((res, rej) => {
  const on = b => {
    log += b.toString()
    if (/Local:/.test(log)) res()
  }
  vite.stdout.on('data', on)
  vite.stderr.on('data', on)
  vite.on('exit', c => rej(new Error(`vite 退出 ${c}\n${log}`)))
})
await ready
mark('服务就绪（vite 打印 Local）')

const browser = await chromium.launch({ channel: 'chrome' })
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
const reqs = new Map()
page.on('request', r => reqs.set(r, { url: r.url().replace(`http://127.0.0.1:${port}`, ''), start: ms() }))
page.on('requestfinished', r => {
  const e = reqs.get(r)
  if (e) e.end = ms()
})
const base = `http://127.0.0.1:${port}/`
try {
  if (has('--via-list')) {
    await page.goto(base)
    const row = page.locator(`.project-row[data-project="${project}"]`)
    await row.waitFor({ timeout: 120_000 })
    mark('项目列表出现')
    await row.getByText('打开').click()
    mark('点「打开 →」')
  } else {
    await page.goto(`${base}#/p/${encodeURIComponent(project)}`)
    mark('页面 load')
  }
  await page.locator('.vue-flow__node').first().waitFor({ state: 'visible', timeout: 180_000 })
  mark('首屏：画布出现节点')
  await page.locator('.canvas[data-facts="ready"]').first().waitFor({ state: 'attached', timeout: 180_000 })
  mark('代码事实到齐（data-facts=ready）')
} catch (e) {
  mark('失败', String(e).split('\n')[0])
}
const rows = [...reqs.values()].filter(r => /\.json|projects|\/source\/|\/models\//.test(r.url) || r.end - r.start > 1000)
rows.sort((a, b) => a.start - b.start)
console.log('\n请求（开始 → 结束，ms）：')
for (const r of rows)
  console.log(
    `${String(r.start).padStart(6)} → ${String(r.end ?? '…').padStart(6)}  ${r.end ? String(r.end - r.start).padStart(6) : '     ?'}  ${r.url.slice(0, 110)}`,
  )
const viteReqs = [...reqs.values()].filter(r => !/\.json/.test(r.url))
console.log(`\n其余请求 ${viteReqs.length} 个（模块、依赖），最后一个结束于 ${Math.max(...viteReqs.map(r => r.end ?? 0))} ms`)
const out = process.env.PERF_OUT
if (out) fs.writeFileSync(out, JSON.stringify({ project, flags, marks, requests: rows }, null, 2))
const opt = log.split('\n').filter(l => /optimi|reload|error/i.test(l))
if (opt.length) console.log('\nvite 日志（依赖预构建 / 重载 / 错误）：\n' + opt.join('\n'))
await browser.close()
if (!has('--keep')) vite.kill('SIGTERM')
