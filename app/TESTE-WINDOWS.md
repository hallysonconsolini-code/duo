# Checklist de teste no Windows

Para seguir em um PC com Windows 10 ou 11. Cada linha é um teste. Marque `[x]` quando passar. Se falhar, anote o que apareceu na tela (ou tire um print só da janela do Duo).

Antes de começar, tenha o Claude Code instalado e com login, o Git for Windows instalado e uma pasta de teste que seja um repositório git com pelo menos um commit. Não use um projeto importante.

Os itens marcados com **(só o Windows confirma)** são os maiores riscos: não dá para validar no Mac. Os marcados com **(pendente)** dependem de algo que ainda não estava no app quando esta lista foi escrita; pule se a função não aparecer.

## Instalação e primeira abertura
- [ ] **(só o Windows confirma)** Abrir o `Duo-Setup-<versão>.exe` mostra o aviso do SmartScreen, e "Mais informações" > "Executar assim mesmo" permite continuar.
- [ ] O antivírus do Windows não bloqueia nem apaga o instalador ou o app.
- [ ] O instalador deixa escolher a pasta e, na opção só para o seu usuário (se ele perguntar), termina sem pedir senha de administrador.
- [ ] **(só o Windows confirma)** O app instalado abre pela primeira vez; se o SmartScreen ou o firewall avisar de novo, anote o texto.
- [ ] A janela abre com a barra de título, a barra lateral e "Nenhum workspace aberto".
- [ ] Abrir o Duo uma segunda vez traz a janela existente para a frente, sem abrir outra.
- [ ] A pasta `%APPDATA%\Duo` é criada.

## Achar o Claude Code
- [ ] **(só o Windows confirma)** Com o Claude Code do instalador nativo (`%USERPROFILE%\.local\bin\claude.exe`), um painel abre com o Claude Code.
- [ ] **(só o Windows confirma)** Com o Claude Code instalado pelo npm (`claude.cmd`), um painel abre com o Claude Code.
- [ ] **(só o Windows confirma)** Pelo npm, uma equipe com papel abre e o painel sabe o próprio papel (pergunte "qual é o seu papel?").
- [ ] Com o nome de usuário ou a pasta de instalação contendo espaço ou acento, o painel abre do mesmo jeito (anote se não for possível testar).
- [ ] Sem o Claude Code no PATH, o painel mostra uma mensagem de erro compreensível, e o app não fecha.
- [ ] Com a variável `DUO_CLAUDE` apontando para o caminho completo do executável, o Duo usa esse executável.

## Terminal
- [ ] Digitar no painel funciona, inclusive acentos (á, ç, ã) feitos com tecla morta.
- [ ] Os caracteres de caixa, os símbolos e as cores do Claude Code aparecem alinhados.
- [ ] Copiar um texto do terminal e colar no painel funciona.
- [ ] Redimensionar a janela ajusta o terminal sem cortar texto.
- [ ] Trocar de workspace e voltar mantém a tela do terminal.
- [ ] O botão ↻ reinicia o painel e continua a mesma conversa.
- [ ] Fechar o Duo encerra os processos do Claude Code (confira no Gerenciador de Tarefas).
- [ ] Reabrir o Duo retoma as conversas dos painéis.

## Hooks de status (curl)
- [ ] `curl --version` funciona no Prompt de Comando.
- [ ] **(só o Windows confirma)** Ao enviar uma mensagem, o estado do painel muda para "trabalhando".
- [ ] **(só o Windows confirma)** Quando o Claude termina, o estado volta para "pronto".
- [ ] **(só o Windows confirma)** Quando o Claude pede uma permissão, o estado muda para "aguardando você".
- [ ] **(só o Windows confirma)** Nenhum erro de hook aparece dentro do Claude Code, nem com o Git Bash instalado em `C:\Program Files\Git`.
- [ ] **(só o Windows confirma)** Nenhuma janela de console pisca na tela quando os hooks rodam.

## Conversa entre painéis
- [ ] Em um painel, pedir "use list_panes" mostra os outros painéis.
- [ ] Pedir ao p1 que mande uma mensagem de uma linha ao p2 faz a mensagem chegar e ser enviada.
- [ ] **(só o Windows confirma)** Uma mensagem de várias linhas pelo `send_to_pane` chega inteira, como uma colagem só, e é enviada uma única vez.
- [ ] **(só o Windows confirma)** Uma mensagem longa (mais de 50 linhas, com aspas, `%`, `&` e acentos) chega sem cortes nem caracteres trocados.
- [ ] Quando o p2 termina, a resposta chega sozinha no p1 como `[resposta de p2]`, uma única vez.
- [ ] `read_pane` devolve a última resposta do outro painel.
- [ ] `wait_for_pane` espera o outro painel terminar.
- [ ] **(só o Windows confirma)** `spawn_pane` com uma tarefa de várias linhas abre um painel novo, e a tarefa é enviada.

