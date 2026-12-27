import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path: string): string =>
  readFileSync(new URL(`../${path}`, import.meta.url), 'utf8').replaceAll('\r\n', '\n').trim();

const embedded = new Map(
  [...read('README.md').matchAll(/<!-- example: (\S+) -->\n```\w+\n([\s\S]*?)\n```/g)].map(
    (match) => [match[1] ?? '', match[2] ?? ''],
  ),
);
const recipes = readdirSync(new URL('../examples/recipes', import.meta.url))
  .filter((name) => /\.(vue|ts)$/.test(name))
  .map((name) => `examples/recipes/${name}`);

describe('README examples', () => {
  it('shows every recipe', () => {
    expect([...embedded.keys()].sort()).toEqual(recipes.sort());
  });

  it.each(recipes)('matches %s', (path) => {
    expect(embedded.get(path)).toBe(read(path));
  });
});
