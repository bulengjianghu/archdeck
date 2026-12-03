/**
 * 核对里的对照清单（V24，ADR-0087；原型 2 号⑦、12 号⑧）：本层差异按「处」列出，每处写两端、成员与各类差异条数——
 * 出自 facts.contrast（四处同源：画布线、页头、矩阵、核对同一份 LevelContrast）。纯函数，单测与四处同源测试直接调用。
 */
import {
  CARRIER_VERDICT_LABELS,
  DIFF_CLASS_LABELS,
  diffClasses,
  type DiffClass,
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
  /** CV-6 首层四类人话：缺代码依据 / 没写进描述 / 违反规则（已登记） */
  tag: string
  /** 技术细分（无承载、缺段、未解释、违规），只在悬停里（细节在「依据 ›」） */
  detail: string
  tone: 'none' | 'gap' | 'undescribed' | 'violation' | 'known'
  /** B-02（K29）：违规的依赖兼有未解释时的副标签——核对行看得出这一条两样都有 */
  alsoUndescribed?: true
}

export interface ContrastRow {
  /** 第几处（从 1 起） */
  no: number
  key: string
  from: string
  to: string
  known: boolean
  members: ContrastRowMember[]
  /** 这一处各类差异的条数（place.counts，同页头口径：交互按条，违规按条，未解释按依赖，B-02） */
  none: number
  partial: number
  undescribed: number
  violations: number
  knownViolations: number
  /** CV-6④：这一处另有几条暂时核不了（不判定的交互，不算成员、不算待修） */
  unjudged: number
  /** CV-6：首层四类计条（成员按类相加 = 成员条数；暂时核不了另列） */
  classes: { cls: DiffClass | 'unjudged'; label: string; count: number }[]
}

const TAG: Record<string, { tag: string; detail: string; tone: ContrastRowMember['tone'] }> = {
  none: { tag: DIFF_CLASS_LABELS.unproven, detail: '无承载：描述的这条交互在代码里找不到承载', tone: 'none' },
  partial: { tag: DIFF_CLASS_LABELS.unproven, detail: '缺段：承载链有一段在代码里找不到', tone: 'gap' },
  undescribed: { tag: DIFF_CLASS_LABELS.undescribed, detail: '未解释：有调用类依赖，没有交互覆盖它', tone: 'undescribed' },
  violation: { tag: DIFF_CLASS_LABELS.violation, detail: '违规：依赖违反了可依赖规则', tone: 'violation' },
}

export function contrastRows(contrast: Pick<LevelContrast, 'places'>): ContrastRow[] {
  return contrast.places.map((p, i) => {
    const [from, to] = p.key.split('=>')
    const members = p.members.map(m => {
      const t = TAG[m.diff]
      return {
        kind: m.kind,
        id: m.id,
        tag: m.diff === 'violation' && m.known ? `${t.tag}（已登记）` : t.tag,
        detail: t.detail,
        tone: m.diff === 'violation' && m.known ? ('known' as const) : t.tone,
        ...(m.diff === 'violation' && m.undescribed ? { alsoUndescribed: true as const } : {}),
      }
    })
    // B-02（K29）：每处的五个数直接取 place.counts（违规按条、新旧可同在一条依赖、兼有未解释两样各记；各处相加 = 页头）
    const c = p.counts
    return {
      no: i + 1,
      key: p.key,
      from,
      to,
      known: p.known,
      members,
      none: c.none,
      partial: c.partial,
      undescribed: c.undescribed,
      violations: c.violations,
      knownViolations: c.knownViolations,
      unjudged: p.unjudged ?? 0,
      classes: diffClasses(p.members, p.unjudged ?? 0),
    }
  })
}

/** CV-6④：「暂时核不了」的一句说明（悬停） */
export const UNJUDGED_HINT =
  '判定不适用或拿不到证据（一端是参与者或目标态、同宿主、经端口却没写明、文件归属冲突等）；只计数，不算差异、不算待修。原因在交互的「依据 ›」里'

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
