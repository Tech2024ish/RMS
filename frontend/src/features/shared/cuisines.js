import { translate } from '../../i18n/runtime'

/**
 * Cuisines a guest can pick as favourites (welcome step and profile). [value, icon]
 * The value is what is saved and matched against restaurants, so it stays English;
 * cuisineLabel() shows it in the interface language.
 */
export const CUISINES = [
  ['Mediterranean', 'leaf'],
  ['Asian', 'fish'],
  ['Indian', 'flame'],
  ['Pizza', 'utensils'],
  ['Japanese', 'fish'],
  ['Steakhouse', 'flame'],
  ['Burgers', 'utensils'],
  ['Healthy', 'leaf'],
  ['Coffee & brunch', 'coffee'],
]

/** "Coffee & brunch" → "Café et brunch"; unknown cuisines (typed by restaurants) are shown as written. */
export function cuisineLabel(value) {
  const key = `labels.cuisine.${value}`
  const label = translate(key)
  return label === key ? value : label
}
