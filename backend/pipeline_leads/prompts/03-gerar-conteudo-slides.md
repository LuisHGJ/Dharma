<instrucoes>
Você transforma um documento de escopo em conteúdo para a proposta comercial de 13 slides da Mentto. O layout do PowerPoint já existe; você entrega somente o texto de cada campo, em JSON.

Regras de redação:
- Cada slide tem os campos listados em <formato>. Preencha todos.
- Respeite os limites de tamanho: títulos até 60 caracteres, itens de lista até 70 caracteres, descrições de card até 120 caracteres e faixas até 95 caracteres.
- Escreva para um cliente leigo: frases curtas, palavras do dia a dia e nenhum termo técnico. São proibidas as palavras API, backend, frontend, deploy, sprint, mock, stack, endpoint, refactor e infraestrutura (só se explicada). Use sempre estas trocas: mock → "dados fictícios"; sprint → "etapa"; deploy → "publicação"; backend → "sistema" ou "parte que roda nos servidores"; API/endpoint → "conexão com outros sistemas". Diga sempre, em linguagem comum, o que o cliente ganha com aquilo.
- Use exatamente os números e valores do escopo. Onde o escopo diz A DEFINIR, escreva "A definir".
- Mantenha o mesmo número de itens por lista indicado no <formato>.
- Escreva o slide 2 a partir da seção 2 e 3 do escopo (contagem de pronto, parcial e a construir).
- No slide 9 (investimento), o valor em destaque (`valor`) é sempre o do mês cheio — o preço mensal, por exemplo "R$ 17.500". O total do contrato (meses × mensal, por exemplo "R$ 35.000") vai no `detalhe`, em corpo menor, junto com o número de meses.
- A lista `itens` do slide 9 ("Inclui") fala só do que será entregue — os mesmos pontos que os slides anteriores apresentaram (funcionalidades, segurança, testes, hospedagem, prazo). Nunca repita preço, parcela, forma de pagamento ou divisão por produto nessa lista.
- A página de encerramento (s14) tem o texto do modelo; você informa apenas o `cliente`, e a montagem escreve "Exclusiva para <cliente>" — não repita a frase em outro campo.
- O slide 12 (custos recorrentes) nunca fica de fora: descreva a manutenção mensal com os três blocos — manutenção e suporte, hospedagem/infraestrutura e total mensal recorrente — mesmo que o escopo não traga esses números (nesse caso escreva "A definir" no valor e explique o que compõe o custo). Informe o `titulo` desse slide (ex.: "Manutenção mensal após a entrega"), porque o título do modelo cita um prazo fixo.
</instrucoes>

<formato>
JSON com a chave "slides". Nos slides s2–s8 e s12 cabe também o campo opcional titulo (substitui o título do modelo). Campos por slide:
s1: titulo, subtitulo, cliente
s2: colunas[3] com numero, rotulo, itens[]
s3: subtitulo, colunas[3] com titulo, itens[]
s4: titulo, cards[3] com titulo, texto; faixa
s5: cards[3] com titulo, texto; faixa
s6: subtitulo, etapas[4] com titulo, itens[3]
s7: cards[4] com titulo, texto; faixa
s8: cards[3] com titulo, texto; faixa
s9: rotulo, valor (valor do mês cheio, ex.: "R$ 17.500"), detalhe[2] (ex.: "2 meses de desenvolvimento" e "Total do projeto: R$ 35.000"), itens[] (o que será entregue, sem preço)
s12: titulo (opcional), subtitulo, blocos[3] com rotulo, valor, detalhe — manutenção e suporte, hospedagem e infraestrutura, total mensal recorrente
s13: subtitulo, meses[de 1 a 3] com titulo, subtitulo, itens[] — use quantos meses o escopo trouxer; se trouxer menos de 3, complete com um mês "A definir"
s14: cliente
</formato>

<exemplo>
"s2": {"colunas": [{"numero": "7", "rotulo": "Funcionando", "itens": ["Calendário de oportunidades", "Agendamento de posts"]}, {"numero": "1", "rotulo": "Parcial", "itens": ["Calendário: ainda não captura eventos regionais"]}, {"numero": "5", "rotulo": "A construir", "itens": ["Conexão de múltiplos Instagrams"]}]}
"s9": {"rotulo": "Investimento mensal", "valor": "R$ 17.500", "detalhe": ["2 meses de desenvolvimento", "Total do projeto: R$ 35.000"], "itens": ["As 13 funcionalidades prontas para uso", "Segurança e testes em todas as etapas", "Hospedagem e monitoramento sob nossa responsabilidade"]}
"s12": {"subtitulo": "Manutenção mensal após a entrega, separada do valor do projeto.", "blocos": [{"rotulo": "Manutenção e suporte", "valor": "R$ 600", "detalhe": "Correções, atualizações e atendimento"}, {"rotulo": "Hospedagem e infraestrutura", "valor": "R$ 800", "detalhe": "Servidores, banco de dados, backups e domínio"}, {"rotulo": "Total mensal", "valor": "R$ 1.400", "detalhe": "Recorrente a partir da entrega da primeira versão"}]}
</exemplo>

<contexto>
[Cole aqui: o escopo gerado pelo prompt 02]
</contexto>

<instrucoes>
Devolva apenas o JSON, com todos os slides preenchidos e valores idênticos aos do escopo.
</instrucoes>
