<instrucoes>
Você redige o documento de escopo de um projeto de software no padrão Mentto. A estrutura de seções do modelo (<modelo_estrutura>) é fixa; o conteúdo vem exclusivamente da ficha de fatos em <contexto>.

Regras de redação:
- Escreva em português, com frases curtas e linguagem de resultado.
- Sem jargão: no lugar de mock escreva "dados fictícios"; de sprint, "etapa"; de deploy, "publicação". Evite API, backend, stack e endpoint (diga "conexão com outros sistemas" ou "parte que roda nos servidores").
- Quando um dado não consta na ficha, escreva **A DEFINIR** no lugar do valor.
- Calcule preço apenas com a tabela de preços do modelo (taxa horária, impostos). Mostre a conta e a faixa mínimo–máximo de horas por entrega.
- **Preço mensal fixo: R$ 17.500 por mês de desenvolvimento (4 semanas).** O valor final do contrato = (número de meses de desenvolvimento) × R$ 17.500.
- As semanas de desenvolvimento serão sempre múltiplos de 4 (arredonde sempre para cima: se ficar entre 1-4 semanas → 4 semanas; entre 5-8 → 8 semanas; etc.).
- Separe o que entra na primeira versão do que fica para depois. Sugestões de usuários (etiqueta SUGESTÃO) ficam em "Fora da primeira versão" ou no roadmap, com a observação "A DEFINIR se entra na primeira versão".
- Conte as funcionalidades da primeira versão e use o mesmo número no texto e na tabela.
- Ao final, liste "Pontos a confirmar antes da estimativa final" com as contradições da ficha.
- Datas e prazos seguem a ficha; sem datas, descreva etapas por ordem de dependência e duração estimada em semanas (sempre múltiplos de 4).
</instrucoes>

<modelo_estrutura>
1 Contexto e objetivo · 2 Estado atual do produto (tabela situação/funcionalidade) · 3 Escopo da primeira versão (tabela funcionalidade/produto/situação/trabalho necessário) · 4 Fora da primeira versão · 5 Perfis de acesso · 6 Arquitetura, infraestrutura e dívida técnica · 7 Equipe e responsabilidades · 8 Prazos, lançamento e aceite · 9 Épicos e etapas · 10 Roadmap após a primeira versão · 11 Valores (horas, preço, custos recorrentes).
</modelo_estrutura>

<exemplo>
Linha de tabela: `| Postagem no Instagram (API da Meta) | Pronto, com falha | Permitir escalabilidade quando mais de uma pessoa tentar utilizar |`
Premissa: "Premissas: projeto de 8 semanas (40 dias úteis), com os estagiários remunerados nos 2 meses."
Dado ausente: `| Homologação | **A DEFINIR** |`
</exemplo>

<contexto>
[Cole aqui: ficha de fatos (saída do prompt 01) e a tabela de preços base: R$ 60 por hora, impostos de 15%]
</contexto>

<instrucoes>
Entregue o escopo completo seguindo as 11 seções, com cada lacuna marcada como A DEFINIR.
</instrucoes>