## Equipes, papéis e contas
- [ ] "Selecionar pasta…" abre o seletor do Windows, e a pasta escolhida aparece na tela de nova equipe.
- [ ] A Equipe padrão abre três painéis: gerente, dev sênior e dev júnior.
- [ ] Cada painel sobe com o modelo e o esforço escolhidos; se a conta usar outro modelo, o topo do painel avisa.
- [ ] Salvar uma equipe como template mantém o template depois de reabrir o Duo.
- [ ] Criar, editar e arquivar um papel funciona e se mantém depois de reabrir o Duo.
- [ ] Editar um papel do Duo e usar "Restaurar padrão" volta ao original.
- [ ] Uma segunda conta, depois do `/login` em um painel dela, mantém um login separado do da primeira.
- [ ] Remover uma conta pede confirmação e fecha os painéis dela.

## Git e worktrees
- [ ] **(só o Windows confirma)** Com dois ou mais devs, cada um mostra a própria branch (`duo/pN`) no topo do painel, o que confirma que o Duo achou o git.
- [ ] **(só o Windows confirma)** As pastas `.claude\worktrees\duo-pN` são criadas no projeto, e `git worktree list` mostra cada uma.
- [ ] **(só o Windows confirma)** O mesmo funciona em um projeto com espaço e acento no caminho.
- [ ] **(só o Windows confirma)** O mesmo funciona quando a pasta escolhida é uma subpasta do repositório.
- [ ] `git status` no projeto principal não mostra a pasta `.claude/worktrees/`.
- [ ] Montar a equipe de novo na mesma pasta reaproveita os worktrees, sem erro.
- [ ] Em uma pasta que não é repositório git, a equipe abre assim mesmo, sem worktrees.
- [ ] Sem o git no PATH, a equipe abre assim mesmo, e o app não fecha.

## Layout e atalhos
- [ ] `Ctrl+Shift+T` abre um painel que pede o papel antes de iniciar o Claude.
- [ ] `Ctrl+Shift+Alt+T` abre o painel novo na outra conta.
- [ ] No seletor de papel, setas e números escolhem, `Enter` abre e `Esc` fecha o painel.
- [ ] **(só o Windows confirma)** `Ctrl+Alt+S` mostra e esconde a barra lateral, também com teclado ABNT2.
- [ ] **(só o Windows confirma)** Em teclado ABNT2, os caracteres que usam `AltGr` continuam podendo ser digitados no terminal.
- [ ] `Ctrl+Enter` aplica e desfaz o zoom no painel em foco.
- [ ] Selecionar texto com o mouse não muda a área de transferência; `Ctrl+C` copia a seleção, e sem seleção interrompe o Claude.
- [ ] `Ctrl+V` cola texto no painel; com uma imagem copiada (print), o Claude Code recebe a imagem.
- [ ] **(só o Windows confirma)** Arrastar um arquivo do Explorer para um painel digita o caminho, entre aspas quando tem espaço.
- [ ] `Alt` mostra o menu, e Painel > Layout troca o modelo de zonas.
- [ ] Os modelos de zonas mudam o layout sem reiniciar os terminais.
- [ ] Arrastar a barra de um painel move ou troca painéis; com `Shift`, cria uma zona.
- [ ] Arrastar uma divisória redimensiona as zonas, e duplo clique equilibra.
- [ ] Com a escala do Windows em 125% e 150%, textos e divisórias continuam alinhados.

