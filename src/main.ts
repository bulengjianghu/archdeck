import { createApp } from 'vue'
import { createRouter, createWebHashHistory } from 'vue-router'
import './styles.css'
import App from './App.vue'
import ProjectList from './components/ProjectList.vue'
// 项目视图按路由懒加载：首页不加载画布、时序图与面板（ADR-0013）
const DeskView = () => import('./components/DeskView.vue')

const router = createRouter({
  history: createWebHashHistory(),
  routes: [
    { path: '/', name: 'home', component: ProjectList, meta: { title: '架构台' } },
    { path: '/p/:project', name: 'project', component: DeskView, props: true },
    // 设计版本（ADR-0002）
    { path: '/p/:project/d/:design/:revision', name: 'design', component: DeskView, props: true },
    // 持久草图版本（ADR-0024）：骨架等，可在画布上编辑
    { path: '/p/:project/i/:intent', name: 'intent', component: DeskView, props: true },
    // 提交版本（E5、E6）：描述在某个 git 提交时的快照，可选对比基线（另一个提交或 worktree）
    { path: '/p/:project/c/:commit/:base?', name: 'commit', component: DeskView, props: true },
    // 任务视角（TV-1，契约 X5）：从 GIX 深链进来——当前描述叠在被描述项目 head 提交的代码事实上；head、base 等在查询参数里
    { path: '/p/:project/t/:task', name: 'task', component: DeskView, props: true },
    { path: '/:pathMatch(.*)*', redirect: '/' },
  ],
})

// R3（SK-26）冷启动：懒加载的项目视图首次编译慢或加载失败（开发服务器预构建依赖后重载等）时，按地址栏重新解析一次
let retried = false
router.onError((_err, to) => {
  if (retried) return
  retried = true
  setTimeout(() => void router.replace(to.fullPath), 500)
})

createApp(App).use(router).mount('#app')
