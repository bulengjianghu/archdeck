<script setup lang="ts">
/**
 * 编辑层的节点记号（C8、X56，ADR-0089；原型 9、10、15 号）：草图里被改动的模块外圈一层改动晕（新 绿 / 改 琥珀 / 移 紫）、右上角一个徽标。
 * 用描边与徽标，不改节点本身的颜色（一个通道一个意思）。浏览时节点数据没有 edit，什么都不画。
 */
import { EDIT_STYLE } from '@/layout/canvas/editMarks'
import type { NodeData } from '@/layout/canvas'

defineProps<{ data: Pick<NodeData, 'edit'> }>()
</script>

<template>
  <template v-if="data.edit">
    <span class="edit-halo" :data-halo="data.edit.halo" :style="{ background: EDIT_STYLE.halo[data.edit.halo] }" aria-hidden="true" />
    <span v-if="data.edit.badge" class="edit-badge" data-testid="edit-badge" :style="{ background: EDIT_STYLE.badge[data.edit.halo] }">{{
      data.edit.badge
    }}</span>
  </template>
</template>

<style scoped>
/* 原型：节点外扩 6 px、圆角 10 的底色；徽标 22×14、圆角 3、白字 9.5 粗，压在右上角（上沿外 9 px、右沿外 4 px） */
.edit-halo {
  position: absolute;
  inset: -6px;
  border-radius: 10px;
  z-index: -1;
  pointer-events: none;
}
.edit-badge {
  position: absolute;
  top: -9px;
  right: -4px;
  min-width: 22px;
  height: 14px;
  padding: 0 3px;
  box-sizing: border-box;
  border-radius: 3px;
  color: #fff;
  font-size: 9.5px;
  font-weight: 700;
  line-height: 14px;
  text-align: center;
  pointer-events: none;
  z-index: 2;
}
</style>
