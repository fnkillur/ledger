import 'fake-indexeddb/auto'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { db } from '../db/database'
import { DEFAULT_CATEGORIES } from '../domain/defaultCategories'
import { UNCATEGORIZED, type Transaction } from '../domain/types'
import { analyzeReceipts } from '../sync/api'
import { saveSettings } from '../sync/settings'
import EditPage from './EditPage'

vi.mock('../sync/api', () => ({ analyzeReceipts: vi.fn() }))
vi.mock('../utils/image', () => ({ toJpegBase64: vi.fn(async () => 'aW1hZ2U=') }))

let container: HTMLDivElement
let root: Root

const wait = () => act(() => new Promise(resolve => setTimeout(resolve, 30)))

const transaction = (overrides: Partial<Transaction> = {}): Transaction => ({
  id: 'tx-1',
  occurredAt: '2026-11-10T03:00:00.000Z',
  person: '쿠리만쥬',
  kind: '지출',
  amount: 5000,
  shareCount: 1,
  merchant: '롯데마트',
  category: '식재료',
  excluded: false,
  source: '수동',
  memo: '',
  rawText: '',
  deleted: false,
  updatedAt: '2026-11-10T03:00:00.000Z',
  scope: '공동',
  ...overrides,
})

const renderAt = async (entry: string | { pathname: string; state: unknown }) => {
  await act(async () =>
    root.render(
      <MemoryRouter initialEntries={['/', entry]} initialIndex={1}>
        <Routes>
          <Route path="/" element={<p>목록</p>} />
          <Route path="/tx/new" element={<EditPage />} />
          <Route path="/tx/:id" element={<EditPage />} />
        </Routes>
      </MemoryRouter>,
    ),
  )
  await wait()
}

