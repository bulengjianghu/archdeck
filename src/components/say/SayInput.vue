<script setup lang="ts">
/**
 * 对话条「说一说」的输入（R2、G1，ADR-0100）：不预填、不由 AI 起草；发出即一轮说一说（主语与「问一问」同一个，芯片「关于：…」）。
 * 已开着的说一说（认可前 / 讲给自己听）接着说；没有时按当前主语开一个「讲给自己听」。AI 回合中只能停止。
 */
import { computed, ref } from 'vue'
import { useDesk } from '@/state/inject'
import { SAY_MAX_CHARS } from '@/state/desk/say'

const desk = useDesk()
const say = desk.say
const s = computed(() => say.state.value.session)
const text = ref('')
const running = computed(() => !!s.value && (s.value.rounds.some(r => r.status === 'running') || s.value.mark?.check?.status === 'running'))
const marking = computed(() => !!s.value?.mark)
const about = computed(() =>
  s.value ? (s.value.purpose === 'approve' ? '本设计' : s.value.label) : desk.dialogue.anchorText(desk.dialogue.state.value.anchor),
)
const placeholder = computed(() =>
  marking.value ? '在上面写「为什么先认可」' : s.value?.rounds.length ? '接着说…（不预填，不由 AI 起草）' : '用你的话说说你的理解…（不预填，不由 AI 起草）',
)
function send() {
  const t = text.value.trim()
  if (!t || running.value || marking.value) return
  say.send(t)
  text.value = ''
}
function onKey(e: KeyboardEvent) {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
    e.preventDefault()
    send()
  }
}
</script>

<template>
  <div class="say-input" data-testid="say-input">
    <label class="sr" for="say-text">说一说</label>
    <div class="inp">
      <textarea
        id="say-text"
        v-model="text"
        rows="1"
        :maxlength="SAY_MAX_CHARS"
        :placeholder="placeholder"
        :disabled="marking"
        data-testid="say-text"
        @keydown="onKey"
      />
      <button v-if="running" class="send stop" title="停止这一轮" aria-label="停止" @click="say.stop()">■</button>
      <button
        v-else
        class="send"
        :disabled="!text.trim() || marking"
        title="发出（Enter；Shift+Enter 换行）"
        aria-label="发送"
        data-testid="say-send"
        @click="send"
      >
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true">
          <path d="M12 19V5M6 11l6-6 6 6" />
        </svg>
      </button>
    </div>
    <span class="chip" data-testid="say-about">关于：{{ about }}</span>
  </div>
</template>

<style scoped>
.say-input {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 0 12px 12px;
}
.sr {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0 0 0 0);
}
.inp {
  min-height: 40px;
  border: 1px solid var(--border);
  border-radius: 10px;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 0 6px 0 12px;
  box-sizing: border-box;
  background: var(--surface);
}
.inp:focus-within {
  border-color: var(--accent);
}
.inp textarea {
  flex: 1;
  min-width: 0;
  min-height: 20px;
  max-height: 160px;
  field-sizing: content;
  border: 0;
  padding: 9px 0;
  resize: none;
  background: transparent;
  font: inherit;
  font-size: 13px;
  line-height: 20px;
  color: var(--text);
  outline: none;
}
.inp textarea::placeholder {
  color: var(--text-3);
}
.send {
  flex: none;
  width: 28px;
  height: 28px;
  display: grid;
  place-items: center;
  padding: 0;
  border: 0;
  border-radius: 8px;
  background: var(--accent);
  color: #fff;
  cursor: pointer;
}
.send:disabled {
  background: var(--surface-2);
  color: var(--text-3);
  cursor: not-allowed;
}
.send.stop {
  background: var(--text);
  font-size: 10px;
}
.chip {
  display: inline-flex;
  align-items: center;
  height: 22px;
  padding: 0 8px;
  border-radius: 999px;
  background: var(--surface-2);
  color: var(--text-2);
  font-size: 12px;
  align-self: flex-start;
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
