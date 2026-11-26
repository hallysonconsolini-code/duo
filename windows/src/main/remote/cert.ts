// Certificado autoassinado do anfitrião, gerado na primeira vez que o modo anfitrião liga.
// O cliente fixa a impressão digital (SHA-256) no pareamento; não há CA.
import { X509Certificate } from 'node:crypto'
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { generate } from 'selfsigned'

export interface HostCert {
  key: string
  cert: string
  /** SHA-256 do DER, "AB:CD:…" (o mesmo formato do fingerprint256 do Node). */
  fingerprint: string
}

export function fingerprintOf(certPem: string): string {
  return new X509Certificate(certPem).fingerprint256
}

/** Lê o certificado do disco ou gera um novo (chave só com permissão do dono). */
export async function loadOrCreateCert(keyFile: string, certFile: string, name: string): Promise<HostCert> {
  if (existsSync(keyFile) && existsSync(certFile)) {
    const key = readFileSync(keyFile, 'utf8')
    const cert = readFileSync(certFile, 'utf8')
    try {
      return { key, cert, fingerprint: fingerprintOf(cert) }
    } catch {
      // arquivo corrompido: gera outro (os clientes vão precisar parear de novo)
    }
  }
  const now = new Date()
  const pems = await generate([{ name: 'commonName', value: `Duo ${name}` }], {
    keyType: 'ec',
    curve: 'P-256',
    algorithm: 'sha256',
    notBeforeDate: now,
    notAfterDate: new Date(now.getTime() + 20 * 365 * 24 * 3600 * 1000),
  })
  mkdirSync(dirname(keyFile), { recursive: true })
  writeFileSync(keyFile, pems.private, { mode: 0o600 })
  try {
    chmodSync(keyFile, 0o600)
  } catch {
    // Windows: a pasta do usuário já é privada
  }
  writeFileSync(certFile, pems.cert)
  return { key: pems.private, cert: pems.cert, fingerprint: fingerprintOf(pems.cert) }
}
