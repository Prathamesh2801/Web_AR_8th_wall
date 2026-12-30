import {useEffect, useRef, useState} from 'react'
import QRCode from 'qrcode-terminal/vendor/QRCode'
import QRErrorCorrectLevel from 'qrcode-terminal/vendor/QRCode/QRErrorCorrectLevel'

import {BRAND, EXPERIENCE} from '../config'

/**
 * `/qr` (or `?qr`): a poster page for a tablet / second phone at the stand. It shows a QR of
 * this app for the same brand; visitors scan it with their own camera. No AR, no preload.
 * The QR encoder is the one inside qrcode-terminal (also behind `npm run qr`): no new package.
 */
const appUrl = () => `${location.origin}${location.pathname.replace(/qr\/?$/, '')}?brand=${BRAND.id}`

/** One SVG path, one 1x1 square per dark module; 4-module quiet zone (the spec's minimum). */
const qrSvg = (text) => {
  const qr = new QRCode(-1, QRErrorCorrectLevel.M)
  qr.addData(text)
  qr.make()
  const n = qr.getModuleCount()
  let d = ''
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (qr.isDark(y, x)) d += `M${x + 4} ${y + 4}h1v1h-1z`
  return {size: n + 8, d}
}

const STEPS = ['Open your phone camera', 'Point it at this code, tap the link', `Point at ${EXPERIENCE.lookFor ?? 'the product'}`]

const CORNERS = ['-left-3 -top-3 border-l-2 border-t-2 rounded-tl-2xl', '-right-3 -top-3 border-r-2 border-t-2 rounded-tr-2xl',
  '-left-3 -bottom-3 border-l-2 border-b-2 rounded-bl-2xl', '-right-3 -bottom-3 border-r-2 border-b-2 rounded-br-2xl']

export const QRPage = () => {
  const url = appUrl()
  const {size, d} = qrSvg(url)

  // A stand tablet must not dim and lock while it waits; the lock drops when the tab is hidden.
  useEffect(() => {
    const keepAwake = () => document.visibilityState === 'visible' && navigator.wakeLock?.request('screen').catch(() => {})
    keepAwake()
    document.addEventListener('visibilitychange', keepAwake)
    return () => document.removeEventListener('visibilitychange', keepAwake)
  }, [])

  const [copied, setCopied] = useState(false)
  const copy = () => navigator.clipboard?.writeText(url).then(() => {
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  })

  // Double-tap anywhere = full screen (Android; enter only, leave with the back gesture). Safe
  // here, unlike the AR view (fullscreen.js): this page has nothing to play. Own timing on
  // pointerup: mobile browsers don't reliably fire dblclick, and pointerup is a user gesture.
  const lastTap = useRef(0)
  const onPointerUp = (e) => {
    if (e.timeStamp - lastTap.current > 350) { lastTap.current = e.timeStamp; return }
    lastTap.current = 0
    const el = document.documentElement
    if (!document.fullscreenElement) (el.requestFullscreen || el.webkitRequestFullscreen)?.call(el, {navigationUI: 'hide'})?.catch?.(() => {})
  }

  return (
    <div onPointerUp={onPointerUp} className="fixed inset-0 z-50 overflow-y-auto bg-neutral-950 text-white">
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0"
        style={{
          background:
            'radial-gradient(90% 50% at 50% -5%, color-mix(in srgb, var(--color-gold) 16%, transparent), transparent 70%),' +
            'radial-gradient(100% 55% at 50% 108%, rgba(14,107,94,0.42), transparent 70%)',
        }}
      />
      <main
        className="relative mx-auto flex min-h-full w-full max-w-5xl flex-col items-center justify-center gap-8 px-6 landscape:flex-row landscape:gap-14"
        style={{
          paddingTop: 'calc(env(safe-area-inset-top, 0px) + 1.5rem)',
          paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 2.5rem)',
        }}
      >
        <section className="flex max-w-md flex-col items-center text-center landscape:flex-1 landscape:items-start landscape:text-left">
          <p className="flex items-center gap-2 text-xs font-semibold tracking-[0.3em] text-white/60">
            {EXPERIENCE.brand.toUpperCase()}
            <span className="rounded-full border border-gold/40 bg-gold/10 px-2.5 py-1 text-[10px] font-bold tracking-[0.2em] text-gold">AR</span>
          </p>
          <h1 className="mt-4 text-[clamp(1.9rem,5vmin,3.25rem)] font-semibold leading-[1.05] tracking-tight text-balance">
            Scan to try it <span className="text-gold">in AR</span>
          </h1>
          <ol className="mt-6 w-full space-y-2.5 text-left text-[clamp(0.9rem,2.2vmin,1.15rem)] text-white/80">
            {STEPS.map((s, i) => (
              <li key={s} className="flex items-center gap-3 rounded-2xl border border-white/10 bg-white/5 px-4 py-3">
                <span className="flex h-7 w-7 flex-none items-center justify-center rounded-full bg-gold text-sm font-bold text-neutral-950">{i + 1}</span>
                {s}
              </li>
            ))}
          </ol>
        </section>

        {/* The code: as big as the screen allows, white card (scanners need the quiet zone light). */}
        <button
          type="button"
          onClick={copy}
          aria-label="Copy link"
          className="relative aspect-square w-[min(78vw,52vh)] flex-none rounded-[1.75rem] bg-white p-3 shadow-[0_20px_80px_-20px] shadow-gold/50 transition active:scale-[0.98] landscape:w-[min(44vw,74vh)]"
        >
          <svg viewBox={`0 0 ${size} ${size}`} shapeRendering="crispEdges" className="h-full w-full" role="img" aria-label={`QR code: ${url}`}>
            <path d={d} fill="#0a0a0a" />
          </svg>
          {CORNERS.map(c => <span key={c} aria-hidden="true" className={`pointer-events-none absolute h-9 w-9 border-gold ${c}`} />)}
        </button>

      </main>
      <p className="pointer-events-none fixed inset-x-0 bottom-0 truncate px-4 pb-[calc(env(safe-area-inset-bottom,0px)+0.5rem)] text-center text-[11px] text-white/35">
        {copied ? 'Link copied' : `${url.replace(/^https?:\/\//, '')}${document.documentElement.requestFullscreen ? '  ·  double-tap for full screen' : ''}`}
      </p>
    </div>
  )
}
