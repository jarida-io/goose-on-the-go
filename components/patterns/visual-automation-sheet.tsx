/**
 * VisualAutomationSheet — Apple Shortcuts-style manual visual automation builder.
 *
 * Lets the user visually assemble an automation from chips and action blocks:
 * - Pick the Hook (Clock, Camera, Sensor, Device) and cadence/trigger chip
 * - Tap visual action pills (Ask Goose, Send Notification, Control Device, Weather, Music, Briefing)
 *   to stack action blocks in the canvas above
 * - Search/filter the action library by category chips
 * - Save directly as a Clock Schedule or Hook Rule
 */

import React, { useCallback, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ScrollView, StyleSheet, TextInput, View } from 'react-native';
import {
  InkButton,
  InkChoice,
  InkEyebrow,
  InkInput,
  InkNotice,
  InkSheet,
  InkText,
  inkText,
  useInkTheme,
} from '@/components/ui/ink';
import { Labelled } from '@/components/goose/labelled';

import { GIcon } from '@/components/ui/g-icon';
import { GPressable } from '@/components/ui/g-pressable';
import type { IconName } from '@/constants/icons';
import { Spacing } from '@/constants/spacing';
import { createRequest, deviceTimeZone, emptyDraft } from '@/models/schedule';
import type { EventType } from '@/models/vision';
import { selectionTick } from '@/services/haptics';
import type { TranslationKey } from '@/services/i18n';
import type {
  CreateScheduleRequest,
  RuleRequest,
  TriggerAction,
  TriggerCondition,
  TriggerSource,
} from '@/services/types';
import { supports, useDevices } from '@/view-models/use-devices';
import { useVisionSignals } from '@/view-models/use-vision-signals';

type HookKind = 'clock' | 'camera' | 'sensor' | 'device';
type ActionCategory = 'all' | 'goose' | 'notify' | 'devices' | 'media';

interface ActionBlock {
  uid: string;
  kind: 'ask' | 'notify' | 'device_on' | 'device_off' | 'weather' | 'music' | 'briefing';
  labelKey: TranslationKey;
  sentLabel: string;
  icon: IconName;
  tint: string;
  prompt?: string;
  deviceId?: string;
  deviceName?: string;
}

interface ActionTemplate {
  kind: ActionBlock['kind'];
  category: Exclude<ActionCategory, 'all'>;
  labelKey: TranslationKey;
  /** The action's name as the Pond gets it, in a default name or as the prompt: the same in every language. */
  sentLabel: string;
  hintKey: TranslationKey;
  icon: IconName;
  tint: string;
  defaultPrompt?: string;
}

const HOOK_OPTIONS: { kind: HookKind; labelKey: TranslationKey; icon: IconName }[] = [
  { kind: 'clock', labelKey: 'automationBuilder.hook.clock', icon: 'schedule' },
  { kind: 'camera', labelKey: 'schedule.card.sourceCamera', icon: 'camera' },
  { kind: 'sensor', labelKey: 'schedule.card.sourceSensor', icon: 'sensor' },
  { kind: 'device', labelKey: 'schedule.card.sourceDevice', icon: 'device' },
];

/** The hook's name in a default automation name, which the Pond stores: the same in every language. */
const SENT_HOOK_NAMES: Record<HookKind, string> = {
  clock: 'Clock',
  camera: 'Camera',
  sensor: 'Sensor',
  device: 'Device',
};

const CLOCK_PRESETS = [
  { id: 'morning', labelKey: 'automationBuilder.clock.morning' as const, timing: 'daily' as const, hour: 8, minute: 0 },
  { id: 'evening', labelKey: 'automationBuilder.clock.evening' as const, timing: 'daily' as const, hour: 20, minute: 0 },
  { id: 'hourly', labelKey: 'automationBuilder.clock.hourly' as const, timing: 'hourly' as const, hour: 0, minute: 0 },
  { id: 'weekdays', labelKey: 'automationBuilder.clock.weekdays' as const, timing: 'weekly' as const, hour: 9, minute: 0 },
];

interface CameraPreset {
  id: string;
  labelKey: TranslationKey;
  /** The signal the Pond matches, exactly; absent is anything the camera sees. */
  signal?: EventType;
  condition?: TriggerCondition;
}

const CAMERA_PRESETS: CameraPreset[] = [
  { id: 'person', labelKey: 'automationBuilder.camera.person', signal: 'person' },
  { id: 'package', labelKey: 'automationBuilder.camera.package', signal: 'package' },
  {
    // No signal: the Pond reports what moved by name when it can, so `motion` alone would miss a person.
    id: 'night',
    labelKey: 'automationBuilder.camera.nightMotion',
    condition: { after: '22:00', before: '06:00' },
  },
  { id: 'unfamiliar-face', labelKey: 'automationBuilder.camera.unfamiliarFace', signal: 'face_unknown' },
];

