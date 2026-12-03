<script setup lang="ts">
/**
 * 芯片列表（X43，ADR-0071；第二十八轮 IA-32）：设计在界面上只读——已有的值一个一个芯片，不再有 ✕ 与添加输入。
 * warn 里的值芯片变警示色（只提示）。add / remove 保留在签名里只为不动调用方（死代码清理另排）。
 */
withDefaults(
  defineProps<{
    items: readonly string[]
    add?: (text: string) => boolean
    remove?: (item: string) => void
    name: string
    placeholder?: string
    label?: string
    warn?: readonly string[]
    show?: (item: string) => string
  }>(),
  { add: undefined, remove: undefined, placeholder: '', label: undefined, warn: () => [], show: (x: string) => x },
)
</script>

<template>
  <div class="chips" :data-chips="name" data-readonly>
    <span v-for="it in items" :key="it" class="chip" :class="{ warn: warn.includes(it) }" :data-chip="it">
      <code>{{ show(it) }}</code>
    </span>
    <span v-if="!items.length" class="none">没有</span>
  </div>
</template>

<style scoped>
.none {
  font-size: 12px;
  color: var(--text-2);
}
</style>
