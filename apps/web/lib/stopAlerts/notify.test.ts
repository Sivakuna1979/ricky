import { describe, it, expect } from 'vitest'
import { alertTarget, alertText } from './notify'

const st = (id: string, sequence: number, status = 'pending') => ({ id, sequence, status, van_schedule_id: 'sch-' + id, location_name: id })
describe('stop alerts', () => {
  it('arriving alerts that stop', () => {
    expect(alertTarget([st('a', 0, 'arrived'), st('b', 1)], { id: 'a', status: 'arrived' })).toMatchObject({ stop: { id: 'a' }, event: 'arrived' })
  })
  it('leaving a stop tells the next stop the van is on the way', () => {
    expect(alertTarget([st('a', 0, 'departed'), st('b', 1)], { id: 'a', status: 'departed' })).toMatchObject({ stop: { id: 'b' }, event: 'next' })
  })
  it('skips over skipped stops', () => {
    expect(alertTarget([st('a', 0, 'departed'), st('b', 1, 'skipped'), st('c', 2)], { id: 'a', status: 'departed' })).toMatchObject({ stop: { id: 'c' } })
  })
  it('no "on the way" when the van is already at the next stop', () => {
    expect(alertTarget([st('a', 0, 'departed'), st('b', 1, 'arrived'), st('c', 2)], { id: 'a', status: 'departed' })).toBeNull()
  })
  it('last stop leaving alerts nobody', () => {
    expect(alertTarget([st('a', 0, 'departed')], { id: 'a', status: 'departed' })).toBeNull()
  })
  it('skipped stop is told', () => {
    expect(alertTarget([st('a', 0, 'skipped')], { id: 'a', status: 'skipped' })).toMatchObject({ event: 'skipped' })
  })
  it('wording', () => {
    expect(alertText('next', { vanName: 'Howe and Co', stopName: 'Little Dippers', arrive: '16:30:00' }).body).toContain('due about 16:30')
    expect(alertText('arrived', { vanName: 'Howe and Co', stopName: 'Little Dippers', depart: '16:45' }).body).toContain('until 16:45')
  })
})
