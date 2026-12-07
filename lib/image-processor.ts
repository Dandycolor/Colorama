import type { PhotoSettings, CurvePoint, HSLSettings, SplitToning } from "./types"
import { applyLUT } from "./lut-parser"

function createCurveLUT(points: CurvePoint[]): Uint8Array {
  const lut = new Uint8Array(256)
  const sorted = [...points].sort((a, b) => a.x - b.x)

  for (let i = 0; i < 256; i++) {
    let p0 = sorted[0]
    let p1 = sorted[sorted.length - 1]

    for (let j = 0; j < sorted.length - 1; j++) {
      if (i >= sorted[j].x && i <= sorted[j + 1].x) {
        p0 = sorted[j]
        p1 = sorted[j + 1]
        break
      }
    }

    if (p1.x === p0.x) {
      lut[i] = Math.max(0, Math.min(255, p0.y))
    } else {
      const t = (i - p0.x) / (p1.x - p0.x)
      const value = p0.y + t * (p1.y - p0.y)
      lut[i] = Math.max(0, Math.min(255, Math.round(value)))
    }
  }

  return lut
}

function isDefaultCurve(points: CurvePoint[] | undefined): boolean {
  if (!points || points.length !== 5) return true
  const defaults = [
    { x: 0, y: 0 },
    { x: 64, y: 64 },
    { x: 128, y: 128 },
    { x: 192, y: 192 },
    { x: 255, y: 255 },
  ]
  return points.every((p, i) => Math.abs(p.x - defaults[i].x) < 2 && Math.abs(p.y - defaults[i].y) < 2)
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  r /= 255
  g /= 255
  b /= 255

  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  let h = 0
  let s = 0
  const l = (max + min) / 2

  if (max !== min) {
    const d = max - min
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min)

    switch (max) {
      case r:
        h = ((g - b) / d + (g < b ? 6 : 0)) / 6
        break
      case g:
        h = ((b - r) / d + 2) / 6
        break
      case b:
        h = ((r - g) / d + 4) / 6
        break
    }
  }

  return [h * 360, s * 100, l * 100]
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  h /= 360
  s /= 100
  l /= 100

  let r, g, b

  if (s === 0) {
    r = g = b = l
  } else {
    const hue2rgb = (p: number, q: number, t: number) => {
      if (t < 0) t += 1
      if (t > 1) t -= 1
      if (t < 1 / 6) return p + (q - p) * 6 * t
      if (t < 1 / 2) return q
      if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6
      return p
    }

    const q = l < 0.5 ? l * (1 + s) : l + s - l * s
    const p = 2 * l - q
    r = hue2rgb(p, q, h + 1 / 3)
    g = hue2rgb(p, q, h)
    b = hue2rgb(p, q, h - 1 / 3)
  }

  return [Math.round(r * 255), Math.round(g * 255), Math.round(b * 255)]
}

function getColorChannel(hue: number): string {
  hue = ((hue % 360) + 360) % 360

  if (hue < 15 || hue >= 345) return "red"
  if (hue < 45) return "orange"
  if (hue < 75) return "yellow"
  if (hue < 165) return "green"
  if (hue < 195) return "aqua"
  if (hue < 255) return "blue"
  if (hue < 285) return "purple"
  return "magenta"
}

function hasHSLAdjustments(hslSettings: HSLSettings): boolean {
  const channels = Object.values(hslSettings)
  return channels.some((ch) => ch.hue !== 0 || ch.saturation !== 0 || ch.luminance !== 0)
}

function applyHSLAdjustments(h: number, s: number, l: number, hslSettings: HSLSettings): [number, number, number] {
  const channel = getColorChannel(h)
  const adj = hslSettings[channel as keyof HSLSettings]

  if (!adj || (adj.hue === 0 && adj.saturation === 0 && adj.luminance === 0)) {
    return [h, s, l]
  }

  const channelCenters: Record<string, number> = {
    red: 0,
    orange: 30,
    yellow: 60,
    green: 120,
    aqua: 180,
    blue: 210,
    purple: 270,
    magenta: 315,
  }

  const center = channelCenters[channel]
  let distance = Math.abs(h - center)
  if (distance > 180) distance = 360 - distance

  const influence = Math.max(0, 1 - distance / 45)

  const newH = h + adj.hue * influence * 0.3
  const newS = Math.max(0, Math.min(100, s + adj.saturation * influence * 0.3))
  const newL = Math.max(0, Math.min(100, l + adj.luminance * influence * 0.3))

  return [newH, newS, newL]
}

