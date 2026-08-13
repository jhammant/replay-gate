/**
 * The label printer, before the fix.
 *
 * Nursery labels are printed on four-line stock. Anything past the fourth line
 * is simply not on the label the customer takes home.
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

const WIDTH = 30; // characters that fit across the stock
const CARE_MAX = 90; // care text longer than this is cut short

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

/** The care instructions as they will actually appear on the label. */
export function careTag(order: Order): string {
  return order.care.length > CARE_MAX ? `${order.care.slice(0, CARE_MAX - 1)}…` : order.care;
}

export function layout(order: Order): Label {
  const rows = [
    ...wrapTo(order.common, WIDTH),
    ...wrapTo(order.latin, WIDTH),
    ...wrapTo(careTag(order), WIDTH),
    ...wrapTo(order.pot, WIDTH),
  ];
  return { lines: rows.length, text: rows.join('\n') };
}
