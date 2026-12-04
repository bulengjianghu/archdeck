/**
 * 命令行校验架构描述：
 *   npm run lint:model                 校验全部项目（主模型根下 + 工作区扫描，vite/modelProjects.ts）
 *   npm run lint:model -- <项目目录>   只校验指定目录
 * 项目下的设计版本（designs/<设计>/<轮次>/，ADR-0002）逐轮一并校验，design.yaml 的问题按 error 计；设计的草图（sketches/*.yaml）按草图版本校验，并逐张两级校验（DV-10、X14）。
 * 当前版本附带源码归属警告（G9：未归属、归属冲突、entry 不存在）与架构治理（K、U、Y）：
 * 基线外的新增违规、环度上升为 error（U8，棘轮），其余为 warning；读不到源码为 error（G1，源码在本地是前提）；设计版本不对应代码，不报。
 * 基线记了线的清晰度（L30）时量当前版本的计数，比基线变差为 warning clarity.grew、变好为 info clarity.fell（L53，人 arch baseline 推进）。
 * 当前版本另比对人拥有文件的指纹（X6）：登记后被改动为 error owned.changed，未登记为 warning。
 * 活动草图的核验（X4）：持久草图对每个版本、已定稿设计的草图对当前版本、设计的草图对本设计各轮；偏差按严重度报出（已认可的不报）。
 * 有 error 时退出码为 1；只有 warning 时为 0。
 */
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { lintText, runLintModel } from '../vite/lintModel'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const argv = process.argv.slice(2).filter(a => a !== '--')
const asJson = argv.includes('--json')
const pi = argv.indexOf('--project')
const project = pi >= 0 ? argv[pi + 1] : undefined
const dir = argv.find((a, k) => !a.startsWith('--') && !(pi >= 0 && k === pi + 1))
// T6 N9（AP-42）：与 MCP lint_model 同一个函数；--json 时只出一份 JSON
const doc = runLintModel({ root, ...(dir ? { dir } : {}), ...(project ? { project } : {}) })
const code = doc.fatal || doc.errors > 0 ? 1 : 0
// 管道上的大段输出：等写完再退出（process.exit 会截断还没冲出去的 stdout）
const done = () => process.exit(code)
if (asJson) process.stdout.write(`${JSON.stringify(doc, null, 2)}\n`, done)
else {
  const t = lintText(doc)
  for (const l of t.err) console.error(l)
  process.stdout.write(t.out.length ? `${t.out.join('\n')}\n` : '', done)
}