const typeInto = async (label: string, value: string) => {
  const input = container.querySelector(`input[aria-label="${label}"]`) as HTMLInputElement
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

const pickCategory = async (name: string) => {
  const findChip = () => [...container.querySelectorAll('[aria-label="카테고리 고르기"] .category-chip')].find(chip => chip.textContent?.trim() === name) as HTMLButtonElement | undefined
  // 저장소에서 내역을 읽어 와야 화면이 그려지므로, 카테고리 행이 보일 때까지 기다린다.
  for (let attempt = 0; attempt < 20 && !container.querySelector('.category-row'); attempt += 1) await wait()
  for (let attempt = 0; attempt < 20 && container.querySelector('.day-sheet-backdrop.is-closing'); attempt += 1) await wait()
  if (!container.querySelector('[role="dialog"][aria-label="카테고리 고르기"]')) await act(async () => (container.querySelector('.category-row') as HTMLButtonElement).click())
  await act(async () => findChip()!.click())
  await wait()
}

const switchOf = (label: string) => container.querySelector(`[role="switch"][aria-label="${label}"]`)

const clickSave = async () => {
  await act(async () => (container.querySelector('.bottom-cta .button-primary') as HTMLButtonElement).click())
  await wait()
}

beforeEach(async () => {
  await Promise.all(db.tables.map(table => table.clear()))
  await db.categories.bulkPut(DEFAULT_CATEGORIES)
  saveSettings({ endpoint: 'https://script.google.com/macros/s/x/exec', token: 'test-token-1234567890', defaultPerson: '쿠리만쥬' })
  vi.mocked(analyzeReceipts).mockResolvedValue([{ merchant: '롯데마트', total: 20470, items: [{ name: '호박고구마', amount: 20470, category: '식재료' }] }])
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  vi.clearAllMocks()
})

describe('영수증으로 나누기', () => {
  it('+ 메뉴에서 영수증을 고르고 들어오면 카테고리를 불러온 뒤 함께 보낸다', async () => {
    const receiptFile = new File(['jpeg'], 'receipt.jpg', { type: 'image/jpeg' })
    await act(async () =>
      root.render(
        <MemoryRouter initialEntries={[{ pathname: '/tx/new', state: { receiptFiles: [receiptFile] } }]}>
          <Routes>
            <Route path="/tx/new" element={<EditPage />} />
          </Routes>
        </MemoryRouter>,
      ),
    )
    await wait()

    expect(analyzeReceipts).toHaveBeenCalledTimes(1)
    const { categories } = vi.mocked(analyzeReceipts).mock.calls[0][1]
    expect(categories).toContain('식재료')
    expect(categories).not.toContain(UNCATEGORIZED)
    expect(container.textContent).not.toContain('카테고리 목록이 없어요')
  })
  it('영수증에 결제 날짜·시각이 있으면 새로 쓰는 내역의 날짜에 채운다', async () => {
    vi.mocked(analyzeReceipts).mockResolvedValue([{ merchant: '롯데마트', total: 20470, paidAt: '2026-11-10T18:42', items: [{ name: '호박고구마', amount: 20470, category: '식재료' }] }])
    const receiptFile = new File(['jpeg'], 'receipt.jpg', { type: 'image/jpeg' })
    await act(async () =>
      root.render(
        <MemoryRouter initialEntries={[{ pathname: '/tx/new', state: { receiptFiles: [receiptFile] } }]}>
          <Routes>
            <Route path="/tx/new" element={<EditPage />} />
          </Routes>
        </MemoryRouter>,
      ),
    )
    await wait()

    expect(container.textContent).toContain('11월 10일')
    expect(container.textContent).toContain('오후 6:42')
  })
})

describe('영수증 여러 장', () => {
  const jpeg = (name: string) => new File(['jpeg'], name, { type: 'image/jpeg' })
  const mart = { merchant: '롯데마트', total: 5000, paidAt: '2026-11-10T18:42', items: [{ name: '두부', amount: 5000, category: '식재료' }] }
  const store = { merchant: '이마트', total: 3000, paidAt: '2026-11-09T10:00', items: [{ name: '계란', amount: 3000, category: '식재료' }] }

  const renderReceipts = () => renderAt({ pathname: '/tx/new', state: { receiptFiles: [jpeg('a.jpg'), jpeg('b.jpg')] } })

  it('사진을 한 번에 함께 보내고, 서로 다른 영수증은 합산해 저장한다', async () => {
    vi.mocked(analyzeReceipts).mockResolvedValue([mart, store])
    await renderReceipts()

    expect(analyzeReceipts).toHaveBeenCalledTimes(1)
    expect(vi.mocked(analyzeReceipts).mock.calls[0][1].images).toHaveLength(2)
    expect(container.querySelector('.receipt-status')?.textContent).toContain('영수증 2개 합산 · 롯데마트 5,000원 + 이마트 3,000원')
    await clickSave()

    const saved = await db.transactions.toArray()
    expect(saved).toHaveLength(1)
    expect(saved[0]).toMatchObject({
      merchant: '롯데마트 외 1곳',
      amount: 8000,
      category: '식재료',
      receiptItems: [{ name: '두부', amount: 5000 }, { name: '계란', amount: 3000 }],
    })
  })

  it('한 영수증을 나눠 찍은 사진이면 하나로 합쳤다고 알린다', async () => {
    vi.mocked(analyzeReceipts).mockResolvedValue([mart])
    await renderReceipts()

    expect(container.querySelector('.receipt-status')?.textContent).toContain('사진 2장을 영수증 하나로 합쳤어요')
    await clickSave()
    expect(await db.transactions.toArray()).toMatchObject([{ merchant: '롯데마트', amount: 5000 }])
  })
})

describe('식재료 영수증 품목', () => {
  it('영수증으로 나눠 저장하면 식재료 묶음에만 품목과 영수증 금액을 남긴다', async () => {
    vi.mocked(analyzeReceipts).mockResolvedValue([{
      merchant: '롯데마트',
      total: 5000,
      items: [
        { name: '호박고구마', amount: 3000, quantity: 2, category: '식재료' },
        { name: '키친타월', amount: 2000, quantity: 1, category: '편의점·마트·잡화' },
      ],
    }])
    await renderAt({ pathname: '/tx/new', state: { receiptFiles: [new File(['jpeg'], 'receipt.jpg', { type: 'image/jpeg' })] } })

    await clickSave()

    const saved = await db.transactions.toArray()
    expect(saved.find(item => item.category === '식재료')?.receiptItems).toEqual([{ name: '호박고구마', amount: 3000, quantity: 2 }])
    expect(saved.find(item => item.category === '편의점·마트·잡화')?.receiptItems).toEqual([])
  })

  it('영수증의 할인 줄은 금액에는 반영하고 식재료 품목에서는 뺀다', async () => {
    vi.mocked(analyzeReceipts).mockResolvedValue([{
      merchant: '롯데마트',
      total: 4000,
      items: [
        { name: '호박고구마', amount: 3000, quantity: 1, category: '식재료' },
        { name: '행사할인', amount: -1000, quantity: 1, category: '식재료' },
        { name: '키친타월', amount: 2000, quantity: 1, category: '편의점·마트·잡화' },
      ],
    }])
    await renderAt({ pathname: '/tx/new', state: { receiptFiles: [new File(['jpeg'], 'receipt.jpg', { type: 'image/jpeg' })] } })

    await clickSave()

    const grocery = (await db.transactions.toArray()).find(item => item.category === '식재료')
    expect(grocery).toMatchObject({ amount: 2000, receiptItems: [{ name: '호박고구마', amount: 3000 }], memo: '호박고구마' })
  })

  it('품목이 남은 식재료 내역을 열면 품목을 고칠 수 있게 채워 둔다', async () => {
    await db.transactions.put(transaction({ receiptItems: [{ name: '호박고구마', amount: 3000 }, { name: '두부', amount: 2000 }] }))
    await renderAt('/tx/tx-1')

    const names = [...container.querySelectorAll<HTMLInputElement>('.item-editor-name')].map(input => input.value)
    expect(names).toEqual(['호박고구마', '두부'])
  })

  it('식재료 외의 내역은 남은 품목을 읽기 전용으로 보여 준다', async () => {
    await db.transactions.put(transaction({ category: '외식', receiptItems: [{ name: '김밥', amount: 3000 }] }))
    await renderAt('/tx/tx-1')

    expect([...container.querySelectorAll('.receipt-lines li')].map(item => item.textContent)).toEqual(['김밥3,000원'])
  })
})

describe('식재료 품목 직접 입력', () => {
  it('식재료를 고르면 위 금액·인원 칸을 없애고, 품목 칸 아래 합계가 금액이 된다', async () => {
    await renderAt('/tx/new')
    await pickCategory('식재료')

    expect(container.querySelector('input[aria-label="금액"]')).toBeNull()
    expect(container.querySelector('[aria-label="인원 늘리기"]')).toBeNull()
    await typeInto('1번째 품목 이름', '두부')
    await typeInto('1번째 품목 금액', '2000')
    await act(async () => (container.querySelector('.item-editor-add') as HTMLButtonElement).click())
    await typeInto('2번째 품목 이름', '계란')
    await typeInto('2번째 품목 수량', '2')
    await typeInto('2번째 품목 금액', '13,000')
    expect(container.querySelector('.item-editor-total')?.getAttribute('aria-label')).toBe('합계 15,000원')
    await clickSave()

    const [saved] = await db.transactions.toArray()
    expect(saved).toMatchObject({ category: '식재료', amount: 15000, receiptItems: [{ name: '두부', amount: 2000 }, { name: '계란', amount: 13000, quantity: 2 }] })
  })

  it('금액을 먼저 적고 식재료를 고르면 그 금액을 첫 품목으로 옮긴다', async () => {
    await renderAt('/tx/new')
    await typeInto('금액', '10000')
    await pickCategory('식재료')

    expect((container.querySelector('input[aria-label="1번째 품목 금액"]') as HTMLInputElement).value).toBe('10,000')
    await typeInto('1번째 품목 이름', '장보기')
    await clickSave()

    const [saved] = await db.transactions.toArray()
    expect(saved).toMatchObject({ amount: 10000, receiptItems: [{ name: '장보기', amount: 10000 }] })
  })

  it('할인이 반영된 영수증 식재료 내역을 열면 차이를 할인으로 채워, 그대로 저장해도 금액이 같다', async () => {
    await db.transactions.put(transaction({ amount: 2000, receiptItems: [{ name: '호박고구마', amount: 3000 }] }))
    await renderAt('/tx/tx-1')

    expect((container.querySelector('input[aria-label="할인 금액"]') as HTMLInputElement).value).toBe('-1,000')
    await clickSave()

    expect(await db.transactions.get('tx-1')).toMatchObject({ amount: 2000, receiptItems: [{ name: '호박고구마', amount: 3000 }] })
  })

  it('식재료에서 다른 카테고리로 바꾸면 품목 합계를 금액 칸에 옮긴다', async () => {
    await renderAt('/tx/new')
    await pickCategory('식재료')
    await typeInto('1번째 품목 이름', '두부')
    await typeInto('1번째 품목 금액', '2000')
    await pickCategory('외식')

    expect((container.querySelector('input[aria-label="금액"]') as HTMLInputElement).value).toBe('2,000')
  })
})

describe('자동 분류·지난 내역 바꾸기', () => {
  beforeEach(async () => {
    await db.transactions.put(transaction({ id: 'past', merchant: '스타벅스', category: '편의점·마트·잡화' }))
  })

  it('자동 분류도 지난 내역 바꾸기도 꺼진 채로 시작해서, 필요할 때만 켠다', async () => {
    await renderAt('/tx/new')
    await typeInto('가맹점·내용', '스타벅스')
    await pickCategory('식재료')

    expect(switchOf('자동 분류 규칙 저장')?.getAttribute('aria-checked')).toBe('false')
    expect(switchOf('지난 내역도 바꾸기')).toBeNull()

    await act(async () => (switchOf('자동 분류 규칙 저장') as HTMLButtonElement).click())
    expect(switchOf('지난 내역도 바꾸기')?.getAttribute('aria-checked')).toBe('false')
  })

  it('영수증 읽기에 실패해 직접 고르더라도 자동 분류를 묻지 않는다', async () => {
    vi.mocked(analyzeReceipts).mockRejectedValue(new Error('영수증을 읽지 못했어요.'))
    await renderAt({ pathname: '/tx/new', state: { receiptFiles: [new File(['jpeg'], 'receipt.jpg', { type: 'image/jpeg' })] } })
    await act(async () => ([...document.querySelectorAll('button')].find(button => button.textContent === '직접 입력하기') as HTMLButtonElement).click())
    await typeInto('가맹점·내용', '스타벅스')
    await pickCategory('식재료')

    expect(switchOf('자동 분류 규칙 저장')).toBeNull()
  })

  it('영수증을 읽는 동안 입력 화면을 가리는 로딩 화면을 띄운다', async () => {
    vi.mocked(analyzeReceipts).mockReturnValue(new Promise(() => {}))
    await renderAt({ pathname: '/tx/new', state: { receiptFiles: [new File(['jpeg'], 'receipt.jpg', { type: 'image/jpeg' })] } })

    const loading = document.querySelector('[role="dialog"][aria-label="영수증 읽는 중"]')
    expect(loading?.querySelector('video')).not.toBeNull()
    expect(loading?.textContent).toContain('영수증을 읽고 있어요')
  })

  it('읽기에 실패하면 같은 사진으로 다시 시도할 수 있다', async () => {
    vi.mocked(analyzeReceipts).mockRejectedValueOnce(new Error('영수증을 읽지 못했어요. (503 UNAVAILABLE This model is currently experiencing high demand.)'))
    await renderAt({ pathname: '/tx/new', state: { receiptFiles: [new File(['jpeg'], 'receipt.jpg', { type: 'image/jpeg' })] } })

    const failed = document.querySelector('[role="dialog"][aria-label="영수증 읽기 실패"]')
    expect(failed?.textContent).toContain('영수증 분석 서버가 붐벼요')
    await act(async () => ([...document.querySelectorAll('button')].find(button => button.textContent === '다시 시도') as HTMLButtonElement).click())
    await wait()

    expect(analyzeReceipts).toHaveBeenCalledTimes(2)
    expect(document.querySelector('[role="dialog"][aria-label^="영수증 읽"]')).toBeNull()
    expect(container.querySelector('.receipt-panel')?.textContent).toContain('호박고구마')
  })

  it('영수증으로 저장한 내역을 고칠 때도 자동 분류를 묻지 않는다', async () => {
    await db.transactions.put(transaction({ merchant: '스타벅스', receiptItems: [] }))
    await renderAt('/tx/tx-1')
    await pickCategory('편의점·마트·잡화')

    expect(switchOf('자동 분류 규칙 저장')).toBeNull()
  })
})

describe('공금·용돈', () => {
  it('지출을 새로 쓸 때 공금과 용돈 중에 고른다', async () => {
    await act(async () =>
      root.render(
        <MemoryRouter initialEntries={['/tx/new']}>
          <Routes>
            <Route path="/tx/new" element={<EditPage />} />
          </Routes>
        </MemoryRouter>,
      ),
    )
    await wait()

    const options = [...container.querySelectorAll('[aria-label="공금·용돈"] button')].map(option => option.textContent)
    expect(options).toEqual(['공금', '용돈'])
  })

  it('저장된 내역의 카테고리를 바꿔도 공금·용돈은 그대로 둔다', async () => {
    await db.transactions.put(transaction({ category: '식재료', scope: '개인' }))
    await renderAt('/tx/tx-1')

    await pickCategory('쇼핑')
    await pickCategory('외식')
    await clickSave()

    expect(await db.transactions.get('tx-1')).toMatchObject({ category: '외식', scope: '개인' })
  })

  it('새로 쓸 때 카테고리를 골라도 공금·용돈은 고른 그대로다', async () => {
    await renderAt('/tx/new')
    await typeInto('금액', '12000')

    await pickCategory('쇼핑')
    const chosen = container.querySelector('[aria-label="공금·용돈"] [aria-checked="true"]')

    expect(chosen?.textContent).toBe('공금')
  })
})


describe('직접 입력 순서', () => {
  it('직접 입력에는 알림 붙여넣기·영수증 올리기가 없다', async () => {
    await renderAt('/tx/new')
    expect(container.textContent).not.toContain('알림 붙여넣기')
    expect(container.textContent).not.toContain('영수증 올리기')
  })

  it('새로 적을 때는 카테고리 시트부터 열고, 고르면 행에 보이고 눌러서 바꾼다', async () => {
    await renderAt('/tx/new')
    for (let attempt = 0; attempt < 20 && !container.querySelector('.category-row'); attempt += 1) await wait()
    expect(container.querySelector('[role="dialog"][aria-label="카테고리 고르기"]')).not.toBeNull()

    await pickCategory('외식')
    for (let attempt = 0; attempt < 20 && container.querySelector('[role="dialog"][aria-label="카테고리 고르기"]'); attempt += 1) await wait()
    expect(container.querySelector('[role="dialog"][aria-label="카테고리 고르기"]')).toBeNull()
    expect(container.querySelector('.category-row')?.textContent).toContain('외식')

    await pickCategory('배달')
    expect(container.querySelector('.category-row')?.textContent).toContain('배달')
  })

  it('금액이 없으면 인원을 못 늘리고, 나누면 큰 숫자는 내 몫이고 저장은 결제 금액 그대로다', async () => {
    await renderAt('/tx/new')
    await pickCategory('외식')
    const plus = () => container.querySelector('[aria-label="인원 늘리기"]') as HTMLButtonElement
    expect(plus().disabled).toBe(true)

    await typeInto('금액', '35000')
    await act(async () => plus().click())
    expect(container.querySelector('.tx-amount-total')?.getAttribute('aria-label')).toBe('내 몫 17,500원')
    expect((container.querySelector('input[aria-label="결제 금액"]') as HTMLInputElement).value).toBe('35,000')
    await clickSave()

    const [saved] = await db.transactions.toArray()
    expect(saved).toMatchObject({ amount: 35000, shareCount: 2 })
  })
})
