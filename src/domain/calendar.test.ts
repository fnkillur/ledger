import { afterEach, describe, expect, it, vi } from 'vitest'
import { changedMonths, chipTitle, dayTone, eventsOnDay, gridRange, monthGrid, monthRuns, monthsAround, normalizeStops, stopsOnDay, targetLabel, weekLayout, withStopBars, type CalendarChange, type CalendarEvent } from './calendar'

const event = (overrides: Partial<CalendarEvent>): CalendarEvent => ({
  id: 'event',
  seriesId: null,
  originalStart: null,
  title: '일정',
  allDay: false,
  start: '2026-10-05T09:00:00+09:00',
  end: '2026-10-05T10:00:00+09:00',
  target: '공동',
  repeat: 'none',
  ...overrides,
})

describe('monthGrid', () => {
  it('일요일부터 시작하는 주로 그 달을 덮는다', () => {
    const grid = monthGrid('2026-10')

    expect(grid).toHaveLength(5)
    expect(grid[0][0]).toBe('2026-09-27')
    expect(grid.at(-1)![6]).toBe('2026-10-31')
  })

  it('6주에 걸친 달은 6줄', () => {
    expect(monthGrid('2026-08')).toHaveLength(6)
  })

  it('4주로 딱 떨어지는 달도 다음 주를 붙여 5줄로 보여준다', () => {
    const grid = monthGrid('2026-02')

    expect(grid).toHaveLength(5)
    expect(grid.at(-1)![6]).toBe('2026-03-07')
  })

  it('서버에 요청할 범위는 그리드의 첫날과 마지막 날', () => {
    expect(gridRange('2026-10')).toEqual({ start: '2026-09-27', end: '2026-10-31' })
  })
})

describe('eventsOnDay', () => {
  it('하루짜리 종일 일정은 다음 날에 보이지 않는다', () => {
    const allDay = event({ allDay: true, start: '2026-10-05', end: '2026-10-05' })

    expect(eventsOnDay([allDay], '2026-10-05')).toEqual([allDay])
    expect(eventsOnDay([allDay], '2026-10-06')).toEqual([])
  })

  it('여러 날 종일 일정은 마지막 날까지 보인다', () => {
    const trip = event({ allDay: true, start: '2026-10-05', end: '2026-10-07' })

    expect(eventsOnDay([trip], '2026-10-07')).toEqual([trip])
    expect(eventsOnDay([trip], '2026-10-08')).toEqual([])
  })

  it('자정을 넘는 시간 일정은 다음 날에도 보이고, 0시에 끝나면 다음 날엔 없다', () => {
    const night = event({ start: '2026-10-05T23:00:00+09:00', end: '2026-10-06T01:00:00+09:00' })
    const untilMidnight = event({ start: '2026-10-05T22:00:00+09:00', end: '2026-10-06T00:00:00+09:00' })

    expect(eventsOnDay([night], '2026-10-06')).toEqual([night])
    expect(eventsOnDay([untilMidnight], '2026-10-06')).toEqual([])
  })

  it('없음 → 종일 → 시작 시각 순으로 정렬한다', () => {
    const timed = event({ id: 'timed', start: '2026-10-05T09:00:00+09:00' })
    const early = event({ id: 'early', start: '2026-10-05T07:00:00+09:00', end: '2026-10-05T08:00:00+09:00' })
    const allDay = event({ id: 'allDay', allDay: true, start: '2026-10-05', end: '2026-10-05' })
    const none = event({ id: 'none', allDay: true, start: '2026-10-05', end: '2026-10-05', target: '없음' })

    expect(eventsOnDay([timed, allDay, early, none], '2026-10-05').map(item => item.id)).toEqual(['none', 'allDay', 'early', 'timed'])

    const noneEarly = event({ id: 'noneEarly', target: '없음', start: '2026-10-05T08:00:00+09:00', end: '2026-10-05T08:30:00+09:00' })
    expect(eventsOnDay([noneEarly, none], '2026-10-05').map(item => item.id)).toEqual(['none', 'noneEarly'])
  })
})

