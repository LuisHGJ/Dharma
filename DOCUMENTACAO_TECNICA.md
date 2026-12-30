# Documentação Técnica — Dharma

## 1. Visão geral

Dharma é um aplicativo pessoal de produtividade com dez telas: quadro Kanban, controle financeiro (KPIs do mês, lançamentos e investimentos ao longo do tempo), acompanhamento de vagas (Lute, que também busca vagas no backend-br/vagas com curadoria de IA gratuita), acompanhamento de estudos de LeetCode (planilha de problemas, domínio por assunto e evolução semanal), metas por período, biblioteca de músicas, scripts reutilizáveis, limpeza de texto, geração do relatório GT (quinzenal) e a Pipeline Leads (proposta comercial em 3 etapas no OpenRouter, com geração do PPTX). O frontend é Next.js 14 (App Router) em React 18 + TypeScript; o backend é FastAPI + SQLAlchemy 2.0 sobre PostgreSQL. Não há autenticação nem multiusuário: a API é aberta e cada instalação usa um único banco.

Além do site, o repositório tem o **assistente desktop Dharma** (`assistant/dharma.py`): um assistente flutuante em Python/tkinter, controlado por um ícone na bandeja do Windows (mostrar/ocultar) e pelo atalho global `Shift+D`, com um ícone de chat ao lado da figura e as habilidades dentro do próprio chat (ícones com dica ao passar o mouse), chat por texto e voz (modelos gratuitos da OpenRouter, com provedores sem treino na frente) e quatro habilidades fixas — modo dev, foco, backup e criação de card com título gerado por IA. Todo o acesso ao computador passa por `assistant/skills.py`, com caminhos, URLs e comandos fixos no código.

Execução local (descrita em `docker-compose.yml`): `docker compose up` sobe Postgres em `localhost:5433`, API em `http://localhost:8008` e frontend em `http://localhost:3003`. O container do frontend roda o servidor de desenvolvimento (`npm run dev`) com o código vindo do bind mount `./frontend:/app`, então alterações no código aparecem sem rebuild; não existem mais volumes anônimos para `/app/.next` nem build de produção na imagem. O container do backend também usa bind mount (`./backend:/app`) e roda `uvicorn --reload`, então alterações na API aparecem sem restart (recurso fez falta ao criar a rota de duplicar checklist).

Execução manual: backend com `uvicorn main:app --port 8000` dentro de `backend/` (precisa de `DATABASE_URL` válido); frontend com `npm run dev` dentro de `frontend/` (porta padrão 3000, precisa de `NEXT_PUBLIC_API_URL`).

## 2. Arquitetura

Arquitetura em três camadas, sem serviço intermediário: o navegador fala HTTP/JSON direto com a API.

```text
Navegador
  └─ Next.js (frontend/src/app, componentes "use client")
        └─ frontend/src/lib/api.ts  (único cliente HTTP, base = NEXT_PUBLIC_API_URL)
              └─ FastAPI (backend/main.py + backend/routers/*.py)
                    └─ SQLAlchemy 2.0 (backend/models.py, backend/schemas.py, backend/database.py)
                          └─ PostgreSQL (Neon em produção, container local em dev)
```

Camadas internas do backend:

- **Rotas HTTP:** um arquivo por domínio em `backend/routers/`. Cada rota recebe a sessão via `Depends(get_db)` e responde com schemas Pydantic.
- **Persistência:** modelos declarativos SQLAlchemy 2 (`Mapped`/`mapped_column`) em `backend/models.py`; criação de tabelas via `Base.metadata.create_all` no `lifespan` de `backend/main.py`.
- **Contratos:** `backend/schemas.py` concentra todos os schemas de entrada/saída (`*Create`, `*Update`, `*Response`).

Camadas do frontend:

- **Páginas (App Router):** `frontend/src/app/page.tsx` (`/`), `frontend/src/app/lute/page.tsx` (`/lute`), `frontend/src/app/goals/page.tsx` (`/goals`), `frontend/src/app/songs/page.tsx` (`/songs`), `frontend/src/app/scripts/page.tsx` (`/scripts`), `frontend/src/app/limpar-texto/page.tsx` (`/limpar-texto`), `frontend/src/app/relatorio-gt/page.tsx` (`/relatorio-gt`), `frontend/src/app/pipeline-leads/page.tsx` (`/pipeline-leads`), `frontend/src/app/financeiro/page.tsx` (`/financeiro`), `frontend/src/app/leetcode/page.tsx` (`/leetcode`). Todas são componentes `"use client"` e buscam dados no cliente.
- **Layout fixo:** `frontend/src/app/layout.tsx` injeta `Sidebar` e `<main className="app-main">` em todas as rotas.
- **Componentes do Kanban:** `KanbanBoard`, `Column`, `Card`, `CardModal`, `Checklist`, `CreateCard`, `CreateColumn`, `ContextMenu`, `ConfirmModal`, `Toast`, `AppStatus`.
- **Cliente HTTP:** `frontend/src/lib/api.ts` exporta `API_URL` e os objetos `columnsApi`, `cardsApi`, `checklistsApi`, `labelsApi`, `backupApi`, `songsApi`, `goalsApi`, `settingsApi`, `scriptsApi`, `applicationsApi`, `jobSearchApi`, `pipelineApi`, `financeApi`, `leetcodeApi`.
- **Limpeza de texto compartilhada:** `frontend/src/lib/textClean.ts` concentra `PRESETS_KEY`, `parsePhrases`, `serializePhrases`, `normalizeTerm`, `removePhrases` e `readPresets`, usados por `/limpar-texto` e `/relatorio-gt`.
- **Estilos:** um único arquivo global, `frontend/src/app/globals.css` (variáveis de tema em `:root`).

Assistente desktop (protótipo, separado do site):

- **Módulos:** `assistant/dharma.py` (janelas, chat, habilidades com dicas, timer), `assistant/skills.py` (habilidades fixas e comandos), `assistant/llm.py` (OpenRouter gratuito) e `assistant/voice.py` (SAPI + Vosk). Usa `tkinter` da biblioteca padrão para as janelas, `pystray` + `Pillow` para bandeja e imagens, e fala com a API local do Dharma (`http://localhost:8008`) apenas nas habilidades de backup e de card — nunca com o banco diretamente.
- **Janelas:** `DharmaApp` é a janela raiz sem moldura (`overrideredirect`) que mostra só o assistente, sempre no topo, recortado no Windows via `-transparentcolor`; `ChatWindow` é um `Toplevel` escuro aberto ao clicar no assistente.
- **Bandeja:** `pystray.Icon` com `run_detached()` roda o loop de mensagens do Windows em outra thread (integra-se ao `mainloop` do Tk). Os cliques do menu só empilham funções em `DharmaApp._actions`, uma `queue.Queue` drenada pelo Tk a cada 80 ms — nenhum widget é tocado fora da thread principal.
- **Estado:** tudo em memória (visibilidade, posição das janelas, histórico do chat). Nada é persistido e nada sai da máquina.

## 3. Índice de localização

| Funcionalidade | Caminho | Responsável (módulo/classe) |
|---|---|---|
| Bootstrap da API, CORS, rotas, `/health` | `backend/main.py` | `app`, `lifespan`, `run_migrations`, `create_default_columns` |
| Conexão e sessão do banco | `backend/database.py` | `engine`, `SessionLocal`, `Base`, `get_db` |
| Modelos ORM | `backend/models.py` | `Column`, `Card`, `Checklist`, `ChecklistItem`, `Label`, `Song`, `JobApplication`, `GoalPeriod`, `GoalCategory`, `Goal`, `Setting`, `Script`, `ScriptStep`, `BackupFile`, `FinanceTransaction`, `Investment`, `InvestmentSnapshot`, `LeetCodeProblem`, `LeetCodeTopic` |
| Schemas Pydantic | `backend/schemas.py` | `*Create`, `*Update`, `*Response`, `ReorderRequest` |
| Colunas do Kanban | `backend/routers/columns.py` | `router` (prefixo `/columns`) |
| Cards, capa e movimento | `backend/routers/cards.py` | `router` (prefixo `/cards`) |
| Checklists e itens | `backend/routers/checklists.py` | `router` (sem prefixo) |
| Etiquetas | `backend/routers/labels.py` | `router` (sem prefixo) |
| Músicas | `backend/routers/songs.py` | `router` (prefixo `/songs`) |
| Metas (períodos, categorias, metas) | `backend/routers/goals.py` | `router` (prefixo `/goals`) |
| Candidaturas (Lute) | `backend/routers/applications.py` | `router` (prefixo `/applications`) |
| Financeiro (transações e investimentos) | `backend/routers/finance.py` | `router` (prefixo `/finance`), `_total_invested`, `_record_snapshot` |
| LeetCode (problemas e domínio por assunto) | `backend/routers/leetcode.py` | `router` (prefixo `/leetcode`), `TOPICS`, `_ensure_topics` |
| Busca de vagas no backend-br/vagas (IA gratuita) | `backend/routers/job_search.py` | `router` (prefixo `/job-search`), `SearchRequest`, `_fetch_issues`, `_job`, `_company_and_role`, `_prompt`, `_ai_selection` |
| Scripts e passos | `backend/routers/scripts.py` | `router` (prefixo `/scripts`) |
| Configurações chave-valor | `backend/routers/settings.py` | `router` (prefixo `/settings`) |
| Backup do banco | `backend/routers/backup.py` | `router` (prefixo `/backup`) |
| Quadro Kanban (tela `/`) | `frontend/src/app/page.tsx`, `frontend/src/app/components/KanbanBoard.tsx` | `Home`, `KanbanBoard` |
| Modal de card | `frontend/src/app/components/CardModal.tsx` | `CardModal` |
| Coluna e card | `frontend/src/app/components/Column.tsx`, `frontend/src/app/components/Card.tsx` | `Column`, `Card`, `CardContent` |
| Checklist na UI | `frontend/src/app/components/Checklist.tsx` | `Checklist` |
| Tela de metas | `frontend/src/app/goals/page.tsx` | `GoalsPage` |
| Tela Financeiro (`/financeiro`) | `frontend/src/app/financeiro/page.tsx` | `FinanceiroPage`, `buildMonthlyBars()`, `formatBRL()`, `parseAmount()` |
| Tela LeetCode (`/leetcode`) | `frontend/src/app/leetcode/page.tsx` | `LeetCodePage`, `weekStart()`, `buildWeeks()` |
| Tela Lute (vagas) | `frontend/src/app/lute/page.tsx` | `LutePage`, `buildMonths()`, `monthKey()`, `formatDate()`, `handleOpenCard()`, `handleCardSave()`, `handleCardDelete()` |
| Tela de músicas | `frontend/src/app/songs/page.tsx` | `SongsPage` |
| Tela de scripts | `frontend/src/app/scripts/page.tsx` | `ScriptsPage` |
| Limpeza de texto (remover palavras/frases, palavras salvas) | `frontend/src/app/limpar-texto/page.tsx` | `LimparTextoPage` |
| Relatório GT (relatório quinzenal) | `frontend/src/app/relatorio-gt/page.tsx` | `RelatorioGtPage`, `formatDate`, `formatPeriod`, `addDays`, `addDashes` |
| Funções de limpeza de texto e leitura das palavras salvas | `frontend/src/lib/textClean.ts` | `PRESETS_KEY`, `parsePhrases`, `serializePhrases`, `normalizeTerm`, `removePhrases`, `readPresets` |
| Pipeline Leads (tela `/pipeline-leads`) | `frontend/src/app/pipeline-leads/page.tsx` | `PipelineLeadsPage`, `runStep()`, `handleDownload()` |
| Rotas da pipeline (OpenRouter + PPTX) | `backend/routers/pipeline.py` | `router`, `config`, `models`, `step`, `pptx`, `extract`, `_render_prompt`, `_attempt`, `_chat`, `_leitura`, `_disponivel`, `_ruim` |
| Prompts das 3 etapas da pipeline | `backend/pipeline_leads/prompts/01-extrair-fatos.md`, `02-gerar-escopo.md`, `03-gerar-conteudo-slides.md` | bloco `<contexto>` preenchido por `_render_prompt()` |
| Montagem e validação do PPTX | `backend/pipeline_leads/build.py` | `build_pptx_bytes`, `validate_conteudo`, `fill`, `drop_slides`, `ajusta`, `ajusta_caixa`, `_linhas` |
| Template da proposta comercial | `backend/pipeline_leads/proposta-modelo.pptx` | (arquivo binário) |
| Navegação lateral + backup | `frontend/src/app/components/Sidebar.tsx` | `Sidebar` |
| Busca global `Ctrl+K` | `frontend/src/app/components/GlobalSearch.tsx`, `backend/routers/search.py` | `GlobalSearch`, `global_search`, `cardsApi.search` |
| PIN de acesso e bloqueio | `frontend/src/app/components/LockScreen.tsx`, `frontend/src/app/components/LockControls.tsx` | `LockScreen`, `LockControls`, `PIN_KEY`, `UNLOCKED_KEY` |
| Filtros, prazos e arquivo do Kanban | `frontend/src/app/components/KanbanBoard.tsx`, `frontend/src/lib/kanbanOrder.ts` | `updateFilters`, `isDueSoon`, `isOverdue`, `openArchived`, `restoreArchived` |
| Histórico de etapas da candidatura | `backend/models.py`, `backend/routers/applications.py`, `frontend/src/app/lute/page.tsx` | `ApplicationStageChange`, `update_application` |
| Fechar modais com Esc | `frontend/src/lib/useEscape.ts` | `useEscape` |
| Cliente HTTP e tipos | `frontend/src/lib/api.ts` | `request`, `API_URL`, `*Api` |
| Estilos globais | `frontend/src/app/globals.css` | variáveis em `:root` |
| Testes de frontend | `frontend/src/__tests__/CardModal.test.tsx`, `frontend/src/__tests__/KanbanBoard.test.tsx` | Vitest + Testing Library |
| Infra local | `docker-compose.yml` | serviços `frontend`, `backend`, `postgres` |
| Deploy da API no Render | `render.yaml`, `backend/Dockerfile` | serviço `dharma-api` |
| Assistente flutuante (protótipo) | `assistant/dharma.py` | `DharmaApp`, `ChatWindow`, `build_orb_frames`, `build_tray_image`, `_assistant_base`, `_build_parts`, `_ring`, `main` |
| Imagem do assistente | `assistant/assets/dharma.png` | carregada por `_assistant_base()` (janela e bandeja) |
| Atalho de inicialização (Windows) | `%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\Dharma.lnk` | aponta para `assistant/Dharma.vbs` |
| Atalho global Shift+D | `assistant/dharma.py` | `HotkeyListener`, `HOTKEY_LABEL`, `MOD_SHIFT`, `MOD_NOREPEAT`, `WM_HOTKEY` |
| Habilidades fixas (dev, foco, backup, card, risco) | `assistant/skills.py` | `Program`, `PROGRAMS`, `LINKS`, `run_dev_mode`, `open_program`, `find_program`, `running_processes`, `match_command`, `parse_focus`, `parse_open`, `risk_text`, `card_description`, `create_card`, `create_backup`, `_http`, `HELP_TEXT` |
| Análise de pedido/prazo | `assistant/llm.py`, `assistant/dharma.py` | `RISK_PROMPT`, `analyze_risk`, `ChatWindow.run_risk` |
| Habilidades no chat + dicas | `assistant/dharma.py` | `SKILLS`, `Tooltip`, `ChatWindow._build_skills`, `_skill_click`, `icon_image` |
| Chat com IA gratuita (sem treino por padrão) | `assistant/llm.py` | `chat`, `title_for`, `free_models`, `api_key`, `has_key`, `SYSTEM_PROMPT`, `PREFERRED` |
| Entrada do chat (texto + microfone) | `assistant/dharma.py` | `ChatWindow._build_input`, `_on_return`, `_get_input`, `_set_input`, `mic_icon`, `mic_button` |
| Mini timer do foco | `assistant/dharma.py` | `FocusBadge` (`start`, `update`, `set_paused`, `place`, `set_visible`, `_small_button`, `close_btn`) |
| Log de erros do assistente | `assistant/dharma.py` | `LOG_PATH` (`assistant/dharma_error.log`), `LOG_MAX_BYTES`, `report_error()`, `install_error_logging()`, `DharmaApp._error_note()` |
| Pomodoro (pausar/continuar/resetar/descanso) | `assistant/dharma.py`, `assistant/skills.py` | `DharmaApp.focus_command`, `focus_start`, `focus_pause`, `focus_resume`, `toggle_pause`, `focus_reset`, `focus_stop`, `start_break`, `_timer_tick`, `_timer_finish`; `skills.parse_break_minutes` |
| Voz (falar e ouvir) | `assistant/voice.py` | `speak`, `stop_speaking`, `listen`, `warm_up`, `available`, `list_voices`, `set_voice`, `current_voice`, `_whisper_text`, `_vosk_text`, `_load_whisper`, `_load_model`, `ensure_model` |
| Preferências do chat (voz) | `assistant/settings.json` | `load_settings`, `save_settings`, `SETTINGS_PATH` |
| Falar com voz neural (Edge) | `assistant/voice.py` | `EDGE_VOICES`, `DEFAULT_VOICE`, `voice_choices`, `_render_speech`, `_edge_speak`, `_sapi_speak` |
| Modelo de voz offline (Whisper) | `assistant/models/whisper/` | baixado pelo `faster-whisper` na primeira gravação (`WhisperModel`, ~460 MB) |
| Modelo de voz reserva (Vosk) | `assistant/models/vosk-model-small-pt-0.3` | baixado por `voice.ensure_model()` |
| Dependências de voz | `assistant/requirements-voice.txt` | `faster-whisper`, `vosk`, `sounddevice` |
| Iniciador de duplo clique | `assistant/Dharma.vbs` | roda `pythonw.exe dharma.py` sem console |
| Dependências do assistente | `assistant/requirements.txt` | `Pillow`, `pystray` |

