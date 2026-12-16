// Curriculum design references (no copyrighted text copied):
// CEFR Pre-A1 / Cambridge Young Learners Starters topics, Jolly Phonics sound
// order, Khan Academy Kids early-literacy progression, TPR (Total Physical
// Response). Stories and dialogues below are original; songs are classic public-domain nursery songs (lib/songs.ts).

import { SONGS, type Song } from './songs';

export type { Song };
export type Word = { id: string; en: string; zh: string; emoji: string; action?: string };
/** One picture-book page. Plain strings are accepted for backward compat. */
export type StoryLine = string | { en: string; emoji: string };
export type StoryQuestion = { en: string; zh: string; answerEn: string; options: { en: string; emoji: string }[] };
export type Unit = {
  id: string; level?: 0 | 1; titleZh: string; titleEn: string; emoji: string; color: string;
  goalZh: string; words: Word[];
  frame: string; // sentence frame with ___
  chant: string[]; // original chant lines (kept for backward compat)
  song?: Song; // classic public-domain nursery song for this unit
  story: StoryLine[]; // original picture-book pages (big emoji scene + one sentence)
  storyQ?: StoryQuestion; // tap-the-picture question at the end of the story
  storyZh: string;
  tpr: { en: string; zh: string }[];
  parentTipZh: string;
};

const w = (unit: string, en: string, zh: string, emoji: string, action?: string): Word =>
  ({ id: `${unit}.${en.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`, en, zh, emoji, action });

