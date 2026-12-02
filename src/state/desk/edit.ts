/**
 * DeskState 的编辑分组（desk.edit，X7、X20，ADR-0024、ADR-0025）：按设计的编辑会话（一个值）、派生、操作与草图写回同步。
 * 只在草图版本（设计的草图、持久草图）上有会话：打开草图即进入草图画布；此时 DeskState 的 index 为设计的索引（各张草图连同 system.yaml 与持久草图）。
 */
import { computed, shallowRef, type ShallowRef } from 'vue'
import {
  checksUnrooted,
  uncoveredChanges,
  baselineDrift,
  editLock,
  keptIds,
  recordMismatches,
  deletionRecord,
  isRootLayer,
  isIntentVersion,
  isSketchRevision,
  isSketchVersion,
  kebab,
  locate,
  locateAll,
  referenceNodes,
  referenceRelations,
  ROOT_MOUNT,
  sketchLifetime,
  strataIn,
  strataKey,
  stratumOfMember,
  type ChangeKind,
  type CompareMode,
  type DesignInfo,
  type LandingFacts,
  type TaskBrief,
  type DesignNotes,
  type ModelIndex,
  type RawFile,
  type SketchTarget,
  type VersionRef,
} from '@/model'
import type { Selection, ViewAction } from '../transition'
import type { ModelWriter } from './ports'
import { createDerive } from './edit/derive'
import { createSaveSync } from './edit/save'
import { AI_BUSY, createCommands, holdSession, type PayloadSketch } from './edit/commands/commands'
import { createApproval } from './edit/commands/approval'
import { createEarly } from './edit/commands/early'
import { createChanges } from './edit/commands/changes'
import { acceptGate, checklist, structureLeaks, unassignedOf, type CheckItem, type Checklist, type HandoffEntry } from './edit/checklist'

export type { EditSession } from '../transition'
export type { SaveOutcome } from './edit/save'
export type { EditOutcome } from './edit/commands/commands'

export interface EditInputs {
  version?: VersionRef
  loaded: ShallowRef<ModelIndex | null>
  files: ShallowRef<RawFile[]>
  /** 载荷里的主草图（持久草图版本为它自己） */
  sketch: ShallowRef<PayloadSketch | undefined>
  /** 载荷里设计的全部草图 */
  sketchFiles: ShallowRef<PayloadSketch[] | undefined>
  current: () => ModelIndex | null
  /** 持久草图「交给 AI 时的改动摘要」的对象：去掉这张草图贡献后的当前版本（同服务端 intentChanges）；缺省为 current。偏差一律相对 current */
  handoffCurrent?: () => ModelIndex | null
  /** 设计的基线（载荷没有给出时为当前版本） */
  baseline: () => ModelIndex | null
  /** DL-85：当前版本的关系证实状态（任务单 code 组的代码证据，与命令行同口径）；代码事实不可得时为 null */
  codeFacts?: () => LandingFacts | null
  /** DL-89：任务单实施约定的素材（设计记录与设计里的图解目标） */
  brief?: () => TaskBrief | undefined
  /** R-09：最近一次认可标的待定改动项键 */
  taskPending?: () => readonly string[]
  /** 05 裁决 3：载荷给出了基线（base.commit 那一版）；没有时相对基线退化为相对当前版本 */
  hasBase?: () => boolean
  prompt: () => string
  selection: () => Selection | null
  showDiff: () => boolean
  levelPath: () => readonly string[]
  dispatch: (action: ViewAction) => boolean
  show: (index: ModelIndex | null) => void
  reload: () => Promise<void>
  writer: ModelWriter
  /** DL-3：载荷里的编号表（designs/<设计>/changes.json 原文） */
  changesFile?: () => unknown
  /** DA-6：AI 回合中画布只读 */
  aiBusy?: () => boolean
  /** DL-34、DL-33：设计的元信息（状态、认可记录、认可的偏差）；持久草图没有 */
  designInfo?: () => DesignInfo | undefined
  /** LY-18：对话里「需要你做的事」的全部条目（认可前检查单用） */
  handoffs?: () => readonly HandoffEntry[]
  /** LY-18（03 §2.3）：有图解的模块 ID——由图解一线（B）提供；缺省为空集 */
  explained?: () => ReadonlySet<string>
  /** DL-90–DL-93：设计记录（交接结项、保留草图写法、记录与草图一致）；缺省为空 */
  notes?: () => DesignNotes | null
  /** DL-93（O5，第二十八轮 1a）：对话里 AI 做过的改动块操作（原样）——设计删除记录的一个来源；缺省为空 */
  designOps?: () => readonly unknown[]
}

