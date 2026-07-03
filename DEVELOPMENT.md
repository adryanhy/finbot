# FinBot — Registro de Desenvolvimento

Assistente financeiro pessoal: bot de Telegram com NLP (Claude) + dashboard web (Next.js) + PostgreSQL (Supabase), rodando 24/7 na Vercel.

**Produção:** https://finbot-ten-amber.vercel.app
**Bot:** @financAdryanBot

---

## O que já foi desenvolvido

### Fase 0 — Fundação
- Next.js 16 (App Router, Turbopack) + TypeScript + Tailwind CSS v4
- Prisma v7 + PostgreSQL no Supabase
- Modelos: `User`, `Category`, `Transaction`, `Budget` (+ depois `RecurringTransaction`, `Installment`)
- Seed com 14 categorias padrão (10 de gastos, 4 de receitas)
- Validação de env com Zod (`lib/env.ts`)

### Fase 1 — Bot básico
- Webhook `POST /api/telegram/webhook` com validação de secret token
- Whitelist de usuários via `ALLOWED_TELEGRAM_IDS`
- Deduplicação por `telegramMessageId` (campo unique no banco)
- Parsing NLP com Claude Haiku (`claude-haiku-4-5-20251001`) via tool use forçado + validação Zod
- Registro de gastos/receitas em linguagem natural, inclusive múltiplas transações numa mensagem ("200 no rango e 50 no uber")
- Comandos: `/start`, `/ajuda`, `/resumo`, `/mes`, `/orcamento`
- Botões inline: Editar, Excluir, Trocar categoria
- Alertas de orçamento (80% e 100%) no momento do registro
- Script de polling (`npm run bot:dev`) para desenvolvimento local

### Fase 2 — Edição e consultas avançadas
- Edição via texto: "muda pra 250", "era transporte, não alimentação" (edita a última transação)
- Exclusão via texto: "apaga a última"
- Orçamento via chat: "orçamento alimentação 800"
- `/ultimas` com paginação inline
- Consultas por período e categoria: "quanto gastei em transporte esse mês?"

### Fase 3 — Deploy
- Deploy na Vercel (serverless) com webhook do Telegram apontando para produção
- `prisma generate` no `postinstall` e no `build`
- Bot funciona 24/7 sem depender de máquina local

### Fase 4 — Dashboard web
- Login por senha (`DASHBOARD_PASSWORD`) com cookie de sessão httpOnly (7 dias)
- Cards: Receitas, Gastos, Saldo, Transações — com variação % vs mês anterior
- Gráfico de pizza de gastos por categoria (Recharts)
- Gráfico de barras de fluxo diário (receitas vs gastos por dia)
- Barras de progresso de orçamento com cores (verde/âmbar/vermelho)
- Tabela de transações com paginação e navegação por mês
- Skeletons de loading, estados vazios, layout responsivo, logout

### Fase 5 — Consultor financeiro IA
- Chat em painel lateral (slide-over) no dashboard
- `POST /api/chat` com loop de tool use server-side (máx. 8 rodadas)
- Ferramentas do consultor: `get_financial_summary`, `list_transactions`, `get_budgets`, `get_commitments`
- Consulta dados reais do banco antes de responder — não inventa números
- Histórico em sessionStorage, sugestões de perguntas prontas

### Fase 6 — Recorrências e parcelamentos
- **Recorrências**: "aluguel 1200 todo dia 5" cria `RecurringTransaction`; cron diário na Vercel (`/api/cron/recurring`, 9h UTC / 6h BRT) lança as ocorrências do dia e notifica via Telegram; `/recorrentes` lista com botão de cancelar; se o dia já passou no mês, lança imediatamente na criação
- **Parcelamentos**: "celular em 10x de 250" cria `Installment` + N transações futuras (uma por mês, dia clampado para meses curtos); confirmação mostra total e data da última parcela
- Dashboard: seção "Parcelamentos ativos" (progresso pago/restante) e "Recorrências mensais" (valor comprometido/mês)
- Dedupe: parcelas usam `{msgId}_p{n}`, recorrências usam `recurring_{id}_{ano}_{mes}` como `telegramMessageId`

---

## O que deu certo (decisões que valeram a pena)

1. **Tool use forçado para parsing NLP** — `tool_choice: {type: "tool"}` garante resposta estruturada do Claude, validada com Zod. Nunca precisou de retry ou parsing de texto livre.
2. **`telegramMessageId` unique como mecanismo de dedupe** — resolveu retries do webhook do Telegram de graça, e o mesmo mecanismo foi reaproveitado para dedupe de parcelas e de lançamentos recorrentes (IDs sintéticos).
3. **Webhook serverless + polling local** — a mesma factory `createBot()` serve os dois modos. Desenvolvimento com polling, produção com webhook. Zero divergência de comportamento.
4. **Claude Haiku para o parsing e o consultor** — latência baixa e custo mínimo; a qualidade de extração em português é suficiente.
5. **Parcelas criadas antecipadamente (upfront)** — em vez de cron para lançar cada parcela, todas as transações futuras são criadas na hora com `occurredAt` futuro. As queries mensais já as exibem no mês correto, sem infraestrutura extra.
6. **Criar todas as transações do plano com `createMany`** — uma query só, atômico o suficiente para o caso.
7. **Smoke tests via curl antes de cada deploy** — pegou o problema do Markdown no chat e validou o fluxo de auth + tools em produção.

