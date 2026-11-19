<script setup lang="ts">
/**
 * 选中依赖的反查（L22 修订，ADR-0087；需求 1-6，裁决 30）：两样都写——
 *   ① 承载链命中 N 条（K20：各段边落在这条依赖上的交互，全系统；画布上亮起的就是这些，命中 0 条时画布上没有交互亮起）；
 *   ② 覆盖关系（K17：端点相同或互为祖先后代、方向一致的交互）与「未解释」的结论——是未解释（按产品规则 report.undescribed）还是排除，排除的理由。
 * 出自 facts.contrast.deps（四处同源）。没有代码事实时不显示。
 */
import { computed } from 'vue'
import { useDesk } from '@/state/inject'
import Section from './Section.vue'
import RelationRow from './RelationRow.vue'

const props = defineProps<{ depKey: string }>()
const desk = useDesk()
/**
 * 选中的键是一条模块依赖，或事实态的一条束（两端是视图节点对应的模块，束合了几对模块依赖）：后者按两端子树取并集（与画布 structure.ts 的 picked.deps 同口径）
 */
const d = computed(() => {
  const all = desk.facts.contrast.value?.deps
  const idx = desk.index.value
  if (!all) return null
  const hit = all.get(props.depKey)
  if (hit) return hit
  const [a, b] = props.depKey.split('->')
  const under = (m: string, top: string) => m === top || !!idx?.pathOf.get(m)?.includes(top)
  const parts = [...all].filter(([k]) => {
    const [x, y] = k.split('->')
    return under(x, a) && under(y, b)
  })
  if (!parts.length) return null
  return {
    undescribed: parts.some(([, p]) => p.undescribed),
    violation: null,
    carries: [...new Set(parts.flatMap(([, p]) => p.carries))],
    covers: [...new Set(parts.flatMap(([, p]) => p.covers))],
  }
})
/** 没投到本层两个不同节点的依赖不在 contrast.deps 里：直接按报告判（覆盖与未解释同口径） */
const fallback = computed(() => {
  const r = desk.facts.report.value
  if (d.value || !r) return null
  return { undescribed: r.undescribed.some(x => x.key === props.depKey) }
})
const verdict = computed(() => {
  const x = d.value
  const undescribed = x?.undescribed ?? fallback.value?.undescribed ?? false
  if (undescribed)
    return {
      undescribed: true,
      text: '未解释（按产品规则）：有调用类依赖，却没有交互覆盖它——两端之间、两端祖先之间都没有方向一致的交互；也不是只读值、类型或端口实现',
    }
  if (x?.covers.length) return { undescribed: false, text: `不算未解释：有 ${x.covers.length} 条交互覆盖它（K7，含祖先之间的交互）` }
  return { undescribed: false, text: '不算未解释：不是调用类依赖（只读值、类型、只有子类或组装），或依赖方实现了被依赖方的端口（K5c），由事实承载' }
})
</script>

<template>
  <Section title="反查" data-sec="dep.reverse" data-testid="dep-reverse">
    <p class="line" data-testid="carries-count" :data-count="d?.carries.length ?? 0">
      承载链命中 <b>{{ d?.carries.length ?? 0 }}</b> 条<span class="muted">（K20：这条依赖是哪些交互承载链里的一段；画布上亮起的就是这些）</span>
    </p>
    <ul v-if="d?.carries.length" class="plain">
      <RelationRow v-for="r in d.carries" :key="`c:${r}`" :id="r" />
    </ul>
    <p class="line" data-testid="covers-count" :data-count="d?.covers.length ?? 0">
      覆盖关系 <b>{{ d?.covers.length ?? 0 }}</b> 条<span class="muted">（K17：端点相同或互为祖先后代、方向一致；和承载链不同）</span>
    </p>
    <ul v-if="d?.covers.length" class="plain">
      <RelationRow v-for="r in d.covers" :key="`v:${r}`" :id="r" />
    </ul>
    <p class="line verdict" :class="{ warn: verdict.undescribed }" data-testid="undescribed-verdict" :data-undescribed="verdict.undescribed">
      {{ verdict.text }}
    </p>
  </Section>
</template>

<style scoped>
.line {
  margin: 4px 0;
  font-size: 12.5px;
}

.verdict {
  color: var(--text-2);
}

.verdict.warn {
  color: var(--warning);
  font-weight: 600;
}
</style>
