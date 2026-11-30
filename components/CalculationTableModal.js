import Pressable from './SoundPressable';
import { useCustomLabels } from './CustomLabelsProvider';
import PanelModal from './PanelModal';
import RenameNameModal from './RenameNameModal';
import ButtonLabel from './ButtonLabel';
import TableActionsMenu from './TableActionsMenu';
import translations from '../i18n';
import { useTranslation } from 'react-i18next';
import DateRangeCalendar from './DateRangeCalendar';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import * as FileSystem from 'expo-file-system/legacy';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, FlatList, Modal, Platform, ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import KeyboardModalFrame from './KeyboardModalFrame';
import useCalculatorStyles from '../useCalculatorStyles';
import { evaluateExpression, formatSavedDate, pretty } from '../calculatorUtils';
import { uploadFileToGoogleDrive } from '../googleDrive';
import { shareRowSummary } from '../shareUtils';
import useDriveAuthorization from '../useDriveAuthorization';
import { normalizeCalculation } from '../calculationHistory';
import CalculationHistoryModal from './CalculationHistoryModal';
import { buildDriveExportFileName } from '../driveExportNames';
import { getPaidOffEntries, getTablePaymentRows, getTableRowDate } from '../paidOff';

function paidOffText(row, t) {
  return getPaidOffEntries(row).map(entry => `${t(entry.category)}: ${formatNumberDisplay(entry.amount)}`).join('\n');
}

