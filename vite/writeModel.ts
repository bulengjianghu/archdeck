/**
 * 描述写入（B1–B6，ADR-0019、ADR-0023）：页面只能追加人拥有的内容——设计某一轮的评审意见（design.yaml feedback）、认可的偏差（design.yaml accepted，X4）、
 * 架构规则的例外（rules.yaml 的 rules.allow）、源码忽略项（source-ignore.yaml 的 sourceIgnore）、确认记录（reviewed.yaml 的 reviewed，Z1、Z6，
 * 同一模块再次确认时更新那一条）；归档 / 晋升改设计状态、晋升时整份替换持久草图（X3）。
 * AI 生成的部分（modules/、scenarios/、system.yaml 等）不写。只追加、不删改；用 YAML 文档模型修改，保留注释与其他内容；写后更新指纹（X6）。
 * 写后由开发服务器的文件监听推送 arch-model:changed，页面按 N5 重新加载。
 *
 * 约定（草图归档调用，Z6）：`appendReviewed(modelRoot, project, entries)` 一次写多条，entries 的每条为
 * `{ module, at, hash, summary, source, note? }`（ReviewedInput，由模型层 `reviewEntries(index, ids, { source: 'sketch:<设计 ID>' })` 构造）；
 * 同一模块已有记录时更新那一条，否则追加；返回写进的文件与更新 / 追加的模块 ID。
 * 每条的 hash 必须等于用当前描述算出的 reviewHash，不符即拒绝整次写入；每次写入在 governance/ledger.jsonl 追加一行（Z6）。
 */
import fs from 'node:fs'
import path from 'node:path'
import { isMap, isScalar, isSeq, parseDocument, visit, type Document } from 'yaml'
import {
  MODULE_ROLES,
  ROLES_FILE,
  RULE_KINDS,
  approvalDrift,
  archiveGates,
  archiveVerdict,
  checkSketches,
  designTransition,
  designCover,
  estimateGap,
  explainerCopyPlan,
  gateContext,
  needsRatchet,
  isReviewSource,
  designUnproven,
  type ConfirmStatus,
  promotionPatch,
  type LintDelta,
  type PromotionSummary,
  type RawFile,
  type SketchDef,
  type SketchEntity,
  loadModel,
  parseDesignSketches,
  reviewEntries,
  reviewHash,
  reviewHashes,
  isReviewable,
  sketchModules,
  type ArchivePreview,
  type ArchiveVerdict,
  type EstimateGap,
  type ModelIndex,
  type ModuleRole,
  type ReviewedInput,
  type ReviewedOrigin,
  type RuleKind,
} from '../src/model'
import { DESIGNS_DIR, designSketches, isProjectId, listRevisionDirs, readDesignExplainers, readDesignInfo, readModelDir, sketchHash } from './readModelDir'
import { appendLedger, governanceDir, touchOwned } from './governanceStore'
import { readModelAt } from './readGit'

export class WriteError extends Error {}

export type WriteResult = { file: string }

export const today = () => new Date().toISOString().slice(0, 10)

/** 打开 YAML 文档（解析失败拒绝写）；草图写回共用（access.writer.sketch） */
export function openDoc(file: string, empty: string): Document {
  const text = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : empty
  const doc = parseDocument(text)
  if (doc.errors.length) throw new WriteError(`${path.basename(file)} 解析失败：${doc.errors[0].message.split('\n')[0]}，请先修好再写`)
  return doc
}

/** 写回并更新指纹（X6）：file 为绝对路径，modelRoot / project 给出它相对项目描述目录的位置 */
export function save(file: string, doc: Document, root: string, modelRoot: string, project: string): WriteResult {
  fs.writeFileSync(file, doc.toString({ lineWidth: 0 }))
  touchOwned(modelRoot, project, path.relative(path.join(modelRoot, project), file).split(path.sep).join('/'))
  return { file: path.relative(root, file).split(path.sep).join('/') }
}

