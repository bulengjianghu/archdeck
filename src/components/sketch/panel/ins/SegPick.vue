<script setup lang="ts" generic="T extends string">
/**
 * 单选字段（X42，ADR-0071；第二十八轮 IA-32）：设计在界面上只读——只写出选中的那一项，不再给分段按钮。
 * name 写在元素上（data-name），选中值在 data-value，E2E 与单测按它找。
 */
const props = defineProps<{
  options: readonly { value: T; label: string; title?: string; cls?: string }[]
  value: T | null
  name: string
  label?: string
  rel?: boolean
  disabled?: boolean
  chips?: boolean
}>()
defineEmits<{ pick: [v: T] }>()
const chosen = () => props.options.find(o => o.value === props.value)
</script>

<template>
  <span
    class="seg-ro"
    :class="[chosen()?.cls]"
    :aria-label="label ?? name"
    :data-name="name"
    :data-value="value ?? ''"
    :title="chosen()?.title"
    data-readonly
    >{{ chosen()?.label ?? '—' }}</span
  >
</template>

<style scoped>
.seg-ro {
  font-size: 12.5px;
  color: var(--text);
}
</style>
