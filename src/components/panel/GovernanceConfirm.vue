<script setup lang="ts">
/**
 * own / baseline 的认可确认（ADR-0098 决策 3、PO-8；高保真 H20）：核对卡「认可 own ›」「认可新基线 ›」打开。二次确认、显示等价命令——
 * own：将登记的文件（与此刻的指纹）；baseline：拟写基线的违规数、环度与描述提交。理由可写，写进决定记录（和智能体执行时同一格式、同一处）。
 * 打开确认后文件又改过 → 「没执行：文件在你打开确认后又改过，请重新查看再认可 · 重新查看 ›」。只读 desk.governance、只发意图。
 */
import { computed, ref } from 'vue'
import { useDesk } from '@/state/inject'
import type { BaselinePreview, OwnPreview } from '@/state/useDeskState'

const desk = useDesk()
const g = desk.governance
const s = computed(() => g.state.value)
const reason = ref('')
const own = computed(() => (s.value?.kind === 'own' ? (s.value.preview as OwnPreview | null) : null))
const base = computed(() => (s.value?.kind === 'baseline' ? (s.value.preview as BaselinePreview | null) : null))
const cyc = (c: BaselinePreview['cycles']) => (typeof c === 'number' ? `${c}` : `模块 ${c.modules} · 文件 ${c.files}`)
const short = (x?: string | null) => (x ? x.slice(0, 8) : '—')
async function confirm() {
  const r = await g.confirm(reason.value)
  if (r?.ok) reason.value = ''
}
function close() {
  reason.value = ''
  g.close()
}
</script>

<template>
  <div
    v-if="s"
    class="mask"
    role="dialog"
    aria-modal="true"
    :aria-label="s.kind === 'own' ? '认可人拥有文件' : '认可新基线'"
    data-testid="governance-confirm"
    @click.self="close"
    @keydown.esc="close"
  >
    <div class="box">
      <h3>{{ s.kind === 'own' ? '认可人拥有文件（arch own）' : '认可新基线（arch baseline）' }}</h3>
      <p class="lead">
        {{
          s.kind === 'own'
            ? `认可这 ${own?.files.length ?? '…'} 个文件的当前内容归人所有，之后再改会在核对里报出`
            : '认可当前的违规与环度为新基线：之后只拦基线外新增的违规与环度上升'
        }}
      </p>
      <section>
        <h4>等价命令</h4>
        <pre class="cmd" data-testid="governance-command">{{ g.command.value }}</pre>
      </section>
      <p v-if="s.loading" class="muted">正在读取…</p>
      <p v-else-if="s.error" class="bad">{{ s.error }}</p>
      <section v-else-if="own">
        <h4>登记的文件 {{ own.files.length }} 个</h4>
        <ul class="files" data-testid="governance-files">
          <li v-for="f in own.files" :key="f.path">
            <code>{{ f.path }}</code>
            <span class="muted">{{ f.sha1 === null ? '已删 · 去掉条目' : `登记指纹 ${short(f.sha1)}` }}</span>
          </li>
        </ul>
      </section>
      <section v-else-if="base">
        <h4>拟写的基线</h4>
        <dl class="kv" data-testid="governance-baseline">
          <dt>违规</dt>
          <dd>{{ base.violations }} 处</dd>
          <dt>环度</dt>
          <dd>{{ cyc(base.cycles) }}</dd>
          <dt>源码提交</dt>
          <dd>
            <code>{{ short(base.sourceCommit) }}</code>
          </dd>
          <dt>描述提交</dt>
          <dd>
            <code>{{ short(base.descriptionCommit) }}</code>
          </dd>
        </dl>
      </section>
      <label class="why">
        <span>理由（写进决定记录）</span>
        <textarea
          v-model="reason"
          rows="2"
          data-testid="governance-reason"
          :placeholder="s.kind === 'own' ? '如：规则与骨架已和方案对齐，以此为准' : '如：这几处违规是已知存量，先收进基线'"
        />
      </label>
      <p class="muted small">确认后写一条决定记录：你 · 确认时间 · 理由；和智能体执行时写的记录同一格式、存在同一处</p>
      <p v-if="s.result?.ok" class="ok" data-testid="governance-result">{{ s.result.text }} · 已写决定记录</p>
      <p v-else-if="s.result" class="bad" data-testid="governance-result">
        没执行：{{ s.result.text }}
        <button v-if="s.result.stale" class="link" data-testid="governance-reload" @click="g.reload()">重新查看 ›</button>
      </p>
      <div class="acts">
        <button @click="close">{{ s.result?.ok ? '关闭' : '取消' }}</button>
        <button v-if="!s.result?.ok" class="primary" data-testid="governance-ok" :disabled="!s.preview || s.busy || !!s.result" @click="confirm">
          {{ s.busy ? '写入中…' : '确认认可' }}
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.mask {
  position: fixed;
  inset: 0;
  z-index: 60;
  display: grid;
  place-items: center;
  background: rgb(15 23 42 / 28%);
}
.box {
  width: min(520px, calc(100vw - 32px));
  max-height: calc(100vh - 64px);
  overflow: auto;
  padding: 16px 18px;
  border-radius: 12px;
  background: var(--surface);
  box-shadow:
    0 1px 2px rgb(15 23 42 / 5%),
    0 4px 14px rgb(15 23 42 / 7%);
  font-size: 13px;
}
h3 {
  margin: 0 0 6px;
  font-size: 15px;
}
h4 {
  margin: 10px 0 4px;
  font-size: 12px;
  color: var(--text-2);
}
.lead {
  margin: 0;
  color: var(--text-2);
}
.cmd {
  margin: 0;
  padding: 6px 8px;
  border-radius: 6px;
  background: var(--surface-2);
  font-family: ui-monospace, 'SF Mono', Menlo, monospace;
  font-size: 12px;
  white-space: pre-wrap;
}
.files {
  margin: 0;
  padding: 0;
  list-style: none;
}
.files li {
  display: flex;
  justify-content: space-between;
  gap: 8px;
  padding: 2px 0;
}
.kv {
  display: grid;
  grid-template-columns: auto 1fr;
  gap: 2px 12px;
  margin: 0;
}
.kv dt {
  color: var(--text-2);
}
.kv dd {
  margin: 0;
}
.why {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin-top: 10px;
  font-size: 12px;
  color: var(--text-2);
}
.why textarea {
  font: inherit;
  font-size: 13px;
}
.muted {
  color: var(--text-2);
}
.small {
  font-size: 11.5px;
}
.ok {
  color: #17663a;
}
.bad {
  color: #8a5608;
}
.link {
  border: none;
  background: none;
  padding: 0;
  color: var(--accent);
  cursor: pointer;
}
.acts {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 12px;
}
.primary {
  background: var(--accent);
  color: #fff;
  border: none;
  border-radius: 7px;
  padding: 4px 14px;
}
.primary:disabled {
  opacity: 0.5;
}
</style>