export function projectDir(modelRoot: string, project: string): string {
  const dir = path.join(modelRoot, project)
  if (!isProjectId(project) || !fs.existsSync(path.join(dir, 'system.yaml'))) throw new WriteError(`项目不存在：${project}`)
  return dir
}

/** B2：在设计某一轮的 feedback 后追加一段评审意见（前加日期）；revisions[] 里还没有该轮的条目时新建 { id, feedback }（轮次从目录发现，E8） */
export function appendFeedback(modelRoot: string, project: string, design: string, revision: string, text: string, root: string): WriteResult {
  const body = text.trim()
  if (!body) throw new WriteError('评审意见不能为空')
  if (!isProjectId(design) || !isProjectId(revision)) throw new WriteError('设计或轮次 ID 不合法')
  const file = path.join(projectDir(modelRoot, project), DESIGNS_DIR, design, 'design.yaml')
  if (!fs.existsSync(file)) throw new WriteError(`设计不存在：${design}`)
  const doc = openDoc(file, '')
  if (!isMap(doc.get('design'))) throw new WriteError('design.yaml 缺少顶层键 design')
  let revs = doc.getIn(['design', 'revisions'])
  if (revs !== undefined && !isSeq(revs)) throw new WriteError('design.revisions 不是列表')
  let rev = isSeq(revs) ? revs.items.find(r => isMap(r) && r.get('id') === revision) : undefined
  if (!rev) {
    if (!listRevisionDirs(path.dirname(file)).includes(revision)) throw new WriteError(`轮次不存在：${design} / ${revision}`)
    if (!isSeq(revs)) {
      doc.setIn(['design', 'revisions'], doc.createNode([]))
      revs = doc.getIn(['design', 'revisions'])
    }
    rev = doc.createNode({ id: revision })
    ;(revs as { items: unknown[] }).items.push(rev)
  }
  if (!isMap(rev)) throw new WriteError(`轮次不存在：${design} / ${revision}`)
  const before = rev.get('feedback')
  const entry = `（${today()} 页面记录）${body}`
  rev.set('feedback', typeof before === 'string' && before.trim() ? `${before.trimEnd()}\n\n${entry}\n` : `${entry}\n`)
  return save(file, doc, root, modelRoot, project)
}

export interface AllowInput {
  from: string
  to: string
  rule?: RuleKind
  reason: string
}

/** B3：在 rules.allow 追加一条例外；两端必须是存在的模块，理由必填，同一条已有时拒绝 */
export function appendAllow(modelRoot: string, project: string, input: AllowInput, root: string): WriteResult {
  const dir = projectDir(modelRoot, project)
  const reason = input.reason?.trim()
  if (!reason) throw new WriteError('例外必须写理由（U5）')
  if (input.rule !== undefined && !RULE_KINDS.includes(input.rule)) throw new WriteError(`rule 只能是 ${RULE_KINDS.join(' / ')}`)
  const { index } = loadModel(readModelDir(dir, root).files)
  for (const id of [input.from, input.to]) if (!index.modules.has(id)) throw new WriteError(`模块不存在：${id}`)
  const file = path.join(dir, index.model.rulesSrc?.file ?? 'rules.yaml')
  const doc = openDoc(file, 'rules: {}\n')
  if (!doc.has('rules') || !isMap(doc.get('rules'))) doc.set('rules', doc.createNode({}))
  const allow = doc.getIn(['rules', 'allow'])
  if (allow !== undefined && !isSeq(allow)) throw new WriteError('rules.allow 不是列表')
  const same = (a: unknown) => isMap(a) && a.get('from') === input.from && a.get('to') === input.to && (a.get('rule') ?? undefined) === input.rule
  if (isSeq(allow) && allow.items.some(same)) throw new WriteError('这条例外已经存在')
  const node = doc.createNode({ from: input.from, to: input.to, ...(input.rule ? { rule: input.rule } : {}), reason: `${reason}（${today()} 页面记录）` })
  node.flow = true
  if (isSeq(allow)) allow.items.push(node)
  else doc.setIn(['rules', 'allow'], doc.createNode([node]))
  return save(file, doc, root, modelRoot, project)
}