describe('dayTone', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('일요일·토요일과 다른 달 날짜, 오늘을 알려준다', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 9, 26, 12))

    expect(dayTone('2026-10-04', '2026-10')).toEqual({ weekday: 'sun', isOutside: false, isToday: false })
    expect(dayTone('2026-10-03', '2026-10')).toMatchObject({ weekday: 'sat' })
    expect(dayTone('2026-09-27', '2026-10')).toMatchObject({ isOutside: true })
    expect(dayTone('2026-10-26', '2026-10')).toEqual({ weekday: null, isOutside: false, isToday: true })
  })
})

describe('chipTitle', () => {
  it('생일·생신으로 끝나는 제목은 끝말을 케이크로 줄인다', () => {
    expect(chipTitle('장모님생신')).toBe('장모님🎂')
    expect(chipTitle('정윤이 생일')).toBe('정윤이🎂')
  })

  it('다른 제목과 생일이 중간에 든 제목은 그대로 둔다', () => {
    expect(chipTitle('마트 휴무')).toBe('마트 휴무')
    expect(chipTitle('생일 선물 사기')).toBe('생일 선물 사기')
  })
})

describe('weekLayout', () => {
  const week = monthGrid('2026-10')[1]

  it('여러 날 일정은 주 안에서 한 막대로, 주를 넘으면 잘린 쪽을 표시한다', () => {
    const trip = event({ id: 'trip', allDay: true, start: '2026-10-02', end: '2026-10-06' })

    expect(weekLayout(week, [trip], 3).bars).toEqual([{ event: trip, startColumn: 0, span: 3, row: 0, rowSpan: 2, continuesBefore: true, continuesAfter: false }])
  })

  it('겹치는 일정은 다른 줄에 놓고, 긴 일정을 먼저 놓는다', () => {
    const single = event({ id: 'single', allDay: true, start: '2026-10-05', end: '2026-10-05' })
    const long = event({ id: 'long', allDay: true, start: '2026-10-05', end: '2026-10-07' })
    const later = event({ id: 'later', allDay: true, start: '2026-10-07', end: '2026-10-07' })

    const rows = Object.fromEntries(weekLayout(week, [single, long, later], 6).bars.map(bar => [bar.event.id, bar.row]))
    expect(rows).toEqual({ long: 0, single: 2, later: 2 })
  })

  it('지난주에서 넘어온 일정은 하루만 남아도 이번 주 첫날 시작한 긴 일정보다 위에 놓는다', () => {
    const carried = event({ id: 'carried', allDay: true, start: '2026-10-01', end: '2026-10-04' })
    const fresh = event({ id: 'fresh', allDay: true, start: '2026-10-04', end: '2026-10-08' })

    const rows = Object.fromEntries(weekLayout(week, [fresh, carried], 6).bars.map(bar => [bar.event.id, bar.row]))
    expect(rows).toEqual({ carried: 0, fresh: 2 })
  })

  it('줄이 모자라면 마지막 줄은 +N 자리로 비우고 날짜별로 숨은 개수를 센다', () => {
    const items = ['a', 'b', 'c'].map(id => event({ id, allDay: true, start: '2026-10-05', end: '2026-10-05' }))

    const layout = weekLayout(week, items, 4)
    expect(layout.bars.map(bar => bar.event.id)).toEqual(['a'])
    expect(layout.hidden[1]).toBe(2)
    expect(layout.moreRow).toBe(2)
  })
})

