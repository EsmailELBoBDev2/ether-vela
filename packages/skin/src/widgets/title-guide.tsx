// Plugin title details (a parents guide, say) on the title page: one panel per plugin, each
// category collapsed to its name and level, and notes a source marks as spoilers hidden until
// the viewer chooses to show each one. Draws nothing when the title has no guide.
import { msg, type TitleGuide, type TitleGuideCategory, type TitleGuideItem } from '@vela/core';
import { useState } from 'react';
import { Text, View } from 'react-native';
import { FocusPressable } from '../focus';
import { useHost, type WidgetProps } from '../host';
import { useLook } from './common/look';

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

function Category({ category }: { category: TitleGuideCategory }) {
  const look = useLook();
  const [open, setOpen] = useState(false);
  const [focused, setFocused] = useState(false);
  const label = category.severity ? msg('detail.labelledFact', { label: category.name, value: category.severity }) : category.name;
  const canOpen = category.items.length > 0;
  return <View style={{ gap: 8 }}>
    <FocusPressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ expanded: open, disabled: !canOpen }}
      disabled={!canOpen} onFocus={() => setFocused(true)} onBlur={() => setFocused(false)} onPress={() => setOpen(value => !value)}
      style={look.box({ display: 'flex', 'flex-direction': 'row', 'align-items': 'center', gap: '10px', padding: '8px 12px',
        'border-radius': '$ui.radiusControl', 'background-color': focused ? '$ui.controlHover' : 'transparent',
        border: `1px solid ${focused ? '$ui.accent' : 'transparent'}` })}>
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

function Guide({ guide }: { guide: TitleGuide }) {
  const look = useLook();
  const footer = [guide.source, guide.updatedAt ? msg('detail.guideUpdated', { when: guide.updatedAt }) : ''].filter(Boolean).join(' · ');
  return <View accessibilityRole="summary" accessibilityLabel={guide.title}
    style={[{ gap: 6, width: '100%', maxWidth: 832 }, look.box({ padding: '14px 6px', 'border-radius': '$ui.radiusControl',
      border: '1px solid $ui.glassEdge' })]}>
    <View style={{ gap: 4, paddingLeft: 12, paddingRight: 12, paddingBottom: 4 }}>
      <Text accessibilityRole="header" style={look.text({ 'font-size': '18px', 'font-weight': '700' })}>{guide.title}</Text>
      {!!guide.summary && <Text style={look.text({ color: '$ui.inkSecondary', 'font-size': '15px', 'line-height': '1.5' })}>{guide.summary}</Text>}
    </View>
    {guide.categories.map(category => <Category key={category.key} category={category} />)}
    {!!footer && <Text style={[{ paddingLeft: 12, paddingRight: 12, paddingTop: 4 }, look.text({ color: '$ui.inkSecondary', 'font-size': '13px' })]}>{footer}</Text>}
  </View>;
}

export function TitleGuideWidget(_props: WidgetProps) {
  const host = useHost();
  const guides = host.env.detail?.titleGuides ?? [];
  if (!guides.length) return null;
  return <View testID="title-guide" style={{ gap: 12, width: '100%' }}>
    {guides.map(guide => <Guide key={guide.key} guide={guide} />)}
  </View>;
}