/** B4：在 source-ignore.yaml 的 sourceIgnore 追加一个 glob；没有文件时新建；已存在的拒绝 */
export function appendIgnore(modelRoot: string, project: string, pattern: string, root: string): WriteResult {
  const dir = projectDir(modelRoot, project)
  const p = pattern?.trim()
  if (!p || /[\n\r]/.test(p) || p.startsWith('/') || p.split('/').includes('..')) throw new WriteError('忽略项必须是相对源码根目录的 glob，不含 ..')
  const file = path.join(dir, 'source-ignore.yaml')
  const doc = openDoc(file, 'sourceIgnore: []\n')
  const list = doc.get('sourceIgnore')
  if (list !== undefined && !isSeq(list)) throw new WriteError('sourceIgnore 不是列表')
  if (isSeq(list) && list.items.some(i => (i as { value?: unknown }).value === p)) throw new WriteError(`已在忽略清单中：${p}`)
  if (isSeq(list)) {
    list.flow = false
    list.items.push(doc.createNode(p))
  } else doc.set('sourceIgnore', doc.createNode([p]))
  return save(file, doc, root, modelRoot, project)
}

/** X4：在设计的 accepted 追加一条认可的偏差；理由必填；同一键已有时拒绝 */
export function appendAccepted(modelRoot: string, project: string, design: string, deviation: string, reason: string, root: string): WriteResult {
  const key = deviation?.trim()
  const why = reason?.trim()
  if (!key || /[\n\r]/.test(key)) throw new WriteError('偏差的键不合法')
  if (!why) throw new WriteError('认可偏差必须写理由（X4）')
  if (!isProjectId(design)) throw new WriteError('设计 ID 不合法')
  const file = path.join(projectDir(modelRoot, project), DESIGNS_DIR, design, 'design.yaml')
  if (!fs.existsSync(file)) throw new WriteError(`设计不存在：${design}`)
  const doc = openDoc(file, '')
  if (!isMap(doc.get('design'))) throw new WriteError('design.yaml 缺少顶层键 design')
  const list = doc.getIn(['design', 'accepted'])
  if (list !== undefined && !isSeq(list)) throw new WriteError('design.accepted 不是列表')
  if (isSeq(list) && list.items.some(a => isMap(a) && a.get('deviation') === key)) throw new WriteError('这条偏差已经认可过')
  const node = doc.createNode({ deviation: key, reason: why, at: today() })
  node.flow = true
  if (isSeq(list)) list.items.push(node)
  else doc.setIn(['design', 'accepted'], doc.createNode([node]))
  return save(file, doc, root, modelRoot, project)
}

export interface ArchiveResult extends WriteResult {
  outcome: ArchiveVerdict['outcome']
  /** 归档：写入的确认记录条数（更新 + 追加）与文件；草图没有覆盖现有模块时为 0、不写文件 */
  reviewed?: { count: number; file: string }
  /** 晋升：被替换的持久草图文件（第一张；多张时见 promotedAll） */
  promoted?: string
  /** 晋升：全部被替换的持久草图文件 */
  promotedAll?: string[]
  /** DL-49：认可时的估算与实际改了的模块 */
  gap: EstimateGap
  /** EX-16（R1）：设计里的模块图解——复制到当前版本的、当前版本已有同名而没覆盖的、模块不在当前版本的；设计里没有图解时省略 */
  explainers?: { copied: string[]; kept: string[]; skipped: string[] }
}

