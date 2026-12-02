/**
 * 决定记录的读与一次写动作的事务外壳（DR-1–DR-8、WR-1、WR-2、WR-5）。
 * runWrite：取锁 → 恢复残留日志 → 在副本上跑写入函数（body）→ 比出改动 → 算版本号与决定记录 → commitTx。
 * 全部写入函数（agent-interface §2 表）都经它，所以「返回了 WriteResult = 文件与记录都在」「退出 2 = 什么都没写」。
 */
import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import {
  DECISIONS_FILE,
  DECISION_LINE_LIMIT,
  decisionId,
  designVersion,
  parseDecisionLines,
  REJECT_CODE_LABEL,
  type Basis,
  type DecisionAction,
  type DecisionRecord,
  type RejectCode,
  type SavedFile,
  type WriteOpRef,
  type WriteRejected,
  type WriteResult,
} from '../../src/model'
import type { SayRecord } from '../../src/model/contracts/principles'
import { DESIGNS_DIR, GOVERNANCE_DIR } from '../readModelDir'
import { DECISION_TEXT_DIR, WriteFailure, acquireLock, commitTx, diffOverlay, makeOverlay, recoverJournal, releaseLock, type CrashPoint } from './atomic'
import { WriteError } from './model'
import type { WriteCtx } from './types'

export const sha1 = (text: string) => createHash('sha1').update(text).digest('hex')

/** DR-1、DR-3：读项目的决定记录（宽进）；filter.design 只取这个设计的 */
export function readDecisions(modelRoot: string, project: string, filter: { design?: string } = {}): { records: DecisionRecord[]; warnings: string[] } {
  const file = path.join(modelRoot, project, GOVERNANCE_DIR, DECISIONS_FILE)
  const r = parseDecisionLines(fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '')
  return filter.design ? { records: r.records.filter(x => x.design === filter.design), warnings: r.warnings } : r
}

/** body 的产出：一次写动作的操作结果（文件改动由比对得出，不由 body 报） */
export interface BodyOut<X = object> {
  total: number
  applied: WriteOpRef[]
  rejected: WriteRejected[]
  /** 人话摘要；缺省按操作计数生成 */
  summary?: string
  hints?: WriteResult['hints']
  targets?: string[]
  basis?: Basis
  explainer?: string
  /** DR-25（第二十九轮）：设计认可带的说一说记录，进决定记录 refs.say */
  say?: SayRecord
  /** 附在结果上的其余字段（link、preview…） */
  extra?: X
  /** 只读预览：不提交、不写记录 */
  dryRun?: boolean
}

export interface WriteSpec {
  action: DecisionAction
  design?: string
  /** 注入：测试模拟中断 */
  crash?: CrashPoint
}

/** WR-2：「改了 N 项 · M 项没落（原因计数）」 */
export function summaryOf(applied: number, rejected: readonly { code: RejectCode }[]): string {
  if (!rejected.length) return `改了 ${applied} 项`
  const counts = new Map<RejectCode, number>()
  for (const r of rejected) counts.set(r.code, (counts.get(r.code) ?? 0) + 1)
  return `改了 ${applied} 项 · ${rejected.length} 项没落（${[...counts].map(([c, n]) => `${REJECT_CODE_LABEL[c]} ${n}`).join('、')}）`
}

/** 单个操作的写动作：body 抛 WriteError（旧写入函数的拒绝）记作一项 rejected */
export const single = (kind: string, target: string | undefined, sketch?: string) => ({
  ok: (summary?: string): BodyOut => ({
    total: 1,
    applied: [{ op: 0, kind, ...(sketch ? { sketch } : {}), ...(target ? { target } : {}) }],
    rejected: [],
    ...(summary ? { summary } : {}),
  }),
  no: (code: RejectCode, message: string, more: Partial<WriteRejected> = {}): BodyOut => ({
    total: 1,
    applied: [],
    rejected: [{ op: 0, kind, ...(sketch ? { sketch } : {}), ...(target ? { target } : {}), code, message, ...more }],
  }),
})

/**
 * 一次写动作（WR-5）。body 在副本的 model 根（overlay）上调写入函数；body 抛 WriteError 的视为全部被拒（refused / state 由 body 自己判更细），
 * 抛 WriteFailure 的视为没跑成（退出 2，什么都没写）。
 */
