// Tests du modèle de l'agent (frontend/agent/model.ts) : regroupement par date, recherche, largeur, messages.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { clampWidth, filterThreads, groupThreads, historyMessages, newThreadId, relativeTime, THREAD_ID, threadMessages, toolSummary, type Turn } from './model.ts';

const turn = (prompt: string, answer = '', error: string | null = null): Turn => ({ prompt, answer, tools: [], error, at: '2026-12-14T10:00:00Z' });

test('groupThreads : par jour de dernière activité, plus récents d’abord, groupes vides omis', () => {
  const now = new Date(2026, 11, 14, 15, 0);
  const at = (d: number, h = 12) => new Date(2026, 11, d, h).toISOString();
  const threads = [
    { id: 'a', updatedAt: at(14, 9) }, { id: 'b', updatedAt: at(14, 14) }, { id: 'c', updatedAt: at(13) },
    { id: 'd', updatedAt: at(9) }, { id: 'e', updatedAt: new Date(2026, 9, 1).toISOString() },
  ];
  assert.deepEqual(groupThreads(threads, now).map((g) => [g.label, g.threads.map((t) => t.id)]), [
    ['Today', ['b', 'a']], ['Yesterday', ['c']], ['Previous 7 days', ['d']], ['Older', ['e']],
  ]);
  assert.deepEqual(groupThreads([], now), []);
});

test('relativeTime : minutes, heures du jour, puis date courte', () => {
  const now = new Date(2026, 11, 14, 15, 0);
  assert.equal(relativeTime(new Date(2026, 11, 14, 14, 59, 40).toISOString(), now), 'now');
  assert.equal(relativeTime(new Date(2026, 11, 14, 14, 48).toISOString(), now), '12 min');
  assert.equal(relativeTime(new Date(2026, 11, 14, 9, 30).toISOString(), now), '5 h');
  assert.equal(relativeTime(new Date(2026, 11, 3, 9).toISOString(), now), '3 Dec');
  assert.equal(relativeTime(new Date(2025, 2, 12).toISOString(), now), '12 Mar 2025');
});

test('filterThreads : tous les mots, sans accents ni casse, dans le titre ou l’aperçu', () => {
  const threads = [{ title: 'Régime US', preview: 'Pourquoi surchauffe ?' }, { title: 'Back-test', preview: 'duration euro' }];
  assert.equal(filterThreads(threads, '').length, 2);
  assert.deepEqual(filterThreads(threads, 'regime SURCHAUFFE').map((t) => t.title), ['Régime US']);
  assert.deepEqual(filterThreads(threads, 'euro duration').map((t) => t.title), ['Back-test']);
  assert.deepEqual(filterThreads(threads, 'bund'), []);
});

test('clampWidth : 340 à 720 px, et au moins 480 px laissés à la vue', () => {
  assert.equal(clampWidth(200, 1600), 340);
  assert.equal(clampWidth(900, 1600), 720);
  assert.equal(clampWidth(700, 1000), 520);
  assert.equal(clampWidth(500, 700), 340);
  assert.equal(clampWidth(Number.NaN, 1600), 420);
});

test('historique et messages : réponses vides exclues, identifiants stables', () => {
  const turns = [turn('a', 'root = TextContent("1")'), turn('b', '', 'Stopped.'), turn('c', 'root = TextContent("3")')];
  assert.deepEqual(historyMessages(turns).map((m) => `${m.role}:${m.content.slice(0, 4)}`), ['user:a', 'assistant:root', 'user:b', 'user:c', 'assistant:root']);
  const messages = threadMessages({ id: 'thread-1', turns });
  assert.deepEqual(messages.map((m) => m.id), ['thread-1-u0', 'thread-1-a0', 'thread-1-u1', 'thread-1-u2', 'thread-1-a2']);
});

test('outils et identifiants', () => {
  assert.deepEqual(toolSummary(['get_backtest', 'run_sql', 'get_backtest']), [{ label: 'back-test', count: 2 }, { label: 'SQL query', count: 1 }]);
  assert.match(newThreadId('desk'), THREAD_ID);
  assert.ok(!THREAD_ID.test('a1'));
});