const CATEGORIES: { id: ActionCategory; labelKey: TranslationKey; icon: IconName }[] = [
  { id: 'all', labelKey: 'automationBuilder.category.all', icon: 'sparkle' },
  { id: 'goose', labelKey: 'automationBuilder.category.goose', icon: 'agent' },
  { id: 'notify', labelKey: 'automationBuilder.category.notify', icon: 'bell' },
  { id: 'devices', labelKey: 'automationBuilder.category.devices', icon: 'appliance' },
  { id: 'media', labelKey: 'automationBuilder.category.media', icon: 'music' },
];

const TEMPLATES: ActionTemplate[] = [
  {
    kind: 'notify',
    category: 'notify',
    labelKey: 'automationBuilder.action.notify',
    sentLabel: 'Send Notification',
    hintKey: 'automationBuilder.action.notifyHint',
    icon: 'bell',
    tint: '#22C55E',
    defaultPrompt: 'Automation triggered',
  },
  {
    kind: 'ask',
    category: 'goose',
    labelKey: 'schedule.form.actionPrompt',
    sentLabel: 'Ask Goose',
    hintKey: 'automationBuilder.action.askHint',
    icon: 'agent',
    tint: '#8B5CF6',
    defaultPrompt: 'Summarize what just happened and tell me if anything needs attention.',
  },
  {
    kind: 'weather',
    category: 'goose',
    labelKey: 'automationBuilder.action.weather',
    sentLabel: 'Check Weather',
    hintKey: 'automationBuilder.action.weatherHint',
    icon: 'partly-sunny',
    tint: '#38BDF8',
    defaultPrompt: 'Check the outdoor weather and forecast for today.',
  },
  {
    kind: 'briefing',
    category: 'goose',
    labelKey: 'automationBuilder.action.briefing',
    sentLabel: 'Daily Briefing',
    hintKey: 'automationBuilder.action.briefingHint',
    icon: 'news',
    tint: '#F59E0B',
    defaultPrompt: 'Give me a briefing: weather, upcoming routines, and top news.',
  },
  {
    kind: 'music',
    category: 'media',
    labelKey: 'automationBuilder.action.music',
    sentLabel: 'Play Music',
    hintKey: 'automationBuilder.action.musicHint',
    icon: 'music',
    tint: '#EC4899',
    defaultPrompt: 'Resume music playback.',
  },
  {
    kind: 'device_on',
    category: 'devices',
    labelKey: 'automationBuilder.action.deviceOn',
    sentLabel: 'Turn Device On',
    hintKey: 'automationBuilder.action.deviceOnHint',
    icon: 'power',
    tint: '#10B981',
  },
  {
    kind: 'device_off',
    category: 'devices',
    labelKey: 'automationBuilder.action.deviceOff',
    sentLabel: 'Turn Device Off',
    hintKey: 'automationBuilder.action.deviceOffHint',
    icon: 'power',
    tint: '#64748B',
  },
];

/** Its own component so the Pond is asked what it watches for only while the camera choices show. */
function CameraPresets({ selected, onSelect }: { selected: CameraPreset; onSelect: (preset: CameraPreset) => void }) {
  const { t } = useTranslation();
  const { options } = useVisionSignals();
  // With no signal of its own a preset waits for movement, which the Pond may report as a person.
  const signals: string[] = selected.signal ? [selected.signal] : ['motion', 'person'];
  const hints = options.filter((o) => signals.includes(o.value)).map((o) => o.hint);
  const hint = hints.every(Boolean) ? hints[0] : null;

  return (
    <>
      <View style={styles.chips}>
        {CAMERA_PRESETS.map((p) => (
          <InkChoice
            key={p.id}
            selected={selected.id === p.id}
            onSelect={() => {
              void selectionTick();
              onSelect(p);
            }}
          >
            {t(p.labelKey)}
          </InkChoice>
        ))}
      </View>
      {hint ? (
        <InkText size="sm" tone="secondary">
          {hint}
        </InkText>
      ) : null}
    </>
  );
}

export interface VisualAutomationSheetProps {
  open: boolean;
  initialHook?: HookKind;
  initialDescription?: string;
  onClose: () => void;
  onCreateSchedule: (req: CreateScheduleRequest) => Promise<string | null>;
  onCreateRule: (req: RuleRequest) => Promise<string | null>;
}

