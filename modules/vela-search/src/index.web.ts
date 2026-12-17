import type { ComponentType } from 'react';
import type { NativeSearchProps, SystemSearchRequests } from './index';

export * from './model';
export type { NativeSearchProps, SystemSearchRequests } from './index';
export const NativeSearchView: ComponentType<NativeSearchProps> | undefined = undefined;
export const systemSearchRequests: SystemSearchRequests | undefined = undefined;
