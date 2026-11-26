# Duo (Electron): Mac e Windows

Electron + React + TypeScript. Passa a ser o Duo do Mac e do Windows; o app Swift (`../Sources/Duo`) será aposentado depois. Este código não toca nele.

## Transição no Mac
Os dois apps podem ficar instalados juntos:

| | App Swift | App Electron no Mac | App Electron no Windows |
| --- | --- | --- | --- |
| Nome | Duo | Duo Next | Duo |
| `appId` | `local.duo.claude` | `io.duo.next` | `com.hallysonconsolini.duo` |
| Dados | `~/Library/Application Support/Duo` | `~/Library/Application Support/Duo Next` | `%APPDATA%\Duo` |

- No Mac, os dados do app e o perfil do navegador (cookies, `localStorage`, painéis do claude.ai) ficam em `Duo Next`. O app nunca deve gravar na pasta `Duo`.
- Nada é migrado da pasta do app Swift. Contas, equipes e papéis começam do zero, e as contas extras pedem login de novo.
- Versões de desenvolvimento anteriores a esta mudança gravavam o perfil do navegador dentro da pasta `Duo`.

## Rodar em desenvolvimento
Requisitos:
- Node 22.12 ou mais novo. O pacote `electron` pede essa versão.
- Git (no Windows, o Git for Windows).
- Claude Code instalado e com login feito.

```
cd app
npm ci
npm run dev
```

No Mac, o `dev` usa a mesma pasta de dados do app instalado (`Duo Next`). Para testar sem mexer nela, use `DUO_DATA_DIR`.

### Problema do npm 11 e o `scripts/dev-deps.mjs`
O npm 11, ou um npm com `ignore-scripts`, pode não rodar os scripts de instalação das dependências. Além disso, o `electron` 45 não tem script de instalação: o binário é baixado à parte. Os sintomas são:
- falta o binário do Electron depois do `npm ci`;
- no macOS e no Linux, o `spawn-helper` do `node-pty` fica sem permissão de execução e os painéis não abrem.

O `scripts/dev-deps.mjs` roda sozinho antes do `npm run dev` (`predev`). Ele baixa o Electron, se faltar, e fora do Windows torna o `spawn-helper` executável. Ele também roda dentro do `dist:mac` (sem o `spawn-helper` executável, os painéis do app empacotado não abrem). Não roda antes de `build`, `dist` nem `dist:win`. Para rodar à mão:

```
node scripts/dev-deps.mjs
```

Se quiser abrir o app compilado sem passar pelo `dev` e o Electron não estiver baixado, use `node node_modules/electron/install.js`.

## Scripts
- `npm run dev`: abre o app em desenvolvimento.
- `npm run typecheck`: TypeScript do main/preload e do renderer.
- `npm run build`: compila para `out/`.
- `npm run dist:win`: compila e gera o instalador do Windows.
- `npm run dist:mac`: compila e gera os `.dmg` do Mac.
- `npm run dist`: o mesmo que `dist:win`.

## Gerar o .exe
```
npm ci
npm run typecheck
npm run dist
```

- Saída: `release/Duo-Setup-<versão>.exe` (instalador NSIS x64). A versão vem do `package.json`.
- O instalador é assistido (`oneClick: false`, `perMachine: false`): deixa escolher a pasta. Ele pode perguntar se a instalação é só para o seu usuário ou para todos; "só para mim" é a opção prevista.
- O app não é assinado e usa o ícone padrão do Electron. Na primeira abertura, o SmartScreen deve avisar.
- `--publish never`: o comando não publica nada.
- O `npmRebuild` está desligado: o `node-pty` usa o binário pronto para `win32-x64`.
- O caminho oficial é gerar no Windows (ou no CI). No Mac, só a versão descompactada (`electron-builder --win --x64 --dir`) foi testada.

## Gerar o .dmg (Mac)
```
npm ci
npm run typecheck
npm run dist:mac
```

- Configuração: `electron-builder.mac.yml`, que estende o `electron-builder.yml`.
- Saída: `release/Duo-Next-<versão>-arm64.dmg` e `release/Duo-Next-<versão>-x64.dmg`.
- Assinatura ad-hoc, sem certificado e sem notarização, como no app Swift. Em outro Mac, a primeira abertura precisa ser liberada em Ajustes do Sistema > Privacidade e Segurança > "Abrir mesmo assim".
- Usa o ícone padrão do Electron.
- Não há atualização automática no Mac.

## CI (GitHub Actions)
Arquivo: `../.github/workflows/app.yml`, com um job para cada sistema.

