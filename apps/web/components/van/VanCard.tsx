// @ts-nocheck
import Link from 'next/link'
import { VAN_TYPES } from '@/lib/utils/constants'

// Inline styles (the app has no Tailwind build, so class names did nothing here).
// Links to the BUSINESS page — /van/<business slug> — which is what the public van
// page looks up; the van's own slug led to "Van not found".
interface VanCardProps {
  van: any
}

const EMOJI: Record<string, string> = {
  fish_and_chips: '🐟', burger: '🍔', coffee: '☕', ice_cream: '🍦', pizza: '🍕',
  dessert: '🍰', street_food: '🌮', catering_trailer: '🚚', kebab: '🥙', bakery: '🥖', other: '🚐',
}

export function VanCard({ van }: VanCardProps) {
  const biz = van.businesses ?? {}
  if (!biz.slug) return null
  const ratings = (van.reviews ?? []).map((r: any) => Number(r.rating)).filter((n: number) => n > 0)
  const avg = ratings.length ? (ratings.reduce((a: number, b: number) => a + b, 0) / ratings.length).toFixed(1) : null
  const typeLabel = VAN_TYPES.find((t: any) => t.value === van.van_type)?.label ?? 'Food van'
  const logo = (van.brand?.logo && !String(van.brand.logo).startsWith('data:')) ? van.brand.logo : `/api/van-logo/${biz.slug}`

  return (
    <Link href={`/van/${biz.slug}`} style={{ textDecoration: 'none', color: 'inherit', display: 'block' }}>
      <div style={{ background: '#0d1427', border: '1px solid #1e2a45', borderRadius: 16, padding: 14, display: 'flex', gap: 12, alignItems: 'center', minWidth: 0 }}>
        <div style={{ width: 56, height: 56, borderRadius: 12, overflow: 'hidden', flexShrink: 0, background: '#111a33', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 28 }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={logo} alt="" width={56} height={56} style={{ width: 56, height: 56, objectFit: 'cover' }} />
        </div>
        <div style={{ minWidth: 0, flex: 1 }}>
          <div style={{ color: '#fff', fontWeight: 800, fontSize: 15, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{biz.name ?? van.name}</div>
          <div style={{ color: '#9ca3af', fontSize: 12, marginTop: 2 }}>
            {EMOJI[van.van_type] ?? '🚐'} {typeLabel}{biz.city ? ` · ${biz.city}` : ''}
          </div>
          {(avg || biz.food_hygiene_rating != null) && (
            <div style={{ color: '#fbbf24', fontSize: 12, marginTop: 4, fontWeight: 700 }}>
              {avg ? `⭐ ${avg}` : ''}{avg && biz.food_hygiene_rating != null ? ' · ' : ''}{biz.food_hygiene_rating != null ? `Hygiene ${biz.food_hygiene_rating}/5` : ''}
            </div>
          )}
        </div>
        <span style={{ color: '#f97316', fontWeight: 800, fontSize: 18, flexShrink: 0 }}>›</span>
      </div>
    </Link>
  )
}
