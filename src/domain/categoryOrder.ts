import type { Category } from './types'

// 최근에 쓴 카테고리 4개를 앞에 두고, 나머지는 시트에 적힌 순서대로 둔다.
export const orderByRecent = (categories: Category[], recent: string[]) => {
  const recentSet = new Set(recent.slice(0, 4))
  return [...recent.slice(0, 4).flatMap(name => categories.filter(category => category.name === name)), ...categories.filter(category => !recentSet.has(category.name))]
}
