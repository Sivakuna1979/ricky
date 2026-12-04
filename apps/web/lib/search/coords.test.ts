import { describe, it, expect } from 'vitest'
import { parseLatLng, isLocationPlaceholder, MY_LOCATION_LABEL } from '@/lib/search/coords'

describe('parseLatLng', () => {
  it('reads the exact text a phone search produced ("51.3603,-0.2940")', () => {
    expect(parseLatLng('51.3603,-0.2940')).toEqual({ lat: 51.3603, lng: -0.294 })
  })

  it('tolerates spaces and whole numbers', () => {
    expect(parseLatLng(' 51.5 , -0.1 ')).toEqual({ lat: 51.5, lng: -0.1 })
    expect(parseLatLng('51,0')).toEqual({ lat: 51, lng: 0 })
  })

  it('does not mistake postcodes or town names for coordinates', () => {
    for (const text of ['KT9 2AN', 'Chessington', 'M1', '', null, undefined, '51.36', '51.36,', 'a,b', '1,2,3']) {
      expect(parseLatLng(text as any), `"${text}"`).toBeNull()
    }
  })

  it('rejects numbers that cannot be a position on Earth', () => {
    expect(parseLatLng('91,0')).toBeNull()
    expect(parseLatLng('-91,0')).toBeNull()
    expect(parseLatLng('0,181')).toBeNull()
  })
})

describe('isLocationPlaceholder', () => {
  it('recognises the location label and raw coordinates', () => {
    expect(isLocationPlaceholder(MY_LOCATION_LABEL)).toBe(true)
    expect(isLocationPlaceholder('  my LOCATION ')).toBe(true)
    expect(isLocationPlaceholder('51.3603,-0.2940')).toBe(true)
  })

  it('treats real place text as a place', () => {
    expect(isLocationPlaceholder('KT9 2AN')).toBe(false)
    expect(isLocationPlaceholder('Chessington')).toBe(false)
    expect(isLocationPlaceholder('')).toBe(false)
  })
})
