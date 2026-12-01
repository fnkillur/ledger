import { CaretRightIcon } from '@phosphor-icons/react'
import { useRef, useState } from 'react'
import type { Category } from '../domain/types'
import { useBackHandler } from '../navigation/back'
import CategoryChips from './CategoryChips'
import CategoryIcon from './CategoryIcon'
import useSheetDrag from './useSheetDrag'

type CategoryPickerProps = {
  categories: Category[]
  recent: string[]
  value: string
  placeholder: string
  // 새로 직접 적을 때는 카테고리부터 고르게 시트를 먼저 띄운다.
  isInitiallyOpen?: boolean
  onChange: (category: string) => void
}

function CategoryPicker({ categories, recent, value, placeholder, isInitiallyOpen = false, onChange }: CategoryPickerProps) {
  const [isSheetOpen, setIsSheetOpen] = useState(isInitiallyOpen)

  const selected = categories.find(category => category.name === value)

  return (
    <>
      <div className="form-group">
        <button
          type="button"
          className={`form-row category-row${selected ? '' : ' is-empty'}`}
          aria-label={selected ? `카테고리 ${selected.name}, 바꾸기` : '카테고리 고르기'}
          onClick={() => setIsSheetOpen(true)}
        >
          {selected ? (
            <span className="category-row-value">
              <CategoryIcon name={selected.name} emoji={selected.icon} size={20} />
              <strong>{selected.name}</strong>
            </span>
          ) : (
            <span className="category-row-value">{placeholder}</span>
          )}
          <CaretRightIcon size={16} weight="bold" aria-hidden="true" />
        </button>
      </div>
      {isSheetOpen && (
        <CategorySheet title={placeholder} categories={categories} recent={recent} value={value} onPick={onChange} onClose={() => setIsSheetOpen(false)} />
      )}
    </>
  )
}

type CategorySheetProps = {
  title: string
  categories: Category[]
  recent: string[]
  value: string
  onPick: (category: string) => void
  onClose: () => void
}

// 고르면 바로 값은 바꾸고, 시트는 다른 시트처럼 아래로 내려가며 닫는다.
function CategorySheet({ title, categories, recent, value, onPick, onClose }: CategorySheetProps) {
  const sheetRef = useRef<HTMLDivElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const { close, isClosing, handleProps } = useSheetDrag({ sheetRef, scrollRef, onClose })

  useBackHandler(close)

  const handlePick = (category: string) => {
    onPick(category)
    close()
  }

  return (
    <div className={`sheet-backdrop day-sheet-backdrop${isClosing ? ' is-closing' : ''}`} onClick={close}>
      <div ref={sheetRef} className="day-sheet category-detail category-sheet" role="dialog" aria-label="카테고리 고르기" onClick={event => event.stopPropagation()}>
        <div className="day-sheet-handle category-detail-header" {...handleProps}>
          <span className="day-sheet-grabber" aria-hidden="true" />
          <h2>{title}</h2>
        </div>
        <div ref={scrollRef} className="day-sheet-scroll category-sheet-body">
          <CategoryChips categories={categories} recent={recent} value={value} isInitiallyExpanded iconSize={18} onChange={handlePick} />
        </div>
      </div>
    </div>
  )
}

export default CategoryPicker
