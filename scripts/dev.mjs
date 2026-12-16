import { spawn } from 'node:child_process'
import electron from 'electron'
import { createServer } from 'vite'
import './build-electron.mjs'

const server = await createServer()
await server.listen()
server.printUrls()
const env = { ...process.env, VYTHRA_DEV: '1' }
delete env.ELECTRON_RUN_AS_NODE
const child = spawn(electron, ['.'], { env, stdio: 'inherit' })
child.once('exit', async (code) => {
  await server.close()
  process.exitCode = code ?? 1
})
process.once('SIGINT', () => child.kill())
