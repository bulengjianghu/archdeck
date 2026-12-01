/**
 * E2（第二十八轮 T5）：核对卡的分组方式——一次浏览会话里各核对卡共用一个选择（换主语不丢），不进 URL、不记本机。
 */
import { ref } from 'vue'
import type { TodoGrouping } from '@/state/desk/browse/todo'

export const todoGrouping = ref<TodoGrouping>('none')