export function VisualAutomationSheet({
  open,
  initialHook = 'clock',
  initialDescription = '',
  onClose,
  onCreateSchedule,
  onCreateRule,
}: VisualAutomationSheetProps) {
  const { t } = useTranslation();
  const theme = useInkTheme();
  const { data: devicesData } = useDevices();
  const switchDevices = useMemo(
    () => devicesData.devices.filter((d) => supports(d, 'power')),
    [devicesData.devices],
  );

  const [name, setName] = useState('');
  const [hook, setHook] = useState<HookKind>(initialHook);
  const [clockPreset, setClockPreset] = useState(CLOCK_PRESETS[0].id);
  const [cameraPreset, setCameraPreset] = useState(CAMERA_PRESETS[0]);
  const [blocks, setBlocks] = useState<ActionBlock[]>([]);
  const [category, setCategory] = useState<ActionCategory>('all');
  const [search, setSearch] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setHook(initialHook);
      setName(initialDescription.trim().slice(0, 48));
      setBlocks(
        initialDescription.trim()
          ? [
              {
                // The only block at this point; the ones added later carry a time and a random part.
                uid: 'b-seed',
                kind: 'ask',
                labelKey: 'schedule.form.actionPrompt',
                sentLabel: 'Ask Goose',
                icon: 'agent',
                tint: '#8B5CF6',
                prompt: initialDescription.trim(),
              },
            ]
          : [],
      );
      setSearch('');
      setCategory('all');
      setError(null);
    }
  }

  const addBlock = useCallback(
    (tpl: ActionTemplate) => {
      void selectionTick();
      const firstDev = switchDevices[0];
      setBlocks((prev) => [
        ...prev,
        {
          uid: `b-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          kind: tpl.kind,
          labelKey: tpl.labelKey,
          sentLabel: tpl.sentLabel,
          icon: tpl.icon,
          tint: tpl.tint,
          prompt: tpl.defaultPrompt,
          deviceId: firstDev?.id,
          deviceName: firstDev?.name,
        },
      ]);
    },
    [switchDevices],
  );

  const removeBlock = useCallback((uid: string) => {
    void selectionTick();
    setBlocks((prev) => prev.filter((b) => b.uid !== uid));
  }, []);

  const cycleDevice = useCallback(
    (uid: string) => {
      if (switchDevices.length === 0) return;
      void selectionTick();
      setBlocks((prev) =>
        prev.map((b) => {
          if (b.uid !== uid) return b;
          const idx = switchDevices.findIndex((d) => d.id === b.deviceId);
          const next = switchDevices[(idx + 1) % switchDevices.length];
          return { ...b, deviceId: next.id, deviceName: next.name };
        }),
      );
    },
    [switchDevices],
  );

  const filteredTemplates = useMemo(() => {
    const q = search.trim().toLowerCase();
    return TEMPLATES.filter((tpl) => {
      if (category !== 'all' && tpl.category !== category) return false;
      if (!q) return true;
      return t(tpl.labelKey).toLowerCase().includes(q) || t(tpl.hintKey).toLowerCase().includes(q);
    });
  }, [category, search, t]);

  const save = useCallback(async () => {
    if (blocks.length === 0) {
      setError(t('automationBuilder.noActions'));
      return;
    }
    setSaving(true);
    setError(null);

    const autoName = name.trim() || `${SENT_HOOK_NAMES[hook]}: ${blocks[0].sentLabel}`;

    if (hook === 'clock') {
      const preset = CLOCK_PRESETS.find((p) => p.id === clockPreset) ?? CLOCK_PRESETS[0];
      const base = emptyDraft(deviceTimeZone(), true);
      const promptParts = blocks.map((b) => {
        if (b.kind === 'device_on' || b.kind === 'device_off') {
          const stateWord = b.kind === 'device_on' ? 'on' : 'off';
          // eslint-disable-next-line i18next/no-literal-string -- part of the prompt sent to the Pond, not copy
          return `Turn ${b.deviceName || 'the device'} ${stateWord}.`;
        }
        if (b.kind === 'notify') return `Notify me: ${b.prompt || autoName}`;
        return b.prompt || b.sentLabel;
      });
      const built = createRequest({
        ...base,
        name: autoName,
        timing: preset.timing,
        time: { hour: preset.hour, minute: preset.minute },
        weekdays: preset.timing === 'weekly' ? [1, 2, 3, 4, 5] : base.weekdays,
        prompt: promptParts.join('\n'),
      });
      if (!built.ok) {
        setError(built.error);
        setSaving(false);
        return;
      }
      const err = await onCreateSchedule(built.req);
      setSaving(false);
      if (err) setError(err);
      else onClose();
      return;
    }

    const source: TriggerSource =
      hook === 'camera'
        ? { kind: 'camera', ...(cameraPreset.signal ? { signal: cameraPreset.signal } : {}) }
        : hook === 'sensor'
          ? { kind: 'sensor' }
          : { kind: 'device' };

    const actions: TriggerAction[] = blocks.map((b) => {
      if (b.kind === 'notify') {
        return { type: 'notify', title: autoName, body: b.prompt || autoName };
      }
      if ((b.kind === 'device_on' || b.kind === 'device_off') && b.deviceId) {
        return {
          type: 'device_power',
          device_id: b.deviceId,
          on: b.kind === 'device_on',
        };
      }
      return { type: 'agent_prompt', prompt: b.prompt || b.sentLabel };
    });

    const err = await onCreateRule({
      name: autoName,
      source,
      ...(hook === 'camera' && cameraPreset.condition ? { condition: cameraPreset.condition } : {}),
      actions,
    });
    setSaving(false);
    if (err) setError(err);
    else onClose();
  }, [blocks, cameraPreset, clockPreset, hook, name, onClose, onCreateRule, onCreateSchedule, t]);

  const bodyText = inkText(theme, { size: 'sm', color: theme.color.text }).style;

  return (
    <InkSheet open={open} onClose={onClose} title={t('automationBuilder.title')} scroll>
      <View style={styles.sheet}>
        <Labelled label={t('visionAutomations.builderName')}>
          <InkInput
            label={t('visionAutomations.builderName')}
            value={name}
            onChange={setName}
            placeholder={t('automationBuilder.namePlaceholder')}
          />
        </Labelled>

        {/* WHEN (Hook) */}
        <View style={styles.section}>
          <InkEyebrow>{t('automationBuilder.when')}</InkEyebrow>
          <View style={styles.chips}>
            {HOOK_OPTIONS.map((opt) => (
              <InkChoice
                key={opt.kind}
                selected={hook === opt.kind}
                onSelect={() => {
                  void selectionTick();
                  setHook(opt.kind);
                }}
              >
                {t(opt.labelKey)}
              </InkChoice>
            ))}
          </View>
          {hook === 'clock' ? (
            <View style={styles.chips}>
              {CLOCK_PRESETS.map((p) => (
                <InkChoice
                  key={p.id}
                  selected={clockPreset === p.id}
                  onSelect={() => {
                    void selectionTick();
                    setClockPreset(p.id);
                  }}
                >
                  {t(p.labelKey)}
                </InkChoice>
              ))}
            </View>
          ) : null}
          {hook === 'camera' ? (
            <CameraPresets selected={cameraPreset} onSelect={setCameraPreset} />
          ) : null}
        </View>

        {/* DO (Stacked Visual Action Blocks) */}
        <View style={styles.section}>
          <InkEyebrow>{t('automationBuilder.do')}</InkEyebrow>
          {blocks.length === 0 ? (
            <View
              style={[
                styles.emptyCanvas,
                {
                  borderColor: theme.color.lineStrong,
                  borderRadius: theme.radius.lg,
                },
              ]}
            >
              <InkText size="sm" tone="tertiary" style={styles.emptyCanvasText}>
                {t('automationBuilder.empty')}
              </InkText>
            </View>
          ) : (
            <View style={styles.canvasList}>
              {blocks.map((block, idx) => (
                <View key={block.uid} style={styles.blockWrap}>
                  {idx > 0 ? (
                    <View style={styles.connector}>
                      <GIcon name="arrow-down" size={14} color={theme.color.textTertiary} />
                    </View>
                  ) : null}
                  <View
                    style={[
                      styles.blockCard,
                      {
                        backgroundColor: theme.color.surface,
                        borderColor: theme.color.lineStrong,
                        borderWidth: theme.edge.hairlineWidth,
                        borderRadius: theme.radius.lg,
                      },
                    ]}
                  >
                    <View style={styles.blockTop}>
                      <View style={[styles.blockIcon, { backgroundColor: block.tint + '22' }]}>
                        <GIcon name={block.icon} size={16} color={block.tint} />
                      </View>
                      <InkText size="sm" weight="semibold" style={styles.flex}>
                        {t(block.labelKey)}
                      </InkText>
                      <GPressable
                        onPress={() => removeBlock(block.uid)}
                        hitSlop={10}
                        accessibilityRole="button"
                        accessibilityLabel={t('automationBuilder.removeAction', { action: t(block.labelKey) })}
                      >
                        <GIcon name="x" size={16} color={theme.color.textTertiary} />
                      </GPressable>
                    </View>
                    {block.kind === 'device_on' || block.kind === 'device_off' ? (
                      <GPressable
                        onPress={() => cycleDevice(block.uid)}
                        style={[styles.deviceChip, { backgroundColor: theme.color.neutralSoft }]}
                      >
                        <InkText size="xs" weight="medium">
                          {block.deviceName
                            ? t('automationBuilder.deviceChip', { name: block.deviceName })
                            : t('automationBuilder.noDevice')}
                        </InkText>
                      </GPressable>
                    ) : (
                      <TextInput
                        value={block.prompt ?? ''}
                        onChangeText={(txt) =>
                          setBlocks((prev) =>
                            prev.map((b) => (b.uid === block.uid ? { ...b, prompt: txt } : b)),
                          )
                        }
                        placeholder={t('automationBuilder.stepPlaceholder')}
                        placeholderTextColor={theme.color.textTertiary}
                        multiline
                        style={[
                          bodyText,
                          styles.blockInput,
                          { backgroundColor: theme.color.chrome, borderRadius: theme.radius.md },
                        ]}
                      />
                    )}
                  </View>
                </View>
              ))}
            </View>
          )}
        </View>

        {/* Action Library Drawer */}
        <View
          style={[
            styles.drawer,
            {
              backgroundColor: theme.color.surface,
              borderColor: theme.color.lineStrong,
              borderWidth: theme.edge.hairlineWidth,
              borderRadius: theme.radius.xl,
            },
          ]}
        >
          <View
            style={[
              styles.searchBar,
              { backgroundColor: theme.color.chrome, borderRadius: theme.radius.pill },
            ]}
          >
            <GIcon name="search" size={15} color={theme.color.textTertiary} />
            <TextInput
              value={search}
              onChangeText={setSearch}
              placeholder={t('automationBuilder.search')}
              placeholderTextColor={theme.color.textTertiary}
              style={[bodyText, styles.searchInput]}
            />
          </View>

          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.catRow}>
            {CATEGORIES.map((cat) => (
              <InkChoice
                key={cat.id}
                selected={category === cat.id}
                onSelect={() => {
                  void selectionTick();
                  setCategory(cat.id);
                }}
              >
                {t(cat.labelKey)}
              </InkChoice>
            ))}
          </ScrollView>

          <View style={styles.tplList}>
            {filteredTemplates.map((tpl) => (
              <GPressable
                key={tpl.kind}
                feedback="tint"
                onPress={() => addBlock(tpl)}
                accessibilityRole="button"
                style={[styles.tplPill, { backgroundColor: theme.color.chrome, borderRadius: theme.radius.lg }]}
              >
                <View style={[styles.tplIcon, { backgroundColor: tpl.tint + '22' }]}>
                  <GIcon name={tpl.icon} size={16} color={tpl.tint} />
                </View>
                <View style={styles.flex}>
                  <InkText size="sm" weight="semibold">
                    {t(tpl.labelKey)}
                  </InkText>
                  <InkText size="xs" tone="tertiary">
                    {t(tpl.hintKey)}
                  </InkText>
                </View>
                <GIcon name="plus" size={16} color={theme.color.accentLine} />
              </GPressable>
            ))}
          </View>
        </View>

        {error ? <InkNotice tone="danger">{error}</InkNotice> : null}

        <InkButton variant="primary" block loading={saving} disabled={saving} onPress={() => void save()}>
          {t('automationBuilder.save')}
        </InkButton>
      </View>
    </InkSheet>
  );
}

const styles = StyleSheet.create({
  sheet: { gap: Spacing.md, paddingBottom: Spacing.xl },
  section: { gap: Spacing.xs },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm },
  emptyCanvas: {
    borderWidth: 1,
    borderStyle: 'dashed',
    padding: Spacing.lg,
    alignItems: 'center',
  },
  emptyCanvasText: { textAlign: 'center' },
  canvasList: { gap: 4 },
  blockWrap: { gap: 4 },
  connector: { alignItems: 'center', paddingVertical: 2 },
  blockCard: { padding: Spacing.sm, gap: Spacing.xs },
  blockTop: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  blockIcon: { width: 28, height: 28, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  flex: { flex: 1 },
  blockInput: { paddingHorizontal: 10, paddingVertical: 8 },
  deviceChip: { paddingHorizontal: 10, paddingVertical: 8, borderRadius: 8 },
  drawer: { padding: Spacing.md, gap: Spacing.sm },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    height: 38,
    gap: 8,
  },
  searchInput: { flex: 1, paddingVertical: 0 },
  catRow: { gap: Spacing.xs, paddingVertical: 2 },
  tplList: { gap: Spacing.xs },
  tplPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
  },
  tplIcon: { width: 30, height: 30, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
});
