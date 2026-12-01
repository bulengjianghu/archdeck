<script setup lang="ts">
/**
 * 图例 · 对照（V21–V23，ADR-0087；ADR-0056 / 0058 的图例行按三态取，27 W）：只解码对照态画面上的非文字记号——
 * 安静线（对得上：齐全、模块级、外部）、空心线（无承载）、断口（缺段）、粗虚线（未解释的依赖）、红色光晕（违规；已登记的不加光晕）、灰显（不判定）、本层环编号。
 * 线上写了字的（「缺依据 3」「违规 128」，CV-6 的短说法）自己会说话，不另列；准入同 ADR-0058（L47：本层静息画面出现的才列）。
 */
import { SHARED_TEXT } from './labels'

defineProps<{ presence: Set<string> }>()
const ROWS: { key: string; tag: string; text: string }[] = [
  { key: 'contrast:quiet', tag: '对得上', text: '浅线 = 对得上（齐全；模块级、外部算对得上，「显示」里可细分）' },
  { key: 'contrast:hollow', tag: '无承载', text: '空心线 = 缺代码依据（无承载：没有任何依赖撑着；线上写「缺依据」）' },
  { key: 'contrast:gap', tag: '缺段', text: '断口 = 缺代码依据（缺段：承载缺了某几段，断口处写「缺段」）' },
  { key: 'contrast:undescribed', tag: '未解释', text: '粗虚线 = 代码联系没写进描述（有调用、没写交互；线上写「没写进」）' },
  { key: 'contrast:violation', tag: '违规', text: '红色光晕 = 违反规则（线芯仍是交互种类色）；已登记的不加光晕、徽标浅一档' },
  { key: 'contrast:unjudged', tag: '不判定', text: '灰显 = 不判定（判定不适用，不计数）' },
]
</script>

<template>
  <section v-if="ROWS.some(r => presence.has(r.key)) || presence.has('shared:cycle')" class="sec" aria-label="对照" data-testid="legend-contrast">
    <div class="sec-title">对照</div>
    <div v-for="r in ROWS.filter(x => presence.has(x.key))" :key="r.key" class="item" :data-tag="r.tag">
      <span class="sw kind">
        <svg width="36" height="12" viewBox="0 0 36 12">
          <line v-if="r.tag === '对得上'" x1="1" y1="6" x2="35" y2="6" stroke="var(--rel-calls)" stroke-width="2" opacity="0.45" />
          <template v-else-if="r.tag === '无承载'">
            <line x1="1" y1="6" x2="35" y2="6" stroke="var(--rel-calls)" stroke-width="5.5" />
            <line x1="1" y1="6" x2="35" y2="6" stroke="var(--surface)" stroke-width="2.4" />
          </template>
          <template v-else-if="r.tag === '缺段'">
            <line x1="1" y1="6" x2="12" y2="6" stroke="var(--rel-calls)" stroke-width="2" />
            <line x1="24" y1="6" x2="35" y2="6" stroke="var(--rel-calls)" stroke-width="2" />
            <path d="M12,2 V10 M24,2 V10" stroke="var(--rel-calls)" stroke-width="1.6" />
          </template>
          <line v-else-if="r.tag === '未解释'" x1="1" y1="6" x2="35" y2="6" stroke="#4d5767" stroke-width="2.4" stroke-dasharray="6 4" />
          <template v-else-if="r.tag === '违规'">
            <line x1="1" y1="6" x2="35" y2="6" stroke="#f6c3bd" stroke-width="9" />
            <line x1="1" y1="6" x2="35" y2="6" stroke="#7d8794" stroke-width="2.4" />
          </template>
          <line v-else x1="1" y1="6" x2="35" y2="6" stroke="var(--rel-calls)" stroke-width="2" opacity="0.22" />
        </svg>
      </span>
      <span>{{ r.text }}</span>
    </div>
    <div v-if="presence.has('shared:cycle')" class="item" data-tag="环">
      <span class="sw kind"><span class="cycle">↻N</span></span>
      <span>{{ SHARED_TEXT.cycle }}</span>
    </div>
  </section>
</template>

<style scoped>
.sw.kind {
  width: 36px;
}
</style>