## O que deu errado (e como foi resolvido)

1. **`create-next-app` recusou o diretório com `CLAUDE.md`** — scaffold feito em `tempapp/` e movido para a raiz depois.
2. **Prisma v7 quebrou várias convenções conhecidas:**
   - O generator novo `prisma-client` gera TypeScript ESM (`import.meta.url`) que **não roda com tsx em CJS** → voltamos para o generator clássico `prisma-client-js`.
   - `url = env("DATABASE_URL")` **não é mais permitido no schema** — a URL vai no `prisma.config.ts` (CLI) e o client precisa de um **driver adapter** (`@prisma/adapter-pg` + `pg`) passado no construtor.
   - `PrismaClient` sem adapter lança `needs to be constructed with a non-empty PrismaClientOptions`.
   - Config de seed saiu do `package.json` → `migrations.seed` no `prisma.config.ts`.
3. **Nome errado de pacote** — tentamos `@prisma/pg-adapter` (404); o correto é `@prisma/adapter-pg`.
4. **Erro 409 no teste de polling** — duas instâncias do bot fazendo `getUpdates` ao mesmo tempo. Inofensivo; só pode existir uma instância em polling.
5. **`TZ` é env var reservada na Vercel** — não pode ser definida; datas são tratadas no código.
6. **BUG CRÍTICO pós-deploy: `P1001 Can't reach database server`** — a conexão direta do Supabase (`db.*.supabase.co:5432`) não funciona do serverless da Vercel. Bot ficava mudo (webhook devolvia 200 com erro engolido no catch). **Fix:** trocar a `DATABASE_URL` de produção para o **connection pooler** do Supabase (`*.pooler.supabase.com:6543`). Lição: serverless exige pooler; conexão direta só funciona em ambiente persistente (máquina local).
   - Nota: localmente a `.env` continua com a conexão direta, que é a recomendada para `prisma migrate`.
7. **Consultor respondia em Markdown** (`**negrito**`) que a UI renderiza como texto puro → instrução explícita no system prompt para não usar Markdown.
8. **Logs do webhook mascarados** — o handler devolve `{ok: true}` mesmo em erro (para o Telegram não fazer retry infinito), o que esconde falhas. Diagnóstico exige `vercel logs`. Melhorable: alertar em canal separado.

### Fase 7 — Gestão de parcelamentos
- Parser entende parcelas já pagas no registro: "6x de 187,50, já paguei 2" desloca as datas para trás (2 parcelas em meses passados, próxima no mês seguinte)
- Edição de parcelamento pela UI do dashboard: descrição e slider de "parcelas já pagas" (`PATCH /api/dashboard/installments/[id]` reposiciona as datas de todas as parcelas)
- Exclusão do plano inteiro pela UI (`DELETE` remove plano + todas as parcelas, em transação)
- Bug que motivou: bot registrou parcelamento ignorando "já paguei 2 parcelas" e a tentativa de correção via texto ("altere isso") caiu no fluxo de edição comum, mudando só a descrição da última parcela

## Dívidas técnicas / pontos de atenção

- Excluir "a última" de um parcelamento pelo BOT apaga só uma parcela; o plano inteiro só é excluível pela UI do dashboard.
- Edição de parcelamento via texto no Telegram não é suportada (só descrição/valor da última transação); usar a UI.
- Histórico do chat IA não persiste (sessionStorage; fecha a aba, perde).
- O dashboard agrega todos os usuários (mono-usuário na prática; multi-usuário exigiria auth por usuário).
- Edição via texto sempre edita a **última** transação criada (`createdAt` mais recente), não necessariamente a que o usuário quer.
- `vercel.json` cron roda 1x/dia (limite do plano hobby); recorrências com `dayOfMonth` até 28 para evitar meses curtos.

## Variáveis de ambiente

| Variável | Uso |
|---|---|
| `DATABASE_URL` | Local: conexão direta (5432). Produção: pooler (6543) |
| `TELEGRAM_BOT_TOKEN` | Token do @BotFather |
| `TELEGRAM_WEBHOOK_SECRET` | Validação do header do webhook |
| `ANTHROPIC_API_KEY` | Parsing NLP + consultor IA |
| `ALLOWED_TELEGRAM_IDS` | Whitelist (separada por vírgula) |
| `DASHBOARD_PASSWORD` | Login do dashboard |
| `CRON_SECRET` | Autoriza o cron da Vercel |
| `APP_URL` | Base para o script set-webhook |

## Comandos úteis

```bash
npm run dev              # Next.js local
npm run bot:dev          # bot em polling (dev local)
npm run bot:set-webhook  # aponta webhook para APP_URL
npm run db:migrate       # prisma migrate dev
npm run db:seed          # seed de categorias
npx vercel --prod --yes  # deploy produção
npx vercel logs --level error --since 1h --no-branch -x  # debug produção
```
