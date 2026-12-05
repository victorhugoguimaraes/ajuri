import { createContext, useContext, type ReactNode } from 'react'
import type { AppSnapshot } from '../domain/api'
export type Backend = { state:AppSnapshot; refresh:()=>Promise<void>; mutate:(record:Record<string,unknown>)=>Promise<void>; flash:(message:string)=>void }
const Context=createContext<Backend|null>(null)
export function BackendProvider({value,children}:{value:Backend;children:ReactNode}) {return <Context.Provider value={value}>{children}</Context.Provider>}
export function useBackend() {const context=useContext(Context);if(!context)throw new Error('Backend não inicializado');return context}
