/**
 * 原则目录的写入（第二十九轮 ADR-0099、ADR-0101；AP-76、CL-10、CL-14、AN-8、DR-27）：
 * - 归档晋升（CL-10）：设计决定立 / 修订的结论转现行，写进根目录 principles/——由归档（vite/write/model.ts archivePlan）并进同一批写入、同一次登记指纹；
 * - `principles write --bootstrap`（AP-76、CL-14）：首次回填整份写入，之后拒绝；
 * - `anchor refresh`（AN-8）：复核后把一条结论的锚点 fp 与 conclusionFp 同时刷成当前值。
 * 都经写入层（WR-5 事务、决定记录）；人拥有文件写后由 runWrite 的落盘更新指纹（touchOwned）。
 */
import fs from 'node:fs'
import path from 'node:path'
import { isMap, isSeq, parseDocument, stringify, type Document, type YAMLMap } from 'yaml'
import {
  anchorFingerprint,
  checkAnchors,
  conclusionFingerprint,
  emptyNotes,
  loadModel,
  normalizeConclusionId,
  parseDesignNotes,
  validSaid,
  withTargets,
  type ConclusionVersion,
  type PrinciplesModel,
} from '../../src/model'
import { DESIGNS_DIR, readModelDir } from '../readModelDir'
import { readAnchoredDocs } from '../readDocs'
import { SaidRequired, WriteFailure } from './atomic'
import { runWrite, single } from './decisions'
import { touchOwned } from './governance'
import { WriteError } from './model'
import type { WriteResult } from '../../src/model'
import type { WriteCtx } from './types'

export const PRINCIPLES_DIR = 'principles'
const GOALS_FILE = `${PRINCIPLES_DIR}/goals.yaml`
const PRINCIPLES_FILE = `${PRINCIPLES_DIR}/principles.yaml`
const conclusionsFile = (theme: string) => `${PRINCIPLES_DIR}/conclusions/${theme}.yaml`

const HEAD = '# 原则目录（人拥有，M34）：只经设计改（ADR-0099 E3）；归档时由写入层写进（CL-10）\n'

function requireSaid(ctx: WriteCtx, what: string): void {
  const v = validSaid(ctx.said, ctx.argv ?? [])
  if (!v.ok) throw new SaidRequired(`${what}是关口动作，要带人的原话：--said "<人的原话>"（${v.reason}）`)
}

const versionNode = (v: ConclusionVersion) => ({
  v: v.v,
  text: v.text,
  basedOn: v.basedOn,
  ...(v.for?.length ? { for: v.for } : {}),
  ...(v.rules?.length ? { rules: v.rules } : {}),
  state: v.state,
  at: v.at,
  ...(v.commit ? { commit: v.commit } : {}),
  ...(v.design ? { design: v.design } : {}),
  ...(v.decision ? { decision: v.decision } : {}),
})

const openText = (text: string, file: string): Document => {
  const doc = parseDocument(text)
  if (doc.errors.length) throw new WriteError(`${file} 解析失败：${doc.errors[0].message.split('\n')[0]}，请先修好再写`)
  return doc
}

/** 文件里 conclusions 序列中 id 为 id 的那一项 */
function conclusionNode(doc: Document, id: string): YAMLMap | null {
  const seq = doc.get('conclusions')
  if (!isSeq(seq)) return null
  for (const it of seq.items) if (isMap(it) && normalizeConclusionId(String(it.get('id'))) === id) return it as YAMLMap
  return null
}

/**
 * CL-10：归档时这份设计的结论变化转现行，给出要写的根目录文件全文（相对项目描述目录 → 全文）；没有变化时为空。
 * 新版本 current（写 commit、design、decision），原现行版转 old；新立的结论追加到 `principles/conclusions/<主题>.yaml`。
 * 锚点指纹不动（AN-8：doc-behind 靠它发现）。
 */
