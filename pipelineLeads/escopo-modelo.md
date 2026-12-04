# Escopo do Projeto: Plataforma de Campanhas Melzinho

## 1. Contexto e objetivo

A Água Doce Melzinho Exportações Ltda atua no setor de bebidas, com foco em cachaça e bebidas alcoólicas mistas, e busca ampliar sua presença por meio da internacionalização e da digitalização dos canais de venda.

O projeto é uma plataforma web que automatiza a criação, o agendamento e a publicação de campanhas de marketing no Facebook e no Instagram. O gestor gera posts, legendas, imagens e calendário de publicação de forma rápida, com a proposta de "publicação com dois cliques".

O produto já existe em versão parcial. Este escopo define o que falta para a primeira versão comercial e o que fica para depois.

## 2. Estado atual do produto

| Situação | Funcionalidade |
| --- | --- |
| Pronto e funcionando | Calendário de oportunidades |
| Pronto e funcionando | Agendamento de posts |
| Pronto e funcionando | Criação de campanhas |
| Pronto e funcionando | Postagem no Instagram (integração com a API da Meta) |
| Pronto e funcionando | Dashboard |
| Pronto e funcionando | Cadastro e login |
| Pronto e funcionando | Página para administradores enviarem convite de acesso |
| Parcial | Calendário: não captura eventos regionais |
| Não iniciado | Sistema de notificações |
| Não iniciado | App mobile |
| Não iniciado | Geração de carrossel de imagens |
| Não iniciado | Criação de vídeos |

## 3. Escopo da primeira versão

A primeira versão reúne 13 funcionalidades obrigatórias: 7 já funcionam, 1 está parcial e 5 ainda não existem. A coluna "Trabalho necessário" separa o que só precisa ser mantido do que precisa ser construído.

| Funcionalidade | Situação | Trabalho necessário |
| --- | --- | --- |
| Calendário de oportunidades | Pronto | Manter |
| Eventos regionais no calendário | Parcial | Passar a capturar eventos regionais |
| Criação de campanhas | Pronto | Manter e adaptar à estrutura de franquias |
| Agendamento de posts | Pronto | Manter e adaptar à estrutura de franquias |
| Postagem no Instagram (API da Meta) | Pronto, com falha | Permitir escalabilidade quando mais de uma pessoa tentar utilizar |
| Conexão de múltiplos Instagrams | Não iniciado | Permitir conectar mais de uma conta dentro do sistema |
| Dashboard | Pronto | Melhorar |
| Cadastro e login | Pronto | Melhorar |
| Convite de acesso por administradores | Pronto | Manter e adaptar aos perfis de franquia |
| Gestão de usuários e franquias | Não iniciado | Construir e adaptar o sistema atual (ver seção 5) |
| Métricas de utilização | Não iniciado | Medir tokens, campanhas geradas e frequência de uso, entre outras |
| Carrossel de imagens para postagem | Não iniciado | Construir a opção de gerar carrossel |
| App mobile | Não iniciado | Entregar como PWA; versão nativa fica para o futuro |

## 4. Fora da primeira versão

Os itens abaixo ficam para versões futuras, com atualizações contínuas até concluir as entregas principais definidas.

- Sistema de notificações
- Criação de vídeos
- Mais automação do processo, principalmente nas oportunidades, com validação humana
- Estruturação da IA e das consultas de feriados (RAG)
- Estruturação da arquitetura geral da IA
- Classificação de oportunidades mais rígida (hoje feita com Gemini, pode ser simplificada)
- Sugestões de postagens otimizadas no Instagram
- Opções de imagens para o usuário escolher na geração
- Gêmeo digital do Adriano (conceito ainda a definir)
- Escalabilidade maior: filas para a IA e outras rotas e testes de carga em volume
- App mobile nativo (a primeira versão será PWA)

## 5. Franquias e perfis de acesso

O sistema atual não suporta essa estrutura e precisa ser adaptado.

