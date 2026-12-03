<script setup lang="ts">
/**
 * 文件依赖证据（K3、K10）的行内摘要。第二十八轮 IA-20（W6，依据只有一种开法）：行内只给一行摘要「代码事实 N 处（k 个文件）」，
 * 文件:行原样在「依据 ›」里看（预览位，与 `arch evidence` 同源），不再行内展开。anchor 是这批依赖所属的锚点（d:依赖 / r:关系）。
 */
import { computed } from 'vue'
import type { FileDep } from '@/model'
import EvidenceLink from './EvidenceLink.vue'

const props = defineProps<{ deps: readonly FileDep[]; anchor: string; /** 已废：行内不再列文件 */ limit?: number }>()
const files = computed(() => new Set(props.deps.map(d => d.from)).size)
const summary = computed(() => (props.deps.length ? `代码事实 ${props.deps.length} 处（${files.value} 个文件）` : '没有代码事实'))
</script>

<template>
  <div class="file-deps" :data-count="deps.length"><EvidenceLink :anchor="anchor" :summary="summary" /></div>
</template>

<style scoped>
.file-deps {
  margin: 2px 0 0;
}
</style>
