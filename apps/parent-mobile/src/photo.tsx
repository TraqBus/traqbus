// One photo to go with a report: taken now or chosen from the phone. Like the web apps it is redrawn
// as a 1600 px JPEG, which fits the server's 2 MB and drops the place it was taken.
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { useState } from 'react';
import { Image, Text, View } from 'react-native';
import { useLang } from './lang.tsx';
import { radius, space } from './theme.ts';
import { Button, ui } from './ui.tsx';

export type Photo = { uri: string; file: { label: string; contentType: 'image/jpeg'; data: string } };
const LONG_SIDE = 1600, MAX_BASE64 = 2_097_152 / 3 * 4;

async function ready({ uri, width, height }: ImagePicker.ImagePickerAsset): Promise<Photo | null> {
  const work = ImageManipulator.manipulate(uri);
  if (Math.max(width, height) > LONG_SIDE) work.resize(width >= height ? { width: LONG_SIDE } : { height: LONG_SIDE });
  const saved = await (await work.renderAsync()).saveAsync({ base64: true, compress: 0.8, format: SaveFormat.JPEG });
  return saved.base64 && saved.base64.length <= MAX_BASE64 ? { uri: saved.uri, file: { label: 'photo.jpg', contentType: 'image/jpeg', data: saved.base64 } } : null;
}

export function PhotoField({ label, photo, onChange }: { label: string; photo: Photo | null; onChange: (photo: Photo | null) => void }) {
  const { t } = useLang();
  const [problem, setProblem] = useState<'photo.denied' | 'photo.failed' | null>(null);
  const [busy, setBusy] = useState(false);
  const pick = async (camera: boolean) => {
    setProblem(null); setBusy(true);
    try {
      if (camera && !(await ImagePicker.requestCameraPermissionsAsync()).granted) { setProblem('photo.denied'); return; }
      const result = await (camera ? ImagePicker.launchCameraAsync : ImagePicker.launchImageLibraryAsync)({ mediaTypes: ['images'] });
      if (result.canceled) return;
      const next = await ready(result.assets[0]);
      if (next) onChange(next); else setProblem('photo.failed');
    } catch { setProblem('photo.failed'); } finally { setBusy(false); }
  };
  return (
    <View style={{ gap: space(1) }}>
      <Text style={ui.label}>{label}</Text>
      {photo ? <>
        <Image source={{ uri: photo.uri }} accessibilityLabel={t('photo.added')} style={{ height: 160, borderRadius: radius.md }} resizeMode="cover" />
        <Button tone="quiet" label={t('photo.remove')} onPress={() => onChange(null)} />
      </> : <>
        <Button tone="quiet" busy={busy} label={t('photo.take')} onPress={() => void pick(true)} />
        <Button tone="quiet" busy={busy} label={t('photo.choose')} onPress={() => void pick(false)} />
      </>}
      {problem && <Text accessibilityRole="alert" style={ui.error}>{t(problem)}</Text>}
    </View>
  );
}
