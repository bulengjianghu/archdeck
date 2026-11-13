// @vitest-environment jsdom
/** EX-19（R1）：设计图解的 iframe 里引用设计记录——data-note 悬停显示原文、空元素填入、记录里没有的划删除线 */
import { JSDOM } from 'jsdom'
import { describe, expect, it } from 'vitest'
import { explainerSrcdoc } from '../../src/components/dock/explainerFrame'

const page = (body: string) => `<!doctype html><html><head><title>t</title></head><body>${body}</body></html>`

describe('EX-19 data-note', () => {
  it('有的条目：title 为原文，空元素填入；没有的划删除线；不给 notes 时都按没有', () => {
    const html = page('<span id="a" data-note="d1"></span><span id="b" data-note="l1">搬过去</span><span id="c" data-note="d9">没有</span>')
    const notes = { d1: 'd1 决定：放哪层 → 规则层', l1: 'l1 血缘（搬移）：新 ← 旧' }
    const d = new JSDOM(explainerSrcdoc(html, {}, 'http://desk.test', { notes }), { runScripts: 'dangerously' }).window.document
    expect(d.getElementById('a')!.textContent).toBe(notes.d1)
    expect(d.getElementById('b')!.textContent).toBe('搬过去')
    expect(d.getElementById('b')!.title).toBe(notes.l1)
    expect(d.getElementById('c')!.classList.contains('arch-missing')).toBe(true)
    const none = new JSDOM(explainerSrcdoc(html, {}, 'http://desk.test'), { runScripts: 'dangerously' }).window.document
    expect(none.getElementById('a')!.classList.contains('arch-missing')).toBe(true)
  })
})