export const UNITS: Unit[] = [
  {
    id: 'hello', titleZh: '打招呼', titleEn: 'Hello!', emoji: '👋', color: '#ff8fab',
    goalZh: '能听懂问候，愿意挥手说 Hello，并说出名字和心情。',
    words: [w('hello','hello','你好','👋','挥挥手'), w('hello','bye-bye','再见','🙋','挥手再见'),
      w('hello','happy','开心','😊','做开心的脸'), w('hello','sad','难过','😢','做难过的脸'),
      w('hello','sleepy','困了','😴','假装睡觉'), w('hello','friend','朋友','🧒','和朋友击掌'),
      w('hello','name','名字','🏷️','指指自己')],
    frame: "Hello! I'm ___.",
    chant: ['Hello, hello, wave your hand!', 'Hello, hello, I am your friend!',
      'Happy, happy, smile, smile, smile!', 'Bye-bye, bye-bye, see you soon!'],
    song: SONGS.hello,
    story: [{ en: "Bunny sees a little bird.", emoji: "🐰🐦" }, { en: "\"Hello!\" says Bunny.", emoji: "🐰👋" }, { en: "\"Hello!\" says the bird.", emoji: "🐦👋" }, { en: "They smile and play together.", emoji: "🐰🐦🎈" }],
    storyQ: { en: 'Who says hello?', zh: '谁在打招呼？', answerEn: 'bunny', options: [{ en: 'bunny', emoji: '🐰' }, { en: 'cat', emoji: '🐱' }, { en: 'fish', emoji: '🐟' }] },
    storyZh: '小兔子遇见小鸟，互相打招呼，一起玩。',
    tpr: [{ en: 'Wave your hand.', zh: '挥挥手' }, { en: 'Smile!', zh: '笑一个' },
      { en: 'Clap your hands.', zh: '拍拍手' }, { en: 'Say bye-bye.', zh: '说再见' }],
    parentTipZh: '回家进门时用 Hello 打招呼，问 “Are you happy?” 让孩子用表情或单词回答。',
  },
  {
    id: 'colors', titleZh: '颜色', titleEn: 'Colors', emoji: '🌈', color: '#ffb703',
    goalZh: '听辨 7 种颜色，能指认生活中的颜色。',
    words: [w('colors','red','红色','🔴'), w('colors','blue','蓝色','🔵'),
      w('colors','yellow','黄色','🟡'), w('colors','green','绿色','🟢'),
      w('colors','pink','粉色','🌸'), w('colors','orange','橙色','🟠'),
      w('colors','purple','紫色','🟣')],
    frame: 'I see ___.',
    chant: ['Red and blue, yellow too,', 'Green and pink, I see you!',
      'Orange, purple, what a rainbow!', 'Colors, colors, everywhere!'],
    song: SONGS.colors,
    story: [{ en: "Bunny paints a rainbow.", emoji: "🐰🎨🌈" }, { en: "Red, orange, yellow, green.", emoji: "🔴🟠🟡🟢" }, { en: "Blue and purple too.", emoji: "🔵🟣" }, { en: "\"Wow, so pretty!\" says Bunny.", emoji: "🐰😍🌈" }],
    storyQ: { en: 'What does Bunny paint?', zh: '小兔子画了什么？', answerEn: 'rainbow', options: [{ en: 'rainbow', emoji: '🌈' }, { en: 'ball', emoji: '⚽' }, { en: 'hat', emoji: '🧢' }] },
    storyZh: '小兔子画了一道彩虹，认识各种颜色。',
    tpr: [{ en: 'Touch something red.', zh: '摸一摸红色的东西' },
      { en: 'Point to blue.', zh: '指一指蓝色' },
      { en: 'Jump like a rainbow.', zh: '像彩虹一样跳一跳' }],
    parentTipZh: '散步时玩找颜色：说 “I see red!” 让孩子找红色的东西。',
  },
  {
    id: 'numbers', titleZh: '数字 1–10', titleEn: 'Numbers', emoji: '🔢', color: '#4cc9f0',
    goalZh: '能数 1–10，听数字做动作、数实物。',
    words: ['one|一|1️⃣','two|二|2️⃣','three|三|3️⃣','four|四|4️⃣','five|五|5️⃣',
      'six|六|6️⃣','seven|七|7️⃣','eight|八|8️⃣','nine|九|9️⃣','ten|十|🔟']
      .map(s => { const [en, zh, e] = s.split('|'); return w('numbers', en, zh, e, `伸出手指 ${en}`); }),
    frame: 'I see ___ apples.',
    chant: ['One, two, three, four, five,', 'Six, seven, eight, nine, ten!',
      'Count with me, clap, clap, clap!', 'Numbers are fun, again, again!'],
    song: SONGS.numbers,
    story: [{ en: "Bunny has three apples.", emoji: "🐰🍎🍎🍎" }, { en: "One, two, three!", emoji: "1️⃣2️⃣3️⃣" }, { en: "Bird has five seeds.", emoji: "🐦🌰🌰🌰🌰🌰" }, { en: "One, two, three, four, five!", emoji: "1️⃣2️⃣3️⃣4️⃣5️⃣" }],
    storyQ: { en: 'How many apples?', zh: '有几个苹果？', answerEn: 'three', options: [{ en: 'three', emoji: '3️⃣' }, { en: 'five', emoji: '5️⃣' }, { en: 'ten', emoji: '🔟' }] },
    storyZh: '小兔子数苹果，小鸟数种子。',
    tpr: [{ en: 'Clap three times.', zh: '拍手 3 下' }, { en: 'Jump five times.', zh: '跳 5 下' },
      { en: 'Show me ten fingers.', zh: '伸出十根手指' }],
    parentTipZh: '上下楼梯、吃水果时一起数数，数到几就拍几下手。',
  },
  {
    id: 'body', titleZh: '身体与动作', titleEn: 'My Body', emoji: '🙌', color: '#80ed99',
    goalZh: '听懂身体部位指令并做动作（TPR 核心单元）。',
    words: [w('body','head','头','🙆','摸摸头'), w('body','nose','鼻子','👃','摸摸鼻子'),
      w('body','eyes','眼睛','👀','眨眨眼'), w('body','ears','耳朵','👂','摸摸耳朵'),
      w('body','hands','手','👐','摇摇手'), w('body','feet','脚','🦶','跺跺脚'),
      w('body','tummy','肚子','🤰','摸摸肚子')],
    frame: 'Touch your ___.',
    chant: ['Touch your head, touch your nose,', 'Touch your ears and touch your toes!',
      'Shake your hands, stamp your feet,', 'Wiggle, wiggle, what a treat!'],
    song: SONGS.body,
    story: [{ en: "Bunny wakes up.", emoji: "🐰🌅" }, { en: "Touch your head. Touch your nose.", emoji: "🙆👃" }, { en: "Shake your hands. Stamp your feet.", emoji: "👐🦶" }, { en: "\"I am ready!\" says Bunny.", emoji: "🐰🎒" }],
    storyQ: { en: 'Touch your nose! Which one?', zh: '摸摸鼻子，是哪个？', answerEn: 'nose', options: [{ en: 'nose', emoji: '👃' }, { en: 'ear', emoji: '👂' }, { en: 'foot', emoji: '🦶' }] },
    storyZh: '小兔子起床活动身体，准备出门。',
    tpr: [{ en: 'Touch your head.', zh: '摸摸头' }, { en: 'Touch your nose.', zh: '摸摸鼻子' },
      { en: 'Shake your hands.', zh: '摇摇手' }, { en: 'Stamp your feet.', zh: '跺跺脚' },
      { en: 'Blink your eyes.', zh: '眨眨眼' }],
    parentTipZh: '洗澡穿衣时说 Touch your nose / hands，让孩子边听边做。',
  },
  {
    id: 'family', titleZh: '家人', titleEn: 'My Family', emoji: '🏠', color: '#f4a261',
    goalZh: '能说出家人称呼，表达喜欢。',
    words: [{ id: 'family.mummy', en: 'mommy', zh: '妈妈', emoji: '👩' } /* id kept for saved progress */, w('family','daddy','爸爸','👨'),
      w('family','grandma','奶奶/外婆','👵'), w('family','grandpa','爷爷/外公','👴'),
      w('family','sister','姐妹','👧'), w('family','brother','兄弟','👦'),
      w('family','baby','宝宝','👶')],
    frame: 'I love my ___.',
    chant: ['Mommy, daddy, I love you!', 'Grandma, grandpa, I love you!',
      'Sister, brother, baby too,', 'Family, family, I love you!'],
    song: SONGS.family,
    story: [{ en: "Bunny is at home.", emoji: "🐰🏠" }, { en: "\"Hello, Mommy! Hello, Daddy!\"", emoji: "👩👨👋" }, { en: "Grandma gives Bunny a hug.", emoji: "👵🤗🐰" }, { en: "\"I love my family!\"", emoji: "🐰❤️🏠" }],
    storyQ: { en: 'Who gives Bunny a hug?', zh: '谁抱了小兔子？', answerEn: 'grandma', options: [{ en: 'grandma', emoji: '👵' }, { en: 'baby', emoji: '👶' }, { en: 'brother', emoji: '👦' }] },
    storyZh: '小兔子在家和家人拥抱。',
    tpr: [{ en: 'Give a big hug.', zh: '来个大拥抱' }, { en: 'Wave to Mommy.', zh: '向妈妈挥手' },
      { en: 'Blow a kiss.', zh: '飞吻一个' }],
    parentTipZh: '看全家福时指认：This is Mommy. I love Mommy.',
  },
  {
    id: 'animals', titleZh: '动物', titleEn: 'Animals', emoji: '🐰', color: '#90e0a8',
    goalZh: '认识常见动物，能模仿叫声和动作。',
    words: [w('animals','rabbit','兔子','🐰','像兔子一样跳'), w('animals','cat','猫','🐱','学猫叫'),
      w('animals','dog','狗','🐶','学狗叫'), w('animals','bird','鸟','🐦','扇动翅膀'),
      w('animals','fish','鱼','🐟','像鱼一样游'), w('animals','duck','鸭子','🦆','学鸭子走路'),
      w('animals','elephant','大象','🐘','甩长鼻子')],
    frame: "What's this? It's a ___.",
    chant: ['Rabbit, rabbit, hop, hop, hop!', 'Cat and dog, bird and fish,',
      'Duck says quack, elephant is big!', 'Animals, animals, I love you!'],
    song: SONGS.animals,
    story: [{ en: "Bunny goes to the farm.", emoji: "🐰🚜" }, { en: "A cat, a dog, a duck!", emoji: "🐱🐶🦆" }, { en: "\"Quack, quack!\" says the duck.", emoji: "🦆💬" }, { en: "Bunny laughs and hops.", emoji: "🐰😂" }],
    storyQ: { en: 'Who says quack, quack?', zh: '谁在嘎嘎叫？', answerEn: 'duck', options: [{ en: 'duck', emoji: '🦆' }, { en: 'cat', emoji: '🐱' }, { en: 'dog', emoji: '🐶' }] },
    storyZh: '小兔子去农场，遇见猫、狗和鸭子。',
    tpr: [{ en: 'Hop like a rabbit.', zh: '像兔子一样跳' }, { en: 'Swim like a fish.', zh: '像鱼一样游' },
      { en: 'Fly like a bird.', zh: '像鸟一样飞' }, { en: 'Walk like a duck.', zh: '像鸭子一样走' }],
    parentTipZh: '读绘本或去公园时问 “What\'s this?” 让孩子说 It\'s a dog.',
  },
  {
    id: 'food', titleZh: '食物', titleEn: 'Yummy Food', emoji: '🍎', color: '#ff9770',
    goalZh: '认识常见食物，表达喜欢/想要。',
    words: [w('food','apple','苹果','🍎'), w('food','banana','香蕉','🍌'),
      w('food','milk','牛奶','🥛'), w('food','bread','面包','🍞'),
      w('food','egg','鸡蛋','🥚'), w('food','rice','米饭','🍚'),
      w('food','strawberry','草莓','🍓')],
    frame: 'I like ___.',
    chant: ['Apple, banana, yummy, yummy!', 'Milk and bread, in my tummy!',
      'Egg and rice, strawberry sweet,', 'I like, I like, time to eat!'],
    song: SONGS.food,
    story: [{ en: "Bunny is hungry.", emoji: "🐰😋" }, { en: "\"I like apples. I like milk.\"", emoji: "🍎🥛" }, { en: "Yum, yum, yum!", emoji: "😋😋😋" }, { en: "\"Thank you!\" says Bunny.", emoji: "🐰🙏" }],
    storyQ: { en: 'What does Bunny like?', zh: '小兔子喜欢吃什么？', answerEn: 'apple', options: [{ en: 'apple', emoji: '🍎' }, { en: 'egg', emoji: '🥚' }, { en: 'bread', emoji: '🍞' }] },
    storyZh: '小兔子饿了，吃苹果喝牛奶，说谢谢。',
    tpr: [{ en: 'Pretend to eat an apple.', zh: '假装吃苹果' },
      { en: 'Pretend to drink milk.', zh: '假装喝牛奶' },
      { en: 'Rub your tummy. Yummy!', zh: '摸摸肚子，真好吃' }],
    parentTipZh: '吃饭时问 “Do you like rice?” 让孩子答 Yes / I like rice.',
  },
  {
    id: 'toys', titleZh: '玩具与衣物', titleEn: 'Toys & Clothes', emoji: '🧸', color: '#cdb4db',
    goalZh: '认识玩具衣物，能说这是我的。',
    words: [w('toys','ball','球','⚽'), w('toys','doll','娃娃','🪆'),
      w('toys','car','小汽车','🚗'), w('toys','book','书','📖'),
      w('toys','hat','帽子','🧢'), w('toys','shoes','鞋子','👟'),
      w('toys','dress','裙子','👗')],
    frame: 'This is my ___.',
    chant: ['Ball and doll, car and book,', 'Hat and shoes, take a look!',
      'This is mine, that is yours,', 'Play together, more and more!'],
    song: SONGS.toys,
    story: [{ en: "Bunny has a red ball.", emoji: "🐰🔴⚽" }, { en: "\"This is my ball.\"", emoji: "⚽🐰" }, { en: "Bird has a blue hat.", emoji: "🐦🔵🧢" }, { en: "\"This is my hat.\" They play together.", emoji: "🐰🐦🎈" }],
    storyQ: { en: "What is Bunny's?", zh: '哪个是小兔子的？', answerEn: 'ball', options: [{ en: 'ball', emoji: '⚽' }, { en: 'hat', emoji: '🧢' }, { en: 'book', emoji: '📖' }] },
    storyZh: '小兔子有红球，小鸟有蓝帽子，一起玩。',
    tpr: [{ en: 'Bounce the ball.', zh: '拍拍球' }, { en: 'Put on your hat.', zh: '戴上帽子' },
      { en: 'Drive the car. Beep beep!', zh: '开小汽车，嘀嘀' }],
    parentTipZh: '收拾玩具时说 This is my ball，让孩子把玩具放回原处。',
  },
  {
    id: 'commands', titleZh: '日常指令', titleEn: 'Do It!', emoji: '⭐', color: '#ffd166',
    goalZh: '听懂日常指令并行动，为幼儿园课堂做准备。',
    words: [w('commands','stand up','站起来','🧍','站起来'), w('commands','sit down','坐下','🪑','坐下'),
      w('commands','jump','跳','🦘','跳一跳'), w('commands','run','跑','🏃','原地跑'),
      w('commands','stop','停','✋','停住不动'), w('commands','listen','听','👂','竖起耳朵听'),
      w('commands','look','看','👀','仔细看')],
    frame: '___ please!',
    chant: ['Stand up, sit down, jump, jump, jump!', 'Run, run, run, and stop!',
      'Listen, listen, look at me,', 'Do it, do it, one, two, three!'],
    song: SONGS.commands,
    story: [{ en: "Teacher Bunny says, \"Stand up!\"", emoji: "👩‍🏫🐰🧍" }, { en: "All the animals stand up.", emoji: "🐱🐶🦆🧍" }, { en: "\"Jump! Run! Stop!\"", emoji: "🦘🏃✋" }, { en: "\"Great job!\" says Teacher Bunny.", emoji: "⭐🎉" }],
    storyQ: { en: 'Teacher says: Jump! Which one?', zh: '老师说跳，是哪个？', answerEn: 'jump', options: [{ en: 'jump', emoji: '🦘' }, { en: 'sit', emoji: '🪑' }, { en: 'sleep', emoji: '😴' }] },
    storyZh: '兔子老师发指令，小动物们一起做动作。',
    tpr: [{ en: 'Stand up.', zh: '站起来' }, { en: 'Sit down.', zh: '坐下' },
      { en: 'Jump!', zh: '跳' }, { en: 'Run!', zh: '跑' }, { en: 'Stop!', zh: '停' },
      { en: 'Listen!', zh: '听' }],
    parentTipZh: '玩 Simon Says 简化版：只说指令，孩子做对就击掌。',
  },
  // ---- Level 1 ----
  { id:'weather', level:1, titleZh:'天气', titleEn:'Weather', emoji:'🌦️', color:'#a8dadc',
    goalZh:'听懂天气，能说今天天气怎么样。',
    words:[w('weather','sunny','晴天','☀️','抬头看太阳'),w('weather','rainy','下雨','🌧️','假装撑伞'),w('weather','cloudy','多云','☁️','指指云'),w('weather','snowy','下雪','🌨️','接雪花'),w('weather','windy','刮风','💨','摇摇身体'),w('weather','hot','热','🥵','扇扇风'),w('weather','cold','冷','🥶','抱紧自己'),w('weather','rainbow','彩虹','🌈','画一道弧')],
    frame:"It's ___ today.", chant:['Sunny, rainy, cloudy day,','Snowy, windy, hip hooray!','Hot and cold, rainbow bright,','Weather, weather, day and night!'], song:SONGS.weather,
    story:[{en:'Bunny looks outside.',emoji:'🐰🪟'},{en:'It is rainy today.',emoji:'🌧️☂️'},{en:'Then the sun comes out.',emoji:'☀️😊'},{en:'"Look, a rainbow!"',emoji:'🐰🌈'}],
    storyQ:{en:'What is in the sky?',zh:'天上有什么？',answerEn:'rainbow',options:[{en:'rainbow',emoji:'🌈'},{en:'snow',emoji:'🌨️'},{en:'cloud',emoji:'☁️'}]},
    storyZh:'下雨后太阳出来，小兔子看见彩虹。',
    tpr:[{en:'Pretend to hold an umbrella.',zh:'假装撑伞'},{en:'Shiver. It is cold!',zh:'发抖，好冷'},{en:'Fan yourself. It is hot!',zh:'扇风，好热'}],
    parentTipZh:'出门前看窗外问 How is the weather? 孩子答 It is sunny.' },
  { id:'school', level:1, titleZh:'学校', titleEn:'School', emoji:'🎒', color:'#ffd6a5',
    goalZh:'认识学校用品，为幼儿园做准备。',
    words:[w('school','teacher','老师','👩‍🏫','向老师挥手'),w('school','bag','书包','🎒','背上书包'),w('school','pencil','铅笔','✏️','假装写字'),w('school','crayon','蜡笔','🖍️','假装画画'),w('school','chair','椅子','🪑','坐下'),w('school','desk','桌子','🗄️','摸摸桌子'),w('school','school','学校','🏫','指指学校')],
    frame:'I have a ___.', chant:['Teacher, teacher, hello, hello!','Bag and pencil, crayon too,','Chair and desk, school is fun,','Learn and play with everyone!'], song:SONGS.school,
    story:[{en:'Bunny goes to school.',emoji:'🐰🎒🏫'},{en:'"Hello, Teacher!"',emoji:'👩‍🏫👋'},{en:'Bunny draws with a crayon.',emoji:'🐰🖍️🎨'},{en:'"School is fun!"',emoji:'🐰😄'}],
    storyQ:{en:'What does Bunny draw with?',zh:'小兔子用什么画画？',answerEn:'crayon',options:[{en:'crayon',emoji:'🖍️'},{en:'pencil',emoji:'✏️'},{en:'bag',emoji:'🎒'}]},
    storyZh:'小兔子去学校，用蜡笔画画。',
    tpr:[{en:'Put on your bag.',zh:'背上书包'},{en:'Sit on the chair.',zh:'坐在椅子上'},{en:'Pretend to draw.',zh:'假装画画'}],
    parentTipZh:'整理书包时说 I have a pencil，让孩子把文具放进包里。' },
  { id:'transport', level:1, titleZh:'交通', titleEn:'Transport', emoji:'🚌', color:'#caffbf',
    goalZh:'认识交通工具，模仿声音和动作。',
    words:[w('transport','bus','公交车','🚌','转方向盘'),w('transport','train','火车','🚂','呜呜开火车'),w('transport','plane','飞机','✈️','张开手臂飞'),w('transport','boat','小船','⛵','摇摇晃晃划船'),w('transport','bike','自行车','🚲','蹬蹬脚'),w('transport','truck','卡车','🚚','大声嘀嘀'),w('transport','taxi','出租车','🚕','招招手')],
    frame:'I see a ___.', chant:['Bus and train, plane and boat,','Bike and truck, taxi go!','Beep beep, choo choo, zoom zoom zoom,','Off we go, vroom vroom vroom!'], song:SONGS.transport,
    story:[{en:'Bunny waits for the bus.',emoji:'🐰🚏🚌'},{en:'A train goes choo choo!',emoji:'🚂💨'},{en:'A plane flies in the sky.',emoji:'✈️☁️'},{en:'"I see a bus. Let us go!"',emoji:'🐰🚌'}],
    storyQ:{en:'What flies in the sky?',zh:'什么在天上飞？',answerEn:'plane',options:[{en:'plane',emoji:'✈️'},{en:'boat',emoji:'⛵'},{en:'bike',emoji:'🚲'}]},
    storyZh:'小兔子等公交，看见火车和飞机。',
    tpr:[{en:'Drive the bus.',zh:'开公交车'},{en:'Fly like a plane.',zh:'像飞机一样飞'},{en:'Ride a bike.',zh:'骑自行车'}],
    parentTipZh:'路上指认：I see a bus! 让孩子找找火车、飞机。' },
  { id:'opposites', level:1, titleZh:'大小与方位', titleEn:'Big & Small', emoji:'🐘', color:'#ffc6ff',
    goalZh:'理解大小、上下、里外、开关等反义词。',
    words:[w('opposites','big','大','🐘','张开大手'),w('opposites','small','小','🐜','捏小手指'),w('opposites','up','上','⬆️','手指向上'),w('opposites','down','下','⬇️','手指向下'),w('opposites','in','里面','📥','把手放进去'),w('opposites','out','外面','📤','把手拿出来'),w('opposites','open','打开','📖','打开双手'),w('opposites','closed','关上','📕','合上双手')],
    frame:"It's ___.", chant:['Big and small, up and down,','In and out, turn around!','Open, closed, clap clap clap,','Opposites are fun like that!'], song:SONGS.opposites,
    story:[{en:'The elephant is big.',emoji:'🐘🌳'},{en:'The ant is small.',emoji:'🐜🍃'},{en:'Bird flies up, up, up.',emoji:'🐦⬆️'},{en:'"Big and small, friends!"',emoji:'🐘🐜❤️'}],
    storyQ:{en:'Who is big?',zh:'谁大？',answerEn:'elephant',options:[{en:'elephant',emoji:'🐘'},{en:'ant',emoji:'🐜'},{en:'bird',emoji:'🐦'}]},
    storyZh:'大象大，蚂蚁小，都是好朋友。',
    tpr:[{en:'Make yourself big.',zh:'把自己变大'},{en:'Make yourself small.',zh:'把自己变小'},{en:'Point up. Point down.',zh:'指上，指下'}],
    parentTipZh:'玩玩具时对比：big ball, small ball，让孩子递给你。' },
  { id:'routine', level:1, titleZh:'作息', titleEn:'Daily Routine', emoji:'🌅', color:'#fdffb6',
    goalZh:'听懂日常作息指令，养成好习惯。',
    words:[w('routine','wake up','起床','⏰','伸懒腰'),w('routine','brush','刷牙','🪥','假装刷牙'),w('routine','wash','洗手','🧼','搓搓手'),w('routine','eat','吃饭','🍽️','假装吃饭'),w('routine','dress','穿衣服','👕','假装穿衣'),w('routine','sleep','睡觉','🛏️','双手合十睡觉'),w('routine','play','玩耍','🧸','开心玩耍')],
    frame:'I can ___.', chant:['Wake up, brush, wash, wash, wash,','Eat and dress, play play play,','Sleep tight at the end of day,','Good habits, hip hooray!'], song:SONGS.routine,
    story:[{en:'Bunny wakes up.',emoji:'🐰⏰🌅'},{en:'Brush, brush, brush.',emoji:'🪥😁'},{en:'Wash hands and eat breakfast.',emoji:'🧼🍞🥛'},{en:'"I can do it!"',emoji:'🐰💪'}],
    storyQ:{en:'What does Bunny brush?',zh:'小兔子刷什么？',answerEn:'teeth',options:[{en:'teeth',emoji:'🦷'},{en:'hands',emoji:'👐'},{en:'hair',emoji:'💇'}]},
    storyZh:'小兔子起床刷牙洗手吃早饭。',
    tpr:[{en:'Pretend to brush your teeth.',zh:'假装刷牙'},{en:'Wash your hands.',zh:'洗洗手'},{en:'Pretend to sleep.',zh:'假装睡觉'}],
    parentTipZh:'刷牙洗手时边做边说 Brush, brush! Wash, wash!' },
  { id:'magic', level:1, titleZh:'礼貌用语', titleEn:'Magic Words', emoji:'✨', color:'#bdb2ff',
    goalZh:'会用请、谢谢、对不起等礼貌用语。',
    words:[w('magic','please','请','🙏','双手合十'),w('magic','thank you','谢谢','💐','鞠躬'),w('magic','sorry','对不起','🥺','低头道歉'),w('magic','excuse me','借过/打扰了','🚪','轻轻敲门'),w('magic',"you're welcome",'不客气','🤗','张开手'),w('magic','good morning','早上好','🌞','挥手问好'),w('magic','good night','晚安','🌙','挥手晚安')],
    frame:'Say ___!', chant:['Please, thank you, magic words,','Sorry, excuse me, kind words,','Good morning, good night too,','Magic words for me and you!'], song:SONGS.magic,
    story:[{en:'Bunny wants an apple.',emoji:'🐰🍎'},{en:'"Please?" says Bunny.',emoji:'🐰🙏'},{en:'Mommy gives an apple.',emoji:'👩🍎🐰'},{en:'"Thank you!" "You are welcome."',emoji:'🐰💐👩'}],
    storyQ:{en:'What does Bunny say?',zh:'小兔子说什么？',answerEn:'thank you',options:[{en:'thank you',emoji:'💐'},{en:'sorry',emoji:'🥺'},{en:'good night',emoji:'🌙'}]},
    storyZh:'小兔子说请和谢谢，妈妈说不客气。',
    tpr:[{en:'Say please.',zh:'说请'},{en:'Say thank you.',zh:'说谢谢'},{en:'Say good night.',zh:'说晚安'}],
    parentTipZh:'递东西时引导孩子说 Please / Thank you，说对就击掌。' },
  { id:'shapes', level:1, titleZh:'形状', titleEn:'Shapes', emoji:'🔷', color:'#9bf6ff',
    goalZh:'认识常见形状，能在生活中找形状。',
    words:[w('shapes','circle','圆形','⭕','画一个圈'),w('shapes','square','正方形','🟦','画正方形'),w('shapes','triangle','三角形','🔺','手指搭三角'),w('shapes','rectangle','长方形','🟩','画长方形'),w('shapes','heart','爱心','❤️','双手比心'),w('shapes','star','星星','⭐','手指闪烁'),w('shapes','diamond','菱形','🔷','双手搭菱形')],
    frame:"It's a ___.", chant:['Circle, square, triangle,','Rectangle and heart,','Star and diamond, look and see,','Shapes for you and me!'], song:SONGS.shapes,
    story:[{en:'Bunny finds a circle.',emoji:'🐰⭕'},{en:'Bird finds a triangle.',emoji:'🐦🔺'},{en:'They make a house.',emoji:'🏠🎨'},{en:'"Shapes are fun!"',emoji:'🐰🐦⭐'}],
    storyQ:{en:'What shape is the sun?',zh:'太阳是什么形状？',answerEn:'circle',options:[{en:'circle',emoji:'⭕'},{en:'square',emoji:'🟦'},{en:'heart',emoji:'❤️'}]},
    storyZh:'小兔子和小鸟用形状搭房子。',
    tpr:[{en:'Draw a circle in the air.',zh:'在空中画圆'},{en:'Make a heart.',zh:'比个爱心'},{en:'Point to a star.',zh:'指一指星星'}],
    parentTipZh:'找形状游戏：盘子是 circle，窗户是 square。' },
  { id:'seasons', level:1, titleZh:'季节', titleEn:'Seasons', emoji:'🍂', color:'#ffadad',
    goalZh:'认识四季和季节特征。',
    words:[w('seasons','spring','春天','🌸','闻花香'),w('seasons','summer','夏天','🏖️','假装游泳'),w('seasons','autumn','秋天','🍁','接落叶'),w('seasons','winter','冬天','⛄','堆雪人'),w('seasons','flower','花','🌷','闻一闻'),w('seasons','leaf','树叶','🍃','吹树叶'),w('seasons','snow','雪','❄️','接雪花')],
    frame:'I like ___.', chant:['Spring and summer, autumn, winter,','Flowers, leaves and snow,','Seasons turn, round and round,','Watch them come and go!'], song:SONGS.seasons,
    story:[{en:'In spring, flowers open.',emoji:'🌸🌷🐰'},{en:'In summer, Bunny swims.',emoji:'🏖️🏊'},{en:'In autumn, leaves fall.',emoji:'🍁🍂'},{en:'In winter, Bunny makes a snowman.',emoji:'⛄❄️'}],
    storyQ:{en:'When does Bunny swim?',zh:'小兔子什么时候游泳？',answerEn:'summer',options:[{en:'summer',emoji:'🏖️'},{en:'winter',emoji:'⛄'},{en:'spring',emoji:'🌸'}]},
    storyZh:'小兔子走过春夏秋冬。',
    tpr:[{en:'Smell a flower.',zh:'闻闻花'},{en:'Pretend to swim.',zh:'假装游泳'},{en:'Catch a snowflake.',zh:'接雪花'}],
    parentTipZh:'看窗外说季节：It is autumn. Leaves fall down.' },
  { id:'jobs', level:1, titleZh:'职业', titleEn:'Jobs', emoji:'👩‍🚒', color:'#a0c4ff',
    goalZh:'认识常见职业，表达长大想做什么。',
    words:[w('jobs','doctor','医生','🩺','假装听诊'),w('jobs','firefighter','消防员','👩‍🚒','假装喷水'),w('jobs','cook','厨师','👨‍🍳','假装炒菜'),w('jobs','farmer','农民','👨‍🌾','假装种地'),w('jobs','driver','司机','🚖','转方向盘'),w('jobs','police officer','警察','👮','敬礼'),w('jobs','singer','歌手','🎤','假装唱歌')],
    frame:'I want to be a ___.', chant:['Doctor, firefighter, cook,','Farmer, driver, look look look!','Police officer, singer too,','What do you want to do?'], song:SONGS.jobs,
    story:[{en:'Doctor helps Bunny.',emoji:'🩺🐰'},{en:'Firefighter sprays water.',emoji:'👩‍🚒💦🔥'},{en:'Cook makes yummy food.',emoji:'👨‍🍳🍲'},{en:'"I want to be a doctor!"',emoji:'🐰🩺⭐'}],
    storyQ:{en:'Who sprays water?',zh:'谁喷水灭火？',answerEn:'firefighter',options:[{en:'firefighter',emoji:'👩‍🚒'},{en:'cook',emoji:'👨‍🍳'},{en:'singer',emoji:'🎤'}]},
    storyZh:'医生、消防员、厨师都来帮忙。',
    tpr:[{en:'Pretend to be a doctor.',zh:'假装当医生'},{en:'Pretend to drive.',zh:'假装开车'},{en:'Pretend to sing.',zh:'假装唱歌'}],
    parentTipZh:'角色扮演时问 What do you want to be? 孩子答职业词即可。' },
];

