import { XIcon } from '@phosphor-icons/react'
import type { EventStop } from '../../domain/calendar'
import { formatDatePill } from '../../domain/calendarForm'
import { IS_WEB_BUILD } from '../../platform'
import { CalendarPicker } from './DateTimePicker'

const THIS_YEAR = new Date().getFullYear()

type StopFieldsProps = {
  stops: EventStop[]
  minDate: string
  maxDate: string
  opened: string | null
  onToggle: (picker: string) => void
  onChange: (stops: EventStop[]) => void
}

function StopFields({ stops, minDate, maxDate, opened, onToggle, onChange }: StopFieldsProps) {
  const update = (index: number, patch: Partial<EventStop>) =>
    onChange(stops.map((stop, stopIndex) => (stopIndex === index ? { ...stop, ...patch } : stop)))

  // 시작을 끝보다 뒤로 옮기면 끝도 같은 날로 따라간다.
  const moveStart = (index: number, start: string) => update(index, { start, end: stops[index].end < start ? start : stops[index].end })

  return (
    <>
      {stops.map((stop, index) => (
        <StopRow
          key={index}
          stop={stop}
          label={`도시 ${index + 1}`}
          pickerId={`stop-${index}`}
          minDate={minDate}
          maxDate={maxDate}
          opened={opened}
          onToggle={onToggle}
          onName={name => update(index, { name })}
          onStart={start => moveStart(index, start)}
          onEnd={end => update(index, { end })}
          onRemove={() => onChange(stops.filter((_, stopIndex) => stopIndex !== index))}
        />
      ))}
    </>
  )
}

type StopRowProps = {
  stop: EventStop
  label: string
  pickerId: string
  minDate: string
  maxDate: string
  opened: string | null
  onToggle: (picker: string) => void
  onName: (name: string) => void
  onStart: (date: string) => void
  onEnd: (date: string) => void
  onRemove: () => void
}

function StopRow({ stop, label, pickerId, minDate, maxDate, opened, onToggle, onName, onStart, onEnd, onRemove }: StopRowProps) {
  const startKey = `${pickerId}-start`
  const endKey = `${pickerId}-end`

  return (
    <>
      <div className="form-row stop-row">
        <div className="stop-row-head">
          <input
            className="stop-name"
            placeholder="도시 이름"
            aria-label={`${label} 이름`}
            enterKeyHint="done"
            maxLength={20}
            value={stop.name}
            onChange={changeEvent => onName(changeEvent.target.value)}
          />
          <button type="button" className="icon-button" aria-label={`${label} 삭제`} onClick={onRemove}>
            <XIcon size={18} weight="bold" />
          </button>
        </div>
        <div className="stop-dates">
          <StopDate label={`${label} 시작`} value={stop.start} min={minDate} max={maxDate} isOpen={opened === startKey} onToggle={() => onToggle(startKey)} onChange={onStart} />
          <span aria-hidden="true">~</span>
          <StopDate label={`${label} 끝`} value={stop.end} min={stop.start} max={maxDate} isOpen={opened === endKey} onToggle={() => onToggle(endKey)} onChange={onEnd} />
        </div>
      </div>
      {!IS_WEB_BUILD && opened === startKey && (
        <div className="form-row form-row-picker">
          <CalendarPicker value={stop.start} min={minDate} max={maxDate} onChange={onStart} />
        </div>
      )}
      {!IS_WEB_BUILD && opened === endKey && (
        <div className="form-row form-row-picker">
          <CalendarPicker value={stop.end} min={stop.start} max={maxDate} onChange={onEnd} />
        </div>
      )}
    </>
  )
}

type StopDateProps = {
  label: string
  value: string
  min: string
  max: string
  isOpen: boolean
  onToggle: () => void
  onChange: (date: string) => void
}

// 아이폰 웹은 기본 날짜 창을, 안드로이드 앱은 행 아래에 펼치는 달력을 쓴다.
function StopDate({ label, value, min, max, isOpen, onToggle, onChange }: StopDateProps) {
  if (IS_WEB_BUILD) {
    return (
      <input
        className="pill-input"
        type="date"
        aria-label={label}
        min={min}
        max={max}
        value={value}
        onChange={changeEvent => changeEvent.target.value && onChange(changeEvent.target.value)}
      />
    )
  }
  return (
    <button type="button" className={`pill-input${isOpen ? ' is-open' : ''}`} aria-label={label} aria-expanded={isOpen} onClick={onToggle}>
      {formatDatePill(value, THIS_YEAR)}
    </button>
  )
}

export default StopFields
