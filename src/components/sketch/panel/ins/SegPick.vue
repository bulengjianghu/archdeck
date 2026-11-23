<script setup lang="ts" generic="T extends string">
/**
 * 单选（X42，ADR-0071）：选项不超过 5 个用分段按钮（浅灰槽 + 白色选中块），超过的用单选芯片组；不用原生下拉。
 * name 写在组上（data-name），每个选项带 data-value，E2E 与单测按它找。
 */
const props = defineProps<{
  options: readonly { value: T; label: string; title?: string; cls?: string }[]
  value: T | null
  name: string
  label?: string
  /** 关系类型：选中块描类型色 */
  rel?: boolean
  disabled?: boolean
  /** 一律用单选芯片组（候选是数据、个数不定时：端口、总线、经由接口） */
  chips?: boolean
}>()
const emit = defineEmits<{ pick: [v: T] }>()
const asChips = () => props.chips || props.options.length > 5
const pick = (v: T) => !props.disabled && v !== props.value && emit('pick', v)
</script>

<template>
  <div :class="asChips() ? 'chips' : ['seg', { rel }]" role="radiogroup" :aria-label="label ?? name" :data-name="name" :data-value="value ?? ''">
    <button
      v-for="o in options"
      :key="o.value"
      type="button"
      role="radio"
      :class="[asChips() ? 'chip toggle' : '', o.cls, { on: o.value === value }]"
      :aria-checked="o.value === value"
      :data-value="o.value"
      :title="o.title"
      :disabled="disabled"
      @click="pick(o.value)"
    >
      {{ o.label }}
    </button>
  </div>
</template>
