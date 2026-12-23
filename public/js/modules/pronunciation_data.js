

/* v5.22 MONOLITH — полный инвентарь British RP и анатомический рендерер.
   Zero-XSS: SVG собирается только через createElementNS, текст — через textContent.
   Чистые функции (фильтры, выбор URL, модель артикуляции) работают в Node. */

const V = "vowel", D = "diphthong", C = "consonant";

export const PRONUNCIATION_PHONEMES = Object.freeze([
  {
    id: "ii", ipa: "/iː/", group: V, topRu: true, voiced: true, titleRu: "Долгий i — sheep", anchorWord: "sheep",
    guideRu: "Долгий напряжённый звук: язык высоко и впереди, как будто вы улыбаетесь на «и».",
    mistakeRu: "Не делайте его коротким, как в ship: длина и напряжение меняют слово.",
    tonguePose: "Передняя часть языка высоко, кончик у нижних зубов.", lipShape: "Губы растянуты в широкую улыбку.",
    airflow: "oral", contactPoint: "Близко к твёрдому нёбу, но без смыкания.",
    words: ["sheep", "see", "green", "team", "leave", "seat", "feel", "need"],
    pairs: [["ship", "sheep", "ɪ vs iː"], ["sit", "seat", "ɪ vs iː"], ["live", "leave", "ɪ vs iː"]],
    sentence: "Three green sheep sleep near the deep stream."
  },
  {
    id: "ih", ipa: "/ɪ/", group: V, topRu: true, voiced: true, titleRu: "Короткий i — ship", anchorWord: "ship",
    guideRu: "Короткий расслабленный звук между русскими «и» и «ы»; губы почти не растягиваются.",
    mistakeRu: "Не тяните его и не поднимайте язык так высоко, как в /iː/.",
    tonguePose: "Передняя часть языка чуть выше середины.", lipShape: "Губы нейтральные, слегка растянуты.",
    airflow: "oral", contactPoint: "Среднее положение, без касания нёба.",
    words: ["ship", "sit", "live", "bit", "fill", "rich", "hill", "win"],
    pairs: [["ship", "sheep", "ɪ vs iː"], ["sit", "seat", "ɪ vs iː"], ["live", "leave", "ɪ vs iː"]],
    sentence: "Six slim ships sit in the big bay."
  },
  {
    id: "uh", ipa: "/ʊ/", group: V, topRu: false, voiced: true, titleRu: "Короткий u — book", anchorWord: "book",
    guideRu: "Короткий звук с округлёнными губами, язык оттянут назад и чуть вверх.",
    mistakeRu: "Не произносите русское «у» слишком долго и напряжённо.",
    tonguePose: "Задняя часть языка поднята умеренно.", lipShape: "Губы округлены, но не выдвинуты сильно.",
    airflow: "oral", contactPoint: "Мягкое нёбо остаётся опущенным, рот открыт.",
    words: ["book", "look", "good", "foot", "wood", "pull", "full", "could"],
    pairs: [["look", "Luke", "ʊ vs uː"], ["full", "fool", "ʊ vs uː"]],
    sentence: "A good cook could pull the full wooden hook."
  },
  {
    id: "uu", ipa: "/uː/", group: V, topRu: false, voiced: true, titleRu: "Долгий u — food", anchorWord: "food",
    guideRu: "Долгий напряжённый звук: губы округлены и выдвинуты, язык высоко сзади.",
    mistakeRu: "Не начинайте с русского «у» с сильным выпячиванием губ.",
    tonguePose: "Задняя часть языка высоко, кончик свободен.", lipShape: "Губы плотно округлены и выдвинуты.",
    airflow: "oral", contactPoint: "Задняя часть языка близко к мягкому нёбу.",
    words: ["food", "blue", "school", "true", "moon", "room", "soup", "move"],
    pairs: [["fool", "full", "uː vs ʊ"], ["Luke", "look", "uː vs ʊ"]],
    sentence: "The blue moon moves through the cool pool."
  },
  {
    id: "e", ipa: "/e/", group: V, topRu: false, voiced: true, titleRu: "Короткий e — bed", anchorWord: "bed",
    guideRu: "Рот приоткрыт, язык в передней части на средней высоте; звук короче русского «э».",
    mistakeRu: "Не растягивайте губы слишком широко и не добавляйте «й» в начале.",
    tonguePose: "Передняя часть языка на средней высоте.", lipShape: "Губы слегка растянуты, рот приоткрыт.",
    airflow: "oral", contactPoint: "Средняя часть рта, без контакта.",
    words: ["bed", "pen", "red", "ten", "head", "said", "friend", "many"],
    pairs: [["bed", "bad", "e vs æ"], ["pen", "pan", "e vs æ"]],
    sentence: "Ten red hens rested on the fresh bread."
  },
  {
    id: "schwa", ipa: "/ə/", group: V, topRu: true, voiced: true, titleRu: "Шва — about", anchorWord: "about",
    guideRu: "Самый частый гласный: короткий, расслабленный, почти нейтральный.",
    mistakeRu: "Не произносите каждый безударный слог полным русским гласным.",
    tonguePose: "Язык в нейтральном среднем положении.", lipShape: "Губы расслаблены, без округления.",
    airflow: "oral", contactPoint: "Свободная середина рта.",
    words: ["about", "sofa", "teacher", "banana", "problem", "support", "alone", "colour"],
    pairs: [["about", "a-bout", "шва в первом слоге"], ["sofa", "so-far", "конечная шва"]],
    sentence: "A cup of tea and a piece of cake for the teacher."
  },
  {
    id: "er", ipa: "/ɜː/", group: V, topRu: true, voiced: true, titleRu: "Долгий er — bird", anchorWord: "bird",
    guideRu: "Долгий центральный звук: язык посередине и слегка загнут, губы нейтральны.",
    mistakeRu: "Не заменяйте русским «ё» и не округляйте губы.",
    tonguePose: "Средняя часть языка слегка поднята и оттянута.", lipShape: "Губы нейтральные, чуть расслаблены.",
    airflow: "oral", contactPoint: "Центр рта, без контакта.",
    words: ["bird", "work", "first", "heard", "nurse", "learn", "word", "early"],
    pairs: [["bird", "bed", "ɜː vs e"], ["work", "walk", "ɜː vs ɔː"]],
    sentence: "The early bird heard the first word."
  },
  {
    id: "or", ipa: "/ɔː/", group: V, topRu: false, voiced: true, titleRu: "Долгий o — law", anchorWord: "law",
    guideRu: "Долгий задний гласный с округлёнными губами; язык оттянут назад.",
    mistakeRu: "Не делайте короткий русский «о» и не выпячивайте губы слишком сильно.",
    tonguePose: "Задняя часть языка на средней высоте.", lipShape: "Губы округлены и слегка выдвинуты.",
    airflow: "oral", contactPoint: "Задняя часть рта открыта.",
    words: ["law", "saw", "door", "four", "thought", "walk", "more", "before"],
    pairs: [["walk", "work", "ɔː vs ɜː"], ["saw", "sow", "ɔː vs əʊ"]],
    sentence: "Four small doors open before the morning walk."
  },
  {
    id: "ae", ipa: "/æ/", group: V, topRu: true, voiced: true, titleRu: "Открытый æ — cat", anchorWord: "cat",
    guideRu: "Рот широко открыт, язык низко и впереди: между русскими «э» и «а».",
    mistakeRu: "Не заменяйте на русский «э»: cat не должен звучать как ket.",
    tonguePose: "Передняя часть языка низко.", lipShape: "Губы широко растянуты, рот открыт.",
    airflow: "oral", contactPoint: "Нижняя передняя часть рта.",
    words: ["cat", "bad", "man", "flat", "hand", "apple", "black", "map"],
    pairs: [["cat", "ket", "æ vs e"], ["bad", "bed", "æ vs e"], ["man", "men", "æ vs e"]],
    sentence: "A fat black cat sat on a flat mat."
  },
  {
    id: "wedge", ipa: "/ʌ/", group: V, topRu: false, voiced: true, titleRu: "Краткий ʌ — cup", anchorWord: "cup",
    guideRu: "Короткий центральный гласный; рот расслаблен, язык чуть оттянут назад.",
    mistakeRu: "Не произносите русское «а» с широко открытым ртом.",
    tonguePose: "Средняя часть языка низко и расслабленно.", lipShape: "Губы нейтральные, рот приоткрыт.",
    airflow: "oral", contactPoint: "Свободный центр рта.",
    words: ["cup", "but", "love", "sun", "come", "money", "blood", "enough"],
    pairs: [["cup", "cap", "ʌ vs æ"], ["but", "bat", "ʌ vs æ"]],
    sentence: "The young bus driver loves a cup of hot tea."
  },
  {
    id: "aa", ipa: "/ɑː/", group: V, topRu: false, voiced: true, titleRu: "Долгий a — car", anchorWord: "car",
    guideRu: "Долгий открытый задний гласный; язык низко, рот широко открыт.",
    mistakeRu: "Не сокращайте и не округляйте губы, как в British hot.",
    tonguePose: "Задняя часть языка низко.", lipShape: "Губы нейтральные, рот широко открыт.",
    airflow: "oral", contactPoint: "Открытая задняя часть рта.",
    words: ["car", "father", "park", "heart", "start", "calm", "farm", "ask"],
    pairs: [["heart", "hot", "ɑː vs ɒ"], ["calm", "come", "ɑː vs ʌ"]],
    sentence: "My father parked the car near the calm farm."
  },
  {
    id: "o_short", ipa: "/ɒ/", group: V, topRu: false, voiced: true, titleRu: "Короткий o — hot", anchorWord: "hot",
    guideRu: "Короткий округлённый гласный; рот открыт, язык низко сзади.",
    mistakeRu: "Не тяните его и не произносите как долгий /ɔː/.",
    tonguePose: "Задняя часть языка низко.", lipShape: "Губы слегка округлены.",
    airflow: "oral", contactPoint: "Открытый задний центр.",
    words: ["hot", "dog", "box", "lot", "clock", "shop", "stop", "job"],
    pairs: [["hot", "heart", "ɒ vs ɑː"], ["dog", "door", "ɒ vs ɔː"]],
    sentence: "The dog stopped by the hot coffee shop."
  },
  {
    id: "ear", ipa: "/ɪə/", group: D, topRu: false, voiced: true, titleRu: "Дифтонг ear — near", anchorWord: "near",
    guideRu: "Начните с короткого /ɪ/ и мягко перейдите к нейтральному /ə/.",
    mistakeRu: "Не вставляйте русское «й» и не тяните второй элемент.",
    tonguePose: "Язык движется от переднего высокого к центру.", lipShape: "Губы из слегка растянутых становятся нейтральными.",
    airflow: "glide", contactPoint: "Скольжение без смыкания.",
    words: ["near", "hear", "beer", "clear", "fear", "year", "idea", "serious"],
    pairs: [["beer", "bear", "ɪə vs eə"], ["hear", "hair", "ɪə vs eə"]],
    sentence: "I can hear the clear bells near the year-old tree."
  },
  {
    id: "ei", ipa: "/eɪ/", group: D, topRu: false, voiced: true, titleRu: "Дифтонг ay — day", anchorWord: "day",
    guideRu: "Начните с /e/ и поднимите язык к /ɪ/; второй элемент очень короткий.",
    mistakeRu: "Не произносите два полноценных русских гласных.",
    tonguePose: "От средней передней позиции к высокой передней.", lipShape: "Растяжение усиливается к концу.",
    airflow: "glide", contactPoint: "Скольжение к твёрдому нёбу.",
    words: ["day", "name", "rain", "make", "late", "game", "face", "eight"],
    pairs: [["late", "let", "eɪ vs e"], ["rain", "ran", "eɪ vs æ"]],
    sentence: "They came late and waited for the eight o'clock train."
  },
  {
    id: "ure", ipa: "/ʊə/", group: D, topRu: false, voiced: true, titleRu: "Дифтонг ure — cure", anchorWord: "cure",
    guideRu: "Начните с короткого округлённого /ʊ/ и перейдите к /ə/.",
    mistakeRu: "Не заменяйте русским «уэ» с сильным выпячиванием губ.",
    tonguePose: "От заднего поднятого к центральному.", lipShape: "Округление уменьшается.",
    airflow: "glide", contactPoint: "Плавное скольжение, без контакта.",
    words: ["cure", "tour", "sure", "pure", "moor", "boor", "poor", "endure"],
    pairs: [["sure", "shore", "ʊə vs ɔː"], ["poor", "paw", "ʊə vs ɔː"]],
    sentence: "A pure cure is surely worth the tour."
  },
  {
    id: "oi", ipa: "/ɔɪ/", group: D, topRu: false, voiced: true, titleRu: "Дифтонг oi — choice", anchorWord: "choice",
    guideRu: "Начните с округлённого /ɔ/ и перейдите к /ɪ/.",
    mistakeRu: "Не начинайте сразу с «ой»: первый элемент должен быть округлённым.",
    tonguePose: "От заднего среднего к переднему высокому.", lipShape: "Округлённые губы переходят в улыбку.",
    airflow: "glide", contactPoint: "Скольжение вперёд.",
    words: ["choice", "voice", "boy", "toy", "join", "point", "boil", "enjoy"],
    pairs: [["boil", "bile", "ɔɪ vs aɪ"], ["choice", "chase", "ɔɪ vs eɪ"]],
    sentence: "The boy enjoyed his choice of toys."
  },
  {
    id: "ou", ipa: "/əʊ/", group: D, topRu: false, voiced: true, titleRu: "Дифтонг o — go", anchorWord: "go",
    guideRu: "Начните с нейтрального /ə/ и округлите губы к /ʊ/.",
    mistakeRu: "Не начинайте с русского «о» — получится слишком тяжёлый звук.",
    tonguePose: "От центра к заднему поднятому.", lipShape: "Губы округляются по мере движения.",
    airflow: "glide", contactPoint: "Скольжение назад.",
    words: ["go", "home", "road", "open", "show", "know", "hope", "most"],
    pairs: [["go", "got", "əʊ vs ɒ"], ["hope", "hop", "əʊ vs ɒ"]],
    sentence: "I hope you know the road home."
  },
  {
    id: "air", ipa: "/eə/", group: D, topRu: false, voiced: true, titleRu: "Дифтонг air — hair", anchorWord: "hair",
    guideRu: "Начните с /e/ и перейдите к нейтральному /ə/.",
    mistakeRu: "Не вставляйте «й» и не делайте второй элемент полным «а».",
    tonguePose: "От переднего среднего к центру.", lipShape: "Губы слегка раскрыты и расслабляются.",
    airflow: "glide", contactPoint: "Свободное скольжение.",
    words: ["hair", "bear", "care", "there", "wear", "share", "fair", "parent"],
    pairs: [["hair", "hear", "eə vs ɪə"], ["bear", "beer", "eə vs ɪə"]],
    sentence: "Their fair hair caught the evening air."
  },
  {
    id: "ai", ipa: "/aɪ/", group: D, topRu: false, voiced: true, titleRu: "Дифтонг i — time", anchorWord: "time",
    guideRu: "Начните с открытого /a/ и поднимите язык к /ɪ/.",
    mistakeRu: "Не начинайте с русского «ай» сразу: первый элемент должен быть открытым.",
    tonguePose: "От низкого центра к переднему высокому.", lipShape: "Рот широко открыт, затем губы растягиваются.",
    airflow: "glide", contactPoint: "Скольжение вверх и вперёд.",
    words: ["time", "my", "light", "five", "find", "right", "buy", "idea"],
    pairs: [["time", "team", "aɪ vs iː"], ["my", "may", "aɪ vs eɪ"]],
    sentence: "I find five bright lights in the night sky."
  },
  {
    id: "au", ipa: "/aʊ/", group: D, topRu: false, voiced: true, titleRu: "Дифтонг ou — now", anchorWord: "now",
    guideRu: "Начните с открытого /a/ и округлите губы к /ʊ/.",
    mistakeRu: "Не заменяйте русским «ау» с двумя полными гласными.",
    tonguePose: "От низкого центра к заднему поднятому.", lipShape: "Губы округляются к концу.",
    airflow: "glide", contactPoint: "Скольжение назад.",
    words: ["now", "how", "house", "out", "down", "town", "round", "about"],
    pairs: [["now", "no", "aʊ vs əʊ"], ["town", "tone", "aʊ vs əʊ"]],
    sentence: "The brown cow walked down to the town."
  },
  {
    id: "th_voiceless", ipa: "/θ/", group: C, topRu: true, voiced: false, titleRu: "Глухой th — think", anchorWord: "think",
    guideRu: "Кончик языка между зубами, воздух идёт тонкой струёй; голос не включается.",
    mistakeRu: "Не заменяйте на /s/ или /t/: язык должен быть виден между зубами.",
    tonguePose: "Кончик языка выдвинут к верхним зубам и слегка между ними.", lipShape: "Губы расслаблены, рот чуть приоткрыт.",
    airflow: "oral", contactPoint: "Зубы и передняя часть языка.",
    words: ["think", "three", "thank", "thin", "mouth", "bath", "author", "healthy"],
    pairs: [["think", "sink", "θ vs s"], ["three", "tree", "θ vs t"], ["mouth", "mouse", "θ vs s"]],
    sentence: "Three thin thinkers thought a thousand thoughts."
  },
  {
    id: "th_voiced", ipa: "/ð/", group: C, topRu: true, voiced: true, titleRu: "Звонкий th — this", anchorWord: "this",
    guideRu: "То же положение языка, что у /θ/, но голос включён: вибрация в горле.",
    mistakeRu: "Не заменяйте на /d/ или /z/: сохраняйте язык между зубами и голос.",
    tonguePose: "Кончик языка между зубами, мягко касается верхних.", lipShape: "Губы расслаблены, рот приоткрыт.",
    airflow: "oral", contactPoint: "Передняя часть языка у верхних зубов.",
    words: ["this", "that", "those", "they", "mother", "breathe", "weather", "together"],
    pairs: [["this", "dis", "ð vs d"], ["breathe", "breed", "ð vs d"], ["they", "day", "ð vs d"]],
    sentence: "Those three brothers gather together with their mother."
  },
  {
    id: "w", ipa: "/w/", group: C, topRu: true, voiced: true, titleRu: "w — wine", anchorWord: "wine",
    guideRu: "Губы сильно округлены и выдвинуты, язык оттянут назад; зубы не касаются губ.",
    mistakeRu: "Не заменяйте на /v/: нижняя губа не должна касаться зубов.",
    tonguePose: "Задняя часть языка высоко и оттянута.", lipShape: "Губы округлены и выдвинуты вперёд.",
    airflow: "glide", contactPoint: "Без смыкания и без контакта зубов с губой.",
    words: ["wine", "west", "wet", "worse", "window", "away", "quick", "one"],
    pairs: [["wine", "vine", "w vs v"], ["west", "vest", "w vs v"], ["wet", "vet", "w vs v"]],
    sentence: "Which witch wished which wicked wish?"
  },
  {
    id: "v", ipa: "/v/", group: C, topRu: true, voiced: true, titleRu: "v — vine", anchorWord: "vine",
    guideRu: "Верхние зубы мягко касаются нижней губы, голос включён.",
    mistakeRu: "Не заменяйте на /w/: должна быть вибрация губы под зубами.",
    tonguePose: "Язык свободен, кончик у нижних зубов.", lipShape: "Нижняя губа под верхними зубами.",
    airflow: "oral", contactPoint: "Верхние зубы и нижняя губа.",
    words: ["vine", "very", "voice", "love", "seven", "vivid", "leave", "heavy"],
    pairs: [["vine", "wine", "v vs w"], ["vest", "west", "v vs w"], ["very", "wary", "v vs w"]],
    sentence: "Vera values very vivid violets."
  },
  {
    id: "r", ipa: "/r/", group: C, topRu: true, voiced: true, titleRu: "r — red", anchorWord: "red",
    guideRu: "Язык поднят и загнут назад, но не касается нёба; губы слегка округлены.",
    mistakeRu: "Не раскатывайте язык и не касайтесь альвеол, как в русском «р».",
    tonguePose: "Кончик языка загнут назад, тело языка выше.", lipShape: "Губы слегка округлены.",
    airflow: "oral", contactPoint: "Приближение без касания нёба.",
    words: ["red", "road", "right", "rain", "around", "very", "three", "sorry"],
    pairs: [["red", "led", "r vs l"], ["road", "load", "r vs l"], ["right", "light", "r vs l"]],
    sentence: "Really rare red roses grow around the road."
  },
  {
    id: "ng", ipa: "/ŋ/", group: C, topRu: true, voiced: true, titleRu: "ng — sing", anchorWord: "sing",
    guideRu: "Задняя часть языка поднимается к мягкому нёбу, воздух идёт через нос.",
    mistakeRu: "Не добавляйте /g/ в конце и не заменяйте на /n/.",
    tonguePose: "Задняя часть языка у мягкого нёба, кончик внизу.", lipShape: "Губы расслаблены, рот приоткрыт.",
    airflow: "nasal", contactPoint: "Задняя часть языка и мягкое нёбо.",
    words: ["sing", "thing", "long", "young", "bring", "strong", "singer", "hanging"],
    pairs: [["sing", "sin", "ŋ vs n"], ["thing", "thin", "ŋ vs n"], ["wing", "win", "ŋ vs n"]],
    sentence: "Singing songs brings strong feelings."
  },
  {
    id: "h", ipa: "/h/", group: C, topRu: true, voiced: false, titleRu: "h — hat", anchorWord: "hat",
    guideRu: "Лёгкий выдох через открытое горло, язык не создаёт трения.",
    mistakeRu: "Не произносите русское «х» с сильным трением.",
    tonguePose: "Язык в нейтральном положении.", lipShape: "Губы расслаблены, рот приоткрыт.",
    airflow: "oral", contactPoint: "Свободный проход через горло.",
    words: ["hat", "high", "home", "happy", "behind", "ahead", "hotel", "perhaps"],
    pairs: [["hat", "at", "h vs ноль"], ["high", "eye", "h vs ноль"]],
    sentence: "Harry hurried home happily."
  },
  {
    id: "tch", ipa: "/tʃ/", group: C, topRu: true, voiced: false, titleRu: "ch — chair", anchorWord: "chair",
    guideRu: "Сначала смычка /t/, затем короткое /ʃ/: звук слитный, без паузы.",
    mistakeRu: "Не разбивайте на два русских звука «тш».",
    tonguePose: "Кончик языка у альвеол, затем отходит назад.", lipShape: "Губы слегка выдвинуты.",
    airflow: "oral", contactPoint: "Альвеолы, затем переднее нёбо.",
    words: ["chair", "cheese", "watch", "teacher", "church", "match", "future", "question"],
    pairs: [["chair", "share", "tʃ vs ʃ"], ["watch", "wash", "tʃ vs ʃ"]],
    sentence: "The cheerful teacher chose a wooden chair."
  },
  {
    id: "dzh", ipa: "/dʒ/", group: C, topRu: true, voiced: true, titleRu: "j — job", anchorWord: "job",
    guideRu: "Звонкая слитная аффриката: смычка /d/ переходит в /ʒ/.",
    mistakeRu: "Не заменяйте на русский «дж» с паузой или на /j/.",
    tonguePose: "Кончик языка у альвеол, затем отходит назад.", lipShape: "Губы слегка округлены.",
    airflow: "oral", contactPoint: "Альвеолы и переднее нёбо.",
    words: ["job", "june", "bridge", "judge", "orange", "magic", "age", "danger"],
    pairs: [["june", "soon", "dʒ vs s"], ["age", "ace", "dʒ vs s"]],
    sentence: "The judge in orange opened the bridge just after June."
  },
  {
    id: "sh", ipa: "/ʃ/", group: C, topRu: false, voiced: false, titleRu: "sh — ship", anchorWord: "ship",
    guideRu: "Передняя часть языка приближается к нёбу, губы слегка выдвинуты.",
    mistakeRu: "Не заменяйте на /s/ и не произносите твёрдое русское «ш».",
    tonguePose: "Лопасть языка поднята к переднему нёбу.", lipShape: "Губы слегка выдвинуты и округлены.",
    airflow: "oral", contactPoint: "Приближение к переднему нёбу.",
    words: ["ship", "she", "wash", "sure", "special", "nation", "fresh", "ocean"],
    pairs: [["ship", "sip", "ʃ vs s"], ["she", "see", "ʃ vs s"]],
    sentence: "She showed a fresh shiny shell on the ship."
  },
  {
    id: "zh", ipa: "/ʒ/", group: C, topRu: false, voiced: true, titleRu: "zh — measure", anchorWord: "measure",
    guideRu: "Как /ʃ/, но с голосом: язык приближается к нёбу, губы слегка выдвинуты.",
    mistakeRu: "Не заменяйте на русский «ж» с твёрдым призвуком.",
    tonguePose: "Лопасть языка поднята к переднему нёбу.", lipShape: "Губы слегка округлены.",
    airflow: "oral", contactPoint: "Приближение к переднему нёбу.",
    words: ["measure", "vision", "usual", "pleasure", "beige", "genre", "garage", "decision"],
    pairs: [["measure", "mesher", "ʒ vs ʃ"], ["vision", "vishun", "ʒ vs ʃ"]],
    sentence: "It is unusual to measure pleasure in beige."
  },
  {
    id: "p", ipa: "/p/", group: C, topRu: false, voiced: false, titleRu: "p — pen", anchorWord: "pen",
    guideRu: "Смычка губ, затем короткий выдох; в начале ударного слога есть придыхание.",
    mistakeRu: "Не смягчайте перед гласными и не добавляйте голос.",
    tonguePose: "Язык свободен.", lipShape: "Губы плотно смыкаются и размыкаются.",
    airflow: "stop", contactPoint: "Две губы.",
    words: ["pen", "paper", "stop", "happy", "open", "cup", "people", "please"],
    pairs: [["pen", "ben", "p vs b"], ["pear", "bear", "p vs b"]],
    sentence: "Please put the paper pen on the plain table."
  },
  {
    id: "b", ipa: "/b/", group: C, topRu: false, voiced: true, titleRu: "b — bad", anchorWord: "bad",
    guideRu: "Смычка губ с голосом; выдох слабее, чем у /p/.",
    mistakeRu: "Не оглушайте в конце слова: bad сохраняет голос.",
    tonguePose: "Язык свободен.", lipShape: "Губы смыкаются и размыкаются.",
    airflow: "stop", contactPoint: "Две губы.",
    words: ["bad", "book", "big", "job", "able", "club", "rob", "about"],
    pairs: [["bad", "pad", "b vs p"], ["bear", "pear", "b vs p"]],
    sentence: "A big brown bear bought a blue book."
  },
  {
    id: "t", ipa: "/t/", group: C, topRu: false, voiced: false, titleRu: "t — ten", anchorWord: "ten",
    guideRu: "Кончик языка у альвеол, затем выдох; в начале ударного слога есть придыхание.",
    mistakeRu: "Не произносите русское «т» с зубами и не смягчайте.",
    tonguePose: "Кончик языка у альвеол.", lipShape: "Губы нейтральные.",
    airflow: "stop", contactPoint: "Кончик языка и альвеолы.",
    words: ["ten", "time", "water", "little", "stop", "cat", "better", "until"],
    pairs: [["ten", "den", "t vs d"], ["time", "dime", "t vs d"]],
    sentence: "Ten tiny tea cups sat on the table."
  },
  {
    id: "d", ipa: "/d/", group: C, topRu: false, voiced: true, titleRu: "d — dog", anchorWord: "dog",
    guideRu: "Кончик языка у альвеол с голосом; выдох слабее, чем у /t/.",
    mistakeRu: "Не заменяйте на /ð/ и не оглушайте в конце.",
    tonguePose: "Кончик языка у альвеол.", lipShape: "Губы нейтральные.",
    airflow: "stop", contactPoint: "Кончик языка и альвеолы.",
    words: ["dog", "day", "door", "ladder", "good", "red", "under", "need"],
    pairs: [["dog", "tog", "d vs t"], ["dime", "time", "d vs t"]],
    sentence: "The dog daydreamed under the red door."
  },
  {
    id: "k", ipa: "/k/", group: C, topRu: false, voiced: false, titleRu: "k — cat", anchorWord: "cat",
    guideRu: "Задняя часть языка касается мягкого нёба, затем короткий выдох.",
    mistakeRu: "Не смягчайте до русского «кь» перед i.",
    tonguePose: "Задняя часть языка поднимается к мягкому нёбу.", lipShape: "Губы нейтральные.",
    airflow: "stop", contactPoint: "Задняя часть языка и мягкое нёбо.",
    words: ["cat", "key", "back", "school", "quick", "make", "black", "doctor"],
    pairs: [["cat", "gat", "k vs g"], ["coat", "goat", "k vs g"]],
    sentence: "The quick black cat came back to school."
  },
  {
    id: "g", ipa: "/g/", group: C, topRu: false, voiced: true, titleRu: "g — go", anchorWord: "go",
    guideRu: "Задняя часть языка у мягкого нёба с голосом.",
    mistakeRu: "Не оглушайте в конце и не заменяйте на /k/.",
    tonguePose: "Задняя часть языка у мягкого нёба.", lipShape: "Губы нейтральные.",
    airflow: "stop", contactPoint: "Задняя часть языка и мягкое нёбо.",
    words: ["go", "game", "big", "bag", "again", "dog", "green", "glass"],
    pairs: [["goat", "coat", "g vs k"], ["game", "came", "g vs k"]],
    sentence: "A big green dog goes to the game."
  },
  {
    id: "f", ipa: "/f/", group: C, topRu: false, voiced: false, titleRu: "f — fan", anchorWord: "fan",
    guideRu: "Верхние зубы касаются нижней губы, воздух проходит без голоса.",
    mistakeRu: "Не заменяйте на /v/ и не смыкайте губы.",
    tonguePose: "Язык свободен.", lipShape: "Нижняя губа под верхними зубами.",
    airflow: "oral", contactPoint: "Верхние зубы и нижняя губа.",
    words: ["fan", "fish", "five", "coffee", "laugh", "safe", "office", "photo"],
    pairs: [["fan", "van", "f vs v"], ["safe", "save", "f vs v"]],
    sentence: "Five fine fish fans found fresh coffee."
  },
  {
    id: "s", ipa: "/s/", group: C, topRu: false, voiced: false, titleRu: "s — sun", anchorWord: "sun",
    guideRu: "Кончик языка у альвеол, узкая струя воздуха без голоса.",
    mistakeRu: "Не заменяйте на /θ/: язык не выходит между зубами.",
    tonguePose: "Кончик языка близко к альвеолам.", lipShape: "Губы нейтральные, слегка растянуты.",
    airflow: "oral", contactPoint: "Приближение к альвеолам.",
    words: ["sun", "see", "six", "voice", "class", "miss", "story", "small"],
    pairs: [["sink", "think", "s vs θ"], ["sip", "ship", "s vs ʃ"]],
    sentence: "Six small sunflowers stood beside the glass."
  },
  {
    id: "z", ipa: "/z/", group: C, topRu: false, voiced: true, titleRu: "z — zoo", anchorWord: "zoo",
    guideRu: "Как /s/, но с голосом; язык у альвеол.",
    mistakeRu: "Не оглушайте в конце: eyes и ice — разные слова.",
    tonguePose: "Кончик языка близко к альвеолам.", lipShape: "Губы нейтральные.",
    airflow: "oral", contactPoint: "Приближение к альвеолам.",
    words: ["zoo", "zero", "easy", "music", "please", "eyes", "busy", "rose"],
    pairs: [["eyes", "ice", "z vs s"], ["zoo", "sue", "z vs s"]],
    sentence: "The busy bees buzz near the zero rose."
  },
  {
    id: "m", ipa: "/m/", group: C, topRu: false, voiced: true, titleRu: "m — man", anchorWord: "man",
    guideRu: "Губы сомкнуты, голос идёт через нос.",
    mistakeRu: "Не раскрывайте губы до конца звука.",
    tonguePose: "Язык свободен.", lipShape: "Губы сомкнуты.",
    airflow: "nasal", contactPoint: "Две губы.",
    words: ["man", "mother", "summer", "time", "room", "come", "small", "name"],
    pairs: [["man", "ban", "m vs b"], ["some", "sun", "m vs n"]],
    sentence: "My mother made a small warm meal."
  },
  {
    id: "n", ipa: "/n/", group: C, topRu: false, voiced: true, titleRu: "n — no", anchorWord: "no",
    guideRu: "Кончик языка у альвеол, голос идёт через нос.",
    mistakeRu: "Не заменяйте на /ŋ/ в конце -ing.",
    tonguePose: "Кончик языка у альвеол.", lipShape: "Губы нейтральные, рот приоткрыт.",
    airflow: "nasal", contactPoint: "Кончик языка и альвеолы.",
    words: ["no", "name", "nine", "sun", "dinner", "rain", "one", "green"],
    pairs: [["sin", "sing", "n vs ŋ"], ["thin", "thing", "n vs ŋ"]],
    sentence: "Nine green trees stand near the northern lane."
  },
  {
    id: "l", ipa: "/l/", group: C, topRu: false, voiced: true, titleRu: "l — light", anchorWord: "light",
    guideRu: "Кончик языка у альвеол; в конце слова язык глубже и темнее.",
    mistakeRu: "Не смягчайте до русского «ль» перед гласными.",
    tonguePose: "Кончик языка у альвеол, задняя часть может подниматься.", lipShape: "Губы нейтральные.",
    airflow: "oral", contactPoint: "Кончик языка и альвеолы.",
    words: ["light", "little", "love", "full", "milk", "yellow", "school", "feel"],
    pairs: [["light", "right", "l vs r"], ["load", "road", "l vs r"]],
    sentence: "Little Lily filled a small blue bottle."
  },
  {
    id: "j", ipa: "/j/", group: C, topRu: false, voiced: true, titleRu: "y — yes", anchorWord: "yes",
    guideRu: "Язык высоко и впереди, быстро скользит к следующему гласному; губы не округлены.",
    mistakeRu: "Не заменяйте на /dʒ/ и не произносите отдельное русское «й» с паузой.",
    tonguePose: "Передняя часть языка высоко.", lipShape: "Губы растянуты, не округлены.",
    airflow: "glide", contactPoint: "Приближение к твёрдому нёбу.",
    words: ["yes", "year", "young", "yellow", "music", "use", "few", "beyond"],
    pairs: [["yes", "jess", "j vs dʒ"], ["year", "jeer", "j vs dʒ"]],
    sentence: "The young yellow bird used a few new notes."
  }
]);

