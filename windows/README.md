# Duo para Windows

Electron + React + TypeScript. Porte do app Mac (`../Sources/Duo`), que não é tocado por este código.

## Scripts
- `npm run dev`: abre o app em desenvolvimento (também funciona no Mac, como fumaça).
- `npm run typecheck`: TypeScript do main/preload e do renderer.
- `npm run build`: compila para `out/`.
- `npm run dist`: gera o instalador NSIS x64 em `release/Duo-Setup-<versão>.exe`.

## Estrutura
- `src/main`: processo principal.
  - `cockpit.ts`: estado vivo, hooks de status e servidor MCP `duo` (porte do Cockpit.swift).
  - `bridge.ts`: HTTP só em 127.0.0.1, porta e token novos a cada abertura, header `X-Duo-Pane`.
  - `terminal.ts`: um Claude Code por painel em node-pty (ConPTY no Windows), espelhado num xterm headless para o `read_pane`.
  - `claudeCommand.ts`: acha o `claude` no PATH (`claude.exe`, shim `claude.cmd` do npm rodado como `node cli.js`, senão `cmd.exe /c`).
  - `stores.ts`, `paths.ts`: contas e workspaces em `%APPDATA%\Duo` (JSON igual ao do Mac).
  - `roleStore.ts`, `teamStore.ts`: papéis (roles.json), equipes (teams.json) e última conta por papel (team-accounts.json).
  - `zones.ts`, `layoutStore.ts`: operações de zona do workspace e modelos salvos (layouts.json).
  - `worktrees.ts`: `.claude/worktrees/duo-pN` na branch `duo/pN` quando há 2+ membros que escrevem código.
- `src/preload`: `window.duo` (IPC tipado em `src/shared/ipc.ts`).
- `src/renderer`: React. `layout/PaneGrid.tsx` posiciona tudo em absoluto e numa ordem de DOM fixa (por id); arrastar, trocar de modelo e redimensionar só mudam retângulos. Um xterm.js por painel, guardado fora do React (`terminals.ts`), então mover painéis não recria o terminal.
- `src/shared`: tipos, papéis, equipes e `layout.ts` (árvore de zonas e grid, porte puro de SplitLayout/GridLayout). O renderer só usa `import type` de `roles.ts`/`teams.ts`.

`npm run dev` roda antes `scripts/dev-deps.mjs`: com npm que não roda scripts de instalação, baixa o Electron e torna executável o spawn-helper do node-pty.

## Variáveis de desenvolvimento
- `DUO_DATA_DIR`: pasta de dados. Fora do Windows o padrão é `Duo Windows Dev`, para não misturar com o app Mac.
- `DUO_CLAUDE`: caminho absoluto do executável do Claude Code (Windows).
- `DUO_SNAPSHOT=/caminho.png` e `DUO_SNAPSHOT_DELAY=6`: salva um PNG da janela.
- `DUO_DEV_CDP=<porta>`: abre o DevTools Protocol em 127.0.0.1 para testes (chamar `window.duo.*`). Só fora do app empacotado.
- `DUO_DEV_INPUT=1`: libera `POST /dev/input` na ponte, que digita bytes crus num painel. Só fora do app empacotado.
