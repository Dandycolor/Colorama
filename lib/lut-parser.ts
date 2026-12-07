export async function parseCubeLUT(file: File): Promise<{ data: ImageData; name: string }> {
  const text = await file.text()
  const lines = text.split("\n")

  let size = 0
  const colors: number[][] = []
  let title = file.name.replace(".cube", "").replace(".CUBE", "")

  for (const line of lines) {
    const trimmed = line.trim()

    if (trimmed.startsWith("TITLE")) {
      title = trimmed.replace("TITLE", "").replace(/"/g, "").trim()
    } else if (trimmed.startsWith("LUT_3D_SIZE")) {
      size = Number.parseInt(trimmed.split(" ")[1])
    } else if (trimmed && !trimmed.startsWith("#") && !trimmed.startsWith("DOMAIN")) {
      const parts = trimmed.split(/\s+/).map(Number)
      if (parts.length === 3 && !isNaN(parts[0])) {
        colors.push(parts)
      }
    }
  }

  if (size === 0) size = Math.round(Math.cbrt(colors.length))

  // Create a 2D representation of the 3D LUT
  const lutWidth = size * size
  const lutHeight = size
  const canvas = document.createElement("canvas")
  canvas.width = lutWidth
  canvas.height = lutHeight
  const ctx = canvas.getContext("2d")!
  const imageData = ctx.createImageData(lutWidth, lutHeight)

  for (let b = 0; b < size; b++) {
    for (let g = 0; g < size; g++) {
      for (let r = 0; r < size; r++) {
        const index = r + g * size + b * size * size
        const x = r + b * size
        const y = g
        const pixelIndex = (y * lutWidth + x) * 4

        if (colors[index]) {
          imageData.data[pixelIndex] = Math.round(colors[index][0] * 255)
          imageData.data[pixelIndex + 1] = Math.round(colors[index][1] * 255)
          imageData.data[pixelIndex + 2] = Math.round(colors[index][2] * 255)
          imageData.data[pixelIndex + 3] = 255
        }
      }
    }
  }

  return { data: imageData, name: title }
}

export async function parse3DLLUT(file: File): Promise<{ data: ImageData; name: string }> {
  const text = await file.text()
  const lines = text.split("\n")

  const colors: number[][] = []
  const title = file.name.replace(/\.3dl$/i, "")
  let maxValue = 4095 // Default 12-bit

  for (const line of lines) {
    const trimmed = line.trim()

    // Skip comments and empty lines
    if (!trimmed || trimmed.startsWith("#")) continue

    // Check for header line (mesh size definition like "0 64 128 192...")
    // or data lines (RGB values)
    const parts = trimmed.split(/\s+/).map(Number)

    if (parts.length === 3 && !isNaN(parts[0]) && !isNaN(parts[1]) && !isNaN(parts[2])) {
      // RGB data line
      colors.push(parts)
      // Track max value to determine bit depth
      maxValue = Math.max(maxValue, parts[0], parts[1], parts[2])
    }
  }

  // Determine bit depth from max value
  let bitDepth = 4095 // 12-bit default
  if (maxValue <= 255)
    bitDepth = 255 // 8-bit
  else if (maxValue <= 1023)
    bitDepth = 1023 // 10-bit
  else if (maxValue <= 4095)
    bitDepth = 4095 // 12-bit
  else if (maxValue <= 65535) bitDepth = 65535 // 16-bit

  // Calculate LUT size (cube root of color count)
  const size = Math.round(Math.cbrt(colors.length))

  // Create a 2D representation of the 3D LUT
  const lutWidth = size * size
  const lutHeight = size
  const canvas = document.createElement("canvas")
  canvas.width = lutWidth
  canvas.height = lutHeight
  const ctx = canvas.getContext("2d")!
  const imageData = ctx.createImageData(lutWidth, lutHeight)

  // We need to match the iteration order with how we read and apply the LUT
  for (let b = 0; b < size; b++) {
    for (let g = 0; g < size; g++) {
      for (let r = 0; r < size; r++) {
        const index = r * size * size + g * size + b
        const x = r + b * size
        const y = g
        const pixelIndex = (y * lutWidth + x) * 4

        if (colors[index]) {
          // Normalize to 0-255 range - 3DL stores as R, G, B in each line
          imageData.data[pixelIndex] = Math.round((colors[index][0] / bitDepth) * 255)
          imageData.data[pixelIndex + 1] = Math.round((colors[index][1] / bitDepth) * 255)
          imageData.data[pixelIndex + 2] = Math.round((colors[index][2] / bitDepth) * 255)
          imageData.data[pixelIndex + 3] = 255
        }
      }
    }
  }

  return { data: imageData, name: title }
}

export async function parseLUTFromText(text: string, name: string): Promise<{ data: ImageData; name: string }> {
  const extension = name.toLowerCase().split(".").pop()

  if (extension === "3dl") {
    return parse3DLLUTFromText(text, name)
  }

  return parseCubeLUTFromText(text, name)
}

function parseCubeLUTFromText(text: string, name: string): { data: ImageData; name: string } {
  const lines = text.split("\n")

  let size = 0
  const colors: number[][] = []
  let title = name.replace(".cube", "").replace(".CUBE", "")

  for (const line of lines) {
    const trimmed = line.trim()

    if (trimmed.startsWith("TITLE")) {
      title = trimmed.replace("TITLE", "").replace(/"/g, "").trim()
    } else if (trimmed.startsWith("LUT_3D_SIZE")) {
      size = Number.parseInt(trimmed.split(" ")[1])
    } else if (trimmed && !trimmed.startsWith("#") && !trimmed.startsWith("DOMAIN")) {
      const parts = trimmed.split(/\s+/).map(Number)
      if (parts.length === 3 && !isNaN(parts[0])) {
        colors.push(parts)
      }
    }
  }

  if (size === 0) size = Math.round(Math.cbrt(colors.length))

  const lutWidth = size * size
  const lutHeight = size
  const canvas = document.createElement("canvas")
  canvas.width = lutWidth
  canvas.height = lutHeight
  const ctx = canvas.getContext("2d")!
  const imageData = ctx.createImageData(lutWidth, lutHeight)

  for (let b = 0; b < size; b++) {
    for (let g = 0; g < size; g++) {
      for (let r = 0; r < size; r++) {
        const index = r + g * size + b * size * size
        const x = r + b * size
        const y = g
        const pixelIndex = (y * lutWidth + x) * 4

        if (colors[index]) {
          imageData.data[pixelIndex] = Math.round(colors[index][0] * 255)
          imageData.data[pixelIndex + 1] = Math.round(colors[index][1] * 255)
          imageData.data[pixelIndex + 2] = Math.round(colors[index][2] * 255)
          imageData.data[pixelIndex + 3] = 255
        }
      }
    }
  }

  return { data: imageData, name: title }
}

function parse3DLLUTFromText(text: string, name: string): { data: ImageData; name: string } {
  const lines = text.split("\n")

  const colors: number[][] = []
  const title = name.replace(/\.3dl$/i, "")
  let maxValue = 4095

  for (const line of lines) {
    const trimmed = line.trim()

    if (!trimmed || trimmed.startsWith("#")) continue

    const parts = trimmed.split(/\s+/).map(Number)

    if (parts.length === 3 && !isNaN(parts[0]) && !isNaN(parts[1]) && !isNaN(parts[2])) {
      colors.push(parts)
      maxValue = Math.max(maxValue, parts[0], parts[1], parts[2])
    }
  }

  let bitDepth = 4095
  if (maxValue <= 255) bitDepth = 255
  else if (maxValue <= 1023) bitDepth = 1023
  else if (maxValue <= 4095) bitDepth = 4095
  else if (maxValue <= 65535) bitDepth = 65535

  const size = Math.round(Math.cbrt(colors.length))

  const lutWidth = size * size
  const lutHeight = size
  const canvas = document.createElement("canvas")
  canvas.width = lutWidth
  canvas.height = lutHeight
  const ctx = canvas.getContext("2d")!
  const imageData = ctx.createImageData(lutWidth, lutHeight)

  for (let b = 0; b < size; b++) {
    for (let g = 0; g < size; g++) {
      for (let r = 0; r < size; r++) {
        const index = r * size * size + g * size + b
        const x = r + b * size
        const y = g
        const pixelIndex = (y * lutWidth + x) * 4

        if (colors[index]) {
          imageData.data[pixelIndex] = Math.round((colors[index][0] / bitDepth) * 255)
          imageData.data[pixelIndex + 1] = Math.round((colors[index][1] / bitDepth) * 255)
          imageData.data[pixelIndex + 2] = Math.round((colors[index][2] / bitDepth) * 255)
          imageData.data[pixelIndex + 3] = 255
        }
      }
    }
  }

  return { data: imageData, name: title }
}

export async function parseLUT(file: File): Promise<{ data: ImageData; name: string }> {
  const extension = file.name.toLowerCase().split(".").pop()

  if (extension === "3dl") {
    return parse3DLLUT(file)
  }

  // Default to CUBE format
  return parseCubeLUT(file)
}

export function applyLUT(imageData: ImageData, lutData: ImageData, intensity: number): ImageData {
  const size = lutData.height
  const result = new ImageData(new Uint8ClampedArray(imageData.data), imageData.width, imageData.height)

  const factor = intensity / 100

  for (let i = 0; i < result.data.length; i += 4) {
    const r = result.data[i] / 255
    const g = result.data[i + 1] / 255
    const b = result.data[i + 2] / 255

    const rIndex = Math.floor(r * (size - 1))
    const gIndex = Math.floor(g * (size - 1))
    const bIndex = Math.floor(b * (size - 1))

    const x = rIndex + bIndex * size
    const y = gIndex
    const lutIndex = (y * lutData.width + x) * 4

    const newR = lutData.data[lutIndex]
    const newG = lutData.data[lutIndex + 1]
    const newB = lutData.data[lutIndex + 2]

    result.data[i] = Math.round(result.data[i] * (1 - factor) + newR * factor)
    result.data[i + 1] = Math.round(result.data[i + 1] * (1 - factor) + newG * factor)
    result.data[i + 2] = Math.round(result.data[i + 2] * (1 - factor) + newB * factor)
  }

  return result
}
