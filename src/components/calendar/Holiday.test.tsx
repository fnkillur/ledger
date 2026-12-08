import 'fake-indexeddb/auto'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { db } from '../../db/database'
import CalendarGrid from './CalendarGrid'
import DaySheet from './DaySheet'

let container: HTMLDivElement
let root: Root

const render = async (element: React.ReactNode) => {
  await act(async () => root.render(element))
  await act(() => new Promise(resolve => setTimeout(resolve, 30)))
}

const dayButton = (label: string) => container.querySelector(`.cal-day[aria-label^="${label}"]`) as HTMLButtonElement

beforeEach(async () => {
  await Promise.all(db.tables.map(table => table.clear()))
  await db.holidays.bulkPut([
    { date: '2026-09-25', name: '추석' },
    { date: '2026-10-05', name: '쉬는 날 개천절' },
  ])
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  )
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  vi.unstubAllGlobals()
})

describe('공휴일', () => {
  it('달력에서 공휴일 날짜는 빨간 날로 칠하고, 읽어 줄 때 이름도 알려 준다', async () => {
    await render(<CalendarGrid monthKey="2026-09" events={[]} focusedDate={null} onSelectDay={() => {}} />)

    const holiday = dayButton('9월 25일')
    expect(holiday.classList.contains('is-holiday')).toBe(true)
    expect(holiday.getAttribute('aria-label')).toBe('9월 25일, 추석')
    expect(dayButton('9월 24일').classList.contains('is-holiday')).toBe(false)
  })

  it('공휴일 이름은 날짜 숫자 옆에 적어서 일정 줄을 차지하지 않는다', async () => {
    const lunch = { id: 'e1', seriesId: null, originalStart: null, title: '점심', allDay: true, start: '2026-09-25', end: '2026-09-25', target: '공동', repeat: 'none' } as const
    await render(<CalendarGrid monthKey="2026-09" events={[lunch]} focusedDate={null} onSelectDay={() => {}} />)

    expect(container.querySelector('[aria-label^="9월 25일"] .cal-holiday')?.textContent).toBe('추석')
    const chips = [...container.querySelectorAll('.cal-chip')]
    expect(chips.map(chip => chip.textContent)).toEqual(['점심'])
    expect((chips[0] as HTMLElement).style.gridRow).toBe('2 / span 2')
  })

  it('휴무 지정일은 일정 줄에 올리지 않고 날짜 옆 아이콘으로 보여 준다', async () => {
    const closed = { id: 'e2', seriesId: null, originalStart: null, title: '마트 휴무', allDay: true, start: '2026-09-13', end: '2026-09-13', target: '없음', repeat: 'none' } as const
    await render(<CalendarGrid monthKey="2026-09" events={[closed]} focusedDate={null} onSelectDay={() => {}} />)

    const day = container.querySelector('[aria-label^="9월 13일"]')
    expect(day?.querySelector('.cal-closure')).not.toBeNull()
    expect(day?.getAttribute('aria-label')).toContain('마트 휴무')
    expect(container.querySelector('.cal-chip')).toBeNull()
  })

  it('칸이 좁아 대체공휴일은 달력에서 짧게 적는다', async () => {
    await render(<CalendarGrid monthKey="2026-10" events={[]} focusedDate={null} onSelectDay={() => {}} />)

    expect([...container.querySelectorAll('.cal-holiday')].map(label => label.textContent)).toContain('대체휴일')
  })

  it('날짜 시트 맨 위에 공휴일 이름을 보여 준다', async () => {
    await render(
      <MemoryRouter>
        <DaySheet dateKey="2026-09-25" events={[]} holiday="추석" onClose={() => {}} />
      </MemoryRouter>,
    )

    expect(document.querySelector('.day-sheet-holiday')?.textContent).toBe('추석')
    expect(document.querySelector('.day-sheet-empty')).toBeNull()
  })

  it('날짜 시트의 교체할 것에는 주기 이름만 적는다', async () => {
    const filter = { id: 'c1', name: '정수기 필터', icon: '💧', target: '공동', keyword: '', anchor: null, period: null, rollsOver: false, memo: '', deleted: false, updatedAt: '' } as const
    await render(
      <MemoryRouter>
        <DaySheet dateKey="2026-09-24" events={[]} cycles={[filter]} onClose={() => {}} />
      </MemoryRouter>,
    )

    expect(document.querySelector('.day-sheet-cycle')?.textContent).toBe('💧정수기 필터')
  })
})

