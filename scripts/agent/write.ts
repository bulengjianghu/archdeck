/**
 * C1 写命令的出口（agent-interface §0、§3、§7）：命令行（scripts/arch.ts）与 MCP（scripts/arch-mcp.ts）调同一个函数 runAgentCommand，
 * 同一份 JSON（AP-1，generatedAt 除外逐字节相同）、同一套退出码（AP-4：0 全落 / 1 有没落的 / 2 没跑成）。
 * 只做参数整理与项目推出，写都在 vite/write/。
 */
import fs from 'node:fs'
import path from 'node:path'
import { locateAll, moduleName, type ModelIndex, type SketchSet } from '../../src/model'
import { SCHEMA_VERSION, TOOL_NAME, type ErrorCode, type UndescribedHint, type WriteResult } from '../../src/model'
import {
  WriteFailure,
  archive,
  early,
  handoff,
  newDesign,
  setGoal,
  setRole,
  setStatus,
  writeExplainer,
  writeNotes,
  writeSketches,
  writeDescription,
  type DescribeFileInput,
  type WriteCtx,
} from '../../vite/write'
import { ServiceError, type ArchService } from './service'

export type Via = 'cli' | 'mcp'
export type Input = Record<string, unknown>

/** 一次命令的产出：stdout 的那一份 JSON（文档）、给人读的几行与退出码 */
export interface CommandOut {
  doc: Record<string, unknown>
  text: string
  exit: 0 | 1 | 2
}

export const docHead = (kind: string, project: string) => ({
  schemaVersion: SCHEMA_VERSION,
  kind,
  tool: TOOL_NAME,
  project,
  generatedAt: new Date().toISOString(),
})

/** AP-4：没跑成的文档 */
export function errorOut(kind: string, code: ErrorCode, message: string, hint?: string): CommandOut {
  return {
    doc: { schemaVersion: SCHEMA_VERSION, kind, error: { code, message, ...(hint ? { hint } : {}) } },
    text: `没跑成（${code}）：${message}${hint ? `\n${hint}` : ''}`,
    exit: 2,
  }
}

/** 序列化：命令行 --json 与 MCP 文本同一个函数 */
export const docJson = (doc: unknown) => JSON.stringify(doc, null, 2)

const s = (x: unknown): string | undefined => (typeof x === 'string' && x.trim() ? x : undefined)
const need = (i: Input, k: string, usage: string): string => {
  const v = s(i[k])
  if (!v) throw new WriteFailure('usage', `缺少 ${k}：${usage}`)
  return v
}

/** 相对路径按调用方工作目录（AP-15） */
export const callerFile = (p: string) => path.resolve(process.env.INIT_CWD ?? process.cwd(), p)
function readArg(file: string): string {
  try {
    return fs.readFileSync(callerFile(file), 'utf8')
  } catch (e) {
    throw new WriteFailure('usage', `读不到文件 ${file}：${(e as Error).message}`)
  }
}
function json(text: string, what: string): unknown {
  try {
    return JSON.parse(text)
  } catch (e) {
    throw new WriteFailure('usage', `${what} 不是合法的 JSON：${(e as Error).message}`)
  }
}

/** 写结果的人话几行 */
function writeText(r: WriteResult & { link?: { url: string | null; path: string } }): string {
  const lines = [
    `${r.outcome === 'applied' ? '✓' : r.outcome === 'partial' ? '△' : '✗'} ${r.summary}${r.write.seq != null ? `（设计版本 ${r.write.seq}）` : ''}`,
  ]
  for (const x of r.rejected) lines.push(`  第 ${x.op + 1} 项 ${x.kind}${x.target ? ` ${x.target}` : ''} 没落（${x.code}）：${x.message}`)
  for (const h of r.hints.undescribed ?? []) lines.push(`  代码里有、草图里没有：${h.from.name} → ${h.to.name}（${h.evidence}）`)
  if (r.hints.note) lines.push(`  ${r.hints.note}`)
  if (r.link) lines.push(`  看图：${r.link.url ?? r.link.path}`)
  if (r.decision) lines.push(`  决定记录 ${r.decision.id}`)
  return lines.join('\n')
}

