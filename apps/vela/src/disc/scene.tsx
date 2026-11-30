import { useImperativeHandle, type Ref } from 'react';
import { Pressable, Text, View } from 'react-native';
import { nextButton, type DiscKey, type MenuScene } from '@vela/core';

export type DiscSceneHandle = { handleKey(key: DiscKey): boolean };

export function DiscScene({ scene, focus, onSelect, onActivate, onKey, ref }: {
  scene: MenuScene;
  focus?: string;
  onSelect(id: string): void;
  onActivate(id: string): void;
  onKey(key: DiscKey): void;
  ref: Ref<DiscSceneHandle>;
}) {
  useImperativeHandle(ref, () => ({
    handleKey(key) {
      if (key === 'up' || key === 'down' || key === 'left' || key === 'right') {
        const id = nextButton(scene, focus, key);
        if (id) onSelect(id);
      } else if (key === 'ok' && focus) onActivate(focus);
      else onKey(key);
      return true;
    },
  }), [scene, focus, onSelect, onActivate, onKey]);
  // Temporary scene until the shared renderer lands.
  return <View style={{ margin: 36 }}>
    {scene.buttons.map(button => <Pressable key={button.id} disabled={button.disabled}
      accessibilityRole="button" accessibilityState={{ selected: button.id === focus }}
      onPress={() => onActivate(button.id)}>
      <Text style={{ color: '#fff' }}>{button.label ?? button.id}</Text>
    </Pressable>)}
  </View>;
}
