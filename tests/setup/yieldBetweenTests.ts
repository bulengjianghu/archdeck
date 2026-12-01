// 每条用例之后让出一次宏任务（68 §3.1，第二十八轮 T6 修复波）。
//
// vitest 的工作进程经 IPC 向主进程报进度（onTaskUpdate），等回复的计时器 60 秒。用例之间 vitest 只走微任务，
// 一个文件里一串同步的重活（布局量具、整树解析、同步起子进程）连起来就一直不进事件循环的 poll 阶段：
// 回复早到了也没人收，等终于让出时先跑的是计时器阶段，于是报 `Timeout calling "onTaskUpdate"`（用例本身全过）。
// 这里每条用例后用 setImmediate 让出一次，回复在下一条用例开始前就被收下；单条用例内部的同步段远小于 60 秒。
import { afterEach } from 'vitest'

afterEach(() => new Promise<void>(resolve => setImmediate(resolve)))