/* v5.38: четыре русские ловушки — спокойные наблюдения без оценок и процентов. */
export const L1_RUSSIAN_TRAPS = Object.freeze([
  {
    id: "final_devoicing",
    titleRu: "Оглушение звонких на конце",
    badgeRu: "B · D · G · V · Z",
    ruleRu: "В русском звонкие на конце оглушаются («дуб» → «дуп»). В английском /b, d, g, v, z/ остаются мягкими и звонкими до самого конца, а гласный перед ними тянется дольше.",
    checkTipRu: "Потяните гласный и удерживайте голос до самого конца: bag, bed, eyes.",
    phonemeIds: ["b", "d", "g", "v", "z"],
    pairs: [
      { a: "bag", b: "back", ipaA: "/bæɡ/", ipaB: "/bæk/", noteRu: "Голос до конца против резкого глухого /k/." },
      { a: "bed", b: "bet", ipaA: "/bed/", ipaB: "/bet/", noteRu: "В bed /d/ сохраняет голос, в bet конец глухой." },
      { a: "cab", b: "cap", ipaA: "/kæb/", ipaB: "/kæp/", noteRu: "Губы смыкаются, но в cab голос остаётся." },
      { a: "eyes", b: "ice", ipaA: "/aɪz/", ipaB: "/aɪs/", noteRu: "Перед /z/ гласный длиннее, чем перед /s/." }
    ]
  },
  {
    id: "vowel_length_voicing",
    titleRu: "Длина гласных перед звонкими",
    badgeRu: "Долгота гласного",
    ruleRu: "Гласный перед глухим согласным резко обрывается (beat), а перед звонким тянется почти вдвое дольше (bead) — именно длина гласного чаще всего различает слова на слух.",
    checkTipRu: "Сравните beat и bead: во втором гласный заметно длиннее, а согласный не добавляет отдельного слога.",
    phonemeIds: ["ii", "ih"],
    pairs: [
      { a: "beat", b: "bead", ipaA: "/biːt/", ipaB: "/biːd/", noteRu: "Одинаковый гласный, разная длина перед концом." },
      { a: "seat", b: "seed", ipaA: "/siːt/", ipaB: "/siːd/", noteRu: "Перед /d/ гласный тянется дольше." },
      { a: "sheep", b: "ship", ipaA: "/ʃiːp/", ipaB: "/ʃɪp/", noteRu: "Долгий напряжённый /iː/ против короткого /ɪ/." },
      { a: "live", b: "leave", ipaA: "/lɪv/", ipaB: "/liːv/", noteRu: "Короткий /ɪ/ против долгого /iː/." }
    ]
  },
  {
    id: "aspiration_ptk",
    titleRu: "Придыхание /pʰ, tʰ, kʰ/",
    badgeRu: "P · T · K",
    ruleRu: "В начале ударного слога глухие /p, t, k/ произносятся с коротким выдохом-щелчком, как будто сдуваете пушинку. Без придыхания англичанин слышит /b, d, g/.",
    checkTipRu: "Проверьте ладонью у рта: на pin, top, cat должен быть короткий толчок воздуха.",
    phonemeIds: ["p", "t", "k"],
    pairs: [
      { a: "pin", b: "spin", ipaA: "/pʰɪn/", ipaB: "/spɪn/", noteRu: "В начале слова есть выдох, после /s/ его почти нет." },
      { a: "top", b: "stop", ipaA: "/tʰɒp/", ipaB: "/stɒp/", noteRu: "Слушайте короткий толчок воздуха после /t/." },
      { a: "cat", b: "scat", ipaA: "/kʰæt/", ipaB: "/skæt/", noteRu: "В cat /k/ с придыханием, в scat — без." },
      { a: "pear", b: "bear", ipaA: "/pʰeə/", ipaB: "/beə/", noteRu: "Придыхание помогает отличить глухой /p/ от /b/." }
    ]
  },
  {
    id: "dental_labiodental",
    titleRu: "Зубные /θ, ð/ и губно-зубные /w, v/",
    badgeRu: "TH · W · V",
    ruleRu: "Для /θ, ð/ кончик языка касается края верхних зубов (не /с, з/). Для /w/ губы собираются в узкую трубочку без касания зубов — зубы касаются нижней губы только на /v/.",
    checkTipRu: "Поднесите палец к губам: на /w/ губы трубочкой, на /v/ верхние зубы касаются нижней губы.",
    phonemeIds: ["th_voiceless", "th_voiced", "w", "v"],
    pairs: [
      { a: "think", b: "sink", ipaA: "/θɪŋk/", ipaB: "/sɪŋk/", noteRu: "Кончик языка между зубами, а не за альвеолами." },
      { a: "then", b: "zen", ipaA: "/ðen/", ipaB: "/zen/", noteRu: "Звонкий /ð/ с языком у зубов, не /z/." },
      { a: "west", b: "vest", ipaA: "/west/", ipaB: "/vest/", noteRu: "На /w/ нет касания зубов и губы." },
      { a: "wine", b: "vine", ipaA: "/waɪn/", ipaB: "/vaɪn/", noteRu: "Губы трубочкой против верхних зубов на нижней губе." }
    ]
  }
]);

