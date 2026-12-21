// Lazy loader for heavy world-generation JSON datasets (teams, players, coaches, esports-names).
// Node: reads synchronously via process.getBuiltinModule with runtime-constructed paths so Vite
// never statically analyzes or duplicates esports-names.json into dist/assets/.
// Browser: loads on demand via dynamic import().

let _teams = null;
let _players = null;
let _coaches = null;
let _esportsNames = null;
let _worldPromise = null;
let _namesPromise = null;
let _namesLoaded = false;

const IS_NODE = typeof process !== 'undefined' && !!process.versions?.node;

if (IS_NODE) {
  try {
    const fs = process.getBuiltinModule?.('node:fs');
    const path = process.getBuiltinModule?.('node:path');
    const url = process.getBuiltinModule?.('node:url');
    if (fs && path && url) {
      const dir = path.dirname(url.fileURLToPath(import.meta.url));
      const dataDir = path.resolve(dir, '..', 'data');
      const readJson = (...parts) => {
        const p = path.join(dataDir, ...parts);
        return fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : null;
      };
      _teams = readJson('lol-2026', 'teams.json');
      _players = readJson('lol-2026', 'players.json');
      _coaches = readJson('lol-2026', 'coaches.json');
      _esportsNames = readJson('esports-names.json');
      _namesLoaded = true;
    }
  } catch {}
}

export async function ensureWorldData() {
  if (_teams && _players && _coaches) {
    return { teams: _teams, players: _players, coaches: _coaches };
  }
  if (!_worldPromise) {
    _worldPromise = Promise.all([
      import('../data/lol-2026/teams.json'),
      import('../data/lol-2026/players.json'),
      import('../data/lol-2026/coaches.json'),
    ]).then(([t, p, c]) => {
      _teams = t.default ?? t;
      _players = p.default ?? p;
      _coaches = c.default ?? c;
      return { teams: _teams, players: _players, coaches: _coaches };
    });
  }
  return _worldPromise;
}

export async function ensureEsportsNames() {
  if (_namesLoaded) return _esportsNames;
  if (!_namesPromise) {
    _namesPromise = (async () => {
      try {
        if (typeof import.meta.glob === 'function') {
          const loaders = import.meta.glob('../data/esports-names.json');
          const load = Object.values(loaders)[0];
          if (load) {
            const mod = await load();
            _esportsNames = mod?.default ?? mod ?? null;
          }
        }
      } catch {
        _esportsNames = null;
      }
      _namesLoaded = true;
      return _esportsNames;
    })();
  }
  return _namesPromise;
}

export const getTeamsData = () => _teams;
export const getPlayersData = () => _players;
export const getCoachesData = () => _coaches;
export const getEsportsNames = () => _esportsNames;