## 4. Funcionalidades

### Quadro Kanban
- **O que faz:** lista colunas em ordem de `position` e os cards de cada coluna; permite arrastar colunas (reordenação horizontal) e cards entre colunas.
- **Arquivos:** `frontend/src/app/components/KanbanBoard.tsx`, `frontend/src/app/components/Column.tsx`, `frontend/src/app/components/Card.tsx`, `backend/routers/columns.py`, `backend/routers/cards.py`
- **Pontos de entrada:** componente `KanbanBoard`, `handleDragEnd()`; rotas `GET/POST /columns/`, `PATCH/DELETE /columns/{column_id}`, `POST /columns/reorder`, `GET/POST /cards/`, `POST /cards/{card_id}/move`, `PATCH/DELETE /cards/{card_id}`
- **Observação:** ao soltar um card, o frontend chama `cardsApi.move()` e depois reescreve `position` dos cards de destino via `cardsApi.update()`.
- **Criar card:** `frontend/src/app/components/CreateCard.tsx` (`CreateCard`) envia `POST /cards/` apenas com `column_id` e `title`; cada coluna renderiza seu próprio formulário.

### Colunas (criar, renomear, excluir)
- **O que faz:** cria coluna pelo formulário no fim do quadro, renomeia inline no cabeçalho e exclui com confirmação (a exclusão remove os cards por cascade).
- **Arquivos:** `frontend/src/app/components/CreateColumn.tsx`, `frontend/src/app/components/Column.tsx`, `backend/routers/columns.py`
- **Pontos de entrada:** `CreateColumn`, `Column.handleRename()`, `Column.handleDelete()`

### Modal de card (título, descrição, prazo, capa)
- **O que faz:** abre o card em modal; salva título/descrição no `blur`, salva prazo em popup próprio e envia capa por upload multipart.
- **Arquivos:** `frontend/src/app/components/CardModal.tsx`, `backend/routers/cards.py`
- **Pontos de entrada:** `CardModal`, `handleSave()`, `handleClose()`, `handleSaveDeadline()`, `handleUploadCover()`; rotas `PATCH /cards/{card_id}`, `POST /cards/{card_id}/cover`, `GET /cards/{card_id}/cover`
- **Detalhes verificados:** `description: null` é enviado explicitamente para persistir a limpeza do campo; `editsRef`/`savedRef` controlam se há edição pendente para não sobrescrever o que está sendo digitado. O modal não fecha ao clicar no overlay (`CardModal` não trata clique no fundo).
- **Capa:** a imagem é gravada em `cards.cover_data` (BYTEA) e `cards.cover_content_type`; `cards.cover_url` recebe o caminho `/cards/{id}/cover`. Limite de 5 MB (`MAX_COVER_BYTES`) e exigência de `content_type` iniciando com `image/`.

### Checklists do card
- **O que faz:** cria, renomeia, reordena, duplica, marca e exclui checklists e itens; o nome da checklist é editado inline no cabeçalho (clique no nome abre o input; `Enter`/`blur` salva via `PATCH /checklists/{checklist_id}`, `Esc` cancela) e só o ícone de arrastar (`GripVertical`) carrega `dragHandleProps`; exibe barra de progresso e contador `feitos/total`. O botão de duplicar (`Copy`, título "Duplicar checklist") no cabeçalho da checklist copia a checklist com todos os itens (texto, ordem e estado marcado) e acrescenta a cópia ao fim do card com o nome "<nome> (cópia)".
- **Arquivos:** `frontend/src/app/components/Checklist.tsx`, `frontend/src/app/components/CardModal.tsx`, `backend/routers/checklists.py`
- **Pontos de entrada:** componente `Checklist` (`handleDuplicate()`), `checklistsApi.duplicate()`; rotas `GET/POST /cards/{card_id}/checklists`, `POST /checklists/{checklist_id}/duplicate`, `PATCH/DELETE /checklists/{checklist_id}`, `POST /checklists/{checklist_id}/items`, `PATCH/DELETE /checklist-items/{item_id}`, `POST /checklists/reorder`, `POST /checklist-items/reorder`
- **Detalhes verificados:** quando `position` não é enviado, o backend calcula a próxima posição como último + 1.

### Etiquetas do card
- **O que faz:** cria, edita e exclui etiquetas com nome e cor; renderiza chips coloridos no card e no modal.
- **Arquivos:** `frontend/src/app/components/CardModal.tsx`, `frontend/src/app/components/Card.tsx`, `backend/routers/labels.py`
- **Pontos de entrada:** `handleCreateLabel()`, `handleUpdateLabel()`, `handleDeleteLabel()`; rotas `GET/POST /cards/{card_id}/labels`, `PATCH/DELETE /labels/{label_id}`
- **Observação:** a paleta fixa no frontend é `["681314", "B75142", "747880", "FFFFFF"]` (`LABEL_COLORS`).

### Duplicar e excluir card
- **O que faz:** menu de contexto (clique direito) oferece Duplicar e Excluir; duplicar copia título com sufixo " (cópia)", descrição, prazo, checklists, itens (inclusive marcados) e etiquetas.
- **Arquivos:** `frontend/src/app/components/KanbanBoard.tsx`, `frontend/src/app/components/Card.tsx`, `frontend/src/app/components/ContextMenu.tsx`
- **Pontos de entrada:** `handleCardDuplicate()`, `handleCardDeleteFromContext()`, `handleConfirmDeleteCard()`, componente `ContextMenu`

### Wallpaper do quadro
- **O que faz:** troca o plano de fundo do Kanban por uma imagem escolhida pelo usuário; a imagem é convertida em data URL e guardada na tabela `settings` com a chave `kanban-wallpaper`.
- **Arquivos:** `frontend/src/app/components/KanbanBoard.tsx`, `backend/routers/settings.py`
- **Pontos de entrada:** `handleWallpaperUpload()`, `handleRemoveWallpaper()`; rotas `GET /settings/{key}`, `PUT /settings/{key}`

### Configurações chave-valor
- **O que faz:** armazena pares chave/valor em texto; `GET /settings/{key}` devolve `value` vazio quando a chave não existe.
- **Arquivos:** `backend/routers/settings.py`, `backend/models.py`, `frontend/src/lib/api.ts`
- **Pontos de entrada:** `get_setting()`, `update_setting()`, `settingsApi.get()`, `settingsApi.set()`

### Backup do banco e download
- **O que faz:** executa `pg_dump` no banco apontado por `DATABASE_URL`, grava o `.sql` na tabela `backup_files` (sem os dados de `backup_files`, via `--exclude-table-data`) e mantém apenas os 10 mais recentes (`MAX_BACKUPS`); o frontend baixa o arquivo gerado.
- **Arquivos:** `backend/routers/backup.py`, `frontend/src/app/components/Sidebar.tsx`, `backend/Dockerfile`
- **Pontos de entrada:** `generate_backup()`, `create_backup()`, `list_backups()`, `download_backup()`, `_pg_connection()`, `create_startup_backup()` em `main.py`; rotas `POST /backup/`, `GET /backup/`, `GET /backup/download/{filename}`; botão "Backup" em `Sidebar.handleBackup()`
- **Backup ao iniciar:** cada start da API dispara `create_startup_backup()` em uma thread (o start não espera o `pg_dump`); o log mostra `[backup] criado ao iniciar: <arquivo>`. Falha no `pg_dump` só escreve `[backup] falhou ao iniciar: ...`. Desligue com `DHARMA_BACKUP_ON_START=0`.
- **Observação:** depende do binário `pg_dump` presente na imagem (`postgresql-client` instalado em `backend/Dockerfile`). A retenção continua em 10 arquivos, então reinícios frequentes não enchem o banco.

### Metas por período
- **O que faz:** hierarquia Período → Categoria → Meta. Lista períodos em abas, expande categorias e calcula progresso de cada meta como `(current_value - initial_value) / (target_value - initial_value)`, limitado a 0–100%, com cor por faixa (<33% vermelho, <66% amarelo, acima verde).
- **Arquivos:** `frontend/src/app/goals/page.tsx`, `backend/routers/goals.py`, `frontend/src/lib/api.ts`
- **Pontos de entrada:** componente `GoalsPage`, `handleSavePeriod()`, `handleSaveCategory()`, `handleSaveGoal()`, `getProgressColor()`; rotas `GET/POST /goals/periods`, `PATCH/DELETE /goals/periods/{period_id}`, `POST /goals/periods/{period_id}/categories`, `PATCH/DELETE /goals/categories/{category_id}`, `POST /goals/categories/{category_id}/goals`, `PATCH/DELETE /goals/goals/{goal_id}`
- **Observação:** o caminho `/goals/goals/{id}` é consequência do prefixo `/goals` do router somado à rota `/goals/{goal_id}`.
- **Datas:** `start_date`/`end_date` são strings `YYYY-MM-DD`, não `Date` (ver seção 5).

### Financeiro (controle financeiro)
- **O que faz:** tela em `/financeiro` com quatro KPIs do mês (saldo, receitas, despesas e total investido), um painel de investimentos com gráfico de evolução do total ao longo do tempo e um painel de lançamentos (receitas e despesas) com gráfico de barras dos últimos 6 meses. Tudo em reais (`Intl.NumberFormat` pt-BR).
- **Filtro geral:** no cabeçalho há dois seletores, Mês (`Janeiro` a `Dezembro`) e Ano (a partir de 2027), no estado `filter` (`defaultFilter()` usa o mês atual se o ano for 2027+, senão janeiro de 2027). A chave `AAAA-MM` selecionada (`selectedKey`) filtra as transações e os investimentos pela data, os KPIs (inclusive o total investido e a contagem), os pontos do gráfico de investimentos (`monthHistory`, por `created_at`) e o gráfico de barras, que mostra os 6 meses até o mês filtrado.
- **Lançamentos:** o formulário aceita tipo (despesa/receita), descrição, categoria opcional, valor e data (padrão hoje). Cada linha tem lápis (carrega o lançamento no formulário e salva por `PATCH`) e lixeira (`ConfirmModal`). A lista fica em ordem de data decrescente, com rolagem interna.
- **Investimentos:** o formulário tem só banco, valor e data (o campo nome saiu; a coluna `name` continua no modelo/API com padrão vazio por compatibilidade, e a lista usa o banco como título). Pode ser criado, editado e excluído sem limite de quantidade. Toda criação, edição ou exclusão grava um `InvestmentSnapshot` com o total investido, e o gráfico de linha mostra os últimos 200 pontos (um ponto único aparece como bolinha).
- **Arquivos:** `backend/routers/finance.py`, `backend/models.py`, `backend/schemas.py`, `backend/main.py`, `frontend/src/app/financeiro/page.tsx`, `frontend/src/lib/api.ts`, `frontend/src/app/components/Sidebar.tsx`, `frontend/src/app/globals.css`
- **Pontos de entrada:** componente `FinanceiroPage`, `fetchAll()`, `handleSaveTransaction()`, `handleSaveInvestment()`, `handleEditTransaction()`, `handleEditInvestment()`, `handleConfirmDelete()`; `financeApi` em `api.ts`; rotas `GET/POST /finance/transactions/`, `PATCH/DELETE /finance/transactions/{id}`, `GET/POST /finance/investments/`, `PATCH/DELETE /finance/investments/{id}`, `GET /finance/investments/history`; classes `.finance-*`. Link "Financeiro" (ícone `DollarSign`) na sidebar antes de Scripts.
- **Observação:** as tabelas novas são criadas por `Base.metadata.create_all` no start da API; as colunas posteriores de `investments` (`bank` e `date`, com a remoção de `institution` e `category`) entram por `ALTER TABLE` em `run_migrations()`. `date` é texto `YYYY-MM-DD` como em `JobApplication.applied_date`. Valores usam `float` como em `Goal`; o histórico de investimentos não é apagado ao excluir um investimento.

### LeetCode (acompanhamento de estudos)
- **O que faz:** tela em `/leetcode` com três blocos. (1) **Planilha de acompanhamento:** formulário e tabela com Problema, Estrutura/algoritmo, Dificuldade (Easy/Medium/Hard), Resolvido sozinho? (Sim/Não), Data e Revisão (próxima revisão) — o antigo campo "Precisou de ajuda?" foi removido por ser o inverso lógico de "Resolvido sozinho?"; cada linha tem lápis (carrega no formulário e salva por `PATCH`) e lixeira (`ConfirmModal`). (2) **Domínio por assunto:** tabela com os nove assuntos fixos (Two Pointers, Hash Map, Sliding Window, Binary Search, Stack, Linked List, Trees, Graphs, Dynamic Programming), a contagem de problemas resolvidos de cada um e um seletor de domínio (`nao_iniciado`, `aprendendo`, `precisa_pratica`, `bom_dominio` — rótulos Não iniciado, Aprendendo, Precisa de prática, Bom domínio), além da lista "Considere dominado quando conseguir" com os cinco critérios. (3) **Evolução semanal:** tabela por semana (segunda-feira) com problemas resolvidos, resolvidos sem ajuda e quantos precisaram revisar (problemas da semana com data de revisão marcada), calculada no navegador a partir dos problemas.
- **Arquivos:** `backend/routers/leetcode.py`, `backend/models.py`, `backend/schemas.py`, `backend/main.py`, `frontend/src/app/leetcode/page.tsx`, `frontend/src/lib/api.ts`, `frontend/src/app/components/Sidebar.tsx`, `frontend/src/app/globals.css`
- **Pontos de entrada:** componente `LeetCodePage`, `fetchAll()`, `handleSave()`, `handleEdit()`, `handleConfirmDelete()`, `handleDomainChange()`; auxiliares `weekStart()`, `buildWeeks()`, `formatDate()`; `leetcodeApi` em `api.ts`; rotas `GET/POST /leetcode/problems/`, `PATCH/DELETE /leetcode/problems/{problem_id}`, `GET /leetcode/topics`, `PATCH /leetcode/topics/{topic_id}`; classes `.leetcode-*` e link "LeetCode" (ícone `Code2`) na sidebar.
- **Observação:** as tabelas `leetcode_problems` e `leetcode_topics` são criadas por `Base.metadata.create_all` no start da API; os nove assuntos são inseridos por `_ensure_topics()` na primeira leitura de `/leetcode/topics` (e quando um problema usa um assunto novo). `solved_date` e `review_date` são texto `YYYY-MM-DD`; dificuldade e domínio são validados no backend (400 se inválidos).

### Lute (acompanhamento de vagas)
- **O que faz:** tela em `/lute` que registra as candidaturas (empresa, vaga, data e etapa) e mostra os números ao longo do tempo. No topo ficam quatro indicadores (total de candidaturas, neste mês, em andamento e aprovadas) e um gráfico de barras dos últimos 12 meses em SVG, montado no navegador a partir de `applied_date`. Abaixo, o formulário de cadastro (empresa, vaga, data com valor inicial de hoje e etapa) e um kanban de cinco colunas fixas — Não aplicado, Aplicado, Processo seletivo, Negado e Aprovado — com contagem por coluna. Cada coluna tem altura máxima de 500px (cerca de 5 cards visíveis) e rola por dentro (`.lute-col-body` com `overflow-y: auto`), então a página não cresce sem limite. Os cards têm `flex-shrink: 0` para manter a altura natural (empresa, vaga e rodapé) dentro da coluna flex; sem isso o flex espremia os cards até só aparecer o nome da empresa. Acima do kanban há uma barra de filtro (`.lute-filter`, campo `cardFilter`) que filtra os cards de todas as colunas por empresa, vaga ou observação, sem diferenciar maiúsculas nem acentos (`normalizeText()`); a contagem de cada coluna reflete os cards filtrados e o botão ✕ limpa o filtro.
- **Abrir o card:** clicar em um card do kanban abre um modal (`.lute-modal`) com os campos empresa, vaga, data, etapa e observações. "Salvar" grava tudo por `PATCH /applications/{id}` e move o card se a etapa mudou; "Excluir" fecha o modal e abre o `ConfirmModal` da página; `Esc` e o ✕ fecham sem salvar (o clique no fundo não fecha). O clique no fim de um arrasto não abre o modal (`suppressClickRef`, zerado no `mousedown`) e o botão de lixeira do card usa `stopPropagation`. Quando as observações começam com `http(s)://` (é onde a busca de vagas grava a URL da vaga), o modal mostra o link "Abrir link da vaga". O card ganhou `title="Abrir candidatura"` e hover na borda (sem tocar na cor da esquerda, que identifica a etapa).
- **Arquivos:** `frontend/src/app/lute/page.tsx`, `frontend/src/lib/api.ts`, `backend/routers/applications.py`, `backend/models.py`, `backend/schemas.py`, `frontend/src/app/components/Sidebar.tsx`, `frontend/src/app/globals.css`
- **Pontos de entrada:** componente `LutePage`, `handleCreate()`, `handleStageChange()`, `handleDrop()`, `handleDelete()`, `fetchApplications()`, `handleOpenCard()`, `handleCloseCard()`, `handleCardSave()`, `handleCardDelete()`; auxiliares `todayISO()`, `formatDate()`, `monthKey()`, `buildMonths()`, `normalizeText()`; constantes `STAGES` (chaves `nao_aplicado`, `aplicado`, `processo_seletivo`, `negado`, `aprovado`); rotas `GET/POST /applications/`, `PATCH/DELETE /applications/{application_id}`
- **Observação:** mover um card entre colunas usa o drag-and-drop nativo do HTML5 (sem biblioteca) e grava a nova etapa com `PATCH`; o card aparece de imediato na coluna de destino e, se a chamada falhar, a lista é recarregada. A exclusão usa `ConfirmModal`. O gráfico usa só atributos SVG (`rect`), sem CSS inline. As classes de estilo são `.lute-*`, com a cor da borda esquerda do card por etapa (`stage-<chave>`).

