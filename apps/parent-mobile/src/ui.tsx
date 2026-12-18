// Shared controls: large targets, high contrast (see theme.ts).
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View, type TextInputProps } from 'react-native';
import { color, radius, space, type } from './theme.ts';

export function Button({ label, onPress, tone = 'accent', busy = false, disabled = false }: { label: string; onPress: () => void; tone?: 'accent' | 'danger' | 'quiet'; busy?: boolean; disabled?: boolean }) {
  const bg = tone === 'accent' ? color.accent : tone === 'danger' ? color.danger : color.raised;
  const fg = tone === 'accent' ? color.accentText : color.text;
  const off = busy || disabled;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: off, busy }} disabled={off} onPress={onPress}
      style={({ pressed }) => [ui.button, { backgroundColor: bg, opacity: pressed || off ? 0.6 : 1, transform: [{ scale: pressed ? 0.98 : 1 }] }]}>
      {busy ? <ActivityIndicator color={fg} /> : <Text style={[ui.buttonText, { color: fg }]}>{label}</Text>}
    </Pressable>
  );
}

// A labelled text field; the label is visible and is also the accessible name.
export function Field({ label, ...input }: { label: string } & TextInputProps) {
  return (
    <View style={{ gap: space(1) }}>
      <Text style={ui.label}>{label}</Text>
      <TextInput accessibilityLabel={label} placeholderTextColor={color.muted} style={ui.field} {...input} />
    </View>
  );
}

export const ui = StyleSheet.create({
  button: { minHeight: 56, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space(3) },
  buttonText: { fontSize: type.body, fontWeight: '800' },
  label: { color: color.text, fontSize: type.small, fontWeight: '700' },
  field: { backgroundColor: color.surface, color: color.text, borderRadius: radius.md, paddingHorizontal: space(2), minHeight: 56, fontSize: type.title, borderWidth: 1, borderColor: color.line },
  page: { padding: space(3), gap: space(2) },
  title: { color: color.text, fontSize: type.title, fontWeight: '700' },
  body: { color: color.muted, fontSize: type.body },
  error: { color: color.danger, fontSize: type.body },
});
