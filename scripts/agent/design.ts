/**
 * C2 设计状态与链接（agent-interface §8，AP-7、AP-8）：`design status`、`design link`，命令行与 MCP 同一个出口函数。
 * 检查单与页面「改动」页同一个模型层函数（checklistOf），任务计数与 tasks 命令同源（designStagedTaskList）。
 */
import fs from 'node:fs'
import path from 'node:path'
import { parse as parseYaml } from 'yaml'
import {
  checklistOf,
  designDecisions,
  designVersion,
  emptyNotes,
  isSketchFile,
  locateAll,
  lastAccept,
  liveDecisions,
  load,
  loadModel,
  openHandoffs,
  parseChangeTable,
  parseDesignNotes,
  sketchLifetime,
  type DesignWaiver,
  type ModelIndex,
  type SketchSet,
} from '../../src/model'
import type { AgentChecklist as Checklist } from '../../src/model'
import { DESIGNS_DIR, designSketches, readDesignExplainers, readDesignInfo, readModelDir, sketchHash } from '../../vite/readModelDir'
import { readModelAt } from '../../vite/readGit'
import { deskLink, openChanges, readDecisions, WriteFailure } from '../../vite/write'
import { ServiceError, type ArchService } from './service'
import { docHead, errorOut, type CommandOut, type Input } from './write'

const s = (x: unknown): string | undefined => (typeof x === 'string' && x.trim() ? x : undefined)

interface DesignCtx {
  project: string
  modelRoot: string
  dir: string
  design: string
  info: ReturnType<typeof readDesignInfo>
  sketches: SketchSet
  current: ModelIndex
  baseline: ModelIndex
  checklist: Checklist
  warnings: string[]
}

/** 设计的现状与检查单（status 与 link 共用） */
function designCtx(svc: ArchService, p: string | undefined, design: string): DesignCtx & { w: ReturnType<ArchService['writeContext']> } {
  const w = svc.writeContext(p, design)
  const dir = path.join(w.modelRoot, w.project)
  const designDir = path.join(dir, DESIGNS_DIR, design)
  if (!fs.existsSync(path.join(designDir, 'design.yaml'))) throw new WriteFailure('design', `设计不存在：${design}`)
  const info = readDesignInfo(designDir, design)
  const files = readModelDir(dir, w.root).files
  const current = loadModel(files).index
  const persistent = load(files.filter(f => isSketchFile(f.path))).model.sketches.filter(x => sketchLifetime(x) === 'persistent')
  const sketches: SketchSet = Object.fromEntries(
    designSketches(dir, design)
      .map(({ file }) => load([file]).model.sketches[0])
      .filter(Boolean)
      .map(e => [e!.def.mount, e!.def]),
  )
  const warnings: string[] = []
  const commit = info.base?.commit
  const baseFiles = commit ? readModelAt(dir, commit) : null
  if (commit && !baseFiles) warnings.push(`读不到设计基线 ${commit.slice(0, 8)} 那一版描述，按当前版本比`)
  const baseline = baseFiles ? loadModel(baseFiles).index : current
  const notesFile = path.join(designDir, 'notes.yaml')
  const parsed = fs.existsSync(notesFile) ? parseDesignNotes(fs.readFileSync(notesFile, 'utf8')) : { notes: emptyNotes(), issues: [] }
  warnings.push(...parsed.issues.map(x => `设计记录：${x}`))
  let tableKeys: string[] = []
  try {
    tableKeys = parseChangeTable(JSON.parse(fs.readFileSync(path.join(designDir, 'changes.json'), 'utf8'))).items.map(x => x.key)
  } catch {
    tableKeys = []
  }
  const raw = (parseYaml(fs.readFileSync(path.join(designDir, 'design.yaml'), 'utf8')) as { design?: { waivers?: unknown } } | null)?.design?.waivers
  const waivers = (Array.isArray(raw) ? raw : []).filter((x): x is DesignWaiver => !!x && typeof x === 'object' && (x as DesignWaiver).kind === 'inbound')
  const checklist = checklistOf({
    design,
    sketches,
    baseline,
    current,
    persistent,
    notes: parsed.notes,
    explained: new Set(Object.keys(readDesignExplainers(designDir))),
    waivers,
    tableKeys,
    hasBase: !!baseFiles,
    // CL-11：新设计才查无根与改动的决定说明
    ...(info.createdAt ? { createdAt: info.createdAt } : {}),
  })
  return { w, project: w.project, modelRoot: w.modelRoot, dir, design, info, sketches, current, baseline, checklist, warnings }
}

