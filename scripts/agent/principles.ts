/**
 * 原则与结论的命令（第二十九轮 ADR-0099–0101；agent-interface §13–§16；AP-70–AP-78、AN-7、AN-8）：
 * principles / conclusion / trace up|down / history / principles diff / say-context / anchor check|locate|refresh / principles write --bootstrap。
 * 命令行、MCP 与页面端点（vite/principlesRoutes.ts）同一个出口（AP-1）：这里只取数（文件、git、文档），算在模型层（src/model/principles/）。
 */
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import {
  changeItems,
  checkAnchors,
  conclusionView,
  emptyNotes,
  historyEvents,
  load,
  loadModel,
  locateParagraph,
  paragraphsOf,
  parseDesignNotes,
  parseSdAnchor,
  principleFindings,
  principlesDiff,
  principlesIndex,
  principlesView,
  sayContext,
  traceDown,
  traceUp,
  withTargets,
  archivedOps,
  PRINCIPLES_TOOL,
  type AnchorCheck,
  type DesignChanges,
  type DesignNotes,
  type PrincipleHistoryCommit,
  type PrincipleHistoryDesign,
  type ModelIndex,
  type PrinciplesIndex,
  type SketchSet,
} from '../../src/model'
import { DESIGNS_DIR, designSketches, listDesigns, isProjectId, readModelDir, readProject } from '../../vite/readModelDir'
import { readModelAt } from '../../vite/readGit'
import { resolveSourceRoot, workspaceRoot } from '../../vite/readSource'
import { readAnchoredDocs, readDoc } from '../../vite/readDocs'
import { bootstrapPrinciples, refreshAnchors } from '../../vite/write/principles'
import { WriteFailure } from '../../vite/write/atomic'
import { ServiceError, type ArchService } from './service'
import { docHead, errorOut, type CommandOut, type Input } from './write'

const s = (x: unknown) => (typeof x === 'string' && x.trim() ? x.trim() : undefined)

/** 文档头（本轮新命令 tool 为 arch 0099/1） */
const head = (kind: string, project: string) => ({ ...docHead(kind, project), tool: PRINCIPLES_TOOL })

const notesOf = (dir: string, design: string): DesignNotes => {
  const f = path.join(dir, DESIGNS_DIR, design, 'notes.yaml')
  return fs.existsSync(f) ? parseDesignNotes(fs.readFileSync(f, 'utf8')).notes : emptyNotes()
}

export interface PrinciplesCtx {
  project: string
  dir: string
  /** 当前版本的描述索引（principles 已叠上目标态） */
  index: ModelIndex
  /** 只有根目录 principles/ 的（现行）索引 */
  current: PrinciplesIndex | undefined
  /** 源码根（读文档用）；读不到为 null */
  srcRoot: string | null
  srcReason?: string
}

/**
 * 取数：当前版本的描述；不给设计时叠上全部已认可未归档设计的目标态（CL-10）；给了设计时只叠那一份（设计内的目标态）。
 */
export function principlesCtx(svc: ArchService, p: string | undefined, design?: string, opts: { preview?: boolean } = {}): PrinciplesCtx {
  // R-07：design 拼进路径，先校验形状（与 designSketches 同一个 isProjectId），不合法 / 不存在都拒
  if (design !== undefined && !isProjectId(design)) throw new ServiceError(`设计 ID 不合法：${design}`)
  const w = svc.writeContext(p, design)
  const dir = path.join(w.modelRoot, w.project)
  if (design !== undefined && !fs.existsSync(path.join(dir, DESIGNS_DIR, design))) throw new ServiceError(`设计「${design}」不存在`)
  const files = readModelDir(dir, w.root).files
  const base = loadModel(files).index
  const prin = base.model.principles
  const designs: DesignChanges[] = []
  if (prin) {
    // 验收 #8：--design 只叠「已认可」设计的目标态；草稿没有目标（say-context 要预览草稿自己的决定，显式 preview）
    if (design) {
      const st = listDesigns(dir).find(x => x.id === design)?.status
      if (opts.preview || st === 'accepted') designs.push({ design, notes: notesOf(dir, design), at: new Date().toISOString().slice(0, 10) })
    } else
      for (const d of listDesigns(dir))
        if (d.status === 'accepted') designs.push({ design: d.id, notes: notesOf(dir, d.id), at: d.approval?.at ?? new Date().toISOString().slice(0, 10) })
  }
  const target = prin && designs.length ? withTargets(prin, designs).principles : prin
  const index: ModelIndex = target && target !== prin ? { ...base, principles: principlesIndex(base.model, target) } : base
  const at = resolveSourceRoot(w.project, base.model.system, workspaceRoot(w.root), process.env, w.root, w.modelRoot)
  return {
    project: w.project,
    dir,
    index,
    current: base.principles,
    srcRoot: at.status === 'local' ? at.root : null,
    ...(at.status === 'error' ? { srcReason: at.reason } : {}),
  }
}

