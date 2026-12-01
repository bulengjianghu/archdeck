<script setup lang="ts">
/**
 * 画布页头「…」里随版本出现的几项（第二十八轮波 3 G：信息条并进画布页头，H12）：
 * - 设计的草图：「复制展开指令」（复制给智能体的引用，IA-37；认可后锁定时不出现）；
 * - 提交版本 / 设计轮次：「说明与变更清单」（根层面板）。
 * 只复制、只导航；结果一句经 note 交给页头显示。
 */
import { computed } from 'vue'
import { useDesk } from '@/state/inject'

const props = defineProps<{ mode: 'commit' | 'round' | 'sketch'; close: () => void }>()
const emit = defineEmits<{ note: [text: string] }>()
const desk = useDesk()
const e = desk.edit
const canCopy = computed(() => props.mode === 'sketch' && e.active.value && e.target?.kind === 'design' && !e.statusLock.value)

async function copyExpand() {
  props.close()
  try {
    const r = await e.saveAndHandToAi()
    if (!r.ok) return emit('note', r.reason)
    await navigator.clipboard.writeText(r.prompt)
    emit('note', '已复制展开指令：贴给你的智能体，它按指令展开一轮')
  } catch {
    emit('note', '复制到剪贴板失败')
  }
}
function showNotes() {
  props.close()
  const idx = desk.index.value
  if (idx) desk.goTo(idx.rootId, null)
}
</script>

<template>
  <button
    v-if="canCopy"
    class="it"
    role="menuitem"
    data-testid="copy-expand"
    title="把各张草图全文、变更摘要与展开规则复制到剪贴板，交给你的智能体"
    @click="copyExpand"
  >
    <span>复制展开指令</span><span class="k">复制给智能体的引用</span>
  </button>
  <button v-if="mode !== 'sketch'" class="it" role="menuitem" data-testid="version-notes" title="根层面板：设计说明与变更清单" @click="showNotes">
    <span>说明与变更清单</span>
  </button>
</template>
