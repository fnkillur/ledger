import { groupCategories } from '../domain/categoryGroups'
import type { Category } from '../domain/types'
import CategoryIcon from './CategoryIcon'

type CategoryChipsProps = {
  categories: Category[]
  value: string
  onChange: (category: string) => void
  iconSize?: number
}

function CategoryChips({ categories, value, onChange, iconSize = 16 }: CategoryChipsProps) {
  const groups = groupCategories(categories)

  return (
    <div className="category-groups" role="radiogroup" aria-label="카테고리">
      {groups.map(group => (
        <section key={group.label} className="category-group">
          {groups.length > 1 && <h3 className="category-group-label">{group.label}</h3>}
          <div className="category-chips">
            {group.categories.map(category => (
              <button key={category.name} type="button" role="radio" aria-checked={category.name === value} className="category-chip" onClick={() => onChange(category.name)}>
                <CategoryIcon name={category.name} emoji={category.icon} size={iconSize} />
                {category.name}
              </button>
            ))}
          </div>
        </section>
      ))}
    </div>
  )
}

export default CategoryChips
