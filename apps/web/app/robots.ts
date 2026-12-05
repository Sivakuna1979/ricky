import { MetadataRoute } from 'next'

// NEXT_PUBLIC_APP_URL is set with a trailing slash, which gave "https://thefoodtaxi.com//search".
const SITE_URL = (process.env.NEXT_PUBLIC_APP_URL ?? 'https://www.thefoodtaxi.com').replace(/\/+$/, '')

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      // J64 — /order, /receipt and /feedback are per-order pages carrying
      // personal detail (name/phone/items/total), trusted only on an
      // unguessable id — never meant to be crawled/indexed.
      { userAgent: '*', allow: '/', disallow: ['/dashboard', '/api', '/admin', '/account', '/order', '/receipt', '/feedback'] },
    ],
    sitemap: `${SITE_URL}/sitemap.xml`,
  }
}
