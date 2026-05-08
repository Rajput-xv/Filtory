(function () {
  const Filtory = (globalThis.Filtory = globalThis.Filtory || {});

  function equal(a, b) {
    if (a === b) return true;
    if (a == null || b == null) return false;
    if (Array.isArray(a) && Array.isArray(b)) {
      if (a.length !== b.length) return false;
      const sa = [...a].map(String).sort();
      const sb = [...b].map(String).sort();
      return sa.every((v, i) => v === sb[i]);
    }
    return String(a) === String(b);
  }

  function diffFilters(prev, next) {
    prev = prev || {};
    next = next || {};
    const added = {}, removed = {}, changed = {}, same = {};
    const keys = new Set([...Object.keys(prev), ...Object.keys(next)]);
    for (const k of keys) {
      const a = prev[k], b = next[k];
      if (a === undefined && b !== undefined) added[k] = b;
      else if (a !== undefined && b === undefined) removed[k] = a;
      else if (!equal(a, b)) changed[k] = { from: a, to: b };
      else same[k] = a;
    }
    return { added, removed, changed, same };
  }

  function isEmpty(d) {
    return (
      Object.keys(d.added).length === 0 &&
      Object.keys(d.removed).length === 0 &&
      Object.keys(d.changed).length === 0
    );
  }

  function summary(d) {
    return {
      added: Object.keys(d.added).length,
      removed: Object.keys(d.removed).length,
      changed: Object.keys(d.changed).length,
      same: Object.keys(d.same).length
    };
  }

  Filtory.diff = { diffFilters, equal, isEmpty, summary };
})();
