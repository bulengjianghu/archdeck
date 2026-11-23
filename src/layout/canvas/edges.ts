/**
 * 画布场景的边（ADR-0013）：关系边（本层视图边与分层总览的核心跨层边）、回放叠加的临时线（P11、P15）与分支预览、
 * 代码事实叠加线（K9）、组装叠加线（O12）（时间耦合的波浪线第二十六轮撤到矩阵「共变」，ADR-0086）。显隐、变淡、回放态、选中突出的灰化，以及视觉通道（L10：箭头、线宽档；标签位按 L26 组装，labels.ts）都在这里定。
 * 线型不在这里定：实线 = 交互、虚线 = 依赖（L18，ADR-0035），由画布按临时线种类取（edgeStyle）。
 */
import {
  CARRIER_ROLE_TEXT,
  CARRIER_TEMPLATE_LABELS,
  CARRIER_VERDICT_LABELS,
  callbackPairs,
  callbackText,
  isCallbackVia,
  mechanismCounts,
  mechanismOf,
  moduleName,
  nodeOf as nodeOfModule,
  parseVia,
  relationMode,
  type Carrier,
  type EdgeFact,
  type ModelDiff,
  type ModelIndex,
  type ViewEdge,
} from '@/model'
import {
  edgeLabel,
  edgeRoute,
  edgeWeight,
  isBoundaryEdge,
  linkRoute,
  mechTags,
  composePill,
  hasWarnTag,
  isWarnTag,
  tagText,
  type TagPart,
  type EdgeRoute,
  contentBounds,
  labelWidth,
  type Box,
  type PositionedView,
  routeOverlay,
} from '../layout'
import { isTemp, landingId } from '../stage'
import { carriedOf, type SceneContext } from './context'
import { bundleHead, worstLook } from './bundles'
import { DEP_KIND_LABELS, DEP_TIER_LABELS, ELEMENT_KIND_LABELS, depViewEdge, depWeight, inImpact } from './structure'
import { depLabel } from './structure'
import { chipSegments, contrastSegments, depLineSegments, type ContrastDepLine, type ContrastSegment } from './contrast'
import type { CanvasEdge, EdgeArrow, FactState, RouteEdgeData } from './types'

/** K9：证实状态（只进数据与面板，不改线型——L10、ADR-0035） */
const factState = (fact: EdgeFact | undefined): FactState => (fact === 'unconfirmed' || fact === 'partial' ? 'unconfirmed' : 'confirmed')

/** K9、L26：边上未证实的关系——有逐条证实时按关系计条数，否则退回视图边的证实标记（部分证实时条数未知） */
function unconfirmedOf(ctx: SceneContext, e: ViewEdge): { ids: string[]; count?: number } | null {
  const facts = ctx.facts
  if (!facts) return null
  if (facts.unconfirmed) {
    const ids = e.relationIds.filter(id => facts.unconfirmed!.has(id))
    return ids.length ? { ids, count: ids.length } : null
  }
  const f = facts.edgeFacts.get(e.id)
  if (f === 'unconfirmed') return { ids: [...e.relationIds], count: e.relationIds.length }
  return f === 'partial' ? { ids: [] } : null
}

/** L26⑤：未证实的悬停——逐条列出，缺的依赖写在后面 */
function unconfirmedTitle(ctx: SceneContext, ids: readonly string[]): string | undefined {
  if (!ids.length) return undefined
  const line = (id: string) =>
    `${relationText(ctx.input.index, id)}——${ctx.facts?.unconfirmed?.get(id)?.isolated ? '两端之间没有任何代码依赖（K6）' : '代码里没有与它相符的依赖（K5）'}`
  return ['未证实（K9）：', ...ids.map(line)].join('\n')
}

/** L10：同步（含同步与异步混合）实心；异步空心（通知一律异步，relationMode） */
export const arrowOf = (e: ViewEdge): EdgeArrow => (e.mode === 'async' ? 'open' : 'closed')

/** L12：视图边（含聚合边、经由上层的临时线）里有任一条关系经端口（via: port:<P>，含迁移期的「端口未指明」）即画插座 */
export const viaPort = (idx: ModelIndex | null, e: ViewEdge): boolean =>
  !!idx && e.relationIds.some(id => parseVia(idx.relations.get(id)?.via)?.kind === 'port')

/** L24：视图边里经回调（via: channel:callback）的关系 */
export const callbackRelations = (idx: ModelIndex | null, e: ViewEdge): string[] =>
  idx ? e.relationIds.filter(id => isCallbackVia(idx.relations.get(id)?.via)) : []

/** L35：视图边（含散开段、临时线）上各机制的条数——按关系现算，散开段与经上层的临时线也对得上；结构视角不标 */
function mechPartsOf(ctx: SceneContext, e: ViewEdge, total: number): TagPart[] {
  const idx = ctx.input.index
  if (ctx.structure || !idx) return []
  return mechTags(mechanismCounts(e.relationIds.flatMap(id => (idx.relations.has(id) ? [idx.relations.get(id)!] : []))), total)
}

/** K22、L26（ADR-0041）：边上向上又不是控制反转的关系（交互朝上、又没有任何机制）；结构视角不标 */
const upwardOf = (ctx: SceneContext, e: ViewEdge): string[] => {
  const parts = ctx.bands?.merged.get(e.id) ?? [e.id]
  if (ctx.structure || !ctx.input.upward) return []
  const ids = parts.flatMap(p => ctx.input.upward?.get(p) ?? [])
  return e.relationIds.filter(id => ids.includes(id))
}

/** L26⑤：被「+k」收起的标签逐条列出——机制列带它的关系，其余写标签与条数 */
function hiddenTitle(ctx: SceneContext, e: ViewEdge, hidden: readonly TagPart[]): string {
  if (!hidden.length) return ''
  const idx = ctx.input.index
  const lines = hidden.flatMap(p => {
    const rels = isWarnTag(p.tag) ? [] : e.relationIds.filter(id => idx?.relations.has(id) && mechanismOf(idx.relations.get(id)!) === p.tag)
    return [`· ${tagText(p)}`, ...rels.map(id => `  ${relationText(idx, id)}`)]
  })
  return [`另 ${hidden.length} 个标签（L26②，「+${hidden.length}」）：`, ...lines].join('\n')
}

/** L24：边的悬停里经回调的说明；聚合边逐条列出 */
function callbackTitle(idx: ModelIndex | null, ids: readonly string[], aggregate: boolean): string | undefined {
  if (!idx || !ids.length) return undefined
  if (!aggregate) return callbackText(idx, ids[0])
  return ids.map(id => `${id}：${callbackText(idx, id)}`).join('\n')
}

/** 临时线用的视图边外形；经由上层关系时取该关系的类型与同步 / 异步（P15；通知一律异步） */
function tempEdge(idx: ModelIndex | null, id: string, from: string, to: string, relationId?: string): ViewEdge {
  const r = relationId ? idx?.relations.get(relationId) : undefined
  return { id, kind: 'direct', from, to, type: r?.type ?? 'calls', relationIds: relationId ? [relationId] : [], mode: r ? relationMode(r) : 'sync' }
}

