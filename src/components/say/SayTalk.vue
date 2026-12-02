<script setup lang="ts">
/**
 * 说一说的各轮（视图区正文，ADR-0100）：
 * - 认可前说一说（⑩a，G2、M1、R9）：只展开最新一轮，前几轮折叠；三项都满足才能「认可」，否则「认可（还差 N 项）」置灰、给「标记缺口并认可」。
 * - 讲给自己听（⑫）：各轮依次排开；「存为我的理解」（只给本人）、「再说一轮」。
 * 「再说一轮」只把光标放回对话条（不预填、不由 AI 起草）。
 */
import { computed, ref } from 'vue'
import { useDesk } from '@/state/inject'
import SayResponseCard from './SayResponseCard.vue'

const emit = defineEmits<{ accept: [] }>()
const desk = useDesk()
const say = desk.say
const s = computed(() => say.state.value.session!)
const approve = computed(() => s.value.purpose === 'approve')
const rounds = computed(() => s.value.rounds)
const view = computed(() => say.approveView())
const running = computed(() => rounds.value.some(r => r.status === 'running'))
const showAll = ref(false)
/** R9：认可前只展开最新一轮（含正在说的那一轮） */
const shown = computed(() => (approve.value && !showAll.value ? rounds.value.slice(-1) : rounds.value))
const folded = computed(() => (approve.value && !showAll.value ? rounds.value.slice(0, -1) : []))
const foldText = computed(() => folded.value.map(r => `第 ${r.n} 轮：${r.text.length > 18 ? `${r.text.slice(0, 18)}…` : r.text}`).join('；'))
const n = computed(() => rounds.value.length)
/** 检查单拦着；或 Q2：还有改动没有决定说明、也没标待定（认可端点会拒，SY-13、SY-43） */
const blocked = computed(() => {
  if (desk.edit.approval.acceptBlocked.value) return desk.edit.approval.acceptBlocked.value
  const left = desk.say.undecidedChanges()
  return left.length ? `还有 ${left.length} 项改动没有决定说明：在检查单里「标待定」，或让智能体补决定` : null
})
function again() {
  ;(document.getElementById('say-text') as HTMLTextAreaElement | null)?.focus()
}
</script>

<template>
  <div class="sy-th">
    <span
      ><b>说一说</b> · {{ approve ? '用你的话讲这次设计' : '讲给自己听' }}<template v-if="n"> · 第 {{ n }} 轮</template></span
    >
    <button class="sy-lk" :disabled="running" data-testid="say-close" title="收起说一说（视图区回到标签）" @click="say.close()">收起 ✕</button>
  </div>
  <div class="sy-body" data-testid="say-talk" :data-purpose="s.purpose">
    <template v-if="!n">
      <p class="sy-mut">
        {{
          approve
            ? '认可前先用你的话说一说：这次设计改了什么、为什么。智能体按「覆盖 · 一致 · 升维」三项回应，每轮只提最要紧的一两点。'
            : `用你的话讲讲「${s.label}」：它做什么、为什么这样分。智能体按「覆盖 · 一致 · 升维」三项回应。`
        }}
      </p>
      <p class="sy-mut">在下面的对话条里写（不预填，不由 AI 起草）。</p>
    </template>
    <button v-if="folded.length" class="sy-fold" data-testid="say-fold" @click="showAll = true">前 {{ folded.length }} 轮 › {{ foldText }}</button>
    <template v-for="r in shown" :key="r.turn">
      <div class="sy-turn">第 {{ r.n }} 轮 · 你</div>
      <div class="sy-human" data-testid="say-human">{{ r.text }}</div>
      <div v-if="r.status === 'running'" class="sy-agent wait" data-testid="say-wait"><div class="sy-gap">智能体在对着改动清单看你说的……</div></div>
      <div v-else-if="r.status === 'error'" class="sy-agent err" role="alert">
        <div class="sy-gap miss">
          <b>这一轮没有回应</b><span>{{ r.error }}</span>
        </div>
      </div>
      <SayResponseCard v-else-if="r.response" :response="r.response" :approve="approve" />
    </template>
    <template v-if="approve && n && !running">
      <div class="sy-acts">
        <button class="sy-btn" :class="{ pri: !view.done }" data-testid="say-again" @click="again">再说一轮</button>
        <button
          class="sy-btn"
          :class="{ pri: view.done }"
          :disabled="!view.done || !!blocked"
          data-testid="say-accept"
          :title="blocked ?? (view.done ? '三项都说到了：认可前最后看一眼后果' : '三项还没都满足；要先认可就「标记缺口并认可」')"
          @click="emit('accept')"
        >
          {{ view.done ? '认可' : `认可（还差 ${view.open} 条）` }}
        </button>
        <button v-if="!view.done && view.latest" class="sy-lk" data-testid="say-mark" @click="say.openMark()">标记缺口并认可</button>
      </div>
      <p v-if="!view.done && view.openText" class="sy-mut" data-testid="say-open-text">{{ view.openText }}</p>
      <p v-if="!view.done" class="sy-mut">
        点「标记缺口并认可」要写理由；理由里如果有「设计还没定」，会先问你：回设计补一条待定决定（推荐），还是仍要认可、把那项改动标「待定，先不实现」
      </p>
      <div class="sy-vis">谁能看到：你认可时的最后一轮会作为认可理由进设计记录；前几轮和猜的结果只给你看；如果标记缺口认可，缺口公开</div>
    </template>
    <template v-else-if="!approve && view.latest && !running">
      <div class="sy-acts">
        <button class="sy-btn pri" :disabled="s.saved" data-testid="say-save" @click="say.saveUnderstanding()">
          {{ s.saved ? '已存为我的理解' : '存为我的理解' }}
        </button>
        <button class="sy-btn" data-testid="say-again" @click="again">再说一轮</button>
      </div>
      <div class="sy-vis">「我的理解」是个人记录，只给你看，不写描述；下次回来可以拿它自测</div>
    </template>
  </div>
</template>

<style scoped>
.wait {
  color: var(--text-2);
}
.err {
  border-color: var(--danger-soft);
}
</style>
