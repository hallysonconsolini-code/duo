// Gera build/icon.ico (Windows) a partir de PNGs quadrados, um por tamanho.
// Uso: node scripts/make-ico.mjs saida.ico 16.png 32.png 48.png 64.png 128.png 256.png
// O ícone vem do AppIcon.icns do app Swift (Resources/): extraia os PNGs com
// `iconutil -c iconset Resources/AppIcon.icns` (e `sips -z` para 48 e 64).
// Cada entrada do ICO guarda o PNG inteiro (aceito desde o Windows Vista).
import { readFileSync, writeFileSync } from 'node:fs'

const [out, ...files] = process.argv.slice(2)
if (!out || !files.length) throw new Error('uso: make-ico.mjs saida.ico a.png b.png …')
const images = files.map((f) => {
  const data = readFileSync(f)
  if (data.readUInt32BE(0) !== 0x89504e47) throw new Error(`${f} não é PNG`)
  return { data, width: data.readUInt32BE(16), height: data.readUInt32BE(20) }
}).sort((a, b) => a.width - b.width)
const header = Buffer.alloc(6)
header.writeUInt16LE(0, 0)
header.writeUInt16LE(1, 2) // ícone
header.writeUInt16LE(images.length, 4)
let offset = 6 + 16 * images.length
const entries = images.map(({ data, width, height }) => {
  const e = Buffer.alloc(16)
  e.writeUInt8(width >= 256 ? 0 : width, 0)
  e.writeUInt8(height >= 256 ? 0 : height, 1)
  e.writeUInt16LE(1, 4) // planos
  e.writeUInt16LE(32, 6) // bits por pixel
  e.writeUInt32LE(data.length, 8)
  e.writeUInt32LE(offset, 12)
  offset += data.length
  return e
})
writeFileSync(out, Buffer.concat([header, ...entries, ...images.map((i) => i.data)]))
console.log(`${out}: ${images.map((i) => i.width).join(', ')}`)
