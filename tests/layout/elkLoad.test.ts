/** L52（第二十三轮 R8）：elk 加载失败不缓存，下一次布局重新加载 */
import { afterEach, describe, expect, it } from 'vitest'
import type { ELK } from 'elkjs/lib/elk-api'
import { getElk, resetElk } from '../../src/layout/graph'

afterEach(() => resetElk())

describe('L52 getElk', () => {
  it('加载失败：这次失败，下次重新加载（不必刷新）；成功后缓存同一个实例', async () => {
    let calls = 0
    const fake = {} as ELK
    const loader = () => (++calls === 1 ? Promise.reject(new Error('Worker 脚本取不到')) : Promise.resolve(fake))
    await expect(getElk(loader)).rejects.toThrow('Worker 脚本取不到')
    await Promise.resolve()
    expect(await getElk(loader)).toBe(fake)
    expect(await getElk(loader)).toBe(fake)
    expect(calls).toBe(2)
  })
})
