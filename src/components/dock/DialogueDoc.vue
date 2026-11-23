<script setup lang="ts">
/**
 * 对话标签（DA-1–DA-5、DA-7，第二十一轮波 1）：辅助栏的常驻「对话」。
 * 锚点条粘顶（下一句话带着哪个模块 / 哪一步）；转录里每条带当时的锚点、单击定位；问答卡的段落按 Markdown 渲染（DL-56），引用由架构台按 {模块, 字段} 填原文、
 * 折叠成一行「模块 · 字段」（模块名单击定位、「原文」展开），推断段在段首标「推断」；梳理卡与照片并排、四组、不确定标记；重讲的结果卡（落了 / 被拒的原因）；AI 回合中的状态提示与停止；
 * 输入框钉在底部：「只问」/「重讲」、贴图（粘贴或选文件）。只读对话会话、只发意图（desk.dialogue）。
 * 草图里（波 2，DA-6–DA-10）：「改 / 问」切换（「可改」/「只问」徽标）；AI 改完一轮出提议卡（动了哪几个号、牵动谁「按当前描述估」、撤回本轮）；
 * 改动没全落时回答之前标「未生效 / 部分生效」、提议卡放到回答前面（X30，第二十三轮补丁 C23）。
 * 梳理卡旁「按这张图起草」；问答卡「存为设计说明」。问答卡给了可画的方案时每个方案一个「画成设计稿」（DA-14、DL-58，第二十三轮）。
 * 输入框上方「模式」一行显示这个模式用的模型与推理强度，每条回答末尾小字写这一轮实际用的（DA-15、DL-59，第二十三轮）。
 * 机制图（波 4 T4.0，DL-40–DL-43）：回答里的图块由 DiagramBlock 内联显示（被拒的只出原因），存为设计说明时随文字一起存。
 * 第二十四轮 R9（DA-20–DA-24，ADR-0071，参照 Claude Code）：按轮分组，每轮一行摘要（问题 + 结果，与上下文包的最近几轮同源），最近 3 轮与本次打开后说的轮展开、
 * 其余折叠，页头「全部展开」；用户消息淡底贴右、宽随内容，锚点是气泡里一行小字；AI 回答是正文不套卡；提议、需要你做的事、没落、出错同一种紧凑卡，
 * 「部分生效」并进提议卡（不再在回答之前另起横条、卡片回到回答之后）；锚点从粘顶条改为输入框左上的「@ 模块」芯片；模式（当前版本上「问 ▾」）与模型
 * 进输入框页脚小字，贴图、发送 / 停止在框内。只改展示，不改协议与读法。
 * 第二十六轮（DL-98、DL-99，ADR-0088）：草图里人改了以后，输入框上方一条「你改了 N 处，会随下一句一起交给 AI · 查看」（本回合，与改动清单同一份）；
 * 发送时这些改动作为附件随那句发出（协调者附上），用户消息气泡里写「附：你改了 N 处 · …」。
 * 第二十七轮（ADR-0092，LY-36、DL-102–DL-105）：不再是资料标签，是视图区底部对话条（DialogueBar）的正文——收着时只有输入框（collapsed，转录不画），
 * 展开时转录 + 输入框；开始输入即请对话条展开（expand）。锚点芯片改为「关于：<主语> ✕」：✕ = 这一句不带主语（DL-102，主语换了或发出即复原）；
 * 「你改了 N 处 · 查看」打开侧栏「改动」页；回答里的引用带 data-ref-module——悬停在画布上描出它（统一悬停通道），单击选中。
 * 草图提示、AI 回合的只读锁与「停止」的规则一条不改（第二十六轮）。
 */
import { computed, nextTick, reactive, ref, watch } from 'vue'
import { useDesk } from '@/state/inject'
import { isUnreachable, openTurns, turnsOf, unreachableDetail, type CiteView, type DialogueEntry, type ImageAttachment } from '@/state/desk/dialogue'
import Markdown from '@/components/panel/Markdown.vue'
import { canDesignAt, openNewDesign } from '@/components/edit/designHere'
import DiagramBlock from './DiagramBlock.vue'
import ExplainerBlockCard from './ExplainerBlockCard.vue'
import ProposalCard from './ProposalCard.vue'
import CompactCard from './CompactCard.vue'
import HandoffCard from './HandoffCard.vue'
import RecordLines from './RecordLines.vue'
import { openSidePage, useSideNav } from '../shared/navTab'

const props = defineProps<{ /** LY-36：对话条收着——只画输入框 */ collapsed?: boolean }>()
const emit = defineEmits<{ expand: [] }>()
const sideNav = useSideNav()

// 呈现层只依赖视图状态层与类型契约（rules.yaml）：对话的块、锚点、引用的类型从会话条目推出，不直引模型层
type Anchor = DialogueEntry['anchor']
type AgentBlock = Extract<DialogueEntry, { role: 'agent' }>['blocks'][number]
type Citation = CiteView['cite']

