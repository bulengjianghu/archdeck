/**
 * 目标态与生效（第二十九轮 CL-10、CL-5、CL-9；04 §3.12、§5）：设计的结论变化写在设计记录的决定里（basis），不写根目录。
 * - 读当前版本时，已认可未归档设计的决定算出「目标」版本（withTargets，state: target）；
 * - 归档（实现完成）时同一批变化转为现行（mode 'promote'：新版本 current、上一现行版转 old、写 commit），由写入层写进根目录 principles/。
 * 纯函数：输入原则目录与各设计的决定，输出新的原则目录与变化清单。
 */
import { parseConclusionRef, type Conclusion, type ConclusionVersion } from '../contracts/principles'
import { decisionConclusionId, liveDecisions, type DesignNotes } from '../design/notes'
import type { PrinciplesModel, SourceLoc } from '../types'
import { currentVersion } from './index'

export type ConclusionOpKind = 'revise' | 'add' | 'supersede'

export interface ConclusionOp {
  kind: ConclusionOpKind
  conclusion: string
  design: string
  decision: string
  /** revise / add：新版本号 */
  v?: number
  /** supersede：被谁取代 */
  by?: string
}

export interface DesignChanges {
  design: string
  notes: DesignNotes
  /** 认可 / 归档日期（YYYY-MM-DD） */
  at: string
}

/** 目标态结论没有根目录文件：出处记设计记录 */
const SRC_TARGET: SourceLoc = { file: 'designs/(设计记录)/notes.yaml', path: 'decisions' }

/**
 * CL-10：把设计的结论变化叠到原则目录上。
 * - 修订（basis.revises + conclusion）：被修订结论加一版（文字取 conclusion.text，基于取 basis.basedOn，缺省沿用现行版的）；
 * - 新立（basis.conclusion，没有 revises）：新结论第 1 版，ID 为 `<设计>-d<N>`（或写了的 id），supersedes = basis.supersedesConclusions；
 * - 只写 supersedesConclusions 不立新结论的：不改目录（没有接替者，CL-5 要接替者有现行版），记一条 op 供展示。
 * mode 'target'：新版本 state target，旧版不动；mode 'promote'：新版本 current（带 commit），原现行版转 old。
 */
export function withTargets(
  prin: PrinciplesModel,
  designs: readonly DesignChanges[],
  mode: 'target' | 'promote' = 'target',
  commit?: string,
): { principles: PrinciplesModel; ops: ConclusionOp[] } {
  const list = prin.conclusions.map(c => ({ ...c, versions: [...c.versions] }))
  const byId = new Map(list.map(c => [c.id, c]))
  const ops: ConclusionOp[] = []
  const state: ConclusionVersion['state'] = mode === 'promote' ? 'current' : 'target'
  /** 引用规整（R-02 ④：`0019·1`、`0019-1@v1` 都认）并只留存在的 */
  const refsIn = (xs: readonly string[] | undefined) => [...new Set((xs ?? []).map(x => parseConclusionRef(x).id))].filter(s => byId.has(s))
  for (const d of designs)
    for (const dec of liveDecisions(d.notes)) {
      const b = dec.basis
      if (!b) continue
      const stamp = { at: d.at, design: d.design, decision: dec.id, ...(mode === 'promote' && commit ? { commit } : {}) }
      if (b.revises && b.conclusion) {
        const c = byId.get(parseConclusionRef(b.revises).id)
        if (!c) continue
        const cur = currentVersion(c)
        const v = Math.max(0, ...c.versions.map(x => x.v)) + 1
        if (mode === 'promote') c.versions = c.versions.map(x => (x.state === 'current' ? { ...x, state: 'old' as const } : x))
        c.versions.push({
          v,
          text: b.conclusion.text,
          basedOn: b.basedOn?.length ? [...b.basedOn] : [...(cur?.basedOn ?? [])],
          ...(b.conclusion.for?.length ? { for: [...b.conclusion.for] } : cur?.for ? { for: [...cur.for] } : {}),
          ...(cur?.rules ? { rules: [...cur.rules] } : {}),
          state,
          ...stamp,
        })
        if (b.conclusion.name !== c.name) c.name = b.conclusion.name
        ops.push({ kind: 'revise', conclusion: c.id, design: d.design, decision: dec.id, v })
        // R-02 ①：修订同时取代别的结论——修订后的它接替。
        // N-01（CL-5、N4）：目标态的取代在归档时才生效——target 模式只记 op，promote 时才并进 supersedes
        // （被修订的结论本来就有现行版，提前写进去会让被取代者立刻显示已取代）
        const supR = refsIn(b.supersedesConclusions).filter(s => s !== c.id)
        if (supR.length && mode === 'promote') c.supersedes = [...new Set([...(c.supersedes ?? []), ...supR])]
        for (const s of supR) ops.push({ kind: 'supersede', conclusion: s, design: d.design, decision: dec.id, by: c.id })
        continue
      }
      if (b.conclusion) {
        const id = decisionConclusionId(d.design, dec)!
        if (byId.has(id)) continue
        const sup = refsIn(b.supersedesConclusions)
        const c: Conclusion & { src: SourceLoc } = {
          id,
          name: b.conclusion.name,
          theme: b.conclusion.theme,
          versions: [{ v: 1, text: b.conclusion.text, basedOn: [...(b.basedOn ?? [])], ...(b.conclusion.for?.length ? { for: [...b.conclusion.for] } : {}), state, ...stamp }],
          ...(sup.length ? { supersedes: sup } : {}),
          src: SRC_TARGET,
        }
        list.push(c)
        byId.set(id, c)
        ops.push({ kind: 'add', conclusion: id, design: d.design, decision: dec.id, v: 1 })
        for (const s of sup) ops.push({ kind: 'supersede', conclusion: s, design: d.design, decision: dec.id, by: id })
        continue
      }
      for (const s of refsIn(b.supersedesConclusions)) ops.push({ kind: 'supersede', conclusion: s, design: d.design, decision: dec.id })
    }
  return { principles: { ...prin, conclusions: list }, ops }
}

/**
 * B2（E2、R7）：已归档（implemented）设计改了哪些结论——结论变化已转现行，withTargets 再算为空，
 * 改从目录里认：被修订结论里 design / decision 是本条决定的那一版、本设计新立的结论、它们的 supersedes。
 * 目录里找不到（手改过、归档前被删）的不出 op。
 */
export function archivedOps(prin: Pick<PrinciplesModel, 'conclusions'>, design: string, notes: DesignNotes): ConclusionOp[] {
  const byId = new Map(prin.conclusions.map(c => [c.id, c]))
  const ops: ConclusionOp[] = []
  for (const dec of liveDecisions(notes)) {
    const b = dec.basis
    if (!b?.conclusion) continue
    const id = decisionConclusionId(design, dec)!
    const c = byId.get(id)
    const ver = c?.versions.find(v => v.design === design && v.decision === dec.id)
    if (!c || !ver) continue
    ops.push({ kind: b.revises ? 'revise' : 'add', conclusion: id, design, decision: dec.id, v: ver.v })
    for (const s of b.supersedesConclusions ?? []) {
      const sid = parseConclusionRef(s).id
      if (sid !== id && (c.supersedes ?? []).includes(sid)) ops.push({ kind: 'supersede', conclusion: sid, design, decision: dec.id, by: id })
    }
  }
  return ops
}
