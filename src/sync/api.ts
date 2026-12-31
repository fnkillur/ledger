import type { SheetCapture } from '../db/captures'
import type { CycleItem } from '../domain/cycle'
import type { Category, Rule, Transaction } from '../domain/types'
import type { Settings } from './settings'

type PullResponse = {
  serverTime: string
  transactions: Transaction[]
  rules: Rule[]
  categories: Category[]
  settings?: Record<string, number | string>
  captures?: SheetCapture[]
  cycles?: CycleItem[]
}

type ApiResult<T> = ({ ok: true } & T) | { ok: false; error: string }

// 서버가 요청을 처리하지 못한 경우(5xx 등). 요청 내용이 틀린 게 아니라서 나중에 다시 보내면 된다.
export class ServerResponseError extends Error {
  readonly status: number

  constructor(status: number) {
    super(`시트 서버 응답 오류 (${status})`)
    this.status = status
  }
}

export const unwrap = async <T>(response: Response) => {
  if (!response.ok) throw new ServerResponseError(response.status)
  const result = (await response.json()) as ApiResult<T>
  if (!result.ok) throw new Error(result.error)
  return result
}

export const pull = async (settings: Settings, since: string) => {
  const url = new URL(settings.endpoint)
  url.searchParams.set('action', 'pull')
  url.searchParams.set('token', settings.token)
  if (since) url.searchParams.set('since', since)
  return unwrap<PullResponse>(await fetch(url))
}

// Apps Script는 CORS 사전 요청(OPTIONS)을 처리하지 못해서 text/plain으로 보낸다.
export const push = async (
  settings: Settings,
  payload: {
    transactions: Transaction[]
    rules: Rule[]
    settings?: Record<string, number | string>
    captures?: { key: string; status: string }[]
    cycles?: CycleItem[]
  },
) =>
  unwrap<{ serverTime: string; acceptsCycles?: boolean }>(
    await fetch(settings.endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ token: settings.token, action: 'push', ...payload }),
    }),
  )

export type ReceiptResult = { merchant: string; total: number; paidAt?: string; items: { name: string; amount: number; quantity?: number; category: string }[] }

// 여러 장이면 함께 보내서, 한 영수증을 나눠 찍은 사진은 겹친 품목을 빼고 하나로 묶어 받는다.
export const analyzeReceipts = async (settings: Settings, { images, ...payload }: { images: string[]; mimeType: string; categories: string[] }) => {
  const result = await unwrap<{ receipt: ReceiptResult; receipts?: ReceiptResult[] }>(
    await fetch(settings.endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ token: settings.token, action: 'receipt', ...payload, ...(images.length > 1 ? { images } : { image: images[0] }) }),
    }),
  )
  return result.receipts ?? [result.receipt]
}
