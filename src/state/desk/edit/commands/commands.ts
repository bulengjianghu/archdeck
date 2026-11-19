/**
 * 草图画布的操作（if.desk.edit，ADR-0024、ADR-0025）：对呈现层的唯一一组编辑操作。操作本身不含规则——
 * 编辑规则在模型层（applyDesignEdit），会话规则在视图状态转移（enterEdit / openSketch / edited / exitEdit），撤销栈在编辑会话（session.ts）。
 * 单张草图上的操作包装成 { op: 'edit', sketch: <当前张> }；一个手势一步（双击空白新建 = 新建 + 落位）。
 */
import { shallowRef, type Ref, type ShallowRef } from 'vue'
import {
  isRootLayer,
  load,
  locateAll,
  strataIn,
  strataKey,
  stratumOfMember,
  referenceNodes,
  ROOT_MOUNT,
  shortName,
  type DesignEditEffects,
  type DesignEditOp,
  type EditOp,
  type ModelIndex,
  type ModulePatch,
  type RawFile,
  type RelationModifiers,
  type RelationType,
  type SketchDef,
  type SketchPoint,
  type SketchTarget,
} from '@/model'
import { bandRelative, sketchStrata, stratumBandOf, UNSTRATIFIED } from '@/layout/layout'
import type { WriteOutcome } from '../../ports'
import type { createSaveSync, SaveOutcome } from '../save'
import type { EditDerivations } from '../derive'
import {
  afterSave,
  apply,
  begin,
  discard as discardSession,
  isDirty,
  leaveGuard,
  markStale,
  NO_DESIGN_EFFECTS,
  open,
  redo as redoSession,
  reloaded,
  replay,
  splitImpact,
  renameImpact,
  renameHasImpact,
  type RenameImpact,
  undo as undoSession,
  type EditSession,
  type ReadSketch,
  type SplitLoss,
  type ViewAction,
} from '../../../transition'

/** 载荷里的一张草图文件：挂载点、在载荷里的路径、读取时的指纹 */
export interface PayloadSketch {
  mount?: string
  file: string
  path?: string
  hash: string
}

/**
 * X45：编辑会话的持有处——编辑操作（编辑组的写入口）是它唯一的赋值处：ref 只交给编辑操作，
 * 别处（派生、认可、对话、呈现层）拿到的是只读的 view。
 */
export interface HeldSession {
  ref: ShallowRef<EditSession | null>
  view: Readonly<Ref<EditSession | null>>
}

export function holdSession(): HeldSession {
  const ref = shallowRef<EditSession | null>(null)
  return { ref, view: ref }
}

export interface CommandInputs {
  /** X45：编辑会话（只有这里赋值） */
  held: HeldSession
  /** 画布上的多选（框选 / ⇧ 点选，合并用） */
  picked: ShallowRef<string[]>
  loaded: ShallowRef<ModelIndex | null>
  files: ShallowRef<RawFile[]>
  /** 载荷里的草图文件与读取时的指纹：设计为全部草图，持久草图为它自己 */
  sketchFiles: () => readonly PayloadSketch[]
  /** 编辑目标；不是草图版本时为 undefined */
  target?: SketchTarget
  baseline: () => ModelIndex | null
  /** 当前版本（X7d 改 ID 的影响里数当前版本的引用）；没给时不数 */
  current?: () => ModelIndex | null
  /** 当前层次的路径（跟随用） */
  levelPath: () => readonly string[]
  dispatch: (action: ViewAction) => boolean
  /** 把要显示的索引交给 DeskState（草图下为设计的索引，否则为读到的） */
  show: (index: ModelIndex | null) => void
  reload: () => Promise<void>
  /** DV-10：载荷里的「交给 AI」指令 */
  prompt: () => string
  sync: ReturnType<typeof createSaveSync>
  derive: EditDerivations
  /**
   * 编辑锁的原因（没有锁为 null）：DL-34 设计已认可 / 已实现 / 已放弃；DA-6、ADR-0063 决策 10 AI 回合中——
   * 可看、可选、可下钻，不可改（拖、连、表单、撤销、保存、撤回都拒绝）
   */
  locked?: () => string | null
}

/** AI 回合中拒绝改动的说明（信息条同一句） */
export const AI_BUSY = 'AI 正在修改…：等这一轮说完，或先停止'

