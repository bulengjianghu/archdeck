/**
 * 任务单行的落点（DL-85，第二十五轮 R1，ADR-0072）：每一项差别落在哪个载体上——
 * `code`（要改代码：结构差别，代码事实是最低门槛）/ `describe`（只改说明：文字字段，或代码已满足）/ `owner`（人来做：分层、角色、
 * 骨架里的名称、持久草图——落在人拥有的意图文件，归档时由人确认写入）。
 * 落点由项的种类与字段算出（不看此刻的核验结果，认可时与实现后同一个分组）；`code` 组另带代码证据（关系在代码事实里的证实状态），
 * 静态事实查不了的列「需要人看或测试证明」。纯函数：命令行、MCP、页面、Markdown 与认可检查单（B 线）同一份。
 */
import type { ConfirmStatus } from '../governance/types'
import type { SketchChange } from '../intent/check'
import type { SketchSet } from '../intent/types'
import { ROLES_FILE, STRATA_FILE, type ModelIndex } from '../types'
import type { ChangeItem } from './items'

export type TaskLanding = 'code' | 'describe' | 'owner'

/** 三组的次序（任务单与 Markdown 按这个分组） */
export const TASK_LANDINGS: readonly TaskLanding[] = ['code', 'describe', 'owner']

export const TASK_LANDING_LABELS: Record<TaskLanding, string> = { code: '改代码', describe: '改说明', owner: '人来做' }

/** 代码证据的状态：已证实 / 未证实（两端之间代码里没有这条依赖）/ 当前版本没有这条关系 / 静态事实判定不了（经总线、同文件等） */
export type EvidenceStatus = 'confirmed' | 'unconfirmed' | 'absent' | 'unjudged'

/** `code` 组的一条代码证据：本设计新增或改指的关系在代码事实里的状态（必要条件，不是充分证明） */
export interface CodeEvidence {
  relation: string
  /** 「A → B」 */
  name: string
  status: EvidenceStatus
}

/** 人拥有的意图文件里要改的一处（owner 组的项、或混在 code / describe 项里的那一部分） */
export interface OwnerDuty {
  /** 相对项目描述目录：intent/strata.yaml、intent/roles.yaml、intent/skeleton.yaml */
  file: string
  /** 改什么（一句） */
  what: string
}

/** 落点判定需要的代码事实：当前版本每条关系的证实状态（K5）；代码事实不可得时为 null */
export interface LandingFacts {
  relations: ReadonlyMap<string, ConfirmStatus>
}

export interface LandingContext {
  sketches: SketchSet
  /** 当前版本（文字字段比对、骨架名称的归属、关系是否存在） */
  current?: ModelIndex
  facts?: LandingFacts | null
}

export interface TaskLandingInfo {
  landing: TaskLanding
  /** 为什么落在这一组 */
  reason: string
  /** 人拥有文件里要改的部分（owner 组的全部；code / describe 组里混着的那一部分） */
  owner: OwnerDuty[]
  /** code 组：关系的代码证据 */
  evidence: CodeEvidence[]
  /** 工具查不了、需要人看或测试证明的（不进 ✓ 的判定） */
  manual: string[]
}

export const SKELETON_FILE = 'intent/skeleton.yaml'

/** 文字字段：只改这些的修改项落在 describe */
export const TEXT_LANDING_FIELDS: ReadonlySet<string> = new Set([
  'name',
  'responsibility',
  'abstraction',
  'includes',
  'excludes',
  'summary',
  'principle',
  'description',
  'purpose',
  'semantics',
  'signature',
  'docRefs',
  'adrs',
  'invariants',
])

/** 张级的分层改动（DL-86）：改动项的字段写 strata */
export const STRATA_FIELD = 'strata'

const relName = (ctx: LandingContext, id: string): string => {
  const d = Object.values(ctx.sketches)
    .flatMap(s => s.relations ?? [])
    .find(r => r.id === id)
  const nm = (m: string) => ctx.current?.modules.get(m)?.name ?? m
  return d ? `${nm(d.from)} → ${nm(d.to)}` : id
}