## Sons, avisos e notificação
- [ ] **(só o Windows confirma)** Em Ajustes > Avisos, cada um dos 13 sons toca na prévia, no app instalado.
- [ ] **(só o Windows confirma)** Os volumes baixo, médio e alto soam diferentes.
- [ ] A escolha do som e do volume continua depois de reabrir o Duo.
- [ ] O terminal não faz o bipe do Windows quando o Claude termina.
- [ ] Quando um painel que não está em foco termina, o aviso aparece no canto e some em cerca de 4 segundos.
- [ ] Clicar no aviso leva ao painel.
- [ ] O som da equipe toca uma vez quando o gerente encerra o turno (sem gerente, quando todos param).
- [ ] Pedido de permissão não toca o som da equipe.
- [ ] Os quatro interruptores de aviso ligam e desligam o que descrevem.
- [ ] **(só o Windows confirma)** Com o Duo em segundo plano, a notificação do Windows aparece com o nome "Duo", e clicar nela volta ao painel.
- [ ] **(só o Windows confirma)** Com o Não Incomodar (Assistente de Foco) ligado, o app continua funcionando sem erro.

## Painel claude.ai
- [ ] **(só o Windows confirma)** O "+" da barra lateral abre o claude.ai de uma conta dentro do Duo; pedir de novo a mesma conta vai até o painel que já existe.
- [ ] **(só o Windows confirma)** O login no claude.ai (inclusive com Google) funciona e continua depois de reabrir o Duo.
- [ ] **(só o Windows confirma)** Cada conta mantém um login separado no claude.ai.

## Atualização automática
- [ ] **(só o Windows confirma)** Com uma release nova que tenha o `.exe` e o `latest.yml`, o app instalado mostra "↑ x.y.z disponível" e atualiza ao clicar; os painéis retomam as conversas.
- [ ] Ajuda > Procurar atualizações… sem versão nova avisa que já está na mais recente.

## Duo remoto (Mac e Windows na mesma rede)
Precisa de um Mac e um PC Windows na mesma rede, cada um com o Duo instalado. No Mac é o **Duo Next**. Faça a primeira rodada com o Windows como anfitrião e o Mac como cliente, e depois inverta. "Anfitrião" é onde o Claude Code roda; "cliente" é quem controla. Use uma pasta de teste. Detalhes do protocolo em [docs/remoto.md](docs/remoto.md).

Quem for pareado controla os painéis do anfitrião, o que equivale a executar código nele. Teste só entre máquinas suas e revogue o pareamento no fim.

Os itens marcados com **(falha conhecida)** já falharam no teste entre duas instâncias no mesmo Mac. Confira se foram corrigidos.

### Ligar o anfitrião
- [ ] Com o app recém-instalado, o modo anfitrião vem desligado.
- [ ] Sem escolher uma interface, não dá para ligar.
- [ ] A lista de interfaces mostra o IP da rede local do anfitrião (e o do Tailscale, se houver).
- [ ] **(só o Windows confirma)** Ao ligar o anfitrião no Windows pela primeira vez, o Firewall do Windows pergunta; permitir apenas em redes privadas é suficiente para o Mac conectar.
- [ ] No anfitrião Mac, se o macOS perguntar sobre conexões de entrada, permitir faz o Windows conectar.
- [ ] **(só o Windows confirma)** Com a rede do Windows marcada como "Pública", anote se a conexão falha e se a mensagem no cliente ajuda a entender.
- [ ] Uma porta já em uso mostra um erro em português, e escolher outra porta resolve.
- [ ] Depois de fechar e abrir o Duo do anfitrião, o modo continua ligado, na mesma interface e porta.

### Parear
- [ ] No cliente, um IP errado ou a porta errada mostram um erro em português em poucos segundos.
- [ ] A impressão digital no cliente é igual, nas quatro linhas, à da tela do anfitrião.
- [ ] O campo do código só aparece depois de "É igual, continuar".
- [ ] O anfitrião mostra o código de 6 dígitos com a contagem de 5 minutos.
- [ ] Um código errado é recusado; depois de esperar alguns segundos, o certo funciona.
- [ ] Depois de 5 erros, o código deixa de valer e é preciso gerar outro.
- [ ] Um código com mais de 5 minutos é recusado.
- [ ] O mesmo código não funciona duas vezes.
- [ ] Depois de parear, o anfitrião lista o dispositivo pelo nome, como conectado.
- [ ] Fechar e abrir os dois apps reconecta sozinho, sem código.

