import { existsSync } from 'node:fs'
/** 独立开源仓库只带自项目描述（model/h5p-arch-desk）；试点项目夹具（h5player 等）不在本仓库时，涉及它的用例整体跳过（用例保留，夹具恢复即可运行） */
export const PILOT_FIXTURE = existsSync('model/h5player')
