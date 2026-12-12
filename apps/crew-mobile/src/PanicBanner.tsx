// Panic on this bus (ADR 0011): the trip's crew sees it, checks the bus and decides whether to
// escalate (transport in-charge or 112). Checked every 15 seconds while the trip screen is open;
// the phone vibrates when a new incident appears. Read only: the school office acknowledges and
// closes incidents. This is not a push, so it reaches the crew only while the app is open.
import { useEffect, useRef, useState } from 'react';
import { Linking, Pressable, StyleSheet, Text, Vibration, View } from 'react-native';
import { locale } from '../../../packages/i18n/src/index.ts';
import type { CrewIncident } from '../../../packages/api-client/src/index.ts';
import { api, crewSession } from './api.ts';
import { useLang } from './lang.tsx';
import { color, radius, space, type } from './theme.ts';

export const PANIC_POLL_MS = 15_000;

export function PanicBanner({ school, user }: { school: string; user: string }) {
  const { t, lang } = useLang();
  const [incidents, setIncidents] = useState<CrewIncident[]>([]);
  const seen = useRef(new Set<string>());

  useEffect(() => {
    let live = true;
    const check = async () => {
      try {
        const list = await api.crewIncidents(crewSession(school, user));
        if (!live) return;
        if (list.some(i => !seen.current.has(i.id))) Vibration.vibrate([0, 800, 300, 800, 300, 800]);
        for (const i of list) seen.current.add(i.id);
        setIncidents(list);
      } catch {
        // Offline or signed out: keep showing what we last knew; the next check retries.
      }
    };
    void check();
    const timer = setInterval(() => void check(), PANIC_POLL_MS);
    return () => { live = false; clearInterval(timer); };
  }, [school, user]);

  if (!incidents.length) return null;
  const i = incidents[0];
  const time = new Date(i.openedAt).toLocaleTimeString(locale(lang), { hour: '2-digit', minute: '2-digit' });
  return (
    <View accessibilityRole="alert" style={styles.box}>
      <Text style={styles.title}>{t('panic.title')}</Text>
      <Text style={styles.body}>{t('panic.body')}</Text>
      <Text style={styles.body}>{t('panic.presses', { n: i.presses, time })}</Text>
      <Text style={styles.body}>{i.acknowledgedAt ? t('panic.seen') : t('panic.notSeen')}</Text>
      <Pressable accessibilityRole="button" onPress={() => void Linking.openURL('tel:112')} style={styles.call}>
        <Text style={styles.callText}>{t('panic.call112')}</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { alignSelf: 'stretch', backgroundColor: '#3A0D12', borderColor: color.danger, borderWidth: 3, borderRadius: radius.md, padding: space(2), marginBottom: space(2), gap: space(1) },
  title: { color: color.danger, fontSize: type.title, fontWeight: '800' },
  body: { color: color.text, fontSize: type.body },
  call: { backgroundColor: color.danger, borderRadius: radius.pill, paddingVertical: space(2), alignItems: 'center', marginTop: space(1) },
  callText: { color: '#fff', fontSize: type.title, fontWeight: '800' },
});
