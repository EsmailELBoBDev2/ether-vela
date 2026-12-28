import { useCallback, useEffect, useMemo, useRef, type ComponentType, type RefAttributes } from 'react';
import type { NativeSyntheticEvent, View } from 'react-native';
import type { NativeGuideProps, NativeGuideSurface } from '@vela/skin/src/widgets/guide/native-grid';
import register from '@amazon-devices/react-native-kepler/Libraries/Utilities/registerGeneratedViewConfig';
import { config } from './config';
import { vegaGuideReadWindow } from './guide-window';
import { useSurfaceArtwork, type ArtworkRequest } from './surface-artwork';
import { hasVegaSurface } from './surface-availability';

type NativeProps = Pick<NativeGuideProps, 'style' | 'onLayout' | 'onWindow' | 'onProgramme' | 'onExit'> & {
  onVelaArtwork: (event: NativeSyntheticEvent<ArtworkRequest>) => void;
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
  ['velaArtwork', 'onVelaArtwork'],
].flatMap(([event, prop]) => {
  const registration = { phasedRegistrationNames: { bubbled: prop, captured: prop + 'Capture' } };
  return [[event, registration], ['top' + event[0]!.toUpperCase() + event.slice(1), registration]];
}));

const available = hasVegaSurface('guideAvailable');
if (available) register(name, {
  uiViewClassName: name,
  validAttributes: { guideActive: true, guideDiagnostics: true, focusRequest: true, channelsJSON: true, dataJSON: true, commandJSON: true },
  bubblingEventTypes: events,
});
const NativeGuide = name as unknown as ComponentType<NativeProps & RefAttributes<View>>;

const VegaGuideSurface: NativeGuideSurface = ({ active, channels, data, command, onWindow, ...props }: NativeGuideProps) => {
  const ref = useRef<View>(null);
  const onArtwork = useSurfaceArtwork(ref);
  const tracedListings = useRef(false);
  useEffect(() => {
    if (config.guideDiagnostics && !tracedListings.current && data.drawings.some(row => row.cells.length)) {
      tracedListings.current = true;
      console.info('VelaVega phase guideListingsReady');
    }
  }, [data.drawings]);
  const channelsJSON = useMemo(() => JSON.stringify(channels), [channels]);
  const dataJSON = useMemo(() => JSON.stringify(data), [data]);
  const commandJSON = useMemo(() => JSON.stringify(command), [command]);
  const readWindow: NativeGuideProps['onWindow'] = useCallback(({ nativeEvent }) => {
    onWindow({ nativeEvent: vegaGuideReadWindow(nativeEvent, channels.length, data.minutes) });
  }, [onWindow, channels.length, data.minutes]);
  return <NativeGuide
    ref={ref}
    onVelaArtwork={onArtwork}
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
VegaGuideSurface.selfDrawn = true;
VegaGuideSurface.windowLogos = true;
VegaGuideSurface.timePaintGutter = 120;
VegaGuideSurface.releaseDuringPlayback = true;
export const GuideSurface = available ? VegaGuideSurface : undefined;

export const GuideRowDrawing = undefined;
export const PagePaintSurface = undefined;
export const writeGuideTrace = undefined;
