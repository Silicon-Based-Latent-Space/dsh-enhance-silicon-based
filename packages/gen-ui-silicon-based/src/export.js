// Bound both canvas dimensions and memory, including very long sequence diagrams.
export function pngSize({ width, height }) {
  if (![width, height].every(value => Number.isFinite(value) && value > 0)) {
    throw new RangeError('Invalid diagram size')
  }
  const scale = Math.min(2, 8192 / width, 8192 / height, Math.sqrt(16_777_216 / width / height))
  return [width, height].map(value => Math.max(1, Math.floor(value * scale)))
}

async function rasterize(image) {
  const [width, height] = pngSize(image)
  const source = new Image()
  // Chromium taints the canvas for blob-backed SVGs containing foreignObject.
  // Use a self-contained data URL for decoding the already sanitized SVG.
  source.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(image.svg)}`
  await source.decode()
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  try {
    canvas.getContext('2d').drawImage(source, 0, 0, width, height)
    return await new Promise((resolve, reject) => {
      canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('PNG encoding failed')), 'image/png')
    })
  } finally {
    canvas.width = canvas.height = 0
  }
}

export async function download(image, format) {
  if (format !== 'svg' && format !== 'png') throw new RangeError('Unsupported diagram format')
  const link = document.createElement('a')
  link.download = `mermaid.${format}`
  const png = format === 'png' ? URL.createObjectURL(await rasterize(image)) : null
  try {
    link.href = png ?? image.src
    link.click()
  } finally {
    // The preview owns the SVG URL. Give the browser time to consume a PNG URL.
    if (png) setTimeout(() => URL.revokeObjectURL(png), 30_000)
  }
}