const desk = useDesk()
const dlg = desk.dialogue
const s = computed(() => dlg.state.value)
const running = computed(() => s.value.run.status === 'running')
const isModule = computed(() => s.value.anchor.kind === 'module')
/** 草图画布里只有一个输入框（DL-72，模式由锁定决定）；当前版本上：「问 / 重讲」 */
const inSketch = computed(() => s.value.perspective === 'sketch')
/** DL-99：本回合人的改动（草图里；与改动清单、侧栏、标签同一份） */
const roundChanges = computed(() => (inSketch.value && desk.edit.active.value ? desk.edit.changes.roundChanges.value : []))
/** DL-98：附件的一句话——「你改了 N 处 · 路由同步换带、…」（换带写「模块名换带」，撤回写「撤回 #n」，其余用措辞） */
type Attachments = NonNullable<Extract<DialogueEntry, { role: 'user' }>['input']['attachments']>
function refPhrase(r: Attachments[number]): string {
  if (r.withdrawn) return `撤回 #${r.n}`
  if (r.kind === 'restratified') return `${r.summary.replace(/^换带 · /, '').split('：')[0]}换带`
  return r.summary
}
const attachText = (list: Attachments) => `附：你改了 ${list.length} 处 · ${list.map(refPhrase).join('、')}`
/** Q8：「查看」打开侧栏「改动」页（原「改动」资料标签） */
const showChanges = () => openSidePage(sideNav, desk, 'changes')
const mode = computed(() => (inSketch.value ? s.value.mode : isModule.value ? s.value.mode : 'ask'))
/** 当前版本上的模式（页脚「问 ▾」） */
const MODE_TEXT = { ask: '问', renarrate: '重讲', edit: '改' } as const
const modeMenu = ref(false)
function pickMode(m: 'ask' | 'renarrate') {
  dlg.dispatch({ type: 'setMode', mode: m })
  modeMenu.value = false
}
/** DL-59：当前模式用的模型与推理强度 */
const profile = computed(() => dlg.profile(mode.value))
/** DL-59：一轮回答实际用的模型与强度（短写；继承本机的强度不写） */
const usedText = (a: { model?: string; effort?: string } | undefined) => (a ? [a.model?.replace(/^claude-/, ''), a.effort].filter(Boolean).join(' · ') : '')
type Outcome = NonNullable<Extract<DialogueEntry, { role: 'agent' }>['outcome']>
const proposal = (o: Outcome | undefined) => (o && 'kind' in o && o.kind === 'proposal' ? o : null)
const renarrated = (o: Outcome | undefined) => (o && !('kind' in o) ? o : null)
/** DL-67：只写了设计记录的一轮 */
const recordOnly = (o: Outcome | undefined) => (o && 'kind' in o && o.kind === 'record' ? o.record : null)
/** DL-51：恢复的「改」一轮没有补记提议卡结果（收尾 S3 之前落盘的）、有改动块时的一句话 */
const restoredEdit = (e: Extract<DialogueEntry, { role: 'agent' }>): string | null => {
  if (e.outcome) return null
  const b = e.blocks.find(x => x.kind === 'edit')
  return b && b.kind === 'edit' ? (b.summary ?? '这一轮的改动') : null
}
const notesCount = (o: Outcome | undefined) => {
  const r = renarrated(o)
  return r?.applied ? r.notes.length : 0
}
const reasonsOf = (o: Outcome | undefined) => {
  const r = renarrated(o)
  return r && !r.applied ? r.reasons : []
}
/** DA-10：存为设计说明——问答卡的段落连同引用原文存成一份 Markdown */
const saved = ref<Record<string, string>>({})
async function saveNote(e: Extract<DialogueEntry, { role: 'agent' }>, k: number) {
  const b = e.blocks[k]
  if (b.kind !== 'answer') return
  const ask = [...s.value.transcript.slice(0, s.value.transcript.indexOf(e))].reverse().find(x => x.role === 'user')
  const title = (ask?.role === 'user' ? ask.input.text : '').trim().split('\n')[0].slice(0, 40) || '设计说明'
  const text = b.parts
    .map(
      p =>
        `${p.inferred ? '（推断）' : ''}${p.text}${citeViews(p.cites)
          .map(c => `\n> ${c.name}：${c.text}`)
          .join('')}`,
    )
    .join('\n\n')
  // DL-43：这条回答里通过检查的图块按次序接在正文后
  const withDiagrams = [text, ...dlg.diagramFences(e)].join('\n\n')
  const r = await desk.notes.save({ title, text: withDiagrams, ...(e.anchor.kind === 'module' ? { module: e.anchor.module } : {}) })
  saved.value = { ...saved.value, [`${e.id}:${k}`]: r.ok ? '已存为设计说明' : `没存成：${r.error}` }
}

/**
 * DA-14、DL-58：「画成设计稿」——草图里（未锁定）直接以「改」发出；当前版本上先「新建设计 / 加到进行中的设计」，进入草图后发出；
 * 别的版本（设计的展开轮、提交）上不给按钮
 */
const canDraw = computed(() => (inSketch.value ? !s.value.lock : !desk.version))
const drawNote = ref<Record<string, string>>({})
function draw(e: Extract<DialogueEntry, { role: 'agent' }>, k: number, n: number) {
  const r = dlg.draw(e.id, k, n)
  if (r.kind === 'design') openNewDesign(r.mount && canDesignAt(desk, r.mount) ? r.mount : undefined, r.text)
  drawNote.value = { ...drawNote.value, [`${e.id}:${k}`]: r.kind === 'refused' ? r.reason : '' }
}

const anchorLabel = (a: Anchor) => dlg.anchorText(a)
const ANCHOR_KIND: Record<Anchor['kind'], string> = {
  module: '模块',
  step: '步骤',
  system: '系统',
  relation: '关系',
  pair: '束',
  scenario: '场景',
  object: '对象',
  none: '系统',
}
const anchorKind = (a: Anchor) => ANCHOR_KIND[a.kind]

/** DA-2、F4：单击锚点定位——模块、关系、束在画布上选中；步骤打开场景并走到那一步；场景打开它；系统回根层 */
function locate(a: Anchor) {
  const idx = desk.index.value
  if (a.kind === 'module') desk.revealModule(a.module)
  else if (a.kind === 'step') {
    if (desk.playback.value?.scenarioId !== a.scenario) desk.openScenario(a.scenario)
    desk.seek(a.frame)
  } else if (a.kind === 'relation') desk.revealRelation(a.relation)
  else if (a.kind === 'pair' && a.level) desk.goTo(a.level, { kind: 'pair', id: `${a.from}=>${a.to}` })
  else if (a.kind === 'scenario') desk.openScenario(a.scenario)
  else if (a.kind === 'system' && idx) desk.goTo(idx.rootId, null)
}

