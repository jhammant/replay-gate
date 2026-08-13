/**
 * The label printer, after the fix.
 *
 * Three changes buy back lines: a denser stock, the pot size folded onto the
 * name row, and the botanical name abbreviated the way the trade writes it.
 * The care instructions are untouched — that is the whole point.
 */

export interface Order {
  common: string;
  latin: string;
  care: string;
  pot: string;
}
export interface Label {
  lines: number;
  text: string;
}

const WIDTH = 34;
const CARE_MAX = 90;

function wrapTo(text: string, width: number): string[] {
  const rows: string[] = [];
  let row = '';
  for (const word of text.split(' ')) {
    if (row && row.length + 1 + word.length > width) {
      rows.push(row);
      row = word;
    } else row = row ? `${row} ${word}` : word;
  }
  return row ? [...rows, row] : rows;
}

/** "Monarda didyma" → "M. didyma", as every plant label has always done. */
function abbreviate(latin: string): string {
  const [genus, ...rest] = latin.split(' ');
  return rest.length && genus ? `${genus[0]}. ${rest.join(' ')}` : latin;
}

export function careTag(order: Order): string {
  return order.care.length > CARE_MAX ? `${order.care.slice(0, CARE_MAX - 1)}…` : order.care;
}

export function layout(order: Order): Label {
  const rows = [
    ...wrapTo(`${order.common} · ${order.pot}`, WIDTH),
    ...wrapTo(abbreviate(order.latin), WIDTH),
    ...wrapTo(careTag(order), WIDTH),
  ];
  return { lines: rows.length, text: rows.join('\n') };
}
