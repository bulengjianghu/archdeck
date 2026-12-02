/**
 * 分层总览排布（O1–O7）：按层序分带，规则排布，不调用 elk；核心模块之间的跨层边画成曲线，框外元素（参与者、边界节点）按方位摆放、边正交走线（A7、L4）。
 * 带间空隙按穿过它的横段撑开（O14）：每条横段占一条轨道，轨道的次序让核心车道的线互不交叉（O15）；外部系统与时间在左侧，右侧只留层间关系线（O16）。
 */
import type { LevelView, ViewEdge } from '@/model'
import { SHELF, blockWidth, type Box, type EdgeRoute, type LayoutOptions, type PositionedView } from './geometry'
import { compassOf, isOutsideEdge, PARALLEL_GAP, labelSize, placeOutside, portFor, slotOf, withSourceLane, type Compass } from './routes'
import { titleBoxOf } from './frame'
import { allocateTracks, curvePoints, detour, frameLines, placeLabelBoxes, type LabelLine, type PortAt } from './routing'

/**
 * 分层总览的尺寸（第二十六轮「密度」，ADR-0081：照原型 1、13、14 号的实际数值）。
 * 非根层（原型 1 号 DeskState、14 号呈现层）：带左侧标签列 94（带名、状态徽标、「N 个模块」）、右侧「可依赖」列 44，块 76×32、间距 6，带高至少 92。
 * 根层（原型 13 号）：带名一行在带的上沿（「呈现层 16 个模块 · 只露核心 … 层内 88」），块 70×32 在下面一行，左右各留 10，没有「可依赖」列。
 */
export const BAND = {
  left: 94,
  right: 44,
  /** 带内容区（块所在的中栏）的最小宽度：带宽随内容，不再按画布铺满（O7 修订） */
  minMiddle: 200,
  chip: { w: 76, h: 32 },
  chipGap: 6,
  padY: 12,
  minH: 92,
  /** 根层：带名一行的高度（块在它下面）；非根层为 0 */
  head: 0,
  /** O14：带间空隙的最小高度（没有横段或横段少时） */
  gap: 48,
  lane: 14,
  /** O3b：跨多层的核心跨层边在层间边车道之外的核心车道，间距比层间边车道紧 */
  coreLane: 8,
  /** O14：空隙里横段的轨距（同平行边间距）与最外一条轨道到带边、框线的留白 */
  track: PARALLEL_GAP,
  trackPad: 14,
  /** 父模块框与带、右侧通道之间的留白：与普通层次父模块框的 FRAME_PAD 同量级 */
  framePad: 20,
  /** 父模块框上沿到第一条带：框标题写在框内左上（原型 1 号 34） */
  frameTop: 34,
  /** O7：带内每行模块块的上限 */
  maxColumns: 8,
  /** O9：共用件架与上方核心模块行之间的距离 */
  shelfGap: 8,
  /** L65（ADR-0091）：同一行里并列的两条带之间的横向间距（带间关系线从这里横穿） */
  colGap: 36,
}

/** 根层的带（原型 13 号）：带名一行在上沿，没有左右栏 */
export const ROOT_BAND = { ...BAND, left: 10, right: 10, head: 28, minH: 92, frameTop: 30, gap: 40, chip: { w: 70, h: 32 } }

/** 根层带头一行左端带名与「N 个模块 · 只露核心」的文字区宽度（边界角色、线都要让开它） */
export const ROOT_TITLE_W = 190

/** 根层的分层总览：层带的层是根下的层（stratumKey 不含「/」，names.ts） */
export const isRootBands = (view: Pick<LevelView, 'bands'>) => !!view.bands?.length && view.bands.every(b => !b.stratum.includes('/'))

/** 没有画布宽度时的带内列数 */
export const DEFAULT_BAND_COLUMNS = 5

// ── 分层总览 ─────────────────────────────────────────────────

/** 带内「+N 个其他模块」占位块的 ID */
export function moreChipId(layerId: string): string {
  return `more:${layerId}`
}

/** O7：带内每行能放几个模块块——按画布宽度铺开，至少 3、至多 BAND.maxColumns */
export function bandColumnsFor(canvasWidth: number): number {
  // 画布可用宽度按非根层的带（两侧栏最宽）与框留白估
  const fit = Math.floor((canvasWidth - 2 * BAND.framePad - BAND.left - BAND.right - BAND.chipGap) / (BAND.chip.w + BAND.chipGap))
  return Math.max(3, Math.min(BAND.maxColumns, fit))
}

/** 带内有占位块（「+N 个其他模块」或展开后的「收起」） */
const hasChip = (b: { hiddenCount: number; expanded?: number }) => b.hiddenCount > 0 || !!b.expanded

/** O9：带底共用件架的外框（带内左侧「共用件」字样起，到最后一块止），给画布画字样 */
export function bandShelfTop(nodes: ReadonlyMap<string, Box>, band: { shelf?: readonly string[] }): number | undefined {
  const first = band.shelf?.[0]
  return first ? nodes.get(first)?.y : undefined
}

/** O14、O15：空隙里的一条横段——属于哪条边的哪一端、哪一组（向上离开 / 向左的框外边 / 向下离开）、核心车道号、是否常显 */
interface GapItem {
  key: string
  edge: ViewEdge
  group: 'up' | 'side' | 'down'
  lane: number
  always: boolean
}

/**
 * O14、O15：每个空隙（0 为第一条带之上的框内留白，i 为第 i−1 与第 i 条带之间，n 为最后一条带之下）里的横段分到轨道。
 * 次序自上而下：向上离开的核心车道横段（内车道在上）→ 框外边的横段 → 向下离开的核心车道横段（内车道在下），这样车道竖段不穿过同空隙的别的横段。
 * 同一车道号的核心边没有共同端点、不会同时画出，共用一条轨道；框外边的横段按「常显的独占、有共同端点的不同轨」着色。
 * 返回各端的（空隙、轨道号）与各空隙的轨道数。
 */
