import { msg, plural, VelaError } from '@vela/core';
import { useVela } from '@vela/core/react';
import type { DiagnosticCategory } from '@vela/protocol/types';
import { Chip, FocusGroup } from '@vela/skin/src/blocks/sound/controls';
import { DismissScope } from '@vela/skin/src/escape';
import { FocusPressable } from '@vela/skin/src/focus';
import { useHost } from '@vela/skin/src/host';
import { lastInput } from '@vela/skin/src/tv-focus';
import { Alert, Field, Heading, Pill, Words } from '@vela/skin/src/widgets/common/controls';
import { useLook } from '@vela/skin/src/widgets/common/look';
import { BottomSheet, SheetModal, useSheetEntryFocus } from '@vela/skin/src/widgets/common/sheet-modal';
import { useEffect, useRef, useState, type ComponentRef, type RefObject } from 'react';
import { View } from 'react-native';
import { diagnosticHostFacts } from './data/platform';

const categories: Record<DiagnosticCategory, string> = {
  playback: 'ui.playback',
  picture: 'diagnostics.picture',
  subtitles: 'ui.subtitles',
  library: 'ui.library',
  other: 'diagnostics.other',
};

export function ProblemReportSheet({ serverId, open, close }: { serverId: string; open: boolean; close(): void }) {
  const store = useVela();
  const { doc, viewport } = useHost();
  const { ui, sheetPx: px } = useLook();
  const [category, setCategory] = useState<DiagnosticCategory>('playback');
  const [note, setNote] = useState('');
  const [sending, setSending] = useState(false);
  const [failed, setFailed] = useState(false);
  const [reportId, setReportId] = useState('');
  const [, tick] = useState(0);
  const closeButton = useRef<ComponentRef<typeof FocusPressable>>(null);
  const seconds = Math.max(0, Math.ceil((store.diagnostics.retryAt(serverId) - Date.now()) / 1000));
  const coolingDown = seconds > 0;
  useEffect(() => {
    if (!open || !coolingDown) return;
    const timer = setInterval(() => tick(value => value + 1), 1000);
    return () => clearInterval(timer);
  }, [open, coolingDown]);
  useEffect(() => {
    if (!open) return;
    setCategory('playback');
    setNote('');
    setFailed(false);
    setReportId('');
  }, [open]);

  const dismiss = () => { if (!sending) close(); };
  const send = async () => {
    if (sending || seconds || reportId) return;
    setSending(true);
    setFailed(false);
    try {
      const receipt = await store.diagnostics.send(serverId, diagnosticHostFacts, doc.document.id, category, note);
      setReportId(receipt.reportId);
    } catch (error) {
      setFailed(!(error instanceof VelaError && error.status === 429 && store.diagnostics.retryAt(serverId) > Date.now()));
    } finally {
      setSending(false);
    }
  };
  const title = msg('diagnostics.title');
  const tv = viewport.tvInterfaceSize !== undefined;
  const sendButton = !reportId ? <Pill label={msg(sending ? 'diagnostics.sending' : failed ? 'diagnostics.retry' : 'diagnostics.send')}
    onPress={() => void send()} primary busy={sending} disabled={sending || seconds > 0} /> : null;
  const heading = <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: px(12), flexShrink: 0 }}>
    {tv ? <View style={{ flex: 1, minWidth: 0 }}><Heading title={title} /></View> : <Heading title={title} />}
    <CloseReport buttonRef={closeButton} close={dismiss} />
  </View>;
  return <DismissScope open={open} dismiss={dismiss}>
    <SheetModal label={title} openedBy={lastInput()} open={open} scrim="rgba(3,5,8,.72)"
      onRequestClose={dismiss} initialFocus={closeButton} returnFocus="report-a-problem">
      <BottomSheet insets={viewport.insets} style={{
        width: '92%', maxWidth: px(490), marginBottom: px(18),
        backgroundColor: ui.page, borderColor: ui.glassEdge, borderWidth: px(1), borderRadius: px(20),
      }} contentContainerStyle={{ padding: px(20), gap: px(14) }}
        header={tv ? <View style={{ padding: px(20), paddingBottom: 0, flexShrink: 0 }}>{heading}</View> : undefined}
        footer={tv && sendButton ? <View style={{ paddingHorizontal: px(20), paddingBottom: px(20), flexShrink: 0 }}>{sendButton}</View> : undefined}>
        {!tv ? heading : null}
        {reportId ? <View accessibilityLiveRegion="polite"><Words rows={{}}>{msg('diagnostics.sent', { id: reportId })}</Words></View> : <>
          <Words rows={{}}>{msg('diagnostics.description')}</Words>
          <View accessibilityRole="radiogroup" accessibilityLabel={msg('diagnostics.category')}>
            <FocusGroup style={{ flexDirection: 'row', flexWrap: 'wrap', gap: px(8) }}>
              {(Object.keys(categories) as DiagnosticCategory[]).map(value =>
                <Chip key={value} label={msg(categories[value])} on={category === value} onPress={() => setCategory(value)} height={44} />)}
            </FocusGroup>
          </View>
          <Field kind="search" label={msg('diagnostics.note')} value={note} onChangeText={value => setNote(value.slice(0, 500))} doneLabel={msg('diagnostics.done')} />
          {failed && <Alert>{msg('diagnostics.failed')}</Alert>}
          {!tv ? sendButton : null}
        </>}
        {seconds > 0 && <Words rows={{}}>{msg(`diagnostics.wait.${plural(seconds)}`, { count: seconds })}</Words>}
      </BottomSheet>
    </SheetModal>
  </DismissScope>;
}

function CloseReport({ buttonRef, close }: { buttonRef: RefObject<ComponentRef<typeof FocusPressable> | null>; close(): void }) {
  const { focusable, onEntryFocus } = useSheetEntryFocus(true);
  const { ui, sheetPx: px } = useLook();
  return <FocusPressable ref={buttonRef} focusable={focusable} onFocus={onEntryFocus} onPress={close}
    accessibilityRole="button" accessibilityLabel={msg('ui.close')}
    style={{ minWidth: px(44), minHeight: px(44), borderRadius: px(22), backgroundColor: ui.control, alignItems: 'center', justifyContent: 'center' }}>
    <Words rows={{ 'font-size': '20px' }}>×</Words>
  </FocusPressable>;
}
