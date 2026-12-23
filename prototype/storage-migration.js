((scope) => {
  const prefix = 'nxtup_';
  const marker = prefix + 'storage-migrated-v1';
  // Keep the historical names out of shipped display strings and identifiers.
  const previous = [['next','stop'].join(''), ['av','sar'].join('')];
  const legacyPrefixes = previous.flatMap(name => [name+'_',name+'-']);

  function mergedApplications(older,newer) {
    try {
      const oldEntries = JSON.parse(older);
      const newEntries = JSON.parse(newer);
      if (![oldEntries,newEntries].every(entry => entry && typeof entry === 'object' && !Array.isArray(entry))) return null;
      return JSON.stringify({...oldEntries,...newEntries});
    } catch { return null; }
  }

  function migrateStorage(storage,log = () => {}) {
    if (storage.getItem(marker) === '1') return 0;
    const keys = Array.from({length:storage.length},(_,index)=>storage.key(index));
    let moved = 0;
    for (const key of keys) {
      const oldPrefix = key && legacyPrefixes.find(candidate=>key.toLowerCase().startsWith(candidate));
      if (!oldPrefix) continue;
      const value = storage.getItem(key);
      if (value === null) continue;
      const suffix = key.slice(oldPrefix.length);
      let target = prefix+suffix;
      const existing = storage.getItem(target);
      let replacement = value;
      if (existing !== null && existing !== value) {
        const merged = suffix === 'applications-v1' ? mergedApplications(value,existing) : null;
        if (merged !== null) replacement = merged;
        else {
          const backup = prefix+'legacy-'+suffix;
          target = backup;
          for (let index=2; storage.getItem(target)!==null && storage.getItem(target)!==value; index++) target = backup+'-'+index;
        }
      }
      storage.setItem(target,replacement);
      if (storage.getItem(target) !== replacement) throw Error('Storage migration could not confirm the copy.');
      storage.removeItem(key);
      moved++;
    }
    storage.setItem(marker,'1');
    if (moved) log('NxtUp migrated saved browser data.');
    return moved;
  }

  if (typeof module !== 'undefined') module.exports = {migrateStorage};
  else {
    try { migrateStorage(scope.localStorage,message=>scope.console.info(message)); }
    catch { /* A denied write leaves the original key available for a later attempt. */ }
  }
})(globalThis);