/** DA-3：引用单击定位——题解打开题解，其余在画布上选中模块 */
function openCite(c: Citation) {
  if (c.field === 'explainer') desk.readExplainer(c.module)
  else if (c.field === 'relation' && c.relation) desk.revealRelation(c.relation)
  else desk.revealModule(c.module)
}
/** DL-56：展开了原文的引用（条目 : 块 : 段 : 第几条） */
const openCites = ref<Record<string, boolean>>({})
const toggleCite = (key: string) => (openCites.value = { ...openCites.value, [key]: !openCites.value[key] })
/** 引用的原文由架构台填（DL-13）；解析不了的不显示（DA-12） */
const citeViews = (list: Citation[] | undefined) => dlg.citeViews(list)

const digest = (b: AgentBlock) => dlg.digest(b)
/** DA-7：梳理卡旁边并排的照片 = 发问那一条贴的图 */
function photosBefore(i: number): ImageAttachment[] {
  for (let k = i - 1; k >= 0; k--) {
    const e = s.value.transcript[k]
    if (e.role === 'user') return e.input.images
  }
  return []
}
const hasDigest = (e: DialogueEntry) => e.role === 'agent' && e.blocks.some(b => b.kind === 'digest')

// ── 输入：草稿在会话里（停止时退回的排队输入也回到这里）；图片只在组件里，发出去才进会话 ──
const draft = computed({ get: () => s.value.draft, set: v => dlg.dispatch({ type: 'setDraft', text: v }) })
const images = ref<ImageAttachment[]>([])
const fileInput = ref<HTMLInputElement | null>(null)
const readImage = (f: File) =>
  new Promise<ImageAttachment>((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve({ name: f.name || 'image.png', type: f.type, dataUrl: String(r.result) })
    r.onerror = () => reject(r.error)
    r.readAsDataURL(f)
  })
async function addFiles(list: FileList | File[] | null) {
  const files = [...(list ?? [])].filter(f => f.type.startsWith('image/')).slice(0, 4 - images.value.length)
  images.value = [...images.value, ...(await Promise.all(files.map(readImage)))]
}
function onPaste(e: ClipboardEvent) {
  const files = [...(e.clipboardData?.files ?? [])].filter(f => f.type.startsWith('image/'))
  if (!files.length) return
  e.preventDefault()
  void addFiles(files)
}
const canSend = computed(() => !!draft.value.trim() || images.value.length > 0)
function send() {
  const text = draft.value
  if (!canSend.value) return
  dlg.send({ text, mode: mode.value, images: images.value })
  images.value = []
}
/** LY-36：开始输入即展开（收着时） */
function onInput() {
  if (props.collapsed) emit('expand')
}
/** DL-102：主语芯片——草图里锚点由当前张兜底，不能去掉 */
const unanchored = computed(() => !!s.value.unanchored && !inSketch.value)
const chipRemovable = computed(() => !inSketch.value && s.value.anchor.kind !== 'none')
/** 审核 S18、F4：芯片写锚点——锚点跟着视图区的主语（系统、层次、束、关系、场景…），发出时真的交给 AI；只有真的没有主语时写「没有选中」 */
const chipText = computed(() => anchorLabel(s.value.anchor))
const chipTitle = computed(() =>
  s.value.anchor.kind === 'none'
    ? '没有主语：这一句按整个系统问'
    : `下一句话挂在${anchorKind(s.value.anchor)}「${chipText.value}」上，连同它的上下文交给 AI；在画布上换选中即换。单击定位`,
)
const placeholder = computed(() =>
  s.value.run.status === 'running'
    ? 'AI 回合中…'
    : mode.value === 'edit'
      ? '让 AI 改这张草图…（Enter 发送，「撤回 #3」也行，可粘贴白板照片）'
      : mode.value === 'renarrate'
        ? '说说这张图 / 这段讲法要怎么改…'
        : s.value.transcript.length
          ? '继续问…'
          : '问一问，或让 AI 改…',
)
function onKey(e: KeyboardEvent) {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
    e.preventDefault()
    send()
  }
}

// 新条目或流式片段到了，转录滚到底
const log = ref<HTMLElement | null>(null)
watch(
  () => [s.value.transcript.length, s.value.run.status === 'running' ? s.value.run.live.length : -1],
  () => void nextTick(() => log.value && (log.value.scrollTop = log.value.scrollHeight)),
)
/** DA-12：没收下的块按它自称的种类说一句（读不出种类的是不是协议的一行） */
const INVALID_TEXT: Record<string, string> = {
  answer: '这段回答没显示出来',
  diagram: '这张图没画出来',
  digest: '这张梳理卡没显示出来',
  edit: '这个改动块没落到草图上',
  renarrate: '重讲块不合法',
  handoff: '「需要你做的事」没显示出来',
  explainer: '图解没写成',
  '': '有一行不是协议，已丢',
}

// ── DA-20–DA-22：按轮分组与折叠（人单击折叠行后以人的为准）──
const turns = computed(() => {
  const list = turnsOf(s.value.transcript)
  const open = openTurns(list)
  return list.map((t, k) => ({
    ...t,
    key: s.value.transcript[t.start].id,
    auto: open[k],
    entries: s.value.transcript.slice(t.start, t.end).map((e, j) => ({ e, i: t.start + j })),
  }))
})
const userOpen = reactive<Record<string, boolean>>({})
const isOpen = (t: { key: string; auto: boolean }) => userOpen[t.key] ?? t.auto
const folded = computed(() => turns.value.filter(t => !isOpen(t)).length)
const anyAutoFolded = computed(() => turns.value.some(t => !t.auto))
function toggleAll() {
  const open = folded.value > 0
  for (const t of turns.value) userOpen[t.key] = open || t.auto
}
/** 这一轮改动块的一句话（提议卡的结论行） */
const editSummary = (e: Extract<DialogueEntry, { role: 'agent' }>) => {
  const b = e.blocks.find(x => x.kind === 'edit')
  return b && b.kind === 'edit' ? b.summary : undefined
}
/** 出错卡的「重发」：把这一轮用户的那句话（与图）再发一次 */
function resend(start: number) {
  const u = s.value.transcript[start]
  if (u?.role === 'user') dlg.send({ text: u.input.text, mode: u.input.mode, images: u.input.images })
}
const STOP_TEXT = { stopped: '已停止：这一轮什么都没落', timeout: '超时，视同停止：这一轮什么都没落' }
</script>

