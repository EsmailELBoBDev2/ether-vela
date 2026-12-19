import { dateText, localeContext, msg, type TitleGuide, type TitleGuideCategory, type TitleGuideItem } from '@vela/core';
import { useRef, useState, type ComponentRef, type Ref } from 'react';
import { Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { FocusPressable } from '../focus';
import { useHost, type WidgetProps } from '../host';
import { useLook } from './common/look';
import { SheetModal, useSheetEntryFocus } from './common/sheet-modal';
import { lastInput } from '../tv-focus';

const webGuideStop = Platform.OS === 'web' ? { dataSet: { guideStop: 'true' } } : {};

function Spoiler({ item }: { item: TitleGuideItem }) {
  const look = useLook();
  const [shown, setShown] = useState(false);
  const [focused, setFocused] = useState(false);
  const entry = useSheetEntryFocus(false);
  return <FocusPressable accessibilityRole="button" accessibilityLabel={shown ? item.text : msg('detail.guideShowSpoiler')}
    focusable={entry.focusable} accessibilityState={{ expanded: shown }} {...webGuideStop}
    onFocus={() => setFocused(true)} onBlur={() => setFocused(false)} onPress={() => setShown(value => !value)}
    style={look.box({ 'align-self': 'stretch', padding: '4px 10px', 'border-radius': '$ui.radiusControl',
      'background-color': focused ? '$ui.controlHover' : '$ui.control', border: `1px solid ${focused ? '$ui.accent' : '$ui.glassEdge'}` })}>
    <Text style={look.text({ color: '$ui.inkSecondary', 'font-size': '14px', 'font-style': 'italic' })}>
      {shown ? item.text : msg('detail.guideSpoilerHidden')}
    </Text>
  </FocusPressable>;
}

function Bullet({ text }: { text: string }) {
  const look = useLook();
  return <View style={{ flexDirection: 'row', gap: 8 }}>
    <Text style={look.text({ color: '$ui.inkSecondary', 'font-size': '15px', 'line-height': '1.5' })}>•</Text>
    <Text style={[{ flexShrink: 1 }, look.text({ 'font-size': '15px', 'line-height': '1.5' })]}>{text}</Text>
  </View>;
}

function Category({ category, controlRef }: { category: TitleGuideCategory; controlRef?: Ref<ComponentRef<typeof FocusPressable>> }) {
  const look = useLook();
  const [open, setOpen] = useState(false);
  const [focused, setFocused] = useState(false);
  const label = category.severity ? msg('detail.labelledFact', { label: category.name, value: category.severity }) : category.name;
  const canOpen = category.items.length > 0;
  const entry = useSheetEntryFocus(!!controlRef);
  return <View style={{ gap: 8 }}>
    <FocusPressable ref={controlRef} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ expanded: open, disabled: !canOpen }}
      {...(canOpen ? webGuideStop : {})} focusable={entry.focusable}
      disabled={!canOpen} onFocus={() => { setFocused(true); entry.onEntryFocus?.(); }} onBlur={() => setFocused(false)} onPress={() => setOpen(value => !value)}
      style={look.box({ display: 'flex', 'flex-direction': 'row', 'align-items': 'center', gap: '10px', padding: '10px 12px',
        'border-radius': '$ui.radiusControl', 'background-color': focused ? '$ui.controlHover' : '$ui.control',
        border: `1px solid ${focused ? '$ui.accent' : '$ui.glassEdge'}` })}>
      <Text style={[{ flexGrow: 1, flexShrink: 1 }, look.text({ 'font-size': '16px', 'font-weight': '600' })]}>{category.name}</Text>
      {!!category.severity && <Text style={look.text({ color: '$ui.inkSecondary', 'font-size': '15px' })}>{category.severity}</Text>}
      {canOpen && <Text aria-hidden style={look.text({ color: '$ui.inkSecondary', 'font-size': '15px' })}>{open ? '▾' : '▸'}</Text>}
    </FocusPressable>
    {open && <View style={{ gap: 8, paddingBottom: 4 }}>
      {category.items.map((item, index) => item.spoiler
        ? <Spoiler key={JSON.stringify([index, item.text])} item={item} />
        : <Bullet key={index} text={item.text} />)}
    </View>}
  </View>;
}

const guideTrigger = 'title-guide-action';

function guideUpdated(value: string) {
  // Plugins may also supply an opaque label.
  const timestamp = /^\d{4}-\d{2}-\d{2}(?:T.*)?$/.test(value) ? Date.parse(value) : NaN;
  const { formatLocale, timeZone } = localeContext();
  const when = Number.isFinite(timestamp)
    ? dateText(formatLocale, { dateStyle: 'medium', timeZone: value.length === 10 ? 'UTC' : timeZone }, timestamp, 'day')
    : value;
  return msg('detail.guideUpdated', { when });
}

function moveGuideFocus(event: KeyboardEvent) {
  if (event.defaultPrevented || (event.key !== 'ArrowDown' && event.key !== 'ArrowUp')) return;
  const active = event.target as HTMLElement;
  const sheet = active.closest('[data-testid="title-guide-sheet"]');
  if (!sheet) return;
  const stops = Array.from(sheet.querySelectorAll<HTMLElement>('[data-guide-stop]'));
  const index = stops.indexOf(active);
  if (index < 0) return;
  event.preventDefault();
  event.stopPropagation();
  stops[index + (event.key === 'ArrowDown' ? 1 : -1)]?.focus();
}

