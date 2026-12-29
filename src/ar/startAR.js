/**
 * startAR.js
 *
 * Boots the 8th Wall engine. This is the only file that talks to the global XR8 object
 * for setup; everything else is plain three.js or React.
 *
 * Deliberately framework-agnostic: it can be called from anywhere and knows nothing
 * about React's lifecycle.
 */
import * as THREE from 'three'

import {fetchAsset} from '../assets'
import {BRAND, TRACKING, brandFile} from '../config'
import {cameraLive} from '../fullscreen'
import {isIOS, isInstalled} from '../pwa'
import {CAMERA_SAMPLE_PX} from './cameraLight'
import {createImageTargetPipelineModule} from './imageTargetPipelineModule'
import {trackingStore} from './trackingStore'

/**
 * The engine's ThreeJS pipeline module reads THREE off the window and throws
 * "window.THREE does not exist but is required by the ThreeJS pipeline module"
 * if it is missing. It must be assigned BEFORE XR8.Threejs.pipelineModule() is
 * called. Sharing our instance also guarantees the engine and this app use the
 * same THREE (two copies would produce subtly broken scenes).
 */
window.THREE = THREE

/**
 * Target metadata is fetched at runtime rather than imported: Vite forbids importing
 * from `public/`, and the engine resolves each JSON's `imagePath` as a site-root URL,
 * so the files must be served verbatim from public/brands/<brand>/targets/.
 */
const targetUrl = name => brandFile(`targets/${name}.json`)

/** Loads every configured target; a missing one is skipped, all missing is fatal. */
const loadTargets = async () => {
  const results = await Promise.all(TRACKING.targets.map(async (name) => {
    try {
      const res = await fetchAsset(targetUrl(name))
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const data = await res.json()
      if (!data?.imagePath || data.name !== name) throw new Error('malformed metadata')
      return data
    } catch (err) {
      console.warn(`[AR] skipping target "${name}" (${targetUrl(name)}): ${err.message}`)
      return null
    }
  }))
  return results.filter(Boolean)
}

let started = false

/*
 * Canvas sizing, in place of XRExtras.FullWindowCanvas, which on iOS (a) painted the page
 * body WHITE, (b) sized the canvas to innerHeight, and in an iOS home-screen app that is one
 * status bar (~59 pt) short of the screen, because the page starts UNDER the status bar
 * (black-translucent): a white bar at the bottom; and (c) capped the canvas at the camera's
 * resolution (~720p), so the 3D rendered soft and was stretched. Here the canvas covers the
 * real screen at the device's pixel ratio, long side capped at MAX_PX for frame rate.
 */
const MAX_PX = 1920
const fullScreenCanvas = () => {
  let canvas = null
  let cssH = ''
  // three's renderer.setSize() (the engine's Threejs module, on every size change) writes
  // the PIXEL size into canvas.style: put the CSS size back (XRExtras did the same).
  const restyle = () => {
    if (canvas.style.width !== '100%') canvas.style.width = '100%'
    if (canvas.style.height !== cssH) canvas.style.height = cssH
  }
  const fit = () => {
    if (!canvas) return
    const w = innerWidth
    const portrait = innerHeight >= innerWidth
    // iOS screen.* don't rotate: the long side in portrait, the short in landscape.
    const screenH = portrait ? Math.max(screen.width, screen.height) : Math.min(screen.width, screen.height)
    const h = isIOS && isInstalled() ? Math.max(innerHeight, screenH) : innerHeight
    const k = Math.min(devicePixelRatio || 1, 2, MAX_PX / Math.max(w, h))
    cssH = `${h}px`
    restyle()
    canvas.width = Math.round(w * k)
    canvas.height = Math.round(h * k)
  }
  return {
    name: 'fullScreenCanvas',
    onAttach: ({canvas: c}) => { canvas = c; fit(); addEventListener('resize', fit) },
    onDetach: () => { removeEventListener('resize', fit); canvas = null },
    onUpdate: () => { if (canvas) restyle() },
  }
}

