// The full slot budget keeps standing tiles stationary as the drawn tile appears.
export function getHandLayout(width: number, height: number, slots: number, trayWidth: number) {
  const compact = width <= 600;
  const trayAbove = compact || (trayWidth > 0 && trayWidth + slots * 30 + 64 > width);
  const reserved = trayAbove || trayWidth === 0 ? 0 : trayWidth + 36;
  const cols = compact ? Math.min(9, slots) : slots;
  const rows = Math.ceil(slots / cols);
  const gap = compact ? 2 : 1.5;
  const drawnGap = compact ? 5 : 10;
  const available = width - reserved - 16;
  const tileW = Math.min(54, Math.max(8, Math.floor((available - drawnGap - 4 - (cols - 1) * gap) / cols)));
  const tileH = Math.round(tileW * 1.38);
  const rowStep = tileH + 20;
  const fullWidth = cols * tileW + (cols - 1) * gap + drawnGap;
  const x = (width - reserved - fullWidth) / 2;
  const topY = height - 15 - tileH - (rows - 1) * rowStep;
  return {
    rows, tileW, tileH, topY, trayAbove,
    position(index: number, drawn = false) {
      return {
        x: x + (index % cols) * (tileW + gap) + (drawn ? drawnGap : 0),
        y: topY + Math.floor(index / cols) * rowStep,
      };
    },
  };
}
