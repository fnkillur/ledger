import { MinusIcon, PlusIcon, ReceiptIcon } from '@phosphor-icons/react'
import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useMemo, useRef, useState, type Ref } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router'
import ReceiptLoading from '../components/ReceiptLoading'
import GroceryItemsEditor from '../components/GroceryItemsEditor'
import { ReceiptLineList } from '../components/ReceiptSheet'
import ReceiptSourceSheet from '../components/ReceiptSourceSheet'
import CategoryChips from '../components/CategoryChips'
import CategoryIcon from '../components/CategoryIcon'
import CategoryPicker from '../components/CategoryPicker'
import ConfirmSheet from '../components/ConfirmSheet'
import { DateTimeRow } from '../components/calendar/DateTimePicker'
import FieldHint from '../components/FieldHint'
import PersonAvatar from '../components/PersonAvatar'
import Segmented from '../components/Segmented'
import TopBar from '../components/TopBar'
import { markCapture } from '../db/captures'
import { db } from '../db/database'
import { buildPastedDraft } from '../db/pastedDraft'
import { useCategories, usePersonName, useRecentInputs, useRules, useTransaction } from '../db/hooks'
import { celebrate } from '../celebration/store'
import { deleteTransaction, getRecordActivity, recategorize, saveRule, saveTransaction, type TransactionInput } from '../db/repository'
import { evaluateAmount, formatAmountText } from '../domain/amountExpression'
import { cheerSubline } from '../domain/celebration'
import { classifyMerchant, findSameMerchant, suggestCategory } from '../domain/classify'
import {
  GROCERY_CATEGORY,
  groupReceipt,
  itemEditorOf,
  itemLinesOf,
  itemSumOf,
  mergeReceipts,
  moveReceiptItem,
  purchasedItems,
  receiptLinesOf,
  receiptMemo,
  receiptPaidAt,
  type ReceiptGroup,
  type ReceiptItem,
} from '../domain/receipt'
import { myShare } from '../domain/stats'
import { KINDS, PEOPLE, SCOPES, scopeLabel, UNCATEGORIZED, type Category, type Kind, type Person, type Rule, type Transaction } from '../domain/types'
import { useBackHandler } from '../navigation/back'
import { LIST_PATH } from '../paths'
import { analyzeReceipts } from '../sync/api'
import { getSettings } from '../sync/settings'
import { syncNow } from '../sync/sync'
import { formatTime, formatWon, toDateKey } from '../utils/format'
import { toJpegBase64 } from '../utils/image'
import { scrollToTopOnReturn } from '../utils/scroll'
import NotFoundPage from './NotFoundPage'

const MAX_SUGGESTIONS = 6

const isRuleOfferedFor = (draft: TransactionInput, rules: Rule[]) =>
  draft.merchant.trim() !== '' && draft.category !== '' && draft.category !== UNCATEGORIZED && classifyMerchant(draft.merchant, rules) !== draft.category

const toIso = (date: string, time: string) => new Date(`${date}T${time}`).toISOString()

// 저장 버튼이 무엇이 비었는지 알려 준다.
const saveLabel = (amount: number | null, category: string, splitCount: number) => {
  if ((amount === null || amount === 0) && category === GROCERY_CATEGORY) return '품목 금액을 적어 주세요'
  if (amount === null || amount === 0) return '금액을 입력해 주세요'
  if (splitCount > 1) return `${formatWon(amount)}을 ${splitCount}개로 저장`
  if (splitCount === 1) return `${formatWon(amount)} 저장`
  if (category === '') return '카테고리를 골라 주세요'
  return `${formatWon(amount)} 저장`
}

type ReceiptState =
  | { status: 'reading'; files: File[] }
  | { status: 'error'; files: File[]; message: string }
  | { status: 'done'; photoCount: number; total: number; items: ReceiptItem[]; parts: { merchant: string; total: number }[] }

// 마지막 글자에 받침이 있으면 '이에요', 없으면 '예요'. 한글이 아니면 받침 없는 쪽으로 본다.
const withCopula = (word: string) => {
  const code = word.charCodeAt(word.length - 1) - 0xac00
  return code >= 0 && code <= 11171 && code % 28 !== 0 ? `${word}이에요` : `${word}예요`
}

// 무료 한도를 넘기면 Gemini가 429로 거절한다. 그때는 무엇을 하면 되는지 알려 준다.
const toReceiptErrorMessage = (error: unknown) => {
  const message = error instanceof Error ? error.message : '영수증을 읽지 못했어요.'
  if (/429|RESOURCE_EXHAUSTED/.test(message)) return '오늘 쓸 수 있는 영수증 분석을 다 썼어요. 잠시 뒤 다시 하거나, 카테고리를 직접 골라 주세요.'
  if (/503|UNAVAILABLE/.test(message)) return '영수증 분석 서버가 붐벼요. 잠시 뒤 다시 시도해 주세요.'
  return message
}

