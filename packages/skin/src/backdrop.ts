interface Size { width: number; height: number }

/** A cover crop magnifies the source along whichever axis needs the most enlargement. */
export function needsBackdropTreatment(source: Size, frame: Size): boolean {
  return source.width > 0 && source.height > 0 && frame.width > 0 && frame.height > 0
    && Math.max(frame.width / source.width, frame.height / source.height) >= 2;
}