### Busca de vagas (backend-br/vagas + IA gratuita)
- **O que faz:** painel dentro de `/lute` que procura vagas abertas no repositório `backend-br/vagas` pelas etiquetas do próprio repositório — PJ, Júnior e Remoto, cada uma ligada por um chip — e mostra só as vagas que combinam, já com um resumo e o motivo de cada uma. O botão "Adicionar" cria na hora uma candidatura em **Não aplicado**, com a data de hoje e o link da vaga nas observações.
- **Como busca:** o backend lê as issues abertas pela API REST pública do GitHub com `labels=PJ,Júnior,Remoto` (o parâmetro combina as etiquetas com **E lógico**: as três marcadas devolvem só vaga com as três; desmarcar uma amplia a lista). PRs são descartados. Em seguida um modelo gratuito do OpenRouter recebe a lista compacta (número, título, etiquetas e idade) e devolve um JSON escolhendo até 8 vagas por número, com `empresa`, `cargo`, `resumo` e `motivo` — o backend só aceita números que existiam na busca, então a IA não inventa vagas.
- **Sem IA:** sem `OPENROUTER_API_KEY` ou se todos os modelos gratuitos falharem, a resposta traz a lista filtrada pelo GitHub com `fonte: "filtro"` e um aviso na tela; a busca nunca fica inutilizável. Erros do GitHub são traduzidos: limite de requisições → 429 com a dica do `GITHUB_TOKEN`, etiqueta inválida → 400, falha de rede → 502.
- **Arquivos:** `backend/routers/job_search.py`, `frontend/src/app/lute/page.tsx`, `frontend/src/lib/api.ts`, `frontend/src/app/globals.css`
- **Atalhos no Google:** abaixo dos chips fica a lista `GOOGLE_QUERIES` com seis buscas prontas — `site:vagas.solides.com.br desenvolvedor PJ remoto`, `site:gupy.io desenvolvedor PJ remoto -sênior -senior`, `site:inhire.app desenvolvedor PJ remoto -sênior -senior`, `"desenvolvedor" "PJ" "remoto" (indústria OR agência OR contabilidade OR clínica OR logística)`, `"vaga" "PJ" "remoto" (n8n OR automação OR integrações) python` e `"desenvolvedor" "PJ" "remoto" (Curitiba OR Joinville OR "Belo Horizonte" OR Goiânia)` (rótulos Solides, Gupy, Inhire, Por setor, Automação / n8n e Por cidade). Cada item é um link para `https://www.google.com/search?q=<consulta codificada>` aberto em nova aba; a consulta completa aparece no `title` e truncada na linha.
- **Pontos de entrada:** componente `LutePage` (`handleSearch()`, `handleAddJob()`, `toggleSearchLabel()`, constantes `SEARCH_LABELS` e `GOOGLE_QUERIES`); `jobSearchApi.search()`; rota `POST /job-search/` com `{labels: string[]}`; auxiliares `_fetch_issues()`, `_job()`, `_company_and_role()` (separa empresa e cargo do título `[Remoto] Cargo - Empresa`), `_prompt()`, `_ai_selection()`
- **Observação:** a curadoria reaproveita `_chat()`, `_disponivel()` e `_strip_fences()` da Pipeline Leads, então herda o fallback entre modelos gratuitos e a troca de slug morto. As classes de estilo são `.lute-search-*`, `.lute-chip`, `.lute-spin`, `.lute-queries-*` e `.lute-query*`.

### Músicas
- **O que faz:** cadastro de músicas com nome, batida (3 ou 4 tempos) e link do YouTube; tabela com busca local por nome e link externo "Abrir no YouTube".
- **Arquivos:** `frontend/src/app/songs/page.tsx`, `backend/routers/songs.py`
- **Pontos de entrada:** componente `SongsPage`, `handleSave()`, `handleDelete()`; rotas `GET/POST /songs/`, `PATCH/DELETE /songs/{song_id}`

### Scripts
- **O que faz:** lista de scripts com passos ordenados; cria, renomeia e exclui scripts, adiciona/edita/exclui passos e copia o texto de um passo para a área de transferência.
- **Arquivos:** `frontend/src/app/scripts/page.tsx`, `backend/routers/scripts.py`
- **Pontos de entrada:** componente `ScriptsPage`, `handleCreateScript()`, `handleCreateStep()`, `handleSaveStepText()`, `handleCopyStep()`; rotas `GET/POST /scripts/`, `PATCH/DELETE /scripts/{script_id}`, `POST /scripts/{script_id}/steps`, `PATCH/DELETE /scripts/steps/{step_id}`
- **Observação:** o backend só altera a posição de um passo novo quando `position` chega como `0` e já existem passos.

### Limpeza de texto
- **O que faz:** tela em `/limpar-texto` onde o usuário cola um texto e informa termos entre aspas duplas separados por ponto e vírgula; os termos são removidos do texto e o resultado aparece ao lado, com botão de copiar. A comparação ignora maiúsculas/minúsculas e acentos ("Concluidos" remove "concluídos"). O botão "Traços" (à esquerda de "Copiar") alterna a inclusão de um `-` no início de cada linha do resultado.
- **Arquivos:** `frontend/src/app/limpar-texto/page.tsx`, `frontend/src/lib/textClean.ts`, `frontend/src/app/components/Sidebar.tsx`, `frontend/src/app/globals.css`
- **Pontos de entrada:** componente `LimparTextoPage`; funções em `frontend/src/lib/textClean.ts`: `parsePhrases()` (separa por `;`, remove aspas e duplicados), `phrasePattern()` (regex tolerante a acento), `removePhrases()` (remove ocorrências, descarta linhas vazias e reduz espaços repetidos)
- **Palavras salvas:** o cadastro fica em um modal aberto pelo botão "Palavras salvas" ao lado do campo de termos. No modal estão o formulário de cadastro e a lista em checkboxes; marcar um checkbox adiciona o termo ao campo de remoção e desmarcar remove. O estado marcado é derivado do próprio campo (comparação sem acento e sem caixa), não de estado paralelo. Acima da lista ficam o contador e o botão "Selecionar todas"/"Desmarcar todas", que marca ou desmarca a lista inteira no campo de termos. Excluir uma palavra salva pede confirmação inline (ícones de confirmar/cancelar no lugar da lixeira). A lista é persistida na tabela `settings` com a chave `text-tool-presets` (JSON) via `settingsApi.get()` / `settingsApi.set()`; se a API falhar, a página continua funcionando em memória.
- **Observação:** processamento 100% no navegador; a única chamada de rede é a persistência das palavras salvas. As classes de estilo são `.text-tool-*`.

### Relatório GT (relatório quinzenal)
- **O que faz:** tela em `/relatorio-gt` que monta o prompt enviado ao Claude. O usuário escolhe um script e o passo que contém o prompt (por padrão já vem selecionado o script cujo nome contém "relat", como "Relatório Quinzenal", e o primeiro passo dele), cola o bloco de atividades, escolhe o período da quinzena em dois inputs `type="date"` (início e fim, calendário nativo; o `max`/`min` de cada um acompanha o outro campo) e a posição dessa linha (começo, padrão, ou fim). Ao informar o início, o fim é calculado como início + 14 dias (quinzena de 15 dias) e pode ser ajustado depois. As palavras salvas de `/limpar-texto` são removidas automaticamente e cada linha restante recebe um `-` (toggle "Traços", desligado por padrão). O texto final é `Data: DD/MM/YYYY a DD/MM/YYYY` + `prompt do script` + `atividades limpas`, separados por linha em branco, com botão "Copiar".
- **Arquivos:** `frontend/src/app/relatorio-gt/page.tsx`, `frontend/src/lib/textClean.ts`, `frontend/src/app/components/Sidebar.tsx`, `frontend/src/app/globals.css`
- **Pontos de entrada:** componente `RelatorioGtPage`, `formatDate()` (converte `YYYY-MM-DD` em `DD/MM/YYYY`), `addDays()` (soma dias em UTC e devolve `YYYY-MM-DD`), `formatPeriod()` (monta `início a fim`, ou só um dos lados quando o outro está vazio), `addDashes()`; `scriptsApi.list()`, `readPresets()`, `removePhrases()`
- **Observação:** a montagem ocorre no navegador; as chamadas de rede são apenas a lista de scripts e a leitura de `text-tool-presets`. A tela reutiliza as classes de layout `.text-tool-*` e tem estilos próprios em `.automation-*` e `.text-tool-select`. O link fica na sidebar acima de Scripts e Limpar texto.

### Pipeline Leads (proposta comercial)
- **O que faz:** tela em `/pipeline-leads` que roda 3 etapas no OpenRouter, **cada uma em uma sessão isolada** (só recebe o prompt daquela etapa e a saída da anterior): (1) materiais do lead → ficha de fatos; (2) ficha + tabela de preços → escopo no padrão Mentto (11 seções); (3) escopo → JSON dos 13 slides; em seguida monta o `.pptx` a partir do template. Cada saída aparece em textarea editável antes de disparar a próxima etapa, e o JSON pode ser corrigido à mão antes do download.
- **Ponto de partida:** os três cartões de "Ponto de partida" (`inicio`: `materiais`, `ficha` ou `escopo`) permitem entrar no meio do caminho quando o conteúdo já existe — "Já tenho a ficha de fatos" desliga a etapa 1 e deixa a caixa da ficha como entrada; "Já tenho o escopo" desliga as etapas 1 e 2 e deixa a caixa do escopo como entrada, indo direto para os slides. O botão "Mostrar/Ocultar etapas anteriores" (`mostrarAnteriores`) reexibe as etapas recolhidas, que continuam funcionando normalmente. As caixas de ficha e escopo têm botão próprio de anexo (`.pdf`, `.md`, `.txt`, `.docx`), que usa `POST /pipeline/extract` e insere somente o texto, sem o rótulo `### Material:` (esse rótulo fica restrito à etapa 1).
- **Arquivos:** `frontend/src/app/pipeline-leads/page.tsx`, `frontend/src/lib/api.ts`, `backend/routers/pipeline.py`, `backend/pipeline_leads/prompts/*.md`, `backend/pipeline_leads/build.py`, `backend/pipeline_leads/proposta-modelo.pptx`
- **Pontos de entrada:** componente `PipelineLeadsPage`, `runStep()`, `handleDownload()`, `handleFiles(list, alvo)`, `removeAnexo()`; estado `inicio`/`mostrarAnteriores`; rotas `GET /pipeline/config`, `GET /pipeline/models`, `POST /pipeline/step`, `POST /pipeline/extract`, `POST /pipeline/pptx`
- **Detalhes verificados:** `_render_prompt()` substitui só o bloco `<contexto>` que contém `[Cole aqui` — os prompts citam `<contexto>` inline no texto e trocar a primeira ocorrência apagava o miolo inteiro do prompt. O passo 3 envia `response_format: {type: "json_object"}` e repete sem o recurso se o provedor recusar; a resposta passa por `json.loads` antes de ir ao front (erro 422 com a linha). `_attempt()` envia `reasoning: {enabled: false}` — sem isso modelos como `ernie-5.5` e `flint` gastam os 16.000 tokens só pensando e devolvem `content` vazio (`finish_reason: length`); se o provedor recusar `response_format` ou `reasoning` com 400, o campo sai e a chamada repete (400 é rápido e não consome tokens). `_chat()` tenta o modelo escolhido e, em seguida, até 4 outros gratuitos do catálogo: troca de modelo tanto em 429 quanto quando a resposta vem sem texto; `httpx.HTTPError` (timeout, queda de conexão) também passa adiante em vez de virar 500. O que responder vazio ou sumir do catálogo (404) é marcado em `_ruins` e fica fora da cadeia por 15 min (`_ruim()`), porque um modelo de raciocínio obrigatório chega a gastar 8 minutos para não dizer nada — 429 não reprova o modelo (cota é passageira). `_leitura()` extrai o texto e resume em uma linha o motivo de cada falha (`HTTP 429`, `saída cortada no limite de tokens`, `vazio (finish_reason=...)`); erros 401/402/403 interrompem na hora (chave/créditos) e o resultado devolve o modelo que efetivamente respondeu.
- **Modelo padrão vivo:** `inclusionai/ling-3.2-flash:free` saiu do catálogo e respondia 404 em toda etapa; `/models` deixou de inserir à força o `OPENROUTER_MODEL` (só entra se existir no catálogo) e `_disponivel()` é chamado em `GET /config` e `POST /step` para trocar um slug morto (ou um com má nota em `_ruins`) pelo primeiro modelo elegível — a tela nunca abre com um modelo inexistente e a resposta devolve o modelo usado.
- **Layout:** cada etapa é um cartão (`.pipeline-step`, com borda tracejada e etiqueta "pulada" quando recolhida) com cabeçalho de número/título/ação; os painéis de entrada e saída ficam dentro do cartão (`.pipeline-step .text-tool-panel`), com textarea de 220px a 46vh. O ponto de partida é um grupo de três botões (`.pipeline-opt`, com ponto verde no ativo).
- **Montagem do PPTX:** o JSON do passo 3 preenche os slides do modelo e, depois de `fill` remover os slides 10 e 11 (pacotes de imagens), a proposta final tem 13 slides: 1–8, investimento, manutenção recorrente, roadmap, encerramento e "Dúvidas?". O preço aparece uma vez só — o slide de suspense antes do investimento foi retirado a pedido. A página de encerramento usa o texto do modelo ("A base já existe.", "Agora ela precisa virar um produto comercial." e "Vamos dar o próximo passo juntos?") e recebe do JSON apenas o nome do cliente e `fill()` escreve a frase do modelo, "Exclusiva para <cliente>" (id 329), então muda de proposta para proposta só nessa linha.
- **Ajuste automático de texto ("responsivo"):** o PowerPoint não tem auto-layout e não recalcula o texto sozinho (o `normAutofit` do modelo fica com `fontScale` vazio), por isso `ajusta()` roda por último em `build_pptx_bytes()`. A largura de cada caractere vem de uma tabela medida na Poppins real (Regular e SemiBold do Google Fonts, vale o maior dos dois porque o modelo usa os dois pesos), cada quebra de linha custa corpo × 1,2 × espaçamento, mas a última linha conta só a tinta (1 corpo), porque a caixa do modelo é desenhada na medida da tinta e não da caixa de linha — sem esse desconto o preço de 52 pt e o título de encerramento de 42 pt, que já cabiam no modelo, eram encolhidos para 48 e 37,5 pt; o espaço útil também desconta os insets da caixa. Quando o texto não cabe, na ordem: estica a caixa até o limite do card ou do primeiro bloco de baixo, empurra os blocos de texto de baixo (só quando não há um card no caminho), encolhe o corpo em passos de 0,5 pt (piso de 55% do original) e, por último, aperta o entrelinha. No fim uniformiza: caixas que começaram com o mesmo corpo no mesmo slide terminam todas no menor corpo que alguma precisou, para um card de 14 pt não ficar ao lado de outro de 10,5 pt. No `Proposta.pptx` real isso tirou 43 caixas vazando para 0 sem mexer no layout.
- **Roadmap com menos de 3 meses:** `s13.meses` aceita de 1 a 3 itens e `fill()` completa o que faltar com blocos "A definir" (título, subtítulo e item), porque o escopo pode não fechar os três meses e recusar a proposta por isso custava a geração inteira; mais de 3 meses continua sendo erro de validação.
- **Preço no slide 9 do JSON:** o valor em destaque (`s9.valor`) é sempre o mês cheio (valor mensal, ex. `R$ 17.500`) e `s9.detalhe[1]` traz o total do contrato (`R$ 35.000` para 2 meses) em corpo menor; isso é regra do prompt 03, não do `build.py`, que só grava o texto do JSON. O texto do card verde (`rotulo`, `valor` e `detalhe`, ids 215–217) é centralizado na caixa por `fill()` (`PP_ALIGN.CENTER`), enquanto a lista "Inclui" (`s9.itens`) continua alinhada à esquerda: ela fala só do que será entregue — as funcionalidades, segurança, testes, hospedagem e prazo que os slides anteriores apresentaram —, nunca de preço, parcela ou forma de pagamento.
- **Linguagem e limites do prompt 03:** o prompt pede texto para cliente leigo, sem termo técnico solto, com lista de palavras proibidas (API, backend, frontend, deploy, sprint, mock, stack, endpoint, refactor e infraestrutura) e trocas fixas — mock → "dados fictícios", sprint → "etapa", deploy → "publicação", backend → "sistema", API/endpoint → "conexão com outros sistemas"; o prompt 02 ganhou a mesma regra para o escopo não devolver jargão para os slides. Os limites caíram para títulos de 60 caracteres, itens de 70, descrições de card de 120 e faixas de 95, o que reduz o encolhimento do auto-ajuste.
- **Manutenção recorrente:** o slide 12 do modelo ("Custos recorrentes de operação") é sempre preenchido, mesmo sem esses números no escopo: os três blocos saem como manutenção e suporte, hospedagem/infraestrutura e total mensal recorrente, com `A definir` quando o escopo não traz os valores. O prompt 03 também manda informar `titulo`, porque o título do modelo cita "após os 2 meses".
- **Validação do PPTX:** `validate_conteudo()` confirma os 12 slides (`s1`–`s9`, `s12`–`s14`), a contagem de `colunas` (3), `cards` (3 ou 4 conforme o slide), `etapas` (4), `blocos` (3) e `meses` (de 1 a 3), e aponta o caminho exato do campo faltando; `build_pptx_bytes()` grava em memória e remove os slides 10 e 11 do template.
- **Modelos:** `GET /pipeline/models` filtra o catálogo ao vivo (id terminado em `:free`, com `response_format` e saída ≥ 16.000 tokens) e fica em cache de 15 min; se falhar, a tela fica com `OPENROUTER_MODEL`. Gratuitos limitam 20 req/min e 50 req/dia e somem do catálogo sem aviso — por isso o filtro é ao vivo e não uma lista fixa.
- **Observação:** os prompts, o script de montagem e o template vieram de `pipelineLeads/` e agora ficam em `backend/pipeline_leads/` (o diretório antigo mantém só os materiais de exemplo); assim entram no contexto de build do Docker/Render.