/*
 * Start-up watchdog: the steps reached so far, and a timer that turns an endless loading
 * screen into an error naming the last step (the iPad home-screen app hung after its
 * permission prompts with no clue where). Cleared by the first camera frame.
 */
const STALL_MS = 25000 // with NO new step: long enough to read + answer a permission prompt
const steps = []
let stallTimer = null
const stalled = () => {
  // Unsupported browser (desktop): the engine's own landing page is the answer, not this.
  if (window.XR8?.XrDevice?.isDeviceBrowserCompatible?.() === false) return
  trackingStore.setError(`The camera didn't start (last steps: ${steps.slice(-4).join(' -> ') || 'none'}). ` +
    'Reload to try again; if it keeps happening, open the page in Safari / Chrome instead.')
}
const step = (s) => {
  steps.push(s)
  console.log('[AR] start:', s)
  if (stallTimer !== null) { clearTimeout(stallTimer); stallTimer = setTimeout(stalled, STALL_MS) }
}
const watchdog = {
  name: 'startWatchdog',
  onCameraStatusChange: ({status}) => step(`camera ${status}`),
  onException: (err) => step(`engine error: ${err?.message ?? err}`),
  onUpdate: () => {
    if (stallTimer === null) return
    clearTimeout(stallTimer)
    stallTimer = null
    steps.push('first frame')
    cameraLive()
  },
}

/**
 * Resolves once the engine is genuinely usable.
 *
 * `window.XR8` alone is NOT sufficient. In the engine binary the object is published
 * with `XrController: null` and the real controller is attached later, while loading
 * the "slam" chunk. The engine also dispatches `xrloaded` from a `setTimeout(..., 1)`
 * AFTER assigning `window.XR8`, so there is a real window in which `XR8` exists but
 * `XR8.XrController` is still null — which is exactly what a plain `if (window.XR8)`
 * check walks into.
 *
 * So we wait for the module we actually call, not merely for the namespace.
 */
const isEngineReady = () => Boolean(window.XR8?.XrController && window.XR8?.Threejs)

const waitForXR8 = ({timeoutMs = 15000} = {}) => new Promise((resolve, reject) => {
  if (isEngineReady()) {
    resolve()
    return
  }

  let settled = false
  const finish = (fn, arg) => {
    if (settled) return
    settled = true
    clearInterval(poll)
    clearTimeout(timer)
    window.removeEventListener('xrloaded', onLoaded)
    fn(arg)
  }

  const check = () => {
    if (isEngineReady()) finish(resolve)
  }

  const onLoaded = () => check()
  window.addEventListener('xrloaded', onLoaded)

  // The chunk can finish attaching slightly after `xrloaded`, so poll as well rather
  // than relying on event ordering alone.
  const poll = setInterval(check, 50)

  const timer = setTimeout(() => {
    finish(
      reject,
      new Error(
        window.XR8
          ? 'The 8th Wall engine loaded but XR8.XrController was never attached. ' +
            'Check that the engine <script> tag has data-preload-chunks="slam".'
          : 'The 8th Wall engine script did not load. Check your network connection.'
      )
    )
  }, timeoutMs)
})

/** Verifies the browser can actually run this before we try. */
export const checkSupport = () => {
  if (!window.isSecureContext) {
    return {ok: false, reason: 'This experience must be served over HTTPS to access the camera.'}
  }
  if (!navigator.mediaDevices?.getUserMedia) {
    return {ok: false, reason: 'This browser does not expose a camera API (getUserMedia).'}
  }

  // iOS in-app browsers (Instagram, Facebook, LinkedIn, TikTok...) expose getUserMedia
  // but the camera silently fails inside their WebView. Detecting it here means the
  // user gets an instruction instead of a black screen after tapping Start.
  const ua = navigator.userAgent || ''
  const isIOS = /iPad|iPhone|iPod/.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)  // iPadOS 13+
  const isInApp = /FBAN|FBAV|Instagram|LinkedInApp|Line\/|TikTok|Snapchat|Twitter/i.test(ua)
  if (isIOS && isInApp) {
    return {
      ok: false,
      reason: 'On iPhone and iPad the camera only works in Safari. ' +
        'Tap the ••• menu and choose "Open in Safari" to start the experience.',
    }
  }

  return {ok: true}
}

