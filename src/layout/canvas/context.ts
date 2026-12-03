/** 画布场景各部分共用的派生（ADR-0013）：聚焦对象、选中的边、回放经过的边、舞台显示、选中突出与相邻节点 */
import {
  levelImpact,
  nodeOf,
  type LevelEvolution,
  type LevelFacts,
  type LevelImpactHit,
  type ScenarioLevelView,
  type ViewEdge,
  type VisibleLanding,
} from '@/model'
import type { EdgeRoute, PositionedView } from '../layout'
import { landingId, stageDisplay, type StageDisplay, type StageOverlay } from '../stage'
import { structureScene, type StructureScene } from './structure'
import { contrastDepId, contrastLines, type ContrastLines } from './contrast'
import { pairEdgeId, type BandMerge } from './bands'
import { coreChipHops } from './hops'
import { bundleFocusOfPair, bundleFocusable, bundleViewEdge, selectionBundles, type BundleScene, type SelectionBundle } from './bundles'
import type { CanvasInput } from './types'

/** 画布场景各部分（节点、关系边、回放叠加、代码事实叠加）共用的派生 */
export interface SceneContext {
  input: CanvasInput
  pv: PositionedView
  st: StageOverlay | null
  sv: ScenarioLevelView | null
  layered: boolean
  /** 结构视角下开启「代码事实」时的本层投影；回放为 null */
  facts: LevelFacts | null
  /** 结构视角下开启热度或时间耦合时的本层投影（J5）；回放为 null */
  evo: LevelEvolution | null
  /** 悬停时序图中的一条消息时，它在本层的落点（预览） */
  hoverLanding: VisibleLanding | null
  /**
   * L27（ADR-0037）：聚焦对象——选中的模块或参与者（选中的外部模块在本视图里以边界节点出现）给一跳底，悬停的节点在其上叠加一跳；
   * 两者都有时两个都在（去重），都没有时为空
   */
  focusIds: string[]
  /** L27：悬停的节点（时序图消息的悬停不算）；没有为 null */
  hoverFocus: string | null
  selectedEdgeIds: Set<string>
  /** 回放走过的、预览的、悬停预览的边（视图边 ID） */
  playEdges: Set<string>
  /** 舞台显示（V5、V8、V9、V10）：回放中每个节点与边显示、淡化还是隐藏；结构视角为 null */
  display: StageDisplay | null
  /** R15、R16：选中步骤的消息与配对消息，以及它们所在的边；选中的不是步骤时为 null（不变灰） */
  emphMessages: Set<number> | null
  emphEdges: Set<string> | null
  /** 分层总览中显示的核心跨层边：与聚焦对象相连的、被选中的，或回放落在其上的（P7） */
  visibleCoreEdges: ViewEdge[]
  /** O10：显示的共用件的边——与聚焦对象相连的、被选中的，或回放落在其上的 */
  visibleShelfEdges: ViewEdge[]
  /** 与聚焦对象相邻的节点 ID（选中的一跳 ∪ 悬停的一跳，L27）；无聚焦对象时为 null（不变淡） */
  near: Set<string> | null
  /** L11：当前画出来的框外边按可见集分配轨道后的走线（普通层次；canvasScene 在算节点与边之前填入） */
  routes: Map<string, EdgeRoute>
  /** ADR-0031：结构视角的派生（结构边、影响面、角标）；交互视角与回放为 null */
  structure: StructureScene | null
  /** V20–V22（ADR-0087）：对照态的线集合；主张、事实态与回放为 null */
  contrast: ContrastLines | null
  /** 带到带合成的束（bands.ts）；没有合束为 null */
  bands: BandMerge | null
  /** V21⑬（ADR-0087）：分层总览聚焦核心模块时它到框外芯片的一跳（hops.ts）与其中种类不止一种的；其余为空 */
  hopEdges: ViewEdge[]
  hopMixed: Set<string>
  /** 一跳的线（收束的束、核心跨层边与到芯片的线）另行走的正交线（canvasScene 填入）；没有的退回布局给的 */
  hopRoutes: Map<string, EdgeRoute>
  /**
   * ADR-0091（L68–L71）：分层总览选中（或悬停）带内模块时的收束——收束的束（bundles.ts）、画出来的视图边（散开的那一束换成逐条线）、
   * 画布边 ID → 它所属的束、散开的逐条线 → 散开前的那一束；回放、结构视角、没有可收束的聚焦时为 null
   */
  bundles: { scene: BundleScene; edges: ViewEdge[]; of: Map<string, SelectionBundle>; spread: Map<string, SelectionBundle> } | null
  /** V21⑱：二级图悬停落到的画布边 ID（视图边、合成的束 `pair:`、一跳）；加黄色悬停光晕 */
  hoverEdgeIds: Set<string>
  /** V21⑱：选中端口时保持选中样子与一跳的所属模块节点；其余为 null */
  linkFocus: string | null
  /** 27 U（ADR-0087）：主张、对照态的影响面投影到本层（节点 → 方向与距离）与它的中心节点；没有查询为 null */
  lensImpact: { hits: Map<string, LevelImpactHit>; self: string | null } | null
}

