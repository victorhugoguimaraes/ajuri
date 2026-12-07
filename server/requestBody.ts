import { ApiError } from './store'

export async function readJsonObject(request: Request, message = 'Envie um objeto JSON válido'): Promise<Record<string, unknown>> {
  let value: unknown
  try {
    value = await request.json()
  } catch {
    throw new ApiError(400, message)
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new ApiError(400, message)
  return value as Record<string, unknown>
}