/** 模块的定义在人拥有的骨架里（第二级名称属人的意图） */
export const inSkeleton = (index: ModelIndex | undefined, id: string): boolean => index?.modules.get(id)?.src.file === SKELETON_FILE

/** 一处变更里落在人拥有文件上的部分 */
function ownerParts(c: SketchChange, ctx: LandingContext): OwnerDuty[] {
  const out: OwnerDuty[] = []
  const fields = c.fields ?? []
  if (fields.includes(STRATA_FIELD)) out.push({ file: STRATA_FILE, what: `「${c.name}」的分层照草图` })
  if (c.entity === 'module' && fields.includes('role')) {
    const role = Object.values(ctx.sketches)
      .flatMap(s => s.modules ?? [])
      .find(m => m.id === c.id)?.role
    out.push({ file: inSkeleton(ctx.current, c.id) ? SKELETON_FILE : ROLES_FILE, what: `「${c.name}」的角色${role ? ` 记为 ${role}` : ' 去掉'}` })
  }
  if (c.entity === 'module' && fields.includes('name') && inSkeleton(ctx.current, c.id)) out.push({ file: SKELETON_FILE, what: `「${c.id}」的名称改为「${c.name}」` })
  return out
}

/** 一处变更是不是结构差别（要动代码） */
function structural(c: SketchChange): boolean {
  if (c.entity === 'module') return c.kind !== 'changed' || (c.fields ?? []).some(f => f === 'parent' || f === 'kind' || f === 'codeRefs')
  if (c.entity === 'relation') return c.kind !== 'changed' || (c.fields ?? []).some(f => f === 'from' || f === 'to' || f === 'type' || f === 'via')
  return c.kind !== 'changed' || (c.fields ?? []).some(f => f === 'owner' || f === 'implementedBy')
}

/** DL-85：一项的落点 */
export function taskLanding(item: ChangeItem, ctx: LandingContext): TaskLandingInfo {
  const owner = item.parts.flatMap(c => ownerParts(c, ctx))
  const code = item.parts.some(structural)
  const onlyOwner = !code && item.parts.every(c => (c.fields ?? []).every(f => f === STRATA_FIELD || f === 'role' || (f === 'name' && inSkeleton(ctx.current, c.id))))
  const relations = [...new Set(item.parts.filter(c => c.entity === 'relation' && structural(c) && c.kind !== 'removed').map(c => c.id))]
  const evidence: CodeEvidence[] = code
    ? relations.map(id => {
        const st = ctx.facts?.relations.get(id)
        const status: EvidenceStatus = !ctx.current?.relations.has(id) ? 'absent' : st === 'confirmed' ? 'confirmed' : st === 'skipped' || !st ? 'unjudged' : 'unconfirmed'
        return { relation: id, name: relName(ctx, id), status }
      })
    : []
  const manual: string[] = []
  if (code) {
    for (const e of evidence) if (e.status === 'unjudged') manual.push(`关系 ${e.name} 静态事实判定不了（经总线 / 同文件等）：需要人看或测试证明`)
    if (item.parts.some(c => c.entity === 'relation' && c.kind === 'removed')) manual.push('删掉的关系：代码里已没有这条交互，需要人看或测试证明')
    manual.push('调用时机与控制流对不对：现有单测与 E2E 全绿，或人看')
  }
  if (code) return { landing: 'code', reason: '结构差别：要改代码（代码事实里的关系是最低门槛）', owner, evidence, manual }
  if (owner.length && onlyOwner) return { landing: 'owner', reason: '落在人拥有的意图文件：归档时由人确认写入，或人点「提前生效」', owner, evidence, manual }
  return { landing: 'describe', reason: '只改文字字段：重新生成描述时照草图原文写', owner, evidence, manual }
}
