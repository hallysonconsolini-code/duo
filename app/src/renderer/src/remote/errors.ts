// Erros do Duo remoto em português claro (os do sistema chegam em inglês, com códigos).

const BY_CODE: [RegExp, string][] = [
  [/ECONNREFUSED/, 'Nada respondeu nesse endereço. Confira se o modo anfitrião está ligado e se a porta está certa.'],
  [/ETIMEDOUT|EHOSTUNREACH|ENETUNREACH|EHOSTDOWN|timed out|handshake has timed out/i,
    'Não alcancei a outra máquina. Confira o IP e se as duas estão na mesma rede ou no Tailscale.'],
  [/ENOTFOUND|EAI_AGAIN/, 'Não encontrei esse nome de máquina. Confira o endereço ou use o IP.'],
  [/ECONNRESET|EPIPE|socket hang up|socket disconnected/i, 'A outra máquina encerrou a conexão. Tente de novo.'],
  [/EPROTO|wrong version number|SSL routines|Unexpected server response/i,
    'Esse endereço respondeu, mas não parece um Duo anfitrião. Confira a porta.'],
  [/EADDRINUSE/, 'Essa porta já está em uso neste computador. Escolha outra.'],
  [/EADDRNOTAVAIL/, 'Esse IP não existe mais neste computador. Escolha outra interface.'],
  [/EACCES|EPERM/, 'O sistema não permitiu usar essa porta. Escolha outra.'],
]

/** Mensagem para a tela, sem o prefixo do IPC do Electron. */
export function remoteErrorText(error: unknown): string {
  const raw = (error instanceof Error ? error.message : String(error)).replace(
    /^Error invoking remote method '[^']+': (Error: )?/,
    '',
  )
  return BY_CODE.find(([pattern]) => pattern.test(raw))?.[1] ?? raw
}