type EditLocationState = {
  draft?: TransactionInput
  captureKey?: string
  receiptFiles?: File[]
} | null

const emptyDraft = (): TransactionInput => ({
  occurredAt: new Date().toISOString(),
  person: getSettings().defaultPerson,
  kind: '지출',
  amount: 0,
  shareCount: 1,
  merchant: '',
  category: '',
  excluded: false,
  source: '수동',
  memo: '',
  rawText: '',
  scope: '공동',
})

function EditPage() {
  const { id } = useParams()
  const location = useLocation()

  const sharedText = new URLSearchParams(location.search).get('text')
  const transaction = useTransaction(id)
  const sharedDraft = useLiveQuery(async () => (sharedText ? buildPastedDraft(sharedText, emptyDraft()) : null), [sharedText])

  if (!id) {
    if (sharedText && sharedDraft === undefined) return null
    const state = location.state as EditLocationState
    return <TransactionForm initial={sharedDraft ?? state?.draft ?? emptyDraft()} captureKey={state?.captureKey} receiptFiles={state?.receiptFiles} />
  }
  if (transaction === undefined) return null
  if (transaction === null) return <NotFoundPage />
  return <TransactionForm initial={transaction} transaction={transaction} />
}

type TransactionFormProps = {
  initial: TransactionInput
  transaction?: Transaction
  captureKey?: string
  receiptFiles?: File[]
}

