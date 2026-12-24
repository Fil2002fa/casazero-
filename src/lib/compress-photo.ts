/**
 * Foto della segnalazione, preparata nel browser: lato lungo 1600 px, JPEG.
 * Ridisegnarla su canvas toglie anche i metadati, posizione GPS compresa.
 */
const MAX_SIDE = 1600

export async function compressPhoto(file: File): Promise<Blob | null> {
  let bitmap: ImageBitmap | null = null
  try {
    // from-image: la foto resta dritta anche se il telefono la salva ruotata.
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
    const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(bitmap.width * scale))
    canvas.height = Math.max(1, Math.round(bitmap.height * scale))
    const ctx = canvas.getContext('2d')
    if (!ctx) return null
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    return await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.82))
  } catch (err) {
    console.error('[compress-photo] foto non leggibile', err)
    return null
  } finally {
    bitmap?.close()
  }
}
