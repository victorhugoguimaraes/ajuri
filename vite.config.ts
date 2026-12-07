import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
export default defineConfig({ plugins:[react()], server:{port:Number(process.env.WEB_PORT||5173),strictPort:true,fs:{deny:['.env','.env.*','*.{crt,pem}','**/.git/**','**/data/**','**/server/**','**/scripts/**']},proxy:{'/api':{target:`http://127.0.0.1:${process.env.API_PORT||3001}`,changeOrigin:true}}},preview:{proxy:{'/api':{target:`http://127.0.0.1:${process.env.API_PORT||3001}`,changeOrigin:true}}} })
