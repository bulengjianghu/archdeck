<script setup lang="ts">
/**
 * 图解的「重新讲 ›」（W5，ADR-0098 决策 3 唯一写入例外；高保真 H27、H28；第二十八轮 L-UI EX-30–EX-32，议）：单个模块，只写图解读物，不改描述。
 * 四态：还没有图解 →「讲一份 ›」；讲解中 → 一行「正在按当前描述重新讲… 停止」，旧图解保持不变；已更新 →「与当前描述一致 · 刚刚重讲」；
 * 没通过检查 →「这次讲解没通过检查，旧图解保留 · 再讲一次 ›」并列出原因。平时（有图解、可能过期）给「重新讲 ›」与一句说明。
 * 批量过期不在这里（交智能体）。只读对话会话、只发意图（desk.dialogue.renarrate）。
 */
import { computed } from 'vue'
import { useDesk } from '@/state/inject'

const props = defineProps<{ module: string; /** 这个模块现在有图解 */ has: boolean; /** 可能过期（给出时提示更醒目） */ stale?: boolean }>()
const desk = useDesk()
const dlg = desk.dialogue
const view = computed(() => dlg.renarrateOf(props.module))
const busy = computed(() => dlg.state.value.run.status === 'running')
const go = () => dlg.renarrate(props.module)
</script>

<template>
  <div class="renarrate" :data-state="view.state" data-testid="renarrate">
    <template v-if="view.state === 'running'">
      <span class="line"><span class="spin" aria-hidden="true" />正在按当前描述{{ has ? '重新讲' : '讲' }}… </span>
      <button class="lk stop" data-testid="renarrate-stop" @click="dlg.stop()">停止</button>
      <p class="sub">{{ has ? '旧图解在讲完、通过检查之前保持不变' : '讲完先过检查，通过了才写进图解' }}</p>
    </template>
    <template v-else-if="view.state === 'rejected'">
      <span class="line bad">这次讲解没通过检查，{{ has ? '旧图解保留' : '没有写图解' }}</span>
      <button class="lk" data-testid="renarrate-go" :disabled="busy" @click="go">再讲一次 ›</button>
      <p class="sub">{{ view.reasons.join('；') }}</p>
    </template>
    <template v-else-if="view.state === 'applied'">
      <span class="line ok">与当前描述一致 · 刚刚重讲</span>
    </template>
    <template v-else-if="!has">
      <span class="line">这个模块还没有图解</span>
      <button class="lk" data-testid="renarrate-go" :disabled="busy" @click="go">讲一份 ›</button>
      <p class="sub">按当前描述讲；先看描述也行</p>
    </template>
    <template v-else>
      <button class="lk" :class="{ strong: stale }" data-testid="renarrate-go" :disabled="busy" @click="go">重新讲 ›</button>
      <span class="sub inline">只重写这份图解，不改描述；讲完先过检查，再替换旧的</span>
    </template>
  </div>
</template>

<style scoped>
.renarrate {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 2px 8px;
  padding: 6px 12px;
  font-size: 12px;
  border-bottom: 1px solid var(--border);
}
.line {
  color: var(--text);
}
.line.ok {
  color: #17663a;
}
.line.bad {
  color: #8a5608;
}
.sub {
  flex-basis: 100%;
  margin: 0;
  color: var(--text-2);
  font-size: 11.5px;
}
.sub.inline {
  flex-basis: auto;
}
.lk {
  border: none;
  background: none;
  padding: 0;
  color: var(--accent);
  font-size: 12px;
  cursor: pointer;
}
.lk.strong {
  font-weight: 600;
}
.lk.stop {
  color: var(--danger);
}
.lk:disabled {
  color: var(--text-2);
  cursor: default;
}
.spin {
  display: inline-block;
  width: 9px;
  height: 9px;
  margin-right: 6px;
  border: 2px solid var(--accent);
  border-right-color: transparent;
  border-radius: 50%;
  animation: rn-spin 0.8s linear infinite;
}
@keyframes rn-spin {
  to {
    transform: rotate(360deg);
  }
}
</style>
