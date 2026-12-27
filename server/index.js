import { createApp } from './app.js'
const dev = process.argv.includes('--dev')
const port = Number(process.env.PORT || 3210)
const host = process.env.HOST || '127.0.0.1'
const app = await createApp({ dev })
app.server.listen(port, host, () =>
  console.log(`Krikbuzz Live running at http://localhost:${port}`),
)
