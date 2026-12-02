import { createBanCommandButtons } from '@/util/ban-command-buttons.js';

const spamBanButtons = createBanCommandButtons({
  id: 'spam-ban',
  actions: [
    { key: 'scam', label: 'Scam', command: 'ban', duration: '356d' },
    {
      key: 'advertising',
      label: 'Advertising',
      command: 'ban',
      duration: '30d',
    },
    {
      key: 'hacked',
      label: 'Hacked Account',
      command: 'softban',
      duration: null,
    },
  ],
});

export const buildSpamBanButtons = (targetId: string) =>
  spamBanButtons.buildButtons(targetId);
