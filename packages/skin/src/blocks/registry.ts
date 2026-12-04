import type { ComponentType } from 'react';
import type { RichBlockName } from '@vela/protocol/rich-blocks';
import type { Ctx } from '../vocabulary';
import type { ScreenPress } from '../host';

/** A block's props read in its context: raw values, text, and the registry's defaults. */
export interface Props {
  /** The raw value (a list, a record), or its text when the prop is not a single hole. */
  value(name: string): unknown;
  text(name: string): string;
  bool(name: string): boolean;
  num(name: string, min?: number, max?: number): number;
  enum<T extends string>(name: string, values: readonly T[]): T;
}

export interface FeatureBlockProps {
  props: Props;
  ctx: Ctx;
  press?: (press: ScreenPress) => void;
}

/** The app supplies components for the feature blocks its documents can render. */
export type FeatureBlockRegistry = Readonly<Partial<Record<RichBlockName, ComponentType<FeatureBlockProps>>>>;
