import { build, createApp } from './http.ts'
import { spawn } from 'node:child_process'
const port = Number(process.env.LHY_PORT ?? 4179)
if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error('LHY_PORT 端口无效')
let current = port
const fresh = process.argv.includes('--fresh') ? '&launch=' + Date.now() : ''
const url = () => 'http://127.0.0.1:' + current + '/?mode=auto&build=' + build.slice(0, 12) + fresh
function openBrowser() {
  if (process.argv.includes('--open') && process.platform === 'win32') {
    const child = spawn('explorer.exe', [url()], { windowsHide: true, stdio: 'ignore', detached: true })
    child.on('error', () => console.log('请手动打开 ' + url()))
    child.unref()
  }
}
const app = createApp()
app.on('error', async (err: NodeJS.ErrnoException) => {
  if (err.code === 'EADDRINUSE' && process.argv.includes('--open')) {
    const running = await fetch('http://127.0.0.1:' + current + '/api/build', {
      signal: AbortSignal.timeout(1200),
      redirect: 'error',
    })
      .then(async (r) => r.ok && ((await r.json()) as { build: string }).build === build)
      .catch(() => false)
    if (running) return openBrowser()
    if (current < Math.min(port + 12, 65535)) {
      console.log(current + ' 已占用或版本不同，尝试下一端口')
      current++
      return listen()
    }
    if (current !== 0) {
      current = 0
      return listen()
    }
  }
  console.error(err.code === 'EADDRINUSE' ? '端口已占用，可设置 LHY_PORT 修改端口。' : err.message)
  process.exitCode = 1
})
function listen() {
  app.listen(current, '127.0.0.1')
}
app.on('listening', () => {
  const address = app.address()
  if (address && typeof address !== 'string') current = address.port
  console.log('最后一百码 · 打开 ' + url() + '   Ctrl+C 关闭本地裁判')
  openBrowser()
})

listen()