/** EX-16：归档时把设计里的模块图解复制到当前版本 explainers/（作初稿，去掉设计的依据）；同名不覆盖、模块不在当前版本不复制 */
export function copyDesignExplainers(
  modelRoot: string,
  project: string,
  design: string,
  current: ModelIndex,
): { copied: string[]; kept: string[]; skipped: string[] } {
  const dir = projectDir(modelRoot, project)
  const plan = explainerCopyPlan(readDesignExplainers(path.join(dir, DESIGNS_DIR, design)), current)
  const copied: string[] = []
  const kept = [...plan.kept]
  for (const c of plan.copy) {
    const dest = path.join(dir, c.file)
    // 计划与写之间文件出现了（别处刚写）：同样不覆盖
    if (fs.existsSync(dest)) {
      kept.push(c.module)
      continue
    }
    fs.mkdirSync(path.dirname(dest), { recursive: true })
    fs.writeFileSync(dest, c.html)
    copied.push(c.module)
  }
  return { copied, kept, skipped: plan.skipped }
}

/**
 * X3：归档 / 晋升。先对当前版本核验（含认可的偏差），不一致即拒绝；
 * until-implemented → design.yaml 的 status 改为 implemented，并经确认层写入草图覆盖的模块的确认记录（reviewEntries 按确认层的口径算指纹与摘要，appendReviewed 逐条更新或追加，来源 sketch:<设计 ID>，Z6）；
 * 确认记录先写、设计状态后改：记录校验不过时整次归档不生效。
 * supersedes → 草图整份（含 layout，X15）替换 intent/<ID>.yaml（id 改为被替换者、lifetime persistent、去掉 supersedes），状态同样改为 implemented。
 * 设计有多张草图（X9）时逐张核验（血缘与封闭按全设计），全部一致才归档；声明 supersedes 的那些晋升，其余为覆盖的模块写确认记录。
 */
export interface ArchiveOptions {
  /** 第二关：当前版本的门禁错误（U8 的 rule.new、cycle.grew），errors 为 null 表示代码事实不可得、note 给原因 */
  ratchet?: (index: ModelIndex) => { errors: readonly { message: string }[] | null; note?: string; relations?: ReadonlyMap<string, ConfirmStatus> }
  /** X49：晋升前后当前版本的 lint 问题数（同棘轮的时机才算）；没给时预览写「没算」 */
  lint?: (before: readonly RawFile[], after: readonly RawFile[]) => { delta: LintDelta | null; note?: string }
}

/** 写 YAML 节点：标量数组用行内写法（与人拥有文件的写法一致） */
function yamlNode(doc: Document, value: unknown) {
  const node = doc.createNode(value)
  visit(node as Parameters<typeof visit>[0], {
    Seq(_, n) {
      if (n.items.every(i => isScalar(i))) n.flow = true
    },
  })
  return node
}

