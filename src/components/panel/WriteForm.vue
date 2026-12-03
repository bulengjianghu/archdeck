<script setup lang="ts">
/**
 * 写入人拥有的文件的小表单（B1–B5，ADR-0019）：先收起为一个按钮，展开后填一段文字提交；
 * 成功后显示写进了哪个文件（页面随文件变化自动刷新，N5），失败显示原因。
 * 第二十八轮（W7、ADR-0098 决策 3）：只用于认可类（认可偏差、例外、忽略、写理由放行），都写决定记录；
 * 文字本身不是理由的（忽略的 glob）另有一栏理由（reason），必填，两栏都填才能提交。
 */
import { ref } from 'vue'
import type { WriteOutcome } from '@/state/useDeskState'

const props = defineProps<{
  /** 收起时按钮上的字，如「加例外」 */
  label: string
  placeholder?: string
  /** 展开时的初值 */
  initial?: string
  multiline?: boolean
  /** 一键填入的候选（如忽略整个目录） */
  presets?: { label: string; value: string }[]
  /** 另有一栏必填的理由时，它的占位说明（如忽略：文字是 glob，理由另写） */
  reason?: string
  submit: (text: string, reason: string) => Promise<WriteOutcome>
}>()

const open = ref(false)
const text = ref(props.initial ?? '')
const why = ref('')
const busy = ref(false)
const ready = () => !!text.value.trim() && (!props.reason || !!why.value.trim())
const result = ref<WriteOutcome | null>(null)

async function onSubmit() {
  if (!ready() || busy.value) return
  busy.value = true
  result.value = await props.submit(text.value, why.value.trim())
  busy.value = false
  if (result.value.ok) {
    open.value = false
    text.value = props.initial ?? ''
    why.value = ''
  }
}
</script>

<template>
  <div class="write-form">
    <button v-if="!open" class="link" @click="open = true">{{ label }}</button>
    <form v-else @submit.prevent="onSubmit">
      <textarea v-if="multiline" v-model="text" :placeholder="placeholder" rows="3" :aria-label="label" />
      <input v-else v-model="text" :placeholder="placeholder" :aria-label="label" />
      <input v-if="reason" v-model="why" class="why" :placeholder="reason" aria-label="理由（写进决定记录）" />
      <div class="row">
        <button v-for="p in presets ?? []" :key="p.value" type="button" class="preset" @click="text = p.value">{{ p.label }}</button>
        <span class="spacer" />
        <button type="button" @click="open = false">取消</button>
        <button type="submit" class="primary" :disabled="busy || !ready()">{{ busy ? '写入中…' : '写入' }}</button>
      </div>
    </form>
    <p v-if="result?.ok" class="ok">
      已写入<template v-if="result.file">
        <code>{{ result.file }}</code></template
      >{{ result.decision ? ' · 已写决定记录' : '' }}，页面随之刷新。
    </p>
    <p v-else-if="result" class="err">{{ result.error }}</p>
  </div>
</template>

<style scoped>
.write-form {
  margin-top: 4px;
  font-size: 12px;
}

form {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

textarea,
input {
  width: 100%;
  box-sizing: border-box;
  font: inherit;
  padding: 4px 6px;
  border: 1px solid var(--border);
  border-radius: 6px;
  background: var(--surface);
  color: var(--text);
}

.row {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  align-items: center;
}

.row button {
  font-size: 11.5px;
  padding: 1px 8px;
}

.spacer {
  flex: 1;
}

.primary {
  border-color: var(--accent);
  color: var(--accent);
  font-weight: 600;
}

.ok {
  margin: 4px 0 0;
  color: var(--diff-added);
}

.err {
  margin: 4px 0 0;
  color: var(--danger);
}

code {
  word-break: break-all;
}
</style>