/** IA-28（第二十八轮波 3 F）：认可前检查单有没有阻塞项（与 design status、页面「改动」页同一个 checklistOf）；项目列表「待你认可 N」用 */
export function designCanAccept(svc: ArchService, project: string, design: string): boolean {
  return designCtx(svc, project, design).checklist.canAccept
}

/** C2 design status（§8.1） */
export function designStatusOut(svc: ArchService, i: Input): CommandOut {
  const kind = 'arch.design.status'
  try {
    const design = s(i.design)
    if (!design) throw new WriteFailure('usage', '缺少 design：--design <设计>')
    const c = designCtx(svc, s(i.project), design)
    const { records, warnings } = readDecisions(c.modelRoot, c.project)
    const mine = designDecisions(records, design)
    const version = designVersion(records, design)
    const last = mine.find(r => typeof r.result.version === 'number')
    const accept = c.info.status === 'accepted' ? lastAccept(records, design) : null
    const notesFile = path.join(c.dir, DESIGNS_DIR, design, 'notes.yaml')
    const notes = fs.existsSync(notesFile) ? parseDesignNotes(fs.readFileSync(notesFile, 'utf8')).notes : emptyNotes()
    let tasks: Record<string, unknown> | undefined
    if (c.info.status === 'accepted') {
      try {
        const t = svc.tasks(c.project, design).list as unknown as {
          counts: { done: number; todo: number; unchecked: number }
          stages?: { stage: number; title: string; todo: number }[]
        }
        tasks = {
          done: t.counts.done,
          todo: t.counts.todo,
          unchecked: t.counts.unchecked,
          stages: (t.stages ?? []).map(x => ({ stage: x.stage, title: x.title, todo: x.todo })),
        }
      } catch (e) {
        c.warnings.push(`任务单算不了：${e instanceof Error ? e.message : String(e)}`)
      }
    }
    const prefix = `${DESIGNS_DIR}/${design}/`
    const doc = {
      ...docHead(kind, c.project),
      design: {
        id: design,
        name: c.info.name ?? design,
        status: c.info.status,
        ...(c.info.goal ? { goal: c.info.goal.trim() } : {}),
        ...(c.info.base?.commit ? { base: { commit: c.info.base.commit } } : {}),
        ...(c.info.status === 'accepted' ? { accepted: { at: accept?.at ?? c.info.approval?.at ?? null, decision: accept?.id ?? null } } : {}),
      },
      sketches: designSketches(c.dir, design).map(({ file }) => {
        const def = load([file]).model.sketches[0]?.def
        const mount = def?.mount ?? path.basename(file.path, '.yaml')
        return {
          mount,
          name: c.current.modules.get(mount)?.name ?? (mount === 'root' ? '根' : mount),
          file: file.path.startsWith(prefix) ? file.path : `${prefix}${file.path}`,
          sha1: sketchHash(file.text),
          lifetime: def?.lifetime ?? 'until-implemented',
          supersedes: def?.supersedes ?? null,
        }
      }),
      checklist: c.checklist,
      // AP-36（T6 N2）：开着的改动项号（sketch write 的 withdraw 用）
      changes: openChanges(c.dir, design),
      ...(tasks ? { tasks } : {}),
      writes: { version, last: last ? { version: last.result.version, at: last.at, decision: last.id } : null },
      decisions: mine,
      notes: {
        decisions: liveDecisions(notes).length,
        lineage: notes.lineage.filter(l => !l.void).length,
        open: notes.open.filter(q => !q.closed).length,
        handoffsOpen: openHandoffs(notes).length,
      },
      handoffs: openHandoffs(notes).map(h => ({
        id: h.id,
        key: h.key,
        text: h.text,
        ...(h.module ? { module: h.module } : {}),
        ...(h.file ? { file: h.file } : {}),
        ...(h.command ? { command: h.command } : {}),
        ...(h.after ? { after: h.after } : {}),
      })),
      link: deskLink(c.project, { design }),
      warnings: [...c.warnings, ...warnings],
    }
    const text = [
      `设计「${doc.design.name}」（${design}）：${c.info.status}${version ? ` · 设计版本 ${version}` : ''}`,
      c.checklist.canAccept ? '检查单：可以认可' : `检查单：还差——${c.checklist.blockedBy}`,
      ...c.checklist.items.map(x => `  ${x.blocks ? '✗' : '·'} ${x.text}${x.anchor ? `（${x.anchor}）` : ''}`),
      ...doc.handoffs.map(h => `  交接 ${h.id}：${h.text}${h.after ? '（合入后）' : ''}`),
      `看图：${doc.link.url ?? doc.link.path}`,
    ].join('\n')
    return { doc, text, exit: 0 }
  } catch (e) {
    if (e instanceof WriteFailure) return errorOut(kind, e.code, e.message, e.hint)
    if (e instanceof ServiceError) return errorOut(kind, /设计/.test(e.message) ? 'design' : 'project', e.message)
    throw e
  }
}