function applySplitToning(r: number, g: number, b: number, splitToning: SplitToning): [number, number, number] {
  const [h, s, l] = rgbToHsl(r, g, b)

  const midpoint = 50 + splitToning.balance * 0.25
  const isHighlight = l > midpoint

  const targetHue = isHighlight ? splitToning.highlightHue : splitToning.shadowHue
  const targetSat = isHighlight ? splitToning.highlightSaturation : splitToning.shadowSaturation

  if (targetSat === 0) return [r, g, b]

  const distance = Math.abs(l - midpoint)
  const maxDistance = isHighlight ? 100 - midpoint : midpoint
  const blendStrength = (distance / maxDistance) * (targetSat / 100) * 0.08

  const [tR, tG, tB] = hslToRgb(targetHue, 50, l)

  const newR = r + (tR - r) * blendStrength
  const newG = g + (tG - g) * blendStrength
  const newB = b + (tB - b) * blendStrength

  return [newR, newG, newB]
}

export function applyBasicAdjustments(imageData: ImageData, settings: PhotoSettings): ImageData {
  const result = new ImageData(new Uint8ClampedArray(imageData.data), imageData.width, imageData.height)

  // Exposure: now 1 stop = 200 units (was 100), so typical value of 5 = 0.025 stops
  const exposureStops = settings.exposure / 200
  const exposure = Math.pow(2, exposureStops)

  // Brightness: reduced from 25 to 15
  const brightness = (settings.brightness / 100) * 15

  const contrast = (settings.contrast + 100) / 100

  const saturation = (settings.saturation + 100) / 100

  // Temperature/Tint: reduced from 0.2/0.15 to 0.1/0.08
  const temperature = settings.temperature * 0.1
  const tint = settings.tint * 0.08

  const vibrance = settings.vibrance / 100

  const highlights = settings.highlights / 100
  const shadows = settings.shadows / 100

  const whites = (settings.whites || 0) / 100
  const blacks = (settings.blacks || 0) / 100

  const fade = (settings.fade || 0) / 100

  const curves = settings.curves || { rgb: undefined, red: undefined, green: undefined, blue: undefined }
  const hasRgbCurve = !isDefaultCurve(curves.rgb)
  const hasRedCurve = !isDefaultCurve(curves.red)
  const hasGreenCurve = !isDefaultCurve(curves.green)
  const hasBlueCurve = !isDefaultCurve(curves.blue)
  const hasCurves = hasRgbCurve || hasRedCurve || hasGreenCurve || hasBlueCurve

  let rgbLUT: Uint8Array | null = null
  let redLUT: Uint8Array | null = null
  let greenLUT: Uint8Array | null = null
  let blueLUT: Uint8Array | null = null

  if (hasCurves) {
    rgbLUT = hasRgbCurve && curves.rgb ? createCurveLUT(curves.rgb) : null
    redLUT = hasRedCurve && curves.red ? createCurveLUT(curves.red) : null
    greenLUT = hasGreenCurve && curves.green ? createCurveLUT(curves.green) : null
    blueLUT = hasBlueCurve && curves.blue ? createCurveLUT(curves.blue) : null
  }

  const hasHSL = settings.hsl ? hasHSLAdjustments(settings.hsl) : false
  const hasSplitToning = settings.splitToning
    ? settings.splitToning.highlightSaturation > 0 || settings.splitToning.shadowSaturation > 0
    : false

  for (let i = 0; i < result.data.length; i += 4) {
    let r = result.data[i]
    let g = result.data[i + 1]
    let b = result.data[i + 2]

    if (hasCurves) {
      const origR = r,
        origG = g,
        origB = b
      let curvedR = r,
        curvedG = g,
        curvedB = b

      if (rgbLUT) {
        curvedR = rgbLUT[Math.round(r)]
        curvedG = rgbLUT[Math.round(g)]
        curvedB = rgbLUT[Math.round(b)]
      }
      if (redLUT) curvedR = redLUT[Math.round(curvedR)]
      if (greenLUT) curvedG = greenLUT[Math.round(curvedG)]
      if (blueLUT) curvedB = blueLUT[Math.round(curvedB)]

      const curveBlend = 0.35
      r = origR + (curvedR - origR) * curveBlend
      g = origG + (curvedG - origG) * curveBlend
      b = origB + (curvedB - origB) * curveBlend
    }

    if (settings.exposure !== 0) {
      r *= exposure
      g *= exposure
      b *= exposure
    }

    if (settings.brightness !== 0) {
      r += brightness
      g += brightness
      b += brightness
    }

    if (settings.contrast !== 0) {
      r = ((r / 255 - 0.5) * contrast + 0.5) * 255
      g = ((g / 255 - 0.5) * contrast + 0.5) * 255
      b = ((b / 255 - 0.5) * contrast + 0.5) * 255
    }

    const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b

    if (settings.highlights !== 0 && lum > 128) {
      const highlightMask = (lum - 128) / 127
      const highlightAdj = highlights * highlightMask * 20
      r += highlightAdj
      g += highlightAdj
      b += highlightAdj
    }

    if (settings.shadows !== 0 && lum < 128) {
      const shadowMask = (128 - lum) / 128
      const shadowAdj = shadows * shadowMask * 20
      r += shadowAdj
      g += shadowAdj
      b += shadowAdj
    }

    if (whites !== 0 && lum > 200) {
      const whiteMask = (lum - 200) / 55
      r += whites * whiteMask * 12
      g += whites * whiteMask * 12
      b += whites * whiteMask * 12
    }

    if (blacks !== 0 && lum < 55) {
      const blackMask = (55 - lum) / 55
      r += blacks * blackMask * 12
      g += blacks * blackMask * 12
      b += blacks * blackMask * 12
    }

    if (settings.temperature !== 0) {
      // Reduce temperature effect on highlights (luminance > 180)
      const tempStrength = lum > 180 ? Math.max(0.2, 1 - (lum - 180) / 75) : 1
      r += temperature * tempStrength
      b -= temperature * tempStrength
    }

    if (settings.tint !== 0) {
      const tintStrength = lum > 180 ? Math.max(0.2, 1 - (lum - 180) / 75) : 1
      g += tint * tintStrength
    }

    if (hasHSL) {
      let [h, s, l] = rgbToHsl(
        Math.max(0, Math.min(255, r)),
        Math.max(0, Math.min(255, g)),
        Math.max(0, Math.min(255, b)),
      )
      ;[h, s, l] = applyHSLAdjustments(h, s, l, settings.hsl)
      ;[r, g, b] = hslToRgb(h, s, l)
    }

    if (settings.saturation !== 0) {
      const gray = 0.2126 * r + 0.7152 * g + 0.0722 * b
      r = gray + (r - gray) * saturation
      g = gray + (g - gray) * saturation
      b = gray + (b - gray) * saturation
    }

    if (settings.vibrance !== 0) {
      const gray = 0.2126 * r + 0.7152 * g + 0.0722 * b
      const max = Math.max(r, g, b)
      const avg = (r + g + b) / 3
      const vibranceMult = (max - avg) / 128
      const vibranceAdj = 1 + vibrance * (1 - vibranceMult)
      r = gray + (r - gray) * vibranceAdj
      g = gray + (g - gray) * vibranceAdj
      b = gray + (b - gray) * vibranceAdj
    }

    if (hasSplitToning) {
      ;[r, g, b] = applySplitToning(r, g, b, settings.splitToning)
    }

    if (fade > 0) {
      const fadeAmount = fade * 10
      const fadeMult = 1 - fade * 0.05
      r = fadeAmount + r * fadeMult
      g = fadeAmount + g * fadeMult
      b = fadeAmount + b * fadeMult
    }

    result.data[i] = Math.max(0, Math.min(255, r))
    result.data[i + 1] = Math.max(0, Math.min(255, g))
    result.data[i + 2] = Math.max(0, Math.min(255, b))
  }

  return result
}