export type EditOutcome = { ok: true; effects: DesignEditEffects } | { ok: false; reason: string }
const fail = (reason: string): EditOutcome => ({ ok: false, reason })

/** X57（裁决 36）：换带的禁区说明（H 的拖动手势拖起时显示同一句） */
export const RESTRATIFY_AI_BUSY = 'AI 回合中不能拖动'
export const RESTRATIFY_ROOT = '根层的带就是层模块，换带等于移入，本轮不做'
export const RESTRATIFY_UNDECLARED = '行由代码依赖算出，不能拖进去'

export function createCommands(i: CommandInputs) {
  const session = i.held.ref
  const { loaded, target, derive } = i
  const ctx = () => derive.ctx.value!

  /** 载荷里读到的各张草图（按挂载点） */
  function readSketches(): Record<string, ReadSketch> | null {
    if (!target) return null
    const out: Record<string, ReadSketch> = {}
    for (const f of i.sketchFiles()) {
      const path = f.path ?? f.file
      const def = load(i.files.value.filter(x => x.path === path)).model.sketches[0]?.def
      if (def) out[def.mount] = { file: path, hash: f.hash, def }
    }
    return Object.keys(out).length ? out : null
  }

  /** 挂载点的层次：根挂载为系统根 */
  const levelOf = (mount: string) => (mount === ROOT_MOUNT ? (loaded.value?.rootId ?? '') : mount)
  const showSession = () => i.show(session.value ? derive.index.value : loaded.value)
  const follow = (effects: DesignEditEffects, previousPath: readonly string[]) =>
    i.dispatch({ type: 'edited', effects, previousPath, level: levelOf(session.value?.mount ?? ROOT_MOUNT) })

  /** X7a：进入草图画布（草图版本打开即进入）；会话已在时只同步层次 */
  function enter(): boolean {
    const read = readSketches()
    if (!target || !read || !loaded.value) return false
    const id = target.kind === 'design' ? target.design : target.id
    session.value = session.value ?? begin(target, id, read)
    showSession()
    return i.dispatch({ type: 'enterEdit', target, level: levelOf(session.value.mount) })
  }

  /** X7a：有未保存改动时返回 'confirm'，由呈现层确认（保存 / 放弃 / 取消）后 force 退出；退出后回到进入草图之前的版本由呈现层导航 */
  function exit(force = false): 'confirm' | 'done' {
    if (!force && canLeave() === 'confirm') return 'confirm'
    session.value = null
    i.picked.value = []
    i.dispatch({ type: 'exitEdit' })
    i.show(loaded.value)
    return 'done'
  }

  /** 一步已经算好（AI 的一轮、撤回）：换上新会话并跟随 */
  function commit(next: EditSession, effects: DesignEditEffects) {
    const previousPath = i.levelPath()
    session.value = next
    i.picked.value = i.picked.value.filter(id => !effects.removed.includes(id) && !effects.renamed.some(([a]) => a === id))
    showSession()
    follow(effects, previousPath)
  }

  /** 应用一步（一个或几个操作） */
  function run(ops: DesignEditOp | DesignEditOp[]): EditOutcome {
    const s = session.value
    if (!s || !loaded.value) return fail('不在草图里')
    const why = i.locked?.()
    if (why) return fail(why)
    const previousPath = i.levelPath()
    const r = apply(s, ops, ctx())
    if (!r.ok) return fail(r.reason)
    session.value = r.session
    i.picked.value = i.picked.value.filter(id => !r.effects.removed.includes(id) && !r.effects.renamed.some(([a]) => a === id))
    showSession()
    follow(r.effects, previousPath)
    return { ok: true, effects: r.effects }
  }

  const mount = () => session.value?.mount ?? ROOT_MOUNT
  const sheet = (): SketchDef | undefined => session.value?.doc.sketches[mount()]
  /** 单张草图上的操作 */
  const single = (op: EditOp): DesignEditOp => ({ op: 'edit', sketch: mount(), edit: op })
  const edit = (op: EditOp) => run(single(op))

  /**
   * X15：写位置时补齐还没写进 layout 的本层模块当前显示的位置（没有 layout 的草图第一次拖动即落下整张的初始布局），一步；引用节点不记（X22）。
   * 根草图（X21）给的是画布上的位置，换成相对所属层带顶的 y；非根草图给的已是相对中心区内容原点的位置（画布换算，X22）
   */
  function positionsWith(def: SketchDef, given: Record<string, SketchPoint>): Record<string, SketchPoint> {
    const ids = locateAll(def).map(m => m.id)
    const shown = i.derive.shownPositions(def, ids)
    const have = def.layout?.modules ?? {}
    // X31：分层的非根草图带内只记相对位置——整张按此刻显示的位置一起写，同一带里的框不错位
    const banded = sketchStrata(def).length > 0
    const missing = Object.fromEntries(ids.filter(id => (banded || !have[id]) && !given[id] && shown[id]).map(id => [id, shown[id]]))
    return bandRelative(def, { ...missing, ...given })
  }

  /** F-20：拖节点（多选一起拖）的落点，一步 */
  function moveNode(positions: Record<string, SketchPoint>): EditOutcome {
    const def = sheet()
    if (!def) return fail('不在草图里')
    return edit({ op: 'moveNode', positions: positionsWith(def, positions) })
  }

  /**
   * F-23：新建模块（双击空白 / 工具条「＋ 模块」）——非根草图为挂载点的子模块（ID = <挂载点>.<短名>）；
   * 根草图（X21）给了层带时为该层的第二级模块（ID = <层>.<短名>），没给时为一条新层（「＋ 层」，排在最后）。
   * 给了位置时新建与落位是一步。
   */
  function addModule(name: string, short: string, at?: SketchPoint, layer?: string): EditOutcome {
    const def = sheet()
    if (!def) return fail('不在草图里')
    const m = mount()
    const root = m === ROOT_MOUNT
    const sid = short.trim()
    if (!sid) return fail('ID 短名不能为空（X7c：中文名请填英文短名）')
    const parent = root ? layer : m
    const id = parent ? `${parent}.${sid}` : sid
    const add: DesignEditOp = parent ? single({ op: 'addModule', parent, name, id }) : single({ op: 'addLayer', name, id, at: (def.modules ?? []).length })
    const ops: DesignEditOp[] = [add]
    if (at && parent) ops.push(single({ op: 'moveNode', positions: positionsWith(def, { [id]: at }) }))
    return run(ops)
  }

  /** F-21、X23：连线——类型（四类）与修饰（机制 via、异步、拉取） */
  const connect = (from: string, to: string, type: RelationType, description?: string, mods: RelationModifiers = {}) =>
    edit({ op: 'connect', from, to, type, ...(description?.trim() ? { description } : {}), ...mods })

  /** F-24：合并（≥2 个同层模块 → 新模块，名称 + ID 短名） */
  const merge = (ids: readonly string[], name: string, short: string) => run({ op: 'merge', sketch: mount(), ids: [...ids], name, id: short })
  /** F-25：拆分（若干名称 + ID 短名） */
  const split = (id: string, parts: { name: string; id: string }[]) => run({ op: 'split', sketch: mount(), id, parts })
  /** X7k：拆分前的二次确认范围（不改会话）：随原模块删掉的下一层草图；拆分不成立时为原因 */
  function previewSplit(id: string, parts: { name: string; id: string }[]): { sketches: SplitLoss[] } | { rejected: string } {
    const s = session.value
    if (!s || !loaded.value) return { rejected: '不在草图里' }
    const r = splitImpact(s, { op: 'split', sketch: mount(), id, parts }, ctx())
    return r.ok ? { sketches: r.sketches } : { rejected: r.reason }
  }
  /** F-26：降级——拖到同层另一节点上 */
  const demote = (id: string, onto: string) => run({ op: 'demote', sketch: mount(), id, target: onto })
  /** F-26：升级——拖到面包屑的父级 */
  const promote = (id: string) => run({ op: 'promote', sketch: mount(), id })
  /** F-26、X21：移入——根草图里拖到另一条层带；给了落点（画布上的位置）时落位与移入是一步（新 ID = <层>.<短名>，y 换成相对目标带顶） */
  function moveIn(id: string, layer: string, at?: SketchPoint): EditOutcome {
    const ops: DesignEditOp[] = [{ op: 'moveIn', id, layer }]
    const def = sheet()
    if (at && def) {
      const to = `${layer}.${shortName(id)}`
      ops.push({ op: 'edit', sketch: ROOT_MOUNT, edit: { op: 'moveNode', positions: bandRelative(def, { [to]: at }, () => layer) } })
    }
    return run(ops)
  }
  /**
   * X31（第二十三轮补丁 C24）：非根草图里把模块拖进另一条层带 = 换层（setStratum），给了落点时落位与换层是一步；
   * 拖进「未归层」不做（分层全有或全无，ADR-0052：从层里取出用面板改层）
   */
  function moveToStratum(id: string, stratum: string, at?: SketchPoint): EditOutcome {
    const def = sheet()
    if (!def) return fail('不在草图里')
    if (stratum === UNSTRATIFIED) return fail('分层全有或全无（ADR-0052）：不能把模块放回「未归层」，换到别的层或在面板里改')
    if (stratumBandOf(def, id) === stratum) return moveNode(at ? { [id]: at } : {})
    const ops: DesignEditOp[] = [single({ op: 'setStratum', id, stratum })]
    if (at) ops.push(single({ op: 'moveNode', positions: positionsWith(def, { [id]: at }) }))
    return run(ops)
  }
  /**
   * X51（C6，ADR-0088，裁决 36、37）：换带的命令入口——把当前张上的模块换到同一父模块下的另一条带（setStratum），一步、进撤销；
   * 成为一条模块粒度的改动项（键 `stratum:<模块 ID>`，来源记最后一次改它的人）。同带是空操作（不产生改动）。
   * 拒绝（原因即提示语）：见 restratifyRefusal。
   */
  function restratify(id: string, stratum: string): EditOutcome {
    const why = restratifyRefusal(id, stratum)
    if (why) return fail(why)
    const def = sheet()!
    const hit = locateAll(def).find(m => m.id === id)!
    if (stratumOfMember(def, strataKey(def, hit.parentId), id, hit.node)?.id === stratum) return { ok: true, effects: NO_DESIGN_EFFECTS }
    return edit({ op: 'setStratum', id, stratum })
  }
  /**
   * X51、X57（裁决 36）：这个模块能不能换带（给了目标带时连目标一起判）；能为 null，否则为原因（拖起 / 松手时的提示语）：
   * AI 回合中、设计已锁定、不在当前张、根层（根层的带就是层模块，换带等于移入，本轮不做）、所在层没有声明分层（行由代码依赖算出）、
   * 目标是「未归层」或不存在的带。
   */
  function restratifyRefusal(id: string, stratum?: string): string | null {
    const why = i.locked?.()
    if (why) return why === AI_BUSY ? RESTRATIFY_AI_BUSY : why
    const def = sheet()
    if (!def || !loaded.value) return '不在草图里'
    const hit = locateAll(def).find(m => m.id === id)
    if (!hit) return `当前这张草图上没有「${id}」`
    if (isRootLayer(def, id)) return RESTRATIFY_ROOT
    const list = strataIn(def, strataKey(def, hit.parentId))
    if (!list.length) return RESTRATIFY_UNDECLARED
    if (stratum === undefined) return null
    if (stratum === UNSTRATIFIED) return '「未归层」不能拖进去：分层全有或全无（ADR-0052），从层里取出在面板里改'
    if (!list.some(x => x.id === stratum)) return `没有这条带「${stratum}」`
    return null
  }
  /** 改 ID（只改短名，前缀级联） */
  const rename = (id: string, newId: string) => run({ op: 'rename', sketch: mount(), id, newId })
  /** X7d：表单改 ID 提交前的影响（不改会话）：后代数、关系数、随之改名的下一层草图、当前版本里的引用；新旧相同为 null，不成立时为原因 */
  function previewRename(id: string, newId: string): { impact: (RenameImpact & { significant: boolean }) | null } | { rejected: string } {
    const s = session.value
    if (!s || !loaded.value) return { rejected: '不在草图里' }
    const r = renameImpact(s, { op: 'rename', sketch: mount(), id, newId }, ctx(), i.current?.() ?? null)
    if (!r.ok) return { rejected: r.reason }
    // X7d：有影响（significant）才预览并二次确认，没有影响时直接应用
    return { impact: r.impact ? { ...r.impact, significant: renameHasImpact(r.impact) } : null }
  }
  const updateModule = (id: string, patch: ModulePatch) => edit({ op: 'updateModule', id, patch })
  /** F-22：拖关系标签 */
  const relabel = (id: string, label: SketchPoint | null) => edit({ op: 'relabel', id, label })
  /** F-31、X22：重新排列——非根草图按中心区的可用区域排网格 */
  const autoArrange = () => {
    const area = i.derive.scene.value?.gridArea
    return edit({ op: 'autoArrange', ...(area ? { area } : {}) })
  }
  /** F-28：引用外部模块（放上画布作为待连端点，位置按所属层排布） */
  const addReference = (id: string) => edit({ op: 'addReference', id })
  /** F-40：父模块原则 */
  const setAbstraction = (text: string) => edit({ op: 'setAbstraction', text })

  /** 删除的操作：模块（级联）、关系、引用节点（= 删它的关系与它的位置） */
  function removeOps(id: string): DesignEditOp[] | string {
    const def = sheet()
    if (!def) return '不在草图里'
    if (def.relations?.some(r => r.id === id)) return [single({ op: 'removeRelation', id })]
    if (locateAll(def).some(m => m.id === id)) return [{ op: 'remove', sketch: mount(), id }]
    if (referenceNodes(def).includes(id)) return [single({ op: 'removeReference', id })]
    return `草图里没有「${id}」`
  }

  /** F-30：删除选中的（若干个一步） */
  function remove(ids: readonly string[]): EditOutcome {
    const ops: DesignEditOp[] = []
    for (const id of ids) {
      const o = removeOps(id)
      if (typeof o === 'string') return fail(o)
      ops.push(...o)
    }
    return run(ops)
  }

  /** X7e：删除前的级联范围（不改会话）：将删的实体与草图；拒绝时为原因 */
  function previewRemove(ids: readonly string[]): { removed: string[]; sketches: string[] } | { rejected: string } {
    const s = session.value
    if (!s || !loaded.value) return { rejected: '不在草图里' }
    const ops: DesignEditOp[] = []
    for (const id of ids) {
      const o = removeOps(id)
      if (typeof o === 'string') return { rejected: o }
      ops.push(...o)
    }
    const r = apply(s, ops, ctx())
    return r.ok ? { removed: r.effects.removed, sketches: r.effects.removedSketches } : { rejected: r.reason }
  }

  /** 切到另一张草图（会话里没有时按 X18 推出） */
  function openMount(m: string): EditOutcome {
    const s = session.value
    if (!s || !loaded.value) return fail('不在草图里')
    const r = open(s, m, ctx())
    if (!r.ok) return fail(r.reason)
    session.value = r.session
    i.picked.value = []
    showSession()
    i.dispatch({ type: 'openSketch', level: levelOf(m) })
    return { ok: true, effects: NO_DESIGN_EFFECTS }
  }

  /** F-27：下钻——打开挂在这个模块上的草图（层不是层次：层的子模块在根草图里） */
  function openChild(id: string): EditOutcome {
    const def = sheet()
    if (!def || !locateAll(def).some(m => m.id === id)) return fail(`「${id}」不是本层的模块`)
    if (mount() === ROOT_MOUNT && !id.includes('.')) return fail('层的子模块就画在根草图里（层是带，不是层次）')
    return openMount(id)
  }

  const step = (fn: typeof undoSession) => () => {
    if (i.locked?.()) return false
    const s = session.value
    const r = s && fn(s)
    if (!r) return false
    const previousPath = i.levelPath()
    session.value = r.session
    i.picked.value = []
    showSession()
    follow(r.effects, previousPath)
    return true
  }

  /** 保存期间到达的描述重新加载（多半是本次写回触发的热更新）：先不比对，保存完、会话接上新指纹后再比（第五轮 T4，免得把自己的写回认成外部改动） */
  let reloadWhileSaving = false

  async function save(): Promise<SaveOutcome> {
    const why = i.locked?.()
    if (why) return { ok: false, error: why }
    try {
      const s = session.value
      const r = await i.sync.save(s)
      // X45：写回只交还结果；会话由这里经编辑会话规则接上新指纹（保存期间继续编辑的只接新读取）或标为已过时
      if (r.written && s && session.value) session.value = afterSave(session.value, s, r.written.sent, r.written.hashes)
      if (!r.outcome.ok && r.outcome.conflict && session.value) session.value = markStale(session.value)
      return r.outcome
    } finally {
      if (reloadWhileSaving) {
        reloadWhileSaving = false
        reconcile()
      }
    }
  }

  /** F-52、X20：保存并交给 AI——有格式错误或语义提示时不做并说明；有未保存改动先保存，再取新读到的指令 */
  async function saveAndHandToAi(): Promise<{ ok: true; prompt: string } | { ok: false; reason: string }> {
    if (!session.value) return { ok: false, reason: '不在草图里' }
    const errors = derive.designErrors.value
    if (errors.length) return { ok: false, reason: `有 ${errors.length} 个格式错误，先改正（${errors[0].message}）` }
    const warnings = derive.designWarnings.value
    if (warnings.length) return { ok: false, reason: `有 ${warnings.length} 个语义提示，处理后才能交给 AI（${warnings[0].message}）` }
    if (derive.dirty.value) {
      const r = await save()
      if (!r.ok) return { ok: false, reason: r.conflict ? '文件已在外部改动，重新加载并重放后再交给 AI' : `保存失败：${r.error}` }
      await i.reload()
    }
    return { ok: true, prompt: i.prompt() }
  }

  /** 放弃本次改动；已过时时先重新加载，以新文件重新开始（X7i 的兜底） */
  async function discard(): Promise<void> {
    const s = session.value
    if (!s) return
    if (s.stale) await i.reload()
    const read = readSketches()
    const previousPath = i.levelPath()
    session.value = discardSession(session.value!, read ?? undefined)
    i.picked.value = []
    i.sync.serverIssues.value = []
    showSession()
    follow(NO_DESIGN_EFFECTS, previousPath)
  }

  /** X7i：重新加载并把本次的每一步按序重放到新文件上，返回失败的操作 */
  async function replayOnReload(): Promise<{ failed: DesignEditOp[] }> {
    const s = session.value
    if (!s) return { failed: [] }
    await i.reload()
    const read = readSketches()
    if (!read) return { failed: s.past.flatMap(p => p.ops) }
    const previousPath = i.levelPath()
    const r = replay(s, read, ctx())
    session.value = r.session
    showSession()
    follow(NO_DESIGN_EFFECTS, previousPath)
    return { failed: r.failed }
  }

  /**
   * F-10、F-11、F-12、X18、05 裁决 3：新建设计——服务端写 base.commit = 仓库 HEAD，底稿按挂载点从那一版描述复制并初始布局一次
   * （与「相对基线」同一份；没有 git 时从当前版本复制、省略 base.commit）；创建后由呈现层打开它的草图。挂载点不能是层。
   */
  function createDesign(input: { id: string; name: string; goal?: string; mount: string }): Promise<WriteOutcome> {
    const idx = loaded.value
    if (!idx) return Promise.resolve({ ok: false, error: '描述还没加载' })
    if (input.mount !== ROOT_MOUNT && idx.modules.get(input.mount)?.parentId === idx.rootId)
      return Promise.resolve({ ok: false, error: '挂载点不能是根的子模块：它的直接子模块画在根草图里（X9）' })
    return i.sync.createDesign({ id: input.id, name: input.name, ...(input.goal ? { goal: input.goal } : {}), mount: input.mount })
  }

  /** X7a：离开前是否要确认 */
  const canLeave = (): 'free' | 'confirm' => leaveGuard(!!session.value && isDirty(session.value, i.baseline()))

  /** 会话与新读到的草图比对：认出刚保存的，或标为已过时 */
  function reconcile() {
    const s = session.value
    const read = readSketches()
    if (s && read) session.value = reloaded(s, read)
  }

  /** 描述重新加载后：编辑会话认出刚保存的或标为已过时（保存进行中时推迟到保存完）；返回要显示的索引 */
  function onReloaded(): ModelIndex | null {
    if (i.sync.saving.value && session.value) reloadWhileSaving = true
    else reconcile()
    return session.value ? derive.index.value : loaded.value
  }

  return {
    enter,
    exit,
    run,
    commit,
    edit,
    addModule,
    connect,
    merge,
    split,
    demote,
    promote,
    moveIn,
    moveToStratum,
    restratify,
    restratifyRefusal,
    rename,
    updateModule,
    moveNode,
    relabel,
    autoArrange,
    addReference,
    setAbstraction,
    remove,
    previewRemove,
    previewSplit,
    previewRename,
    openChild,
    /** 切到挂在某个模块上的草图（面包屑回到某一级、设计面板点一张、引用节点「打开」；会话里没有时按基线推出） */
    openMount,
    undo: step(undoSession),
    redo: step(redoSession),
    save,
    saveAndHandToAi,
    discard,
    replayOnReload,
    createDesign,
    canLeave,
    onReloaded,
  }
}
