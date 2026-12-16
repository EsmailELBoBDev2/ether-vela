import { expect, test } from 'bun:test';
import broadcast from '@vela/protocol/fixtures/skins/broadcast/document';
import { cinematicDoc } from '@vela/protocol/fixtures/skins/cinematic';
import index from '@vela/protocol/fixtures/skins/index/document';
import hubline from '@vela/protocol/fixtures/skins/hubline/document';
import gallery from '@vela/protocol/fixtures/skins/gallery/document';
import jellytwin from '@vela/protocol/fixtures/skins/jellytwin/document';
import kids from '@vela/protocol/fixtures/skins/kids/document';
import latenight from '@vela/protocol/fixtures/skins/latenight/document';
import lounge from '@vela/protocol/fixtures/skins/lounge/document';
import marquee from '@vela/protocol/fixtures/skins/marquee/document';
import mochi from '@vela/protocol/fixtures/skins/mochi/document';
import { resolveUi, withUi } from '../src/resolve/ui';
import { tabFocusRing } from '../src/resolve/vela-base/look';
import { playerContrast } from '../src/widgets/player/palette';

for (const skin of [broadcast, cinematicDoc, index, hubline, jellytwin, kids, latenight, lounge, marquee, mochi, gallery]) {
  test(`${skin.name}'s tab focus ring contrasts at least 3:1 against the page`, () => {
    const ui = resolveUi(skin.ui);
    const ring = withUi(tabFocusRing(ui), ui);
    const outer = ring.split('0px 0px 0px 4px ')[1]!;
    expect(playerContrast(outer, ui.page)).toBeGreaterThanOrEqual(3);
  });
}

test('a translucent accent that blends into the page gives way to a contrasting ring', () => {
  expect(tabFocusRing({ page: '#eeeeee', accent: '#00000010' })).toEndWith('#000000');
  expect(tabFocusRing({ page: '#111111', accent: '#ffffff10' })).toEndWith('#ffffff');
  expect(tabFocusRing({ page: '#111111', accent: '#ffd664' })).toEndWith('$ui.accent');
});
