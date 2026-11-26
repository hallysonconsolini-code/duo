# Duo remoto

Uma máquina é a **anfitriã**: roda os `claude`, tem as pastas e os worktrees. Outra é a **cliente**: mostra e controla os mesmos painéis ao vivo. As duas podem ser usadas ao mesmo tempo. Um Duo pode ser anfitrião e cliente ao mesmo tempo, e painéis locais e remotos convivem.

Código: `src/shared/remote.ts` (tipos e mensagens), `src/main/remote/host.ts`, `src/main/remote/client.ts`, `cert.ts`, `fsList.ts`. As telas ficam em `src/renderer/src/remote/` (Ajustes > Remoto, navegador de pastas e marca de remoto) e na nova equipe ("Onde").

## Transporte
- WebSocket sobre TLS (`wss://<endereço>:<porta>/duo/v1`), mensagens JSON em texto. Porta padrão 47800.
- O certificado é autoassinado (EC P-256), gerado na primeira vez que o modo anfitrião liga, em `host-key.pem` (permissão 0600) e `host-cert.pem` na pasta de dados.
- O anfitrião só escuta no endereço escolhido nos Ajustes: `127.0.0.1`, um IP da rede local, um IP do Tailscale (100.64.0.0/10) ou "todas as interfaces" (0.0.0.0), que só vale quando o usuário escolhe essa opção. O modo anfitrião vem desligado.
- Este servidor não tem relação com a ponte local (hooks, MCP `duo` e `/dev/*`), que continua só em 127.0.0.1 e com o token dela.

## Pareamento
1. No anfitrião, "Gerar código" cria um código de 6 dígitos, de uso único, válido por 5 minutos. A tela mostra também a impressão digital SHA-256 do certificado.
2. No cliente, "Verificar" abre só o TLS e mostra a impressão digital recebida. O usuário confere se é a mesma da tela do anfitrião.
3. O cliente manda `{t:'pair', code}`. O cliente só envia isso se o certificado da conexão for o conferido no passo 2.
4. O anfitrião responde `{t:'paired', token}`: um token de 256 bits que só aparece aqui. O anfitrião guarda só o SHA-256 dele em `host.json`. O cliente guarda o token e a impressão digital em `remotes.json` (permissão 0600).
- **Limites:** cada erro de código bloqueia o IP por 2s, 4s, 8s… (até 5 min). Com 5 erros, o código cai e é preciso gerar outro.
- **Revogar:** o anfitrião remove o dispositivo da lista e derruba a conexão (`{t:'bye'}`). O cliente não tenta reconectar.

## Conexão
- Em toda conexão, o cliente confere a impressão digital do certificado antes de mandar `{t:'hello', token}`. Se for diferente, ele não manda o token, não reconecta e pede para parear de novo.
- O anfitrião compara o hash do token em tempo constante. A primeira mensagem precisa chegar em 10s.
- Tokens e códigos nunca vão para log.
- O cliente reconecta sozinho com espera crescente (1s → 30s), menos depois de `bye`.
- O anfitrião manda `ping` a cada 20s e fecha conexões mortas.

## Mensagens
Cliente → anfitrião:

| Mensagem | O que é |
| --- | --- |
| `hello` / `pair` | Primeira mensagem (token ou código). |
| `req {id, m, a}` | Pedido. `m` é um destes, e o anfitrião recusa qualquer outro: `openTeam`, `newMember`, `chooseRole`, `addPane`, `closePane`, `restartPane`, `closeWorkspace`, `layoutApply`, `layoutBalance`, `layoutRemoveEmpty`, `layoutSetZones`, `paneMoveToZone`, `paneMoveToNewZone`, `paneSwap`, `layoutSave`, `layoutRemove`, `listDir`, `ptyScreen`. |
| `in {p, d}` | Teclas num painel. |
| `size {p, cols, rows}` | Tamanho que esta tela tem para o painel. |

Anfitrião → cliente:

