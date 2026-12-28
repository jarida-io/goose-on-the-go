// "More your Goose can do": what this Pond has switched on (docs/MY-GOOSE-HUB.md, part 7).

import { useMemo } from 'react';

import { catalogHref, type CatalogItem } from '@/models/catalog';
import { useHubRead } from './hub-read';
import { useRouteShown } from './use-caller';

const NONE: CatalogItem[] = [];

export function useCatalog(enabled = true) {
  const catalog = useHubRead<CatalogItem[]>('catalog', (s) => s.catalog(), NONE, 30 * 60_000, enabled);
  const shown = useRouteShown();
  // What opens a page this person is not shown (the cameras, for a guest) is not offered to them.
  const data = useMemo(() => catalog.data.filter((item) => !item.opens || shown(catalogHref(item.opens))), [catalog.data, shown]);
  return { ...catalog, data };
}