| Tema | Definição |
| --- | --- |
| Usuários | Cada franquia tem seus próprios usuários |
| Dados | Não são separados entre franquias |
| Administrador geral | Existe um, com acesso a todas as franquias |
| Configurações por franquia | Não há funcionalidades ou configurações específicas por franquia |
| Cadastro de franquias | O administrador cadastra direto no painel de administração |
| Franquia piloto | Tupã |

## 6. Arquitetura, infraestrutura e dívida técnica

A infraestrutura sai do Supabase e vai para a AWS, sob responsabilidade da Mentto.

| Item | Situação atual | Destino |
| --- | --- | --- |
| Stack | Next, FastAPI e Supabase | Next e FastAPI mantidos; Supabase sai |
| Hospedagem | Vercel, Render, Cloudflare e Bucket | AWS |
| Servidores e banco de dados | Não informado | Mentto |
| Backups e segurança | Não informado | Controle interno da Mentto |
| Serviços com custo | Não informado | AWS, IAs e domínio |

**Dívidas técnicas conhecidas**

- Travamento quando mais de uma pessoa acessa a API da Meta
- Segurança geral
- Ausência de testes automatizados e de testes de carga
- Otimização e performance (primeira versão) e escalabilidade maior (versões futuras)
- Sem filas para a IA e outras rotas
- Entidades não padronizadas

Entram na primeira versão a correção do travamento da API da Meta, a segurança, os testes automatizados e de carga básicos, a otimização e a padronização das entidades. A escalabilidade maior, incluindo as filas para a IA e outras rotas, fica para versões futuras (seção 10); se a correção do travamento da Meta exigir uma fila, ela entra junto.

## 7. Equipe e responsabilidades

| Papel | Quem | Observação |
| --- | --- | --- |
| Entregas e decisões técnicas | Luís e Victor | Responsáveis finais |
| Dúvidas sobre o código atual | Andreas e José | Atuam como consultores e desenvolvedores, meio período (10 horas semanais cada) |
| Reforço de desenvolvimento | Enzo | Entrada ainda não confirmada |
| Servidores, banco de dados, monitoramento e atualizações | Mentto | Controle interno |
| Manutenção e suporte após a entrega | Mentto | A princípio; o cliente pode optar por time interno |

O vínculo de Andreas e José com a Mentto, ou com a empresa anterior, será tratado com os superiores da Mentto.

## 8. Prazos, lançamento e aceite

A primeira versão deve estar pronta em 31/12/2026. Depois dela, as atualizações seguem de forma contínua até concluir as entregas principais.

| Tema | Definição |
| --- | --- |
| Prazo da primeira versão | 31/12/2026 |
| Lançamento | Gradual, começando pela franquia piloto de Tupã |
| Homologação | A princípio sim, de 7 a 14 dias (a confirmar) |
| Aprovação das entregas | Interna (Mentto) e externa (tester da Melzinho ou Adriano) |
| Critério de conclusão | Entregas do escopo, concordadas pela Melzinho, tanto na primeira versão quanto nas seguintes |

## 9. Épicos para o planejamento das sprints

Agrupamento proposto a partir do escopo acima, com as dependências que definem a ordem das sprints. A numeração indica a ordem sugerida, não uma estimativa de esforço.

| Épico | Conteúdo | Depende de |
| --- | --- | --- |
| E1. Fundação técnica | Correção do travamento da API da Meta e padronização das entidades | Nenhum |
| E2. Franquias e usuários | Modelo de franquias, administrador geral, cadastro de franquias, usuários por franquia e convites adaptados | E1 |
| E3. Instagram multi-conta | Conexão de múltiplos Instagrams; campanhas, agendamento e publicação por conta | E1 e E2 |
| E4. Calendário regional | Captura de eventos regionais no calendário de oportunidades | Nenhum |
| E5. Carrossel | Geração de carrossel de imagens para postagem | Nenhum |
| E6. Métricas de utilização | Tokens, campanhas geradas, frequência de uso e outras métricas, no dashboard | E2 |
| E7. PWA | Experiência mobile instalável sobre as telas existentes | E2, E3, E5 e E6 (telas estáveis) |
| E8. Infraestrutura AWS | Migração do Supabase para a AWS, se confirmada para a primeira versão | Decisão pendente |
| E9. Segurança | Revisão geral de segurança: autenticação, permissões por perfil (administrador geral e franquia) e proteção das credenciais de integração (Meta e IAs) | E2 e E3 (perfis e contas); E8, se confirmada |
| E10. Testes automatizados | Testes automatizados dos fluxos críticos (login, campanhas, agendamento e publicação) e testes de carga básicos para o uso simultâneo por franquias | Começa junto com E1 e cresce a cada épico |
| E11. Otimização e performance | Otimização de consultas, rotas e tempo de resposta nos fluxos principais | E3, E5 e E6 |
| E12. Homologação e piloto | Homologação de 7 a 14 dias e piloto em Tupã | Todos os anteriores |