**Windows**
- Roda em `windows-latest`, com Node 22: `npm ci`, `npm run typecheck` e `npm run dist`.
- Dispara em push na `main` e em branches `duo/*-windows*` e `duo/*-app*`, quando há mudança em `app/**`.
- Também dispara em tags `v*`. Nesse caso o GitHub ignora o filtro de pastas, então qualquer tag `v*` gera o build.
- O instalador fica no artifact `duo-windows`, na página da execução (aba Actions).
- O Node 22 é necessário porque o `electron` 45 pede 22.12 ou mais novo.
- Em tag `v*`, a versão do app segue a tag, e o CI anexa o `.exe`, o `.blockmap` e o `latest.yml` à release dessa tag, criada pelo `scripts/release.sh` do Mac. Ele espera a release existir por até 10 minutos e não cria release nem tag.

**Mac**
- Roda em `macos-latest`, com os mesmos gatilhos: `npm ci`, `npm run typecheck` e `npm run dist:mac`.
- Os `.dmg` ficam no artifact `duo-next-mac`.
- Em tag `v*`, o `.dmg` **não** é anexado à release. O updater do app Swift pega o primeiro `.dmg` que encontrar e instalaria o app errado. Há um TODO no workflow para quando o Swift for aposentado.

## Atualização automática
- O app instalado procura versão nova 3s depois de abrir e em Ajuda > Procurar atualizações… (electron-updater, GitHub Releases de `hallysonconsolini-code/duo`).
- Com versão nova, aparece "↑ x.y.z disponível" na barra de título; clicar pergunta, baixa, fecha os painéis (eles retomam a conversa) e reinstala.
- O updater do Mac só pega o asset `.dmg` da release, então o `.exe` e o `latest.yml` não o atrapalham. Release só do Mac (sem `latest.yml`) conta como "sem atualização" no Windows.

## Atalhos no Windows
| Atalho | Ação |
| --- | --- |
| `Ctrl+Shift+T` | Novo membro, na conta do painel em foco. O painel pede o papel antes de iniciar. |
| `Ctrl+Shift+Alt+T` | Novo membro na conta seguinte. |
| `Ctrl+Alt+S` | Mostrar ou esconder a barra lateral. |
| `Ctrl+Enter` | Zoom no painel em foco (de novo, desfaz). Também no botão ⤢ da barra do painel. |
| `Ctrl+C` | Com texto selecionado, copia. Sem seleção, manda a interrupção ao Claude Code. |
| `Ctrl+V` | Cola texto. Com só imagem na área de transferência, o Claude Code lê a imagem. |

- `Ctrl+T` sozinho não é usado pelo Duo, porque é um atalho do próprio Claude Code.
- Selecionar com o mouse não copia; só `Ctrl+C` copia (inclusive o que o Claude Code seleciona com o mouse).
- Soltar arquivos num painel digita os caminhos no prompt, com aspas quando precisa, sem Enter.
- O menu fica escondido; `Alt` mostra.
- No seletor de papel dentro do painel: setas ou números escolhem, `Enter` abre e `Esc` fecha o painel.
- Em teclados ABNT2, `AltGr` equivale a `Ctrl+Alt`. Veja o teste no checklist.

## Estrutura
- `src/main`: processo principal.
  - `cockpit.ts`: estado vivo, hooks de status e servidor MCP `duo` (porte do Cockpit.swift).
  - `bridge.ts`: HTTP só em 127.0.0.1, porta e token novos a cada abertura, header `X-Duo-Pane`.
  - `terminal.ts`: um Claude Code por painel em node-pty (ConPTY no Windows), espelhado num xterm headless para o `read_pane`.
  - `claudeCommand.ts`: acha o `claude` no PATH (`claude.exe`, shim `claude.cmd` do npm rodado como `node cli.js`, senão `cmd.exe /c`).
  - `stores.ts`, `paths.ts`: contas e workspaces em `%APPDATA%\Duo` (JSON igual ao do Mac).
  - `web.ts`: painel do claude.ai (`<webview>` com partição `persist:duo-web-<conta>`, cookies separados por conta; links externos no navegador).
  - `updater.ts`: atualização automática.
  - `roleStore.ts`, `teamStore.ts`: papéis (roles.json), equipes (teams.json) e última conta por papel (team-accounts.json).
  - `zones.ts`, `layoutStore.ts`: operações de zona do workspace e modelos salvos (layouts.json).
  - `worktrees.ts`: `.claude/worktrees/duo-pN` na branch `duo/pN` quando há 2+ membros que escrevem código.
