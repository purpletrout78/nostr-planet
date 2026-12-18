export type Cost = [number, number, number]; // wood, stone, shards
export interface BuildDef { id: string; name: string; cost: Cost; hp: number; range: number; desc: string }
export const BUILDS: BuildDef[] = [
  { id: 'wall', name: 'Wall', cost: [6, 0, 0], hp: 170, range: 0, desc: 'Cheap and sturdy. Static stops to chew on it.' },
  { id: 'bolt', name: 'Bolt turret', cost: [18, 8, 0], hp: 90, range: 10.5, desc: 'Fast single-target shots.' },
  { id: 'mortar', name: 'Mortar', cost: [12, 26, 2], hp: 100, range: 16, desc: 'Slow splash damage. Cannot hit what is close.' },
  { id: 'arc', name: 'Arc coil', cost: [0, 16, 8], hp: 90, range: 7.5, desc: 'Chains between enemies and slows them.' },
  { id: 'hearth', name: 'Hearth', cost: [22, 6, 3], hp: 110, range: 8.5, desc: 'Heals players and buildings nearby.' },
  { id: 'drone', name: 'Harvester', cost: [26, 18, 0], hp: 80, range: 0, desc: 'Gathers wood, stone and the odd shard by itself.' },
];
export interface EnemyDef { name: string; hp: number; spd: number; dmg: number; r: number; cost: number; from: number; score: number }
export const ENEMIES: EnemyDef[] = [
  { name: 'Crawler', hp: 30, spd: 2.7, dmg: 7, r: 0.6, cost: 1, from: 1, score: 10 },
  { name: 'Skitter', hp: 17, spd: 5.0, dmg: 5, r: 0.5, cost: 1.1, from: 2, score: 12 },
  { name: 'Spitter', hp: 42, spd: 2.3, dmg: 10, r: 0.65, cost: 2, from: 3, score: 20 },
  { name: 'Fuse', hp: 38, spd: 3.5, dmg: 70, r: 0.65, cost: 2.2, from: 4, score: 22 },
  { name: 'Brute', hp: 210, spd: 1.8, dmg: 28, r: 1.15, cost: 5, from: 5, score: 60 },
  { name: 'The Censor', hp: 1150, spd: 1.35, dmg: 60, r: 2.1, cost: 18, from: 99, score: 500 },
];
export interface Perk { id: string; name: string; desc: string; team?: boolean; max: number; icon: string }
export const PERKS: Perk[] = [
  { id: 'dmg', name: 'Overdrive', desc: 'Blaster damage +30%', max: 6, icon: '✦' },
  { id: 'rate', name: 'Quick trigger', desc: 'Fire rate +22%', max: 5, icon: '≋' },
  { id: 'multi', name: 'Split beam', desc: 'One more bolt per shot', max: 3, icon: '⋔' },
  { id: 'pierce', name: 'Needle', desc: 'Bolts pass through one more enemy', max: 3, icon: '➶' },
  { id: 'blast', name: 'Hot rounds', desc: 'Your kills explode for area damage', max: 3, icon: '✸' },
  { id: 'crit', name: 'Sharp ear', desc: '+15% chance to hit for triple damage', max: 4, icon: '◎' },
  { id: 'leech', name: 'Siphon', desc: 'Heal 3 health per kill', max: 3, icon: '♥' },
  { id: 'speed', name: 'Spring boots', desc: 'Move 12% faster, dash recharges sooner', max: 4, icon: '»' },
  { id: 'hp', name: 'Thick suit', desc: '+35 max health and a full heal', max: 5, icon: '⬢' },
  { id: 'harvest', name: 'Good hands', desc: 'Gather 50% more, and faster', max: 3, icon: '❦' },
  { id: 'tdmg', name: 'Tuned barrels', desc: 'All buildings deal 25% more damage', team: true, max: 6, icon: '▲' },
  { id: 'trange', name: 'Long antennas', desc: 'All buildings reach 15% further', team: true, max: 3, icon: '◌' },
  { id: 'thorn', name: 'Live wire', desc: 'Walls shock whatever bites them', team: true, max: 3, icon: '⌗' },
  { id: 'mend', name: 'Self repair', desc: 'Buildings and relays slowly heal', team: true, max: 3, icon: '✚' },
  { id: 'luck', name: 'Good reception', desc: 'More stars fall, and they pay more', team: true, max: 3, icon: '★' },
  { id: 'thrift', name: 'Thrift', desc: 'Everything costs 12% less', team: true, max: 3, icon: '◇' },
];
export const DAY = 62, NIGHT = 48, POWER = 14;
export const lightCost = (lit: number): Cost => [30 + lit * 22, 18 + lit * 20, 2 + lit * 6];
