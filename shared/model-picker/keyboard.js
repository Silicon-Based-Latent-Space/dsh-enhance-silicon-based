export const isComposing = (event) => event.nativeEvent?.isComposing || event.isComposing || event.keyCode === 229

/** Range inputs advance one advertised level even though pointer drags allow fractions. */
export function stepEffort(event, nearestIndex, effortMax, commitEffort) {
  const keys = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown']
  if (!keys.includes(event.key) || isComposing(event)) return
  event.preventDefault()
  event.stopPropagation()
  let next = nearestIndex
  if (event.key === 'ArrowLeft' || event.key === 'ArrowDown' || event.key === 'PageDown') next -= 1
  else if (event.key === 'ArrowRight' || event.key === 'ArrowUp' || event.key === 'PageUp') next += 1
  else if (event.key === 'Home') next = 0
  else if (event.key === 'End') next = effortMax
  commitEffort(Math.max(0, Math.min(effortMax, next)))
}