/* v5.31: короткая физическая подсказка для плитки — без повторения длинного guideRu. */
export const PRONUNCIATION_CUES_RU = Object.freeze({
  ii: "Язык высоко впереди, губы в улыбке",
  ih: "Коротко, язык чуть выше середины",
  uh: "Губы круглые, но не выдвинуты",
  uu: "Губы трубочкой, язык высоко сзади",
  e: "Рот приоткрыт, язык посередине впереди",
  schwa: "Расслабленно, язык в середине",
  er: "Язык по центру, губы нейтральны",
  or: "Губы круглые, язык оттянут назад",
  ae: "Рот широко, язык низко впереди",
  wedge: "Коротко, язык в середине-сзади",
  aa: "Рот открыт, язык низко сзади",
  o_short: "Губы круглые, рот приоткрыт",
  ear: "От ɪ к ə, язык скользит назад",
  ei: "От e к ɪ, губы растягиваются",
  ure: "От ʊ к ə, губы расслабляются",
  oi: "От ɔ к ɪ, губы округлены",
  ou: "От ə к ʊ, губы округляются",
  air: "От e к ə, рот приоткрыт",
  ai: "От a к ɪ, язык поднимается",
  au: "От a к ʊ, губы округляются",
  th_voiceless: "Кончик языка между зубами, без голоса",
  th_voiced: "Кончик языка между зубами, с голосом",
  w: "Губы трубочкой, язык оттянут назад",
  v: "Нижняя губа к верхним зубам, голос",
  r: "Кончик языка загнут, без касания",
  ng: "Задняя часть языка у мягкого нёба",
  h: "Широкий выдох из горла",
  tch: "Смычка t + ш, без голоса",
  dzh: "Смычка d + ж, с голосом",
  sh: "Губы чуть вперёд, широкий ш",
  zh: "Губы чуть вперёд, ж с голосом",
  p: "Губы смыкаются, затем выдох",
  b: "Губы смыкаются, затем голос",
  t: "Кончик языка у альвеол, выдох",
  d: "Кончик языка у альвеол, голос",
  k: "Задняя часть языка у нёба, выдох",
  g: "Задняя часть языка у нёба, голос",
  f: "Нижняя губа к верхним зубам, выдох",
  s: "Кончик языка у альвеол, узкая струя",
  z: "Кончик языка у альвеол, голос",
  m: "Губы сомкнуты, воздух через нос",
  n: "Кончик языка у альвеол, воздух через нос",
  l: "Кончик языка у альвеол, воздух по бокам",
  j: "Средняя часть языка к нёбу, голос",
});
for (const item of PRONUNCIATION_PHONEMES) {
  if (item && !item.cueRu) item.cueRu = PRONUNCIATION_CUES_RU[item.id] || item.guideRu || "";
}

