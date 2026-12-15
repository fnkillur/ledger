import { shiftMonth, toDateKey } from '../utils/format'
import type { Person } from './types'

// '없음'은 지정일(마트 휴무 같은 날짜 정보)이다. 예전에 저장한 값이라 이름을 바꾸지 않는다.
export type CalendarTarget = '공동' | Person | '기념일' | '없음'
export type Repeat = 'none' | 'daily' | 'weekly' | 'monthly' | 'yearly'
export type RepeatScope = 'one' | 'following' | 'all'

// 종일 일정의 start/end는 'YYYY-MM-DD'이고 end는 마지막 날(포함)이다. 시간 일정은 ISO 문자열.
// 구글 '대한민국의 휴일' 캘린더에서 쉬는 날만 받아 온다. 같은 날이 겹치면 이름을 이어 붙여 하루 한 줄로 둔다.
export type Holiday = { date: string; name: string }

const HOLIDAY_ID_PREFIX = 'holiday:'

// 여행처럼 여러 날 이어지는 일정 안의 도시별 구간. start/end는 'YYYY-MM-DD'(포함)이고, 이동하는 날은 앞뒤 도시가 하루 겹친다.
export type EventStop = { name: string; start: string; end: string }

export type CalendarEvent = {
  id: string
  seriesId: string | null
  originalStart: string | null
  title: string
  allDay: boolean
  start: string
  end: string
  target: CalendarTarget
  repeat: Repeat
  stops?: EventStop[]
}

// start는 회차의 지금 시작 시각. 따로 옮겨 둔 회차를 '전체'로 고칠 때 기준이 된다.
export type CalendarEventRef = Pick<CalendarEvent, 'id' | 'seriesId' | 'originalStart'> & { start?: string }

// rrule·recurrence는 TimeTree 가져오기 전용: 있으면 repeat 대신 원문 규칙(RRULE/EXDATE/RDATE 줄)을 쓴다.
export type CalendarEventInput = Omit<CalendarEvent, 'id' | 'seriesId' | 'originalStart'> & {
  ref?: CalendarEventRef
  rrule?: string
  recurrence?: string[]
}

export const CALENDAR_TARGETS: CalendarTarget[] = ['공동', '쿠리만쥬', '우사기', '기념일', '없음']

// 누가 하는 일정이 아니라 그날의 정보(기념일·지정일)라서, 달력에서 공휴일처럼 따로 보여 준다.
export const isDayInfo = (target: CalendarTarget): target is '기념일' | '없음' => target === '기념일' || target === '없음'
export const REPEATS: Repeat[] = ['none', 'daily', 'weekly', 'monthly', 'yearly']

// TimeTree에서 쓰던 색을 이어서, 공동은 검정·쿠리만쥬는 초록·우사기는 노랑 계열로 칠한다.
export const TARGET_TONE: Record<CalendarTarget, string> = {
  공동: 'target-shared',
  쿠리만쥬: 'target-kurimanju',
  우사기: 'target-usagi',
  기념일: 'target-anniversary',
  없음: 'target-none',
}

export const REPEAT_LABEL: Record<Repeat, string> = {
  none: '안 함',
  daily: '매일',
  weekly: '매주',
  monthly: '매월',
  yearly: '매년',
}

const MIN_WEEKS = 5

const pad = (value: number) => String(value).padStart(2, '0')