// ---- Phonics line: phonological awareness first, then letter sounds ----
export type PhonicsSound = { id: string; letter: string; sound: string; word: string; emoji: string; actionZh: string };
export const PHONICS_GROUPS: { id: string; titleZh: string; sounds: PhonicsSound[]; blends: string[] }[] = [
  {
    id: 'phonics.1', titleZh: '第一组 s a t i p n',
    sounds: [
      { id: 'ph.s', letter: 's', sound: 'sss', word: 'sun', emoji: '☀️', actionZh: '像蛇一样扭动，发出 sss' },
      { id: 'ph.a', letter: 'a', sound: 'a', word: 'apple', emoji: '🍎', actionZh: '张大嘴巴，短促的 a' },
      { id: 'ph.t', letter: 't', sound: 't', word: 'top', emoji: '🔝', actionZh: '像敲鼓一样 t t t' },
      { id: 'ph.i', letter: 'i', sound: 'i', word: 'insect', emoji: '🐜', actionZh: '手指捏小虫，i i i' },
      { id: 'ph.p', letter: 'p', sound: 'p', word: 'pig', emoji: '🐷', actionZh: '吹蜡烛一样 p p p' },
      { id: 'ph.n', letter: 'n', sound: 'nnn', word: 'nose', emoji: '👃', actionZh: '摸鼻子，nnn' },
    ],
    blends: ['sat', 'pin', 'tap', 'nap', 'pat', 'tin'],
  },
  {
    id: 'phonics.2', titleZh: '第二组 c k e h r m d',
    sounds: [
      { id: 'ph.c', letter: 'c', sound: 'c', word: 'cat', emoji: '🐱', actionZh: '咳嗽一样短促的 c' },
      { id: 'ph.k', letter: 'k', sound: 'k', word: 'kite', emoji: '🪁', actionZh: '和 c 一样的音' },
      { id: 'ph.e', letter: 'e', sound: 'e', word: 'egg', emoji: '🥚', actionZh: '短促的 e' },
      { id: 'ph.h', letter: 'h', sound: 'h', word: 'hat', emoji: '🧢', actionZh: '哈气 h h h' },
      { id: 'ph.r', letter: 'r', sound: 'rrr', word: 'rabbit', emoji: '🐰', actionZh: '小狗低吼 rrr' },
      { id: 'ph.m', letter: 'm', sound: 'mmm', word: 'mommy', emoji: '👩', actionZh: '吃到好吃的 mmm' },
      { id: 'ph.d', letter: 'd', sound: 'd', word: 'dog', emoji: '🐶', actionZh: '敲门 d d d' },
    ],
    blends: ['cat', 'red', 'hen', 'map', 'pen', 'kid'],
  },
  {
    id: 'phonics.3', titleZh: '第三组 g o u l f b',
    sounds: [
      { id: 'ph.g', letter: 'g', sound: 'g', word: 'goat', emoji: '🐐', actionZh: '喉咙里短促的 g' },
      { id: 'ph.o', letter: 'o', sound: 'o', word: 'orange', emoji: '🍊', actionZh: '嘴巴圆圆的 o' },
      { id: 'ph.u', letter: 'u', sound: 'u', word: 'umbrella', emoji: '☂️', actionZh: '短促的 u' },
      { id: 'ph.l', letter: 'l', sound: 'lll', word: 'leg', emoji: '🦵', actionZh: '舌尖顶上颚 lll' },
      { id: 'ph.f', letter: 'f', sound: 'fff', word: 'fish', emoji: '🐟', actionZh: '吹气 fff' },
      { id: 'ph.b', letter: 'b', sound: 'b', word: 'ball', emoji: '⚽', actionZh: '拍球 b b b' },
    ],
    blends: ['dog', 'sun', 'bus', 'fun', 'top', 'cup'],
  },
];

