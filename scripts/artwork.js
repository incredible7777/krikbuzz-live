import sharp from 'sharp'
await sharp('artwork/stadium.png').webp({ quality: 89 }).toFile('public/stadium.webp')
for (const size of [192, 512]) {
  const icon = await sharp('public/logo.svg', { density: 1400 })
    .resize(Math.floor(size * 0.82))
    .png()
    .toBuffer()
  await sharp({ create: { width: size, height: size, channels: 3, background: '#090d14' } })
    .composite([{ input: icon }])
    .png()
    .toFile('public/icon-' + size + '.png')
}
