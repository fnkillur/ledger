import { lastDayOf, startDayOf, type CalendarEvent } from './calendar'

export const matchesSearch = (event: CalendarEvent, query: string) => {
  const needle = query.trim().toLowerCase()
  if (!needle) return false
  return [event.title, ...(event.stops ?? []).map(stop => stop.name)].some(text => text.toLowerCase().includes(needle))
}

// 서버가 찾은 것을 기준으로 하되, 아직 보내지 않은 새 일정처럼 앱에만 있는 것도 함께 보여 준다.
export const mergeResults = (remote: CalendarEvent[], local: CalendarEvent[]) => {
  const remoteIds = new Set(remote.map(event => event.id))
  return [...remote, ...local.filter(event => !remoteIds.has(event.id))]
}

// 반복 일정은 회차마다 나오면 목록을 뒤덮어서, 다가오는 가장 가까운 회차(다 지났으면 마지막 회차) 하나만 남긴다.
const nearestOccurrence = (occurrences: CalendarEvent[], today: string) => {
  const byStart = [...occurrences].sort((left, right) => startDayOf(left).localeCompare(startDayOf(right)))
  return byStart.find(event => lastDayOf(event) >= today) ?? byStart.at(-1)!
}

export const onePerSeries = (events: CalendarEvent[], today: string) => {
  const series = new Map<string, CalendarEvent[]>()
  events.forEach(event => {
    const key = event.seriesId ?? event.id
    series.set(key, [...(series.get(key) ?? []), event])
  })
  return [...series.values()].map(occurrences => nearestOccurrence(occurrences, today))
}

const byStart = (left: CalendarEvent, right: CalendarEvent) => left.start.localeCompare(right.start)

// 다가오는 일정은 가까운 것부터, 지난 일정은 최근 것부터 보여 준다.
export const splitByToday = (events: CalendarEvent[], today: string) => ({
  upcoming: events.filter(event => lastDayOf(event) >= today).sort(byStart),
  past: events.filter(event => lastDayOf(event) < today).sort((left, right) => byStart(right, left)),
})
