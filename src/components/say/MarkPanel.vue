<script setup lang="ts">
/**
 * 标记缺口并认可（⑩c，G2、P2、S5-3）：列出要标记的缺口（理解缺口计数），写「为什么先认可」；
 * 理由交给智能体按设计结构识别「设计未定」（这项改动在设计记录里没有对应决定，SPEC §3.1，不按关键词）——识别出来就二选一：
 * 回设计补一条待定决定（推荐，回到起草的对话）· 仍要认可：该改动标「待定，先不实现」（SY-7）。
 */
import { computed } from 'vue'
import { useDesk } from '@/state/inject'
import { SAY_DIMENSIONS } from '@/model'
import { sayRefs } from './sayRefs'

const emit = defineEmits<{ accept: [] }>()
const desk = useDesk()
const say = desk.say
const refs = sayRefs(desk)
const s = computed(() => say.state.value.session!)
const m = computed(() => s.value.mark!)
const view = computed(() => say.approveView())
const understanding = computed(() => view.value.gaps.filter(g => g.kind === 'understanding'))
const undecided = computed(() => view.value.gaps.filter(g => g.kind === 'undecided'))
const unresolved = computed(() => say.unresolved())
const check = computed(() => m.value.check)
const checking = computed(() => check.value?.status === 'running')
const checked = computed(() => check.value?.status === 'done' || check.value?.status === 'error')
const dimLabel = (k?: string) => SAY_DIMENSIONS.find(d => d.key === k)?.label ?? '缺口'
/** 检查单拦着；或 Q2：还有改动没有决定说明、也没标待定（认可端点会拒，SY-13、SY-43） */
const blocked = computed(() => {
  if (desk.edit.approval.acceptBlocked.value) return desk.edit.approval.acceptBlocked.value
  // 「仍要认可：标待定」这一下会把识别出的设计未定标上待定，它们不算
  const marking = new Set(desk.say.unresolved())
  const left = desk.say.undecidedChanges().filter(k => !marking.has(k))
  return left.length ? `还有 ${left.length} 项改动没有决定说明：在检查单里「标待定」，或让智能体补决定` : null
})

function next() {
  if (!checked.value) return say.checkReason()
  if (!unresolved.value.length) emit('accept')
}
/** 推荐：回到设计补一条决定——问一问里预填一句（不发送），说一说留着 */
function backToDesign() {
  const items = unresolved.value.map(k => refs.changeText(k)).join('、')
  say.closeMark()
  say.setBarMode('ask')
  desk.dialogue.ask(`请在设计记录里为改动 ${items} 补一条决定（写明基于哪条原则或结论）；还没定的写成待定决定。`)
}
function markAndAccept() {
  say.markPending(unresolved.value)
  emit('accept')
}
</script>

<template>
  <div class="sy-th">
    <span><b>标记缺口并认可</b> · 先写为什么先认可</span>
    <button class="sy-lk" :disabled="checking" data-testid="mark-back" @click="say.closeMark()">‹ 回到说一说</button>
  </div>
  <div class="sy-body" data-testid="mark-panel">
    <div class="sy-grp" data-testid="mark-gaps">
      <div class="sy-gh">
        <span>要标记的缺口</span><span>{{ understanding.length }}</span>
      </div>
      <div v-for="(g, k) in understanding" :key="k" class="sy-it">
        <b>{{ dimLabel(g.dimension) }}</b
        ><span
          >{{ g.note }}<template v-if="g.change">（{{ refs.changeTag(g.change) }}）</template></span
        >
      </div>
      <div v-for="(g, k) in undecided" :key="`u${k}`" class="sy-it soft">
        <b>设计未定 · 不计数</b><span>{{ g.change ? refs.changeText(g.change) : '' }}：{{ g.note }}</span>
      </div>
      <div v-if="!understanding.length && !undecided.length" class="sy-it"><span class="sy-mut">最新一轮没有还差的项</span></div>
    </div>
    <label class="sy-h" for="mark-reason">你为什么先认可</label>
    <textarea
      id="mark-reason"
      class="sy-ta"
      :value="m.reason"
      :disabled="checking"
      placeholder="写你自己的理由（公开，进认可记录）"
      data-testid="mark-reason"
      @input="say.setReason(($event.target as HTMLTextAreaElement).value)"
    />
    <div v-if="checking" class="sy-card" data-testid="mark-checking"><span class="sy-mut">智能体在看理由里有没有「设计还没定」……</span></div>
    <div v-else-if="check?.status === 'error'" class="sy-card warn" role="alert">
      <span>没能识别（{{ check.error }}）：仍可认可，缺口照样公开</span>
    </div>
    <template v-if="checked && unresolved.length">
      <div class="sy-card warn" data-testid="mark-undecided">
        <span
          ><b>⚠ 智能体判断：</b
          ><template v-for="(g, k) in undecided" :key="k">{{ g.change ? `${refs.changeTag(g.change)}：` : '' }}{{ g.note }}；</template
          >这是设计未定，不是理解缺口</span
        >
        <span class="sy-mut">依据 › 改动清单与设计记录的决定对照 · 理解缺口与设计未定分开计：设计未定不算进「带缺口」</span>
      </div>
      <button class="sy-btn pri wide" data-testid="mark-back-design" @click="backToDesign">回设计补一条待定决定（推荐）</button>
      <button class="sy-btn wide" :disabled="!!blocked" :title="blocked ?? ''" data-testid="mark-pending" @click="markAndAccept">
        仍要认可：标「待定，先不实现」
      </button>
    </template>
    <button
      v-else
      class="sy-btn pri wide"
      :disabled="!m.reason.trim() || checking || (checked && !!blocked)"
      :title="checked ? (blocked ?? '') : '先让智能体看一眼理由里有没有「设计还没定」'"
      data-testid="mark-next"
      @click="next"
    >
      {{ checked ? `标记缺口并认可（带缺口 ${understanding.length}）` : '看一眼理由，再认可' }}
    </button>
    <div class="sy-vis">谁能看到：认可后，你最后一轮的原话、标记的缺口和这段理由都进设计记录，公开；前几轮的话和猜的结果只给你看</div>
  </div>
</template>
