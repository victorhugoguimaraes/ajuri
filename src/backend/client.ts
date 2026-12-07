import type { AppSnapshot } from '../domain/api'
export class ApiError extends Error {
  constructor(message: string, public readonly status: number) { super(message) }
}
export async function api<T>(path: string, body?: unknown): Promise<T> {
  const response=await fetch(`/api${path}`,{credentials:'same-origin',...(body!==undefined?{method:'POST',...(body instanceof FormData ? {body} : {headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})}:{})})
  let data
  try {data=await response.json()} catch {throw new Error('Não foi possível falar com o Ajuri. Tente novamente em instantes.')}
  if(!response.ok)throw new ApiError(data.error||'Não foi possível concluir a operação', response.status)
  return data as T
}
export const readState=()=>api<AppSnapshot>('/state')
