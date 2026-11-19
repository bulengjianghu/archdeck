/**
 * 核对里的对照清单（V24，ADR-0087；原型 2 号⑦、12 号⑧）：本层差异按「处」列出，每处写两端、成员与各类差异条数——
 * 出自 facts.contrast（四处同源：画布线、页头、矩阵、核对同一份 LevelContrast）。纯函数，单测与四处同源测试直接调用。
 */
import {
  CARRIER_VERDICT_LABELS,
  moduleName,
  stratumByKey,
  type ClaimVerdict,
  type LevelContrast,
  type LevelView,
  type ModelIndex,
  type UnjudgedReason,
} from '@/model'

export interface ContrastRowMember {
  kind: 'relation' | 'dep'
  id: string
  /** 无承载 / 缺段 / 未解释 / 违规（已登记） */
  tag: string
  tone: 'none' | 'gap' | 'undescribed' | 'violation' | 'known'
}

export interface ContrastRow {
  /** 第几处（从 1 起） */
  no: number
  key: string
  from: string
  to: string
  known: boolean
  members: ContrastRowMember[]
  /** 这一处各类差异的条数（同页头口径：交互按条，依赖按模块依赖） */
  none: number
  partial: number
  undescribed: number
  violations: number
  knownViolations: number
}

const TAG: Record<string, { tag: string; tone: ContrastRowMember['tone'] }> = {
  none: { tag: '无承载', tone: 'none' },
  partial: { tag: '缺段', tone: 'gap' },
  undescribed: { tag: '未解释', tone: 'undescribed' },
  violation: { tag: '违规', tone: 'violation' },
}

export function contrastRows(contrast: Pick<LevelContrast, 'places'>): ContrastRow[] {
  return contrast.places.map((p, i) => {
    const [from, to] = p.key.split('=>')
    const members = p.members.map(m => {
      const t = TAG[m.diff]
      return {
        kind: m.kind,
        id: m.id,
        tag: m.diff === 'violation' && m.known ? '违规（已登记）' : t.tag,
        tone: m.diff === 'violation' && m.known ? ('known' as const) : t.tone,
      }
    })
    const count = (d: string, known?: boolean) => p.members.filter(m => m.diff === d && (known === undefined || m.known === known)).length
    return {
      no: i + 1,
      key: p.key,
      from,
      to,
      known: p.known,
      members,
      none: count('none'),
      partial: count('partial'),
      undescribed: count('undescribed'),
      violations: count('violation'),
      knownViolations: count('violation', true),
    }
  })
}

/** 不判定的原因（K26、K27；面板的承载一节与束面板共用） */
export const UNJUDGED_TEXT: Readonly<Record<UnjudgedReason, string>> = {
  'actor-or-target': '一端是参与者或目标态，判定不适用',
  'same-host': '两端同宿主，判定不适用',
  'via-incomplete': '经端口或总线却没写明是哪个（via 不全）',
  'via-unparsed': '机制写法解析不出（via 解析不了）',
  'port-owner-missing': '找不到端口的定义模块',
  'ownership-conflict': '两端的源码文件归属冲突（同一文件被几个模块同时认领），判定拿不到证据——先修归属',
}

/** 一条交互在对照里的判定词（齐全 / 模块级 / 外部 / 缺段 / 无承载 / 不判定） */
export const verdictText = (v: ClaimVerdict): string =>
  v === 'unjudged' ? '不判定' : v === 'module-level' ? '模块级' : v === 'external' ? '外部' : CARRIER_VERDICT_LABELS[v]

/** 视图节点的显示名：模块、边界节点（外部模块）、分层的带（`s:<父>/<层>`，层名）、本体（`body:<父>`） */
export function viewNodeName(index: ModelIndex | null, view: LevelView | null, nodeId: string): string {
  if (nodeId.startsWith('body:')) return `${index ? moduleName(index, nodeId.slice(5)) : nodeId.slice(5)}（本体）`
  const n = view?.nodes.find(x => x.id === nodeId)
  const m = n?.moduleId ?? nodeId.replace(/^boundary:/, '')
  if (m.startsWith('s:')) return (index && stratumByKey(index, m.slice(2))?.name) ?? m.slice(2)
  return index?.modules.has(m) ? moduleName(index, m) : m
}