| Mensagem | O que é |
| --- | --- |
| `welcome` | Autenticado. Logo depois vem um `state`. |
| `state {s}` | Snapshot inteiro: workspaces, estado vivo de cada painel (status, título, modelo, tamanho do PTY), contas (nome e cor) e nome da máquina. Vai a cada mudança, agrupado em 50ms. É pequeno, então substitui o anterior em vez de usar diffs. |
| `catalog {c}` | Papéis, equipes e layouts do anfitrião: logo depois do `welcome` e a cada mudança. No renderer, `onRemoteCatalog`. |
| `out {p, d}` | Saída do terminal de cada painel, incremental, para todos os clientes. |
| `res {id, ok, r \| e}` | Resposta de um `req`. |
| `notice {n}` | "Painel terminou". Vai sempre; o cliente mostra conforme as preferências dele. |
| `teamDone {e}` | "Equipe terminou". O cliente toca o som e manda a notificação pela mesma regra e com as preferências dele. |
| `bye {reason}` | Motivo antes de fechar. |

- **Tela inicial:** o cliente pede `ptyScreen`, e o anfitrião devolve a tela do xterm headless serializada. A saída que chega antes da resposta já está nela e é descartada, porque mensagens na mesma conexão chegam em ordem.
- **Painéis do claude.ai** não são espelhados: cada máquina abre o seu.
- **O que fica no anfitrião:** `systemPrompt` e o caminho do transcript não saem de lá.
- **Ações que encerram Claude Code** (fechar painel ou workspace remoto) pedem confirmação na tela do cliente; o anfitrião não mostra diálogo.

## Regra de tamanho com várias telas
Cada tela (a janela do anfitrião e cada conexão de cliente) informa o tamanho que tem para cada painel. O PTY usa o tamanho da **última tela que digitou** naquele painel, como o tmux com `window-size latest`. Antes de qualquer digitação, vale a primeira tela que informou um tamanho. Quando a tela dona sai (cliente desconecta), o tamanho volta para a janela do anfitrião, se ela mostra o painel, ou para outra tela que ainda mostra.

As outras telas desenham o terminal no tamanho real do PTY (`runtime.cols/rows` no estado), cortado ou com sobra. Digitar numa tela a torna dona, e o terminal se ajusta a ela.

## No cliente
- Estado de cada anfitrião em `RemoteHostStatus.state`: `connected`, `reconnecting` (tenta de novo sozinho), `revoked` (token recusado), `certChanged` (certificado diferente do fixado; pareie de novo) ou `error`.
- `openTeam` vindo de um cliente não muda a aba selecionada no anfitrião.
- Modelos de layout salvos ou apagados num workspace remoto ficam no anfitrião.
- Os workspaces do anfitrião entram no `AppState.workspaces` com `remote: {hostID, hostName, connected}`. A aba mostra o nome da máquina, riscado quando cai a conexão.
- O estado vivo entra em `runtime`, e as contas do anfitrião em `remoteAccounts`.
- A aba selecionada é de cada máquina: escolher um workspace remoto não muda nada no anfitrião.
- **IPCs que já reconhecem painéis e workspaces remotos e encaminham pela rede:** `ptyInput`, `ptyResize`, `ptySnapshot`, `newMember`, `chooseRole`, `addPane`, `closePane`, `restartPane`, `closeWorkspace`, `selectWorkspace`, `layout*` e `pane*`.
- **Montar equipe remota:** `remoteCatalog(hostID)` devolve os papéis e equipes de lá, e `remoteOpenTeam(hostID, request)` abre a equipe, com contas do anfitrião (`remoteAccounts`). A pasta vem do navegador `remoteListDir`.

## Testar numa máquina só
Rode duas instâncias com `DUO_DATA_DIR` diferentes. O anfitrião escuta em 127.0.0.1 numa porta livre, e o cliente pareia com `127.0.0.1:<porta>`. Com `DUO_DEV_CDP` em portas diferentes, dá para automatizar os dois pelo DevTools Protocol.
