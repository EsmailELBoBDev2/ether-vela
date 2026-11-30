/** Shared appearance for the skin row and screen block pager arrows. */
export const pagerArrowSymbol = 'forward-chevron';
export const pagerArrowIconSize = 22;

export const pagerArrowStyle = (direction: -1 | 1) => ({
  position: 'absolute',
  ...(direction < 0 ? { left: 'max(8px, 1.2vw)' } : { right: 'max(8px, 1.2vw)' }),
  'z-index': '12',
  display: 'flex',
  width: '42px',
  height: '58px',
  'align-items': 'center',
  'justify-content': 'center',
  'border-radius': '999px',
  'background-color': 'color-mix(in srgb, $ui.page 82%, transparent)',
  'box-shadow': '0px 8px 24px $ui.shadow',
  color: '$ui.ink',
});

export const pagerArrowHover = { scale: '1.08', 'background-color': '$ui.raised' };
