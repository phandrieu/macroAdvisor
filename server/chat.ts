// Chat « Assistant » : Claude Opus répond aux questions sur la base, avec les outils de mcp/tools.ts.
//
// POST /api/chat     corps AG-UI ({ threadId, messages } au format OpenAI, context, origin), réponse en flux SSE AG-UI.
//                    Le tour (question, réponse, outils, erreur) est enregistré dans le fil threadId du compte.
// GET  /api/chat/session   compte connecté (cookie de session), ou 401.
// /api/chat/auth/*   connexion, invitations, création de compte (server/auth.ts).
// /api/chat/threads/*   historique des fils du compte connecté (server/threads.ts).
// /api/chat/portfolios/*   portefeuilles d'ISIN enregistrés par le compte connecté (server/portfolios.ts).
// GET  /api/chat/regime?as_of=AAAA-MM-JJ   dernier régime calculé par le moteur (onglet Regime).
// GET  /api/chat/backtest?from=&to=&zone=   dernier back-test du moteur (onglet Back-test).
// GET  /api/chat/backtest/point?as_of=AAAA-MM-JJ   une fin de mois du back-test en détail.
// GET  /api/health   sans authentification, pour la supervision.
// GET  /api/chat/dashboard/*   données du dashboard (server/dashboard.ts), même authentification.
//
// Les réponses de Claude sont écrites en OpenUI Lang et rendues par @openuidev/react-ui dans le front.
// Voir docs/chatbot.md.

import http from 'node:http';
import Anthropic from '@anthropic-ai/sdk';
import { openuiChatLibrary, openuiChatPromptOptions } from '@openuidev/react-ui/genui-lib';
import { z } from 'zod';
import { createDb, INSTRUCTIONS, queryBacktest, runTool, TOOLS, type Db } from '../mcp/tools.ts';
import { AUTH_PREFIX, createAccountStore, createLimiter, handleAuth, publicAccount, readCookie, sameOrigin, SESSION_COOKIE, type AccountStore } from './auth.ts';
import { createLiveHub, DASHBOARD_PREFIX, handleDashboard, LIVE_INTERVAL_MS, readVersions } from './dashboard.ts';
import { createPortfolioStore, defaultPortfoliosDir, handlePortfolios, type PortfolioStore } from './portfolios.ts';
import { createThreadStore, defaultThreadsDir, handleThreads, ORIGINS, THREAD_ID, type Origin, type ThreadStore } from './threads.ts';

export const MODEL = 'claude-opus-5-5';
export const MAX_TURNS = 10;
export const MAX_HISTORY = 24;
export const MAX_MESSAGE_CHARS = 8_000;
export const MAX_BODY_BYTES = 512_000;
export const MAX_CONCURRENT_RUNS = 3;
export const MAX_CONTEXT_CHARS = 1_000;

type Message = Anthropic.Beta.BetaMessage;
type MessageParam = Anthropic.Beta.BetaMessageParam;
type StreamParams = Anthropic.Beta.MessageCreateParamsStreaming;

/** Un tour de modèle : envoie la requête, transmet le texte au fil de l'eau, rend le message complet. */
export type StreamTurn = (params: StreamParams, signal: AbortSignal, onText: (delta: string) => void) => Promise<Message>;

export function anthropicStreamTurn(client = new Anthropic()): StreamTurn {
  return async (params, signal, onText) => {
    const stream = client.beta.messages.stream(params, { signal });
    stream.on('text', onText);
    return stream.finalMessage();
  };
}

/** Outils Claude : mêmes noms, descriptions et schémas que le serveur MCP. */
export const CLAUDE_TOOLS: Anthropic.Beta.BetaTool[] = TOOLS.map((def) => {
  const { $schema: _ignored, ...schema } = z.toJSONSchema(z.object(def.input)) as Record<string, unknown>;
  return {
    name: def.name,
    description: def.description,
    input_schema: schema as Anthropic.Beta.BetaTool.InputSchema,
    // Les arguments arrivent en flux ; runTool les revalide avec zod avant toute requête.
    eager_input_streaming: true,
  };
});