/* v5.32: единая многовидовая карта для всех 44 звуков.
   Профиль, зеркало, координаты гласного или место/способ согласного. */
export const PRONUNCIATION_VOWEL_POINTS = Object.freeze({
  ii: [22, 6], ih: [20, 8], uh: [10, 8], uu: [8, 6], e: [20, 13], schwa: [15.5, 13],
  er: [15.5, 11], or: [9, 13], ae: [21, 18], wedge: [16, 16], aa: [8, 19], o_short: [10, 16]
});
export const PRONUNCIATION_DIPHTHONG_POINTS = Object.freeze({
  ear: [[20, 8], [15.5, 13]], ure: [[10, 8], [15.5, 13]], ei: [[18, 13], [22, 7]],
  oi: [[9, 11], [21, 7]], ou: [[15.5, 13], [10, 8]], air: [[20, 14], [15.5, 13]],
  ai: [[21, 18], [22, 6]], au: [[21, 18], [9, 8]]
});
const FRONT_BY_ID = Object.freeze({
  uu: "round", uh: "round", or: "round", o_short: "round", ou: "round", ure: "round", oi: "round",
  w: "round", m: "closed", p: "closed", b: "closed", f: "teeth", v: "teeth",
  th_voiceless: "tongue", th_voiced: "tongue", t: "tongue", d: "tongue", n: "tongue", l: "tongue",
  s: "tongue", z: "tongue", r: "tongue", sh: "spread", zh: "spread", tch: "spread", dzh: "spread",
  j: "spread", ii: "spread", ih: "spread", e: "spread", ae: "open", aa: "open", ai: "open", au: "open"
});
const CONSONANT_VISUAL = Object.freeze({
  p: ["Губы", "Смычный", "Глухой"], b: ["Губы", "Смычный", "Звонкий"],
  m: ["Губы", "Носовой", "Звонкий"], w: ["Губы", "Скользящий", "Звонкий"],
  f: ["Зубы и губа", "Щелевой", "Глухой"], v: ["Зубы и губа", "Щелевой", "Звонкий"],
  th_voiceless: ["Зубы", "Щелевой", "Глухой"], th_voiced: ["Зубы", "Щелевой", "Звонкий"],
  t: ["Альвеолы", "Смычный", "Глухой"], d: ["Альвеолы", "Смычный", "Звонкий"],
  n: ["Альвеолы", "Носовой", "Звонкий"], l: ["Альвеолы", "Боковой", "Звонкий"],
  s: ["Альвеолы", "Щелевой", "Глухой"], z: ["Альвеолы", "Щелевой", "Звонкий"],
  r: ["Альвеолы", "Плавный", "Звонкий"], sh: ["За альвеолами", "Щелевой", "Глухой"],
  zh: ["За альвеолами", "Щелевой", "Звонкий"], tch: ["За альвеолами", "Аффриката", "Глухой"],
  dzh: ["За альвеолами", "Аффриката", "Звонкий"], j: ["Нёбо", "Скользящий", "Звонкий"],
  k: ["Мягкое нёбо", "Смычный", "Глухой"], g: ["Мягкое нёбо", "Смычный", "Звонкий"],
  ng: ["Мягкое нёбо", "Носовой", "Звонкий"], h: ["Гортань", "Щелевой", "Глухой"]
});
const FRONT_RU = Object.freeze({
  round: "губы округлены, видно небольшое отверстие",
  spread: "губы растянуты, зубы слегка видны",
  neutral: "губы расслаблены, рот приоткрыт",
  open: "рот широко открыт, язык низко",
  closed: "губы сомкнуты",
  teeth: "верхние зубы на нижней губе",
  tongue: "кончик языка виден у зубов"
});

