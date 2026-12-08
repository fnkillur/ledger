import { formatTime, toDateKey } from '../utils/format'
import { addDays, isDayInfo, normalizeStops, type CalendarEvent, type CalendarEventInput, type CalendarTarget, type EventStop, type Repeat } from './calendar'

export type CalendarForm = {
  title: string
  target: CalendarTarget
  allDay: boolean
  startDate: string
  startTime: string
  endDate: string
  endTime: string
  repeat: Repeat
  stops: EventStop[]
}

const DEFAULT_MINUTES = 60

const toLocalDate = (date: string, time: string) => new Date(`${date}T${time}`)

const splitDate = (date: Date) => ({ date: toDateKey(date.toISOString()), time: formatTime(date.toISOString()) })

const durationMinutes = (form: CalendarForm) =>
  Math.round((toLocalDate(form.endDate, form.endTime).getTime() - toLocalDate(form.startDate, form.startTime).getTime()) / 60000)

// 새 일정은 지금 시각의 다음 정시에 시작하되, 날짜는 고른 날로 둔다. 밤 11시 이후엔 23시로 둔다.
export const newForm = (dateKey: string, target: CalendarTarget, now: Date): CalendarForm => {
  const startHour = Math.min(now.getHours() + 1, 23)
  const startTime = `${String(startHour).padStart(2, '0')}:00`
  const end = splitDate(new Date(toLocalDate(dateKey, startTime).getTime() + DEFAULT_MINUTES * 60000))
  return { title: '', target, allDay: false, startDate: dateKey, startTime, endDate: end.date, endTime: end.time, repeat: 'none', stops: [] }
}

export const formFromEvent = (event: CalendarEvent): CalendarForm => {
  if (event.allDay) {
    return { title: event.title, target: event.target, allDay: true, startDate: event.start, startTime: '09:00', endDate: event.end, endTime: '10:00', repeat: event.repeat, stops: event.stops ?? [] }
  }
  const start = new Date(event.start)
  const end = new Date(event.end)
  return {
    title: event.title,
    target: event.target,
    allDay: false,
    startDate: splitDate(start).date,
    startTime: splitDate(start).time,
    endDate: splitDate(end).date,
    endTime: splitDate(end).time,
    repeat: event.repeat,
    stops: event.stops ?? [],
  }
}

const daySpan = (start: string, end: string) => Math.round((toLocalDate(end, '00:00').getTime() - toLocalDate(start, '00:00').getTime()) / 86400000)

export const moveStart = (form: CalendarForm, patch: Partial<Pick<CalendarForm, 'startDate' | 'startTime'>>): CalendarForm => {
  const shift = daySpan(form.startDate, patch.startDate ?? form.startDate)
  const next = { ...form, ...patch, stops: form.stops.map(stop => ({ ...stop, start: addDays(stop.start, shift), end: addDays(stop.end, shift) })) }
  if (form.allDay) return { ...next, endDate: addDays(next.startDate, Math.max(0, daySpan(form.startDate, form.endDate))) }
  const end = splitDate(new Date(toLocalDate(next.startDate, next.startTime).getTime() + Math.max(0, durationMinutes(form)) * 60000))
  return { ...next, endDate: end.date, endTime: end.time }
}

export const canSaveForm = (form: CalendarForm) => {
  if (form.title.trim() === '') return false
  if (form.allDay) return form.endDate >= form.startDate
  return durationMinutes(form) > 0
}

// 도시별 구간은 이틀 넘게 이어지는 일정에만 둔다.
export const canHaveStops = (form: CalendarForm) => form.endDate > form.startDate

export const toEventInput = (form: CalendarForm): CalendarEventInput => ({
  title: form.title.trim(),
  target: form.target,
  allDay: form.allDay,
  start: form.allDay ? form.startDate : toLocalDate(form.startDate, form.startTime).toISOString(),
  end: form.allDay ? form.endDate : toLocalDate(form.endDate, form.endTime).toISOString(),
  repeat: form.repeat,
  stops: canHaveStops(form) ? normalizeStops(form.stops, form.startDate, form.endDate) : [],
})

// 새 도시는 앞 도시가 끝나는 날(이동하는 날)부터 일정 끝까지로 넣어 둔다.
export const addStop = (form: CalendarForm): CalendarForm => ({
  ...form,
  stops: [...form.stops, { name: '', start: form.stops.at(-1)?.end ?? form.startDate, end: form.endDate }],
})

// 사람 일정에서 기념일·지정일로 처음 바꿀 때만 흔한 값으로 맞춰 준다. 이미 기념일·지정일이었다면 손대지 않는다.
export const changeTarget = (form: CalendarForm, target: CalendarTarget): CalendarForm => {
  if (!isDayInfo(target) || isDayInfo(form.target)) return { ...form, target }
  return {
    ...form,
    target,
    allDay: true,
    endDate: form.allDay ? form.endDate : form.startDate,
    repeat: target === '기념일' && form.repeat === 'none' ? 'yearly' : form.repeat,
  }
}

const SUGGESTION_LIMIT = 5

// 제목이 같아도 시간이 다르면(오전 필라테스·저녁 필라테스) 따로 추천한다.
const suggestionKey = (event: CalendarEvent) => {
  const form = formFromEvent(event)
  const time = form.allDay ? '하루 종일' : `${form.startTime}-${form.endTime}`
  return `${event.title.trim()}|${time}`
}

// 친 글자가 들어간 예전 일정을 제목·시간별로 자주 쓴 순으로 추천한다. 반복 일정은 회차가 많아도 한 번으로 세고, 기념일은 빼며, 묶음마다 가장 최근 일정을 대표로 둔다.
export const titleSuggestions = (events: CalendarEvent[], query: string) => {
  const keyword = query.trim().toLowerCase()
  if (!keyword) return []
  const groups = new Map<string, { latest: CalendarEvent; series: Set<string> }>()
  events
    .filter(event => event.target !== '기념일' && event.title.toLowerCase().includes(keyword))
    .forEach(event => {
      const key = suggestionKey(event)
      const group = groups.get(key) ?? { latest: event, series: new Set<string>() }
      group.series.add(event.seriesId ?? event.id)
      if (event.start > group.latest.start) group.latest = event
      groups.set(key, group)
    })
  return [...groups.values()]
    .sort((left, right) => right.series.size - left.series.size || right.latest.start.localeCompare(left.latest.start))
    .slice(0, SUGGESTION_LIMIT)
    .map(group => group.latest)
}

// 추천을 고르면 제목·대상·시간은 그 일정에서 가져오고, 날짜는 지금 고른 날에 같은 길이로 둔다.
export const applySuggestion = (form: CalendarForm, event: CalendarEvent): CalendarForm => {
  const picked = formFromEvent(event)
  return {
    ...picked,
    title: event.title.trim(),
    startDate: form.startDate,
    endDate: addDays(form.startDate, Math.max(0, daySpan(picked.startDate, picked.endDate))),
    repeat: form.repeat,
    stops: [],
  }
}

const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토']

export const formatDatePill = (dateKey: string, thisYear: number) => {
  const [year, month, day] = dateKey.split('-').map(Number)
  const weekday = WEEKDAYS[new Date(year, month - 1, day).getDay()]
  const yearPrefix = year === thisYear ? '' : `${year}년 `
  return `${yearPrefix}${month}월 ${day}일 (${weekday})`
}

export const formatTimePill = (time: string) => {
  const [hour, minute] = time.split(':').map(Number)
  return `${hour < 12 ? '오전' : '오후'} ${hour % 12 === 0 ? 12 : hour % 12}:${String(minute).padStart(2, '0')}`
}