### Assistente flutuante (Dharma)
- **O que faz:** mantém um ícone da Dharma na **bandeja do Windows** (área dos ícones pequenos, ao lado do relógio, possivelmente dentro da setinha "^"); esse ícone é o controle de mostrar/ocultar. Quando visível, a Dharma flutua sobre as outras janelas (imagem em `assistant/assets/dharma.png`), arrastável com o mouse. Ao lado esquerdo dela fica um **ícone de chat** (30 px, mesma placa escura dos ícones de habilidade); um clique nele abre o chat. **Duplo clique** na imagem também abre o chat; clique simples oculta a Dharma junto com o ícone de chat (clicar dentro do chat não oculta nada) e arrastar move os dois juntos. Também abrem o chat: clique esquerdo no ícone da bandeja (ação padrão) e o menu de contexto da imagem.
- **Instância única:** `already_running()` cria um mutex nomeado (`DharmaAssistenteSingleInstance`) e, se já existir um, a segunda execução apenas imprime um aviso e sai — evita duas bandejas e dois atalhos `Shift+D` disputando a tecla quando o iniciar-com-o-Windows coincide com um duplo clique.
- **Atalho global:** `Shift+D` mostra/oculta de qualquer lugar do Windows, implementado com `RegisterHotKey` + laço de mensagens próprio em `HotkeyListener` (thread separada, sem gancho de teclado e sem dependência externa). Se outro programa já usa o atalho, o registro falha e o chat avisa.
- **Bandeja:** clique esquerdo no ícone (ação padrão "Abrir chat", o caminho mais óbvio agora que as habilidades ficam dentro do chat). Menu do ícone: "Abrir chat", "Mostrar / ocultar Dharma", "Modo dev", "Foco (25 min)", "Backup" e "Sair" (encerra o processo e remove o ícone); ocultar também fecha o chat e chama `root.withdraw()`, e o ícone permanece para trazê-la de volta.
- **Menu do assistente (clique direito):** "Abrir chat", "Modo dev", "Foco (25 min)", "Backup", "Ocultar (fica na bandeja)" e "Sair" — necessário quando o `pystray` não está instalado e atalho para as habilidades.
- **Chat:** cabeçalho arrastável com ✕, botão "voz: off/on", faixa de habilidades com dicas (ver "Habilidades no chat"), histórico em texto, linha de status (pensando/gravando/foco) e, ancorados no fundo, uma **área de texto padrão de 3 linhas** (`tk.Text`, `Enter` envia, `Shift+Enter` quebra linha), o botão **Falar** (ícone de microfone desenhado por código, `mic_icon()`) e o botão **Enviar**; `Esc` fecha. O histórico ocupa apenas o espaço que sobra — antes ele reivindicava ~430 px e o packer cortava a barra de digitação e o microfone (a área de texto ficava com 1 px e o botão fora da tela). Comandos fixos têm prioridade (`modo dev`, `foco`, `backup`, `anota:`, `ajuda`), reconhecidos só em frases de até 8 palavras e sem "?" — assim uma conversa normal ("fiz backup ontem, deu certo?") vai para a IA em vez de disparar a habilidade; qualquer outra frase vai para a IA gratuita. As respostas mostram o modelo usado e, com a voz ligada, são faladas.
- **Arquivos:** `assistant/dharma.py`, `assistant/skills.py`, `assistant/llm.py`, `assistant/voice.py`, `assistant/assets/dharma.png`, `assistant/models/` (modelo Vosk), `assistant/requirements.txt`, `assistant/requirements-voice.txt`, `assistant/Dharma.vbs`
- **Pontos de entrada:** `DharmaApp` (`start_tray()`, `_drain_actions()`, `post()`, `notify()`, `set_visible()`, `toggle_visible()`, `open_chat()`, `_build_chat_button()`, `start_dev_mode()`, `start_focus()`, `start_backup()`, `quit()`, `_on_press`/`_on_motion`/`_on_double`/`_on_release`), `ChatButton` (`place()`, `set_visible()`, `_image()`), `ChatWindow` (`_send()`, `ask_llm()`, `_answer()`, `listen_once()`, `toggle_voice()`, `_build_skills()`, `_skill_click()`, `run_dev_mode()`, `run_backup()`, `run_card()`, `_reporter()`, `_add_note()`), `icon_image()`, `build_orb_frames()`, `build_tray_image()`, `_assistant_base()`, `main()`
- **Execução:** `pip install -r assistant/requirements.txt` (e `requirements-voice.txt` para o microfone) e depois `python assistant/dharma.py`; `python assistant/dharma.py --check` abre o chat, oculta, reexibe e encerra sozinho em 1,6 s (validação sem interação); `--dev-check` lista o modo dev, a voz e a chave; `--ask "pergunta"` responde no terminal.
- **Imagem do assistente:** `assistant/assets/dharma.png` (420×420, fundo transparente) é recortada pelo `getbbox()`, reduzida para caber em `ORB_SIZE` (152 px — 20% menor que os 190 px iniciais) e recebe uma sombra suave desenhada em `_assistant_base()` — a sombra dá o efeito de flutuação e disfarça a borda de 1 px do recorte por cor-chave. A mesma função gera o ícone de 64 px da bandeja. Sem a imagem, cai para o orb desenhado por código (com halo pulsante).
- **Iniciar:** duplo clique em `assistant/Dharma.vbs` (usa `pythonw.exe`, sem console) ou `python assistant/dharma.py` no terminal (mostra erros). Não há instalação nem serviço: o assistente só aparece depois de iniciado. Já está configurado para abrir junto com o Windows por um atalho na pasta `shell:startup` (ver "Inicialização automática (Windows)"), e uma segunda execução com outra aberta sai sozinha pelo mutex.
- **Observação:** a janela não aparece na barra de tarefas (sem moldura), por isso o controle é a bandeja. O Windows não suporta transparência por pixel no Tk: a janela usa `-transparentcolor` `#010203` e o contorno anti-aliasado da imagem fica com um halo escuro de ~1 px (a sombra ameniza). Sem `pystray`, o programa abre normalmente e o menu de contexto do assistente assume o controle.

### Habilidades no chat (ícones + dicas)
- **O que faz:** faixa "HABILIDADES" logo abaixo do cabeçalho do chat, com quatro ícones: **Foco (25 min)**, **Backup do banco**, **Criar card** e **Modo dev**. Cada ícone é uma placa escura com glifo desenhado por código (`icon_image()`, sem arquivos externos) e o hover troca a cor da borda/glifo. Passar o mouse e parar por ~0,38 s abre uma **dica** (tooltip) com o nome da habilidade, o que ela faz e o comando equivalente no chat; clicar dispara a habilidade ali mesmo no chat. Não existe mais a coluna flutuante ao lado do assistente — as habilidades só aparecem dentro do modal do chat.
- **Arquivos:** `assistant/dharma.py`
- **Pontos de entrada:** `SKILLS` (chave, título e dica), `Tooltip` (`schedule()`, `cancel()`, `show()`), `ChatWindow._build_skills()`/`_icon()`/`_skill_press()`/`_skill_hover()`/`_skill_click()`, `icon_image()`, `SKILL_ICON`, `TOOLTIP_DELAY_MS`
- **Dicas (texto exato):** *Foco (25 min)* — timer com mini timer acima da Dharma, pausar/continuar/resetar/descanso e comandos `foco 25`/`foco pausar`/`foco continuar`/`foco resetar`/`foco parar`/`descanso 5`; *Backup do banco* — dump pela API local e o nome do arquivo criado (`backup`); *Criar card* — card no Kanban com a descrição inteira e título de IA (`anota: <texto>`); *Modo dev* — abre Freebuff, Mem Reduct, WhatsApp Web, Kanban e Agenda sem repetir programa já aberto (`modo dev`).
- **Detalhes:** a dica é um `Toplevel` sem moldura, sempre no topo, com a mesma paleta escura do chat (borda `BORDER`, fundo `SURFACE`, texto `TEXT_DIM`, largura de 250 px); ela aparece centralizada acima do ícone e, se não houver espaço na tela, abaixo dele, sempre dentro das margens do monitor. Sai do ar ao tirar o mouse, ao clicar ou quando o chat fecha (`ChatWindow.close()` chama `cancel()` em cada dica).
- **Observação:** o ícone "Conversar" saiu junto com a sidebar — o chat já está aberto quando os ícones aparecem.

### Chat com IA (OpenRouter, gratuito; sem treino por padrão)
- **O que faz:** qualquer mensagem que não seja comando vai para um modelo gratuito da OpenRouter, com histórico das últimas 12 mensagens, e volta como resposta no chat (com o nome do modelo usado). É a única parte que sai da máquina — só o texto digitado, nunca arquivos.
- **Arquivos:** `assistant/llm.py`, `assistant/dharma.py`
- **Pontos de entrada:** `llm.chat()`, `llm.title_for()`, `llm.free_models()`, `llm.api_key()`, `llm.SYSTEM_PROMPT`, `ChatWindow.ask_llm()`/`_answer()`
- **Modelos gratuitos:** `free_models()` baixa o catálogo ao vivo (`GET /models`), mantém só ids `:free` e guarda em cache de 6 h em `assistant/.cache/free_models.json`; a ordem começa por `PREFERRED` (gemma-4-31b, gemma-4-26b, nemotron-3.5-lightning, particle-1, ernie-5.5-flash) e segue com o restante do catálogo. O catálogo muda sem aviso, por isso nada é fixo além da preferência.
- **Sem treino (primeira tentativa):** toda requisição começa com `provider: {data_collection: "deny", allow_fallbacks: true}`, que (segundo a documentação de roteamento da OpenRouter) restringe o roteamento a provedores que não armazenam/treinam com o prompt. Não há garantia de retenção zero (`zdr`) — só de não-treinamento.
- **Fallback:** `chat()` tenta o modelo pedido e mais até 4 gratuitos, trocando em 429, 5xx, saída vazia ou provedor recusando a política. Se a rodada inteira `deny` falhar (é o caso dos 404 "no endpoints matching your data policy" e dos 429 dos gratuitos), ele refaz a mesma lista com `data_collection: "allow"`, aceitando provedores que treinam com o prompt — assim o chat responde em vez de só mostrar o erro. Erro 401/402/403 (chave/créditos) interrompe na hora. A mensagem final lista, uma vez por modelo, o que cada um devolveu.
- **Credencial:** `OPENROUTER_API_KEY` do ambiente ou de `backend/.env` (lida em tempo de execução, nunca impressa nem devolvida à interface).
- **Personalidade:** o `SYSTEM_PROMPT` define uma Dharma bem-humorada, esperta e leve (2–4 frases, uma tirada quando couber, sem exagero nem emoji em série), que **conversa normalmente** sobre qualquer assunto e só responde com o comando exato quando o pedido corresponde a uma habilidade. Continua proibida de inventar execução: se a habilidade não existe, ela diz isso com bom humor e oferece o que dá para fazer.
- **Observação:** o chat não inventa execução — o `SYSTEM_PROMPT` manda responder só o comando exato quando o pedido corresponde a uma habilidade e avisar quando não existe.

### Voz (falar e ouvir)
- **O que faz:** a voz já vem **ligada** na primeira execução (dá para desligar): o botão "voz: on/off" no cabeçalho liga e desliga a fala das respostas (e confirma com "Voz ativada."); o botão **Falar** (microfone, abaixo da área de texto) grava até 0,9 s de silêncio depois da fala (máx. 10 s), transcreve e envia a mensagem automaticamente. Na primeira vez, o modelo do Whisper (~460 MB) é baixado em segundo plano assim que o assistente abre (`voice.warm_up()` na thread de trabalho); enquanto grava, o botão vira **Parar** em vermelho (clicar nele cancela a gravação, que também para se você fechar o chat ou enviar a mensagem) e o status mostra "gravando... fale agora". O botão volta para "Falar" ao fim, com erro, sem fala ou cancelado (`_listening` + `_voice_cancel`).
- **Arquivos:** `assistant/voice.py`, `assistant/dharma.py`, `assistant/requirements-voice.txt`
- **Pontos de entrada:** `voice.speak()`, `voice.stop_speaking()`, `voice.listen()`, `voice.ensure_model()`, `voice.available()`, `ChatWindow.toggle_voice()`/`listen_once()`/`_voice_done()`
- **Falar (voz neural do Edge por padrão):** as respostas usam as vozes neurais do "Ler em voz alta" do Edge pela biblioteca `edge-tts` — grátis, **sem chave e sem conta**, bem mais naturais que o SAPI. O MP3 é sintetizado (1–3 s), decodificado na memória pelo `miniaudio` e tocado em blocos de 100 ms pelo `sounddevice`, então `stop_speaking()` corta em menos de 0,1 s (evento `_cancel`, não mata processo). Vozes disponíveis: `pt-BR-FranciscaNeural`, `pt-BR-AntonioNeural` e `pt-BR-ThalitaMultilingualNeural` — `EDGE_VOICES` guarda a velocidade de cada uma (`rate`), com a Thalita em **+20%** porque fala devagar na velocidade normal (mesma frase: 6,6 s → 5,5 s); `_edge_rate()` resolve a velocidade pela voz. **Precisa de internet e o texto falado vai para a Microsoft**. Com uma voz do Edge escolhida, a voz é **fixa**: `_render_speech()` tenta 3 vezes (0,5 s entre elas) e, se o serviço falhar, fica calada em vez de trocar de voz; só cai nas vozes do Windows quando os pacotes (`edge-tts`/`miniaudio`/`sounddevice`) não estão instalados. Cada fala também chama `stop_speaking()` antes de começar, para nunca tocar duas vozes ao mesmo tempo.
- **Reserva (SAPI):** `System.Speech` do Windows via PowerShell, com o texto passado por variável de ambiente (evita problema de aspas), sem instalar nada e sem rede.
- **Escolher a voz:** ao lado do "voz: on/off" há um **▾** com `voice.voice_choices()`: as três vozes do Edge, as vozes do Windows (`_sapi_voices()`, ex.: Microsoft Maria/Zira/David) e "Windows · voz padrão". Cada item vale `edge:<voz>` ou `sapi:<nome>`; ao escolher, a Dharma fala uma amostra ("Oi, eu sou a Dharma."). `voice.set_voice()` guarda a escolha (nomes antigos sem prefixo são lidos como `sapi:`). Voz e estado ligado/desligado ficam em `assistant/settings.json` (`load_settings()`/`save_settings()`, ignorado pelo git) — o padrão é `voice_on: true` com `edge:pt-BR-FranciscaNeural`.
- **Transcrição (Whisper):** o motor principal é o Whisper via `faster-whisper` (`_whisper_text()`), na CPU em int8, com `language="pt"`, `beam_size=5` e `initial_prompt` com os termos do dia a dia (Dharma, Kanban, deploy, Freebuff, backup, pomodoro, card, API…). O modelo padrão é o `small` (~460 MB, baixado uma vez pelo `huggingface-hub` para `assistant/models/whisper/`); para trocar, use a variável `DHARMA_WHISPER_MODEL` (`base` mais rápido, `medium`/`large-v3-turbo` mais precisos, em troca de RAM e tempo). É ele que acerta o pt-BR de verdade: no mesmo áudio de teste (SAPI, 5,7 s com jargão), o Whisper devolveu "Preciso criar um card no Kanban sobre o deploy do backend amanhã de manhã." e o Vosk pequeno devolveu "preciso criar um carro de no campo sobre o de diploma do de amanhã de manhã"; transcrição de 6 s levou 2,5 s na CPU e continuou correta com o áudio em 8% do volume.
- **Reserva (Vosk):** se o `faster-whisper` não estiver instalado, `listen()` cai no Vosk pequeno (`vosk-model-small-pt-0.3`, ~31 MB, `ensure_model()` → `assistant/models/`), onde o áudio é amplificado até ×12 abaixo de 6000 de pico (`_amplify()`) antes de reconhecer.
- **Captação:** `sounddevice`, 16 kHz mono, corte por silêncio e energia — limite `max(900, ruído do primeiro 0,5 s × 2,5)`, e a gravação só para depois de ouvir fala (`heard_voice`); sem fala nenhuma encerra no limite de 10 s e avisa "não ouvi nenhuma fala" em vez de ficar presa no status. `listen(cancel=...)` checa o `threading.Event` a cada bloco de 0,25 s, então o cancelamento acontece em menos de 0,3 s. Se o pico ficar abaixo de 150, `listen()` levanta `VoiceError` avisando que o microfone não captou som. O áudio não sai da máquina.
- **Testes de 2026-11-28 (verificados):** o SAPI sintetizou "teste de voz do dharma funcionando" em WAV 16 kHz mono e o Vosk devolveu exatamente a mesma frase; `voice.listen()` — com o fluxo do microfone alimentado por esse WAV e depois por silêncio — devolveu a frase inteira, exercitando `RawInputStream`, corte por silêncio e `FinalResult()`; `voice.speak(blocking=True)` levou 3,3 s para falar a frase; `stop_speaking()` respondeu em 0,005 s durante a fala. O microfone físico padrão ("Grupo de microfones", 4 canais) só captou ruído (~0,6% da escala) mesmo com a frase em volume cheio — a entrada do Windows está liberada (`NonPackaged=Allow`), então falta ganho/dispositivo correto; a captura acústica real ainda depende do usuário falar.
- **Correção:** `stop_speaking()` travava até o fim da fala porque `_speak_lock` ficava preso durante o `Popen.wait()`; agora o lock só protege a troca de referência e o `terminate()` acontece fora dele.
- **Observação:** `voice.available()` avisa quando faltam os pacotes; sem eles o resto do assistente continua funcionando. O modelo é carregado uma vez e fica em cache no módulo.
- **À prova de falha (2026-11-28):** uma falha ao gravar derrubava o app porque o callback de erro usava `lambda: self._voice_failed(str(exc))` — o `exc` do `except` já tinha sido apagado quando o lambda rodava na thread do Tk (`NameError: cannot access free variable 'exc'`), e sem console (`pythonw`) o traceback do Tkinter encerrava o processo. Agora a mensagem é convertida em `str` dentro do `except`, `DharmaApp._drain_actions()` trata erro de qualquer ação (mostra `erro interno: …` no chat e segue a fila) e `DharmaApp._report_callback_exception()` captura erro de callback (mesma mensagem no chat, `traceback` só quando há `stderr`). `_voice_failed()`/`_voice_done()` ignoram resultado que chega depois de o chat fechar, e `_voice_stopped()` tolera widgets destruídos.

