/**
 * 写入函数（agent-interface §2 表，AP-5）：智能体动作（CLI / MCP）与界面认可（页面端点）共用。
 * 每个函数是一次写动作（runWrite：一个事务 + 一条决定记录），返回 §3 的 WriteResult；没跑成抛 WriteFailure（退出 2，什么都没写）。
 * 旧的写入函数（./sketch、./status、./notes、./model、./explainer、./governance）在临时副本上照旧执行，事务层比出改动再提交。
 */
import fs from 'node:fs'
import path from 'node:path'
import { isMap } from 'yaml'
import {
  MODULE_ROLES,
  ROLES_FILE,
  ROOT_MOUNT,
  activeNumbers,
  addHandoff,
  applyAgentNoteOp,
  basisRefProblems,
  parseSay,
  designConclusions,
  liveDecisions,
  applyDesignEdit,
  changeItems,
  closeHandoffById,
  editLock,
  emptyNotes,
  isolateBySheet,
  isSketchFile,
  load,
  loadModel,
  needsSaid,
  parseChangeTable,
  parseDesignNotes,
  parseDesignOp,
  shapeFieldOf,
  stripOriginMeta,
  reconcileChanges,
  revertOps,
  serializeNotes,
  sketchLifetime,
  validateSketch,
  validSaid,
  DESIGN_EXPLAINER,
  judgeRenarrate,
  stampDesignBasis,
  stripBasisMeta,
  type RenarrateBlock,
  type Baseline,
  type DesignEditContext,
  type DesignEditOp,
  type DesignNotes,
  type IntentPlan,
  type ModelIndex,
  type ModuleRole,
  type RawFile,
  type SketchDef,
  type SketchLifetime,
  type SketchSet,
} from '../../src/model'
import type { Link, NoteDecision, OpenChange, UndescribedHint, WriteOpRef, WriteRejected, WriteResult } from '../../src/model'
import { DESIGNS_DIR, SKETCHES_DIR, designSketches, isProjectId, readDesignInfo, readModelDir, readSketchVersion, sketchHash } from '../readModelDir'
import { resolveProjectDir } from '../modelProjects'
import { headModel, readModelAt } from '../readGit'
import { SaidRequired, WriteFailure } from './atomic'
import { runWrite, sha1, single, type BodyOut } from './decisions'
import { applyRenarrate } from './explainer'
import { GOVERNANCE_DIR, OWNED_FILE, governanceDir, ownedFingerprint, ownedHashes, readOwned, registerOwned, writeBaseline, writeOwned } from './governance'
import {
  WriteError,
  appendAccepted,
  appendAllow as legacyAllow,
  appendIgnore as legacyIgnore,
  appendReviewed as legacyReviewed,
  applyEarly,
  archiveDesign,
  archivePreview,
  earlyPlan,
  activeEarly,
  openDoc,
  save,
  today,
  type ArchiveOptions,
} from './model'
import { CHANGES_FILE, saveDesignExplainer, saveNote, setDesignGoal } from './notes'
import { SketchInvalid, WriteConflict, createDesign, saveDesignSketches, type DesignSketchWrite } from './sketch'
import { revertEarly } from './model'
import { setDesignStatus } from './status'
import type { WriteCtx } from './types'

// ── 共用 ──

/** DR-5、DR-6：关口动作要人的原话；函数本身就拒（页面端点不会调这些，防误用） */
function requireSaid(ctx: WriteCtx, what: string): void {
  const v = validSaid(ctx.said, ctx.argv ?? [])
  if (!v.ok) throw new SaidRequired(`${what}是关口动作，要带人的原话：--said "<人的原话>"（${v.reason}）`)
}

const projectPath = (ctx: WriteCtx) => resolveProjectDir(ctx.modelRoot, ctx.project) ?? path.join(ctx.modelRoot, ctx.project)

function designStatus(dir: string, design: string) {
  if (!isProjectId(design) || !fs.existsSync(path.join(dir, DESIGNS_DIR, design, 'design.yaml'))) throw new WriteFailure('design', `设计不存在：${design}`)
  return readDesignInfo(path.join(dir, DESIGNS_DIR, design), design)
}

/** AP-8：深链；ARCHDECK_URL 没设时 url 为 null */
export function deskLink(project: string, a: { design?: string; mount?: string; select?: string } = {}, env: NodeJS.ProcessEnv = process.env): Link {
  const q = [...(a.mount && a.mount !== ROOT_MOUNT ? [`level=${a.mount}`] : []), ...(a.select ? [`sel=${a.select}`] : [])]
  const p = `/#/p/${project}${a.design ? `/d/${a.design}/sketch` : ''}${q.length ? `?${q.join('&')}` : ''}`
  const base = env.ARCHDECK_URL?.trim().replace(/\/+$/, '')
  return { url: base ? `${base}${p}` : null, path: p }
}

/** G0-1 c：起草中的设计草图不登记指纹——写入后把副本 owned.json 里这个设计的草图条目去掉（认可时由 setStatus 登记） */
function unregisterSketches(stageRoot: string, project: string, design: string): void {
  const gov = governanceDir(stageRoot, project)
  const rec = readOwned(gov)
  if (!rec) return
  const prefix = `${DESIGNS_DIR}/${design}/${SKETCHES_DIR}/`
  const files = Object.fromEntries(Object.entries(rec.files).filter(([f]) => !f.startsWith(prefix)))
  if (Object.keys(files).length !== Object.keys(rec.files).length) writeOwned(gov, { updatedAt: rec.updatedAt, files })
}

/** G0-1 c：认可 = 人接手——这个设计的各张草图登记进 owned.json（与 approval.sketches 同一份内容） */
function registerSketches(stageRoot: string, project: string, design: string): void {
  const dir = path.join(stageRoot, project)
  const gov = governanceDir(stageRoot, project)
  const rec = readOwned(gov) ?? { updatedAt: new Date().toISOString(), files: {} }
  const files = { ...rec.files }
  for (const { file } of designSketches(dir, design)) files[file.path] = ownedFingerprint(file.text)
  writeOwned(gov, { updatedAt: new Date().toISOString(), files })
}

/** 设计的记录（notes.yaml）读写 */
const notesFile = (dir: string, design: string) => path.join(dir, DESIGNS_DIR, design, 'notes.yaml')
const readNotes = (dir: string, design: string): DesignNotes =>
  fs.existsSync(notesFile(dir, design)) ? parseDesignNotes(fs.readFileSync(notesFile(dir, design), 'utf8')).notes : emptyNotes()

/** 草图校验的上下文：持久草图与当前版本（同 ./sketch 的 context） */
function validationContext(dir: string, root: string): { persistent: ReturnType<typeof load>['model']['sketches']; index: ModelIndex } {
  const files = readModelDir(dir, root).files
  return {
    persistent: load(files.filter(f => isSketchFile(f.path))).model.sketches.filter(s => sketchLifetime(s) === 'persistent'),
    index: loadModel(files).index,
  }
}

function designSet(dir: string, design: string): { set: Record<string, SketchDef>; hashes: Record<string, string> } {
  const set: Record<string, SketchDef> = {}
  const hashes: Record<string, string> = {}
  for (const { file } of designSketches(dir, design)) {
    const s = load([file]).model.sketches[0]
    if (s) {
      set[s.def.mount] = s.def
      hashes[s.def.mount] = sketchHash(file.text)
    }
  }
  return { set, hashes }
}

/** 设计的基线那一版（真目录的 git）；读不到时为当前版本 */
function baselineIndex(realDir: string, design: string, current: ModelIndex): ModelIndex {
  const commit = readDesignInfo(path.join(realDir, DESIGNS_DIR, design), design).base?.commit
  const files = commit ? readModelAt(realDir, commit) : null
  return files ? loadModel(files).index : current
}

