<script setup lang="ts">
/**
 * 对照的画布条与逐处导航（CV-7，ADR-0096 决策 7；V24，ADR-0087）：「本层差异 N 处（成员 M 条）‹ 第 k 处 ›」，停在一处时后面「· 成员 m / n」（W4-8）。
 * N、M 出自 facts.contrast.counts（places、members；与静息差异提示、关系总览、核对同源）；处、条、件各有定义、不相加（ADR-0097 决策 1）。
 * 技术细分（无承载、缺段、已登记）不在首层，写在悬停里（CV-6，细节在「依据 ›」）。
 * 上一处 / 下一处停在一处（选中 b:），先过新的、再过已登记的（places 的次序）；「成员 m / n」单击过这一处的下一个成员（选中 r: / d:）。只发意图（desk.select）。
 */
import { computed } from 'vue'
import { useDesk } from '@/state/inject'

const desk = useDesk()
const c = computed(() => desk.facts.contrast.value)
const cur = computed(() => desk.facts.place.value)
const members = computed(() => (cur.value.place === null ? 0 : (c.value?.places[cur.value.place]?.members.length ?? 0)))
const known = computed(() => (cur.value.place === null ? false : !!c.value?.places[cur.value.place]?.known))
/** 悬停里的技术细分：与第二十六轮页头同一组数（四处同源） */
const detail = computed(() => {
  const n = c.value?.counts
  if (!n) return ''
  return [
    `本层差异 ${n.places} 处，成员 ${n.members} 条`,
    `缺代码依据 ${n.unproven}（无承载 ${n.none} · 缺段 ${n.partial}）`,
    `没写进描述 ${n.undescribed}`,
    `违反规则 ${n.violations} 条${n.knownViolations ? `（已登记 ${n.knownViolations}）` : ''}`,
    n.unjudged ? `另有 ${n.unjudged} 条暂时核不了（不计入）` : '',
    '处 = 本层一对模块；成员 = 这一对上的每条交互或依赖；核对里的件另计，不相加',
  ]
    .filter(Boolean)
    .join('\n')
})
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
  <span v-if="c" class="canvas-chip contrast-bar" data-testid="contrast-bar" :data-places="c.counts.places" :data-members="c.counts.members" :title="detail">
    <span class="count" data-count="places">
      本层差异 <b>{{ c.counts.places }}</b> 处<span class="sub">（成员 {{ c.counts.members }} 条）</span>
    </span>
    <span class="sep" />
    <span class="nav" role="group" aria-label="逐处定位">
      <button class="arrow" data-testid="place-prev" title="上一处" :disabled="!c.counts.places" @click="go(-1)">‹</button>
      <span v-if="cur.place === null" class="where" data-testid="place-where">共 {{ c.counts.places }} 处</span>
      <span v-else class="where" data-testid="place-where" :class="{ known }">第 {{ cur.place + 1 }} 处<template v-if="known"> · 已登记</template></span>
      <button class="arrow" data-testid="place-next" title="下一处（先过新的，再过已登记的）" :disabled="!c.counts.places" @click="go(1)">›</button>
      <template v-if="cur.place !== null && members">
        <span class="dot">·</span>
        <button class="member" data-testid="place-member" :title="'下一个成员（交互或依赖）'" @click="member(1)">
          成员 {{ cur.member === null ? '–' : cur.member + 1 }} / {{ members }}
        </button>
      </template>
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