export function sceneContext(input: CanvasInput, pv: PositionedView, bands: BandMerge | null = null): SceneContext {
  const { stage: st, scenarioView: sv } = input
  const layered = pv.view.mode === 'layered'
  // 结构视角：交互图的叠加（代码事实 K9、组装 O12）不画；演化（J5）是共享通道照画
  // V21⑱：二级图的联动目标（回放不用）
  const link = st ? null : (input.link ?? null)
  const linkFocus = input.selection?.kind === 'port' ? (link?.select?.focus ?? null) : null
  const { focusIds, hoverFocus } = focusOf(input, pv, linkFocus)
  const structure = !st && input.structure ? structureScene(input, pv, focusIds, hoverFocus) : null
  const contrast =
    !st && !structure && input.lens === 'contrast' && input.contrast && input.index
      ? contrastLines(input.index, pv.view, input.contrast.result, input.contrast.report)
      : null
  // 对照态：旧的事实叠加（证实标记、违规描边、叠加线，K9）由对照的线集合取代（ADR-0087），只留本层的环（Y4）
  const facts0 = st || structure ? null : (input.facts ?? null)
  const facts1 = facts0 && contrast ? { ...facts0, edgeFacts: new Map(), unconfirmed: undefined, violatedEdges: new Set<string>(), overlays: [] } : facts0
  // W1 / F6（IA-70）：合成的一束里有一条含违规，这一束就含违规（框外芯片的线据此静息照画、红色描边）
  const mergedViolated = facts1 && bands ? [...bands.merged].filter(([, parts]) => parts.some(p => facts1.violatedEdges.has(p))).map(([id]) => id) : []
  const facts = facts1 && mergedViolated.length ? { ...facts1, violatedEdges: new Set([...facts1.violatedEdges, ...mergedViolated]) } : facts1
  const evo = st ? null : (input.evolution ?? null)
  const hoverLanding = hoverLandingOf(input.hover, sv)
  const selectedEdgeIds = selectedEdgesOf(input, pv, facts, evo, contrast)
  for (const id of linkEdgeIds(pv, link?.select?.pairs ?? [])) selectedEdgeIds.add(id)
  const hoverEdgeIds = linkEdgeIds(pv, link?.hover?.pairs ?? [])
  for (const id of [...hoverEdgeIds]) if (bands?.into.has(id)) hoverEdgeIds.add(bands.into.get(id)!)
  // 合进一束的视图边被选中（e:，如矩阵的格）时，画布上的那一束同样选中
  for (const id of [...selectedEdgeIds]) if (bands?.into.has(id)) selectedEdgeIds.add(bands.into.get(id)!)
  for (const id of structure?.selected ?? []) selectedEdgeIds.add(id)
  const playEdges = new Set<string>(st?.walked.keys() ?? [])
  for (const p of st?.previews ?? []) if (p.at?.kind === 'edge') playEdges.add(p.at.edgeId)
  if (hoverLanding?.kind === 'edge') playEdges.add(hoverLanding.edgeId)
  const em = input.emphasis
  const emphMessages = em?.selected == null ? null : new Set([em.selected, ...em.paired])
  const shown = (e: ViewEdge) => focusIds.some(f => e.from === f || e.to === f) || selectedEdgeIds.has(e.id) || hoverEdgeIds.has(e.id) || playEdges.has(e.id)
  // ADR-0091：分层总览聚焦带内模块（选中、悬停，或选中它的一束 b:）时按层收束，取代核心跨层边的逐条线与芯片一跳
  const bundles = !st && !structure && layered && input.index ? bundlesOf(input, pv, focusIds, contrast) : null
  const bundled = new Set(bundles ? [...bundles.of.values()].map(b => b.focus) : [])
  // V21⑱ × ADR-0091：二级图指到的模块对（选中节点 ↔ 收进一束的成员）落到那一束
  if (bundles)
    for (const [pairs, into] of [
      [link?.select?.pairs ?? [], selectedEdgeIds],
      [link?.hover?.pairs ?? [], hoverEdgeIds],
    ] as const)
      for (const p of pairs) {
        const [a, b] = p.split('=>')
        for (const x of bundles.of.values())
          if (x.from === a && x.to === b) into.add(x.id)
          else if ((x.focus === a && x.dir === 'out') || (x.focus === b && x.dir === 'in'))
            if (x.members.some(m => m.node === (x.dir === 'out' ? b : a))) into.add(x.id)
      }
  // 结构视角不画交互图的核心跨层边与共用件的边（换成结构边，O13）；收束的聚焦节点的核心跨层边由束代替（只留单独选中的）
  const visibleCoreEdges = structure
    ? []
    : (pv.view.coreEdges ?? []).filter(e =>
        bundled.has(e.from) || bundled.has(e.to)
          ? (input.selection?.kind === 'edge' || input.selection?.kind === 'relation') && selectedEdgeIds.has(e.id)
          : shown(e),
      )
  // 停在一跳的一束（b:<核心模块>=><芯片>）时这一跳仍画着（单击它不会让它消失）
  // ADR-0091：收束的聚焦节点到芯片的线已在束里（每个芯片每个方向一根），一跳只给没收束的
  const hopFocus = (input.selection?.kind === 'pair' ? [...focusIds, ...input.selection.id.split('=>')] : focusIds).filter(f => !bundled.has(f))
  const hops = !st && !structure && layered && input.index ? coreChipHops(input.index, pv.view, hopFocus) : { edges: [], mixedKinds: new Set<string>() }
  // V21⑱：二级图指到的核心模块 ↔ 框外芯片的束静息不画——悬停 / 选中时临时画出这一跳（只这一束）
  if (!st && !structure && layered && input.index)
    for (const p of [...(link?.select?.pairs ?? []), ...(link?.hover?.pairs ?? [])]) {
      if (hops.edges.some(e => e.id === pairEdgeId(...(p.split('=>') as [string, string])))) continue
      if (bundles?.of.has(pairEdgeId(...(p.split('=>') as [string, string])))) continue
      const core = p.split('=>').find(x => pv.view.nodes.some(n => n.id === x && (n.role === 'core' || n.role === 'shared')))
      if (!core) continue
      const extra = coreChipHops(input.index, pv.view, [core])
      const want = pairEdgeId(...(p.split('=>') as [string, string]))
      for (const e of extra.edges.filter(x => x.id === want)) {
        hops.edges.push(e)
        if (extra.mixedKinds.has(e.id)) hops.mixedKinds.add(e.id)
      }
    }
  if (input.selection?.kind === 'pair') selectedEdgeIds.add(`pair:${input.selection.id}`)
  const lensImpact = !st && !structure ? lensImpactOf(input, pv) : null
  // O10：回放不画共用件的临时线（P18）
  const visibleShelfEdges = st || structure ? [] : (pv.view.shelfEdges ?? []).filter(shown)
  return {
    input,
    pv,
    st,
    sv,
    layered,
    facts,
    evo,
    hoverLanding,
    focusIds,
    hoverFocus,
    selectedEdgeIds,
    playEdges,
    display: displayOf(input, pv, playEdges),
    emphMessages,
    emphEdges: emphEdgesOf(emphMessages, sv),
    visibleCoreEdges,
    visibleShelfEdges,
    // L22：交互视角选中交互、有承载叠加时，承载涉及的节点之外变淡（悬停照常优先）；对照态选中依赖时只留它撑着的交互与它两端（L22 修订）
    // 影响面查询生效时闭包代替选中的一跳（同结构视角，K15b），悬停照常叠加
    near: structure
      ? structure.near
      : lensImpact
        ? new Set([
            ...lensImpact.hits.keys(),
            ...(lensImpact.self ? [lensImpact.self] : []),
            ...(hoverFocus ? (nearOf(pv, layered, hoverFocus, []) ?? []) : []),
          ])
        : !st && !input.hover && input.carrier
          ? carrierNodes({ input, pv })
          : contrast && input.selection?.kind === 'dep'
            ? depNear(pv, contrast, input.selection.id, carriedOf(input))
            : union([
                ...focusIds.map(f => nearOf(pv, layered, f, [...visibleCoreEdges, ...visibleShelfEdges, ...hops.edges, ...(bundles?.edges ?? [])])),
                // ADR-0091：收束到带的一束，带里相关模块亮起（不变淡）
                ...(bundles ? [new Set([...bundles.of.values()].flatMap(b => [b.focus, b.peer, ...b.members.map(m => m.node)]))] : []),
              ]),
    routes: new Map(),
    structure,
    contrast,
    bands,
    hopEdges: hops.edges,
    hopMixed: hops.mixedKinds,
    hopRoutes: new Map(),
    bundles,
    lensImpact,
    hoverEdgeIds,
    linkFocus,
  }
}

