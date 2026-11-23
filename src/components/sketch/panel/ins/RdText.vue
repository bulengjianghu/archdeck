<script setup lang="ts">
/**
 * 阅读样式的文字字段（X7g、X41，ADR-0071）：默认像正文（悬停浅底），点击即是输入框（描强调色框）；
 * 单行 Enter、多行 ⌘/Ctrl+Enter 或失焦提交一步，值没变不提交；Esc 放弃。commit 返回 false（模型层拒绝或人取消）时值回到提交前，
 * 原因由调用方贴在字段下（error）。多行字段随内容自动长高。
 */
import { nextTick, onMounted, ref, watch } from 'vue'

const props = withDefaults(
  defineProps<{
    value: string
    commit: (v: string) => boolean | void | Promise<boolean | void>
    name?: string
    placeholder?: string
    multiline?: boolean
    /** 名称这类不能为空的：清空后失焦回到原值，不提交 */
    required?: boolean
    error?: string
    mono?: boolean
    size?: 'title' | 'body' | 'inline'
    label?: string
  }>(),
  { name: undefined, placeholder: '', error: '', size: 'body', label: undefined },
)
const emit = defineEmits<{ input: [v: string] }>()
const v = ref(props.value)
watch(
  () => props.value,
  x => {
    v.value = x
    void nextTick(grow)
  },
)
const el = ref<HTMLInputElement | HTMLTextAreaElement | null>(null)
function grow() {
  const t = el.value
  if (!props.multiline || !t) return
  t.style.height = 'auto'
  t.style.height = `${t.scrollHeight + 2}px`
}
onMounted(grow)
let skip = false
async function done() {
  if (skip) return void (skip = false)
  const now = v.value.trim()
  if (now === props.value.trim()) return void (v.value = props.value)
  if (props.required && !now) return void (v.value = props.value)
  const ok = await props.commit(now)
  if (ok === false) v.value = props.value
}
function onKey(ev: KeyboardEvent) {
  if (ev.isComposing) return
  if (ev.key === 'Escape') {
    v.value = props.value
    emit('input', v.value)
    skip = true
    ;(ev.target as HTMLElement).blur()
    ev.stopPropagation()
    return
  }
  // 回车阻止缺省：否则同一次按键的 keypress 会落到确认对话框刚获得焦点的按钮上，直接确认
  if (ev.key === 'Enter' && (!props.multiline || ev.metaKey || ev.ctrlKey)) {
    ev.preventDefault()
    ;(ev.target as HTMLElement).blur()
  }
}
function onInput() {
  emit('input', v.value)
  grow()
}
</script>

<template>
  <textarea
    v-if="multiline"
    ref="el"
    v-model="v"
    class="rd"
    :class="[size, { invalid: !!error, mono }]"
    :name="name"
    :placeholder="placeholder"
    :aria-label="label"
    rows="1"
    @input="onInput"
    @blur="done"
    @keydown="onKey"
  />
  <input
    v-else
    ref="el"
    v-model="v"
    class="rd"
    :class="[size, { invalid: !!error, mono }]"
    :name="name"
    :placeholder="placeholder"
    :aria-label="label"
    :size="size === 'inline' ? Math.max(4, v.length + 1) : undefined"
    @input="onInput"
    @blur="done"
    @keydown="onKey"
  />
</template>