/**
 * AP-10：本设计各张草图的层上，代码事实里有、草图里没有的模块对。
 * TS-14（T6 N5，议）：给了 scope 时只列本设计涉及的层——有改动项的那几张草图上、至少一端与改动到的模块同支（相同、祖先或后代）的模块对；
 * 层上与这次改动无关的旧关系不列
 */
export function undescribedPairs(
  index: ModelIndex,
  moduleDeps: Iterable<{ from: string; to: string }>,
  design: string,
  sketches: SketchSet,
  scope?: { mounts: ReadonlySet<string>; touched: ReadonlySet<string> },
): UndescribedHint[] {
  const out = new Map<string, UndescribedHint>()
  const under = (x: string, m: string) => x === m || x.startsWith(`${m}.`) || m.startsWith(`${x}.`)
  const near = (x: string) => !scope || [...scope.touched].some(t => under(x, t))
  for (const [mount, def] of Object.entries(sketches)) {
    if (scope && !scope.mounts.has(mount)) continue
    const ids = locateAll(def).map(m => m.id)
    if (!ids.length) continue
    const owner = (m: string) => ids.filter(x => m === x || m.startsWith(`${x}.`)).sort((a, b) => b.length - a.length)[0]
    const rels = def.relations ?? []
    for (const d of moduleDeps) {
      const f = owner(d.from)
      const t = owner(d.to)
      if (!f || !t || f === t || under(f, t)) continue
      if (!near(f) && !near(t)) continue
      if (rels.some(r => under(r.from, f) && under(r.to, t))) continue
      const key = `${f}->${t}`
      if (!out.has(key))
        out.set(key, { from: { id: f, name: moduleName(index, f) }, to: { id: t, name: moduleName(index, t) }, evidence: `d:${f}->${t}@design:${design}` })
    }
  }
  return [...out.values()].sort((a, b) => a.evidence.localeCompare(b.evidence))
}

/** C1 的命令名（CLI 的 kind 后缀，同 MCP 工具名换下划线） */
export const WRITE_COMMANDS = [
  'design.new',
  'sketch.write',
  'explainer.write',
  'design.note',
  'design.goal',
  'design.withdraw',
  'design.abandon',
  'design.handoff',
  'role.set',
  'sketch.early',
  'sketch.archive',
  'describe.write',
] as const
export type WriteCommand = (typeof WRITE_COMMANDS)[number]

