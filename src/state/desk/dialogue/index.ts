/**
 * 对话会话（DA-1–DA-5，DL-5、DL-12；03「对话会话」）：一个值 DialogueState——转录（每条带当时的锚点）、锚点、运行状态、排队的输入、草稿与模式；
 * 只经纯转移函数 dialogueTransition 改变（state.ts）。协调者（createDialogue）只做三件事：把选中 / 视角翻译成换锚点、把状态变化翻译成请求（发一轮、停止）、
 * 把推送来的 agent 事件翻译成转移。当前版本上的会话不保存（只在内存）；设计里的随设计保存（接入层按请求带的设计落盘，波 2 起有设计里的对话）。
 *
 * 这一层的子结构（设计 dialogue-layers）：state（会话的值与转移）· anchor（锚点）· ports（对外端口）· views（卡片派生）；
 * 本文件是协调者 createDialogue，并把子模块的出口一并导出（引用方仍从 state/desk/dialogue 取）。
 */
import { shallowRef, watch, type Ref, type ShallowRef } from 'vue'
import {
  describedModule,
  diagramDescribedRefs,
  diagramAspect,
  diagramFence,
  diagramModules,
  diagramSvgReasons,
  drawRequest,
  answerFallbackText,
  isNoteOp,
  splitNoteDiagrams,
  type ExplainerRef,
  type AgentBlock,
  type Anchor,
  type Citation,
  type ModelIndex,
  profileLabel,
  type AgentSettings,
  type DialogueMode,
} from '@/model'
import type { Subject } from '../../transition'
import { anchorOf, anchorText } from './anchor'
import type { AgentTransport, DialogueSketchPort } from './ports'
import {
  dialogueTransition,
  EMPTY_DIALOGUE,
  mergeRecord,
  type CanvasPerspective,
  type DialogueAction,
  type DialogueEntry,
  type DialogueInput,
  type DialogueState,
  transcriptEntries,
  type TranscriptRecord,
} from './state'
import { answerCopyRef, checkDiagrams, citeViews, digestOf, recentRounds, renarrateView, type DiagramView, type NoteSegmentView } from './views'

export * from './anchor'
export * from './ports'
export * from './state'
export * from './views'

export interface DialogueInputs {
  project: string | undefined
  index: Readonly<Ref<ModelIndex | null>>
  /** F4（第二十七轮审核）：视图区的主语（选中；没有时为当前父模块，根层为系统）——锚点跟着它 */
  selection: Readonly<Ref<Subject | null>>
  /** 当前层次（束的锚点带上它） */
  level?: Readonly<Ref<string | null>>
  /** 回放中选中的步骤所在的场景与帧（锚点要两端） */
  step: Readonly<Ref<{ scenario: string; frame: { id: string; from: string; to: string; label?: string } } | null>>
  perspective: Readonly<Ref<CanvasPerspective>>
  transport: AgentTransport
  design?: string
  /** 展开视图区底部的对话条（DL-4；第二十七轮 ADR-0092 起对话不再是资料标签） */
  openTab: () => void
  /** 草图里的一面（没有时只在当前版本上对话） */
  sketch?: DialogueSketchPort
  /** DL-51：设计里落盘的各轮（草图版本的载荷带来；随重新加载更新） */
  history?: () => readonly TranscriptRecord[] | undefined
}

