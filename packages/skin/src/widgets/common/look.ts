// The look of the foundation's own surfaces (Connect a server, the server list): style rows
// written as documents write them, with `$ui.<name>` read from the active document's `ui` block,
// translated by the same style matrix as document nodes. Every document's look reaches these
// surfaces through its `ui` values, as it reaches the Vela base's routes.
import { useContext, useMemo } from 'react';
import { Platform, useWindowDimensions, type TextStyle, type ViewStyle } from 'react-native';
import { sheetScale, sheetViewport, tvCanvasPx } from '../../tv-scale';
import { resolveUi, uiValue } from '../../resolve/ui';
import type { UiTokens } from '../../resolve/ui-defaults';
import { animation } from '../../motion';
import { AppViewportContext, measure, useHost, useOptionalHost } from '../../host';
import { boxStyle, fontSizeOf, textStyle, type Css } from '../../translate';

export interface Look {
  ui: UiTokens;
  still: boolean;
  box(rows: Css): ViewStyle;
  /** A box's style and the effects drawn beside it (a native backdrop blur). */
  layer(rows: Css): { style: ViewStyle; blur?: number };
  /** Text rows over the document's sans face in its ink. */
  text(rows: Css): TextStyle;
  /** A raw geometry length authored on the 1080-point TV canvas, in this screen's points.
   * On a TV it scales with the canvas (the player look's `Platform.isTV` test); elsewhere
   * it is the number itself, so phone and web are unchanged. Text from `text()` already
   * scales through the document measure and must not go through this. */
  px(n: number): number;
  /** A length authored in fixed host points. */
  sheetPx(n: number): number;
  sheetScale: number;
  /** A motion preset of the document (the Vela base's `velaEnter60`, `velaPulse0`, …) as an
   * animation style for an Animated view; under reduced motion its still alternative, or none. */
  motion(name: string, index?: number, stagger?: { step: number; cap: number }): ViewStyle;
}

const ROOT_FONT = 16;

export function useLook(units: 'document' | 'sheet' = 'document'): Look {
  const host = useHost();
  return useLookFor(host.doc, host.viewport, host.env.still, units);
}

/** Text fields on app-owned pages can open the keyboard outside a skin route. */
export function useKeyboardLook(): Look {
  const host = useOptionalHost();
  const appViewport = useContext(AppViewportContext);
  const { width, height } = useWindowDimensions();
  const viewport = useMemo(() => ({ width, height, insets: { top: 0, right: 0, bottom: 0, left: 0 } }), [width, height]);
  const keyboardViewport = appViewport?.tvInterfaceSize === undefined ? viewport : appViewport;
  return useLookFor(host?.doc, appViewport?.tvInterfaceSize !== undefined ? keyboardViewport : host?.viewport ?? keyboardViewport, host?.env.still ?? false, 'sheet');
}

function useLookFor(doc: ReturnType<typeof useHost>['doc'] | undefined, viewport: ReturnType<typeof useHost>['viewport'], still: boolean, units: 'document' | 'sheet'): Look {
  return useMemo(() => {
    const ui = resolveUi(doc?.document.ui);
    const tokens = (rows: Css): Css =>
      Object.fromEntries(
        Object.entries(rows).map(([row, value]) => [
          row,
          value.replace(/\$ui\.([A-Za-z]+)/g, (_, name: string) => uiValue(ui, name)),
        ]),
      );
    const scale = sheetScale(viewport.height, viewport.tvInterfaceSize);
    const measuredViewport = units === 'sheet' ? sheetViewport(viewport) : viewport;
    const m = measure(measuredViewport, ROOT_FONT);
    return {
      ui,
      still,
      box: rows => boxStyle(tokens(rows), m).style as ViewStyle,
      layer: rows => {
        const { style, fx } = boxStyle(tokens(rows), m);
        return { style: style as ViewStyle, blur: fx.backdropBlur };
      },
      text: rows => {
        const filled = tokens({ 'font-family': '$ui.font', color: '$ui.ink', ...rows });
        const fontSize = fontSizeOf(filled['font-size'], ROOT_FONT, m);
        return textStyle(filled, measure(measuredViewport, fontSize)).style;
      },
      sheetScale: scale,
      sheetPx: n => n * scale,
      px: (n: number) => tvCanvasPx(n, viewport.height, Platform.isTV, viewport.tvInterfaceSize),
      motion: (name, index = 0, stagger) =>
        ((doc && animation(doc.motion[name], doc.keyframes, still, index, stagger)) ?? {}) as ViewStyle,
    };
  }, [doc, viewport, still, units]);
}
