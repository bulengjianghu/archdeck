<script setup lang="ts">
/**
 * 去 GIX「等你」的链接（A1，底稿 §14.4：待办页删除，由 GIX「等你」与任务列表取代）：画布角标、核对卡卡顶、意图清单「查看偏差」共用。
 * 地址取自 55 §5 `/api/arch/pending` 回的 url（过滤到本项目）；GIX 没接上时写「GIX 没接上」、不可点，不发请求（55 §0）。
 * 新标签打开：GIX 是另一个产品，不在架构台里嵌。
 */
import { computed } from 'vue'
import { useDesk } from '@/state/inject'
import { useGixLink } from '@/state/sync/gix'
import { GIX_NOT_CONNECTED } from '@/model'

const props = defineProps<{ label?: string; title?: string }>()
const desk = useDesk()
const link = useGixLink(desk.project ?? '')
const url = computed(() => link.pending.value?.url ?? null)
const off = computed(() => link.connected.value === false)
</script>

<template>
  <a
    v-if="url && !off"
    class="gix-link"
    :href="url"
    target="_blank"
    rel="noopener"
    data-gix-waiting
    :title="props.title ?? '在 GIX「等你」里处理（新标签打开）'"
    ><slot>{{ props.label ?? '在 GIX 处理' }}</slot> ↗</a
  >
  <span v-else class="gix-link off muted" data-gix-waiting="off" :title="off ? '开发服务器没设 GIX_URL' : '正在问 GIX'">{{
    off ? GIX_NOT_CONNECTED : '连接 GIX…'
  }}</span>
</template>

<style scoped>
.gix-link {
  color: var(--accent);
  text-decoration: none;
  white-space: nowrap;
}

.gix-link:hover {
  text-decoration: underline;
}

.gix-link.off {
  color: var(--text-2);
  cursor: default;
}
</style>
