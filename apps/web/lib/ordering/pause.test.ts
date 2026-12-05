import { describe, it, expect } from 'vitest'
import { orderingPause, acceptsOnline, pausedMessage, RESUME_KEY } from './pause'

const now = new Date('2026-12-05T18:00:00Z')
describe('busy pause', () => {
  it('a normal van is open', () => {
    expect(orderingPause({ accepts_online_orders: true }, now).paused).toBe(false)
    expect(acceptsOnline({ accepts_online_orders: true, is_active: true }, now)).toBe(true)
  })
  it('paused until turned back on', () => {
    const s = orderingPause({ accepts_online_orders: false, brand: {} }, now)
    expect(s).toEqual({ paused: true, resumeAt: null })
    expect(pausedMessage(s)).toMatch(/paused for now/)
  })
  it('a timed pause is paused before its time and open after', () => {
    const van = { accepts_online_orders: false, is_active: true, brand: { [RESUME_KEY]: '2026-12-05T18:30:00Z' } }
    expect(orderingPause(van, now).paused).toBe(true)
    expect(pausedMessage(orderingPause(van, now))).toMatch(/until 18:30/)
    const later = new Date('2026-12-05T18:31:00Z')
    expect(orderingPause(van, later)).toMatchObject({ paused: false, expired: true })
    expect(acceptsOnline(van, later)).toBe(true)
  })
  it('an inactive van never takes online orders', () => {
    expect(acceptsOnline({ accepts_online_orders: true, is_active: false }, now)).toBe(false)
  })
})
