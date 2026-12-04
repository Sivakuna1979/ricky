// @ts-nocheck
import { NextRequest } from 'next/server'
import { handleQrScan } from '@/lib/qrRedirect'

// Older QR address; same behaviour as /qr/<code>.
export async function GET(req: NextRequest, { params }: { params: { code: string } }) {
  return handleQrScan(req, params.code)
}
