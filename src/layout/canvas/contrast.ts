/**
 * 对照态的线集合（V20–V22，ADR-0087；裁决 11、18、25、29–32、46）：把本层的对照结果（C5 levelContrast，四处同源）落成画布上的线——
 *   ① 交互的视图边：按束（视图边）画一条，不拆线——对得上的（齐全、模块级、外部）安静画；全部无承载的空心线；含缺段的线上带文字「缺段」的断口；
 *      其余（部分无承载）实线、标签位写「无承载 a / n」；全部不判定的灰显（不计数）。同方向的违规挂在这条交互线上：徽标 + 线外红色光晕（新），
 *      已登记的只留浅色描边的徽标（Q8）；线芯保留交互种类色。
 *   ② 依赖线：本层两个视图节点之间有未解释或违规的依赖、同方向却没有交互线的，画虚线（未解释粗虚线），另行走线（C2 routeOverlay）。
 *   ③ 框外：一端是框外芯片的差异静息不画线，按芯片聚合在框边（「无承载 4 / 35」，原型 12 号⑤）；聚焦（悬停 / 选中）这个芯片或它的一端时按模块散开画线，
 *      有新违规的照画。
 * 纯函数：画布（canvas/edges.ts）与线的几何检查器（tests/layout/clarity，L30 对照态）共用，检查器量到的就是画布画的。
 */
import { nodeOf, type GovernanceReport, type LevelContrast, type LevelView, type ModelIndex, type ViewEdge } from '@/model'
import { labelWidth } from '../labels'

/** 一条交互线（视图边）在对照态的样子 */
export type ContrastLook = 'quiet' | 'hollow' | 'gap' | 'diff' | 'unjudged'

/** 一条交互线上的对照：各判定的条数与同方向依赖的差异 */
export interface EdgeContrast {
  look: ContrastLook
  total: number
  none: number
  partial: number
  unjudged: number
  /** 弱承载（算对得上，裁决 29）：模块级、外部 */
  moduleLevel: number
  external: number
  /** 同方向（同一对视图节点）的违规条数：新的、已登记的（K28） */
  violations: number
  knownViolations: number
  /** 同方向的未解释依赖条数（模块依赖） */
  undescribed: number
  /** 这条线所在的「处」（pair 键 `<from>=><to>`）；不是差异所在为 null */
  place: string | null
  /**
   * 计数口径（与 levelContrast 同）：同一条关系同时在视图边与核心跨层 / 共用件边上时只算在第一条上（视图边优先）。
   * 上面的 none / partial / unjudged 是这条线画出来的样子与标签用的（线上全部关系），合计要用这里的
   */
  own: { none: number; partial: number; unjudged: number }
  /** 挂在这条线上的同方向差异依赖（模块依赖键）：选中其中一条（d:）时这条线画出并选中 */
  deps: string[]
}

/** 一条要画的依赖差异线（同方向没有交互线的） */
export interface ContrastDepLine {
  /** `cdep:<from>=><to>` */
  id: string
  from: string
  to: string
  /** 投影到这一对的模块依赖键（K10 的 d: 落点取第一条） */
  deps: string[]
  violations: number
  knownViolations: number
  undescribed: number
  place: string
}

/** 框外芯片（边界节点）上的差异聚合：与本框之间静息不画线的那些（不含有新违规而照画的线）——交互里无承载、缺段的条数，依赖的已登记违规、未解释 */
export interface ChipContrast {
  node: string
  total: number
  none: number
  partial: number
  violations: number
  knownViolations: number
  undescribed: number
  /** 这个芯片涉及的处（逐处导航停在其中一处时，芯片的线散开画） */
  places: string[]
}

export interface ContrastLines {
  edges: Map<string, EdgeContrast>
  deps: ContrastDepLine[]
  chips: Map<string, ChipContrast>
  /** 裁决 31：「内 N」——子模块节点 → 它子树内部的差异条数（= contrast.inner） */
  inner: ReadonlyMap<string, number>
}

export const contrastDepId = (pair: string): string => `cdep:${pair}`
const isBoundary = (id: string) => id.startsWith('boundary:')

/** 违规在对照里的状态（同 levelContrast：已豁免不计；基线外为新，已登记为 known，K28） */

/**
 * V20–V22：本层对照态要画的线。edges 只覆盖本层的视图边、共用件边与核心跨层边（与 levelContrast 的 claims 同口径）；
 * 计数全部取自 contrast（claims、deps 的违规条数与已登记条数、places，B-02 K29），report 只用来把模块依赖投影到本层两个不同节点。
 */
