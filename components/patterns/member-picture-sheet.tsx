/** The sheet that gives one person a picture, from the photo library or the camera, or removes it. */

import React, { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { MemberFace } from '@/components/patterns/member-face';
import { InkButton, InkNotice, InkSheet, InkText, inkText, useInkTheme } from '@/components/ui/ink';
import { Spacing } from '@/constants/spacing';
import { initialOf } from '@/view-models/use-household';
import { useMemberPicture, type PictureWork } from '@/view-models/use-member-picture';

const FACE = 112;

export interface PicturedPerson {
  id: string;
  name: string;
  picture: string | null;
}

export interface MemberPictureSheetProps {
  /** Whose picture; the sheet is open while there is one. */
  person: PicturedPerson | null;
  onClose: () => void;
  onChanged: (id: string, picture: string | null) => void;
}

export function MemberPictureSheet({ person, onClose, onChanged }: MemberPictureSheetProps) {
  // Kept up while a change is under way: a refusal needs somewhere to be said, and a late finish
  // must not close the next person's sheet.
  const [busy, setBusy] = useState(false);
  return (
    <InkSheet open={person !== null} onClose={onClose} dismissible={!busy} title={person?.name ?? ''}>
      {person ? <Body key={person.id} person={person} onClose={onClose} onChanged={onChanged} onBusy={setBusy} /> : null}
    </InkSheet>
  );
}

function Body({
  person,
  onClose,
  onChanged,
  onBusy,
}: { person: PicturedPerson; onBusy: (busy: boolean) => void } & Omit<MemberPictureSheetProps, 'person'>) {
  const { t } = useTranslation();
  const theme = useInkTheme();
  const { working, error, change } = useMemberPicture(person.id, (picture) => onChanged(person.id, picture));
  const letter = inkText(theme, { size: '2xl', weight: theme.weight.bold, color: theme.color.textOnAccent }).style;

  const start = async (work: PictureWork) => {
    onBusy(true);
    const changed = await change(work);
    onBusy(false);
    if (changed) onClose();
  };

  return (
    <View style={styles.body}>
      <MemberFace
        id={person.id}
        picture={person.picture}
        size={FACE}
        style={[styles.face, { backgroundColor: theme.color.accent }]}
      >
        <Text style={letter}>{initialOf(person.name) ?? '?'}</Text>
      </MemberFace>
      <InkButton
        variant="primary"
        block
        disabled={working !== null}
        loading={working === 'library'}
        onPress={() => void start('library')}
      >
        {t('people.picture.library')}
      </InkButton>
      <InkButton block disabled={working !== null} loading={working === 'camera'} onPress={() => void start('camera')}>
        {t('people.picture.camera')}
      </InkButton>
      {person.picture ? (
        <InkButton
          block
          icon="trash"
          disabled={working !== null}
          loading={working === 'remove'}
          onPress={() => void start('remove')}
        >
          {t('people.picture.remove')}
        </InkButton>
      ) : null}
      {error ? <InkNotice tone="danger">{error}</InkNotice> : null}
      <InkText size="sm" tone="secondary">
        {t('people.picture.note')}
      </InkText>
    </View>
  );
}

const styles = StyleSheet.create({
  body: { gap: Spacing.md },
  face: { alignSelf: 'center' },
});