### Sprints da primeira versão

A primeira versão cabe em 4 sprints de 7 dias úteis, de 01/12/2026 a 29/01/2027, com pausa de 21/12 a 11/01: fundação, franquias e contas, multi-Instagram e novas funcionalidades, e por fim PWA e homologação. Segurança, testes e otimização entram em todas as sprints, e não só no final.

O projeto tem 28 dias úteis de desenvolvimento: 14 em dezembro (01/12 a 18/12) e 14 em janeiro (12/01 a 29/01). A capacidade é de 2 programadores × 5 h/dia = 10 h por dia, ou 70 h por sprint e 280 h no total. As estimativas por entrega ainda precisam ser validadas com Andreas e José.

| Sprint | Objetivo | Entregas | Segurança, testes e otimização | Pronto quando |
| --- | --- | --- | --- | --- |
| Sprint 1: 01/12 a 09/12 | Fundação técnica | E1: Padronização das entidades e melhoria da estrutura geral. E8: decisão sobre a migração para a AWS e provisionamento do ambiente, se confirmada | Segurança: levantamento dos pontos críticos (autenticação, credenciais e permissões). Testes: pipeline de testes automáticos e testes de login, campanhas e publicação. Otimização: levantamento das rotas e consultas lentas | Entidades padronizadas; testes dos fluxos críticos rodando automaticamente |
| Sprint 2: 10/12 a 18/12 | Franquias e contas | E2: modelo de franquias, administrador geral, cadastro de franquias no painel, usuários por franquia e convites adaptados. E4: eventos regionais no calendário. Fazer solicitação da API da menta (antes do período de férias) | Segurança: permissões por perfil (administrador geral e franquia). Testes: testes de permissões e do cadastro de franquias. Otimização: correções dos pontos da Sprint 1 que mais pesam | O administrador cadastra franquias e usuários; cada usuário acessa só o que seu perfil permite; o calendário mostra eventos regionais; versão estável entregue em 18/12, antes da pausa |
| Sprint 3: 12/01 a 20/01 | Multi-Instagram e novas funcionalidades | E3: conexão de múltiplos Instagrams, com campanhas, agendamento e publicação por conta. E5: carrossel de imagens. E6: métricas de utilização. E8: migração para a AWS | Segurança: proteção das credenciais da Meta e das IAs e dos tokens das contas conectadas. Testes: fluxos novos (várias contas, carrossel e métricas). Otimização: consultas do calendário, do dashboard e da geração de imagens | Todas as funcionalidades da primeira versão, exceto o PWA, prontas; escopo congelado em 20/01, com apenas correções depois |
| Sprint 4: 21/01 a 29/01 | PWA, homologação e entrega | E7: PWA. E12: homologação com o tester da Melzinho ou Adriano, a partir de 21/01, e piloto em Tupã | Segurança: revisão final e correção dos achados. Testes: regressão completa e testes de carga básicos. Otimização: ajustes finais nos fluxos principais | Homologação aprovada pela Mentto e pela Melzinho; piloto em Tupã liberado |

## 10. Roadmap após a primeira versão

