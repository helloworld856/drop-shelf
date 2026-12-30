import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import type { ShelfItem } from '../src/types/shelf';
import { numberedName, sanitizeFileBaseName } from '../src/utils/fileNames';
import { emptyList, shelfReducer } from '../src/utils/shelfList';

function item(id: string, size = 1): ShelfItem {
  return {
    id, name: id, size, path: '/photos/' + id, isDirectory: false,
    ext: id.includes('.') ? id.slice(id.lastIndexOf('.')).toLowerCase() : '',
    addedAt: 10, previewDataUrl: 'preview-' + id,
  };
}

const originals = ['10.JPG', '2.png', '1.gif', '3.jpg'].map((id, i) => item(id, i));
const list = shelfReducer(emptyList, { type: 'add', items: originals, time: 1000 });
const ids = (s: typeof list) => s.items.map((i) => i.id);

test('one undo restores scattered rows, selection and anchor without retaining thumbnails', () => {
  const selected = new Set(['10.JPG', '1.gif']);
  const prior = shelfReducer(list, { type: 'select', ids: selected, anchor: '1.gif' });
  const removed = shelfReducer(prior, { type: 'remove', ids: selected });
  assert.deepEqual(ids(removed), ['2.png', '3.jpg']);
  assert.equal(removed.selectedIds.size, 0);
  assert(!JSON.stringify(removed.history).includes('preview'));
  const withNew = shelfReducer(removed, { type: 'add', time: 2000, items: [item('new')] });
  const restored = shelfReducer(withNew, {
    type: 'undo', removal: removed.history[0], inspected: [originals[2], originals[0]],
  });
  assert.deepEqual(ids(restored), ['new', ...ids(list)]);
  assert.deepEqual(restored.selectedIds, selected);
  assert.equal(restored.anchor, '1.gif');
  assert.equal(restored.history.length, 0);
});

test('clear and restore skips missing paths and never duplicates already re-added items', () => {
  const cleared = shelfReducer(list, { type: 'remove', ids: new Set(ids(list)) });
  const readded = shelfReducer(cleared, { type: 'add', items: [originals[1]], time: 2000 });
  const restored = shelfReducer(readded, {
    type: 'undo', removal: cleared.history[0], inspected: originals.slice(1),
  });
  assert.deepEqual(ids(restored), ['2.png', '1.gif', '3.jpg']);
  assert.equal(restored.history.length, 0);
});

test('missing-file notifications do not replace the last undoable batch', () => {
  const removed = shelfReducer(list, { type: 'remove', ids: new Set(['1.gif']) });
  const lost = shelfReducer(removed, { type: 'remove', ids: new Set(['10.JPG']), missing: true });
  assert.equal(lost.history[0], removed.history[0]);
  const noFiles = shelfReducer(lost, { type: 'undo', removal: lost.history[0], inspected: [] });
  assert.equal(noFiles.history.length, 0);
  assert.deepEqual(ids(noFiles), ['2.png', '3.jpg']);
});

test('undo history is bounded and stale async restores cannot consume a newer batch', () => {
  let state = emptyList;
  for (let i = 0; i < 12; i++) {
    state = shelfReducer(state, { type: 'add', items: [item(String(i))], time: i });
    state = shelfReducer(state, { type: 'remove', ids: new Set([String(i)]) });
  }
  assert.equal(state.history.length, 10);
  const stale = shelfReducer(state, { type: 'undo', removal: state.history[1], inspected: [item('10')] });
  assert.equal(stale, state);
  for (let i = 11; i >= 2; i--) {
    state = shelfReducer(state, { type: 'undo', removal: state.history[0], inspected: [item(String(i))] });
  }
  assert.equal(state.history.length, 0);
  assert.equal(state.items.length, 10);
});

test('archive auto-remove can be undone while retaining the generated ZIP', () => {
  const zipped = shelfReducer(list, {
    type: 'add', items: [item('out.zip')], time: 3000, select: true, replace: new Set(ids(list)),
  });
  assert.deepEqual(ids(zipped), ['out.zip']);
  const restored = shelfReducer(zipped, { type: 'undo', removal: zipped.history[0], inspected: originals });
  assert.deepEqual(ids(restored), ['out.zip', ...ids(list)]);
});

test('manual moves and natural sort preserve the original addition order for recent sort', () => {
  const moved = shelfReducer(list, { type: 'move', id: '10.JPG', target: '1.gif', after: true });
  assert.deepEqual(ids(moved), ['2.png', '1.gif', '10.JPG', '3.jpg']);
  const named = shelfReducer(moved, { type: 'sort', order: 'name' });
  assert.deepEqual(ids(named), ['1.gif', '2.png', '3.jpg', '10.JPG']);
  const sized = shelfReducer(named, { type: 'sort', order: 'size' });
  assert.deepEqual(ids(sized), ['3.jpg', '1.gif', '2.png', '10.JPG']);
  assert.deepEqual(ids(shelfReducer(sized, { type: 'sort', order: 'recent' })), ids(list));
});

test('startup hydration merges files captured while loading', () => {
  const early = shelfReducer(emptyList, { type: 'add', items: [item('new'), originals[0]], time: 3000 });
  const result = shelfReducer(early, { type: 'hydrate', items: originals });
  assert.deepEqual(ids(result), ['new', ...ids(list)]);
});

test('numbered copies use the original extension case and retain padding across digit boundaries', () => {
  assert.equal(numberedName(originals[0], '合同', '-', '08', 0), '合同-08.JPG');
  assert.equal(numberedName(originals[1], '合同', '_', '08', 2), '合同_10.png');
  assert.equal(numberedName(item('README'), '说明', ' ', '099', 1), '说明 100');
  assert.equal(numberedName(item('文档.tar.gz'), '素材', '', '0', 0), '素材0.gz');
  assert.equal(sanitizeFileBaseName('CON.txt', '.txt'), '_CON');
  assert.equal(sanitizeFileBaseName('a/b:c..'), 'a_b_c');
});