const anchorsOf = (c: PrinciplesCtx, doc?: string): AnchorCheck | null =>
  c.srcRoot && c.index.principles ? checkAnchors(c.index, readAnchoredDocs(c.srcRoot, c.index), doc) : null

const guard = (kind: string, fn: () => CommandOut): CommandOut => {
  try {
    return fn()
  } catch (e) {
    if (e instanceof ServiceError) return errorOut(kind, /设计/.test(e.message) ? 'design' : 'project', e.message)
    if (e instanceof WriteFailure) return errorOut(kind, e.code as never, e.message)
    throw e
  }
}

const noPrinciples = (kind: string, project: string) => errorOut(kind, 'project', `项目 ${project} 没有原则目录（model/${project}/principles/，M34）`)

/** AP-70 principles */
export function principlesOut(svc: ArchService, i: Input): CommandOut {
  const kind = 'arch.principles'
  return guard(kind, () => {
    const c = principlesCtx(svc, s(i.project), s(i.design))
    if (!c.index.principles) return noPrinciples(kind, c.project)
    const v = principlesView(c.index, principleFindings(c.index), { theme: s(i.theme), status: s(i.status) })
    const text = [
      `目标 ${v.goals.length} · 原则 ${v.principles.length} · 结论 ${v.conclusions.length}（无落点 ${v.hints.noLanding}，提示）`,
      ...v.conclusions.map(x => `  ${x.label} [${x.status}${x.version ? ` v${x.version}` : ''}] ${x.name}：${x.text}`),
    ].join('\n')
    return { doc: { ...head(kind, c.project), ...v }, text, exit: 0 }
  })
}

/** AP-70 conclusion <ID> */
export function conclusionOut(svc: ArchService, i: Input): CommandOut {
  const kind = 'arch.conclusion'
  return guard(kind, () => {
    const id = s(i.id)
    if (!id) return errorOut(kind, 'usage', '用法：npm run arch -- conclusion <ID> [--version N] [--design D] [--json]')
    const c = principlesCtx(svc, s(i.project), s(i.design))
    if (!c.index.principles) return noPrinciples(kind, c.project)
    const version = s(i.version) ? Number(s(i.version)) : undefined
    const v = conclusionView(c.index, principleFindings(c.index), id, { ...(version !== undefined ? { version } : {}), anchors: anchorsOf(c) })
    if (!v) return errorOut(kind, 'anchor', `结论不存在：${id}${version !== undefined ? ` 第 ${version} 版` : ''}`)
    const text = [
      `${v.label} ${v.name} [${v.status}]`,
      ...v.versions.map(x => `  v${x.v} ${x.state}：${x.text}`),
      `  落点 ${v.landings.length} · 待办 ${v.todo.length}`,
    ].join('\n')
    return { doc: { ...head(kind, c.project), ...v }, text, exit: 0 }
  })
}