- `src/preload`: `window.duo` (IPC tipado em `src/shared/ipc.ts`).
- `src/renderer`: React. `layout/PaneGrid.tsx` posiciona tudo em absoluto e numa ordem de DOM fixa (por id); arrastar, trocar de modelo e redimensionar só mudam retângulos. Um xterm.js por painel, guardado fora do React (`terminals.ts`), então mover painéis não recria o terminal.
- `src/renderer/src/ui`: componentes próprios (porte de Controls.swift e Theme.swift). Não usamos controles nativos nas telas. `DUO_UI_GALLERY=1` abre a galeria.
- `src/renderer/src`: telas `TeamSetup.tsx` (nova equipe), `RoleEditor.tsx`, `RolePicker.tsx` (papel dentro do painel) e `Settings.tsx`; `notices/` tem sons e avisos.
- `resources/sounds`: sons dos avisos; vão para o pacote como `extraResources`.
- `src/shared`: tipos, papéis, equipes e `layout.ts` (árvore de zonas e grid, porte puro de SplitLayout/GridLayout). O renderer só usa `import type` de `roles.ts`/`teams.ts`.

## Variáveis de depuração
No app empacotado, só a `DUO_DATA_DIR` vale. O main ignora as outras variáveis de depuração.

| Variável | O que faz | No app empacotado |
| --- | --- | --- |
| `DUO_DATA_DIR=<pasta>` | Troca a pasta de dados. Use uma pasta temporária nos testes. O padrão é `%APPDATA%\Duo` no Windows e `Duo Next` no Mac. No Mac, o perfil do navegador acompanha essa pasta. | Funciona |
| `DUO_SNAPSHOT=<arquivo.png>` | Salva um PNG só da janela do Duo. `DUO_SNAPSHOT_DELAY` define a espera em segundos (padrão 6). | Ignorada |
| `DUO_UI_GALLERY=1` | Abre a galeria de componentes no lugar do app. | Ignorada |
| `DUO_DEV_INPUT=1` | Libera `POST /dev/input` na ponte, que digita bytes crus em um painel. | Ignorada |
| `DUO_DEV_CDP=<porta>` | Abre o DevTools Protocol em `127.0.0.1`, para testes automatizados. | Ignorada |

Há ainda a `DUO_CLAUDE=<caminho absoluto>`, que não é de depuração: no Windows, indica qual executável do Claude Code usar.

Exemplo no PowerShell:

```
$env:DUO_DATA_DIR = "$env:TEMP\duo-teste"
npm run dev
```

Ao usar `DUO_DEV_CDP`, escolha uma porta livre e confira se a janela encontrada é a da sua cópia do repositório antes de rodar qualquer script. Outra instância pode estar usando a porta.

## Testes no Windows
Veja [TESTE-WINDOWS.md](TESTE-WINDOWS.md).

## Transição do Duo Swift (Mac)
- Na primeira abertura no Mac (sem workspaces), o Duo Next oferece importar o Duo Swift de `~/Library/Application Support/Duo`. Depois, fica em Arquivo > Importar do Duo (Swift)….
- **O que entra:** contas, papéis, equipes, layouts e workspaces com painéis, retomando as conversas. Nada é duplicado.
- **Só leitura:** a pasta do Swift nunca é gravada, e os arquivos do Chromium que ficaram lá são ignorados.
- **Logins:** a Conta 1 usa `~/.claude`. As contas isoladas continuam usando `Accounts/<id>/claude` dentro da pasta do Swift (campo `claudeConfigPath`), então o login e as sessões seguem valendo. O Claude Code dessas contas continua gravando ali, como no Swift.
- O login do claude.ai (cookies do WebKit) não migra.
- Não deixe o mesmo workspace aberto nos dois apps ao mesmo tempo: os dois retomariam a mesma conversa.
- Teste com cópia: `DUO_SWIFT_DIR=<cópia>`, `DUO_DATA_DIR=<temporário>` e `DUO_CLAUDE=<claude falso>`. Com o falso, nenhuma sessão de verdade é retomada.

## Atualização no Mac
- O Squirrel.Mac (electron-updater) exige assinatura válida, e o Duo Next é assinado ad-hoc.
- Por isso o app procura `Duo-Next-<versão>-<arch>.dmg` na última release, baixa para Downloads, abre e explica o passo de arrastar, como o `Updater.swift`.
- O workflow só anexa o dmg à release com a variável `ATTACH_MAC_DMG=true`: o updater do Swift escolhe o primeiro asset `.dmg` da release, qualquer que seja o nome.

## Ícone
- `build/icon.icns` é o `Resources/AppIcon.icns` do app Swift.
- `build/icon.ico` e `build/icon.png` foram gerados a partir dele (`scripts/make-ico.mjs`, que explica como).