/**
 * Captures the current frame (camera feed + AR content) as a JPEG data URL. The engine
 * grabs it at the end of a render, so it works without preserveDrawingBuffer.
 */
export const takePhoto = async () =>
  `data:image/jpeg;base64,${await window.XR8.CanvasScreenshot.takeScreenshot()}`

export const startAR = async (canvas) => {
  if (started) return
  started = true
  stallTimer = setTimeout(stalled, STALL_MS)
  addEventListener('error', e => step(`page error: ${e.message}`))

  try {
    const support = checkSupport()
    if (!support.ok) {
      trackingStore.setError(support.reason)
      return
    }

    const targets = await loadTargets()
    if (!targets.length) {
      trackingStore.setError(
        `Could not load any image target for brand "${BRAND.id}". Run: npm run generate-targets -- ${BRAND.id}`
      )
      return
    }
    console.log('[AR] loaded targets', targets.map(t => t.name))
    step('targets loaded')

    await waitForXR8()
    step('engine ready')

    // Image targets must be configured before/at run time.
    // `imageTargetData` is the CURRENT field name used by the open-source engine and the
    // image-target-cli README. (Some older hosted-platform docs refer to `imageTargets`;
    // the repository is authoritative here.)
    //
    // `disableWorldTracking: true` switches SLAM world tracking OFF at runtime. Note this
    // is separate from loading the "slam" chunk in index.html: that chunk must load because
    // it is what supplies XR8.XrController (which owns image targets), but the world
    // tracking it enables is then disabled here. This POC proves the cylindrical target on
    // its own. Per the API docs this MUST be set before XR8.run().
    XR8.XrController.configure({
      disableWorldTracking: true,
      imageTargetData: targets,
    })

    // XRExtras / LandingPage come from separate CDN scripts. They are helpers, not
    // requirements, so a blocked CDN degrades the experience instead of breaking it.
    const extras = window.XRExtras
    const landingPage = window.LandingPage

    XR8.addCameraPipelineModules([
      XR8.GlTextureRenderer.pipelineModule(),  // Draws the camera feed.
      XR8.Threejs.pipelineModule(),            // Creates the three.js scene.
      XR8.XrController.pipelineModule(),       // Drives tracking + image targets.
      XR8.CanvasScreenshot.pipelineModule(),   // Photo capture: camera + 3D in one frame.
      fullScreenCanvas(),                      // Canvas = the real screen (see above).
      // A 16 px copy of each camera frame: the room's light for lit effects (cameraLight.js).
      XR8.CameraPixelArray.pipelineModule({maxDimension: CAMERA_SAMPLE_PX}),
      ...(landingPage ? [landingPage.pipelineModule()] : []),  // Unsupported-browser handling.
      ...(extras
        ? [
          extras.Loading.pipelineModule(),           // Camera-permission / loading screen.
          extras.RuntimeError.pipelineModule(),      // Shows runtime errors instead of a blank page.
        ]
        : []),
      createImageTargetPipelineModule(targets.map(t => t.name)),
      watchdog,
    ])

    if (!extras) {
      console.warn('[AR] XRExtras unavailable - loading screen and error UI are disabled')
    }

    XR8.run({canvas})
    step('engine run')
  } catch (err) {
    clearTimeout(stallTimer)
    stallTimer = null
    console.error('[AR] failed to start', err)
    // Surface the real cause; camera permission denial lands here as NotAllowedError.
    const message = err?.name === 'NotAllowedError'
      ? 'Camera permission was denied. Allow camera access and reload the page.'
      : (err?.message ?? 'The AR engine failed to initialise.')
    trackingStore.setError(message)
  }
}
