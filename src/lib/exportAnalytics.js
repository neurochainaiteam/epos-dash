// ---------------------------------------------------------------------------
// Analytics export — PDF / PNG / JPEG.
//
// html2canvas and jsPDF are heavy, so they're dynamically imported here and only
// pulled over the wire the first time the user actually exports. The capture
// preserves the dark theme; the PDF gets an on-brand header (logo + title).
// ---------------------------------------------------------------------------

const DARK_BG = '#0c0524'
const HEADER_VIOLET = [29, 1, 77] // #1D014D
const CYAN = [5, 215, 238] // #05D7EE
const SILVER = [225, 225, 225] // #E1E1E1

// Real brand mark (same asset as the sidebar), rasterised onto a transparent
// square so it sits cleanly on the violet header band.
function logoToPngDataUrl(src, size = 96) {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => {
      const c = document.createElement('canvas')
      c.width = size
      c.height = size
      const scale = Math.min(size / img.width, size / img.height)
      const w = img.width * scale
      const h = img.height * scale
      c.getContext('2d').drawImage(img, (size - w) / 2, (size - h) / 2, w, h)
      resolve(c.toDataURL('image/png'))
    }
    img.onerror = reject
    img.src = src
  })
}

function triggerDownload(dataUrl, filename) {
  const a = document.createElement('a')
  a.href = dataUrl
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
}

/**
 * @param {object} o
 * @param {'pdf'|'png'|'jpeg'} o.format
 * @param {HTMLElement} o.node     element to capture
 * @param {string} o.location      branch name (filename + PDF subtitle)
 * @param {string} o.date          e.g. "10-Jun-2026"
 */
export async function exportAnalytics({ format, node, location, date }) {
  if (!node) throw new Error('Nothing to export')

  const html2canvas = (await import('html2canvas')).default
  const canvas = await html2canvas(node, {
    backgroundColor: DARK_BG,
    scale: 2,
    useCORS: true,
    logging: false,
    windowWidth: node.scrollWidth,
  })

  const safeLoc = location.replace(/[^a-z0-9]+/gi, '-').replace(/(^-|-$)/g, '')
  const base = `NeuroChain-Analytics-${safeLoc}-${date}`

  if (format === 'png' || format === 'jpeg') {
    const mime = format === 'png' ? 'image/png' : 'image/jpeg'
    const ext = format === 'png' ? 'png' : 'jpg'
    triggerDownload(canvas.toDataURL(mime, 0.95), `${base}.${ext}`)
    return
  }

  // ---- PDF -----------------------------------------------------------------
  const { jsPDF } = await import('jspdf')
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' })
  const pageW = pdf.internal.pageSize.getWidth()
  const pageH = pdf.internal.pageSize.getHeight()

  // dark canvas
  pdf.setFillColor(12, 5, 36)
  pdf.rect(0, 0, pageW, pageH, 'F')

  // on-brand header band
  const headerH = 72
  pdf.setFillColor(...HEADER_VIOLET)
  pdf.rect(0, 0, pageW, headerH, 'F')
  // cyan rule under the header
  pdf.setFillColor(...CYAN)
  pdf.rect(0, headerH, pageW, 2, 'F')

  try {
    const { default: logoIcon } = await import('@/assets/neurochain-logo-icon.png')
    const logoPng = await logoToPngDataUrl(logoIcon, 96)
    pdf.addImage(logoPng, 'PNG', 28, 17, 38, 38)
  } catch {
    /* logo is decorative — skip if rasterising fails */
  }

  pdf.setTextColor(...CYAN)
  pdf.setFont('helvetica', 'bold')
  pdf.setFontSize(18)
  pdf.text('NeuroChain Ai', 78, 33)
  pdf.setTextColor(...SILVER)
  pdf.setFont('helvetica', 'normal')
  pdf.setFontSize(11)
  pdf.text(`Analytics  ·  ${location}  ·  ${date}`, 78, 51)

  // captured analytics image, fit within margins
  const margin = 24
  const top = headerH + 22
  let drawW = pageW - margin * 2
  let drawH = (canvas.height / canvas.width) * drawW
  const maxH = pageH - top - margin
  if (drawH > maxH) {
    drawH = maxH
    drawW = (canvas.width / canvas.height) * drawH
  }
  const x = (pageW - drawW) / 2
  pdf.addImage(canvas.toDataURL('image/png'), 'PNG', x, top, drawW, drawH)

  pdf.save(`${base}.pdf`)
}