/** DL-34、WR-7：只有起草中能写 */
function lockedReason(dir: string, design: string): string | null {
  return editLock(designStatus(dir, design).status)
}

// ── 智能体动作 ──

export interface NewDesignInput {
  id: string
  name: string
  goal?: string
  mount?: string
  lifetime?: SketchLifetime
  supersedes?: string
}

/** C1 design new（S-4、X18）：design.yaml（base.commit = 描述目录所在仓库的 HEAD）与底稿草图；草图起草中不登记指纹（G0-1 c） */
export async function newDesign(ctx: WriteCtx, a: NewDesignInput): Promise<WriteResult & { link: Link }> {
  const realDir = projectPath(ctx)
  if (!fs.existsSync(path.join(realDir, 'system.yaml'))) throw new WriteFailure('project', `项目不存在：${ctx.project}`)
  const id = a.id?.trim()
  if (!id || !isProjectId(id)) throw new WriteFailure('usage', '设计 ID 只能包含字母、数字和 . _ -，且以字母或数字开头')
  if (!a.name?.trim()) throw new WriteFailure('usage', '设计名称不能为空（--name）')
  const mount = a.mount?.trim() || ROOT_MOUNT
  const link = deskLink(ctx.project, { design: id, mount })
  return runWrite(ctx, { action: 'design.new', design: id }, stage => {
    const one = single('design.new', id, mount)
    if (fs.existsSync(path.join(realDir, DESIGNS_DIR, id))) return { ...one.no('state', `设计已存在：${id}`), extra: { link } }
    try {
      createDesign(stage.modelRoot, ctx.project, { id, name: a.name, ...(a.goal ? { goal: a.goal } : {}), mount }, ctx.root, { base: () => headModel(realDir) })
    } catch (e) {
      // 挂载点不合法等参数错：没跑成（退出 2），不记决定
      if (e instanceof WriteError) throw new WriteFailure('usage', e.message)
      throw e
    }
    if (a.lifetime || a.supersedes) {
      const file = path.join(stage.dir, DESIGNS_DIR, id, SKETCHES_DIR, `${mount}.yaml`)
      const doc = openDoc(file, '')
      if (a.lifetime) doc.setIn(['sketch', 'lifetime'], a.lifetime)
      if (a.supersedes) doc.setIn(['sketch', 'supersedes'], a.supersedes)
      fs.writeFileSync(file, doc.toString({ lineWidth: 0 }))
    }
    unregisterSketches(stage.modelRoot, ctx.project, id)
    return { ...one.ok(`新建设计「${a.name.trim()}」· 1 张草图`), targets: [`m:${mount}@design:${id}`], extra: { link } }
  })
}

export interface SketchesInput {
  /** 整份写入：一张草图全文（`sketch:` 顶层键）与读取时的指纹 */
  sketches?: { mount: string; yaml: string; expect?: string }[]
  /** 按操作写入（AP-9）：DesignEditOp[]（原样，逐条校验） */
  ops?: unknown[]
  /** 要撤回的改动项号（DL-2） */
  withdraw?: number[]
  /** 按挂载点的读取指纹（--expect-json）；不符整张 fingerprint */
  expect?: Record<string, string>
}

export interface SketchesOptions {
  /** AP-10：写入后算「代码里有、草图里没有」；没给时 hints.undescribed 为 null */
  undescribed?: (
    design: string,
    sketches: SketchSet,
    /** TS-14：本设计涉及的层（有改动项的草图）与改动到的模块 */
    scope: { mounts: ReadonlySet<string>; touched: ReadonlySet<string> },
  ) => { pairs: UndescribedHint[] } | { note: string }
}

/** op 里出现的字符串（依赖判断用） */
const strings = (x: unknown, out: Set<string> = new Set()): Set<string> => {
  if (typeof x === 'string') out.add(x)
  else if (Array.isArray(x)) x.forEach(v => strings(v, out))
  else if (x && typeof x === 'object') Object.values(x).forEach(v => strings(v, out))
  return out
}

/** 一条操作的指向（applied[].target） */
function opTarget(op: DesignEditOp, design: SketchSet): { sketch?: string; target?: string; kind: string } {
  if (op.op === 'edit') {
    const e = op.edit as Record<string, unknown>
    const mount = op.sketch
    const short = (typeof e.id === 'string' && e.id) || undefined
    const full = short && !short.includes('.') && mount !== ROOT_MOUNT ? `${mount}.${short}` : short
    const target = full ?? (e.op === 'setMeta' || e.op === 'setAbstraction' ? mount : typeof e.parent === 'string' ? e.parent : undefined)
    return { kind: String(e.op), sketch: mount, ...(target ? { target } : {}) }
  }
  const o = op as { op: string; sketch?: string; id?: string }
  return { kind: o.op, ...(o.sketch ? { sketch: o.sketch } : {}), ...(o.id ? { target: o.id } : {}), ...(!o.sketch && design ? {} : {}) }
}

/** 一条操作要新建的 ID（依赖判断：后面的操作找不到的正是它） */
function newIds(op: DesignEditOp): Set<string> {
  const out = new Set<string>()
  if (op.op === 'edit') {
    const e = op.edit as Record<string, unknown>
    const s = (k: string) => (typeof e[k] === 'string' ? (e[k] as string) : undefined)
    if (e.op === 'addModule') {
      const short = s('id') ?? s('name')
      if (short) out.add(short.includes('.') ? short : `${s('parent') ?? op.sketch}.${short}`)
    } else if (e.op === 'connect' && s('id')) out.add(s('id')!)
    else if ((e.op === 'renameModule' || e.op === 'moveModule') && s('newId')) out.add(s('newId')!)
    else if (e.op === 'addInterface' && s('name')) out.add(s('name')!)
  } else if ('id' in op && typeof op.id === 'string' && (op.op === 'merge' || op.op === 'rename')) out.add(op.op === 'rename' ? op.newId : op.id)
  return out
}

const CONFLICT = /已经指另一条边|已被占用|已存在|已在|重复|id-taken|ID 已/

/**
 * C1 sketch write（AP-9、WR-3、WR-4、WR-6、WR-7）：整份写入（格式错拦整张）或按操作写入（坏的一条不落、依赖它的连带不落、其余照常）；
 * 起草中的草图不登记指纹（G0-1 c），并发靠读取指纹比对
 */
