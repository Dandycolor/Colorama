// Crop, straighten, 90° turns and mirroring. Pure geometry plus one canvas
// draw call, shared by the editor UI, the preview and the export worker.
//
// Coordinates: the photo is first turned and mirrored ("oriented"). The crop
// is a rectangle that stays upright on screen while the photo is rotated by
// `angle` beneath it. Its centre is a point of the oriented photo.

export interface Crop {
  /** Clockwise quarter turns, 0..3, applied first. */
  turns: number
  /** Mirrored left to right, applied after the turns. */
  flip: boolean
  /** Straightening, degrees clockwise, -45..45. */
  angle: number
  /** Centre, as fractions of the oriented photo's width and height. */
  cx: number
  cy: number
  /** Size, as fractions of the oriented photo's width and height. */
  w: number
  h: number
}

export interface Size {
  width: number
  height: number
}

/** Edges in pixels, measured on screen axes from the photo's centre. */
export interface Frame {
  l: number
  t: number
  r: number
  b: number
}

export const FULL_CROP: Crop = { turns: 0, flip: false, angle: 0, cx: 0.5, cy: 0.5, w: 1, h: 1 }
export const MAX_ANGLE = 45

const near = (a: number, b: number) => Math.abs(a - b) < 1e-4

/** Null when the crop leaves the photo as it is. */
export function normalizeCrop(c: Crop): Crop | null {
  const untouched =
    c.turns === 0 && !c.flip && near(c.angle, 0) && near(c.w, 1) && near(c.h, 1) && near(c.cx, 0.5) && near(c.cy, 0.5)
  return untouched ? null : c
}

/** Identifies the pixels a crop produces; empty for the uncropped photo. */
export function cropKey(c: Crop | null | undefined): string {
  if (!c) return ""
  return `|${[c.turns, c.flip ? 1 : 0, ...[c.angle, c.cx, c.cy, c.w, c.h].map((v) => v.toFixed(5))].join(",")}`
}

/** Photo size after the quarter turns. */
export function orientedSize(raw: Size, turns: number): Size {
  return turns % 2 ? { width: raw.height, height: raw.width } : { width: raw.width, height: raw.height }
}

const rad = (deg: number) => (deg * Math.PI) / 180

/** Half extents of the rotated crop, measured along the photo's own axes. */
function halfExtents(w: number, h: number, angle: number) {
  const c = Math.abs(Math.cos(rad(angle)))
  const s = Math.abs(Math.sin(rad(angle)))
  return { ex: (w * c + h * s) / 2, ey: (w * s + h * c) / 2 }
}

/** Shrinks the crop around its centre until the rotated photo covers it. */
export function fitCrop(c: Crop, size: Size): Crop {
  const { width: W, height: H } = size
  const { ex, ey } = halfExtents(c.w * W, c.h * H, c.angle)
  const s = Math.min(1, (Math.min(c.cx, 1 - c.cx) * W) / ex, (Math.min(c.cy, 1 - c.cy) * H) / ey)
  return s >= 1 ? c : { ...c, w: c.w * s, h: c.h * s }
}

/** Moves the centre as little as needed for the photo to cover the crop. */
export function clampCentre(c: Crop, size: Size): Crop {
  const { ex, ey } = halfExtents(c.w * size.width, c.h * size.height, c.angle)
  const mx = Math.min(0.5, ex / size.width)
  const my = Math.min(0.5, ey / size.height)
  return { ...c, cx: Math.max(mx, Math.min(1 - mx, c.cx)), cy: Math.max(my, Math.min(1 - my, c.cy)) }
}

/** Largest crop with this width / height ratio, as close to the current place as possible. */
export function withAspect(c: Crop, size: Size, aspect: number): Crop {
  const { ex, ey } = halfExtents(aspect, 1, c.angle)
  const h = Math.min(size.width / 2 / ex, size.height / 2 / ey)
  return clampCentre({ ...c, w: (h * aspect) / size.width, h: h / size.height }, size)
}

