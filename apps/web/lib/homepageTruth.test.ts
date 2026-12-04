import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import { join } from 'path'

// The homepage once carried invented usage figures, made-up vans and three
// fabricated testimonials. Fake reviews and false claims are a legal risk and
// lose a van owner's trust the moment they notice. This keeps them from
// creeping back in: anything on the homepage that reads as a fact about
// FoodTaxi's size or customers has to come from real data.
const homepage = readFileSync(join(process.cwd(), 'app/(public)/page.tsx'), 'utf8')
const footer = readFileSync(join(process.cwd(), 'components/layout/Footer.tsx'), 'utf8')

describe('homepage claims', () => {
  it.each([
    '2,400', '1,200+', '18,500', '180K', '247 vans', '340%', '4.9 / 5',
    'Dave Thornton', 'Sarah Mitchell', 'Raj Patel', "Smith's Fish & Chips", 'Blue Sky Burgers',
    'Loved by Van Owners',
  ])('does not contain the invented claim "%s"', (claim) => {
    expect(homepage).not.toContain(claim)
  })

  it('has no hand-written testimonials or sample vans', () => {
    expect(homepage).not.toMatch(/const TESTIMONIALS\s*=/)
    expect(homepage).not.toMatch(/const VANS\s*=/)
  })

  it('does not call itself the leading platform', () => {
    expect(footer).not.toMatch(/leading platform/i)
  })
})