export async function writeSketches(ctx: WriteCtx, design: string, a: SketchesInput, opts: SketchesOptions = {}): Promise<WriteResult> {
  const realDir = projectPath(ctx)
  designStatus(realDir, design)
  const hasFile = !!a.sketches?.length
  const hasOps = !!a.ops?.length || !!a.withdraw?.length
  if (hasFile === hasOps) throw new WriteFailure('usage', '整份写入（sketches / --file）与按操作写入（ops / --ops）二选一')
  return runWrite(ctx, { action: 'sketch.write', design }, stage => {
    const lock = lockedReason(stage.dir, design)
    const total = hasFile ? a.sketches!.length : (a.ops?.length ?? 0) + (a.withdraw?.length ?? 0)
    if (lock) {
      const kinds = hasFile
        ? a.sketches!.map(s => ({ kind: 'sheet', sketch: s.mount }))
        : [...(a.ops ?? []).map(() => ({ kind: 'op' })), ...(a.withdraw ?? []).map(() => ({ kind: 'withdraw' }))]
      return {
        total,
        applied: [],
        rejected: kinds.map((k, op) => ({ op, ...k, code: 'state' as const, message: `设计已认可或已结束（${lock}），先 design withdraw` })),
        hints: { undescribed: null, note: '没有写入，不算' },
      }
    }
    const vctx = validationContext(stage.dir, ctx.root)
    const before = designSet(stage.dir, design)
    const applied: WriteOpRef[] = []
    const rejected: WriteRejected[] = []
    let after: Record<string, SketchDef> = { ...before.set }
    const renames = new Map<string, string>() // 新挂载点 → 原挂载点
    if (hasFile) {
      a.sketches!.forEach((s, op) => {
        const mount = s.mount
        const ref = { op, kind: 'sheet', sketch: mount, target: mount }
        const expected = s.expect ?? a.expect?.[mount]
        const actual = before.hashes[mount]
        if (expected && expected !== (actual ?? '')) {
          rejected.push({ ...ref, code: 'fingerprint', expected, actual: actual ?? '', message: '草图在读取后被改过，重新读取后再写' })
          return
        }
        const text = /^\s*sketch\s*:/m.test(s.yaml) ? s.yaml : `sketch:\n${s.yaml}`
        const parsed = load([{ path: `${DESIGNS_DIR}/${design}/${SKETCHES_DIR}/${mount}.yaml`, text }])
        const def = parsed.model.sketches[0]?.def
        if (!def) {
          // WR-3：整份写入的格式错拦整张，列出全部错字段
          const errs = parsed.issues.filter(x => x.severity === 'error')
          for (const x of errs.length ? errs : [{ message: '缺少顶层键 sketch' }]) {
            const field = /\/sketch\/[\w/]*\/(\w+)\b/.exec(x.message)?.[1]
            rejected.push({ ...ref, code: 'field', ...(field ? { field } : {}), message: `草图读不出来：${x.message}` })
          }
          return
        }
        if (def.mount !== mount) {
          rejected.push({ ...ref, code: 'field', field: 'mount', value: def.mount, message: `草图的 mount「${def.mount}」与 --sketch「${mount}」不一致（X9）` })
          return
        }
        const v = validateSketch(
          { ...def, id: design },
          { ...vctx, file: `${DESIGNS_DIR}/${design}/${SKETCHES_DIR}/${mount}.yaml`, design: { ...after, [mount]: def } },
        )
        if (!v.ok) {
          // WR-3：整份写入时格式错拦整张，并列出全部错字段
          for (const e of v.errors) rejected.push({ ...ref, code: 'field', ...(e.path ? { field: e.path } : {}), message: e.message })
          return
        }
        after = { ...after, [mount]: { ...def, id: design } }
        applied.push(ref)
      })
    } else {
      const baseline = baselineIndex(realDir, design, vctx.index)
      const ectx: DesignEditContext = { design, persistent: vctx.persistent, baseline }
      // 撤回（DL-2）：做不成整次不落
      for (const [k, n] of (a.withdraw ?? []).entries()) {
        const op = (a.ops?.length ?? 0) + k
        const table = readTable(stage.dir, design)
        const rec = activeNumbers(table).get(String(n)) ?? [...activeNumbers(table).values()].find(r => (r as { n?: number }).n === n)
        const item = rec ? changeItems(after, baseline, design).find(i => i.key === (rec as { key: string }).key) : undefined
        const plan = item ? revertOps(item, after, baseline) : { ok: false as const, reason: `没有改动项 ${n}` }
        const res = plan.ok ? isolateBySheet(after, plan.ops, ectx) : null
        if (!plan.ok || !res?.ok || res.failed.length) {
          const reason = !plan.ok ? plan.reason : res && !res.ok ? res.reason : (res?.failed[0]?.reason ?? '撤回做不成')
          return {
            total,
            applied: [],
            rejected: [{ op, kind: 'withdraw', target: String(n), code: 'refused', message: `撤回第 ${n} 项做不成：${reason}（整次不落）` }],
            hints: { undescribed: null, note: '没有写入，不算' },
          }
        }
        for (const o of res.ops) {
          const r = applyDesignEdit(after, o, ectx)
          if (r.ok) after = { ...r.design }
        }
        applied.push({ op, kind: 'withdraw', target: String(n) })
      }
      const failedIds: { op: number; ids: Set<string> }[] = []
      for (const [op, raw] of (a.ops ?? []).entries()) {
        const parsed = parseDesignOp(raw, { agent: true })
        const kind =
          raw && typeof raw === 'object' ? String((raw as { edit?: { op?: unknown }; op?: unknown }).edit?.op ?? (raw as { op?: unknown }).op ?? 'op') : 'op'
        const sketch =
          raw && typeof raw === 'object' && typeof (raw as { sketch?: unknown }).sketch === 'string' ? (raw as { sketch: string }).sketch : undefined
        if (!parsed.ok) {
          // WR-18：形状错点名字段与取值
          const f = shapeFieldOf(raw, parsed.error)
          rejected.push({ op, kind, ...(sketch ? { sketch } : {}), code: 'field', message: parsed.error, ...(f ?? {}) })
          failedIds.push({ op, ids: strings(raw) })
          continue
        }
        const o = parsed.value
        const ref = { op, ...opTarget(o, after) }
        const r = applyDesignEdit(after, o, ectx)
        if (!r.ok) {
          // 依赖的前一项没落：这条找不到的 ID 正是前面没落的那条要建的
          const missing = /「([^」]+)」/.exec(r.reason)?.[1]
          const dep = r.code === 'not-found' && missing ? failedIds.find(f => f.ids.has(missing) || [...f.ids].some(x => missing.endsWith(`.${x}`))) : undefined
          const fieldErr = r.code === 'invalid' || r.code === 'id-format' || r.code === 'id-prefix' || /格式不合格|取值必须|必须是/.test(r.reason)
          const code = dep ? 'dependent' : r.code === 'id-taken' || r.code === 'duplicate-relation' ? 'id-conflict' : fieldErr ? 'field' : 'refused'
          const field = code === 'field' ? /\/sketch\/[\w/]*\/(\w+)\b/.exec(r.reason)?.[1] : undefined
          const patch = (o as { edit?: { patch?: Record<string, unknown> } }).edit?.patch
          rejected.push({
            ...ref,
            code,
            message: r.reason,
            ...(field ? { field, ...(patch && field in patch ? { value: patch[field] } : {}) } : {}),
            ...(dep ? { dependsOn: dep.op } : {}),
          })
          failedIds.push({ op, ids: newIds(o) })
          continue
        }
        // WR-4：跨张的关系 ID 冲突
        const iso = isolateBySheet(after, [o], ectx)
        if (iso.ok && iso.failed.length) {
          const reason = iso.failed[0].reason
          const field = /格式不合格|取值必须|必须是/.test(reason) ? (/\/sketch\/[\w/]*\/(\w+)\b/.exec(reason)?.[1] ?? '') : null
          const patch = (o as { edit?: { patch?: Record<string, unknown> } }).edit?.patch
          rejected.push({
            ...ref,
            code: field !== null ? 'field' : CONFLICT.test(reason) ? 'id-conflict' : 'refused',
            message: reason,
            ...(field ? { field, ...(patch && field in patch ? { value: patch[field] } : {}) } : {}),
          })
          failedIds.push({ op, ids: newIds(o) })
          continue
        }
        // 坏字段只丢自己（WR-3）：这一条让哪张草图多了格式错误，就不落
        const errs = (set: Record<string, SketchDef>, mount: string) =>
          set[mount] ? validateSketch(set[mount], { ...vctx, file: `${DESIGNS_DIR}/${design}/${SKETCHES_DIR}/${mount}.yaml`, design: set }).errors : []
        const fresh = r.effects.sketches.flatMap(m => {
          const was = new Set(errs(after, m).map(e => e.message))
          return errs(r.design, m).filter(e => !was.has(e.message))
        })
        if (fresh.length) {
          const e = fresh[0]
          rejected.push({ ...ref, code: 'field', ...(e.path ? { field: e.path.split('.').pop() } : {}), message: e.message })
          failedIds.push({ op, ids: newIds(o) })
          continue
        }
        for (const [from, to] of r.effects.renamedSketches) renames.set(to, renames.get(from) ?? from)
        after = { ...r.design }
        applied.push(ref)
      }
    }
    if (!applied.length) return { total, applied, rejected, hints: { undescribed: null, note: '没有写入，不算', changes: openChanges(stage.dir, design) } }
    // 写：与页面同一个写回（指纹已比，按副本的现状给 baseHash）
    const writes: DesignSketchWrite[] = []
    for (const [mount, def] of Object.entries(after)) {
      const from = renames.get(mount)
      const old = from ?? mount
      if (!from && before.set[mount] === def) continue
      writes.push({ mount, sketch: { ...def, id: design }, baseHash: before.hashes[old] ?? null, ...(from && from !== mount ? { renamedFrom: from } : {}) })
    }
    const gone = new Set(renames.values())
    const removed = Object.keys(before.set)
      .filter(m => !(m in after) && !gone.has(m))
      .map(m => ({ mount: m, baseHash: before.hashes[m] }))
    if (writes.length || removed.length) {
      try {
        saveDesignSketches(stage.modelRoot, ctx.project, design, { sketches: writes, removed }, ctx.root)
      } catch (e) {
        if (e instanceof SketchInvalid)
          return {
            total,
            applied: [],
            rejected: e.validation.errors.map((x, op) => ({ op, kind: 'sheet', code: 'field' as const, message: x.message })),
            hints: { undescribed: null, note: '没有写入，不算' },
          }
        if (e instanceof WriteConflict) throw new WriteFailure('io', e.message)
        throw e
      }
      // DL-3：编号表跟上（AI 写的记 ai）
      const table = reconcileChanges(
        readTable(stage.dir, design),
        changeItems(after, baselineIndex(realDir, design, vctx.index), design),
        { round: stage.version + 1, by: 'ai' },
        new Date().toISOString(),
      )
      fs.writeFileSync(path.join(stage.dir, DESIGNS_DIR, design, CHANGES_FILE), `${JSON.stringify(table, null, 2)}\n`)
    }
    unregisterSketches(stage.modelRoot, ctx.project, design)
    const u = opts.undescribed?.(design, after, changeScope(after, baselineIndex(realDir, design, vctx.index), design))
    const hints: WriteResult['hints'] = {
      ...(!u ? { undescribed: null, note: '没有代码事实（调用方没有给出）' } : 'note' in u ? { undescribed: null, note: u.note } : { undescribed: u.pairs }),
      changes: openChanges(stage.dir, design),
    }
    return {
      total,
      applied,
      rejected,
      hints,
      targets: applied
        .map(x => x.target)
        .filter((t): t is string => !!t)
        .map(t => `m:${t}@design:${design}`),
    }
  })
}