/** 回放态：当前（带方向）、走过、预览、悬停 */
function playOf(ctx: SceneContext, id: string): Pick<RouteEdgeData, 'play' | 'flowReverse'> {
  const { st, hoverLanding: hov } = ctx
  if (!st) return {}
  const cur = st.current?.at
  if (cur && cur.kind !== 'internal' && landingId(cur) === id) return { play: 'current', flowReverse: cur.kind === 'edge' ? cur.reverse : false }
  if (hov && hov.kind !== 'internal' && landingId(hov) === id) return { play: 'hover' }
  if (st.previews.some(p => p.at?.kind === 'edge' && p.at.edgeId === id)) return { play: 'preview' }
  if (st.walked.has(id)) return { play: 'walked' }
  return {}
}

function edgeChange(marks: ModelDiff | null, e: ViewEdge): 'added' | 'changed' | undefined {
  if (!marks) return undefined
  const kinds = e.relationIds.map(id => marks.relation.get(id)?.kind)
  return kinds.includes('added') ? 'added' : kinds.includes('changed') ? 'changed' : undefined
}

/**
 * 边的层级：激活的边（与聚焦对象相邻、选中、回放当前或走过）浮在节点之上——高于 Vue Flow 选中节点的 1000，
 * 不被途经的节点盖住；其余边在模块节点之下、带之上。步骤徽标与分支预览（节点）再高一档（nodes.ts）。
 */
export const EDGE_Z = { idle: 1, active: 1001, current: 1002 } as const

/** L27：边的一端是聚焦对象（选中或悬停的节点） */
const touchesFocus = (ctx: SceneContext, e: { from: string; to: string }) => ctx.focusIds.some(f => e.from === f || e.to === f)
/** L27：边的一端是悬停的节点（悬停叠加在影响面查询、边聚焦之上） */
const touchesHover = (ctx: SceneContext, e: { from: string; to: string }) => !!ctx.hoverFocus && (e.from === ctx.hoverFocus || e.to === ctx.hoverFocus)

/** 回放：按舞台显示（V5、V8）；分层总览：层间边在聚焦核心模块时变淡；普通层次：与聚焦对象无关的边变淡 */
function edgeDim(ctx: SceneContext, e: ViewEdge, core: boolean, selected: boolean, played: boolean): boolean {
  if (ctx.st) return !played && !selected && (ctx.display?.edges.get(e.id) ?? 'show') === 'dim'
  // 27 U：主张、对照态查询影响面时，两端都在闭包里的线照常，其余变淡（同结构视角 K15b）
  if (ctx.lensImpact && ctx.near) return !selected && !(ctx.near.has(e.from) && ctx.near.has(e.to))
  if (ctx.layered) return !!ctx.near && !core && !selected
  return !!ctx.near && !touchesFocus(ctx, e) && !selected
}

/**
 * 走线的中点：曲线取两端点的中点，折线按长度取一半处。
 * elk 不一定给每个标签槽返回坐标；没有标签坐标而要画标签（×N、?）时落在这里，不能退到画布原点。
 */
export function routeMidpoint(route: EdgeRoute): { x: number; y: number } {
  const pts = route.points
  if (route.curve || pts.length < 2) {
    const a = pts[0] ?? { x: 0, y: 0 }
    const b = pts[pts.length - 1] ?? a
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
  }
  const lens = pts.slice(1).map((p, i) => Math.hypot(p.x - pts[i].x, p.y - pts[i].y))
  let rest = lens.reduce((n, l) => n + l, 0) / 2
  for (let i = 0; i < lens.length; i++) {
    if (rest <= lens[i] && lens[i] > 0) {
      const t = rest / lens[i]
      return { x: pts[i].x + (pts[i + 1].x - pts[i].x) * t, y: pts[i].y + (pts[i + 1].y - pts[i].y) * t }
    }
    rest -= lens[i]
  }
  return pts[pts.length - 1]
}

/** makeEdge 的附加数据：tags 为这条线自带的 L26 标签（缺段、经上层、未建模、叠加线的计数），与关系边的标签一起按词表次序合并 */
type EdgeExtra = Partial<RouteEdgeData> & { tags?: TagPart[]; head?: string }

/**
 * V21（ADR-0087）：对照态交互线的标签段与样子——差异（违规、向上、无承载、缺段、未解释、已登记的违规）在前，对得上的只写 ×N 与机制（安静）；
 * 弱承载细分按「显示」里的开关（Q5）。没有对照的线（临时线、回放）为 null
 */
function contrastOf(
  ctx: SceneContext,
  e: ViewEdge,
  head: string,
  up: readonly string[],
  mechs: readonly TagPart[],
): Pick<RouteEdgeData, 'lens' | 'tones'> | null {
  const c = ctx.contrast?.edges.get(e.id)
  if (!c) return null
  const tones: ContrastSegment[] = contrastSegments(c, head, ctx.input.contrast?.weak, mechs.map(tagText))
  if (up.length)
    tones.splice(tones.findIndex(t => t.tone !== 'violation') === -1 ? tones.length : tones.findIndex(t => t.tone !== 'violation'), 0, {
      text: up.length < e.relationIds.length ? `向上 ${up.length}` : '向上',
      tone: 'up',
    })
  const fresh = c.violations - c.knownViolations
  return {
    lens: {
      look: c.look,
      ...(fresh > 0 ? { violation: 'new' as const } : c.knownViolations > 0 ? { violation: 'known' as const } : {}),
      ...(c.place ? { place: c.place } : {}),
    },
    tones: tones.filter(t => t.text),
  }
}

