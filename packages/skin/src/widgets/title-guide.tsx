// Plugin title details (a parents guide, say) on the title page: a button beside the title's
// actions that opens the guide in a sheet. Nothing of the guide shows on the page itself. In the
// sheet each category is collapsed to its name and level, and notes a source marks as spoilers
// stay hidden until the viewer selects each one. Draws nothing when the title has no guide.
import { msg, type TitleGuide, type TitleGuideCategory, type TitleGuideItem } from '@vela/core';
import { useRef, useState, type ComponentRef, type Ref } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { FocusPressable } from '../focus';
import { useHost, type WidgetProps } from '../host';
import { useLook } from './common/look';
import { SheetModal } from './common/sheet-modal';
import { lastInput } from '../tv-focus';

function Spoiler({ item }: { item: TitleGuideItem }) {
  const look = useLook();
  const [shown, setShown] = useState(false);
  const [focused, setFocused] = useState(false);
  if (shown) return <Bullet text={item.text} />;
  return <FocusPressable accessibilityRole="button" accessibilityLabel={msg('detail.guideShowSpoiler')}
    onFocus={() => setFocused(true)} onBlur={() => setFocused(false)} onPress={() => setShown(true)}
    style={look.box({ 'align-self': 'flex-start', padding: '4px 10px', 'border-radius': '$ui.radiusControl',
      'background-color': focused ? '$ui.controlHover' : '$ui.control', border: `1px solid ${focused ? '$ui.accent' : '$ui.glassEdge'}` })}>
    <Text style={look.text({ color: '$ui.inkSecondary', 'font-size': '14px', 'font-style': 'italic' })}>
      {msg('detail.guideSpoilerHidden')}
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
  return <View style={{ gap: 8 }}>
    <FocusPressable ref={controlRef} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ expanded: open, disabled: !canOpen }}
      disabled={!canOpen} onFocus={() => setFocused(true)} onBlur={() => setFocused(false)} onPress={() => setOpen(value => !value)}
      style={look.box({ display: 'flex', 'flex-direction': 'row', 'align-items': 'center', gap: '10px', padding: '10px 12px',
        'border-radius': '$ui.radiusControl', 'background-color': focused ? '$ui.controlHover' : '$ui.control',
        border: `1px solid ${focused ? '$ui.accent' : '$ui.glassEdge'}` })}>
      <Text style={[{ flexGrow: 1, flexShrink: 1 }, look.text({ 'font-size': '16px', 'font-weight': '600' })]}>{category.name}</Text>
      {!!category.severity && <Text style={look.text({ color: '$ui.inkSecondary', 'font-size': '15px' })}>{category.severity}</Text>}
      {canOpen && <Text aria-hidden style={look.text({ color: '$ui.inkSecondary', 'font-size': '15px' })}>{open ? '▾' : '▸'}</Text>}
    </FocusPressable>
    {open && <View style={{ gap: 8, paddingLeft: 12, paddingRight: 12, paddingBottom: 4 }}>
      {category.items.map((item, index) => item.spoiler
        ? <Spoiler key={index} item={item} />
        : <Bullet key={index} text={item.text} />)}
    </View>}
  </View>;
}

function GuideSheet({ guide, open, onClose }: { guide: TitleGuide; open: boolean; onClose(): void }) {
  const look = useLook();
  const { small } = useHost().env;
  const entry = useRef<ComponentRef<typeof FocusPressable>>(null);
  const [closeFocused, setCloseFocused] = useState(false);
  const footer = [guide.source, guide.updatedAt ? msg('detail.guideUpdated', { when: guide.updatedAt }) : ''].filter(Boolean).join(' · ');
  return <SheetModal openedBy={lastInput()} open={open} dismissOnBackdrop scrim={look.ui.scrim} still={look.still} onRequestClose={onClose} initialFocus={entry}>
    <View pointerEvents="box-none" style={[StyleSheet.absoluteFill, { justifyContent: 'center', alignItems: 'center', padding: 16 }]}>
      <ScrollView testID="title-guide-sheet" accessibilityLabel={guide.title}
        style={{ flexGrow: 0, flexShrink: 1, maxHeight: '92%', width: 800, maxWidth: '100%', backgroundColor: look.ui.page, borderRadius: look.ui.radiusPanel }}
        contentContainerStyle={{ padding: small ? 12 : 20, gap: 8 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 4 }}>
          <Text accessibilityRole="header" style={[{ flexGrow: 1, flexShrink: 1 }, look.text({ 'font-size': small ? '22px' : '28px', 'font-weight': '700' })]}>{guide.title}</Text>
          <FocusPressable accessibilityRole="button" accessibilityLabel={msg('detail.guideClose')} onPress={onClose}
            onFocus={() => setCloseFocused(true)} onBlur={() => setCloseFocused(false)}
            style={look.box({ padding: '6px 14px', 'border-radius': '$ui.radiusControl',
              'background-color': closeFocused ? '$ui.controlHover' : '$ui.control', border: `1px solid ${closeFocused ? '$ui.accent' : '$ui.glassEdge'}` })}>
            <Text style={look.text({ 'font-size': '15px', 'font-weight': '600' })}>{msg('detail.guideClose')}</Text>
          </FocusPressable>
        </View>
        {!!guide.summary && <Text style={[{ paddingHorizontal: 4, paddingBottom: 4 }, look.text({ color: '$ui.inkSecondary', 'font-size': '15px', 'line-height': '1.5' })]}>{guide.summary}</Text>}
        {guide.categories.map((category, index) => <Category key={category.key} category={category} controlRef={index === 0 ? entry : undefined} />)}
        {!!footer && <Text style={[{ paddingHorizontal: 4, paddingTop: 4 }, look.text({ color: '$ui.inkSecondary', 'font-size': '13px' })]}>{footer}</Text>}
      </ScrollView>
    </View>
  </SheetModal>;
}

function GuideButton({ guide }: { guide: TitleGuide }) {
  const look = useLook();
  const { small } = useHost().env;
  const [open, setOpen] = useState(false);
  const [focused, setFocused] = useState(false);
  return <>
    <FocusPressable testID={`title-guide-${guide.key}`} accessibilityRole="button" accessibilityLabel={guide.title}
      accessibilityState={{ expanded: open }} onPress={() => setOpen(true)}
      onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
      style={look.box({ display: 'flex', 'flex-direction': 'row', 'align-items': 'center', 'justify-content': 'center',
        height: small ? '44px' : '58px', 'padding-left': small ? '14px' : '22px', 'padding-right': small ? '14px' : '22px',
        'border-radius': '$ui.radiusControl', 'background-color': focused ? '$ui.controlHover' : '$ui.control',
        border: `1px solid ${focused ? '$ui.accent' : '$ui.glassEdge'}`, 'flex-shrink': '0' })}>
      <Text numberOfLines={1} style={look.text({ 'font-size': '15px', 'font-weight': '600' })}>{guide.title}</Text>
    </FocusPressable>
    <GuideSheet guide={guide} open={open} onClose={() => setOpen(false)} />
  </>;
}

export function TitleGuideWidget(_props: WidgetProps) {
  const host = useHost();
  const guides = host.env.detail?.titleGuides ?? [];
  if (!guides.length) return null;
  return <View testID="title-guide" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
    {guides.map(guide => <GuideButton key={guide.key} guide={guide} />)}
  </View>;
}