/** TS-14：改动项所在的草图与改动到的模块（模块项的模块；关系项两端——设计里的与基线里删掉的） */
function changeScope(after: SketchSet, baseline: ModelIndex, design: string): { mounts: Set<string>; touched: Set<string> } {
  const items = changeItems(after, baseline, design)
  const rels = new Map(Object.values(after).flatMap(d => (d.relations ?? []).map(r => [r.id, r] as const)))
  const touched = new Set<string>()
  const mounts = new Set<string>()
  for (const i of items) {
    for (const m of [i.mount, ...(i.mounts ?? [])]) mounts.add(m)
    for (const m of i.modules) touched.add(m)
    if (i.entity === 'module') touched.add(i.id)
    for (const r of [...i.relations, ...(i.entity === 'relation' ? [i.id] : [])]) {
      const x = rels.get(r) ?? baseline.relations.get(r)
      if (x) touched.add(x.from).add(x.to)
    }
  }
  return { mounts, touched }
}

/** AP-36（T6 N2）：开着的改动项（没撤回的号），按号排 */
export function openChanges(dir: string, design: string): OpenChange[] {
  return [...activeNumbers(readTable(dir, design)).values()].map(r => ({ n: r.n, key: r.key, summary: r.summary })).sort((a, b) => a.n - b.n)
}

function readTable(dir: string, design: string) {
  try {
    return parseChangeTable(JSON.parse(fs.readFileSync(path.join(dir, DESIGNS_DIR, design, CHANGES_FILE), 'utf8')))
  } catch {
    return parseChangeTable(null)
  }
}

/**
 * C1 explainer write（DR-8，EX-6、EX-24，W5）：判别通过才替换旧图解——当前版本与设计里**同一个** judgeRenarrate（三问、模块存在、新题解过同一套检查），
 * 只在这里判一次：页面「重讲」把重讲块整块（含 AI 多写的事实字段，`fields`）交过来，不在路由里预判。
 * 设计里的图解按设计的索引判（与页面草图视图同一份载荷 readSketchVersion），通过后盖设计依据（EX-15）再写； 设计图解（_design）只过三问。
 * actor 为人、via ui 时记 explainer.renarrate
 */
export async function writeExplainer(
  ctx: WriteCtx,
  a: { design?: string; module: string; html: string; notes?: string; fields?: Record<string, unknown> },
): Promise<WriteResult> {
  const realDir = projectPath(ctx)
  if (a.design) designStatus(realDir, a.design)
  const action = ctx.actor.kind === 'human' && ctx.actor.via === 'ui' ? 'explainer.renarrate' : 'explainer.write'
  const commit = headModel(realDir)?.commit
  const notes =
    a.notes
      ?.split('\n')
      .map(s => s.replace(/^[-*]\s*/, '').trim())
      .filter(Boolean) ?? []
  // 重讲块：kind / module / html / notes 之外的键原样带上，三问按事实对待（DL-8）
  const extra = Object.fromEntries(Object.entries(a.fields ?? {}).filter(([k]) => !['kind', 'module', 'html', 'notes'].includes(k)))
  // EX-27（T6 N14，议）：旧的来历 meta（arch-origin，GIX 任务链接）不随重写留下——写图解时去掉
  const block = { kind: 'renarrate' as const, module: a.module, html: stripOriginMeta(a.html), notes, ...extra }
  return runWrite(ctx, { action, design: a.design }, stage => {
    const one = single('explainer', a.module)
    if (a.design) {
      const v = judgeDesignExplainer(stage.modelRoot, ctx.project, a.design, ctx.root, block)
      if (!v.ok) return one.no('refused', v.reasons.join('；'))
      try {
        const r = saveDesignExplainer(stage.modelRoot, ctx.project, a.design, { target: a.module, html: v.html })
        return {
          ...one.ok('图解已更新'),
          targets: [`m:${a.module}@design:${a.design}`],
          explainer: `${DESIGNS_DIR}/${a.design}/${r.file}`,
          basis: { kind: 'design', design: a.design, version: stage.version + 1 },
        }
      } catch (e) {
        if (e instanceof WriteError) return one.no('refused', e.message)
        throw e
      }
    }
    const r = applyRenarrate(stage.modelRoot, ctx.project, ctx.root, a.module, block as Parameters<typeof applyRenarrate>[4])
    if (!r.applied) return one.no('refused', r.reasons.join('；'))
    return { ...one.ok('图解已更新'), targets: [`m:${a.module}`], explainer: r.path, basis: { kind: 'current', ...(commit ? { commit } : {}) } }
  })
}

/**
 * EX-24（第二十八轮合并后补丁）：设计里的图解的判别——设计的索引（草图视图的载荷）上跑 judgeRenarrate，新题解放进设计索引的 explainers/ 过同一套检查；
 * 通过后按设计的索引盖依据（stampDesignBasis，EX-15）。设计图解 _design 只过三问（按设计根判模块存在），不过模块图解的检查
 */
