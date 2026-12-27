// The Profile tab of the Settings window: saving a copy of the profile and putting one back.
import { registerSettingsSection } from '../ui/settingsDialog.js';
import { backupCard } from './ui.js';

registerSettingsSection({
  id: 'profile',
  title: 'Your profile',
  group: 'profile',
  order: 10,
  render(body) {
    body.append(backupCard());
  },
});
