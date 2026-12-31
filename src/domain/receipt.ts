import type { ReceiptLine } from './types'

// paid는 그 영수증의 할인까지 반영해 실제로 낸 금액. 여러 장을 합칠 때 한 장의 할인이 다른 장 품목에 번지지 않게 한다.
export type ReceiptItem = { name: string; amount: number; quantity?: number; category: string; paid?: number }
export type ReadReceipt = { merchant: string; total: number; paidAt?: string; items: ReceiptItem[] }
export type ReceiptGroup = { category: string; amount: number; items: ReceiptItem[] }

const MEMO_ITEM_COUNT = 3

// 영수증의 '-1,000' 할인 줄은 묶음 금액에는 빼서 반영하지만, 산 품목은 아니라서 품목 목록에서는 뺀다.
export const purchasedItems = <T extends { amount: number }>(items: T[]) => items.filter(item => item.amount > 0)
// 장바구니 물가를 보려고 식재료 품목만 남긴다.
export const GROCERY_CATEGORY = '식재료'

const paidOf = (item: ReceiptItem) => item.paid ?? item.amount

// 품목을 카테고리별로 묶고, 결제 금액을 품목 금액 비율대로 나눈다. 반올림 차이는 가장 큰 묶음에 붙인다.
export const groupReceipt = (items: ReceiptItem[], total: number): ReceiptGroup[] => {
  const itemSum = items.reduce((sum, item) => sum + paidOf(item), 0)
  if (itemSum <= 0 || total <= 0) return []

  const byCategory = new Map<string, ReceiptItem[]>()
  items.forEach(item => byCategory.set(item.category, [...(byCategory.get(item.category) ?? []), item]))

  const groups = [...byCategory.entries()]
    .map(([category, groupItems]) => {
      const groupSum = groupItems.reduce((sum, item) => sum + paidOf(item), 0)
      return { category, items: groupItems, amount: Math.round((groupSum * total) / itemSum) }
    })
    .filter(group => group.amount > 0)
    .sort((left, right) => right.amount - left.amount)
  if (groups.length === 0) return []

  const difference = total - groups.reduce((sum, group) => sum + group.amount, 0)
  groups[0] = { ...groups[0], amount: groups[0].amount + difference }
  return groups
}

export const receiptMemo = (items: { name: string }[]) => {
  const names = items.map(item => item.name)
  if (names.length <= MEMO_ITEM_COUNT) return names.join(', ')
  return `${names.slice(0, MEMO_ITEM_COUNT).join(', ')} 외 ${names.length - MEMO_ITEM_COUNT}개`
}

export const moveReceiptItem = (items: ReceiptItem[], index: number, category: string) =>
  items.map((item, itemIndex) => (itemIndex === index ? { ...item, category } : item))

const PAID_AT = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?$/

// 영수증에서 읽은 결제 일시(YYYY-MM-DD 또는 YYYY-MM-DDTHH:mm). 시각이 없으면 지금 적힌 시각을 그대로 둔다.
export const receiptPaidAt = (paidAt: string | undefined, fallback: string) => {
  const match = paidAt?.match(PAID_AT)
  if (!match) return null
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])]
  const base = new Date(fallback)
  const [hour, minute] = match[4] === undefined ? [base.getHours(), base.getMinutes()] : [Number(match[4]), Number(match[5])]
  const date = new Date(year, month - 1, day, hour, minute)
  if (date.getMonth() !== month - 1 || date.getDate() !== day || hour > 23 || minute > 59) return null
  return date.toISOString()
}

const mergedMerchant = (receipts: ReadReceipt[]) => {
  const merchants = [...new Set(receipts.map(receipt => receipt.merchant.trim()).filter(Boolean))]
  if (merchants.length <= 1) return merchants[0] ?? ''
  return `${merchants[0]} 외 ${merchants.length - 1}곳`
}

// 영수증 여러 장을 한 장처럼 합친다. 날짜가 서로 다르면 가장 늦은 결제 일시를 쓴다.
export const mergeReceipts = (receipts: ReadReceipt[]) => {
  const parts = receipts.map(({ merchant, total, items }) => {
    const itemSum = items.reduce((sum, item) => sum + item.amount, 0)
    const paidTotal = total || itemSum
    const paidRatio = itemSum > 0 ? paidTotal / itemSum : 1
    return { merchant: merchant.trim(), total: paidTotal, items: items.map(item => ({ ...item, paid: item.amount * paidRatio })) }
  })
  const paidAts = receipts.map(receipt => receipt.paidAt ?? '').filter(paidAt => PAID_AT.test(paidAt))
  return {
    merchant: mergedMerchant(receipts),
    total: parts.reduce((sum, part) => sum + part.total, 0),
    paidAt: paidAts.sort().at(-1),
    items: parts.flatMap(part => part.items),
    parts: parts.map(({ merchant, total }) => ({ merchant, total })),
  }
}

export const receiptLinesOf = (group: ReceiptGroup): ReceiptLine[] =>
  group.category === GROCERY_CATEGORY
    ? purchasedItems(group.items).map(item => (item.quantity ? { name: item.name, amount: item.amount, quantity: item.quantity } : { name: item.name, amount: item.amount }))
    : []

export type ItemDraft = { name: string; quantity: string; amount: string }

export const emptyItemDraft = (): ItemDraft => ({ name: '', quantity: '1', amount: '' })

// 결제 금액이 품목 합계보다 적으면 그 차이는 할인, 많으면 이름 없는 품목으로 둬서 합계가 결제 금액과 같게 연다.
export const itemEditorOf = (lines: ReceiptLine[] | undefined, amount: number) => {
  const items = purchasedItems(lines ?? []).map(line => ({ name: line.name, quantity: String(line.quantity ?? 1), amount: String(line.amount) }))
  const gap = amount - items.reduce((sum, item) => sum + Number(item.amount), 0)
  if (gap > 0) items.push({ name: '', quantity: '1', amount: String(gap) })
  return { items: items.length > 0 ? items : [emptyItemDraft()], discount: gap < 0 ? -gap : 0 }
}

const toNumber = (text: string) => Number(text.replace(/[^\d]/g, ''))

// 이름과 금액을 다 적은 줄만 품목으로 남긴다. 수량은 1개면 적지 않는다(영수증 품목과 같은 모양).
export const itemLinesOf = (drafts: ItemDraft[]): ReceiptLine[] =>
  drafts
    .map(draft => ({ name: draft.name.trim(), amount: toNumber(draft.amount), quantity: Math.max(1, toNumber(draft.quantity) || 1) }))
    .filter(line => line.name && line.amount > 0)
    .map(line => (line.quantity > 1 ? line : { name: line.name, amount: line.amount }))

export const itemSumOf = (drafts: ItemDraft[]) => drafts.reduce((sum, draft) => sum + toNumber(draft.amount), 0)
