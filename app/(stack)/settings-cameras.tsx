import React from 'react';

import { MembersOnly } from '@/components/patterns/members-only';
import { SettingsPageScreen } from '@/components/settings/settings-page';

/** Its first row is the live picture, so unlike other settings a guest does not get to read it. */
export default function SettingsCamerasScreen() {
  return (
    <MembersOnly>
      <SettingsPageScreen page="cameras" />
    </MembersOnly>
  );
}