function makeEdge(ctx: SceneContext, e: ViewEdge, route0: EdgeRoute | undefined, core: boolean, extra0: EdgeExtra = {}): CanvasEdge | null {
  if (!route0) return null
  const { tags, head: head0, ...extra } = extra0
  const selected = ctx.selectedEdgeIds.has(e.id)
  const play = playOf(ctx, e.id)
  const fact = ctx.facts?.edgeFacts.get(e.id)
  const state = factState(fact)
  // L26④：回放中走过的边由步骤序号标注，不标条数，标签照写；L23b：收起的交互束条数带把手数
  const quiet = !!ctx.st && !!play.play
  const head = quiet ? '' : (head0 ?? edgeLabel(e))
  const total = e.relationIds.length
  // L26②：标签位按词表次序合并、分两段——违规（K9）、向上（K22）、未证实（K9；③分层总览只写在聚合边上、总带条数）；机制（L35，含回调 L24）、混合（L23）
  const violated = !!ctx.facts?.violatedEdges.has(e.id)
  const unc = unconfirmedOf(ctx, e)
  const uncTag: TagPart | null = !unc
    ? null
    : ctx.layered
      ? total > 1
        ? { tag: '未证实', count: unc.count }
        : null
      : { tag: '未证实', count: unc.count, total }
  const callbacks = ctx.structure ? [] : callbackRelations(ctx.input.index, e)
  const up = upwardOf(ctx, e)
  const parts: (TagPart | null)[] = [
    violated && !extra.temp ? { tag: '违规' } : null,
    up.length ? { tag: '向上', count: up.length, total } : null,
    uncTag,
    ...mechPartsOf(ctx, e, total),
    extra.mixed ? { tag: '混合' } : null,
    ...(tags ?? []),
  ]
  const lensC = extra.temp ? null : contrastOf(ctx, e, head, up, mechPartsOf(ctx, e, total))
  const pill = extra.label === undefined && !lensC ? composePill(head, parts) : null
  const label = lensC ? (lensC.tones ?? []).map(t => t.text).join(' · ') : (extra.label ?? pill!.text)
  const route = label && !route0.label ? { ...route0, label: routeMidpoint(route0) } : route0
  // L24：悬停说明接在其余说明之后；配对的正向关系供悬停时一起高亮（L25）；L26⑤：未证实逐条列出
  const cbTitle = callbackTitle(ctx.input.index, callbacks, total > 1)
  const pairs = ctx.input.index ? [...new Set(callbacks.flatMap(id => callbackPairs(ctx.input.index!, id)))] : []
  const vioTitle = violated && !extra.temp ? '违规（K9）：这对节点之间有基线外的违规依赖（面板列出）' : ''
  const upTitle = up.length
    ? ['向上（K22）：发起方在被依赖的一侧、又不是控制反转——多半是没标的回调、通知或经通道：', ...up.map(id => relationText(ctx.input.index, id))].join('\n')
    : ''
  const title =
    [extra.title, vioTitle, upTitle, uncTag ? unconfirmedTitle(ctx, unc!.ids) : '', cbTitle, pill ? hiddenTitle(ctx, e, pill.hidden) : '']
      .filter(Boolean)
      .join('\n\n') || undefined
  return {
    id: core ? `core:${e.id}` : e.id,
    source: e.from,
    target: e.to,
    type: 'route',
    zIndex: play.play === 'current' ? EDGE_Z.current : selected || play.play || touchesFocus(ctx, e) ? EDGE_Z.active : EDGE_Z.idle,
    data: {
      route,
      edge: e,
      label,
      ...(pill && pill.segments.length > 1 ? { segments: pill.segments } : {}),
      ...(label ? { pill: true } : {}),
      ...(pill?.segments.some(x => x.warn) || lensC?.tones?.some(t => t.tone !== 'plain') ? { warn: true } : {}),
      ...(lensC ?? {}),
      ...(ctx.bands?.mixedKinds.has(e.id) || ctx.hopMixed.has(e.id) ? { mixedKinds: true as const } : {}),
      factState: state,
      arrow: arrowOf(e),
      weight: edgeWeight(e),
      ...(viaPort(ctx.input.index, e) ? { port: true } : {}),
      ...(fact ? { fact } : {}),
      ...(ctx.facts?.violatedEdges.has(e.id) ? { violated: true } : {}),
      selected,
      core,
      change: edgeChange(ctx.input.diff, e),
      dim: edgeDim(ctx, e, core, selected, !!play.play),
      // R15：选中步骤时，不属于选中 / 配对消息的走过的边淡为灰色
      muted: play.play === 'walked' && !!ctx.emphEdges && !ctx.emphEdges.has(e.id),
      ...(!play.play && futureOf(ctx).has(e.id)
        ? {
            future: futureOf(ctx)
              .get(e.id)!
              .map(s => s.n),
            dim: false,
          }
        : {}),
      ...play,
      ...extra,
      ...(callbacks.length ? { callback: true } : {}),
      ...(pairs.length ? { callbackPairs: pairs } : {}),
      ...(title ? { title } : {}),
    },
  }
}

/** 回放中舞台隐藏的边仍画出回放经过的、选中的与后续步（2-4） */
function stageShown(ctx: SceneContext, e: ViewEdge): boolean {
  if (!ctx.st || ctx.display?.edges.get(e.id) !== 'hide') return true
  return ctx.playEdges.has(e.id) || ctx.selectedEdgeIds.has(e.id) || !!playOf(ctx, e.id).play || futureOf(ctx).has(e.id)
}

/** 2-4（ADR-0087）：场景里还没走到的步骤——落在本层视图边上的可见消息（走过的与当前之外），边 ID → 步骤（序号与帧） */
const futureMemo = new WeakMap<SceneContext, Map<string, { n: number; frameId: string }[]>>()
export function futureOf(ctx: SceneContext): Map<string, { n: number; frameId: string }[]> {
  const hit = futureMemo.get(ctx)
  if (hit) return hit
  const out = new Map<string, { n: number; frameId: string }[]>()
  const { st, sv } = ctx
  if (st && sv) {
    const cur = st.current ? landingId(st.current.at) : null
    for (const m of sv.messages) {
      if (m.at.kind !== 'edge' || m.at.core) continue
      const id = m.at.edgeId
      if (st.walked.has(id) || id === cur) continue
      out.set(id, [...(out.get(id) ?? []), { n: m.index + 1, frameId: m.frameIds[0] }])
    }
  }
  futureMemo.set(ctx, out)
  return out
}

/** 2-4：后续步的空心步号（画在边层，单击指向那一步） */
export function futureMarks(ctx: SceneContext): CanvasEdge[] {
  const out: CanvasEdge[] = []
  for (const [id, steps] of futureOf(ctx)) {
    const e = ctx.pv.view.edges.find(x => x.id === id)
    const r = ctx.routes.get(id) ?? (e ? edgeRoute(ctx.pv, e) : undefined)
    if (!r || !e) continue
    out.push(markEdge(`future:${id}`, e.from, { kind: 'future', at: routeMidpoint(r), steps }))
  }
  return out
}

/** 边界边默认隐藏：只在聚焦（悬停 / 选中）其任一端、被选中或回放经过时出现，避免外部关系淹没内部结构 */
function boundaryShown(ctx: SceneContext, e: ViewEdge): boolean {
  if (!isBoundaryEdge(e)) return true
  const { st, input } = ctx
  const revealed = (id: string) => input.reveal.includes(id)
  return (
    ctx.selectedEdgeIds.has(e.id) ||
    ctx.hoverEdgeIds.has(e.id) ||
    ctx.playEdges.has(e.id) ||
    touchesFocus(ctx, e) ||
    (!!st && (input.mode === 'show' || revealed(e.from) || revealed(e.to))) ||
    !!ctx.facts?.violatedEdges.has(e.id) ||
    // V22：对照态里有新违规的框外线照画（已登记的不抢眼，聚合在芯片上）
    contrastFresh(ctx, e.id)
  )
}

const contrastFresh = (ctx: SceneContext, id: string): boolean => {
  const c = ctx.contrast?.edges.get(id)
  return !!c && c.violations > c.knownViolations
}

