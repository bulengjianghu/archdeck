/**
 * 意图晋升（X50，第二十五轮 R2.1–R2.4，ADR-0074）：认可草图里人的架构意图——分层、角色、骨架里的名称——按差别写进人拥有的意图文件
 * （intent/strata.yaml、intent/roles.yaml、intent/skeleton.yaml）。归档时由人确认写入并登记指纹（D2），实施中可由人点「提前生效」先写（同一份计划）。
 * 同一处分层只留一处：晋升进骨架的分层（X48）从 strata.yaml 删去对应一节；提前生效时没有住处的分层写 strata.yaml（不提前动骨架的结构），
 * 归档时它与当前版本相同、不再写进骨架（X48 只晋升改了的一节）。已经写过的（提前生效过）再算是空操作——幂等，归档不重复写。
 * 纯函数：只算「改哪个文件的哪一处」，写由接入层按计划改 YAML 文档。
 */
import { ROLES_FILE, ROOT_MOUNT, STRATA_FILE, type ModelIndex, type SketchEntity, type StratumDef } from '../types'
import { locateAll } from './edit/locate'
import { sketchLineage } from './lineage'
import { inSkeleton, strataHome, strataSame, SKELETON_FILE } from './promotion'

export const SKELETON_INTENT_FILE = SKELETON_FILE

export type IntentEditKind = 'strata.set' | 'strata.remove' | 'role.set' | 'role.remove' | 'name.set'

export interface IntentEdit {
  /** 相对项目描述目录 */
  file: string
  kind: IntentEditKind
  /** 分层为父模块（根为 root），角色与名称为模块 ID */
  key: string
  /** strata.set：这一节的层（成员已归一到 members）；role.set：角色；name.set：名称 */
  value?: unknown
  /** 预览里的一句 */
  what: string
}

export interface IntentPlan {
  edits: IntentEdit[]
  /** 涉及的文件（去重、排序） */
  files: string[]
}

export interface IntentPromotionInput {
  /** 设计的各张草图 */
  entities: readonly SketchEntity[]
  /** 当前版本（含已提前生效的意图） */
  current: ModelIndex
  /** intent/roles.yaml 现有的条目（模块 ID → 角色） */
  roles: Readonly<Record<string, string>>
  /** intent/strata.yaml 现有的父模块 */
  strataParents: readonly string[]
  /** 意图文件里现有的分层原文（strata.yaml 与骨架的，按父模块）：已写过的一节不再写（幂等；新层的成员在代码跟上前不在当前版本里，按索引比永远对不上） */
  strataRaw?: Readonly<Record<string, readonly StratumDef[]>>
  /** archive：supersedes 的草图由晋升合并（X48）写骨架，这里只把它写进骨架的分层从 strata.yaml 删去；early：全部草图都按差别写进意图文件 */
  mode: 'archive' | 'early'
  /** archive：X48 写进骨架的分层（父模块） */
  skeletonStrata?: readonly string[]
}

/** 一节分层归一成 strata.yaml 的写法：成员写在层的 members 上（草图里写在模块 stratum 上的并进来） */
function normalizeLayers(e: SketchEntity, parent: string): StratumDef[] {
  const def = e.def
  const top = def.mount === ROOT_MOUNT ? ROOT_MOUNT : def.mount
  const own = locateAll(def)
  return (def.strata?.[parent] ?? []).map(l => {
    const fromModules = own.filter(m => (m.parentId ?? top) === parent && m.node.stratum === l.id).map(m => m.id)
    const members = [...new Set([...(l.members ?? []), ...fromModules])]
    const out: StratumDef = { id: l.id, name: l.name }
    for (const k of ['order', 'asks', 'admits', 'abstraction', 'singular', 'mayDependOn'] as const) if (l[k] !== undefined) (out as unknown as Record<string, unknown>)[k] = l[k]
    if (members.length) out.members = members
    return out
  })
}

const canon = (ls: readonly StratumDef[]) =>
  JSON.stringify(
    [...ls]
      .map(l => ({ ...l, members: [...(l.members ?? [])].sort(), mayDependOn: [...(l.mayDependOn ?? [])].sort() }))
      .map(l => Object.fromEntries(Object.entries(l).sort(([a], [b]) => a.localeCompare(b))))
      .sort((a, b) => String(a.id).localeCompare(String(b.id))),
  )
/** 一节分层与意图文件里的原文相同（字段、成员与可依赖的层不计次序） */
const sameLayers = (want: readonly StratumDef[], have: readonly StratumDef[] | undefined): boolean => !!have && canon(want) === canon(have)