const toKey = (date: Date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`

const fromKey = (dateKey: string) => {
  const [year, month, day] = dateKey.split('-').map(Number)
  return new Date(year, month - 1, day)
}

export const addDays = (dateKey: string, days: number) => {
  const date = fromKey(dateKey)
  date.setDate(date.getDate() + days)
  return toKey(date)
}

export const monthGrid = (monthKey: string): string[][] => {
  const [year, month] = monthKey.split('-').map(Number)
  const first = new Date(year, month - 1, 1)
  const daysInMonth = new Date(year, month, 0).getDate()
  const weeks = Math.max(MIN_WEEKS, Math.ceil((first.getDay() + daysInMonth) / 7))
  const gridStart = addDays(toKey(first), -first.getDay())
  return Array.from({ length: weeks }, (_, week) => Array.from({ length: 7 }, (_, day) => addDays(gridStart, week * 7 + day)))
}

export const gridRange = (monthKey: string) => {
  const grid = monthGrid(monthKey)
  return { start: grid[0][0], end: grid.at(-1)![6] }
}

export const startDayOf = (event: CalendarEvent) => (event.allDay ? event.start : toDateKey(event.start))

// 0시 정각에 끝나는 시간 일정은 그날까지만 걸친 것으로 본다.
export const lastDayOf = (event: CalendarEvent) => {
  if (event.allDay) return event.end
  const end = new Date(event.end)
  const isMidnight = end.getHours() === 0 && end.getMinutes() === 0 && end.getSeconds() === 0
  const lastDay = toDateKey(event.end)
  return isMidnight && lastDay > startDayOf(event) ? addDays(lastDay, -1) : lastDay
}

const sortRank = (event: CalendarEvent) => {
  if (isDayInfo(event.target)) return 0
  if (event.allDay) return 1
  return 2
}

export const eventsOnDay = (events: CalendarEvent[], dateKey: string) =>
  events
    .filter(event => startDayOf(event) <= dateKey && dateKey <= lastDayOf(event))
    .sort(
      (left, right) =>
        sortRank(left) - sortRank(right) ||
        Number(right.allDay) - Number(left.allDay) ||
        new Date(left.start).getTime() - new Date(right.start).getTime(),
    )

const weekendOf = (dateKey: string) => {
  const weekday = fromKey(dateKey).getDay()
  if (weekday === 0) return 'sun' as const
  if (weekday === 6) return 'sat' as const
  return null
}

export const dayTone = (dateKey: string, monthKey: string) => ({
  weekday: weekendOf(dateKey),
  isOutside: !dateKey.startsWith(monthKey),
  isToday: dateKey === toKey(new Date()),
})

const byStart = (left: EventStop, right: EventStop) => left.start.localeCompare(right.start) || left.end.localeCompare(right.end)

// 일정 기간을 벗어난 부분은 잘라 내고, 도시끼리는 이동하는 하루만 겹치게 앞 도시의 끝을 당긴다.
export const normalizeStops = (stops: EventStop[], start: string, end: string): EventStop[] => {
  const inRange = stops
    .map(stop => ({ name: stop.name.trim(), start: stop.start < start ? start : stop.start, end: stop.end > end ? end : stop.end }))
    .filter(stop => stop.name !== '' && stop.start <= stop.end)
    .sort(byStart)
  return inRange.map((stop, index) => {
    const next = inRange[index + 1]
    return next && next.start < stop.end ? { ...stop, end: next.start } : stop
  })
}

export const stopsOnDay = (event: CalendarEvent, dateKey: string) =>
  [...(event.stops ?? [])].sort(byStart).filter(stop => stop.start <= dateKey && dateKey <= stop.end)

// 달력에서는 도시 구간을 여행 아래에 같은 높이의 종일 일정 막대로 따로 그린다.
export const withStopBars = (events: CalendarEvent[]): CalendarEvent[] =>
  events.flatMap(event => [
    event,
    ...[...(event.stops ?? [])].sort(byStart).map((stop, order) => ({
      id: `${event.id}:stop:${order}`,
      seriesId: null,
      originalStart: null,
      title: stop.name,
      allDay: true,
      start: stop.start,
      end: stop.end,
      target: event.target,
      repeat: 'none' as const,
    })),
  ])

// 달력 줄은 반 줄 단위로 세고, 일정 막대는 두 칸을 쓴다.
export const BAR_ROWS = 2

export type CalendarBar = {
  event: CalendarEvent
  startColumn: number
  span: number
  row: number
  rowSpan: number
  continuesBefore: boolean
  continuesAfter: boolean
}

// 한 주(일~토)의 일정을 막대로 배치한다. 칸 높이에 줄이 모자라면 마지막 줄은 '+N' 자리로 남긴다.
export const weekLayout = (week: string[], events: CalendarEvent[], maxRows: number) => {
  const first = week[0]
  const last = week[6]
  const segments = events
    .filter(event => startDayOf(event) <= last && lastDayOf(event) >= first)
    .map(event => {
      const from = startDayOf(event) < first ? first : startDayOf(event)
      const to = lastDayOf(event) > last ? last : lastDayOf(event)
      const startColumn = week.indexOf(from)
      return {
        event,
        startColumn,
        span: week.indexOf(to) - startColumn + 1,
        rowSpan: BAR_ROWS,
        continuesBefore: startDayOf(event) < first,
        continuesAfter: lastDayOf(event) > last,
      }
    })
    .sort(
      (left, right) =>
        // 지난주에서 넘어온 일정은 이번 주에 남은 날이 짧아도, 이번 주에 시작한 일정보다 먼저 놓는다.
        startDayOf(left.event).localeCompare(startDayOf(right.event)) ||
        right.span - left.span ||
        sortRank(left.event) - sortRank(right.event) ||
        new Date(left.event.start).getTime() - new Date(right.event.start).getTime(),
    )

  const occupied: boolean[][] = []
  const placed = segments.map(segment => {
    const columns = Array.from({ length: segment.span }, (_, offset) => segment.startColumn + offset)
    const rowsFrom = (row: number) => Array.from({ length: segment.rowSpan }, (_, offset) => row + offset)
    let row = 0
    while (rowsFrom(row).some(taken => columns.some(column => occupied[taken]?.[column]))) row += 1
    rowsFrom(row).forEach(taken => {
      occupied[taken] ??= []
      columns.forEach(column => (occupied[taken][column] = true))
    })
    return { ...segment, row }
  })

  const isOverflow = occupied.length > maxRows
  const visibleRows = isOverflow ? Math.max(0, maxRows - BAR_ROWS) : maxRows
  const isHidden = (bar: CalendarBar) => bar.row + bar.rowSpan > visibleRows
  const bars = placed.filter(bar => !isHidden(bar))
  const hidden = week.map((_, column) => placed.filter(bar => isHidden(bar) && column >= bar.startColumn && column < bar.startColumn + bar.span).length)
  return {
    bars,
    hidden,
    // '+N'은 보이는 막대 바로 아래에 붙인다.
    moreRow: isOverflow ? Math.max(0, ...bars.map(bar => bar.row + bar.rowSpan)) : null,
  }
}

export const overlapsRange = (event: CalendarEvent, start: string, end: string) => startDayOf(event) <= end && lastDayOf(event) >= start

// 서버의 '바뀐 것 확인'이 알려 주는 바뀐 일정. 지운 일정은 날짜 없이 번호만 온다.
export type CalendarChange = {
  id: string
  seriesId: string | null
  isSeries: boolean
  start: string | null
  end: string | null
  originalStart: string | null
}

const dayOf = (value: string) => (value.length === 10 ? value : toDateKey(value))
const monthOf = (dateKey: string) => dateKey.slice(0, 7)

export const monthsBetween = (startDay: string, endDay: string) => {
  const months = [monthOf(startDay)]
  while (months.at(-1)! < monthOf(endDay)) months.push(shiftMonth(months.at(-1)!, 1))
  return months
}

export const monthsAround = (monthKey: string, before: number, after: number) =>
  Array.from({ length: before + after + 1 }, (_, index) => shiftMonth(monthKey, index - before))

// 바뀐 일정이 걸친 달 중 앱에 받아 둔 달만 다시 받는다. 지운 일정은 받아 둔 일정에서 그 번호로 달을 찾고,
// 반복 시리즈 자체가 바뀌면 회차가 어느 달에 생길지 몰라 시작 달 이후 받아 둔 달을 모두 다시 받는다.
export const changedMonths = (changes: CalendarChange[], events: CalendarEvent[], loaded: string[]) => {
  const months = new Set<string>()
  const add = (month: string) => months.add(month)
  changes.forEach(change => {
    if (change.start) monthsBetween(dayOf(change.start), dayOf(change.end ?? change.start)).forEach(add)
    if (change.originalStart) add(monthOf(dayOf(change.originalStart)))
    events
      .filter(event => event.id === change.id || event.seriesId === change.id)
      .forEach(event => monthsBetween(startDayOf(event), lastDayOf(event)).forEach(add))
    if (change.isSeries) loaded.filter(month => !change.start || month >= monthOf(dayOf(change.start))).forEach(add)
  })
  const loadedMonths = new Set(loaded)
  return [...months].filter(month => loadedMonths.has(month)).sort()
}

// 이어진 달끼리 묶어 한 번에 받는다. 한 번에 너무 많이 받으면 서버가 느려서 묶음 길이를 제한한다.
export const monthRuns = (months: string[], maxLength = Infinity) =>
  [...new Set(months)].sort().reduce<string[][]>((runs, month) => {
    const last = runs.at(-1)
    if (last && last.length < maxLength && shiftMonth(last.at(-1)!, 1) === month) last.push(month)
    else runs.push([month])
    return runs
  }, [])

// 대상 값 '공동'·'없음'은 시트·구글에 저장된 키라 그대로 두고, 캘린더 화면에는 '우리'·'지정일'로 보여 준다.
export const targetLabel = (target: CalendarTarget, personName: (person: Person) => string) => {
  if (target === '없음') return '지정일'
  if (target === '기념일') return '기념일'
  if (target === '공동') return '우리'
  return personName(target)
}

// '마트 휴무'처럼 가게가 쉬는 날을 적어 둔 지정일. 달력에서는 일정 줄 대신 날짜 옆 아이콘으로 보여 준다.
export const isClosure = (event: CalendarEvent) => event.target === '없음' && event.title.includes('휴무')

// 달력 칸이 좁아서 '장모님생신'·'정윤이 생일'은 끝말을 케이크로 줄여 적는다. 날짜 시트에는 원래 제목을 쓴다.
export const chipTitle = (title: string) => title.trim().replace(/\s*(생일|생신)$/, '🎂')

// 달력 칸이 좁아서 '쉬는 날 개천절' 같은 대체공휴일은 짧게 적는다. 날짜 시트에는 원래 이름을 쓴다.
export const shortHolidayName = (name: string) => (name.startsWith('쉬는 날 ') ? '대체휴일' : name)

// 공휴일을 그날의 정보 일정처럼 달력 줄에 올린다. 앞에 두면 같은 순위끼리는 일정보다 먼저 자리를 잡는다.
export const withHolidays = (events: CalendarEvent[], holidays: ReadonlyMap<string, string>): CalendarEvent[] => [
  ...[...holidays].map(([date, name]) => ({
    id: `${HOLIDAY_ID_PREFIX}${date}`,
    seriesId: null,
    originalStart: null,
    title: shortHolidayName(name),
    allDay: true,
    start: date,
    end: date,
    target: '없음' as const,
    repeat: 'none' as const,
  })),
  ...events,
]

export const isHolidayEvent = (event: CalendarEvent) => event.id.startsWith(HOLIDAY_ID_PREFIX)
