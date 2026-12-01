import { useState } from 'react'
import { orderByRecent } from '../domain/categoryOrder'
import type { Category } from '../domain/types'
import CategoryIcon from './CategoryIcon'

const COLLAPSED_COUNT = 8

type CategoryChipsProps = {
  categories: Category[]
  recent?: string[]
  value: string
  onChange: (category: string) => void
  isInitiallyExpanded?: boolean
  iconSize?: number
}

function CategoryChips({ categories, recent = [], value, onChange, isInitiallyExpanded = false, iconSize = 16 }: CategoryChipsProps) {
  const [isExpanded, setIsExpanded] = useState(isInitiallyExpanded)

  const ordered = orderByRecent(categories, recent)
  const visible = isExpanded ? ordered : ordered.slice(0, COLLAPSED_COUNT)
  const hiddenSelected = !isExpanded && value && !visible.some(category => category.name === value)
  const shown = hiddenSelected ? [...visible.slice(0, COLLAPSED_COUNT - 1), ...ordered.filter(category => category.name === value)] : visible

  return (
    <div className="category-chips" role="radiogroup" aria-label="카테고리">
      {shown.map(category => (
        <button key={category.name} type="button" role="radio" aria-checked={category.name === value} className="category-chip" onClick={() => onChange(category.name)}>
          <CategoryIcon name={category.name} emoji={category.icon} size={iconSize} />
          {category.name}
        </button>
      ))}
      {!isInitiallyExpanded && ordered.length > COLLAPSED_COUNT && (
        <button type="button" className="category-chip is-more" onClick={() => setIsExpanded(!isExpanded)}>
          {isExpanded ? '접기' : `+${ordered.length - shown.length}`}
        </button>
      )}
    </div>
  )
}

export default CategoryChips
