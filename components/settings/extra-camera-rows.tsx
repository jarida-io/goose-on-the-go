/**
 * The cameras beside the main one, as rows of their group: each with what it is doing and, when its
 * doorstep ear is running, how loud the last second was. A disconnected camera stays, with when it
 * last gave a picture. The main camera leads, with the same said of it. A camera opens into a small
 * form in place; saving it saves the whole list, because the Pond replaces it on every save. Whoever may not change them reads
 * the rows, and still turns a picture round, since the phone keeps that itself.
 */

import React, { Fragment, useCallback, useState, type ReactElement } from 'react';
import { TextInput } from 'react-native';
import { useTranslation } from 'react-i18next';

import { Spacing } from '@/constants/spacing';
import {
  cameraProblem,
  describeEar,
  earFor,
  emptyCamera,
  liveLabel,
  problemText,
  statusFor,
  withCamera,
  withoutCamera,
} from '@/models/extra-cameras';
import { useConfirm } from '@/providers/confirm-provider';
import { selectionTick } from '@/services/haptics';
import type { PondSettings, VisionExtraCamera } from '@/services/types';
import type { UsePondSettings } from '@/view-models/use-pond-settings';
import { useReloadOnPull } from '@/view-models/use-pull-to-refresh';
import { useMirroredCameras } from '@/view-models/use-mirrored-cameras';
import { useVisionCameras } from '@/view-models/use-vision-cameras';
import { useVisionStatus } from '@/view-models/use-vision-status';
import { ReadOnlyControls, SwitchRow, useReadOnly } from './setting-controls';
import { RowSeparator, SettingsRow } from './settings-list';
import { useSettingsColors, useSettingsStyles, type SettingsColors, type SettingsMetrics, type SettingsType } from './settings-theme';

interface Editing {
  /** The entry being changed, or null for a new camera. */
  index: number | null;
  draft: VisionExtraCamera;
  /** Whether this phone shows the camera mirrored; kept on the phone, applied on save. */
  mirror: boolean;
}

/** The main camera's mirror switch, in the Camera section beside its name and address. */
export function MainCameraMirrorRow({ settings }: { settings: PondSettings }) {
  const { t } = useTranslation();
  const mirror = useMirroredCameras();
  const id = settings.vision_camera_id;
  return (
    <ReadOnlyControls when={false}>
      <SwitchRow
        label={t('settings.cameraMirror.label')}
        description={t('settings.cameraMirror.hint')}
        value={mirror.isMirrored(id)}
        onChange={(on) => mirror.setMirrored(id, on)}
      />
    </ReadOnlyControls>
  );
}

/**
 * One field of the form. It writes straight into the draft as it is typed, rather than on blur, so
 * a Save tapped while the keyboard is still up saves what is on screen.
 */
function DraftField({
  label,
  description,
  value,
  placeholder,
  onChange,
}: {
  label: string;
  description?: string;
  value: string;
  placeholder?: string;
  onChange: (next: string) => void;
}) {
  const styles = useSettingsStyles(makeStyles);
  const colors = useSettingsColors();
  return (
    <SettingsRow label={label} description={description}>
      <TextInput
        value={value}
        onChangeText={onChange}
        placeholder={placeholder}
        placeholderTextColor={colors.textTertiary}
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="url"
        returnKeyType="done"
        accessibilityLabel={label}
        style={styles.field}
      />
    </SettingsRow>
  );
}

