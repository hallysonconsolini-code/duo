// Ferramentas do servidor MCP "duo" (MCPTools em Cockpit.swift). Textos iguais aos do Mac.

export const instructions =
  'Você está num painel do Duo, um app com vários Claude Code lado a lado no mesmo projeto. ' +
  'Cada painel tem um nome curto (p1, p2...). Use list_panes para ver os outros, send_to_pane para ' +
  'pedir algo a outro painel e spawn_pane para abrir um novo painel com uma tarefa. Depois do ' +
  'send_to_pane, termine seu turno: quando o outro painel terminar, a resposta chega sozinha, ' +
  'começando com [resposta de pN]. Use wait_for_pane só quando precisar do resultado dentro do mesmo ' +
  'turno. Mensagens que chegam de outro painel começam com [mensagem de pN]; ao receber uma tarefa, ' +
  'apenas termine com um resumo, sem mandar mensagem de volta.'

export const definitions = [
  {
    name: 'list_panes',
    description: 'Lista os painéis do workspace atual: nome, conta e estado (pronto, trabalhando, aguardando você).',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'send_to_pane',
    description:
      'Envia uma mensagem para outro painel, como se fosse digitada nele. O outro Claude Code começa a trabalhar nela. Depois de enviar, termine seu turno: quando o outro painel terminar, a resposta chega sozinha como [resposta de pN].',
    inputSchema: {
      type: 'object',
      properties: {
        pane: { type: 'string', description: 'Nome do painel, ex.: p2' },
        message: { type: 'string', description: 'Texto da mensagem/tarefa' },
        raw: {
          type: 'boolean',
          description:
            'true envia o texto exatamente como está, sem o cabeçalho [mensagem de pN]. Use para comandos com barra, ex.: /remote-control.',
        },
      },
      required: ['pane', 'message'],
    },
  },
  {
    name: 'read_pane',
    description: 'Lê outro painel: a última resposta do Claude (padrão) ou o texto da tela.',
    inputSchema: {
      type: 'object',
      properties: {
        pane: { type: 'string' },
        source: { type: 'string', enum: ['reply', 'screen'] },
        lines: { type: 'integer', description: 'Linhas da tela (source=screen). Padrão 80.' },
      },
      required: ['pane'],
    },
  },
  {
    name: 'wait_for_pane',
    description:
      'Espera outro painel terminar o que está fazendo e devolve a resposta final dele. Use só quando precisar do resultado dentro do mesmo turno; normalmente basta terminar o turno após send_to_pane, pois a resposta chega sozinha.',
    inputSchema: {
      type: 'object',
      properties: {
        pane: { type: 'string' },
        timeout_seconds: { type: 'integer', description: 'Padrão 900.' },
      },
      required: ['pane'],
    },
  },
  {
    name: 'spawn_pane',
    description:
      'Abre um novo painel Claude Code no mesmo projeto, opcionalmente já com uma tarefa. Devolve o nome do painel.',
    inputSchema: {
      type: 'object',
      properties: {
        prompt: { type: 'string', description: 'Tarefa inicial do novo painel' },
        account: { type: 'string', description: 'Nome da conta, ou "outra". Padrão: a mesma deste painel.' },
      },
    },
  },
]
