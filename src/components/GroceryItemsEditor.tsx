import { PlusIcon, XIcon } from '@phosphor-icons/react'
import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { emptyItemDraft, type ItemDraft } from '../domain/receipt'
import { formatWon } from '../utils/format'

type GroceryItemsEditorProps = {
  items: ItemDraft[]
  discount: number
  total: number
  // 결제 알림처럼 실제로 낸 금액을 알 때만 받는다. 품목을 다 적었는지 견줘 보게 한다.
  paidAmount: number | null
  onChange: (items: ItemDraft[]) => void
  onDiscountChange: (discount: number) => void
}

const digitsOf = (text: string) => text.replace(/[^\d]/g, '')
const formatNumber = (text: string) => (text ? Number(text).toLocaleString('ko-KR') : '')

function GroceryItemsEditor({ items, discount, total, paidAmount, onChange, onDiscountChange }: GroceryItemsEditorProps) {
  const [isDiscountOpen, setIsDiscountOpen] = useState(discount > 0)
  const nameRefs = useRef<(HTMLInputElement | null)[]>([])
  const shouldFocusLast = useRef(false)

  useEffect(() => {
    if (!shouldFocusLast.current) return
    shouldFocusLast.current = false
    nameRefs.current[items.length - 1]?.focus()
  }, [items.length])

  const handleField = (index: number, patch: Partial<ItemDraft>) => onChange(items.map((item, itemIndex) => (itemIndex === index ? { ...item, ...patch } : item)))

  const handleAdd = () => {
    shouldFocusLast.current = true
    onChange([...items, emptyItemDraft()])
  }

  const handleRemove = (index: number) => {
    const rest = items.filter((_item, itemIndex) => itemIndex !== index)
    onChange(rest.length > 0 ? rest : [emptyItemDraft()])
  }

  // 마트에서 하나씩 옮겨 적을 때 손을 떼지 않게, 마지막 줄 금액에서 엔터를 치면 다음 줄을 연다.
  const handleAmountKeyDown = (event: KeyboardEvent<HTMLInputElement>, index: number) => {
    if (event.key !== 'Enter') return
    event.preventDefault()
    if (index === items.length - 1) return handleAdd()
    nameRefs.current[index + 1]?.focus()
  }

  const handleDiscountRemove = () => {
    setIsDiscountOpen(false)
    onDiscountChange(0)
  }

  return (
    <section className="tx-section" aria-label="품목">
      {paidAmount !== null && paidAmount !== total && (
        <p className="item-editor-gap">
          결제 {formatWon(paidAmount)}보다 {formatWon(Math.abs(paidAmount - total))} {paidAmount > total ? '적어요' : '많아요'}
        </p>
      )}
      <div className="form-group item-editor">
        {items.map((item, index) => (
          <div key={index} className="form-row item-editor-row">
            <input
              ref={element => {
                nameRefs.current[index] = element
              }}
              className="item-editor-name"
              aria-label={`${index + 1}번째 품목 이름`}
              placeholder="품목"
              enterKeyHint="next"
              value={item.name}
              onChange={event => handleField(index, { name: event.target.value })}
            />
            <label className="item-editor-quantity">
              <span aria-hidden="true">×</span>
              <input
                aria-label={`${index + 1}번째 품목 수량`}
                inputMode="numeric"
                value={item.quantity}
                onChange={event => handleField(index, { quantity: digitsOf(event.target.value) })}
              />
            </label>
            <input
              className="item-editor-amount"
              aria-label={`${index + 1}번째 품목 금액`}
              inputMode="numeric"
              placeholder="금액"
              enterKeyHint={index === items.length - 1 ? 'enter' : 'next'}
              value={formatNumber(item.amount)}
              onChange={event => handleField(index, { amount: digitsOf(event.target.value) })}
              onKeyDown={event => handleAmountKeyDown(event, index)}
            />
            <button type="button" className="item-editor-remove" aria-label={`${index + 1}번째 품목 지우기`} onClick={() => handleRemove(index)}>
              <XIcon size={14} weight="bold" />
            </button>
          </div>
        ))}
        {isDiscountOpen && (
          <div className="form-row item-editor-row item-editor-discount">
            <span className="item-editor-name">할인</span>
            <input
              className="item-editor-amount"
              aria-label="할인 금액"
              inputMode="numeric"
              placeholder="0"
              value={discount ? `-${discount.toLocaleString('ko-KR')}` : ''}
              onChange={event => onDiscountChange(Number(digitsOf(event.target.value)))}
            />
            <button type="button" className="item-editor-remove" aria-label="할인 지우기" onClick={handleDiscountRemove}>
              <XIcon size={14} weight="bold" />
            </button>
          </div>
        )}
        <div className="form-row item-editor-actions">
          <button type="button" className="item-editor-add" onClick={handleAdd}>
            <PlusIcon size={14} weight="bold" aria-hidden="true" />
            품목 추가
          </button>
          {!isDiscountOpen && (
            <button type="button" className="item-editor-add is-sub" onClick={() => setIsDiscountOpen(true)}>
              <PlusIcon size={14} weight="bold" aria-hidden="true" />
              할인
            </button>
          )}
        </div>
        <div className={`form-row item-editor-total${total > 0 ? '' : ' is-empty'}`} aria-label={`합계 ${formatWon(total)}`}>
          <span>합계</span>
          <strong>{formatWon(total)}</strong>
        </div>
      </div>
    </section>
  )
}

export default GroceryItemsEditor