export function gapTracks(items: readonly (readonly GapItem[])[]): { trackOf: Map<string, { gap: number; t: number }>; counts: number[] } {
  const trackOf = new Map<string, { gap: number; t: number }>()
  const ends = (x: GapItem) => [x.edge.from, x.edge.to]
  const conflicts = (a: GapItem, b: GapItem) => a.always || b.always || ends(a).some(n => ends(b).includes(n))
  const counts = items.map((list, gap) => {
    let t = 0
    const byLane = (group: 'up' | 'down', order: 1 | -1) => {
      const lanes = [...new Set(list.filter(x => x.group === group).map(x => x.lane))].sort((a, b) => order * (a - b))
      for (const k of lanes) {
        for (const x of list) if (x.group === group && x.lane === k) trackOf.set(x.key, { gap, t })
        t++
      }
    }
    byLane('up', 1)
    const colors: GapItem[][] = []
    for (const x of list.filter(s => s.group === 'side').sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))) {
      const c = colors.find(group => group.every(o => !conflicts(o, x)))
      if (c) c.push(x)
      else colors.push([x])
    }
    for (const c of colors) {
      for (const x of c) trackOf.set(x.key, { gap, t })
      t++
    }
    byLane('down', -1)
    return t
  })
  return { trackOf, counts }
}

/** O14：放得下 t 条轨道的空隙高度（不低于 floor） */
/** 审核 G11：框标题那一行的高度（第一条带之上的空隙里，轨道排在它下面） */
const TITLE_ROW = 28
export const gapHeight = (t: number, floor: number) => Math.max(floor, t ? (t - 1) * BAND.track + 2 * BAND.trackPad : 0)

