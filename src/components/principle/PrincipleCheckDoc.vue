<script setup lang="ts">
/**
 * 原则类主语的「核对」（IA-91，高保真 ④；R3、M3、L1-4、R10、CL-7）：唯一来源 desk.todo 里的原则类件（一个种类，不另起「健康」），
 * 走 待修 / 待确认 分组与计数；「N 条结论无落点」进提示行（不计件）。主语是某条原则 / 结论 / 目标时只列与它相关的。
 * 每件有专属「依据 ›」（`t:` 锚点，EV-23）；「复制给智能体的指令」只放在待修组（R10）。只读、只发意图。
 */
import { computed, ref } from 'vue'
import { useDesk } from '@/state/inject'
import { isBadTodo, noLandingHint, principlesOfTodo } from '@/state/desk/browse/principles'
import type { TodoItem, TodoTarget } from '@/state/desk/browse/todo'
import { principleSubject } from './subject'
import './principle.css'

const desk = useDesk()
const P = desk.principles
const subject = computed(() => desk.subject.value)
const sub = computed(() => {
  const s = subject.value
  if (s?.kind !== 'principles') return principleSubject(P, s, desk.project)?.sub ?? ''
  const total = desk.todo.project.value?.count ?? 0
  const onMap = P.counted.value.filter(t => t.module).length
  const off = P.counted.value.length - onMap
  return `系统核对共 ${total} 件，其中原则类 ${P.counted.value.length} 件${off ? `（地图上 ${onMap} 件，另 ${off} 件在设计里）` : ''}`
})
const cdoc = computed(() => {
  const s = subject.value
  if (s?.kind !== 'conclusion') return null
  const r = P.conclusion(s.id)
  return r.status === 'ok' ? r.value : null
})
const scoped = computed<TodoItem[]>(() => {
  const s = subject.value
  const all = P.items.value
  if (!s || s.kind === 'principles') return all
  if (s.kind === 'principle') return all.filter(t => principlesOfTodo(t).includes(s.id))
  if (s.kind === 'goal') {
    const ps = new Set((P.doc.value?.principles ?? []).filter(p => p.for.includes(s.id)).map(p => p.id))
    return all.filter(t => principlesOfTodo(t).some(p => ps.has(p)))
  }
  if (s.kind === 'conclusion') return P.itemsOfConclusion(s.id, cdoc.value?.todo ?? [])
  return []
})
const fix = computed(() => scoped.value.filter(t => t.group === 'fix'))
const confirm = computed(() => scoped.value.filter(t => t.group === 'confirm'))
const unlanded = computed(() =>
  subject.value?.kind === 'principles' ? noLandingHint(P.items.value, P.doc.value?.hints?.noLanding ?? 0) : { count: 0, lines: [] },
)
const noLanding = computed(() => unlanded.value.count)
const unlandedOpen = ref(false)
const hints = computed(() => scoped.value.filter(t => t.group === 'hint' && (t.kind as string) !== 'principle.no-landing'))

function go(t: TodoTarget | null) {
  if (!t) return
  if (t.kind === 'subject') return desk.select(t.selection)
  if (t.kind === 'module') return desk.revealModule(t.id)
  if (t.kind === 'place') desk.goTo(t.level, { kind: 'pair', id: t.place })
  else desk.goTo(t.level, t.selection)
}
/** N1：行首写模块名（没有所属模块的写「系统」） */
const whoOf = (t: TodoItem) => (t.module ? (desk.index.value?.modules.get(t.module)?.name ?? t.module) : '系统')
const evidence = (t: TodoItem) => desk.basis.open(`t:${t.key}`)
const copied = ref('')
async function copyPrompt() {
  const lines = fix.value.map(t => `- ${t.conclusion ?? t.text}（依据 t:${t.key}）`)
  const text = `请按架构台的原则类核对修正描述（只改描述，不改结论；结论要变走设计）：\n${lines.join('\n')}`
  try {
    await navigator.clipboard.writeText(text)
    copied.value = '已复制'
  } catch {
    copied.value = '复制失败：请手动选中'
  }
}
</script>

