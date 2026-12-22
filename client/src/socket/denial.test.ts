import { describe, expect, it } from 'vitest'
import { isCredentialsRejection } from './denial'

describe('isCredentialsRejection', () => {
  it('is true only for a credentials rejection', () => {
    expect(isCredentialsRejection({ reason: 'credentials' })).toBe(true)
  })

  it('is false for rate limit or busy, which carry no details', () => {
    expect(isCredentialsRejection(undefined)).toBe(false)
    expect(isCredentialsRejection(null)).toBe(false)
    expect(isCredentialsRejection({ reason: 'other' })).toBe(false)
  })
})