function nearestVowelDots(point, id, count = 3) {
  const all = [];
  for (const [key, value] of Object.entries(PRONUNCIATION_VOWEL_POINTS)) all.push({ id: key, point: value });
  for (const [key, value] of Object.entries(PRONUNCIATION_DIPHTHONG_POINTS)) {
    all.push({ id: key, point: value[0] });
    all.push({ id: key + "_end", point: value[1] });
  }
  return all
    .filter(item => item.id !== id && item.id !== id + "_end")
    .map(item => ({ ...item, distance: Math.hypot(item.point[0] - point[0], item.point[1] - point[1]) }))
    .sort((a, b) => a.distance - b.distance)
    .slice(0, count);
}

for (const item of PRONUNCIATION_PHONEMES) {
  if (!item) continue;
  const isVowel = item.group === V;
  const isDiphthong = item.group === D;
  const point = PRONUNCIATION_VOWEL_POINTS[item.id] || (PRONUNCIATION_DIPHTHONG_POINTS[item.id]?.[0] || null);
  const glide = PRONUNCIATION_DIPHTHONG_POINTS[item.id] || null;
  const shape = FRONT_BY_ID[item.id] || (isVowel ? "neutral" : "neutral");
  const front = Object.freeze({
    shape,
    round: ["round", "closed"].includes(shape),
    spread: shape === "spread",
    open: shape === "open" ? 1 : (shape === "neutral" ? .55 : .3),
    teeth: ["teeth", "tongue", "spread"].includes(shape) || isVowel,
    tongueTip: shape === "tongue" || ["dental", "alveolar"].some(key => String(item.contactPoint || "").toLowerCase().includes(key)),
    diphthong: isDiphthong,
    /* v5.43 (AUDIT-W3): вместо сырых координат «12:8» — человеческая подсказка. */
    cue: isDiphthong ? `Плавное скольжение от первой фазы звука ${item.ipa} ко второй; ${FRONT_RU[shape]}.` : `${FRONT_RU[shape]}.`
  });
  const consonant = item.group === C ? Object.freeze({
    place: (CONSONANT_VISUAL[item.id] || ["Нёбо", "Согласный", item.voiced ? "Звонкий" : "Глухой"])[0],
    manner: (CONSONANT_VISUAL[item.id] || ["Нёбо", "Согласный", item.voiced ? "Звонкий" : "Глухой"])[1],
    voicing: (CONSONANT_VISUAL[item.id] || ["Нёбо", "Согласный", item.voiced ? "Звонкий" : "Глухой"])[2],
    airflow: item.airflow
  }) : null;
  const vowel = (isVowel || isDiphthong) && point ? Object.freeze({
    x: point[0], y: point[1],
    end: glide ? Object.freeze({ x: glide[1][0], y: glide[1][1] }) : null,
    neighbors: Object.freeze(nearestVowelDots(point, item.id).map(dot => Object.freeze({ id: dot.id, x: dot.point[0], y: dot.point[1] })))
  }) : null;
  item.frontShape = shape;
  item.front = front;
  item.mirrorCue = isDiphthong ? `В зеркале: ${front.cue}` : `В зеркале: ${FRONT_RU[shape]}.`;
  item.vowel = vowel;
  item.consonant = consonant;
  item.visual = Object.freeze({
    profile: Object.freeze({
      tonguePose: item.tonguePose, lipShape: item.lipShape, contactPoint: item.contactPoint,
      airflow: item.airflow, voiced: Boolean(item.voiced), constriction: item.contactPoint
    }),
    front,
    mirrorCue: item.mirrorCue,
    vowel,
    consonant
  });
}