### Foco (timer / pomodoro)
- **Ciclo automático:** quando o foco termina, a Dharma avisa no chat/bandeja (e fala, se a voz estiver ligada) e **começa sozinha** o descanso de 5 min; quando o descanso termina, ela avisa e sugere o próximo ciclo (`foco 25`), sem reiniciar nada sozinha. `DharmaApp._timer_finish()` chama `focus_start(BREAK_MINUTES, mode="descanso")` no fim de um foco.
- **O que faz:** `foco 25`, `foco 50`, `foco` (25 por padrão) iniciam um timer; o tempo restante aparece na linha de status do chat (`foco · 24:59`), e ao terminar a Dharma escreve no chat, manda notificação da bandeja e, se a voz estiver ligada, avisa falando. O timer é um pomodoro completo: **pausar/continuar** (`foco pausar`, `foco continuar`), **resetar** o contador (`foco resetar`, volta ao tempo original), **descanso** (`descanso`, `descanso 10` — padrão de 5 min, contado em verde) e `foco parar` para cancelar (`pode fechar o pomodoro`, `encerrar`, `desligar` e `tirar` também encerram). Enquanto o timer está ativo, um **mini timer** flutua acima do topo da imagem da Dharma (`FocusBadge`): placa escura com "FOCO · 25 MIN" (ou "DESCANSO · 5 MIN" em verde), o tempo regressivo em destaque, três botões — **pausar/continuar**, **resetar** e **descanso** — e um **✕ no canto superior direito** que encerra o timer e some com a placa (antes só era possível fechar pelo chat ou deixando o tempo acabar).
- **Arquivos:** `assistant/skills.py`, `assistant/dharma.py`
- **Pontos de entrada:** `skills.parse_focus()` (minutos, `stop`, `pause`, `resume`, `reset`, `break`), `skills.parse_break_minutes()`, `DharmaApp.focus_command()`, `start_focus()`, `focus_start()`, `focus_pause()`, `focus_resume()`, `toggle_pause()`, `focus_reset()`, `focus_stop()`, `start_break()`, `_timer_tick()`, `_timer_finish()`, `FocusBadge` (`start()`, `update()`, `set_paused()`, `place()`, `set_visible()`), `DharmaApp._build_badge()`
- **Estado do timer:** `_timer_mode` ("foco"/"descanso"), `_timer_minutes`, `_timer_total`, `_timer_left`, `_timer_paused`, `_timer_deadline`, `_timer_job`. Pausar guarda o restante em `_timer_left` e zera o deadline (o `after` é cancelado com `after_cancel`); continuar recria o deadline a partir de `_timer_left`; resetar chama `focus_start()` com os mesmos minutos e modo.
- **Detalhes do mini timer:** aparece em `focus_start()`, é atualizado a cada segundo por `_timer_tick()` (arredondando para cima, para 25 min nunca abrir em 24:59) e some em `focus_stop()`, no fim do tempo e sempre que o assistente é ocultado — ao reexibir, volta se o timer ainda estiver rodando (`set_visible(visible and _timer_active())`). Pausado, o relógio fica em cinza e o botão vira "continuar". Fica centralizado sobre a imagem e acompanha o arrasto (`_on_motion()` chama `badge.place()`), com `y` limitado à tela para não sair pelo topo.
- **Observação:** o timer usa `after(1000)` na thread do Tk (nada de thread dormindo), aceita de 1 a 180 minutos de foco e até 60 de descanso. Os botões do badge falam direto com o app — fechar o chat não interrompe nem pausa o timer.

### Log de erros do assistente
- **O que faz:** tudo que falha no assistente é anexado, com traceback completo e data/hora, em `assistant/dharma_error.log`. É o único rastro quando ele roda pelo `Dharma.vbs` (`pythonw`, sem console). O arquivo é ignorado pelo git e reiniciado sozinho quando passa de 1 MB.
- **Arquivos:** `assistant/dharma.py`
- **Pontos de entrada:** `report_error(context, exc_info=None)` — função única: usa `sys.exc_info()` quando chamada dentro de um `except`, grava `[data/hora] contexto: Tipo: mensagem` + traceback completo, imprime no console quando existe (`python assistant/dharma.py`) e devolve o resumo usado no aviso do chat. `install_error_logging()` (chamado em `main()`) só aponta `sys.excepthook` e `threading.excepthook` para ela.
- **O que é registrado:** erro não tratado na thread principal; erro em qualquer thread (`erro na thread <nome>`); callback do Tk (`DharmaApp._report_callback_exception` → `_error_note()`, que mostra `erro interno: …` no chat); ação da fila da bandeja/atalho (`_drain_actions`); falha ao conversar com a IA (inclui o HTTP 429/404 dos modelos gratuitos); falha inesperada na captação de voz. `VoiceError` esperada (microfone baixo, cancelamento, modelo ausente) **não** vai para o arquivo — ela já aparece como aviso no chat.
- **Observação:** o log nunca pode derrubar o assistente: a escrita fica dentro de `try/except OSError`. Para conferir: `type assistant\dharma_error.log` (ou abrir no editor).

### Backup pelo assistente
- **O que faz:** `backup` chama `POST /backup/` da API local (o mesmo botão da sidebar do site), mostra o nome do dump gerado e quantos backups estão guardados.
- **Arquivos:** `assistant/skills.py`, `assistant/dharma.py`, `backend/routers/backup.py`
- **Pontos de entrada:** `skills.create_backup()`, `skills._http()`, `ChatWindow.run_backup()`, `DharmaApp.start_backup()`
- **Observação:** a API precisa estar no ar (`API_BASE`, padrão `http://localhost:8008`); fora do ar, o chat mostra o erro de conexão sugerindo o `docker compose`.

### Análise de pedido (risco)
- **O que faz:** `risco: <texto>` (ou `risco - <texto>`, `analisa esse pedido: <texto>`) manda o pedido do sócio/lead para a IA com um prompt próprio e devolve um parecer em tópicos: **Entendi**, **Ambiguidades** (até 3), **Perguntar antes** (até 3 perguntas prontas), **Esforço** (faixa em dias para 1 dev) e **Risco principal** com mitigação. Serve para se proteger de prazo apertado antes de dizer "sim", e não gasta backend: é só a IA gratuita com outro prompt.
- **Arquivos:** `assistant/skills.py`, `assistant/llm.py`, `assistant/dharma.py`
- **Pontos de entrada:** `skills.RISK_PREFIX`, `skills.risk_text()`, `skills.match_command()` (`"risk"`), `llm.RISK_PROMPT`, `llm.analyze_risk()`, `ChatWindow.run_risk()`
- **Detalhes:** o comando só dispara com o prefixo (dois-pontos/traço) ou com "analisa esse pedido/briefing/escopo" — perguntas casuais tipo "qual o risco disso?" continuam indo para a conversa normal. Sem texto depois do comando, a Dharma pede o pedido em vez de chamar a IA. Resposta aparece no chat (com o modelo usado) e é falada quando a voz está ligada.

### Card com título gerado por IA
- **O que faz:** `anota: <texto>` (ou `criar card ...`) cria um card no Kanban com o texto na **descrição** e o **título** gerado por um modelo gratuito, na coluna "A Fazer" (cai na primeira coluna se ela não existir).
- **Arquivos:** `assistant/skills.py`, `assistant/llm.py`, `assistant/dharma.py`
- **Pontos de entrada:** `skills.card_description()`, `skills.create_card()`, `skills._fallback_title()`, `llm.title_for()`, `ChatWindow.run_card()`/`prompt_card()`
- **Fluxo pela barra de habilidades:** clicar no ícone "Criar card" abre e traz o chat para frente (`deiconify`/`lift`/`focus_force`), deixa o campo focado com o comando já escrito (`anota: `), e ditar pelo 🎤 prefixa o texto falado com `anota: ` (`_card_pending`), de modo que a fala vire o card em vez de uma conversa. O comando digitado manualmente continua funcionando igual.
- **Detalhes verificados:** o comando é removido do texto por `CARD_PREFIX` ("anota: cliente pediu X" → "cliente pediu X"); `title_for()` pede no máximo 6 palavras e corta em 70 caracteres; se a IA falhar, o título cai para as 6 primeiras palavras do texto e o chat avisa. A criação usa `POST /cards/` com `column_id`, `title` e `description`.

### Modo dev (habilidade fixa do assistente)
- **O que faz:** abre o ambiente de trabalho de uma vez — Freebuff, OpenCode, Mem Reduct (programas) e WhatsApp Web, Kanban (`https://ssi.mentto.com.br/#/kanban`) e Agenda (`https://calendar.google.com/calendar/u/5/r`) no navegador padrão. Programas já em execução são pulados, para não abrir duas instâncias. O Docker Desktop não faz parte da lista: ele já está aberto quando o Dharma roda, porque o site sobe pelo `docker compose`.
- **Arquivos:** `assistant/skills.py`, `assistant/dharma.py`
- **Pontos de entrada:** `run_dev_mode(report, dry_run)`, `open_program(key, report, dry_run)`, `find_program()`, `running_processes()`, `match_command()`, `PROGRAMS`, `LINKS`, `PAUSA`, `HELP_TEXT`; no app, `ChatWindow.run_dev_mode()` e `DharmaApp.start_dev_mode()`
- **Abrir um programa só:** `abre opencode`, `abrir freebuff`, `liga o mem reduct` (verbo `abre/abrir/inicia/liga/roda` + chave ou rótulo de `PROGRAMS`) caem em `skills.parse_open()` → comando `open` → `ChatWindow.run_open()` → `skills.open_program()` em thread. Abre só aquele programa, pula se já estiver rodando e responde no chat (link/aba não é programa: `abre o kanban` vai para a IA). O OpenCode é `%LOCALAPPDATA%\Programs\ai.opencode.desktop\OpenCode.exe` (processo `opencode.exe`).
- **Como disparar:** digitar `modo dev` (ou "iniciar modo dev", "modo desenvolvimento", "dev") no chat, ou usar "Modo dev" no menu do ícone da bandeja / clique direito no assistente.
- **Detalhes verificados:** os caminhos ficam em `PROGRAMS`, com `%VAR%` e curinga (o Freebuff está em `%LOCALAPPDATA%\Programs\@codebufffreebuff-desktop\Freebuff.exe`); `find_program()` devolve o primeiro candidato existente e a falha vira uma linha de erro no chat (com o nome do programa), sem abortar os demais. A duplicidade é detectada por uma única chamada a `tasklist /FO CSV /NH` por execução, comparando o nome da imagem (`docker desktop.exe`, `freebuff.exe`, `memreduct.exe`). Há `PAUSA` de 0,6 s entre aberturas. A execução roda em `threading.Thread` e cada linha de andamento volta para a interface pela fila drenada pelo Tk (`DharmaApp.post()` + `_add_note()`), então a janela não congela; no fim o chat mostra o resumo (abertos / já abertos / falhas).
- **Teste sem abrir nada:** `python assistant/dharma.py --dev-check` imprime `abriria <caminho>` para cada item.
- **Segurança:** não há shell livre — só `os.startfile()` em caminhos fixos e `webbrowser.open()` em URLs fixas. Nada recebido do chat vira comando.
- **Observação:** abas do navegador não têm detecção de duplicidade (abrir de novo cria outra aba); apenas os programas são checados.

### Navegação e layout
- **O que faz:** sidebar fixa com links Kanban, Lute, Metas, Músicas, Relatório GT, Pipeline Leads, Financeiro, Scripts, Limpar texto, os botões Configurações e Backup no rodapé e recolhimento ao clicar no logo; todas as páginas herdam o layout.
- **Personalizar a sidebar:** o botão "Configurações" (ícone de controles, sempre visível) abre um modal com um checkbox por item do menu e duas setas por linha (subir/descer). Desmarcar esconde o link sem apagar a página, que continua acessível pela URL. A ordem vale para a barra na hora. "Mostrar tudo" devolve todos os itens e "Concluir"/`Esc` fecham o modal (o clique no fundo não fecha).
- **Telas pequenas:** abaixo de 900 px a barra vira menu fora da tela, aberto pelo botão de menu no canto superior esquerdo (`sidebar-mobile-toggle`); um fundo escuro (`sidebar-scrim`) cobre o conteúdo e fecha o menu ao clique. O conteúdo perde a margem esquerda e ganha um respiro no topo.
- **Barra recolhida:** cada link leva `title` com o nome, então o ícone sozinho mostra o rótulo ao passar o mouse.
- **Arquivos:** `frontend/src/app/layout.tsx`, `frontend/src/app/components/Sidebar.tsx`, `frontend/src/app/components/LockControls.tsx`, `frontend/src/app/globals.css`
- **Pontos de entrada:** `RootLayout`, componente `Sidebar`, constantes `NAV_ITEMS`, `HIDDEN_KEY` (`sidebar-hidden-items`), `ORDER_KEY` (`sidebar-order-items`), `HIDDEN_STORAGE`/`ORDER_STORAGE` no navegador; funções `parseHidden()`, `parseOrder()`, `saveHidden()`, `saveOrder()`, `moveItem()`, `toggleItem()`; classes `.app-layout`, `.app-main`, `.sidebar`, `.sidebar-settings-*`, `.sidebar-mobile-toggle`, `.sidebar-scrim`
- **Observação:** as preferências são listas JSON. O navegador (`localStorage`) é lido primeiro e a tabela `settings` confirma em seguida. Os links usam `next/link` (navegação no cliente), então a sidebar não é remontada ao trocar de página; na primeira carga, a lista só é desenhada depois de ler o `localStorage` (estado `ready`, ligado no mesmo `useEffect`), o que evita mostrar os itens ocultos por um instante antes de escondê-los. Sem API a escolha fica só no navegador e aparece um aviso. A ordem é completada com os itens novos que ainda não estão na lista salva.

### PIN de acesso
- **O que faz:** um PIN de 4 a 8 números, definido no bloco "PIN de acesso" do modal de configurações da sidebar, cobre o site com a tela de bloqueio ao abrir. "Bloquear agora" tranca na hora; "Remover PIN" volta ao acesso direto.
- **Arquivos:** `frontend/src/app/components/LockScreen.tsx`, `frontend/src/app/components/LockControls.tsx`, `frontend/src/app/layout.tsx`
- **Pontos de entrada:** componentes `LockScreen` (envolve o layout) e `LockControls`; constantes `PIN_KEY` (`app-pin` em `settings`) e `UNLOCKED_KEY` (`dharma-unlocked` na sessão do navegador; o evento `dharma-lock` pede o bloqueio imediato)
- **Limite conhecido:** é uma trava de acesso casual, não autenticação. A API continua aberta, e o PIN fica legível na tabela `settings` para quem tiver acesso ao banco. Proteção real exige token na API.

### Busca global (Ctrl+K)
- **O que faz:** `Ctrl+K` (ou `Cmd+K`) abre uma paleta que procura cards, candidaturas, músicas, scripts e metas. As setas navegam, `Enter` abre e `Esc`/✕ fecham. Um card abre no modal do Kanban (`?card=<id>`), uma candidatura abre no Lute (`?card=<id>`) e um script abre já expandido (`?script=<id>`); os demais levam à tela correspondente.
- **Arquivos:** `frontend/src/app/components/GlobalSearch.tsx`, `frontend/src/app/layout.tsx`, `backend/routers/search.py`, `frontend/src/lib/api.ts`
- **Pontos de entrada:** componente `GlobalSearch`, `cardsApi.search()`, rota `GET /search/?q=`, `global_search()`
- **Observação:** a busca espera 220 ms após a digitação e usa `ILIKE` em cada tabela, no máximo 5 resultados por tipo. Cards arquivados ficam fora do resultado.