/**
 * ADR-0091：聚焦对象的收束。可收束的聚焦：选中 / 悬停的带内模块与共用件；选中一束（b:）时取它的聚焦端（散开这一束）。
 * 同一个节点只算一次；画出来的边是全部束（散开的那一束换成它的逐条线）
 */
function bundlesOf(input: CanvasInput, pv: PositionedView, focusIds: readonly string[], contrast: ContrastLines | null): SceneContext['bundles'] {
  const view = pv.view
  const sel = input.selection
  const pair = sel?.kind === 'pair' ? sel.id : null
  const focus = [
    ...new Set(
      [...(pair ? [bundleFocusOfPair(view, pair, input.bundleFocus ?? null)] : []), ...focusIds].filter((f): f is string => !!f && bundleFocusable(view, f)),
    ),
  ]
  if (!focus.length || !input.index) return null
  const lens = input.lens ?? 'claim'
  const of = new Map<string, SelectionBundle>()
  const edges: ViewEdge[] = []
  let first: BundleScene | null = null
  const nodeCounts = new Map<string, number>()
  const spread = new Map<string, SelectionBundle>()
  for (const f of focus) {
    const scene = selectionBundles(input.index, pv, f, lens, { selected: pair, contrast })
    first ??= scene
    for (const [n, c] of scene.nodeCounts) if (f === focus[0]) nodeCounts.set(n, c)
    for (const b of scene.bundles) {
      if (of.has(b.id)) continue
      of.set(b.id, b)
      if (scene.expanded?.bundle === b.id)
        for (const e of scene.expanded.edges) {
          if (of.has(e.id)) continue
          const peer = e.from === f ? e.to : e.from
          of.set(e.id, {
            ...b,
            id: e.id,
            from: e.from,
            to: e.to,
            peer,
            peerKind: peer.startsWith('more:') ? 'more' : 'module',
            relationIds: e.relationIds,
            members: [{ node: peer, count: e.relationIds.length }],
            collapsed: false,
            count: e.relationIds.length,
            modules: 1,
            mixedKinds: new Set(e.relationIds.map(id => input.index!.relations.get(id)?.type)).size > 1,
          })
          edges.push(e)
          spread.set(e.id, b)
        }
      else edges.push(bundleViewEdge(input.index, b))
    }
  }
  if (!of.size) return null
  return { scene: { ...first!, nodeCounts }, edges, of, spread }
}

