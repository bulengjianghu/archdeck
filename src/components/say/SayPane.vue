<script setup lang="ts">
/**
 * 视图区里「说与猜」的一面（ADR-0100）：有开着的回忆 / 猜一猜 / 说一说时，视图区的主语条与正文换成它（对话条仍在底部）；
 * 收起或答完回到原来的标签（视图标签本身不变）。主语：回忆「回忆：起 → 止」、猜一猜是那条原则、认可前说一说是那份设计、讲给自己听是当前主语。
 * 「认可」从这里打开认可前总览（AcceptDialog），带上说一说的最终一轮、缺口与待定项（DR-25）。
 */
import { computed, ref } from 'vue'
import { useDesk } from '@/state/inject'
import { mmdd } from '@/state/desk/say'
import AcceptDialog from '../infobar/AcceptDialog.vue'
import SayTalk from './SayTalk.vue'
import MarkPanel from './MarkPanel.vue'
import PredictPanel from './PredictPanel.vue'
import RecallPanel from './RecallPanel.vue'
import './sayKit.css'

const desk = useDesk()
const s = computed(() => desk.say.state.value)
const kind = computed(() => (s.value.recall ? 'recall' : s.value.predict ? 'predict' : s.value.session ? (s.value.session.mark ? 'mark' : 'talk') : null))
const head = computed(() => {
  const v = s.value
  if (v.recall)
    return v.recall.kind === 'recall'
      ? { name: `回忆：${mmdd(v.recall.from)} → ${mmdd(v.recall.to)}`, sub: `上次来之后变了什么 · ${v.recall.questions.length} 题` }
      : { name: '自测', sub: `${v.recall.questions.length} 题 · 只给你看` }
  if (v.predict) return { name: v.predict.name, id: v.predict.principle, sub: '原则 · 猜一猜' }
  const ses = v.session
  if (!ses) return null
  if (ses.purpose === 'approve')
    return ses.mark ? { name: '标记缺口并认可', sub: `设计「${ses.label}」· 先写为什么先认可` } : { name: ses.label, sub: `设计「${ses.label}」` }
  return { name: ses.label, sub: '说一说 · 讲给自己听' }
})
const accepting = ref(false)
const payload = computed(() => (accepting.value ? desk.say.approvePayload() : null))
</script>

<template>
  <template v-if="kind && head">
    <header class="subj" data-head="views" aria-label="主语" data-testid="say-subject">
      <div class="st">
        <b class="nm">{{ head.name }}</b
        ><code v-if="'id' in head && head.id" class="id">{{ head.id }}</code>
      </div>
      <div class="sub">{{ head.sub }}</div>
    </header>
    <div class="pane" data-testid="say-pane" :data-kind="kind">
      <RecallPanel v-if="kind === 'recall'" />
      <PredictPanel v-else-if="kind === 'predict'" />
      <MarkPanel v-else-if="kind === 'mark'" @accept="accepting = true" />
      <SayTalk v-else @accept="accepting = true" />
    </div>
    <AcceptDialog v-if="accepting && payload" :say="payload" @close="accepting = false" @accepted="desk.say.accepted()" />
  </template>
</template>

<style scoped>
.subj {
  flex: none;
  box-sizing: border-box;
  min-height: var(--head-h, 44px);
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 1px;
  padding: 6px 16px;
  border-bottom: 1px solid var(--border);
  background: var(--surface);
}
.st {
  display: flex;
  align-items: baseline;
  gap: 8px;
  min-width: 0;
}
.nm {
  font-size: 13.5px;
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.id {
  font-family: var(--mono);
  font-size: 11.5px;
  color: var(--text-3);
}
.sub {
  font-size: 12px;
  color: var(--text-2);
}
.pane {
  flex: 1 1 0;
  display: flex;
  flex-direction: column;
  min-height: 0;
}
</style>
