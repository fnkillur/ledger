import type { Category } from './types'

export type CategoryGroup = { label: string; categories: Category[] }

const OTHER = '기타'

const GROUPS: [string, string[]][] = [
  ['먹는 것', ['식재료', '외식', '배달', '카페·간식', '과자·아이스크림', '과자', '원두', '술·유흥']],
  ['생활·쇼핑', ['편의점·마트·잡화', '생활', '쇼핑', '미용', '의료·건강·피트니스']],
  ['여가·배움', ['취미·여가', '여행·숙박', '교육']],
  ['사람', ['선물', '축의금·조의금', '부모님용돈', '모임계']],
  ['고정·금융', ['주거·통신', '교통·자동차', '보험·세금·기타금융', '카드대금', '저축·투자']],
  ['번 돈', ['월급', '상여(출장포함)', '배당금', '은행이자지원']],
  ['돌려받은 돈', ['연말정산', '보험금환급', 'K패스환급', '인터넷환급', '정산']],
]

// 비슷한 카테고리끼리 묶어 보여 준다. 시트에서 새로 만든 카테고리는 묶음을 몰라 기타에 시트 순서대로 둔다.
export const groupCategories = (categories: Category[]): CategoryGroup[] => {
  const byName = new Map(categories.map(category => [category.name, category]))
  const grouped = new Set(GROUPS.flatMap(([, names]) => names))

  return [
    ...GROUPS.map(([label, names]) => ({ label, categories: names.flatMap(name => byName.get(name) ?? []) })),
    { label: OTHER, categories: categories.filter(category => !grouped.has(category.name)) },
  ].filter(group => group.categories.length > 0)
}