export function judgeDesignExplainer(
  modelRoot: string,
  project: string,
  design: string,
  root: string,
  block: { kind: 'renarrate'; module: string; html: string; notes: string[] } & Record<string, unknown>,
): { ok: true; html: string } | { ok: false; reasons: string[] } {
  const payload = readSketchVersion(modelRoot, project, design, root)
  if (!payload) return { ok: false, reasons: [`设计「${design}」没有草图，没有可讲的设计索引`] }
  const index = loadModel(payload.files).index
  const target = block.module
  const probe = { ...block, module: target === DESIGN_EXPLAINER ? index.rootId : target } as RenarrateBlock
  const pre = judgeRenarrate(index, probe)
  if (!pre.ok) return pre
  // 设计图解讲整份设计，本来就会点到深处的新模块：只过三问，不套模块图解的那套检查（EX-8 的「只讲下一层」）
  if (target === DESIGN_EXPLAINER) return { ok: true, html: stampDesignBasis(index, target, stripBasisMeta(block.html)) }
  const candidate = loadModel([...payload.files.filter(f => f.path !== pre.path), { path: pre.path, text: block.html }]).index
  const verdict = judgeRenarrate(index, probe, candidate)
  if (!verdict.ok) return verdict
  return { ok: true, html: stampDesignBasis(index, target, stripBasisMeta(block.html)) }
}

/** R-08：决定的 basis 会不会改变原则目录（立 / 修订 / 取代结论）；只带 basedOn 的不会 */
const changesPrinciples = (b: NoteDecision['basis']): boolean => !!b && (!!b.conclusion || !!b.revises || !!b.supersedesConclusions?.length)

/** C1 design note（AP-11、TS-3、DL-92、DL-93）：按条隔离；带 keeps 的决定与 voidNote 要人的原话 */
export async function writeNotes(ctx: WriteCtx, design: string, ops: readonly unknown[]): Promise<WriteResult> {
  designStatus(projectPath(ctx), design)
  if (!Array.isArray(ops) || !ops.length) throw new WriteFailure('usage', 'design note 要给 ops（记录操作的数组）')
  if (ops.some(needsSaid)) requireSaid(ctx, '「保留草图写法」与「这条作废」')
  return runWrite(ctx, { action: 'design.note', design }, stage => {
    const info = designStatus(stage.dir, design)
    if (info.status === 'implemented' || info.status === 'abandoned')
      return {
        total: ops.length,
        applied: [],
        rejected: ops.map((o, op) => ({ op, kind: String((o as { op?: unknown })?.op ?? 'op'), code: 'state' as const, message: '设计已结束，设计记录只看' })),
      }
    let notes = readNotes(stage.dir, design)
    const at = new Date().toISOString()
    const applied: WriteOpRef[] = []
    const rejected: WriteRejected[] = []
    let touched = false
    // AP-77：依据对着当前版本的原则目录查（只在有决定带 basis 时加载一次）
    let principlesCache: { p: ModelIndex['principles'] } | null = null
    const principlesNow = () => (principlesCache ??= { p: loadModel(readModelDir(stage.dir, ctx.root).files).index.principles }).p
    ops.forEach((raw, op) => {
      const kind = String((raw as { op?: unknown })?.op ?? 'op')
      if (kind === 'saveDoc') {
        try {
          const r = saveNote(stage.modelRoot, ctx.project, design, raw as { title?: unknown; text?: unknown; module?: unknown })
          applied.push({ op, kind, target: r.file })
        } catch (e) {
          if (!(e instanceof WriteError)) throw e
          rejected.push({ op, kind, code: 'field', message: e.message })
        }
        return
      }
      const r = applyAgentNoteOp(notes, raw, at)
      if (!r.ok) return void rejected.push({ op, kind, code: /要有|要给|只能|要是/.test(r.reason) ? 'field' : 'refused', message: r.reason })
      // R-08（E3、CL-10）：认可设计即认可它的结论变化。已认可的设计上按写入前后比：
      // 凡让带 basis 的决定失效（作废、被新决定取代）都拒；新增的决定只拒改变原则目录的（立 / 修订 / 取代结论），只带 basedOn 的照收。
      // 要改就先撤回认可（回到待认可），重新说一说再认可
      if (info.status === 'accepted') {
        const before = new Set(liveDecisions(notes).map(d => d.id))
        const after = new Set(liveDecisions(r.notes).map(d => d.id))
        const lost = liveDecisions(notes).filter(d => d.basis && !after.has(d.id))
        const added = liveDecisions(r.notes).filter(d => !before.has(d.id) && changesPrinciples(d.basis))
        if (lost.length || added.length)
          return void rejected.push({
            op,
            kind,
            code: 'state',
            message: `设计已认可：${lost.length ? `会让带依据的决定 ${lost.map(d => d.id).join('、')} 失效` : '新决定会立 / 修订 / 取代结论'}——要先撤回认可回到待认可，重新说一说再认可（E3、CL-10）`,
          })
      }
      // AP-77（第二十九轮）：basis 引不存在或已取代的结论 / 原则，这一条不收（点名 basis.ref 与那个引用）
      if (kind === 'noteDecision') {
        const d = r.notes.decisions.find(x => x.id === r.id)
        const bad = d?.basis ? basisRefProblems(principlesNow(), d, designConclusions(design, r.notes), design, r.notes).filter(x => x.kind !== 'old') : []
        if (bad.length)
          return void rejected.push({ op, kind, code: 'refused', field: 'basis', value: bad[0].ref, message: `basis.ref ${bad[0].ref}：${bad[0].text}` })
      }
      notes = r.notes
      touched = true
      applied.push({ op, kind, target: r.id })
    })
    if (touched) fs.writeFileSync(notesFile(stage.dir, design), serializeNotes(notes))
    return { total: ops.length, applied, rejected }
  })
}

/** C1 design goal（DL-70）：要人的原话；只在起草中 */
export async function setGoal(ctx: WriteCtx, design: string, goal: string): Promise<WriteResult> {
  designStatus(projectPath(ctx), design)
  requireSaid(ctx, '改设计目标')
  return runWrite(ctx, { action: 'design.goal', design }, stage => {
    try {
      setDesignGoal(stage.modelRoot, ctx.project, design, { goal }, ctx.root)
      return single('design.goal', design).ok('目标已更新')
    } catch (e) {
      if (e instanceof WriteError) return single('design.goal', design).no(/只有起草中/.test(e.message) ? 'state' : 'field', e.message)
      throw e
    }
  })
}

const STATUS_LABEL: Record<string, string> = { draft: '起草中', reviewing: '评审中', accepted: '已认可', implemented: '已实现', abandoned: '已放弃' }

/**
 * 设计状态（DL-32–DL-34，TK-1）：accept 来自页面（认可 = 人接手：同一事务登记各张草图的指纹，G0-1 c）；
 * withdraw / abandon 是智能体带人的原话执行（回到起草同一事务去掉这些指纹）
 */