/** 本层画出来的视图边（舞台显示与边界边的显隐之后）；结构视角不画交互边 */
export const shownEdges = (ctx: SceneContext): ViewEdge[] => (ctx.structure ? [] : ctx.pv.view.edges.filter(e => stageShown(ctx, e) && boundaryShown(ctx, e)))

/** 交互边：本层视图边，分层总览另加显示的核心跨层边，另加显示的共用件的边（O10）；框外边取按可见集分配轨道后的走线（ctx.routes）。结构视角为空 */
export function interactionEdges(ctx: SceneContext): (CanvasEdge | null)[] {
  const { pv } = ctx
  if (ctx.structure) return []
  // 第二十六轮（ADR-0086）：把手角标「M 把手」与悬停分组、按接收方表面散开到元素撤掉，线上只留 ×N（裁决 8①、7）
  // 审核 S1（ADR-0091）：收束时聚焦节点所在带的带对带淡线不画（原型 6b 只剩收束的线；这几根与束同向，淡着也和束叠在一起）
  const focusBands = new Set(ctx.bundles ? [...ctx.bundles.of.values()].flatMap(b => pv.view.nodes.find(n => n.id === b.focus)?.layerId ?? []) : [])
  const bandEdge = (e: ViewEdge) => focusBands.has(e.from) || focusBands.has(e.to)
  const list: (CanvasEdge | null)[] = shownEdges(ctx)
    .filter(e => !(ctx.layered && focusBands.size && bandEdge(e)))
    .map(e => makeEdge(ctx, e, ctx.routes.get(e.id) ?? edgeRoute(pv, e), false, mixedOf(ctx, e)))
  // V21⑬：聚焦核心模块时的一跳——核心跨层边与到框外芯片的线走正交线（hopRoutes），走不出来的退回布局给的曲线
  if (ctx.layered) list.push(...ctx.visibleCoreEdges.map(e => makeEdge(ctx, e, ctx.hopRoutes.get(e.id) ?? pv.coreEdges.get(e.id), true, mixedOf(ctx, e))))
  list.push(
    ...ctx.hopEdges
      .map(e => makeEdge(ctx, e, ctx.hopRoutes.get(e.id), false, { ...mixedOf(ctx, e), dim: false }))
      .map(e => (e ? { ...e, zIndex: EDGE_Z.active } : e)),
  )
  // ADR-0091（L68–L71）：选中按层收束——到别的层一束「×N · k 个模块」，单根不写数，散开的逐条线不写数（第一根写「· 已散开」）
  if (ctx.bundles) list.push(...bundleEdges(ctx))
  // O10：共用件的边不参与布局，悬停 / 选中一端时画成曲线
  list.push(
    ...ctx.visibleShelfEdges.map(e =>
      makeEdge(ctx, e, linkRoute(pv.nodes.get(e.from), pv.nodes.get(e.to)), false, { shelf: true, dim: false, ...mixedOf(ctx, e) }),
    ),
  )
  return list
}

/** ADR-0091：收束的束与散开的逐条线 */
function bundleEdges(ctx: SceneContext): (CanvasEdge | null)[] {
  const b = ctx.bundles!
  const firstSpread = new Set<string>()
  for (const [id, parent] of b.spread) if (![...firstSpread].some(x => b.spread.get(x) === parent)) firstSpread.add(id)
  return b.edges.map(e => {
    const bundle = b.of.get(e.id)!
    const parent = b.spread.get(e.id)
    const head = parent ? (firstSpread.has(e.id) ? `${bundleHead(parent)} · 已散开` : '') : bundleHead(bundle)
    const look = bundle.worst ? worstLook(bundle.worst) : null
    const members = parent ? [bundle.peer] : bundle.collapsed ? bundle.members.map(m => m.node) : [bundle.peer]
    const mixed = mixedOf(ctx, e)
    const made = makeEdge(ctx, e, ctx.hopRoutes.get(e.id), false, {
      // 收束的线只写「×N · k 个模块」或机制，同步 / 异步混合写在悬停说明里（D6，高保真不写「混合」）
      ...(mixed.title ? { title: mixed.title } : {}),
      dim: false,
      head,
      bundleMembers: members,
      ...(bundle.collapsed ? { bundleCollapsed: true as const } : {}),
      ...(bundle.mixedKinds ? { mixedKinds: true as const } : {}),
      ...(look ? { lens: look, ...(look.violation ? { tags: [{ tag: '违规' as const }] } : {}) } : {}),
    })
    // 审核 S17：收成一束的线（标签可单击）放在别的激活线之上——别的线的点击区不盖住它的标签
    return made ? { ...made, zIndex: bundle.collapsed || head ? EDGE_Z.current : EDGE_Z.active } : made
  })
}

/** L23（ADR-0041 裁决 4）：束内同步与异步不一致——「混合」与悬停列出各条（回放不标）；via 不一致由机制标签表达（L35） */
function mixedOf(ctx: SceneContext, e: ViewEdge): Partial<RouteEdgeData> {
  if (ctx.st || ctx.structure || e.mode !== 'mixed') return {}
  return { mixed: true, title: ['束内同步 / 异步不一致（L23）：', ...e.relationIds.map(id => relationText(ctx.input.index, id))].join('\n') }
}

/** 回放叠加的边：P11、P15 本层没有视图边的消息画临时线，不参与布局——经由上层关系为关系类型色的实线、标「经上层」，未建模为红色实线、标「未建模」（L18、L26）；分支预览同样画临时线 */
export function replayEdges(ctx: SceneContext): (CanvasEdge | null)[] {
  const { st, emphEdges } = ctx
  if (!st) return []
  const idx = ctx.input.index
  const list = st.temps.map(u =>
    makeEdge(ctx, tempEdge(idx, u.edgeId, u.from, u.to, u.relationId), u.route, false, {
      temp: u.kind,
      tags: [{ tag: u.kind === 'upper' ? '经上层' : '未建模' }],
      muted: !!emphEdges && !emphEdges.has(u.edgeId),
    }),
  )
  for (const p of st.previews) {
    if (!isTemp(p.at) || !p.route) continue
    const id = landingId(p.at)
    const rel = p.at.kind === 'upper' ? p.at.relationId : undefined
    if (!st.walked.has(id))
      list.push(
        makeEdge(ctx, tempEdge(idx, id, p.at.from, p.at.to, rel), p.route, false, { temp: p.at.kind, play: 'preview', label: '', pill: false, warn: false }),
      )
  }
  return list
}

/**
 * L44（第十四轮 F12）：常显的线必须进布局、被 L30 测量，否则只能临时出现——代码依赖叠加线两端都在本层的常显，取并集布局里同一对节点的束的走线；
 * 一端是边界节点的同框外的交互边（L4）只在聚焦一端或选中它时画，与此刻画出来的框外边一起分轨（overlayViewEdges 交给 outsideRoutes），画布角计数。
 */