/** V21⑱：本层一对视图节点的束在画布上可能的边 ID——这一对之间的视图边（含核心跨层、共用件的边）与合成的一束 / 一跳 `pair:` */
function linkEdgeIds(pv: PositionedView, pairs: readonly string[]): Set<string> {
  const out = new Set<string>()
  if (!pairs.length) return out
  const all = [...pv.view.edges, ...(pv.view.coreEdges ?? []), ...(pv.view.shelfEdges ?? [])]
  for (const p of pairs) {
    const [a, b] = p.split('=>')
    out.add(pairEdgeId(a, b))
    for (const e of all) if (e.from === a && e.to === b) out.add(e.id)
  }
  return out
}

/** 27 U：主张、对照态的影响面投影（方向按查询裁掉一边，同 structureScene） */
function lensImpactOf(input: CanvasInput, pv: PositionedView): SceneContext['lensImpact'] {
  const lm = input.lensMarks
  const idx = input.index
  if (!lm?.impact || !idx) return null
  const imp = lm.impactMode === 'in' ? { ...lm.impact, outgoing: [] } : lm.impactMode === 'out' ? { ...lm.impact, incoming: [] } : lm.impact
  const m = lm.impact.module
  const self = pv.nodes.has(m) ? m : pv.nodes.has(`boundary:${m}`) ? `boundary:${m}` : nodeOf(idx, pv.view, new Set(pv.view.nodes.map(n => n.id)), m)
  return { hits: levelImpact(idx, pv.view, imp), self }
}