### Filtros, prazos e arquivo no Kanban
- **Filtros salvos:** o botão de funil no cabeçalho abre uma barra com busca por título/descrição, seleção de etiqueta e a opção "Só prazos até amanhã", além do contador `visíveis de total`. Cada mudança fica em `localStorage` e na chave `kanban-filters` de `settings`, então o filtro volta ao recarregar.
- **Aviso de prazo:** cards com prazo até o dia seguinte (ou atrasados) ganham borda esquerda vermelha (`.card.due-soon`), e uma faixa no topo lista os primeiros seis com o nome do card; clicar abre o card. Atrasados aparecem em vermelho.
- **Arrastar com filtro ativo:** o índice do arrasto é da lista visível, não da lista completa. `planCardDrop()` acha o card no índice de destino, insere na lista real da coluna e renumera as colunas de origem e destino, então cards escondidos pelo filtro não recebem posições erradas.
- **Cards arquivados:** o menu "Mais opções" e o menu de contexto do card ("Arquivar") tiram o card do quadro sem apagar. Em "Cards arquivados" dá para restaurar ou excluir de vez. `GET /cards/?archived=true` devolve só os arquivados; o padrão segue `false`.
- **Arquivos:** `frontend/src/app/components/KanbanBoard.tsx`, `frontend/src/app/components/Card.tsx`, `frontend/src/app/components/ContextMenu.tsx`, `frontend/src/lib/kanbanOrder.ts`, `backend/routers/cards.py`
- **Pontos de entrada:** `updateFilters()`, `handleCardArchive()`, `openArchived()`, `restoreArchived()`, `deleteArchived()`, `isDueSoon()`, `isOverdue()`, `planCardDrop()`; `PATCH /cards/{id}` com `archived`; constantes `FILTERS_KEY`/`FILTERS_STORAGE`

### Desfazer exclusão
- **O que faz:** ao confirmar a exclusão de um card, música ou candidatura, o item sai da tela na hora e a API só é chamada 6 segundos depois. Nesse intervalo o toast mostra "Desfazer", que cancela o prazo e recarrega a lista. Se o prazo terminar, a exclusão acontece e o toast some.
- **Arquivos:** `frontend/src/app/components/Toast.tsx`, `frontend/src/app/components/KanbanBoard.tsx`, `frontend/src/app/songs/page.tsx`, `frontend/src/app/lute/page.tsx`
- **Pontos de entrada:** props `actionLabel`/`onAction`/`duration` do `Toast`; `handleConfirmDeleteCard()`/`handleUndoDelete()` (`UNDO_MS = 6000`), `handleDelete()`/`handleUndoSong()`, `handleDelete()`/`handleUndoDelete()` do Lute
- **Observação:** sair da tela antes dos 6 s (link, aba fechada ou recarregada) conclui a exclusão na hora. O componente guarda o id pendente e envia o `DELETE` com `keepalive` no `pagehide` e ao desmontar, então a chamada não se perde na navegação. O `ConfirmModal` continua sendo a confirmação.

### `Esc` em todos os modais
- **O que faz:** `Esc` fecha o modal aberto, como já acontecia no Lute e nas configurações. No modal de card, `Esc` fecha primeiro o popup aberto (prazo, etiquetas ou confirmação) e só depois o modal, salvando edições pendentes.
- **Arquivos:** `frontend/src/lib/useEscape.ts`, `frontend/src/app/components/ConfirmModal.tsx`, `frontend/src/app/components/CardModal.tsx`, páginas de músicas, metas e limpar texto
- **Pontos de entrada:** hook `useEscape(onClose, enabled)` (registra o `keydown` em `window` e só age quando habilitado)
- **Regra:** nenhum modal fecha com clique no fundo (overlay). Todos fecham só pelos próprios botões (✕, Cancelar, Concluir, Salvar) ou por `Esc`. Isso vale para `ConfirmModal`, modal de card, popups de prazo e etiquetas, card do Lute, formulários de músicas e metas, palavras salvas, configurações da sidebar, paleta de busca e cards arquivados.

### Estados de carregamento e erro da API
- **O que faz:** mostra um esqueleto com o formato da tela enquanto os dados chegam e uma tela de erro com "Tentar novamente" se a primeira carga falhar (pensado para o cold start do Render); erros após a primeira carga bem-sucedida não trocam a tela.
- **Arquivos:** `frontend/src/app/components/AppStatus.tsx`, `frontend/src/app/components/KanbanBoard.tsx`, `frontend/src/app/goals/page.tsx`, `frontend/src/app/songs/page.tsx`, `frontend/src/app/scripts/page.tsx`, `frontend/src/app/lute/page.tsx`
- **Pontos de entrada:** `AppLoader`, `AppLoadError`, `ListSkeleton`, `BoardSkeleton`, `hasLoadedRef`, `handleRetry()`
- **Observação:** Kanban e Lute mostram `BoardSkeleton`/`ListSkeleton`; músicas e scripts usam `ListSkeleton`. As classes são `.skeleton*`, com animação de brilho.

### Feedback ao usuário (Toasts e confirmações)
- **O que faz:** substitui `alert`/`confirm` do navegador por Toast com barra de progresso (3 s) e modal de confirmação para ações destrutivas. O Toast aceita uma ação ("Desfazer") e uma duração própria.
- **Arquivos:** `frontend/src/app/components/Toast.tsx`, `frontend/src/app/components/ConfirmModal.tsx`, `skills/identidade-visual.md`
- **Pontos de entrada:** componentes `Toast` (`message`, `type`, `onClose`, `actionLabel`, `onAction`, `duration`), `ConfirmModal`

### Inicialização do banco (migrações leves e colunas padrão)
- **O que faz:** no start da API cria as tabelas ausentes, aplica `ALTER TABLE` idempotentes para as colunas de capa e `archived` e, se não existir nenhuma coluna, cria "Backlog", "A Fazer", "Fazendo", "Feito". Também dispara o backup de início (ver "Backup do banco e download").
- **Arquivos:** `backend/main.py`
- **Pontos de entrada:** `lifespan`, `run_migrations()`, `create_default_columns()`
- **Observação:** não há ferramenta de migração versionada (Alembic ou similar); alterações de schema em tabelas existentes precisam ser adicionadas a `run_migrations()`.

### Endpoints de saúde
- **O que faz:** `GET /` devolve `{"message": "Dharma API"}` e `GET /health` devolve `{"status": "ok"}`; `/health` é o `healthCheckPath` do Render.
- **Arquivos:** `backend/main.py`, `render.yaml`
- **Pontos de entrada:** `root()`, `health()`

### Testes de frontend
- **O que faz:** cobrem o salvamento da descrição no `CardModal` (inclusive `null` ao limpar e fechamento sem blur), o ciclo de vida do modal no `KanbanBoard` (não reabrir após salvar durante o fechamento) e a abertura do card do Lute (modal com os dados, `Esc`, salvamento por `PATCH` e exclusão pelo `ConfirmModal`).
- **Arquivos:** `frontend/src/__tests__/CardModal.test.tsx`, `frontend/src/__tests__/KanbanBoard.test.tsx`, `frontend/src/__tests__/LutePage.test.tsx`, `frontend/src/test/setup.ts`, `frontend/vitest.config.ts`
- **Pontos de entrada:** `npm run test` (Vitest, ambiente `jsdom`, alias `@` → `src`); `@hello-pangea/dnd` é mockado nos testes e `@/lib/api` é substituído por mocks no teste do Lute.

## 5. Modelo de dados

Todas as chaves primárias são `String` com UUID v4 gerado no Python (`generate_uuid`). Datas usam `DateTime` com `datetime.utcnow` (sem timezone). Não há constraints de unicidade exceto em `backup_files.filename`.

### Tabela `columns`
- **Campos principais:** `id`, `name`, `position`, `created_at`
- **Arquivos:** `backend/models.py`, `backend/routers/columns.py`
- **Relações:** 1:N com `cards` (delete-orphan)

### Tabela `cards`
- **Campos principais:** `id`, `column_id`, `title`, `cover_url`, `cover_data` (BYTEA), `cover_content_type`, `deadline`, `description`, `archived` (Boolean, padrão `false`), `position`, `created_at`, `updated_at`
- **Arquivos:** `backend/models.py`, `backend/routers/cards.py`, `backend/schemas.py`
- **Relações:** pertence a `columns` via `column_id`; 1:N com `checklists` e `labels` (ambos delete-orphan)

### Tabela `checklists`
- **Campos principais:** `id`, `card_id`, `name`, `position`, `created_at`
- **Arquivos:** `backend/models.py`, `backend/routers/checklists.py`
- **Relações:** pertence a `cards` via `card_id`; 1:N com `checklist_items` (ordenado por `position`, `created_at`)

### Tabela `checklist_items`
- **Campos principais:** `id`, `checklist_id`, `text`, `is_checked`, `position`, `created_at`
- **Arquivos:** `backend/models.py`, `backend/routers/checklists.py`
- **Relações:** pertence a `checklists` via `checklist_id`

### Tabela `labels`
- **Campos principais:** `id`, `card_id`, `name`, `color` (hex sem `#`), `created_at`
- **Arquivos:** `backend/models.py`, `backend/routers/labels.py`
- **Relações:** pertence a `cards` via `card_id`

### Tabela `goal_periods`
- **Campos principais:** `id`, `name`, `start_date` (String `YYYY-MM-DD`), `end_date` (String `YYYY-MM-DD`), `created_at`
- **Arquivos:** `backend/models.py`, `backend/routers/goals.py`
- **Relações:** 1:N com `goal_categories` (delete-orphan)

### Tabela `goal_categories`
- **Campos principais:** `id`, `period_id`, `name`, `color` (padrão `"681314"`), `position`, `created_at`
- **Arquivos:** `backend/models.py`, `backend/routers/goals.py`
- **Relações:** pertence a `goal_periods` via `period_id`; 1:N com `goals` (delete-orphan)

### Tabela `goals`
- **Campos principais:** `id`, `category_id`, `name`, `initial_value`, `target_value`, `current_value` (floats), `unit`, `position`, `created_at`
- **Arquivos:** `backend/models.py`, `backend/routers/goals.py`
- **Relações:** pertence a `goal_categories` via `category_id`

### Tabela `songs`
- **Campos principais:** `id`, `name`, `beat` (string `"3"` ou `"4"`), `youtube_url`, `created_at`
- **Arquivos:** `backend/models.py`, `backend/routers/songs.py`

### Tabela `job_applications`
- **Campos principais:** `id`, `company`, `role`, `applied_date` (String `YYYY-MM-DD`), `stage` (padrão `"aplicado"`), `notes` (Text), `created_at`, `updated_at`
- **Arquivos:** `backend/models.py`, `backend/routers/applications.py`
- **Observação:** `stage` guarda uma das chaves fixas da tela (`nao_aplicado`, `aplicado`, `processo_seletivo`, `negado`, `aprovado`). Cada mudança de etapa gera uma linha em `application_stage_changes` (ver seção 5).

### Tabela `application_stage_changes`
- **Campos principais:** `id`, `application_id` (FK para `job_applications`), `stage`, `created_at`
- **Arquivos:** `backend/models.py`, `backend/routers/applications.py`
- **Relações:** pertence a `job_applications` (delete-orphan, ordenado por `created_at`)
- **Observação:** `POST /applications/` grava a etapa inicial e `PATCH` grava uma linha nova quando `stage` muda. O `JobApplicationResponse` devolve `history`; a tela do Lute mostra "Histórico de etapas" no modal.

### Tabela `scripts`
- **Campos principais:** `id`, `name`, `created_at`, `updated_at`
- **Arquivos:** `backend/models.py`, `backend/routers/scripts.py`
- **Relações:** 1:N com `script_steps` (delete-orphan, ordenado por `position`, `created_at`)

### Tabela `script_steps`
- **Campos principais:** `id`, `script_id`, `text` (Text), `position`, `created_at`
- **Arquivos:** `backend/models.py`, `backend/routers/scripts.py`
- **Relações:** pertence a `scripts` via `script_id`

### Tabela `settings`
- **Campos principais:** `key` (PK, String), `value` (Text), `updated_at`
- **Arquivos:** `backend/models.py`, `backend/routers/settings.py`
- **Observação:** o frontend usa as chaves `kanban-wallpaper` (data URL da imagem de fundo do Kanban) e `text-tool-presets` (JSON com a lista de palavras salvas da tela de limpar texto).

### Tabela `backup_files`
- **Campos principais:** `id`, `filename` (único), `created_at`, `data` (BYTEA com o dump SQL)
- **Arquivos:** `backend/models.py`, `backend/routers/backup.py`
- **Observação:** o próprio dump exclui os dados desta tabela.

## 6. Configuração e variáveis de ambiente

### `DATABASE_URL`
- **Uso:** conexão principal do SQLAlchemy (`backend/database.py`) e também lida por `backend/routers/backup.py` para montar os parâmetros do `pg_dump`.
- **Arquivos:** `backend/database.py`, `backend/routers/backup.py`, `backend/.env.example`, `docker-compose.yml`, `render.yaml`
- **Observação:** padrão no código `postgresql://dharma:dharma@localhost:5433/dharma`; URLs iniciadas em `postgres://` são convertidas para `postgresql://`. Valores de produção (Neon) não estão no repositório.

### `ALLOWED_ORIGINS`
- **Uso:** lista de origens liberadas no CORS, separada por vírgula.
- **Arquivos:** `backend/main.py`, `backend/.env.example`, `render.yaml`
- **Observação:** padrão `http://localhost:3003`.

### `OPENROUTER_API_KEY`
- **Uso:** chave da OpenRouter para as 3 etapas da Pipeline Leads (`POST /pipeline/step`) e para a curadoria da busca de vagas (`POST /job-search/`).
- **Arquivos:** `backend/.env.example`, `backend/routers/pipeline.py`, `backend/routers/job_search.py`, `render.yaml`
- **Observação:** sem chave, `GET /pipeline/config` devolve `has_key: false` e a tela exibe aviso; a busca de vagas continua funcionando, mostrando a lista filtrada pelo GitHub sem curadoria. Fica fora do repositório (`backend/.env` é ignorado pelo Git; no Render é um segredo com `sync: false`).

### `OPENROUTER_MODEL`
- **Uso:** modelo gratuito padrão da Pipeline Leads.
- **Arquivos:** `backend/.env.example`, `backend/routers/pipeline.py`, `render.yaml`
- **Observação:** padrão `particle-ai/particle-1:free`. Precisa ter `response_format` e saída ≥ 16.000 tokens; pode ser trocado na própria tela (a lista vem de `GET /pipeline/models`). Não é um fixo: o valor é só o ponto de partida e `_disponivel()` o substitui pelo primeiro modelo do catálogo se o slug sair de circulação (foi o caso de `inclusionai/ling-3.2-flash:free`, que passou a responder 404).

### `GITHUB_TOKEN`
- **Uso:** token opcional (sem escopos) para a busca de vagas em `backend-br/vagas`; sem ele o GitHub limita 60 requisições por hora por IP.
- **Arquivos:** `backend/.env.example`, `backend/routers/job_search.py`
- **Observação:** também aceita `GITHUB_TOKEN` do ambiente; fica fora do repositório como as demais chaves.

### `NEXT_PUBLIC_API_URL`
- **Uso:** base de todas as chamadas HTTP do frontend.
- **Arquivos:** `frontend/src/lib/api.ts`, `frontend/.env.example`
- **Observação:** padrão `http://localhost:8008`.

### `PORT`
- **Uso:** porta do `uvicorn` dentro do container do backend.
- **Arquivos:** `backend/Dockerfile`
- **Observação:** padrão `8000`; o Render injeta `PORT` (comentário no Dockerfile).

### Inicialização automática (Windows)
- **Assistente:** o atalho `Dharma.lnk` fica em `%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup` (pasta `shell:startup`) e executa `wscript.exe "<repo>\assistant\Dharma.vbs"`, que sobe o `dharma.py` com `pythonw.exe` (sem console). Serve para abrir o Dharma junto com o Windows, já que o `docker compose` não consegue iniciar um app Windows. Para desfazer, apague o atalho dessa pasta.
- **Arquivos:** `assistant/Dharma.vbs`, `Dharma.lnk` (fora do repositório, na pasta de inicialização)
- **Teste:** reiniciar a sessão ou executar o atalho; com uma instância já aberta, o mutex faz a segunda sair sem duplicar o ícone da bandeja.
- **Docker Desktop:** sobe com o Windows pela chave `HKCU\Software\Microsoft\Windows\CurrentVersion\Run` (`Docker Desktop` → `Docker Desktop.exe -Autostart`). Sem ela, o `docker compose` do Dharma não teria engine ao iniciar.