export function overlayShown(
  ctx: Pick<SceneContext, 'focusIds' | 'input'>,
  o: { id: string; from: string; to: string; fromModule: string; toModule: string },
): boolean {
  const outside = o.from.startsWith('boundary:') || o.to.startsWith('boundary:')
  if (!outside) return true
  const sel = ctx.input.selection
  return ctx.focusIds.some(f => f === o.from || f === o.to) || (sel?.kind === 'dep' && sel.id === `${o.fromModule}->${o.toModule}`)
}

/** L44：交给 outsideRoutes 一起分轨的叠加线（一端是边界节点、此刻画出来的） */
export function overlayViewEdges(ctx: Pick<SceneContext, 'facts' | 'focusIds' | 'input'>): ViewEdge[] {
  return (ctx.facts?.overlays ?? [])
    .filter(o => (o.from.startsWith('boundary:') || o.to.startsWith('boundary:')) && overlayShown(ctx, o))
    .map(o => ({ id: o.id, kind: 'direct', from: o.from, to: o.to, type: 'calls', relationIds: [], mode: 'sync' }))
}

/** L44：叠加线的标签文字（分轨时按实际尺寸避让） */
export const overlayTags = (o: { violations: number; undescribed: number }): TagPart[] => [
  ...(o.violations ? [{ tag: '违规' as const, count: o.violations }] : []),
  ...(o.undescribed ? [{ tag: '未解释' as const, count: o.undescribed }] : []),
]

/** 代码事实叠加（K9）：代码依赖叠加线（虚线，L18）；标「违规 N · 未解释 N」（L26）；走线进布局（L44） */
export function factEdges(ctx: SceneContext): (CanvasEdge | null)[] {
  return (ctx.facts?.overlays ?? [])
    .filter(o => overlayShown(ctx, o))
    .map(o => {
      const tags = overlayTags(o)
      const ve: ViewEdge = { id: o.id, kind: 'direct', from: o.from, to: o.to, type: 'calls', relationIds: [], mode: 'sync' }
      // L44：框外的与框外边一起分轨；两端都在本层的取同一对节点的束在并集布局里的走线；都没有时（分层总览）退回曲线
      const route = ctx.routes.get(o.id) ?? ctx.pv.edges.get(`bundle:${o.from}->${o.to}`) ?? linkRoute(ctx.pv.nodes.get(o.from), ctx.pv.nodes.get(o.to))
      return makeEdge(ctx, ve, route, false, {
        temp: 'code',
        tags,
        factState: 'undescribed',
        overlay: o,
        ...(o.violations ? { violated: true } : {}),
      })
    })
}

/** O12：组装叠加线——组装事实投影到本层的虚线（组装专用色，依赖方一端实心菱形，L18、L16），不参与布局；同一对节点合并标 ×N；单击落到这对节点的代码依赖（K10） */
export function assemblyEdges(ctx: SceneContext): (CanvasEdge | null)[] {
  if (ctx.st || ctx.structure) return []
  // L44：两端都在本层的取并集布局里同一对节点的束的走线；一端是边界节点的只在聚焦一端时画（同 L4）
  const outside = (o: { from: string; to: string }) => o.from.startsWith('boundary:') || o.to.startsWith('boundary:')
  return (ctx.input.assembly ?? [])
    .filter(o => !outside(o) || ctx.focusIds.some(f => f === o.from || f === o.to))
    .map(o => {
      const ve: ViewEdge = { id: o.id, kind: 'direct', from: o.from, to: o.to, type: 'calls', relationIds: [], mode: 'sync' }
      const route = ctx.pv.edges.get(`bundle:${o.from}->${o.to}`) ?? linkRoute(ctx.pv.nodes.get(o.from), ctx.pv.nodes.get(o.to))
      return makeEdge(ctx, ve, route, false, {
        temp: 'assembly',
        label: o.count > 1 ? `×${o.count}` : '',
        factState: 'confirmed',
        assembly: o,
        violated: false,
      })
    })
}

/**
 * L15、L16、L21、C6：结构视角的结构边——画出来的束、散开的元素级边与跨层依赖（structureScene 的显隐之后），编码数据交给 DepEdge（UML 类图惯例）。
 * 标签只有角标与异常标记（L26 标签位）：形态不止一种的束「×N 元素」（L21①）、违规（U15 基线外）、未解释（K17）、越过入口（C3）、逆稳定（U17，浅色）；
 * 变淡：影响面查询生效时两端不都在闭包里的边；选中束时不在聚焦里的（B3）；否则与选中、悬停的节点都无关的边（共享通道，L27）；与悬停节点相连的边总不变淡。
 */
export function depEdges(ctx: SceneContext): (CanvasEdge | null)[] {
  const sc = ctx.structure
  if (!sc) return []
  const nodeOf = (id: string) => ctx.pv.view.nodes.find(n => n.id === id) ?? { id }
  return sc.shown.map(e => {
    const route0 = sc.routes.get(e.id)
    if (!route0) return null
    const selected = sc.selected.has(e.id)
    const unfocused = !!sc.focus && !sc.focus.has(e.bundle ?? e.id) && !e.chip
    // L27：悬停的一跳叠加在影响面查询（K15b）与边聚焦（L21④）之上
    const dim =
      !selected &&
      !touchesHover(ctx, e) &&
      (sc.impact ? !(inImpact(sc, nodeOf(e.from)) && inImpact(sc, nodeOf(e.to))) : unfocused || (!!ctx.near && !touchesFocus(ctx, e)))
    const { label, tags } = depLabel(e.look)
    const route = label && !route0.label ? { ...route0, label: routeMidpoint(route0) } : route0
    return {
      id: e.id,
      source: e.from,
      target: e.to,
      type: 'dep' as const,
      // 同交互边（L11）：与聚焦对象相邻或选中的浮在节点之上，其余在节点之下；事实态收成一束的放在别的激活线之上（标签能点，审核 S17）
      zIndex: e.look.bundle ? EDGE_Z.current : selected || touchesFocus(ctx, e) ? EDGE_Z.active : EDGE_Z.idle,
      data: {
        route,
        edge: depViewEdge(e),
        label,
        ...(hasWarnTag(tags) || e.look.bypass ? { warn: true } : {}),
        factState: 'confirmed' as const,
        arrow: 'open' as const,
        weight: depWeight(e.look.deps),
        selected,
        dim,
        ...(e.chip ? { core: true } : {}),
        // ADR-0091 L70（审核 F3）：事实态的一束悬停只描黄成员，同主张态
        ...(e.look.bundle ? { bundleMembers: e.look.bundle.members, bundleCollapsed: true as const, dim: false } : {}),
        dep: e.look,
      },
    }
  })
}

/**
 * L22 反向：结构视角选中一条束时，它承载的交互（K17 覆盖明细）在同一画布上临时画出并高亮——取并集布局里这些交互边的走线
 * （两个视角共用一份布局，交互边本就有走线），不参与布局与跳线；单击选中那条交互。
 */
