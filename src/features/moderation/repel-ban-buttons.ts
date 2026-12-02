import { createBanCommandButtons } from '@/util/ban-command-buttons.js';

const repelBanButtons = createBanCommandButtons({
  id: 'repel-ban',
  actions: {
    solicit: { label: 'Solicit/Recruit', command: 'ban', duration: '356d' },
    scam: { label: 'Scam', command: 'ban', duration: '356d' },
    disruptive: { label: 'Disruptive', command: 'ban', duration: '30d' },
    hacked: { label: 'Hacked', command: 'softban', duration: null },
  },
});

export const buildRepelBanButtons = (targetId: string) =>
  repelBanButtons.buildButtons(targetId);
