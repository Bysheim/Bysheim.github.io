export interface CalendarLayout {
  columns: number;
  spans: number[];
}

export function calendarLayout(count: number, width: number, minCellSize: number, gap: number): CalendarLayout {
  if (count <= 0) return { columns: 1, spans: [] };
  let columns = Math.max(1, Math.min(count, Math.floor((width + gap) / (minCellSize + gap))));
  while (Math.ceil(count / columns) * Math.ceil(columns / 2) > count) columns--;

  const rows = Math.ceil(count / columns);
  const spans: number[] = [];
  let remaining = count;
  for (let row = 0; row < rows; row++) {
    const remainingRows = rows - row - 1;
    const items = Math.min(columns, remaining - remainingRows * Math.ceil(columns / 2));
    const wideItems = columns - items;
    for (let index = 0; index < items; index++) spans.push(index < wideItems ? 2 : 1);
    remaining -= items;
  }
  return { columns, spans };
}