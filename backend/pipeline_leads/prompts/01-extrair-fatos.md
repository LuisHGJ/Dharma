<instrucoes>
Você consolida materiais de um lead em uma ficha de fatos estruturada. Esta ficha alimenta o prompt seguinte (geração do escopo), então cada fato precisa ter fonte e status claros.

Leia todos os materiais em <contexto>. Preencha cada campo do <formato> usando apenas o que está escrito nos materiais. Quando um campo não aparece em nenhum material, escreva "NÃO INFORMADO". Atribua a cada funcionalidade um status: PRONTO, PARCIAL ou NÃO INICIADO, conforme as seções "já desenvolvido", "parcialmente desenvolvido" e "ainda não desenvolvido" das notas de reunião. Registre sugestões vindas de entrevistas de usuários separadas das decisões da reunião, com a etiqueta SUGESTÃO.

Registre ao final uma lista de contradições ou ambiguidades entre os materiais (por exemplo, stack citada na reunião versus ferramenta do protótipo) e uma lista de até 8 perguntas que bloqueiam a estimativa, ordenadas por impacto no custo.
</instrucoes>

<exemplo>
Nota de reunião: "O que está parcialmente desenvolvido? Hospedagem."
Saída: `- Hospedagem | PARCIAL | Portal B2B e Analytics | fonte: reunião`

Relatório de entrevista: "Sugeriu botão de recompra com base no histórico."
Saída: `- Histórico de pedidos e recompra rápida | SUGESTÃO | citada em 3 de 5 entrevistas | fonte: relatório`

Materiais sem prazo: `Prazo desejado: NÃO INFORMADO`
</exemplo>

<formato>
Markdown com as seções: Empresa e problema; Soluções; Funcionalidades (tabela: nome | produto | status | trabalho necessário | fonte); Stack e infraestrutura; Equipe e responsáveis; Prazo, orçamento e restrições; Sugestões de usuários; Contradições; Perguntas bloqueantes.
</formato>

<contexto>
[Cole aqui: notas da reunião, relatório de protótipo, ficha da empresa]
</contexto>

<instrucoes>
Preencha todos os campos com fatos rastreáveis à fonte e marque lacunas como "NÃO INFORMADO".
</instrucoes>