/** X50：意图晋升的计划 */
export function intentPromotion(i: IntentPromotionInput): IntentPlan {
  const edits: IntentEdit[] = []
  const cur = i.current
  const name = (id: string) => cur.modules.get(id)?.name ?? id
  const sketches = Object.fromEntries(i.entities.map(e => [e.def.mount, e.def]))
  const inDesign = new Set(i.entities.flatMap(e => locateAll(e.def).map(m => m.id)))
  const lineage = sketchLineage(i.entities.map(e => e.def))
  for (const e of i.entities) {
    const promoted = i.mode === 'archive' && !!e.def.supersedes
    if (promoted) continue
    // 分层：草图写的一节与当前版本不同即写（住处：当前版本里它的出处；没有时提前生效写 strata.yaml，归档写它该住的地方）
    for (const parent of Object.keys(e.def.strata ?? {})) {
      if (strataSame(e.def, parent, cur) || sameLayers(normalizeLayers(e, parent), i.strataRaw?.[parent])) continue
      const home = strataHome({ current: cur, sketches }, parent)
      const file = i.mode === 'early' && !cur.strata.get(parent === ROOT_MOUNT ? cur.rootId : parent)?.length ? STRATA_FILE : home
      edits.push({ file, kind: 'strata.set', key: parent, value: normalizeLayers(e, parent), what: `「${parent === ROOT_MOUNT ? '根' : name(parent)}」的分层照草图` })
    }
    for (const m of locateAll(e.def)) {
      const node = m.node
      const now = cur.modules.get(m.id)
      // 骨架里的模块：名称与角色写骨架
      if (inSkeleton(cur, m.id)) {
        if (node.name !== undefined && now && node.name !== now.name)
          edits.push({ file: SKELETON_INTENT_FILE, kind: 'name.set', key: m.id, value: node.name, what: `「${m.id}」的名称「${now.name}」→「${node.name}」` })
        if (node.role !== undefined && now && node.role !== now.role)
          edits.push({ file: SKELETON_INTENT_FILE, kind: 'role.set', key: m.id, value: node.role, what: `「${name(m.id)}」的角色记为 ${node.role}` })
        continue
      }
      if (node.role !== undefined && i.roles[m.id] !== node.role)
        edits.push({ file: ROLES_FILE, kind: 'role.set', key: m.id, value: node.role, what: `「${node.name ?? m.id}」（${m.id}）的角色记为 ${node.role}` })
    }
  }
  // 角色：血缘的来源（搬走、改 ID、并掉的模块）还记在 roles.yaml 里的去掉——它们不再存在
  const sources = new Set([...lineage.values()].flat())
  for (const id of Object.keys(i.roles))
    if (sources.has(id) && !inDesign.has(id) && !edits.some(x => x.kind === 'role.set' && x.key === id))
      edits.push({ file: ROLES_FILE, kind: 'role.remove', key: id, what: `「${id}」已按血缘改到别处，roles.yaml 里的这一条去掉` })
  // 同一处分层只留一处：晋升进骨架的分层从 strata.yaml 删去
  for (const parent of i.skeletonStrata ?? [])
    if (i.strataParents.includes(parent))
      edits.push({ file: STRATA_FILE, kind: 'strata.remove', key: parent, what: `「${parent === ROOT_MOUNT ? '根' : name(parent)}」的分层已晋升进骨架，strata.yaml 里的这一节去掉` })
  return { edits, files: [...new Set(edits.map(x => x.file))].sort() }
}

/** DL-45（R2.4 修订）：提前生效的意图相对代码的偏差——分层、角色、骨架定义被描述重定义——在设计归档前是「待实现」 */
const AHEAD_CODES = /^(stratum\.|roles\.|sketch-redefined$)/

/**
 * X50、DL-45：提前生效中的设计（已认可、未归档）写了的意图，相对代码的偏差降为提醒并标「意图已先行（设计 X）」——
 * 问题代码属分层 / 角色 / 骨架重定义，且说的是提前生效写过的那个父模块或模块（消息里的「ID」）
 */
export function intentAhead<T extends { severity: string; code: string; message: string }>(issues: readonly T[], early: readonly { design: string; keys: readonly string[] }[]): T[] {
  if (!early.length) return [...issues]
  return issues.map(i => {
    if (i.severity !== 'error' || !AHEAD_CODES.test(i.code)) return i
    const hit = early.find(e => e.keys.some(k => i.message.includes(`「${k}」`)))
    return hit ? { ...i, severity: 'warning', message: `意图已先行（设计 ${hit.design}，待实现）：${i.message}` } : i
  })
}
