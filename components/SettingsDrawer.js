import { useEffect, useRef, useState } from 'react';
import { Alert, Animated, Easing, Image, Modal, Platform, ScrollView, StyleSheet, Switch, Text, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import Pressable from './SoundPressable';
import { useTapSound } from './TapSoundProvider';
import { usePro } from './ProProvider';
import { useCustomLabels } from './CustomLabelsProvider';
import { languages, selectLanguage } from '../i18n';
import LegalLinks from './LegalLinks';
import DateRangeCalendar from './DateRangeCalendar';
import { raisedButton, pressedButton } from '../buttonAppearance';

const tutorialSlides = [
  { image: require('../assets/tutorial-backup-folder.jpg'), caption: 'Choose the backup folder', detail: 'Tap the Calc backup folder, then tap Use this folder to allow access.' },
  { image: require('../assets/tutorial-calculation-history.jpg'), caption: 'Back up and restore your calculations' },
  { image: require('../assets/tutorial-debts-wide.jpg'), caption: 'Switch between lists and use calculator actions' },
  { image: require('../assets/tutorial-invoices.jpg'), caption: 'Review invoices and filter by date' },
  { image: require('../assets/tutorial-calculation-table.jpg'), caption: 'Share calculations as PDF or CSV' },
  { image: require('../assets/tutorial-custom-language.png'), caption: 'Create a custom language', detail: 'Choose Custom under Settings → Language, then tap a button label and enter your own text.' },
];

function todayKey() {
  const today = new Date();
  return `${String(today.getDate()).padStart(2, '0')}/${String(today.getMonth() + 1).padStart(2, '0')}/${today.getFullYear()}`;
}

export default function SettingsDrawer({ user, onOpenAuth, onExportCsv, onBackupData, onConfigureDailyBackupFolder, dailyBackupEnabled, onToggleDailyBackup, onImportCsv, onOpenCalendar, onClearAll, syncStatus, onRetrySync, compact = false }) {
  const { t, i18n } = useTranslation();
  const { soundEnabled, toggleSound } = useTapSound();
  const { hasPro, inTrial, trialDaysLeft, setPaywall, requirePro } = usePro();
  const custom = useCustomLabels();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const drawerWidth = Math.min(360, width - 24);
  const [open, setOpen] = useState(false);
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [tutorialOpen, setTutorialOpen] = useState(false);
  const [fromDate, setFromDate] = useState(todayKey);
  const [toDate, setToDate] = useState(todayKey);
  const [exporting, setExporting] = useState(false);
  const [backingUp, setBackingUp] = useState(false);
  const [importing, setImporting] = useState(false);
  const [languageOpen, setLanguageOpen] = useState(false);
  const [languageHeight, setLanguageHeight] = useState(0);
  const menuScroll = useRef(null);
  const menuViewportHeight = useRef(0);
  const languageRow = useRef(null);
  const revealLanguages = () => {
    if (!menuViewportHeight.current || !languageHeight || !languageRow.current || !menuScroll.current) return;
    languageRow.current.measureLayout(menuScroll.current, (_x, y, _width, height) => {
      const bottom = y + height + languageHeight + 12;
      const offset = Math.max(0, bottom - menuViewportHeight.current);
      menuScroll.current?.scrollTo({ y: offset, animated: true });
    }, () => {});
  };
  const languageProgress = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const animation = Animated.timing(languageProgress, {
      toValue: languageOpen ? 1 : 0, duration: 200,
      easing: Easing.out(Easing.cubic), useNativeDriver: false,
    });
    animation.start();
    return () => animation.stop();
  }, [languageOpen, languageProgress]);
  const progress = useRef(new Animated.Value(0)).current;
  const closing = useRef(false);
  const selected = languages.find(item => item.code === i18n.resolvedLanguage) || languages[1];
  const animate = (value, done) => Animated.timing(progress, {
    toValue: value, duration: 220, easing: Easing.out(Easing.cubic), useNativeDriver: true,
  }).start(done);
  const close = action => {
    if (closing.current) return;
    closing.current = true;
    animate(0, () => { setOpen(false); setLanguageOpen(false); setSettingsOpen(false); closing.current = false; action?.(); });
  };
  const exportCsv = async () => {
    if (!onExportCsv || exporting) return;
    setExporting(true);
    try { await onExportCsv({ fromDate, toDate }); }
    catch (error) { Alert.alert(t('CSV export failed'), error?.message || t('Please try again.')); }
    finally { setExporting(false); }
  };
  const importCsv = async () => {
    if (!onImportCsv || importing) return;
    setImporting(true);
    try { await onImportCsv(); }
    finally { setImporting(false); }
  };
  const backupData = async () => {
    if (!onBackupData || backingUp) return;
    setBackingUp(true);
    try { await onBackupData(); }
    catch (error) { Alert.alert(t('Backup failed'), error?.message || t('Please try again.')); }
    finally { setBackingUp(false); }
  };
  const row = (icon, label, action, detail) => <Pressable accessibilityRole="button" onPress={action} style={s.row}>
    <Ionicons name={icon} size={22} color="#a8caff" />
    <View style={s.label}><Text style={s.text}>{label}</Text>{detail ? <Text style={s.detail}>{detail}</Text> : null}</View>
    <Ionicons name="chevron-forward" size={20} color="#64748b" />
  </Pressable>;
  const menuButton = (icon, label, action, expanded, disabled = false) => <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={expanded === undefined ? undefined : { expanded }} disabled={disabled} onPress={action} style={({ pressed }) => [s.menuButton, pressed && s.menuButtonPressed, disabled && { opacity: 0.5 }]}>
    <View style={s.menuButtonContent}>
      <Ionicons name={icon} size={20} color="#bfdbfe" />
      <Text numberOfLines={2} style={s.menuButtonText}>{label}</Text>
    </View>
  </Pressable>;
  return <>
    <Pressable testID="open-settings" accessibilityRole="button" accessibilityLabel={t('Open menu')} accessibilityState={{ expanded: open }} onPress={() => { progress.setValue(0); setOpen(true); }} style={[s.trigger, compact && { width: 24, height: 24, borderRadius: 6 }]}>
      <Ionicons name="menu" size={compact ? 20 : 28} color="#f8fafc" />
    </Pressable>
    <Modal transparent visible={open} animationType="none" onShow={() => animate(1)} onRequestClose={() => close()}>
      <View style={s.overlay}>
        <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFillObject, { backgroundColor: '#000', opacity: progress.interpolate({ inputRange: [0, 1], outputRange: [0, 0.55] }) }]} />
        <Pressable silent accessibilityRole="button" accessibilityLabel={t('Close menu')} onPress={() => close()} style={StyleSheet.absoluteFillObject} />
        <Animated.View testID="settings-drawer" accessibilityViewIsModal style={[s.drawer, { width: drawerWidth, paddingTop: Math.max(16, insets.top), paddingBottom: Math.max(16, insets.bottom), transform: [{ translateX: progress.interpolate({ inputRange: [0, 1], outputRange: [drawerWidth, 0] }) }] }]}>
          <View style={s.header}>
            <Text accessibilityRole="header" style={s.title}>{t('Menu')}</Text>
            <Pressable accessibilityRole="button" accessibilityLabel={t('Close menu')} onPress={() => close()} style={s.trigger}><Ionicons name="close" size={26} color="#f8fafc" /></Pressable>
          </View>
          <ScrollView ref={menuScroll} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: 12 }}
            onLayout={({ nativeEvent }) => { menuViewportHeight.current = nativeEvent.layout.height; }}>
            {/* Account access is kept for payment verification and future reuse. */}
            {/* {row('person-circle-outline', t(user ? 'Account' : 'Sign in'), () => close(onOpenAuth), user?.email)} */}
            <View style={s.menuButtonRow}>
              <View style={s.exportCalendarGroup}>
                {menuButton('calendar-outline', t('Calendar'), () => { if (requirePro()) setCalendarOpen(value => !value); }, calendarOpen)}
                {menuButton('archive-outline', t(backingUp ? 'Please wait...' : 'Full backup'), backupData, undefined, backingUp)}
                {menuButton('download-outline', t(exporting ? 'Please wait...' : 'Export CSV'), exportCsv, undefined, exporting)}
              </View>
              <View style={s.importButtonSlot}>
                {menuButton('folder-open-outline', t(importing ? 'Please wait...' : 'Import / restore'), importCsv, undefined, importing)}
              </View>
            </View>
            {calendarOpen && <View style={s.calendarPanel}><DateRangeCalendar fromDate={fromDate} toDate={toDate} onChange={(from, to) => { setFromDate(from); setToDate(to); }} onApply={() => setCalendarOpen(false)} /></View>}
            <Pressable testID="open-tutorial" accessibilityRole="button" accessibilityLabel={t('Tutorial')} onPress={() => close(() => setTutorialOpen(true))} style={s.row}>
              <Ionicons name="help-circle-outline" size={22} color="#a8caff" />
              <Text style={[s.text, s.label]}>{t('Tutorial')}</Text>
              <Ionicons name="chevron-forward" size={20} color="#64748b" />
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel={t('Settings')} accessibilityState={{ expanded: settingsOpen }} onPress={() => { setSettingsOpen(value => !value); if (settingsOpen) setLanguageOpen(false); }} style={s.row}>
              <Ionicons name="settings-outline" size={22} color="#a8caff" />
              <Text style={[s.text, s.label]}>{t('Settings')}</Text>
              <Ionicons name={settingsOpen ? 'chevron-up' : 'chevron-down'} size={22} color="#e2e8f0" />
            </Pressable>
            {settingsOpen && <View style={s.settingsPanel}>
              {row('sparkles-outline', t(hasPro ? 'Pro is active' : 'Unlock Pro'), () => close(() => setPaywall(true)), inTrial ? t('Trial active: {{days}} days remaining.', { days: trialDaysLeft }) : undefined)}
              <View style={s.row}>
                <Ionicons name="volume-medium-outline" size={22} color="#a8caff" />
                <Text style={[s.text, s.label]}>{t('Sound')}</Text>
                <Switch accessibilityLabel={t('Sound')} value={soundEnabled} onValueChange={toggleSound} trackColor={{ false: '#475569', true: '#15803d' }} thumbColor={soundEnabled ? '#86efac' : '#cbd5e1'} />
              </View>
              <Pressable testID="language-menu" accessibilityRole="button" accessibilityLabel={t('Language')} accessibilityState={{ expanded: languageOpen }} onPress={() => setLanguageOpen(value => !value)}
                ref={languageRow} style={s.row}>
                <Ionicons name="language-outline" size={22} color="#a8caff" />
                <View style={s.label}><Text style={s.text}>{t('Language')}</Text><Text style={s.detail}>{custom.active ? t('Custom') : selected.name}</Text></View>
                <Ionicons name={languageOpen ? 'chevron-up' : 'menu'} size={24} color="#e2e8f0" />
              </Pressable>
              <Animated.View testID="drawer-languages" pointerEvents={languageOpen ? 'auto' : 'none'}
                onLayout={({ nativeEvent }) => {
                  if (languageOpen && nativeEvent.layout.height >= languageHeight - 1) revealLanguages();
                }}
                accessibilityElementsHidden={!languageOpen} importantForAccessibility={languageOpen ? 'auto' : 'no-hide-descendants'}
                style={{ height: Animated.multiply(languageProgress, languageHeight), overflow: 'hidden' }}>
                <View onLayout={({ nativeEvent }) => setLanguageHeight(nativeEvent.layout.height)} style={s.languages}>
                  {languages.map(language => <Pressable key={language.code} accessibilityRole="radio" accessibilityState={{ checked: !custom.active && selected.code === language.code }} onPress={() => { custom.chooseStandard(); selectLanguage(language.code); setLanguageOpen(false); }} style={s.language}>
                    <Text style={[s.text, s.label]}>{language.name}</Text>
                    {!custom.active && selected.code === language.code && <Ionicons name="checkmark" size={20} color="#86efac" />}
                  </Pressable>)}
                  <Pressable accessibilityRole="radio" accessibilityLabel={t('Custom')} accessibilityState={{ checked: custom.active }} onPress={() => { custom.chooseCustom(); setLanguageOpen(false); }} style={s.language}><Text style={[s.text, s.label]}>{t('Custom')}</Text>{custom.active && <Ionicons name="checkmark" size={20} color="#86efac" />}</Pressable>
                </View>
              </Animated.View>
              <LegalLinks />
              <View style={s.backupSection}>
                {row('folder-outline', t('Choose daily backup folder'), () => {
                  if (Platform.OS === 'web') {
                    void onConfigureDailyBackupFolder?.();
                    close();
                  } else {
                    close(onConfigureDailyBackupFolder);
                  }
                }, t('Daily backup runs at 09:00, 12:00, 15:00 and 18:00 and can be restored after reinstall.'))}
                <View style={s.row}>
                  <Ionicons name="cloud-download-outline" size={22} color="#a8caff" />
                  <View style={s.label}>
                    <Text style={s.text}>{t('Automatic backup')}</Text>
                    <Text style={s.detail}>{t('Turn scheduled backups on or off.')}</Text>
                  </View>
                  <Switch accessibilityLabel={t('Automatic backup')} value={dailyBackupEnabled} onValueChange={onToggleDailyBackup} trackColor={{ false: '#475569', true: '#15803d' }} thumbColor={dailyBackupEnabled ? '#86efac' : '#cbd5e1'} />
                </View>
              </View>
              <View style={s.dataSection}>
                <Text style={s.dataSectionTitle}>{t('Data')}</Text>
                <Pressable accessibilityRole="button" accessibilityLabel={t('Clear all calculations')} onPress={() => close(onClearAll)} style={s.dangerRow}>
                  <Ionicons name="trash-outline" size={14} color="#fca5a5" />
                  <View style={s.label}>
                    <Text style={s.dangerText}>{t('Clear all calculations')}</Text>
                    <Text style={s.dangerDetail}>{t('Remove saved records and recent results from this phone.')}</Text>
                  </View>
                  <Ionicons name="chevron-forward" size={12} color="#64748b" />
                </Pressable>
              </View>
            </View>}
          </ScrollView>
        </Animated.View>
      </View>
    </Modal>
    <Modal transparent visible={tutorialOpen} animationType="fade" onRequestClose={() => setTutorialOpen(false)}>
      <View style={s.tutorialOverlay}>
        <View accessibilityViewIsModal style={[s.tutorialCard, { maxHeight: Math.max(200, height - insets.top - insets.bottom - 32) }]}>
          <View style={s.header}>
            <Text accessibilityRole="header" style={s.title}>{t('Tutorial')}</Text>
            <Pressable accessibilityRole="button" accessibilityLabel={t('Close')} onPress={() => setTutorialOpen(false)} style={s.trigger}><Ionicons name="close" size={26} color="#f8fafc" /></Pressable>
          </View>
          <ScrollView contentContainerStyle={{ paddingBottom: 8 }}>
            {tutorialSlides.map(({ image, caption, detail }, index) => <View key={caption} style={s.tutorialSlide}>
              <Text style={s.tutorialCaption}>{t(caption)}</Text>
              {detail ? <Text style={s.tutorialDetail}>{t(detail)}</Text> : null}
              <View style={index === 0 ? s.tutorialImageFrame : undefined}>
                <Image source={image} resizeMode="contain" style={[s.tutorialImage, index === 2 && s.tutorialWideImage]} />
                {index === 0 ? <View pointerEvents="none" style={s.backupFolderArrow}>
                  <Ionicons name="arrow-down" size={42} color="#ff4840" />
                </View> : null}
              </View>
            </View>)}
          </ScrollView>
        </View>
      </View>
    </Modal>
  </>;
}