export function principlePromotionTexts(dir: string, root: string, design: string, at: string, commit?: string): Map<string, string> {
  const out = new Map<string, string>()
  const notesFile = path.join(dir, DESIGNS_DIR, design, 'notes.yaml')
  const notes = fs.existsSync(notesFile) ? parseDesignNotes(fs.readFileSync(notesFile, 'utf8')).notes : emptyNotes()
  if (!notes.decisions.some(d => d.basis)) return out
  const files = readModelDir(dir, root).files
  const prin = loadModel(files).index.model.principles
  if (!prin) return out
  const { principles, ops } = withTargets(prin, [{ design, notes, at }], 'promote', commit)
  if (!ops.some(o => o.kind !== 'supersede' || o.by)) return out
  const text = (rel: string) => out.get(rel) ?? files.find(f => f.path === rel)?.text ?? null
  const byId = new Map(principles.conclusions.map(c => [c.id, c]))
  for (const op of ops) {
    if (op.kind === 'revise') {
      const before = prin.conclusions.find(c => c.id === op.conclusion)!
      const rel = before.src.file
      const doc = openText(text(rel) ?? '', rel)
      const node = conclusionNode(doc, op.conclusion)
      if (!node) throw new WriteError(`归档写结论：${rel} 里找不到 ${op.conclusion}`)
      const after = byId.get(op.conclusion)!
      node.set('name', after.name)
      node.set('versions', doc.createNode(after.versions.map(versionNode)))
      out.set(rel, doc.toString({ lineWidth: 0 }))
    } else if (op.kind === 'add') {
      const c = byId.get(op.conclusion)!
      const rel = conclusionsFile(c.theme)
      const prev = text(rel)
      const doc = openText(prev ?? `${HEAD}conclusions: []\n`, rel)
      if (!isSeq(doc.get('conclusions'))) doc.set('conclusions', doc.createNode([]))
      const seq = doc.get('conclusions') as { add: (x: unknown) => void }
      seq.add(
        doc.createNode({
          id: c.id,
          name: c.name,
          theme: c.theme,
          ...(c.supersedes?.length ? { supersedes: c.supersedes } : {}),
          versions: c.versions.map(versionNode),
        }),
      )
      out.set(rel, doc.toString({ lineWidth: 0 }))
    }
  }
  return out
}

/** AP-76：principles/ 是否还是空的（不存在，或各文件没有任何条目） */
export function principlesEmpty(dir: string, root: string): boolean {
  if (!fs.existsSync(path.join(dir, PRINCIPLES_DIR))) return true
  const p = loadModel(readModelDir(dir, root).files).index.model.principles
  return !p || (!p.goals.length && !p.themes.length && !p.principles.length && !p.conclusions.length)
}

/** AP-76：bootstrap 的输入（一个 YAML：goals、themes、sources、principles、conclusions）按文件拆开 */
export function bootstrapTexts(input: string): Map<string, string> {
  const doc = openText(input, '--file')
  const raw = doc.toJS() as Record<string, unknown> | null
  if (!raw || typeof raw !== 'object') throw new WriteFailure('usage', '--file 要是一个 YAML 映射（goals、themes、sources、principles、conclusions）')
  const unknown = Object.keys(raw).filter(k => !['goals', 'themes', 'sources', 'principles', 'conclusions'].includes(k))
  if (unknown.length) throw new WriteFailure('usage', `--file 里有不认识的键：${unknown.join('、')}`)
  const out = new Map<string, string>()
  const yaml = (o: object) => `${HEAD}${stringify(o, { lineWidth: 0 })}`
  if (raw.goals) out.set(GOALS_FILE, yaml({ goals: raw.goals }))
  if (raw.themes || raw.sources || raw.principles)
    out.set(
      PRINCIPLES_FILE,
      yaml({
        ...(raw.themes ? { themes: raw.themes } : {}),
        ...(raw.sources ? { sources: raw.sources } : {}),
        ...(raw.principles ? { principles: raw.principles } : {}),
      }),
    )
  const conclusions = Array.isArray(raw.conclusions) ? (raw.conclusions as { theme?: unknown }[]) : []
  const byTheme = new Map<string, unknown[]>()
  for (const c of conclusions) {
    const t = typeof c?.theme === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(c.theme) ? c.theme : 'misc'
    byTheme.set(t, [...(byTheme.get(t) ?? []), c])
  }
  for (const [t, list] of byTheme) out.set(conclusionsFile(t), yaml({ conclusions: list }))
  return out
}

