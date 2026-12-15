import { describe, expect, it } from 'vitest'
import type { CalendarEvent } from './calendar'
import { matchesSearch, mergeResults, onePerSeries, splitByToday } from './calendarSearch'

const event = (patch: Partial<CalendarEvent>): CalendarEvent => ({
  id: 'a',
  seriesId: null,
  originalStart: null,
  title: '치과 예약',
  allDay: true,
  start: '2026-12-20',
  end: '2026-12-20',
  target: '공동',
  repeat: 'none',
  ...patch,
})

describe('일정 검색', () => {
  it('제목의 일부나 도시 구간 이름으로 찾는다', () => {
    const trip = event({ title: '호주 Trip', stops: [{ name: '퍼스', start: '2027-02-07', end: '2027-02-11' }] })

    expect(matchesSearch(event({}), '치과')).toBe(true)
    expect(matchesSearch(trip, 'trip')).toBe(true)
    expect(matchesSearch(trip, '퍼스')).toBe(true)
    expect(matchesSearch(trip, '시드니')).toBe(false)
    expect(matchesSearch(trip, '  ')).toBe(false)
  })

  it('서버 결과에 없는 앱의 일정만 덧붙인다', () => {
    const merged = mergeResults([event({ id: 'a', title: '서버' })], [event({ id: 'a', title: '앱' }), event({ id: 'local-1' })])

    expect(merged.map(each => [each.id, each.title])).toEqual([
      ['a', '서버'],
      ['local-1', '치과 예약'],
    ])
  })

  it('반복 일정은 다가오는 가장 가까운 회차만, 다 지났으면 마지막 회차만 남긴다', () => {
    const weekly = ['2026-12-01', '2026-12-08', '2026-12-15', '2026-12-22'].map(day => event({ id: day, seriesId: 's', start: day, end: day }))

    expect(onePerSeries(weekly, '2026-12-10').map(each => each.id)).toEqual(['2026-12-15'])
    expect(onePerSeries(weekly, '2027-01-01').map(each => each.id)).toEqual(['2026-12-22'])
    expect(onePerSeries([...weekly, event({ id: 'single' })], '2026-12-10')).toHaveLength(2)
  })

  it('다가오는 일정은 가까운 순, 지난 일정은 최근 순으로 나눈다', () => {
    const events = ['2026-11-01', '2026-12-30', '2026-12-05', '2026-12-16'].map(day => event({ id: day, start: day, end: day }))
    const { upcoming, past } = splitByToday(events, '2026-12-15')

    expect(upcoming.map(each => each.id)).toEqual(['2026-12-16', '2026-12-30'])
    expect(past.map(each => each.id)).toEqual(['2026-12-05', '2026-11-01'])
  })

  it('오늘까지 이어지는 일정은 다가오는 쪽에 둔다', () => {
    const { upcoming } = splitByToday([event({ start: '2026-12-10', end: '2026-12-15' })], '2026-12-15')

    expect(upcoming).toHaveLength(1)
  })
})
