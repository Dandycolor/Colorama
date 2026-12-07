import type { PhotoSettings, ToneCurves, HSLSettings, SplitToning, CurvePoint } from "./types"
import { defaultCurve, defaultHSL, defaultSplitToning, defaultSettings } from "./types"

// XMP файлы Adobe Lightroom/Camera Raw содержат настройки обработки в XML формате
// Основные параметры находятся в namespace crs: (Camera Raw Settings)

interface XMPSettings {
  name: string
  settings: Partial<PhotoSettings>
}

function getXMPValue(xml: string, tag: string): string | null {
  // Try attribute format: crs:Tag="value"
  const attrRegex = new RegExp(`crs:${tag}="([^"]*)"`, "i")
  const attrMatch = xml.match(attrRegex)
  if (attrMatch) return attrMatch[1]

  // Try element format: <crs:Tag>value</crs:Tag>
  const elemRegex = new RegExp(`<crs:${tag}>([^<]*)</crs:${tag}>`, "i")
  const elemMatch = xml.match(elemRegex)
  if (elemMatch) return elemMatch[1]

  return null
}

function parseNumber(value: string | null, defaultValue = 0): number {
  if (value === null) return defaultValue
  const num = Number.parseFloat(value)
  return isNaN(num) ? defaultValue : num
}

// Parse Lightroom's parametric curve format
function parseToneCurve(xml: string): CurvePoint[] | null {
  const toneCurvePV2012 = getXMPValue(xml, "ToneCurvePV2012")
  if (!toneCurvePV2012) return null

  // Format: "0, 0", "64, 60", "128, 130", "192, 195", "255, 255"
  const points: CurvePoint[] = []
  const pairs = toneCurvePV2012.split(",").map((s) => s.trim())

  for (let i = 0; i < pairs.length - 1; i += 2) {
    const x = Number.parseInt(pairs[i])
    const y = Number.parseInt(pairs[i + 1])
    if (!isNaN(x) && !isNaN(y)) {
      points.push({ x, y })
    }
  }

  return points.length >= 2 ? points : null
}

function parseRGBCurves(xml: string): ToneCurves {
  const curves: ToneCurves = {
    rgb: [...defaultCurve],
    red: [...defaultCurve],
    green: [...defaultCurve],
    blue: [...defaultCurve],
  }

  // Try to parse individual channel curves
  const rgbCurve = parseToneCurve(xml)
  if (rgbCurve) curves.rgb = rgbCurve

  // Lightroom uses ToneCurvePV2012Red, ToneCurvePV2012Green, ToneCurvePV2012Blue
  const redCurveStr = getXMPValue(xml, "ToneCurvePV2012Red")
  const greenCurveStr = getXMPValue(xml, "ToneCurvePV2012Green")
  const blueCurveStr = getXMPValue(xml, "ToneCurvePV2012Blue")

  if (redCurveStr) {
    const points = parsePointsString(redCurveStr)
    if (points) curves.red = points
  }
  if (greenCurveStr) {
    const points = parsePointsString(greenCurveStr)
    if (points) curves.green = points
  }
  if (blueCurveStr) {
    const points = parsePointsString(blueCurveStr)
    if (points) curves.blue = points
  }

  return curves
}

function parsePointsString(str: string): CurvePoint[] | null {
  const points: CurvePoint[] = []
  const pairs = str.split(",").map((s) => s.trim())

  for (let i = 0; i < pairs.length - 1; i += 2) {
    const x = Number.parseInt(pairs[i])
    const y = Number.parseInt(pairs[i + 1])
    if (!isNaN(x) && !isNaN(y)) {
      points.push({ x, y })
    }
  }

  return points.length >= 2 ? points : null
}

function parseHSL(xml: string): Partial<HSLSettings> {
  const hsl: Partial<HSLSettings> = {}

  // Lightroom HSL параметры
  const channels = [
    { key: "red", hue: "HueAdjustmentRed", sat: "SaturationAdjustmentRed", lum: "LuminanceAdjustmentRed" },
    {
      key: "orange",
      hue: "HueAdjustmentOrange",
      sat: "SaturationAdjustmentOrange",
      lum: "LuminanceAdjustmentOrange",
    },
    {
      key: "yellow",
      hue: "HueAdjustmentYellow",
      sat: "SaturationAdjustmentYellow",
      lum: "LuminanceAdjustmentYellow",
    },
    { key: "green", hue: "HueAdjustmentGreen", sat: "SaturationAdjustmentGreen", lum: "LuminanceAdjustmentGreen" },
    { key: "aqua", hue: "HueAdjustmentAqua", sat: "SaturationAdjustmentAqua", lum: "LuminanceAdjustmentAqua" },
    { key: "blue", hue: "HueAdjustmentBlue", sat: "SaturationAdjustmentBlue", lum: "LuminanceAdjustmentBlue" },
    {
      key: "purple",
      hue: "HueAdjustmentPurple",
      sat: "SaturationAdjustmentPurple",
      lum: "LuminanceAdjustmentPurple",
    },
    {
      key: "magenta",
      hue: "HueAdjustmentMagenta",
      sat: "SaturationAdjustmentMagenta",
      lum: "LuminanceAdjustmentMagenta",
    },
  ] as const

  for (const channel of channels) {
    const hue = parseNumber(getXMPValue(xml, channel.hue), 0)
    const sat = parseNumber(getXMPValue(xml, channel.sat), 0)
    const lum = parseNumber(getXMPValue(xml, channel.lum), 0)

    if (hue !== 0 || sat !== 0 || lum !== 0) {
      hsl[channel.key] = { hue, saturation: sat, luminance: lum }
    }
  }

  return hsl
}

