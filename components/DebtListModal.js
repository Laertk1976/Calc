import Pressable from './SoundPressable';
import PanelModal from './PanelModal';
import ListExportActions from './ListExportActions';
import { useEffect, useRef, useState } from 'react';
import { usePro } from './ProProvider';
import { Keyboard, Modal, ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Ionicons } from '@expo/vector-icons';
import KeyboardModalFrame from './KeyboardModalFrame';
import { debtNames, debtRows, groupDebtRows, monthDistance, selectedDebtRows } from '../debtList';
import { latestUndoableChange, normalizeCalculation } from '../calculationHistory';
import { pretty } from '../calculatorUtils';
import { formatSavedDate } from '../calculatorUtils';
import DateRangeCalendar from './DateRangeCalendar';
import useCalculatorStyles from '../useCalculatorStyles';

const UNDO_WINDOW_MS = 5 * 60 * 1000;

export default function DebtListModal({ calculations, onClose, onUpdate, syncStatus, onRetrySync, amountField = 'cred', inline = false }) {
  const { hasPro, requirePro, today: todayKey } = usePro();
  const { t } = useTranslation();
  const { width, height } = useWindowDimensions();
  const landscape = width > height;
  const styles = useCalculatorStyles();
  const invoice = amountField === 'fact';
  const paidAt = invoice ? 'invoicePaidOffAt' : 'paidOffAt';
  const paidAmount = invoice ? 'invoicePaidOffAmount' : 'paidOffAmount';
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [picker, setPicker] = useState(false);
  const [draft, setDraft] = useState(null);
  const [selectedId, setSelectedId] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [searchVisible, setSearchVisible] = useState(false);
  const [search, setSearch] = useState('');
  const [selectedName, setSelectedName] = useState(null);
  const [unpaidOnly, setUnpaidOnly] = useState(false);
  const [, setUndoExpiryTick] = useState(0);
  const listScrollRef = useRef(null);
  const listScrollOffset = useRef(0);
  const restoreListScroll = useRef(false);
  useEffect(() => {
    if (!hasPro) {
      setFrom(todayKey.split('-').reverse().join('/')); setTo(todayKey.split('-').reverse().join('/'));
      setPicker(false); setSearchVisible(false); setSearch(''); setSelectedName(null); setDraft(null); setSelectedId(null);
    }
  }, [hasPro, todayKey]);
  const filterUnpaid = unpaidOnly;
  const normalizedCalculations = calculations.map(normalizeCalculation);
  const undoable = latestUndoableChange(normalizedCalculations.filter(row =>
    selectedId?.includes(row.id) &&
    [row, row.history.at(-1)?.before].some(value => value?.[amountField] !== undefined && value[amountField] !== null && value[amountField] !== '')
  ));
  const undoExpiresAt = undoable ? Date.parse(undoable.event.at) + UNDO_WINDOW_MS : NaN;
  const undoActive = Boolean(undoable && Number.isFinite(undoExpiresAt)
    && Date.now() >= Date.parse(undoable.event.at) && Date.now() < undoExpiresAt);
  useEffect(() => {
    if (!Number.isFinite(undoExpiresAt)) return undefined;
    const remaining = undoExpiresAt - Date.now();
    if (remaining <= 0) return undefined;
    const timer = setTimeout(() => setUndoExpiryTick(value => value + 1), remaining);
    return () => clearTimeout(timer);
  }, [undoable?.event.id, undoExpiresAt]);
  const undoLatest = async () => {
    if (!requirePro()) return;
    if (saving || !undoable || !undoActive) return;
    setSaving(true); setError('');
    try {
      await onUpdate({ type: 'undo', id: undoable.row.id, eventId: undoable.event.id });
    } catch { setError(t('Save failed')); }
    finally { setSaving(false); }
  };
  const rows = debtRows(calculations, from.split('/').reverse().join('-'), to.split('/').reverse().join('-'), selectedName, amountField, filterUnpaid);
  const allSelectedRows = selectedId === null ? [] : selectedDebtRows(calculations, selectedId, amountField);
  const selectedRows = selectedId === null ? [] : rows.filter(row => selectedId.includes(row.id));
  const selectedRow = allSelectedRows[0];
  useEffect(() => {
    if (!selectedRow && restoreListScroll.current) {
      restoreListScroll.current = false;
      listScrollRef.current?.scrollTo({ y: listScrollOffset.current, animated: false });
    }
  }, [selectedRow]);
  const groups = groupDebtRows(rows, amountField);
  const visibleRows = selectedRow ? selectedRows : groups.map(group => group.rows[0]);
  const openRows = entries => { setSelectedId(entries.map(row => row.id)); setError(''); Keyboard.dismiss(); };
  const backToList = () => { restoreListScroll.current = true; setSelectedId(null); setError(''); };
  const names = debtNames(calculations, search, amountField);
  const chooseName = name => {
    setSelectedName(name); setPicker(false);
    setSearchVisible(false); setSearch(''); Keyboard.dismiss();
  };
  const getAmount = (value) => {
    const normalized = String(value ?? '').replace(/,/g, '').trim();
    if (!normalized) return 0;
    const amount = Number(normalized);
    return Number.isFinite(amount) ? amount : NaN;
  };
  const total = rows.reduce((sum, row) => sum + getAmount(row[amountField]), 0);
  const paidTotal = rows.reduce((sum, row) => sum + getAmount(row[paidAmount]), 0);
  const originalTotal = total + paidTotal;
  const amountEquation = (original, paid, remaining, style = s.amountLine) => (
    <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} style={style}>
      <Text style={s.amount}>{pretty(String(original))}</Text>
      <Text style={s.amountSeparator}> − </Text>
      <Text style={s.amountPaid}>{pretty(String(paid))}</Text>
      <Text style={s.amountSeparator}> = </Text>
      <Text style={s.amount}>{pretty(String(remaining))}</Text>
    </Text>
  );
  const rangeLabel = !from && !to ? t('All dates') : from === to ? from : `${from} - ${to}`;
  const today = new Date();
  const calendarLabel = !from && !to
    ? `${String(today.getDate()).padStart(2, '0')}/${String(today.getMonth() + 1).padStart(2, '0')}/${today.getFullYear()}`
    : rangeLabel;
  const button = (label, action, disabled = false, inRow = false) => <Pressable accessibilityRole="button" disabled={disabled} onPress={action} style={[s.button, inRow && s.rowButton, disabled && { opacity: 0.5 }]}><Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.5} style={s.buttonText}>{label}</Text></Pressable>;
  const payoffDetails = row => row[paidAt] ? <Text style={s.paid}>{t('Paid off amount')}: {pretty(String(row[paidAmount]))}{'\n'}{t('Paid off at')}: {formatSavedDate(row[paidAt])}</Text> : null;
  const deleteDebt = async row => {
    if (!requirePro()) return;
    if (saving) return;
    setSaving(true); setError('');
    try {
      await onUpdate({ type: 'delete', id: row.id });
    } catch { setError(t('Save failed')); }
    finally { setSaving(false); }
  };
  const undoPayoff = async row => {
    if (!requirePro()) return;
    if (saving) return;
    setSaving(true); setError('');
    try {
      await onUpdate({ type: 'edit', id: row.id, undoPayOff: true, amountField, paidOffAt: row[paidAt], changes: {} });
    } catch { setError(t('Save failed')); }
    finally { setSaving(false); }
  };
  const save = async (payOff = false, entry = draft) => {
    if (!requirePro()) return;
    if (saving) return;
    const amount = String(entry[amountField]).trim().replace(/,/g, '');
    if (!entry.title.trim() || !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(amount) || !Number.isFinite(Number(amount))) {
      setError(t(invoice ? 'Enter a name and a valid invoice amount.' : 'Enter a name and a valid debt amount.')); return;
    }
    if (payOff && Number(amount) <= 0) {
      setError(t(invoice ? 'Enter a positive invoice amount to pay off.' : 'Enter a positive debt amount to pay off.')); return;
    }
    setSaving(true); setError('');
    try {
      await onUpdate({ type: 'edit', id: entry.id, payOff, amountField, changes: { [amountField]: String(Number(amount)), comment: entry.comment } });
      setDraft(null);
    } catch { setError(t('Save failed')); }
    finally { setSaving(false); }
  };
  return <PanelModal inline={inline} transparent animationType="fade" visible onRequestClose={() => { if (!saving) { if (draft) { setDraft(null); setError(''); } else if (selectedRow) { backToList(); } else if (searchVisible) setSearchVisible(false); else if (picker) setPicker(false); else onClose?.(); } }}>
    <KeyboardModalFrame style={[s.backdrop, inline && { padding: 0, backgroundColor: 'transparent' }]}>
      <View style={[s.panel, landscape && { padding: 8, gap: 4 }, selectedRow && { height: '95%' }, inline && { flex: 1, minHeight: 0, maxHeight: '100%', maxWidth: '100%', borderRadius: 0, backgroundColor: '#1e293b' }, inline && landscape && { position: 'relative' }]}>
        <View style={s.header}>
          <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.55} style={[s.heading, s.headerTitle, landscape && { fontSize: 13 }]}>{t(invoice ? 'Invoices' : 'Debts')}</Text>
          {/* Sync controls are hidden in this local-only build; keep SyncStatus for a future app version. */}
          {/* {landscape && !draft && !selectedRow && <SyncStatus compact iconOnly syncStatus={syncStatus} onRetrySync={onRetrySync} />} */}
          {landscape && !draft && !selectedRow && <View style={[s.controls, s.landscapeHeaderControls]}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('Unpaid only')}
              accessibilityState={{ selected: unpaidOnly }}
              onPress={() => setUnpaidOnly(current => !current)}
              style={[s.button, s.unpaidButton, s.landscapeUnpaidControl, unpaidOnly && s.unpaidButtonActive]}
            >
              <Ionicons name={unpaidOnly ? 'filter' : 'filter-outline'} size={12} color="#e2e8f0" />
              <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.65} style={[s.buttonText, s.unpaidButtonText]}>{t('Unpaid only')}</Text>
              {unpaidOnly && <Ionicons name="checkmark" size={12} color="#e2e8f0" />}
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel={t('Search names...')} accessibilityState={{ expanded: searchVisible }} onPress={() => { if (!requirePro()) return; setSearchVisible(current => !current); setSearch(''); }} style={[s.button, s.searchButton, s.landscapeIconControl]}>
              <Ionicons name="search" size={16} color="#f8fafc" />
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel={`${t('Choose date range')}, ${calendarLabel}`} accessibilityState={{ expanded: picker }} onPress={() => { if (requirePro()) setPicker(true); }} style={[s.button, s.landscapeIconControl]}>
              <Ionicons name="calendar-outline" size={16} color="#f8fafc" />
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel={t('All dates')} onPress={() => { if (!requirePro()) return; setFrom(''); setTo(''); setPicker(false); }} style={[s.button, s.landscapeIconControl]}>
              <Ionicons name="calendar-clear-outline" size={16} color="#f8fafc" />
            </Pressable>
          </View>}
          {!landscape && !draft && !selectedRow && <View style={[s.controls, s.headerControls]}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('Unpaid only')}
              accessibilityState={{ selected: unpaidOnly }}
              onPress={() => setUnpaidOnly(current => !current)}
              style={[s.button, s.unpaidButton, unpaidOnly && s.unpaidButtonActive]}
            >
              <Ionicons name={unpaidOnly ? 'filter' : 'filter-outline'} size={14.4} color="#e2e8f0" />
              <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.65} style={[s.buttonText, s.unpaidButtonText]}>{t('Unpaid only')}</Text>
              {unpaidOnly && <Ionicons name="checkmark" size={14.4} color="#e2e8f0" />}
            </Pressable>
          {!draft && <Pressable accessibilityRole="button" accessibilityLabel={t('Search names...')} accessibilityState={{ expanded: searchVisible }} onPress={() => { if (!requirePro()) return; setSearchVisible(current => !current); setSearch(''); }} style={[s.button, s.searchButton]}>
            <View style={{ width: 14, height: 14, borderWidth: 2, borderColor: '#f8fafc', borderRadius: 7 }} />
            <View style={{ position: 'absolute', width: 8, height: 2, backgroundColor: '#f8fafc', transform: [{ rotate: '45deg' }], right: 8, bottom: 10 }} />
          </Pressable>}
          </View>}
        </View>
        {/* Local-only build: hide the portrait list sync control until sync returns. */}
        {/* {!draft && !selectedRow && !landscape && <View style={[s.controls, { justifyContent: 'space-between' }]}>
          <SyncStatus compact syncStatus={syncStatus} onRetrySync={onRetrySync} />
        </View>} */}
        {!draft && !!selectedRow && <View style={[s.controls, { justifyContent: 'flex-end' }]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t(undoable?.event.type === 'delete' ? 'Undo delete' : 'Undo edit')}
            disabled={saving || !undoActive}
            onPress={undoLatest}
            style={[s.button, s.undoButton, undoActive ? s.restoreButton : s.undoButtonInactive, (saving || !undoActive) && { opacity: 0.7 }]}
          >
            <Ionicons name="refresh-circle" size={25} color={undoActive ? '#86efac' : '#94a3b8'} />
          </Pressable>
        </View>}
        {draft ? <>
        <View style={{ position: 'absolute', right: 10, bottom: 8, zIndex: 10 }}>
          <ListExportActions floating rows={[draft]} amountField={amountField} summary={`${draft.title || t('Untitled')} | ${t(invoice ? 'Invoice' : 'Debt')}`} accessibilityLabel={`${t('Export')}: ${draft.title || t('Untitled')}`} backupRow={draft} />
        </View>
        <ScrollView keyboardShouldPersistTaps="handled">
          {payoffDetails(draft)}
          <Text style={s.heading}>{draft.title || t('Untitled')}</Text>
          {draft.savedAt || draft.createdAt ? <Text style={s.muted}>{t('Date')}: {t(formatSavedDate(draft.savedAt || draft.createdAt))}</Text> : null}
          {[amountField, 'comment'].map(field => <View key={field}>
            <Text style={s.text}>{t({ title: 'Name', cred: 'Debt', fact: 'Invoice', comment: 'Comments' }[field])}</Text>
            <TextInput accessibilityLabel={t({ title: 'Name', cred: 'Debt', fact: 'Invoice', comment: 'Comments' }[field])} style={s.input} value={String(draft[field] ?? '')} editable={!saving} onChangeText={value => setDraft(current => ({ ...current, [field]: value }))} keyboardType={field === amountField ? 'numbers-and-punctuation' : 'default'} />
          </View>)}
          {!!error && <Text accessibilityRole="alert" style={s.error}>{error}</Text>}
          <View style={s.controls}>
            {button(t(saving ? 'Saving...' : 'Save'), () => save(), saving, true)}
            {button(t('Pay off'), () => save(true), saving || Number(String(draft[amountField]).replace(/,/g, '')) <= 0, true)}
            {button(t('Cancel'), () => { setDraft(null); setError(''); }, saving, true)}
          </View>
        </ScrollView>
        </> : <>
          {!selectedRow && <>
          {searchVisible && <View>
            <TextInput autoFocus value={search} onChangeText={setSearch} accessibilityLabel={t('Search names...')} placeholder={t('Search names...')} placeholderTextColor="#94a3b8" style={s.input} autoCorrect={false} />
            <ScrollView keyboardShouldPersistTaps="handled" nestedScrollEnabled style={{ maxHeight: 180 }}>
              {names.map(name => <Pressable key={name} accessibilityRole="button" onPress={() => chooseName(name)} style={s.button}><Text style={s.text}>{name}</Text></Pressable>)}
              {!names.length && <Text style={s.text}>{t('No matching names.')}</Text>}
            </ScrollView>
          </View>}
          {selectedName !== null && <View style={s.controls}>
            <Text style={[s.text, s.summaryText, { flexShrink: 1 }]}>{t('Name')}: {selectedName}</Text>
            {button(t('All names'), () => chooseName(null), false, true)}
          </View>}
          {!landscape && <View style={s.controls}>
            <Pressable accessibilityRole="button" accessibilityLabel={t('Choose date range')} accessibilityState={{ expanded: picker }} onPress={() => { if (requirePro()) setPicker(true); }} style={({ pressed }) => [styles.dateDropdownButton, { flex: 1, minWidth: 0, paddingHorizontal: 6, gap: 4 }, pressed && styles.pressed]}>
              <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.65} style={[styles.dateDropdownButtonText, { flexShrink: 1, fontSize: landscape ? 11 : 15 }]}>📅 {calendarLabel}</Text>
              <Text style={styles.dateDropdownArrow}>▼</Text>
            </Pressable>
            <Pressable accessibilityRole="button" onPress={() => { if (!requirePro()) return; setFrom(''); setTo(''); setPicker(false); }} style={({ pressed }) => [styles.dateDropdownButton, { flexShrink: 0 }, pressed && styles.pressed]}>
              <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.5} style={[styles.dateDropdownButtonText, landscape && { fontSize: 10 }]}>{t('All dates')}</Text>
            </Pressable>
          </View>}
          <View style={landscape && { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 4 }}>
            {!landscape && <Text style={[s.text, s.summaryText]} accessibilityLiveRegion="polite">{rangeLabel}</Text>}
            <View style={{ flexDirection: 'column', alignItems: 'flex-start', gap: 2, flexShrink: 1, minWidth: 0 }}>
              <Text style={[s.heading, s.detailHeading, landscape && { fontSize: 12, flexShrink: 0 }]}>{t('TOTAL')}:</Text>
              {amountEquation(originalTotal, paidTotal, total, s.summaryAmountLine)}
            </View>
          </View>
          </>}
          {!!error && <Text accessibilityRole="alert" style={s.error}>{error}</Text>}
          {selectedRow && <View style={[s.controls, { justifyContent: 'space-between' }]}>
            <Text style={[s.text, s.summaryText, { flexShrink: 1 }]}>{selectedRow.title || t('Untitled')}</Text>
            <Pressable accessibilityRole="button" accessibilityLabel={t('Unpaid only')} accessibilityState={{ selected: unpaidOnly }} onPress={() => setUnpaidOnly(value => !value)} style={[s.button, s.unpaidButton, unpaidOnly && s.unpaidButtonActive]}>
              <Ionicons name={unpaidOnly ? 'filter' : 'filter-outline'} size={14.4} color="#e2e8f0" />
              <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.65} style={[s.buttonText, s.unpaidButtonText]}>{t('Unpaid only')}</Text>
              {unpaidOnly && <Ionicons name="checkmark" size={14.4} color="#e2e8f0" />}
            </Pressable>
          </View>}
          {selectedRow && !selectedRows.length && <Text style={s.text}>{t(invoice ? 'No unpaid invoices match these filters.' : 'No unpaid debts match these filters.')}</Text>}
          {selectedRow && selectedRows.length > 1 && <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            <Text style={s.heading}>{selectedRow.title || t('Untitled')} · {t('TOTAL')}:</Text>
            {amountEquation(
              selectedRows.reduce((sum, row) => sum + getAmount(row[amountField]) + getAmount(row[paidAmount]), 0),
              selectedRows.reduce((sum, row) => sum + getAmount(row[paidAmount]), 0),
              selectedRows.reduce((sum, row) => sum + getAmount(row[amountField]), 0),
            )}
          </View>}
          <ScrollView ref={listScrollRef} onScroll={event => { if (!selectedRow) listScrollOffset.current = event.nativeEvent.contentOffset.y; }} scrollEventThrottle={16} key={selectedRow ? selectedRow.id : 'list'} keyboardShouldPersistTaps="handled" style={inline || selectedRow ? { flex: 1, minHeight: 0 } : { flexShrink: 1 }} contentContainerStyle={inline || selectedRow ? { flexGrow: 1, paddingBottom: inline && landscape ? 36 : 0 } : undefined}>
            {!visibleRows.length && <Text style={s.text}>{t(filterUnpaid ? invoice ? 'No unpaid invoices match these filters.' : 'No unpaid debts match these filters.' : invoice ? 'No invoices in this date range.' : 'No debts in this date range.')}</Text>}
            {visibleRows.map((row, index) => {
              const group = !selectedRow ? groups[index] : null;
              if (group) return <Pressable key={group.key} accessibilityRole="button" accessibilityLabel={group.title || t('Untitled')} disabled={saving} onPress={() => openRows(group.rows)} style={s.row}>
                <Text style={[s.heading, s.detailHeading]}>{group.title || t('Untitled')}</Text>
                {amountEquation(group.originalTotal, group.paidTotal, group.total)}
                {!!group.latestAt && <Text style={s.muted}>{t('Latest')}: {formatSavedDate(group.latestAt)}</Text>}
              </Pressable>;
              const distance = monthDistance(row.savedAt || row.createdAt);
              return <View key={row.id} style={[s.row, selectedRows.length === 1 && { flex: 1, borderBottomWidth: 0 }]}>
                <Pressable accessibilityRole="button" accessibilityLabel={row.title || t('Untitled')} disabled={saving || !!selectedRow} onPress={() => openRows([row])} style={[{ gap: 6 }, selectedRows.length === 1 && { flex: 1 }]}>
                <Text style={[s.heading, s.detailHeading]}>{row.title || t('Untitled')}</Text>
                {row[paidAt]
                  ? amountEquation(getAmount(row[amountField]) + getAmount(row[paidAmount]), getAmount(row[paidAmount]), getAmount(row[amountField]))
                  : <Text style={s.amount}>{pretty(String(row[amountField]))}</Text>}
                {!!row[paidAt] && <Text style={s.paidBadge}>{t('Paid off')}</Text>}
                <View style={s.dateBlock}>
                  <Text style={s.text}>{t('Date')}: {t(formatSavedDate(row.savedAt || row.createdAt))}</Text>
                  <Text style={s.muted}>{t(invoice ? 'Invoice' : 'Debt')}: {pretty(String(row[amountField] ?? ''))}{' · '}{t(invoice ? 'Debt' : 'Invoice')}: {pretty(String(row[invoice ? 'cred' : 'fact'] ?? ''))}</Text>
                </View>
                {!landscape && payoffDetails(row)}
                {!landscape && <Text style={s.muted}>{distance === null ? t('No date') : distance < 0 ? t('In {{count}} months', { count: -distance }) : t('{{count}} months ago', { count: distance })}</Text>}
                {!!row.comment && <Text style={s.text}>{row.comment}</Text>}
                </Pressable>
                {!row.deletedAt && <View style={s.controls}>
                  {button(t('Edit'), () => { if (!requirePro()) return; setError(''); setDraft({ ...row }); }, saving, true)}
                  {!row[paidAt] && button(t('Pay off'), () => save(true, row), saving, true)}
                  <Pressable accessibilityRole="button" disabled={saving} onPress={() => deleteDebt(row)} style={[s.button, s.rowButton, { backgroundColor: '#7f1d1d' }, saving && { opacity: 0.5 }]}>
                    <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.5} style={s.buttonText}>{t('Delete')}</Text>
                  </Pressable>
                  {!!row[paidAt] && button(t('Undo payoff'), () => undoPayoff(row), saving, true)}
                </View>}
              </View>;
            })}
          </ScrollView>
          {selectedRow && <ListExportActions floating={inline && landscape} rows={selectedRows} amountField={amountField} summary={selectedRow.title || t('Untitled')} accessibilityLabel={`${t('Share')}: ${selectedRow.title || t('Untitled')}`} backupRow={selectedRow} />}
          {!selectedRow && <ListExportActions floating={inline && landscape} rows={rows} amountField={amountField} summary={[rangeLabel, selectedName !== null ? `${t('Name')}: ${selectedName}` : '', filterUnpaid ? t('Unpaid only') : ''].filter(Boolean).join(' | ')} backupRows={rows} />}
          {selectedRow ? button(t('Back'), backToList, saving) : !inline && button(t('Close'), onClose, saving)}
        </>}
      </View>
    </KeyboardModalFrame>
    <Modal transparent animationType="fade" visible={picker} onRequestClose={() => setPicker(false)}>
      <KeyboardModalFrame style={styles.modalBackdrop}>
        <Pressable silent accessibilityRole="button" accessibilityLabel={t('Close')} onPress={() => setPicker(false)} style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0 }} />
        <View style={[styles.dropdownPanel, { maxHeight: '90%' }]}>
          <ScrollView keyboardShouldPersistTaps="handled">
            <Text style={styles.dropdownTitle}>{t('Choose date range')}</Text>
            {picker && <DateRangeCalendar fromDate={from} toDate={to} onChange={(start, end) => { setFrom(start); setTo(end); }} onApply={() => setPicker(false)} />}
          </ScrollView>
        </View>
      </KeyboardModalFrame>
    </Modal>
  </PanelModal>;
}

