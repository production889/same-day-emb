/** Where a scrolling row of tabs should sit so the selected tab is centred, within the row's limits. */
export function centredScrollLeft(row: { clientWidth: number; scrollWidth: number }, tab: { offsetLeft: number; offsetWidth: number }): number {
  const wanted = tab.offsetLeft - (row.clientWidth - tab.offsetWidth) / 2;
  return Math.max(0, Math.min(wanted, row.scrollWidth - row.clientWidth));
}

/** Which edges of a scrolling row hide more tabs, so a fade can say "there is more this way". */
export function hiddenEdges(row: { scrollLeft: number; scrollWidth: number; clientWidth: number }): { start: boolean; end: boolean } {
  const slack = 2;
  return {
    start: row.scrollLeft > slack,
    end: row.scrollLeft + row.clientWidth < row.scrollWidth - slack,
  };
}
