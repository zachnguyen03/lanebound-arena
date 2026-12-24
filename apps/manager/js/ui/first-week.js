// First-week tasks shown on Home. Progress lives in browser settings, not the save.
// Always assign a fresh object: settings start as a shallow copy of DEFAULT_SETTINGS.
export const TASKS = [
  { id: 'squad', label: 'Check your squad', href: '#/squad' },
  { id: 'training', label: 'Set training', href: '#/training' },
  { id: 'tactics', label: 'Choose a doctrine', href: '#/tactics' },
  { id: 'match', label: 'Play your first match', href: '#/home' },
];

export function restartFirstWeek(s) { s.firstWeek = { done: [], hidden: false }; }
export function startFirstWeek(s) { if (!s.firstWeek) restartFirstWeek(s); }

export function markTask(s, id) {
  const fw = s.firstWeek;
  if (!fw || fw.hidden || fw.done.includes(id) || !TASKS.some(t => t.id === id)) return false;
  s.firstWeek = { ...fw, done: [...fw.done, id] };
  return true;
}

export function dismissFirstWeek(s) { if (s.firstWeek) s.firstWeek = { ...s.firstWeek, hidden: true }; }

export function firstWeekStatus(s) {
  const fw = s.firstWeek;
  const next = fw && !fw.hidden && TASKS.find(t => !fw.done.includes(t.id));
  return next ? { done: TASKS.filter(t => fw.done.includes(t.id)).length, total: TASKS.length, next } : null;
}
