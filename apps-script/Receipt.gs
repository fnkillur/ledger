// 영수증 사진을 Gemini로 읽어 품목별 금액과 카테고리를 돌려준다. 키는 Secret.gs의 GEMINI_API_KEY.
const GEMINI_API = 'https://generativelanguage.googleapis.com/v1beta'
// flash 모델은 몰리면 몇 분씩 걸리거나 503으로 거절해서, 몇 초 안에 읽는 lite 모델부터 쓴다.
const GEMINI_MODELS = ['gemini-3.5-flash-lite', 'gemini-flash-lite-latest', 'gemini-3.5-flash']
// 모델이 붐비거나 한도를 넘겼다는 응답이라, 다음 모델로 넘어가 본다.
const GEMINI_RETRYABLE_CODES = [429, 500, 503, 504]

function analyzeReceipt_(body) {
  if (typeof GEMINI_API_KEY === 'undefined') throw new Error('영수증 분석 키가 설정되지 않았어요.')
  const images = (body.images || [body.image]).map(image => String(image || '')).filter(Boolean)
  if (images.length === 0) throw new Error('영수증 사진이 없어요.')
  const categories = (body.categories || []).map(String).filter(Boolean)
  if (categories.length === 0) throw new Error('카테고리 목록이 없어요.')

  const isMultiple = images.length > 1
  const prompt = isMultiple ? [receiptPrompt_(categories), multiplePhotosPrompt_(images.length)].join('\n') : receiptPrompt_(categories)
  const schema = isMultiple ? receiptsSchema_(categories) : receiptSchema_(categories)

  const request = (model, thinking) =>
    UrlFetchApp.fetch(`${GEMINI_API}/models/${model}:generateContent`, {
      method: 'post',
      contentType: 'application/json',
      headers: { 'x-goog-api-key': GEMINI_API_KEY },
      muteHttpExceptions: true,
      payload: JSON.stringify({
        contents: [{ parts: [...images.map(data => ({ inline_data: { mime_type: body.mimeType || 'image/jpeg', data } })), { text: prompt }] }],
        generationConfig: { temperature: 0, responseMimeType: 'application/json', responseSchema: schema, ...thinking },
      }),
    })
  // 기본값으로 두면 오래 생각하느라 느려져서, 생각을 줄인다. 모델이 그 설정을 모르면 설정 없이 한 번 더 보낸다.
  const requestModel = model => {
    const response = request(model, { thinkingConfig: { thinkingLevel: 'low' } })
    return response.getResponseCode() === 400 ? request(model, {}) : response
  }
  let response
  for (const model of geminiModels_()) {
    response = requestModel(model)
    if (!GEMINI_RETRYABLE_CODES.includes(response.getResponseCode())) break
  }
  if (response.getResponseCode() !== 200) throw new Error(`영수증을 읽지 못했어요. (${geminiErrorOf_(response)})`)

  const result = JSON.parse(response.getContentText())
  const text = result.candidates && result.candidates[0] && result.candidates[0].content.parts.map(part => part.text || '').join('')
  if (!text) throw new Error('영수증에서 품목을 찾지 못했어요.')
  const parsed = JSON.parse(text)
  const receipts = (isMultiple ? parsed.receipts || [] : [parsed]).map(receipt => toReceipt_(receipt, categories)).filter(receipt => receipt.items.length > 0)
  if (receipts.length === 0) throw new Error('영수증에서 품목을 찾지 못했어요.')
  // 사진을 한 장만 보내는 화면은 receipt를 읽는다.
  return { receipt: receipts[0], receipts }
}

function toReceipt_(receipt, categories) {
  const items = (receipt.items || [])
    .map(item => ({
      name: String(item.name || '').trim(),
      amount: Math.round(Number(item.amount) || 0),
      quantity: Math.max(1, Math.round(Number(item.quantity) || 1)),
      category: String(item.category || ''),
    }))
    .filter(item => item.name && item.amount !== 0)
    .map(item => (categories.includes(item.category) ? item : { ...item, category: categories[0] }))
  return { merchant: String(receipt.merchant || '').trim(), total: Math.round(Number(receipt.total) || 0), paidAt: String(receipt.paidAt || '').trim(), items }
}

// 실행 기록에서는 웹 앱 로그를 볼 수 없어서, 앱 화면에 이유를 짧게 보여준다. 키는 응답에 들어 있지 않다.
function geminiErrorOf_(response) {
  const code = response.getResponseCode()
  try {
    const error = JSON.parse(response.getContentText()).error || {}
    return `${code} ${error.status || ''} ${String(error.message || '').slice(0, 160)}`.trim()
  } catch (parseError) {
    return String(code)
  }
}