export const AWARENESS_GAMES = [
  { id: 'aware.rhyme', titleZh: '押韵游戏', descZh: '听一听，cat 和 hat 结尾像不像？拍手选出押韵的词。',
    pairs: [['cat', 'hat'], ['sun', 'run'], ['pig', 'big'], ['dog', 'frog']] },
  { id: 'aware.first', titleZh: '首音游戏', descZh: '哪个词是 sss 开头的？sun 还是 pig？',
    pairs: [['sun', 'pig'], ['cat', 'dog'], ['fish', 'ball'], ['apple', 'egg']] },
  { id: 'aware.syllable', titleZh: '音节拍手', descZh: '边拍手边说：rab-bit（2下）、el-e-phant（3下）、ba-na-na（3下）。',
    pairs: [['rabbit', '2'], ['elephant', '3'], ['banana', '3'], ['cat', '1']] },
];

export const ALL_WORDS: Word[] = UNITS.flatMap(u => u.words);
export const wordById = (id: string) => ALL_WORDS.find(x => x.id === id);

// ---- Helpers ----
/** a / an by sound (an elephant, an apple, an egg; a cat). */
export const articleFor = (word: string) =>
  /^[aeiou]/i.test(word.trim()) ? 'an' : 'a';
/** Fill a sentence frame, fixing "a ___" -> "an elephant" automatically,
 *  "one apples" -> "one apple", and capitalising a leading filler
 *  ("___ please!" -> "Jump please!"). Callers must pass a filler that is
 *  semantically valid for the frame — see frameFillers() below. */