### Docker de outros projetos (menttosys)
- **O que era:** o projeto `menttosys` (fora deste repositório, em `C:\Users\luis\Desktop\Mentto\menttosys`) tinha `neo4j` e `menttosys-db-1` com política `restart: always`, então o banco e o Neo4j voltavam sozinhos sempre que o Docker Desktop iniciava com o sistema.
- **Correção permanente (arquivo):** em `C:\Users\luis\Desktop\Mentto\menttosys\docker-compose.yml`, os serviços `db` (linha 28) e `neo4j` (linha 52) passaram de `restart: always` para `restart: unless-stopped`; o `restart: always` da linha 204 está dentro do bloco comentado do `pgadmin` e foi mantido. Validado com `docker compose config --quiet`.
- **Correção imediata (containers atuais):** `docker update --restart=no` em `neo4j` e `menttosys-db-1` (os outros 6 — `backend`, `celery_beat`, `celery_worker`, `nginx`, `rabbitmq`, `frontend` — já estavam em `no`). Esses containers seguem em `no` até serem recriados; a partir da recriação, valem os `unless-stopped` do compose.
- **Semântica do `unless-stopped`:** ele impede o restart apenas depois de um `docker compose stop`/`docker stop` explícito. Se a stack estiver rodando quando o Docker for encerrado, ela volta no próximo início — para garantir que nada suba no login, pare o projeto antes de desligar. A alternativa 100% garantida seria `restart: no`.
- **Observação:** não há tarefa agendada nem item de início do Windows para esse projeto (verificado em `schtasks` e na pasta de inicialização); o que o fazia subir era o Docker Desktop iniciando no login + `restart: always`.

### Portas do ambiente local
- **Uso:** frontend `3003→3000`, backend `8008→8000`, Postgres `5433→5432`.
- **Arquivos:** `docker-compose.yml`, `frontend/Dockerfile`
- **Observação:** o serviço `frontend` roda `npm run dev -- -H 0.0.0.0` com `WATCHPACK_POLLING=true` (necessário para o Next detectar mudanças em arquivos montados no Windows). O `frontend/Dockerfile` apenas instala dependências e inicia o dev server, sem `npm run build`.

### Arquivos de ambiente
- **Arquivos:** `backend/.env.example`, `frontend/.env.example`, `.gitignore`
- **Observação:** `backend/.env` existe localmente e é ignorado pelo Git.

## 7. Dependências externas e integrações

### Backend (`backend/requirements.txt`)
- `fastapi==0.110.0`, `uvicorn[standard]==0.27.1`, `sqlalchemy==2.0.27`, `psycopg2-binary==2.9.9`, `python-dotenv==1.0.1`, `python-multipart==0.0.9` (necessário para upload de capa).
- `httpx==0.28.1` (chamadas à OpenRouter na Pipeline Leads), `python-pptx==1.0.2` (montagem do `.pptx` a partir do template), `pypdf==6.16.1` e `python-docx==1.2.0` (extração de texto dos arquivos anexados na etapa 1).

### Frontend (`frontend/package.json`)
- Produção: `next@14.2.35`, `react@^18`, `react-dom@^18`, `@hello-pangea/dnd@^16.6.0` (drag & drop), `lucide-react@^0.344.0` (ícones).
- Desenvolvimento: `vitest@^3.2.7`, `@testing-library/react`, `@testing-library/jest-dom`, `@testing-library/dom`, `jsdom`, `typescript@^5`, `@types/*`. Scripts: `dev`, `build`, `start`, `test` (`vitest run`), `lint` (`next lint`).

### PostgreSQL
- **Uso:** banco único com todas as tabelas.
- **Arquivos:** `docker-compose.yml`, `render.yaml`, `backend/database.py`
- **Observação:** produção usa Neon (connection string fora do repositório, conforme comentário em `render.yaml`).

### Render (API) e Vercel (frontend)
- **Uso:** hospedagem declarada; `render.yaml` define apenas o serviço `dharma-api` (Docker, plano free, health check `/health`, `DATABASE_URL` e `ALLOWED_ORIGINS`). Frontend na Vercel e banco no Neon são criados manualmente nos painéis, segundo o comentário do arquivo.
- **Arquivos:** `render.yaml`, `backend/Dockerfile`, `frontend/Dockerfile`
- **Observação:** não há passo de deploy automatizado no repositório; não há workflows de CI (nenhum diretório `.github/` encontrado).

### `pg_dump`
- **Uso:** geração dos dumps SQL.
- **Arquivos:** `backend/routers/backup.py`, `backend/Dockerfile`
- **Observação:** instalado no container via pacote `postgresql-client`; fora do container precisa existir no PATH.

### YouTube
- **Uso:** apenas links externos abertos em nova aba; não há API, embed ou chave.
- **Arquivos:** `frontend/src/app/songs/page.tsx`

### Python do assistente flutuante (`assistant/requirements.txt`)
- `tkinter` (biblioteca padrão do Python 3) — janelas e canvas; nada a instalar.
- `Pillow` (instalado: 12.1.1) — recorte, redução e sombra da imagem do assistente, além do desenho do orb de fallback.
- `pystray` (instalado via `pip install --user`) — ícone e menu na bandeja do Windows; `run_detached()` integra o loop de mensagens nativo ao `mainloop` do Tk.
- `faster-whisper` (1.2.1, com `ctranslate2`/`av`/`huggingface-hub`), `vosk` (0.3.45) e `sounddevice` (0.5.6), declarados em `assistant/requirements-voice.txt` — entrada de voz offline: Whisper para reconhecer (motor principal), Vosk como reserva e `sounddevice` para capturar o microfone. A saída de voz usa o `System.Speech` do próprio Windows, sem pacote.
- O assistente lê a `OPENROUTER_API_KEY` de `backend/.env` em tempo de execução (chat e títulos de card), sem duplicar a chave.
- Não usa `requirements.txt` do backend nem qualquer pacote do projeto: o assistente é independente do FastAPI/Next.js. Sem `pystray`/`Pillow` a janela ainda abre (o controle passa a ser o menu de contexto do próprio assistente).

### Autenticação e usuários
- **Observação:** não há login, token, sessão nem coluna de usuário em nenhuma tabela. A API responde sem autenticação.

### GitHub — backend-br/vagas
- **Uso:** fonte das vagas da tela Lute. `POST /job-search/` lê as issues abertas pela API REST pública (`GET https://api.github.com/repos/backend-br/vagas/issues?state=open&labels=PJ,Júnior,Remoto`), sem token.
- **Arquivos:** `backend/routers/job_search.py`
- **Observação:** o parâmetro `labels` combina as etiquetas com E lógico e é case-sensitive; as etiquetas reais do repositório são `PJ`, `Júnior`, `Remoto`, `CLT`, `Estágio`, `Presencial` etc. Sem autenticação o limite é 60 requisições por hora por IP (`GITHUB_TOKEN` eleva). Entradas de `pull_request` são descartadas da listagem.

### OpenRouter (Pipeline Leads e busca de vagas)
- **Uso:** geração do conteúdo das 3 etapas da proposta comercial e a curadoria das vagas encontradas no backend-br/vagas.
- **Arquivos:** `backend/routers/pipeline.py`, `backend/pipeline_leads/prompts/*.md`, `backend/routers/job_search.py`
- **Observação:** usa `https://openrouter.ai/api/v1/chat/completions` com uma sessão por etapa e `https://openrouter.ai/api/v1/models` para listar os gratuitos. Os modelos `:free` mudam de catálogo sem aviso, têm limite de 20 req/min e 50 req/dia (1.000/dia após US$ 10 em créditos) e podem não treinar/prompts dependendo do provedor — por isso a lista é filtrada ao vivo em vez de fixada.

## 8. Protocolo de atualização

Ao criar, alterar, mover ou remover uma funcionalidade, rota, modelo de dados, variável de ambiente ou dependência, atualize na mesma tarefa as seções afetadas deste documento e o Índice de localização. Edite apenas as seções impactadas e preserve o restante. Registre uma linha no Histórico com data e resumo da mudança. Confirme cada caminho citado antes de salvar.

## 9. Histórico

