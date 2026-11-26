import { randomBytes } from 'node:crypto'
import { type IncomingMessage, type ServerResponse, createServer } from 'node:http'
import type { AddressInfo } from 'node:net'

export interface BridgeRequest {
  method: string
  path: string
  headers: IncomingMessage['headers']
  body: Buffer
}

export interface BridgeResponse {
  status: number
  json?: unknown
}

const MAX_BODY = 32 << 20

/**
 * Servidor HTTP mínimo em 127.0.0.1, porta aleatória (Bridge.swift). Recebe os hooks e as
 * chamadas MCP dos Claude Code dos painéis. Toda requisição precisa do token gerado a cada
 * abertura do app; o painel de origem vem no header X-Duo-Pane.
 */
export class Bridge {
  readonly token = randomBytes(32).toString('hex')
  port = 0

  constructor(private readonly handler: (req: BridgeRequest) => Promise<BridgeResponse>) {}

  start(): Promise<void> {
    const server = createServer((req, res) => this.accept(req, res))
    // As chamadas wait_for_pane ficam abertas até 15 min.
    server.requestTimeout = 0
    server.headersTimeout = 60_000
    server.keepAliveTimeout = 5_000
    return new Promise((resolve, reject) => {
      server.once('error', reject)
      server.listen(0, '127.0.0.1', () => {
        this.port = (server.address() as AddressInfo).port
        resolve()
      })
    })
  }

  private accept(req: IncomingMessage, res: ServerResponse): void {
    const chunks: Buffer[] = []
    let size = 0
    req.on('data', (chunk: Buffer) => {
      size += chunk.length
      if (size > MAX_BODY) {
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', async () => {
      let response: BridgeResponse
      if (req.headers.authorization !== `Bearer ${this.token}`) {
        response = { status: 401 }
      } else {
        try {
          response = await this.handler({
            method: req.method ?? 'GET',
            path: req.url ?? '/',
            headers: req.headers,
            body: Buffer.concat(chunks),
          })
        } catch (error) {
          console.error('Duo: erro na ponte:', error)
          response = { status: 500 }
        }
      }
      if (res.destroyed) return
      if (response.json !== undefined) {
        const body = Buffer.from(JSON.stringify(response.json))
        res.writeHead(response.status, { 'Content-Type': 'application/json', 'Content-Length': body.length })
        res.end(body)
      } else {
        res.writeHead(response.status, { 'Content-Length': 0 })
        res.end()
      }
    })
  }
}