/** X48：一张 supersedes 草图晋升后的持久草图文本——草图文档按合并补丁补上持久草图里没写的字段 */
function promotedSketch(
  dir: string,
  entity: SketchEntity,
  versions: readonly ModelIndex[],
): { target: string; file: string; text: string; summary: PromotionSummary } {
  const target = entity.def.supersedes!
  if (!isProjectId(target)) throw new WriteError(`supersedes 不合法：${target}`)
  const file = `intent/${target}.yaml`
  const dest = path.join(dir, file)
  const sdoc = openDoc(path.join(dir, entity.file), '')
  const pdoc = fs.existsSync(dest) ? openDoc(dest, '') : null
  const prev = (pdoc?.toJS() as { sketch?: SketchDef } | null)?.sketch ?? null
  const patch = promotionPatch((sdoc.toJS() as { sketch: SketchDef }).sketch, prev, target, { versions })
  for (const f of patch.fill) sdoc.setIn(f.path, yamlNode(sdoc, f.value))
  for (const x of patch.set) sdoc.setIn(x.path, typeof x.value === 'object' ? yamlNode(sdoc, x.value) : x.value)
  for (const d of patch.drop) if (sdoc.hasIn(d)) sdoc.deleteIn(d)
  // 补上的字段排在 children 之前（与人写的骨架一致）
  visit(sdoc, {
    Map(_, m) {
      const at = m.items.findIndex(p => isScalar(p.key) && p.key.value === 'children')
      if (at >= 0 && at < m.items.length - 1) m.items.push(...m.items.splice(at, 1))
    },
  })
  // 文件头沿用持久草图的注释（持久草图没有注释时留草图的）
  const head = (d: Document) => {
    const c = d.contents as { commentBefore?: string | null } | null
    const k = isMap(d.contents) ? (d.contents.items[0]?.key as { commentBefore?: string | null } | undefined) : undefined
    return { doc: d.commentBefore, contents: c?.commentBefore, key: k?.commentBefore, c, k }
  }
  const ph = pdoc ? head(pdoc) : null
  if (ph && (ph.doc || ph.contents || ph.key)) {
    const sh = head(sdoc)
    sdoc.commentBefore = ph.doc ?? null
    if (sh.c) sh.c.commentBefore = ph.contents ?? null
    if (sh.k) sh.k.commentBefore = ph.key ?? null
  }
  return {
    target,
    file,
    text: sdoc.toString({ lineWidth: 0 }),
    summary: {
      target,
      file,
      modules: patch.kept.length,
      fields: patch.kept.reduce((n, k) => n + k.fields.length, 0),
      notes: [
        ...(patch.strataWritten.length ? [`分层写进 ${file}：${patch.strataWritten.join('、')}`] : []),
        ...(patch.strataUnchanged.length ? [`分层与基线或当前版本相同、不写：${patch.strataUnchanged.join('、')}`] : []),
      ],
    },
  }
}

