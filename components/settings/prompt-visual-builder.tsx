import React, { useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import { InkChip, InkText, InkTextArea, useInkTheme } from '@/components/ui/ink';
import { GPressable } from '@/components/ui/g-pressable';
import { GIcon } from '@/components/ui/g-icon';
import { Spacing } from '@/constants/spacing';
import { selectionTick } from '@/services/haptics';
import type { TranslationKey } from '@/services/i18n';

export interface PromptSection {
  id: string;
  tag: string | null;
  body: string;
}

const TAG_LABELS: Record<string, TranslationKey> = {
  identity: 'promptBuilder.section.identity',
  personality: 'promptBuilder.section.personality',
  tone: 'promptBuilder.section.tone',
  rules: 'promptBuilder.section.rules',
  boundaries: 'promptBuilder.section.boundaries',
  heartbeat: 'promptBuilder.section.heartbeat',
  scratchpad: 'promptBuilder.section.scratchpad',
  context: 'promptBuilder.section.context',
  instructions: 'promptBuilder.section.instructions',
};

const TEMPLATE_VARS: readonly { key: string; labelKey: TranslationKey }[] = [
  { key: 'assistant_name', labelKey: 'setup.personality.name' },
  { key: 'user_name', labelKey: 'settings.field.user_name.label' },
  { key: 'personality', labelKey: 'settings.field.assistant_personality.label' },
  { key: 'timezone', labelKey: 'promptBuilder.variable.timezone' },
  { key: 'location', labelKey: 'settings.location.label' },
];

const QUICK_TRAITS: readonly { labelKey: TranslationKey; text: string }[] = [
  // eslint-disable-next-line i18next/no-literal-string -- written into the prompt for the model and matched there
  { labelKey: 'promptBuilder.trait.concise', text: 'Keep replies short and to the point.' },
  // eslint-disable-next-line i18next/no-literal-string -- written into the prompt for the model and matched there
  { labelKey: 'promptBuilder.trait.askFirst', text: 'Always ask before making irreversible changes.' },
  // eslint-disable-next-line i18next/no-literal-string -- written into the prompt for the model and matched there
  { labelKey: 'promptBuilder.trait.warm', text: 'Keep a warm, supportive tone.' },
  // eslint-disable-next-line i18next/no-literal-string -- written into the prompt for the model and matched there
  { labelKey: 'promptBuilder.trait.bullets', text: 'Use clear bullet points when listing steps or options.' },
];

const SECTION_PRESETS: readonly { tag: string; labelKey: TranslationKey }[] = [
  { tag: 'tone', labelKey: 'promptBuilder.preset.tone' },
  { tag: 'rules', labelKey: 'promptBuilder.preset.rules' },
  { tag: 'boundaries', labelKey: 'promptBuilder.preset.boundaries' },
];

function labelForTag(tag: string | null, t: TFunction): string {
  if (!tag) return t('promptBuilder.section.instructions');
  const lower = tag.toLowerCase();
  if (TAG_LABELS[lower]) return t(TAG_LABELS[lower]);
  const spaced = tag.replace(/[_-]+/g, ' ').trim();
  return spaced ? spaced.charAt(0).toUpperCase() + spaced.slice(1) : t('promptBuilder.section.untitled');
}

/** Splits XML-tagged blocks (`<tag>...</tag>`) into editable sections while keeping plain text intact. */
export function parsePromptSections(content: string): PromptSection[] {
  const tagRe = /<([a-zA-Z0-9_-]+)>\s*([\s\S]*?)\s*<\/\1>/g;
  const sections: PromptSection[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let idx = 0;

  while ((match = tagRe.exec(content)) !== null) {
    const before = content.slice(lastIndex, match.index).trim();
    if (before) {
      sections.push({ id: `plain-${idx++}`, tag: null, body: before });
    }
    sections.push({ id: `${match[1]}-${idx++}`, tag: match[1], body: match[2].trim() });
    lastIndex = match.index + match[0].length;
  }

  const after = content.slice(lastIndex).trim();
  if (after || sections.length === 0) {
    sections.push({ id: `plain-${idx++}`, tag: null, body: after });
  }
  return sections;
}

export function serializePromptSections(sections: PromptSection[]): string {
  return sections
    .map((s) => (s.tag ? `<${s.tag}>\n${s.body.trim()}\n</${s.tag}>` : s.body.trim()))
    .filter(Boolean)
    .join('\n\n');
}

export function PromptVisualBuilder({
  content,
  onChange,
}: {
  content: string;
  onChange: (next: string) => void;
}) {
  const theme = useInkTheme();
  const { t } = useTranslation();
  const sections = useMemo(() => parsePromptSections(content), [content]);
  const [focusedIdx, setFocusedIdx] = useState(0);
  const activeIdx = Math.min(focusedIdx, Math.max(0, sections.length - 1));

  const updateSection = (index: number, body: string) => {
    const next = sections.map((s, i) => (i === index ? { ...s, body } : s));
    onChange(serializePromptSections(next));
  };

  const removeSection = (index: number) => {
    if (sections.length <= 1) return;
    void selectionTick();
    const next = sections.filter((_, i) => i !== index);
    setFocusedIdx(Math.max(0, index - 1));
    onChange(serializePromptSections(next));
  };

  const addSection = (tag: string) => {
    void selectionTick();
    const next = [...sections, { id: `${tag}-${sections.length}`, tag, body: '' }];
    setFocusedIdx(next.length - 1);
    onChange(serializePromptSections(next));
  };

  const appendToActive = (snippet: string) => {
    void selectionTick();
    const current = sections[activeIdx];
    if (!current) return;
    const trimmed = current.body.trimEnd();
    const sep = trimmed.length === 0 ? '' : trimmed.endsWith('\n') ? '' : ' ';
    updateSection(activeIdx, `${trimmed}${sep}${snippet}`);
  };

  const activeBody = sections[activeIdx]?.body ?? '';

  return (
    <View style={styles.root}>
      {sections.map((section, index) => {
        const isActive = index === activeIdx;
        return (
          <View
            key={`${section.tag ?? 'plain'}-${index}`}
            style={[
              styles.sectionCard,
              {
                backgroundColor: theme.color.surface,
                borderColor: isActive ? theme.color.accentLine : theme.color.chrome,
              },
            ]}
          >
            <View style={styles.sectionHeader}>
              <GPressable onPress={() => setFocusedIdx(index)} style={styles.sectionTitlePress}>
                <Text style={[styles.sectionTitle, { color: theme.color.text }]}>
                  {labelForTag(section.tag, t)}
                </Text>
              </GPressable>
              {sections.length > 1 ? (
                <GPressable
                  onPress={() => removeSection(index)}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel={t('promptBuilder.remove', { section: labelForTag(section.tag, t) })}
                >
                  <GIcon name="x" size={16} color={theme.color.textTertiary} />
                </GPressable>
              ) : null}
            </View>
            <InkTextArea
              value={section.body}
              onChange={(text) => {
                setFocusedIdx(index);
                updateSection(index, text);
              }}
              rows={Math.max(3, Math.min(8, section.body.split('\n').length + 1))}
              placeholder={t('promptBuilder.describe', { section: labelForTag(section.tag, t).toLowerCase() })}
            />
          </View>
        );
      })}

      <View style={styles.paletteGroup}>
        <InkText size="sm" tone="secondary">
          {t('promptBuilder.insertInto', { section: labelForTag(sections[activeIdx]?.tag ?? null, t) })}
        </InkText>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
          {TEMPLATE_VARS.map((v) => {
            const token = `{{${v.key}}}`;
            const present = activeBody.includes(token);
            return (
              <InkChip key={v.key} selected={present} onPress={() => appendToActive(token)}>
                {present ? `✓ ${t(v.labelKey)}` : `+ ${t(v.labelKey)}`}
              </InkChip>
            );
          })}
        </ScrollView>
      </View>

      <View style={styles.paletteGroup}>
        <InkText size="sm" tone="secondary">
          {t('promptBuilder.traits')}
        </InkText>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
          {QUICK_TRAITS.map((trait) => {
            const present = activeBody.includes(trait.text);
            return (
              <InkChip key={trait.labelKey} selected={present} onPress={() => !present && appendToActive(trait.text)}>
                {t(trait.labelKey)}
              </InkChip>
            );
          })}
        </ScrollView>
      </View>

      <View style={styles.paletteGroup}>
        <InkText size="sm" tone="secondary">
          {t('promptBuilder.addSection')}
        </InkText>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
          {SECTION_PRESETS.map((preset) => (
            <InkChip key={preset.tag} selected={false} onPress={() => addSection(preset.tag)}>
              {t(preset.labelKey)}
            </InkChip>
          ))}
        </ScrollView>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    gap: Spacing.md,
  },
  sectionCard: {
    borderRadius: 12,
    borderWidth: 1,
    padding: Spacing.sm,
    gap: Spacing.xs,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 4,
  },
  sectionTitlePress: {
    flex: 1,
    paddingVertical: 2,
  },
  sectionTitle: {
    fontSize: 13,
    fontWeight: '600',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  paletteGroup: {
    gap: Spacing.xs,
  },
  chipRow: {
    flexDirection: 'row',
    gap: Spacing.xs,
    paddingVertical: 2,
  },
});