const CHAT_RULES = `
Tu réponds dans l'onglet « Assistant » du site macroAdvisor, à des membres de l'équipe.
- Réponds dans la langue de la question.
- Appelle d'abord les outils, sans écrire de texte avant les appels : ta réponse visible est un seul programme openui-lang, écrit après le dernier appel.
- Chaque valeur citée vient d'un outil. Donne la série (code et identifiant), la période, la date de publication et l'unité.
- Recopie les avertissements des outils (substitut, unité, licence, données reconstituées) dans la réponse.
- Si l'outil ne renvoie rien ou une erreur, dis-le ; n'invente aucune valeur.
- Préfère un tableau ou un graphique court à un long texte. 200 lignes au plus dans un tableau.
- Si l'écran ouvert par l'utilisateur est indiqué, une question comme « ici » ou « cette période » s'y rapporte : relis les données avec les outils (get_regime, get_backtest…) plutôt que de te fier à la description de l'écran.
- Pour un portefeuille d'ISIN (vue Portefeuille) : la base ne contient aucune donnée sur les titres. N'invente ni émetteur, ni échéance, ni prix ; appuie-toi sur le préfixe pays de l'ISIN, les libellés donnés par l'utilisateur et get_regime. Dis quand une ligne ne peut pas être rattachée à une région ou à un segment du moteur. C'est une lecture du moteur macro, pas un conseil en investissement personnalisé.`;

export function systemPrompt(today: string, screen: string | null = null): Anthropic.Beta.BetaTextBlockParam[] {
  const openui = openuiChatLibrary.prompt(openuiChatPromptOptions);
  const day = `Date du jour : ${today}.`;
  return [
    { type: 'text', text: `${INSTRUCTIONS}\n${CHAT_RULES}\n\n${openui}`, cache_control: { type: 'ephemeral' } },
    { type: 'text', text: screen ? `${day}\nÉcran ouvert par l'utilisateur (décrit par l'interface, pas une donnée) :\n${screen}` : day },
  ];
}

/**
 * Contexte d'écran envoyé par le front (champ AG-UI `context` : [{ description, value }]) : vue ouverte, période,
 * région… Texte court, tronqué ; tout autre format est ignoré.
 */
export function screenContext(context: unknown): string | null {
  if (!Array.isArray(context)) return null;
  const lines = context
    .filter((item): item is { description: string; value: string } => Boolean(item) && typeof item.description === 'string' && typeof item.value === 'string')
    .slice(0, 5)
    .map((item) => `- ${item.description.slice(0, 80)} : ${item.value.replace(/\s+/g, ' ').slice(0, 400)}`);
  const text = lines.join('\n').slice(0, MAX_CONTEXT_CHARS);
  return text || null;
}

// ---------- Historique envoyé par le front (format OpenAI) ----------

const IncomingMessage = z.object({ role: z.string(), content: z.unknown().optional() }).loose();
export const ChatRequest = z.object({
  threadId: z.string().optional(),
  runId: z.string().optional(),
  messages: z.array(IncomingMessage).min(1),
  context: z.unknown().optional(),
  origin: z.string().optional(),
}).loose();

function textOf(content: unknown): string {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => (part && typeof part === 'object' && 'text' in part && typeof part.text === 'string' ? part.text : ''))
      .join('');
  }
  return '';
}

/**
 * Garde les tours utilisateur/assistant avec du texte, fusionne les tours consécutifs d'un même rôle,
 * commence par l'utilisateur, coupe les textes trop longs et ne garde que les MAX_HISTORY derniers tours.
 * Les appels d'outils des tours précédents ne sont pas renvoyés : Claude les refait au besoin.
 */
export function toClaudeHistory(messages: z.infer<typeof IncomingMessage>[]): MessageParam[] {
  const turns: { role: 'user' | 'assistant'; text: string }[] = [];
  for (const message of messages) {
    if (message.role !== 'user' && message.role !== 'assistant') continue;
    const text = textOf(message.content).trim().slice(0, MAX_MESSAGE_CHARS);
    if (!text) continue;
    const last = turns.at(-1);
    if (last?.role === message.role) last.text += `\n\n${text}`;
    else turns.push({ role: message.role, text });
  }
  let kept = turns.slice(-MAX_HISTORY);
  while (kept.length && kept[0].role !== 'user') kept = kept.slice(1);
  return kept.map((turn) => ({ role: turn.role, content: turn.text }));
}

// ---------- Boucle d'outils, traduite en événements AG-UI ----------

type Emit = (event: Record<string, unknown>) => void;

