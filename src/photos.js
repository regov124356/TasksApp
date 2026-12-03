const MAX_SIDE = 1280
const MAX_LEN = 700_000
const THUMB_SIDE = 200

function load(file) {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = reject
    img.src = URL.createObjectURL(file)
  })
}

function draw(img, side, quality) {
  const scale = Math.min(1, side / Math.max(img.width, img.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(img.width * scale)
  canvas.height = Math.round(img.height * scale)
  canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height)
  return canvas.toDataURL('image/jpeg', quality)
}

export async function compress(file) {
  const img = await load(file)
  let side = MAX_SIDE
  let quality = 0.75
  let full = draw(img, side, quality)
  while (full.length > MAX_LEN && side >= 400) {
    if (quality > 0.5) quality -= 0.1
    else side = Math.round(side * 0.8)
    full = draw(img, side, quality)
  }
  const thumb = draw(img, THUMB_SIDE, 0.6)
  URL.revokeObjectURL(img.src)
  return { full, thumb }
}

export const compressAll = files => Promise.all([...files].map(compress))
