import { PNG } from 'pngjs'
import { measureInk } from './engine.mjs'

export const viewport = { width: 560, height: 360 }
export const targets = ['fare', 'schedule']
export function contextKey(browser) {
  return JSON.stringify({
    route: '/ticket', browser: 'Chromium ' + browser.version(), viewport,
    dpr: 1, fonts: 'Arial, sans-serif + monospace', locale: 'en-US', check: 'flat-ink/v1'
  })
}

function crop(image, box) {
  const { x, y, width, height } = box
  const result = Buffer.alloc(width * height * 4)
  for (let row = 0; row < height; row++) {
    const start = 4 * ((y + row) * image.width + x)
    image.data.copy(result, row * width * 4, start, start + width * 4)
  }
  return result
}

// The fixture guarantees opaque, stationary text on white paper. Detect
// unsupported layout and clipping before comparing a target with itself.
function findBox(id) {
  const matches = document.querySelectorAll('#' + id)
  if (matches.length !== 1) return null
  const el = matches[0], r = el.getBoundingClientRect()
  for (let node = el; node; node = node.parentElement) {
    const css = getComputedStyle(node)
    if (css.clipPath !== 'none' || css.overflow !== 'visible' ||
        css.opacity !== '1' || css.transform !== 'none' || css.visibility !== 'visible') return null
  }
  if (!r.width || !r.height || r.left < 0 || r.top < 0 || r.right > innerWidth || r.bottom > innerHeight)
    return null
  const x = Math.floor(r.x), y = Math.floor(r.y)
  return { x, y, width: Math.ceil(r.right) - x, height: Math.ceil(r.bottom) - y }
}

export async function capture(page, source) {
  await page.setContent(source.html)
  await page.addStyleTag({ content: source.style })
  await page.evaluate(() => document.fonts.ready.then(() => true))
  const boxes = {}
  for (const key of targets) boxes[key] = await page.evaluate(findBox, key)
  const shot = style => page.screenshot({ type: 'png', animations: 'disabled', style })
  const noInk = '#fare, #schedule { color: transparent !important }'
  const noCover = '#book { visibility: hidden !important }'
  const png = await shot('')
  const images = [png, await shot(noInk), await shot(noCover), await shot(noCover + noInk)]
    .map(bytes => PNG.sync.read(bytes))
  if (images.some(img => img.width !== viewport.width || img.height !== viewport.height))
    throw new Error('Incompatible image dimensions')

  const checks = {}
  for (const key of targets) {
    const box = boxes[key]
    checks[key] = box
      ? { box, ...measureInk(...images.map(image => crop(image, box))) }
      : { box, state: 'unknown', reason: 'Missing, ambiguous or unsupported text box' }
  }
  return { checks, png, rgba: images[0].data }
}