/** L22 修订（ADR-0087）：对照态选中一条依赖时，承载链命中它的交互（K20） */
export function carriedOf(input: Pick<CanvasInput, 'selection' | 'depCarries'>): readonly string[] {
  const sel = input.selection
  return sel?.kind === 'dep' ? (input.depCarries?.get(sel.id)?.carries ?? []) : []
}

/** 对照态选中依赖：这条依赖的两端与它撑着的交互所在边的两端照常，其余变淡（命中 0 条时只剩依赖两端） */
function depNear(pv: PositionedView, contrast: ContrastLines, depId: string, carried: readonly string[]): Set<string> {
  const out = new Set<string>()
  for (const d of contrast.deps) if (d.deps.includes(depId)) out.add(d.from).add(d.to)
  for (const e of pv.view.edges) if (contrast.edges.get(e.id)?.deps.includes(depId)) out.add(e.from).add(e.to)
  const want = new Set(carried)
  for (const e of [...pv.view.edges, ...(pv.view.coreEdges ?? [])]) if (e.relationIds.some(id => want.has(id))) out.add(e.from).add(e.to)
  return out
}

function hoverLandingOf(hover: string | null, sv: ScenarioLevelView | null): VisibleLanding | null {
  if (!hover?.startsWith('step:') || !sv) return null
  const m = sv.messageOf.get(hover.slice('step:'.length))
  return m === undefined ? null : sv.messages[m].at
}

/** L27：选中给底（模块、参与者；选中的外部模块以边界节点出现），悬停叠加（时序图消息的悬停不算） */
function focusOf({ hover, selection: sel }: CanvasInput, pv: PositionedView, linkFocus: string | null): { focusIds: string[]; hoverFocus: string | null } {
  const hoverFocus = hover && !hover.startsWith('step:') ? hover : null
  const picked =
    sel?.kind === 'actor'
      ? sel.id
      : sel?.kind === 'module'
        ? !pv.nodes.has(sel.id) && pv.nodes.has(`boundary:${sel.id}`)
          ? `boundary:${sel.id}`
          : sel.id
        : linkFocus
  return { focusIds: [...new Set([picked, hoverFocus].filter((x): x is string => !!x))], hoverFocus }
}

/** L27：几份一跳的并集；全为 null（没有聚焦或都不参与聚焦）时为 null */
function union(sets: readonly (Set<string> | null)[]): Set<string> | null {
  const hit = sets.filter((x): x is Set<string> => !!x)
  return hit.length ? new Set(hit.flatMap(x => [...x])) : null
}

