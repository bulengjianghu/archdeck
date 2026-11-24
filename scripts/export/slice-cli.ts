/**
 * 定位图的导出入口（SL-6，契约 X2，ADR-0094「导出走子进程」）：`arch slice` 起 vite-node 子进程跑它，stdin 给定位图的内容（SliceSpec 的 JSON），
 * 这里排布（Layout 的 layoutView 与 routeOverlay，同画布一套行引擎与走线器）并序列化成 SVG。
 *   npx vite-node scripts/export/slice-cli.ts -- <输出文件> < spec.json
 * SVG 写进输出文件（经管道交回的大输出会被截断）
 * 自描述里归「定位图导出」（present.canvas.export，呈现层）：它只把排好的结果画出来，不算规则；接入层只经子进程调它。
 */
import fs from 'node:fs'
import { layoutSlice } from './layoutSlice'
import { sliceSvg } from './svg'
import type { SliceSpec } from '../../src/model'

const chunks: Buffer[] = []
for await (const c of process.stdin) chunks.push(c as Buffer)
const spec = JSON.parse(Buffer.concat(chunks).toString('utf8')) as SliceSpec
const svg = sliceSvg(spec, await layoutSlice(spec))
const [out] = process.argv.slice(2).filter(a => a !== '--')
fs.writeFileSync(out, svg)