export async function setStatus(
  ctx: WriteCtx,
  design: string,
  a: { action: 'accept' | 'withdraw' | 'abandon'; sketches?: Record<string, string>; estimate?: { modules?: unknown; fresh?: unknown }; say?: unknown },
): Promise<WriteResult> {
  const realDir = projectPath(ctx)
  const from = designStatus(realDir, design).status
  if (a.action !== 'accept') requireSaid(ctx, a.action === 'withdraw' ? '回到起草' : '放弃设计')
  const action = a.action === 'accept' ? 'design.accept' : a.action === 'withdraw' ? 'design.withdraw' : 'design.abandon'
  // DR-25：带说一说认可时，公开理由 = 最终一轮复述
  const sayFinal = a.action === 'accept' ? parseSay(a.say)?.final : undefined
  const wctx = sayFinal ? { ...ctx, reason: sayFinal } : ctx
  return runWrite(wctx, { action, design }, stage => {
    const one = single(action, design)
    try {
      const r = setDesignStatus(stage.modelRoot, ctx.project, design, { action: a.action, sketches: a.sketches, estimate: a.estimate, say: a.say }, ctx.root)
      if (a.action === 'accept') registerSketches(stage.modelRoot, ctx.project, design)
      else unregisterSketches(stage.modelRoot, ctx.project, design)
      const gaps = r.say?.gaps.length ? ` · 带缺口 ${r.say.gaps.length}` : ''
      return {
        ...one.ok(`状态 ${STATUS_LABEL[from] ?? from} → ${STATUS_LABEL[r.status] ?? r.status}${gaps}`),
        ...(r.say ? { say: r.say } : {}),
        targets: [`m:${ROOT_MOUNT}@design:${design}`].slice(0, 0),
      }
    } catch (e) {
      if (e instanceof WriteConflict) return one.no('fingerprint', e.message)
      if (e instanceof WriteError) return one.no('state', e.message)
      throw e
    }
  })
}

/** C1 design handoff（DL-110）：加项按键去重、分配 h<N>；关项只认编号、找不到拒绝不新建、要人的原话 */
export async function handoff(
  ctx: WriteCtx,
  design: string,
  a: { add?: { text: string; module?: string; file?: string; command?: string; after?: 'merge' }[]; close?: { id: string; outcome: 'done' | 'dropped' }[] },
): Promise<WriteResult> {
  designStatus(projectPath(ctx), design)
  const adds = a.add ?? []
  const closes = a.close ?? []
  if (!adds.length && !closes.length) throw new WriteFailure('usage', 'design handoff 要 --add 或 --close')
  if (closes.length) requireSaid(ctx, '交接关项')
  return runWrite(ctx, { action: closes.length ? 'design.handoff.close' : 'design.handoff.add', design }, stage => {
    let notes = readNotes(stage.dir, design)
    const at = new Date().toISOString()
    const applied: WriteOpRef[] = []
    const rejected: WriteRejected[] = []
    adds.forEach((x, op) => {
      const r = addHandoff(notes, x, 'ai', at)
      if (!r.ok) return void rejected.push({ op, kind: 'add', code: 'field', message: r.reason })
      notes = r.notes
      applied.push({ op, kind: 'add', target: r.id })
    })
    closes.forEach((x, k) => {
      const op = adds.length + k
      const r = closeHandoffById(notes, x.id, x.outcome, 'ai', at)
      if (!r.ok) return void rejected.push({ op, kind: 'close', target: String(x.id), code: /outcome/.test(r.reason) ? 'field' : 'refused', message: r.reason })
      notes = r.notes
      applied.push({ op, kind: 'close', target: r.id })
    })
    if (applied.length) fs.writeFileSync(notesFile(stage.dir, design), serializeNotes(notes))
    return { total: adds.length + closes.length, applied, rejected }
  })
}

export interface EarlyPreview {
  plan: IntentPlan
  active: { at: string; what: string[] } | null
}

/** C1 sketch early（X50、TK-5）：preview 只读；apply / revert 要人的原话 */
export async function early(ctx: WriteCtx, design: string, a: { action: 'preview' | 'apply' | 'revert' }): Promise<WriteResult & { preview?: EarlyPreview }> {
  designStatus(projectPath(ctx), design)
  if (a.action !== 'preview') requireSaid(ctx, a.action === 'apply' ? '提前生效' : '撤回提前生效')
  const action = a.action === 'revert' ? 'design.early.revert' : 'design.early'
  return runWrite<{ preview?: EarlyPreview }>(ctx, { action, design }, stage => {
    const one = single(action, design)
    try {
      if (a.action === 'preview') {
        const plan = earlyPlan(ctx.modelRoot, ctx.project, design, ctx.root)
        const act = activeEarly(ctx.modelRoot, ctx.project, design)
        return {
          ...one.ok(plan.edits.length ? `将写 ${plan.edits.length} 处` : '没有要写的'),
          dryRun: true,
          extra: { preview: { plan, active: act ? { at: act.at, what: act.what } : null } },
        }
      }
      const r =
        a.action === 'apply' ? applyEarly(stage.modelRoot, ctx.project, design, ctx.root, 'cli') : revertEarly(stage.modelRoot, ctx.project, design, 'cli')
      return one.ok(r.noop ? '空操作：没有要写或要撤回的' : `${a.action === 'apply' ? '已提前生效' : '已撤回提前生效'}：${r.files.join('、')}`)
    } catch (e) {
      if (e instanceof WriteError) return one.no('state', e.message)
      throw e
    }
  })
}

/** C1 sketch archive（X3、DL-47–DL-50）：preview 只读；归档要人的原话；三关不过 state、message 列哪一关 */
export async function archive(
  ctx: WriteCtx,
  design: string,
  a: { preview?: boolean },
  opts: ArchiveOptions = {},
): Promise<WriteResult & { preview?: ReturnType<typeof archivePreview> }> {
  const realDir = projectPath(ctx)
  designStatus(realDir, design)
  if (!a.preview) requireSaid(ctx, '归档')
  const withBase: ArchiveOptions = { ...opts, baseFiles: c => readModelAt(realDir, c) }
  return runWrite<{ preview?: ReturnType<typeof archivePreview> }>(ctx, { action: 'design.archive', design }, stage => {
    const one = single('design.archive', design)
    try {
      if (a.preview) {
        const preview = archivePreview(ctx.modelRoot, ctx.project, design, ctx.root, opts)
        return { ...one.ok(preview.reason ? `不能归档：${preview.reason}` : '可以归档'), dryRun: true, extra: { preview } }
      }
      const r = archiveDesign(stage.modelRoot, ctx.project, design, ctx.root, withBase)
      return one.ok(r.outcome === 'promote' ? `已晋升：${(r.promotedAll ?? []).join('、')}` : '已归档：设计状态改为已实现')
    } catch (e) {
      if (e instanceof WriteError) return one.no('state', e.message)
      throw e
    }
  })
}

/** C1 role set（U11、M16）：要人的原话（G0-3 a）；none 去掉；草图里写了 role 的以草图为准（拒绝） */
export async function setRole(ctx: WriteCtx, a: { module: string; role: ModuleRole | 'none' }): Promise<WriteResult> {
  requireSaid(ctx, '设角色')
  if (a.role !== 'none' && !MODULE_ROLES.includes(a.role)) throw new WriteFailure('usage', `role 只能是 ${MODULE_ROLES.join(' / ')} / none`)
  return runWrite(ctx, { action: 'role.set' }, stage => {
    const one = single('role.set', a.module)
    const { index } = loadModel(readModelDir(stage.dir, ctx.root).files)
    const m = index.modules.get(a.module)
    if (!m) return one.no('refused', `模块不存在：${a.module}`)
    if (m.role && m.roleFrom !== 'roles') return one.no('refused', `「${a.module}」的 role 已由草图写为 ${m.role}，请在草图里改（M16）`)
    const file = path.join(stage.dir, ROLES_FILE)
    fs.mkdirSync(path.dirname(file), { recursive: true })
    const doc = openDoc(file, 'roles: {}\n')
    if (!doc.has('roles') || !isMap(doc.get('roles'))) doc.set('roles', doc.createNode({}))
    if (a.role === 'none') {
      if (!doc.hasIn(['roles', a.module])) return one.no('refused', `roles 里没有「${a.module}」`)
      doc.deleteIn(['roles', a.module])
    } else doc.setIn(['roles', a.module], a.role)
    save(file, doc, ctx.root, stage.modelRoot, ctx.project)
    return { ...one.ok(a.role === 'none' ? `去掉「${a.module}」的角色` : `「${a.module}」的角色设为 ${a.role}`), targets: [`m:${a.module}`] }
  })
}

