import Constants from 'expo-constants';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import JSZip from 'jszip';
import { useState } from 'react';
import { InteractionManager, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText } from '@/src/components/AppText';
import { Button } from '@/src/components/Button';
import { Card } from '@/src/components/Card';
import { DateField } from '@/src/components/DateField';
import { ScreenBackground } from '@/src/components/ScreenBackground';
import { ScreenHeader } from '@/src/components/ScreenHeader';
import { Segmented } from '@/src/components/Segmented';
import { useToast } from '@/src/components/Toast';
import { useFinance } from '@/src/store/FinanceContext';
import { colors, spacing } from '@/src/theme';
import {
  buildExport,
  exportCsvFiles,
  exportToJson,
  type ExportFormat,
} from '@/src/utils/exportData';
import { track } from '@/src/utils/telemetry';

function stamp(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export default function ExportDataScreen() {
  const insets = useSafeAreaInsets();
  const { showToast } = useToast();
  const { state, transactionsLoading, accountsLoading, budgetsLoading, goalsLoading, debtsLoading } =
    useFinance();
  const [format, setFormat] = useState<ExportFormat>('json');
  const [from, setFrom] = useState<Date | null>(null);
  const [to, setTo] = useState<Date | null>(null);
  const [busy, setBusy] = useState(false);

  const waiting =
    transactionsLoading || accountsLoading || budgetsLoading || goalsLoading || debtsLoading;

  const exportNow = async () => {
    if (busy) return;
    if (waiting) {
      showToast('Wait for your ledger to finish loading');
      return;
    }
    const available = await Sharing.isAvailableAsync();
    if (!available) {
      showToast('Sharing is not available on this device');
      return;
    }

    setBusy(true);
    try {
      await new Promise<void>((resolve) => {
        InteractionManager.runAfterInteractions(() => resolve());
      });

      const version = Constants.expoConfig?.version || '2.0.0';
      const payload = buildExport(state, { from, to }, version);
      const day = stamp(new Date());
      const cache = FileSystem.cacheDirectory;
      if (!cache) throw new Error('No cache directory');

      let uri: string;
      let mimeType: string;
      let dialogTitle: string;

      if (format === 'json') {
        uri = `${cache}cashflow-export-${day}.json`;
        await FileSystem.writeAsStringAsync(uri, exportToJson(payload));
        mimeType = 'application/json';
        dialogTitle = 'Export CashFlow data';
      } else {
        const zip = new JSZip();
        for (const [name, body] of Object.entries(exportCsvFiles(payload))) {
          zip.file(name, body);
        }
        const base64 = await zip.generateAsync({ type: 'base64' });
        uri = `${cache}cashflow-export-${day}.zip`;
        await FileSystem.writeAsStringAsync(uri, base64, {
          encoding: FileSystem.EncodingType.Base64,
        });
        mimeType = 'application/zip';
        dialogTitle = 'Export CashFlow CSVs';
      }

      await Sharing.shareAsync(uri, { mimeType, dialogTitle, UTI: mimeType });
      track('export_completed');
    } catch {
      showToast('Could not build the export');
    } finally {
      setBusy(false);
    }
  };

  return (
    <ScreenBackground>
      <View style={{ paddingTop: insets.top + spacing.md }}>
        <ScreenHeader title="Export my data" subtitle="Take a copy with you" />
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + spacing.xxxl }]}>
        <Card style={styles.warning}>
          <AppText variant="h3">This file is not encrypted</AppText>
          <AppText variant="caption" color={colors.textSecondary}>
            Treat it like a bank statement. Anyone who opens it can read your
            transactions, accounts, budgets, goals and debts. Store it somewhere
            only you can reach.
          </AppText>
        </Card>

        <View style={styles.block}>
          <AppText variant="label" color={colors.textMuted}>
            Format
          </AppText>
          <Segmented
            options={[
              { value: 'json', label: 'JSON' },
              { value: 'csv', label: 'CSV' },
            ]}
            value={format}
            onChange={setFormat}
          />
          <AppText variant="caption" color={colors.textMuted}>
            {format === 'json'
              ? 'One file with everything, matching the shape in the app.'
              : 'A zip of five CSVs — one each for accounts, transactions, budgets, goals and debts.'}
          </AppText>
        </View>

        <View style={styles.block}>
          <AppText variant="label" color={colors.textMuted}>
            Transaction date range (optional)
          </AppText>
          <View style={styles.dates}>
            <View style={styles.dateField}>
              <DateField
                value={from}
                onChange={setFrom}
                onClear={() => setFrom(null)}
                placeholder="From"
                maximumDate={to ?? new Date()}
              />
            </View>
            <View style={styles.dateField}>
              <DateField
                value={to}
                onChange={setTo}
                onClear={() => setTo(null)}
                placeholder="To"
                minimumDate={from ?? undefined}
                maximumDate={new Date()}
              />
            </View>
          </View>
          <AppText variant="caption" color={colors.textMuted}>
            Leave both empty for the full history. Accounts, budgets, goals and
            debts are always included in full.
          </AppText>
        </View>

        <Button
          label={waiting ? 'Waiting for your data…' : 'Create export'}
          icon="share-outline"
          onPress={exportNow}
          loading={busy}
          disabled={waiting}
        />
      </ScrollView>
    </ScreenBackground>
  );
}

const styles = StyleSheet.create({
  content: {
    paddingHorizontal: spacing.xl,
    gap: spacing.xl,
  },
  warning: {
    gap: spacing.sm,
  },
  block: {
    gap: spacing.sm,
  },
  dates: {
    flexDirection: 'row',
    gap: spacing.md,
  },
  dateField: {
    flex: 1,
  },
});
