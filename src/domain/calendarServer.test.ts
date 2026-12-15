import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { runInNewContext } from 'node:vm'
import { describe, expect, it } from 'vitest'

// 구글 서비스를 부르지 않는 순수 함수만 꺼내 쓴다. 날짜 계산만 Utilities 대신 흉내 낸다.
const loadServer = () => {
  const context: Record<string, unknown> = {
    Utilities: { formatDate: (date: Date) => date.toISOString().slice(0, 10) },
  }
  runInNewContext(
    `${readFileSync(resolve(__dirname, '../../apps-script/Calendar.gs'), 'utf8')}
    this.server = { encodeStops_, decodeStops_, toEventResource_, matchesSearch_ }`,
    context,
  )
  return context.server as Record<string, (...args: unknown[]) => unknown>
}

const server = loadServer()

const stops = [
  { name: '시드니', start: '2027-02-05', end: '2027-02-08' },
  { name: '퍼스', start: '2027-02-08', end: '2027-02-12' },
]

describe('Calendar.gs 도시 구간', () => {
  it('일정 첫날부터 며칠째인지로 적어서, 일정을 옮겨도 구간이 따라간다', () => {
    const saved = server.encodeStops_(stops, '2027-02-05', '2027-02-14')

    expect(saved).toBe('[["시드니",0,3],["퍼스",3,7]]')
    expect(server.decodeStops_(saved, '2027-03-01', '2027-03-10')).toEqual([
      { name: '시드니', start: '2027-03-01', end: '2027-03-04' },
      { name: '퍼스', start: '2027-03-04', end: '2027-03-08' },
    ])
  })

  it('일정 밖으로 나간 구간은 잘라 내고, 이름 없는 구간은 버린다', () => {
    const saved = server.encodeStops_([{ name: '퍼스', start: '2027-02-01', end: '2027-02-20' }, { name: ' ', start: '2027-02-05', end: '2027-02-06' }], '2027-02-05', '2027-02-14')

    expect(saved).toBe('[["퍼스",0,9]]')
  })

  it('일정이 짧아져 넘치는 구간과 깨진 값은 버린다', () => {
    expect(server.decodeStops_('[["시드니",0,3],["퍼스",3,7]]', '2027-02-05', '2027-02-09')).toEqual([{ name: '시드니', start: '2027-02-05', end: '2027-02-08' }])
    expect(server.decodeStops_('깨진 값', '2027-02-05', '2027-02-09')).toEqual([])
    expect(server.decodeStops_(undefined, '2027-02-05', '2027-02-09')).toEqual([])
  })

  it('도시 구간이 없으면 일정에 아무것도 붙이지 않는다', () => {
    const base = { title: '호주', target: '공동', allDay: true, start: '2027-02-05', end: '2027-02-14', repeat: 'none' }
    const privateOf = (input: unknown) => (server.toEventResource_(input, true) as { extendedProperties: { private: Record<string, string> } }).extendedProperties.private

    expect(privateOf({ ...base, stops })).toEqual({ target: '공동', stops: '[["시드니",0,3],["퍼스",3,7]]' })
    expect(privateOf({ ...base, stops: [] })).toEqual({ target: '공동' })
    expect(privateOf(base)).toEqual({ target: '공동' })
  })
})

describe('Calendar.gs 일정 검색', () => {
  const item = { summary: '호주 Trip', extendedProperties: { private: { stops: '[["시드니",0,3],["퍼스",3,7]]' } } }

  it('제목의 일부만 적어도, 대소문자가 달라도 찾는다', () => {
    expect(server.matchesSearch_(item, '호')).toBe(true)
    expect(server.matchesSearch_(item, 'trip')).toBe(true)
    expect(server.matchesSearch_(item, '일본')).toBe(false)
  })

  it('도시 구간 이름으로도 찾고, 구간을 적어 둔 숫자에는 걸리지 않는다', () => {
    expect(server.matchesSearch_(item, '퍼스')).toBe(true)
    expect(server.matchesSearch_(item, '3')).toBe(false)
    expect(server.matchesSearch_({ summary: '치과' }, '치과')).toBe(true)
  })
})