export function carriedEdges(ctx: SceneContext): (CanvasEdge | null)[] {
  const carried = ctx.structure ? ctx.structure.carried : ctx.contrast ? carriedOf(ctx.input) : []
  if (!carried.length) return []
  const { pv } = ctx
  const want = new Set(carried)
  const seen = new Set<string>()
  const out: (CanvasEdge | null)[] = []
  for (const e of [...pv.view.edges, ...(pv.view.coreEdges ?? [])]) {
    const rel = e.relationIds.filter(id => want.has(id))
    if (!rel.length || seen.has(e.id)) continue
    seen.add(e.id)
    const core = !!pv.view.coreEdges?.includes(e)
    const route = (core ? pv.coreEdges.get(e.id) : (pv.edges.get(e.id) ?? edgeRoute(pv, e))) ?? linkRoute(pv.nodes.get(e.from), pv.nodes.get(e.to))
    if (!route) continue
    const idx = ctx.input.index
    const ve: ViewEdge = { ...e, id: `carried:${e.id}`, kind: 'direct', relationIds: rel }
    out.push(
      makeEdge(ctx, ve, route, false, {
        temp: 'carried',
        factState: 'confirmed',
        selected: false,
        dim: false,
        title: ['这条依赖撑着的交互（承载链命中，K20；L22 修订）：', ...rel.map(id => relationText(idx, id))].join('\n'),
      }),
    )
  }
  return out.map(e => (e ? { ...e, zIndex: EDGE_Z.active } : e))
}

/** V23：承载链各段的短名（段的标签位，①②… 接在前面） */
const CHAIN_ROLE: Readonly<Record<Carrier['segments'][number]['role'], string>> = {
  call: '调用',
  'use-port': '用端口',
  implement: '实现',
  assemble: '组装',
  publish: '发布',
  subscribe: '订阅',
  register: '注册',
  'contract-from': '契约',
  'contract-to': '契约',
}
const CIRCLED = '①②③④⑤⑥⑦⑧⑨⑩'
export const chainNo = (i: number): string => CIRCLED[i] ?? `(${i + 1})`

/** V23：第三个节点（端口定义模块、总线、组装者）的临时框尺寸 */
export const THIRD_BOX = { w: 150, h: 36, gap: 14 } as const

/**
 * V23（ADR-0087，裁决 35）：承载链的第三个节点放哪——所在层次之外的（祖先，如总线、组装者）放在框外上方；层内没有节点代表的放在框边临时区（框内下沿）；
 * 其余框外的放框外右侧。逐个找不压已有节点、芯片与别的临时框的位置；不进布局、不占带、不动节点。
 */
export function thirdBoxes(pv: PositionedView, idx: ModelIndex, modules: readonly string[]): Map<string, Box> {
  const out = new Map<string, Box>()
  if (!modules.length) return out
  const frame = pv.frame ?? contentBounds(pv)
  if (!frame) return out
  const parent = pv.view.parentId
  const taken: Box[] = [...pv.nodes.values()].filter(
    b => !(b.x <= frame.x && b.y <= frame.y && b.x + b.w >= frame.x + frame.w && b.y + b.h >= frame.y + frame.h),
  )
  const free = (b: Box) => !taken.some(o => b.x < o.x + o.w + 6 && o.x < b.x + b.w + 6 && b.y < o.y + o.h + 6 && o.y < b.y + b.h + 6)
  const { w, h, gap } = THIRD_BOX
  for (const m of modules) {
    const ancestor = !!idx.pathOf.get(parent)?.includes(m) || m === idx.rootId
    const inside = !ancestor && !!idx.pathOf.get(m)?.includes(parent)
    let box: Box | null = null
    for (let k = 0; k < 40 && !box; k++) {
      const c: Box = ancestor
        ? { x: frame.x + frame.w - w - k * (w + gap), y: frame.y - h - 26 - Math.floor(k / 6) * (h + gap), w, h }
        : inside
          ? { x: frame.x + frame.w - w - 10 - k * (w + gap), y: frame.y + frame.h - h - 8, w, h }
          : { x: frame.x + frame.w + 28 + Math.floor(k / 8) * (w + gap), y: frame.y + 10 + (k % 8) * (h + gap), w, h }
      if (free(c)) box = c
    }
    box ??= { x: frame.x + frame.w + 28, y: frame.y - h - 26, w, h }
    taken.push(box)
    out.set(m, box)
  }
  return out
}

/**
 * V23（ADR-0087，裁决 35；L22、D4 画法修订）：选中一条交互（主张、对照态）或场景当前步（对照、事实态）时，承载链各段临时画在同一画布上——
 * 中性深灰的依赖虚线（不借用种类色），段的标签位写「① 角色 · 元素名 · 齐全 / 模块级」；缺段画成带文字「缺段」的断口（不画点线）。
 * 段的一端在本层没有节点代表时（端口定义模块、总线、组装者）画第三个节点的临时框（thirdBoxes）；两端投到本层同一节点的段不画（面板列出）。不参与布局与跳线。
 */
