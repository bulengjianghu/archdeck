/**
 * 普通层次的行引擎（L55、L56，ADR-0081；取代 elk）：没声明分层的层按行（rowsFor：依赖深度 / 无依赖 / 未归层，tiers 为 null 时一行）排布，
 * 与分层总览（layered.ts）同属自写的分层引擎。
 *   位置：行自上而下；行内次序 = 声明顺序（不排序），每行最多 perRow 个（= opts.bandColumns，画布宽度给出），放不下换行；每一排居中。
 *   横向位置只由行、次序与列数决定；纵向只多一步：两排之间的空隙按要穿过它的横段条数撑开（同 O14）。所以同一视图加一个模块，
 *   其他模块的行内次序不变；换宽度只改换行。交互边决定空隙高度与走线，不决定次序（依赖线不进布局，C1）。
 *   走线（Q2：依赖深度的行不是分类，同行、跨行都画模块对模块的线）：
 *     向下的边从源的底边出、进目标的顶边；向上的边从源的顶边出、进目标的底边（逆着依赖方向一眼可见）；
 *     同一排的边两端在同一侧（上方或下方的空隙，取那里横段少的一侧）；
 *     跨多排的边在源一侧的空隙走横段到一条竖巷（避开中间各排的节点），竖到目标一侧的空隙再横到目标。
 *     端口沿边按对端位置排开（PARALLEL_GAP 错开）；空隙里的横段按区间着色分轨，最后整体再分一次轨（L32）、按实际尺寸放标签（L33）。
 *   框外：共用件架（O9）、边界角色压框线（L14）、框外芯片按层序方位（L58）、参与者在左（A7）。L29 层带与环组框在结果上算。
 */
import type { LevelView, ViewEdge } from '@/model'
import { contentBounds, NODE_SIZE, sizeOf, type Box, type EdgeRoute, type LayoutOptions, type Point, type PositionedView } from './geometry'
import { FRAME_EDGE_PAD, FRAME_PAD, FRAME_TITLE, placeShelf } from './frame'
import { DEFAULT_BAND_COLUMNS } from './layered'
import { compassOf, isOutsideEdge, labelSize, PARALLEL_GAP, placeOutside, placeRims, sideToward } from './routes'
import { allocateTracks, placeLabelBoxes } from './routing'
import { rowsFor } from './rows'
import { tierGeometry, type LayoutTiers } from './tiers'

/** 行引擎的间距（px） */
export const ROW = {
  /** 同一排相邻两块之间（竖巷） */
  colGap: 24,
  /** 两排之间的最小空隙 */
  minGap: 48,
  /** 第一排之上、最后一排之下（框内留白，有横段时撑开） */
  edgeGap: 8,
  /** 空隙里的轨距：放得下 ×N 标签（高 16）上下错开 */
  track: 16,
  /** 最外一条轨道到节点边的距离：箭头与拐角圆角的直段 */
  trackPad: 18,
  /** 竖巷里多条竖段的间距 */
  alley: PARALLEL_GAP,
}

/** 线 G 的要求（G-02）：同一侧端口中心距 16（箭头 9 + 留白 7） */
export const PORT_GAP = 16
/** 审核 G11：框标题（frameTitleBox，框内上 4–28）之下到线的留白：线在框上沿下 FRAME_EDGE_PAD + TITLE_CLEAR 处 */
const TITLE_CLEAR = 24

type Side = 'top' | 'bottom' | 'left' | 'right'

interface Seg {
  key: string
  gap: number
  lo: number
  hi: number
  /** 横段两端的竖段：up 接到空隙上方（源 / 目标在上、或从上方竖巷来），down 接到下方 */
  stubs?: { x: number; dir: 'up' | 'down' }[]
}

const byId = (a: { id: string }, b: { id: string }) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)

/** 空隙 g 放得下 t 条轨道的高度 */
const gapHeight = (t: number, floor: number) => Math.max(floor, t ? (t - 1) * ROW.track + 2 * ROW.trackPad : 0)

