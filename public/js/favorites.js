const KEY = 'mh-favorites';

export function createFavorites(storage) {
  let values = new Set(), blocked = false, lastRaw = Symbol('initial');
  function sync() {
    try {
      const raw = storage.getItem(KEY);
      if (raw === lastRaw) return;
      const saved = raw === null ? [] : JSON.parse(raw);
      if (!Array.isArray(saved) || saved.some(value => typeof value !== 'string')) throw new Error('invalid');
      values = new Set(saved);
      lastRaw = raw;
      blocked = false;
    } catch { blocked = true; }
  }
  sync();
  function persist(next) {
    // Never replace unrecognised persisted data to make a new version work.
    if (blocked) return {saved: false, message: 'Não foi possível ler as favoritas guardadas. A escolha vale apenas nesta visita; os dados anteriores foram preservados.'};
    try {
      const raw = JSON.stringify([...next]);
      storage.setItem(KEY, raw);
      lastRaw = raw;
      return {saved: true, message: 'Favoritas guardadas neste navegador. Pode removê-las a qualquer momento.'};
    } catch { return {saved: false, message: 'O navegador não permitiu guardar as favoritas. A escolha vale apenas nesta visita.'}; }
  }
  return {
    has: id => values.has(id),
    toggle(id) {
      sync();
      const next = new Set(values);
      next.has(id) ? next.delete(id) : next.add(id);
      const result = persist(next);
      values = next;
      return result;
    },
    clear() {
      sync();
      const result = persist(new Set());
      values.clear();
      if (result.saved) result.message = 'Favoritas removidas deste navegador.';
      if (blocked) result.message = 'As favoritas desta visita foram limpas. Os dados guardados que não podem ser lidos foram preservados para recuperação.';
      return result;
    },
    sync,
  };
}