export function fillFrame(frame: string, wordEn: string): string {
  const filled = frame
    .replace(/\ba\s+___/i, `${articleFor(wordEn)} ${wordEn}`)
    .replace('___', wordEn)
    .replace(/\bone\s+(\w+)s\b/i, 'one $1');
  return filled.charAt(0).toUpperCase() + filled.slice(1);
}

/** A word/form that can grammatically fill a unit's sentence frame.
 *  Not every vocabulary word fits its frame ("I'm bye-bye", "I like apple",
 *  "This is my shoes" are all wrong), so each unit lists explicit fillers;
 *  wordId links back to the vocabulary item for progress credit when the
 *  filler is that word (possibly in plural form). */
export type FrameFiller = { en: string; zh: string; emoji: string; wordId?: string };
const ff = (unit: Unit, en: string, form = en): FrameFiller => {
  const word = unit.words.find(x => x.en === en);
  return { en: form, zh: word?.zh ?? '', emoji: word?.emoji ?? unit.emoji, wordId: word?.id };
};
export function frameFillers(unit: Unit): FrameFiller[] {
  switch (unit.id) {
    // "I'm ___" takes a name only — never hello/bye-bye/happy/friend/name.
    case 'hello':
      return [{ en: 'Mia', zh: '名字示例', emoji: '👧' },
        { en: 'Leo', zh: '名字示例', emoji: '👦' }];
    // "I like ___" takes plural/uncountable food forms, not "I like apple".
    case 'food':
      return [ff(unit, 'apple', 'apples'), ff(unit, 'banana', 'bananas'),
        ff(unit, 'milk'), ff(unit, 'bread'), ff(unit, 'egg', 'eggs'),
        ff(unit, 'rice'), ff(unit, 'strawberry', 'strawberries')];
    // "This is my ___" takes singular nouns — "shoes" does not fit.
    case 'toys':
      return unit.words.filter(x => x.en !== 'shoes').map(x => ff(unit, x.en));
    case 'weather': return unit.words.filter(x=>x.en!=='rainbow').map(x=>ff(unit,x.en));
    case 'school': return ['bag','pencil','crayon','chair','desk'].map(en=>ff(unit,en));
    case 'opposites': return ['big','small','open','closed'].map(en=>ff(unit,en));
    case 'seasons': return ['spring','summer','autumn','winter'].map(en=>ff(unit,en));
    // colors / numbers / transport / routine / magic / shapes / jobs: / body / family / animals / commands: every word
    // fits its frame as-is (numbers rely on the one-apple fix above).
    default:
      return unit.words.map(x => ff(unit, x.en));
  }
}
/** Split a unit into small lessons of 3-4 new words (mainstream pacing).
 *  Distributed evenly: 10 words -> 4/3/3, never a leftover 2-word lesson. */
export function subLessons(unit: Unit): Word[][] {
  const words = unit.words;
  if (words.length <= 4) return [words];
  const parts = Math.ceil(words.length / 4);
  const base = Math.floor(words.length / parts);
  const extra = words.length % parts;
  const out: Word[][] = [];
  let i = 0;
  for (let p = 0; p < parts; p++) {
    const size = base + (p < extra ? 1 : 0);
    out.push(words.slice(i, i + size));
    i += size;
  }
  return out.filter(g => g.length > 0);
}
export const storyPages = (unit: Unit): { en: string; emoji: string }[] =>
  unit.story.map(l => typeof l === 'string' ? { en: l, emoji: unit.emoji } : l);