Depois de 31/01/2026, as entregas são organizadas por mês e não por sprint. A distribuição abaixo é uma proposta de fevereiro a maio de 2027 e precisa ser concordada com a Melzinho; a ordem segue as dependências (a IA é estruturada antes de a automação das oportunidades depender dela).

| Mês | Entregas | Por que nesta ordem |
| --- | --- | --- |
| Fevereiro/2027 | Acompanhamento do piloto em Tupã e correções; entrada gradual de novas franquias; sistema de notificações; filas para a IA e outras rotas | Estabiliza o que foi lançado antes de crescer |
| Março/2027 | Estruturação da arquitetura geral da IA; consultas de feriados com RAG; classificação de oportunidades simplificada; opções de imagens na geração | Concentra o trabalho de IA em um único mês |
| Abril/2027 | Automação do processo de oportunidades, com validação humana; sugestões de postagens otimizadas no Instagram; testes de carga em volume | Depende da IA estruturada em fevereiro e das métricas da primeira versão |
| Maio/2027 | Criação de vídeos; avaliação do app mobile nativo | Itens maiores ou ainda sem definição |

## 11. Valores

O valor proposto é R$ 35.000, com R$ 30.000 como piso de negociação: o custo base de R$ 25.600 mais 15% de impostos dá R$ 29.440, arredondado para R$ 30.000.

| Item | Cálculo | Valor |
| --- | --- | --- |
| Programadores (8 semanas) | 2 × 5 h/dia × R$ 60 × 40 dias úteis | R$ 24.000 |
| Estagiários (2 meses) | 2 × R$ 400 × 2 meses | R$ 1.600 |
| Custo base | R$ 24.000 + R$ 1.600 | R$ 25.600 |
| Impostos (15%) | R$ 25.600 × 0,15 | R$ 3.840 |
| Total com impostos | R$ 25.600 × 1,15 | R$ 29.440 |
| Total arredondado (piso) | R$ 29.440 arredondado | R$ 30.000 |
| Margem de negociação |  | R$ 5.000 |
| Valor proposto | R$ 30.000 + R$ 5.000 | R$ 35.000 |

Premissas: projeto de 8 semanas (40 dias úteis), com os estagiários remunerados nos 2 meses. O valor não inclui infraestrutura, serviços externos (AWS, IAs e domínio) nem margem de lucro de forma direta.

Independentemente de quando iniciar, vai ser 2 meses a partir disso, então não importa o tempo de recesso. As datas das sprints também serão influenciadas a partir disso. Existe uma chance de começar dia 23 de novembro.

### Custos recorrentes de operação

Com 5 franquias iniciais, o custo mensal estimado é de R$ 1.900: R$ 1.400 de custo fixo mais R$ 500 de geração de imagens. Estes valores são mensais e separados do valor do projeto acima.

**Custo fixo**

| Item | Valor mensal |
| --- | --- |
| Custo de horas (10h mensais) | R$ 600 |
| Infraestrutura (m7i.large + Domínio) | R$ 800 |
| Custo fixo total | R$ 1.400 |
| Imposto (15%) | R$ 1.610 |

**Custo variável: geração de imagens (por franquia)**

**VER SE FAZ SENTIDO MANTER. ADRIANO SABE O CUSTO REAL POR IMAGEM**

| Pacote mensal | Imagens por mês |
| --- | --- |
| R$ 100 | 30 |
| R$ 150 | 45 |
| R$ 200 | 60 |

Com o pacote de R$ 100 em cada uma das 5 franquias iniciais, o custo variável é de R$ 500 por mês (150 imagens no total).

| Resumo mensal (5 franquias, pacote de R$ 100) | Valor |
| --- | --- |
| Custo fixo | R$ 1.400 |
| Custo variável | R$ 500 |
| Total mensal | R$ 1.900 |

Lucro Plano Básico 66 franquias: 4750,00

Lucro Plano Intermediário 66 franquias: 6850,00

Lucro Plano Pro 66 franquias: 8870,00

Lucro Plano Básico 10 franquias: 1420,00

Lucro Plano Básico 21 franquias: 2100,00
