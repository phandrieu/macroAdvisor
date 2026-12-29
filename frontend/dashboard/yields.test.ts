// Tests de l'interpolation des courbes souveraines. Chiffres inventés.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { yieldAt } from './yields.ts';

const curve: [number, number][] = [[10, 4], [2, 2], [5, 3], [30, 5]];

test('yieldAt : valeur observée rendue telle quelle', () => {
  assert.deepEqual(yieldAt(curve, 5), { value: 3, calculated: false });
});

test('yieldAt : ligne droite entre les deux maturités voisines, signalée comme calculée', () => {
  assert.deepEqual(yieldAt(curve, 7.5), { value: 3.5, calculated: true });
  assert.deepEqual(yieldAt(curve, 20), { value: 4.5, calculated: true });
});

test('yieldAt : aucun prolongement hors des maturités observées', () => {
  assert.equal(yieldAt(curve, 1), null);
  assert.equal(yieldAt(curve, 40), null);
  assert.equal(yieldAt([], 10), null);
});
