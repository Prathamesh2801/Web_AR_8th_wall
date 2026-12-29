/**
 * Full screen on Android (hides Chrome's address and navigation bars). No double-tap
 * gesture: a tap gesture inside the AR view collided with play (Arcade taps). Never exits on
 * its own; leaving is the system's job (Android back / swipe gesture).
 *
 * Chrome ALWAYS leaves full screen to show a permission prompt (its security rule; no page
 * can stop it), and asking again needs a fresh tap. So:
 *  - camera already allowed: full screen on the Start tap, and it stays.
 *  - camera not yet allowed (first visit; every new `npm start` link is a new site): no
 *    full screen on Start (it would only flash and drop); once the camera is live, a hint,
 *    and the next tap anywhere goes full screen, once.
 * Checked at the first camera frame, not on 'fullscreenchange': a request the prompt
 * interrupts can fail without ever firing the event.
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
let camera = 'unknown' // permission state, read ahead: the Start tap can't wait for it
navigator.permissions?.query({name: 'camera'}).then(p => {
  camera = p.state
  p.onchange = () => { camera = p.state }
}, () => {})

/** Hint pill, up until the tap that acts on it. */
const hint = (text) => {
  const n = document.createElement('div')
  n.textContent = text
  n.style.cssText = 'position:fixed;left:50%;top:16px;transform:translateX(-50%);z-index:9999;'
    + 'padding:8px 14px;border-radius:999px;background:rgba(0,0,0,.75);color:#fff;'
    + 'font:13px system-ui,sans-serif;pointer-events:none;max-width:90vw;text-align:center'
  document.body.appendChild(n)
  return n
}

/** Call inside a tap (the Start button): browsers allow full screen only from a gesture. */
export const enterFullscreen = () => {
  if (!wanted || current() || (!live && camera === 'prompt')) return
  // Refused (e.g. the in-app browser a QR scanner opens): AR still runs, just not full screen.
  Promise.resolve(request.call(el, {navigationUI: 'hide'})).catch(() => {})
}

/** startAR: the camera is live; any full-screen exit from now on is the user's. */
export const cameraLive = () => {
  if (live) return
  live = true
  if (!wanted || current()) return
  const pill = hint('Tap anywhere for full screen')
  // pointerup counts as the user gesture requestFullscreen needs. Capture phase: React's
  // #root and XRExtras' layers sit above the canvas.
  document.addEventListener('pointerup', () => { pill.remove(); enterFullscreen() },
    {capture: true, passive: true, once: true})
}