const s = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: '#0009', justifyContent: 'center', padding: 16 },
  panel: { backgroundColor: '#0f172a', borderRadius: 20, padding: 18, maxHeight: '95%', width: '100%', maxWidth: 640, alignSelf: 'center', flexShrink: 1, gap: 8 },
  heading: { color: '#f8fafc', fontSize: 20, fontWeight: '700' },
  header: { flexDirection: 'row', alignItems: 'center', gap: 6, minWidth: 0 },
  headerTitle: { flex: 1, minWidth: 0, fontSize: 16 },
  headerControls: { flexShrink: 1, minWidth: 0, maxWidth: '70%' },
  landscapeHeaderControls: { flexShrink: 0, gap: 3 },
  landscapeUnpaidControl: { minHeight: 28, paddingHorizontal: 4, paddingVertical: 0, borderRadius: 6, flexShrink: 1 },
  landscapeIconControl: { width: 28, height: 28, minHeight: 28, flexShrink: 0, paddingHorizontal: 0, paddingVertical: 0, borderRadius: 6 },
  searchButton: { width: 44, flexShrink: 0 },
  text: { color: '#e2e8f0', fontSize: 16 },
  muted: { color: '#94a3b8', fontSize: 14 },
  amount: { color: '#fca5a5', fontSize: 16.8, fontWeight: '600' },
  amountLine: { fontSize: 15, fontWeight: '600', flexShrink: 1 },
  summaryAmountLine: { fontSize: 13, fontWeight: '600', flexShrink: 1, minWidth: 0, alignSelf: 'stretch' },
  amountPaid: { color: '#86efac', fontSize: 15, fontWeight: '600' },
  amountSeparator: { color: '#cbd5e1', fontSize: 14, fontWeight: '500' },
  dateBlock: { backgroundColor: '#1e293b', borderRadius: 8, padding: 10, alignSelf: 'stretch' },
  paid: { color: '#86efac', fontSize: 14, marginVertical: 8 },
  paidBadge: { color: '#86efac', backgroundColor: '#14532d', alignSelf: 'flex-start', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 8, fontWeight: '700' },
  controls: { flexDirection: 'row', flexWrap: 'nowrap', gap: 6, alignItems: 'center' },
  button: { backgroundColor: '#334155', paddingHorizontal: 8, paddingVertical: 8.4, borderRadius: 10, alignItems: 'center', justifyContent: 'center', minHeight: 30.8 },
  rowButton: { flex: 1, minWidth: 0 },
  undoButton: { width: 44, minHeight: 44 },
  restoreButton: { backgroundColor: '#14532d', borderColor: '#22c55e', borderWidth: 1 },
  undoButtonInactive: { backgroundColor: '#334155', borderColor: '#64748b', borderWidth: 1 },
  unpaidButton: { flexDirection: 'row', flexShrink: 1, minWidth: 0, gap: 4, minHeight: 32, paddingHorizontal: 6, paddingVertical: 6, borderRadius: 8 },
  unpaidButtonText: { fontSize: 8.96, flexShrink: 1, minWidth: 0 },
  unpaidButtonActive: { backgroundColor: '#1d4ed8' },
  buttonText: { color: '#e2e8f0', fontSize: 11.2, textAlign: 'center' },
  summaryText: { fontSize: 11.2 },
  detailHeading: { fontSize: 14 },
  row: { borderBottomWidth: 1, borderColor: '#334155', paddingVertical: 10, gap: 6 },
  input: { color: '#f8fafc', backgroundColor: '#1e293b', padding: 12, borderRadius: 8, marginVertical: 10, fontSize: 18 },
  error: { color: '#fca5a5', marginBottom: 10 },
});