export function contrastLines(
  index: ModelIndex,
  view: LevelView,
  contrast: LevelContrast,
  report: Pick<GovernanceReport, 'violations' | 'moduleDeps'>,
): ContrastLines {
  const present = new Set(view.nodes.map(n => n.id))
  const project = (d: { from: string; to: string }): string | null => {
    const a = nodeOf(index, view, present, d.from)
    const b = nodeOf(index, view, present, d.to)
    return a && b && a !== b ? `${a}=>${b}` : null
  }
  const places = new Set(contrast.places.map(p => p.key))

  // 依赖差异按视图节点对合计
  const byPair = new Map<string, { violations: number; known: number; undescribed: number; deps: Set<string> }>()
  const pairOf = (k: string) => byPair.get(k) ?? byPair.set(k, { violations: 0, known: 0, undescribed: 0, deps: new Set() }).get(k)!
  // B-02（K29）：违规按条、已登记按条、未解释按依赖——都读 contrast.deps（levelContrast 已按同一份基线判好），四处同一份
  for (const [key, d] of contrast.deps) {
    if (!d.undescribed && !d.violations) continue
    const md = report.moduleDeps.get(key)
    const [from, to] = key.split('->')
    const k = project(md ?? { from, to })
    if (!k) continue
    const p = pairOf(k)
    p.violations += d.violations
    p.known += d.knownViolations
    if (d.undescribed) p.undescribed++
    p.deps.add(key)
  }

  // 交互线
  const edges = new Map<string, EdgeContrast>()
  const claimPairs = new Set<string>()
  const counted = new Set<string>()
  for (const e of [...view.edges, ...(view.shelfEdges ?? []), ...(view.coreEdges ?? [])]) {
    if (edges.has(e.id)) continue
    const pair = `${e.from}=>${e.to}`
    // 同一对节点按种类有几条视图边（L5）时，依赖的差异只挂在第一条上（计数不重复）
    const first = !claimPairs.has(pair)
    claimPairs.add(pair)
    const own = e.relationIds.filter(id => !counted.has(id))
    for (const id of own) counted.add(id)
    edges.set(e.id, edgeContrast(e, contrast, first ? byPair.get(pair) : undefined, places.has(pair) ? pair : null, own))
  }

  // 依赖线：同方向没有交互线的差异对
  const deps: ContrastDepLine[] = []
  for (const [pair, p] of byPair) {
    if (claimPairs.has(pair) || !places.has(pair)) continue
    const [from, to] = pair.split('=>')
    deps.push({
      id: contrastDepId(pair),
      from,
      to,
      deps: [...p.deps].sort(),
      violations: p.violations,
      knownViolations: p.known,
      undescribed: p.undescribed,
      place: pair,
    })
  }
  deps.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))

  // 框外芯片的聚合（交互取一端是芯片的视图边，依赖取一端是芯片的差异对）
  const chips = new Map<string, ChipContrast>()
  const chipOf = (id: string) =>
    chips.get(id) ?? chips.set(id, { node: id, total: 0, none: 0, partial: 0, violations: 0, knownViolations: 0, undescribed: 0, places: [] }).get(id)!
  for (const e of view.edges) {
    const chip = isBoundary(e.from) ? e.from : isBoundary(e.to) ? e.to : null
    if (!chip || (isBoundary(e.from) && isBoundary(e.to))) continue
    const c = edges.get(e.id)!
    // 有新违规的框外线静息照画（V20③），它的差异写在线上，不再进芯片的聚合
    if (c.violations > c.knownViolations) continue
    const x = chipOf(chip)
    x.total += c.total
    x.none += c.none
    x.partial += c.partial
    x.violations += c.violations
    x.knownViolations += c.knownViolations
    x.undescribed += c.undescribed
    if (c.place) x.places.push(c.place)
  }
  for (const d of deps) {
    const chip = isBoundary(d.from) ? d.from : isBoundary(d.to) ? d.to : null
    if (!chip || (isBoundary(d.from) && isBoundary(d.to)) || d.violations > d.knownViolations) continue
    const x = chipOf(chip)
    x.violations += d.violations
    x.knownViolations += d.knownViolations
    x.undescribed += d.undescribed
    x.places.push(d.place)
  }
  for (const [id, c] of chips) if (!c.none && !c.partial && !c.violations && !c.undescribed) chips.delete(id)

  return { edges, deps, chips, inner: contrast.inner }
}

