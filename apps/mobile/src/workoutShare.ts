const line = (value: string) => value.replace(/[\r\n\u2028\u2029]+/g, ' ').trim();

export function workoutMessage(name: string, moves: string[], summary = '', details?: (move: string) => string[]) {
  return ['Forma • ' + line(name), line(summary), ...moves.flatMap(move => [
    '◆ ' + line(move), ...(details?.(move) ?? []).map(value => '   · ' + line(value))
  ])].filter(Boolean).join('\n');
}

export function readWorkout(text: string) {
  const [header, ...lines] = text.trim().split(/\r?\n/);
  const name = header.startsWith('Forma • ') ? header.slice(8).trim() : '';
  const moves = [...new Set(lines.filter(value => value.trim().startsWith('◆ '))
    .map(value => value.trim().slice(2).trim()))];
  if (!name || name.length > 96 || moves.length < 1 || moves.length > 100 ||
      moves.some(move => !move || move.length > 96)) return null;
  return { name, moves };
}
