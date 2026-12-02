<script setup lang="ts">
/**
 * 猜一猜（⑪a 作答 / ⑪b 揭晓，ADR-0100 决策 5；L1-1、L1-2、L1-4）：
 * - 作答：只留原则原文（支撑与透镜收起）；在地图上点模块只切换「猜了」，主语不变；「提交并揭晓」「取消」（Esc 也取消）。
 * - 揭晓：按已记录的关联（落点索引）对 ✓ / 漏 / 多；把误差变成理解——「说一说为什么」；我的校准只给本人。看过这条链的标「复习」，不计入校准。
 */
import { computed, onMounted, ref, watch } from 'vue'
import { useDesk } from '@/state/inject'
import { predictResult } from '@/state/desk/say'
import { sayRefs } from './sayRefs'

const desk = useDesk()
const say = desk.say
const refs = sayRefs(desk)
const p = computed(() => say.state.value.predict!)
const res = computed(() => predictResult(p.value))
const names = (ids: readonly string[]) => ids.map(refs.moduleName).join('、')
const busy = ref(false)
async function submit() {
  busy.value = true
  await say.submitPredict()
  busy.value = false
}
const calib = ref<{ first: number; last: number; n: number } | null>(null)
const pct = (x: number) => `${Math.round(x * 100)}%`
watch(
  () => p.value.phase,
  async ph => {
    if (ph === 'revealed') calib.value = await say.calibration()
  },
)
onMounted(async () => {
  if (p.value.phase === 'revealed') calib.value = await say.calibration()
})
/** 把误差变成理解：对着漏猜的第一个模块说一说 */
function sayWhy(module?: string) {
  const name = module ? refs.moduleName(module) : ''
  say.endPredict()
  say.startAny()
  say.setBarMode('say')
  setTimeout(() => {
    const el = document.getElementById('say-text') as HTMLTextAreaElement | null
    el?.focus()
    if (el && name) el.placeholder = `说说「${name}」为什么归「${p.value?.name ?? ''}」这条原则…`
  })
}
</script>

<template>
  <div class="tabs" role="tablist"><span class="tab on" role="tab" aria-selected="true">猜一猜</span></div>
  <div class="sy-body" data-testid="predict-panel" :data-phase="p.phase">
    <p v-if="p.text" class="txt">{{ p.text }}</p>
    <template v-if="p.phase === 'answer'">
      <div class="sy-card" data-testid="predict-ask">
        <b>这条原则落到了哪些模块？在地图上点选</b>
        <span class="sy-mut" data-testid="predict-picked">{{
          p.picked.length ? `已猜 ${p.picked.length} 个：${names(p.picked)}` : '还没点选：单击地图上的模块'
        }}</span>
        <div class="sy-acts">
          <button class="sy-btn pri" :disabled="!p.picked.length || busy" data-testid="predict-submit" @click="submit">提交并揭晓</button>
          <button class="sy-btn" data-testid="predict-cancel" @click="say.endPredict()">取消</button>
        </div>
      </div>
      <div class="sy-vis">支撑与透镜已收起，揭晓后再看</div>
      <p class="sy-mut">
        {{ p.review ? '你看过这条原则的支撑：这次算「复习」，不计入校准。' : '你还没看过这条原则的支撑，这次计入校准。看过再来猜，标「复习」，不计入。' }}
      </p>
      <p class="sy-mut">按已记录的关联判：没记录的不算对也不算错，揭晓时会单列「没记录、你认为相关」。</p>
    </template>
    <template v-else-if="res">
      <div class="sy-card" data-testid="predict-result">
        <b>你猜它牵动 {{ p.picked.length }} 个模块</b>
        <div class="nums">
          <span
            ><b>{{ res.hit.length }}</b
            >猜中</span
          ><span
            ><b>{{ res.missed.length }}</b
            >漏猜</span
          ><span
            ><b>{{ res.extra.length }}</b
            >多猜</span
          >
        </div>
        <span v-for="m in res.missed" :key="`m${m}`"
          >漏猜「{{ refs.moduleName(m) }}」：按已记录的关联它也落实这条原则 · <button class="sy-lk" @click="sayWhy(m)">为什么 ›</button></span
        >
        <span v-for="m in res.extra" :key="`x${m}`"
          >多猜「{{ refs.moduleName(m) }}」：没有记录它和这条原则有关。你认为有关？<button class="sy-lk" @click="sayWhy(m)">说一说为什么 ›</button></span
        >
        <span class="sy-mut">{{ p.review ? '复习 · 不计入校准' : '首次作答 · 计入校准' }} · 按已记录的关联判</span>
      </div>
      <template v-if="res.missed.length">
        <p class="sy-h">把误差变成理解</p>
        <button class="sy-lk left" data-testid="predict-say" @click="sayWhy(res.missed[0])">
          说一说「{{ refs.moduleName(res.missed[0]) }}为什么归这条原则」›
        </button>
      </template>
      <p class="sy-h">我的校准</p>
      <span class="sy-mut" data-testid="predict-calibration">{{
        calib ? `近 ${calib.n} 次猜牵动：命中 ${pct(calib.first)} → ${pct(calib.last)}（只有你看得到）` : '还没有记录（只有你看得到）'
      }}</span>
      <div class="sy-acts">
        <button class="sy-btn" data-testid="predict-again" @click="say.startPredict({ principle: p.principle, name: p.name, text: p.text, review: true })">
          再猜一条
        </button>
        <button class="sy-btn" data-testid="predict-end" @click="say.endPredict()">回到支撑</button>
      </div>
    </template>
  </div>
</template>

<style scoped>
.tabs {
  flex: none;
  display: flex;
  gap: 4px;
  padding: 0 12px;
  height: 36px;
  align-items: flex-end;
  border-bottom: 1px solid var(--border);
}
.tab {
  padding: 0 4px 8px;
  font-size: 12.5px;
  color: var(--text-2);
  border-bottom: 2px solid transparent;
}
.tab.on {
  color: var(--text);
  font-weight: 600;
  border-color: var(--accent);
}
.txt {
  margin: 0;
  line-height: 1.6;
}
.nums {
  display: flex;
  gap: 18px;
  font-size: 11px;
  color: var(--text-2);
}
.nums span {
  display: flex;
  flex-direction: column;
}
.nums b {
  font-size: 20px;
  color: var(--text);
}
.left {
  align-self: flex-start;
  text-align: left;
}
</style>
