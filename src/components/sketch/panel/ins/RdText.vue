<script setup lang="ts">
/**
 * 检视器的文字字段（X41，ADR-0071；第二十八轮 IA-32，ADR-0095）：设计在界面上只读——字段一律是阅读样式的正文，不再点击即输入。
 * 写字段归智能体（sketch write）；commit 等写入参数保留在签名里只为不动调用方（死代码清理另排），这里不调用。
 * 空值写占位说明（灰字，如「还没写」）。
 */
const props = withDefaults(
  defineProps<{
    value: string
    commit?: (v: string) => boolean | void | Promise<boolean | void>
    name?: string
    placeholder?: string
    multiline?: boolean
    required?: boolean
    error?: string
    mono?: boolean
    size?: 'title' | 'body' | 'inline'
    label?: string
  }>(),
  { commit: undefined, name: undefined, placeholder: '', error: '', size: 'body', label: undefined },
)
defineEmits<{ input: [v: string] }>()
const empty = () => !props.value.trim()
</script>

<template>
  <span
    class="rd ro"
    :class="[size, { mono, multi: multiline, empty: empty() }]"
    :data-name="name"
    :aria-label="label"
    data-readonly
    >{{ empty() ? placeholder || '还没写' : value }}</span
  >
</template>

<style scoped>
.rd.ro {
  display: inline-block;
  min-width: 0;
  cursor: text;
  user-select: text;
}
.rd.ro.multi {
  display: block;
  white-space: pre-wrap;
}
.rd.ro.empty {
  color: var(--text-2);
}
</style>