export const PRONUNCIATION_PHONEME_BY_ID = Object.freeze(Object.fromEntries(PRONUNCIATION_PHONEMES.map(item => [item.id, item])));
export const PRONUNCIATION_TOP14 = Object.freeze(PRONUNCIATION_PHONEMES.filter(item => item.topRu));

export const PRONUNCIATION_FILTERS = Object.freeze([
  { id: "top", label: "Топ-14 (RU)" },
  { id: "all", label: "Все (44)" },
  { id: "vowels", label: "Гласные (12)" },
  { id: "diphthongs", label: "Дифтонги (8)" },
  { id: "consonants", label: "Согласные (24)" }
]);

export function phonemesForFilter(filter = "top") {
  const id = String(filter || "top");
  if (id === "all") return PRONUNCIATION_PHONEMES.slice();
  if (id === "vowels") return PRONUNCIATION_PHONEMES.filter(item => item.group === V);
  if (id === "diphthongs") return PRONUNCIATION_PHONEMES.filter(item => item.group === D);
  if (id === "consonants") return PRONUNCIATION_PHONEMES.filter(item => item.group === C);
  return PRONUNCIATION_TOP14.slice();
}

export function nextPhoneme(id, list = PRONUNCIATION_PHONEMES, step = 1) {
  const rows = Array.isArray(list) && list.length ? list : PRONUNCIATION_PHONEMES;
  const index = rows.findIndex(item => item.id === id);
  const nextIndex = index < 0 ? 0 : (index + step + rows.length * 10) % rows.length;
  return rows[nextIndex] || null;
}

export function phonemeGuide(id) {
  return PRONUNCIATION_PHONEME_BY_ID[String(id || "")] || null;
}

/* Чистая анатомическая модель: удобно проверять /θ/ ↔ /ð/ и носовой /ŋ/ без DOM. */
export const PRONUNCIATION_AIRFLOW_RU = Object.freeze({
  oral: "Ротовой",
  nasal: "Носовой",
  glide: "Скользящий",
  stop: "Смычный",
  fricative: "Щелевой",
  lateral: "Боковой"
});

function airflowKind(item) {
  const id = String(item?.id || "");
  const raw = String(item?.airflow || "oral");
  if (raw === "nasal") return "nasal";
  if (raw === "glide") return "glide";
  if (raw === "stop") return "stop";
  if (["s", "z", "sh", "zh", "f", "v", "th_voiceless", "th_voiced", "h"].includes(id)) return "fricative";
  if (id === "l") return "lateral";
  return "oral";
}

export function airflowRuFor(phoneme) {
  const item = typeof phoneme === "string" ? (phonemeGuide(phoneme) || { id: phoneme }) : phoneme;
  return PRONUNCIATION_AIRFLOW_RU[airflowKind(item)] || PRONUNCIATION_AIRFLOW_RU.oral;
}

export function vocalTractModel(phoneme) {
  const item = typeof phoneme === "string" ? phonemeGuide(phoneme) : phoneme;
  const id = String(item?.id || "");
  const airflow = String(item?.airflow || "oral");
  const kind = airflowKind(item);
  const nasal = kind === "nasal" || id === "ng";
  const dental = id === "th_voiceless" || id === "th_voiced";
  const labial = ["p", "b", "m", "w", "v", "f"].includes(id);
  const velar = ["k", "g", "ng"].includes(id);
  const alveolar = ["t", "d", "n", "l", "s", "z", "r"].includes(id);
  const palatal = ["tch", "dzh", "sh", "zh", "j"].includes(id);
  const low = ["ae", "aa", "o_short", "wedge", "au"].includes(id);
  const high = ["ii", "ih", "uu", "uh", "j", "w"].includes(id);
  const round = ["uu", "uh", "or", "o_short", "w", "ou", "ure", "oi"].includes(id) || labial;
  const tipX = dental ? 53 : alveolar ? 65 : palatal ? 73 : labial ? 56 : velar ? 58 : 59;
  const tipY = dental ? 96 : alveolar ? 91 : palatal ? 88 : labial ? 96 : velar ? 102 : high ? 97 : low ? 105 : 100;
  const backX = velar ? 145 : palatal ? 137 : 132;
  const backY = velar ? 74 : high ? 84 : low ? 105 : 98;
  const bladeX = Math.round((tipX + backX) / 2);
  const bladeY = Math.round((tipY + backY) / 2) + 6;
  const tonguePath = `M ${tipX} ${tipY} C ${tipX + 8} ${tipY + 10}, ${bladeX - 12} 122, 104 124 C 122 122, ${backX - 9} 112, ${backX} ${backY + 8} C ${backX + 7} ${backY - 4}, ${backX - 2} ${backY - 11}, ${backX - 13} ${backY - 4} C ${bladeX + 8} ${bladeY - 5}, ${tipX + 24} ${tipY + 5}, ${tipX} ${tipY} Z`;
  return {
    id, ipa: String(item?.ipa || ""), voiced: Boolean(item?.voiced), airflow, airflowKind: kind,
    airflowRu: PRONUNCIATION_AIRFLOW_RU[kind] || PRONUNCIATION_AIRFLOW_RU.oral,
    nasal, dental, labial, velar, alveolar, palatal, high, low, round,
    constriction: nasal ? "velum" : dental ? "teeth" : labial ? "lips" : alveolar ? "alveolar" : velar ? "velum" : palatal ? "palate" : "open",
    tonguePath, tongueTip: [tipX, tipY], tongueBlade: [bladeX, bladeY], tongueBack: [backX, backY],
    velumOpen: nasal, voiceWave: Boolean(item?.voiced), hollowRing: !item?.voiced
  };
}

const NS = "http://www.w3.org/2000/svg";
function svg(doc, tag, attrs = {}, text = "") {
  const node = doc.createElementNS(NS, tag);
  for (const [key, value] of Object.entries(attrs)) if (value !== undefined && value !== null) node.setAttribute(key, String(value));
  if (text) node.textContent = String(text);
  return node;
}