export function layoutLayered(view: LevelView, opts: LayoutOptions = {}): PositionedView {
  const bands = view.bands ?? []
  const B = isRootBands(view) ? ROOT_BAND : BAND
  const nodes = new Map<string, Box>()
  const columns = opts.bandColumns ?? DEFAULT_BAND_COLUMNS
  // L14：带内的边界角色——port 压在带的上边、adapter 贴带的左边（标题栏旁、外部系统一侧），不占核心模块的行
  const rimOf = new Map(view.nodes.flatMap(n => (n.rim && n.role === 'core' ? [[n.id, n.rim] as const] : [])))
  const regular = (b: { coreModuleIds: string[] }) => b.coreModuleIds.filter(id => !rimOf.has(id))
  const maxCore = Math.max(1, ...bands.map(b => regular(b).length + (hasChip(b) ? 1 : 0)))
  // O2a（ADR-0052）：多成员层的带内成员不超过七个就全显、不换行（换行后上下两行的边互相穿过成员）——有多成员层时一行至少放得下七个成员与「+N」
  const multi = bands.some(b => b.layerId.startsWith('s:'))
  const perRow = Math.max(3, Math.min(maxCore, multi ? Math.max(columns, 8) : columns))
  // O7（第二十六轮「密度」修订）：列数只决定每行最多几个；带宽随内容（最宽的一条带），不再按画布铺满
  // 审核 I1：块宽随名字（下限为这一形态的块宽 76 / 70，上限 132）；每排按实际块宽累加，带宽取最宽的一排
  const byIdW = new Map(view.nodes.map(n => [n.id, n]))
  const chipW = (id: string) => blockWidth(byIdW.get(id)?.name, B.chip.w)
  /**
   * O7 修订（第二十七轮，验收 75 第四节第 2 条）：每排最多 perRow 块，**并且按实际块宽累加不超过 maxW**（块宽随名字，76–132；列数按 76 估，
   * 名字长的一排会比画布宽——展开「+N」后「收起」落到画布右沿外）；maxW 缺省不限
   */
  const rowsOf = (list: readonly string[], maxW = Infinity) => {
    const out: string[][] = []
    let row: string[] = []
    let w = B.chipGap
    for (const id of list) {
      const cw = chipW(id) + B.chipGap
      if (row.length && (row.length >= perRow || w + cw > maxW)) {
        out.push(row)
        row = []
        w = B.chipGap
      }
      row.push(id)
      w += cw
    }
    if (row.length) out.push(row)
    return out
  }
  /** 带的块区最多多宽：画布安全区宽（opts.area.w）扣掉框留白、两侧栏与 adapter 列；并列的带平分（扣掉带间距与各自的栏） */
  const maxMiddleOf = (b: (typeof bands)[number]) => {
    const area = opts.area?.w
    if (!area) return Infinity
    const n = lines.find(l => l.includes(b.layerId))?.length ?? 1
    const chrome = B.left + adapterCol + B.right
    return Math.max(B.chip.w * 2, (area - 2 * B.framePad - 40 - (n - 1) * B.colGap) / n - chrome)
  }
  const rowsOfBand = (b: (typeof bands)[number]) => rowsOf(slotsOf(b), maxMiddleOf(b))
  const slotsOf = (b: (typeof bands)[number]) => [...regular(b), ...(hasChip(b) ? [moreChipId(b.layerId)] : [])]
  const rowWidth = (row: readonly string[]) => row.reduce((n, id) => n + chipW(id) + B.chipGap, 0)
  // L65（ADR-0091）：层序相同的带是并列的层，同一行左右并排；每条带的自然宽度随自己的内容，一行的宽度是这一行的带加间距
  const lines = bandLines(bands)
  const lineOfBand = new Map(lines.flatMap((l, k) => l.map(id => [id, k] as const)))
  const naturalMiddle = (b: (typeof bands)[number]) => Math.max(0, ...rowsOfBand(b).map(rowWidth)) + B.chipGap
  // L14：有 adapter 时带内最左多一列，紧贴左侧标题栏（外部系统一侧，A7）
  // （全图一列：没有 adapter 的带也让出这一列，块在各带里对齐，同第二十六轮）
  const adapterW = Math.max(0, ...view.nodes.filter(n => n.rim === 'adapter' && n.role === 'core').map(n => chipW(n.id)))
  const adapterCol = adapterW ? adapterW + B.chipGap : 0
  const adapterColOf = (_b: (typeof bands)[number]) => adapterCol
  const naturalW = (b: (typeof bands)[number], alone: boolean) =>
    B.left + adapterColOf(b) + Math.max(alone ? B.minMiddle : B.minMiddle / 2, naturalMiddle(b)) + B.right
  const lineW = (l: readonly string[]) =>
    l.reduce(
      (n, id) =>
        n +
        naturalW(
          bands.find(b => b.layerId === id)!,
          l.length === 1,
        ),
      0,
    ) +
    (l.length - 1) * B.colGap
  const width = Math.max(B.left + B.minMiddle + B.right, ...lines.map(lineW))
  /** 每条带的左沿与宽度：单独一行铺满；并列时按自然宽度、多出的平分 */
  const bandX = new Map<string, { x: number; w: number }>()
  for (const l of lines) {
    const extra = (width - lineW(l)) / l.length
    let x = 0
    for (const id of l) {
      const w =
        naturalW(
          bands.find(b => b.layerId === id)!,
          l.length === 1,
        ) + extra
      bandX.set(id, { x, w })
      x += w + B.colGap
    }
  }
  /** 带的块区（中栏）：左沿与宽度 */
  const middleOf = (b: (typeof bands)[number]) => {
    const at = bandX.get(b.layerId)!
    const left = at.x + B.left + adapterColOf(b)
    return { left, w: at.x + at.w - B.right - left }
  }
  // 非根层的竖巷与扇开按最宽的带估（单独一行的带铺满整宽）
  const chipLeft = B.left + adapterCol
  const middle = width - chipLeft - B.right

  // ── 拓扑（不依赖坐标）：节点所在的带、跨多层的核心边与车道、空隙里的横段（O14、O15）──
  const byId = new Map(view.nodes.map(n => [n.id, n]))
  const bandIds = new Set(bands.map(b => b.layerId))
  /** 节点 → 所在的行（L65：并列的带同一行；空隙按行编号） */
  const bandOf = new Map<string, number>()
  /** 节点 → 所在的带节点 */
  const homeBand = new Map<string, string>()
  bands.forEach(b => {
    const i = lineOfBand.get(b.layerId)!
    for (const id of [b.layerId, ...b.coreModuleIds, ...(hasChip(b) ? [moreChipId(b.layerId)] : [])]) {
      bandOf.set(id, i)
      homeBand.set(id, b.layerId)
    }
  })
  const nLines = lines.length
  const compassAt = (id: string): Compass => {
    const n = byId.get(id)
    return n ? compassOf(n) : 'inner'
  }
  const spansLayers = (e: ViewEdge) => {
    const ia = bandOf.get(e.from)
    const ib = bandOf.get(e.to)
    return ia !== undefined && ib !== undefined && Math.abs(ia - ib) > 1 && !isOutsideEdge(view, e)
  }
  const core = view.coreEdges ?? []
  const coreLaneOf = assignLanes(core.filter(spansLayers))
  const coreLanes = Math.max(0, ...coreLaneOf.values()) + (coreLaneOf.size ? 1 : 0)
  const outside = view.edges.filter(e => isOutsideEdge(view, e))
  const coreOutside = core.filter(e => isOutsideEdge(view, e))

  /** 框外边在带 / 核心模块那一端走哪条边：带朝对端方位（左侧参与者走左边，O16）；核心模块上进下出（A7） */
  const leftmost = (band: string) => lines[lineOfBand.get(band) ?? 0]?.[0] === band
  const innerSide = (id: string, other: string, end: 'in' | 'out'): 'top' | 'bottom' | 'left' => {
    if (!bandIds.has(id)) return end === 'in' ? 'top' : 'bottom'
    const oc = compassAt(other)
    // L65：并列的带里只有一行最左的那条带朝左侧参与者开口；别的从上方的空隙出入（不横穿左边的带）
    return oc === 'left' && leftmost(id) ? 'left' : oc === 'top' || oc === 'left' ? 'top' : 'bottom'
  }
  const items: GapItem[][] = Array.from({ length: nLines + 1 }, () => [])
  for (const e of core.filter(spansLayers)) {
    const i = bandOf.get(e.from)!
    const j = bandOf.get(e.to)!
    const lane = coreLaneOf.get(e.id)!
    // 向下：出端在源带之下的空隙、竖段从轨道向下离开；入端在目标带之上的空隙、竖段从上方来（向上离开）。向上时相反
    items[j > i ? i + 1 : i].push({ key: `${e.id}:out`, edge: e, group: j > i ? 'down' : 'up', lane, always: false })
    items[j > i ? j : j + 1].push({ key: `${e.id}:in`, edge: e, group: j > i ? 'up' : 'down', lane, always: false })
  }
  for (const [group, always] of [
    [outside, true],
    [coreOutside, false],
  ] as const)
    for (const e of group)
      for (const [id, other, end] of [
        [e.from, e.to, 'out'],
        [e.to, e.from, 'in'],
      ] as const) {
        const i = bandOf.get(id)
        if (i === undefined || compassAt(id) !== 'inner') continue
        const side = innerSide(id, other, end)
        if (side !== 'left') items[side === 'top' ? i : i + 1].push({ key: `${e.id}:${end}`, edge: e, group: 'side', lane: 0, always })
      }
  const { trackOf, counts } = gapTracks(items)
  // 审核 G11：第一条带之上的空隙顶上是框标题那一行，轨道排在标题行之下（线不压框标题）
  const gapH = counts.map((t, g) =>
    g === 0 ? (t ? Math.max(B.frameTop, TITLE_ROW + gapHeight(t, 0)) : B.frameTop) : gapHeight(t, g === nLines ? B.framePad : B.gap),
  )

  // L56（ADR-0081，O2a 修订）：带内次序 = 声明顺序（strata.members / childrenOf），不按与上方带相连的边数重排；新模块在声明末尾，自然排在带尾

  // ── 带与块的位置 ──
  // L65：一行里的带同高（取最高的），块在各自的带里纵向居中
  const metrics = new Map(
    bands.map(band => {
      const ports = band.coreModuleIds.filter(id => rimOf.get(id) === 'port')
      const adapters = band.coreModuleIds.filter(id => rimOf.get(id) === 'adapter')
      const rows = Math.max(1, rowsOfBand(band).length)
      // port 一半压在带内：核心模块行往下让出半块；根层带名一行已经留出这块高度（port 排在带名文字区右边，见下），不再让
      const rimTop = ports.length ? Math.max(0, B.chip.h / 2 - B.head) : 0
      // O9：带底的共用件架，紧凑一行（放不下换行），左侧留出「共用件」字样；adapter 列在架之上
      const shelf = band.shelf ?? []
      const mid = middleOf(band).w
      const shelfPerRow = Math.max(1, Math.floor((mid - B.chipGap - SHELF.label + SHELF.gap) / (SHELF.w + SHELF.gap)))
      const shelfRows = Math.ceil(shelf.length / shelfPerRow)
      const shelfH = shelfRows ? shelfRows * (SHELF.h + SHELF.gap) - SHELF.gap + B.shelfGap : 0
      const adaptersH = adapters.length ? B.head + adapters.length * B.chip.h + (adapters.length - 1) * B.chipGap + 2 * B.padY + rimTop + shelfH : 0
      const coreH = rows * B.chip.h + (rows - 1) * B.chipGap
      const h = Math.max(B.minH, B.head + coreH + 2 * B.padY + shelfH + rimTop, adaptersH)
      return [band.layerId, { ports, adapters, rimTop, shelf, shelfPerRow, shelfH, coreH, h }] as const
    }),
  )
  let y = 0
  lines.forEach((line, k) => {
    const h = Math.max(...line.map(id => metrics.get(id)!.h))
    for (const id of line) {
      const band = bands.find(b => b.layerId === id)!
      const { ports, adapters, rimTop, shelf, shelfPerRow, shelfH, coreH } = metrics.get(id)!
      const at = bandX.get(id)!
      const mid = middleOf(band)
      nodes.set(band.layerId, { x: at.x, y, w: at.w, h })
      const rowTop = y + B.head + rimTop + (h - B.head - rimTop - shelfH - coreH) / 2
      // L14（第二十六轮「密度」）：根层的 port 压在带上边时让开带名文字区（bandTextBoxes：左端约 190），排在带头一行的空段里
      const portLeft = B.head ? Math.max(mid.left + B.chipGap, at.x + ROOT_TITLE_W + 10) : mid.left + B.chipGap
      let px = portLeft
      for (const pid of ports) {
        nodes.set(pid, { x: px, y: y - B.chip.h / 2, w: chipW(pid), h: B.chip.h })
        px += chipW(pid) + B.chipGap
      }
      adapters.forEach((aid, j) =>
        nodes.set(aid, {
          x: at.x + B.left + B.chipGap / 2,
          // 根层：adapter 从带名一行之下排起，不盖住带名（L14、原型 13 号）
          y: y + B.head + rimTop + B.padY + j * (B.chip.h + B.chipGap),
          w: chipW(aid),
          h: B.chip.h,
        }),
      )
      const shelfTop = y + h - B.padY / 2 - (shelfH - B.shelfGap)
      shelf.forEach((sid, j) =>
        nodes.set(sid, {
          x: at.x + B.left + B.chipGap + SHELF.label + (j % shelfPerRow) * (SHELF.w + SHELF.gap),
          y: shelfTop + Math.floor(j / shelfPerRow) * (SHELF.h + SHELF.gap),
          w: SHELF.w,
          h: SHELF.h,
        }),
      )
      rowsOfBand(band).forEach((row, r) => {
        let x = mid.left + B.chipGap
        for (const cid of row) {
          nodes.set(cid, { x, y: rowTop + r * (B.chip.h + B.chipGap), w: chipW(cid), h: B.chip.h })
          x += chipW(cid) + B.chipGap
        }
      })
    }
    y += h + (k < nLines - 1 ? gapH[k + 1] : 0)
  })
  const bandBoxes = bands.map(b => nodes.get(b.layerId)!)
  /** L65：每一行的外框（并列的带同高，取行里第一条带的上下沿） */
  const lineBoxes = lines.map(l => nodes.get(l[0])!)
  /** O14：空隙 g 的上下沿（第一行之上、最后一行之下到框线） */
  const gapSpan = (g: number): [number, number] => {
    const top = g === 0 ? (lineBoxes[0]?.y ?? 0) - gapH[0] : lineBoxes[g - 1].y + lineBoxes[g - 1].h
    const bottom = g === nLines ? top + gapH[g] : lineBoxes[g].y
    return [top, bottom]
  }
  const trackY = (key: string): number | undefined => {
    const at = trackOf.get(key)
    if (!at) return undefined
    const [top0, bottom] = gapSpan(at.gap)
    const top = at.gap === 0 ? top0 + TITLE_ROW : top0
    return (top + bottom) / 2 + (at.t - (counts[at.gap] - 1) / 2) * B.track
  }

  const edges = new Map<string, EdgeRoute>()
  // 相邻层之间：带间空隙里的竖线，走块与块之间的竖巷（O15：不与块的端口短桩重合），同一空隙内的多条边从离中线最近的巷起依次占用；
  // 条数多于巷数时（并集布局里还有结构边，L15）改为从中线起左右交替、按条数收窄间距，最外一条不超出带的中间区域
  // 跨多层：走右侧通道，每条占一条车道
  const adjacent = (e: ViewEdge) => {
    const ia = bandOf.get(e.from)
    const ib = bandOf.get(e.to)
    return ia !== undefined && ib !== undefined && Math.abs(ia - ib) === 1 && nodes.has(e.from) && nodes.has(e.to) && !isOutsideEdge(view, e)
  }
  const mid = chipLeft + middle / 2
  const alleys = Array.from({ length: perRow + 1 }, (_, k) => chipLeft + B.chipGap / 2 + k * (B.chip.w + B.chipGap)).sort(
    (p, q) => Math.abs(p - mid) - Math.abs(q - mid) || p - q,
  )
  /** L65：相邻两行的两条带横向重叠的一段（并列的带只和上下行里与它重叠的那一段相连） */
  const overlapOf = (a: Box, b: Box) => ({ l: Math.max(a.x, b.x), r: Math.min(a.x + a.w, b.x + b.w) })
  const fullSpan = (a: Box, b: Box) => {
    const o = overlapOf(a, b)
    return o.l <= 0.5 && o.r >= width - 0.5
  }
  const gapKey = (e: ViewEdge, a: Box, b: Box) =>
    fullSpan(a, b)
      ? `${Math.min(bandOf.get(e.from)!, bandOf.get(e.to)!)}`
      : `${Math.min(bandOf.get(e.from)!, bandOf.get(e.to)!)}:${[e.from, e.to].sort().join('|')}`
  const gapCount = new Map<string, number>()
  for (const e of view.edges.filter(adjacent)) {
    const key = gapKey(e, nodes.get(e.from)!, nodes.get(e.to)!)
    gapCount.set(key, (gapCount.get(key) ?? 0) + 1)
  }
  const gapStep = (key: string) => Math.min(112, (middle / 2 - B.chipGap) / Math.max(1, Math.ceil(((gapCount.get(key) ?? 1) - 1) / 2)))
  // 方案 C、原型 13 号②（审核 Codex）：根层相邻层的聚合线在带的右端（块区的右沿往左排开）；非根层照旧走块间竖巷
  // L65：两条带只横向重叠一段（有并列的带）时，聚合线排在重叠段的右端，同根层
  const alleyX = (key: string, slot: number, a: Box, b: Box) =>
    B === ROOT_BAND || !fullSpan(a, b)
      ? overlapOf(a, b).r - B.right - 24 - slot * 2 * B.track
      : (gapCount.get(key) ?? 0) <= alleys.length
        ? alleys[slot]
        : mid + (slot % 2 === 0 ? 1 : -1) * Math.ceil(slot / 2) * gapStep(key)
  /** L65：同一行两条并列的带之间的线——横向相邻的直接横穿间距；隔着别的带的从这一行下方的空隙绕过 */
  const sameLine = (e: ViewEdge) => {
    const ia = bandOf.get(e.from)
    return ia !== undefined && ia === bandOf.get(e.to) && homeBand.get(e.from) !== homeBand.get(e.to) && bandIds.has(e.from) && bandIds.has(e.to)
  }
  const sideSlots = new Map<string, number>()
  const gapSlots = new Map<string, number>()
  let lane = 0
  // 跨多层的通道边：先定车道，端口在带右边统一分配（O3a）
  const channel: { e: ViewEdge; a: Box; b: Box; x: number }[] = []
  for (const e of view.edges) {
    const a = nodes.get(e.from)
    const b = nodes.get(e.to)
    // 框外元素（参与者、边界节点）的边在它们摆好之后另行走线
    if (!a || !b || isOutsideEdge(view, e)) continue
    const ia = bandOf.get(e.from)
    const ib = bandOf.get(e.to)
    if (sameLine(e)) {
      const key = [e.from, e.to].sort().join('|')
      const slot = sideSlots.get(key) ?? 0
      sideSlots.set(key, slot + 1)
      const right = a.x < b.x
      const [l, r] = right ? [a, b] : [b, a]
      const neighbours = lines[ia!].indexOf(homeBand.get(r.x === b.x ? e.to : e.from)!) - lines[ia!].indexOf(homeBand.get(l.x === a.x ? e.from : e.to)!) === 1
      const yy = Math.min(a.y + a.h, b.y + b.h) - 18 - slot * 2 * B.track
      if (neighbours) {
        const x1 = right ? a.x + a.w : a.x
        const x2 = right ? b.x : b.x + b.w
        edges.set(e.id, {
          points: [
            { x: x1, y: yy },
            { x: x2, y: yy },
          ],
          label: { x: (x1 + x2) / 2, y: yy },
        })
      } else {
        const below = a.y + a.h + 12 + slot * B.track
        // 同一对带的几条（按种类各一条）落点左右错开，箭头不叠（L30②）
        const xa = a.x + a.w / 2 + slot * B.track
        const xb = b.x + b.w / 2 + slot * B.track
        edges.set(e.id, {
          points: [
            { x: xa, y: a.y + a.h },
            { x: xa, y: below },
            { x: xb, y: below },
            { x: xb, y: b.y + b.h },
          ],
        })
      }
      continue
    }
    if (ia !== undefined && ib !== undefined && adjacent(e)) {
      const key = gapKey(e, a, b)
      const slot = gapSlots.get(key) ?? 0
      gapSlots.set(key, slot + 1)
      const x = alleyX(key, slot, a, b)
      const down = ia < ib
      const y1 = down ? a.y + a.h : a.y
      const y2 = down ? b.y : b.y + b.h
      edges.set(e.id, {
        points: [
          { x, y: y1 },
          { x, y: y2 },
        ],
        label: { x, y: (y1 + y2) / 2 },
      })
    } else {
      channel.push({ e, a, b, x: width + 16 + lane * B.lane })
      lane++
    }
  }

  // O3b：跨多层的核心跨层边走层间边车道之外的核心车道，有共同端点的边不同车道；车道常留，不随悬停改变框宽
  const coreX = (k: number) => width + 16 + lane * B.lane + k * B.coreLane

  // 父模块框（根层即系统框）包住全部带与右侧通道，左右留 B.framePad，上下留出空隙 0 与 n（O14），不与带的外沿重合
  const pad = B.framePad
  const right = coreLanes ? coreX(coreLanes - 1) : lane ? width + 16 + (lane - 1) * B.lane : width
  const top = gapSpan(0)[0]
  const bottom = nLines ? gapSpan(nLines)[1] : 0
  const parentFrame = { x: -pad, y: top, w: right + 2 * pad, h: Math.max(0, bottom - top) }
  // A7、L4：边界节点在父模块框下方，用户在上方、外部系统与时间在左侧（O16：右侧只留层间关系线）
  const frame = placeOutside(view, nodes, parentFrame)

  // O3a：带右边的端口统一分配（侧边通道边），上半进、下半出；O16：带左边同样分配（与左侧参与者的边）
  const leftEnds = (group: readonly ViewEdge[]): BandEnd[] =>
    group.flatMap(e =>
      (
        [
          [e.from, e.to, 'out'],
          [e.to, e.from, 'in'],
        ] as const
      ).flatMap(([id, other, end]) =>
        bandIds.has(id) && compassAt(other) === 'left' && leftmost(id) ? [{ id: e.id, band: id, end, other: nodes.get(other), lane: 0 }] : [],
      ),
    )
  const rightY = bandSidePorts(
    nodes,
    channel.flatMap(({ e, a, b, x }): BandEnd[] => [
      { id: e.id, band: e.from, end: 'out', other: b, lane: x },
      { id: e.id, band: e.to, end: 'in', other: a, lane: x },
    ]),
  )
  const leftY = bandSidePorts(nodes, leftEnds(outside))
  for (const { e, a, b, x } of channel) {
    const y1 = rightY.get(`${e.id}:out`)!
    const y2 = rightY.get(`${e.id}:in`)!
    edges.set(e.id, {
      points: [
        { x: a.x + a.w, y: y1 },
        { x, y: y1 },
        { x, y: y2 },
        { x: b.x + b.w, y: y2 },
      ],
    })
  }

  // 框外元素的边：正交走线，进出带与核心模块时先到空隙里自己的轨道，不贴着带的边框走（O14）
  // 审核 G11：框标题是框外边的障碍（画出来的是父模块框，根层为系统框，与 frameTitleBox 同一个）
  const title = titleBoxOf(parentFrame, view.parentName)
  const route = outsideRouter(view, nodes, bands, bandOf, bandIds, trackY, title, leftmost)
  // 常显的框外边与核心跨层边中的框外边在参与者上一起排端口位置：聚焦时画出的不与常显的同位（L31）
  const allOutside = [...outside, ...coreOutside]
  const outsideBase = outside.flatMap(e => {
    const r = route(e, allOutside, leftY)
    return r ? [{ id: e.id, points: r.points }] : []
  })
  // L32：常显的框外边一起分轨（左侧参与者与系统框之间的竖段、同一轨道上的横段）
  const fixedLines = [...edges].map(([id, r]) => ({ id, points: r.points }))
  const outsideObstacles = [
    ...bandBoxes,
    ...(title ? [title] : []),
    ...view.nodes.filter(n => compassOf(n) !== 'inner').flatMap(n => (nodes.get(n.id) ? [nodes.get(n.id)!] : [])),
  ]
  for (const [id, points] of allocateTracks(outsideBase, PARALLEL_GAP, {
    fixed: [...fixedLines, ...frameLines([parentFrame, frame, ...bandBoxes])],
    obstacles: outsideObstacles,
  }))
    edges.set(id, { points })

  // O3b：核心跨层边的端口——朝对端取顶边或底边（与参与者的边按 A7 上进下出），同一侧左半进、右半出，半边内按对端横向位置排；
  // O15：走核心车道（向右）的按轨道由远到近从左到右、到左侧参与者（向左）的由近到远，竖段不穿过同侧别的横段
  const coreEdges = new Map<string, EdgeRoute>()
  const centerX = (id: string) => {
    const b = nodes.get(id)
    return b ? b.x + b.w / 2 : Infinity
  }
  const sideOf = (id: string, other: string, end: 'in' | 'out'): 'top' | 'bottom' | 'left' => {
    if (compassAt(other) !== 'inner') return innerSide(id, other, end)
    const i = bandOf.get(id) ?? 0
    const j = bandOf.get(other) ?? 0
    return j > i || (j === i && (nodes.get(other)?.y ?? 0) > (nodes.get(id)?.y ?? 0)) ? 'bottom' : 'top'
  }
  const reach = (key: string, box: Box, side: 'top' | 'bottom') => {
    const t = trackY(key)
    return t === undefined ? 0 : Math.abs(t - (side === 'bottom' ? box.y + box.h : box.y))
  }
  const coreEnds = core.flatMap((e): SideEnd[] =>
    (
      [
        [e.from, e.to, 'out'],
        [e.to, e.from, 'in'],
      ] as const
    ).flatMap(([id, other, end]) => {
      const box = nodes.get(id)
      if (!box || compassAt(id) !== 'inner') return []
      const side = sideOf(id, other, end)
      if (side === 'left') return []
      const key = `${e.id}:${end}`
      const otherX = spansLayers(e) ? 1e6 - reach(key, box, side) : compassAt(other) === 'left' ? -1e6 + reach(key, box, side) : centerX(other)
      return [{ id: e.id, node: id, side, end, otherX }]
    }),
  )
  // 带间聚合线（相邻层，两点竖线）落在节点上下边的 x：核心跨层线的端口让开
  const landed = new Map<string, number[]>()
  for (const r of edges.values()) {
    if (r.points.length !== 2) continue
    for (const p of r.points)
      for (const [id, b] of nodes) {
        if (p.x < b.x || p.x > b.x + b.w) continue
        const side = Math.abs(p.y - b.y) < 0.5 ? 'top' : Math.abs(p.y - b.y - b.h) < 0.5 ? 'bottom' : undefined
        if (side) landed.set(`${id}\n${side}`, [...(landed.get(`${id}\n${side}`) ?? []), p.x])
      }
  }
  const coreX0 = sidePorts(nodes, coreEnds, landed)
  const coreLeftY = bandSidePorts(nodes, leftEnds(coreOutside))
  // 核心跨层边中的框外边：聚焦时与常显的线一起画，分轨时常显的线只占不动（L32）
  const coreOutsideBase = coreOutside.flatMap(e => {
    const r = route(e, allOutside, coreLeftY, coreX0)
    return r ? [{ id: e.id, points: r.points }] : []
  })
  const alwaysLines = [...edges].map(([id, r]) => ({ id, points: r.points }))
  for (const [id, points] of allocateTracks(coreOutsideBase, PARALLEL_GAP, {
    fixed: [...alwaysLines, ...frameLines([parentFrame, frame, ...bandBoxes])],
    obstacles: outsideObstacles,
  }))
    coreEdges.set(id, { points })
  for (const e of core) {
    const a = nodes.get(e.from)
    const b = nodes.get(e.to)
    if (!a || !b || isOutsideEdge(view, e)) continue
    const at = (id: string, box: Box, other: string, end: 'in' | 'out') => {
      const side = sideOf(id, other, end)
      return { x: coreX0.get(`${e.id}:${end}`) ?? box.x + box.w / 2, y: side === 'bottom' ? box.y + box.h : box.y, side }
    }
    const p1 = at(e.from, a, e.to, 'out')
    const p2 = at(e.to, b, e.from, 'in')
    const k = coreLaneOf.get(e.id)
    if (k === undefined) {
      coreEdges.set(e.id, { points: [p1, p2].map(({ x, y }) => ({ x, y })), curve: true, label: { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 } })
      continue
    }
    // 跨多层：端口 → 空隙里自己的轨道 → 核心车道 → 目标一侧空隙里的轨道 → 进入目标，不穿过中间的带
    const x = coreX(k)
    const y1 = trackY(`${e.id}:out`)!
    const y2 = trackY(`${e.id}:in`)!
    coreEdges.set(e.id, {
      points: [
        { x: p1.x, y: p1.y },
        { x: p1.x, y: y1 },
        { x, y: y1 },
        { x, y: y2 },
        { x: p2.x, y: y2 },
        { x: p2.x, y: p2.y },
      ],
    })
  }

  // L33：标签按实际尺寸沿线挑位置——常显的边互不相压，核心跨层边与常显的、与有共同端点（会同时画出）的互不相压，都不压块、参与者与带的文字区
  placeLayeredLabels(view, nodes, bands, edges, coreEdges, B === ROOT_BAND)
  return { view, nodes, edges, coreEdges, parentFrame, ...(frame ? { frame } : {}) }
}

