// Tests du serveur de chat sans appel réel à Claude ni base : le tour de modèle et la base sont simulés.
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import type Anthropic from '@anthropic-ai/sdk';
import type { Db } from '../mcp/tools.ts';
import { CLAUDE_TOOLS, createChatServer, isAuthorized, MODEL, toClaudeHistory, type StreamTurn } from './chat.ts';

const credentials = { user: 'macro', password: 'un-mot-de-passe-long' };
const auth = `Basic ${Buffer.from(`${credentials.user}:${credentials.password}`).toString('base64')}`;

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
const server = createChatServer({ streamTurn: scripted, db: fakeDb, credentials, today: () => '2026-12-14' });
before(async () => {
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(() => server.close());

function events(text: string): Record<string, unknown>[] {
  return text.split('\n\n').filter((chunk) => chunk.startsWith('data: ')).map((chunk) => JSON.parse(chunk.slice(6)));
}

test('isAuthorized : bon identifiant seulement', () => {
  assert.ok(isAuthorized(auth, credentials));
  assert.ok(!isAuthorized(undefined, credentials));
  assert.ok(!isAuthorized(`Basic ${Buffer.from('macro:faux').toString('base64')}`, credentials));
  assert.ok(!isAuthorized(`Basic ${Buffer.from('autre:un-mot-de-passe-long').toString('base64')}`, credentials));
  assert.ok(!isAuthorized('Bearer x', credentials));
});

test('health est public, le chat exige le mot de passe', async () => {
  assert.equal((await fetch(`${base}/api/health`)).status, 200);
  assert.equal((await fetch(`${base}/api/chat/session`)).status, 401);
  assert.equal((await fetch(`${base}/api/chat`, { method: 'POST', body: '{}' })).status, 401);
  assert.equal((await fetch(`${base}/api/chat/session`, { headers: { authorization: auth } })).status, 200);
});

test('régime : mot de passe exigé, as_of validé, résultat de agent.get_regime renvoyé tel quel', async () => {
  assert.equal((await fetch(`${base}/api/chat/regime`)).status, 401);
  assert.equal((await fetch(`${base}/api/chat/regime?as_of=hier`, { headers: { authorization: auth } })).status, 400);
  const seen: unknown[][] = [];
  const regimeDb = {
    callJson: async (sql: string, params: unknown[]) => { seen.push([sql, params]); return { status: 'ok', segments: [{ segment: 'us_duration', score: 1 }] }; },
    readOnly: async () => ({}), pool: {},
  } as unknown as Db;
  const regimeServer = createChatServer({ streamTurn: scripted, db: regimeDb, credentials });
  await new Promise<void>((resolve) => regimeServer.listen(0, '127.0.0.1', resolve));
  try {
    const port = (regimeServer.address() as AddressInfo).port;
    const res = await fetch(`http://127.0.0.1:${port}/api/chat/regime?as_of=2026-06-17`, { headers: { authorization: auth } });
    assert.equal(res.status, 200);
    const body = await res.json() as { segments: { score: number }[] };
    assert.equal(body.segments[0].score, 1);
    assert.match(String(seen[0][0]), /agent\.get_regime/);
    assert.deepEqual(seen[0][1], ['2026-06-17T23:59:59Z']);   // une date = fin de journée UTC
  } finally {
    regimeServer.close();
  }
});

test('corps invalide : 400 sans appeler Claude', async () => {
  const before = calls.length;
  const res = await fetch(`${base}/api/chat`, { method: 'POST', headers: { authorization: auth }, body: '{"messages":"x"}' });
  assert.equal(res.status, 400);
  assert.equal(calls.length, before);
});

test('une question produit les événements AG-UI, avec l’appel d’outil et la réponse', async () => {
  const res = await fetch(`${base}/api/chat`, {
    method: 'POST',
    headers: { authorization: auth, 'content-type': 'application/json' },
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
    credentials,
  });
  await new Promise<void>((resolve) => refusing.listen(0, '127.0.0.1', resolve));
  try {
    const port = (refusing.address() as AddressInfo).port;
    const res = await fetch(`http://127.0.0.1:${port}/api/chat`, {
      method: 'POST',
      headers: { authorization: auth },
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
