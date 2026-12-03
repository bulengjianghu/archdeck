/**
 * 原则目录的写入（第二十九轮 ADR-0099、ADR-0101；AP-76、CL-10、CL-14、AN-8、DR-27）：
 * - 归档晋升（CL-10）：设计决定立 / 修订的结论转现行，写进根目录 principles/——由归档（vite/write/model.ts archivePlan）并进同一批写入、同一次登记指纹；
 * - `principles write --bootstrap`（AP-76、CL-14）：首次回填整份写入，之后拒绝；
 * - `anchor refresh`（AN-8）：复核后把一条结论的锚点 fp 与 conclusionFp 同时刷成当前值。
 * 都经写入层（WR-5 事务、决定记录）；人拥有文件写后由 runWrite 的落盘更新指纹（touchOwned）。
 */
import fs from 'node:fs'
import path from 'node:path'
import {
  anchorFingerprint,
  checkAnchors,
  conclusionFingerprint,
  loadModel,
  normalizeConclusionId,
  validSaid,
  type PrinciplesModel,
  type WriteResult,
} from '../../src/model'
import { readModelDir } from '../readModelDir'
import { readAnchoredDocs } from '../readDocs'
import { SaidRequired } from './atomic'
import { runWrite, single } from './decisions'
import { touchOwned } from './governance'
import { bootstrapTexts, conclusionNode, openText, PRINCIPLES_DIR, principlesEmpty } from './principlesTexts'
import type { WriteCtx } from './types'

export { bootstrapTexts, principlePromotionTexts, principlesEmpty, PRINCIPLES_DIR } from './principlesTexts'

function requireSaid(ctx: WriteCtx, what: string): void {
  const v = validSaid(ctx.said, ctx.argv ?? [])
  if (!v.ok) throw new SaidRequired(`${what}是关口动作，要带人的原话：--said "<人的原话>"（${v.reason}）`)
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
      // R-04（CL-14、ADR-0098 决策 3）：回填不登记指纹——人看过后自己 arch own（界面认可或终端），这里只列出待 own 的文件
    }
    const p = check.index.principles
    const own = [...texts.keys()]
    return {
      ...one.ok(
        `已写原则目录：目标 ${p?.goals.size ?? 0}、原则 ${p?.principles.size ?? 0}、结论 ${p?.conclusions.size ?? 0}；待人登记（arch own --files ${own.join(',')}）`,
      ),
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