function receiptPrompt_(categories) {
  return [
    '한국 영수증 사진이에요. 산 품목마다 이름과 실제로 낸 금액(원, 정수)을 뽑고, 아래 카테고리 중 하나로 분류해 주세요.',
    `카테고리: ${categories.join(', ')}`,
    '- 식재료: 집에서 요리하거나 데워 먹는 재료 (채소, 과일, 고기, 생선, 우유, 계란, 쌀, 양념, 라면, 즉석밥, 냉동식품)',
    '- 외식: 사서 바로 먹는 먹거리 (삼각김밥, 도시락, 샌드위치, 음료, 즉석식품)',
    '- 생활: 휴지, 세제, 위생용품, 주방·욕실 소모품 같은 생활용품',
    '- 위 셋에 안 맞으면 목록의 다른 카테고리, 그래도 애매하면 편의점·마트·잡화',
    '할인 줄은 따로 품목으로 만들지 말고 해당 품목 금액에서 빼 주세요. 어느 품목 할인인지 모르면 가장 비싼 품목에서 빼요.',
    'quantity는 그 줄의 수량(개수)이에요. 수량이 안 적혀 있거나 무게로 판 품목이면 1로 둬요. amount는 수량만큼 산 그 줄의 금액이에요.',
    'merchant는 가게 이름, total은 카드로 실제 결제한 합계예요. 품목 이름은 영수증에 적힌 그대로 짧게 써 주세요.',
    'paidAt은 영수증에 찍힌 결제 일시를 YYYY-MM-DDTHH:mm(24시간)으로, 시각이 없으면 YYYY-MM-DD로 써 주세요. 날짜가 안 보이면 빈 문자열로 둬요.',
  ].join('\n')
}

// 긴 영수증을 나눠 찍으면 겹쳐 찍힌 줄이 두 번 더해지므로, 사진을 함께 보고 영수증 단위로 묶게 한다.
function multiplePhotosPrompt_(count) {
  return [
    `사진이 ${count}장이에요. 긴 영수증 한 장을 여러 번 나눠 찍은 사진이 섞여 있을 수 있어요. receipts에는 사진이 아니라 실제 영수증마다 하나씩 넣어 주세요.`,
    '- 품목 번호나 품목이 이어지거나, 한 사진의 아래쪽 줄이 다른 사진의 위쪽 줄과 겹치면 같은 영수증이에요. 가게 이름·날짜·합계가 한 사진에만 있어도 하나로 합쳐요.',
    '- 같은 영수증을 합칠 때 겹쳐 찍힌 줄은 한 번만 넣어요. 사진 끝에서 잘린 품목은 다른 사진에서 온전한 줄을 찾아 써요.',
    '- 한 영수증 안에 따로 찍힌 같은 상품 두 줄(품목 번호가 다름)은 실제로 두 번 산 것이라 둘 다 넣어요.',
    '- 가게, 결제 일시, 합계가 서로 다른 영수증은 합치지 말고 따로 넣어요.',
    '- total은 그 영수증에 적힌 합계를 그대로 쓰고, 어느 사진에도 합계가 안 보이면 0으로 둬요.',
  ].join('\n')
}

function receiptsSchema_(categories) {
  return { type: 'OBJECT', properties: { receipts: { type: 'ARRAY', items: receiptSchema_(categories) } }, required: ['receipts'] }
}

function receiptSchema_(categories) {
  return {
    type: 'OBJECT',
    properties: {
      merchant: { type: 'STRING' },
      total: { type: 'INTEGER' },
      paidAt: { type: 'STRING' },
      items: {
        type: 'ARRAY',
        items: {
          type: 'OBJECT',
          properties: { name: { type: 'STRING' }, amount: { type: 'INTEGER' }, quantity: { type: 'INTEGER' }, category: { type: 'STRING', enum: categories } },
          required: ['name', 'amount', 'quantity', 'category'],
        },
      },
    },
    required: ['merchant', 'total', 'items'],
  }
}

// GEMINI_MODELS 중 이 키로 쓸 수 있는 모델만 순서대로 골라 하루 동안 기억한다.
function geminiModels_() {
  const cache = CacheService.getScriptCache()
  const cached = cache.get('GEMINI_RECEIPT_MODELS')
  if (cached) return JSON.parse(cached)
  const response = UrlFetchApp.fetch(`${GEMINI_API}/models?pageSize=200`, { headers: { 'x-goog-api-key': GEMINI_API_KEY }, muteHttpExceptions: true })
  if (response.getResponseCode() !== 200) return GEMINI_MODELS
  const available = (JSON.parse(response.getContentText()).models || []).map(model => String(model.name).replace(/^models\//, ''))
  const models = GEMINI_MODELS.filter(name => available.includes(name))
  if (models.length === 0) return GEMINI_MODELS
  cache.put('GEMINI_RECEIPT_MODELS', JSON.stringify(models), 24 * 60 * 60)
  return models
}

// 편집기에서 실행해 키가 동작하는지, 어떤 모델을 어떤 순서로 쓰는지 확인한다.
function checkGemini() {
  CacheService.getScriptCache().remove('GEMINI_RECEIPT_MODELS')
  Logger.log('사용할 모델: %s', geminiModels_().join(' → '))
}