/* Плавный профиль лицом влево: лоб, нос, губы, подбородок и горло без рамки. */
export function renderVocalTractSvg(phoneme, { doc = globalThis.document, showLabels = false } = {}) {
  if (!doc?.createElementNS) return null;
  const item = typeof phoneme === "string" ? phonemeGuide(phoneme) : phoneme;
  const model = vocalTractModel(item);
  const root = svg(doc, "svg", {
    viewBox: "0 0 360 225", class: "vocal-tract", role: "img",
    "aria-label": `Артикуляция ${item?.ipa || ""}`,
    "data-phoneme": model.id, "data-view": "profile", "data-voiced": String(model.voiced), "data-airflow": model.airflow,
    "data-airflow-kind": model.airflowKind, "data-labels": String(Boolean(showLabels))
  });
  const anatomy = svg(doc, "g", { class: "vocal-anatomy", transform: "translate(52 18)" });
  anatomy.append(svg(doc, "path", {
    d: "M 62 18 C 48 24 40 35 38 47 C 37 55 40 59 37 63 C 29 68 21 76 18 83 C 23 87 31 87 37 84 C 35 90 33 94 36 98 C 41 101 46 99 48 96 C 47 103 46 108 50 114 C 57 124 68 130 80 133 C 88 142 90 149 89 158 L 188 158 C 194 136 191 119 179 103 C 184 84 180 65 168 49 C 151 28 120 13 92 14 C 80 14 70 15 62 18 Z",
    class: "vocal-outline vocal-profile"
  }));
  anatomy.append(svg(doc, "path", { d: "M 50 85 C 63 82 76 84 88 90 C 77 99 62 101 49 96 Z", class: "vocal-mouth-cavity" }));
  anatomy.append(svg(doc, "path", { d: "M 37 84 C 43 88 48 89 53 87", class: "vocal-lips" }));
  anatomy.append(svg(doc, "path", { d: "M 36 98 C 42 101 47 100 51 97", class: "vocal-lips" }));
  anatomy.append(svg(doc, "path", { d: "M 31 73 C 35 78 36 81 37 84", class: "vocal-nose" }));
  anatomy.append(svg(doc, "path", { d: "M 52 86 C 58 84 64 85 68 87 L 67 92 C 62 91 57 91 53 92 Z", class: "vocal-teeth vocal-teeth-upper" }));
  anatomy.append(svg(doc, "path", { d: "M 51 98 C 57 97 63 98 68 100 L 67 105 C 62 104 57 104 52 104 Z", class: "vocal-teeth vocal-teeth-lower" }));
  anatomy.append(svg(doc, "path", { d: "M 70 86 C 88 80 112 80 132 86", class: "vocal-palate vocal-hard-palate" }));
  anatomy.append(svg(doc, "path", { d: "M 132 86 C 145 87 155 92 161 101", class: "vocal-soft-palate" }));
  anatomy.append(svg(doc, "path", {
    d: model.velumOpen ? "M 157 94 C 164 103 164 114 155 123" : "M 157 94 C 151 102 145 101 140 96",
    class: model.velumOpen ? "vocal-velum is-open" : "vocal-velum"
  }));
  anatomy.append(svg(doc, "path", { d: model.tonguePath, class: "vocal-tongue" }));
  anatomy.append(svg(doc, "ellipse", {
    cx: String(model.tongueTip[0]), cy: String(model.tongueTip[1]), rx: "7", ry: "5",
    class: "vocal-tongue-tip", transform: `rotate(-18 ${model.tongueTip[0]} ${model.tongueTip[1]})`
  }));
  anatomy.append(svg(doc, "ellipse", {
    cx: String(model.tongueBlade[0]), cy: String(model.tongueBlade[1]), rx: "10", ry: "6",
    class: "vocal-tongue-blade", transform: `rotate(-8 ${model.tongueBlade[0]} ${model.tongueBlade[1]})`
  }));
  anatomy.append(svg(doc, "ellipse", {
    cx: String(model.tongueBack[0]), cy: String(model.tongueBack[1] + 7), rx: "12", ry: "8",
    class: "vocal-tongue-back", transform: `rotate(14 ${model.tongueBack[0]} ${model.tongueBack[1] + 7})`
  }));
  /* v5.32: светящееся кольцо смычки/сужения на реальной точке органа. */
  const ring = model.nasal
    ? { x: 157, y: 94, rx: 8, ry: 10 }
    : model.labial
      ? { x: 42, y: 92, rx: 7, ry: 10 }
      : { x: model.tongueTip[0], y: model.tongueTip[1] - 5, rx: 10, ry: 6 };
  anatomy.append(svg(doc, "ellipse", {
    cx: String(ring.x), cy: String(ring.y), rx: String(ring.rx), ry: String(ring.ry),
    class: "vocal-contact-ring", "data-constriction": model.constriction
  }));
  const air = svg(doc, "g", { class: model.nasal ? "vocal-air vocal-air-nasal" : "vocal-air vocal-air-oral" });
  if (model.nasal) {
    air.append(svg(doc, "path", { d: "M 154 78 C 139 56 116 43 91 42 C 67 41 44 53 30 72", class: "vocal-nasal-flow" }));
    air.append(svg(doc, "path", { d: "M 31 72 L 24 82 L 36 81", class: "vocal-air-arrow" }));
  } else if (model.airflowKind === "stop") {
    air.append(svg(doc, "path", { d: "M 47 93 L 12 93", class: "vocal-oral-flow is-stop" }));
    air.append(svg(doc, "path", { d: "M 19 88 L 10 93 L 19 98", class: "vocal-air-arrow" }));
  } else {
    air.append(svg(doc, "path", { d: "M 47 93 C 34 90 22 92 10 94", class: "vocal-oral-flow" }));
    air.append(svg(doc, "path", { d: "M 18 89 L 9 94 L 18 99", class: "vocal-air-arrow" }));
  }
  anatomy.append(air);
  const voice = svg(doc, "g", { class: "vocal-voice" });
  voice.append(svg(doc, "rect", { x: "145", y: "119", width: "18", height: "24", rx: "9", class: "vocal-larynx" }));
  if (model.voiceWave) {
    voice.append(svg(doc, "path", { d: "M 147 130 C 151 121 155 139 159 130 C 162 122 166 138 170 130", class: "vocal-throat-wave" }));
  } else {
    voice.append(svg(doc, "circle", { cx: "154", cy: "130", r: "5", class: "vocal-voiceless-ring" }));
  }
  anatomy.append(voice);
  root.append(anatomy);

  if (showLabels) {
    const labels = svg(doc, "g", { class: "vocal-callouts", "aria-hidden": "true" });
    const addLabel = (x, y, text, lineD, dotX, dotY) => {
      if (lineD) labels.append(svg(doc, "path", { d: lineD, class: "vocal-callout-line" }));
      if (Number.isFinite(dotX) && Number.isFinite(dotY)) {
        labels.append(svg(doc, "circle", { cx: String(dotX), cy: String(dotY), r: "1.8", class: "vocal-callout-dot" }));
      }
      labels.append(svg(doc, "text", { x: String(x), y: String(y), class: "vocal-callout" }, text));
    };
    /* v5.30: все пять подписей — в чистых внешних полях, без наложений. */
    addLabel(26, 94, "губы", "M 42 92 L 82 102", 82, 102);
    addLabel(24, 128, "зубы", "M 42 126 L 96 112", 96, 112);
    addLabel(158, 22, "нёбо", "M 158 30 L 159 100", 159, 100);
    addLabel(222, 214, "язык", "M 218 204 L 198 164", 198, 164);
    addLabel(306, 150, "связки", "M 286 150 L 224 150", 224, 150);
    root.append(labels);
  }
  return root;
}

/* v5.32: вид спереди «как в зеркале»: губы, зубы, кончик языка, стрелка дифтонга. */
export function renderMirrorMouthSvg(phoneme, { doc = globalThis.document } = {}) {
  if (!doc?.createElementNS) return null;
  const item = typeof phoneme === "string" ? phonemeGuide(phoneme) : phoneme;
  const front = item?.front || { shape: "neutral", open: .55, round: false, spread: false, teeth: true, tongueTip: false, diphthong: false };
  const open = Math.max(.15, Math.min(1, Number(front.open) || .5));
  const voiced = Boolean(item?.voiced);
  const root = svg(doc, "svg", {
    viewBox: "0 0 240 160", class: `pron-front is-${front.shape} is-${voiced ? "voiced" : "voiceless"} is-${item?.id || "sound"}`,
    role: "img", "aria-label": `Губы и зубы ${item?.ipa || ""}`, "data-phoneme": item?.id || "",
    "data-view": "front", "data-mirror-cue": item?.mirrorCue || "", "data-voiced": String(voiced)
  });
  root.append(svg(doc, "path", { d: "M42 80 C42 34 82 16 120 16 C158 16 198 34 198 80 C198 126 158 146 120 146 C82 146 42 126 42 80 Z", class: "pron-front-face" }));
  const halfWidth = front.round ? 34 : (front.spread ? 58 : 46);
  const top = 76 - open * 18;
  const bottom = 84 + open * 24;
  const left = 120 - halfWidth;
  const right = 120 + halfWidth;
  if (front.shape === "closed") {
    root.append(svg(doc, "path", { d: `M ${left} 82 C ${left + 18} 72, ${right - 18} 72, ${right} 82 C ${right - 18} 90, ${left + 18} 90, ${left} 82 Z`, class: "pron-front-lips is-closed" }));
  } else {
    root.append(svg(doc, "path", {
      d: `M ${left} 80 C ${left + 16} ${top}, ${right - 16} ${top}, ${right} 80 C ${right - 18} ${bottom}, ${left + 18} ${bottom}, ${left} 80 Z`,
      class: `pron-front-lips${front.round ? " is-round" : ""}${front.spread ? " is-spread" : ""}`
    }));
    root.append(svg(doc, "path", { d: `M ${left + 5} 80 C ${left + 24} ${top + 6}, ${right - 24} ${top + 6}, ${right - 5} 80`, class: "pron-front-lip-inner" }));
  }
  if (front.teeth) {
    root.append(svg(doc, "rect", { x: "80", y: String(Math.max(34, top + 1)), width: "80", height: String(Math.max(8, Math.min(16, (bottom - top) * .24))), rx: "3", class: "pron-front-teeth is-upper" }));
    root.append(svg(doc, "rect", { x: "80", y: String(Math.min(126, bottom - 14)), width: "80", height: "12", rx: "3", class: "pron-front-teeth is-lower" }));
  }
  if (front.tongueTip) {
    root.append(svg(doc, "path", { d: `M96 ${bottom - 4} C104 ${bottom + 8}, 136 ${bottom + 8}, 144 ${bottom - 4} Z`, class: "pron-front-tongue-tip" }));
  }
  if (front.diphthong) {
    const startX = front.round ? 78 : 66;
    const endX = front.round ? 170 : 178;
    root.append(svg(doc, "path", { d: `M ${startX} 132 C 98 148, 142 148, ${endX} 132`, class: "pron-front-glide" }));
    root.append(svg(doc, "path", { d: `M ${endX - 8} 137 L ${endX} 132 L ${endX - 1} 142`, class: "pron-front-glide-arrow" }));
    root.append(svg(doc, "circle", { cx: String(startX), cy: "132", r: "3.4", class: "pron-front-glide-start" }));
  }
  root.append(svg(doc, "circle", { cx: voiced ? "204" : "36", cy: "24", r: "4", class: voiced ? "pron-front-voice" : "pron-front-voiceless" }));
  return root;
}