<template>
  <div class="dialogue" data-testid="dialogue">
    <div v-if="!collapsed" ref="log" class="log" data-testid="dialogue-log">
      <!-- DA-22：有折叠的旧轮时，页头「全部展开」 -->
      <p v-if="anyAutoFolded" class="log-head">
        <button class="link" data-testid="expand-all" @click="toggleAll">{{ folded ? `全部展开（${folded} 轮折叠）` : '收起旧轮' }}</button>
      </p>
      <p v-if="!s.transcript.length && !running" class="empty">
        问这个系统：为什么这样分、改它牵动谁、这条线为什么是通知……答案引用描述原文，单击定位。<br />对题解不满意，在下面「问 ▾」里切到「重讲」说怎么讲。
      </p>
      <section v-for="t in turns" :key="t.key" class="turn" :class="{ collapsed: !isOpen(t) }" data-testid="turn" :data-open="isOpen(t)">
        <!-- DA-21：每轮一行摘要（问题首句 + 结果） -->
        <button class="fold" data-testid="turn-fold" :aria-expanded="isOpen(t)" @click="userOpen[t.key] = !isOpen(t)">
          <span class="caret">{{ isOpen(t) ? '▾' : '▸' }}</span>
          <span class="q">{{ t.question || '（从设计恢复的一轮）' }}</span>
          <span class="r" :class="t.tone" data-testid="turn-result">{{ t.result }}</span>
        </button>
        <template v-if="isOpen(t)">
          <template v-for="{ e, i } in t.entries" :key="e.id">
            <div v-if="e.role === 'user'" class="msg user" data-testid="msg-user">
              <button class="at" :title="`当时的锚点：${anchorLabel(e.anchor)}，单击定位`" @click="locate(e.anchor)">@ {{ anchorLabel(e.anchor) }}</button>
              <p class="text">{{ e.input.text }}</p>
              <span
                v-if="e.input.attachments?.length"
                class="attach"
                data-testid="msg-attachments"
                :title="e.input.attachments.map(r => `#${r.n} ${r.summary}`).join('\n')"
                >{{ attachText(e.input.attachments) }}</span
              >
              <div v-if="e.input.images.length && !hasDigest(s.transcript[i + 1] ?? e)" class="thumbs">
                <img v-for="(img, k) in e.input.images" :key="k" :src="img.dataUrl" :alt="img.name" />
              </div>
            </div>
            <div v-else-if="e.role === 'agent'" class="msg agent" data-testid="msg-agent">
              <template v-for="(b, k) in e.blocks" :key="k">
                <!-- DA-3：问答——正文直接排，不套卡 -->
                <div v-if="b.kind === 'answer'" class="answer" data-testid="answer-card">
                  <!-- DL-56：段落按 Markdown 渲染；「推断」是段首的小标签；引用折叠成一行「模块 · 字段」，点开看原文 -->
                  <div v-for="(p, j) in b.parts" :key="j" class="part" :class="{ inferred: p.inferred }" data-testid="answer-part">
                    <div class="part-body">
                      <span v-if="p.inferred" class="tag infer" data-testid="inferred" title="AI 推断，不是描述原文">推断</span>
                      <Markdown class="part-text" :text="p.text" />
                    </div>
                    <ul v-if="citeViews(p.cites).length" class="cites">
                      <li v-for="(cv, n) in citeViews(p.cites)" :key="n" class="cite-row">
                        <span class="muted">依据 </span>
                        <button
                          class="cite"
                          data-testid="cite"
                          :data-module="cv.module"
                          :data-ref-module="cv.relation ? undefined : cv.module"
                          :data-ref-relation="cv.relation"
                          :title="`${cv.name} · 悬停在画布上描出，单击选中`"
                          @click="openCite(cv.cite)"
                        >
                          {{ cv.name }}
                        </button>
                        <span class="muted"> · {{ cv.label }} · </span>
                        <button
                          class="link cite-toggle"
                          data-testid="cite-toggle"
                          :aria-expanded="!!openCites[`${e.id}:${k}:${j}:${n}`]"
                          @click="toggleCite(`${e.id}:${k}:${j}:${n}`)"
                        >
                          {{ openCites[`${e.id}:${k}:${j}:${n}`] ? '收起' : '原文' }}
                        </button>
                        <blockquote v-if="openCites[`${e.id}:${k}:${j}:${n}`]" class="cite-text" data-testid="cite-text">{{ cv.text }}</blockquote>
                      </li>
                    </ul>
                  </div>
                  <!-- DA-14、DL-58：方案逐条成行，每行一个「画成设计稿」 -->
                  <div v-if="b.options?.length" class="opts" data-testid="answer-options">
                    <div v-for="(o, n) in b.options" :key="n" class="opt" data-testid="answer-option">
                      <span class="n">{{ n + 1 }}</span>
                      <span class="b"
                        ><b>{{ o.label }}</b
                        >{{ o.plan }}</span
                      >
                      <button
                        v-if="canDraw"
                        class="draw"
                        data-testid="draw-option"
                        :title="`画成设计稿：${o.plan}`"
                        :disabled="running && !inSketch"
                        @click="draw(e, k, n)"
                      >
                        画成设计稿
                      </button>
                    </div>
                    <span v-if="drawNote[`${e.id}:${k}`]" class="muted small">{{ drawNote[`${e.id}:${k}`] }}</span>
                  </div>
                  <p v-if="inSketch && desk.notes.design" class="card-actions">
                    <span v-if="saved[`${e.id}:${k}`]" class="muted" data-testid="note-saved">{{ saved[`${e.id}:${k}`] }}</span>
                    <button v-else class="link" data-testid="save-note" title="存为设计说明：挂在设计下，标「目标态 · 未实现」" @click="saveNote(e, k)">
                      存为设计说明 ›
                    </button>
                  </p>
                </div>
                <!-- DL-75：读不了的问答卡按原文当 Markdown 显示、不折叠 -->
                <div v-else-if="b.kind === 'invalid' && b.of === 'answer'" class="answer fallback" data-testid="answer-fallback">
                  <p class="muted small">这段回答的格式没读懂，按原文显示</p>
                  <Markdown class="part-text" :text="dlg.answerFallback(b.raw)" />
                </div>
                <!-- DA-12：没收下的一块（或不是协议的一行）——原位一行说明，原文可展开 -->
                <div v-else-if="b.kind === 'invalid'" class="invalid" data-testid="block-invalid" :data-of="b.of ?? ''">
                  {{ INVALID_TEXT[b.of ?? ''] ?? INVALID_TEXT[''] }}<span class="muted">：{{ b.error }}</span>
                  <details class="raw" data-testid="block-raw">
                    <summary>看原文</summary>
                    <pre>{{ b.raw }}</pre>
                  </details>
                </div>
                <!-- DL-42：机制图（被拒的只出原因，文字照常） -->
                <DiagramBlock v-else-if="b.kind === 'diagram' && dlg.diagram(e, k)" :view="dlg.diagram(e, k)!" :anchor="e.anchor" />
                <!-- DL-84（R1）：图解块——写没写进设计，「打开」 -->
                <ExplainerBlockCard v-else-if="b.kind === 'explainer'" :target="b.target" :turn="e.turn" :k="k" />
                <!-- DA-7：梳理卡与照片并排 -->
                <div v-else-if="b.kind === 'digest' && digest(b)" class="digest-row" data-testid="digest">
                  <div v-if="photosBefore(i).length" class="photos">
                    <img v-for="(img, n) in photosBefore(i)" :key="n" :src="img.dataUrl" :alt="img.name" data-testid="digest-photo" />
                  </div>
                  <div class="card digest">
                    <p class="head">
                      梳理卡 · {{ digest(b)!.total }} 项<template v-if="digest(b)!.uncertain"> · {{ digest(b)!.uncertain }} 项不确定</template>
                    </p>
                    <section v-for="g in digest(b)!.groups" :key="g.key" class="grp" :data-group="g.key">
                      <h4 :title="g.hint">
                        {{ g.title }} <span class="n">{{ g.items.length }}</span>
                      </h4>
                      <ul>
                        <li v-for="(it, n) in g.items" :key="n">
                          {{ it.label }}
                          <template v-if="it.modules.length"
                            >→
                            <template v-for="m in it.modules" :key="m.id"
                              ><button v-if="m.known" class="link" :data-ref-module="m.id" @click="desk.revealModule(m.id)">{{ m.name }}</button
                              ><span v-else class="muted">{{ m.id }}</span>
                            </template></template
                          >
                          <span v-if="it.note" class="muted">· {{ it.note }}</span>
                          <span v-if="it.uncertain" class="tag unsure" data-testid="uncertain">不确定</span>
                        </li>
                      </ul>
                    </section>
                    <p v-if="inSketch" class="card-actions">
                      <button
                        class="link"
                        data-testid="draft-from-digest"
                        :disabled="running"
                        title="按这张图起草：一键变成一轮提议，可撤回"
                        @click="dlg.draftFromDigest(e.id)"
                      >
                        按这张图起草 ›
                      </button>
                    </p>
                  </div>
                </div>
              </template>
              <!-- DL-63（ADR-0066）：交给人的待办，在提议卡之前 -->
              <template v-for="(b, k) in e.blocks" :key="`h${k}`"><HandoffCard v-if="b.kind === 'handoff'" :block="b" /></template>
              <!-- DA-8、DA-24：提议卡在回答之后；部分生效与没落写进卡里 -->
              <ProposalCard v-if="proposal(e.outcome)" :outcome="proposal(e.outcome)!" :busy="running" :restored="!!e.restored" :summary="editSummary(e)" />
              <!-- DL-67：只写了设计记录的一轮 -->
              <RecordLines v-else-if="recordOnly(e.outcome)" :record="recordOnly(e.outcome)!" alone />
              <!-- DL-51：从设计目录恢复的「改」一轮没有补记提议卡结果时（收尾 S3 之前落盘的）——只给一句话，号与撤回看「改动」页签 -->
              <p v-else-if="restoredEdit(e)" class="restored" data-testid="restored-edit">
                改动（已随设计保存）· {{ restoredEdit(e) }} <span class="muted">· 号与撤回见「改动」页签</span>
              </p>
              <!-- DA-4：重讲的结果 -->
              <div v-else-if="renarrated(e.outcome)" class="outcome" :class="{ rejected: !renarrated(e.outcome)!.applied }" data-testid="renarrate-outcome">
                <template v-if="renarrated(e.outcome)!.applied">
                  题解已按要求重讲，依据已盖 · 讲法要求 {{ notesCount(e.outcome) }} 条
                  <button v-if="e.anchor.kind === 'module'" class="link" @click="desk.readExplainer(e.anchor.module)">看题解 ›</button>
                </template>
                <template v-else>
                  重讲被拒，什么都没写：
                  <ul>
                    <li v-for="(r, n) in reasonsOf(e.outcome)" :key="n">{{ r }}</li>
                  </ul>
                </template>
              </div>
              <p v-if="!e.blocks.length && e.text" class="text plain">{{ e.text }}</p>
              <p v-if="usedText(e.agent)" class="used muted" data-testid="agent-used">{{ usedText(e.agent) }}</p>
            </div>
            <!-- DA-23：出错——紧凑卡，结论说人话，原始报错收进「原文」，卡头右侧「重发」 -->
            <CompactCard
              v-else-if="e.role === 'error'"
              kind="error"
              label="出错"
              class="msg error"
              data-testid="msg-error"
              :data-unreachable="isUnreachable(e.message) || undefined"
            >
              <template v-if="isUnreachable(e.message)">架构台服务没在运行（端口连不上），这一轮没有发出去；在终端重启服务后点「重发」。</template>
              <template v-else>这一轮出错，什么都没落；会话与描述不受影响，可以重发。</template>
              <template #act>
                <button class="linkbtn" data-testid="dialogue-resend" :disabled="s.transcript[t.start]?.role !== 'user'" @click="resend(t.start)">重发</button>
              </template>
              <template #body>
                <details>
                  <summary>原文</summary>
                  <pre>{{ unreachableDetail(e.message) }}</pre>
                </details>
              </template>
            </CompactCard>
            <div v-else class="msg stopped" data-testid="msg-stopped">{{ STOP_TEXT[e.reason] }}</div>
          </template>
        </template>
      </section>
      <div v-if="s.run.status === 'running'" class="msg live" data-testid="msg-live">
        <span class="spin" aria-hidden="true" />AI 正在{{ s.run.mode === 'renarrate' ? '重讲' : s.run.mode === 'edit' ? '处理' : '回答' }}…
        <span v-if="s.queue.length" class="muted">（排队 {{ s.queue.length }} 条）</span>
        <p v-if="s.run.live" class="text plain">{{ s.run.live }}</p>
      </div>
    </div>

    <!-- DA-1：输入区钉在底部；锚点芯片在框内左上，贴图、发送在框内，模式与模型在页脚小字 -->
    <footer class="composer" @paste="onPaste">
      <!-- DL-98：人改了（含撤回）以后的提示条；AI 回合中不出（改动已交出或清单只读） -->
      <div v-if="roundChanges.length && s.run.status !== 'running'" class="handoff-hint" data-testid="handoff-hint">
        <span>你改了 {{ roundChanges.length }} 处，会随下一句一起交给 AI</span>
        <button class="link" data-testid="handoff-view" @click="showChanges">查看</button>
      </div>
      <div class="box">
        <div v-if="images.length" class="ctx">
          <span class="pending">
            <span v-for="(img, k) in images" :key="k" class="pimg">
              <img :src="img.dataUrl" :alt="img.name" /><button class="x" :aria-label="`去掉 ${img.name}`" @click="images.splice(k, 1)">×</button>
            </span>
          </span>
        </div>
        <textarea v-model="draft" :rows="collapsed ? 1 : 2" :placeholder="placeholder" aria-label="对话输入" @keydown="onKey" @input="onInput" />
        <div class="foot">
          <!-- DA-2、DL-102：主语芯片「关于：<主语> ✕」——下一句话挂在谁身上；单击定位，✕ 这一句不带主语 -->
          <span v-if="!unanchored" class="anchor-chip" data-testid="anchor-chip" :data-anchor-kind="s.anchor.kind">
            <button class="t" :title="chipTitle" :disabled="s.anchor.kind === 'none'" @click="locate(s.anchor)">
              <span class="k">关于：</span>{{ chipText }}
            </button>
            <button
              v-if="chipRemovable"
              class="x"
              data-testid="anchor-off"
              title="这一句不带主语（发出或换了选中后复原）"
              aria-label="这一句不带主语"
              @click="dlg.dispatch({ type: 'setUnanchored', on: true })"
            >
              ✕
            </button>
          </span>
          <button
            v-else
            class="anchor-chip off"
            data-testid="anchor-chip"
            data-anchor-kind="off"
            title="这一句不带主语；单击恢复"
            @click="dlg.dispatch({ type: 'setUnanchored', on: false })"
          >
            不带主语 · 恢复「{{ chipText }}」
          </button>
          <!-- DL-72：草图里「改 / 问」合一，没有模式；当前版本上「问 ▾」 -->
          <span v-if="!inSketch" class="modewrap">
            <button
              class="modepick"
              data-testid="mode-pick"
              :aria-expanded="modeMenu"
              aria-haspopup="menu"
              title="切换：问 / 重讲（重讲只动讲法不动事实）"
              @click="modeMenu = !modeMenu"
            >
              {{ MODE_TEXT[mode] }} ▾
            </button>
            <span v-if="modeMenu" class="menu" role="menu">
              <button role="menuitemradio" :aria-checked="mode === 'ask'" @click="pickMode('ask')">问</button>
              <button
                role="menuitemradio"
                :aria-checked="mode === 'renarrate'"
                :disabled="!isModule"
                :title="isModule ? '重讲：按你的意见重新生成这个模块的题解（只动讲法不动事实）' : '重讲要先选中一个模块'"
                @click="pickMode('renarrate')"
              >
                重讲
              </button>
            </span>
            <span v-if="!collapsed && profile" class="dotsep">·</span>
          </span>
          <!-- DA-15、DL-59：这个模式用的模型与推理强度 -->
          <span v-if="profile && !collapsed" class="profile" data-testid="agent-profile" :title="profile.title">{{ profile.text }}</span>
          <!-- DL-34：设计已认可 / 已实现 / 已放弃时只能问 -->
          <span v-if="inSketch && s.lock" class="lock-note" data-testid="dialogue-lock">{{ s.lock }}</span>
          <span class="sp" />
          <button class="ibtn" title="贴图：选择图片文件" aria-label="贴图" @click="fileInput?.click()">⎙</button>
          <input
            ref="fileInput"
            type="file"
            accept="image/*"
            multiple
            hidden
            data-testid="dialogue-file"
            @change="addFiles(($event.target as HTMLInputElement).files)"
          />
          <button v-if="running" class="send stop" data-testid="dialogue-stop" title="停止：终止这一轮，什么都不落" aria-label="停止" @click="dlg.stop()">
            ■
          </button>
          <button
            v-if="!running || canSend"
            class="send"
            data-testid="dialogue-send"
            :disabled="!canSend"
            :title="running ? '排队：这一轮说完再发' : '发送（Enter）'"
            :aria-label="running ? '排队' : '发送'"
            @click="send"
          >
            ↑
          </button>
        </div>
      </div>
    </footer>
  </div>