export async function runWrite<X extends object>(
  ctx: WriteCtx,
  spec: WriteSpec,
  body: (stage: { modelRoot: string; dir: string; version: number }) => BodyOut<X> | Promise<BodyOut<X>>,
): Promise<WriteResult & X> {
  const projectDir = path.join(ctx.modelRoot, ctx.project)
  if (!fs.existsSync(path.join(projectDir, 'system.yaml'))) throw new WriteFailure('project', `项目不存在：${ctx.project}`)
  if (spec.design && !fs.existsSync(path.join(projectDir, DESIGNS_DIR, spec.design, 'design.yaml')) && spec.action !== 'design.new')
    throw new WriteFailure('design', `设计不存在：${spec.design}`)
  const lock = acquireLock(path.join(projectDir, GOVERNANCE_DIR))
  try {
    recoverJournal(projectDir)
    const { records } = readDecisions(ctx.modelRoot, ctx.project)
    const before = spec.design ? designVersion(records, spec.design) : 0
    const overlay = makeOverlay(projectDir, ctx.project)
    try {
      let out: BodyOut<X>
      try {
        out = await body({ modelRoot: overlay.root, dir: overlay.dir, version: before })
      } catch (e) {
        if (e instanceof WriteFailure) throw e
        if (!(e instanceof WriteError)) throw e
        out = single(spec.action, spec.design).no('refused', e.message) as BodyOut<X>
      }
      const changes = out.rejected.length && !out.applied.length ? new Map<string, string | null>() : diffOverlay(projectDir, overlay.dir)
      const files: SavedFile[] = [...changes]
        .filter(([p, c]) => c !== null && !p.endsWith('/ledger.jsonl'))
        .map(([p, c]) => ({ path: p, sha1: sha1(c as string) }))
      const designTouched = !!spec.design && [...changes.keys()].some(p => p.startsWith(`${DESIGNS_DIR}/${spec.design}/`))
      const seq = spec.design ? (designTouched ? before + 1 : null) : undefined
      const through = spec.design ? (designTouched ? before + 1 : before) : undefined
      const outcome = !out.rejected.length ? 'applied' : out.applied.length ? 'partial' : 'rejected'
      const summary = out.summary ?? summaryOf(out.applied.length, out.rejected)
      const result: WriteResult = {
        ...(spec.design ? { design: spec.design } : {}),
        outcome,
        summary,
        write: { ...(spec.design ? { seq } : {}), ops: { total: out.total, applied: out.applied.length, rejected: out.rejected.length } },
        applied: out.applied,
        rejected: out.rejected,
        saved: { ok: true, ...(through !== undefined ? { through } : {}), files },
        hints: out.hints ?? {},
      }
      if (out.dryRun) return { ...result, ...(out.extra as X) }
      // 决定记录（DR-2、DR-7）
      const now = ctx.now?.() ?? new Date()
      const id = decisionId(now)
      const said = ctx.said?.trim() ? ctx.said : undefined
      const record: DecisionRecord = {
        id,
        at: now.toISOString().replace(/\.\d{3}Z$/, 'Z'),
        actor: ctx.actor,
        action: spec.action,
        ...(spec.design ? { design: spec.design } : {}),
        ...(out.targets?.length ? { targets: out.targets } : {}),
        ...(said ? { said } : {}),
        ...(ctx.reason?.trim() ? { reason: ctx.reason.trim() } : {}),
        result: { outcome, summary, ...(spec.design && designTouched ? { version: before + 1 } : {}) },
        ...(files.length || out.explainer || out.basis || out.say
          ? {
              refs: {
                ...(files.length ? { files } : {}),
                ...(out.explainer ? { explainer: out.explainer } : {}),
                ...(out.basis ? { basis: out.basis } : {}),
                ...(out.say ? { say: out.say } : {}),
              },
            }
          : {}),
      }
      let line = JSON.stringify(record)
      // DR-2：单行 < 4 KB；超出的 said 截断，全文另存（同一事务）
      if (said && Buffer.byteLength(line) >= DECISION_LINE_LIMIT) {
        const over = Buffer.byteLength(line) - DECISION_LINE_LIMIT + 64
        let cut = [...said]
        while (cut.length && Buffer.byteLength(cut.join('')) > Math.max(0, Buffer.byteLength(said) - over)) cut = cut.slice(0, -1)
        record.said = cut.join('')
        record.saidTruncated = true
        changes.set(`${GOVERNANCE_DIR}/${DECISION_TEXT_DIR}/${id}.txt`, said)
        line = JSON.stringify(record)
      }
      commitTx(projectDir, lock, changes, line, spec.crash)
      return { ...result, decision: { id }, ...(out.extra as X) }
    } finally {
      overlay.dispose()
    }
  } finally {
    if (!spec.crash) releaseLock(lock)
  }
}
