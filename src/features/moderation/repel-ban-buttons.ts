import { createBanCommandButtons } from '@/util/ban-command-buttons.js';

const repelBanButtons = createBanCommandButtons({
  id: 'repel-ban',
  actions: [
    {
      key: 'solicit',
      label: 'Solicit/Recruit',
      command: 'ban',
      duration: '356d',
    },
    { key: 'scam', label: 'Scam', command: 'ban', duration: '356d' },
    { key: 'disruptive', label: 'Disruptive', command: 'ban', duration: '30d' },
    { key: 'hacked', label: 'Hacked', command: 'softban', duration: null },
  ],
});

export const buildRepelBanButtons = (targetId: string) =>
  repelBanButtons.buildButtons(targetId);
