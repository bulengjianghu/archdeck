<script setup lang="ts">
/**
 * 检视器的分组卡（X40，ADR-0071）：卡头「标题 ▾ ……结论」，单击收起 / 展开，收起时右侧给结论；空的组照样出现，结论写「未填」或「没有」。
 * 展开态不跨选中保持（表单按选中重建，与 PanelCard 的 PC-1、V15 一致）。
 */
import { ref } from 'vue'

const props = withDefaults(defineProps<{ title: string; summary?: string; warn?: boolean; open?: boolean; group?: string }>(), {
  summary: '',
  open: true,
  group: undefined,
})
const isOpen = ref(props.open)
</script>

<template>
  <section class="ins-card ins-grp" :class="{ closed: !isOpen }" :data-group="group ?? title">
    <button type="button" class="grp-head" :aria-expanded="isOpen" @click="isOpen = !isOpen">
      <span class="t">{{ title }}</span
      ><span class="caret">{{ isOpen ? '▾' : '▸' }}</span>
      <span v-if="summary" class="sum" :class="{ warn }">{{ summary }}</span>
    </button>
    <div v-if="isOpen" class="grp-body"><slot /></div>
  </section>
</template>
