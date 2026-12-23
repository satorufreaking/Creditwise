const inrWhole = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  maximumFractionDigits: 0,
})

const inrWithPaise = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
})

/**
 * Formats an amount consistently in INR (₹).
 * Whole numbers render with zero decimals (e.g. ₹50,000); legacy fractional
 * stored values retain two decimals so paise are never silently hidden.
 */
export const formatINR = (amount) => {
  const num = Number(amount)
  if (!Number.isFinite(num)) return '₹0'
  return Number.isInteger(num) ? inrWhole.format(num) : inrWithPaise.format(num)
}

export const isWholeRupeeString = (value) => /^\d+$/.test(String(value ?? '').trim())

export const hasFractionalPart = (value) =>
  typeof value === 'number' && Number.isFinite(value) && !Number.isInteger(value)

/**
 * Prevents typing decimals, signs, scientific notation, letters, or symbols
 * in whole-rupee and whole-count inputs while keeping navigation & shortcuts.
 */
export const blockNonDigitKeys = (event) => {
  if (event.ctrlKey || event.metaKey || event.altKey) return
  if (event.key.length === 1 && !/^\d$/.test(event.key)) {
    event.preventDefault()
  }
}

/**
 * Accepts only empty strings or ASCII digits. Returns null to reject invalid
 * pastes/inputs (never silently converting "12.50" into "1250").
 * Allows deleting characters when editing an existing legacy fractional value.
 */
export const filterWholeDigitChange = (nextValue, currentValue = '') => {
  const next = String(nextValue ?? '')
  const curr = String(currentValue ?? '')
  if (next === '' || /^\d+$/.test(next)) return next
  if (curr.includes('.') && next.length < curr.length) return next
  return null
}

/**
 * Rejects non-digit pasted content so decimals/negatives/letters cannot sneak in.
 */
export const blockNonDigitPaste = (event) => {
  const pasted = event.clipboardData?.getData('text') ?? ''
  if (pasted && !/^\d+$/.test(pasted.trim())) {
    event.preventDefault()
  }
}