### Nova equipe no anfitrião
- [ ] "Onde" mostra o anfitrião conectado.
- [ ] O navegador de pastas lista as pastas do anfitrião e permite subir até a raiz.
- [ ] **(só o Windows confirma)** Com anfitrião Windows, os atalhos mostram as unidades (`C:`, `D:`), e caminhos com espaço e acento abrem.
- [ ] Os papéis, equipes e contas mostrados são os do anfitrião, incluindo um papel criado só lá.
- [ ] No remoto, não aparecem o lápis de editar papel, "Novo papel" nem "Salvar como template".
- [ ] Abrir uma equipe de um membro (haiku, esforço baixo) cria a aba no cliente com o nome da máquina.
- [ ] O Claude Code do anfitrião responde a um prompt curto digitado no cliente. Se ele pedir confiança na pasta, leia e decida antes de aceitar.
- [ ] Com dois ou mais devs, os worktrees são criados no anfitrião.
- [ ] "+ Equipe aqui" funciona em um workspace remoto.

### Usar os painéis
- [ ] "+ Membro" no cliente abre o seletor com os papéis do anfitrião; escolher um deles inicia o Claude no anfitrião.
- [ ] `Ctrl+Shift+T` no Windows e `⇧⌘T` no Mac abrem um membro novo no workspace remoto.
- [ ] Os atalhos de "outra conta" usam a segunda conta do anfitrião.
- [ ] **(falha conhecida)** `Esc` no seletor de papel fecha o painel sem pedir confirmação. Hoje o cliente pergunta se quer encerrar um Claude Code que ainda não começou.
- [ ] Acentos digitados com tecla morta no cliente chegam certos ao anfitrião, nas duas direções.
- [ ] Colar um texto de várias linhas no cliente chega inteiro, sem enviar antes da hora.
- [ ] Trocar o modelo de layout no cliente muda o anfitrião.
- [ ] Arrastar um painel, trocar dois de lugar e criar uma zona com `Shift` aparecem no anfitrião.
- [ ] Arrastar a divisória e o duplo clique para equilibrar aparecem no anfitrião.
- [ ] Mudar o layout no anfitrião aparece no cliente.
- [ ] Os avisos de "terminou" aparecem no cliente.
- [ ] O menu "+" de um workspace remoto oferece só Claude Code, com as contas do anfitrião.

### Duas telas de tamanhos diferentes
- [ ] Deixe as janelas com tamanhos bem diferentes: ao digitar no cliente, o terminal assume o tamanho do cliente nas duas telas.
- [ ] Ao digitar no anfitrião, o terminal assume o tamanho do anfitrião nas duas telas.
- [ ] Alternar várias vezes não corta nem embaralha o texto, inclusive com a escala do Windows em 125% e 150%.
- [ ] Redimensionar a janela que não digitou por último não muda o terminal.
- [ ] **(falha conhecida)** Só clicar no painel, ou trazer a janela para a frente, sem digitar, não muda o tamanho. Hoje muda.

### Quedas
- [ ] Desligar o Wi-Fi do cliente mostra "reconectando"; ao religar, ele volta sozinho.
- [ ] Depois de reconectar, a tela mostra o que o Claude escreveu durante a queda.
- [ ] Depois de reconectar, digitar no cliente volta a ajustar o terminal ao tamanho dele.
- [ ] Colocar o anfitrião para dormir e acordar reconecta o cliente, sem painéis duplicados.
- [ ] Desligar e religar o modo anfitrião reconecta, e o Claude continua rodando enquanto o cliente está fora.
- [ ] Fechar o Duo do anfitrião encerra o Claude Code dele (confira no Gerenciador de Tarefas ou no Monitor de Atividade).
- [ ] Reabrir o anfitrião retoma as conversas, e o cliente mostra a tela retomada.
- [ ] Derrubar o anfitrião logo depois de "Abrir equipe" mostra o erro no cliente, sem travar a tela; ao voltar, confira se a equipe foi criada inteira ou não foi criada.
- [ ] Fechar o cliente não encerra nada no anfitrião.

### Fechar, revogar e esquecer
- [ ] Fechar um painel remoto pede confirmação no cliente; "Cancelar" mantém e "Fechar" encerra no anfitrião.
- [ ] Fechar um workspace remoto pede confirmação com o nome da máquina.
- [ ] O anfitrião não mostra diálogo nenhum quando o cliente fecha algo.
- [ ] Revogar no anfitrião derruba o cliente na hora, que mostra "revogado" e não tenta voltar.
- [ ] Depois de revogado, reabrir os apps não devolve o acesso.
- [ ] "Esquecer" no cliente remove o anfitrião e as abas dele.

## Desinstalação
- [ ] Desinstalar pelo Windows remove o app.
- [ ] Anote se a pasta `%APPDATA%\Duo` continua existindo depois (ela guarda workspaces e logins das contas extras).
