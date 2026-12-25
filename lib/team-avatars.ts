import liftedGreen from '@/assets/lifted_green.png';
import liftedPurple from '@/assets/lifted_purple.png';
import liftedBlue from '@/assets/lifted_blue.png';
import liftedRed from '@/assets/lifted_red.png';
import liftedOrange from '@/assets/lifted_orange.png';

const TEAM_AVATARS = new Map<string, string>([
  ['nvco', liftedGreen],
  ['nico', liftedGreen],
  ['felix', liftedPurple],
  ['intensem8', liftedPurple],
  ['maurice', liftedBlue],
  ['rici', liftedBlue],
  ['julian', liftedRed],
  ['speak', liftedRed],
  ['sky', liftedOrange],
  ['magnus', liftedOrange],
]);

export function getTeamAvatar(userName: string): string | undefined {
  return TEAM_AVATARS.get(userName.trim().toLowerCase());
}