function edgeContrast(
  e: ViewEdge,
  contrast: LevelContrast,
  dep: { violations: number; known: number; undescribed: number; deps: Set<string> } | undefined,
  place: string | null,
  own: readonly string[],
): EdgeContrast {
  const verdictOf = (id: string) => contrast.claims.get(id)?.verdict
  let none = 0
  let partial = 0
  let unjudged = 0
  let moduleLevel = 0
  let external = 0
  for (const id of e.relationIds) {
    const v = contrast.claims.get(id)?.verdict
    if (v === 'none') none++
    else if (v === 'partial') partial++
    else if (v === 'unjudged') unjudged++
    else if (v === 'module-level') moduleLevel++
    else if (v === 'external') external++
  }
  const total = e.relationIds.length
  const look: ContrastLook =
    total > 0 && none === total ? 'hollow' : partial > 0 ? 'gap' : none > 0 ? 'diff' : total > 0 && unjudged === total ? 'unjudged' : 'quiet'
  return {
    look,
    total,
    none,
    partial,
    unjudged,
    moduleLevel,
    external,
    violations: dep?.violations ?? 0,
    knownViolations: dep?.known ?? 0,
    undescribed: dep?.undescribed ?? 0,
    place,
    own: {
      none: own.filter(id => verdictOf(id) === 'none').length,
      partial: own.filter(id => verdictOf(id) === 'partial').length,
      unjudged: own.filter(id => verdictOf(id) === 'unjudged').length,
    },
    deps: dep ? [...dep.deps].sort() : [],
  }
}

/**
 * CV-6（W4，议 W4-10）：线上标签位的四类短说法——与首层人话同义、字数压到不加宽标签槽（L30 夹具的标签互压只降不升）：
 * 缺代码依据 → 缺依据；没写进描述 → 没写进；违反规则 → 违规。完整说法在差异详情、画布条悬停与「依据 ›」。
 */
export const LINE_WORDS = { unproven: '缺依据', undescribed: '没写进', violation: '违规' } as const

/** 一段标签：文字与色调——无承载（红）、缺段（琥珀）、违规（红）、已登记的违规（浅描边）、未解释（中性深）、弱承载与 ×N（中性） */
export type ContrastTone = 'none' | 'gap' | 'violation' | 'known' | 'undescribed' | 'up' | 'chain' | 'plain'
export interface ContrastSegment {
  text: string
  tone: ContrastTone
}

/** 弱承载细分（「显示」里的开关，Q5：外部单列一行） */
export interface WeakDetail {
  module: boolean
  external: boolean
}

/**
 * V21：交互线在对照态的标签位——差异段在前（违规、无承载 a / n、缺段 b、未解释、已登记的违规浅色一段），最后一段中性：
 * 对得上的写 ×N，再接机制字样（端口、回调……，L35，与主张态同一套词）与弱承载细分；有差异时不写 ×N（差异里已有 a / n），机制照写。
 */
export function contrastSegments(
  c: EdgeContrast,
  head: string,
  weak: WeakDetail = { module: false, external: false },
  /** L35：这条线上的机制字样（「端口 1」「回调」…，中性），差异之后照写，与主张态同一套词 */
  mechs: readonly string[] = [],
): ContrastSegment[] {
  const out: ContrastSegment[] = []
  const fresh = c.violations - c.knownViolations
  // CV-6（ADR-0096 决策 6，第二十八轮批 4）：首层四类人话——无承载、缺段合成「缺代码依据」（有无承载时红、只有缺段时琥珀；线型仍区分空心与断口），
  // 未解释写「没写进描述」，违规写「违反规则」；技术细分在「依据 ›」
  if (fresh > 0) out.push({ text: `${LINE_WORDS.violation} ${fresh}`, tone: 'violation' })
  if (c.none + c.partial > 0) out.push({ text: `${LINE_WORDS.unproven} ${c.none + c.partial}`, tone: c.none > 0 ? 'none' : 'gap' })
  if (c.undescribed > 0) out.push({ text: `${LINE_WORDS.undescribed} ${c.undescribed}`, tone: 'undescribed' })
  if (c.knownViolations > 0) out.push({ text: `${LINE_WORDS.violation} ${c.knownViolations}（已登记）`, tone: 'known' })
  const plain = [
    out.length ? '' : head,
    ...mechs,
    weak.module && c.moduleLevel ? `模块级 ${c.moduleLevel}` : '',
    weak.external && c.external ? `外部 ${c.external}` : '',
  ].filter(Boolean)
  if (plain.length) out.push({ text: plain.join(' · '), tone: 'plain' })
  return out
}