/** DL-47–DL-50：归档的计划——三关、估与实际、将写确认记录的模块、将晋升的持久草图；归档与预览同一份 */
function archivePlan(modelRoot: string, project: string, design: string, root: string, opts: ArchiveOptions) {
  const dir = projectDir(modelRoot, project)
  if (!isProjectId(design)) throw new WriteError('设计 ID 不合法')
  const designDir = path.join(dir, DESIGNS_DIR, design)
  const file = path.join(designDir, 'design.yaml')
  if (!fs.existsSync(file)) throw new WriteError(`设计不存在：${design}`)
  const info = readDesignInfo(designDir, design)
  const files = designSketches(dir, design)
  if (!files.length) throw new WriteError(`设计「${design}」没有草图（${DESIGNS_DIR}/${design}/sketches/*.yaml），没有可归档的意图`)
  if (info.status === 'implemented' || info.status === 'abandoned') throw new WriteError(`设计「${design}」已归档（${info.status}）`)
  const { index } = loadModel(readModelDir(dir, root).files)
  const entities = parseDesignSketches(files)
  if (entities.length !== files.length) throw new WriteError('草图解析失败，先运行 npm run lint:model')
  // X3：逐张核验（血缘与封闭按全设计），全部一致才归档；有 supersedes 的那些晋升
  const checks = checkSketches(index, entities, new Map([[design, info.accepted ?? []]])).filter(c => c.design === design)
  const verdicts = checks.map(archiveVerdict)
  // DL-47、DL-48：三关——核验一致、棘轮无新增、草图指纹与认可记录一致；去向与拒绝原因取迁移表（DL-32）
  const prefix = `${DESIGNS_DIR}/${design}/`
  const drift = approvalDrift(info.approval, Object.fromEntries(files.map(({ file }) => [file.path.slice(prefix.length), sketchHash(file.text)])))
  // 第二关的门禁错误由调用方算（代码事实属外壳一侧：页面插件与 agent 接口各有现成的）；没给时按不可得
  // 棘轮要算整份代码事实：另两关过了才算（预览随文件变化频繁重取，不能每次都算）
  // X48：对照的版本——当前版本与设计的基线（读不到基线时只有当前版本）
  let vs: ModelIndex[] | null = null
  const versions = () => {
    if (vs) return vs
    const commit = info.base?.commit
    const baseFiles = commit ? readModelAt(dir, commit) : null
    vs = baseFiles ? [index, loadModel(baseFiles).index] : [index]
    return vs
  }
  const ratchet = !needsRatchet(checks, drift)
    ? { errors: undefined }
    : opts.ratchet
      ? opts.ratchet(index)
      : { errors: null, note: '没有给出棘轮判定（代码事实不可得）' }
  // DL-88：第二关另查本设计新增或改指的关系在代码事实里已证实（只拦「未证实 / 没有」，判定不了的不拦）
  const facts = 'relations' in ratchet && ratchet.relations ? { relations: ratchet.relations } : null
  const unproven = facts ? designUnproven(entities, index, versions()[1] ?? index, design, facts) : undefined
  const gates = archiveGates({
    checks,
    gateErrors: ratchet.errors,
    ...('note' in ratchet && ratchet.note ? { ratchetUnknown: ratchet.note } : {}),
    ...(unproven ? { unproven } : {}),
    drift,
  })
  const move = designTransition(info.status, 'archive', gateContext(gates, drift))
  const reason = move.ok ? undefined : info.status === 'accepted' && gates.first ? gates.first.detail : move.reason
  const gap = estimateGap(info.estimate, reviewHashes(index), designCover(entities, index))
  const covered: string[] = []
  const promotes: string[] = []
  const promoted: ReturnType<typeof promotedSketch>[] = []
  entities.forEach((entity, i) => {
    if (verdicts[i].outcome === 'promote') {
      promotes.push(entity.def.supersedes!)
      promoted.push(promotedSketch(dir, entity, versions()))
    } else covered.push(...sketchModules(entity, index).filter(id => !covered.includes(id)))
  })
  // X49：晋升前后的 lint 对比（与棘轮同一时机：另两关过了才算）
  let lint: { delta: LintDelta | null; note?: string } | undefined
  if (promoted.length && ratchet.errors !== undefined) {
    if (opts.lint) {
      const before = readModelDir(dir, root).files
      const repl = new Map(promoted.map(p => [p.file, p.text]))
      const after = [...before.filter(f => !repl.has(f.path)), ...promoted.map(p => ({ path: p.file, text: p.text }))].sort((a, b) =>
        a.path.localeCompare(b.path),
      )
      lint = opts.lint(before, after)
    } else lint = { delta: null, note: '没有给出 lint 对比（代码事实不可得）' }
  }
  const preview: ArchivePreview = {
    status: info.status,
    gates,
    gap,
    covered,
    promotes,
    ...(reason ? { reason } : {}),
    ...(promoted.length ? { promotion: promoted.map(p => p.summary) } : {}),
    ...(lint?.delta ? { lint: lint.delta } : {}),
    ...(lint && !lint.delta ? { lintNote: lint.note ?? 'lint 对比算不了' } : {}),
    ...(promoted.length && !lint ? { lintNote: '核验一致与草图指纹两关过了再算' } : {}),
  }
  return { dir, file, index, entities, verdicts, preview, promoted }
}

/** DL-50：归档预览——不写任何文件 */
export function archivePreview(modelRoot: string, project: string, design: string, root: string, opts: ArchiveOptions = {}): ArchivePreview {
  return archivePlan(modelRoot, project, design, root, opts).preview
}

