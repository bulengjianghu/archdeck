<script setup lang="ts">
/**
 * 认可前总览（TK-1，DL-38）：全设计的改动项（带号、按类别分组）、影响面（DL-7 第二十五轮修订：直接改动按分组、直接依赖者只看一跳、更远的牵连只给数，按当前描述估，DL-27）、
 * 涉及的场景；「确认认可」才写 design.yaml（status: accepted + 各张草图指纹）。认可后草图锁定、改动页签切任务模式。
 */
import { computed, nextTick, onMounted, ref } from 'vue'
import { CHANGE_KIND_LABELS } from '@/model'
import type { ApproveSay } from '@/state/desk/say'
import { useDesk } from '@/state/inject'

/** DR-25（ADR-0100）：从认可前说一说来——最终一轮即认可理由（公开），缺口与待定项一并写进决定记录 */
const props = defineProps<{ say?: ApproveSay }>()
const emit = defineEmits<{ close: []; accepted: [] }>()
const desk = useDesk()
const a = desk.edit.approval
const ov = computed(() => a.overview.value)
const busy = ref(false)
const reason = ref('')
const error = ref('')
const okBtn = ref<HTMLButtonElement | null>(null)
const scenarioName = (id: string) => desk.index.value?.scenarios.get(id)?.name ?? id
const moduleName = (id: string) => desk.index.value?.modules.get(id)?.name ?? id
const direct = computed(() => ov.value.direct)
/** DL-96 的三组（措辞是呈现层的事） */
const GROUP_LABEL = { structure: '结构改动', text: '文字改动', intent: '张级意图' } as const

async function confirm() {
  busy.value = true
  error.value = ''
  const r = props.say ? await a.accept(props.say.final, props.say) : await a.accept(reason.value)
  busy.value = false
  if (r.ok) {
    emit('accepted')
    emit('close')
  } else error.value = r.reason
}
function onKey(e: KeyboardEvent) {
  if (e.key === 'Escape') emit('close')
  e.stopPropagation()
}
onMounted(async () => {
  await nextTick()
  okBtn.value?.focus()
})
</script>

<template>
  <div class="mask" role="dialog" aria-modal="true" aria-label="认可前总览" data-testid="accept-dialog" @keydown="onKey" @click.self="emit('close')">
    <div class="box">
      <h3>认可设计「{{ desk.versions.design.value?.name }}」：最后看一眼后果</h3>
      <p class="lead">
        确认后设计进入「已认可」：记下各张草图的指纹（你接手这份设计）、写一条决定记录；「改动」页原号不变地变成任务单。要改先请智能体带你的原话回到起草。
      </p>
      <section>
        <h4>改动 {{ ov.total }} 项（全设计，相对基线）</h4>
        <p v-if="!ov.total" class="muted">没有改动：认可后任务单为空</p>
        <div v-for="g in ov.groups" :key="g.kind" class="group">
          <span class="kind">{{ CHANGE_KIND_LABELS[g.kind] }} {{ g.items.length }}</span>
          <ul>
            <li v-for="it in g.items" :key="it.n" data-testid="accept-item">
              <span class="no">#{{ it.n }}</span> {{ it.summary }} <span class="muted">· {{ it.mount }}</span>
            </li>
          </ul>
        </div>
      </section>
      <section v-if="ov.impact" data-testid="accept-impact">
        <h4>影响面 <span class="est">按当前描述估</span></h4>
        <p data-testid="accept-impact-summary">
          直接改动 <strong>{{ ov.impact.directCount }}</strong> 个模块<template v-if="ov.impact.fresh">（全是新框）</template> · 直接受影响
          <strong>{{ ov.impact.dependents.length }}</strong> 个（只看一跳）<template v-if="ov.impact.closure"> · 更远的牵连 {{ ov.impact.closure }} 个</template
          ><template v-if="ov.impact.scenarios.length"> · 涉及 {{ ov.impact.scenarios.length }} 个场景</template>
        </p>
        <div v-for="g in direct" :key="g.group" class="group" :data-group="g.group" data-testid="accept-impact-group">
          <span class="kind">{{ GROUP_LABEL[g.group] }} {{ g.modules.length }}</span>
          <p class="mods">{{ g.modules.map(moduleName).join('、') }}</p>
        </div>
        <details v-if="ov.impact.dependents.length" class="deps">
          <summary>直接受影响的 {{ ov.impact.dependents.length }} 个</summary>
          <p class="mods">{{ ov.impact.dependents.map(moduleName).join('、') }}</p>
        </details>
        <p v-if="ov.impact.scenarios.length" class="muted">场景：{{ ov.impact.scenarios.map(scenarioName).join('、') }}</p>
      </section>
      <section v-if="say" class="said" data-testid="accept-say">
        <h4>认可理由：你最后一轮的原话 <span class="est">公开</span></h4>
        <p class="final">{{ say.final }}</p>
        <p v-if="say.gaps.length" data-testid="accept-gaps">带缺口 {{ say.gaps.length }}：{{ say.gaps.map(g => g.note).join('；') }}</p>
        <p v-if="say.pending.length" data-testid="accept-pending">待定，先不实现：{{ say.pending.length }} 项（任务单里另列，不进待做）</p>
      </section>
      <label v-else class="why">
        <span>理由（可写，写进决定记录）</span>
        <input v-model="reason" data-testid="accept-reason" placeholder="如：草图与方案对齐" />
      </label>
      <p v-if="error" class="error" role="alert">{{ error }}</p>
      <div class="actions">
        <button @click="emit('close')">取消</button>
        <button ref="okBtn" class="ok" data-testid="accept-confirm" :disabled="busy" @click="confirm">{{ busy ? '认可中…' : '确认认可' }}</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.said .final {
  white-space: pre-wrap;
  padding: 8px 10px;
  border-radius: 8px;
  background: var(--surface-2);
  font-size: 13px;
  line-height: 1.55;
}
.why {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin-top: 8px;
  font-size: 12px;
  color: var(--text-2);
}
.why input {
  font: inherit;
  font-size: 13px;
}
.mask {
  position: fixed;
  inset: 0;
  z-index: 50;
  display: grid;
  place-items: center;
  background: rgb(20 26 36 / 28%);
}

.box {
  width: min(560px, calc(100vw - 32px));
  max-height: calc(100vh - 64px);
  overflow: auto;
  padding: 16px 18px;
  background: var(--surface);
  border-radius: var(--radius);
  box-shadow: 0 8px 28px rgb(0 0 0 / 18%);
  font-size: 12.5px;
}

h3 {
  margin: 0 0 6px;
  font-size: 14px;
}

h4 {
  margin: 12px 0 4px;
  font-size: 12.5px;
}

.lead,
.muted {
  color: var(--text-2);
}

.group {
  margin: 4px 0;
}

.kind {
  font-size: 11.5px;
  color: var(--text-2);
}

ul {
  margin: 2px 0;
  padding-left: 18px;
}

.mods {
  margin: 2px 0 0 12px;
  line-height: 1.5;
}

.deps summary {
  cursor: pointer;
  color: var(--text-2);
}

.no {
  font-family: var(--mono);
  color: var(--accent);
}

.est {
  margin-left: 6px;
  padding: 0 6px;
  border-radius: 8px;
  background: var(--accent-soft);
  color: var(--accent);
  font-weight: normal;
  font-size: 11px;
}

.error {
  color: var(--danger);
}

.actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 12px;
}

.ok {
  border-color: var(--accent);
  background: var(--accent);
  color: #fff;
}
</style>