/** Quarter turn of the finished picture; the same part of the photo stays in the crop. */
export function turnCrop(c: Crop, clockwise: boolean): Crop {
  const step = clockwise !== c.flip ? 1 : 3
  return {
    ...c,
    turns: (c.turns + step) % 4,
    cx: clockwise ? 1 - c.cy : c.cy,
    cy: clockwise ? c.cx : 1 - c.cx,
    w: c.h,
    h: c.w,
  }
}

export function flipCrop(c: Crop): Crop {
  return { ...c, flip: !c.flip, angle: -c.angle, cx: 1 - c.cx }
}

export function toFrame(c: Crop, size: Size): Frame {
  const x = (c.cx - 0.5) * size.width
  const y = (c.cy - 0.5) * size.height
  const cos = Math.cos(rad(c.angle))
  const sin = Math.sin(rad(c.angle))
  const u = x * cos - y * sin
  const v = x * sin + y * cos
  const hw = (c.w * size.width) / 2
  const hh = (c.h * size.height) / 2
  return { l: u - hw, t: v - hh, r: u + hw, b: v + hh }
}

export function fromFrame(f: Frame, c: Crop, size: Size): Crop {
  const u = (f.l + f.r) / 2
  const v = (f.t + f.b) / 2
  const cos = Math.cos(rad(c.angle))
  const sin = Math.sin(rad(c.angle))
  return {
    ...c,
    cx: 0.5 + (u * cos + v * sin) / size.width,
    cy: 0.5 + (-u * sin + v * cos) / size.height,
    w: (f.r - f.l) / size.width,
    h: (f.b - f.t) / size.height,
  }
}

function covered(f: Frame, angle: number, size: Size): boolean {
  const cos = Math.cos(rad(angle))
  const sin = Math.sin(rad(angle))
  const W = size.width / 2 + 0.01
  const H = size.height / 2 + 0.01
  for (const u of [f.l, f.r]) {
    for (const v of [f.t, f.b]) {
      if (Math.abs(u * cos + v * sin) > W || Math.abs(-u * sin + v * cos) > H) return false
    }
  }
  return true
}

/** The furthest frame between `from` (inside the photo) and `to` that is still inside. */
function advance(from: Frame, to: Frame, angle: number, size: Size): Frame {
  if (covered(to, angle, size)) return to
  const at = (k: number): Frame => ({
    l: from.l + (to.l - from.l) * k,
    t: from.t + (to.t - from.t) * k,
    r: from.r + (to.r - from.r) * k,
    b: from.b + (to.b - from.b) * k,
  })
  let lo = 0
  let hi = 1
  for (let i = 0; i < 20; i++) {
    const mid = (lo + hi) / 2
    if (covered(at(mid), angle, size)) lo = mid
    else hi = mid
  }
  return at(lo)
}

/** Which edges a handle moves: -1 left/top, 1 right/bottom, 0 none. */
export interface Handle {
  x: -1 | 0 | 1
  y: -1 | 0 | 1
}

/** Drags a handle by (dx, dy) pixels, keeping the opposite side in place. */
export function resizeFrame(
  start: Frame,
  handle: Handle,
  dx: number,
  dy: number,
  aspect: number | null,
  minSize: number,
  angle: number,
  size: Size,
): Frame {
  const w0 = start.r - start.l
  const h0 = start.b - start.t
  let w = Math.max(minSize, w0 + dx * handle.x)
  let h = Math.max(minSize, h0 + dy * handle.y)

  if (aspect) {
    if (handle.x && handle.y) w = Math.max(w, h * aspect)
    else if (handle.y) w = h * aspect
    w = Math.max(w, minSize, minSize * aspect)
    h = w / aspect
    const cx = (start.l + start.r) / 2
    const cy = (start.t + start.b) / 2
    const l = handle.x === 1 ? start.l : handle.x === -1 ? start.r - w : cx - w / 2
    const t = handle.y === 1 ? start.t : handle.y === -1 ? start.b - h : cy - h / 2
    return advance(start, { l, t, r: l + w, b: t + h }, angle, size)
  }

  // One axis after the other, so hitting a side doesn't block the other direction.
  let f = start
  if (handle.x) f = advance(f, handle.x === 1 ? { ...f, r: f.l + w } : { ...f, l: f.r - w }, angle, size)
  if (handle.y) f = advance(f, handle.y === 1 ? { ...f, b: f.t + h } : { ...f, t: f.b - h }, angle, size)
  return f
}