<template>
  <div class="pp body principle-check" data-testid="principle-check" style="gap: 10px">
    <p class="subt" data-testid="principle-check-sub">
      {{ sub }}
      <button
        v-if="fix.length || confirm.length"
        class="link"
        data-testid="check-on-map"
        :aria-pressed="desk.state.value.plens === 'todo'"
        @click="desk.setPrincipleLens(desk.state.value.plens === 'todo' ? null : 'todo')"
      >
        {{ desk.state.value.plens === 'todo' ? '图上不再标出 ›' : '在图上标出 ›' }}
      </button>
    </p>
    <p v-if="P.status.value === 'empty' || P.status.value === 'error'" class="mut" data-testid="principle-check-none">
      原则类核对：—（{{ P.status.value === 'error' ? '取不到原则' : '没有链就查不了' }}，不写 0）
    </p>
    <template v-else>
      <div v-if="fix.length" class="grp" data-group="fix">
        <div class="gh">
          <span>待修</span><span>{{ fix.length }}</span>
        </div>
        <div v-for="t in fix" :key="t.key" class="it" :data-todo="t.key">
          <div class="r1">
            <span class="ic" :style="{ color: isBadTodo(t) ? '#B42323' : '#8A5608' }">{{ isBadTodo(t) ? '✕' : '⚠' }}</span
            ><span
              ><b class="who">{{ whoOf(t) }}</b> · {{ t.conclusion ?? t.text }}</span
            >
          </div>
          <div class="lk">
            <button v-if="t.target" class="link" @click="go(t.target)">在图上 ›</button>
            <button class="link" @click="evidence(t)">依据 ›</button>
          </div>
        </div>
        <div class="gf">
          <button class="btn" data-testid="copy-fix-prompt" @click="copyPrompt">复制给智能体的指令</button> <span class="mut">{{ copied }}</span>
        </div>
      </div>
      <div v-if="confirm.length" class="grp" data-group="confirm">
        <div class="gh">
          <span>待确认</span><span>{{ confirm.length }}</span>
        </div>
        <div v-for="t in confirm" :key="t.key" class="it" :data-todo="t.key">
          <div class="r1">
            <span
              ><b class="who">{{ whoOf(t) }}</b> · {{ t.conclusion ?? t.text }}</span
            >
          </div>
          <p v-if="t.detail" class="mut" data-testid="confirm-detail" style="margin: 2px 0 0; font-size: 12px">{{ t.detail }}</p>
          <div class="lk flat">
            <button v-if="t.target" class="link" @click="go(t.target)">去复核 ›</button>
            <button class="link" @click="evidence(t)">依据 ›</button>
          </div>
        </div>
      </div>
      <div v-if="noLanding || hints.length" class="grp" data-group="hint">
        <div class="gh"><span>提示（不计件）</span><span></span></div>
        <div v-if="noLanding" class="it">
          <div class="r1">
            <span>{{ noLanding }} 条结论还没有落到任何模块或规则，暂时没法核验</span>
          </div>
          <div v-if="unlanded.lines.length" class="lk flat">
            <button class="link" data-testid="unlanded-toggle" :aria-expanded="unlandedOpen" @click="unlandedOpen = !unlandedOpen">
              {{ unlandedOpen ? '收起' : '列出来 ▸' }}
            </button>
          </div>
          <ul v-if="unlandedOpen" class="unlanded" data-testid="unlanded-list" style="margin: 4px 0 0; padding-left: 18px; font-size: 12px">
            <li v-for="l in unlanded.lines" :key="l">{{ l }}</li>
          </ul>
        </div>
        <div v-for="t in hints" :key="t.key" class="it">
          <div class="r1">
            <span>{{ t.conclusion ?? t.text }}</span>
          </div>
        </div>
      </div>
      <p v-if="!fix.length && !confirm.length && !noLanding && !hints.length" class="empty" data-testid="principle-check-empty">没有原则类的待修与待确认</p>
    </template>
  </div>
</template>
