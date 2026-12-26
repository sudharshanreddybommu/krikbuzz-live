export function getBallBadgeClasses(outcome) {
  const val = String(outcome || '');
  if (val === 'W') return 'bg-rose-500 text-white border-rose-400 shadow-sm shadow-rose-500/30';
  if (val === '6') return 'bg-emerald-500 text-slate-950 border-emerald-400 font-bold shadow-sm shadow-emerald-500/30';
  if (val === '4') return 'bg-sky-500 text-slate-950 border-sky-400 font-bold shadow-sm shadow-sky-500/30';
  if (val.startsWith('WD') || val.startsWith('NB'))
    return 'bg-amber-500/20 text-amber-300 border-amber-500/40 font-semibold';
  if (val === '0') return 'bg-slate-800 text-slate-400 border-slate-700';
  return 'bg-slate-700/80 text-slate-100 border-slate-600 font-semibold';
}

export function getStatusLabel(status) {
  switch (status) {
    case 'live':
      return { text: 'LIVE', cls: 'bg-rose-500/15 text-rose-400 border-rose-500/30' };
    case 'innings_break':
      return { text: 'INNINGS BREAK', cls: 'bg-amber-500/15 text-amber-300 border-amber-500/30' };
    case 'completed':
      return { text: 'COMPLETED', cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' };
    default:
      return { text: String(status || 'UPCOMING').toUpperCase(), cls: 'bg-slate-700/40 text-slate-300 border-slate-600' };
  }
}
