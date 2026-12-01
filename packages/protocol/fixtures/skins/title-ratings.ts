import type { Node, Style } from '../../skin';

const RATING_SYMBOLS = [
  'rating-tomato',
  'rating-splat',
  'rating-certified',
  'rating-popcorn',
  'rating-popcorn-spilled',
  'rating-imdb',
  'rating-metacritic-green',
  'rating-metacritic-yellow',
  'rating-metacritic-red',
  'rating-letterboxd',
  'rating-tmdb',
] as const;

/** Keep each source mark and its large tabular value together when the ratings row wraps. */
export function titleRatings(color = '$ui.ink', extra?: { style?: Style; small?: Style }): Node {
  const tv = [{ test: 'env.tv' }];
  return {
    type: 'box',
    testId: 'title-ratings',
    when: [{ test: 'detail.hasRatings' }],
    style: {
      display: 'flex',
      'flex-direction': 'row',
      'flex-wrap': 'wrap',
      'align-items': 'center',
      'row-gap': '10px',
      'column-gap': '$ui.ratingGap',
      color,
      ...extra?.style,
    },
    small: {
      'row-gap': '8px',
      'column-gap': '$ui.ratingGapSmall',
      ...extra?.small,
    },
    states: [{
      when: tv,
      style: {
        'row-gap': '12px',
        'column-gap': '$ui.ratingGapTv',
      },
    }],
    children: [{
      type: 'repeat',
      over: 'detail.ratings',
      item: {
        type: 'box',
        style: {
          display: 'flex',
          'flex-direction': 'row',
          'align-items': 'center',
          'flex-shrink': '0',
          gap: '7px',
        },
        small: { gap: '5px' },
        states: [{ when: tv, style: { gap: '9px' } }],
        children: [
          ...RATING_SYMBOLS.map((symbol): Node => ({
            type: 'icon',
            symbol,
            when: [{ test: 'rating.icon', is: 'eq', value: symbol }],
            a11y: { hidden: true },
            style: { height: '$ui.ratingIcon', 'flex-shrink': '0' },
            small: { height: '$ui.ratingIconSmall' },
            states: [{ when: tv, style: { height: '$ui.ratingIconTv' } }],
          })),
          {
            type: 'text',
            text: '{rating.display}',
            label: '{rating.accessibleLabel}',
            style: {
              'font-size': '$ui.ratingFontSize',
              'font-weight': '600',
              'line-height': '1.15',
              'font-variant-numeric': 'tabular-nums',
              'white-space': 'nowrap',
            },
            small: { 'font-size': '$ui.ratingFontSizeSmall' },
            states: [{ when: tv, style: { 'font-size': '$ui.ratingFontSizeTv' } }],
          },
        ],
      },
    }],
  };
}