/**
 * 带的文字区（L33 标签避让）——与 BandNode 的排版一致：非根层是左侧标签列（带名、状态、「N 个模块」）与右侧「可依赖」列；
 * 根层是上沿一行（带名、「N 个模块 · 只露核心」、「层内 N」）。counts 保留参数位（计数已并进标签列 / 标题行）。
 */
export function bandTextBoxes(band: Box, _counts: boolean, root = false): Box[] {
  // 根层：左端带名与「N 个模块 · 只露核心」（约 190）、右端「层内 N」（约 70）；中间空着，线可以从上沿进块
  if (root)
    return [
      // 并列的窄带（L65）：带名一行照实际宽度，只给右端「层内 N」留位
      { x: band.x + 6, y: band.y + 2, w: Math.min(ROOT_TITLE_W, band.w - 100), h: ROOT_BAND.head - 4 },
      { x: band.x + band.w - 76, y: band.y + 2, w: 70, h: ROOT_BAND.head - 4 },
    ]
  return [
    { x: band.x + 6, y: band.y, w: BAND.left - 10, h: band.h },
    { x: band.x + band.w - BAND.right + 4, y: band.y, w: BAND.right - 6, h: band.h },
  ]
}

function placeLayeredLabels(
  view: LevelView,
  nodes: ReadonlyMap<string, Box>,
  bands: readonly { layerId: string; shelf?: readonly string[]; hiddenCount: number }[],
  edges: Map<string, EdgeRoute>,
  coreEdges: Map<string, EdgeRoute>,
  root = false,
) {
  const bandIds = new Set(bands.map(b => b.layerId))
  const obstacles = [
    ...[...nodes].filter(([id]) => !bandIds.has(id)).map(([, b]) => b),
    ...bands.flatMap(b => bandTextBoxes(nodes.get(b.layerId)!, !!(b.shelf?.length || b.hiddenCount), root)),
  ]
  const lineOf = (e: ViewEdge, r: EdgeRoute | undefined, id: string): LabelLine[] => {
    const size = labelSize(e)
    if (!r || !size) return []
    // 曲线按画出来的 S 形采样，标签落在曲线上（避开中段的端点以外都可选）
    return [{ id, points: r.curve && r.points.length === 2 ? curvePoints(r.points, r.curve).slice(3, -3) : r.points, size }]
  }
  const always = view.edges.flatMap(e => lineOf(e, edges.get(e.id), e.id))
  const core = (view.coreEdges ?? []).flatMap(e => lineOf(e, coreEdges.get(e.id), `core:${e.id}`))
  const ends = new Map<string, string[]>([
    ...view.edges.map(e => [e.id, [e.from, e.to]] as [string, string[]]),
    ...(view.coreEdges ?? []).map(e => [`core:${e.id}`, [e.from, e.to]] as [string, string[]]),
  ])
  const isCore = (id: string) => id.startsWith('core:')
  // 常显的边与谁都同时画出；两条核心跨层边只在有共同端点时同时画出（O4：聚焦一个核心模块时画它的边）
  const together = (a: string, b: string) => !isCore(a) || !isCore(b) || ends.get(a)!.some(n => ends.get(b)!.includes(n))
  const placed = placeLabelBoxes([...always, ...core], { obstacles, together })
  for (const [id, at] of placed) {
    const m = isCore(id) ? coreEdges : edges
    const key = isCore(id) ? id.slice('core:'.length) : id
    m.set(key, { ...m.get(key)!, label: at })
  }
}

