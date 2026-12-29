import { useState } from 'react';
import { Tabs } from '../../../components/ui/Tabs';
import { Overview } from './Overview';
import { UsersTable } from './UsersTable';
import { Campaigns } from './Campaigns';
import { Challenges } from './Challenges';
import { Analytics } from './Analytics';
import { Settings } from './Settings';

type Section = 'overview' | 'users' | 'campaigns' | 'challenges' | 'analytics' | 'settings';

export function EngagementPanel() {
  const [section, setSection] = useState<Section>('overview');
  const [selected, setSelected] = useState<string[]>([]);

  return (
    <div className="space-y-4">
      <Tabs
        size="sm"
        value={section}
        onChange={setSection}
        tabs={[
          { value: 'overview', label: 'Overview' },
          { value: 'users', label: 'Users & segments' },
          { value: 'campaigns', label: 'Campaigns' },
          { value: 'challenges', label: 'Daily challenge' },
          { value: 'analytics', label: 'Analytics' },
          { value: 'settings', label: 'Settings & system' }
        ]}
      />
      {section === 'overview' ? <Overview /> : null}
      {section === 'users' ? (
        <UsersTable
          selected={selected}
          onSelect={setSelected}
          onMessage={() => setSection('campaigns')}
        />
      ) : null}
      {section === 'campaigns' ? <Campaigns selectedUsers={selected} onClearSelected={() => setSelected([])} /> : null}
      {section === 'challenges' ? <Challenges /> : null}
      {section === 'analytics' ? <Analytics /> : null}
      {section === 'settings' ? <Settings /> : null}
    </div>
  );
}
