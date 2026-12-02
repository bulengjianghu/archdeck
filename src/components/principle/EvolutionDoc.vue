<script setup lang="ts">
/**
 * 视图区「履历」（IA-90，高保真 ⑤a；R7、E2、E3、L1-6）：主语的演化——事件 + 一句人话，最新在上，主题用小标签、可筛选（取代泳道）。
 * 只列改变了结论的事件（设计、动过 principles/ 的提交、tag）。悬停一个事件：地图上它改过的模块亮外光晕（不改主语）；
 * 单击设计事件 = 主语换成这次设计（M7，⑤b）；「和这时比 ›」= 以这个事件之前为对比基线（E1、R1）。
 * 内容是 `arch history [<锚点>] [--theme]` 的同一份。
 */
import { computed, ref } from 'vue'
import { useDesk } from '@/state/inject'
import { baseBefore, shortDate, type HistoryEventRow } from '@/state/desk/browse/principles'
import { principleSubject } from './subject'
import './principle.css'

const desk = useDesk()
const P = desk.principles
const subject = computed(() => desk.subject.value)
const sub = computed(() => (subject.value?.kind === 'principles' ? '' : (principleSubject(P, subject.value, desk.project)?.sub ?? '')))
const anchor = computed(() => {
  const s = subject.value
  return s?.kind === 'goal' ? `go:${s.id}` : s?.kind === 'principle' ? `pr:${s.id}` : s?.kind === 'conclusion' ? `cl:${s.id}` : undefined
})
const theme = ref<string | null>(null)
const moreThemes = ref(false)
const history = computed(() => P.history(anchor.value, theme.value ?? undefined))
const events = computed<HistoryEventRow[]>(() => (history.value.status === 'ok' ? history.value.value.events : []))
const themes = computed(() => P.doc.value?.themes ?? [])
const SHOW_THEMES = 5
const shownThemes = computed(() => (moreThemes.value ? themes.value : themes.value.slice(0, SHOW_THEMES)))

/** 一句人话：标题里「：」后面的，或按改动拼 */
const nameOf = (e: HistoryEventRow) => e.title.split('：')[0]
const lineOf = (e: HistoryEventRow) => e.title.split('：').slice(1).join('：')
const notes = (e: HistoryEventRow) =>
  e.changes
    .filter(c => c.op === 'supersede' || c.op === 'revise')
    .map(c => (c.op === 'supersede' ? `取代「${P.nameOf(c.conclusion)}」` : `修订「${P.nameOf(c.conclusion)}」`))
    .join('；')
const hover = (e: HistoryEventRow | null) => P.setHover(e?.map ? { modules: [...e.map.added, ...e.map.changed] } : null)
const open = (e: HistoryEventRow) => (e.design ? desk.select({ kind: 'design', id: e.design }) : compareAt(e))
/** 「和这时比」：基线 = 这个事件之前（前一天），对比范围含它 */
const compareAt = (e: HistoryEventRow) => desk.setCompare(baseBefore(e.at))
</script>

<template>
  <div class="pp body evolution-doc" data-testid="evolution-doc" style="gap: 8px">
    <p v-if="sub" class="subt">{{ sub }}</p>
    <div v-if="themes.length" class="filt" role="group" aria-label="主题筛选">
      <button class="fb" :class="{ on: theme === null }" :aria-pressed="theme === null" @click="theme = null">全部主题</button>
      <button
        v-for="t in shownThemes"
        :key="t.id"
        class="fb"
        :class="{ on: theme === t.id }"
        :aria-pressed="theme === t.id"
        :data-theme="t.id"
        @click="theme = t.id"
      >
        {{ t.name }}
      </button>
      <button v-if="!moreThemes && themes.length > SHOW_THEMES" class="fb" @click="moreThemes = true">+{{ themes.length - SHOW_THEMES }}</button>
    </div>
    <p v-if="history.status === 'loading'" class="empty">正在读履历…</p>
    <p v-else-if="history.status === 'absent' || history.status === 'error'" class="empty">还没有履历</p>
    <div v-else class="evs" @mouseleave="hover(null)">
      <button
        v-for="(e, i) in events"
        :key="`${e.at}:${e.commit ?? e.design ?? i}`"
        class="evr"
        :data-event="e.design ?? e.commit"
        :title="e.commit ? `提交 ${e.commit.slice(0, 8)}` : e.design ? `设计 ${e.design}` : ''"
        @mouseenter="hover(e)"
        @click="open(e)"
      >
        <span class="d">{{ shortDate(e.at) }}</span>
        <span
          ><span class="n">{{ nameOf(e) }}</span
          ><template v-if="lineOf(e)"><br />{{ lineOf(e) }}</template>
          <span v-if="notes(e)" class="mut">（{{ notes(e) }}）</span>
          <span class="tgs"
            ><span v-for="t in e.themes" :key="t" class="tg">{{ P.themeName(t) }}</span></span
          ></span
        >
      </button>
      <p v-if="!events.length" class="empty">这个主题下没有改变结论的事件</p>
    </div>
    <p class="mut" style="margin: 0">往下滚是更早的 · 只列改变了结论的事件</p>
  </div>
</template>
