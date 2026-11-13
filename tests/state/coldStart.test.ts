/** R3（SK-26，C22）冷启动直开项目链接：项目列表数据到达后按地址栏重新解析一次 */
import { describe, expect, it } from 'vitest'
import { createMemoryHistory, createRouter } from 'vue-router'
import { coldStartTarget } from '../../src/state/sync/router'

describe('SK-26 冷启动路由', () => {
  it('地址栏是项目链接、路由停在列表：给出要去的路径；已在那里或不是项目链接：null', () => {
    expect(coldStartTarget('#/p/h5p-arch-desk', '/')).toBe('/p/h5p-arch-desk')
    expect(coldStartTarget('#/p/h5p-arch-desk/d/sketch-editor2/sketch', '/')).toBe('/p/h5p-arch-desk/d/sketch-editor2/sketch')
    expect(coldStartTarget('#/p/h5p-arch-desk', '/p/h5p-arch-desk')).toBeNull()
    expect(coldStartTarget('#/', '/')).toBeNull()
    expect(coldStartTarget('', '/')).toBeNull()
  })
  it('路由按它重新解析后进入项目', async () => {
    const C = { render: () => null }
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/', name: 'home', component: C },
        { path: '/p/:project', name: 'project', component: C },
      ],
    })
    await router.push('/')
    const to = coldStartTarget('#/p/h5p-arch-desk', router.currentRoute.value.fullPath)
    await router.replace(to!)
    expect(router.currentRoute.value.name).toBe('project')
    expect(router.currentRoute.value.params.project).toBe('h5p-arch-desk')
  })
})
