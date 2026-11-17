<script setup lang="ts">
/**
 * 任务单里就地「认可偏差（写理由）」（LY-23、DL-94 之外的 R4.6）：已认可设计的待做项，每条还在的偏差旁一个小表单，
 * 理由必填，写进 design.yaml 的 accepted 并登记指纹（与设计面板「草图核验」同一个写端点 accept，X4）——只有草图、没有展开过轮次的设计也能用。
 * 写完随文件推送重新加载，这条偏差降为「已认可」，任务单重算。只发意图。
 */
import { useDesk } from '@/state/inject'
import WriteForm from '../panel/WriteForm.vue'

defineProps<{ deviations: readonly { key: string; message: string }[]; landing?: string }>()
const desk = useDesk()
</script>

<template>
  <ul v-if="desk.write.canAccept && deviations.length" class="devs" data-testid="task-deviations">
    <li v-for="d in deviations" :key="d.key" class="dev">
      <span class="msg" :title="d.key">{{ d.message }}</span>
      <WriteForm
        label="认可偏差（写理由）"
        :placeholder="`为什么这条偏差可以接受${landing === 'owner' ? '（这一项归人来做：分层、角色等意图在归档时晋升）' : ''}；写进 design.yaml 的 accepted`"
        :submit="t => desk.write.accept(d.key, t)"
        data-testid="task-accept-deviation"
      />
    </li>
  </ul>
</template>

<style scoped>
.devs {
  flex-basis: 100%;
  list-style: none;
  margin: 0;
  padding: 0 0 2px 28px;
  font-size: 11.5px;
}

.dev {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 2px 8px;
}

.msg {
  color: var(--text-2);
}
</style>
