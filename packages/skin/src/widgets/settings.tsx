// Settings, from the profile menu: the viewer's playback choices that the player menus also offer,
// one screen on every device. The host gives it its place (safe area, Back); everything drawn here
// takes the active document's look.
import { msg } from '@vela/core';
import { useVela, useVelaState } from '@vela/core/react';
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { ScrollView, View } from 'react-native';
import { Chip, FocusGroup } from '../blocks/sound/controls';
import { RoundButton } from '../blocks/media/parts';
import { isTvFocus } from '../tv-focus';
import { rowFocusDestination, type RowDirection } from '../web-row-navigation';
import { Heading, Words } from './common/controls';
import { useLook } from './common/look';
import { TextField } from './common/text-field';
import { playbackSettingsGroups, type SettingRow } from './playback-settings';

/** A group of choices with one text field under them (Brain rot mode: the clip's link). */
export interface SettingsTextGroup {
  id: string;
  title: string;
  note?: string;
  rows: SettingRow[];
  field: { label: string; value: string; placeholder: string; hint: string; problem?: string; onChange(value: string): void };
}

export function SettingsScreen({ active = true, onBack, keyboard, textGroups }: {
  active?: boolean;
  onBack(): void;
  keyboard?: { enabled: boolean; setEnabled(enabled: boolean): void };
  textGroups?: readonly SettingsTextGroup[];
}) {
  const vela = useVela();
  const settings = useVelaState(state => state.playerSettings);
  const { box } = useLook();
  const groups = playbackSettingsGroups(settings, vela.playerSettings, isTvFocus());
  const controls = useRef<ComponentRef<typeof View>>(null);
  useEffect(() => {
    const panel = controls.current;
    // React Native also exposes HTMLElement, but its native views have no CSS selector API.
    if (!active || typeof HTMLElement === 'undefined' || !(panel instanceof HTMLElement) || typeof panel.querySelector !== 'function') return;
    const back = panel.querySelector<HTMLElement>('[data-testid="settings-back"]');
    const document = panel.ownerDocument;
    if (!panel.contains(document.activeElement)) back?.focus();
    const keyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.altKey || event.ctrlKey || event.metaKey) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        onBack();
        return;
      }
      if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
      if (!panel.contains(document.activeElement) && back) {
        event.preventDefault();
        back.focus();
        return;
      }
      const rows = [
        back ? [back] : [],
        ...Array.from(panel.querySelectorAll('[role="radiogroup"]'), group =>
          Array.from(group.querySelectorAll<HTMLElement>('[role="radio"]:not([aria-disabled="true"])'))),
      ].filter(row => row.length > 0);
      const row = rows.findIndex(items => items.some(item => item === event.target));
      if (row < 0) return;
      const item = rows[row]!.findIndex(control => control === event.target);
      const next = rowFocusDestination(row, item, rows.map(items => items.length), event.key as RowDirection);
      if (!next) return;
      event.preventDefault();
      rows[next.row]?.[next.item]?.focus();
    };
    document.addEventListener('keydown', keyDown);
    return () => document.removeEventListener('keydown', keyDown);
  }, [active, onBack]);
  return (
    <ScrollView testID="settings-screen" style={{ flex: 1 }}>
      <View ref={controls} style={{ width: '100%', maxWidth: 720, alignSelf: 'center', paddingHorizontal: 20, paddingTop: 16, paddingBottom: 32, gap: 24 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
          <RoundButton icon="back" label={msg('ui.back')} onPress={onBack} testID="settings-back" />
          <View style={{ flex: 1 }}><Heading title={msg('ui.settings')} /></View>
        </View>
        {keyboard && <Choices preferFocus={false} row={{
          id: 'tv-keyboard',
          name: msg('ui.useVelaKeyboard'),
          enabled: true,
          current: keyboard.enabled ? 'on' : 'off',
          choices: [{ value: 'off', label: msg('ui.off') }, { value: 'on', label: msg('ui.on') }],
          pick: value => keyboard.setEnabled(value === 'on'),
        }} />}
        {groups.map((group, index) => (
          <View key={group.id} testID={`settings-${group.id}`} style={{ gap: 10 }}>
            <Words accessibilityRole="header" rows={{ 'font-size': '18px', 'font-weight': '700' }}>{group.title}</Words>
            <View style={[{ borderRadius: 16, borderWidth: 1, padding: 16, gap: 18 }, box({ 'border-color': '$ui.glassEdge', 'background-color': '$ui.control' })]}>
              {group.rows.map((row, at) => <Choices key={row.id} row={row} preferFocus={index === 0 && at === 0} />)}
            </View>
            {group.note ? <Words rows={{ 'font-size': '13px', color: '$ui.inkSecondary' }}>{group.note}</Words> : null}
          </View>
        ))}
        {textGroups?.map(group => (
          <View key={group.id} testID={`settings-${group.id}`} style={{ gap: 10 }}>
            <Words accessibilityRole="header" rows={{ 'font-size': '18px', 'font-weight': '700' }}>{group.title}</Words>
            <View style={[{ borderRadius: 16, borderWidth: 1, padding: 16, gap: 18 }, box({ 'border-color': '$ui.glassEdge', 'background-color': '$ui.control' })]}>
              {group.rows.map(row => <Choices key={row.id} row={row} preferFocus={false} />)}
              <SettingText field={group.field} scale={1} testID={`settings-${group.id}-field`} />
            </View>
            {group.note ? <Words rows={{ 'font-size': '13px', color: '$ui.inkSecondary' }}>{group.note}</Words> : null}
          </View>
        ))}
      </View>
    </ScrollView>
  );
}

/** One setting: its name over its choices, a radio group that wraps on a narrow screen. A TV enters
 * the screen on the first setting's current choice. */
function Choices({ row, preferFocus }: { row: SettingRow; preferFocus: boolean }) {
  return (
    <View style={{ gap: 8 }}>
      <Words rows={{ 'font-size': '15px', 'font-weight': '600' }}>{row.name}</Words>
      <View accessibilityRole="radiogroup" accessibilityLabel={row.name} accessibilityState={{ disabled: !row.enabled }}>
        <FocusGroup style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {row.choices.map(choice => (
            <Chip key={choice.value} label={choice.label} on={choice.value === row.current} disabled={!row.enabled} height={44}
              preferFocus={preferFocus && choice.value === row.current} onPress={() => row.pick(choice.value)} />
          ))}
        </FocusGroup>
      </View>
    </View>
  );
}

/** One text setting: its name over a field, a hint under it, and what is wrong with the value. The
 * value is kept as typed and saved when editing ends (or on every change on the web). */
function SettingText({ field, scale, testID }: { field: SettingsTextGroup['field']; scale: number; testID: string }) {
  const { box, text } = useLook();
  const [draft, setDraft] = useState(field.value);
  useEffect(() => setDraft(field.value), [field.value]);
  return (
    <View style={{ gap: 8 * scale }}>
      <Words rows={{ 'font-size': '15px', 'font-weight': '600' }}>{field.label}</Words>
      <TextField testID={testID} value={draft} placeholder={field.placeholder} accessibilityLabel={field.label}
        autoCapitalize="none" autoCorrect={false} keyboardType="url" inputMode="url"
        onChangeText={value => { setDraft(value); field.onChange(value); }}
        style={[{ minHeight: 44 * scale, borderRadius: 10 * scale, borderWidth: 1, paddingHorizontal: 12 * scale },
          box({ 'border-color': '$ui.glassEdge', 'background-color': '$ui.raised' }), text({ color: '$ui.ink', 'font-size': '15px' })]} />
      <Words rows={{ 'font-size': '13px', color: field.problem ? '$ui.alert' : '$ui.inkSecondary' }}>{field.problem ?? field.hint}</Words>
    </View>
  );
}