/** O3b：车道分配——按 ID 依次取最小的、与已分配的有共同端点的边都不同的车道 */
function assignLanes(edges: readonly ViewEdge[]): Map<string, number> {
  const out = new Map<string, number>()
  const used = new Map<string, Set<number>>()
  for (const e of [...edges].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))) {
    const taken = new Set([...(used.get(e.from) ?? []), ...(used.get(e.to) ?? [])])
    let k = 0
    while (taken.has(k)) k++
    out.set(e.id, k)
    for (const n of [e.from, e.to]) used.set(n, new Set([...(used.get(n) ?? []), k]))
  }
  return out
}

/** 节点顶边或底边上的一个端点：`otherX` 为排序键（对端的横向位置；走核心车道、连到左侧参与者的按轨道远近，见 O15） */
interface SideEnd {
  id: string
  node: string
  side: 'top' | 'bottom'
  end: 'in' | 'out'
  otherX: number
}

/**
 * O3b：节点顶边 / 底边的端口分配，键为 `<边 ID>:<in|out>`，值为端口的 x。同一侧左半进、右半出，各半内居中、按 otherX 从左到右、
 * PARALLEL_GAP 错开；L31：这一侧只有进或只有出时用整条边，放不下时等分压缩。
 */
function sidePorts(nodes: ReadonlyMap<string, Box>, ends: readonly SideEnd[], avoid: ReadonlyMap<string, readonly number[]> = new Map()): Map<string, number> {
  const out = new Map<string, number>()
  const groups = new Map<string, SideEnd[]>()
  for (const x of ends) {
    const k = `${x.node}\n${x.side}\n${x.end}`
    groups.set(k, [...(groups.get(k) ?? []), x])
  }
  for (const group of groups.values()) {
    const box = nodes.get(group[0].node)
    if (!box) continue
    const { node, side, end } = group[0]
    const sorted = [...group].sort((p, q) => p.otherX - q.otherX || (p.id < q.id ? -1 : p.id > q.id ? 1 : 0))
    const shared = groups.has(`${node}\n${side}\n${end === 'in' ? 'out' : 'in'}`)
    const len = shared ? box.w / 2 : box.w
    const center = !shared ? box.x + box.w / 2 : end === 'in' ? box.x + len / 2 : box.x + len + len / 2
    // G-02：进线一端画箭头，端口中心距 16（放不下时等分压缩）
    const step = Math.min(end === 'in' ? 16 : PARALLEL_GAP, (len - 16) / Math.max(1, sorted.length - 1))
    const n = sorted.length
    let xs = sorted.map((_, i) => center + (i - (n - 1) / 2) * step)
    // 审核（arrows）：同一侧已有带间聚合线落点（单成员带的中线）时，端口在格子里让开那一格，箭头不叠
    const near = (avoid.get(`${node}\n${side}`) ?? []).find(a => xs.some(x => Math.abs(x - a) < 12))
    if (near !== undefined) {
      const s2 = Math.min(step, (len - 16) / n)
      const grid = Array.from({ length: n + 1 }, (_, j) => center + (j - n / 2) * s2)
      const k = grid.reduce((best, x, j) => (Math.abs(x - near) < Math.abs(grid[best] - near) ? j : best), 0)
      xs = grid.filter((_, j) => j !== k)
    }
    sorted.forEach((x, i) => out.set(`${x.id}:${x.end}`, xs[i]))
  }
  return out
}

