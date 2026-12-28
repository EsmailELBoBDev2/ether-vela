import type { ComponentType } from 'react';
import type { NativeGuideProps, NativeGuideSurface } from '@vela/skin/src/widgets/guide/native-grid';
import register from '@amazon-devices/react-native-kepler/Libraries/Utilities/registerGeneratedViewConfig';

const name = 'VelaGuide';
register(name, { uiViewClassName: name, validAttributes: {} });
const NativeGuide = name as unknown as ComponentType<Pick<NativeGuideProps, 'style' | 'onLayout'>>;

export const GuideSurface: NativeGuideSurface = ({ style, onLayout }: NativeGuideProps) => (
  <NativeGuide style={style} onLayout={onLayout} />
);
GuideSurface.selfDrawn = true;

export const GuideRowDrawing = undefined;
export const PagePaintSurface = undefined;
export const writeGuideTrace = undefined;