function mapVowelPoint(point) {
  /* Трапеция: передний ряд слева, задний справа; высокие звуки сверху.
     v5.43 (AUDIT-W3): X инвертирован — /iː/, /æ/ («перед») больше не уезжают вправо. */
  return [40 + ((24 - point[0]) / 24) * 180, 28 + (point[1] / 22) * 126];
}

function vowelTrapezoidSvg(item, doc) {
  const root = svg(doc, "svg", {
    viewBox: "0 0 260 190", class: `pron-map pron-map-vowel is-${item.id}`, role: "img",
    "aria-label": `Позиция гласного ${item.ipa}`, "data-phoneme": item.id, "data-view": "map"
  });
  root.append(svg(doc, "path", { d: "M38 26 H222 L184 158 H76 Z", class: "pron-map-frame" }));
  root.append(svg(doc, "path", { d: "M38 26 L76 158 M222 26 L184 158", class: "pron-map-guide" }));
  const seen = new Set();
  for (const neighbor of item.vowel?.neighbors || []) {
    if (seen.has(neighbor.id)) continue;
    seen.add(neighbor.id);
    const [x, y] = mapVowelPoint([neighbor.x, neighbor.y]);
    root.append(svg(doc, "circle", { cx: x.toFixed(1), cy: y.toFixed(1), r: "3", class: "pron-map-neighbor" }));
  }
  const [startX, startY] = mapVowelPoint([item.vowel?.x ?? 0, item.vowel?.y ?? 0]);
  if (item.vowel?.end) {
    const [endX, endY] = mapVowelPoint([item.vowel.end.x, item.vowel.end.y]);
    root.append(svg(doc, "path", { d: `M ${startX.toFixed(1)} ${startY.toFixed(1)} Q ${((startX + endX) / 2).toFixed(1)} ${(Math.min(startY, endY) - 22).toFixed(1)} ${endX.toFixed(1)} ${endY.toFixed(1)}`, class: "pron-map-glide" }));
    root.append(svg(doc, "circle", { cx: startX.toFixed(1), cy: startY.toFixed(1), r: "6", class: "pron-map-active" }));
    root.append(svg(doc, "circle", { cx: endX.toFixed(1), cy: endY.toFixed(1), r: "5", class: "pron-map-glide-end" }));
  } else {
    root.append(svg(doc, "circle", { cx: startX.toFixed(1), cy: startY.toFixed(1), r: "6.5", class: "pron-map-active" }));
  }
  root.append(svg(doc, "text", { x: "38", y: "182", class: "pron-map-label" }, "перед"));
  root.append(svg(doc, "text", { x: "222", y: "182", class: "pron-map-label", "text-anchor": "end" }, "зад"));
  root.append(svg(doc, "text", { x: String(startX + 9), y: String(startY - 7), class: "pron-map-ipa" }, item.ipa));
  return root;
}

function consonantMapSvg(item, doc) {
  const places = ["Губы", "Зубы", "Зубы и губа", "Альвеолы", "За альвеолами", "Нёбо", "Мягкое нёбо", "Гортань"];
  /* v5.43 (AUDIT-W3): без дубля x=66 — иначе «Зубы» и «Зубы и губа» стояли в одной точке. */
  const xs = [30, 62, 95, 128, 160, 192, 224, 254];
  let activeIndex = places.indexOf(item.consonant?.place);
  if (activeIndex < 0) activeIndex = 3;
  const root = svg(doc, "svg", {
    viewBox: "0 0 280 150", class: `pron-map pron-map-consonant is-${item.id} is-${item.voiced ? "voiced" : "voiceless"}`,
    role: "img", "aria-label": `Место согласного ${item.ipa}`, "data-phoneme": item.id,
    "data-view": "map", "data-place": item.consonant?.place || "", "data-manner": item.consonant?.manner || "",
    "data-voicing": item.consonant?.voicing || "", "data-airflow": item.airflow || ""
  });
  root.append(svg(doc, "line", { x1: "20", y1: "70", x2: "260", y2: "70", class: "pron-map-place-bar" }));
  places.forEach((place, index) => {
    root.append(svg(doc, "line", { x1: String(xs[index]), y1: "63", x2: String(xs[index]), y2: "77", class: "pron-map-tick" }));
    /* v5.43 (AUDIT-W3): подписи в два ряда, чтобы длинные русские названия не наезжали. */
    const labelY = index % 2 === 0 ? "98" : "116";
    const label = svg(doc, "text", { x: String(xs[index]), y: labelY, class: "pron-map-place-label", "text-anchor": "middle" }, place);
    root.append(label);
  });
  root.append(svg(doc, "circle", { cx: String(xs[activeIndex]), cy: "70", r: "8", class: "pron-map-active" }));
  const badges = [
    ["способ", item.consonant?.manner || "Согласный"],
    ["поток", item.airflow === "nasal" ? "Носовой" : (PRONUNCIATION_AIRFLOW_RU[item.airflow] || "Ротовой")],
    ["голос", item.consonant?.voicing || (item.voiced ? "Звонкий" : "Глухой")]
  ];
  badges.forEach((badge, index) => {
    const x = 22 + index * 82;
    root.append(svg(doc, "rect", { x: String(x), y: "18", width: "74", height: "26", rx: "9", class: "pron-map-badge" }));
    root.append(svg(doc, "text", { x: String(x + 37), y: "30", class: "pron-map-badge-label", "text-anchor": "middle" }, badge[0]));
    root.append(svg(doc, "text", { x: String(x + 37), y: "41", class: "pron-map-badge-value", "text-anchor": "middle" }, badge[1]));
  });
  return root;
}

export function renderPositionMapSvg(phoneme, { doc = globalThis.document } = {}) {
  if (!doc?.createElementNS) return null;
  const item = typeof phoneme === "string" ? phonemeGuide(phoneme) : phoneme;
  if (!item) return null;
  return item.group === C ? consonantMapSvg(item, doc) : (item.vowel ? vowelTrapezoidSvg(item, doc) : null);
}

export function renderVowelTrapezoidSvg(phoneme, options = {}) {
  const item = typeof phoneme === "string" ? phonemeGuide(phoneme) : phoneme;
  return item?.vowel && item.group !== C ? vowelTrapezoidSvg(item, options.doc || globalThis.document) : null;
}

export function renderConsonantPlaceSvg(phoneme, options = {}) {
  const item = typeof phoneme === "string" ? phonemeGuide(phoneme) : phoneme;
  return item?.group === C ? consonantMapSvg(item, options.doc || globalThis.document) : null;
}

export function renderPhonemeViews(phoneme, { doc = globalThis.document, showLabels = false } = {}) {
  return {
    profile: renderVocalTractSvg(phoneme, { doc, showLabels }),
    front: renderMirrorMouthSvg(phoneme, { doc }),
    map: renderPositionMapSvg(phoneme, { doc })
  };
}

/* Dictionary API: только https://, британский -uk.mp3 в приоритете. */
export function selectUkAudioUrl(input) {
  const urls = [];
  const collect = node => {
    if (!node) return;
    if (Array.isArray(node)) { for (const item of node) collect(item); return; }
    if (typeof node === "string") { urls.push(node); return; }
    if (typeof node !== "object") return;
    if (typeof node.audio === "string") urls.push(node.audio);
    if (Array.isArray(node.phonetics)) for (const item of node.phonetics) collect(item);
    if (Array.isArray(node.entries)) for (const item of node.entries) collect(item);
  };
  collect(input);
  const https = urls.map(url => String(url || "").trim()).filter(url => /^https:\/\//i.test(url));
  const uk = https.find(url => /-uk\.mp3(?:[?#]|$)/i.test(url)) || https.find(url => /\/uk\//i.test(url));
  return uk || https[0] || null;
}

export function dictionaryApiUrl(word) {
  const clean = String(word || "").trim().toLowerCase();
  return clean ? `https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(clean)}` : "";
}

export function uniquePronunciationWords(list = PRONUNCIATION_PHONEMES) {
  const seen = new Set();
  const out = [];
  for (const item of Array.isArray(list) ? list : []) {
    for (const word of item?.words || []) {
      const clean = String(word || "").trim().toLowerCase();
      if (!clean || seen.has(clean)) continue;
      seen.add(clean);
      out.push(clean);
    }
  }
  return out;
}








