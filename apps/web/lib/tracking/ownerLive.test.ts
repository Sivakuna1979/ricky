import { describe, it, expect } from 'vitest'
import { ownerIsLive } from './visibility'

describe('GO LIVE on the owner phone', () => {
  const phoneFix = { driver_id: 'user-1' }
  it('live + phone position = show', () => expect(ownerIsLive({ tracking_status: 'live' }, phoneFix)).toBe(true))
  it('STOP pressed = hide', () => expect(ownerIsLive({ tracking_status: 'offline' }, phoneFix)).toBe(false))
  it('a tracker box (no driver) follows the timetable instead', () => expect(ownerIsLive({ tracking_status: 'live' }, { driver_id: null })).toBe(false))
  it('"never show" always wins', () => expect(ownerIsLive({ tracking_status: 'live', tracking_visibility: 'hidden' }, phoneFix)).toBe(false))
  it('no position yet = nothing to show', () => expect(ownerIsLive({ tracking_status: 'live' }, null)).toBe(false))
})
