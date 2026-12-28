/**
 * AddUsersScreen — the household profiles this Pond recognises.
 *
 * A profile is how the assistant tells people apart, so it can attribute memory
 * and voice to the right person. It is deliberately not an account: there is no
 * email address and no invite. Anyone may add a person; removing one deletes what
 * the Pond keeps about them, so it is the owner's alone and asks first.
 */

import React, { useCallback, useState } from 'react';
import { RefreshControl, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import {
  InkButton,
  InkCard,
  InkEmptyState,
  InkFormField,
  InkInput,
  InkListItem,
  InkNotice,
  InkSpinner,
  InkText,
  InkTitle,
  inkText,
  useInkTheme,
} from '@/components/ui/ink';

import { ContentUnavailable } from '@/components/patterns/content-unavailable';
import { MemberFace } from '@/components/patterns/member-face';
import { MemberPictureSheet } from '@/components/patterns/member-picture-sheet';
import { GKeyboardScrollView } from '@/components/ui/g-keyboard-view';
import { usePullToRefresh } from '@/view-models/use-pull-to-refresh';
import type { ThemeColors } from '@/constants/colors';
import { Spacing } from '@/constants/spacing';
import { useThemedStyles } from '@/hooks/use-themed-styles';
import { isUnavailable } from '@/models/content-state';
import { useConfirm } from '@/providers/confirm-provider';
import type { Profile } from '@/services/types';
import { useCaller, useRefusal } from '@/view-models/use-caller';
import { useContentState } from '@/view-models/use-content-state';
import { useProfiles } from '@/view-models/use-profiles';

/** Fallback when a profile has no emoji, so the avatar is never blank. */
function initial(displayName: string): string {
  return displayName.trim().charAt(0).toUpperCase() || '?';
}

const AVATAR = 40;

/** One person: their emoji or initial, their name, and the way to forget them for whoever may. */
const ProfileRow = React.memo(function ProfileRow({
  profile,
  onPicture,
  onRemove,
}: {
  profile: Profile;
  /** Absent from a Pond that keeps no pictures. */
  onPicture?: (id: string) => void;
  onRemove?: (profile: Profile) => void;
}) {
  const theme = useInkTheme();
  const { t } = useTranslation();
  const mark = inkText(theme, { size: 'lg', weight: theme.weight.bold, color: theme.color.textOnAccent }).style;

  return (
    <InkListItem
      lead={
        // Its own button, so the row's Remove stays a button of its own to a screen reader.
        <MemberFace
          id={profile.id}
          picture={profile.picture}
          size={AVATAR}
          style={{ backgroundColor: theme.color.accent }}
          onPress={onPicture ? () => onPicture(profile.id) : undefined}
          pressLabel={t('people.picture.changeFor', { name: profile.display_name })}
        >
          <Text style={mark}>{profile.avatar_emoji || initial(profile.display_name)}</Text>
        </MemberFace>
      }
      title={profile.display_name}
      trail={
        onRemove ? (
          <InkButton size="sm" icon="trash" onPress={() => onRemove(profile)}>
            {t('common.remove')}
          </InkButton>
        ) : null
      }
    />
  );
});

export default function AddUsersScreen() {
  const styles = useThemedStyles(makeStyles);
  const { t } = useTranslation();
  const { data, loading, failed, error, removed, actions } = useProfiles();
  const state = useContentState({ loading, failed, hasContent: data.profiles.length > 0 });
  const ask = useConfirm();
  const caller = useCaller();
  const refusal = useRefusal();
  const pull = usePullToRefresh(actions.refresh);
  const [showAdd, setShowAdd] = useState(false);
  const [name, setName] = useState('');
  const [emoji, setEmoji] = useState('');
  const [saving, setSaving] = useState(false);
  const [picturing, setPicturing] = useState<string | null>(null);
  const pictured = data.profiles.find((p) => p.id === picturing);

  const submit = useCallback(async () => {
    setSaving(true);
    const added = await actions.add(name, emoji.trim() || undefined);
    setSaving(false);
    // Keep the form open on failure so the typed name is not lost.
    if (added) {
      setShowAdd(false);
      setName('');
      setEmoji('');
    }
  }, [actions, name, emoji]);

  const { remove } = actions;
  const confirmRemove = useCallback(
    async (profile: Profile) => {
      const yes = await ask({
        title: t('people.removeTitle', { name: profile.display_name }),
        message: t('people.removeBody', { name: profile.display_name }),
        confirmLabel: t('common.remove'),
        destructive: true,
      });
      if (yes) await remove(profile.id);
    },
    [ask, remove, t],
  );

  const mayRemove = refusal('owner') === null;
  const cannotAdd = refusal('member');
  // An owner on a phone linked to nobody lives alone, so the one person listed is the owner.
  const isOwner = (id: string) => caller?.role === 'owner' && (caller.memberId ?? id) === id;

  return (
    <GKeyboardScrollView
      style={styles.container}
      contentContainerStyle={styles.scroll}
      showsVerticalScrollIndicator={false}
      refreshControl={<RefreshControl {...pull} />}
    >
      {loading ? <InkSpinner label={t('people.loading')} /> : null}
      {isUnavailable(state) ? (
        <ContentUnavailable state={state} reason={error} onRetry={actions.refresh} />
      ) : error ? (
        <InkNotice tone="danger">{error}</InkNotice>
      ) : null}
      {removed ? (
        <View accessibilityLiveRegion="polite">
          <InkNotice>{removed.join(' ')}</InkNotice>
        </View>
      ) : null}

      {state === 'empty' ? (
        <InkEmptyState icon="users" title={t('people.empty')}>
          {t('people.emptyBody')}
        </InkEmptyState>
      ) : null}

      {data.profiles.length > 0 ? (
        <InkCard raised={false} contentStyle={styles.list}>
          {data.profiles.map((p) => (
            <ProfileRow
              key={p.id}
              profile={p}
              onPicture={p.picture === undefined ? undefined : setPicturing}
              onRemove={mayRemove && !isOwner(p.id) ? confirmRemove : undefined}
            />
          ))}
        </InkCard>
      ) : null}
      {cannotAdd ? (
        <InkText size="sm" tone="secondary">{cannotAdd}</InkText>
      ) : data.profiles.length > 0 && !mayRemove ? (
        <InkText size="sm" tone="secondary">{t('people.removeOwnerOnly')}</InkText>
      ) : null}

      {cannotAdd ? null : showAdd ? (
        <InkCard contentStyle={styles.form}>
          <InkTitle level={3}>{t('people.addTitle')}</InkTitle>
          <InkFormField label={t('people.name')}>
            <InkInput
              label={t('people.name')}
              value={name}
              onChange={setName}
              placeholder={t('people.namePlaceholder')}
              disabled={saving}
              onSubmit={() => void submit()}
              inputProps={{ autoCapitalize: 'words', autoFocus: true, returnKeyType: 'next' }}
            />
          </InkFormField>
          <InkFormField label={t('people.emoji')} hint={t('people.emojiHint')}>
            <InkInput
              label={t('people.emoji')}
              value={emoji}
              onChange={setEmoji}
              disabled={saving}
              inputProps={{ maxLength: 4 }}
            />
          </InkFormField>
          <View style={styles.formActions}>
            <InkButton disabled={saving} onPress={() => setShowAdd(false)}>
              {t('common.cancel')}
            </InkButton>
            <InkButton variant="primary" disabled={!name.trim()} loading={saving} onPress={() => void submit()}>
              {saving ? t('addUsers.adding') : t('common.add')}
            </InkButton>
          </View>
        </InkCard>
      ) : (
        <InkButton icon="plus" block onPress={() => setShowAdd(true)}>
          {t('people.add')}
        </InkButton>
      )}

      <MemberPictureSheet
        person={pictured ? { id: pictured.id, name: pictured.display_name, picture: pictured.picture ?? null } : null}
        onClose={() => setPicturing(null)}
        onChanged={actions.showPicture}
      />
    </GKeyboardScrollView>
  );
}

const makeStyles = (c: ThemeColors) =>
  StyleSheet.create({
    container: { flex: 1, backgroundColor: c.background },
    scroll: { padding: Spacing.lg, gap: Spacing.lg, paddingBottom: Spacing['3xl'] },
    list: { padding: 0, gap: 0, overflow: 'hidden' },
    form: { gap: Spacing.lg },
    formActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: Spacing.sm },
  });