describe('도시 구간', () => {
  const trip = event({
    id: 'trip',
    allDay: true,
    start: '2026-10-05',
    end: '2026-10-14',
    stops: [
      { name: '퍼스', start: '2026-10-08', end: '2026-10-14' },
      { name: '시드니', start: '2026-10-05', end: '2026-10-08' },
    ],
  })

  it('달력에는 여행 아래에 도시별 막대를 따로 놓고, 이동하는 날은 두 도시가 줄을 나눠 쓴다', () => {
    const bars = weekLayout(monthGrid('2026-10')[1], withStopBars([trip]), 8).bars

    expect(bars.map(bar => [bar.event.title, bar.startColumn, bar.span, bar.row])).toEqual([
      [trip.title, 1, 6, 0],
      ['시드니', 1, 4, 2],
      ['퍼스', 4, 3, 4],
    ])
  })

  it('이동하는 날에는 지나는 도시를 순서대로 알려 준다', () => {
    expect(stopsOnDay(trip, '2026-10-08').map(stop => stop.name)).toEqual(['시드니', '퍼스'])
    expect(stopsOnDay(trip, '2026-10-09').map(stop => stop.name)).toEqual(['퍼스'])
  })

  it('저장할 때 일정 밖은 잘라 내고, 이틀 넘게 겹치면 이동하는 하루만 겹치게 한다', () => {
    const stops = [
      { name: ' 퍼스 ', start: '2026-10-07', end: '2026-10-20' },
      { name: '시드니', start: '2026-10-01', end: '2026-10-09' },
      { name: '', start: '2026-10-05', end: '2026-10-06' },
      { name: '멜버른', start: '2026-10-20', end: '2026-10-22' },
    ]

    expect(normalizeStops(stops, '2026-10-05', '2026-10-14')).toEqual([
      { name: '시드니', start: '2026-10-05', end: '2026-10-07' },
      { name: '퍼스', start: '2026-10-07', end: '2026-10-14' },
    ])
  })
})

describe('targetLabel', () => {
  it('캘린더에서는 공동을 우리로, 없음을 지정일로 보여 준다', () => {
    const name = (person: string) => `${person} 이름`

    expect(['공동', '쿠리만쥬', '우사기', '기념일', '없음'].map(target => targetLabel(target as never, name))).toEqual([
      '우리',
      '쿠리만쥬 이름',
      '우사기 이름',
      '기념일',
      '지정일',
    ])
  })
})

describe('changedMonths', () => {
  const change = (overrides: Partial<CalendarChange>): CalendarChange => ({ id: 'x', seriesId: null, isSeries: false, start: null, end: null, originalStart: null, ...overrides })
  const loaded = ['2026-09', '2026-10', '2026-11', '2026-12']

  it('바뀐 일정이 걸친 달 중 받아 둔 달만 고른다', () => {
    const changes = [change({ start: '2026-10-30', end: '2026-11-02' }), change({ id: 'y', start: '2027-03-01T09:00:00+09:00', end: '2027-03-01T10:00:00+09:00' })]

    expect(changedMonths(changes, [], loaded)).toEqual(['2026-10', '2026-11'])
  })

  it('옮긴 일정은 받아 둔 예전 자리의 달도 다시 받는다', () => {
    const moved = change({ id: 'a', start: '2026-12-01', end: '2026-12-01' })

    expect(changedMonths([moved], [event({ id: 'a' })], loaded)).toEqual(['2026-10', '2026-12'])
  })

  it('지운 일정은 날짜가 없어서 받아 둔 일정에서 번호로 달을 찾고, 지운 반복 시리즈는 회차들의 달을 찾는다', () => {
    const events = [event({ id: 'a', start: '2026-09-10T09:00:00+09:00', end: '2026-09-10T10:00:00+09:00' }), event({ id: 'w-1', seriesId: 's', start: '2026-11-03T09:00:00+09:00', end: '2026-11-03T10:00:00+09:00' })]

    expect(changedMonths([change({ id: 'a' }), change({ id: 's' })], events, loaded)).toEqual(['2026-09', '2026-11'])
  })

  it('반복 시리즈 자체가 바뀌면 시작 달 이후 받아 둔 달을 모두 다시 받는다', () => {
    expect(changedMonths([change({ id: 's', isSeries: true, start: '2026-10-07', end: '2026-10-07' })], [], loaded)).toEqual(['2026-10', '2026-11', '2026-12'])
  })
})

describe('monthRuns', () => {
  it('이어진 달끼리 묶고, 묶음 길이를 넘으면 나눈다', () => {
    expect(monthRuns(['2026-12', '2026-10', '2026-11', '2027-03', '2027-01'])).toEqual([['2026-10', '2026-11', '2026-12', '2027-01'], ['2027-03']])
    expect(monthRuns(monthsAround('2026-11', 2, 2), 2)).toEqual([['2026-09', '2026-10'], ['2026-11', '2026-12'], ['2027-01']])
  })
})
