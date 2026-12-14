// Tests du serveur de chat sans appel réel à Claude ni base : le tour de modèle et la base sont simulés.
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import type Anthropic from '@anthropic-ai/sdk';
import type { Db } from '../mcp/tools.ts';
import { CLAUDE_TOOLS, createChatServer, MODEL, screenContext, toClaudeHistory, type StreamTurn } from './chat.ts';
import { testAccounts } from './testing.ts';

// Un compte réel dans un fichier temporaire ; `auth` est son cookie de session.
const accounts = await testAccounts();
const auth = accounts.cookie;

const fakeDb = { callJson: async () => ({ series: 22 }), readOnly: async () => ({}), pool: {} } as unknown as Db;

function reply(content: Anthropic.Beta.BetaContentBlock[], stop_reason: Anthropic.Beta.BetaStopReason): Anthropic.Beta.BetaMessage {
  return { id: 'msg', type: 'message', role: 'assistant', model: MODEL, content, stop_reason, stop_sequence: null } as unknown as Anthropic.Beta.BetaMessage;
}

// Premier tour : appel de l'outil overview. Second tour : réponse OpenUI Lang en deux morceaux.
const calls: Anthropic.Beta.MessageCreateParamsStreaming[] = [];
const scripted: StreamTurn = async (params, _signal, onText) => {
  calls.push(structuredClone(params));
  if (calls.length % 2 === 1) {
    return reply([{ type: 'tool_use', id: 'toolu_1', name: 'overview', input: {} } as Anthropic.Beta.BetaToolUseBlock], 'tool_use');
  }
  onText('root = Card([t])\n');
  onText('t = TextContent("22 séries")');
  return reply([{ type: 'text', text: 'root = Card([t])\nt = TextContent("22 séries")', citations: null } as Anthropic.Beta.BetaTextBlock], 'end_turn');
};