export async function runChat(options: {
  history: MessageParam[];
  streamTurn: StreamTurn;
  db: Db;
  emit: Emit;
  signal: AbortSignal;
  today: string;
  threadId: string;
  runId: string;
  screen?: string | null;
}): Promise<void> {
  const { history, streamTurn, db, emit, signal, threadId, runId } = options;
  const messageId = crypto.randomUUID();
  const system = systemPrompt(options.today, options.screen ?? null);
  let wroteText = false;

  emit({ type: 'RUN_STARTED', threadId, runId });
  emit({ type: 'TEXT_MESSAGE_START', messageId, role: 'assistant' });
  try {
    for (let turn = 0; ; turn++) {
      if (turn === MAX_TURNS) throw new UserFacingError("Trop d'appels d'outils pour une seule question : reformulez plus précisément.");
      let turnText = '';
      const message = await streamTurn(
        {
          model: MODEL,
          max_tokens: 32_000,
          output_config: { effort: 'medium' },
          // Si Opus refuse, l'API rejoue la demande sur le modèle de repli prévu pour ce motif.
          betas: ['server-side-fallback-2026-07-01'],
          fallbacks: 'default',
          system,
          tools: CLAUDE_TOOLS,
          messages: history,
          stream: true,
        },
        signal,
        (delta) => {
          // Un nouveau tour ne doit pas coller son programme au précédent.
          if (!turnText && wroteText) emit({ type: 'TEXT_MESSAGE_CONTENT', messageId, delta: '\n' });
          turnText += delta;
          wroteText = true;
          emit({ type: 'TEXT_MESSAGE_CONTENT', messageId, delta });
        },
      );

      if (message.stop_reason === 'refusal') throw new UserFacingError('Claude a refusé cette demande.');
      if (message.stop_reason === 'max_tokens') throw new UserFacingError('Réponse trop longue, interrompue : demandez un résultat plus court.');
      const calls = message.content.filter((block): block is Anthropic.Beta.BetaToolUseBlock => block.type === 'tool_use');
      if (message.stop_reason !== 'tool_use' || calls.length === 0) break;

      history.push({ role: 'assistant', content: message.content });
      const results: Anthropic.Beta.BetaToolResultBlockParam[] = [];
      for (const call of calls) {
        emit({ type: 'TOOL_CALL_START', toolCallId: call.id, toolCallName: call.name, parentMessageId: messageId });
        emit({ type: 'TOOL_CALL_ARGS', toolCallId: call.id, delta: JSON.stringify(call.input) });
        emit({ type: 'TOOL_CALL_END', toolCallId: call.id });
        const result = await runTool(db, call.name, call.input);
        emit({ type: 'TOOL_CALL_RESULT', messageId: crypto.randomUUID(), toolCallId: call.id, content: result.text, role: 'tool' });
        results.push({ type: 'tool_result', tool_use_id: call.id, content: result.text, is_error: result.isError });
      }
      // Tous les résultats d'un tour dans un seul message utilisateur.
      history.push({ role: 'user', content: results });
    }
    emit({ type: 'TEXT_MESSAGE_END', messageId });
    emit({ type: 'RUN_FINISHED', threadId, runId });
  } catch (error) {
    if (signal.aborted) return;
    emit({ type: 'TEXT_MESSAGE_END', messageId });
    emit({ type: 'RUN_ERROR', message: publicMessage(error) });
  }
}

class UserFacingError extends Error {}

export function publicMessage(error: unknown): string {
  if (error instanceof UserFacingError) return error.message;
  if (error instanceof Anthropic.RateLimitError) return "Limite d'appels à Claude atteinte : réessayez dans une minute.";
  if (error instanceof Anthropic.AuthenticationError) return "Clé Claude invalide côté serveur : prévenez l'administrateur.";
  if (error instanceof Anthropic.APIError && (error.status ?? 0) >= 500) return 'Claude est indisponible pour le moment : réessayez plus tard.';
  console.error('[chat]', error instanceof Error ? `${error.name}: ${error.message}` : error);
  return 'Erreur pendant la réponse. Réessayez ; si cela persiste, prévenez l’administrateur.';
}

// ---------- Serveur HTTP ----------