/** AP-71 trace up|down <锚点> */
export function traceOut(svc: ArchService, i: Input): CommandOut {
  const dir = s(i.dir) === 'down' ? 'down' : 'up'
  const kind = `arch.trace.${dir}`
  return guard(kind, () => {
    const anchor = s(i.anchor)
    if (!anchor) return errorOut(kind, 'usage', '用法：npm run arch -- trace up|down <锚点>（m:、m:<模块>#inv<k>、u:、cl:、pr:、go:、sd:<文档>#rule:<编号>）')
    const c = principlesCtx(svc, s(i.project))
    if (dir === 'up') {
      const r = traceUp(c.index, anchor)
      if (!r) return errorOut(kind, 'anchor', `认不出的锚点：${anchor}`)
      const subject = /^m:([^#]+)$/.exec(anchor)
        ? { kind: 'module', id: anchor.slice(2), name: c.index.modules.get(anchor.slice(2))?.name ?? anchor.slice(2) }
        : undefined
      const text = r.paths.length ? r.paths.map(x => `  ${x.via.join(' → ')}`).join('\n') : '  没有依据（无根）'
      return {
        doc: { ...head(kind, c.project), anchor: r.anchor, ...(subject ? { subject } : {}), paths: r.paths, unrooted: r.unrooted },
        text: `${anchor}\n${text}`,
        exit: 0,
      }
    }
    const r = traceDown(c.index, anchor)
    if (!r) return errorOut(kind, 'anchor', `往下追只认 cl:、pr:、go:：${anchor}`)
    const text = `${anchor}：结论 ${r.conclusions.length} · 落点 ${r.landings.length} · 模块 ${r.modules.map(m => m.name).join('、') || '—'}`
    return { doc: { ...head(kind, c.project), ...r }, text, exit: 0 }
  })
}

const git = (cwd: string, args: string[]) =>
  execFileSync('git', args, { cwd, maxBuffer: 16 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] }).toString('utf8')
const revParse = (cwd: string, ref: string): string | null => {
  try {
    return git(cwd, ['rev-parse', '--verify', `${ref}^{commit}`]).trim()
  } catch {
    return null
  }
}
const indexAt = (dir: string, rev: string): PrinciplesIndex | undefined => {
  const files = readModelAt(dir, rev)
  return files ? loadModel(files).index.principles : undefined
}

/** B2：这次提交是不是归档了设计 design——之后的目录里出现了带 design 标记、之前没有的版本 */
const introduces = (c: PrincipleHistoryCommit, design: string): boolean => {
  const has = (p: PrinciplesIndex | undefined) =>
    new Set([...(p?.conclusions.values() ?? [])].flatMap(x => x.versions.filter(v => v.design === design && v.state !== 'target').map(v => `${x.id}@${v.v}`)))
  const before = has(c.before)
  return [...has(c.after)].some(k => !before.has(k))
}

/** AP-72 history */
export function historyOut(svc: ArchService, i: Input): CommandOut {
  const kind = 'arch.history'
  return guard(kind, () => {
    const c = principlesCtx(svc, s(i.project))
    if (!c.current) return noPrinciples(kind, c.project)
    const since = s(i.since)
    const sinceCommit = since ? revParse(c.dir, since) : null
    if (since && !sinceCommit) return errorOut(kind, 'base', `认不出的提交或 tag：${since}`)
    const commits: PrincipleHistoryCommit[] = []
    try {
      const log = git(c.dir, ['log', '--format=%H%x09%cs%x09%s', ...(sinceCommit ? [`${sinceCommit}..HEAD`] : ['-n', '200']), '--', 'principles'])
      for (const line of log.split('\n').filter(Boolean)) {
        const [commit, at, title] = line.split('\t')
        const parent = revParse(c.dir, `${commit}^`)
        const tags = git(c.dir, ['tag', '--points-at', commit]).split('\n').filter(Boolean)
        commits.push({
          commit,
          at,
          title,
          after: indexAt(c.dir, commit),
          ...(parent ? { before: indexAt(c.dir, parent) } : {}),
          ...(tags.length ? { tags } : {}),
        })
      }
    } catch {
      // 不在 git 仓库里：只有设计事件
    }
    const designs: PrincipleHistoryDesign[] = []
    const prin = loadModel(readModelDir(c.dir, svc.writeContext(c.project).root).files).index.model.principles
    for (const d of listDesigns(c.dir)) {
      if (d.status !== 'accepted' && d.status !== 'implemented') continue
      const notes = notesOf(c.dir, d.id)
      if (!notes.decisions.some(x => x.basis) || !prin) continue
      // B2：已归档的设计从目录里认它改了哪些结论（生效后照样是一条设计事件）；那次归档提交归它，不另算一条提交事件
      const ops = d.status === 'implemented' ? archivedOps(prin, d.id, notes) : withTargets(prin, [{ design: d.id, notes, at: d.approval?.at ?? '' }]).ops
      if (!ops.length) continue
      const archived = d.status === 'implemented' ? commits.find(c => introduces(c, d.id)) : undefined
      if (archived) archived.design = d.id
      designs.push({
        id: d.id,
        name: d.name,
        status: d.status,
        at: archived?.at ?? d.approval?.at ?? '',
        ...(archived ? { commit: archived.commit } : {}),
        ops,
      })
    }
    const events = historyEvents(c.index.principles, commits, designs, { anchor: s(i.anchor), theme: s(i.theme) })
    const text = events.length
      ? events.map(e => `  ${e.at} ${e.kind === 'design' ? `设计 ${e.design}` : e.kind} ${e.title}（${e.changes.length} 处）`).join('\n')
      : '  没有履历'
    return { doc: { ...head(kind, c.project), ...(s(i.anchor) ? { anchor: s(i.anchor) } : {}), events }, text, exit: 0 }
  })
}

/** AP-73 principles diff --base <提交|tag> */
export function principlesDiffOut(svc: ArchService, i: Input): CommandOut {
  const kind = 'arch.principles.diff'
  return guard(kind, () => {
    const ref = s(i.base)
    if (!ref) return errorOut(kind, 'usage', '用法：npm run arch -- principles diff --base <提交|tag> [--json]')
    const c = principlesCtx(svc, s(i.project))
    const commit = revParse(c.dir, ref)
    if (!commit) return errorOut(kind, 'base', `认不出的提交或 tag：${ref}`)
    const d = principlesDiff(indexAt(c.dir, commit), c.current)
    const text = `相对 ${ref}：结论新增 ${d.conclusions.added.length}、修订 ${d.conclusions.revised.length}、取代 ${d.conclusions.superseded.length}、删除 ${d.conclusions.removed.length}`
    return { doc: { ...head(kind, c.project), base: { ref, commit }, ...d }, text, exit: 0 }
  })
}

/** AP-75 say-context --design D */
export function sayContextOut(svc: ArchService, i: Input): CommandOut {
  const kind = 'arch.say.context'
  return guard(kind, () => {
    const design = s(i.design)
    if (!design) return errorOut(kind, 'usage', '用法：npm run arch -- say-context --design D [--json]')
    const c = principlesCtx(svc, s(i.project), design, { preview: true })
    const files = designSketches(c.dir, design)
    if (!files.length) return errorOut(kind, 'design', `设计「${design}」没有草图`)
    const sketches: SketchSet = Object.fromEntries(
      files
        .map(({ file }) => load([file]).model.sketches[0])
        .filter(Boolean)
        .map(e => [e!.def.mount, e!.def]),
    )
    const info = readProject(path.dirname(c.dir), c.project, svc.writeContext(c.project).root)?.designs?.find(d => d.id === design)
    const baseFiles = info?.base?.commit ? readModelAt(c.dir, info.base.commit) : null
    const baseline = baseFiles ? loadModel(baseFiles).index : c.index
    const items = changeItems(sketches, baseline, design)
    const v = sayContext(c.index, design, notesOf(c.dir, design), items)
    const text = [
      `设计 ${design}：改动 ${v.changes.length}（没有决定说明 ${v.noDecision.length}）· 决定 ${v.decisions.length}（无根 ${v.decisions.filter(d => d.unrooted).length}）`,
      ...v.noDecision.map(k => `  没有决定说明：${k}`),
    ].join('\n')
    return { doc: { ...head(kind, c.project), ...v }, text, exit: 0 }
  })
}

/** AN-7 anchor check [--doc 路径] */
export function anchorCheckOut(svc: ArchService, i: Input): CommandOut {
  const kind = 'arch.anchor.check'
  return guard(kind, () => {
    const c = principlesCtx(svc, s(i.project))
    if (!c.index.principles) return noPrinciples(kind, c.project)
    if (!c.srcRoot) return errorOut(kind, 'source', `读不到源码：${c.srcReason ?? ''}`)
    const r = anchorsOf(c, s(i.doc))!
    const text = [
      `锚点：一致 ${r.summary.ok} · 漂移 ${r.summary.drift} · 文档落后 ${r.summary.docBehind} · 失效 ${r.summary.missing}`,
      ...r.anchors.filter(a => a.status !== 'ok').map(a => `  ${a.status} ${a.owner} ${a.anchor}`),
      ...r.unreadable.map(d => `  读不到 ${d}`),
    ].join('\n')
    return {
      doc: { ...head(kind, c.project), anchors: r.anchors, summary: r.summary, unreadable: r.unreadable },
      text,
      exit: 0,
    }
  })
}

/** AN-7 anchor locate '<文档>#<标题路径>[/<段号>]'（页面「文件」的来源原文读同一份，⑰） */
export function anchorLocateOut(svc: ArchService, i: Input): CommandOut {
  const kind = 'arch.anchor.locate'
  return guard(kind, () => {
    const raw = s(i.anchor)
    const q = raw ? parseSdAnchor(raw) : null
    if (!q) return errorOut(kind, 'usage', "用法：npm run arch -- anchor locate '<文档路径>#<标题路径>[/<段号>]'（或 #rule:<编号>）")
    const c = principlesCtx(svc, s(i.project))
    if (!c.srcRoot) return errorOut(kind, 'source', `读不到源码：${c.srcReason ?? ''}`)
    const text = readDoc(c.srcRoot, q.doc)
    if (text === null) return errorOut(kind, 'anchor', `读不到文档：${q.doc}`)
    const r = locateParagraph(c.index, paragraphsOf(text), q)
    if (!r.paragraph) return errorOut(kind, 'anchor', `文档里找不到这一段：${raw}`)
    // AN-6：这篇的来源登记（去向、取代者），界面「已由结构取代」读它
    const reg = c.index.principles?.sources.find(x => x.doc === q.doc)
    const anchor = q.rule ? `sd:${q.doc}#rule:${q.rule}` : `sd:${q.doc}#${r.paragraph.heading.join(' › ')}~${r.paragraph.para}`
    return {
      doc: {
        ...head(kind, c.project),
        anchor,
        paragraph: { text: r.paragraph.text, line: r.paragraph.line },
        conclusions: r.conclusions,
        ...(reg ? { source: reg } : {}),
      },
      text: `${anchor}（第 ${r.paragraph.line} 行）\n${r.paragraph.text}\n抽出的结论：${r.conclusions.map(x => x.id).join('、') || '—'}`,
      exit: 0,
    }
  })
}

const writeOut = (kind: string, project: string, r: Awaited<ReturnType<typeof refreshAnchors>>): CommandOut => ({
  doc: { ...head(kind, project), ...r },
  text: `${r.summary}${r.rejected.length ? `\n${r.rejected.map(x => `  拒绝（${x.code}）：${x.message}`).join('\n')}` : ''}`,
  exit: r.outcome === 'rejected' ? 1 : 0,
})

/** AN-8 anchor refresh <结论 ID> --said */
export async function anchorRefreshOut(svc: ArchService, i: Input, via: 'cli' | 'mcp', argv: readonly string[] = []): Promise<CommandOut> {
  const kind = 'arch.anchor.refresh'
  const id = s(i.id)
  if (!id) return errorOut(kind, 'usage', '用法：npm run arch -- anchor refresh <结论 ID> --said "<人的原话>"')
  try {
    const c = principlesCtx(svc, s(i.project))
    const w = svc.writeContext(c.project)
    if (!c.srcRoot) return errorOut(kind, 'source', `读不到源码：${c.srcReason ?? ''}`)
    const r = await refreshAnchors(
      { modelRoot: w.modelRoot, project: c.project, root: c.srcRoot, actor: { kind: 'agent', via }, ...(s(i.said) ? { said: s(i.said) } : {}), argv },
      id,
    )
    w.invalidate()
    return writeOut(kind, c.project, r)
  } catch (e) {
    if (e instanceof WriteFailure) return errorOut(kind, e.code as never, e.message)
    if (e instanceof ServiceError) return errorOut(kind, 'project', e.message)
    throw e
  }
}

/** AP-76 principles write --bootstrap --file <yaml> --said */
export async function principlesWriteOut(svc: ArchService, i: Input, via: 'cli' | 'mcp', argv: readonly string[] = []): Promise<CommandOut> {
  const kind = 'arch.principles.write'
  if (i.bootstrap !== true && i.bootstrap !== 'true')
    return errorOut(kind, 'usage', '只有 --bootstrap（首次回填，AP-76）；之后原则与结论只经设计改（ADR-0099 E3）')
  const text = typeof i.text === 'string' ? i.text : s(i.file) && fs.existsSync(s(i.file)!) ? fs.readFileSync(s(i.file)!, 'utf8') : null
  if (text === null) return errorOut(kind, 'usage', '用法：npm run arch -- principles write --bootstrap --file <yaml> --said "<人的原话>"')
  try {
    const w = svc.writeContext(s(i.project))
    const r = await bootstrapPrinciples(
      { modelRoot: w.modelRoot, project: w.project, root: w.root, actor: { kind: 'agent', via }, ...(s(i.said) ? { said: s(i.said) } : {}), argv },
      text,
    )
    w.invalidate()
    return writeOut(kind, w.project, r)
  } catch (e) {
    if (e instanceof WriteFailure) return errorOut(kind, e.code as never, e.message)
    if (e instanceof ServiceError) return errorOut(kind, 'project', e.message)
    throw e
  }
}