export function archiveDesign(modelRoot: string, project: string, design: string, root: string, opts: ArchiveOptions = {}): ArchiveResult {
  const { dir, file, index, entities, verdicts, preview, promoted: plans } = archivePlan(modelRoot, project, design, root, opts)
  if (preview.reason) throw new WriteError(`不能归档：${preview.reason}`)
  const gap = preview.gap
  const at = today()
  const doc = openDoc(file, '')
  if (!isMap(doc.get('design'))) throw new WriteError('design.yaml 缺少顶层键 design')
  const promotedAll: string[] = []
  const covered: string[] = []
  entities.forEach((entity, i) => {
    if (verdicts[i].outcome === 'promote') {
      // X48：晋升 = 合并（草图写了的覆盖，没写的按 ID 从持久草图保留），不再整份替换
      const p = plans.find(x => x.target === entity.def.supersedes)!
      const dest = path.join(dir, p.file)
      fs.mkdirSync(path.dirname(dest), { recursive: true })
      fs.writeFileSync(dest, p.text)
      touchOwned(modelRoot, project, p.file)
      promotedAll.push(path.relative(root, dest).split(path.sep).join('/'))
    } else covered.push(...sketchModules(entity, index).filter(id => !covered.includes(id)))
  })
  let reviewed: ArchiveResult['reviewed']
  if (covered.length) {
    const r = appendReviewed(modelRoot, project, reviewEntries(index, covered, { source: `sketch:${design}`, at }), root, { origin: 'archive', design })
    reviewed = { count: r.added.length + r.updated.length, file: r.file }
  } else if (!promotedAll.length) reviewed = { count: 0, file: path.relative(root, path.join(dir, 'reviewed.yaml')).split(path.sep).join('/') }
  const outcome: ArchiveResult['outcome'] = promotedAll.length ? 'promote' : 'archive'
  const promoted = promotedAll[0]
  doc.setIn(['design', 'status'], 'implemented')
  const out = save(file, doc, root, modelRoot, project)
  // EX-16：状态改好之后复制图解（初稿；不影响归档本身）
  const ex = copyDesignExplainers(modelRoot, project, design, index)
  const explainers = ex.copied.length + ex.kept.length + ex.skipped.length ? ex : undefined
  return { ...out, outcome, gap, ...(reviewed ? { reviewed } : {}), ...(promoted ? { promoted, promotedAll } : {}), ...(explainers ? { explainers } : {}) }
}

export interface ReviewedWriteResult extends WriteResult {
  /** 更新了已有记录的模块 */
  updated: string[]
  /** 新追加记录的模块 */
  added: string[]
}

const DATE = /^\d{4}-\d{2}-\d{2}$/

/** 一条记录的校验与规整；坏的抛 WriteError */
function cleanEntry(raw: unknown, index: ModelIndex): ReviewedInput {
  const e = (raw && typeof raw === 'object' ? raw : {}) as Partial<ReviewedInput>
  // Z7：系统 ID 也可以记一条确认
  if (typeof e.module !== 'string' || !isReviewable(index, e.module)) throw new WriteError(`模块不存在：${String(e.module)}`)
  if (typeof e.hash !== 'string' || !e.hash.trim()) throw new WriteError(`模块「${e.module}」的记录缺少 hash`)
  if (e.hash.trim() !== reviewHash(index, e.module))
    throw new WriteError(`模块「${e.module}」的记录 hash 与当前描述的指纹不符：描述已变，请刷新后重新确认（Z6）`)
  if (!isReviewSource(e.source)) throw new WriteError(`模块「${e.module}」的记录 source 只能是 manual 或 sketch:<设计 ID>`)
  const at = e.at === undefined ? today() : e.at
  if (typeof at !== 'string' || !DATE.test(at)) throw new WriteError(`模块「${e.module}」的记录 at 必须是 YYYY-MM-DD`)
  if (e.summary !== undefined && (typeof e.summary !== 'object' || e.summary === null || Array.isArray(e.summary)))
    throw new WriteError(`模块「${e.module}」的记录 summary 必须是对象`)
  const note = typeof e.note === 'string' ? e.note.trim() : ''
  return { module: e.module, at, hash: e.hash.trim(), source: e.source, ...(note ? { note } : {}), summary: e.summary ?? {} }
}

/**
 * Z1、Z6：在 reviewed.yaml 的 reviewed 里按模块更新或追加一条或多条记录；没有文件时新建。
 * 同一批里同一模块出现多次时取最后一条。全部记录校验通过（含 hash 等于当前 reviewHash）才写，否则一条都不写；
 * 写后在拦截记录追加一行（来源 page / cli / archive、模块数、设计 ID）。
 */
