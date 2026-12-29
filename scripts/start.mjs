/**
 * `npm start`: the one command to test on a phone. Menu -> server -> public HTTPS link -> QR.
 *
 * The camera needs real HTTPS on the phone. A Cloudflare quick tunnel gives one with no
 * account, no login and no VS Code port forwarding; the link is new every run, so the QR is
 * printed fresh each time. First run downloads the cloudflared program into node_modules.
 * Fallback if Cloudflare is down: `npm run tunnel` (VS Code forwarded port, see tunnel.mjs).
 *
 * `npm start -- 2` skips the menu.
 */
import {existsSync} from 'node:fs'
import {createInterface} from 'node:readline/promises'
import {bin, install, Tunnel} from 'cloudflared'
import qrcode from 'qrcode-terminal'
import {build, createServer, preview} from 'vite'

const MODES = {
  1: 'Try on my phone (live code: edits reload on the phone)',
  2: 'Test the real build (iPhone/iPad home-screen app, final speed)',
  3: 'QR stand page for a tablet (real build)',
}

let mode = process.argv[2]
if (!MODES[mode]) {
  console.log('\n' + Object.entries(MODES).map(([k, v]) => `  ${k}) ${v}`).join('\n') + '\n')
  const rl = createInterface({input: process.stdin, output: process.stdout})
  mode = (await rl.question('  Pick 1, 2 or 3 [1]: ')).trim() || '1'
  rl.close()
  if (!MODES[mode]) process.exit(console.error('  Unknown choice:', mode) ?? 1)
}

process.env.TUNNEL = '1' // vite.config.js: plain HTTP (the tunnel does HTTPS) + tunnel hosts allowed
let port
if (mode === '1') {
  const server = await createServer()
  await server.listen()
  port = server.config.server.port
} else {
  await build({logLevel: 'warn'})
  const server = await preview()
  port = server.config.preview.port
}

if (!existsSync(bin)) {
  console.log('  First run: downloading cloudflared (once)...')
  await install(bin)
}
console.log('  Opening the public link...')
// 127.0.0.1, not localhost: on Windows localhost can resolve to ::1 and miss the server.
const tunnel = Tunnel.quick(`http://127.0.0.1:${port}`)
tunnel.once('url', (url) => {
  const link = mode === '3' ? `${url}/qr` : url
  console.log(`\n  ${MODES[mode]}\n  ${mode === '3' ? 'Open on the tablet' : 'Scan with the phone'}: ${link}\n`)
  qrcode.generate(link, {small: true})
  console.log('  Other brand: add ?brand=supradyn to the link.  Stop: Ctrl+C\n')
})
tunnel.on('error', (e) => console.error('  Tunnel failed:', e.message, '\n  Fallback: npm run tunnel (see README)'))
process.on('SIGINT', () => {
  tunnel.stop()
  process.exit(0)
})
