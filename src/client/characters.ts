export interface CharacterProfile {
  id: string;
  name: string;
  title: string;
  isFemale: boolean;
  portraitUrl?: string;
  monogram: string;
  accentColor: string;
  secondaryColor: string;
  quotes: {
    chow: string;
    pung: string;
    kong: string;
    selfDraw: string;
    winDiscard: string;
  };
}

export const CHARACTERS: CharacterProfile[] = [
  {
    id: 'lin-qinghe',
    name: '林清禾',
    title: '茶室策士',
    isFemale: true,
    portraitUrl: './assets/characters/char_01_lin_qinghe.webp',
    monogram: '禾',
    accentColor: '#1F5E63',
    secondaryColor: '#F2C464',
    quotes: {
      chow: '這張牌，就順勢收下了。',
      pung: '慢了一步呢，這組我碰！',
      kong: '茶香正濃，再開一槓。',
      selfDraw: '茶剛好回甘，這局也正好收尾。',
      winDiscard: '承讓了，這張正好是我在等的牌。',
    },
  },
  {
    id: 'chen-yuxuan',
    name: '陳宇軒',
    title: '都會棋手',
    isFemale: false,
    portraitUrl: './assets/characters/char_02_chen_yuxuan.webp',
    monogram: '軒',
    accentColor: '#2B3459',
    secondaryColor: '#5BE0E5',
    quotes: {
      chow: '節奏不錯，這張我吃了！',
      pung: '算準時機，碰！',
      kong: '底氣足得很，槓上加花！',
      selfDraw: '計算分毫不差——自摸！',
      winDiscard: '抓到了！不好意思，這把胡囉。',
    },
  },
  {
    id: 'su-yuqing',
    name: '蘇語晴',
    title: '櫻華雀姬',
    isFemale: true,
    portraitUrl: './assets/characters/char_03_su_yuqing.webp',
    monogram: '晴',
    accentColor: '#9E3B5A',
    secondaryColor: '#F4A6B8',
    quotes: {
      chow: '櫻花開得正好，這張我吃～',
      pung: '哇，剛好一對！碰！',
      kong: '四張齊全，看我的槓！',
      selfDraw: '好運連連，自摸啦！',
      winDiscard: '謝謝放槍～這局歸我囉！',
    },
  },
  {
    id: 'zhou-mingyuan',
    name: '周明遠',
    title: '翠林宗師',
    isFemale: false,
    portraitUrl: './assets/characters/char_04_zhou_mingyuan.webp',
    monogram: '遠',
    accentColor: '#235943',
    secondaryColor: '#D9A74A',
    quotes: {
      chow: '順水推舟，吃牌！',
      pung: '穩紮穩打，這張我碰。',
      kong: '聚氣開槓，請接招。',
      selfDraw: '水到渠成，自摸！',
      winDiscard: '棋高一著，胡牌！',
    },
  },
];

export function getCharacterById(id: string): CharacterProfile {
  return CHARACTERS.find((c) => c.id === id) ?? CHARACTERS[0];
}

export function assignTableCharacters(playerCharId: string): [
  CharacterProfile,
  CharacterProfile,
  CharacterProfile,
  CharacterProfile,
] {
  const player = getCharacterById(playerCharId);
  const others = CHARACTERS.filter((c) => c.id !== player.id);
  return [player, others[0], others[1], others[2]];
}