/** Pixel size of the finished picture for a photo of `raw` size. */
export function croppedSize(raw: Size, crop: Crop): Size {
  const o = orientedSize(raw, crop.turns)
  // A rotated photo's edge is antialiased: stay a hair inside it.
  const inset = near(crop.angle, 0) ? 0 : 2
  return {
    width: Math.max(1, Math.round(crop.w * o.width) - inset),
    height: Math.max(1, Math.round(crop.h * o.height) - inset),
  }
}

/**
 * Where a point of one finished picture (as fractions of it) lies in another
 * crop of the same photo. `scale` converts lengths given in frame diagonals.
 */
export function remapPoint(p: { x: number; y: number }, raw: Size, from: Crop | null, to: Crop | null) {
  const a = from ?? FULL_CROP
  const b = to ?? FULL_CROP
  const turned = (x: number, y: number, quarter: number) => {
    const cos = [1, 0, -1, 0][((quarter % 4) + 4) % 4]
    const sin = [0, 1, 0, -1][((quarter % 4) + 4) % 4]
    return { x: x * cos - y * sin, y: x * sin + y * cos }
  }
  // Frame a -> oriented photo -> raw photo, all measured from the photo's centre.
  const oa = orientedSize(raw, a.turns)
  const u = (p.x - 0.5) * a.w * oa.width
  const v = (p.y - 0.5) * a.h * oa.height
  const ca = Math.cos(rad(a.angle))
  const sa = Math.sin(rad(a.angle))
  const ox = (a.cx - 0.5) * oa.width + u * ca + v * sa
  const oy = (a.cy - 0.5) * oa.height - u * sa + v * ca
  const r = turned(a.flip ? -ox : ox, oy, -a.turns)
  // Raw photo -> oriented photo -> frame b.
  const ob = orientedSize(raw, b.turns)
  const t = turned(r.x, r.y, b.turns)
  const qx = (b.flip ? -t.x : t.x) - (b.cx - 0.5) * ob.width
  const qy = t.y - (b.cy - 0.5) * ob.height
  const cb = Math.cos(rad(b.angle))
  const sb = Math.sin(rad(b.angle))
  return {
    x: 0.5 + (qx * cb - qy * sb) / (b.w * ob.width),
    y: 0.5 + (qx * sb + qy * cb) / (b.h * ob.height),
    scale: Math.hypot(a.w * oa.width, a.h * oa.height) / Math.hypot(b.w * ob.width, b.h * ob.height),
  }
}

type Ctx2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D

/** Draws the cropped photo over a canvas of croppedSize() × scale. */
export function drawCropped(ctx: Ctx2D, image: CanvasImageSource, raw: Size, crop: Crop, scale = 1): void {
  const o = orientedSize(raw, crop.turns)
  const out = croppedSize(raw, crop)
  let cx = crop.cx * o.width
  let cy = crop.cy * o.height
  if (near(crop.angle, 0)) {
    // Whole-pixel offsets: a plain crop then copies pixels without resampling.
    cx = Math.max(0, Math.min(o.width - out.width, Math.round(cx - out.width / 2))) + out.width / 2
    cy = Math.max(0, Math.min(o.height - out.height, Math.round(cy - out.height / 2))) + out.height / 2
  }
  ctx.save()
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = "high"
  ctx.scale(scale, scale)
  ctx.translate(out.width / 2, out.height / 2)
  ctx.rotate(rad(crop.angle))
  ctx.translate(o.width / 2 - cx, o.height / 2 - cy)
  if (crop.flip) ctx.scale(-1, 1)
  ctx.rotate((crop.turns * Math.PI) / 2)
  ctx.drawImage(image, -raw.width / 2, -raw.height / 2)
  ctx.restore()
}