// ── 当前描述（B1） ──

/** AP-37：describe write 能写的文件——AI 拥有的当前描述 modules/、scenarios/ 下的 YAML（人拥有的意图、草图、规则、治理一概不收） */
export const DESCRIBE_PATH = /^(modules|scenarios)\/(?:[\w.-]+\/)*[\w.-]+\.ya?ml$/

export interface DescribeFileInput {
  /** 相对项目描述目录，如 modules/pipeline.yaml */
  path: string
  /** 文件全文；delete 时不给 */
  yaml?: string
  /** 删掉这个文件（模块拆走、场景作废） */
  delete?: boolean
  /** 读取时的指纹（sha1；文件原本没有写空串）：不符这一份不落（fingerprint） */
  expect?: string
}

/**
 * C1 describe write（T6 B1，AP-37–AP-39，议）：智能体按代码更新当前描述——按整份文件写 modules/、scenarios/，可选同时推进 system.yaml 的 source.commit
 * （stale 的「描述已包含合入后的头」看它）。走写入层事务：先校验（路径、人拥有、指纹、格式），再写，记一条 describe.write 决定记录。
 * 格式按 loadModel 判：写后比写前多出的错误（error）算这一批的格式错，**整批不落**（AP-38），逐条列在 rejected 里。原话不强制；有设计时带上（只做关联，不算设计版本）。
 */
export async function writeDescription(
  ctx: WriteCtx,
  a: { design?: string; files: readonly DescribeFileInput[]; sourceCommit?: string },
): Promise<WriteResult> {
  const realDir = projectPath(ctx)
  if (a.design) designStatus(realDir, a.design)
  if (!a.files.length && !a.sourceCommit) throw new WriteFailure('usage', 'describe write 要给文件（--file 或 files）或 --source-commit')
  if (a.sourceCommit !== undefined && !/^[0-9a-f]{7,40}$/.test(a.sourceCommit))
    throw new WriteFailure('usage', `source-commit 要是提交号（7–40 位十六进制）：${a.sourceCommit}`)
  return runWrite(ctx, { action: 'describe.write', ...(a.design ? { design: a.design } : {}) }, stage => {
    const owned = new Set(Object.keys(readOwned(governanceDir(stage.modelRoot, ctx.project))?.files ?? {}))
    const before = readModelDir(stage.dir, ctx.root).files
    const errKey = (i: { code: string; file?: string; message: string }) => `${i.code}|${i.file ?? ''}|${i.message}`
    const was = new Set(
      loadModel(before)
        .issues.filter(i => i.severity === 'error')
        .map(errKey),
    )
    const applied: WriteOpRef[] = []
    const rejected: WriteRejected[] = []
    const total = a.files.length + (a.sourceCommit ? 1 : 0)
    const ok: { op: number; rel: string; file: DescribeFileInput }[] = []
    a.files.forEach((f, op) => {
      const rel = path.posix.normalize(String(f.path ?? '').replace(/\\/g, '/'))
      const ref = { op, kind: f.delete ? 'delete' : 'file', target: rel }
      if (!DESCRIBE_PATH.test(rel) || rel.split('/').includes('..'))
        return void rejected.push({
          ...ref,
          code: 'refused',
          field: 'path',
          value: f.path,
          message: `只能写当前描述的 modules/、scenarios/ 下的 YAML：${f.path}`,
        })
      if (owned.has(rel)) return void rejected.push({ ...ref, code: 'refused', message: `「${rel}」是人拥有的文件（登记在 owned.json），智能体不写` })
      if (ok.some(x => x.rel === rel)) return void rejected.push({ ...ref, code: 'id-conflict', message: `同一批里「${rel}」写了两次` })
      const abs = path.join(stage.dir, rel)
      const actual = fs.existsSync(abs) ? sha1(fs.readFileSync(abs, 'utf8')) : ''
      if (f.expect !== undefined && f.expect !== actual)
        return void rejected.push({ ...ref, code: 'fingerprint', expected: f.expect, actual, message: '文件在读取后被改过，重新读取后再写' })
      if (f.delete && !actual) return void rejected.push({ ...ref, code: 'refused', message: `没有这个文件：${rel}` })
      if (!f.delete && typeof f.yaml !== 'string') return void rejected.push({ ...ref, code: 'field', field: 'yaml', message: '缺文件内容' })
      ok.push({ op, rel, file: f })
    })
    for (const { rel, file } of ok) {
      const abs = path.join(stage.dir, rel)
      if (file.delete) fs.rmSync(abs, { force: true })
      else {
        fs.mkdirSync(path.dirname(abs), { recursive: true })
        fs.writeFileSync(abs, file.yaml!.endsWith('\n') ? file.yaml! : `${file.yaml}\n`)
      }
    }
    const scOp = a.files.length
    if (a.sourceCommit) {
      const file = path.join(stage.dir, 'system.yaml')
      const doc = openDoc(file, 'system: {}\n')
      doc.setIn(['system', 'source', 'commit'], a.sourceCommit)
      fs.writeFileSync(file, doc.toString({ lineWidth: 0 }))
    }
    // AP-38：格式——写后多出的错误；有就整批不落
    const fresh = loadModel(readModelDir(stage.dir, ctx.root).files).issues.filter(i => i.severity === 'error' && !was.has(errKey(i)))
    if (fresh.length) {
      const byOp = new Map(ok.map(x => [x.rel, x.op]))
      const hit = new Set<number>()
      for (const i of fresh) {
        const op = i.file && byOp.has(i.file) ? byOp.get(i.file)! : (ok[0]?.op ?? scOp)
        hit.add(op)
        const rel = ok.find(x => x.op === op)?.rel
        rejected.push({
          op,
          kind: 'file',
          ...(rel ? { target: rel } : {}),
          code: 'field',
          ...(i.path ? { field: i.path } : {}),
          message: `${i.file && i.file !== rel ? `${i.file}：` : ''}${i.message}（${i.code}）`,
        })
      }
      for (const x of ok)
        if (!hit.has(x.op))
          rejected.push({ op: x.op, kind: x.file.delete ? 'delete' : 'file', target: x.rel, code: 'refused', message: '同一批有格式错，整批不落（AP-38）' })
      return { total, applied: [], rejected: rejected.sort((p, q) => p.op - q.op), hints: { note: '没有写入，不算' } }
    }
    if (rejected.length && ok.length === 0 && !a.sourceCommit) return { total, applied, rejected, hints: { note: '没有写入，不算' } }
    for (const x of ok) applied.push({ op: x.op, kind: x.file.delete ? 'delete' : 'file', target: x.rel })
    if (a.sourceCommit) applied.push({ op: scOp, kind: 'source.commit', target: a.sourceCommit })
    return {
      total,
      applied,
      rejected,
      hints: { note: '描述已更新：用 tasks --design <设计> 看核验、stale 看过期' },
      targets: ok.map(x => `f:${x.rel}`),
    }
  })
}

// ── 界面认可（页面端点） ──

/** 认可偏差（X4）：理由必填 */
export async function acceptDeviation(ctx: WriteCtx, design: string, a: { deviation: string; reason: string }): Promise<WriteResult> {
  designStatus(projectPath(ctx), design)
  if (!a.reason?.trim()) throw new WriteFailure('usage', '认可偏差必须写理由（X4）')
  return runWrite({ ...ctx, reason: a.reason }, { action: 'deviation.accept', design }, stage => {
    const one = single('deviation.accept', a.deviation)
    try {
      appendAccepted(stage.modelRoot, ctx.project, design, a.deviation, a.reason, ctx.root)
      return { ...one.ok('认可 1 条偏差'), targets: [`x:${a.deviation}@design:${design}`] }
    } catch (e) {
      if (e instanceof WriteError) return one.no('refused', e.message)
      throw e
    }
  })
}