/** 带左边 / 右边上的一个端点：`lane` 为通道车道的 x（左侧参与者的边为 0） */
interface BandEnd {
  id: string
  band: string
  end: 'in' | 'out'
  other: Box | undefined
  lane: number
}

/**
 * O3a、O16：带一侧（右边的侧边通道、左边的参与者）的端口统一分配，键为 `<边 ID>:<in|out>`，值为端口的 y。上半进、下半出，各半内居中、
 * 按 PARALLEL_GAP 错开（放不下时收窄）；半内先排对端在上方的（车道由内到外自上而下）、再排对端在下方的（由外到内），横段不压过同侧别的竖段。
 */
function bandSidePorts(nodes: ReadonlyMap<string, Box>, ends: readonly BandEnd[]): Map<string, number> {
  const out = new Map<string, number>()
  const groups = new Map<string, BandEnd[]>()
  for (const x of ends) {
    const k = `${x.band}\n${x.end}`
    groups.set(k, [...(groups.get(k) ?? []), x])
  }
  for (const group of groups.values()) {
    const box = nodes.get(group[0].band)
    if (!box) continue
    const mid = box.y + box.h / 2
    const above = (x: BandEnd) => (x.other ? x.other.y + x.other.h / 2 < mid : true)
    const sorted = [...group].sort(
      (p, q) => Number(!above(p)) - Number(!above(q)) || (above(p) ? p.lane - q.lane : q.lane - p.lane) || (p.id < q.id ? -1 : p.id > q.id ? 1 : 0),
    )
    const half = box.h / 2
    const center = group[0].end === 'in' ? box.y + half / 2 : mid + half / 2
    const step = Math.min(PARALLEL_GAP, (half - 16) / Math.max(1, sorted.length - 1))
    sorted.forEach((x, i) => out.set(`${x.id}:${x.end}`, center + (i - (sorted.length - 1) / 2) * step))
  }
  return out
}