export function ExtraCameraRows({ settings, vm }: { settings: PondSettings; vm: UsePondSettings }) {
  const { t } = useTranslation();
  const confirm = useConfirm();
  const live = useVisionCameras();
  const { cameras: views } = useVisionStatus(false).data;
  const mirror = useMirroredCameras();
  const readOnly = useReadOnly();
  useReloadOnPull(live.actions.refresh);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const list = settings.vision_extra_cameras;
  const mainId = settings.vision_camera_id;
  const saving = !!vm.saving.vision_extra_cameras;
  const saveError = vm.fieldErrors.vision_extra_cameras ?? null;
  // Ears only arrive with a read, and every read sets `readAt`, so the fallback is never used for an age.
  const now = live.readAt ?? 0;

  const open = useCallback(
    (index: number | null) => {
      void selectionTick();
      vm.actions.clearFieldError('vision_extra_cameras');
      setProblem(null);
      setEditing(
        index === null
          ? { index, draft: emptyCamera(), mirror: false }
          : { index, draft: { ...list[index] }, mirror: mirror.isMirrored(list[index].id) },
      );
    },
    [list, vm.actions, mirror],
  );

  const change = (patch: Partial<VisionExtraCamera>) => {
    setProblem(null);
    setEditing((current) => (current ? { ...current, draft: { ...current.draft, ...patch } } : current));
  };

  const save = async () => {
    if (!editing) return;
    const why = cameraProblem(editing.draft, list, editing.index, mainId);
    if (why) {
      setProblem(problemText(why));
      return;
    }
    if (await vm.actions.update('vision_extra_cameras', withCamera(list, editing.index, editing.draft))) {
      const before = editing.index === null ? undefined : list[editing.index].id;
      mirror.setMirrored(editing.draft.id.trim(), editing.mirror, before);
      setEditing(null);
      void live.actions.refresh();
    }
  };

  const remove = async (index: number) => {
    const yes = await confirm({
      title: t('settings.extraCameras.removeTitle', { id: list[index].id }),
      message: t('settings.extraCameras.removeBody'),
      confirmLabel: t('settings.extraCameras.remove'),
      destructive: true,
    });
    if (!yes) return;
    const removed = { vision_removed_cameras: [list[index].url] };
    if (await vm.actions.update('vision_extra_cameras', withoutCamera(list, index), removed)) {
      mirror.setMirrored(list[index].id, false);
      setEditing(null);
      void live.actions.refresh();
    }
  };

  const rows: ReactElement[] = [];

  const mainView = views.find((view) => view.main) ?? null;
  const mainEar = earFor(live.ears, mainId);
  if (mainView || mainEar) {
    const lines = [...(mainView?.notes ?? []), ...(mainEar ? [describeEar(mainEar, now)] : [])];
    rows.push(
      <SettingsRow
        key="main"
        label={t('settings.extraCameras.main', { id: mainId })}
        description={lines.length > 0 ? lines.join('\n') : null}
        value={mainView?.words.label ?? null}
      />,
    );
  }

  list.forEach((camera, index) => {
    if (editing && editing.index === index && !readOnly) {
      rows.push(...formRows(index));
      return;
    }
    const status = statusFor(live.cameras, camera.id);
    const view = views.find((v) => !v.main && v.id === camera.id) ?? null;
    const ear = earFor(live.ears, camera.id);
    // The address shown is the Pond's, with any password taken out; the stored one may carry it.
    const lines = [status?.url, ...(view?.notes ?? []), ear ? describeEar(ear, now) : null].filter((line): line is string => !!line);
    rows.push(
      <SettingsRow
        key={`camera:${camera.id}:${index}`}
        label={camera.id}
        description={lines.length > 0 ? lines.join('\n') : null}
        value={view?.words.label ?? liveLabel(status)}
        {...(readOnly
          ? null
          : {
              accessory: 'next' as const,
              // One camera opens at a time, so a draft is never dropped by tapping another.
              disabled: saving || editing !== null,
              onPress: () => open(index),
            })}
      />,
    );
    if (readOnly) {
      rows.push(
        <ReadOnlyControls key={`mirror:${camera.id}:${index}`} when={false}>
          <SwitchRow
            label={t('settings.cameraMirror.of', { id: camera.id })}
            value={mirror.isMirrored(camera.id)}
            onChange={(on) => mirror.setMirrored(camera.id, on)}
          />
        </ReadOnlyControls>,
      );
    }
  });

  if (readOnly && list.length === 0) {
    rows.push(<SettingsRow key="none" label={t('settings.extraCameras.none')} />);
  }
  if (editing && editing.index === null && !readOnly) rows.push(...formRows(null));
  else if (!readOnly) {
    rows.push(
      <SettingsRow
        key="add"
        label={t('settings.extraCameras.add')}
        action
        disabled={saving || editing !== null}
        error={editing === null ? saveError : null}
        onPress={() => open(null)}
      />,
    );
  }

  function formRows(index: number | null): ReactElement[] {
    if (!editing) return [];
    const { draft } = editing;
    const form = [
      <DraftField
        key="id"
        label={t('settings.extraCameras.field.id.label')}
        description={t('settings.extraCameras.field.id.hint')}
        placeholder={t('settings.extraCameras.field.id.placeholder')}
        value={draft.id}
        onChange={(id) => change({ id })}
      />,
      <DraftField
        key="url"
        label={t('settings.extraCameras.field.url.label')}
        description={t('settings.extraCameras.field.url.hint')}
        placeholder={t('settings.extraCameras.field.url.placeholder')}
        value={draft.url}
        onChange={(url) => change({ url })}
      />,
      <DraftField
        key="audio"
        label={t('settings.extraCameras.field.audio.label')}
        description={t('settings.extraCameras.field.audio.hint')}
        placeholder={t('settings.extraCameras.field.audio.placeholder')}
        value={draft.audio_url}
        onChange={(audio_url) => change({ audio_url })}
      />,
      <SwitchRow
        key="listen"
        label={t('settings.extraCameras.field.listen.label')}
        description={t('settings.field.vision_listen_for_deliveries.hint')}
        value={draft.listen_for_deliveries}
        onChange={(listen_for_deliveries) => change({ listen_for_deliveries })}
      />,
      <SwitchRow
        key="mirror"
        label={t('settings.cameraMirror.label')}
        description={t('settings.cameraMirror.hint')}
        value={editing.mirror}
        onChange={(on) => setEditing((current) => (current ? { ...current, mirror: on } : current))}
      />,
      <SettingsRow
        key="save"
        label={saving ? t('settings.extraCameras.saving') : t('settings.extraCameras.save')}
        action
        disabled={saving}
        error={problem ?? saveError}
        accessibilityState={{ busy: saving }}
        onPress={() => void save()}
      />,
      <SettingsRow key="cancel" label={t('common.cancel')} disabled={saving} onPress={() => setEditing(null)} />,
    ];
    if (index !== null) {
      form.push(
        <SettingsRow
          key="remove"
          label={t('settings.extraCameras.remove')}
          destructive
          disabled={saving}
          onPress={() => void remove(index)}
        />,
      );
    }
    return form;
  }

  if (live.error) {
    rows.push(<SettingsRow key="error" label={t('settings.extraCameras.unreadable')} error={live.error} />);
  }

  return (
    <>
      {rows.map((row, i) => (
        <Fragment key={row.key ?? i}>
          {i > 0 ? <RowSeparator /> : null}
          {row}
        </Fragment>
      ))}
    </>
  );
}

const makeStyles = (c: SettingsColors, type: SettingsType, m: SettingsMetrics) => ({
  field: {
    ...type.body,
    marginTop: Spacing.xs,
    borderRadius: m.radius.md,
    borderWidth: m.hairline,
    borderColor: c.edge,
    backgroundColor: c.group,
    paddingHorizontal: m.gap,
    paddingVertical: Spacing.sm,
    minHeight: m.tapMin,
  },
});
