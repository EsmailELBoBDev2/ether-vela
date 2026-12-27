// Phones: every channel with what is on now and next, one tap from watching. Scrolled deep, Back
// to top (and on iOS a status-bar tap) returns to the first channel.
import { useImperativeHandle, useLayoutEffect, useRef, useState, type Ref } from 'react';
import { FlatList, View } from 'react-native';
import Animated, { useAnimatedStyle, type SharedValue } from 'react-native-reanimated';
import { phonePreviewFolded } from './phone-layout';
import { guideClockChannel } from '@vela/core';
import { useGuideClockEpoch } from './clock';
import { BackToTop, PHONE_TOP_CLEARANCE } from './back-to-top';
import { deepInGuide } from './navigation';
import { msg, type GuideChannel } from '@vela/core';
import type { GuideLook } from './look';
import { Glyph, Line, LogoTile, Press, Progress } from './parts';

export function NowList({
  look,
  rows,
  onWatch,
  onVisible,
  handle,
  phone,
  still,
}: {
  look: GuideLook;
  rows: GuideChannel[];
  onWatch(channelId: string): void;
  onVisible(ids: string[]): void;
  handle?: Ref<{ toTop(): void }>;
  phone?: { previewReserve: SharedValue<number>; bottomInset: number; onFold(folded: boolean): void };
  still?: boolean;
}) {
  const list = useRef<FlatList<GuideChannel>>(null);
  const height = useRef(0);
  const [deep, setDeep] = useState(false);
  const [phoneDeep, setPhoneDeep] = useState(false);
  const phoneFolded = useRef(false);
  const offset = useRef(0);
  const bottomInset = phone?.bottomInset ?? 0;
  const reserve = phone?.previewReserve;
  const footer = useAnimatedStyle(() => ({
    height: (reserve?.value ?? 0) + (phoneDeep ? PHONE_TOP_CLEARANCE + bottomInset : 24),
  }));
  const onFold = phone?.onFold;
  useLayoutEffect(() => {
    const next = !!onFold && phonePreviewFolded(false, offset.current);
    phoneFolded.current = next;
    setPhoneDeep(next);
    onFold?.(next);
  }, [onFold]);
  const toTop = () => list.current?.scrollToOffset({ offset: 0, animated: !phone || !still });
  useImperativeHandle(handle, () => ({ toTop }));
  const latest = useRef({ rows, onVisible });
  latest.current = { rows, onVisible };
  const changed = useRef(({ viewableItems }: { viewableItems: { index?: number | null }[] }) => {
    const indexes = viewableItems.map(item => item.index).filter((i): i is number => typeof i === 'number');
    if (!indexes.length) return;
    const start = Math.max(0, Math.min(...indexes) - 6);
    latest.current.onVisible(latest.current.rows.slice(start, Math.max(...indexes) + 7).map(c => c.id));
  }).current;
  return (
    <View style={{ flex: 1, minHeight: 0 }}>
    <FlatList
      ref={list}
      data={rows}
      onLayout={event => { height.current = event.nativeEvent.layout.height; }}
      onScroll={event => {
        const y = event.nativeEvent.contentOffset.y;
        offset.current = y;
        if (phone) {
          const next = phonePreviewFolded(phoneFolded.current, y);
          if (next !== phoneFolded.current) {
            phoneFolded.current = next;
            setPhoneDeep(next);
            phone.onFold(next);
          }
          return;
        }
        const next = deepInGuide(y, height.current);
        setDeep(old => old === next ? old : next);
      }}
      scrollEventThrottle={phone ? 16 : 100}
      onViewableItemsChanged={changed}
      keyExtractor={c => c.id}
      style={{ flex: 1, minHeight: 0 }}
      contentContainerStyle={phone ? undefined : { paddingBottom: 24 }}
      ListFooterComponent={phone ? <Animated.View style={footer} /> : undefined}
      accessibilityLabel={msg('live.onNow')}
      renderItem={({ item }) => <NowRow look={look} channel={item} onWatch={onWatch} />}
    />
    {(phone ? phoneDeep : deep) ? <BackToTop look={look} phone={!!phone} onPress={toTop} /> : null}
    </View>
  );
}

function NowRow({
  look,
  channel,
  onWatch,
}: {
  look: GuideLook;
  channel: GuideChannel;
  onWatch(channelId: string): void;
}) {
  const c = guideClockChannel(channel, useGuideClockEpoch());
  const now = c.now || (!c.listingsLoaded ? '' : c.listed ? msg('live.nothingNow') : msg('live.noListings'));
  return (
    <Press
      label={msg('ui.watchChannel', { channel: c.name })}
      onPress={() => onWatch(c.id)}
      style={({ pressed, focused }) => ({
        flexDirection: 'row',
        gap: 14,
        alignItems: 'center',
        paddingVertical: 12,
        paddingHorizontal: 16,
        borderBottomWidth: 1,
        borderBottomColor: look.hairline,
        backgroundColor: pressed ? look.cell : 'transparent',
        boxShadow: focused ? `inset 0px 0px 0px 2px ${look.accent}` : undefined,
      })}
    >
      <LogoTile look={look} logo={c.logo} name={c.name} width={76} height={48} radius={10} size={15} />
      <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
        <View style={{ flexDirection: 'row', gap: 6, alignItems: 'center' }}>
          <Line look={look} size={12} color={look.inkQuiet} tabular>
            {c.number}
          </Line>
          <Line look={look} size={12} weight={600} color={look.inkSecondary} style={{ flexShrink: 1 }}>
            {c.name}
          </Line>
          {c.favorite ? <Glyph name="star-fill" size={9} color={look.accent} /> : null}
        </View>
        <Line look={look} size={16} weight={c.now ? 640 : 500} color={c.now ? look.ink : look.inkQuiet}>
          {now}
        </Line>
        {c.nowId ? (
          <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
            <Progress look={look} percent={c.nowProgress} height={2} flex={1} />
            <Line look={look} size={12} color={look.inkQuiet} tabular>
              {c.nowRemaining}
            </Line>
          </View>
        ) : null}
        {c.nextLabel ? (
          <Line look={look} size={12} color={look.inkQuiet}>
            {c.nextLabel}
          </Line>
        ) : null}
      </View>
    </Press>
  );
}
