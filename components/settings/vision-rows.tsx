/**
 * The two rows of Cameras and vision that read more than one field: what the camera is doing right
 * now, with its latest frame, and which kinds of event the pond records.
 */

import { GPressable } from '@/components/ui/g-pressable';
import React, { useMemo, useState, type ReactElement } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { InkChip, InkEdge, InkSkeleton } from '@/components/ui/ink';

import { ContentUnavailable } from '@/components/patterns/content-unavailable';
import { isUnavailable } from '@/models/content-state';
import { useContentState } from '@/view-models/use-content-state';
import { useReloadOnPull } from '@/view-models/use-pull-to-refresh';
import { CameraFrameView } from '@/components/patterns/camera-frame-view';
import { GIcon } from '@/components/ui/g-icon';
import { Spacing } from '@/constants/spacing';
import { cameraIdsOf } from '@/models/extra-cameras';
import { comesWithPackages, EVENT_TYPES, FACE_EVENT_TYPES, toggleWatchedType, watchedTypes, type EventType } from '@/models/vision';
import type { TranslationKey } from '@/services/i18n';
import { selectionTick } from '@/services/haptics';
import type { PondSettings } from '@/services/types';
import { usePondSettings, type UsePondSettings } from '@/view-models/use-pond-settings';
import { useMirroredCameras } from '@/view-models/use-mirrored-cameras';
import { useCameraFrame, useVisionStatus } from '@/view-models/use-vision-status';
import { SwitchRow } from './setting-controls';
import { useSettingsColors, useSettingsMetrics, useSettingsStyles, type SettingsColors, type SettingsMetrics, type SettingsType } from './settings-theme';

/**
 * What the pond's camera is doing, in one sentence, over the frame it is looking at. It is the one
 * thing on its page that wears the edge: the picture is what the page is about, and everything
 * under it is the controls that set it. With more than one camera, chips under the picture show
 * another camera's frame instead; the sentence stays the main camera's, which is what the Pond's
 * status describes.
 */
export function VisionStatusCard() {
  const { t } = useTranslation();
  const router = useRouter();
  const styles = useSettingsStyles(makeStyles);
  const colors = useSettingsColors();
  const m = useSettingsMetrics();
  const { data, loading, error, failed, unsupported, actions } = useVisionStatus(true);
  // The page's pull reads the camera's status too.
  useReloadOnPull(actions.refresh);
  const state = useContentState({ loading: false, failed, hasContent: !failed });

  const settings = usePondSettings().settings;
  const mainCamera = data.status?.camera_id ?? settings?.vision_camera_id ?? '';
  const cameras = useMemo(
    () => (settings && mainCamera ? cameraIdsOf(mainCamera, settings.vision_extra_cameras ?? []) : []),
    [settings, mainCamera],
  );
  const [chosen, setChosen] = useState<string | null>(null);
  // Another camera's frame while one is chosen and still listed; otherwise the main camera's.
  const other = chosen !== null && chosen !== mainCamera && cameras.includes(chosen) ? chosen : null;
  const otherFrame = useCameraFrame(other, other !== null);
  const mirror = useMirroredCameras();

  // A Pond that cannot say what its camera is doing has nothing to show here.
  if (unsupported) return null;

  if (isUnavailable(state)) {
    return (
      <View style={styles.wrap}>
        <ContentUnavailable compact state={state} reason={error} onRetry={actions.refresh} />
      </View>
    );
  }

  const { status, sentence, frame } = data;
  const camera = other ?? status?.camera_id ?? '';

  return (
    <View style={styles.wrap}>
      <InkEdge radius={m.radius.lg} contentStyle={styles.card}>
        <CameraFrameView
          frame={other ? otherFrame : frame}
          state={status?.state}
          sentence={sentence}
          camera={camera}
          loading={loading}
          mirrored={camera ? mirror.isMirrored(camera) : false}
        />

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.cameraChips}
        >
          {cameras.length > 1 ? (
            <View accessibilityRole="radiogroup" accessibilityLabel={t('vision.cameraPicker')} style={styles.chipGroup}>
              {cameras.map((id) => (
                <InkChip
                  key={id}
                  selected={camera === id}
                  onPress={() => {
                    void selectionTick();
                    setChosen(id);
                  }}
                >
                  {id}
                </InkChip>
              ))}
            </View>
          ) : null}
          {camera ? (
            <InkChip
              selected={mirror.isMirrored(camera)}
              onPress={() => {
                void selectionTick();
                mirror.toggle(camera);
              }}
            >
              {t('vision.mirror')}
            </InkChip>
          ) : null}
        </ScrollView>

        <View style={styles.words}>
          {sentence ? (
            <>
              <Text style={styles.sentence} accessibilityRole="summary">
                {sentence.sentence}
              </Text>
              {sentence.details.map((line) => (
                <Text key={line} style={styles.detail}>
                  {line}
                </Text>
              ))}
              {sentence.privacy ? (
                <GPressable feedback="none"
                  accessibilityRole="link"
                  hitSlop={8}
                  onPress={() => {
                    void selectionTick();
                    router.push('/(stack)/settings-privacy');
                  }}
                  style={styles.link}
                >
                  <Text style={styles.linkText}>{t('vision.openPrivacy')}</Text>
                  <GIcon name="chevron-right" size={16} color={colors.accent} strokeWidth={2.5} />
                </GPressable>
              ) : null}
            </>
          ) : (
            <InkSkeleton width="70%" height={18} radius="sm" />
          )}
          {error ? <Text style={styles.problem}>{error}</Text> : null}
        </View>
      </InkEdge>
    </View>
  );
}