/** DL-109、W4-2：核心模块没有入边的「写理由放行」——design.yaml 的 waivers（人拥有，登记指纹） */
export async function waiveInbound(ctx: WriteCtx, design: string, a: { module: string; reason: string }): Promise<WriteResult> {
  designStatus(projectPath(ctx), design)
  if (!a.reason?.trim()) throw new WriteFailure('usage', '放行必须写理由（W4-2）')
  return runWrite({ ...ctx, reason: a.reason }, { action: 'inbound.waive', design }, stage => {
    const one = single('inbound.waive', a.module)
    const file = path.join(stage.dir, DESIGNS_DIR, design, 'design.yaml')
    const doc = openDoc(file, '')
    if (!isMap(doc.get('design'))) return one.no('refused', 'design.yaml 缺少顶层键 design')
    const list = (doc.getIn(['design', 'waivers']) as { items?: unknown[] } | undefined)?.items ?? []
    if (list.some(i => isMap(i) && i.get('module') === a.module && i.get('kind') === 'inbound')) return one.no('refused', `「${a.module}」已经放行过`)
    const node = doc.createNode({ kind: 'inbound', module: a.module, reason: a.reason.trim(), at: today() })
    node.flow = true
    if (list.length) (doc.getIn(['design', 'waivers']) as { items: unknown[] }).items.push(node)
    else doc.setIn(['design', 'waivers'], doc.createNode([node]))
    save(file, doc, ctx.root, stage.modelRoot, ctx.project)
    return { ...one.ok(`放行「${a.module}」没有调用方`), targets: [`m:${a.module}@design:${design}`] }
  })
}

const wrapLegacy = (kind: Parameters<typeof single>[0], target: string | undefined, fn: () => void, summary: string): BodyOut => {
  try {
    fn()
    return single(kind, target).ok(summary)
  } catch (e) {
    if (e instanceof WriteError) return single(kind, target).no('refused', e.message)
    throw e
  }
}

/** Z1、Z6：确认记录（页面「确认」与命令行 review） */
export async function appendReviewed(ctx: WriteCtx, entries: readonly unknown[]): Promise<WriteResult> {
  if (!Array.isArray(entries) || !entries.length) throw new WriteFailure('usage', '没有要写的确认记录')
  return runWrite(ctx, { action: 'reviewed' }, stage =>
    wrapLegacy(
      'reviewed',
      undefined,
      () => legacyReviewed(stage.modelRoot, ctx.project, entries, ctx.root, { origin: ctx.actor.via === 'ui' ? 'page' : 'cli' }),
      `确认 ${entries.length} 个模块`,
    ),
  )
}

/** B3：架构规则例外（理由必填） */
export async function appendAllow(ctx: WriteCtx, a: { from: string; to: string; rule?: string; reason: string }): Promise<WriteResult> {
  if (!a.reason?.trim()) throw new WriteFailure('usage', '例外必须写理由（U5）')
  return runWrite({ ...ctx, reason: a.reason }, { action: 'allow' }, stage =>
    wrapLegacy(
      'allow',
      `${a.from}->${a.to}`,
      () => legacyAllow(stage.modelRoot, ctx.project, a as Parameters<typeof legacyAllow>[2], ctx.root),
      `例外 ${a.from} → ${a.to}`,
    ),
  )
}

/** B4：源码忽略项（理由必填） */
export async function appendIgnore(ctx: WriteCtx, a: { pattern: string; reason: string }): Promise<WriteResult> {
  if (!a.reason?.trim()) throw new WriteFailure('usage', '忽略必须写理由')
  return runWrite({ ...ctx, reason: a.reason }, { action: 'ignore' }, stage =>
    wrapLegacy('ignore', a.pattern, () => legacyIgnore(stage.modelRoot, ctx.project, a.pattern, ctx.root), `忽略 ${a.pattern}`),
  )
}

/** PO-8：own 的预览——将登记的文件与此刻的指纹（null = 文件已删、要去掉条目） */
export function ownPreview(modelRoot: string, project: string, files?: readonly string[]): { files: Record<string, string | null> } {
  const dir = resolveProjectDir(modelRoot, project) ?? path.join(modelRoot, project)
  if (!files?.length) return { files: ownedHashes(dir) }
  return {
    files: Object.fromEntries(files.map(f => [f, fs.existsSync(path.join(dir, f)) ? ownedFingerprint(fs.readFileSync(path.join(dir, f), 'utf8')) : null])),
  }
}

/** X6、OW-1、PO-8：登记人拥有文件的指纹；页面必带 expect（预览时看到的那一版），不符整次 fingerprint */
export async function own(ctx: WriteCtx, a: { files?: string[]; expect?: Record<string, string | null> }): Promise<WriteResult> {
  return runWrite(ctx, { action: 'own' }, stage => {
    const one = single('own', a.files?.join(',') ?? 'all')
    if (a.expect) {
      const now = ownPreview(ctx.modelRoot, ctx.project, a.files).files
      const keys = new Set([...Object.keys(now), ...Object.keys(a.expect)])
      const off = [...keys].find(k => (now[k] ?? null) !== (a.expect![k] ?? null) || !(k in a.expect!) || !(k in now))
      if (off)
        return one.no('fingerprint', '文件在你打开确认后又改过，请重新查看再认可', {
          expected: String(a.expect[off] ?? ''),
          actual: String(now[off] ?? ''),
          target: off,
        })
    }
    try {
      const r = registerOwned(stage.modelRoot, ctx.project, new Date().toISOString(), a.files)
      return one.ok(`登记 ${r.files.length} 个文件的指纹${r.removed.length ? `、去掉 ${r.removed.length} 条` : ''}`)
    } catch (e) {
      if (e instanceof Error && e.constructor.name === 'OwnedFilesError') throw new WriteFailure('usage', e.message)
      throw e
    }
  })
}

/** PO-8：基线的 token = 拟写基线内容（排序后的违规键、环度、清晰度）的 SHA-1 */
export const baselineToken = (b: Baseline): string =>
  sha1(JSON.stringify({ violations: [...b.violations].sort(), cyclicity: b.cyclicity, ...(b.clarity ? { clarity: b.clarity } : {}) }))

/** PO-8：基线的预览——拟写内容的计数与 token（页面二次确认时带回 expect.token）；两个提交号只作展示 */
export async function baselinePreview(
  make: () => Baseline | Promise<Baseline>,
  commits: { source?: string | null; description?: string | null } = {},
): Promise<{
  violations: number
  cycles: Baseline['cyclicity']
  clarity: Baseline['clarity'] | null
  sourceCommit: string | null
  descriptionCommit: string | null
  token: string
}> {
  const b = await make()
  return {
    violations: b.violations.length,
    cycles: b.cyclicity,
    clarity: b.clarity ?? null,
    sourceCommit: commits.source ?? b.commit ?? null,
    descriptionCommit: commits.description ?? null,
    token: baselineToken(b),
  }
}

/** U7、PO-8：写治理基线；make 由调用方给（要代码事实与量具）；页面必带 expect.token */
export async function baseline(ctx: WriteCtx, a: { expect?: { token: string } }, make: () => Baseline | Promise<Baseline>): Promise<WriteResult> {
  return runWrite(ctx, { action: 'baseline' }, async stage => {
    const one = single('baseline', GOVERNANCE_DIR)
    const b = await make()
    if (a.expect && a.expect.token !== baselineToken(b))
      return one.no('fingerprint', '文件在你打开确认后又改过，请重新查看再认可', { expected: a.expect.token, actual: baselineToken(b) })
    writeBaseline(governanceDir(stage.modelRoot, ctx.project), b)
    return one.ok(`基线：违规 ${b.violations.length} 处`)
  })
}

export { OWNED_FILE }
export type { RawFile }