/** R3（SK-25）：空推出张——会话里推出（没有文件）、未改动、一个模块都没有的非根草图 */
export const blankSheet = (x: { mount: string; file: boolean; dirty: boolean; modules: number }): boolean =>
  x.mount !== ROOT_MOUNT && !x.file && !x.dirty && x.modules === 0

const EMPTY_NOTES: DesignNotes = { decisions: [], lineage: [], open: [], handoffs: [], seq: { d: 1, l: 1, q: 1, h: 1 } }

export function createEdit(i: EditInputs) {
  const editable = isSketchVersion(i.version)
  const target: SketchTarget | undefined = isSketchRevision(i.version)
    ? { kind: 'design', design: i.version.design }
    : isIntentVersion(i.version)
      ? { kind: 'persistent', id: i.version.intent }
      : undefined
  /** X45：编辑会话由编辑操作持有并唯一赋值；这里与派生、认可、呈现层只拿只读的 view */
  const held = holdSession()
  const session = held.view
  /** 面板内的一条提示（如「加到设计」后没能切到那张草图），草图面板顶部显示，可关闭 */
  const notice = shallowRef('')
  /** 画布上的多选（框选 / ⇧ 点选）：合并的输入；单选仍是视图状态的 selection */
  const picked = shallowRef<string[]>([])
  /** 持久草图只有「相对当前版本」一个对比（偏差，同 sketchCheck）：它没有基线（不属于设计）；交给 AI 的改动摘要另算（handoff） */
  const twoBases = target?.kind !== 'persistent'
  /** 对比口径（对比弹层设定，设计的草图缺省相对基线，持久草图固定相对当前版本） */
  const compareMode = shallowRef<CompareMode>(twoBases ? 'baseline' : 'current')
  const derive = createDerive({
    session,
    loaded: i.loaded,
    files: i.files,
    current: i.current,
    handoffCurrent: i.handoffCurrent ?? i.current,
    baseline: i.baseline,
    twoBases,
    compareMode: () => compareMode.value,
    showDiff: i.showDiff,
    selection: i.selection,
  })
  /** DL-3：保存时一并写编号表（下面 createChanges 之后接上） */
  let tableForSave: () => unknown = () => null
  /** DL-34：编辑锁的原因——设计状态锁先于 AI 回合只读（DL-28） */
  const statusLock = computed(() => (target?.kind === 'design' ? editLock(i.designInfo?.()?.status) : null))
  const lockReason = (): string | null => statusLock.value ?? (i.aiBusy?.() ? AI_BUSY : null)
  const sync = createSaveSync(i.writer, i.baseline, () => tableForSave())
  const sketchFiles = () => (target?.kind === 'design' ? (i.sketchFiles.value ?? []) : i.sketch.value ? [i.sketch.value] : [])
  const commands = createCommands({
    held,
    picked,
    loaded: i.loaded,
    files: i.files,
    sketchFiles,
    target,
    baseline: i.baseline,
    current: i.current,
    levelPath: i.levelPath,
    dispatch: i.dispatch,
    show: i.show,
    reload: i.reload,
    prompt: i.prompt,
    sync,
    derive,
    locked: lockReason,
  })
  const changes = createChanges({
    session,
    derive,
    baseline: i.baseline,
    current: i.current,
    design: target?.kind === 'design' ? target.design : null,
    table: () => i.changesFile?.(),
    commit: commands.commit,
    locked: lockReason,
  })
  tableForSave = changes.tableForSave
  /** DL-94：认可只看检查单（检查单在下面算，这里求值时读） */
  let checksRef: () => Checklist | null = () => null
  const approval = createApproval({
    gate: () => acceptGate(checksRef()),
    session,
    derive,
    changes,
    design: target?.kind === 'design' ? target.design : null,
    status: () => i.designInfo?.()?.status,
    approval: () => i.designInfo?.()?.approval,
    accepted: () => i.designInfo?.()?.accepted ?? [],
    estimate: () => i.designInfo?.()?.estimate,
    sketchHashes: () => i.designInfo?.()?.sketches,
    name: () => i.designInfo?.()?.name,
    baseline: i.baseline,
    current: i.current,
    sketchFiles,
    writer: i.writer,
    reload: i.reload,
    codeFacts: () => i.codeFacts?.() ?? null,
    brief: () => i.brief?.(),
    taskPending: () => i.taskPending?.() ?? [],
    aiBusy: () => !!i.aiBusy?.(),
    notes: () => i.notes?.() ?? null,
  })
  /** X50：提前生效（任务单「人来做」一组的动作，人点了才写） */
  const early = createEarly({ design: target?.kind === 'design' ? target.design : null, writer: i.writer, reload: i.reload })
  /** 当前张里的条目（面板显示草图写了的字段；不在本张里的为 undefined——引用节点或属于别的草图） */
  const lookup = {
    module: (id: string) => (derive.sketch.value ? locate(derive.sketch.value, id)?.node : undefined),
    relation: (id: string) => derive.sketch.value?.relations?.find(r => r.id === id),
    /** X19、05 裁决 4：折叠进一个引用节点的精确关系 */
    referenceRelations: (id: string) => (derive.sketch.value ? referenceRelations(derive.sketch.value, id) : []),
    /** 本张里某模块提供的对外接口（X10） */
    interfaces: (owner: string) => (derive.sketch.value?.interfaces ?? []).filter(x => x.owner === owner),
    /** X23：连线「经端口」可选的端口——本张写的接口与当前版本的接口（ID、名称、定义模块） */
    ports: computed(() => {
      const out = new Map<string, { id: string; name: string; owner?: string }>()
      for (const x of i.current()?.interfaces.values() ?? []) out.set(x.id, { id: x.id, name: x.name, ...(x.owner ? { owner: x.owner } : {}) })
      for (const x of derive.sketch.value?.interfaces ?? []) out.set(x.id, { id: x.id, name: x.name, ...(x.owner ? { owner: x.owner } : {}) })
      return [...out.values()]
    }),
    /** X23：连线「经总线」可选的总线——本张与当前版本里 role: bus 的模块 */
    buses: computed(() => {
      const ids = new Set([...(i.current()?.modules.values() ?? [])].filter(m => m.role === 'bus').map(m => m.id))
      if (derive.sketch.value) for (const m of locateAll(derive.sketch.value)) if (m.node.role === 'bus') ids.add(m.id)
      return [...ids]
    }),
    /** 读到的描述里的持久草图（版本切换列出，可编辑） */
    intentIds: computed(() =>
      (i.loaded.value?.model.sketches ?? []).filter(s => s.file.startsWith('intent/') && sketchLifetime(s) === 'persistent').map(s => s.def.id),
    ),
  }
  /** X7c：名称能转写为 kebab-case（只含 ASCII）时给出 ID 短名建议；中文名为空串（必须手填，不用拼音） */
  const suggestShort = (name: string): string => (/^[\x20-\x7e]*$/.test(name) ? kebab(name) : '')
  /** F-28：「引用外部模块」的候选——当前版本里不在本张、不是挂载点、不是层的模块 */
  const referenceCandidates = computed(() => {
    const def = derive.sketch.value
    const cur = i.current()
    if (!def || !cur) return []
    const here = new Set([...locateAll(def).map(m => m.id), ...referenceNodes(def), def.mount])
    return [...cur.modules.values()]
      .filter(m => m.parentId !== cur.rootId && !here.has(m.id))
      .map(m => ({ id: m.id, name: m.name, path: (cur.pathOf.get(m.id) ?? []).slice(1, -1).map(x => cur.modules.get(x)?.name ?? x) }))
  })
  /**
   * F-40、#3：父模块（挂载点）对外的一面——名称与职责属上一层：取上一层草图（会话里的）；那里职责为空时取当前版本的文字并标出；
   * 现有原则（「带入现有原则」）取当前版本挂载点模块的 abstraction。根草图没有父模块。
   */
  const parent = computed(() => {
    const s = session.value
    const m = s?.mount
    if (!s || !m || m === ROOT_MOUNT) return null
    const dot = m.lastIndexOf('.')
    const up = dot > 0 && m.slice(0, dot).includes('.') ? m.slice(0, dot) : ROOT_MOUNT
    const upper = s.doc.sketches[up] ? locate(s.doc.sketches[up], m)?.node : undefined
    const cur = i.current()?.modules.get(m)
    const resp = upper?.responsibility?.trim()
    return {
      id: m,
      name: upper?.name ?? cur?.name ?? derive.nameOf(m) ?? m,
      responsibility: resp || cur?.responsibility || '',
      fromCurrent: !resp && !!cur?.responsibility,
      upper: up,
      currentAbstraction: cur?.abstraction ?? '',
    }
  })
  /** T1 裁决 10：非层模块的 abstraction（对内的原则）属挂在它身上的草图——会话里有那张时取它，否则取当前版本 */
  function principleOf(id: string): { text: string; from: 'sketch' | 'current' } | null {
    const own = session.value?.doc.sketches[id]?.abstraction?.trim()
    if (own) return { text: own, from: 'sketch' }
    const cur = i.current()?.modules.get(id)?.abstraction?.trim()
    return cur ? { text: cur, from: 'current' } : null
  }
  /** DL-44：当前张上一个框可选的层——父模块在本张声明了分层、且不是根草图的顶层时给出层与它现在所在的层；否则 null */
  function layersOf(id: string): { parent: string; layers: { id: string; name: string }[]; current: string | null } | null {
    const s = session.value
    const def = s?.doc.sketches[s.mount]
    const hit = def ? locateAll(def).find(m => m.id === id) : undefined
    if (!def || !hit || isRootLayer(def, id)) return null
    const key = strataKey(def, hit.parentId)
    const list = strataIn(def, key)
    if (!list.length) return null
    return { parent: key, layers: list.map(x => ({ id: x.id, name: x.name || x.id })), current: stratumOfMember(def, key, id, hit.node)?.id ?? null }
  }
  /** F-41：模块的血缘读法（相对基线的本张变更）：合并 / 拆分 / 改 ID / 移动；没有血缘为 null */
  function lineageOf(id: string): ChangeKind | null {
    for (const c of derive.vsBaseline.value?.sheet?.changes ?? []) {
      if (c.entity !== 'module') continue
      if (c.kind === 'split' && c.to?.includes(id)) return 'split'
      if (c.id === id && (c.kind === 'merged' || c.kind === 'renamed' || c.kind === 'moved')) return c.kind
    }
    return null
  }
  /** F-43：模块在当前版本里的位置（祖先名称链） */
  function placeOf(id: string): string[] {
    const cur = i.current()
    return (cur?.pathOf.get(id) ?? []).slice(1, -1).map(x => cur?.modules.get(x)?.name ?? x)
  }
  /** F-2、F-10：设计的各张草图（挂载点、模块数、脏、名称），根草图在前 */
  const sheets = computed(() => {
    const s = session.value
    if (!s) return []
    const dirty = new Set(derive.dirtySketches.value)
    return (
      Object.entries(s.doc.sketches)
        .map(([mount, def]) => ({
          mount,
          name: mount === ROOT_MOUNT ? '根（层与第二级）' : (derive.nameOf(mount) ?? mount),
          modules: mount === ROOT_MOUNT ? locateAll(def).filter(m => m.parentId !== undefined).length : (def.modules ?? []).length,
          dirty: dirty.has(mount),
          current: mount === s.mount,
          // 有文件（读自文件的，含级联改名后的）；没有的是会话里推出的
          file: s.doc.origin[mount] !== undefined,
        }))
        // R3：空推出张（推出、没有模块、未改动）不算进设计——不进树的记号、不列在设计的草图里、不保存（X20 本来就不写）
        .map(x => ({ ...x, blank: blankSheet(x) }))
        .sort((a, b) => (a.mount === ROOT_MOUNT ? -1 : b.mount === ROOT_MOUNT ? 1 : a.mount.localeCompare(b.mount)))
    )
  })
  const noExplainers: ReadonlySet<string> = new Set()
  const notes = computed(() => i.notes?.() ?? null)
  /** DL-92：基线之后已变（设计的草图；没有基线提交时基线即当前版本，为空）；保留草图写法的不列 */
  const drift = computed(() => {
    const s = session.value
    const b = i.baseline()
    const c = i.current()
    if (!s || !b || !c || target?.kind !== 'design' || !(i.hasBase?.() ?? true)) return []
    const n = notes.value
    return baselineDrift({ sketches: s.doc.sketches, baseline: b, current: c, ...(n ? { kept: keptIds(n) } : {}) })
  })
  /** DL-93：记录与草图不一致——设计里找得到的 ID 取设计的索引（各张草图连同没动过的部分） */
  const records = computed(() => {
    const n = notes.value
    const idx = i.loaded.value
    if (!n || !idx || target?.kind !== 'design') return []
    // O5：设计的删除记录（基线、编号表、血缘的旧 ID、对话里的删除操作）里的 ID 在记录里出现不算不一致
    const b = i.baseline()
    const removed = deletionRecord({
      ...(b ? { baseline: [...b.modules.keys(), ...b.relations.keys(), ...b.interfaces.keys()] } : {}),
      tableKeys: changes.table.value.items.map(x => x.key),
      lineage: n.lineage,
      ops: i.designOps?.() ?? [],
    })
    return recordMismatches(n, [...idx.modules.keys(), ...idx.relations.keys(), ...idx.interfaces.keys()], removed)
  })
  /**
   * SY-13（第二十九轮 Q2）：没有决定说明的改动项键——与检查单、写入端点同口径（启用原则目录、新设计 CL-11 才查）；
   * 认可时它们要么被决定覆盖、要么标「待定，先不实现」（say.pending）
   */
  const noDecision = computed<string[]>(() => {
    if (target?.kind !== 'design' || !session.value || !i.current()?.principles) return []
    if (!checksUnrooted(i.designInfo?.()?.createdAt)) return []
    return uncoveredChanges(
      notes.value ?? EMPTY_NOTES,
      changes.items.value.map(x => x.key),
    )
  })
  /** LY-18：认可前检查单（全部由页面算出） */
  const checks = computed(() => {
    const s = session.value
    if (!s) return null
    const items = changes.items.value
    const base = checklist({
      unsaved: derive.dirtySketches.value,
      issues: [...derive.designErrors.value, ...derive.designWarnings.value],
      unassigned: unassignedOf(s.doc.sketches),
      handoffs: i.handoffs?.() ?? [],
      notes: notes.value ?? EMPTY_NOTES,
      drift: drift.value,
      records: records.value,
      added: items.filter(x => x.kind === 'added' && x.entity === 'module').flatMap(x => x.modules.map(id => ({ id, mount: x.mount }))),
      explained: i.explained?.() ?? noExplainers,
      nameOf: id => derive.nameOf(id) ?? id,
      // 第二十九轮（SY-11、SY-13、CL-9、CL-11）：决定的依据与改动的决定说明——与 design status 同一个模型层函数（rootingItems）
      ...(target?.kind === 'design'
        ? {
            rooting: {
              design: target.design,
              notes: notes.value ?? EMPTY_NOTES,
              ...(i.current()?.principles ? { principles: i.current()!.principles } : {}),
              ...(i.designInfo?.()?.createdAt ? { createdAt: i.designInfo!()!.createdAt } : {}),
              changeKeys: items.map(x => x.key),
            },
          }
        : {}),
    })
    // DL-109（第二十八轮 AP-7）：结构漏边与 design status 同一个模型层函数（structureLeaks，带 design.yaml 的写理由放行）；
    // 核心模块没有入边的可写理由放行（waivable，W4-2）
    const b = i.baseline()
    const d = target?.kind === 'design' ? target.design : null
    if (!d || !b) return base
    const leaks: CheckItem[] = structureLeaks(
      d,
      s.doc.sketches,
      b,
      (notes.value ?? EMPTY_NOTES).lineage,
      undefined,
      i.designInfo?.()?.waivers ?? [],
      keptIds(notes.value ?? EMPTY_NOTES),
    ).map(x => {
      const m = /^([mr]):([^@]+)/.exec(x.anchor ?? '')
      return {
        kind: 'structure' as CheckItem['kind'],
        text: x.text,
        ...(m?.[1] === 'm' ? { module: m[2] } : m?.[1] === 'r' ? { relation: m[2] } : {}),
        ...(x.waivable ? { waivable: true } : {}),
      }
    })
    if (!leaks.length) return base
    const blocking = base.blocking + leaks.length
    return { ...base, items: [...base.items, ...leaks], counts: { ...base.counts, structure: leaks.length }, blocking, green: false }
  })
  checksRef = () => checks.value
  /** LY-21：「认可」被拦时点它——请「改动」标签展开并滚到检查单（序号递增即一次请求） */
  const checklistReveal = shallowRef(0)
  return {
    checklistReveal,
    revealChecklist: () => (checklistReveal.value += 1),
    lookup,
    parent,
    /** LY-18：认可前检查单（交接结项落在设计记录，DL-90） */
    checklist: checks,
    noDecision,
    /** DL-92：按当前版本更新草图（一步，进撤销） */
    refreshDrift: (key: string) => {
      const d = drift.value.find(x => x.key === key)
      if (!d) return { ok: false as const, reason: '这一处已经不是基线之后已变的了' }
      if (!d.refresh) return { ok: false as const, reason: '这一处一步改不回当前版本的样子：在画布上改，或保留草图写法' }
      return commands.run(d.refresh)
    },
    principleOf,
    layersOf,
    lineageOf,
    placeOf,
    sheets,
    /** 05 裁决 3：没有基线提交（无 git 或 HEAD 不含描述）时相对基线退化为相对当前版本；持久草图没有相对基线，不提示 */
    baselineFallback: computed(() => twoBases && !!session.value && !(i.hasBase?.() ?? true)),
    /** 有「相对基线」与「相对当前版本」两个对比（设计的草图）；持久草图只有相对当前版本 */
    twoBases,
    currentIndex: computed(() => i.current()),
    suggestShort,
    referenceCandidates,
    editable,
    target,
    session,
    picked,
    notice,
    compareMode,
    setCompareMode: (m: CompareMode) => (compareMode.value = twoBases ? m : 'current'),
    pick: (ids: readonly string[]) => (picked.value = [...new Set(ids)]),
    active: computed(() => !!session.value),
    stale: computed(() => !!session.value?.stale),
    ...derive,
    saving: sync.saving,
    lastSave: sync.last,
    serverIssues: sync.serverIssues,
    ...commands,
    /** 放弃本次改动：编号表也回到文件里的样子（DL-101：被锁时不做，编号表也不动） */
    async discard() {
      const r = await commands.discard()
      if (r.ok) changes.reset()
      return r
    },
    changes,
    /** TK-1–TK-4：认可、回到起草、放弃与任务单 */
    approval,
    early,
    /** 画布只读：设计已锁定（DL-34）或 AI 回合中（DA-6） */
    locked: computed(() => !!lockReason()),
    /** 只读的原因（信息条、画布提示同一句） */
    lockReason: computed(lockReason),
    /** DA-6：AI 回合中 */
    aiBusy: computed(() => !!i.aiBusy?.()),
    /** DL-34：设计的状态锁（已认可时为「回到起草」的提示） */
    statusLock,
  }
}

export type EditGroup = ReturnType<typeof createEdit>
