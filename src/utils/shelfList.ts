import type { ShelfItem } from '../types/shelf';

export type SortOrder = 'name' | 'size' | 'recent';

interface Removal {
  // No thumbnails or file contents. The next surviving row anchors each removed run.
  rows: Array<Pick<ShelfItem, 'id' | 'path' | 'addedAt'> & { before: string | null }>;
  selectedIds: Set<string>;
  anchor: string | null;
}

interface ShelfList {
  items: ShelfItem[];
  selectedIds: Set<string>;
  anchor: string | null;
  history: Removal[];
}

export const emptyList: ShelfList = {
  items: [], selectedIds: new Set(), anchor: null, history: [],
};

type ListAction =
  | { type: 'hydrate'; items: ShelfItem[] }
  | { type: 'add'; items: ShelfItem[]; time: number; select?: boolean; replace?: Set<string> }
  | { type: 'remove'; ids: Set<string>; missing?: boolean }
  | { type: 'undo'; removal: Removal; inspected: ShelfItem[] }
  | { type: 'select'; ids: Set<string>; anchor?: string }
  | { type: 'toggle'; id: string; shift: boolean }
  | { type: 'move'; id: string; target: string; after: boolean }
  | { type: 'sort'; order: SortOrder };

const HISTORY_LIMIT = 10;

function removeRows(state: ShelfList, ids: Set<string>, missing = false): ShelfList {
  const items: ShelfItem[] = [];
  const rows: Removal['rows'] = [];
  const selectedIds = new Set(state.selectedIds);
  let before = null;
  for (let i = state.items.length - 1; i >= 0; i--) {
    const item = state.items[i];
    if (ids.has(item.id)) {
      selectedIds.delete(item.id);
      if (!missing) rows.push({ id: item.id, path: item.path, addedAt: item.addedAt, before });
    } else {
      items.push(item);
      before = item.id;
    }
  }
  if (items.length === state.items.length) return state;
  const history = missing ? state.history : [
    { rows: rows.reverse(), selectedIds: state.selectedIds, anchor: state.anchor },
    ...state.history.slice(0, HISTORY_LIMIT - 1),
  ];
  return {
    items: items.reverse(), selectedIds, history,
    anchor: state.anchor && ids.has(state.anchor) ? null : state.anchor,
  };
}

function restoreRows(state: ShelfList, removal: Removal, inspected: ShelfItem[]): ShelfList {
  if (state.history[0] !== removal) return state;
  const byId = new Map(inspected.map((item) => [item.id, item]));
  const present = new Set(state.items.map((i) => i.id));
  const insertions = new Map<string | null, ShelfItem[]>();
  for (const row of removal.rows) {
    const item = byId.get(row.id);
    if (!item || present.has(row.id)) continue;
    const before = row.before && present.has(row.before) ? row.before : null;
    const group = insertions.get(before) ?? [];
    group.push({ ...item, addedAt: row.addedAt });
    insertions.set(before, group);
    present.add(row.id);
  }
  const history = state.history.slice(1);
  if (!byId.size) return { ...state, history };
  const items: ShelfItem[] = [];
  for (const item of state.items) {
    for (const restored of insertions.get(item.id) ?? []) items.push(restored);
    items.push(item);
  }
  for (const restored of insertions.get(null) ?? []) items.push(restored);
  return {
    items, history,
    selectedIds: new Set([...removal.selectedIds].filter((id) => present.has(id))),
    anchor: removal.anchor && present.has(removal.anchor) ? removal.anchor : null,
  };
}

export function shelfReducer(state: ShelfList, action: ListAction): ShelfList {
  switch (action.type) {
    case 'hydrate': {
      // Captures and drops can arrive while the previous session is being inspected.
      const current = new Set(state.items.map((i) => i.id));
      return { ...state, items: [...state.items, ...action.items.filter((i) => !current.has(i.id))] };
    }
    case 'add': {
      const base = action.replace ? removeRows(state, action.replace) : state;
      const existing = new Set(base.items.map((i) => i.id));
      // Keep the batch's input order when switching back to "recent" after a manual sort.
      const incoming = action.items.filter((i) => action.select || !existing.has(i.id))
        .map((item, index) => ({ ...item, addedAt: action.time - index / action.items.length }));
      if (!incoming.length) return base;
      const ids = new Set(incoming.map((i) => i.id));
      return {
        ...base,
        items: [...incoming, ...base.items.filter((i) => !ids.has(i.id))],
        selectedIds: action.select ? ids : base.selectedIds,
        anchor: action.select ? incoming[0].id : base.anchor,
      };
    }
    case 'remove':
      return removeRows(state, action.ids, action.missing);
    case 'undo':
      return restoreRows(state, action.removal, action.inspected);
    case 'select':
      return { ...state, selectedIds: action.ids, anchor: action.anchor ?? null };
    case 'toggle': {
      const selectedIds = new Set(state.selectedIds);
      if (action.shift && state.anchor && state.anchor !== action.id) {
        const a = state.items.findIndex((item) => item.id === state.anchor);
        const b = state.items.findIndex((item) => item.id === action.id);
        if (a >= 0 && b >= 0) {
          for (let i = Math.min(a, b); i <= Math.max(a, b); i++) selectedIds.add(state.items[i].id);
          return { ...state, selectedIds };
        }
      }
      if (selectedIds.has(action.id)) selectedIds.delete(action.id);
      else selectedIds.add(action.id);
      return { ...state, selectedIds, anchor: action.id };
    }
    case 'move': {
      if (action.id === action.target) return state;
      const items = [...state.items];
      const from = items.findIndex((i) => i.id === action.id);
      if (from < 0) return state;
      const [moved] = items.splice(from, 1);
      const target = items.findIndex((i) => i.id === action.target);
      if (target < 0) return state;
      items.splice(target + Number(action.after), 0, moved);
      return { ...state, items };
    }
    case 'sort': {
      const nameOrder = action.order === 'name'
        ? new Intl.Collator('zh-CN', { numeric: true, sensitivity: 'base' })
        : null;
      return {
        ...state,
        items: [...state.items].sort((a, b) => {
          if (nameOrder) return nameOrder.compare(a.name, b.name);
          if (action.order === 'size') return b.size - a.size;
          return b.addedAt - a.addedAt;
        }),
      };
    }
  }
}
