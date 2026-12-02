<script setup lang="ts">
/**
 * 「复制给智能体的引用」（ADR-0098 决策 2、SPEC 第 0 节；第二十八轮 L-UI PO-22）：界面不改的事，复制一段话给人自己的智能体去办——
 * 次要按钮，不到处放；复制后按钮上短暂写「已复制」。文字由调用方给（视图状态层算好的引用或指令）。
 * 第二十九轮 E3（88 N1）：剪贴板被禁止时（内置浏览器、嵌入环境）先退回 execCommand('copy')；仍失败就把引用文字显示出来并选好，
 * 人手动复制（⌘C），点「收起」或按 Esc 关掉
 */
import { nextTick, ref } from 'vue'

const props = withDefaults(defineProps<{ text: string; label?: string; title?: string }>(), {
  label: '复制引用',
  title: '复制给你的智能体：界面不改，交给它去办',
})
const state = ref<'idle' | 'done' | 'manual'>('idle')
const box = ref<HTMLTextAreaElement | null>(null)

/** 老办法：临时文本框选中后 execCommand('copy')；不支持或被拒时返回 false */
function legacyCopy(text: string): boolean {
  const ta = document.createElement('textarea')
  ta.value = text
  ta.setAttribute('readonly', '')
  ta.style.position = 'fixed'
  ta.style.opacity = '0'
  document.body.appendChild(ta)
  ta.select()
  try {
    return document.execCommand?.('copy') === true
  } catch {
    return false
  } finally {
    ta.remove()
  }
}

async function copy() {
  let ok = false
  try {
    await navigator.clipboard.writeText(props.text)
    ok = true
  } catch {
    ok = legacyCopy(props.text)
  }
  if (ok) {
    state.value = 'done'
    setTimeout(() => (state.value = 'idle'), 1800)
    return
  }
  state.value = 'manual'
  await nextTick()
  box.value?.focus()
  box.value?.select()
}
const close = () => (state.value = 'idle')
</script>

<template>
  <button type="button" class="copy-ref" data-testid="copy-ref" :title="title" @click="copy">
    {{ state === 'done' ? '已复制' : state === 'manual' ? '没能自动复制 · 请手动复制下面这段' : label }}
  </button>
  <span v-if="state === 'manual'" class="copy-manual" data-testid="copy-ref-manual">
    <textarea ref="box" class="copy-box" readonly rows="3" :value="text" @focus="box?.select()" @keydown.esc="close" />
    <button type="button" class="copy-ref" @click="close">收起</button>
  </span>
</template>

<style scoped>
.copy-ref {
  border: none;
  background: none;
  padding: 0;
  color: var(--accent);
  font-size: 12px;
  cursor: pointer;
  white-space: nowrap;
}
.copy-ref:hover {
  text-decoration: underline;
}
.copy-manual {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  width: 100%;
  margin-top: 4px;
}
.copy-box {
  flex: 1;
  min-width: 0;
  font: 12px/1.4 var(--mono, ui-monospace, monospace);
  color: var(--text);
  background: var(--bg);
  border: 1px solid var(--border);
  border-radius: 4px;
  padding: 4px 6px;
  resize: vertical;
}
</style>
