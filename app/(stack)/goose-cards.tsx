/**
 * Every idea card the member has, new and saved, with refresh; where a pushed card's tap lands, on
 * that card, opened and first.
 */

import React from 'react';
import { useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { InkNotice, InkText } from '@/components/ui/ink';

import { ScreenScroll } from '@/components/goose/hub-parts';
import { IdeaCardSetView } from '@/components/goose/idea-cards';
import { ContentUnavailable } from '@/components/patterns/content-unavailable';
import { Spacing } from '@/constants/spacing';
import { isUnavailable } from '@/models/content-state';
import { routeId } from '@/models/me-read';
import { useContentState } from '@/view-models/use-content-state';
import { useHub } from '@/view-models/use-hub';
import { useIdeaCards } from '@/view-models/use-idea-cards';
import { usePullToRefresh } from '@/view-models/use-pull-to-refresh';

export default function GooseCardsScreen() {
  const { t } = useTranslation();
  const named = routeId(useLocalSearchParams<{ card?: string }>().card);
  const { hub } = useHub();
  const cards = useIdeaCards(hub?.ideaCards === true);
  const pull = usePullToRefresh(cards.actions.reload);
  const state = useContentState({ refused: cards.refused, loading: cards.loading, failed: cards.failed, hasContent: cards.cards.length > 0 });
  const card = cards.cards.find((c) => c.id === named);
  const gone = named !== '' && !card && (state === 'ready' || state === 'empty') && hub?.ideaCards === true;
  return (
    <ScreenScroll pull={pull} gap={Spacing.xl}>
      <InkText tone="secondary">{t('goose.ideaCards.subtitle')}</InkText>
      {gone ? <InkNotice tone="neutral">{t('goose.ideaCards.gone')}</InkNotice> : null}
      {isUnavailable(state) ? <ContentUnavailable state={state} reason={cards.error} onRetry={cards.actions.reload} /> : <IdeaCardSetView vm={cards} named={card} />}
    </ScreenScroll>
  );
}
