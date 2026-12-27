import { createHash } from 'node:crypto'
import { mkdir, rename } from 'node:fs/promises'
import { createWriteStream } from 'node:fs'
import { pipeline } from 'node:stream/promises'

const revision = '9217f5db79a29953eb74d5343926648285ec7e67'
const url =
  'https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct-GGUF/resolve/' +
  revision +
  '/qwen2.5-0.5b-instruct-q4_k_m.gguf'
const expected = '74a4da8c9fdbcd15bd1f6d01d621410d31c6fc00986f5eb687824e7b93d7a9db'
await mkdir('models', { recursive: true })
const response = await fetch(url, { signal: AbortSignal.timeout(900000) })
if (!response.ok) throw Error('Model download failed: ' + response.status)
const hash = createHash('sha256')
await pipeline(
  response.body,
  async function* (stream) {
    for await (const part of stream) {
      hash.update(part)
      yield part
    }
  },
  createWriteStream('models/qwen.part'),
)
if (hash.digest('hex') !== expected) throw Error('Model checksum mismatch')
await rename('models/qwen.part', 'models/qwen.gguf')
console.log('Verified Qwen2.5 0.5B Instruct (Q4_K_M)')
