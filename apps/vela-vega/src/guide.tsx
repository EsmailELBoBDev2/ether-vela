import { useCallback, useEffect, useMemo, useReducer, useRef, type ComponentType, type RefAttributes } from 'react';
import { guideModelTrace } from '@vela/core';
import type { NativeSyntheticEvent, View } from 'react-native';
import { guideRowDelivery } from '@vela/skin/src/widgets/guide/native-data';
import type { NativeGuideProps, NativeGuideSurface } from '@vela/skin/src/widgets/guide/native-grid';
import register from '@amazon-devices/react-native-kepler/Libraries/Utilities/registerGeneratedViewConfig';
import { config } from './config';
import { vegaGuideReadWindow } from './guide-window';
import { useSurfaceArtwork, type ArtworkRequest } from './surface-artwork';
import { hasVegaSurface } from './surface-availability';

type NativeProps = Pick<NativeGuideProps, 'style' | 'onLayout' | 'onWindow' | 'onProgramme' | 'onExit'> & {
  onVelaArtwork: (event: NativeSyntheticEvent<ArtworkRequest>) => void;
  onDataApplied: (event: NativeSyntheticEvent<{ delivery: number; needsFull?: boolean }>) => void;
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
  ['guideDataApplied', 'onDataApplied'],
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
  const sender = useMemo(() => guideRowDelivery<NativeGuideProps['data']['rows'][number]>(), []);
  const previous = useRef<readonly unknown[]>([]);
  const [recovery, recover] = useReducer((serial: number) => serial + 1, 0);
  const dataJSON = useMemo(() => {
    const started = props.diagnostics ? performance.now() : undefined;
    const { rows, drawings, ...frame } = data;
    const identity = [channels, active, data.startsAt, data.scale, data.row, recovery];
    const full = identity.some((value, i) => value !== previous.current[i]);
    previous.current = identity;
    const packet = sender.send(rows, full);
    const changed = new Set(packet.rows.map(row => row.id));
    const sample = drawings[0];
    const json = JSON.stringify({ ...frame, delivery: packet.delivery, rowDelta: { base: packet.base, keep: packet.keep },
      rows: packet.rows, drawings: drawings.filter(row => changed.has(row.channelId)),
      drawingStyle: sample && { colours: sample.colours, font: sample.font, titleSize: sample.titleSize, detailSize: sample.detailSize } });
    if (started !== undefined) guideModelTrace('native row encoding', Math.round((performance.now() - started) * 10) / 10, packet.rows.length, rows.length, packet.base);
    return json;
  }, [active, channels, data, props.diagnostics, recovery, sender]);
  const onDataApplied: NativeProps['onDataApplied'] = useCallback(({ nativeEvent }) => {
    if (sender.acknowledge(nativeEvent.delivery, Boolean(nativeEvent.needsFull))) recover();
  }, [sender]);
  const commandJSON = useMemo(() => JSON.stringify(command), [command]);
  const readWindow: NativeGuideProps['onWindow'] = useCallback(({ nativeEvent }) => {
    onWindow({ nativeEvent: vegaGuideReadWindow(nativeEvent, channels.length, data.minutes) });
  }, [onWindow, channels.length, data.minutes]);
  return <NativeGuide
    ref={ref}
    onVelaArtwork={onArtwork}
    onDataApplied={onDataApplied}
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
VegaGuideSurface.rowDeltas = true;
VegaGuideSurface.releaseDuringPlayback = true;
export const GuideSurface = available ? VegaGuideSurface : undefined;

export const GuideRowDrawing = undefined;
export const PagePaintSurface = undefined;
export const writeGuideTrace = undefined;