const s = StyleSheet.create({
  trigger: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 12 },
  overlay: { flex: 1 },
  tutorialOverlay: { flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: 'rgba(0,0,0,0.65)', padding: 16 },
  tutorialCard: { width: '100%', maxWidth: 440, backgroundColor: '#111827', borderRadius: 16, borderWidth: 1, borderColor: '#334155', paddingHorizontal: 18, paddingTop: 16, paddingBottom: 8 },
  tutorialSlide: { paddingVertical: 12, borderBottomWidth: 1, borderColor: '#263449', gap: 8 },
  tutorialCaption: { color: '#f8fafc', fontSize: 16, fontWeight: '500' },
  tutorialDetail: { color: '#cbd5e1', fontSize: 14, lineHeight: 20 },
  tutorialImageFrame: { width: '100%', height: 310, position: 'relative' },
  tutorialImage: { width: '100%', height: 310, borderRadius: 10, backgroundColor: '#0b1220' },
  backupFolderArrow: { position: 'absolute', left: '19%', top: '34%', transform: [{ rotate: '-42deg' }], backgroundColor: 'rgba(15,23,42,0.78)', borderRadius: 24, padding: 2 },
  tutorialWideImage: { height: 190 },
  drawer: { position: 'absolute', right: 0, top: 0, bottom: 0, backgroundColor: '#111827', borderLeftWidth: 1, borderColor: '#334155', paddingHorizontal: 18 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingBottom: 12 },
  title: { color: '#f8fafc', fontSize: 24, fontWeight: '700' },
  menuButtonRow: { flexDirection: 'row', gap: 8, paddingVertical: 12 },
  exportCalendarGroup: { flex: 3, minWidth: 0, flexDirection: 'row', gap: 3, padding: 4, borderWidth: 1, borderColor: '#fff', borderRadius: 13 },
  importButtonSlot: { flex: 1, minWidth: 0, paddingVertical: 7, paddingHorizontal: 4.5 },
  menuButton: { ...raisedButton, flex: 1, minWidth: 0, minHeight: 64, alignItems: 'center', justifyContent: 'center', padding: 5, borderRadius: 12, backgroundColor: '#1e3a5f' },
  menuButtonContent: { flex: 1, width: '100%', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 4, borderRadius: 10, backgroundColor: '#1e3a5f', padding: 4 },
  menuButtonPressed: pressedButton,
  menuButtonText: { color: '#f8fafc', fontSize: 12, fontWeight: '600', flexShrink: 1, textAlign: 'center', flexWrap: 'wrap' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 16, minHeight: 62, borderBottomWidth: 1, borderColor: '#263449' },
  label: { flex: 1, minWidth: 0 },
  text: { color: '#f8fafc', fontSize: 16 },
  detail: { color: '#94a3b8', fontSize: 13, marginTop: 4 },
  section: { paddingTop: 20, paddingBottom: 8, borderBottomWidth: 1, borderColor: '#263449', gap: 8 },
  settingsPanel: { marginLeft: 10, paddingLeft: 10, borderLeftWidth: 1, borderColor: '#334155' },
  backupSection: { borderTopWidth: 1, borderColor: '#475569', marginTop: 8, paddingTop: 4 },
  dataSection: { marginTop: 8, paddingTop: 8, paddingBottom: 4, borderTopWidth: 1, borderColor: '#263449', gap: 3 },
  dataSectionTitle: { color: '#94a3b8', fontSize: 10, fontWeight: '600', textTransform: 'uppercase', letterSpacing: 0.4 },
  dangerRow: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 4, minHeight: 36 },
  dangerText: { color: '#fca5a5', fontSize: 12, lineHeight: 15, fontWeight: '600' },
  dangerDetail: { color: '#94a3b8', fontSize: 9, lineHeight: 11, marginTop: 1 },
  calendarPanel: { paddingHorizontal: 10, paddingVertical: 8, backgroundColor: '#1e293b', borderRadius: 12, marginBottom: 8 },
  languages: { position: 'absolute', top: 0, left: 0, right: 0, paddingHorizontal: 12, backgroundColor: '#1e293b', borderRadius: 12 },
  language: { flexDirection: 'row', alignItems: 'center', paddingVertical: 14, minHeight: 48, gap: 8 },
});
