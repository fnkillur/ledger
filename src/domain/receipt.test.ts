import { describe, expect, it } from 'vitest'
import { groupReceipt, itemLinesOf, mergeReceipts, moveReceiptItem, receiptLinesOf, receiptMemo, receiptPaidAt } from './receipt'

const items = [
  { name: '양파', amount: 3980, category: '식재료' },
  { name: '크리넥스', amount: 9900, category: '생활' },
  { name: '우유', amount: 2650, category: '식재료' },
  { name: '삼각김밥', amount: 1500, category: '외식' },
]

describe('groupReceipt', () => {
  it('카테고리별로 묶고 큰 묶음부터 보여준다', () => {
    const groups = groupReceipt(items, 18030)
    expect(groups.map(group => [group.category, group.amount, group.items.length])).toEqual([
      ['생활', 9900, 1],
      ['식재료', 6630, 2],
      ['외식', 1500, 1],
    ])
  })

  it('결제 금액이 영수증 합계와 다르면 비율대로 나누고 합을 맞춘다', () => {
    const groups = groupReceipt(items, 17000)
    expect(groups.reduce((sum, group) => sum + group.amount, 0)).toBe(17000)
    expect(groups.find(group => group.category === '외식')?.amount).toBe(1414)
  })

  it('나눌 금액이 없으면 빈 목록이다', () => {
    expect(groupReceipt([], 10000)).toEqual([])
    expect(groupReceipt(items, 0)).toEqual([])
  })
})

describe('receiptMemo', () => {
  it('품목 이름을 세 개까지 적고 나머지는 개수로 줄인다', () => {
    expect(receiptMemo(items.slice(0, 2))).toBe('양파, 크리넥스')
    expect(receiptMemo(items)).toBe('양파, 크리넥스, 우유 외 1개')
  })
})

describe('moveReceiptItem', () => {
  it('고른 품목만 다른 카테고리로 옮긴다', () => {
    expect(moveReceiptItem(items, 1, '편의점·마트·잡화')[1].category).toBe('편의점·마트·잡화')
    expect(moveReceiptItem(items, 1, '편의점·마트·잡화')[0].category).toBe('식재료')
  })
})

describe('receiptPaidAt', () => {
  const fallback = new Date(2026, 10, 16, 9, 30).toISOString()
  const parts = (iso: string | null) => {
    const date = new Date(iso!)
    return [date.getFullYear(), date.getMonth() + 1, date.getDate(), date.getHours(), date.getMinutes()]
  }

  it('영수증의 결제 날짜·시각을 그대로 쓴다', () => {
    expect(parts(receiptPaidAt('2026-11-10T18:42', fallback))).toEqual([2026, 11, 10, 18, 42])
  })

  it('날짜만 있으면 날짜만 바꾸고 시각은 그대로 둔다', () => {
    expect(parts(receiptPaidAt('2026-11-10', fallback))).toEqual([2026, 11, 10, 9, 30])
  })

  it('날짜를 못 읽었으면 쓰지 않는다', () => {
    expect(receiptPaidAt('', fallback)).toBeNull()
    expect(receiptPaidAt(undefined, fallback)).toBeNull()
    expect(receiptPaidAt('2026-13-40T25:99', fallback)).toBeNull()
  })
})

describe('receiptLinesOf', () => {
  it('식재료 묶음의 할인 줄은 품목에서 뺀다', () => {
    const [group] = groupReceipt([{ name: '두부', amount: 2000, category: '식재료' }, { name: '할인', amount: -500, category: '식재료' }], 1500)
    expect(receiptLinesOf(group)).toEqual([{ name: '두부', amount: 2000 }])
  })
})

describe('itemLinesOf', () => {
  it('이름과 금액을 다 적은 줄만 남기고, 2개 이상일 때만 수량을 적는다', () => {
    expect(
      itemLinesOf([
        { name: ' 두부 ', quantity: '1', amount: '2000' },
        { name: '계란', quantity: '2', amount: '13,000' },
        { name: '', quantity: '1', amount: '500' },
        { name: '파', quantity: '', amount: '' },
      ]),
    ).toEqual([{ name: '두부', amount: 2000 }, { name: '계란', amount: 13000, quantity: 2 }])
  })
})

describe('mergeReceipts', () => {
  const mart = { merchant: '롯데마트', total: 8000, paidAt: '2026-11-10T18:42', items: [{ name: '두부', amount: 10000, category: '식재료' }] }
  const daiso = { merchant: '다이소', total: 5000, paidAt: '2026-11-09', items: [{ name: '수세미', amount: 5000, category: '생활' }] }

  it('금액을 더하고, 가게가 다르면 몇 곳인지 적고, 가장 늦은 일시를 쓴다', () => {
    expect(mergeReceipts([mart, daiso])).toMatchObject({ merchant: '롯데마트 외 1곳', total: 13000, paidAt: '2026-11-10T18:42' })
    expect(mergeReceipts([mart, mart]).merchant).toBe('롯데마트')
  })

  it('한 영수증의 할인은 그 영수증 품목에만 반영한다', () => {
    const merged = mergeReceipts([mart, daiso])
    expect(groupReceipt(merged.items, merged.total).map(group => [group.category, group.amount])).toEqual([
      ['식재료', 8000],
      ['생활', 5000],
    ])
  })

  it('합계를 못 읽은 영수증은 품목 합계로 더한다', () => {
    expect(mergeReceipts([{ ...mart, total: 0 }, daiso]).total).toBe(15000)
  })
})
