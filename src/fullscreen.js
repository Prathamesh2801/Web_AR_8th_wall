/**
 * Full screen on the Start tap (hides Android Chrome's address and navigation bars). No
 * double-tap gesture: a tap gesture inside the AR view collided with play (Arcade taps).
 * Never exits on its own; leaving is the system's job (Android back / swipe gesture).
 *
 * Chrome drops full screen when the camera permission prompt opens (first visit, and every
 * new `npm start` link = a new site). Requesting it again needs a fresh tap, so: if full
 * screen ends BEFORE the first camera frame, the next tap anywhere puts it back, once, with
 * a hint. An exit after the camera is live is the user's choice and is left alone.
 *
 * Skipped where it can't or needn't work: no API (iPhone Safari: the home-screen app is
 * the way, pwa.js), installed app (already full screen), mouse-only screens (desktop).
 */
import {isInstalled} from './pwa'

const el = document.documentElement
const request = el.requestFullscreen || el.webkitRequestFullscreen
const current = () => document.fullscreenElement || document.webkitFullscreenElement
const wanted = !!request && !isInstalled() && matchMedia('(pointer: coarse)').matches

let live = false // first camera frame drawn
let pending = false // lost to the permission prompt: next tap restores it

const note = (text) => {
  const n = document.createElement('div')
  n.textContent = text
  n.style.cssText = 'position:fixed;left:50%;top:16px;transform:translateX(-50%);z-index:9999;'
    + 'padding:8px 14px;border-radius:999px;background:rgba(0,0,0,.75);color:#fff;'
    + 'font:13px system-ui,sans-serif;pointer-events:none;max-width:90vw;text-align:center'
  document.body.appendChild(n)
  setTimeout(() => n.remove(), 2500)
}

/** Call inside a tap (the Start button): browsers allow full screen only from a gesture. */
export const enterFullscreen = () => {
  if (!wanted || current()) return
  // Refused (e.g. the in-app browser a QR scanner opens): AR still runs, just not full screen.
  Promise.resolve(request.call(el, {navigationUI: 'hide'})).catch(() => {})
}

/** startAR: the camera is live; any full-screen exit from now on is the user's. */
export const cameraLive = () => {
  if (live) return
  live = true
  if (pending) note('Tap anywhere for full screen')
}

if (wanted) {
  const onChange = () => { if (!current() && !live) pending = true }
  document.addEventListener('fullscreenchange', onChange)
  document.addEventListener('webkitfullscreenchange', onChange)
  // pointerup counts as the user gesture requestFullscreen needs. Capture phase: React's
  // #root and XRExtras' layers sit above the canvas.
  document.addEventListener('pointerup', () => {
    if (!pending || !live) return
    pending = false
    enterFullscreen()
  }, {capture: true, passive: true})
}
