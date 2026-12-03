<script setup lang="ts">
/**
 * 画布上的「说与猜」（只叠加，不挪地图）：
 * - 视口提示位一行（R8）：「猜一猜 · 作答中 · Esc 取消」「猜一猜：它牵动哪里 · 已揭晓 ✕」「回忆第 N 题 · 已揭晓 ✕」；
 * - 回到项目的浮卡（⑬，G4）：浮在视口右下、不挤占地图（L1-5），「先回忆（N 题，约 M 分钟）/ 稍后」，稍后收进侧栏「待回忆 N 题 ›」。
 * 贴身记号（猜了 / ✓ / 漏猜 / 多猜）由 NodeMarks 画（ui-principle），数据是 desk.say.marks()。
 */
import { computed, onBeforeUnmount, onMounted } from 'vue'
import { useDesk } from '@/state/inject'
import { mmdd } from '@/state/desk/say'

const desk = useDesk()
const s = computed(() => desk.say.state.value)
const pill = computed(() => {
  const v = s.value
  if (v.predict) return v.predict.phase === 'answer' ? { text: '猜一猜 · 作答中', esc: true } : { text: '猜一猜：它牵动哪里 · 已揭晓', close: true }
  const r = v.recall
  if (r && r.questions[r.at]?.kind === 'map')
    return { text: `${r.kind === 'recall' ? '回忆' : '自测'}第 ${r.at + 1} 题 · ${r.answers[r.at].revealed ? '已揭晓' : '作答中'}`, close: true }
  return null
})
const card = computed(() => s.value.reentry)
function onKey(e: KeyboardEvent) {
  // 作答中按 Esc 取消（选中由 desk.select 的拦截保住，不清主语）
  if (e.key === 'Escape' && s.value.predict?.phase === 'answer') desk.say.endPredict()
}
onMounted(() => window.addEventListener('keyup', onKey))
onBeforeUnmount(() => window.removeEventListener('keyup', onKey))
function closePill() {
  if (s.value.predict) desk.say.endPredict()
  else desk.say.pauseRecall()
}
</script>

<template>
  <div v-if="pill" class="pill" data-testid="say-pill">
    <span>{{ pill.text }}</span>
    <button v-if="pill.esc" class="esc" title="取消作答" @click="desk.say.endPredict()">Esc 取消</button>
    <button v-else class="x" aria-label="结束" @click="closePill">✕</button>
  </div>
  <section v-if="card" class="reentry" role="dialog" aria-label="回到项目" data-testid="reentry-card">
    <header>
      <b>距上次来 {{ card.days }} 天</b><span class="mut">{{ mmdd(card.from) }} → {{ mmdd(card.to) }}</span>
      <button class="x" aria-label="稍后" title="稍后（留在侧栏「待回忆」）" @click="desk.say.later()">✕</button>
    </header>
    <p>
      这段时间：{{ card.designs }} 个设计已实现<template v-if="card.revised"> · {{ card.revised }} 条结论被修订</template
      ><template v-if="card.todoDelta"> · 核对多了 {{ card.todoDelta }} 件</template>
    </p>
    <div class="acts">
      <button v-if="card.questions" class="pri" data-testid="reentry-recall" @click="desk.say.startRecall()">
        先回忆（{{ card.questions }} 题，约 {{ Math.max(1, Math.round(card.questions * 0.7)) }} 分钟）
      </button>
      <button data-testid="reentry-later" @click="desk.say.later()">稍后</button>
    </div>
  </section>
</template>

<style scoped>
.pill {
  position: absolute;
  top: 12px;
  right: 12px;
  z-index: 6;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 26px;
  padding: 0 6px 0 12px;
  border: 1px solid #b9cdf5;
  border-radius: 999px;
  background: var(--accent-soft);
  color: #1e4fb0;
  font-size: 12px;
}
.esc {
  height: 18px;
  padding: 0 6px;
  border: 1px solid #b9cdf5;
  border-radius: 4px;
  background: var(--surface);
  color: var(--text-2);
  font-size: 11px;
}
.x {
  border: 0;
  background: none;
  color: inherit;
  font-size: 12px;
  cursor: pointer;
}
.reentry {
  position: absolute;
  right: 24px;
  bottom: 56px;
  z-index: 7;
  width: 420px;
  max-width: calc(100% - 48px);
  padding: 14px 16px;
  border: 1px solid var(--border);
  border-radius: 12px;
  background: var(--surface);
  box-shadow: 0 10px 30px rgb(15 23 42 / 14%);
  font-size: 12.5px;
}
.reentry header {
  display: flex;
  align-items: baseline;
  gap: 8px;
}
.reentry header b {
  font-size: 14px;
}
.reentry header .x {
  margin-left: auto;
  color: var(--text-3);
}
.mut {
  color: var(--text-3);
  font-size: 12px;
}
.reentry p {
  margin: 8px 0 10px;
  color: var(--text-2);
}
.acts {
  display: flex;
  gap: 8px;
}
.acts button {
  height: 30px;
  padding: 0 12px;
  border: 1px solid var(--border);
  border-radius: 8px;
  background: var(--surface);
  font: inherit;
  font-size: 12px;
  cursor: pointer;
}
.acts .pri {
  background: var(--accent);
  border-color: var(--accent);
  color: #fff;
}
</style>