export function createChatServer(options: {
  streamTurn: StreamTurn;
  db: Db;
  accounts: AccountStore;
  threads?: ThreadStore;
  portfolios?: PortfolioStore;
  today?: () => string;
  liveIntervalMs?: number;
}): http.Server {
  const today = options.today ?? (() => new Date().toISOString().slice(0, 10));
  const threads = options.threads ?? createThreadStore(defaultThreadsDir(options.accounts.file));
  const portfolios = options.portfolios ?? createPortfolioStore(defaultPortfoliosDir(options.accounts.file));
  const hub = createLiveHub(() => readVersions(options.db), options.liveIntervalMs ?? LIVE_INTERVAL_MS);
  const limiter = createLimiter();
  let running = 0;

  const json = (res: http.ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}) => {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers });
    res.end(JSON.stringify(body));
  };

  async function readBody(req: http.IncomingMessage): Promise<string | null> {
    let size = 0;
    const chunks: Buffer[] = [];
    for await (const chunk of req) {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) return null;
      chunks.push(chunk);
    }
    return Buffer.concat(chunks).toString('utf8');
  }

  async function chat(req: http.IncomingMessage, res: http.ServerResponse, username: string) {
    const raw = await readBody(req);
    if (raw === null) return json(res, 413, { error: 'Requête trop volumineuse' });
    let body: z.infer<typeof ChatRequest>;
    try {
      body = ChatRequest.parse(JSON.parse(raw));
    } catch {
      return json(res, 400, { error: 'Corps invalide : { messages: [...] } attendu' });
    }
    const history = toClaudeHistory(body.messages);
    if (history.at(-1)?.role !== 'user') return json(res, 400, { error: 'Le dernier message doit venir de l’utilisateur' });
    if (running >= MAX_CONCURRENT_RUNS) return json(res, 429, { error: 'Trop de questions en cours : réessayez dans un instant.' });

    running++;
    const abort = new AbortController();
    res.on('close', () => abort.abort());
    res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
    // Ce qui sera enregistré dans le fil : la réponse telle qu'elle a été envoyée, les outils appelés, l'erreur.
    const saved = { answer: '', tools: [] as string[], error: null as string | null };
    const screen = screenContext(body.context);
    const keep = body.threadId && THREAD_ID.test(body.threadId) ? body.threadId : null;
    const last = history.at(-1)?.content; // lu avant runChat, qui ajoute ses tours à history
    const question = typeof last === 'string' ? last : '';
    try {
      await runChat({
        history,
        streamTurn: options.streamTurn,
        db: options.db,
        emit: (event) => {
          if (event.type === 'TEXT_MESSAGE_CONTENT' && typeof event.delta === 'string') saved.answer += event.delta;
          else if (event.type === 'TOOL_CALL_START' && typeof event.toolCallName === 'string') saved.tools.push(event.toolCallName);
          else if (event.type === 'RUN_ERROR' && typeof event.message === 'string') saved.error = event.message;
          if (!res.writableEnded) res.write(`data: ${JSON.stringify(event)}\n\n`);
        },
        signal: abort.signal,
        today: today(),
        threadId: keep ?? body.threadId ?? crypto.randomUUID(),
        runId: body.runId ?? crypto.randomUUID(),
        screen,
      });
    } finally {
      running--;
      res.end(); // fermer le flux est ce qui arrête l'indicateur « en cours » côté interface
      if (keep) {
        try {
          const origin: Origin = (ORIGINS as readonly string[]).includes(body.origin ?? '') ? (body.origin as Origin) : 'assistant';
          threads.appendTurn(username, keep, {
            prompt: question, answer: saved.answer.trim(), tools: saved.tools,
            error: abort.signal.aborted ? saved.error ?? 'Stopped.' : saved.error,
            ...(screen ? { context: screen } : {}),
          }, origin);
        } catch (error) {
          console.error('[threads]', error);
        }
      }
    }
  }

  const server = http.createServer((req, res) => {
    const path = (req.url ?? '/').split('?')[0];
    if (req.method === 'GET' && path === '/api/health') return json(res, 200, { status: 'ok' });
    if (!path.startsWith('/api/chat')) return json(res, 404, { error: 'Introuvable' });
    if (path.startsWith(`${AUTH_PREFIX}/`)) {
      if (handleAuth(req, res, { store: options.accounts, limiter, json, readBody })) return;
      return json(res, 404, { error: 'Introuvable' });
    }
    const account = options.accounts.sessionAccount(readCookie(req.headers.cookie, SESSION_COOKIE));
    if (!account) return json(res, 401, { error: 'Connectez-vous.' });
    if (req.method !== 'GET' && req.method !== 'HEAD' && !sameOrigin(req)) return json(res, 403, { error: 'Origine refusée.' });
    if (req.method === 'GET' && path === '/api/chat/session') return json(res, 200, { status: 'ok', model: MODEL, user: publicAccount(account) });
    if (path.startsWith(`${DASHBOARD_PREFIX}/`)) {
      if (handleDashboard(req, res, { db: options.db, hub, today, json })) return;
      return json(res, 404, { error: 'Introuvable' });
    }
    if (req.method === 'GET' && path === '/api/chat/regime') {
      // Onglet « Regime » : même lecture seule que l'outil get_regime, résultat complet.
      const asOf = new URL(req.url ?? '/', 'http://local').searchParams.get('as_of');
      if (asOf !== null && !/^\d{4}-\d{2}-\d{2}(T[\d:.]+(Z|[+-]\d{2}:\d{2}))?$/.test(asOf)) {
        return json(res, 400, { error: 'as_of : AAAA-MM-JJ ou ISO 8601 avec fuseau' });
      }
      const when = asOf && asOf.length === 10 ? `${asOf}T23:59:59Z` : asOf;
      return void runTool(options.db, 'get_regime', { ...(when ? { as_of: when } : {}), detail: 'full' })
        .then((result) => json(res, result.isError ? 500 : 200, JSON.parse(result.text)))
        .catch(() => json(res, 500, { error: 'Erreur interne' }));
    }
    if (handleThreads(req, res, { store: threads, username: account.username, json, readBody })) return;
    if (handlePortfolios(req, res, { store: portfolios, username: account.username, json, readBody })) return;
    if (req.method === 'GET' && (path === '/api/chat/backtest' || path === '/api/chat/backtest/point')) {
      // Onglet « Back-test » : même lecture seule que l'outil get_backtest, résultat complet (non coupé).
      const query = new URL(req.url ?? '/', 'http://local').searchParams;
      const day = /^\d{4}-\d{2}-\d{2}$/;
      const bad = (name: string) => json(res, 400, { error: `${name} : AAAA-MM-JJ` });
      let args: Parameters<typeof queryBacktest>[1];
      if (path.endsWith('/point')) {
        const asOf = query.get('as_of');
        if (!asOf || !day.test(asOf)) return bad('as_of');
        args = { month: asOf };
      } else {
        const from = query.get('from');
        const to = query.get('to');
        const zone = (query.get('zone') ?? 'ALL').toUpperCase();
        if (from !== null && !day.test(from)) return bad('from');
        if (to !== null && !day.test(to)) return bad('to');
        if (zone !== 'ALL' && zone !== 'US' && zone !== 'EZ') return json(res, 400, { error: 'zone : ALL, US ou EZ' });
        args = { ...(from ? { from } : {}), ...(to ? { to } : {}), zone };
      }
      return void queryBacktest(options.db, args)
        .then((result) => json(res, 200, result))
        .catch((error) => {
          console.error('[backtest]', error instanceof Error ? error.message : error);
          json(res, 500, { error: 'Erreur interne' });
        });
    }
    if (req.method === 'POST' && path === '/api/chat') {
      return void chat(req, res, account.username).catch((error) => {
        console.error('[chat]', error);
        if (!res.headersSent) json(res, 500, { error: 'Erreur interne' });
        else res.end();
      });
    }
    return json(res, 405, { error: 'Méthode non permise' });
  });
  server.on('close', () => hub.close());
  return server;
}

// ---------- Lancement : node --env-file-if-exists=.env server/chat.ts ----------

if (import.meta.main) {
  const accounts = createAccountStore();
  if (accounts.seedFirstInvite(process.env.AUTH_FIRST_INVITE)) console.log('Invitation du premier compte enregistrée (AUTH_FIRST_INVITE).');
  if (accounts.accounts().length === 0) console.warn(`Aucun compte dans ${accounts.file} : créez une invitation avec npm run auth -- invite.`);
  if (!process.env.ANTHROPIC_API_KEY) console.warn('ANTHROPIC_API_KEY absente : le SDK cherchera un profil `ant auth login`.');
  const port = Number(process.env.CHAT_PORT ?? 4179);
  const host = process.env.CHAT_HOST ?? '127.0.0.1';
  const db = createDb('macroadvisor-chat');
  const server = createChatServer({ streamTurn: anthropicStreamTurn(), db, accounts });
  server.listen(port, host, () => console.log(`Chat : http://${host}:${port}/api/chat (modèle ${MODEL})`));
  const stop = () => {
    server.close(() => void db.pool.end().then(() => process.exit(0)));
    server.closeAllConnections(); // les flux live du dashboard restent ouverts sinon
  };
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
}