export function appendReviewed(
  modelRoot: string,
  project: string,
  entries: readonly unknown[],
  root: string = path.dirname(modelRoot),
  opts: { origin?: ReviewedOrigin; design?: string } = {},
): ReviewedWriteResult {
  const dir = projectDir(modelRoot, project)
  if (!Array.isArray(entries) || !entries.length) throw new WriteError('没有要写的确认记录')
  const { index } = loadModel(readModelDir(dir, root).files)
  const byModule = new Map<string, ReviewedInput>()
  for (const raw of entries) {
    const e = cleanEntry(raw, index)
    byModule.set(e.module, e)
  }
  const file = path.join(dir, 'reviewed.yaml')
  const doc = openDoc(file, '# 确认记录（Z1，ADR-0023）：架构师确认过的模块，由页面与草图归档写入；AI 重新生成描述时不改动\nreviewed: []\n')
  if (!doc.has('reviewed')) doc.set('reviewed', doc.createNode([]))
  const list = doc.get('reviewed')
  if (!isSeq(list)) throw new WriteError('reviewed 不是列表')
  list.flow = false
  const updated: string[] = []
  const added: string[] = []
  for (const e of byModule.values()) {
    const node = doc.createNode({ module: e.module, at: e.at, hash: e.hash, source: e.source, ...(e.note ? { note: e.note } : {}), summary: e.summary })
    node.flow = false
    const at = list.items.findIndex(i => isMap(i) && i.get('module') === e.module)
    if (at >= 0) {
      list.items[at] = node
      updated.push(e.module)
    } else {
      list.items.push(node)
      added.push(e.module)
    }
  }
  const out = save(file, doc, root, modelRoot, project)
  appendLedger(governanceDir(modelRoot, project), {
    at: new Date().toISOString(),
    tool: 'reviewed',
    origin: opts.origin ?? 'cli',
    modules: byModule.size,
    ...(opts.design ? { design: opts.design } : {}),
  })
  return { ...out, updated, added }
}

/**
 * U11、M16：在 intent/roles.yaml（人拥有）记一个模块的角色——一键认可疑似共用件（ADR-0027，T0 裁决 6）。
 * 模块必须存在于当前版本；同一模块已有不同的角色时拒绝（只追加，B1）；相同时不重复写。没有文件时新建。
 * 草图里写了 role 的模块以草图为准（M16），这里拒绝，免得写了不生效。写后更新指纹（X6）、记拦截记录（Q4）。
 */
export function appendRole(modelRoot: string, project: string, input: { module: string; role: ModuleRole }, root: string): WriteResult {
  const dir = projectDir(modelRoot, project)
  if (!MODULE_ROLES.includes(input.role)) throw new WriteError(`role 只能是 ${MODULE_ROLES.join(' / ')}`)
  const { index } = loadModel(readModelDir(dir, root).files)
  const m = index.modules.get(input.module)
  if (!m) throw new WriteError(`模块不存在：${input.module}`)
  if (m.role && m.roleFrom !== 'roles') throw new WriteError(`「${input.module}」的 role 已由草图写为 ${m.role}，请在草图里改（M16）`)
  const file = path.join(dir, ROLES_FILE)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const doc = openDoc(file, 'roles: {}\n')
  if (!doc.has('roles') || !isMap(doc.get('roles'))) doc.set('roles', doc.createNode({}))
  const roles = doc.get('roles') as { get(k: string): unknown; set(k: string, v: unknown): void; flow?: boolean }
  const before = roles.get(input.module)
  if (before !== undefined && before !== input.role) throw new WriteError(`roles 里已把「${input.module}」记为 ${String(before)}，页面只追加不改（B1）`)
  roles.flow = false
  roles.set(input.module, input.role)
  const out = save(file, doc, root, modelRoot, project)
  appendLedger(governanceDir(modelRoot, project), {
    at: new Date().toISOString(),
    tool: 'roles',
    origin: 'page',
    file: ROLES_FILE,
    module: input.module,
    role: input.role,
  })
  return out
}
