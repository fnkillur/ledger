import { CaretRightIcon, PencilSimpleLineIcon, PlusIcon, ReceiptIcon, type Icon } from '@phosphor-icons/react'
import { useEffect, useState, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router'
import { useBackHandler } from '../navigation/back'
import ReceiptSourceSheet from './ReceiptSourceSheet'

type AddOption = { to: string; title: string; description: string; Glyph: Icon; tone: string; picksPhoto?: boolean }

const ADD_OPTIONS: AddOption[] = [
  { to: '/tx/new', title: '직접 입력', description: '한 건씩 바로 기록', Glyph: PencilSimpleLineIcon, tone: 'blue' },
  { to: '/tx/new', title: '영수증으로 올리기', description: '품목을 읽어 카테고리별로 나눠 기록', Glyph: ReceiptIcon, tone: 'orange', picksPhoto: true },
]

// 기록하는 방법이 여러 가지라 + 버튼 하나에서 고르게 한다.
function AddMenu() {
  const navigate = useNavigate()

  const [isOpen, setIsOpen] = useState(false)
  const [isPickingReceipt, setIsPickingReceipt] = useState(false)

  useBackHandler(() => setIsOpen(false), isOpen)

  useEffect(() => {
    if (!isOpen) return
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setIsOpen(false)
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [isOpen])

  const handleReceiptOption = () => {
    setIsOpen(false)
    setIsPickingReceipt(true)
  }

  const handleReceiptPick = (files: File[]) => navigate('/tx/new', { state: { receiptFiles: files } })

  return (
    <>
      <button type="button" className="fab" aria-label="기록하기" aria-expanded={isOpen} onClick={() => setIsOpen(true)}>
        <PlusIcon size={22} weight="bold" aria-hidden="true" />
      </button>

      {isOpen && (
        <div className="sheet-backdrop add-menu-backdrop" onClick={() => setIsOpen(false)}>
          <nav className="sheet add-menu" aria-label="기록 방법" onClick={event => event.stopPropagation()}>
            <h2 className="add-menu-title">어떻게 기록할까요?</h2>
            <ul className="add-menu-list">
              {ADD_OPTIONS.map(({ to, title, description, Glyph, tone, picksPhoto }) => {
                const content: ReactNode = (
                  <>
                    <span className={`add-menu-icon tone-${tone}`}>
                      <Glyph size={24} weight="duotone" aria-hidden="true" />
                    </span>
                    <span className="add-menu-text">
                      <strong>{title}</strong>
                      <span>{description}</span>
                    </span>
                    <CaretRightIcon size={16} weight="bold" aria-hidden="true" />
                  </>
                )
                return (
                  <li key={title}>
                    {picksPhoto ? (
                      <button type="button" className="add-menu-item" onClick={handleReceiptOption}>
                        {content}
                      </button>
                    ) : (
                      <Link to={to} className="add-menu-item">
                        {content}
                      </Link>
                    )}
                  </li>
                )
              })}
            </ul>
          </nav>
        </div>
      )}

      {isPickingReceipt && <ReceiptSourceSheet onPick={handleReceiptPick} onClose={() => setIsPickingReceipt(false)} />}
    </>
  )
}

export default AddMenu
