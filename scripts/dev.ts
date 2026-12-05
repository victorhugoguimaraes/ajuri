import { constants, copyFileSync } from 'node:fs'
import { resolve } from 'node:path'

const root = resolve(import.meta.dir, '..')
const install = Bun.spawn([process.execPath, 'install', '--frozen-lockfile'], {
  cwd: root, stdout: 'inherit', stderr: 'inherit',
})
const installCode = await install.exited
if (installCode !== 0) process.exit(installCode)

try {
  copyFileSync(resolve(root, '.env.example'), resolve(root, '.env'), constants.COPYFILE_EXCL)
  console.log('Configuração local criada em .env. Para usar a Cardano, preencha BLOCKFROST_PROJECT_ID.')
} catch (error) {
  if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
}

const options = { cwd: root, stdout: 'inherit', stderr: 'inherit' } as const
const api = Bun.spawn([process.execPath, '--watch', 'server/index.ts'], options)
const web = Bun.spawn([process.execPath, 'x', 'vite', '--host', '127.0.0.1'], options)
const stop = () => { api.kill(); web.kill() }
process.on('SIGINT', stop)
process.on('SIGTERM', stop)
const code = await Promise.race([api.exited, web.exited])
stop()
await Promise.all([api.exited, web.exited])
process.exitCode = code