let base = '';
const server = createChatServer({ streamTurn: scripted, db: fakeDb, accounts: accounts.store, today: () => '2026-12-14' });
before(async () => {
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(() => server.close());

function events(text: string): Record<string, unknown>[] {
  return text.split('\n\n').filter((chunk) => chunk.startsWith('data: ')).map((chunk) => JSON.parse(chunk.slice(6)));
}

test('health est public, le chat exige une session', async () => {
  assert.equal((await fetch(`${base}/api/health`)).status, 200);
  assert.equal((await fetch(`${base}/api/chat/session`)).status, 401);
  assert.equal((await fetch(`${base}/api/chat`, { method: 'POST', body: '{}' })).status, 401);
  assert.equal((await fetch(`${base}/api/chat/session`, { headers: { cookie: auth } })).status, 200);
});

test('régime : session exigée, as_of validé, résultat de agent.get_regime renvoyé tel quel', async () => {
  assert.equal((await fetch(`${base}/api/chat/regime`)).status, 401);
  assert.equal((await fetch(`${base}/api/chat/regime?as_of=hier`, { headers: { cookie: auth } })).status, 400);
  const seen: unknown[][] = [];
  const regimeDb = {
    callJson: async (sql: string, params: unknown[]) => { seen.push([sql, params]); return { status: 'ok', segments: [{ segment: 'us_duration', score: 1 }] }; },
    readOnly: async () => ({}), pool: {},
  } as unknown as Db;
  const regimeServer = createChatServer({ streamTurn: scripted, db: regimeDb, accounts: accounts.store });
  await new Promise<void>((resolve) => regimeServer.listen(0, '127.0.0.1', resolve));
  try {
    const port = (regimeServer.address() as AddressInfo).port;
    const res = await fetch(`http://127.0.0.1:${port}/api/chat/regime?as_of=2026-06-17`, { headers: { cookie: auth } });
    assert.equal(res.status, 200);
    const body = await res.json() as { segments: { score: number }[] };
    assert.equal(body.segments[0].score, 1);
    assert.match(String(seen[0][0]), /agent\.get_regime/);
    assert.deepEqual(seen[0][1], ['2026-06-17T23:59:59Z']);   // une date = fin de journée UTC
  } finally {
    regimeServer.close();
  }
});

test('back-test : session exigée, paramètres validés, agent.get_backtest et agent.get_backtest_point appelés tels quels', async () => {
  assert.equal((await fetch(`${base}/api/chat/backtest`)).status, 401);
  const seen: unknown[][] = [];
  const backtestDb = {
    callJson: async (sql: string, params: unknown[]) => { seen.push([sql, params]); return { status: 'ok', points: Array.from({ length: 400 }, (_, i) => ({ i, pad: 'x'.repeat(200) })) }; },
    readOnly: async () => ({}), pool: {},
  } as unknown as Db;
  const backtestServer = createChatServer({ streamTurn: scripted, db: backtestDb, accounts: accounts.store });
  await new Promise<void>((resolve) => backtestServer.listen(0, '127.0.0.1', resolve));
  try {
    const url = `http://127.0.0.1:${(backtestServer.address() as AddressInfo).port}/api/chat/backtest`;
    const get = (query: string) => fetch(`${url}${query}`, { headers: { cookie: auth } });
    assert.equal((await get('?from=2020')).status, 400);
    assert.equal((await get('?zone=FR')).status, 400);
    assert.equal((await get('/point')).status, 400);
    assert.equal((await get('/point?as_of=juin')).status, 400);
    assert.equal(seen.length, 0);
    const res = await get('?from=2020-01-01&to=2022-12-31&zone=us');
    assert.equal(res.status, 200);
    assert.equal(((await res.json()) as { points: unknown[] }).points.length, 400);   // résultat complet, non coupé
    assert.match(String(seen[0][0]), /agent\.get_backtest\(/);
    assert.deepEqual(seen[0][1], ['2020-01-01', '2022-12-31', 'US']);
    await get('');
    assert.deepEqual(seen[1][1], [null, null, 'ALL']);
    assert.equal((await get('/point?as_of=2022-06-30')).status, 200);
    assert.match(String(seen[2][0]), /agent\.get_backtest_point/);
    assert.deepEqual(seen[2][1], ['2022-06-30']);
  } finally {
    backtestServer.close();
  }
});

test('le tour est enregistré dans le fil du compte, avec le contexte d’écran transmis à Claude', async () => {
  const res = await fetch(`${base}/api/chat`, {
    method: 'POST',
    headers: { cookie: auth, 'content-type': 'application/json' },
    body: JSON.stringify({
      threadId: 'thread-backtest-1', origin: 'backtest',
      context: [{ description: 'Vue', value: 'Back-test, région US, 2020-01 → 2022-12' }, { bad: true }],
      messages: [{ role: 'user', content: 'La stratégie a-t-elle marché ici ?' }],
    }),
  });
  await res.text();
  const system = calls.at(-1)!.system as Anthropic.Beta.BetaTextBlockParam[];
  assert.match(system[1].text, /Date du jour : 2026-12-14\.\nÉcran ouvert.*\n- Vue : Back-test, région US/s);
  assert.ok(system[0].cache_control, 'la partie fixe du prompt reste en cache');

  const list = await (await fetch(`${base}/api/chat/threads`, { headers: { cookie: auth } })).json() as { threads: { id: string; title: string; origin: string; turns: number }[] };
  const summary = list.threads.find((t) => t.id === 'thread-backtest-1');
  assert.deepEqual(summary && { title: summary.title, origin: summary.origin, turns: summary.turns }, { title: 'La stratégie a-t-elle marché ici ?', origin: 'backtest', turns: 1 });
  const thread = await (await fetch(`${base}/api/chat/threads/thread-backtest-1`, { headers: { cookie: auth } })).json() as { turns: { prompt: string; answer: string; tools: string[]; error: string | null; context?: string }[] };
  assert.equal(thread.turns[0].prompt, 'La stratégie a-t-elle marché ici ?');
  assert.equal(thread.turns[0].answer, 'root = Card([t])\nt = TextContent("22 séries")');
  assert.deepEqual(thread.turns[0].tools, ['overview']);
  assert.equal(thread.turns[0].error, null);
  assert.match(thread.turns[0].context ?? '', /Back-test/);

  // Sans identifiant de fil valide, rien n'est enregistré.
  await (await fetch(`${base}/api/chat`, { method: 'POST', headers: { cookie: auth }, body: JSON.stringify({ threadId: 't1', messages: [{ role: 'user', content: 'x' }] }) })).text();
  const unchanged = await (await fetch(`${base}/api/chat/threads`, { headers: { cookie: auth } })).json() as { threads: { id: string }[] };
  assert.ok(!unchanged.threads.some((t) => t.id === 't1'));
});

test('modifier ou supprimer un fil depuis une autre origine est refusé', async () => {
  const res = await fetch(`${base}/api/chat/threads/thread-backtest-1`, { method: 'DELETE', headers: { cookie: auth, origin: 'https://ailleurs.example' } });
  assert.equal(res.status, 403);
});

test('corps invalide : 400 sans appeler Claude', async () => {
  const before = calls.length;
  const res = await fetch(`${base}/api/chat`, { method: 'POST', headers: { cookie: auth }, body: '{"messages":"x"}' });
  assert.equal(res.status, 400);
  assert.equal(calls.length, before);
});

test('une question produit les événements AG-UI, avec l’appel d’outil et la réponse', async () => {
  const res = await fetch(`${base}/api/chat`, {
    method: 'POST',
    headers: { cookie: auth, 'content-type': 'application/json' },
    body: JSON.stringify({ threadId: 't1', runId: 'r1', messages: [{ id: '1', role: 'user', content: 'Combien de séries ?' }] }),
  });
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type') ?? '', /text\/event-stream/);
  const list = events(await res.text());
  assert.deepEqual(list.map((e) => e.type), [
    'RUN_STARTED', 'TEXT_MESSAGE_START',
    'TOOL_CALL_START', 'TOOL_CALL_ARGS', 'TOOL_CALL_END', 'TOOL_CALL_RESULT',
    'TEXT_MESSAGE_CONTENT', 'TEXT_MESSAGE_CONTENT', 'TEXT_MESSAGE_END', 'RUN_FINISHED',
  ]);
  assert.equal(list[0].threadId, 't1');
  assert.equal(JSON.parse(String(list[5].content)).series, 22);
  assert.equal(list.filter((e) => e.type === 'TEXT_MESSAGE_CONTENT').map((e) => e.delta).join(''), 'root = Card([t])\nt = TextContent("22 séries")');

  // Second appel : historique avec le tour assistant puis tous les résultats dans un seul message utilisateur.
  const second = calls.at(-1)!;
  assert.equal(second.model, MODEL);
  assert.equal(second.messages.length, 3);
  const results = second.messages[2].content as Anthropic.Beta.BetaToolResultBlockParam[];
  assert.equal(results.length, 1);
  assert.equal(results[0].tool_use_id, 'toolu_1');
  assert.equal(results[0].is_error, false);
});

test('outils Claude : mêmes noms que le MCP, schéma objet, arguments en flux', () => {
  assert.ok(CLAUDE_TOOLS.length >= 10);
  for (const tool of CLAUDE_TOOLS) {
    assert.equal(tool.input_schema.type, 'object');
    assert.equal(tool.eager_input_streaming, true);
    assert.ok(!('$schema' in tool.input_schema));
  }
});

test('refus de Claude : RUN_ERROR lisible, flux fermé', async () => {
  const refusing = createChatServer({
    streamTurn: async () => reply([], 'refusal'),
    db: fakeDb,
    accounts: accounts.store,
  });
  await new Promise<void>((resolve) => refusing.listen(0, '127.0.0.1', resolve));
  try {
    const port = (refusing.address() as AddressInfo).port;
    const res = await fetch(`http://127.0.0.1:${port}/api/chat`, {
      method: 'POST',
      headers: { cookie: auth },
      body: JSON.stringify({ messages: [{ role: 'user', content: 'x' }] }),
    });
    const last = events(await res.text()).at(-1)!;
    assert.equal(last.type, 'RUN_ERROR');
    assert.match(String(last.message), /refusé/);
  } finally {
    refusing.close();
  }
});

test('historique : texte seul, rôles alternés, commence par l’utilisateur', () => {
  const history = toClaudeHistory([
    { role: 'assistant', content: 'bonjour' },
    { role: 'user', content: 'a' },
    { role: 'user', content: [{ type: 'text', text: 'b' }] },
    { role: 'assistant', content: '', tool_calls: [{}] },
    { role: 'tool', content: '[1]' },
    { role: 'assistant', content: 'root = Card([])' },
    { role: 'system', content: 'ignore-moi' },
    { role: 'user', content: 'c' },
  ]);
  assert.deepEqual(history, [
    { role: 'user', content: 'a\n\nb' },
    { role: 'assistant', content: 'root = Card([])' },
    { role: 'user', content: 'c' },
  ]);
});

test('contexte d’écran : liste AG-UI de { description, value }, tronquée ; tout autre format est ignoré', () => {
  assert.equal(screenContext(undefined), null);
  assert.equal(screenContext('Back-test'), null);
  assert.equal(screenContext([]), null);
  assert.equal(screenContext([{ description: 'Vue', value: 'Macro  regime\n2026-06-17' }]), '- Vue : Macro regime 2026-06-17');
  assert.ok((screenContext(Array.from({ length: 9 }, () => ({ description: 'd', value: 'v'.repeat(900) }))) ?? '').length <= 1_000);
});

test('avis sur un portefeuille : fil d’origine « portfolio », consigne de ne rien inventer sur les titres', async () => {
  await (await fetch(`${base}/api/chat`, {
    method: 'POST',
    headers: { cookie: auth, 'content-type': 'application/json' },
    body: JSON.stringify({
      threadId: 'portfolio-advice-1', origin: 'portfolio',
      messages: [{ role: 'user', content: 'Review my portfolio "Core" (1 positions).\n| US0378331005 | US | 100.0% | — |' }],
    }),
  })).text();
  const system = calls.at(-1)!.system as Anthropic.Beta.BetaTextBlockParam[];
  assert.match(system[0].text, /portefeuille d'ISIN.*N'invente ni émetteur/s);
  const list = await (await fetch(`${base}/api/chat/threads`, { headers: { cookie: auth } })).json() as { threads: { id: string; origin: string }[] };
  assert.equal(list.threads.find((t) => t.id === 'portfolio-advice-1')?.origin, 'portfolio');
});
