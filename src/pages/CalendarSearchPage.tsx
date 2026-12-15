import { MagnifyingGlassIcon, XIcon } from '@phosphor-icons/react'
import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import { DayInfoIcon, TargetAvatars } from '../components/calendar/CalendarEventChip'
import EmptyState from '../components/EmptyState'
import TopBar from '../components/TopBar'
import { useCalendarEvents } from '../db/calendar'
import { usePersonName } from '../db/hooks'
import { isDayInfo, REPEAT_LABEL, startDayOf, TARGET_TONE, targetLabel, type CalendarEvent } from '../domain/calendar'
import { matchesSearch, mergeResults, onePerSeries, splitByToday } from '../domain/calendarSearch'
import { searchCalendar } from '../sync/calendarApi'
import { isSyncConfigured, useSettings } from '../sync/settings'
import { formatTime, toDateKey } from '../utils/format'

const SEARCH_DELAY_MS = 350
const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토']

type Remote = { query: string; events: CalendarEvent[]; isTruncated: boolean } | { query: string; isFailed: true }

const todayKey = () => toDateKey(new Date().toISOString())

const weekdayOf = (dateKey: string) => {
  const [year, month, day] = dateKey.split('-').map(Number)
  return WEEKDAYS[new Date(year, month - 1, day).getDay()]
}

const shortDate = (dateKey: string) => `${Number(dateKey.slice(5, 7))}/${Number(dateKey.slice(8, 10))}`

// 올해가 아닌 일정은 요일 대신 연도를 적어 언제 일인지 알 수 있게 한다.
const dateNote = (dateKey: string, today: string) => (dateKey.slice(0, 4) === today.slice(0, 4) ? `${weekdayOf(dateKey)}요일` : `${dateKey.slice(0, 4)}년`)

const periodNote = (event: CalendarEvent) => {
  if (!event.allDay) return formatTime(event.start)
  if (event.start === event.end) return ''
  return `~${shortDate(event.end)}`
}

function CalendarSearchPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const navigate = useNavigate()
  const settings = useSettings()
  const localEvents = useCalendarEvents()

  // 입력값을 주소에서 바로 읽으면 한글을 조합하는 도중에 값이 뒤늦게 바뀌어 자음과 모음이 흩어진다.
  // 그래서 입력은 화면 상태로 두고, 주소에는 돌아왔을 때 되살릴 용도로만 적어 둔다.
  const [query, setQuery] = useState(() => searchParams.get('q') ?? '')
  const [remote, setRemote] = useState<Remote | null>(null)

  const needle = query.trim()
  const today = todayKey()
  const settled = remote?.query === needle ? remote : null
  const results = useMemo(() => {
    if (!needle) return { upcoming: [], past: [] }
    const local = (localEvents ?? []).filter(event => matchesSearch(event, needle))
    const found = settled && 'events' in settled ? mergeResults(settled.events, local) : local
    return splitByToday(onePerSeries(found, today), today)
  }, [needle, localEvents, settled, today])
  const count = results.upcoming.length + results.past.length
  const isSearching = !!needle && !settled && isSyncConfigured(settings)

  // 앱에 받아 둔 달은 바로 찾고, 그 밖의 기간은 입력이 멈춘 뒤 서버에 묻는다.
  useEffect(() => {
    if (!needle || !isSyncConfigured(settings)) return
    let isStale = false
    const timer = setTimeout(async () => {
      try {
        const found = await searchCalendar(settings, needle)
        if (!isStale) setRemote({ query: needle, events: found.events, isTruncated: !!found.isTruncated })
      } catch {
        if (!isStale) setRemote({ query: needle, isFailed: true })
      }
    }, SEARCH_DELAY_MS)
    return () => {
      isStale = true
      clearTimeout(timer)
    }
  }, [needle, settings])

  useEffect(() => {
    setSearchParams(needle ? { q: needle } : {}, { replace: true })
  }, [needle, setSearchParams])

  const handleOpen = (event: CalendarEvent) => navigate(`/?date=${startDayOf(event)}`)

  return (
    <div className="page calendar-search">
      <TopBar showBack title="일정 검색" />
      <div className="page-content">
        <label className="search-field">
          <MagnifyingGlassIcon size={18} weight="bold" aria-hidden="true" />
          <input
            type="search"
            value={query}
            placeholder="제목이나 도시 이름"
            aria-label="일정 검색어"
            enterKeyHint="search"
            autoFocus
            onChange={event => setQuery(event.target.value)}
          />
          {query && (
            <button type="button" className="icon-button" aria-label="검색어 지우기" onClick={() => setQuery('')}>
              <XIcon size={16} weight="bold" aria-hidden="true" />
            </button>
          )}
        </label>

        {!needle && <EmptyState sticker="peek">찾을 일정의 제목이나 도시 이름을 적어 주세요.</EmptyState>}
        {needle && (
          <p className="search-status" role="status">
            {searchStatus(count, isSearching, settled)}
          </p>
        )}
        {needle && count === 0 && !isSearching && <EmptyState sticker="puzzled">‘{needle}’ 일정을 찾지 못했어요.</EmptyState>}
        <ResultGroup title="다가오는 일정" events={results.upcoming} today={today} onOpen={handleOpen} />
        <ResultGroup title="지난 일정" events={results.past} today={today} onOpen={handleOpen} />
      </div>
    </div>
  )
}

const searchStatus = (count: number, isSearching: boolean, settled: Remote | null) => {
  if (isSearching) return count > 0 ? `${count}건 · 전체 기간에서 더 찾는 중…` : '찾는 중…'
  if (settled && 'isFailed' in settled) return `${count}건 · 앱에 받아 둔 달에서만 찾았어요. 전체 기간은 연결되면 찾을 수 있어요.`
  if (settled && 'events' in settled && settled.isTruncated) return `${count}건 · 너무 많아서 일부만 보여 줘요. 검색어를 더 길게 적어 보세요.`
  return `${count}건`
}

type ResultGroupProps = {
  title: string
  events: CalendarEvent[]
  today: string
  onOpen: (event: CalendarEvent) => void
}

function ResultGroup({ title, events, today, onOpen }: ResultGroupProps) {
  const personName = usePersonName()

  if (events.length === 0) return null
  return (
    <section className="search-group">
      <h2>{title}</h2>
      <ul className="day-sheet-list">
        {events.map(event => (
          <li key={event.id}>
            <button type="button" className={`day-sheet-item search-item ${TARGET_TONE[event.target]}`} onClick={() => onOpen(event)}>
              <span className="day-sheet-time">
                <strong>{shortDate(startDayOf(event))}</strong>
                <span>{dateNote(startDayOf(event), today)}</span>
              </span>
              <span className="day-sheet-accent" aria-hidden="true" />
              <span className="day-sheet-main">
                <strong>{event.title}</strong>
                <span className="day-sheet-meta">
                  {isDayInfo(event.target) ? <DayInfoIcon target={event.target} size={16} /> : <TargetAvatars target={event.target} size={16} />}
                  {[targetLabel(event.target, personName), periodNote(event), event.repeat !== 'none' ? REPEAT_LABEL[event.repeat] : '']
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}

export default CalendarSearchPage