/** V22：依赖差异线的标签位——违规、未解释，后写「只有依赖」 */
export function depLineSegments(d: Pick<ContrastDepLine, 'violations' | 'knownViolations' | 'undescribed'>): ContrastSegment[] {
  const out: ContrastSegment[] = []
  const fresh = d.violations - d.knownViolations
  if (fresh > 0) out.push({ text: `${LINE_WORDS.violation} ${fresh}`, tone: 'violation' })
  if (d.undescribed > 0) out.push({ text: `${LINE_WORDS.undescribed} ${d.undescribed}`, tone: 'undescribed' })
  if (d.knownViolations > 0) out.push({ text: `${LINE_WORDS.violation} ${d.knownViolations}（已登记）`, tone: 'known' })
  out.push({ text: '只有依赖', tone: 'plain' })
  return out
}

/** 原型 12 号⑤：框外芯片的聚合标签——「无承载 a / n」「缺段 b」「违规 k」「未解释 m」 */
export function chipSegments(c: ChipContrast): ContrastSegment[] {
  const out: ContrastSegment[] = []
  const fresh = c.violations - c.knownViolations
  if (fresh > 0) out.push({ text: `${LINE_WORDS.violation} ${fresh}`, tone: 'violation' })
  if (c.none + c.partial > 0) out.push({ text: `${LINE_WORDS.unproven} ${c.none + c.partial} / ${c.total}`, tone: c.none > 0 ? 'none' : 'gap' })
  if (c.undescribed > 0) out.push({ text: `${LINE_WORDS.undescribed} ${c.undescribed}`, tone: 'undescribed' })
  if (c.knownViolations > 0) out.push({ text: `${LINE_WORDS.violation} ${c.knownViolations}（已登记）`, tone: 'known' })
  return out
}

/** 带色调的标签位估宽：各段估宽相加，段间 3 px（同 EdgePill） */
export const tonesWidth = (tones: readonly { text: string }[]): number => tones.reduce((n, t) => n + labelWidth(t.text), 0) + 3 * Math.max(0, tones.length - 1)

/** 标签位整串（估宽与几何检查器用） */
export const segmentsText = (s: readonly ContrastSegment[]): string => s.map(x => x.text).join(' · ')

/** 标签位的避让（V21，ADR-0087）：对照态的标签比布局留的 ×N 槽长，压到别的标签或节点时沿自己的线滑到别处 */
export interface LabelSlot {
  id: string
  points: readonly { x: number; y: number }[]
  at: { x: number; y: number }
  w: number
  /** 先放的一组（小的先放，缺省 1）：承载链的段标签是主语，先放（审核 I3） */
  rank?: number
}

/** 别的线（审核 I3）：标签尽量不落在别的线上（被线盖住第一个字）；放不下时退回只避标签与节点 */
export interface LabelLine {
  id: string
  points: readonly { x: number; y: number }[]
}
type Rect = { x: number; y: number; w: number; h: number }
const LABEL_H = 16
/** 两个标签之间至少留的空（审核 I3：挨着的标签分不出各属哪条线） */
const LABEL_GAP = 6
const hit = (a: Rect, b: Rect, pad = 2) => a.x < b.x + b.w + pad && b.x < a.x + a.w + pad && a.y < b.y + b.h + pad && b.y < a.y + a.h + pad
const boxAt = (p: { x: number; y: number }, w: number): Rect => ({ x: p.x - w / 2, y: p.y - LABEL_H / 2, w, h: LABEL_H })

/** 折线上按长度比例取点 */
function along(pts: readonly { x: number; y: number }[], t: number): { x: number; y: number } {
  const lens = pts.slice(1).map((p, i) => Math.hypot(p.x - pts[i].x, p.y - pts[i].y))
  let rest = lens.reduce((n, l) => n + l, 0) * t
  for (let i = 0; i < lens.length; i++) {
    if (rest <= lens[i] && lens[i] > 0) {
      const k = rest / lens[i]
      return { x: pts[i].x + (pts[i + 1].x - pts[i].x) * k, y: pts[i].y + (pts[i + 1].y - pts[i].y) * k }
    }
    rest -= lens[i]
  }
  return pts[pts.length - 1]
}

