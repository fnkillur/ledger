import { describe, expect, it } from 'vitest'
import { groupCategories } from './categoryGroups'
import { DEFAULT_CATEGORIES } from './defaultCategories'
import type { Category } from './types'

const custom = (name: string): Category => ({ kind: '지출', name, order: 99, excluded: false, fixed: false, icon: '', personal: false })

describe('groupCategories', () => {
  it('비슷한 카테고리를 한 묶음에 정해 둔 순서로 둔다', () => {
    const groups = groupCategories(DEFAULT_CATEGORIES.filter(category => category.kind === '지출'))

    expect(groups.map(group => group.label)).toEqual(['먹는 것', '생활·쇼핑', '여가·배움', '사람', '고정·금융', '기타'])
    expect(groups[0].categories.map(category => category.name)).toEqual(['식재료', '외식', '배달', '카페·간식', '과자·아이스크림', '원두', '술·유흥'])
  })

  it('기본 카테고리는 카테고리 없음 말고 모두 묶음이 있다', () => {
    const other = groupCategories(DEFAULT_CATEGORIES).find(group => group.label === '기타')

    expect(other?.categories.map(category => category.name)).toEqual(['카테고리 없음'])
  })

  it('모르는 카테고리는 기타에 받은 순서대로 두고, 빈 묶음은 뺀다', () => {
    const groups = groupCategories([custom('반려동물'), custom('외식'), custom('구독')])

    expect(groups.map(group => group.label)).toEqual(['먹는 것', '기타'])
    expect(groups[1].categories.map(category => category.name)).toEqual(['반려동물', '구독'])
  })
})
