<script setup lang="ts">
/**
 * 对照态的页头计数与逐处导航（V24，ADR-0087；需求 1-5，裁决 18、25、32、46）：
 * 「本层 未证实 N（无承载 a · 缺段 b）· 未解释 M · 违规 K 条（已登记 X）」与「‹ 第 k 处 · 成员 m / n ›」。
 * 数字全部出自 facts.contrast.counts（四处同源）；上一处 / 下一处停在一处（选中 b:），先过新的、再过已登记的（places 的次序）；
 * 「成员 m / n」单击过这一处的下一个成员（选中 r: / d:）。只发意图（desk.select）。
 * 放在画布左上角的状态胶囊一行（「我在哪」，C6），不挤进画布页头：1440×900 三栏下页头放不下面包屑、三态与这一行（「议」，见 58 报告）。
 */
import { computed } from 'vue'
import { useDesk } from '@/state/inject'

const desk = useDesk()
const c = computed(() => desk.facts.contrast.value)
const cur = computed(() => desk.facts.place.value)
const members = computed(() => (cur.value.place === null ? 0 : (c.value?.places[cur.value.place]?.members.length ?? 0)))
const known = computed(() => (cur.value.place === null ? false : !!c.value?.places[cur.value.place]?.known))
const go = (dir: 1 | -1) => {
  const s = desk.facts.nextPlace(dir)
  if (s) desk.select(s)
}
const member = (dir: 1 | -1) => {
  const s = desk.facts.nextMember(dir)
  if (s) desk.select(s)
}
</script>

<template>
  <span v-if="c" class="canvas-chip contrast-bar" data-testid="contrast-bar" :data-places="c.counts.places">
    <span class="scope">本层</span>
    <span class="count" data-count="unproven" title="未证实 = 无承载 + 缺段（本层画出来的交互，条数）">
      未证实 <b>{{ c.counts.unproven }}</b
      ><span class="sub">（无承载 {{ c.counts.none }} · 缺段 {{ c.counts.partial }}）</span>
    </span>
    <span class="dot">·</span>
    <span class="count" data-count="undescribed" title="未解释：调用类依赖没有被交互覆盖（按产品规则 report.undescribed）">
      未解释 <b>{{ c.counts.undescribed }}</b>
    </span>
    <span class="dot">·</span>
    <span class="count" data-count="violations" title="违规：依赖违反可依赖规则；已登记 = 治理基线里已经记下、还没消掉的">
      违规 <b>{{ c.counts.violations }}</b> 条<span v-if="c.counts.knownViolations" class="sub">（已登记 {{ c.counts.knownViolations }}）</span>
    </span>
    <span class="sep" />
    <span class="nav" role="group" aria-label="逐处定位">
      <button class="arrow" data-testid="place-prev" title="上一处" :disabled="!c.counts.places" @click="go(-1)">‹</button>
      <span v-if="cur.place === null" class="where" data-testid="place-where">共 {{ c.counts.places }} 处</span>
      <span v-else class="where" data-testid="place-where" :class="{ known }">第 {{ cur.place + 1 }} 处<template v-if="known"> · 已登记</template></span>
      <template v-if="cur.place !== null && members">
        <span class="dot">·</span>
        <button class="member" data-testid="place-member" :title="'下一个成员（交互或依赖）'" @click="member(1)">
          成员 {{ cur.member === null ? '–' : cur.member + 1 }} / {{ members }}
        </button>
      </template>
      <button class="arrow" data-testid="place-next" title="下一处（先过新的，再过已登记的）" :disabled="!c.counts.places" @click="go(1)">›</button>
    </span>
  </span>
</template>

<style scoped>
.contrast-bar {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  white-space: nowrap;
  color: var(--text-2);
}

.scope {
  color: var(--text-3);
  margin-right: 2px;
}

.count b {
  color: var(--text);
  font-weight: 600;
}

.sub {
  color: var(--text-3);
}

.dot {
  color: var(--text-3);
}

.sep {
  width: 1px;
  height: 14px;
  margin: 0 4px;
  background: var(--border);
}

.nav {
  display: inline-flex;
  align-items: center;
  gap: 2px;
}

.arrow,
.member {
  border: none;
  background: none;
  padding: 0 4px;
  color: var(--text-2);
  cursor: pointer;
  border-radius: 4px;
}

.arrow {
  font-size: 14px;
  line-height: 1;
}

.arrow:hover,
.member:hover {
  background: var(--surface-2);
  color: var(--text);
}

.arrow:disabled {
  color: var(--text-3);
  cursor: default;
}

.where.known {
  color: var(--text-3);
}
</style>
