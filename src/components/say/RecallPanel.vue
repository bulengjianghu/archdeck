<script setup lang="ts">
/**
 * 回忆 / 自测（⑭，G4、R5）：主语是「回忆：起 → 止」；一题一卡，进度条在顶。
 * 地图题：在地图上点模块（只切换「猜了」，主语不变），揭晓后地图上写 ✓ / 漏 / 多；一句话题：写一句、「揭晓」或「不会，直接看」。
 * 「先停在这里」：没答完的留在侧栏「待回忆 N 题 ›」。答案与成绩只存本人的个人记录。
 */
import { computed } from 'vue'
import { useDesk } from '@/state/inject'
import { sayRefs } from './sayRefs'

const desk = useDesk()
const say = desk.say
const refs = sayRefs(desk)
const r = computed(() => say.state.value.recall!)
function score(i: number) {
  const q = r.value.questions[i]
  const a = r.value.answers[i]
  if (q.kind !== 'map' || !a.revealed) return null
  const exp = new Set(q.answer as string[])
  const got = a.picked ?? []
  const hit = got.filter(x => exp.has(x)).length
  return `中 ${hit} · 漏 ${exp.size - hit} · 多 ${got.length - hit}`
}
/** 下一道没揭晓的题（从当前往后找，再从头找）；都揭晓了为 -1 */
const nextOpen = computed(() => {
  const a = r.value.answers
  const after = a.findIndex((x, k) => k > r.value.at && !x.revealed)
  return after >= 0 ? after : a.findIndex(x => !x.revealed)
})
function stateOf(i: number) {
  const a = r.value.answers[i]
  if (a.revealed) return a.skipped ? '已看' : (score(i) ?? '已答')
  return i === r.value.at ? '未答' : '待答'
}
</script>

<template>
  <div class="tabs" role="tablist">
    <span class="tab on" role="tab" aria-selected="true">{{ r.kind === 'recall' ? '回忆' : '自测' }}</span>
  </div>
  <div class="sy-body" data-testid="recall-panel">
    <div class="bar" aria-hidden="true">
      <span v-for="(a, i) in r.answers" :key="i" :class="{ done: a.revealed, cur: i === r.at }" />
    </div>
    <div v-for="(q, i) in r.questions" :key="i" class="sy-card" :class="{ cur: i === r.at }" data-testid="recall-q" @click="i !== r.at && say.recallGo(i)">
      <div class="qh">
        <b>第 {{ i + 1 }} 题 · {{ q.kind === 'map' ? '在地图上点选' : '用一句话说' }}</b
        ><span class="sy-mut">{{ stateOf(i) }}</span>
      </div>
      <span>{{ q.prompt }}</span>
      <template v-if="i === r.at && !r.answers[i].revealed">
        <template v-if="q.kind === 'map'">
          <span class="sy-mut">{{
            r.answers[i].picked?.length ? `已点 ${r.answers[i].picked!.length} 个：${r.answers[i].picked!.map(refs.moduleName).join('、')}` : '单击地图上的模块'
          }}</span>
        </template>
        <textarea
          v-else
          class="sy-ta"
          placeholder="写你的答案…"
          :value="r.answers[i].text ?? ''"
          data-testid="recall-text"
          @input="say.recallText(($event.target as HTMLTextAreaElement).value)"
        />
        <div class="sy-acts">
          <button class="sy-btn pri" data-testid="recall-reveal" @click.stop="say.recallReveal()">揭晓</button>
          <button class="sy-btn" data-testid="recall-skip" @click.stop="say.recallReveal(true)">不会，直接看</button>
        </div>
      </template>
      <template v-else-if="r.answers[i].revealed">
        <span v-if="q.kind === 'map'" class="sy-mut">答案：{{ (q.answer as string[]).map(refs.moduleName).join('、') }}</span>
        <span v-else class="sy-mut">参考：{{ q.answer }}</span>
        <!-- 验收 #22：揭晓后停在这题（地图题要看 ✓ / 漏 / 多），下一道没揭晓的题从这里进，进去就有输入框 -->
        <div v-if="i === r.at && nextOpen >= 0" class="sy-acts">
          <button class="sy-btn pri" data-testid="recall-next" @click.stop="say.recallGo(nextOpen)">下一题 ›</button>
        </div>
      </template>
    </div>
    <div class="sy-acts">
      <button class="sy-btn" data-testid="recall-pause" @click="say.pauseRecall()">{{ r.answers.every(a => a.revealed) ? '完成' : '先停在这里' }}</button>
      <span v-if="r.kind === 'recall' && !r.answers.every(a => a.revealed)" class="sy-mut">进度留在侧栏「待回忆」</span>
    </div>
  </div>
</template>

<style scoped>
.tabs {
  flex: none;
  display: flex;
  padding: 0 12px;
  height: 36px;
  align-items: flex-end;
  border-bottom: 1px solid var(--border);
}
.tab {
  padding: 0 4px 8px;
  font-size: 12.5px;
  font-weight: 600;
  border-bottom: 2px solid var(--accent);
}
.bar {
  display: flex;
  gap: 4px;
}
.bar span {
  flex: 1;
  height: 4px;
  border-radius: 2px;
  background: var(--surface-3);
}
.bar span.done {
  background: var(--accent);
}
.bar span.cur {
  background: var(--accent-soft);
}
.cur {
  border-color: var(--border-strong);
}
.sy-card:not(.cur) {
  cursor: pointer;
}
.qh {
  display: flex;
  justify-content: space-between;
  gap: 8px;
}
</style>
