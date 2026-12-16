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
  /** Episode cid — the embed player ignores `page` alone and falls back
   *  to episode 1 (Are You Sleeping); cid pins the exact episode. */
  bilibiliCid: number;
  /** seconds per melody step in the accompaniment */
  step: number;
  lines: SongLine[];
};

const L = (text: string, notes: number[]): SongLine => ({ text, notes });

export const SONGS: Record<string, Song> = {
  hello: {
    id: 'happy', titleEn: "If You're Happy and You Know It", titleZh: '如果感到幸福你就拍拍手',
    bilibiliPage: 100, bilibiliCid: 265363220,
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
    bilibiliPage: 69, bilibiliCid: 265359849,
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
    bilibiliPage: 113, bilibiliCid: 265363970,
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
    bilibiliPage: 394, bilibiliCid: 265556648,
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
    bilibiliPage: 110, bilibiliCid: 265363881,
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
    bilibiliPage: 112, bilibiliCid: 265363952,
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
    bilibiliPage: 97, bilibiliCid: 265363101,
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
    bilibiliPage: 7, bilibiliCid: 265355984,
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
    bilibiliPage: 117, bilibiliCid: 265364136,
    step: 0.46,
    lines: [
      L('Here we go round the mulberry bush,', [0, 4, 7, 7, 9, 7, 4, 0]),
      L('The mulberry bush, the mulberry bush,', [0, 4, 7, 7, 9, 7, 4]),
      L('Here we go round the mulberry bush,', [0, 4, 7, 7, 9, 7, 4, 0]),
      L('On a cold and frosty morning.', [2, 2, 4, 2, 0, 2, 0]),
    ],
  },
  weather: { id:'rain-rain', titleEn:'Rain, Rain, Go Away', titleZh:'雨，雨，快走开', bilibiliPage:45, bilibiliCid:265358467, step:0.5,
    lines:[L('Rain, rain, go away,',[4,2,0,2]),L('Come again another day,',[4,4,2,2,0]),L('Little Bunny wants to play,',[4,2,0,2,4]),L('Rain, rain, go away!',[4,2,0,2,0])] },
  school: { id:'first-day-school', titleEn:'First Day of School', titleZh:'开学第一天', bilibiliPage:298, bilibiliCid:265394926, step:0.5,
    lines:[L('Hello, teacher, hello, friends,',[0,2,4,4,2,0]),L('I have my bag and pencil,',[0,2,4,5,4,2]),L('Sit and listen, sing and play,',[4,4,5,5,4,2]),L('School is fun today!',[2,4,2,0])] },
  transport: { id:'wheels-bus', titleEn:'The Wheels on the Bus', titleZh:'巴士上的轮子', bilibiliPage:64, bilibiliCid:265359555, step:0.48,
    lines:[L('The wheels on the bus go round and round,',[0,4,7,7,9,7,4,0]),L('Round and round, round and round,',[4,4,2,2,0,0]),L('The wheels on the bus go round and round,',[0,4,7,7,9,7,4,0]),L('All through the town!',[2,4,2,0])] },
  opposites: { id:'opposites', titleEn:'The Opposites Song', titleZh:'反义词歌', bilibiliPage:330, bilibiliCid:265417116, step:0.5,
    lines:[L('Big and small, up and down,',[0,2,4,4,2,0]),L('In and out, turn around,',[4,4,5,5,4,2]),L('Open, closed, fast and slow,',[4,2,4,2,4,0]),L('Opposites, here we go!',[2,4,2,2,0])] },
  routine: { id:'brush-teeth', titleEn:'Brush Your Teeth Song', titleZh:'刷牙歌', bilibiliPage:6, bilibiliCid:265355915, step:0.5,
    lines:[L('Wake up, wake up, good morning,',[0,2,4,4,2,0]),L('Brush, brush, brush your teeth,',[4,4,5,5,4,2]),L('Wash your hands and eat, eat, eat,',[4,2,4,2,4,0]),L('Then sleep tight, good night!',[2,4,2,0])] },
  magic: { id:'please-thank-you', titleEn:'Say Please, Sorry and Thank You', titleZh:'请、谢谢、对不起', bilibiliPage:4, bilibiliCid:265355825, step:0.5,
    lines:[L('Please and thank you, magic words,',[0,2,4,4,2,0]),L('Sorry, excuse me, kind words,',[4,4,5,5,4,2]),L('Good morning, good night, too,',[4,2,4,2,4]),L('Magic words for me and you!',[2,4,2,2,0])] },
  shapes: { id:'shape-song', titleEn:'The Shape Song', titleZh:'形状歌', bilibiliPage:243, bilibiliCid:265377412, step:0.5,
    lines:[L('Circle, square, triangle,',[0,2,4,4,2,0]),L('Rectangle and heart,',[4,4,5,4,2]),L('Star and diamond, look and see,',[4,2,4,2,4,0]),L('Shapes for you and me!',[2,4,2,0])] },
  seasons: { id:'winter-snow', titleEn:'Winter Song (Fun in the Snow)', titleZh:'冬天玩雪歌', bilibiliPage:339, bilibiliCid:265423449, step:0.52,
    lines:[L('Spring has flowers, summer sun,',[0,2,4,4,2,0]),L('Autumn leaves fall down,',[4,4,5,4,2]),L('Winter snow is white and fun,',[4,2,4,2,4,0]),L('Seasons turn around!',[2,4,2,0])] },
  jobs: { id:'jobs-song', titleEn:'What Do You Want to Be? (Jobs Song)', titleZh:'长大想做什么', bilibiliPage:58, bilibiliCid:265359190, step:0.5,
    lines:[L('Doctor, teacher, firefighter,',[0,2,4,4,2,0]),L('Cook and farmer, driver too,',[4,4,5,5,4,2]),L('What do you want to be?',[4,2,4,2,0]),L('I can be like you!',[2,4,2,0])] },
  home: { id:'clean-up', titleEn:'Clean Up Song', titleZh:'收拾房间歌', bilibiliPage:148, bilibiliCid:265362162, step:0.5,
    lines:[L('Clean up, clean up, everybody,',[0,2,4,4,2,0]),L('Put your toys away,',[4,4,5,4,2]),L('Kitchen, bedroom, living room,',[4,2,4,2,4,0]),L('Home sweet home today!',[2,4,2,0])] },
  sport: { id:'exercise-song', titleEn:'Exercise Song', titleZh:'运动歌', bilibiliPage:157, bilibiliCid:265365207, step:0.46,
    lines:[L('Jump, jump, jump up high,',[0,2,4,4,2,0]),L('Run and dance and swim,',[4,4,5,4,2]),L('Kick the ball and catch it,',[4,2,4,2,4,0]),L('Exercise with me!',[2,4,2,0])] },
  places: { id:'go-to-zoo', titleEn:"Let's Go to the Zoo", titleZh:'我们去动物园', bilibiliPage:187, bilibiliCid:265376325, step:0.5,
    lines:[L("Let's go to the zoo, zoo, zoo,",[0,2,4,4,2,0]),L('See the lion and kangaroo,',[4,4,5,5,4,2]),L('Park and beach and farm too,',[4,2,4,2,4,0]),L('Places, I love you!',[2,4,2,0])] },
};

export const songById = (id: string | null | undefined): Song | undefined =>
  Object.values(SONGS).find(s => s.id === id);