/**
 * Dịch vụ nén ảnh client-side bằng <canvas> xuất image/jpeg
 * (ổn định nhất trên iOS Safari & Android Chrome).
 *
 * Tạo 2 bản cho mỗi ảnh:
 * - Ảnh chính (full_blob): cạnh dài tối đa 1200px, chất lượng 0.78
 * - Thumbnail (thumb_blob): cạnh dài tối đa 360px, chất lượng 0.72
 */

const FULL_MAX_EDGE = 1200
const FULL_QUALITY = 0.78
const THUMB_MAX_EDGE = 360
const THUMB_QUALITY = 0.72

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = (err) => reject(new Error('Không thể đọc file ảnh này'))
    img.src = src
  })
}

function calculateSize(width, height, maxEdge) {
  if (width <= maxEdge && height <= maxEdge) {
    return { width, height }
  }
  if (width >= height) {
    const ratio = maxEdge / width
    return { width: maxEdge, height: Math.max(1, Math.round(height * ratio)) }
  }
  const ratio = maxEdge / height
  return { width: Math.max(1, Math.round(width * ratio)), height: maxEdge }
}

function renderResizedJpeg(img, maxEdge, quality) {
  return new Promise((resolve, reject) => {
    const { width, height } = calculateSize(img.naturalWidth || img.width, img.naturalHeight || img.height, maxEdge)
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')
    if (!ctx) {
      reject(new Error('Trình duyệt không hỗ trợ Canvas 2D'))
      return
    }
    // Nền trắng cho ảnh PNG/HEIC có vùng trong suốt trước khi xuất JPEG
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, width, height)
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(img, 0, 0, width, height)

    canvas.toBlob(
      (blob) => {
        // Giải phóng bộ nhớ canvas ngay sau khi xuất blob
        canvas.width = 0
        canvas.height = 0
        if (!blob) {
          reject(new Error('Không thể nén ảnh sang JPEG'))
          return
        }
        resolve({ blob, width, height })
      },
      'image/jpeg',
      quality
    )
  })
}

/**
 * Nén 1 File/Blob ảnh thành bộ { full_blob, thumb_blob } cùng thống kê dung lượng.
 * Luôn giải phóng URL.createObjectURL trong finally để tránh rò rỉ bộ nhớ trên điện thoại.
 */
export async function compressImageFile(file) {
  const objectUrl = URL.createObjectURL(file)
  try {
    const img = await loadImage(objectUrl)
    const fullResult = await renderResizedJpeg(img, FULL_MAX_EDGE, FULL_QUALITY)
    const thumbResult = await renderResizedJpeg(img, THUMB_MAX_EDGE, THUMB_QUALITY)

    const originalSize = file.size || fullResult.blob.size
    const compressedSize = fullResult.blob.size + thumbResult.blob.size
    const savingsPercent =
      originalSize > 0 ? Math.max(0, Math.round(((originalSize - fullResult.blob.size) / originalSize) * 100)) : 0

    return {
      full_blob: fullResult.blob,
      thumb_blob: thumbResult.blob,
      original_size_bytes: originalSize,
      compressed_size_bytes: compressedSize,
      full_size_bytes: fullResult.blob.size,
      thumb_size_bytes: thumbResult.blob.size,
      width: fullResult.width,
      height: fullResult.height,
      savings_percent: savingsPercent
    }
  } finally {
    URL.revokeObjectURL(objectUrl)
  }
}