function GuideSection({ guide, initial, entry }: { guide: TitleGuide; initial: number; entry: Ref<ComponentRef<typeof FocusPressable>> }) {
  const look = useLook();
  const { small } = useHost().env;
  const footer = [guide.source, guide.updatedAt && guideUpdated(guide.updatedAt)].filter(Boolean).join(' · ');
  return <View style={{ gap: 8 }}>
    <Text accessibilityRole="header" style={look.text({ 'font-size': small ? '22px' : '28px', 'font-weight': '700' })}>{guide.title}</Text>
    {!!guide.summary && <Text style={look.text({ color: '$ui.inkSecondary', 'font-size': '15px', 'line-height': '1.5' })}>{guide.summary}</Text>}
    {guide.categories.map((category, index) => <Category key={JSON.stringify([category.key, category.name, index])}
      category={category} controlRef={index === initial ? entry : undefined} />)}
    {!!footer && <Text style={look.text({ color: '$ui.inkSecondary', 'font-size': '13px' })}>{footer}</Text>}
  </View>;
}

function GuideClose({ onClose, target, controlRef }: { onClose(): void; target: boolean; controlRef: Ref<ComponentRef<typeof FocusPressable>> }) {
  const look = useLook();
  const [focused, setFocused] = useState(false);
  const entry = useSheetEntryFocus(target);
  return <FocusPressable ref={target ? controlRef : undefined} accessibilityRole="button" accessibilityLabel={msg('ui.close')}
    onPress={onClose} {...webGuideStop} focusable={entry.focusable}
    onFocus={() => { setFocused(true); entry.onEntryFocus?.(); }} onBlur={() => setFocused(false)}
    style={look.box({ padding: '6px 14px', 'border-radius': '$ui.radiusControl',
      'background-color': focused ? '$ui.controlHover' : '$ui.control', border: `1px solid ${focused ? '$ui.accent' : '$ui.glassEdge'}` })}>
    <Text style={look.text({ 'font-size': '15px', 'font-weight': '600' })}>{msg('ui.close')}</Text>
  </FocusPressable>;
}

function GuideSheet({ guides, open, onClose }: { guides: TitleGuide[]; open: boolean; onClose(): void }) {
  const look = useLook();
  const { small } = useHost().env;
  const entry = useRef<ComponentRef<typeof FocusPressable>>(null);
  const first = guides.findIndex(guide => guide.categories.some(category => category.items.length > 0));
  return <SheetModal label={msg('detail.pluginDetails')} openedBy={lastInput()} open={open} dismissOnBackdrop
    scrim={look.ui.scrim} still={look.still} onRequestClose={onClose} initialFocus={entry} returnFocus={guideTrigger}>
    <View pointerEvents="box-none" style={[StyleSheet.absoluteFill, { justifyContent: 'center', alignItems: 'center', padding: look.px(16) }]}>
      <ScrollView testID="title-guide-sheet"
        ref={view => {
          if (Platform.OS !== 'web' || !view) return;
          const node = view.getScrollableNode() as unknown as HTMLElement;
          node.addEventListener('keydown', moveGuideFocus);
          return () => node.removeEventListener('keydown', moveGuideFocus);
        }}
        style={{ flexGrow: 0, flexShrink: 1, maxHeight: '92%', width: look.px(800), maxWidth: '100%', backgroundColor: look.ui.page, borderRadius: look.px(look.ui.radiusPanel) }}
        contentContainerStyle={{ padding: small ? 12 : look.px(20), gap: look.px(16) }}>
        <GuideClose target={first === -1} controlRef={entry} onClose={onClose} />
        {guides.map((guide, index) => <GuideSection key={JSON.stringify([guide.key, guide.title, index])}
          guide={guide} initial={index === first ? guide.categories.findIndex(category => category.items.length > 0) : -1} entry={entry} />)}
      </ScrollView>
    </View>
  </SheetModal>;
}

function GuideButton({ guides }: { guides: TitleGuide[] }) {
  const look = useLook();
  const { small } = useHost().env;
  const [open, setOpen] = useState(false);
  const [focused, setFocused] = useState(false);
  return <>
    <FocusPressable testID={guideTrigger} accessibilityRole="button" accessibilityLabel={msg('detail.pluginDetails')}
      accessibilityState={{ expanded: open }} onPress={() => setOpen(true)}
      onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
      style={look.box({ display: 'flex', 'flex-direction': 'row', 'align-items': 'center', 'justify-content': 'center',
        height: small ? '44px' : '58px', 'padding-left': small ? '14px' : '22px', 'padding-right': small ? '14px' : '22px',
        'border-radius': '$ui.radiusControl', 'background-color': focused ? '$ui.controlHover' : '$ui.control',
        border: `1px solid ${focused ? '$ui.accent' : '$ui.glassEdge'}`, 'flex-shrink': '0' })}>
      <Text numberOfLines={1} style={look.text({ 'font-size': '15px', 'font-weight': '600' })}>{msg('detail.pluginDetails')}</Text>
    </FocusPressable>
    <GuideSheet guides={guides} open={open} onClose={() => setOpen(false)} />
  </>;
}

export function TitleGuideWidget(_props: WidgetProps) {
  const { detail } = useHost().env;
  const guides = detail?.titleGuides;
  if (!guides?.length) return null;
  return <GuideButton key={detail?.title[0]?.id} guides={guides} />;
}
