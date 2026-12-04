# Pipeline Leads

Fluxo que transforma os materiais de um lead na proposta comercial da Mentto (`.pptx`).

**Esta pasta guarda só os materiais de exemplo.** Os prompts, o script de montagem e o
template migraram para `backend/pipeline_leads/`, que é de onde a tela do Dharma lê — assim
eles entram no build do Docker e ficam disponíveis no Render.

## Onde estão as peças

| Peça | Caminho |
|---|---|
| Prompt 1 (extrair fatos) | `backend/pipeline_leads/prompts/01-extrair-fatos.md` |
| Prompt 2 (gerar escopo) | `backend/pipeline_leads/prompts/02-gerar-escopo.md` |
| Prompt 3 (conteúdo dos slides) | `backend/pipeline_leads/prompts/03-gerar-conteudo-slides.md` |
| Template + montagem do PPTX | `backend/pipeline_leads/proposta-modelo.pptx`, `backend/pipeline_leads/build.py` |
| Rotas da API | `backend/routers/pipeline.py` |
| Tela | `frontend/src/app/pipeline-leads/page.tsx` (rota `/pipeline-leads`) |
| Materiais/modelos de exemplo | esta pasta (`Escopo do Projeto...`, `escopo-modelo.md`) |

## Como rodar

1. Chave da OpenRouter em `backend/.env`: `OPENROUTER_API_KEY=` (e, opcionalmente,
   `OPENROUTER_MODEL=particle-ai/particle-1:free`). O modelo é ponto de partida:
   se o slug sair do catálogo, a API troca sozinha por um que exista.
2. Suba a stack (`docker compose up`) e abra `http://localhost:3003/pipeline-leads`.
3. Cole os materiais → **Extrair fatos** → revise → **Gerar escopo** → revise →
   **Gerar slides** → **Baixar proposta (.pptx)**.

Cada etapa é uma sessão isolada: recebe só o prompt dela e a saída da etapa anterior.

Pela linha de comando (dentro de `backend/`):

```bash
python -m pipeline_leads.build pipeline_leads/proposta-modelo.pptx conteudo.json Proposta.pptx
```

## Limites dos modelos gratuitos

- 20 req/min e 50 req/dia (1.000/dia depois de comprar US$ 10 em créditos); tentativas
  falhas também contam.
- A lista de modelos muda sem aviso; a API filtra ao vivo (`GET /pipeline/models`) e, se o
  modelo escolhido responder 429, tenta outros antes de falhar.
- Modelos gratuitos podem treinar nos prompts dependendo do provedor — não cole dados de
  cliente se isso importar para você.