export function carrierEdges(ctx: SceneContext): (CanvasEdge | null)[] {
  const c = ctx.input.carrier
  const idx = ctx.input.index
  if (!c || !idx) return []
  const { pv } = ctx
  const ends = c.segments.map(seg => {
    const fm = seg.edge?.fromModule ?? seg.from
    const tm = seg.edge?.toModule ?? seg.to
    return { fm, tm, a: projectNode(ctx, fm), b: projectNode(ctx, tm) }
  })
  const thirds = thirdBoxes(pv, idx, [
    ...new Set(
      ends.flatMap(x => [!x.a && x.fm !== '*' ? x.fm : null, !x.b && x.tm !== '*' ? x.tm : null]).filter((m): m is string => !!m && idx.modules.has(m)),
    ),
  ])
  const boxOf = (node: string | null, m: string) => (node ? pv.nodes.get(node) : thirds.get(m))
  const out: (CanvasEdge | null)[] = []
  const anchor = pv.view.nodes[0]?.id ?? ''
  for (const [m, box] of thirds) {
    const role = c.segments.find(s => s.from === m || s.to === m || s.edge?.fromModule === m || s.edge?.toModule === m)?.role
    out.push(
      markEdge(`chain-third:${c.relation}:${m}`, anchor, { kind: 'third', box, name: moduleName(idx, m), role: role ? thirdRole(c.template, role) : '承载链' }),
    )
  }
  c.segments.forEach((seg, i) => {
    const { fm, tm, a, b } = ends[i]
    if (fm === '*' || tm === '*') return
    if (a && b && a === b) return
    const ba = boxOf(a, fm)
    const bb = boxOf(b, tm)
    if (!ba || !bb) return
    const id = `carrier:${c.relation}:${i}`
    const from = a ?? `third:${fm}`
    const to = b ?? `third:${tm}`
    const ve: ViewEdge = { id, kind: 'direct', from, to, type: 'calls', relationIds: [], mode: 'sync' }
    const role = CHAIN_ROLE[seg.role]
    // 1-8、A6：元素名取端口次序那一项的名字（与输入输出的端口行同源）
    const el = seg.port?.name ?? seg.edge?.element?.name ?? seg.element
    const state: 'complete' | 'module-level' | 'missing' = seg.missing || !seg.edge ? 'missing' : seg.moduleLevel ? 'module-level' : 'complete'
    const roleText = CARRIER_ROLE_TEXT[seg.role](moduleName(idx, seg.from === '*' ? seg.to : seg.from), moduleName(idx, seg.to))
    const head = [`${chainNo(i)} ${role}`, el ?? ''].filter(Boolean).join(' · ')
    const tones: ContrastSegment[] =
      state === 'missing' ? [{ text: `${head} · 缺段`, tone: 'gap' }] : [{ text: `${head} · ${state === 'complete' ? '齐全' : '模块级'}`, tone: 'chain' }]
    const e = seg.edge
    const title = [
      `承载链第 ${i + 1} 段（${CARRIER_TEMPLATE_LABELS[c.template]} · 整条${CARRIER_VERDICT_LABELS[c.verdict]}）：${roleText}`,
      state === 'missing'
        ? '缺段：代码里没有这一段依赖（K5d）'
        : `${DEP_KIND_LABELS[e!.form]}（${DEP_TIER_LABELS[e!.tier]}）：${moduleName(idx, e!.fromModule)} → ${moduleName(idx, e!.toModule)}${e!.element ? ` · ${e!.element.name}（${ELEMENT_KIND_LABELS[e!.element.kind]}）` : ''}`,
      ...(state === 'module-level' ? ['只在模块级成立（边接到模块本体或别的元素，K5 回退）'] : []),
      ...(e?.files.slice(0, 3).map(f => `${f.from}:${f.line}`) ?? []),
    ].join('\n')
    const route0 = linkRoute(ba, bb)
    if (!route0) return
    const label = tones.map(t => t.text).join(' · ')
    out.push({
      id,
      source: a ?? anchor,
      target: b ?? anchor,
      type: 'route',
      zIndex: EDGE_Z.current,
      data: {
        route: { ...route0, label: routeMidpoint(route0) },
        edge: ve,
        label,
        pill: true,
        tones,
        ...(state === 'missing' ? { warn: true } : {}),
        factState: state === 'missing' ? 'unconfirmed' : 'confirmed',
        arrow: 'open',
        weight: 1,
        selected: false,
        dim: false,
        temp: 'chain',
        chain: { no: i + 1, state },
        title,
      },
    })
  })
  return out
}

/** V23：第三个节点的身份（框里第二行）：总线、端口定义模块、组装者、契约模块 */
function thirdRole(template: Carrier['template'], role: Carrier['segments'][number]['role']): string {
  if (role === 'assemble') return '组装者 · 选中时临时出现'
  if (role === 'publish' || role === 'subscribe' || role === 'register') return '总线 · 选中时临时出现'
  if (role === 'use-port' || role === 'implement') return '端口定义 · 选中时临时出现'
  if (role === 'contract-from' || role === 'contract-to') return '契约 · 选中时临时出现'
  return `${CARRIER_TEMPLATE_LABELS[template]} · 选中时临时出现`
}

/** 画在边层的标记（不是线）：Vue Flow 的边要挂在节点上，挂在任一节点上、不参与悬停与跳线 */
export function markEdge(id: string, anchor: string, mark: NonNullable<RouteEdgeData['mark']>, extra: Partial<RouteEdgeData> = {}): CanvasEdge {
  const at = mark.kind === 'third' ? { x: mark.box.x, y: mark.box.y } : mark.at
  return {
    id,
    source: anchor,
    target: anchor,
    type: 'mark',
    zIndex: EDGE_Z.current,
    data: {
      route: { points: [at, at] },
      edge: { id, kind: 'direct', from: anchor, to: anchor, type: 'calls', relationIds: [], mode: 'sync' },
      label: '',
      factState: 'confirmed',
      arrow: 'open',
      weight: 1,
      selected: false,
      dim: false,
      mark,
      ...extra,
    },
  }
}

/** V22（ADR-0087）：对照态的依赖差异线——同方向没有交互线的未解释 / 违规依赖，依赖虚线（未解释加粗）；框外的只在聚焦一端、选中或有新违规时画 */
export function contrastDepShown(ctx: Pick<SceneContext, 'focusIds' | 'selectedEdgeIds'>, d: ContrastDepLine): boolean {
  const a = d.from.startsWith('boundary:')
  const b = d.to.startsWith('boundary:')
  if (!a && !b) return true
  // 两端都在框外的（B 议 10）：穿过本框、与本层结构无关，只在停在这一处（选中）时画
  if (a && b) return ctx.selectedEdgeIds.has(d.id)
  return ctx.selectedEdgeIds.has(d.id) || ctx.focusIds.some(f => f === d.from || f === d.to) || d.violations > d.knownViolations
}

export function contrastDepEdges(ctx: SceneContext): (CanvasEdge | null)[] {
  const cl = ctx.contrast
  if (!cl) return []
  return cl.deps
    .filter(d => contrastDepShown(ctx, d))
    .map(d => {
      const ve: ViewEdge = { id: d.id, kind: 'direct', from: d.from, to: d.to, type: 'calls', relationIds: [], mode: 'sync' }
      const route = ctx.routes.get(d.id) ?? linkRoute(ctx.pv.nodes.get(d.from), ctx.pv.nodes.get(d.to))
      const tones = depLineSegments(d)
      const idx = ctx.input.index
      const title = [
        `只有依赖（V22）：${d.deps.length} 对模块依赖，同方向没有交互`,
        ...(d.violations ? [`违规 ${d.violations} 条（已登记 ${d.knownViolations}）`] : []),
        ...(d.undescribed ? [`未解释 ${d.undescribed} 条：有调用而没有交互覆盖（按产品规则 report.undescribed）`] : []),
        ...d.deps.slice(0, 6).map(k => {
          const [f, t] = k.split('->')
          return `· ${idx ? moduleName(idx, f) : f} ┄▸ ${idx ? moduleName(idx, t) : t}`
        }),
      ].join('\n')
      return makeEdge(ctx, ve, route, false, {
        temp: 'code',
        label: tones.map(t => t.text).join(' · '),
        tones,
        warn: true,
        pill: true,
        factState: 'undescribed',
        contrastDep: { deps: d.deps, undescribed: d.undescribed, violations: d.violations, knownViolations: d.knownViolations, place: d.place },
        ...(d.violations > d.knownViolations
          ? { lens: { look: 'diff' as const, violation: 'new' as const, place: d.place } }
          : d.knownViolations
            ? { lens: { look: 'diff' as const, violation: 'known' as const, place: d.place } }
            : { lens: { look: 'diff' as const, place: d.place } }),
        title,
      })
    })
}

