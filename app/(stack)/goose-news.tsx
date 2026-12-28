/**
 * My Goose's news: the hub's screen for a Pond that serves `/me/hub`, else the older one.
 */

import React from 'react';

import { HubNews } from '@/components/goose/hub-news';
import { OlderNews } from '@/components/goose/older-news';
import { NotLinked } from '@/components/patterns/not-linked';
import { useCaller } from '@/view-models/use-caller';
import { useHub } from '@/view-models/use-hub';

export default function GooseNewsScreen() {
  return useCaller()?.role === null ? <NotLinked /> : <News />;
}

function News() {
  const { served, state } = useHub();
  if (state === 'probing') return null;
  return served ? <HubNews /> : <OlderNews />;
}