export function createDialogue({ project, index, selection, level, step, perspective, transport, design, openTab, sketch, history }: DialogueInputs) {
  const session = Math.random().toString(36).slice(2, 10)
  /**
   * DL-42：图里引用的模块要填入的原文——描述里有的按图解同一口径（EX-2）；草图里才有的框只给名称；
   * 不附「图解 ›」（SVG 里插不进链接）；哪里都没有的不列（显示时删除线）
   */
  const diagramRefs = (svg: string): Record<string, ExplainerRef> => {
    const idx = index.value
    const out: Record<string, ExplainerRef> = {}
    const fromIndex = idx ? diagramDescribedRefs(idx, svg) : {}
    const inSketch = !!sketch?.active()
    for (const id of diagramModules(svg)) {
      const known = inSketch ? !!sketch?.sheetHas?.(id) : id in fromIndex
      if (!known) continue
      const hit = fromIndex[id]
      if (hit) out[id] = hit
      else out[id] = { name: sketch?.nameOf(id) ?? id, summary: null, invariants: [], explainer: false }
    }
    return out
  }
  const sheet = () => (sketch?.active() ? (sketch.mount() ?? null) : null)
  const anchorNow = () => anchorOf(selection.value, step.value, sheet(), level?.value ?? null)
  const state: ShallowRef<DialogueState> = shallowRef({
    ...EMPTY_DIALOGUE,
    session,
    perspective: perspective.value,
    mode: 'ask' as const, // PO-10：只问（草图里也是）
    anchor: anchorNow(),
  })
  /** 停止请求在途时，下一轮等它落地再发——两次 POST 走不同连接、到达开发服务器的先后不保证，先到的新一轮会撞上「已有一轮在进行」（合并复跑） */
  let stopping: Promise<void> = Promise.resolve()
  const dispatch = (a0: DialogueAction) => {
    const before = state.value
    // DA-6、DL-1：草图里「改」的一轮说完时，先把改动块应用到编辑会话（一轮一步），结果写进提议卡
    let a = a0
    // DL-98：草图里发出一句（「改」）时，本回合人的改动作为附件随它一起交给 AI（含撤回）；发出后不再算本回合
    if (a.type === 'send' && a.input.mode === 'edit' && sketch?.active() && sketch.handOff && !before.lock) {
      const refs = sketch.handOff()
      if (refs.length) a = { ...a, input: { ...a.input, attachments: refs } }
    }
    if (
      a.type === 'event' &&
      a.event.type === 'done' &&
      before.run.status === 'running' &&
      before.run.turn === a.event.turn &&
      before.run.mode === 'edit' &&
      sketch
    ) {
      // DL-67：记录操作已由接入层写进设计记录，应用草图操作前拿掉（不进编号表、不算没收下）；只剩记录的改动块整块不交给编辑分组
      const sketchBlocks = a.event.blocks
        .map(b => (b.kind === 'edit' ? { ...b, ops: b.ops.filter(o => !isNoteOp(o)) } : b))
        .filter(b => b.kind !== 'edit' || b.ops.length || b.withdraw?.length)
      const proposal = sketch.apply(sketchBlocks, a.event.turn)
      const outcome = mergeRecord(proposal, a.event.outcome)
      a = { ...a, event: { ...a.event, outcome } }
      if (outcome?.kind === 'proposal') {
        // DL-51（收尾 S3）：提议卡的结果随设计的转录落盘，恢复后原样显示
        const d = sketch.design()
        if (d && project) void transport.outcome?.(project, { design: d, turn: a.event.turn, outcome })
      }
    }
    // DL-81（R1）：草图里一轮说完时，图解块交给设计图解分组写盘（结果在图解块的卡上）
    if (a.type === 'event' && a.event.type === 'done' && before.run.status === 'running' && before.run.turn === a.event.turn && sketch?.active())
      sketch.explainers?.(a.event.blocks, a.event.turn)
    // DL-41：回答到达那一刻检查机制图块（当前版本上查描述，草图里查当前张——改动块先落，这一轮新加的框也算），结果随条目留下
    if (a.type === 'event' && a.event.type === 'done' && before.run.status === 'running' && before.run.turn === a.event.turn) {
      const idx = index.value
      const known = sketch?.active() ? (sketch.sheetHas ?? (() => false)) : idx ? describedModule(idx) : () => false
      const diagrams = checkDiagrams(a.event.blocks, known)
      if (Object.keys(diagrams).length) a = { ...a, event: { ...a.event, diagrams } }
    }
    const after = dialogueTransition(before, a)
    state.value = after
    // 状态变化 → 请求：进入一个新的运行轮次就发；停止就通知子进程
    if (after.run.status === 'running' && (before.run.status !== 'running' || before.run.turn !== after.run.turn)) {
      const turn = after.run.turn
      const user = [...after.transcript].reverse().find(e => e.role === 'user')
      if (user?.role === 'user' && project) {
        // 请求体在发起那一刻定下（等停止落地期间草图上下文变了也不影响这一轮）
        const inDesign = !!(sketch?.active() ? sketch.design() : design)
        const body = {
          session,
          turn,
          mode: user.input.mode,
          anchor: user.anchor,
          text: user.input.text,
          images: user.input.images,
          ...((sketch?.active() ? sketch.design() : design) ? { design: sketch?.active() ? sketch.design() : design } : {}),
          ...(sketch?.active() && sketch.context()
            ? { sketch: { ...sketch.context()!, ...(user.input.attachments?.length ? { handoff: user.input.attachments } : {}) } }
            : {}),
          // DL-69：设计里每轮带最近几轮的摘要（从转录取，不含这一问）
          ...(inDesign ? { recent: recentRounds(after.transcript) } : {}),
        }
        void stopping
          .then(() => transport.turn(project, body))
          .then(r => {
            if (!r.ok) dispatch({ type: 'event', event: { turn, type: 'error', message: r.error } })
          })
      }
    }
    if (a.type === 'stop' && before.run.status === 'running' && project) stopping = transport.stop(project, before.run.turn).catch(() => {})
  }
  watch([selection, step, () => sheet()], () => dispatch({ type: 'setAnchor', anchor: anchorNow() }))
  watch(perspective, p => dispatch({ type: 'setPerspective', perspective: p, anchor: anchorNow() }))
  watch(
    // DL-72：持久草图（不在设计里）同样只问——「改」只在设计的草图里（DL-19）
    () => (sketch?.active() ? (sketch.lock?.() ?? (sketch.design() ? null : '持久草图里只能问：要改先在模块上「在此设计」')) : null),
    lock => dispatch({ type: 'setLock', lock }),
    { immediate: true },
  )
  // DL-51：设计里落盘的转录在会话为空时整份恢复（打开设计、重新加载页面）；回答里的图按当前张判一次
  watch(
    () => history?.(),
    recs => {
      if (!recs?.length || state.value.transcript.length) return
      const known = (id: string) =>
        sketch?.active() && sketch.sheetHas ? sketch.sheetHas(id) : !!index.value && (id === index.value.rootId || index.value.modules.has(id))
      dispatch({ type: 'restore', entries: transcriptEntries(recs, blocks => checkDiagrams(blocks, known)) })
    },
    { immediate: true },
  )
  /** DL-58、DL-73：在草图里直接把画设计稿作为一轮改动发出（先对齐视角与锚点、打开对话标签；草图里没有模式切换） */
  function drawPlan(text: string) {
    if (!sketch?.active()) return
    dispatch({ type: 'setPerspective', perspective: perspective.value, anchor: anchorNow() })
    openTab()
    dispatch({ type: 'send', input: { text, mode: 'edit', images: [] } })
  }
  /** DL-59：各模式的模型与推理强度（开发服务器的配置与本机缺省，打开时取一次） */
  const settings = shallowRef<AgentSettings | null>(null)
  void transport
    .settings?.()
    .then(x => (settings.value = x))
    .catch(() => {})
  const unsubscribe = project ? transport.subscribe(project, event => dispatch({ type: 'event', event })) : () => {}
  return {
    state,
    dispatch,
    /** 「讨论 ›」：展开对话条；给了模块且与选中不同时锚点改到它 */
    open(module?: string) {
      if (module) dispatch({ type: 'setAnchor', anchor: { kind: 'module', module } })
      openTab()
    },
    send: (input: DialogueInput) => dispatch({ type: 'send', input }),
    /**
     * W5（H27、H28）：单个模块的重讲——锚到这个模块、按「重讲」发出一轮（只写图解读物，经同一判别与依据盖章）。
     * EX-31（议）：对话输入框里写了话时，那句话就是这次的讲法要求（发出即清空）；没写时按当前描述重讲
     */
    renarrate(module: string) {
      const typed = state.value.draft.trim()
      dispatch({ type: 'setAnchor', anchor: { kind: 'module', module } })
      dispatch({ type: 'send', input: { text: typed || '按当前描述重新讲这个模块的图解', mode: 'renarrate', images: [] } })
    },
    /** W5：这个模块的重讲状态（讲解中 / 已更新 / 没通过检查） */
    renarrateOf: (module: string) => renarrateView(state.value.transcript, state.value.run, module),
    /**
     * I8 askDialogue（DL-104，ADR-0092）：展开对话条并把一句预填的话放进输入框（不发送，人看过再发）；给了模块时锚点改到它。
     * 「加检查」「让 AI 改描述」「据此起草」都走这里
     */
    ask(text: string, module?: string) {
      if (module) dispatch({ type: 'setAnchor', anchor: { kind: 'module', module } })
      dispatch({ type: 'setDraft', text })
      openTab()
    },
    /** DL-103：开一条新对话 / 找回旧的（AI 回合中不行） */
    newThread: () => dispatch({ type: 'newThread' }),
    switchThread: (id: string) => dispatch({ type: 'switchThread', id }),
    /** 派生给呈现层：引用原文、梳理卡、锚点文字（呈现层不直接调模型层的计算） */
    citeViews: (list: readonly Citation[] | undefined) => citeViews(index.value, list),
    digest: (block: AgentBlock) => digestOf(index.value, block),
    /** DL-42：回答里第 k 块机制图的显示数据（检查结果取到达那一刻的） */
    diagram(entry: DialogueEntry, k: number): DiagramView | null {
      if (entry.role !== 'agent') return null
      const b = entry.blocks[k]
      if (b?.kind !== 'diagram') return null
      const c = entry.diagrams?.[k] ?? { ok: false, reasons: ['没有检查结果'] }
      return c.ok
        ? { ok: true, svg: b.svg, caption: b.caption, refs: diagramRefs(b.svg), aspect: diagramAspect(b.svg) ?? 0.5 }
        : { ok: false, caption: b.caption, reasons: c.reasons, source: b.svg }
    },
    /** DL-43：存为设计说明时接在正文后的图——这条回答里通过检查的图块，按次序写成围栏块 */
    diagramFences: (entry: DialogueEntry): string[] =>
      entry.role === 'agent' ? entry.blocks.flatMap((b, k) => (b.kind === 'diagram' && entry.diagrams?.[k]?.ok ? [diagramFence(b)] : [])) : [],
    /** DL-43：设计说明正文切成文字段与图段；图段过形状、安全与尺寸检查（不查模块是否存在） */
    noteSegments: (text: string): NoteSegmentView[] =>
      splitNoteDiagrams(text).map(seg => {
        if (seg.kind === 'text') return seg
        const reasons = diagramSvgReasons(seg.svg)
        return reasons.length
          ? { kind: 'diagram', ok: false, caption: seg.caption, reasons }
          : { kind: 'diagram', ok: true, svg: seg.svg, caption: seg.caption, refs: diagramRefs(seg.svg), aspect: diagramAspect(seg.svg) ?? 0.5 }
      }),
    anchorText: (a: Anchor) => anchorText(index.value, a, sketch?.active() ? sketch.nameOf : undefined),
    /** DA-6：AI 正在修改草图（画布只读） */
    editing: () => state.value.run.status === 'running' && state.value.run.mode === 'edit',
    /**
     * DA-7：「按这张图起草」——把梳理卡（与它那一问贴的照片）作为「改」的一轮发出去；只在草图里。
     */
    draftFromDigest(entryId: string) {
      const s = state.value
      const at = s.transcript.findIndex(e => e.id === entryId)
      const ask = [...s.transcript.slice(0, at)].reverse().find(e => e.role === 'user')
      const entry = s.transcript[at]
      if (!sketch?.active() || entry?.role !== 'agent' || state.value.lock) return
      const digest = entry.blocks.find(b => b.kind === 'digest')
      if (!digest) return
      dispatch({
        type: 'send',
        input: {
          text: `按这张图起草：把梳理卡里对上的框与关系画进当前张（梳理卡：${JSON.stringify(digest)}）`,
          mode: 'edit',
          images: ask?.role === 'user' ? ask.input.images : [],
        },
      })
    },
    /**
     * DA-14、DL-58：「画成设计稿」——第 entryId 条回答第 k 块问答卡的第 n 个方案。输入是「按方案画」加原问答（drawRequest）。
     * 草图里能改：切到「改」、发出这一轮（AI 回合中照常排队）；设计锁定时不画（原因）；不在草图里：给出这一轮的输入与建议的挂载点
     * （回答的锚点模块），由呈现层先「新建设计 / 选进行中的设计」，进入草图后经 drawPlan 发出。
     */
    draw(entryId: string, k: number, n: number): { kind: 'sent' } | { kind: 'design'; text: string; mount?: string } | { kind: 'refused'; reason: string } {
      const s = state.value
      const at = s.transcript.findIndex(e => e.id === entryId)
      const entry = s.transcript[at]
      const b = entry?.role === 'agent' ? entry.blocks[k] : undefined
      const option = b?.kind === 'answer' ? b.options?.[n] : undefined
      if (!entry || !b || b.kind !== 'answer' || !option) return { kind: 'refused', reason: '没有这个方案' }
      const ask = [...s.transcript.slice(0, at)].reverse().find(e => e.role === 'user')
      const text = drawRequest(option, ask?.role === 'user' ? ask.input.text : '', b.parts)
      if (sketch?.active()) {
        if (s.lock) return { kind: 'refused', reason: s.lock }
        drawPlan(text)
        return { kind: 'sent' }
      }
      const a = entry.anchor
      const idx = index.value
      return { kind: 'design', text, ...(a.kind === 'module' && a.module !== idx?.rootId ? { mount: a.module } : {}) }
    },
    drawPlan,
    /** DL-75：读不了的问答卡按原文显示的文字 */
    answerFallback: (raw: string) => answerFallbackText(raw),
    /** PO-25（议）：第 k 块问答的「复制给智能体的引用」（锚点格式同依据面板，设计里带 @design:） */
    answerRef(entry: DialogueEntry, k: number): string {
      if (entry.role !== 'agent') return ''
      const b = entry.blocks[k]
      if (b?.kind !== 'answer') return ''
      const t = state.value.transcript
      const at = t.indexOf(entry)
      const ask = [...t.slice(0, at < 0 ? t.length : at)].reverse().find(x => x.role === 'user')
      const d = sketch?.active() ? sketch.design() : design
      const idx = index.value
      const nameOf = (kind: 'm' | 'r', id: string) => {
        if (kind === 'r') {
          const r = idx?.relations.get(id)
          const n = (m: string) => sketch?.nameOf(m) ?? idx?.modules.get(m)?.name ?? m
          return r ? `${n(r.from)} → ${n(r.to)}` : id
        }
        return sketch?.nameOf(id) ?? idx?.modules.get(id)?.name ?? id
      }
      return answerCopyRef({
        project: project ?? '',
        context: d ? { kind: 'design', design: d } : null,
        question: ask?.role === 'user' ? ask.input.text : '',
        parts: b.parts,
        ...(b.options?.length ? { options: b.options } : {}),
        anchor: entry.anchor,
        nameOf,
      })
    },
    /** DL-59：对话标签上的一行「模型 · 强度」（某个模式的；取不到设置时为 null） */
    profile: (mode: DialogueMode) => (settings.value ? profileLabel(mode, settings.value) : null),
    stop: () => dispatch({ type: 'stop' }),
    dispose: unsubscribe,
  }
}

export type Dialogue = ReturnType<typeof createDialogue>
