// The wire contract (packages/protocol) as core sees it. This is the one place core names the
// protocol's path, so moving it to packages/protocol changes only these lines.
export type * from '@vela/protocol/types';
export type { SkinDocument } from '@vela/protocol/skin';
// Renderer 20: the published slot list (slot surfaces), as data.
export { slotSpec, surfaceSlot, type SlotId } from '@vela/protocol/experiences';
export type * from '@vela/protocol/disc';