/** 一个写命令：input 为整理好的参数（命令行从 flags 来、MCP 从入参来，键同 MCP 入参） */
export async function runWriteCommand(svc: ArchService, cmd: WriteCommand, i: Input, via: Via): Promise<CommandOut> {
  const kind = `arch.${cmd}`
  let project = s(i.project) ?? ''
  try {
    const design = s(i.design) ?? (cmd === 'design.new' ? undefined : undefined)
    const w = svc.writeContext(s(i.project), cmd === 'design.new' ? undefined : design, s(i.module))
    project = w.project
    const ctx: WriteCtx = {
      modelRoot: w.modelRoot,
      project,
      root: w.root,
      actor: { kind: 'agent', via, name: s(i.by) ?? 'agent' },
      ...(typeof i.said === 'string' ? { said: i.said } : {}),
      ...(Array.isArray(i.argv) ? { argv: i.argv as string[] } : {}),
    }
    const D = () => need(i, 'design', '--design <设计>')
    let r: WriteResult
    switch (cmd) {
      case 'design.new':
        r = await newDesign(ctx, {
          id: need(i, 'id', '--id <设计 ID>'),
          name: need(i, 'name', '--name <名称>'),
          ...(s(i.goal) ? { goal: s(i.goal) } : {}),
          ...(s(i.mount) ? { mount: s(i.mount) } : {}),
          ...(i.lifetime === 'persistent' || i.lifetime === 'until-implemented' ? { lifetime: i.lifetime } : {}),
          ...(s(i.supersedes) ? { supersedes: s(i.supersedes) } : {}),
        })
        break
      case 'sketch.write': {
        const expect = typeof i.expect === 'object' && i.expect ? (i.expect as Record<string, string>) : undefined
        const sketches = s(i.yaml)
          ? [{ mount: need(i, 'sketch', '--sketch <挂载点>'), yaml: s(i.yaml)!, ...(typeof i.expect === 'string' ? { expect: i.expect } : {}) }]
          : undefined
        const ops = Array.isArray(i.ops) ? i.ops : undefined
        const withdraw = Array.isArray(i.withdraw) ? (i.withdraw as number[]) : undefined
        r = await writeSketches(
          ctx,
          D(),
          { ...(sketches ? { sketches } : {}), ...(ops ? { ops } : {}), ...(withdraw ? { withdraw } : {}), ...(expect ? { expect } : {}) },
          {
            undescribed: (d, set, scope) => {
              try {
                const l = w.facts()
                return { pairs: undescribedPairs(l.index, l.report.moduleDeps.values(), d, set, scope) }
              } catch (e) {
                return { note: `没有代码事实：${e instanceof Error ? e.message : String(e)}` }
              }
            },
          },
        )
        break
      }
      case 'explainer.write':
        r = await writeExplainer(ctx, {
          module: need(i, 'module', '--module <模块 ID>'),
          html: need(i, 'html', '--file <图解.html>'),
          ...(design ? { design } : {}),
          ...(s(i.notes) ? { notes: s(i.notes) } : {}),
        })
        break
      case 'design.note':
        r = await writeNotes(ctx, D(), Array.isArray(i.ops) ? i.ops : [])
        break
      case 'design.goal':
        r = await setGoal(ctx, D(), need(i, 'text', '--text <目标>'))
        break
      case 'design.withdraw':
      case 'design.abandon':
        r = await setStatus(ctx, D(), { action: cmd === 'design.withdraw' ? 'withdraw' : 'abandon' })
        break
      case 'design.handoff': {
        const add = s(i.add)
          ? [
              {
                text: s(i.add)!,
                ...(s(i.module) ? { module: s(i.module) } : {}),
                ...(s(i.file) ? { file: s(i.file) } : {}),
                ...(s(i.command) ? { command: s(i.command) } : {}),
                ...(i.afterMerge === true ? { after: 'merge' as const } : {}),
              },
            ]
          : undefined
        const close = s(i.close)
          ? [
              {
                id: s(i.close)!,
                outcome: (i.outcome === 'dropped' ? 'dropped' : i.outcome === 'done' ? 'done' : String(i.outcome ?? '')) as 'done' | 'dropped',
              },
            ]
          : undefined
        r = await handoff(ctx, D(), { ...(add ? { add } : {}), ...(close ? { close } : {}) })
        break
      }
      case 'role.set':
        r = await setRole(ctx, { module: need(i, 'module', '--module <模块 ID>'), role: need(i, 'role', '--role core|shared|bus|port|adapter|none') as 'none' })
        break
      case 'sketch.early': {
        const action = i.action === 'apply' || i.action === 'revert' ? i.action : 'preview'
        r = await early(ctx, D(), { action })
        break
      }
      case 'sketch.archive':
        r = await archive(ctx, D(), { preview: i.preview === true }, w.archiveOpts)
        break
      case 'describe.write': {
        // AP-37：files 为 { path, yaml?, delete?, expect? } 的数组；单个文件也可给 path + yaml
        const raw = Array.isArray(i.files) ? i.files : s(i.path) ? [{ path: i.path, yaml: i.yaml, delete: i.delete, expect: i.expect }] : []
        const files: DescribeFileInput[] = raw.map(x => {
          const o = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>
          return {
            path: String(o.path ?? ''),
            ...(typeof o.yaml === 'string' ? { yaml: o.yaml } : {}),
            ...(o.delete === true ? { delete: true } : {}),
            ...(typeof o.expect === 'string' ? { expect: o.expect } : {}),
          }
        })
        r = await writeDescription(ctx, { ...(design ? { design } : {}), files, ...(s(i.sourceCommit) ? { sourceCommit: s(i.sourceCommit) } : {}) })
        break
      }
    }
    w.invalidate()
    return { doc: { ...docHead(kind, project), ...r }, text: writeText(r), exit: r.outcome === 'applied' ? 0 : 1 }
  } catch (e) {
    if (e instanceof WriteFailure) return errorOut(kind, e.code, e.message, e.hint)
    if (e instanceof ServiceError) return errorOut(kind, /设计/.test(e.message) ? 'design' : 'project', e.message)
    throw e
  }
}

