import { createHash } from 'node:crypto'
import { mkdir, rename } from 'node:fs/promises'
import { createWriteStream } from 'node:fs'
import { pipeline } from 'node:stream/promises'

const { url, expected, name } = process.argv.includes('--compact')
  ? {
      name: 'smollm2',
      url: 'https://huggingface.co/bartowski/SmolLM2-135M-Instruct-GGUF/resolve/09816acd5d99df7be770d85ea30822623dab342c/SmolLM2-135M-Instruct-Q5_K_M.gguf',
      expected: '731d0c9cf598dada9712242ceddcca88aa0502fc8f9b8f773917df9f9113463a',
    }
  : {
      name: 'qwen',
      url: 'https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct-GGUF/resolve/9217f5db79a29953eb74d5343926648285ec7e67/qwen2.5-0.5b-instruct-q4_k_m.gguf',
      expected: '74a4da8c9fdbcd15bd1f6d01d621410d31c6fc00986f5eb687824e7b93d7a9db',
    }
const path = 'models/' + name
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
  createWriteStream(path + '.part'),
)
if (hash.digest('hex') !== expected) throw Error('Model checksum mismatch')
await rename(path + '.part', path + '.gguf')
console.log('Verified', name)