| Data | Mudança |
|---|---|
| 2026-12-30 | LeetCode: campo `needed_help` ("Precisou de ajuda?") removido do modelo, dos schemas, do frontend e da tabela (`ALTER TABLE leetcode_problems DROP COLUMN IF EXISTS needed_help` em `run_migrations()`), por ser redundante com `solved_alone` ("Resolvido sozinho?"). |
| 2026-12-30 | Corrigido `POST /leetcode/problems/`: o corpo era montado passando `name` e `review_date` duas vezes para `LeetCodeProblem` (erro de argumento duplicado); agora o dicionário é montado uma vez com os valores normalizados antes de criar o modelo. |
| 2026-12-30 | Criada a tela LeetCode (`/leetcode`) para acompanhar estudos: tabelas `leetcode_problems` e `leetcode_topics`, router `/leetcode` (CRUD de problemas e domínio por assunto com os nove assuntos fixos), `leetcodeApi` e link `Code2` na sidebar; a tela traz a planilha de problemas (Problema, Estrutura/algoritmo, Dificuldade, Resolvido sozinho?, Precisou de ajuda?, Data, Revisão), a tabela de domínio por assunto com os cinco critérios e a evolução semanal derivada dos problemas. |
| 2026-12-26 | Modais: `.modal` ganhou altura máxima (`calc(100vh - 48px)`; `calc(100vh - 96px)` dentro de `.modal-overlay-scroll`) e layout em coluna flexível; `.modal-header`, `.modal-labels-bar`, `.modal-footer` e a capa de `.trello-modal` ficam fixos e `.modal-body` rola por dentro. `.confirm-modal` também tem altura máxima com rolagem interna. |
| 2026-12-26 | Financeiro: campo categoria do investimento renomeado para banco (`Investments.bank`, migração troca a coluna `category` por `bank`); adicionado filtro geral de mês e ano (ano a partir de 2027) que filtra KPIs, listas, gráfico de investimentos e gráfico de barras (6 meses até o mês filtrado). |
| 2026-12-26 | Investimentos: removido o campo nome do formulário (fica categoria, valor e data); `InvestmentCreate.name` virou opcional com padrão `""` e a lista mostra a categoria como título. |
| 2026-12-26 | Investimentos: cadastro passou a ter nome, categoria, data e valor; `Investments` ganhou `category` e `date` (coluna `institution` removida, com `ALTER TABLE` em `run_migrations`), `financeApi` e o formulário/lista da tela refletem os campos. |
| 2026-12-26 | Criada a tela Financeiro (`/financeiro`): KPIs do mês, lançamentos de receita/despesa com edição e exclusão, investimentos em vários locais com criação/edição/exclusão e gráfico de evolução do total (`InvestmentSnapshot`), gráfico de barras dos últimos 6 meses; backend `routers/finance.py`, tabelas `finance_transactions`, `investments` e `investment_snapshots`, `financeApi` e link na sidebar. |
| 2026-12-26 | Sidebar: links trocados de `<a>` para `next/link` e menu só renderiza após ler o `localStorage` (`ready`), acabando com o piscar de itens ocultos ao trocar de página/carregar. |
| 2026-12-26 | Lute: `.lute-card` ganhou `flex-shrink: 0` para os cards não serem espremidos dentro de `.lute-col-body` (agora a coluna rola e os cards mantêm o tamanho de antes). |
| 2026-12-26 | Lute: colunas com altura máxima de 500px e scroll interno (`.lute-col-body`) e barra de filtro de cards acima do kanban (`cardFilter`, `normalizeText()`, `.lute-filter`). |
| 2026-12-26 | Nome da checklist passou a ser editável inline no cabeçalho (`Checklist.tsx`: estados `name`/`editingName`/`nameDraft`, `handleRename()` via `checklistsApi.update()`; nova classe `.checklist-name-input`); `dragHandleProps` foi para o ícone de arrastar. |
| 2026-12-26 | `docker-compose.yml`: serviço `backend` passou a rodar `uvicorn main:app --reload` (o bind mount já existia), porque sem reload a rota nova `/checklists/{id}/duplicate` respondia 404 `Not Found` até reiniciar o container. |
| 2026-12-26 | Checklist do card ganhou botão de duplicar: rota `POST /checklists/{checklist_id}/duplicate` copia a checklist com todos os itens (texto, ordem e `is_checked`) e a põe no fim do card como "<nome> (cópia)"; `checklistsApi.duplicate()` e o botão `Copy` no cabeçalho de `Checklist` (o modal acrescenta a cópia à lista local). |
| 2026-12-11 | Arrastar card com filtro ativo não grava mais posições erradas: `planCardDrop()` monta a ordem a partir da lista completa e renumera origem e destino (testes em `kanbanOrder.test.ts`). Exclusão pendente passou a ser enviada ao sair da tela, via `keepalive`. |
| 2026-12-11 | Backup automático ao iniciar: `generate_backup()` foi extraído da rota e `create_startup_backup()` roda em thread no `lifespan` (`DHARMA_BACKUP_ON_START=0` desliga); cada start grava mais um `.sql` na tabela, com retenção de 10. |
| 2026-12-11 | Busca global com `Ctrl+K` (`GlobalSearch` + `GET /search/?q=`), abrindo card (`?card=`), candidatura (`?card=`) e script (`?script=`) direto no item. |
| 2026-12-11 | Kanban ganhou filtros salvos (busca, etiqueta, prazos até amanhã) na chave `kanban-filters`, faixa de prazos próximos, borda vermelha nos cards vencendo e cards arquivados (`archived` + `GET /cards/?archived=true`, "Arquivar" no menu de contexto). |
| 2026-12-11 | Exclusão de card, música e candidatura virou adiável: o item sai da tela na hora, a API é chamada 6 s depois e o toast oferece "Desfazer" (novas props `actionLabel`/`onAction`/`duration` no `Toast`). |
| 2026-12-11 | Sidebar: ordem dos itens editável com setas no modal de configurações (`sidebar-order-items`), dica de nome nos ícones quando recolhida e menu fora da tela abaixo de 900 px com botão de menu e fundo escuro. |
| 2026-12-11 | PIN de acesso opcional: `LockScreen` cobre o layout e pede o PIN de `app-pin` (4 a 8 números); `LockControls` no modal da sidebar define, troca, remove e dispara "Bloquear agora". Não substitui autenticação na API. |
| 2026-12-11 | Histórico de etapas no Lute: nova tabela `application_stage_changes`, gravada na criação e em cada troca de etapa; o modal mostra "Histórico de etapas" com data e hora. |
| 2026-12-11 | `Esc` passou a fechar todos os modais (`useEscape` em `ConfirmModal`, músicas, metas, limpar texto e sidebar) e, no modal de card, fecha primeiro o popup aberto. Esqueletos de carregamento (`ListSkeleton`, `BoardSkeleton`) substituíram o spinner em Kanban, músicas, scripts e Lute. |
| 2026-12-11 | Nenhum modal fecha mais com clique fora: removido o `onClick` de fechamento dos overlays de `ConfirmModal`, card do Lute, músicas, metas (3), palavras salvas, configurações da sidebar e popups de prazo/etiquetas do `CardModal`. Os modais fecham só pelos próprios botões ou por `Esc`. |
| 2026-12-11 | Sidebar ganhou personalização: botão "Configurações" no rodapé abre um modal com um checkbox por item do menu (`NAV_ITEMS`) para ocultar/habilitar cada link; a lista de caminhos ocultos fica na chave `sidebar-hidden-items` de `settings` (fallback em `localStorage` na chave `dharma-sidebar-hidden`), com "Mostrar tudo" para restaurar. Estilos novos `.sidebar-settings-*` e `.sidebar-bottom` virou coluna. |
| 2026-12-01 | Campo Vaga nos cards do kanban do Lute truncado em 20 caracteres (`CARD_ROLE_MAX` + `truncate()` em `frontend/src/app/lute/page.tsx`), com o texto completo no `title`; o modal e o formulário seguem mostrando a vaga inteira. |
| 2026-12-01 | Card do kanban do Lute passou a abrir em modal (`.lute-modal`): clique no card mostra empresa, vaga, data, etapa e observações, com "Salvar" (`PATCH /applications/{id}`), "Excluir" (vai para o `ConfirmModal`), `Esc`/✕/fundo para fechar e o link "Abrir link da vaga" quando a observação é uma URL; o clique após um arrasto não abre o modal (`suppressClickRef`) e o botão de excluir do card parou de bubblar para o clique do card. Estilos novos `.lute-modal*`, `.lute-field textarea` e hover na borda do card; testes em `frontend/src/__tests__/LutePage.test.tsx`. |
| 2026-11-30 | Busca do Lute ganhou seis atalhos de busca no Google (`GOOGLE_QUERIES`: Solides, Gupy, Inhire, por setor, automação/n8n e por cidade), cada um abrindo a consulta pronta em nova aba; estilos `.lute-queries-*` e `.lute-query*`. |
| 2026-11-30 | Corrigido o vazamento de texto nos cards do Lute: `.lute-card` ganhou `min-width: 0` e `overflow: hidden`, e `.lute-card-company`/`.lute-card-role` passaram a usar `overflow-wrap: anywhere` + `word-break: break-word` — um link ou URL sem espaços no campo da vaga agora quebra em várias linhas dentro do card em vez de sobrepor os vizinhos. |
| 2026-11-30 | Tela Lute ganhou a busca de vagas no `backend-br/vagas` com curadoria por IA gratuita: rota `POST /job-search/` (`backend/routers/job_search.py`) lê as issues abertas com as etiquetas PJ, Júnior e Remoto e pede a um modelo gratuito do OpenRouter (reaproveitando `_chat`/`_disponivel` da pipeline) uma seleção de até 8 vagas com resumo e motivo; sem chave ou com a IA fora, devolve a lista filtrada (`fonte: "filtro"`). Na tela, chips ligam/desligam as etiquetas e "Adicionar" cria a candidatura em Não aplicado com a URL nas observações; `GITHUB_TOKEN` opcional eleva o limite do GitHub. |
| 2026-11-30 | Criada a tela "Lute" (`/lute`) de acompanhamento de vagas: tabela `job_applications`, router `/applications`, indicadores (total, mês, em andamento, aprovadas), gráfico de barras dos últimos 12 meses em SVG, formulário de cadastro com data e kanban de cinco colunas com arrastar-e-soltar entre etapas; link "Lute" na sidebar e estilos `.lute-*`. |
| 2026-11-30 | Corrigida a geração de slides da Pipeline Leads com escopo .md próprio: `_attempt()` passa a enviar `reasoning: {enabled: false}` (modelos como `ernie-5.5` e `flint` gastavam os 16.000 tokens só pensando e devolviam vazio), modelos que falham assim ficam 15 min fora do fallback (`_ruins`), `httpx.HTTPError` não vira mais 500 e `_disponivel()` troca slug morto (o padrão `inclusionai/ling-3.2-flash:free` saiu do catálogo e respondia 404 em toda etapa) pelo primeiro modelo vivo — `OPENROUTER_MODEL` passou a `particle-ai/particle-1:free`. |
| 2026-11-28 | Nova habilidade `risco: <pedido>`: `RISK_PREFIX`/`risk_text()` no `skills.py`, `RISK_PROMPT`/`analyze_risk()` no `llm.py` e `ChatWindow.run_risk()` no app; devolve ambiguidades, perguntas, faixa de esforço e risco principal antes de aceitar prazo (só a IA gratuita, sem backend novo). |
| 2026-11-28 | Voz fixa: `_render_speech()` chama `stop_speaking()` antes de cada fala (duas respostas nunca tocam juntas) e passa a tentar o Edge 3 vezes sem trocar de voz — se o serviço falhar, fica calada em vez de cair nas vozes do Windows (era o que soava como "trocar de voz" a cada mensagem); a reserva SAPI só entra quando faltam os pacotes. |
| 2026-11-24 | Criação do documento: visão geral, arquitetura, índice de localização, funcionalidades, modelo de dados, configuração, integrações, protocolo e histórico. |
| 2026-11-24 | Adicionada a tela "Limpar texto" (`/limpar-texto`) com remoção de termos no navegador, link na sidebar e estilos `.text-tool-*`. |
| 2026-11-24 | Tela "Limpar texto" ganhou cadastro de palavras salvas com checkboxes, persistidas na chave `text-tool-presets` de `settings`. |
| 2026-11-24 | Lista de palavras salvas movida para um modal aberto pelo botão "Palavras salvas", deixando o campo de termos livre na página. |
| 2026-11-24 | Modal de palavras salvas ganhou espaçamento vertical entre os blocos (`.text-tool-presets-modal`). |
| 2026-11-24 | Container do frontend passou a rodar `next dev` sobre o bind mount (com `WATCHPACK_POLLING`), sem build de produção nem volume anônimo de `.next`, corrigindo o código desatualizado no Docker. |
| 2026-11-24 | Ícones dos botões ganharam respiro; adicionados o botão "Traços" (prefixa `-` em cada linha do resultado), o botão "Selecionar todas"/"Desmarcar todas" no modal e confirmação inline ao excluir palavra salva. |
| 2026-11-24 | Lógica de limpeza de texto extraída para `frontend/src/lib/textClean.ts` e criada a tela `/automacao`, que junta o passo de um script, as atividades limpas com as palavras salvas, os traços e a data da quinzena no prompt do Claude. |
| 2026-11-24 | A automação passou a receber o período completo da quinzena (início e fim) e a injetar `Data: DD/MM/YYYY a DD/MM/YYYY` no prompt. |
| 2026-11-24 | Tela de automação renomeada para "Relatório GT" e movida para `/relatorio-gt`, com link acima de Scripts na sidebar; o período passa a ir no começo do prompt por padrão, o fim da quinzena é calculado a partir do início (+14 dias) e o script "Relatório Quinzenal" já vem selecionado. |
| 2026-11-26 | Toggle "Traços" do Relatório GT passou a iniciar desligado por padrão. |
| 2026-11-30 | Proposta não é mais recusada quando o roadmap traz menos de 3 meses: `s13.meses` aceita de 1 a 3 itens e `fill()` completa os restantes com "A definir" (antes o erro "s13.meses precisa ter 3 itens (tem 1)" matava a geração da proposta); o prompt 03 passou a dizer isso no formato. |
| 2026-11-30 | Proposta: texto do card de investimento centralizado na caixa (`PP_ALIGN.CENTER` nos ids 215–217, a lista "Inclui" continua à esquerda); encerramento voltou a escrever a frase do modelo com o cliente ("Exclusiva para <cliente>", id 329) no lugar do nome solto; prompts 02 e 03 ganharam lista de palavras proibidas e trocas fixas — mock → "dados fictícios", sprint → "etapa", deploy → "publicação" —, com o prompt 03 dizendo que a montagem já escreve a frase de encerramento. |
| 2026-11-30 | Corrigida a medição do auto-ajuste da proposta: `_altura_bloco()` conta a última linha de texto só pela tinta (1 corpo) em vez de uma caixa de linha inteira (1,2 corpo) + insets, o que fazia caixas de uma linha já desenhadas pelo modelo parecerem estouradas. O preço do investimento voltou aos 52 pt e o título do encerramento aos 42 pt, com a proposta ainda sem nenhuma caixa vazando. |
| 2026-11-30 | Proposta comercial deixou de vazar texto: `ajusta()` mede cada caixa com a largura real dos caracteres da Poppins (tabela medida na fonte, no lugar da estimativa de 0,64 em por caractere) e, quando não cabe, estica a caixa, empurra o bloco de baixo, encolhe o corpo ou aperta o entrelinha; no `Proposta.pptx` do cliente as 43 caixas com texto sobrando viraram 0. O slide de suspense antes do investimento saiu (o preço aparece uma vez só), a página de encerramento passou a usar o texto do modelo mudando só o nome da empresa, a lista "Inclui" do investimento passou a listar entregas (não preço) e o prompt 03 ganhou regra de linguagem simples e limites de tamanho menores. |
| 2026-11-27 | Proposta comercial ganhou o slide de suspense antes do investimento, passou a destacar o valor mensal (total no detalhe) e o slide de manutenção recorrente virou obrigatório com manutenção, hospedagem e total mensal. |
| 2026-11-27 | Tela da Pipeline Leads redesenhada em cartões por etapa e o fallback de modelos foi reescrito em torno de `_leitura()` (texto ou motivo), com um único caminho de erro no fim. |
| 2026-11-27 | Corrigido o fallback de modelos da Pipeline Leads: o `200` com `content` vazio (raciocínio consumindo toda a saída) passou a trocar de modelo em vez de virar erro "resposta vazia"; a mensagem final agora lista o que cada modelo devolveu. |
| 2026-11-27 | Pipeline Leads ganhou o seletor "Ponto de partida" (`inicio`): dá para começar pela ficha de fatos ou pelo escopo já pronto (colado ou anexado), pulando as etapas anteriores, em vez de rodar sempre as 3 etapas em sequência; botões de anexo adicionados às caixas de ficha e escopo. |
| 2026-11-27 | Criado o protótipo do assistente flutuante Dharma em `assistant/dharma.py` (tkinter): janela sempre no topo, arrastável, com menu de contexto e chat sem IA/voz/habilidades. Frontend, backend e banco não foram alterados. |
| 2026-11-27 | Assistente ganhou conversa com IA gratuita (`assistant/llm.py`: catálogo `:free` ao vivo, `data_collection: deny`, fallback entre modelos) e voz (`assistant/voice.py`: SAPI para falar, Vosk offline para ouvir); clique na imagem passou a ocultar a Dharma, e foi adicionada a sidebar de ícones (conversar, foco, backup, criar card, modo dev). Novas habilidades: timer de foco, backup pela API e criação de card com título gerado por IA (`anota: <texto>`). |
| 2026-11-27 | `docker-compose.yml` do menttosys (fora do repositório) passou a usar `restart: unless-stopped` nos serviços `db` e `neo4j`, tornando permanente o ajuste que antes dependia de `docker update` a cada recriação dos containers. |
| 2026-11-27 | Dharma passou a iniciar com o Windows por atalho em `shell:startup` (target `wscript.exe` + `assistant/Dharma.vbs`) e ganhou proteção de instância única por mutex (`already_running()`); `neo4j` e `menttosys-db-1` (projeto menttosys, fora do repositório) tiveram `restart: always` trocado por `no` para não subirem com o sistema. |
| 2026-11-27 | Assistente reduzido em 20% (`ORB_SIZE` 190 → 152 px) e ganhou o atalho global `Shift+D` (mostrar/ocultar) via `RegisterHotKey` em thread própria, com aviso no chat quando o registro falha; `--check` passou a reportar o estado do atalho. |
| 2026-11-27 | Docker Desktop removido do modo dev (ele já está em execução quando o Dharma roda, via `docker compose`); a habilidade agora abre Freebuff, Mem Reduct, WhatsApp Web, Kanban e Agenda. |
| 2026-11-27 | Criado `assistant/skills.py` com a primeira habilidade fixa (modo dev: Docker Desktop, Freebuff, Mem Reduct, WhatsApp Web, Kanban e Agenda), reconhecida no chat por palavra-chave ou pelo menu da bandeja, com anti-duplicidade via `tasklist`, execução em thread e `--dev-check`; adicionado o iniciador `assistant/Dharma.vbs`. |
| 2026-11-27 | Assistente ganhou a imagem definitiva (`assistant/assets/dharma.png`, movida da raiz) com sombra suave, e passou a ser mostrado/ocultado pelo ícone da bandeja do Windows via `pystray` (`run_detached` + fila drenada pelo Tk), com menu Mostrar/ocultar, Abrir chat e Sair; criado `assistant/requirements.txt`. |
| 2026-11-28 | Barra de entrada do chat refeita e corrigida: o histórico reivindicava ~430 px e o packer cortava a barra, deixando a área de texto com 1 px e o microfone fora da tela; agora entrada e status são ancorados no fundo (`side="bottom"`) e o histórico usa `height=10` com o resto do espaço. O campo virou `tk.Text` de 3 linhas (Enter envia, Shift+Enter quebra linha), sem placeholder, com botão "Falar" (ícone `mic_icon()`) e botão "Enviar" — o `Entry` com placeholder foi removido. |
| 2026-11-28 | Foco ganhou mini timer flutuante acima da Dharma (`FocusBadge`, rótulo "FOCO · N MIN" + tempo), que abre/some junto com o assistente e é atualizado por `_focus_tick()`; "Criar card" passou a trazer o chat para frente, focar o campo com `anota: ` e aceitar ditado com prefixo automático; `voice.listen()` ganhou ganho automático, limiar de ruído adaptativo e aviso quando o microfone não capta nada. |
| 2026-11-28 | Ícone de chat flutuante de volta ao lado esquerdo da Dharma (`ChatButton`, 30 px, hover com borda de destaque): um clique abre o chat, ele acompanha o arrasto e é ocultado junto com a figura; o chat se posiciona à esquerda do ícone. |
| 2026-11-28 | Duplo clique na imagem do assistente passou a abrir o chat (o clique simples esconde, com 260 ms de espera para distinguir o duplo) e o clique esquerdo no ícone da bandeja virou "Abrir chat", já que a sidebar era o único atalho visível para o chat. |
| 2026-11-28 | Sidebar flutuante removida: as quatro habilidades viraram uma faixa de ícones dentro do chat, cada uma com tooltip (`Tooltip`, `SKILLS`, `TOOLTIP_DELAY_MS`, `SKILL_ICON`) explicando o que faz e o comando equivalente; chat um pouco mais alto (`CHAT_H` 570 → 610) para caber a faixa. |
| 2026-11-28 | OpenCode entrou no modo dev e ganhou comando próprio: `abre opencode` (e `abre freebuff`, `liga o mem reduct`) usa `parse_open()` + `open_program()` para abrir um programa isolado, com a mesma checagem de já-aberto. `SYSTEM_PROMPT` ficou com personalidade divertida e conversa livre, mantendo a regra de não inventar execução. |
| 2026-11-28 | Velocidade por voz no Edge: `EDGE_VOICES` virou (rótulo, voz, rate) e `_edge_speak()` passa `rate` ao `edge-tts`; Thalita em `+20%` (6,6 s → 5,5 s na mesma frase), Francisca e Antonio seguem em `+0%`. |
| 2026-11-28 | Fala trocada para as vozes neurais do Edge (`edge-tts`, grátis e sem chave): `_render_speech()` escolhe o motor, `_edge_speak()` sintetiza MP3, decodifica com `miniaudio` e toca por `sounddevice` em blocos de 100 ms (corte em <0,1 s), com as vozes do Windows (`_sapi_speak()`) como reserva offline; menu ▾ lista Edge + Windows (`voice_choices()`), padrão `edge:pt-BR-FranciscaNeural`. |
| 2026-11-28 | Cabeçalho do chat consertado: o subtítulo longo (~356 px) espremia ✕, "voz: on" e o ▾ para 1 px (invisíveis); os três agora são empacotados antes do título (`side="right"` primeiro) e o subtítulo virou "texto e voz · modelos gratuitos". |
| 2026-11-28 | Voz ligada por padrão e escolha de voz: menu ▾ ao lado de "voz: on/off" lista as vozes do Windows (`voice.list_voices()`), `voice.set_voice()` aplica em `SelectVoice` com amostra falada, e voz + estado ficam em `assistant/settings.json` (padrão `voice_on: true`). |
| 2026-11-28 | Pomodoro emendado: fim do foco inicia sozinho o descanso de 5 min (aviso no chat, bandeja e voz quando ligada) e o fim do descanso sugere o próximo `foco 25`; `_timer_finish()` agora bifurca em `focus_start(BREAK_MINUTES, mode="descanso")`. |
| 2026-11-28 | `skills.parse_focus()` passou a entender "fechar o pomodoro" (e `fecha`, `encerrar`, `desligar`, `tirar`) como encerrar: antes a frase caía no caso padrão e **iniciava** outros 25 min. |
| 2026-11-28 | Entrada de voz passou a usar Whisper em vez do Vosk pequeno: `faster-whisper` 1.2.1 (CPU/int8, modelo `small` baixado uma vez para `assistant/models/whisper`, variável `DHARMA_WHISPER_MODEL` para trocar), `language="pt"` + `beam_size=5` + `initial_prompt` com o vocabulário do projeto; Vosk ficou como reserva quando o Whisper não está instalado. Mesmo áudio de teste: Whisper acertou a frase inteira, Vosk errou cinco palavras; 6 s de áudio em 2,5 s de CPU. |
| 2026-11-28 | Revisão do log e da voz: `log_error()` + funções separadas viraram uma única `report_error()` (arquivo + console + resumo para o chat), `_drain_actions` e `_report_callback_exception` compartilham `_error_note()`; a gravação perdeu o parâmetro `report` e o contador `gravando... Ns` (status fixo, sem callback cruzando threads). Chat com IA ganhou a segunda rodada com `data_collection: "allow"` quando nenhum provedor aceita a política `deny`, para responder mesmo quando só há modelo que treina. |
| 2026-11-28 | Assistente ganhou log de erros em arquivo (`assistant/dharma_error.log`, `log_error()` + `install_error_logging()` com `sys.excepthook` e `threading.excepthook`, rotação em 1 MB, ignorado pelo git), porque pelo `Dharma.vbs` não há console e nenhuma falha deixava rastro; `_report_callback_exception` e `_drain_actions` passaram a escrever nele e a falha da IA entra no log. Captação de voz agora para sozinha: silêncio de 0,9 s depois da fala, limite de 10 s, `heard_voice` obrigatório (sem fala avisa em vez de ficar gravando), `cancel` em `listen()` checado a cada 0,25 s, botão "Falar" vira **Parar** durante a gravação (e enviar/fechar o chat também cancela), com progresso `gravando... Ns` e aviso de carregamento do modelo no status. |
| 2026-11-28 | Mini timer do foco ganhou ✕ no canto superior direito (encerra o timer e esconde a placa) e cabeçalho com legenda + ✕ na mesma linha; corrigido o crash ao usar o botão Falar: o callback de erro do microfone usava `str(exc)` dentro de um lambda executado depois (variável já apagada), e sem console isso fechava o app — agora a mensagem é capturada no `except`, `_drain_actions()` e `_report_callback_exception()` transformam qualquer erro de callback em aviso no chat. |
| 2026-11-28 | Pomodoro completo no assistente: estado do timer no `DharmaApp` (`_timer_*`, deadline pausável com `after_cancel`), comandos `foco pausar`/`foco continuar`/`foco resetar`/`descanso [min]` em `skills.parse_focus()` + `parse_break_minutes()`, e mini timer com botões pausar/continuar, resetar e descanso (`FocusBadge._small_button`, caption verde no descanso, relógio cinza pausado). |
| 2026-11-28 | Voz validada de ponta a ponta: SAPI sintetizou e o Vosk transcreveu a mesma frase (WAV e `voice.listen()` com áudio injetado); corrigido o deadlock de `stop_speaking()`, que esperava a fala terminar; chat simplificado (atributos mortos removidos, `_reporter()` único para dev/backup/card e foco chamado direto no app, sem os invólucros `start_focus`/`stop_focus` do `ChatWindow`). |
| 2026-11-26 | Criada a tela "Pipeline Leads" (`/pipeline-leads`): 3 etapas no OpenRouter em sessões separadas (ficha de fatos → escopo Mentto → JSON dos slides), seleção de modelos gratuitos e geração do PPTX. Prompts, script de montagem e template migraram de `pipelineLeads/` para `backend/pipeline_leads/`; rotas novas em `backend/routers/pipeline.py`, variáveis `OPENROUTER_API_KEY`/`OPENROUTER_MODEL` e dependências `httpx` e `python-pptx`. |