export async function processImage(imageUrl: string, settings: PhotoSettings): Promise<string> {
  return new Promise((resolve) => {
    const img = new Image()
    img.crossOrigin = "anonymous"
    img.onload = () => {
      const canvas = document.createElement("canvas")
      canvas.width = img.width
      canvas.height = img.height
      const ctx = canvas.getContext("2d")!

      ctx.drawImage(img, 0, 0)
      let imageData = ctx.getImageData(0, 0, canvas.width, canvas.height)

      if (settings.lutData) {
        imageData = applyLUT(imageData, settings.lutData, settings.lutIntensity)
      }

      imageData = applyBasicAdjustments(imageData, settings)

      if (settings.grain > 0) {
        const grainIntensity = settings.grain / 100
        for (let i = 0; i < imageData.data.length; i += 4) {
          const noise = (Math.random() - 0.5) * grainIntensity * 80
          imageData.data[i] = Math.max(0, Math.min(255, imageData.data[i] + noise))
          imageData.data[i + 1] = Math.max(0, Math.min(255, imageData.data[i + 1] + noise))
          imageData.data[i + 2] = Math.max(0, Math.min(255, imageData.data[i + 2] + noise))
        }
      }

      if (settings.vignette > 0) {
        const centerX = canvas.width / 2
        const centerY = canvas.height / 2
        const maxDist = Math.sqrt(centerX * centerX + centerY * centerY)
        const vignetteStrength = settings.vignette / 100

        for (let y = 0; y < canvas.height; y++) {
          for (let x = 0; x < canvas.width; x++) {
            const i = (y * canvas.width + x) * 4
            const dist = Math.sqrt((x - centerX) ** 2 + (y - centerY) ** 2)
            const vignette = 1 - (dist / maxDist) * vignetteStrength * 0.8

            imageData.data[i] *= vignette
            imageData.data[i + 1] *= vignette
            imageData.data[i + 2] *= vignette
          }
        }
      }

      ctx.putImageData(imageData, 0, 0)

      resolve(canvas.toDataURL("image/jpeg", 0.95))
    }
    img.src = imageUrl
  })
}
