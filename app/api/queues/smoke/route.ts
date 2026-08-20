import { handleCallback } from '@vercel/queue'
import type { SmokeMessage } from '@/lib/smoke/smokeQueue'
import { recordSmokeArrival } from './recordSmokeArrival'

export const POST = handleCallback<SmokeMessage>(recordSmokeArrival)