</template>

<style scoped>
.dialogue {
  flex: 1 1 auto;
  min-height: 0;
  display: flex;
  flex-direction: column;
  font-size: 13px;
}

.log {
  flex: 1 1 auto;
  min-height: 0;
  overflow: auto;
  padding: 10px 14px 16px;
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.log-head {
  margin: 0 0 -6px;
  text-align: right;
  font-size: 11.5px;
}

.log-head .link {
  color: var(--text-3);
}

.empty {
  margin: 20px 4px;
  color: var(--text-3);
  font-size: 12.5px;
  line-height: 1.7;
}

.muted {
  color: var(--text-3);
}

.small {
  font-size: 11.5px;
}

/* ── 轮 ── */
.turn {
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-width: 0;
}

.turn.collapsed {
  gap: 0;
}

.fold {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  margin: -3px -6px -4px;
  padding: 3px 6px;
  font: inherit;
  font-size: 12px;
  color: var(--text-3);
  text-align: left;
  background: none;
  border: 0;
  border-radius: 6px;
  cursor: pointer;
}

.turn.collapsed .fold {
  margin-bottom: -10px;
}

.fold:hover {
  color: var(--text-2);
  background: var(--surface-2);
}

.fold .caret {
  flex: none;
  width: 10px;
  font-size: 10px;
}

.fold .q {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  color: var(--text-2);
  white-space: nowrap;
  text-overflow: ellipsis;
}

.fold .r {
  flex: none;
  font-size: 11.5px;
}

.fold .r.ok {
  color: var(--diff-added, var(--accent));
}

.fold .r.warn {
  color: var(--warning);
}

.fold .r.err {
  color: var(--danger);
}

/* ── 用户消息：淡底、贴右、宽随内容 ── */
.msg .text {
  margin: 0;
  white-space: pre-wrap;
}

.msg.user {
  align-self: flex-end;
  max-width: 85%;
  padding: 6px 11px;
  line-height: 1.55;
  overflow-wrap: anywhere;
  background: var(--surface-2);
  border-radius: 12px;
}

.msg .at {
  display: block;
  margin-bottom: 1px;
  padding: 0;
  font: inherit;
  font-size: 11.5px;
  color: var(--text-3);
  text-align: left;
  background: none;
  border: 0;
  cursor: pointer;
}

.msg .at:hover {
  color: var(--accent);
}

/* ── AI 回答：正文，不套卡 ── */
.msg.agent {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
  line-height: 1.65;
}

.tag {
  display: inline-block;
  margin: 0 6px 0 0;
  padding: 0 5px;
  font-size: 10.5px;
  line-height: 16px;
  color: var(--text-3);
  border: 1px solid var(--border);
  border-radius: 4px;
}

.tag.unsure {
  color: var(--warning);
  background: var(--warning-soft);
  border-color: transparent;
}

.card {
  padding: 8px 10px;
  background: var(--surface);
  border: 1px solid var(--card-border, var(--border));
  border-radius: 10px;
}

.part {
  margin: 0 0 6px;
}

.part-body {
  display: flex;
  gap: 6px;
  align-items: baseline;
}

.part-body .tag {
  flex: none;
}

.part-text {
  flex: 1 1 auto;
  min-width: 0;
}

.part-text :deep(h1),
.part-text :deep(h2),
.part-text :deep(h3),
.part-text :deep(h4) {
  margin: 0.5em 0 0.2em;
  font-size: 13px;
  font-weight: 600;
}

.cites {
  margin: 2px 0 0;
  padding: 0;
  list-style: none;
  font-size: 11.5px;
}

.cite-row {
  padding: 1px 0;
}

.cite {
  padding: 0;
  font: inherit;
  color: var(--accent);
  background: none;
  border: none;
  cursor: pointer;
}

.cite:hover {
  text-decoration: underline;
}

.cite-toggle {
  font-size: 11.5px;
  color: var(--text-3);
}

.cite-text {
  margin: 2px 0 4px;
  padding: 4px 8px;
  font-size: 12px;
  color: var(--text-2);
  white-space: pre-wrap;
  border-left: 2px solid var(--border-strong, var(--border));
}

.opts {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.opt {
  display: grid;
  grid-template-columns: 22px minmax(0, 1fr) auto;
  gap: 2px 8px;
  align-items: start;
  padding: 8px 10px;
  border: 1px solid var(--card-border, var(--border));
  border-radius: 10px;
}

.opt .n {
  font-weight: 600;
  color: var(--text-3);
  font-variant-numeric: tabular-nums;
}

.opt .b {
  min-width: 0;
}

.opt .b b {
  display: block;
}

.opt .draw {
  padding: 1px 9px;
  font: inherit;
  font-size: 11.5px;
  line-height: 18px;
  color: var(--text-2);
  white-space: nowrap;
  background: none;
  border: 1px solid var(--border);
  border-radius: 7px;
  cursor: pointer;
}

.opt .draw:hover {
  color: var(--accent);
  border-color: var(--accent);
}

.opt .draw:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.card-actions {
  margin: 2px 0 0;
  display: flex;
  gap: 10px;
  align-items: center;
  font-size: 12px;
}

.invalid {
  font-size: 12px;
  color: var(--text-2);
}

.invalid pre {
  white-space: pre-wrap;
  font-size: 11px;
}

.digest-row {
  display: grid;
  grid-template-columns: minmax(0, 2fr) minmax(0, 3fr);
  gap: 8px;
  align-items: start;
}

.photos img,
.thumbs img,
.pimg img {
  display: block;
  max-width: 100%;
  border-radius: 6px;
  border: 1px solid var(--border);
}

.thumbs {
  display: flex;
  gap: 4px;
  margin-top: 4px;
}

.thumbs img {
  max-height: 80px;
}

.digest .head {
  margin: 0 0 4px;
  font-weight: 600;
}

.grp h4 {
  margin: 6px 0 2px;
  font-size: 12px;
}

.grp .n {
  color: var(--text-3);
  font-weight: 400;
}

.grp ul {
  margin: 0;
  padding-left: 16px;
}

.restored {
  margin: 0;
  font-size: 12px;
}

.outcome {
  font-size: 12.5px;
}

.outcome.rejected {
  color: var(--warning);
}

.msg.stopped {
  color: var(--text-3);
  font-size: 12px;
}

.msg.live {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  color: var(--text-3);
  font-size: 12px;
}

.msg.live .text {
  flex-basis: 100%;
  color: var(--text-2);
}

.spin {
  display: inline-block;
  width: 12px;
  height: 12px;
  border-radius: 50%;
  border: 2px solid var(--border);
  border-top-color: var(--accent);
  animation: spin 0.8s linear infinite;
}

@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}

@media (prefers-reduced-motion: reduce) {
  .spin {
    animation: none;
  }
}

.used {
  margin: 0;
  font-size: 10.5px;
  text-align: right;
}

/* ── 输入区 ── */
.composer {
  flex: none;
  padding: 8px 12px 12px;
}

/* DL-98：样式取原型 15 号（SketchAI）输入框上方一条与 16 号气泡附件 */
.handoff-hint {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 6px;
  padding: 6px 10px;
  font-size: 12px;
  color: #3d2a73;
  background: #f3edfb;
  border: 1px solid #d9cdf2;
  border-radius: 8px;
}

.handoff-hint .link {
  padding: 0;
  font: inherit;
  color: #5b3fa8;
  background: none;
  border: 0;
  cursor: pointer;
}

.msg .attach {
  display: inline-block;
  margin-top: 6px;
  padding: 2px 7px;
  font-size: 11px;
  color: #3d2a73;
  background: #f3edfb;
  border-radius: 5px;
}

.box {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 6px 8px 6px 10px;
  background: var(--surface);
  border: 1px solid var(--border-strong, var(--border));
  border-radius: 12px;
}

.box:focus-within {
  border-color: var(--accent);
  box-shadow: 0 0 0 3px var(--accent-soft);
}

.ctx {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}

/* DL-102：主语芯片「关于：<主语> ✕」（原型 1、2 号：输入框左下，细框灰底） */
.anchor-chip {
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  gap: 2px;
  min-width: 48px;
  max-width: 55%;
  padding: 0 4px 0 7px;
  overflow: hidden;
  font: inherit;
  font-size: 12px;
  line-height: 22px;
  color: var(--text);
  white-space: nowrap;
  background: var(--surface-2);
  border: 1px solid var(--border);
  border-radius: 6px;
}

.anchor-chip .t {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  padding: 0;
  font: inherit;
  color: inherit;
  background: none;
  border: 0;
  cursor: pointer;
}

.anchor-chip .t:disabled {
  color: var(--text-3);
  cursor: default;
}

.anchor-chip .k {
  color: var(--text-2);
}

.anchor-chip .x {
  flex: none;
  padding: 0 3px;
  font-size: 11px;
  color: var(--text-2);
  background: none;
  border: 0;
  cursor: pointer;
}

.anchor-chip.off {
  padding: 0 7px;
  color: var(--text-3);
  border-style: dashed;
  cursor: pointer;
}

.pending {
  display: inline-flex;
  gap: 6px;
}

.pimg {
  position: relative;
}

.pimg img {
  height: 40px;
}

.pimg .x {
  position: absolute;
  top: -6px;
  right: -6px;
  width: 18px;
  height: 18px;
  padding: 0;
  font-size: 11px;
  line-height: 1;
  border-radius: 50%;
}

.box textarea {
  min-height: 24px;
  max-height: 160px;
  padding: 2px 0;
  font: inherit;
  font-size: 13px;
  line-height: 1.55;
  color: var(--text);
  background: none;
  border: 0;
  outline: 0;
  resize: none;
}

.box textarea::placeholder {
  color: var(--text-3);
}

.foot {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  font-size: 11.5px;
  color: var(--text-3);
}

.sp {
  flex: 1;
}

.modewrap {
  position: relative;
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.modepick {
  white-space: nowrap;
  padding: 0 2px;
  font: inherit;
  color: var(--text-2);
  background: none;
  border: 0;
  border-radius: 4px;
  cursor: pointer;
}

.modepick:hover {
  color: var(--accent);
}

.menu {
  position: absolute;
  bottom: 100%;
  left: 0;
  z-index: 2;
  display: flex;
  flex-direction: column;
  margin-bottom: 4px;
  padding: 3px;
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 8px;
  box-shadow: var(--card-shadow, none);
}

.menu button {
  padding: 2px 12px;
  font: inherit;
  font-size: 12px;
  text-align: left;
  background: none;
  border: 0;
  border-radius: 5px;
  cursor: pointer;
}

.menu button[aria-checked='true'] {
  font-weight: 600;
  color: var(--accent);
}

.menu button:hover:not(:disabled) {
  background: var(--surface-2);
}

.profile {
  flex: 0 1 auto;
  min-width: 0;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}

.lock-note::before {
  content: '· ';
}

.ibtn {
  display: grid;
  place-items: center;
  width: 26px;
  height: 26px;
  padding: 0;
  color: var(--text-3);
  background: none;
  border: 0;
  border-radius: 6px;
  cursor: pointer;
}

.ibtn:hover {
  color: var(--text);
  background: var(--surface-2);
}

.send {
  display: grid;
  place-items: center;
  width: 28px;
  height: 28px;
  padding: 0;
  font-size: 14px;
  color: #fff;
  background: var(--accent);
  border: 0;
  border-radius: 8px;
  cursor: pointer;
}

.send:disabled {
  color: var(--text-3);
  background: var(--surface-3, var(--surface-2));
  cursor: default;
}

.send.stop {
  font-size: 11px;
  color: var(--surface);
  background: var(--text);
}
</style>