function TransactionForm({ initial, transaction, captureKey, receiptFiles }: TransactionFormProps) {
  const navigate = useNavigate()
  const location = useLocation()

  const categories = useCategories()
  const rules = useRules()
  const recent = useRecentInputs(initial.kind)

  const [draft, setDraft] = useState(initial)
  const [amountText, setAmountText] = useState(initial.amount ? String(initial.amount) : '')
  // 자동 분류·지난 내역 바꾸기는 잘못 켜 두면 다른 내역까지 바뀌어서, 꼭 필요할 때만 켜도록 꺼 둔다.
  const [shouldSaveRule, setShouldSaveRule] = useState(false)
  const [shouldUpdatePast, setShouldUpdatePast] = useState(false)
  const [sheet, setSheet] = useState<'delete' | null>(null)
  const [receipt, setReceipt] = useState<ReceiptState | null>(null)
  const [itemEditor] = useState(() => itemEditorOf(initial.receiptItems, initial.amount))
  const [itemDrafts, setItemDrafts] = useState(itemEditor.items)
  const [discount, setDiscount] = useState(itemEditor.discount)
  // 마트처럼 여러 카테고리가 섞이는 가맹점을 한 카테고리로 묶지 않도록, 영수증을 한 번이라도 쓴 내역은 자동 분류를 묻지 않는다.
  const [hasUsedReceipt, setHasUsedReceipt] = useState(!!receiptFiles || !!transaction?.receiptItems)
  const [openedPicker, setOpenedPicker] = useState<string | null>(null)
  const amountInputRef = useRef<HTMLInputElement>(null)

  // 입력 중인 가맹점·카테고리에 따라 달라지므로 지역 상태 뒤에 둔다.
  const pastSameMerchant =
    useLiveQuery(
      async () =>
        isRuleOfferedFor(draft, rules)
          ? findSameMerchant(await db.transactions.toArray(), { merchant: draft.merchant, kind: draft.kind, category: draft.category, exceptId: transaction?.id })
          : [],
      [draft.merchant, draft.kind, draft.category, rules, transaction?.id],
    ) ?? []

  // 식재료는 품목을 적으면 그 합계가 곧 금액이라, 금액 칸 대신 품목 합계를 쓴다.
  const editsItems = draft.kind === '지출' && draft.category === GROCERY_CATEGORY && receipt?.status !== 'done'
  const itemTotal = itemSumOf(itemDrafts) - discount
  const amount = editsItems ? itemTotal : evaluateAmount(amountText)
  const kindCategories = useMemo(() => categories.filter(category => category.kind === draft.kind), [categories, draft.kind])
  const existingRuleCategory = classifyMerchant(draft.merchant, rules)
  const categoryNames = categories.map(category => category.name)
  const canOfferRule = draft.merchant.trim() !== '' && draft.category !== '' && draft.category !== UNCATEGORIZED
  const receiptGroups = receipt?.status === 'done' && amount !== null ? groupReceipt(receipt.items, amount) : []
  const isSplitByReceipt = receiptGroups.length > 0
  const paidAmount = captureKey && initial.amount > 0 ? initial.amount : null
  const canSave = amount !== null && amount !== 0 && (isSplitByReceipt || draft.category !== '')
  const isRuleOffered = canOfferRule && existingRuleCategory !== draft.category && !hasUsedReceipt
  // 영수증은 + 메뉴에서 올리고, 이 화면에서는 결제 알림에 영수증을 붙여 나눌 때만 올린다.
  const canUseReceipt = !transaction && draft.kind === '지출' && (!!captureKey || receipt !== null)
  const isNewManual = !transaction && !captureKey
  // 수입은 나눠 받거나 통계에서 뺄 일이 없다(돌려받은 돈은 '정산' 카테고리가 빠진다). 예전에 넣어 둔 값만 되돌릴 수 있게 보여 준다.
  // 공금 지출은 누구 용돈도 아니라 누가 썼는지 고르지 않는다(결제한 사람은 그대로 저장된다).
  const isSharedExpense = draft.kind === '지출' && draft.scope === '공동'
  const showsSplitOptions = draft.kind === '지출' || (initial.kind === '수입' && (initial.shareCount > 1 || initial.excluded))
  const canShare = amount !== null && amount > 0
  const isShared = showsSplitOptions && draft.shareCount > 1 && canShare
  const merchantQuery = draft.merchant.trim()
  const merchantSuggestions = merchantQuery
    ? recent.merchants.filter(merchant => merchant !== merchantQuery && merchant.includes(merchantQuery)).slice(0, MAX_SUGGESTIONS)
    : []

  // + 메뉴에서 영수증 사진을 고르고 들어오면 바로 읽는다. 새로고침·뒤로가기로 다시 읽지 않게 기록에서 사진을 지운다.
  const areReceiptFilesHandled = useRef(false)
  useEffect(() => {
    if (!receiptFiles || areReceiptFilesHandled.current) return
    areReceiptFilesHandled.current = true
    navigate({ pathname: location.pathname, search: location.search }, { replace: true, state: null })
    handleReceiptFiles(receiptFiles)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [receiptFiles])

  const update = (patch: Partial<TransactionInput>) => setDraft(previous => ({ ...previous, ...patch }))

  // 단축어로 이 화면부터 열렸으면 돌아갈 화면이 없으므로 목록으로 간다.
  const goBack = () => (location.key === 'default' ? navigate(LIST_PATH, { replace: true }) : navigate(-1))

  // 공금·용돈은 카테고리와 따로 고른다. 카테고리를 바꿔도 다른 칸은 그대로 둔다.
  const handleCategoryChange = (category: string) => {
    switchItemsMode(draft.kind, category)
    update({ category })
  }

  // 새로 적을 때는 카테고리 시트부터 뜨니, 고르면 바로 금액 칸으로 옮겨 키패드를 띄운다.
  const handleCategoryPick = (category: string) => {
    handleCategoryChange(category)
    if (!isNewManual || category === GROCERY_CATEGORY || amountText !== '') return
    requestAnimationFrame(() => amountInputRef.current?.focus())
  }

  const handleKindChange = (kind: Kind) => {
    const keepsCategory = categories.some(category => category.kind === kind && category.name === draft.category)
    const category = keepsCategory ? draft.category : ''
    switchItemsMode(kind, category)
    update({ kind, category })
  }

  // 식재료로 오가도 금액이 사라지지 않게, 들어갈 때는 적어 둔 금액을 첫 품목에 넣고 나올 때는 품목 합계를 금액 칸에 옮긴다.
  const switchItemsMode = (kind: Kind, category: string) => {
    const willEditItems = kind === '지출' && category === GROCERY_CATEGORY && receipt?.status !== 'done'
    if (willEditItems === editsItems) return
    if (!willEditItems) {
      if (itemTotal > 0) setAmountText(String(itemTotal))
      return
    }
    const typed = evaluateAmount(amountText) ?? 0
    if (itemSumOf(itemDrafts) > 0 || typed <= 0) return
    setItemDrafts(itemEditorOf(undefined, typed).items)
    setDiscount(0)
  }

  const handleMerchantChange = (merchant: string) => {
    update({ merchant })
    if (!recent.merchants.includes(merchant)) return
    const matched = suggestCategory(merchant, rules, categoryNames)
    if (matched && (!draft.category || draft.category === UNCATEGORIZED)) handleCategoryChange(matched)
  }

  const handleMerchantBlur = () => {
    if (draft.category && draft.category !== UNCATEGORIZED) return
    const matched = suggestCategory(draft.merchant, rules, categoryNames)
    if (matched) handleCategoryChange(matched)
  }

  // 읽는 중에 그만두면 늦게 온 결과가 입력을 덮어쓰지 않도록, 마지막으로 보낸 요청만 반영한다.
  const receiptRequest = useRef(0)

  const handleReceiptFiles = async (files: File[]) => {
    const request = ++receiptRequest.current
    setHasUsedReceipt(true)
    setReceipt({ status: 'reading', files })
    try {
      const settings = getSettings()
      if (!settings.endpoint) throw new Error('구글 시트와 연결돼야 영수증을 읽을 수 있어요.')
      // + 메뉴에서 사진을 고르고 들어오면 화면이 카테고리를 불러오기 전에 읽기 시작해서 저장소에서 바로 읽는다.
      const names = (await db.categories.orderBy('order').toArray())
        .filter(category => category.kind === draft.kind && !category.excluded && category.name !== UNCATEGORIZED)
        .map(category => category.name)
      const images = await Promise.all(files.map(toJpegBase64))
      const receipts = await analyzeReceipts(settings, { images, mimeType: 'image/jpeg', categories: names })
      if (request !== receiptRequest.current) return
      const result = mergeReceipts(receipts)
      if (editsItems || amount === null || amount === 0) setAmountText(String(result.total))
      if (!draft.merchant.trim() && result.merchant) update({ merchant: result.merchant })
      // 알림으로 들어온 내역은 이미 결제 시각이 맞아서, 손으로 새로 쓰는 내역에만 영수증 일시를 채운다.
      const paidAt = receiptPaidAt(result.paidAt, draft.occurredAt)
      if (!transaction && draft.source === '수동' && paidAt) update({ occurredAt: paidAt })
      setReceipt({ status: 'done', photoCount: files.length, total: result.total, items: result.items, parts: result.parts })
    } catch (caught) {
      if (request !== receiptRequest.current) return
      setReceipt({ status: 'error', files, message: toReceiptErrorMessage(caught) })
    }
  }

  const handleReceiptCancel = () => {
    receiptRequest.current += 1
    setReceipt(null)
  }

  const handleReceiptMove = (index: number, category: string) =>
    setReceipt(previous => (previous?.status === 'done' ? { ...previous, items: moveReceiptItem(previous.items, index, category) } : previous))

  const saveSplit = async () => {
    const merchant = draft.merchant.trim()
    const saved = []
    for (const group of receiptGroups) {
      const memo = [draft.memo.trim(), receiptMemo(purchasedItems(group.items))].filter(Boolean).join(' · ')
      saved.push(await saveTransaction({ ...draft, merchant, amount: group.amount, category: group.category, memo, receiptItems: receiptLinesOf(group) }))
    }
    if (captureKey) await markCapture(captureKey, '기록됨', saved[0])
    syncNow().catch(() => {})
    scrollToTopOnReturn()
    goBack()
    const title = saved.length === 1 ? `${merchant || saved[0].category} ${formatWon(saved[0].amount)} 기록했어요` : `${merchant || '영수증'} ${saved.length}개로 나눠 기록했어요`
    celebrate({ title, transactionIds: saved.map(item => item.id) }, cheerSubline(await getRecordActivity(draft.person)))
  }

  const handleSave = async () => {
    if (!canSave) return
    if (isSplitByReceipt) return saveSplit()
    const splitOptions = showsSplitOptions ? {} : { shareCount: 1, excluded: false }
    const itemLines = editsItems ? itemLinesOf(itemDrafts) : draft.receiptItems
    const receiptItems = itemLines?.length ? itemLines : undefined
    const saved = await saveTransaction({ ...draft, ...splitOptions, amount: amount!, merchant: draft.merchant.trim(), receiptItems }, transaction?.id)
    if (isRuleOffered && shouldSaveRule) {
      await saveRule(draft.merchant, draft.category)
      if (shouldUpdatePast && pastSameMerchant.length > 0) await recategorize(pastSameMerchant, draft.category)
    }
    if (captureKey) await markCapture(captureKey, '기록됨', saved)
    syncNow().catch(() => {})
    if (!transaction) scrollToTopOnReturn()
    goBack()
    if (!transaction) {
      const title = `${saved.merchant || saved.category} ${formatWon(saved.amount)} 기록했어요`
      celebrate({ title, transactionIds: [saved.id] }, cheerSubline(await getRecordActivity(draft.person)))
    }
  }

  const handleDelete = async () => {
    if (!transaction) return
    await deleteTransaction(transaction.id)
    syncNow().catch(() => {})
    goBack()
  }

  return (
    <div className="page">
      <TopBar
        showBack
        onBack={goBack}
        title={transaction ? '내역 수정' : '내역 추가'}
        actions={
          <div className="tx-kind">
            <Segmented label="구분" options={KINDS} value={draft.kind} onChange={handleKindChange} />
          </div>
        }
      />

      {receipt && receipt.status !== 'done' && (
        <ReceiptLoading
          key={receipt.status}
          count={receipt.files.length}
          errorMessage={receipt.status === 'error' ? receipt.message : undefined}
          onRetry={() => handleReceiptFiles(receipt.files)}
          onCancel={handleReceiptCancel}
        />
      )}

      <main className="page-content tx-form">
        {canUseReceipt && (
          <div className="tx-receipt-action">
            <ReceiptPicker hasReceipt={receipt?.status === 'done'} onPick={handleReceiptFiles} onClear={() => setReceipt(null)} />
          </div>
        )}

        {/* 식재료는 금액을 품목에서만 적으니, 같은 모양의 금액 칸을 두지 않고 품목 칸 아래에 합계를 보여 준다. */}
        {!editsItems && (
          <section className="tx-hero" aria-label="금액">
            <div className="tx-amount-row">
              <div className="tx-amount-main">
                {isShared ? (
                  <AmountTotal caption="내 몫" total={myShare({ amount: amount!, shareCount: draft.shareCount })} />
                ) : (
                  <AmountInput inputRef={amountInputRef} text={amountText} kind={draft.kind} onChange={setAmountText} autoFocus={false} />
                )}
              </div>
              {showsSplitOptions && <ShareStepper count={draft.shareCount} isDisabled={!canShare} onChange={shareCount => update({ shareCount })} />}
            </div>
            {isShared && (
              <div className="tx-share-paid">
                <span>결제</span>
                <AmountInput text={amountText} kind={draft.kind} onChange={setAmountText} autoFocus={false} isCompact />
                <span>÷ {draft.shareCount}명</span>
              </div>
            )}
            <AmountHint text={amountText} amount={amount} />
          </section>
        )}

        <section className="form-group">
          <div className="form-row">
            <input
              className="tx-merchant"
              aria-label="가맹점·내용"
              placeholder={draft.kind === '지출' ? '어디에 썼나요?' : '어디서 받았나요?'}
              enterKeyHint="done"
              value={draft.merchant}
              onChange={event => handleMerchantChange(event.target.value)}
              onBlur={handleMerchantBlur}
            />
          </div>
          {merchantSuggestions.length > 0 && (
            <div className="form-row tx-suggestions">
              {merchantSuggestions.map(merchant => (
                <button key={merchant} type="button" className="tx-suggestion" onClick={() => handleMerchantChange(merchant)}>
                  {merchant}
                </button>
              ))}
            </div>
          )}
        </section>

        {receipt?.status === 'done' ? (
          <section className="tx-section" aria-label="카테고리">
            <h2 className="tx-section-title">카테고리</h2>
            <ReceiptPanel receipt={receipt} groups={receiptGroups} amount={amount} categories={kindCategories} onMove={handleReceiptMove} />
          </section>
        ) : (
          <CategoryPicker
            categories={kindCategories}
            value={draft.category}
            placeholder="어떻게 분류할까요?"
            isInitiallyOpen={isNewManual && initial.category === ''}
            onChange={handleCategoryPick}
          />
        )}

        {editsItems && (
          <GroceryItemsEditor items={itemDrafts} discount={discount} total={itemTotal} paidAmount={paidAmount} onChange={setItemDrafts} onDiscountChange={setDiscount} />
        )}

        {isRuleOffered && (
          <div className="form-group">
            <div className="form-row">
              <span className="rule-text">
                앞으로 "{draft.merchant.trim()}"은(는)
                <span>{draft.category}(으)로 자동 분류</span>
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={shouldSaveRule}
                aria-label="자동 분류 규칙 저장"
                className="switch"
                onClick={() => setShouldSaveRule(!shouldSaveRule)}
              />
            </div>
            {shouldSaveRule && pastSameMerchant.length > 0 && (
              <div className="form-row">
                <span className="rule-text">
                  지난 내역 {pastSameMerchant.length}건도
                  <span>{draft.category}(으)로 바꾸기</span>
                </span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={shouldUpdatePast}
                  aria-label="지난 내역도 바꾸기"
                  className="switch"
                  onClick={() => setShouldUpdatePast(!shouldUpdatePast)}
                />
              </div>
            )}
          </div>
        )}

        <section className="form-group">
          {draft.kind === '지출' && (
            <div className="form-row">
              <span className="form-row-text">
                공금·용돈
                <small>{draft.scope === '공동' ? '공금에서 나간 지출' : '결제한 사람 용돈에서 나간 지출'}</small>
              </span>
              <div className="tx-compact">
                <Segmented label="공금·용돈" options={SCOPES} labelOf={scopeLabel} value={draft.scope} onChange={scope => update({ scope })} />
              </div>
            </div>
          )}
          {!isSharedExpense && (
            <div className="form-row">
              <span>누가</span>
              <PersonSegmented value={draft.person} onChange={person => update({ person })} />
            </div>
          )}
          <DateTimeRow
            label="날짜"
            pickerId="occurred"
            date={toDateKey(draft.occurredAt)}
            time={formatTime(draft.occurredAt)}
            showTime
            opened={openedPicker}
            onToggle={picker => setOpenedPicker(previous => (previous === picker ? null : picker))}
            onDate={date => update({ occurredAt: toIso(date, formatTime(draft.occurredAt)) })}
            onTime={time => update({ occurredAt: toIso(toDateKey(draft.occurredAt), time) })}
          />
        </section>

        <section className="form-group">
          <div className="form-row">
            <input className="tx-memo" aria-label="메모" placeholder="남겨 둘 메모가 있나요?" enterKeyHint="done" value={draft.memo} onChange={event => update({ memo: event.target.value })} />
          </div>
        </section>

        {showsSplitOptions && (
          <section className="form-group">
            <div className="form-row">
              <span className="form-row-text">
                통계에서 제외
                <small>대신 결제해 준 돈 등</small>
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={draft.excluded}
                aria-label="통계에서 제외"
                className="switch"
                onClick={() => update({ excluded: !draft.excluded })}
              />
            </div>
          </section>
        )}

        {!editsItems && transaction?.receiptItems && transaction.receiptItems.length > 0 && (
          <section className="tx-section" aria-label="영수증 품목">
            <h2 className="tx-section-title">영수증 품목</h2>
            <ReceiptLineList items={transaction.receiptItems} />
          </section>
        )}

        {draft.rawText && (
          <details className="raw-text">
            <summary>원본 알림</summary>
            <pre>{draft.rawText}</pre>
          </details>
        )}

        {transaction && (
          <section className="form-group">
            <button type="button" className="form-row form-row-danger" onClick={() => setSheet('delete')}>
              삭제
            </button>
          </section>
        )}
      </main>

      <div className="bottom-cta">
        <button type="button" className="button button-primary" disabled={!canSave} onClick={handleSave}>
          {saveLabel(amount, draft.category, receiptGroups.length)}
        </button>
      </div>

      {sheet === 'delete' && <ConfirmSheet message="이 내역을 삭제할까요?" confirmLabel="삭제" onConfirm={handleDelete} onCancel={() => setSheet(null)} />}
    </div>
  )
}

type ReceiptPickerProps = {
  hasReceipt: boolean
  onPick: (files: File[]) => void
  onClear: () => void
}

function ReceiptPicker({ hasReceipt, onPick, onClear }: ReceiptPickerProps) {
  const [isPicking, setIsPicking] = useState(false)

  if (hasReceipt) {
    return (
      <button type="button" className="text-button tx-section-action" onClick={onClear}>
        영수증 지우기
      </button>
    )
  }

  return (
    <>
      <button type="button" className="text-button text-primary tx-section-action" onClick={() => setIsPicking(true)}>
        <ReceiptIcon size={16} weight="bold" aria-hidden="true" />
        영수증 올리기
      </button>
      {isPicking && <ReceiptSourceSheet onPick={onPick} onClose={() => setIsPicking(false)} />}
    </>
  )
}

type ReceiptPanelProps = {
  receipt: Extract<ReceiptState, { status: 'done' }>
  groups: ReceiptGroup[]
  amount: number | null
  categories: Category[]
  onMove: (index: number, category: string) => void
}

// 영수증 품목을 카테고리별로 묶어 보여준다. 품목을 누르면 다른 카테고리로 옮길 수 있다.
function ReceiptPanel({ receipt, groups, amount, categories, onMove }: ReceiptPanelProps) {
  const [movingItem, setMovingItem] = useState<ReceiptItem | null>(null)

  useBackHandler(() => setMovingItem(null), movingItem !== null)

  if (groups.length === 0) return <FieldHint tone="error">금액을 입력하면 영수증대로 나눠요.</FieldHint>

  const isAdjusted = amount !== null && amount !== receipt.total
  const isMerged = receipt.parts.length > 1

  return (
    <div className="receipt-panel">
      <p className="receipt-status">
        {groups.length === 1 ? `품목이 모두 ${withCopula(groups[0].category)}` : `영수증에서 ${groups.length}개로 나눴어요`}
        {!isMerged && receipt.photoCount > 1 && <small>사진 {receipt.photoCount}장을 영수증 하나로 합쳤어요</small>}
        {isMerged && (
          <small>
            영수증 {receipt.parts.length}개 합산 · {receipt.parts.map(part => `${part.merchant || '영수증'} ${formatWon(part.total)}`).join(' + ')}
          </small>
        )}
        {isAdjusted && <small>영수증 합계 {formatWon(receipt.total)}을 결제 금액에 맞춰 나눴어요</small>}
      </p>
      <ul className="receipt-groups">
        {groups.map(group => (
          <li key={group.category} className="receipt-group">
            <div className="receipt-group-header">
              <CategoryIcon name={group.category} emoji={categories.find(category => category.name === group.category)?.icon} size={16} />
              <strong>{group.category}</strong>
              <span className="receipt-group-amount">{formatWon(group.amount)}</span>
            </div>
            <div className="receipt-items">
              {group.items.map(item => (
                <button key={receipt.items.indexOf(item)} type="button" className="receipt-item" onClick={() => setMovingItem(item)}>
                  {item.name}
                  {item.quantity && item.quantity > 1 ? ` ×${item.quantity}` : ''} <span>{formatWon(item.amount)}</span>
                </button>
              ))}
            </div>
          </li>
        ))}
      </ul>
      {movingItem && (
        <div className="sheet-backdrop" onClick={() => setMovingItem(null)}>
          <div className="sheet" role="dialog" aria-label="품목 카테고리 바꾸기" onClick={event => event.stopPropagation()}>
            <p className="sheet-message">
              {movingItem.name} {formatWon(movingItem.amount)}을(를) 어디로 옮길까요?
            </p>
            <CategoryChips
              categories={categories.filter(category => !category.excluded && category.name !== UNCATEGORIZED)}
              value={movingItem.category}
              onChange={category => {
                onMove(receipt.items.indexOf(movingItem), category)
                setMovingItem(null)
              }}
            />
          </div>
        </div>
      )}
    </div>
  )
}

// 나눈 뒤 내 몫처럼 직접 고치지 않고 계산해서 보여 주는 금액.
function AmountTotal({ caption, total }: { caption: string; total: number }) {
  const display = total.toLocaleString('ko-KR')

  return (
    <div className="tx-amount amount-지출 tx-amount-total" style={{ fontSize: amountFontSize(display) }} aria-label={`${caption} ${formatWon(total)}`}>
      <span className="tx-amount-caption">{caption}</span>
      <span>{display}</span>
      <span className="tx-amount-unit">원</span>
    </div>
  )
}

function AmountHint({ text, amount }: { text: string; amount: number | null }) {
  if (text.trim() === '') return null
  if (amount === null) return <FieldHint tone="error">계산할 수 없는 식이에요</FieldHint>
  if (!/[+\-*/()]/.test(text.replace(/^-/, ''))) return null
  return <FieldHint tone="result">= {formatWon(amount)}</FieldHint>
}

type ShareStepperProps = {
  count: number
  isDisabled: boolean
  onChange: (count: number) => void
}

// 같이 낸 돈을 사람 수로 나눈다. 저장하는 금액은 결제 금액 그대로고, 통계에는 내 몫만 잡힌다.
function ShareStepper({ count, isDisabled, onChange }: ShareStepperProps) {
  return (
    <div className="tx-stepper tx-share" aria-label="나눠 낸 인원">
      <button type="button" className="tx-stepper-button" aria-label="인원 줄이기" disabled={isDisabled || count <= 1} onClick={() => onChange(count - 1)}>
        <MinusIcon size={14} weight="bold" />
      </button>
      <span className="tx-stepper-value">{count === 1 ? '혼자' : `${count}명`}</span>
      <button type="button" className="tx-stepper-button" aria-label="인원 늘리기" disabled={isDisabled} onClick={() => onChange(count + 1)}>
        <PlusIcon size={14} weight="bold" />
      </button>
    </div>
  )
}

type AmountInputProps = {
  text: string
  kind: Kind
  onChange: (text: string) => void
  autoFocus: boolean
  inputRef?: Ref<HTMLInputElement>
  // 나눠 낼 때 결제 금액을 작은 글씨로 고치는 칸.
  isCompact?: boolean
}

const AMOUNT_OPERATORS = [
  { label: '+', value: '+' },
  { label: '−', value: '-' },
  { label: '×', value: '*' },
  { label: '÷', value: '/' },
]

const toDisplayAmount = (text: string) => formatAmountText(text).replace(/\*/g, '×').replace(/\//g, '÷')

const fromDisplayAmount = (display: string) => display.replace(/,/g, '').replace(/×/g, '*').replace(/÷/g, '/').replace(/−/g, '-')

// 오른쪽 인원 버튼을 밀어내지 않도록, 천만 원대(10,000,000)까지는 한 줄에 들어가게 길수록 글자를 줄인다.
const amountFontSize = (display: string) => {
  if (display.length <= 7) return 40
  if (display.length <= 9) return 32
  if (display.length <= 10) return 28
  return 24
}

// 입력한 글자 폭만큼만 칸이 늘어나서 '원'이 숫자 바로 옆에 붙는다.
// 숫자 키패드에는 사칙연산 기호가 없어서, 입력 중에만 기호 버튼을 띄운다.
function AmountInput({ text, kind, onChange, autoFocus, inputRef, isCompact = false }: AmountInputProps) {
  const [isFocused, setIsFocused] = useState(false)
  const isPointerDown = useRef(false)
  const cancelPendingHide = useRef<(() => void) | null>(null)

  const display = toDisplayAmount(text)

  useEffect(() => {
    const press = () => (isPointerDown.current = true)
    const release = () => (isPointerDown.current = false)
    window.addEventListener('pointerdown', press, true)
    window.addEventListener('pointerup', release, true)
    window.addEventListener('pointercancel', release, true)
    return () => {
      window.removeEventListener('pointerdown', press, true)
      window.removeEventListener('pointerup', release, true)
      window.removeEventListener('pointercancel', release, true)
      cancelPendingHide.current?.()
    }
  }, [])

  const handleFocus = () => {
    cancelPendingHide.current?.()
    setIsFocused(true)
  }

  // 다른 버튼을 누르다가 포커스가 빠질 때 기호 줄이 바로 사라지면, 그 아래 버튼이 위로 밀려 탭이 빗나간다.
  // 손을 떼어 탭이 끝난 뒤에 숨긴다.
  const handleBlur = () => {
    if (!isPointerDown.current) return setIsFocused(false)
    const hide = () => {
      cancelPendingHide.current?.()
      setIsFocused(false)
    }
    window.addEventListener('click', hide)
    window.addEventListener('pointercancel', hide)
    cancelPendingHide.current = () => {
      window.removeEventListener('click', hide)
      window.removeEventListener('pointercancel', hide)
      cancelPendingHide.current = null
    }
  }

  return (
    <>
      <label className={`tx-amount amount-${kind}${isCompact ? ' is-compact' : ''}`} style={isCompact ? undefined : { fontSize: amountFontSize(display) }}>
        <span className="tx-amount-field">
          <span className="tx-amount-mirror" aria-hidden="true">
            {display || '0'}
          </span>
          <input
            ref={inputRef}
            aria-label={isCompact ? '결제 금액' : '금액'}
            inputMode="numeric"
            size={1}
            placeholder="0"
            value={display}
            onChange={event => onChange(fromDisplayAmount(event.target.value))}
            onFocus={handleFocus}
            onBlur={handleBlur}
            autoFocus={autoFocus}
          />
        </span>
        <span className="tx-amount-unit">원</span>
      </label>
      {isFocused && (
        <div className="tx-amount-operators">
          {AMOUNT_OPERATORS.map(operator => (
            <button
              key={operator.value}
              type="button"
              aria-label={`${operator.label} 넣기`}
              onPointerDown={event => event.preventDefault()}
              onClick={() => onChange(text + operator.value)}
            >
              {operator.label}
            </button>
          ))}
        </div>
      )}
    </>
  )
}

function PersonSegmented({ value, onChange }: { value: Person; onChange: (person: Person) => void }) {
  const personName = usePersonName()

  return (
    <div className="segmented tx-compact" role="radiogroup" aria-label="누가">
      {PEOPLE.map(person => (
        <button
          key={person}
          type="button"
          role="radio"
          aria-checked={person === value}
          className="segmented-option with-avatar"
          onClick={() => onChange(person)}
        >
          <PersonAvatar person={person} size={18} />
          {personName(person)}
        </button>
      ))}
    </div>
  )
}

export default EditPage
