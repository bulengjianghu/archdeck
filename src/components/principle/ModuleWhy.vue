<script setup lang="ts">
/**
 * 模块描述里的「为什么」（第二十九轮 ⑮、V3、L1-7）：选中模块时，往上追一条支撑链——结论 → 原则 → 目标。
 * 只讲第一条路径，其余折叠为「另有 N 条路径 ›」；模块落了多条结论时注明「这里讲第 1 条」。
 * 内容是 `arch trace m:<id> --up` 的同一份；没有原则链时整块不出现，模块没有任何结论落点时写「无原则」。
 */
import { computed, ref } from 'vue'
import { useDesk } from '@/state/inject'
import type { TracePathRow } from '@/state/desk/browse/principles'
import './principle.css'

const props = defineProps<{ id: string }>()
const desk = useDesk()
const P = desk.principles
const up = computed(() => (P.status.value === 'ready' ? P.traceUp(`m:${props.id}`) : null))
const paths = computed<TracePathRow[]>(() => (up.value?.status === 'ok' ? up.value.value.paths : []))
const unrooted = computed(() => up.value?.status === 'ok' && (up.value.value.unrooted || !paths.value.length))
const conclusions = computed(() => [...new Set(paths.value.map(p => p.conclusion ?? p.via[0]))])
const more = ref(false)
const first = computed(() => paths.value[0] ?? null)
const rest = computed(() => paths.value.slice(1))
const kindOf = (i: number, n: number) => (i === 0 ? '结论' : i === n - 1 ? '目标' : '原则')
const pick = (i: number, n: number, id: string) => desk.select({ kind: i === 0 ? 'conclusion' : i === n - 1 ? 'goal' : 'principle', id })
const otherLine = (p: TracePathRow) => p.via.slice(1).map(P.nameOf).join(' → ')
const inPrinciples = () => first.value && desk.select({ kind: 'conclusion', id: first.value.conclusion ?? first.value.via[0] })
</script>

<template>
  <section v-if="up && up.status !== 'absent'" class="card dcard pp module-why" data-card="why" data-sec="why" data-testid="module-why">
    <h3 class="dhead">为什么</h3>
    <p v-if="up.status === 'loading'" class="mut">正在读支撑链…</p>
    <p v-else-if="unrooted" class="mut" data-testid="module-unrooted">无原则：这个模块还没有落任何结论</p>
    <template v-else-if="first">
      <div class="why-chain">
        <button v-for="(id, i) in first.via" :key="id + i" class="why-step" :data-kind="kindOf(i, first.via.length)" @click="pick(i, first.via.length, id)">
          <span class="k">{{ kindOf(i, first.via.length) }}</span
          ><span>{{ P.nameOf(id) }}</span>
        </button>
      </div>
      <p class="mut" style="margin: 6px 0 0">
        <button v-if="rest.length" class="link" @click="more = !more">另有 {{ rest.length }} 条路径 {{ more ? '▾' : '›' }}</button>
        <template v-if="conclusions.length > 1"> · 本模块落了 {{ conclusions.length }} 条结论，这里讲第 1 条</template>
        · <button class="link" @click="inPrinciples">在原则里看 ›</button>
      </p>
      <ul v-if="more" class="why-more">
        <li v-for="(p, i) in rest" :key="i">{{ P.nameOf(p.conclusion ?? p.via[0]) }}：{{ otherLine(p) }}</li>
      </ul>
    </template>
  </section>
</template>

<style scoped>
/* 与描述其余三块同一种卡片头（ModuleDescribe 的 .dcard / .dhead 是 scoped，这里照写） */
.dcard {
  padding: 8px 13px 9px;
}

.dhead {
  display: flex;
  align-items: baseline;
  margin: 0 0 5px;
  font-size: 12.5px;
  font-weight: 600;
  color: var(--text-2);
}

.why-chain {
  display: flex;
  flex-direction: column;
  gap: 4px;
  border-left: 2px solid var(--border-strong);
  padding-left: 10px;
}

.why-step {
  display: flex;
  gap: 8px;
  padding: 2px 0;
  border: none;
  background: none;
  text-align: left;
  font-size: 12.5px;
  cursor: pointer;
}

.why-step:hover span:last-child {
  text-decoration: underline;
}

.why-step .k {
  width: 28px;
  flex: none;
  color: var(--text-3);
  font-size: 11.5px;
}

.why-more {
  margin: 4px 0 0;
  padding-left: 16px;
  font-size: 12px;
  color: var(--text-2);
}
</style>
