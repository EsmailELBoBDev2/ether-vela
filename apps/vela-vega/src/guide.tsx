import { useCallback, useMemo, type ComponentType } from 'react';
import type { NativeGuideProps, NativeGuideSurface } from '@vela/skin/src/widgets/guide/native-grid';
import register from '@amazon-devices/react-native-kepler/Libraries/Utilities/registerGeneratedViewConfig';
import { config } from './config';
import { vegaGuideReadWindow } from './guide-window';

type NativeProps = Pick<NativeGuideProps, 'style' | 'onLayout' | 'onWindow' | 'onProgramme' | 'onExit'> & {
  guideActive: boolean;
  guideDiagnostics: boolean;
  focusRequest: number;
  channelsJSON: string;
  dataJSON: string;
  commandJSON: string;
};

const name = 'VelaGuide';
const events = Object.fromEntries([
  ['guideWindow', 'onWindow'],
  ['guideProgramme', 'onProgramme'],
  ['guideExit', 'onExit'],
].flatMap(([event, prop]) => {
  const registration = { phasedRegistrationNames: { bubbled: prop, captured: prop + 'Capture' } };
  return [[event, registration], ['top' + event[0]!.toUpperCase() + event.slice(1), registration]];
}));

register(name, {
  uiViewClassName: name,
  validAttributes: { guideActive: true, guideDiagnostics: true, focusRequest: true, channelsJSON: true, dataJSON: true, commandJSON: true },
  bubblingEventTypes: events,
});
const NativeGuide = name as unknown as ComponentType<NativeProps>;

export const GuideSurface: NativeGuideSurface = ({ active, channels, data, command, onWindow, ...props }: NativeGuideProps) => {
  const channelsJSON = useMemo(() => JSON.stringify(channels), [channels]);
  const dataJSON = useMemo(() => JSON.stringify(data), [data]);
  const commandJSON = useMemo(() => JSON.stringify(command), [command]);
  const readWindow: NativeGuideProps['onWindow'] = useCallback(({ nativeEvent }) => {
    onWindow({ nativeEvent: vegaGuideReadWindow(nativeEvent, channels.length, data.minutes) });
  }, [onWindow, channels.length, data.minutes]);
  return <NativeGuide
    style={props.style}
    onLayout={props.onLayout}
    onWindow={readWindow}
    onProgramme={props.onProgramme}
    onExit={props.onExit}
    guideActive={active}
    guideDiagnostics={config.guideDiagnostics || props.diagnostics}
    focusRequest={command.focus ? command.serial : -1}
    channelsJSON={channelsJSON}
    dataJSON={dataJSON}
    commandJSON={commandJSON}
  />;
};
GuideSurface.selfDrawn = true;

export const GuideRowDrawing = undefined;
export const PagePaintSurface = undefined;
export const writeGuideTrace = undefined;
