import { describe, it, expect } from 'vitest'
import { toPublicPlace, selectPublicPlaces, matchFoodTaxiSlug, boundingBox, validCoords, milesBetween, PUBLIC_PLACE_LIMIT, PUBLIC_PLACE_COLUMNS } from '@/lib/places/publicPlaces'

const origin = { lat: 51.3603, lng: -0.294 }
const storedRow = {
  id: 'internal-uuid',
  google_place_id: 'ChIJ123',
  name: 'Chessington Chippy',
  address: '1 High St, Chessington KT9 1AA',
  postcode: 'KT9 1AA',
  lat: 51.361,
  lng: -0.295,
  business_type: 'fish_and_chips',
  rating: 4.4,
  claimed_at: null,
  // private outreach data that lives in the same table
  email: 'owner@example.com',
  phone: '07700900000',
  website: 'https://example.com',
  invitation_token: 'secret-token',
  invited_at: '2026-01-01',
  notes: 'spoke to owner, not interested',
  status: 'discovered',
}

describe('toPublicPlace — what a visitor is allowed to see', () => {
  it('returns only the public fields, never private outreach data', () => {
    const p = toPublicPlace(storedRow, origin)!
    expect(Object.keys(p).sort()).toEqual([
      'address', 'claimed', 'distance_miles', 'food_type', 'foodtaxi_slug', 'lat', 'lng', 'name',
      'open_now', 'place_id', 'postcode', 'rating', 'source', 'total_ratings',
    ])
    const text = JSON.stringify(p)
    for (const secret of ['owner@example.com', '07700900000', 'secret-token', 'not interested', 'internal-uuid', 'example.com']) {
      expect(text, secret).not.toContain(secret)
    }
  })

  it('the database query itself never asks for private columns', () => {
    for (const col of ['email', 'phone', 'invitation_token', 'notes', 'website', '*']) {
      expect(PUBLIC_PLACE_COLUMNS.split(',').map(c => c.trim())).not.toContain(col)
    }
  })

  it('never claims a business is open or closed from stored data', () => {
    expect(toPublicPlace({ ...storedRow, open_now: true }, origin)!.open_now).toBeNull()
  })

  it('drops rows that cannot be placed on a map', () => {
    expect(toPublicPlace({ ...storedRow, lat: null }, origin)).toBeNull()
    expect(toPublicPlace({ ...storedRow, lng: 999 }, origin)).toBeNull()
    expect(toPublicPlace({ ...storedRow, google_place_id: null }, origin)).toBeNull()
    expect(toPublicPlace({ ...storedRow, name: '' }, origin)).toBeNull()
    expect(toPublicPlace(null, origin)).toBeNull()
  })

  it('marks a claimed listing without exposing when it was claimed', () => {
    const p = toPublicPlace({ ...storedRow, claimed_at: '2026-02-03T10:00:00Z' }, origin)!
    expect(p.claimed).toBe(true)
    expect(JSON.stringify(p)).not.toContain('2026-02-03')
  })
})

describe('selectPublicPlaces', () => {
  it('keeps only places inside the search ring, nearest first', () => {
    const rows = [
      { ...storedRow, google_place_id: 'far', lat: 52.5, lng: -1.9 },       // Birmingham
      { ...storedRow, google_place_id: 'near2', lat: 51.38, lng: -0.30 },
      { ...storedRow, google_place_id: 'near1', lat: 51.361, lng: -0.295 },
    ]
    expect(selectPublicPlaces(rows, origin, 5).map(p => p.place_id)).toEqual(['near1', 'near2'])
  })

  it('shows a business once even if it was saved twice', () => {
    expect(selectPublicPlaces([storedRow, { ...storedRow }], origin, 5)).toHaveLength(1)
  })

  it('caps how many are returned', () => {
    const rows = Array.from({ length: PUBLIC_PLACE_LIMIT + 40 }, (_, i) => ({ ...storedRow, google_place_id: `p${i}` }))
    expect(selectPublicPlaces(rows, origin, 5)).toHaveLength(PUBLIC_PLACE_LIMIT)
  })

  it('tags a listing that is already a FoodTaxi business (by name, never by shared postcode)', () => {
    const registered = [{ slug: 'howe-and-co-fish-and-chips', name: 'Howe and Co Fish and Chips', postcode: 'KT9 2AN' }]
    const rows = [
      { ...storedRow, google_place_id: 'a', name: 'Howe & Co Fish and Chips Van 45', postcode: null },
      { ...storedRow, google_place_id: 'b', name: 'Gilders Fish Place', postcode: 'KT9 2AN' }, // next door, same postcode
      { ...storedRow, google_place_id: 'c' },
    ]
    const out = selectPublicPlaces(rows, origin, 5, registered)
    expect(out.find(p => p.place_id === 'a')!.foodtaxi_slug).toBe('howe-and-co-fish-and-chips')
    expect(out.find(p => p.place_id === 'b')!.foodtaxi_slug).toBeNull()
    expect(out.find(p => p.place_id === 'c')!.foodtaxi_slug).toBeNull()
  })
})

describe('matchFoodTaxiSlug', () => {
  it('does not match on short or unrelated names', () => {
    const registered = [{ slug: 'joes', name: 'Joes', postcode: null }]
    expect(matchFoodTaxiSlug({ name: 'Joes Kebab House', postcode: null }, registered)).toBeNull()
    expect(matchFoodTaxiSlug({ name: 'Pizza Palace', postcode: 'M1 1AA' }, [{ slug: 'x', name: 'Burger Barn Ltd', postcode: 'KT9 2AN' }])).toBeNull()
  })
})

describe('geometry helpers', () => {
  it('validates coordinates', () => {
    expect(validCoords(51.36, -0.29)).toBe(true)
    expect(validCoords(NaN, 0)).toBe(false)
    expect(validCoords(91, 0)).toBe(false)
    expect(validCoords(0, -181)).toBe(false)
  })

  it('the bounding box always contains the whole search circle', () => {
    const box = boundingBox(origin.lat, origin.lng, 5)
    for (const [lat, lng] of [[box.latMax, origin.lng], [box.latMin, origin.lng], [origin.lat, box.lngMax], [origin.lat, box.lngMin]]) {
      expect(milesBetween(origin.lat, origin.lng, lat, lng)).toBeGreaterThanOrEqual(4.95)
    }
  })
})
