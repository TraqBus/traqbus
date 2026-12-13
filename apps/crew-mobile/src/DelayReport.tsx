// The crew reports that the bus is running late (ADR 0015). Advisory only: the school and
// parents are told, the trip runs as planned. Shown on a trip card before start and during a trip.
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { ApiError } from '../../../packages/api-client/src/index.ts';
import { api, crewSession } from './api.ts';
import { useLang } from './lang.tsx';
import { color, radius, space, type } from './theme.ts';
import { Button } from './ui.tsx';

export const DELAY_CHOICES = [5, 10, 15, 20, 30, 45, 60, 90, 120];

export function DelayReport({ school, user, tripId, reported }: { school: string; user: string; tripId: string; reported?: number | null }) {
  const { t } = useLang();
  const [open, setOpen] = useState(false);
  const [minutes, setMinutes] = useState(15);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const current = sent ?? reported ?? null;

  const send = async () => {
    setBusy(true);
    setError(null);
    try {
      const result = await api.reportDelay(crewSession(school, user), tripId, minutes);
      setSent(result.delay.minutes);
      setOpen(false);
    } catch (e) {
      if (e instanceof ApiError) {
        const reason = (e.body as { error?: unknown } | null)?.error;
        setError(e.status === 401 ? t('error.signIn') : t('error.generic', { status: e.status }) + (typeof reason === 'string' ? ` ${reason}` : ''));
      } else setError(t('error.offline'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={{ gap: space(1) }}>
      {current !== null && <Text accessibilityRole="text" style={styles.note}>{sent !== null ? t('delay.sent', { n: current }) : t('delay.current', { n: current })}</Text>}
      {!open && <Button tone="quiet" label={t('delay.report')} onPress={() => setOpen(true)} />}
      {open && (
        <View style={{ gap: space(1) }}>
          <Text style={styles.label}>{t('delay.minutes')}</Text>
          <View accessibilityRole="radiogroup" accessibilityLabel={t('delay.minutes')} style={styles.chips}>
            {DELAY_CHOICES.map(n => (
              <Pressable key={n} accessibilityRole="radio" accessibilityState={{ selected: minutes === n }} accessibilityLabel={t('delay.option', { n })}
                onPress={() => setMinutes(n)} style={[styles.chip, minutes === n && styles.chipOn]}>
                <Text style={[styles.chipText, minutes === n && styles.chipTextOn]}>{t('delay.option', { n })}</Text>
              </Pressable>
            ))}
          </View>
          <Button label={t(busy ? 'delay.sending' : 'delay.send')} busy={busy} onPress={() => void send()} />
          <Button tone="quiet" label={t('delay.close')} disabled={busy} onPress={() => setOpen(false)} />
        </View>
      )}
      {error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  note: { color: color.warn, fontSize: type.small, fontWeight: '600' },
  label: { color: color.text, fontSize: type.small, fontWeight: '700' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space(1) },
  chip: { minHeight: 44, minWidth: 64, paddingHorizontal: space(1.5), borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center', backgroundColor: color.raised },
  chipOn: { backgroundColor: color.accent },
  chipText: { color: color.text, fontSize: type.small, fontWeight: '700' },
  chipTextOn: { color: color.accentText },
  error: { color: color.danger, fontSize: type.small },
});