/**
 * 分层总览中框外元素的边：端口按方位（用户底边、外部系统右边、边界节点顶边）；带按对端方位取顶边 / 左边 / 底边；
 * 核心模块进边在顶边、出边在底边，短桩一直走到空隙里自己的轨道（O14）。
 */
function outsideRouter(
  view: LevelView,
  nodes: Map<string, Box>,
  bands: readonly { layerId: string; coreModuleIds: string[] }[],
  bandOf: ReadonlyMap<string, number>,
  bandIds: ReadonlySet<string>,
  trackY: (key: string) => number | undefined,
  title?: Box,
  leftmost: (band: string) => boolean = () => true,
) {
  const bandBoxes = bands.map(b => nodes.get(b.layerId)!)
  const byId = new Map(view.nodes.map(n => [n.id, n]))
  const obstacles = [
    ...bandBoxes,
    ...(title ? [title] : []),
    ...view.nodes.filter(n => compassOf(n) !== 'inner').flatMap(n => (nodes.get(n.id) ? [nodes.get(n.id)!] : [])),
  ]
  return (e: ViewEdge, group: readonly ViewEdge[], leftY: ReadonlyMap<string, number>, sideX?: ReadonlyMap<string, number>): EdgeRoute | undefined => {
    const port = (id: string, other: string, end: 'in' | 'out'): PortAt | undefined => {
      const box = nodes.get(id)
      const n = byId.get(id)
      if (!box) return undefined
      const slot = slotOf(group, id, e.id)
      const c = n ? compassOf(n) : 'inner'
      // L31：参与者、边界节点没有端口记号，用整条边；模块在前半（L11）
      if (c !== 'inner') return portFor(box, c, end, 'DOWN', slot, undefined, false)
      const i = bandOf.get(id)
      if (i === undefined) return portFor(box, 'inner', end, 'DOWN', slot, undefined, true)
      const isBand = bandIds.has(id)
      const oc = byId.get(other) ? compassOf(byId.get(other)!) : 'inner'
      // 带：朝向对端所在的方位，左边上半进、下半出（O16）；核心模块：上进下出
      if (isBand && oc === 'left' && leftmost(id)) {
        const p = portFor(box, 'inner', 'in', 'RIGHT', slot, undefined, true)
        return { ...p, y: leftY.get(`${e.id}:${end}`) ?? p.y }
      }
      const goesUp = isBand ? oc === 'top' || oc === 'left' : end === 'in'
      const p = portFor(box, 'inner', goesUp ? 'in' : 'out', 'DOWN', slot, undefined, true)
      const t = trackY(`${e.id}:${end}`)
      const edgeY = goesUp ? box.y : box.y + box.h
      // O3b：核心跨层边一组里，端口位置与核心模块之间的边一起分配；O14：短桩到自己的轨道
      return { ...p, x: sideX?.get(`${e.id}:${end}`) ?? p.x, ...(t !== undefined ? { stub: Math.abs(t - edgeY), lane: 0 } : {}) }
    }
    const from = port(e.from, e.to, 'out')
    const toPort = port(e.to, e.from, 'in')
    const to = toPort && (toPort.stub !== undefined && toPort.lane === 0 ? toPort : withSourceLane(toPort, slotOf(group, e.from, e.id)))
    return from && to ? { points: detour(from, to, obstacles) } : undefined
  }
}

/**
 * L65（ADR-0091）：分层总览的带按行分组——层序（Band.order，A 归一后的值）相同的带同一行，行内按声明次序，行自上而下按 order。
 * order 缺省（Infinity，未归层带等）的各自一行排在最后。
 */
export function bandLines(bands: readonly { layerId: string; order: number }[]): string[][] {
  const out: { order: number; ids: string[] }[] = []
  for (const b of bands) {
    const hit = Number.isFinite(b.order) ? out.find(l => l.order === b.order) : undefined
    if (hit) hit.ids.push(b.layerId)
    else out.push({ order: b.order, ids: [b.layerId] })
  }
  return out.sort((a, b) => (a.order === b.order ? 0 : a.order < b.order ? -1 : 1)).map(l => l.ids)
}
