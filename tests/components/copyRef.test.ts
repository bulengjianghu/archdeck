// @vitest-environment jsdom
/**
 * 第二十九轮 E3（88 N1）：复制失败时退回 execCommand，仍失败就把引用文字显示出来、选好，手动复制。
 */
import { afterEach, describe, expect, it } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import CopyRef from '../../src/components/shared/CopyRef.vue'

const denyClipboard = () =>
  Object.defineProperty(navigator, 'clipboard', { value: { writeText: async () => Promise.reject(new Error('NotAllowedError')) }, configurable: true })

afterEach(() => {
  delete (document as { execCommand?: unknown }).execCommand
})

describe('E3 复制失败的退路', () => {
  it('剪贴板被禁止、execCommand 能用：照样写「已复制」，不出手动框', async () => {
    denyClipboard()
    let copied = 0
    ;(document as { execCommand?: unknown }).execCommand = (cmd: string) => (cmd === 'copy' ? (copied++, true) : false)
    const w = mount(CopyRef, { props: { text: 'arch evidence x' }, attachTo: document.body })
    await w.get('[data-testid="copy-ref"]').trigger('click')
    await flushPromises()
    expect(copied).toBe(1)
    expect(w.get('[data-testid="copy-ref"]').text()).toBe('已复制')
    expect(w.find('[data-testid="copy-ref-manual"]').exists()).toBe(false)
    w.unmount()
  })
  it('两条路都不行：显示引用文字、选好；收起后回到原样', async () => {
    denyClipboard()
    ;(document as { execCommand?: unknown }).execCommand = () => false
    const w = mount(CopyRef, { props: { text: '架构台 p · 引用', label: '复制给智能体的引用' }, attachTo: document.body })
    await w.get('[data-testid="copy-ref"]').trigger('click')
    await flushPromises()
    const box = w.get('[data-testid="copy-ref-manual"] textarea').element as HTMLTextAreaElement
    expect(box.value).toBe('架构台 p · 引用')
    expect(document.activeElement).toBe(box)
    expect([box.selectionStart, box.selectionEnd]).toEqual([0, box.value.length])
    expect(w.get('[data-testid="copy-ref"]').text()).toContain('手动复制')
    await w.get('[data-testid="copy-ref-manual"] button').trigger('click')
    expect(w.find('[data-testid="copy-ref-manual"]').exists()).toBe(false)
    expect(w.get('[data-testid="copy-ref"]').text()).toBe('复制给智能体的引用')
    w.unmount()
  })
})