/** AP-76、CL-14、DR-27：首次回填原则目录（人的原话必填；principles/ 已有内容时拒绝 state） */
export async function bootstrapPrinciples(ctx: WriteCtx, input: string): Promise<WriteResult> {
  requireSaid(ctx, '回填原则目录')
  const texts = bootstrapTexts(input)
  return runWrite(ctx, { action: 'principles.bootstrap' }, stage => {
    const one = single('principles.bootstrap', PRINCIPLES_DIR)
    if (!principlesEmpty(stage.dir, ctx.root)) return one.no('state', 'principles/ 已有内容：之后原则与结论只经设计改（ADR-0099 E3）')
    const before = readModelDir(stage.dir, ctx.root).files.filter(f => !f.path.startsWith(`${PRINCIPLES_DIR}/`))
    const check = loadModel([...before, ...[...texts].map(([p, text]) => ({ path: p, text }))])
    const errs = check.issues.filter(i => i.severity === 'error' && (i.file?.startsWith(`${PRINCIPLES_DIR}/`) || /^principle\.|^dup-id|^schema/.test(i.code)))
    if (errs.length) return one.no('field', `回填的原则目录有 ${errs.length} 个错误：${errs[0].message}`)
    for (const [rel, text] of texts) {
      const full = path.join(stage.dir, rel)
      fs.mkdirSync(path.dirname(full), { recursive: true })
      fs.writeFileSync(full, text)
      touchOwned(stage.modelRoot, ctx.project, rel)
    }
    const p = check.index.principles
    return {
      ...one.ok(`已写原则目录：目标 ${p?.goals.size ?? 0}、原则 ${p?.principles.size ?? 0}、结论 ${p?.conclusions.size ?? 0}`),
      targets: [...texts.keys()].map(f => `f:${f}`),
    }
  })
}

/** AN-8：复核后刷新一条结论全部锚点的 fp 与 conclusionFp（人的原话必填，决定记录 anchor.refresh）；锚点失效的不刷、整条拒绝 */
export async function refreshAnchors(ctx: WriteCtx, id: string): Promise<WriteResult> {
  requireSaid(ctx, '刷新锚点指纹')
  const cid = normalizeConclusionId(id)
  return runWrite(ctx, { action: 'anchor.refresh' }, stage => {
    const one = single('anchor.refresh', `cl:${cid}`)
    const files = readModelDir(stage.dir, ctx.root).files
    const { index } = loadModel(files)
    const prin = index.model.principles as PrinciplesModel | undefined
    const c = prin?.conclusions.find(x => x.id === cid)
    if (!c) return one.no('field', `结论不存在：${cid}`)
    if (!c.source?.length) return one.no('state', `结论 ${cid} 没有来源锚点`)
    const check = checkAnchors(index, readAnchoredDocs(ctx.root, index))
    const mine = check.anchors.filter(a => a.owner === `cl:${cid}`)
    if (check.unreadable.some(d => c.source!.some(a => a.doc === d))) return one.no('state', `读不到来源文档：${check.unreadable.join('、')}`)
    const missing = mine.filter(a => a.status === 'missing')
    if (missing.length) return one.no('state', `锚点找不到（${missing.map(a => a.anchor).join('、')}）：改锚点要经设计（AN-3）`)
    const rel = c.src.file
    const doc = openText(files.find(f => f.path === rel)?.text ?? '', rel)
    const node = conclusionNode(doc, cid)
    if (!node) return one.no('state', `${rel} 里找不到 ${cid}`)
    const cfp = conclusionFingerprint(c)
    const next = c.source.map((a, k) => {
      const s = mine.find(x => x.k === k)
      const moved = s?.moved
      return {
        ...a,
        ...(moved && !a.rule ? { heading: moved.heading, para: moved.para } : {}),
        fp: s?.fp.now ?? a.fp,
        conclusionFp: cfp,
      }
    })
    node.set('source', doc.createNode(next))
    fs.writeFileSync(path.join(stage.dir, rel), doc.toString({ lineWidth: 0 }))
    touchOwned(stage.modelRoot, ctx.project, rel)
    const changed = mine.filter(a => a.status !== 'ok' || a.moved).length
    return {
      ...one.ok(changed ? `已刷新 ${cid} 的 ${next.length} 处锚点（${changed} 处漂移 / 落后 / 挪位）` : `${cid} 的锚点本来就一致，指纹照写`),
      targets: [`cl:${cid}`],
    }
  })
}

/** 一段结论文字的指纹（回填时给 conclusionFp 的建议值用） */
export const conclusionTextFp = anchorFingerprint
