/**
 * 写事务（WR-5、DR-7）：锁（只凭本机持有进程已死接管、不删别人的新锁、外机的锁不接管）、日志提交点、中断恢复（prepared 回滚含决定记录截断，committed 前滚）。
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { JOURNAL_FILE, LOCK_FILE, WriteFailure, acquireLock, commitTx, diffOverlay, makeOverlay, recoverJournal, releaseLock } from '../../vite/write'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'arch-tx-'))
const P = path.join(root, 'p')
const gov = path.join(P, 'governance')
afterAll(() => fs.rmSync(root, { recursive: true, force: true }))

const write = (rel: string, text: string) => {
  fs.mkdirSync(path.dirname(path.join(P, rel)), { recursive: true })
  fs.writeFileSync(path.join(P, rel), text)
}
const read = (rel: string) => (fs.existsSync(path.join(P, rel)) ? fs.readFileSync(path.join(P, rel), 'utf8') : null)
const deadPid = () => {
  // 一个刚退出的进程号：本机且已不在
  const r = spawnSync(process.execPath, ['-e', 'process.stdout.write(String(process.pid))'], { encoding: 'utf8' })
  return Number(r.stdout)
}

beforeEach(() => {
  fs.rmSync(P, { recursive: true, force: true })
  write('system.yaml', 'system: { id: p }\n')
  write('a.yaml', 'a: 1\n')
  write('governance/decisions.jsonl', '{"old":1}\n')
})

describe('WR-5 提交与恢复', () => {
  const changes = () =>
    new Map<string, string | null>([
      ['a.yaml', 'a: 2\n'],
      ['b.yaml', 'b: 1\n'],
    ])

  it('提交：文件换上、记录追加一行、日志与锁清掉', () => {
    const lock = acquireLock(gov)
    commitTx(P, lock, changes(), '{"id":"D-1"}')
    releaseLock(lock)
    expect([read('a.yaml'), read('b.yaml')]).toEqual(['a: 2\n', 'b: 1\n'])
    expect(read('governance/decisions.jsonl')).toBe('{"old":1}\n{"id":"D-1"}\n')
    expect(fs.existsSync(path.join(gov, JOURNAL_FILE))).toBe(false)
    expect(fs.existsSync(path.join(gov, LOCK_FILE))).toBe(false)
  })

  for (const at of ['prepared', 'swapped', 'appended'] as const)
    it(`在 ${at} 之后中断 → 回滚：文件与决定记录一起撤回（什么都没写）`, () => {
      const lock = acquireLock(gov)
      expect(() => commitTx(P, lock, changes(), '{"id":"D-2"}', at)).toThrow(`crash:${at}`)
      releaseLock(lock)
      expect(recoverJournal(P)).toBe('rolled-back')
      expect([read('a.yaml'), read('b.yaml')]).toEqual(['a: 1\n', null])
      expect(read('governance/decisions.jsonl')).toBe('{"old":1}\n')
      expect(fs.readdirSync(P).some(f => f.includes('.tx-'))).toBe(false)
    })

  it('在 committed 之后中断 → 前滚：写成功，只清备份与日志', () => {
    const lock = acquireLock(gov)
    expect(() => commitTx(P, lock, changes(), '{"id":"D-3"}', 'committed')).toThrow('crash:committed')
    releaseLock(lock)
    expect(recoverJournal(P)).toBe('rolled-forward')
    expect([read('a.yaml'), read('b.yaml')]).toEqual(['a: 2\n', 'b: 1\n'])
    expect(read('governance/decisions.jsonl')).toBe('{"old":1}\n{"id":"D-3"}\n')
    expect(fs.readdirSync(P).some(f => f.includes('.tx-'))).toBe(false)
  })

  it('持有者自检：锁在途中被别人换掉 → 回滚、io、什么都没写', () => {
    const lock = acquireLock(gov)
    fs.writeFileSync(lock.file, JSON.stringify({ owner: 'someone-else', pid: process.pid, host: os.hostname(), startedAt: '' }))
    let err: unknown
    try {
      commitTx(P, lock, changes(), '{"id":"D-4"}')
    } catch (e) {
      err = e
    }
    expect(err).toBeInstanceOf(WriteFailure)
    expect((err as WriteFailure).code).toBe('io')
    expect([read('a.yaml'), read('governance/decisions.jsonl')]).toEqual(['a: 1\n', '{"old":1}\n'])
    fs.rmSync(lock.file)
  })
})

describe('WR-5 写锁', () => {
  it('本机且持有进程已死：接管；不凭时间', () => {
    fs.mkdirSync(gov, { recursive: true })
    fs.writeFileSync(path.join(gov, LOCK_FILE), JSON.stringify({ owner: 'dead', pid: deadPid(), host: os.hostname(), startedAt: '2000-01-01T00:00:00Z' }))
    const lock = acquireLock(gov, { waitMs: 500 })
    expect(JSON.parse(fs.readFileSync(lock.file, 'utf8')).owner).toBe(lock.owner)
    expect(fs.readdirSync(gov).filter(f => f.startsWith(`${LOCK_FILE}.stale`))).toEqual([])
    releaseLock(lock)
  })

  it('持有者活着（哪怕锁很旧）：一直等，超时 io，不抢', () => {
    fs.mkdirSync(gov, { recursive: true })
    const alive = JSON.stringify({ owner: 'alive', pid: process.pid, host: os.hostname(), startedAt: '2000-01-01T00:00:00Z' })
    fs.writeFileSync(path.join(gov, LOCK_FILE), alive)
    expect(() => acquireLock(gov, { waitMs: 300 })).toThrow(/等写锁超时/)
    expect(fs.readFileSync(path.join(gov, LOCK_FILE), 'utf8')).toBe(alive)
    fs.rmSync(path.join(gov, LOCK_FILE))
  })

  it('别的机器的锁：永不自动接管（io，提示人确认后删）', () => {
    fs.mkdirSync(gov, { recursive: true })
    fs.writeFileSync(path.join(gov, LOCK_FILE), JSON.stringify({ owner: 'x', pid: 1, host: 'another-host', startedAt: '' }))
    expect(() => acquireLock(gov, { waitMs: 300 })).toThrow(/另一台机器/)
    fs.rmSync(path.join(gov, LOCK_FILE))
  })
})

describe('副本与比对', () => {
  it('副本不含决定记录、锁与本机记录；比出新建、改、删', () => {
    write('governance/ledger.local.jsonl', 'x\n')
    const o = makeOverlay(P, 'p')
    expect(fs.existsSync(path.join(o.dir, 'governance/decisions.jsonl'))).toBe(false)
    expect(fs.existsSync(path.join(o.dir, 'governance/ledger.local.jsonl'))).toBe(false)
    fs.writeFileSync(path.join(o.dir, 'a.yaml'), 'a: 9\n')
    fs.writeFileSync(path.join(o.dir, 'c.yaml'), 'c\n')
    fs.rmSync(path.join(o.dir, 'system.yaml'))
    expect(Object.fromEntries(diffOverlay(P, o.dir))).toEqual({ 'a.yaml': 'a: 9\n', 'c.yaml': 'c\n', 'system.yaml': null })
    o.dispose()
  })
})