function parseSplitToning(xml: string): Partial<SplitToning> | null {
  const highlightHue = parseNumber(getXMPValue(xml, "SplitToningHighlightHue"), 0)
  const highlightSat = parseNumber(getXMPValue(xml, "SplitToningHighlightSaturation"), 0)
  const shadowHue = parseNumber(getXMPValue(xml, "SplitToningShadowHue"), 0)
  const shadowSat = parseNumber(getXMPValue(xml, "SplitToningShadowSaturation"), 0)
  const balance = parseNumber(getXMPValue(xml, "SplitToningBalance"), 0)

  if (highlightSat === 0 && shadowSat === 0) return null

  return {
    highlightHue,
    highlightSaturation: highlightSat,
    shadowHue,
    shadowSaturation: shadowSat,
    balance,
  }
}

export async function parseXMPPreset(file: File): Promise<XMPSettings> {
  const text = await file.text()
  const name = file.name.replace(/\.xmp$/i, "")

  const settings: Partial<PhotoSettings> = {}

  // Basic adjustments - Lightroom использует диапазоны отличные от наших
  // Exposure: -5 to +5 в LR, мы используем -100 to +100
  const exposure = parseNumber(getXMPValue(text, "Exposure2012"), 0)
  if (exposure !== 0) settings.exposure = exposure * 20 // Scale: LR ±5 -> our ±100

  const contrast = parseNumber(getXMPValue(text, "Contrast2012"), 0)
  if (contrast !== 0) settings.contrast = contrast

  const highlights = parseNumber(getXMPValue(text, "Highlights2012"), 0)
  if (highlights !== 0) settings.highlights = highlights

  const shadows = parseNumber(getXMPValue(text, "Shadows2012"), 0)
  if (shadows !== 0) settings.shadows = shadows

  const whites = parseNumber(getXMPValue(text, "Whites2012"), 0)
  if (whites !== 0) settings.whites = whites

  const blacks = parseNumber(getXMPValue(text, "Blacks2012"), 0)
  if (blacks !== 0) settings.blacks = blacks

  // Temperature & Tint
  // LR Temperature: 2000-50000K, мы используем -100 to +100
  // LR Tint: -150 to +150, мы используем -100 to +100
  const temperature = parseNumber(getXMPValue(text, "Temperature"), 0)
  const tempAdjustment = parseNumber(getXMPValue(text, "TemperatureAdjustment"), 0)
  if (tempAdjustment !== 0) {
    settings.temperature = Math.max(-100, Math.min(100, tempAdjustment))
  }

  const tint = parseNumber(getXMPValue(text, "Tint"), 0)
  if (tint !== 0) settings.tint = Math.max(-100, Math.min(100, tint * 0.67))

  // Vibrance & Saturation
  const vibrance = parseNumber(getXMPValue(text, "Vibrance"), 0)
  if (vibrance !== 0) settings.vibrance = vibrance

  const saturation = parseNumber(getXMPValue(text, "Saturation"), 0)
  if (saturation !== 0) settings.saturation = saturation

  // Clarity
  const clarity = parseNumber(getXMPValue(text, "Clarity2012"), 0)
  if (clarity !== 0) settings.clarity = clarity

  // Tone Curves
  const curves = parseRGBCurves(text)
  const hasNonDefaultCurves =
    JSON.stringify(curves.rgb) !== JSON.stringify(defaultCurve) ||
    JSON.stringify(curves.red) !== JSON.stringify(defaultCurve) ||
    JSON.stringify(curves.green) !== JSON.stringify(defaultCurve) ||
    JSON.stringify(curves.blue) !== JSON.stringify(defaultCurve)

  if (hasNonDefaultCurves) {
    settings.curves = curves
  }

  // HSL
  const hsl = parseHSL(text)
  if (Object.keys(hsl).length > 0) {
    settings.hsl = {
      ...defaultSettings.hsl,
      ...Object.fromEntries(Object.entries(hsl).map(([key, value]) => [key, { ...defaultHSL, ...value }])),
    } as HSLSettings
  }

  // Split Toning
  const splitToning = parseSplitToning(text)
  if (splitToning) {
    settings.splitToning = { ...defaultSplitToning, ...splitToning }
  }

  // Grain
  const grainAmount = parseNumber(getXMPValue(text, "GrainAmount"), 0)
  if (grainAmount !== 0) settings.grain = grainAmount

  // Vignette
  const vignetteAmount = parseNumber(getXMPValue(text, "PostCropVignetteAmount"), 0)
  if (vignetteAmount !== 0) settings.vignette = Math.abs(vignetteAmount)

  return { name, settings }
}

// Проверка, является ли файл XMP
export function isXMPFile(file: File): boolean {
  return file.name.toLowerCase().endsWith(".xmp")
}
