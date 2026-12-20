// Selectable avatar presets derived from the project's metallic logo
// (scripts/generate-avatars.mjs): recolor + sheen/bounce retune per variant.
import silver from '../assets/avatars/silver.svg'
import gold from '../assets/avatars/gold.svg'
import copper from '../assets/avatars/copper.svg'
import titanium from '../assets/avatars/titanium.svg'
import graphite from '../assets/avatars/graphite.svg'

export const AVATARS = [
  { id: 'silver', src: silver },
  { id: 'gold', src: gold },
  { id: 'copper', src: copper },
  { id: 'titanium', src: titanium },
  { id: 'graphite', src: graphite },
]

// The designated default avatar: the project's original silver whale.
export const DEFAULT_AVATAR_ID = 'silver'

export function resolveAvatar(id) {
  return (AVATARS.find(a => a.id === id) ?? AVATARS[0]).src
}
