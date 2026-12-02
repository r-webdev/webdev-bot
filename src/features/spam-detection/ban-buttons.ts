import { createBanCommandButtons } from '@/util/ban-command-buttons.js';

const spamBanButtons = createBanCommandButtons({
  id: 'spam-ban',
  actions: {
    scam: { label: 'Scam', command: 'ban', duration: '356d' },
    advertising: { label: 'Advertising', command: 'ban', duration: '30d' },
    hacked: { label: 'Hacked Account', command: 'softban', duration: null },
  },
});

export const buildSpamBanButtons = (targetId: string) =>
  spamBanButtons.buildButtons(targetId);