/** 命令行 flags → 输入（键同 MCP 入参）；文件类参数在这里读 */
export function cliInput(cmd: WriteCommand, flags: ReadonlyMap<string, string | true>, rest: readonly string[], argv: readonly string[]): Input {
  const f = (k: string) => (typeof flags.get(k) === 'string' ? (flags.get(k) as string) : undefined)
  const i: Input = { argv: [...argv] }
  for (const k of [
    'project',
    'design',
    'id',
    'name',
    'goal',
    'mount',
    'lifetime',
    'supersedes',
    'said',
    'by',
    'sketch',
    'module',
    'text',
    'add',
    'command',
    'close',
    'outcome',
    'role',
  ])
    if (f(k) !== undefined) i[k] = f(k)
  if (!i.design && (cmd.startsWith('sketch.') || cmd.startsWith('design.')) && cmd !== 'design.new' && rest[0]) i.design = rest[0]
  if (cmd === 'sketch.write') {
    if (f('file')) i.yaml = readArg(f('file')!)
    if (f('ops')) {
      const body = json(readArg(f('ops')!), '--ops') as { ops?: unknown; withdraw?: unknown } | unknown[]
      if (Array.isArray(body)) i.ops = body
      else {
        if (body && Array.isArray(body.ops)) i.ops = body.ops
        if (body && Array.isArray(body.withdraw)) i.withdraw = body.withdraw
      }
    }
    if (f('expect')) i.expect = f('expect')
    if (f('expect-json')) i.expect = json(f('expect-json')!, '--expect-json')
  }
  if (cmd === 'design.note' && f('ops')) {
    const body = json(readArg(f('ops')!), '--ops') as { ops?: unknown } | unknown[]
    i.ops = Array.isArray(body) ? body : body && Array.isArray(body.ops) ? body.ops : []
  }
  if (cmd === 'explainer.write') {
    if (f('file')) i.html = readArg(f('file')!)
    if (f('notes')) i.notes = readArg(f('notes')!)
  }
  if (cmd === 'design.handoff') {
    if (flags.has('after-merge')) i.afterMerge = true
    if (f('file')) i.file = f('file')
  }
  if (cmd === 'describe.write') {
    // --path <描述里的路径> --file <本地文件> | --delete；多个文件 --files <JSON：[{ path, file | yaml, delete?, expect? }]>
    if (f('path')) i.path = f('path')
    if (f('file')) i.yaml = readArg(f('file')!)
    if (flags.has('delete')) i.delete = true
    if (f('expect')) i.expect = f('expect')
    if (f('source-commit')) i.sourceCommit = f('source-commit')
    if (f('files')) {
      const body = json(readArg(f('files')!), '--files') as { files?: unknown; sourceCommit?: unknown } | unknown[]
      const list = Array.isArray(body) ? body : body && Array.isArray(body.files) ? body.files : []
      i.files = list.map(x => {
        const o = { ...((x && typeof x === 'object' ? x : {}) as Record<string, unknown>) }
        if (typeof o.file === 'string' && typeof o.yaml !== 'string') o.yaml = readArg(o.file)
        delete o.file
        return o
      })
      if (!Array.isArray(body) && typeof body?.sourceCommit === 'string' && !i.sourceCommit) i.sourceCommit = body.sourceCommit
    }
  }
  if (cmd === 'sketch.early') i.action = flags.has('apply') ? 'apply' : flags.has('revert') ? 'revert' : 'preview'
  if (cmd === 'sketch.archive' && flags.has('preview')) i.preview = true
  return i
}
