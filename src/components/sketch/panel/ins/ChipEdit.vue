<script setup lang="ts">
/**
 * 可增删的芯片（X43，ADR-0071）：已有的值一个一个芯片（悬停才出 ✕），最后是添加输入（虚线芯片）。
 * 添加输入可一次写几个（逗号、空白或换行分隔），Enter 或失焦交给调用方的 add；add 返回 false（校验不过）时输入原样留着、错误贴在字段下。
 * warn 里的值芯片变警示色（只提示，照收）。
 */
import { ref } from 'vue'

const props = withDefaults(
  defineProps<{
    items: readonly string[]
    add: (text: string) => boolean
    remove: (item: string) => void
    name: string
    placeholder?: string
    label?: string
    warn?: readonly string[]
    show?: (item: string) => string
  }>(),
  { placeholder: '＋ 添加', label: undefined, warn: () => [], show: (x: string) => x },
)
const text = ref('')
function commit() {
  if (!text.value.trim()) return void (text.value = '')
  if (props.add(text.value)) text.value = ''
}
function onKey(ev: KeyboardEvent) {
  if (ev.isComposing) return
  if (ev.key === 'Enter') {
    ev.preventDefault()
    commit()
  } else if (ev.key === 'Escape') {
    text.value = ''
    ;(ev.target as HTMLElement).blur()
  }
}
</script>

<template>
  <div class="chips" :data-chips="name">
    <span v-for="it in items" :key="it" class="chip" :class="{ warn: warn.includes(it) }" :data-chip="it">
      <code>{{ show(it) }}</code>
      <button type="button" class="x" :aria-label="`去掉 ${show(it)}`" @click="remove(it)">✕</button>
    </span>
    <span class="chip add">
      <input v-model="text" :name="name" :placeholder="placeholder" :aria-label="label ?? placeholder" @keydown="onKey" @blur="commit" />
    </span>
  </div>
</template>