export function layoutRows(view: LevelView, tiers: LayoutTiers | null, opts: LayoutOptions = {}): PositionedView {
  const perRow = Math.max(1, opts.bandColumns ?? DEFAULT_BAND_COLUMNS)
  const nodeOf = new Map(view.nodes.map(n => [n.id, n]))
  const rows = rowsFor(view, tiers)
  // ── 排：每行按 perRow 换行；每一排居中，列宽取本层最宽的块 ──
  const lines: string[][] = rows.flatMap(r =>
    Array.from({ length: Math.ceil(r.members.length / perRow) }, (_, k) => r.members.slice(k * perRow, (k + 1) * perRow)),
  )
  // 第二十六轮「密度」：块缺省 76 宽（原型 12a 号）；连到它的线多时按端口数加宽，一侧的端口间距不小于 PARALLEL_GAP（只由视图决定）
  // 一侧的端口数：进线大多在一侧（顶边或底边），出线在另一侧——按进、出各自的条数估
  const inDeg = new Map<string, number>()
  const outDeg = new Map<string, number>()
  for (const k of new Set(view.edges.map(e => `${e.from}\n${e.to}`))) {
    const [from, to] = k.split('\n')
    inDeg.set(to, (inDeg.get(to) ?? 0) + 1)
    outDeg.set(from, (outDeg.get(from) ?? 0) + 1)
  }
  const degree = new Map([...new Set([...inDeg.keys(), ...outDeg.keys()])].map(id => [id, Math.max(inDeg.get(id) ?? 0, outDeg.get(id) ?? 0) / 0.6]))
  // 审核 S2、G-02：一侧的端口中心距不小于 PORT_GAP（进线一侧画箭头，9 px 宽 + 留白）；线多的块按端口数加宽（定尺寸 104 之外的例外，第二十九轮 F3）
  const widthOf = (id: string) => Math.max(sizeOf(nodeOf.get(id)!).w, (Math.ceil((degree.get(id) ?? 0) * 0.6) - 1) * PORT_GAP + 24)
  // 审核 S2：内容明显小于画布安全区时，列间距按比例放大到占安全区宽约八成（最多 +48；只在本层有一定线量时）
  const naturalW = (gap: number) => Math.max(1, ...lines.map(l => l.reduce((n, id) => n + widthOf(id), 0) + gap * Math.max(0, l.length - 1)))
  const maxLen = Math.max(1, ...lines.map(l => l.length))
  const inLines = new Set(lines.flat())
  const busy = view.edges.filter(e => inLines.has(e.from) && inLines.has(e.to)).length >= 8
  const colGap =
    opts.area && busy && maxLen > 1 ? ROW.colGap + Math.max(0, Math.min(48, (opts.area.w * 0.8 - 320 - naturalW(ROW.colGap)) / (maxLen - 1))) : ROW.colGap
  const lineW = (l: readonly string[]) => l.reduce((n, id) => n + widthOf(id), 0) + colGap * Math.max(0, l.length - 1)
  const gridW = Math.max(1, ...lines.map(lineW))
  const lineOf = new Map<string, number>()
  const xOf = new Map<string, number>()
  lines.forEach((l, i) => {
    let x = (gridW - lineW(l)) / 2
    for (const id of l) {
      lineOf.set(id, i)
      xOf.set(id, x)
      x += widthOf(id) + colGap
    }
  })
  const lineH = lines.map(l => Math.max(...l.map(id => sizeOf(nodeOf.get(id)!).h)))
  const box0 = (id: string) => ({ x: xOf.get(id)!, w: widthOf(id), h: sizeOf(nodeOf.get(id)!).h })

  // ── 内部边与端口所在的边 ──
  // F3（第二十九轮）：画布把兄弟模块对按方向合成一束（W1，canvas/bands.ts），只画一条——布局同样每对每个方向只排一条（取 ID 最小的），
  // 同一对的其余种类沿用它的走线，不再各占一条轨道、一个端口
  const pairFirst = new Map<string, ViewEdge>()
  for (const e of view.edges.filter(x => lineOf.has(x.from) && lineOf.has(x.to) && x.from !== x.to).sort(byId))
    if (!pairFirst.has(`${e.from}=>${e.to}`)) pairFirst.set(`${e.from}=>${e.to}`, e)
  const inner = [...pairFirst.values()]
  // F6（IA-70）：框外芯片、参与者的线画布同样按模块对每个方向合成一条——端口每对只排一个
  const outsideFirst = new Map<string, ViewEdge>()
  for (const e of view.edges.filter(x => isOutsideEdge(view, x)).sort(byId))
    if (!outsideFirst.has(`${e.from}=>${e.to}`)) outsideFirst.set(`${e.from}=>${e.to}`, e)
  const outside = [...outsideFirst.values()]
  // 同一排的边先按左右两端区间与已定的横段数挑上方或下方的空隙
  const gapLoad = new Map<number, Seg[]>()
  const addSeg = (s: Seg) => gapLoad.set(s.gap, [...(gapLoad.get(s.gap) ?? []), s])
  const loadOn = (gap: number, lo: number, hi: number) => (gapLoad.get(gap) ?? []).filter(s => s.lo < hi && lo < s.hi).length
  const cx = (id: string) => xOf.get(id)! + box0(id).w / 2
  interface Plan {
    e: ViewEdge
    from: Side
    to: Side
    /** 源一侧、目标一侧的空隙（同一个时只有一段横段） */
    g1: number
    g2: number
  }
  const plans: Plan[] = []
  for (const e of inner) {
    const a = lineOf.get(e.from)!
    const b = lineOf.get(e.to)!
    if (a < b) plans.push({ e, from: 'bottom', to: 'top', g1: a + 1, g2: b })
    else if (a > b) plans.push({ e, from: 'top', to: 'bottom', g1: a, g2: b + 1 })
  }
  // 跨排的横段先占（区间粗估为两端中心之间），同一排的再挑轻的一侧
  for (const p of plans) {
    const lo = Math.min(cx(p.e.from), cx(p.e.to))
    const hi = Math.max(cx(p.e.from), cx(p.e.to))
    addSeg({ key: `${p.e.id}:1`, gap: p.g1, lo, hi })
  }
  for (const e of inner) {
    const a = lineOf.get(e.from)!
    if (a !== lineOf.get(e.to)) continue
    const lo = Math.min(cx(e.from), cx(e.to))
    const hi = Math.max(cx(e.from), cx(e.to))
    const up = loadOn(a, lo, hi) < loadOn(a + 1, lo, hi)
    const g = up ? a : a + 1
    plans.push({ e, from: up ? 'top' : 'bottom', to: up ? 'top' : 'bottom', g1: g, g2: g })
    addSeg({ key: `${e.id}:1`, gap: g, lo, hi })
  }
  plans.sort((p, q) => byId(p.e, q.e))

  // ── 端口：每个节点每一侧的端点按对端的横向位置排开（框外边朝对端方位，L58）──
  type End = { key: string; node: string; side: Side; order: number }
  const ends: End[] = []
  for (const p of plans) {
    ends.push({ key: `${p.e.id}#out`, node: p.e.from, side: p.from, order: cx(p.e.to) })
    ends.push({ key: `${p.e.id}#in`, node: p.e.to, side: p.to, order: cx(p.e.from) })
  }
  outside.forEach((e, i) => {
    for (const [node, other, end] of [
      [e.from, e.to, 'out'],
      [e.to, e.from, 'in'],
    ] as const) {
      if (!lineOf.has(node) || !nodeOf.get(other)) continue
      // L58：朝对端方位；朝左 / 右但本排在那一侧还有兄弟时改走顶边（进）/ 底边（出），不横穿兄弟
      const toward = sideToward(compassOf(nodeOf.get(other)!))
      const line = lines[lineOf.get(node)!]
      const k = line.indexOf(node)
      const blocked = (toward === 'left' && k > 0) || (toward === 'right' && k < line.length - 1)
      const side: Side = blocked ? (end === 'in' ? 'top' : 'bottom') : toward
      // 框外端：上下两侧排在最右（芯片的位置在框定下来之后才知道）；左右两侧按视图次序
      ends.push({ key: `${e.id}#${end}`, node, side, order: side === 'top' || side === 'bottom' ? 1e6 + i : i })
    }
  })
  const offset = new Map<string, number>()
  const groups = new Map<string, End[]>()
  for (const x of ends) groups.set(`${x.node}\n${x.side}`, [...(groups.get(`${x.node}\n${x.side}`) ?? []), x])
  for (const group of groups.values()) {
    const { node, side } = group[0]
    const len = side === 'top' || side === 'bottom' ? box0(node).w : box0(node).h
    const sorted = [...group].sort((p, q) => p.order - q.order || (p.key < q.key ? -1 : p.key > q.key ? 1 : 0))
    const step = Math.min(PORT_GAP, (len - 24) / Math.max(1, sorted.length - 1))
    sorted.forEach((x, i) => offset.set(x.key, (i - (sorted.length - 1) / 2) * step))
  }
  const portX = (key: string, node: string) => xOf.get(node)! + box0(node).w / 2 + (offset.get(key) ?? 0)

  // ── 跨多排的竖巷：避开中间各排节点（只看横向），离两端口最近；同一条巷里的竖段错开 ──
  const verticals: { x: number; lo: number; hi: number }[] = []
  const alleyOf = new Map<string, number>()
  const left = Math.min(0, ...[...xOf.values()]) - colGap / 2
  const right = gridW + colGap / 2
  // 各空隙里的端口短桩（竖段）：竖巷不与它们同一 x
  const stubs = plans.flatMap(p => [
    { id: p.e.id, x: portX(`${p.e.id}#out`, p.e.from), gap: p.g1 },
    { id: p.e.id, x: portX(`${p.e.id}#in`, p.e.to), gap: p.g2 },
  ])
  for (const p of plans) {
    const lo = Math.min(p.g1, p.g2)
    const hi = Math.max(p.g1, p.g2)
    if (lo === hi) continue
    const x1 = portX(`${p.e.id}#out`, p.e.from)
    const x2 = portX(`${p.e.id}#in`, p.e.to)
    // 中间各排（lo..hi-1）的节点横向区间
    const blocks = lines.slice(lo, hi).flatMap(l => l.map(id => [xOf.get(id)! - 8, xOf.get(id)! + box0(id).w + 8] as const))
    const free = (x: number) =>
      blocks.every(([a, b]) => x <= a || x >= b) &&
      verticals.every(v => Math.abs(v.x - x) >= ROW.alley || v.hi <= lo || hi <= v.lo) &&
      stubs.every(t => t.id === p.e.id || Math.abs(t.x - x) >= ROW.alley || t.gap < lo || t.gap > hi)
    const want = (x1 + x2) / 2
    const cands = [x1, x2, ...blocks.flatMap(([a, b]) => [a - colGap / 2 + 8, b + colGap / 2 - 8]), left, right].flatMap(c =>
      Array.from({ length: 5 }, (_, k) => [c + k * ROW.alley, c - k * ROW.alley]).flat(),
    )
    const cost = (x: number) => Math.abs(x - x1) + Math.abs(x - x2) + Math.abs(x - want) * 0.01
    const x = cands.filter(free).sort((a, b) => cost(a) - cost(b))[0] ?? right + verticals.length * ROW.alley
    alleyOf.set(p.e.id, x)
    verticals.push({ x, lo, hi })
  }

  // ── 横段：每个空隙里区间着色分轨（不相交的共用一条），轨数撑开空隙 ──
  const segs: Seg[] = []
  const vdir = (side: Side): 'up' | 'down' => (side === 'bottom' ? 'up' : 'down')
  for (const p of plans) {
    const x1 = portX(`${p.e.id}#out`, p.e.from)
    const x2 = portX(`${p.e.id}#in`, p.e.to)
    const ax = alleyOf.get(p.e.id)
    const s1 = { x: x1, dir: vdir(p.from) }
    const s2 = { x: x2, dir: vdir(p.to) }
    if (ax === undefined) {
      if (Math.abs(x1 - x2) > 0.5 || p.g1 === p.g2) segs.push({ key: `${p.e.id}:1`, gap: p.g1, lo: Math.min(x1, x2), hi: Math.max(x1, x2), stubs: [s1, s2] })
    } else {
      const down = p.g2 > p.g1
      segs.push({ key: `${p.e.id}:1`, gap: p.g1, lo: Math.min(x1, ax), hi: Math.max(x1, ax), stubs: [s1, { x: ax, dir: down ? 'down' : 'up' }] })
      segs.push({ key: `${p.e.id}:2`, gap: p.g2, lo: Math.min(x2, ax), hi: Math.max(x2, ax), stubs: [s2, { x: ax, dir: down ? 'up' : 'down' }] })
    }
  }
  // 通道布线的竖向约束：A 有接上方的竖段、B 有接下方的竖段且同一 x（相距不到一个轨距加余量）→ A 的轨道必须在 B 之上，否则两段竖线重合
  const above = (a: Seg, b: Seg) =>
    (a.stubs ?? []).some(p => p.dir === 'up' && (b.stubs ?? []).some(q => q.dir === 'down' && Math.abs(p.x - q.x) < PARALLEL_GAP + 2))
  const trackOf = new Map<string, number>()
  const counts = Array.from({ length: lines.length + 1 }, () => 0)
  for (let g = 0; g <= lines.length; g++) {
    // F5（第二十九轮）：竖段只朝上的横段先放（排在上面的轨道，竖段不穿过别的横段），只朝下的最后；同一类里长的先放
    const tend = (x: Seg) => {
      const ds = (x.stubs ?? []).map(t => t.dir)
      return ds.length && ds.every(d => d === 'up') ? 0 : ds.length && ds.every(d => d === 'down') ? 2 : 1
    }
    const list = segs.filter(s => s.gap === g).sort((a, b) => tend(a) - tend(b) || b.hi - b.lo - (a.hi - a.lo) || (a.key < b.key ? -1 : 1))
    // 约束图（只取不成环的边，按 list 次序加入）与每段的最小轨号
    const preds = new Map<string, string[]>(list.map(x => [x.key, []]))
    const reach = (from: string, to: string, seen = new Set<string>()): boolean =>
      from === to || (!seen.has(from) && (seen.add(from), (preds.get(from) ?? []).some(p => reach(p, to, seen))))
    for (const a of list) for (const b of list) if (a !== b && above(a, b) && !reach(a.key, b.key)) preds.get(b.key)!.push(a.key)
    const tracks: Seg[][] = []
    const placed = new Set<string>()
    const pending = [...list]
    while (pending.length) {
      // 先放前驱都放好了的（没有可放的说明成环——取第一个硬放）
      const k = Math.max(
        0,
        pending.findIndex(x => preds.get(x.key)!.every(p => placed.has(p))),
      )
      const s = pending.splice(k, 1)[0]
      const min =
        Math.max(
          -1,
          ...preds
            .get(s.key)!
            .filter(p => placed.has(p))
            .map(p => trackOf.get(p)!),
        ) + 1
      // F5：在放得下的轨道（含新开一条）里挑与已放的横段交叉最少的——朝上的竖段穿过它上方轨道上区间盖住它的横段，朝下的穿过下方的
      const crossCost = (t: number) => {
        let n = 0
        tracks.forEach((tr, u) => {
          if (u === t) return
          for (const o of tr) {
            for (const st of s.stubs ?? []) if ((st.dir === 'up' ? u < t : u > t) && st.x > o.lo + 0.5 && st.x < o.hi - 0.5) n++
            for (const st of o.stubs ?? []) if ((st.dir === 'up' ? t < u : t > u) && st.x > s.lo + 0.5 && st.x < s.hi - 0.5) n++
          }
        })
        return n
      }
      const fits = (i: number) => i >= min && (i >= tracks.length || tracks[i].every(o => o.hi + 12 < s.lo || s.hi + 12 < o.lo))
      const options = Array.from({ length: tracks.length + 1 }, (_, i) => i).filter(i => fits(i) || i === tracks.length)
      let t = options.reduce((b, i) => (crossCost(i) < crossCost(b) ? i : b), options[0])
      if (t >= tracks.length) {
        while (tracks.length < min) tracks.push([])
        t = tracks.push([]) - 1
      }
      tracks[t].push(s)
      trackOf.set(s.key, t)
      placed.add(s.key)
    }
    counts[g] = tracks.length
  }
  const gapH = counts.map((t, g) => gapHeight(t, g === 0 || g === lines.length ? ROW.edgeGap : ROW.minGap))
  // 审核 S2：内容明显小于画布安全区时，把多出来的高度按轨道数分给有横段的空隙，轨距随之放大（最多 32），节点不变
  const trackOf2 = counts.map(() => ROW.track)
  if (opts.area) {
    const natural = lineH.reduce((n, h) => n + h, 0) + gapH.reduce((n, h) => n + h, 0)
    const spare = opts.area.h * 0.8 - 160 - natural
    const total = counts.reduce((n, t) => n + Math.max(0, t - 1), 0)
    if (spare > 0 && total > 0)
      counts.forEach((t, g) => {
        if (t < 2) return
        const add = Math.min(spare * ((t - 1) / total), (32 - ROW.track) * (t - 1))
        trackOf2[g] = ROW.track + add / (t - 1)
        gapH[g] += add
      })
  }

  // ── 纵向位置 ──
  const nodes = new Map<string, Box>()
  const lineTop: number[] = []
  let y = gapH[0]
  lines.forEach((l, i) => {
    lineTop.push(y)
    for (const id of l) {
      const b = box0(id)
      nodes.set(id, { x: b.x, y: y + (lineH[i] - b.h) / 2, w: b.w, h: b.h })
    }
    y += lineH[i] + gapH[i + 1]
  })
  /** 空隙 g 的上下沿与第 t 条轨道的 y（轨道自上而下） */
  const gapTop = (g: number) => (g === 0 ? 0 : lineTop[g - 1] + lineH[g - 1])
  const trackY = (g: number, t: number) => {
    const top = gapTop(g)
    const h = gapH[g]
    return top + h / 2 + (t - (counts[g] - 1) / 2) * trackOf2[g]
  }

  // ── 走线 ──
  const edges = new Map<string, EdgeRoute>()
  const ports = new Map<string, Point>()
  const at = (key: string, node: string, side: Side): Point => {
    const b = nodes.get(node)!
    return side === 'top' || side === 'bottom'
      ? { x: portX(key, node), y: side === 'top' ? b.y : b.y + b.h }
      : { x: side === 'left' ? b.x : b.x + b.w, y: b.y + b.h / 2 + (offset.get(key) ?? 0) }
  }
  for (const p of plans) {
    const s = at(`${p.e.id}#out`, p.e.from, p.from)
    const t = at(`${p.e.id}#in`, p.e.to, p.to)
    const ax = alleyOf.get(p.e.id)
    let points: Point[]
    if (ax !== undefined) {
      const y1 = trackY(p.g1, trackOf.get(`${p.e.id}:1`)!)
      const y2 = trackY(p.g2, trackOf.get(`${p.e.id}:2`)!)
      points = [s, { x: s.x, y: y1 }, { x: ax, y: y1 }, { x: ax, y: y2 }, { x: t.x, y: y2 }, t]
    } else if (trackOf.has(`${p.e.id}:1`)) {
      const y1 = trackY(p.g1, trackOf.get(`${p.e.id}:1`)!)
      points = [s, { x: s.x, y: y1 }, { x: t.x, y: y1 }, t]
    } else points = [s, t]
    edges.set(p.e.id, { points })
  }
  const outsideIds = new Set(outside.map(e => e.id))
  for (const x of ends) if (outsideIds.has(x.key.slice(0, x.key.lastIndexOf('#')))) ports.set(x.key, at(x.key, x.node, x.side))
  for (const e of view.edges) {
    const f = outsideFirst.get(`${e.from}=>${e.to}`)
    if (!f || f.id === e.id) continue
    for (const end of ['out', 'in'] as const) if (ports.has(`${f.id}#${end}`)) ports.set(`${e.id}#${end}`, ports.get(`${f.id}#${end}`)!)
  }

  // L32：重合或挨得太近的段再分一次轨（不穿节点）
  const tracked = allocateTracks(
    [...edges].map(([id, r]) => ({ id, points: r.points })),
    PARALLEL_GAP,
    { obstacles: [...nodes.values()] },
  )
  for (const [id, points] of tracked) edges.set(id, { points })
  // L33：标签按画布实际写的文字估宽，沿线挑不压节点、不互压的位置（先试最长的横段）
  // 合成的一条按整对的条数、机制估标签（与画布合成后写的 ×N 同口径）
  const byEdge = new Map(view.edges.map(e => [e.id, e]))
  for (const f of pairFirst.values()) {
    const all = view.edges.filter(e => e.from === f.from && e.to === f.to)
    if (all.length < 2) continue
    const mechs: NonNullable<ViewEdge['mechs']> = {}
    for (const e of all) for (const [m, n] of Object.entries(e.mechs ?? {})) mechs[m as keyof typeof mechs] = (mechs[m as keyof typeof mechs] ?? 0) + (n ?? 0)
    const modes = new Set(all.map(e => e.mode))
    byEdge.set(f.id, {
      ...f,
      kind: 'aggregate',
      relationIds: all.flatMap(e => e.relationIds),
      mode: modes.size === 1 ? f.mode : 'mixed',
      ...(Object.keys(mechs).length ? { mechs } : {}),
    })
  }
  const labelLines = [...edges].flatMap(([id, r]) => {
    const size = labelSize(byEdge.get(id)!)
    return size ? [{ id, points: r.points, size }] : []
  })
  for (const [id, label] of placeLabelBoxes(labelLines, { obstacles: [...nodes.values()] })) edges.set(id, { ...edges.get(id)!, label })
  // 同一对的其余种类沿用合成那一条的走线（画布只画一条，回放按原视图边落在同一条线上）
  for (const e of view.edges) {
    const f = pairFirst.get(`${e.from}=>${e.to}`)
    if (f && f.id !== e.id && edges.has(f.id)) edges.set(e.id, edges.get(f.id)!)
  }

  // ── 父模块框、共用件架、边界角色、框外芯片 ──
  const pts = [...edges.values()].flatMap(r => r.points)
  const boxes = [
    ...[...nodes.values()].map(b => ({ x1: b.x - FRAME_PAD, y1: b.y - FRAME_PAD, x2: b.x + b.w + FRAME_PAD, y2: b.y + b.h + FRAME_PAD })),
    ...pts.map(p => ({ x1: p.x - FRAME_EDGE_PAD, y1: p.y - FRAME_EDGE_PAD, x2: p.x + FRAME_EDGE_PAD, y2: p.y + FRAME_EDGE_PAD })),
  ]
  const x1 = boxes.length ? Math.min(...boxes.map(b => b.x1)) : 0
  // 框标题写在框内左上（原型 1、12a 号）：上沿多留一条标题带；审核 G11：最上面的是线（第一排之上的轨道）时，标题带整个让在线的上方
  // F3（第二十九轮）：框外芯片的线从顶边进第一排时，标题带下面给每条留一条轨道（走廊有容量，不被挤进排里或压框标题）
  const topLanes = ends.filter(x => x.side === 'top' && lineOf.get(x.node) === 0 && outsideIds.has(x.key.slice(0, x.key.lastIndexOf('#')))).length
  const top =
    Math.min(...[...nodes.values()].map(b => b.y - FRAME_PAD - FRAME_TITLE), ...pts.map(p => p.y - FRAME_EDGE_PAD - TITLE_CLEAR)) - topLanes * PARALLEL_GAP
  const parentFrame = boxes.length
    ? { x: x1, y: top, w: Math.max(...boxes.map(b => b.x2)) - x1, h: Math.max(...boxes.map(b => b.y2)) - top }
    : { x: 0, y: 0, w: NODE_SIZE.module.w, h: NODE_SIZE.module.h }
  const shelved = placeShelf(view.shelf ?? [], nodes, parentFrame)
  const rimmed = placeRims(view, nodes, shelved.frame)
  const frame = placeOutside(view, nodes, rimmed)
  const pv: PositionedView = {
    view,
    nodes,
    edges,
    coreEdges: new Map(),
    direction: 'DOWN',
    parentFrame: rimmed,
    ports,
    ...(shelved.shelf ? { shelf: shelved.shelf } : {}),
    ...(frame ? { frame } : {}),
  }
  if (!tiers) return pv
  // Y4：环组框（第二十七轮 L66：依赖深度不画带）
  return { ...pv, tiers: tierGeometry(nodes, tiers) }
}

/** 内容外框（测试与适应画布用） */
export { contentBounds }