/** 选中对象（m:… / r:…）画在哪一张草图上：模块取它所在的那张（最深的挂载点），关系取写着它的那张 */
function sheetOf(sketches: SketchSet, select: string): string | undefined {
  const [kind, id] = [select.slice(0, 2), select.slice(2)]
  const hits = Object.entries(sketches).filter(([, def]) =>
    kind === 'r:' ? (def.relations ?? []).some(r => r.id === id) : kind === 'm:' ? locateAll(def).some(m => m.id === id) : false,
  )
  return hits.map(([m]) => m).sort((a, b) => b.length - a.length)[0]
}

/** C2 design link（§8.2，AP-8）：深链与离能认可还差什么 */
export function designLinkOut(svc: ArchService, i: Input): CommandOut {
  const kind = 'arch.design.link'
  try {
    const design = s(i.design)
    const mount = s(i.sketch)
    const select = s(i.select)?.replace(/@.*$/, '')
    if (!design) {
      const project = svc.projectFor(s(i.project))
      const link = deskLink(project, { ...(mount ? { mount } : {}), ...(select ? { select } : {}) })
      return { doc: { ...docHead(kind, project), ...link, checklist: null }, text: link.url ?? link.path, exit: 0 }
    }
    const c = designCtx(svc, s(i.project), design)
    // AP-39（T6 N3，规格 §8.2）：选中了模块或关系、没给 sketch 时，level 取画着它的那张草图的挂载点（页面打开后检视的主语落在 sel 上）
    const level = mount ?? (select ? sheetOf(c.sketches, select) : undefined)
    const link = deskLink(c.project, { design, ...(level ? { mount: level } : {}), ...(select ? { select } : {}) })
    if (!link.url) console.error('没设 ARCH_DESK_URL：只给 path（hash 路由），把它接在架构台地址后打开')
    return {
      doc: { ...docHead(kind, c.project), ...link, checklist: c.checklist },
      text: `${link.url ?? link.path}\n${c.checklist.canAccept ? '可以认可' : `离能认可还差：${c.checklist.blockedBy}`}`,
      exit: 0,
    }
  } catch (e) {
    if (e instanceof WriteFailure) return errorOut(kind, e.code, e.message, e.hint)
    if (e instanceof ServiceError) return errorOut(kind, /设计/.test(e.message) ? 'design' : 'project', e.message)
    throw e
  }
}