function selectedEdgesOf(
  { selection: sel, stage: st, assembly }: CanvasInput,
  pv: PositionedView,
  facts: LevelFacts | null,
  evo: LevelEvolution | null,
  contrast: ContrastLines | null,
): Set<string> {
  if (sel?.kind === 'edge') return new Set([sel.id])
  // C3：一处（b:）= 这一对视图节点之间全部种类的线（交互的视图边、对照态的依赖差异线）
  if (sel?.kind === 'pair') {
    const [from, to] = sel.id.split('=>')
    const ids = [...pv.view.edges, ...(pv.view.coreEdges ?? []), ...(pv.view.shelfEdges ?? [])].filter(e => e.from === from && e.to === to).map(e => e.id)
    return new Set([...ids, ...(contrast ? [contrastDepId(sel.id)] : [])])
  }
  if (sel?.kind === 'dep')
    return new Set([
      ...[...(facts?.overlays ?? []), ...(st ? [] : (assembly ?? []))].filter(o => `${o.fromModule}->${o.toModule}` === sel.id).map(o => o.id),
      ...(contrast?.deps ?? []).filter(d => d.deps.includes(sel.id)).map(d => d.id),
      // 挂在同方向交互线上的差异依赖：那条交互线
      ...[...(contrast?.edges ?? [])].filter(([, c]) => c.deps.includes(sel.id)).map(([id]) => id),
    ])
  // J7：选中的耦合对所在的耦合线
  if (sel?.kind === 'couple') return new Set((evo?.couplings ?? []).filter(l => l.pairs.includes(sel.id)).map(l => l.id))
  if (sel?.kind === 'relation') {
    const ids = [...pv.view.edges, ...(pv.view.coreEdges ?? []), ...(pv.view.shelfEdges ?? [])].filter(e => e.relationIds.includes(sel.id)).map(e => e.id)
    // P15：经由上层关系的临时线同样随关系选中
    return new Set([...ids, ...(st?.temps ?? []).filter(t => t.relationId === sel.id).map(t => t.edgeId)])
  }
  return new Set<string>()
}

function displayOf(input: CanvasInput, pv: PositionedView, playEdges: ReadonlySet<string>): StageDisplay | null {
  const { stage: st, hover } = input
  if (!st) return null
  const play = new Set(playEdges)
  const cur = st.current?.at
  if (cur?.kind === 'edge') play.add(cur.edgeId)
  // V10：悬停的节点（时序图消息的悬停不算）
  const h = hover && !hover.startsWith('step:') ? hover : null
  return stageDisplay({ view: pv.view, participants: input.participants, playEdges: play, mode: input.mode, reveal: new Set(input.reveal), hover: h })
}

function emphEdgesOf(emphMessages: ReadonlySet<number> | null, sv: ScenarioLevelView | null): Set<string> | null {
  if (!emphMessages || !sv) return null
  const ids = new Set<string>()
  for (const i of emphMessages) {
    const at = sv.messages[i]?.at
    if (at) ids.add(landingId(at))
  }
  return ids
}

function nearOf(pv: PositionedView, layered: boolean, f: string | null, extra: readonly ViewEdge[]): Set<string> | null {
  if (!f || !pv.nodes.has(f)) return null
  // 分层总览中只有核心模块、共用件与参与者参与聚焦，选中层（带）不让其他内容变淡
  if (layered && !pv.view.nodes.some(n => n.id === f && (n.role === 'core' || n.role === 'shared' || n.role === 'actor'))) return null
  const set = new Set([f])
  for (const e of layered ? extra : [...pv.view.edges, ...extra]) {
    if (e.from === f) set.add(e.to)
    if (e.to === f) set.add(e.from)
  }
  return set
}

/** V5：回放隐藏了静态内容时只按可见节点适应画布 */
export function visibleIdsOf(display: StageDisplay | null): Set<string> | null {
  if (!display || ![...display.nodes.values()].includes('hide')) return null
  return new Set([...display.nodes].filter(([, v]) => v !== 'hide').map(([id]) => id))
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
    const n = nodeOf(idx, v, present, m)
    if (n) out.add(n)
  }
  return out
}
