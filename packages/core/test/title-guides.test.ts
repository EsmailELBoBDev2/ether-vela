import { expect, test } from 'bun:test';
import type { TitleDetail } from '@vela/protocol/types';
import { titleGuides } from '../src/discovery/models';
import { PendingTitles } from '../src/store/pending';

test('title guides preserve Ether limits and full Unicode identity keys', () => {
  const prefix = '🎞'.repeat(119);
  const name = prefix + 'A';
  const summary = '🎬'.repeat(1200);
  const label = '📺'.repeat(64);
  const [guide] = titleGuides([{
    key: name, title: '  ' + name + '  ', summary: summary + 'unused',
    source: name, updatedAt: label,
    categories: [
      { key: prefix + 'A', name, severity: label },
      { key: prefix + 'B', name },
    ],
  }]);
  expect(guide).toMatchObject({ key: name, title: name, summary, source: name, updatedAt: label });
  expect(guide?.categories).toEqual([
    { key: name, name, severity: label, items: [] },
    { key: prefix + 'B', name, severity: '', items: [] },
  ]);
});

test('title guides bound the section item budget and reveal only exact boolean spoilers', () => {
  const item = { text: '📽'.repeat(1200) };
  const malformed = [
    null, { key: 42, title: 'Invalid identity', categories: [] },
    { key: 'guide', title: 'Guide', categories: [
      null, { name: false }, { name: 'Severity only', severity: 'Mild', items: {} },
      { name: 'First', items: [null, { text: 42 }, { text: '  ' },
        { text: 'safe', spoiler: 'true' }, { text: 'hidden', spoiler: true },
        ...Array.from({ length: 195 }, () => item)] },
      { name: 'Second', items: Array.from({ length: 100 }, () => item) },
      { name: 'Last', severity: 'High', items: [item] },
    ] },
  ] as unknown as TitleDetail['titleDetails'];
  const [guide] = titleGuides(malformed);
  expect(guide?.categories.map(category => [category.name, category.items.length])).toEqual([
    ['Severity only', 0], ['First', 197], ['Second', 3], ['Last', 0],
  ]);
  expect(guide?.categories[1]?.items.slice(0, 3)).toEqual([
    { text: 'safe', spoiler: false }, { text: 'hidden', spoiler: true }, { ...item, spoiler: false },
  ]);
});

test('plugin detail pending reads stop at the bound, on a settled-empty answer, and on exit', async () => {
  const seen: string[] = [];
  const pending = new PendingTitles(id => {
    seen.push(id);
    pending.answered(id, id === 'bounded'
      ? { titleDetailsPending: true, refreshAfterMs: 1 }
      : { titleDetailsPending: false });
  });
  const closeBounded = pending.view('bounded');
  const closeEmpty = pending.view('empty');
  const closeLegacy = pending.view('legacy');
  const closeExited = pending.view('exited');
  pending.answered('bounded', { titleDetailsPending: true, refreshAfterMs: 1 });
  pending.answered('empty', { titleDetailsPending: true, refreshAfterMs: 1 });
  pending.answered('legacy', {});
  pending.answered('exited', { titleDetailsPending: true, refreshAfterMs: 1 });
  closeExited();
  try {
    await Bun.sleep(100);
    expect(seen.filter(id => id === 'bounded')).toHaveLength(5);
    expect(seen.filter(id => id === 'empty')).toHaveLength(1);
    expect(seen.filter(id => id === 'legacy' || id === 'exited')).toEqual([]);
    pending.answered('bounded', { titleDetailsPending: true, refreshAfterMs: 1 });
    await Bun.sleep(15);
    expect(seen.filter(id => id === 'bounded')).toHaveLength(5);
  } finally {
    closeBounded();
    closeEmpty();
    closeLegacy();
    pending.clear();
  }
});
