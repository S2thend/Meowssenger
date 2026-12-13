// Re-encode a local square thumbnail so the original image and its metadata
// never become part of the user record or travel to an image hosting service.
export async function avatarThumbnail(file: File) {
  if (!['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(file.type) || file.size > 12 * 1024 * 1024) {
    throw new Error('Choose a PNG, JPEG, WebP or GIF up to 12 MB.')
  }
  const url = URL.createObjectURL(file)
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    const { naturalWidth: width, naturalHeight: height } = image
    const edge = Math.min(width, height)
    if (!edge) throw new Error()
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 192
    const context = canvas.getContext('2d')!
    context.fillStyle = '#f1f1e9'
    context.fillRect(0, 0, 192, 192)
    context.imageSmoothingQuality = 'high'
    context.drawImage(image, (width - edge) / 2, (height - edge) / 2, edge, edge, 0, 0, 192, 192)
    return canvas.toDataURL('image/jpeg', 0.88)
  } catch { throw new Error('Choose a valid avatar image.') }
  finally { URL.revokeObjectURL(url) }
}
