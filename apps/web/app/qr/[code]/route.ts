// @ts-nocheck
import { NextRequest } from 'next/server'
import { handleQrScan } from '@/lib/qrRedirect'

// The address encoded in every FoodTaxi QR code: <site>/qr/<code>.
// This route was missing, so every printed QR code gave a 404.
export async function GET(req: NextRequest, { params }: { params: { code: string } }) {
  return handleQrScan(req, params.code)
}
