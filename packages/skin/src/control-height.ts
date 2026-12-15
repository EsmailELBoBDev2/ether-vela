/** A control's normal height is its minimum. Its text and vertical padding set the rest. */
export function controlHeight(height: number, paddingVertical = 5) {
  return { minHeight: height, paddingVertical };
}

export function controlHeightRows(height: string, padding = '5px') {
  return { 'min-height': height, 'padding-top': padding, 'padding-bottom': padding };
}

/** Icon-only actions keep their circle even when the pill they inherit can grow for text. */
export function actionCircleRows(size: number) {
  const edge = `${size}px`;
  return {
    width: edge, height: edge, 'min-width': edge, 'min-height': edge,
    'border-radius': '9999px', 'flex-shrink': '0', 'align-self': 'center',
    padding: '0px', 'padding-top': '0px', 'padding-bottom': '0px',
    'padding-left': '0px', 'padding-right': '0px',
  };
}