/**
 * 按（rank、ID）次序逐条放。原位置不压已放的标签（留 LABEL_GAP 的空）与障碍、不压别的线就不动；挪去的位置「好」= 这些之外还不压还没放的标签的原位置；
 * 「可用」= 不压已放的标签（至少 2 px）与障碍。沿自己的线试 0.5、0.4、0.6、0.3、0.7、0.2、0.8、0.12、0.88 处，
 * 取第一个好的；再试贴在线旁（竖段右、左，横段上、下）的；没有好的、原位置又不可用时取第一个可用的。
 * F4（第二十九轮）：都不行时（原位置压着已放的标签或障碍、沿线也找不到空位）这个标签收进悬停——返回的位置带 folded，不占位，
 * 画布只在悬停或选中这条线时写出来；主语标签（rank 0，如承载链段）不收。同样的输入同样的输出；只返回挪了位置或收起的。
 */
export function spreadLabels(
  slots: readonly LabelSlot[],
  obstacles: readonly Rect[],
  lines: readonly LabelLine[] = [],
): Map<string, { x: number; y: number; folded?: true }> {
  const moved = new Map<string, { x: number; y: number; folded?: true }>()
  const placed: Rect[] = []
  const order = [...slots].sort((a, b) => (a.rank ?? 1) - (b.rank ?? 1) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
  // 还没放的标签的原位置：挪开时也不挪到它们身上（它们多半原地不动）
  const origin = new Map(order.map(x => [x.id, boxAt(x.at, x.w)] as const))
  for (const s of order) {
    origin.delete(s.id)
    const usable = (p: { x: number; y: number }, gap = 2) => {
      const r = boxAt(p, s.w)
      return !placed.some(o => hit(r, o, gap)) && !obstacles.some(o => hit(r, o, 0))
    }
    const offLines = (p: { x: number; y: number }) => {
      const r = boxAt(p, s.w)
      return !lines.some(l => l.id !== s.id && crosses(l.points, r))
    }
    // 挪去的位置还要空着（不压还没放的标签的原位置）；原位置只看已放的
    const good = (p: { x: number; y: number }) => {
      const r = boxAt(p, s.w)
      return usable(p, LABEL_GAP) && ![...origin.values()].some(o => hit(r, o)) && offLines(p)
    }
    let at = s.at
    if (!(usable(at, LABEL_GAP) && offLines(at)) && s.points.length > 1) {
      const cands = [0.5, 0.4, 0.6, 0.3, 0.7, 0.2, 0.8, 0.12, 0.88].map(t => along(s.points, t))
      // 竖段上的标签还可以贴在线的右边或左边（仍挨着自己的线，边缘离线 4 px）：竖线两侧常有并行的别的线穿过居中的标签
      const beside = cands.flatMap(p =>
        verticalAt(s.points, p)
          ? [
              { x: p.x + s.w / 2 + 4, y: p.y },
              { x: p.x - s.w / 2 - 4, y: p.y },
            ]
          : // 横段同理可以贴在线的上边或下边（边缘离线 3 px）
            [
              { x: p.x, y: p.y - LABEL_H / 2 - 3 },
              { x: p.x, y: p.y + LABEL_H / 2 + 3 },
            ],
      )
      const c = cands.find(good) ?? beside.find(good) ?? (usable(at) ? undefined : cands.find(p => usable(p)))
      if (c) {
        at = c
        moved.set(s.id, c)
      } else if ((s.rank ?? 1) > 0 && !usable(at)) {
        moved.set(s.id, { ...at, folded: true })
        continue
      }
    }
    placed.push(boxAt(at, s.w))
  }
  return moved
}

/** 点落在折线的竖段上 */
function verticalAt(pts: readonly { x: number; y: number }[], p: { x: number; y: number }): boolean {
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1]
    const b = pts[i]
    if (Math.abs(a.x - b.x) < 0.5 && Math.abs(p.x - a.x) < 0.5 && p.y >= Math.min(a.y, b.y) - 0.5 && p.y <= Math.max(a.y, b.y) + 0.5) return true
  }
  return false
}

/** 折线有一段穿过矩形（略收 1 px，贴边不算） */
function crosses(pts: readonly { x: number; y: number }[], r: Rect): boolean {
  const x0 = r.x + 1
  const x1 = r.x + r.w - 1
  const y0 = r.y + 1
  const y1 = r.y + r.h - 1
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1]
    const b = pts[i]
    // 正交线段居多；斜段按包围盒近似
    if (Math.max(a.x, b.x) < x0 || Math.min(a.x, b.x) > x1 || Math.max(a.y, b.y) < y0 || Math.min(a.y, b.y) > y1) continue
    return true
  }
  return false
}
