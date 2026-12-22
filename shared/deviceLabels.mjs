export const labelWidths = [40, 50, 60];
export const labelHeight = 30;
export const safetyMm = 2;
export const dotsPerMm = 24;
export const defaultCalibration = Object.freeze({ scale: 100, offsetX: 0, offsetY: 0 });

// Optional compensation for bottom/right clipping on the portable roll.
export const portableCalibration = Object.freeze({ scale: 96, offsetX: -0.6, offsetY: -0.9 });

// The artwork already contains at least 1 mm of clear space inside its original
// frame on each edge. Only that known whitespace can enter the safety margin.
const insetMm = 1;
export function labelGeometry(width, calibration = defaultCalibration) {
  if (!labelWidths.includes(width)) throw new RangeError('Invalid sticker width');
  const { scale, offsetX, offsetY } = calibration ?? {};
  if (
    !Number.isFinite(scale) ||
    scale < 70 ||
    scale > 100 ||
    !Number.isFinite(offsetX) ||
    !Number.isFinite(offsetY)
  ) {
    throw new RangeError('Invalid calibration');
  }
  const fit = Math.min((width - 2 * safetyMm) / width, (labelHeight - 2 * safetyMm) / labelHeight);
  const ratio = (fit * scale) / 100;
  const limit = (size) => Math.floor(10 * ((size - (size - 2 * insetMm) * ratio) / 2 - safetyMm)) / 10;
  const maxX = limit(width),
    maxY = limit(labelHeight);
  const clamp = (v, max) => Math.min(max, Math.max(-max, v));
  const x = clamp(offsetX, maxX),
    y = clamp(offsetY, maxY);
  const pageWidth = width * dotsPerMm,
    pageHeight = labelHeight * dotsPerMm;
  const artWidth = Math.round(pageWidth * ratio),
    artHeight = Math.round(pageHeight * ratio);
  return {
    maxX,
    maxY,
    calibration: { scale, offsetX: x, offsetY: y },
    pageWidth,
    pageHeight,
    artWidth,
    artHeight,
    ratio,
    left: Math.round((pageWidth - artWidth) / 2 + x * dotsPerMm),
    top: Math.round((pageHeight - artHeight) / 2 + y * dotsPerMm),
    inset: Math.ceil(insetMm * dotsPerMm * ratio),
  };
}
