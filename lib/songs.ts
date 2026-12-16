// Classic public-domain nursery songs, one per unit. Melodies are the
// traditional tunes written as semitone offsets from do (C): do=0 re=2
// mi=4 fa=5 sol=7 la=9 ti=11 do'=12. The same note table drives the
// client WebAudio accompaniment (lib/speech.ts) and the server singing
// voice prosody pitch (app/api/tts/route.ts), so voice and accompaniment
// sing the same real tune.
export type SongLine = { text: string; notes: number[] };
export type Song = {
  id: string; titleEn: string; titleZh: string;
  /** Bilibili BV1AK4y1L77Y (1000集英文儿歌动画) episode page for this song,
   *  real human singing video. Verified per unit. */
  bilibiliPage: number;
  /** seconds per melody step in the accompaniment */
  step: number;
  lines: SongLine[];
};

const L = (text: string, notes: number[]): SongLine => ({ text, notes });

export const SONGS: Record<string, Song> = {
  hello: {
    id: 'happy', titleEn: "If You're Happy and You Know It", titleZh: '如果感到幸福你就拍拍手',
    bilibiliPage: 100,
    step: 0.46,
    lines: [
      L("If you're happy and you know it, clap your hands!", [0, 0, 5, 5, 5, 4, 5, 7, 9, 7, 5]),
      L("If you're happy and you know it, clap your hands!", [0, 0, 5, 5, 5, 4, 5, 7, 9, 7, 5]),
      L("If you're happy and you know it, then your face will surely show it,", [5, 5, 9, 9, 7, 7, 5, 5, 4, 4, 2, 2, 0]),
      L("If you're happy and you know it, clap your hands!", [0, 0, 5, 5, 5, 4, 5, 7, 9, 7, 5]),
    ],
  },
  colors: {
    id: 'baa-baa', titleEn: 'Baa Baa Black Sheep', titleZh: '咩咩黑绵羊',
    bilibiliPage: 69,
    step: 0.52,
    lines: [
      L('Baa, baa, black sheep, have you any wool?', [0, 0, 7, 7, 9, 9, 7]),
      L('Yes sir, yes sir, three bags full!', [5, 5, 4, 4, 2, 2, 0]),
      L('One for the master, one for the dame,', [7, 7, 5, 5, 4, 4, 2]),
      L('One for the little boy who lives down the lane.', [7, 7, 5, 5, 4, 4, 2]),
      L('Baa, baa, black sheep, have you any wool?', [0, 0, 7, 7, 9, 9, 7]),
      L('Yes sir, yes sir, three bags full!', [5, 5, 4, 4, 2, 2, 0]),
    ],
  },
  numbers: {
    id: 'buckle', titleEn: 'One, Two, Buckle My Shoe', titleZh: '一二，扣好我的鞋',
    bilibiliPage: 113,
    step: 0.48,
    lines: [
      L('One, two, buckle my shoe;', [0, 2, 4, 4, 2, 0]),
      L('Three, four, knock at the door;', [2, 4, 5, 5, 4, 2]),
      L('Five, six, pick up sticks;', [4, 5, 7, 7, 5, 4]),
      L('Seven, eight, lay them straight;', [5, 7, 9, 9, 7, 5]),
      L('Nine, ten, a big fat hen!', [7, 9, 12, 9, 7, 5, 4, 2, 0]),
    ],
  },
  body: {
    id: 'head-shoulders', titleEn: 'Head, Shoulders, Knees and Toes', titleZh: '头、肩膀、膝盖和脚趾',
    bilibiliPage: 394,
    step: 0.44,
    lines: [
      L('Head, shoulders, knees and toes, knees and toes,', [0, 7, 9, 7, 5, 4, 2, 4, 2, 0]),
      L('Head, shoulders, knees and toes, knees and toes,', [0, 7, 9, 7, 5, 4, 2, 4, 2, 0]),
      L('And eyes and ears and mouth and nose.', [4, 5, 7, 5, 4, 2, 4, 2]),
      L('Head, shoulders, knees and toes, knees and toes!', [0, 7, 9, 7, 5, 4, 2, 4, 2, 0]),
    ],
  },
  family: {
    id: 'mary-lamb', titleEn: 'Mary Had a Little Lamb', titleZh: '玛丽有一只小羊羔',
    bilibiliPage: 110,
    step: 0.5,
    lines: [
      L('Mary had a little lamb,', [4, 2, 0, 2, 4, 4, 4]),
      L('Little lamb, little lamb,', [2, 2, 2, 4, 7, 7]),
      L('Mary had a little lamb,', [4, 2, 0, 2, 4, 4, 4]),
      L('Its fleece was white as snow.', [4, 2, 2, 4, 2, 0]),
    ],
  },
  animals: {
    id: 'macdonald', titleEn: 'Old MacDonald Had a Farm', titleZh: '老麦克唐纳有个农场',
    bilibiliPage: 112,
    step: 0.48,
    lines: [
      L('Old MacDonald had a farm,', [0, 0, 0, 7, 9, 9, 7]),
      L('E-I-E-I-O!', [4, 4, 2, 2, 0]),
      L('And on his farm he had a duck,', [0, 0, 0, 7, 9, 9, 7]),
      L('E-I-E-I-O!', [4, 4, 2, 2, 0]),
      L('With a quack-quack here and a quack-quack there,', [7, 7, 5, 5, 4, 4, 2, 7, 7, 5, 5, 4, 4, 2]),
      L('Old MacDonald had a farm, E-I-E-I-O!', [0, 0, 0, 7, 9, 9, 7, 4, 4, 2, 2, 0]),
    ],
  },
  food: {
    id: 'hot-cross-buns', titleEn: 'Hot Cross Buns', titleZh: '热十字面包',
    bilibiliPage: 97,
    step: 0.56,
    lines: [
      L('Hot cross buns!', [4, 2, 0]),
      L('Hot cross buns!', [4, 2, 0]),
      L('One a penny, two a penny,', [0, 0, 0, 0, 2, 2, 2, 2]),
      L('Hot cross buns!', [4, 2, 0]),
    ],
  },
  toys: {
    id: 'twinkle', titleEn: 'Twinkle, Twinkle, Little Star', titleZh: '一闪一闪小星星',
    bilibiliPage: 7,
    step: 0.54,
    lines: [
      L('Twinkle, twinkle, little star,', [0, 0, 7, 7, 9, 9, 7]),
      L('How I wonder what you are!', [5, 5, 4, 4, 2, 2, 0]),
      L('Up above the world so high,', [7, 7, 5, 5, 4, 4, 2]),
      L('Like a diamond in the sky.', [7, 7, 5, 5, 4, 4, 2]),
      L('Twinkle, twinkle, little star,', [0, 0, 7, 7, 9, 9, 7]),
      L('How I wonder what you are!', [5, 5, 4, 4, 2, 2, 0]),
    ],
  },
  commands: {
    id: 'mulberry-bush', titleEn: 'Here We Go Round the Mulberry Bush', titleZh: '我们围着桑树转',
    bilibiliPage: 117,
    step: 0.46,
    lines: [
      L('Here we go round the mulberry bush,', [0, 4, 7, 7, 9, 7, 4, 0]),
      L('The mulberry bush, the mulberry bush,', [0, 4, 7, 7, 9, 7, 4]),
      L('Here we go round the mulberry bush,', [0, 4, 7, 7, 9, 7, 4, 0]),
      L('On a cold and frosty morning.', [2, 2, 4, 2, 0, 2, 0]),
    ],
  },
};

export const songById = (id: string | null | undefined): Song | undefined =>
  Object.values(SONGS).find(s => s.id === id);
