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
import {once} from 'node:events'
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
// 127.0.0.1, not localhost: on Windows localhost can resolve to ::1 and miss the server.
// --no-autoupdate: an update restarts cloudflared, and a restarted quick tunnel gets a NEW
// link, so the printed one would go dead.
let tunnel = null
process.on('SIGINT', () => {
  tunnel?.stop()
  process.exit(0)
})
const sleep = (ms) => new Promise(r => setTimeout(r, ms))
// Cloudflare's own DNS (over HTTPS: no local DNS cache, which would remember "no such site").
const published = (host) => fetch(`https://cloudflare-dns.com/dns-query?name=${host}&type=A`,
  {headers: {accept: 'application/dns-json'}}).then(r => r.json()).then(j => j.Status === 0 && !!j.Answer).catch(() => false)

/** A quick tunnel whose link really answers, or null. Quick tunnels have no uptime
 * guarantee: some days the tunnel connects but Cloudflare never publishes its name
 * ("site can't be reached"), so wait for the name before printing, else try a fresh one. */
const openTunnel = async () => {
  tunnel = Tunnel.quick(`http://127.0.0.1:${port}`, {'--no-autoupdate': true})
  tunnel.on('stderr', (line) => { if (/\bERR\b/.test(line)) console.error('  cloudflared:', line.trim()) })
  tunnel.on('error', (e) => console.error('  cloudflared:', e.message))
  const [url] = await once(tunnel, 'url')
  await once(tunnel, 'connected')
  for (const until = Date.now() + 40000; Date.now() < until; await sleep(2000)) {
    if (await published(new URL(url).hostname)) return url
  }
  tunnel.stop()
  return null
}

let url = null
for (let attempt = 1; attempt <= 3 && !url; attempt++) {
  console.log(`  Opening the public link${attempt > 1 ? `, try ${attempt} of 3` : ''} (up to 40 s)...`)
  url = await openTunnel()
}
if (!url) {
  console.error(`
  Cloudflare's free quick links aren't working right now (their service, not this app).
  The server is still running on this PC. Use the VS Code tunnel instead:
    VS Code > Ports > Forward ${port} > right-click: Port Visibility = Public, copy its address,
    then in a new terminal:  npm run qr -- <address>${mode === '3' ? '/qr' : ''}
  (or stop this, and run: npm run tunnel -- ${mode === '1' ? '' : '--preview '}<address>)
`)
} else {
  const link = mode === '3' ? `${url}/qr` : url
  console.log(`\n  ${MODES[mode]}\n  ${mode === '3' ? 'Open on the tablet' : 'Scan with the phone'}: ${link}\n`)
  qrcode.generate(link, {small: true})
  console.log('  Other brand: add ?brand=supradyn to the link.  Stop: Ctrl+C\n')
}