/** The label and the line under it for each kind, one literal key apiece. */
function typeWords(type: EventType): { label: TranslationKey; hint: TranslationKey } {
  switch (type) {
    case 'motion':
      return { label: 'settings.visionTypes.motion.label', hint: 'settings.visionTypes.motion.hint' };
    case 'person':
      return { label: 'settings.visionTypes.person.label', hint: 'settings.visionTypes.person.hint' };
    case 'pet':
      return { label: 'settings.visionTypes.pet.label', hint: 'settings.visionTypes.pet.hint' };
    case 'vehicle':
      return { label: 'settings.visionTypes.vehicle.label', hint: 'settings.visionTypes.vehicle.hint' };
    case 'package':
      return { label: 'settings.visionTypes.package.label', hint: 'settings.visionTypes.package.hint' };
    case 'package_removed':
      return { label: 'settings.visionTypes.package_removed.label', hint: 'settings.visionTypes.package_removed.hint' };
    case 'delivery_speech':
      return { label: 'settings.visionTypes.delivery_speech.label', hint: 'settings.visionTypes.delivery_speech.hint' };
    case 'face_detected':
      return { label: 'settings.visionTypes.face_detected.label', hint: 'settings.visionTypes.face_detected.hint' };
    case 'face_recognized':
      return { label: 'settings.visionTypes.face_recognized.label', hint: 'settings.visionTypes.face_recognized.hint' };
    case 'face_unknown':
      return { label: 'settings.visionTypes.face_unknown.label', hint: 'settings.visionTypes.face_unknown.hint' };
  }
}

/**
 * One switch per kind of event, as rows of the group they sit in. An empty stored list means every
 * kind to the pond, so the rows read it that way, and the last kind left on cannot be switched off:
 * saving an empty list would switch them all back on. What packages bring along reads as on, and
 * fixed, while packages are on.
 */
export function visionEventTypeRows({ settings, vm, t }: { settings: PondSettings; vm: UsePondSettings; t: TFunction }): ReactElement[] {
  const watched = watchedTypes(settings.vision_event_types);
  return EVENT_TYPES.map((type, i) => {
    // Packages bring these along, so on its own the switch would change nothing.
    const withPackages = comesWithPackages(settings.vision_event_types, type);
    const on = withPackages || watched.includes(type);
    const last = on && !withPackages && watched.length === 1;
    const needsFaces = FACE_EVENT_TYPES.includes(type) && !settings.vision_face_recognition_enabled;
    const words = typeWords(type);
    let note: string | null = null;
    if (withPackages) note = t('settings.visionTypes.withPackages');
    else if (last) note = t('settings.visionTypes.keepOne');
    else if (needsFaces) note = t('settings.visionTypes.needsRecognition');
    return (
      <SwitchRow
        key={type}
        label={t(words.label)}
        description={t(words.hint)}
        value={on}
        disabled={last || withPackages}
        note={note}
        error={i === 0 ? vm.fieldErrors.vision_event_types : null}
        onChange={(next) => {
          const list = toggleWatchedType(settings.vision_event_types, type, next);
          if (list) void vm.actions.update('vision_event_types', list);
        }}
      />
    );
  });
}

const makeStyles = (c: SettingsColors, type: SettingsType, m: SettingsMetrics) => ({
  wrap: { marginBottom: Spacing.xl, gap: Spacing.sm },
  card: { overflow: 'hidden' as const },
  words: { paddingHorizontal: m.rowH, paddingVertical: m.rowV, gap: Spacing.xs },
  cameraChips: { flexDirection: 'row' as const, gap: Spacing.xs, paddingHorizontal: m.rowH, paddingTop: m.rowV },
  chipGroup: { flexDirection: 'row' as const, gap: Spacing.xs },
  sentence: type.label,
  detail: type.description,
  problem: { ...type.note, color: c.danger },
  link: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: Spacing.xs,
    minHeight: m.tapMin,
  },
  linkText: { ...type.label, color: c.accent },
});