/** 原型 12 号⑤：框外芯片的差异聚合——标签贴在芯片朝框的一侧（上层芯片在下沿、下层在上沿、同层在左、参与者在右） */
/**
 * 审核 I4、原型 11 号⑦（04 的 11-⑦）：事实态里本层子模块指向上级（当前父模块本体及其祖先的本体）的依赖不在任何两个节点之间，
 * 画布不画线——在框的上沿给一个入口「到上级 · N 条」（虚线框 pill），悬停列出、单击选中第一条（面板写反查）。只在事实态
 */
export function upMarks(ctx: SceneContext): CanvasEdge[] {
  const s = ctx.input.structure
  const idx = ctx.input.index
  const frame = ctx.pv.parentFrame ?? ctx.pv.frame
  if (!ctx.structure || !s?.report || !idx || !frame || ctx.st) return []
  const parent = ctx.pv.view.parentId
  const ups = new Set((idx.pathOf.get(parent) ?? [parent]).filter(m => m !== idx.rootId || m === parent))
  const inside = (m: string) => m !== parent && !!idx.pathOf.get(m)?.includes(parent)
  // 祖先与后代之间的依赖不提升为模块依赖（K4），在报告的 nested 里只有键
  const deps = [...(s.report.nested ?? [])]
    .map(key => {
      const [from, to] = key.split('->')
      return { key, from, to }
    })
    .filter(d => inside(d.from) && ups.has(d.to))
    .sort((a, b) => (a.key < b.key ? -1 : 1))
  if (!deps.length) return []
  const name = moduleName(idx, parent)
  const text = `到上级 ${name} · ${deps.length} 条`
  const w = labelWidth(text)
  const at = { x: frame.x + frame.w - 24 - w / 2, y: frame.y }
  const sel = ctx.input.selection
  const selected = sel?.kind === 'dep' && deps.some(d => d.key === sel.id)
  return [
    markEdge(
      'up-deps',
      ctx.pv.view.nodes[0]?.id ?? '',
      { kind: 'up', at, deps: deps.map(d => d.key) },
      {
        label: text,
        selected,
        title: [
          `到上级的依赖 ${deps.length} 条（原型 11 号⑦）：本层子模块依赖上级模块本身的代码，不在本层任何两个节点之间，画布上不画线`,
          ...deps.slice(0, 8).map(d => `${moduleName(idx, d.from)} ┄▸ ${moduleName(idx, d.to)}`),
          ...(deps.length > 8 ? [`…另 ${deps.length - 8} 条`] : []),
          '单击选中第一条，面板写反查',
        ].join('\n'),
      },
    ),
  ]
}

export function chipMarks(ctx: SceneContext): CanvasEdge[] {
  const cl = ctx.contrast
  if (!cl) return []
  const out: CanvasEdge[] = []
  for (const c of cl.chips.values()) {
    const box = ctx.pv.nodes.get(c.node)
    if (!box) continue
    const tones = chipSegments(c)
    const w = tones.reduce((n, t) => n + labelWidth(t.text), 0) + 3 * Math.max(0, tones.length - 1)
    const side = ctx.pv.view.nodes.find(n => n.id === c.node)?.side
    const at =
      side === 'above'
        ? { x: box.x + box.w / 2, y: box.y + box.h + 14 }
        : side === 'same'
          ? { x: box.x - 10 - w / 2, y: box.y + box.h / 2 }
          : { x: box.x + box.w / 2, y: box.y - 14 }
    const idx = ctx.input.index
    const name = idx ? moduleName(idx, c.node.replace(/^boundary:/, '')) : c.node
    out.push(
      markEdge(
        `chip-diff:${c.node}`,
        c.node,
        { kind: 'chip', at, ...(c.places[0] ? { place: c.places[0] } : {}) },
        {
          label: tones.map(t => t.text).join(' · '),
          tones,
          pill: true,
          warn: true,
          dim: !!ctx.near && !ctx.near.has(c.node),
          title: [
            `框外差异（按芯片聚合，原型 12 号⑤）：本框与「${name}」之间`,
            `交互 ${c.total} 条：无承载 ${c.none} · 缺段 ${c.partial}`,
            `依赖：违规 ${c.violations} 条（已登记 ${c.knownViolations}）· 未解释 ${c.undescribed}`,
            '单击停在这一处；选中本框里的模块时按模块散开画线',
          ].join('\n'),
        },
      ),
    )
  }
  return out
}

/** 一条关系的一行说明：两端、类型、修饰与说明（悬停用） */
export function relationText(idx: ModelIndex | null, id: string): string {
  const r = idx?.relations.get(id)
  if (!r || !idx) return id
  const mods = [
    r.type,
    r.mode === 'async' ? '异步' : r.type === 'queries' || r.type === 'commands' ? '同步' : '',
    r.via ? `via ${r.via}` : '',
    r.interface ? `接口 ${r.interface}` : '',
  ]
  return `${moduleName(idx, r.from)} → ${moduleName(idx, r.to)}（${mods.filter(Boolean).join(' · ')}）${r.description ? `：${r.description}` : ''}`
}

/** 模块在本层的投影节点（自身、边界节点或所在的祖先节点）；不在本层为 null */
export function projectNode(ctx: SceneContext, module: string): string | null {
  const idx = ctx.input.index
  const v = ctx.pv.view
  if (!idx || module === '*') return null
  return nodeOfModule(idx, v, new Set(v.nodes.map(n => n.id)), module)
}

/** L22：承载叠加涉及的节点（变淡的例外）：交互两端与各段两端在本层的投影 */
export function carrierNodes(ctx: Pick<SceneContext, 'input' | 'pv'>): Set<string> | null {
  const c = ctx.input.carrier
  const idx = ctx.input.index
  if (!c || !idx) return null
  const v = ctx.pv.view
  const present = new Set(v.nodes.map(n => n.id))
  const out = new Set<string>()
  const r = idx.relations.get(c.relation)
  for (const m of [r?.from, r?.to, ...c.segments.flatMap(s => [s.edge?.fromModule ?? s.from, s.edge?.toModule ?? s.to])]) {
    if (!m || m === '*') continue
    const n = nodeOfModule(idx, v, present, m)
    if (n) out.add(n)
  }
  return out
}

/**
 * X59、Q9（线 H，ADR-0089）：草图里总是画出的被改动关系（view.editEdges：带内直连等）——不参与布局，在排好的节点上另行走线（C2 routeOverlay），
 * 画法同普通交互边（线色、线型不变；改动晕由编辑层记号给）。浏览时没有。
 */
export function editViewEdges(ctx: SceneContext): (CanvasEdge | null)[] {
  const list = ctx.pv.view.editEdges ?? []
  if (!list.length || ctx.structure || ctx.st) return []
  const routes = routeOverlay(
    ctx.pv,
    list.map(e => ({ id: e.id, from: e.from, to: e.to, label: { w: labelWidth(edgeLabel(e)), h: 16 } })),
  )
  return list.map(e => makeEdge(ctx, e, routes.get(e.id), false, mixedOf(ctx, e)))
}