function getDateKey(value) {
  if (!value) return 'No Date';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'No Date';

  const day = String(date.getDate()).padStart(2, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const year = date.getFullYear();

  return `${day}/${month}/${year}`;
}

function parseDateKeyToTime(dateKey) {
  if (!dateKey || dateKey === 'No Date') return 0;
  const parts = dateKey.split('/').map(Number);
  if (parts.length !== 3) return 0;
  const [day, month, year] = parts;
  return new Date(year, month - 1, day).getTime();
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatNumberDisplay(val) {
  if (!val && val !== 0) return '';
  return pretty(String(val));
}

function getFormulaResult(value) {
  if (value === null || value === undefined) return null;

  const raw = String(value).trim();
  if (!raw) return null;

  const resultPart = raw.includes('=') ? raw.split('=').pop().trim() : raw;
  const normalized = resultPart
    .replace(/,/g, '')
    .replace(/\*/g, ' × ')
    .replace(/–|—/g, ' − ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!normalized) return null;

  const directNumber = Number(normalized);
  if (Number.isFinite(directNumber)) return directNumber;

  const expression = normalized.replace(/\s*([÷×−+])\s*/g, ' $1 ').trim();
  const evaluated = evaluateExpression(expression);

  if (evaluated === 'Error' || !Number.isFinite(Number(evaluated))) return null;
  return Number(evaluated);
}

function getTableTotals(calculations) {
  return calculations.reduce((totals, calc) => {
    const result = getFormulaResult(calc?.info || calc?.expression || '');
    if (result !== null) {
      totals.info.total += result;
      totals.info.hasValue = true;
    }

    for (const field of ['cred', 'fact', 'fcash']) {
      const raw = calc?.[field];
      if (raw === '' || raw === null || raw === undefined) continue;
      const amount = Number(String(raw).replace(/,/g, ''));
      if (Number.isFinite(amount) && amount !== 0) totals.sections[field] += amount;
    }

    for (const entry of getPaidOffEntries(calc)) {
      const amount = Number(String(entry.amount).replace(/,/g, ''));
      if (Number.isFinite(amount)) totals.paidOff += amount;
    }
    return totals;
  }, { info: { total: 0, hasValue: false }, sections: { cred: 0, fact: 0, fcash: 0 }, paidOff: 0 });
}

function escapeCsv(value) {
  const text = String(value ?? '');
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function buildTableCsv(calculations) {
  const t = translations.t.bind(translations);
  const header = ['Name', 'Date', 'Info', 'Comments', 'Cred', 'Fact', 'Fcash', 'Paid off'].map(key => t(key));
  const rows = calculations.map((calculation) => {
    const norm = normalizeCalculation(calculation);
    return [
      norm.title || t('Untitled'),
      formatSavedDate(norm.savedAt || norm.createdAt),
      norm.info || norm.expression || '',
      norm.comment || '',
      formatNumberDisplay(norm.cred),
      formatNumberDisplay(norm.fact),
      formatNumberDisplay(norm.fcash),
      paidOffText(norm, t),
    ];
  });

  return [header, ...rows].map((row) => row.map(escapeCsv).join(',')).join('\r\n');
}

function downloadCsv(csv, fileName) {
  if (Platform.OS !== 'web') return false;
  const blob = new Blob([`\ufeff${csv}`], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.click();
  URL.revokeObjectURL(url);
  return true;
}

function buildTableHtml(calculations, filterSummary = '') {
  const t = translations.t.bind(translations);
  const totals = { Cred: 0, Fact: 0, Fcash: 0 };
  const paidTotal = getPaidOffTotal(calculations);
  let hasTotals = paidTotal !== 0;

  const rows = calculations.map((calculation) => {
    const norm = normalizeCalculation(calculation);
    const title = escapeHtml(norm.title || t('Untitled'));
    const dateStr = formatSavedDate(norm.savedAt || norm.createdAt);
    const info = escapeHtml(norm.info || norm.expression || '');
    const comment = escapeHtml(norm.comment || '');

    const credNum = Number(String(norm.cred || '').replace(/,/g, ''));
    if (!Number.isNaN(credNum) && credNum !== 0) {
      totals.Cred += credNum;
      hasTotals = true;
    }

    const factNum = Number(String(norm.fact || '').replace(/,/g, ''));
    if (!Number.isNaN(factNum) && factNum !== 0) {
      totals.Fact += factNum;
      hasTotals = true;
    }

    const fcashNum = Number(String(norm.fcash || '').replace(/,/g, ''));
    if (!Number.isNaN(fcashNum) && fcashNum !== 0) {
      totals.Fcash += fcashNum;
      hasTotals = true;
    }

    const credVal = norm.cred ? escapeHtml(formatNumberDisplay(norm.cred)) : '';
    const factVal = norm.fact ? escapeHtml(formatNumberDisplay(norm.fact)) : '';
    const fcashVal = norm.fcash ? escapeHtml(formatNumberDisplay(norm.fcash)) : '';

    return `
      <tr>
        <td class="cell-name">
          <div class="title-text">${title}</div>
          ${dateStr !== 'No date' ? `<div class="date-text">${escapeHtml(dateStr)}</div>` : ''}
        </td>
        <td class="cell-info">${info}</td>
        <td class="cell-comment">${comment}</td>
        <td class="cell-num ${credVal ? 'cell-cred' : ''}">${credVal}</td>
        <td class="cell-num ${factVal ? 'cell-fact' : ''}">${factVal}</td>
        <td class="cell-num ${fcashVal ? 'cell-fcash' : ''}">${fcashVal}</td>
        <td class="cell-num" style="white-space: pre-line; color: #166534">${escapeHtml(paidOffText(norm, t))}</td>
      </tr>
    `;
  }).join('');

  const formatTotal = (num) => (num ? pretty(String(Math.round(num * 10000) / 10000)) : '-');

  const footerRow = hasTotals && calculations.length > 0 ? `
    <tfoot>
      <tr class="total-row">
        <td colspan="3" class="total-label">${escapeHtml(t('TOTAL'))}</td>
        <td class="cell-num total-cell">${formatTotal(totals.Cred)}</td>
        <td class="cell-num total-cell">${formatTotal(totals.Fact)}</td>
        <td class="cell-num total-cell">${formatTotal(totals.Fcash)}</td>
        <td class="cell-num total-cell">${formatTotal(paidTotal)}</td>
      </tr>
    </tfoot>
  ` : '';

  const exportDate = new Date();
  const exportDateStr = formatSavedDate(exportDate.toISOString());

  return `<!DOCTYPE html>
<html lang="${escapeHtml(translations.resolvedLanguage)}">
<head>
  <meta charset="utf-8" />
  <style>
    @page {
      size: A4 landscape;
      margin: 8mm 10mm;
    }
    * {
      box-sizing: border-box;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif;
      margin: 0;
      padding: 0;
      color: #0f172a;
      background: #ffffff;
      width: 100%;
    }
    .header-bar {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      margin-bottom: 8px;
      padding-bottom: 4px;
      border-bottom: 2px solid #0f172a;
    }
    .header-bar h2 {
      margin: 0;
      font-size: 15px;
      font-weight: 700;
      letter-spacing: 1px;
      color: #0f172a;
    }
    .header-bar .meta {
      font-size: 8px;
      color: #64748b;
    }
    table {
      border-collapse: collapse;
      width: 100%;
      table-layout: fixed;
    }
    thead {
      display: table-header-group;
    }
    tr {
      page-break-inside: avoid;
      break-inside: avoid;
    }
    th, td {
      border: 1px solid #cbd5e1;
      padding: 4px 6px;
      vertical-align: middle;
      word-break: break-word;
      overflow-wrap: break-word;
    }
    th {
      background-color: #0f172a;
      color: #f8fafc;
      font-weight: 700;
      font-size: 9px;
      text-align: center;
      padding: 6px 4px;
    }
    th.col-name     { width: 18%; text-align: left; padding-left: 8px; }
    th.col-info     { width: 22%; text-align: left; padding-left: 8px; }
    th.col-comments { width: 18%; text-align: left; padding-left: 8px; background-color: #334155; }
    th.col-paid    { width: 12%; background-color: #166534; }
    th.col-cred     { width: 10%; background-color: #dc2626; }
    th.col-fact     { width: 10%; background-color: #9333ea; }
    th.col-fcash    { width: 10%; background-color: #2563eb; }

    td.cell-name {
      text-align: left;
    }
    .title-text {
      font-size: 8.5px;
      font-weight: 600;
      color: #0f172a;
      line-height: 1.2;
    }
    .date-text {
      font-size: 7px;
      color: #64748b;
      margin-top: 1px;
    }
    td.cell-info {
      font-size: 8px;
      font-family: Consolas, Monaco, "Courier New", monospace;
      color: #334155;
      text-align: left;
      line-height: 1.25;
    }
    .cell-info-total {
      margin-top: 4px;
      font-size: 7.5px;
      font-weight: 700;
      color: #166534;
      letter-spacing: 0.15px;
    }
    td.cell-comment {
      font-size: 8px;
      color: #334155;
      text-align: left;
      line-height: 1.25;
    }
    td.cell-num {
      font-size: 8.5px;
      font-weight: 600;
      text-align: right;
      font-variant-numeric: tabular-nums;
      padding-right: 6px;
    }
    td.cell-cred {
      background-color: rgba(239, 68, 68, 0.18) !important;
      color: #7f1d1d;
    }
    td.cell-fact {
      background-color: rgba(168, 85, 247, 0.18) !important;
      color: #581c87;
    }
    td.cell-fcash {
      background-color: rgba(59, 130, 246, 0.18) !important;
      color: #1e3a8a;
    }
    tr:nth-child(even) td:not(.cell-cred):not(.cell-fact):not(.cell-fcash) {
      background-color: #f8fafc;
    }
    .total-row {
      background-color: #f1f5f9;
      border-top: 2px solid #0f172a;
    }
    .total-label {
      text-align: right;
      font-weight: 700;
      font-size: 8.5px;
      letter-spacing: 0.5px;
      padding-right: 8px;
      color: #0f172a;
    }
    .total-cell {
      font-size: 8.5px;
      font-weight: 700;
      color: #0f172a;
    }
    .empty-row td {
      text-align: center;
      padding: 18px;
      font-size: 10px;
      color: #64748b;
    }
  </style>
</head>
<body>
  <div class="header-bar">
    <h2>${escapeHtml(t('Calculator table'))}</h2>
    <div class="meta">${escapeHtml(filterSummary ? `${filterSummary} • ` : '')}${escapeHtml(exportDateStr)} &bull; ${escapeHtml(t('Rows: {{count}}', { count: calculations.length }))}</div>
  </div>
  <table>
    <thead>
      <tr>
        <th class="col-name">${escapeHtml(t('Name'))}</th>
        <th class="col-info">${escapeHtml(t('Info'))}</th>
        <th class="col-comments">${escapeHtml(t('Comments'))}</th>
        <th class="col-cred">${escapeHtml(t('Cred'))}</th>
        <th class="col-fact">${escapeHtml(t('Fact'))}</th>
        <th class="col-fcash">${escapeHtml(t('Fcash'))}</th>
        <th class="col-paid">${escapeHtml(t('Paid off'))}</th>
      </tr>
    </thead>
    <tbody>
      ${rows || `<tr class="empty-row"><td colspan="7">${escapeHtml(t('No saved calculations yet.'))}</td></tr>`}
    </tbody>
    ${footerRow}
  </table>
</body>
</html>`;
}

async function shareAsPdf(calculations, options, filterSummary) {
  if (Platform.OS === 'web') {
    const printWindow = window.open('', '_blank');
    if (!printWindow) {
      throw new Error('The browser blocked the print window. Allow pop-ups and try again.');
    }

    printWindow.document.write(buildTableHtml(calculations, filterSummary));
    printWindow.document.close();
    printWindow.focus();
    await new Promise(resolve => setTimeout(resolve, 250));
    printWindow.print();
    return 'print';
  }

  const { uri } = await Print.printToFileAsync({
    html: buildTableHtml(calculations, filterSummary),
    base64: false,
    width: 1190,
    height: 842,
    orientation: 'landscape',
  });
  await Sharing.shareAsync(uri, options);
  return 'share';
}

async function createPdfUri(calculations, filterSummary) {
  const result = await Print.printToFileAsync({
    html: buildTableHtml(calculations, filterSummary),
    base64: false,
    width: 1190,
    height: 842,
    orientation: 'landscape',
  });
  return result.uri;
}

export default function CalculationTableModal({
  visible,
  calculations,
  onClose,
  onUpdateCalculations,
  inline = false,
  requestedAction = null,
  onRequestedActionHandled,
}) {
  const { t, i18n } = useTranslation();
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const landscape = windowWidth > windowHeight;
  const compactLandscape = landscape && inline;
  const custom = useCustomLabels();
  const columnLabel = (key, fallback) => custom.active ? custom.labels[key] || '' : t(fallback);
  const baseStyles = useCalculatorStyles();
  const [renameName, setRenameName] = useState(null);
  const insets = useSafeAreaInsets();
  const [tableViewportWidth, setTableViewportWidth] = useState(0);
  const [tableViewportHeight, setTableViewportHeight] = useState(0);
  const columnNames = ['nameColumn', 'infoColumn', 'commentsColumn', 'credColumn', 'factColumn', 'fcashColumn', 'paidOffColumn'];
  const columnWidth = name => StyleSheet.flatten(baseStyles[name]).width;
  const contentWidth = columnNames.reduce((total, name) => total + columnWidth(name), 0);
  const fixedWidth = columnWidth('rowNumberColumn') + columnWidth('actionColumn');
  const columnScale = inline ? Math.max(1, (tableViewportWidth - fixedWidth) / contentWidth) : 1;
  const styles = {
    ...baseStyles,
    ...(landscape && {
      listTitle: [baseStyles.listTitle, { fontSize: 14 }],
      tableTopHeader: [baseStyles.tableTopHeader, { flexWrap: 'nowrap', marginBottom: 4, gap: 4 }],
      tableTitleGroup: [baseStyles.tableTitleGroup, { flex: 1, minWidth: 0, gap: 4 }],
      tableTitle: [baseStyles.tableTitle, { fontSize: 12 }],
      searchIconButton: [baseStyles.searchIconButton, { width: 28, height: 28 }],
      searchIcon: [baseStyles.searchIcon, { fontSize: 18, lineHeight: 20 }],
      dateDropdownButton: [baseStyles.dateDropdownButton, { flexShrink: 1, minWidth: 0, maxWidth: 150, paddingHorizontal: 5, paddingVertical: 4, gap: 3 }],
      dateDropdownButtonText: [baseStyles.dateDropdownButtonText, { flexShrink: 1, fontSize: 9 }],
      dateDropdownArrow: [baseStyles.dateDropdownArrow, { fontSize: 9 }],
      tableHeaderText: [baseStyles.tableHeaderText, { fontSize: 10 }],
      tableCellText: [baseStyles.tableCellText, { fontSize: 10 }],
      listSubtitle: [baseStyles.listSubtitle, { fontSize: 10, marginBottom: 4 }],
    }),
    ...(inline && {
      tableCell: [baseStyles.tableCell, { minHeight: compactLandscape ? 38 : 76, paddingVertical: compactLandscape ? 3 : 10 }],
      cellInput: [baseStyles.cellInput, { minHeight: compactLandscape ? 32 : 42, height: compactLandscape ? 32 : 42, paddingVertical: compactLandscape ? 3 : 10 }],
      cellPressable: [baseStyles.cellPressable, { minHeight: compactLandscape ? 32 : 42, paddingVertical: compactLandscape ? 3 : 10 }],
    }),
    ...Object.fromEntries(columnNames.map(name => [name, [baseStyles[name], { width: columnWidth(name) * columnScale }]])),
  };
  const tableHorizontalInset = inline ? (compactLandscape ? 4 : 16) : StyleSheet.flatten(baseStyles.tablePanel).padding || 20;
  const tableEdgeToEdge = { marginHorizontal: -tableHorizontalInset };
  const [keyboardVisible, setKeyboardVisible] = useState(false);
  const [actionsVisible, setActionsVisible] = useState(false);
  useEffect(() => { setActionsVisible(false); }, [visible, keyboardVisible]);
  const [rows, setRows] = useState(() => (calculations || []).filter((row) => !row.deletedAt).map(normalizeCalculation));
  const [historyVisible, setHistoryVisible] = useState(false);
  const [saving, setSaving] = useState(false);
  const [driveUploadBusy, setDriveUploadBusy] = useState(false);
  const driveAuthorization = useDriveAuthorization();
  const initialValuesRef = useRef({});
  const [warningModal, setWarningModal] = useState({
    visible: false,
    type: null,
    title: '',
    message: '',
    rowIndex: null,
    field: null,
    fieldName: '',
    oldValue: '',
    newValue: '',
    rowTitle: '',
  });
  const [textModal, setTextModal] = useState({
    visible: false,
    rowId: null,
    field: 'comment',
    text: '',
  });
  const [fromDate, setFromDate] = useState(() => getDateKey(new Date()));
  const [toDate, setToDate] = useState(() => getDateKey(new Date()));
  const [calendarRangeApplied, setCalendarRangeApplied] = useState(false);
  const [dateDropdownVisible, setDateDropdownVisible] = useState(false);
  const [searchVisible, setSearchVisible] = useState(false);
  const [searchText, setSearchText] = useState('');
  const tableHeaderScrollRef = useRef(null);
  const tableBodyScrollRef = useRef(null);
  const commentInputRef = useRef(null);
  const focusCommentInput = () => {
    if (!commentInputRef.current) return;
    commentInputRef.current.focus();
    // Focus calls made during the modal animation are frequently dropped on
    // Android and iOS, so retry once the transition has settled.
    if (Platform.OS !== 'web') {
      setTimeout(() => commentInputRef.current?.focus(), 300);
    }
  };

  const syncTableHorizontalScroll = (event, targetRef) => {
    targetRef.current?.scrollTo({
      x: event.nativeEvent.contentOffset.x,
      animated: false,
    });
  };

  useEffect(() => {
    if (visible) {
      setRows((calculations || []).filter((row) => !row.deletedAt).map(normalizeCalculation));
    }
  }, [visible, calculations]);

  useEffect(() => {
    if (visible) {
      const today = getDateKey(new Date());
      setFromDate(today);
      setToDate(today);
      setCalendarRangeApplied(false);
      setSearchVisible(false);
      setSearchText('');
    }
  }, [visible]);

  const searchValue = searchText.trim().toLowerCase();
  const rowIndexes = useMemo(() => new Map(rows.map((row, index) => [row.id, index])), [rows]);
  const filteredRows = useMemo(() => getTablePaymentRows(rows).filter((r) => {
    if (searchValue && !String(r.title || '').toLowerCase().includes(searchValue)) {
      return false;
    }

    const dateKey = getDateKey(getTableRowDate(r));

    if ((!searchValue || calendarRangeApplied) && (fromDate || toDate)) {
      const t = parseDateKeyToTime(dateKey);
      const firstT = fromDate ? parseDateKeyToTime(fromDate) : 0;
      const lastT = toDate ? parseDateKeyToTime(toDate) : Infinity;
      const fromT = Math.min(firstT, lastT);
      const toT = Math.max(firstT, lastT) + (toDate ? 86399999 : 0);
      if (t < fromT || t > toT) return false;
    }

    return true;
  }).sort((first, second) => (
    new Date(second.savedAt || second.createdAt).getTime()
    - new Date(first.savedAt || first.createdAt).getTime()
  )), [rows, searchValue, fromDate, toDate, calendarRangeApplied]);

  const getFilterLabel = () => {
    if (searchValue && !calendarRangeApplied) return t('All Dates');
    if (fromDate && toDate) {
      if (fromDate === toDate) return fromDate;
      return `${fromDate} ➔ ${toDate}`;
    }
    if (fromDate) {
      return `${t('From')} ${fromDate}`;
    }
    if (toDate) {
      return `${t('To')} ${toDate}`;
    }
    if (!fromDate && !toDate) {
      return t("All Dates");
    }
    return `${fromDate || t("Start")} - ${toDate || t("End")}`;
  };

  const handleCellChange = (index, field, value) => {
    setRows((prev) => {
      const updated = prev.map((item, idx) => {
        if (idx !== index) return item;
        const nextItem = { ...item, [field]: value };
        if (field === 'info') {
          nextItem.expression = value;
        }
        return nextItem;
      });
      return updated;
    });
  };

  const handleNumberCellFocus = (index, field) => {
    initialValuesRef.current[`${index}-${field}`] = String(rows[index]?.[field] ?? '');
  };

  const handleNumberCellBlur = (index, field) => {
    const initial = initialValuesRef.current[`${index}-${field}`];
    if (initial === undefined) return;
    delete initialValuesRef.current[`${index}-${field}`];

    const current = String(rows[index]?.[field] ?? '');
    const trimmedInitial = initial.trim();
    const trimmedCurrent = current.trim();

    if (trimmedInitial !== trimmedCurrent) {
      const fieldLabels = {
        cred: t("Cred"),
        fact: t("Fact"),
        fcash: t("Fcash"),
        info: t("Info"),
      };
      const fieldName = fieldLabels[field] || field;
      const rowTitle = rows[index]?.title?.trim() || t('Row #{{number}}', { number: index + 1 });

      setWarningModal({
        visible: true,
        type: 'change_number',
        title: t("Confirm Number Change"),
        message: t('Change {{field}} for "{{name}}"?', { field: fieldName, name: rowTitle }),
        rowIndex: index,
        field,
        fieldName,
        oldValue: initial,
        newValue: current,
        rowTitle,
      });
    }
  };

  const promptDeleteRow = (index) => {
    const row = rows[index];
    const rowTitle = row?.title?.trim() || t('Row #{{number}}', { number: index + 1 });
    setWarningModal({
      visible: true,
      type: 'delete_line',
      title: t("Confirm Line Deletion"),
      message: t('Delete "{{name}}"? You can restore it from History later.', { name: rowTitle }),
      rowIndex: index,
      rowTitle,
      field: null,
      fieldName: '',
      oldValue: '',
      newValue: '',
    });
  };

  const commitChange = async (change) => {
    setSaving(true);
    try {
      await onUpdateCalculations(change);
      return true;
    } catch (error) {
      setRows((calculations || []).filter((row) => !row.deletedAt).map(normalizeCalculation));
      Alert.alert(t("Change not saved"), error?.message || t("Please try again."));
      return false;
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmWarning = async () => {
    if (saving) return;
    let saved = false;
    if (warningModal.type === 'delete_line') {
      saved = await commitChange({ type: 'delete', id: rows[warningModal.rowIndex].id });
    } else if (warningModal.type === 'change_number') {
      if (['cred', 'fact', 'fcash'].includes(warningModal.field)) {
        const normalized = String(warningModal.newValue).trim().replace(/,/g, '');
        if (normalized && !Number.isFinite(Number(normalized))) {
          Alert.alert(t('Invalid amount'), t('Enter a valid amount.'));
          return;
        }
      }
      saved = await commitChange({ type: 'edit', id: rows[warningModal.rowIndex].id, changes: { [warningModal.field]: warningModal.newValue } });
    }
    if (saved) setWarningModal({ visible: false, type: null });
  };

  const handleCancelWarning = () => {
    if (saving) return;
    if (warningModal.type === 'change_number') {
      const updated = rows.map((item, idx) => {
        if (idx !== warningModal.rowIndex) return item;
        const reverted = { ...item, [warningModal.field]: warningModal.oldValue };
        if (warningModal.field === 'info') {
          reverted.expression = warningModal.oldValue;
        }
        return reverted;
      });
      setRows(updated);
    }
    setWarningModal({ visible: false, type: null });
  };

  const handleSaveText = async () => {
    if (saving || textModal.rowId === null) return;
    const saved = await commitChange({ type: 'edit', id: textModal.rowId, changes: { [textModal.field]: textModal.text } });
    if (saved) setTextModal((prev) => ({ ...prev, visible: false, rowId: null, text: '' }));
  };

  const handleCancelText = () => {
    if (saving) return;
    setTextModal((prev) => ({ ...prev, visible: false, rowId: null, text: '' }));
  };

  const handleAddRow = () => {
    setFromDate('');
    setToDate('');
    setCalendarRangeApplied(true);
    setSearchText('');
    const now = new Date().toISOString();
    const newRow = {
      id: `${Date.now()}-${Math.random()}`,
      createdAt: now,
      savedAt: now,
      title: '',
      info: '',
      expression: '',
      comment: '',
      cred: '',
      fact: '',
      fcash: '',
      type: 'Add',
      value: '',
    };
    commitChange({ type: 'add', row: newRow });
  };

  const filterSummary = [
    searchText.trim() ? `${t('Name')}: ${searchText.trim()}` : '',
    fromDate || toDate ? `${t('Date')}: ${getFilterLabel()}` : '',
  ].filter(Boolean).join(' | ');

  const { info: infoGrandTotal, sections: sectionTotals, paidOff: paidOffTotal } = useMemo(
    () => getTableTotals(filteredRows), [filteredRows],
  );
  const hasAnyTotals = infoGrandTotal.hasValue || sectionTotals.cred || sectionTotals.fact || sectionTotals.fcash || paidOffTotal;
  const totalLabel = infoGrandTotal.hasValue ? `${t('TOTAL')}: ${pretty(String(Math.round(infoGrandTotal.total * 10000) / 10000))}` : t("TOTAL");

  const handleSaveCsv = async () => {
    const csv = buildTableCsv(filteredRows);
    const fileName = `calculator-table-${new Date().toISOString().slice(0, 10)}.csv`;
    if (Platform.OS === 'web' && typeof navigator !== 'undefined' && typeof File !== 'undefined' && navigator.share) {
      const file = new File([`\ufeff${csv}`], fileName, { type: 'text/csv;charset=utf-8' });
      if (!navigator.canShare || navigator.canShare({ files: [file] })) {
        try { await navigator.share({ files: [file], title: fileName }); return; }
        catch (error) { if (error?.name === 'AbortError') return; }
      }
    }
    if (downloadCsv(csv, fileName)) {
      Alert.alert(t('CSV download started'), t('CSV download has started.'));
      return;
    }

    try {
      const uri = `${FileSystem.cacheDirectory}${fileName}`;
      await FileSystem.writeAsStringAsync(uri, `\ufeff${csv}`);
      await Sharing.shareAsync(uri, { mimeType: 'text/csv', UTI: 'public.comma-separated-values-text' });
      Alert.alert(t('CSV ready'), t('CSV is ready to save or share.'));
    } catch (error) {
      Alert.alert(t('CSV export failed'), error?.message || t('Please try again.'));
    }
  };

  useEffect(() => {
    if (!visible || !requestedAction) return;
    if (requestedAction === 'csv') void handleSaveCsv();
    if (requestedAction === 'calendar') setDateDropdownVisible(true);
    onRequestedActionHandled?.();
  }, [visible, requestedAction]);

  const handleDriveUpload = async (format) => {
    if (driveUploadBusy) return;

    if (format === 'pdf' && Platform.OS === 'web') {
      Alert.alert(t("PDF upload unavailable"), t("Google Drive PDF upload requires an Android or iOS build. Use Save PDF on web."));
      return;
    }

    if (!driveAuthorization.configured) {
      Alert.alert(t("Google Drive setup required"), t("Add EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID before uploading to Google Drive."));
      return;
    }

    if (!driveAuthorization.ready) {
      Alert.alert(t("Google Drive is not ready"), t("Please wait a moment and try again. If this continues, restart the app after rebuilding it."));
      return;
    }

    setDriveUploadBusy(true);
    try {
      const accessToken = await driveAuthorization.authorize();
      if (!accessToken) {
        Alert.alert(t("Google Drive sign-in cancelled"), t("Sign in to Google to upload the table."));
        return;
      }

      const fileName = buildDriveExportFileName(filteredRows, format);
      if (format === 'csv') {
        await uploadFileToGoogleDrive({
          accessToken,
          fileName,
          mimeType: 'text/csv',
          content: `\ufeff${buildTableCsv(filteredRows)}`,
        });
      } else {
        const pdfUri = await createPdfUri(filteredRows, filterSummary);
        const pdfResponse = await fetch(pdfUri);
        const pdfBlob = await pdfResponse.blob();
        await uploadFileToGoogleDrive({
          accessToken,
          fileName,
          mimeType: 'application/pdf',
          content: pdfBlob,
        });
      }
      Alert.alert('Google Drive', t('Saved to {{path}}', { path: `Calculator/${fileName}` }));
    } catch (error) {
      Alert.alert(t("Google Drive upload failed"), error?.message || t("The upload could not be completed."));
    } finally {
      setDriveUploadBusy(false);
    }
  };

  const exportPdf = async (options) => {
    try {
      const result = await shareAsPdf(filteredRows, options, filterSummary);
      if (result === 'print') {
        Alert.alert(t('Print dialog opened'), t('Use the browser print dialog to save or print the table.'));
      } else {
        Alert.alert(t('PDF ready'), t('PDF is ready to save or share.'));
      }
    } catch (error) {
      Alert.alert(t('PDF export failed'), error?.message || t('Please try again.'));
    }
  };

  const saveTableAsPdf = () =>
    exportPdf({
      UTI: 'com.adobe.pdf',
      mimeType: 'application/pdf',
    });

  const shareTable = () =>
    exportPdf({
      mimeType: 'application/pdf',
    });

  const handleClose = () => {
    if (saving || warningModal.visible) return;
    const dirtyIndex = rows.findIndex((row) => {
      const saved = (calculations || []).find((item) => (item.id || item.createdAt) === row.id);
      return saved && ['info', 'cred', 'fact', 'fcash'].some((field) => String(row[field] ?? '') !== String(normalizeCalculation(saved)[field] ?? ''));
    });
    if (dirtyIndex !== -1) {
      const row = rows[dirtyIndex];
      const saved = normalizeCalculation(calculations.find((item) => (item.id || item.createdAt) === row.id));
      const field = ['info', 'cred', 'fact', 'fcash'].find((key) => String(row[key] ?? '') !== String(saved[key] ?? ''));
      initialValuesRef.current[`${dirtyIndex}-${field}`] = String(saved[field] ?? '');
      handleNumberCellBlur(dirtyIndex, field);
      return;
    }
    const pending = Object.keys(initialValuesRef.current)[0];
    if (pending) {
      const [index, field] = pending.split('-');
      handleNumberCellBlur(Number(index), field);
      return;
    }
    onClose();
  };

  return (
    <PanelModal inline={inline} animationType="fade" transparent visible={visible} onRequestClose={() => actionsVisible ? setActionsVisible(false) : handleClose()}>
      <KeyboardModalFrame style={[styles.modalBackdrop, styles.tableModalBackdrop, inline && { padding: 0, backgroundColor: 'transparent' }]} onKeyboardVisibilityChange={setKeyboardVisible}>
        <View style={[styles.tablePanel, { pointerEvents: saving ? 'none' : 'auto' }, !inline && Platform.OS !== 'web' && { paddingTop: Math.max(StyleSheet.flatten(styles.tablePanel).padding || 0, insets.top + 4) }, inline && { maxWidth: '100%', padding: compactLandscape ? 4 : 16, paddingBottom: compactLandscape ? 4 : 16, minHeight: 0 }, compactLandscape && { position: 'relative' }]}>
          {!compactLandscape && <View style={{ flexDirection: 'row', direction: 'ltr', flexWrap: 'nowrap', marginBottom: 3, alignItems: 'stretch' }}>
            <Pressable onPress={() => setHistoryVisible(true)} disabled={saving} style={({ pressed }) => [styles.authButton, { width: compactLandscape ? undefined : '50%', minHeight: Platform.OS !== 'web' ? 56 : undefined, paddingVertical: Platform.OS !== 'web' ? 14 : undefined, flexGrow: 0, flexShrink: 0, minWidth: 0, alignItems: 'center', justifyContent: 'center' }, pressed && styles.pressed]} accessibilityRole="button">
              <ButtonLabel numberOfLines={1} style={[styles.authButtonText, { textAlign: 'center' }]}>{t('History')}</ButtonLabel>
            </Pressable>
          </View>}
          {saving ? <Text style={{ color: '#cbd5e1' }}>{t("Saving...")}</Text> : null}
          <View style={styles.tableTopHeader}>
            <View style={styles.tableTitleGroup}>
              <Text style={[styles.listTitle, styles.tableTitle]}>{t("Calculator table")}</Text>
              {compactLandscape && <Pressable onPress={() => setHistoryVisible(true)} disabled={saving} style={({ pressed }) => [styles.searchIconButton, { width: Platform.OS !== 'web' ? 36 : 28, height: Platform.OS !== 'web' ? 36 : 28 }, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel={t('History')}>
                <Ionicons name="time-outline" size={16} color="#f8fafc" />
              </Pressable>}
              <Pressable
                style={({ pressed }) => [styles.searchIconButton, searchVisible && styles.searchIconButtonActive, pressed && styles.pressed]}
                onPress={() => setSearchVisible(current => !current)}
                accessibilityRole="button" accessibilityLabel={t('Search names...')} accessibilityState={{ expanded: searchVisible }}>
                <Text style={styles.searchIcon}>⌕</Text>
              </Pressable>
            </View>
            {searchVisible ? (
              <View style={styles.searchInputContainer}>
                <TextInput
                  autoFocus
                  value={searchText}
                  onChangeText={setSearchText}
                  placeholder={t("Search names...")}
                  placeholderTextColor="#94a3b8"
                  style={styles.tableSearchInput}
                />
                {searchText ? (
                  <Pressable onPress={() => setSearchText('')} style={({ pressed }) => [styles.searchClearButton, pressed && styles.pressed]}>
                    <Text style={styles.searchClearText}>×</Text>
                  </Pressable>
                ) : null}
              </View>
            ) : null}
            <Pressable style={({ pressed }) => [styles.dateDropdownButton, pressed && styles.pressed]}
              onPress={() => setDateDropdownVisible(true)} accessibilityRole="button" accessibilityLabel={t('Choose date range')}>
              <Text style={styles.dateDropdownButtonText}>
                📅 {getFilterLabel()}
              </Text>
              <Text style={styles.dateDropdownArrow}>▼</Text>
            </Pressable>
          </View>
          <Text style={styles.listSubtitle} accessibilityLiveRegion="polite">
            {filteredRows.length === rows.length
              ? t('Rows: {{count}}', { count: rows.length })
              : t('Rows: {{shown}} / {{total}}', { shown: filteredRows.length, total: rows.length })}
          </Text>
          <ScrollView
            ref={tableHeaderScrollRef}
            horizontal
            scrollEnabled={false}
            showsHorizontalScrollIndicator={false}
            style={[styles.tableHeaderScroll, tableEdgeToEdge]}
          >
            <View style={styles.tableHeaderRow}>
                  <View style={[styles.tableHeaderCell, styles.rowNumberColumn]}>
                    <Text style={styles.tableHeaderText}>#</Text>
                  </View>
                  <View style={[styles.tableHeaderCell, styles.nameColumn]}>
                    <Text style={styles.tableHeaderText}>{t("Name")}</Text>
                  </View>
                  <View style={[styles.tableHeaderCell, styles.infoColumn]}>
                    <Text style={styles.tableHeaderText}>{t("Info")}</Text>
                  </View>
                  <View style={[styles.tableHeaderCell, styles.commentsColumn]}>
                    <Text style={styles.tableHeaderText}>{t("Comments")}</Text>
                  </View>
                  <View style={[styles.tableHeaderCell, styles.credColumn, styles.headerCred]}>
                    <Text adjustsFontSizeToFit minimumFontScale={0.7} numberOfLines={2} style={[styles.tableHeaderText, styles.tableHeaderTextCompact]}>{columnLabel('Cred', 'Debt')}</Text>
                  </View>
                  <View style={[styles.tableHeaderCell, styles.factColumn, styles.headerFact]}>
                    <Text adjustsFontSizeToFit minimumFontScale={0.7} numberOfLines={2} style={[styles.tableHeaderText, styles.tableHeaderTextCompact]}>{columnLabel('Fact', 'Invoice')}</Text>
                  </View>
                  <View style={[styles.tableHeaderCell, styles.fcashColumn, styles.headerFcash]}>
                    <Text adjustsFontSizeToFit minimumFontScale={0.7} numberOfLines={2} style={[styles.tableHeaderText, styles.tableHeaderTextCompact]}>{columnLabel('Fcash', 'Cash Invoice')}</Text>
                  </View>
                  <View style={[styles.tableHeaderCell, styles.paidOffColumn, styles.headerPaidOff]}>
                    <Text style={styles.tableHeaderText}>{t('Paid off')}</Text>
                  </View>
                  <View style={[styles.tableHeaderCell, styles.actionColumn]}>
                    <Text style={styles.tableHeaderText}></Text>
                  </View>
            </View>
          </ScrollView>
          <View
            style={[styles.tableVerticalScroll, tableEdgeToEdge, compactLandscape && { marginBottom: 0 }]}
            onLayout={inline ? event => {
              const { width: nextWidth, height: nextHeight } = event.nativeEvent.layout;
              setTableViewportWidth(current => current === nextWidth ? current : nextWidth);
              setTableViewportHeight(current => current === nextHeight ? current : nextHeight);
            } : undefined}
          >
            <ScrollView
              ref={tableBodyScrollRef}
              horizontal
              style={[{ flex: 1 }, compactLandscape && { height: tableViewportHeight || undefined }]}
              contentContainerStyle={{ height: compactLandscape && tableViewportHeight ? tableViewportHeight : '100%' }}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="none"
              nestedScrollEnabled
              directionalLockEnabled
              alwaysBounceHorizontal={false}
              onScroll={(event) => syncTableHorizontalScroll(event, tableHeaderScrollRef)}
              scrollEventThrottle={16}
            >
              {/* Keep the vertical viewport bounded so offscreen rows can unmount. */}
              <FlatList
                style={{ width: fixedWidth + contentWidth * columnScale, height: compactLandscape && tableViewportHeight ? tableViewportHeight : '100%' }}
                data={filteredRows}
                keyExtractor={(item) => String(item.id)}
                keyboardShouldPersistTaps="handled"
                keyboardDismissMode="none"
                nestedScrollEnabled
                removeClippedSubviews={false}
                initialNumToRender={12}
                maxToRenderPerBatch={8}
                windowSize={7}
                renderItem={({ item: calc, index: idx }) => {
                    const realIndex = rowIndexes.get(calc.id);
                    const index = realIndex ?? idx;

                    return (
                      <View key={calc.id || `${calc.createdAt}-${index}`} style={styles.tableBodyRow}>
                      <View style={[styles.tableCell, styles.rowNumberColumn]}>
                        <Text style={styles.tableCellText}>{idx + 1}</Text>
                      </View>
                      {/* Name section */}
                      <View style={[styles.tableCell, styles.nameColumn]}>
                        <View style={styles.shareCellRow}>
                          <Pressable
                            style={({ pressed }) => [styles.cellPressable, styles.nameInput, pressed && styles.pressed]}
                            accessibilityRole="button"
                            accessibilityLabel={t("Name") + ': ' + (calc.title || '')}
                            onPress={() => setRenameName(calc.title || '')}
                          >
                            <Text style={[styles.cellPressableText, calc.sharedAt && styles.sentRowTitle, !calc.title && { color: '#64748b' }]} numberOfLines={1}>
                              {calc.title || t("Name")}
                            </Text>
                          </Pressable>
                          <Pressable
                            disabled={calc.paymentOnly}
                            onPress={() => {
                              void commitChange({ type: 'markShared', id: calc.id });
                              void shareRowSummary(calc);
                            }}
                            style={({ pressed }) => [styles.shareRowButton, pressed && styles.pressed]}
                            hitSlop={{ top: 8, bottom: 8, left: 0, right: 4 }}
                            accessibilityLabel="Share this row"
                          >
                            <Text style={styles.shareRowButtonText}>↗</Text>
                          </Pressable>
                        </View>
                        {calc.savedAt ? (
                          <Text style={styles.cellDateText}>
                            {formatSavedDate(calc.savedAt || calc.createdAt)}
                          </Text>
                        ) : null}
                      </View>

                      {/* Info section */}
                      <View style={[styles.tableCell, styles.infoColumn]}>
                        <Pressable
                          style={({ pressed }) => [styles.cellPressable, pressed && styles.pressed]}
                          accessibilityRole="button"
                          accessibilityLabel={t("Formula / Info")}
                          disabled={calc.paymentOnly}
                          onPress={() => setTextModal({ visible: true, rowId: calc.id, field: 'info', text: calc.info || '' })}
                        >
                          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ flexGrow: 1 }}>
                            <Text style={[styles.cellPressableText, !calc.info && { color: '#64748b' }]}>
                              {calc.info || t("Formula / Info")}
                            </Text>
                          </ScrollView>
                        </Pressable>
                      </View>

                      {/* Comments section (formerly Add) */}
                      <View style={[styles.tableCell, styles.commentsColumn]}>
                        <Pressable
                          style={({ pressed }) => [styles.cellPressable, pressed && styles.pressed]}
                          onPress={() => setTextModal({ visible: true, rowId: calc.id, field: 'comment', text: calc.comment || '' })}
                          disabled={calc.paymentOnly}
                        >
                          <Text
                            style={[styles.cellPressableText, !calc.comment && { color: '#64748b' }]}
                            numberOfLines={1}
                          >
                            {calc.comment || t("Comment...")}
                          </Text>
                        </Pressable>
                      </View>

                      {/* Cred section */}
                      <View style={[styles.tableCell, styles.credColumn, calc.cred ? styles.savedItemRed : null]}>
                        <TextInput
                          style={[styles.cellInput, styles.cellInputNumber]}
                          value={String(calc.cred ?? '')}
                          editable={!calc.paymentOnly}
                          onChangeText={(text) => handleCellChange(index, 'cred', text)}
                          onFocus={() => handleNumberCellFocus(index, 'cred')}
                          onBlur={() => handleNumberCellBlur(index, 'cred')}
                          placeholder="—"
                          placeholderTextColor="#64748b"
                          keyboardType="numeric"
                        />
                      </View>

                      {/* Fact section */}
                      <View style={[styles.tableCell, styles.factColumn, calc.fact ? styles.savedItemPurple : null]}>
                        <TextInput
                          style={[styles.cellInput, styles.cellInputNumber]}
                          value={String(calc.fact ?? '')}
                          editable={!calc.paymentOnly}
                          onChangeText={(text) => handleCellChange(index, 'fact', text)}
                          onFocus={() => handleNumberCellFocus(index, 'fact')}
                          onBlur={() => handleNumberCellBlur(index, 'fact')}
                          placeholder="—"
                          placeholderTextColor="#64748b"
                          keyboardType="numeric"
                        />
                      </View>

                      {/* Fcash section */}
                      <View style={[styles.tableCell, styles.fcashColumn, calc.fcash ? styles.savedItemBlue : null]}>
                        <TextInput
                          style={[styles.cellInput, styles.cellInputNumber]}
                          value={String(calc.fcash ?? '')}
                          editable={!calc.paymentOnly}
                          onChangeText={(text) => handleCellChange(index, 'fcash', text)}
                          onFocus={() => handleNumberCellFocus(index, 'fcash')}
                          onBlur={() => handleNumberCellBlur(index, 'fcash')}
                          placeholder="—"
                          placeholderTextColor="#64748b"
                          keyboardType="numeric"
                        />
                      </View>

                      {/* Delete action */}
                      <View style={[styles.tableCell, styles.paidOffColumn]}>
                        <Text style={styles.paidOffText}>{paidOffText(calc, t)}</Text>
                      </View>
                      <View style={[styles.tableCell, styles.actionColumn]}>
                        {!calc.paymentOnly && <Pressable onPress={() => promptDeleteRow(index)} style={({ pressed }) => [styles.deleteButton, pressed && styles.pressed]} hitSlop={8}>
                          <Text style={styles.deleteButtonText}>✕</Text>
                        </Pressable>}
                      </View>
                    </View>
                  );
                }}
                ListEmptyComponent={
                  <Text style={styles.emptyList}>
                    {searchValue
                      ? t('No matching names.')
                      : fromDate || toDate
                      ? t('No saved calculations in this date range.')
                      : t("No saved calculations yet.")}
                  </Text>
                }
                ListFooterComponent={
                  filteredRows.length > 0 && hasAnyTotals ? (
                  <View style={styles.tableTotalRow}>
                    <View style={[styles.tableCell, styles.rowNumberColumn, styles.totalSummaryCell]} />
                    <View style={[styles.tableCell, styles.nameColumn, styles.totalSummaryCell]} />
                    <View style={[styles.tableCell, styles.infoColumn, styles.totalSummaryCell]}>
                      <Text style={styles.totalSummaryLabel}>{totalLabel}</Text>
                    </View>
                    <View style={[styles.tableCell, styles.commentsColumn, styles.totalSummaryCell]} />
                    <View style={[styles.tableCell, styles.credColumn, styles.totalSummaryCell]}>
                      <Text style={styles.totalSummaryValue}>{sectionTotals.cred ? pretty(String(Math.round(sectionTotals.cred * 10000) / 10000)) : '-'}</Text>
                    </View>
                    <View style={[styles.tableCell, styles.factColumn, styles.totalSummaryCell]}>
                      <Text style={styles.totalSummaryValue}>{sectionTotals.fact ? pretty(String(Math.round(sectionTotals.fact * 10000) / 10000)) : '-'}</Text>
                    </View>
                    <View style={[styles.tableCell, styles.fcashColumn, styles.totalSummaryCell]}>
                      <Text style={styles.totalSummaryValue}>{sectionTotals.fcash ? pretty(String(Math.round(sectionTotals.fcash * 10000) / 10000)) : '-'}</Text>
                    </View>
                    <View style={[styles.tableCell, styles.paidOffColumn, styles.totalSummaryCell]}>
                      <Text style={[styles.totalSummaryValue, styles.paidOffText]}>{paidOffTotal ? formatNumberDisplay(String(Math.round(paidOffTotal * 10000) / 10000)) : '-'}</Text>
                    </View>
                    <View style={[styles.tableCell, styles.actionColumn, styles.totalSummaryCell]} />
                  </View>
                ) : null
                }
              />
            </ScrollView>
          </View>
          <View style={[styles.tableFooter, { zIndex: 11 }, compactLandscape && { position: 'absolute', right: 0, bottom: 0, paddingBottom: 0 }, keyboardVisible && { display: 'none' }]}>
            <TableActionsMenu floating={compactLandscape} open={actionsVisible} onToggle={() => setActionsVisible(value => !value)} onDismiss={() => setActionsVisible(false)} actions={[
              { id: 'add', label: t('+ Add Row'), onPress: handleAddRow },
              { id: 'exportFiltered', label: t('Export filtered lines'), onPress: handleSaveCsv, disabled: !filteredRows.length },
              { id: 'pdf', label: t('Save PDF'), onPress: saveTableAsPdf },
              { id: 'csv', label: t('Save CSV'), onPress: handleSaveCsv },
              { id: 'share', label: t('Share'), onPress: shareTable },
              { id: 'drivePdf', label: driveUploadBusy ? t('Connecting...') : t('Drive PDF'), onPress: () => handleDriveUpload('pdf'), disabled: driveUploadBusy },
              { id: 'driveCsv', label: driveUploadBusy ? t('Connecting...') : t('Drive CSV'), onPress: () => handleDriveUpload('csv'), disabled: driveUploadBusy },
            ]} />
            {!inline && <Pressable onPress={handleClose} style={({ pressed }) => [styles.closeButton, styles.listCloseButton, styles.tableCloseButton, pressed && styles.pressed]}>
              <ButtonLabel style={styles.closeButtonText}>{t("Close")}</ButtonLabel>
            </Pressable>}
          </View>
        </View>
      </KeyboardModalFrame>

      {/* Warning Confirmation Modal */}
      <Modal
        animationType="fade"
        transparent
        visible={warningModal.visible}
        onRequestClose={handleCancelWarning}
      >
        <KeyboardModalFrame style={styles.warningBackdrop}>
          <View style={[styles.warningPanel, { flexShrink: 1 }]}>
            <ScrollView keyboardShouldPersistTaps="handled" style={{ flexShrink: 1 }}>
            <View style={styles.warningHeaderRow}>
              <View
                style={[
                  styles.warningIconContainer,
                  warningModal.type === 'delete_line'
                    ? styles.warningIconDelete
                    : styles.warningIconChange,
                ]}
              >
                <Text style={styles.warningIconText}>
                  {warningModal.type === 'delete_line' ? '🗑️' : '⚠️'}
                </Text>
              </View>
              <Text style={styles.warningTitle}>{warningModal.title}</Text>
            </View>

            <Text style={styles.warningMessage}>{warningModal.message}</Text>

            {warningModal.type === 'change_number' ? (
              <View style={styles.warningPreviewBox}>
                <View style={styles.warningPreviewCol}>
                  <Text style={styles.warningPreviewLabel}>{t("Original")}</Text>
                  <Text style={styles.warningPreviewOld}>
                    {warningModal.oldValue || t("(empty)")}
                  </Text>
                </View>
                <Text style={styles.warningPreviewArrow}>➔</Text>
                <View style={styles.warningPreviewCol}>
                  <Text style={styles.warningPreviewLabel}>{t("New")}</Text>
                  <Text style={styles.warningPreviewNew}>
                    {warningModal.newValue || t("(empty)")}
                  </Text>
                </View>
              </View>
            ) : null}

            </ScrollView>
            <View style={[styles.warningActions, { flexShrink: 0 }]}>
              <Pressable
                onPress={handleCancelWarning}
                style={({ pressed }) => [styles.closeButton, styles.warningCancelButton, pressed && styles.pressed]}
              >
                <ButtonLabel style={styles.warningCancelText}>{t("Cancel")}</ButtonLabel>
              </Pressable>
              <Pressable
                onPress={handleConfirmWarning}
                disabled={saving}
                style={({ pressed }) => [
                  styles.closeButton,
                  warningModal.type === 'delete_line'
                    ? styles.warningConfirmButtonDelete
                    : styles.warningConfirmButton,
                  pressed && styles.pressed,
                ]}
              >
                <ButtonLabel style={styles.warningConfirmText}>
                  {warningModal.type === 'delete_line' ? t("Confirm Delete") : t("Confirm")}
                </ButtonLabel>
              </Pressable>
            </View>
          </View>
        </KeyboardModalFrame>
      </Modal>

      {/* Name, Info and Comments Editor Modal */}
      <Modal
        animationType="fade"
        transparent
        visible={textModal.visible}
        onRequestClose={handleCancelText}
        onShow={focusCommentInput}
      >
        <KeyboardModalFrame style={styles.commentModalBackdrop}>
          <View style={[styles.commentModalPanel, { flexShrink: 1 }]}>
            <ScrollView keyboardShouldPersistTaps="handled" style={{ flexShrink: 1 }}>
            <Text style={styles.commentModalTitle}>{t(textModal.field === 'title' ? "Name" : textModal.field === 'info' ? "Formula / Info" : "Edit Comment")}</Text>
            <TextInput
              ref={commentInputRef}
              style={styles.commentModalInput}
              value={textModal.text}
              onChangeText={(text) => setTextModal((prev) => ({ ...prev, text }))}
              placeholder={t(textModal.field === 'title' ? "Name" : textModal.field === 'info' ? "Formula / Info" : "Enter your comment here...")}
              editable={!saving}
              placeholderTextColor="#64748b"
              multiline={textModal.field !== 'title'}
              autoCorrect={textModal.field !== 'title'}
              accessibilityLabel={t(textModal.field === 'title' ? "Name" : textModal.field === 'info' ? "Formula / Info" : "Edit Comment")}
              autoFocus
              showSoftInputOnFocus
            />
            </ScrollView>
            <View style={[styles.commentModalActions, { flexShrink: 0 }]}>
              <Pressable
                onPress={handleCancelText}
                disabled={saving}
                style={({ pressed }) => [styles.commentModalCancelButton, pressed && styles.pressed]}
              >
                <ButtonLabel style={styles.commentModalButtonText}>{t("Cancel")}</ButtonLabel>
              </Pressable>
              <Pressable
                onPress={handleSaveText}
                disabled={saving}
                style={({ pressed }) => [styles.commentModalSaveButton, pressed && styles.pressed]}
              >
                <ButtonLabel style={styles.commentModalButtonText}>{t("Save")}</ButtonLabel>
              </Pressable>
            </View>
          </View>
        </KeyboardModalFrame>
      </Modal>

      {/* Date Filter Dropdown Modal */}
      <Modal
        animationType="fade"
        transparent
        visible={dateDropdownVisible}
        onRequestClose={() => setDateDropdownVisible(false)}
      >
        <KeyboardModalFrame style={styles.dropdownBackdrop}>
          <Pressable
            silent
            accessibilityRole="button"
            accessibilityLabel="Dismiss date picker"
            style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 }}
            onPress={() => setDateDropdownVisible(false)}
          />
          <View style={[styles.dropdownPanel, { maxHeight: '90%' }]}>
            <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: 4 }}>
              <Text style={styles.dropdownTitle}>{t("Choose date range")}</Text>
              {dateDropdownVisible && <DateRangeCalendar fromDate={fromDate} toDate={toDate} onChange={(from, to) => { setFromDate(from); setToDate(to); }} onAllDates={() => { setFromDate(''); setToDate(''); setCalendarRangeApplied(true); setDateDropdownVisible(false); }} onApply={() => { setCalendarRangeApplied(true); setDateDropdownVisible(false); }} />}
              <Text style={styles.listSubtitle}>{getFilterLabel()}</Text>
              <Text style={styles.listSubtitle}>{t('Rows in range')}: {filteredRows.length}</Text>
            </ScrollView>
          </View>
        </KeyboardModalFrame>
      </Modal>
      {renameName !== null && <RenameNameModal name={renameName} calculations={calculations || []} onUpdate={onUpdateCalculations} onClose={() => setRenameName(null)} onRenamed={(title, names) => { if (names.includes(searchText.trim())) setSearchText(title); }} />}
      <CalculationHistoryModal
        visible={historyVisible}
        calculations={calculations || []}
        saving={saving}
        onChange={commitChange}
        onClose={() => setHistoryVisible(false)}
      />
    </PanelModal>
  );
}
