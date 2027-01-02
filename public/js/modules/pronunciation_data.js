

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
  s: "spread", z: "spread", r: "round", sh: "round", zh: "round", tch: "round", dzh: "round",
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

/* v5.92: офлайн-чек-листы «Поставь язык так» — 4 шага под каждый из 44 звуков.
   Порядок строк: губы, язык, воздух и голос, отличие от русского. */
const CHECKLIST_STEPS = Object.freeze(["Губы", "Язык", "Воздух и голос", "Отличие от русского"]);
const CHECKLIST_TEXT = {
  ii: [
    "Растяните уголки губ в лёгкую улыбку, зубы чуть видны.",
    "Поднимите переднюю часть языка почти к нёбу, кончик упирается в нижние зубы.",
    "Тяните звук секунды две ровным голосом. Пальцы на горле чувствуют ровную дрожь.",
    "Не обрубайте звук, как русское «и» в «кит»: в sheep он длиннее и напряжённее."
  ],
  ih: [
    "Губы почти расслаблены, лишь чуть растянуты, без улыбки.",
    "Начните с положения «и» и опустите язык на пару миллиметров, слегка оттянув назад.",
    "Короткий быстрый голос: звук сразу обрывается, горло дрожит совсем недолго.",
    "Это не «и» и не «ы», а что-то между ними: расслабьте челюсть и не напрягайте щёки."
  ],
  uh: [
    "Слегка округлите губы, но не вытягивайте их трубочкой.",
    "Оттяните язык назад и приподнимите спинку, кончик свободно лежит внизу.",
    "Коротко включите голос; приложите пальцы к горлу и сразу отпустите звук.",
    "Не делайте долгое напряжённое «у»: в book звук быстрый и мягкий."
  ],
  uu: [
    "Округлите губы плотным кружком и чуть выдвиньте вперёд.",
    "Высоко поднимите заднюю часть языка, кончик не касается зубов.",
    "Тяните долгий голос, воздух выходит ровно через маленькое отверстие губ.",
    "Не выпячивайте губы так сильно, как в русском «у», и держите звук дольше."
  ],
  e: [
    "Приоткройте рот примерно на палец, уголки губ чуть в стороны.",
    "Передняя часть языка на средней высоте, кончик у нижних зубов.",
    "Короткий чёткий голос без растягивания: горло дрожит, воздух идёт свободно.",
    "Не начинайте с «й», как в «ель», и не открывайте рот так широко, как в русском «э»."
  ],
  schwa: [
    "Ничего не делайте губами: рот едва приоткрыт, мышцы отпущены.",
    "Язык лежит ровно посередине рта, никуда не тянется.",
    "Очень тихий и очень короткий голос, как неуверенное «э-м» вполсилы.",
    "В безударном слоге не говорите полное «а», «о» или «э»: about начинается почти без гласной."
  ],
  er: [
    "Губы нейтральные. Проверьте в зеркале: они не округляются.",
    "Середина языка чуть приподнята, кончик спокойно лежит за нижними зубами.",
    "Долгий ровный голос, рот приоткрыт на полпальца, горло вибрирует без напряжения.",
    "Не превращайте в «ё» или «о»: губы не двигаются, буква r в bird не произносится."
  ],
  or: [
    "Округлите губы и слегка вытяните вперёд, отверстие среднего размера.",
    "Оттяните язык назад, спинка поднята примерно до половины высоты.",
    "Долгий голос из глубины рта, выдох ровный, горло дрожит всё время.",
    "Не добавляйте «у» в начале, как в «уо», и держите звук дольше русского «о»."
  ],
  ae: [
    "Растяните губы в стороны и опустите челюсть: входят два пальца.",
    "Кончик языка прижат к нижним зубам, передняя часть языка лежит низко и впереди.",
    "Полный звонкий голос чуть длиннее обычного, горло заметно вибрирует.",
    "Это не «э» и не «а»: скажите «э» и, не убирая улыбку, уроните челюсть."
  ],
  wedge: [
    "Губы расслаблены, рот открыт наполовину, без улыбки и без кружка.",
    "Язык низко, середина чуть отодвинута назад, кончик не касается зубов.",
    "Короткий отрывистый голос, как сдержанный выдох с коротким «а».",
    "Ближе всего безударное «а» в «сама», только чётче; не раскрывайте рот, как для «ааа»."
  ],
  aa: [
    "Откройте рот широко, как у врача, губы не округляйте.",
    "Положите язык низко и оттяните назад, горло открыто.",
    "Долгий глубокий голос; ладонь на груди чувствует гудение.",
    "Глубже и длиннее русского «а»; в car не произносите r на конце."
  ],
  o_short: [
    "Губы едва округлены, зато челюсть опущена широко.",
    "Язык лежит на самом дне рта и отодвинут назад.",
    "Короткий голос без продления: начали и сразу закончили.",
    "Рот открыт заметно шире, чем для русского «о», а губы почти не вытянуты."
  ],
  ear: [
    "Начните с лёгкой улыбки и плавно отпустите губы в покой.",
    "Язык стартует высоко спереди и мягко съезжает в середину рта.",
    "Один непрерывный голос на один слог: первая часть громче, вторая угасает.",
    "Не делите на два слога «и-а» и не вставляйте «й»: near звучит одним движением."
  ],
  ei: [
    "Рот приоткрыт, к концу звука губы немного растягиваются.",
    "Стартуйте со средней высоты у передних зубов и поднимите язык чуть выше.",
    "Голос не прерывается: долгое начало и едва заметный хвостик.",
    "Не говорите резкое «эй» с сильным «й»: конец в day только намечен."
  ],
  ure: [
    "Сначала мягкий кружок губами, затем губы расслабляются.",
    "Язык приподнят сзади и плавно переезжает в нейтральный центр.",
    "Одним выдохом с голосом: «у» переходит в слабое нейтральное окончание.",
    "Не произносите «уэ» или «уа» по отдельности, второй элемент почти неслышный."
  ],
  oi: [
    "Начните с круглых губ и закончите лёгкой улыбкой.",
    "Язык идёт из задней части рта вперёд и вверх.",
    "Звонкий голос без паузы, основная сила в начале звука.",
    "Это не русское «ой»: начало более долгое и округлое, конец короткий и слабый."
  ],
  ou: [
    "Начинайте с расслабленных губ и постепенно соберите их в кружок.",
    "Из центра язык отходит назад и чуть вверх.",
    "Плавный голос: сначала нейтральный тон, затем тёмный округлый финал.",
    "Не начинайте с чистого русского «о»: go начинается почти как шва."
  ],
  air: [
    "Губы чуть раскрыты, к концу полностью отпускаются.",
    "Стартуйте спереди на средней высоте и отведите язык к центру.",
    "Долгое начало, затем мягкий затухающий хвост одним выдохом.",
    "Не заканчивайте полным «а» и не произносите r в hair и care."
  ],
  ai: [
    "Откройте рот широко, а к концу сведите в узкую улыбку.",
    "Язык поднимается с самого низа вверх и вперёд.",
    "Один долгий звонкий выдох: широкое начало и тихий кончик.",
    "Не выстреливайте «ай» с острым «й»: начало открытое и тянется, конец мягкий."
  ],
  au: [
    "Широко открытый рот плавно сужается в кружок.",
    "Из низкого положения язык оттягивается назад и приподнимается.",
    "Голос идёт без перерыва, как удивлённое долгое движение от широкого к узкому.",
    "Не говорите два отдельных гласных «а-у»: финал лишь намечается."
  ],
  th_voiceless: [
    "Губы расслаблены и не мешают, рот чуть приоткрыт.",
    "Высуньте кончик языка на 2–3 мм между передними зубами, не сжимайте его.",
    "Выдувайте тонкую струю между языком и верхними зубами. Пальцы на горле: вибрации нет.",
    "Не прячьте язык за зубы, как в русском «с», и не прижимайте к дёснам, как в «т»."
  ],
  th_voiced: [
    "Губы свободны, в зеркале видны верхние зубы и кончик языка.",
    "Мягко коснитесь кончиком языка края верхних зубов, язык плоский и широкий.",
    "Пропускайте воздух с голосом: язык щекочет, а горло под пальцами гудит.",
    "Не заменяйте на «з» или «д»: язык должен оставаться на виду между зубами."
  ],
  w: [
    "Соберите губы в маленький тугой кружок, как для свиста.",
    "Приподнимите заднюю часть языка, кончик ни до чего не дотрагивается.",
    "Включите голос и сразу раскройте губы в следующий гласный.",
    "Не касайтесь губы зубами, как в «в», и не выделяйте отдельный слог «у»."
  ],
  v: [
    "Легко положите верхние зубы на середину нижней губы.",
    "Язык спокоен, кончик лежит у нижних зубов.",
    "Жужжите голосом: губа щекочется, горло вибрирует.",
    "В конце слова не оглушайте в «ф»: love не должно звучать как «лаф»."
  ],
  r: [
    "Губы чуть округлены и слегка выдвинуты.",
    "Загните кончик языка вверх и назад, боками упритесь в верхние боковые зубы.",
    "Звонкий голос, воздух идёт свободно, кончик нигде не стучит.",
    "Никакой дрожи, как в русском «р»: кончик не должен касаться нёба."
  ],
  ng: [
    "Рот приоткрыт, губы не участвуют и не смыкаются.",
    "Прижмите спинку языка к мягкому нёбу, кончик лежит за нижними зубами.",
    "Гудите в нос. Зажмите ноздри: звук должен мгновенно прерваться.",
    "Не добавляйте в конце «г» или «к»: не отрывайте язык со щелчком в sing."
  ],
  h: [
    "Губы заранее принимают форму следующего гласного.",
    "Язык расслаблен и уже стоит для следующего звука.",
    "Тёплый тихий выдох, как на замёрзшее стекло; голоса ещё нет.",
    "Не скребите горлом, как в русском «х»: шума трения почти не слышно."
  ],
  tch: [
    "Губы выдвинуты вперёд и слегка округлены.",
    "Прижмите кончик языка к бугоркам за верхними зубами и резко отведите назад.",
    "Короткий взрыв и сразу шипение без голоса; ладонь ощущает толчок воздуха.",
    "Твёрже русского мягкого «чь» и слитно, без паузы «т-ш»."
  ],
  dzh: [
    "Сделайте губы мягким округлым раструбом.",
    "Кончик языка сначала закрывает проход за верхними зубами, затем отпускает.",
    "Голос включён с самого начала смычки и до конца шипения.",
    "Не разбивайте на «д» и «ж» и не оглушайте в bridge в «ч»."
  ],
  sh: [
    "Выдвиньте губы вперёд, как при просьбе вести себя тише.",
    "Поднимите переднюю часть языка к нёбу, кончик никуда не прижимается.",
    "Широкое мягкое шипение без голоса, струя тёплая и рассеянная.",
    "Не загибайте язык, как в твёрдом русском «ш», и не тяните мягкое «щ»."
  ],
  zh: [
    "Губы округлены и чуть вытянуты, как для /ʃ/.",
    "Лопасть языка близко к нёбу за бугорками, кончик опущен свободно.",
    "Добавьте к шипению голос: пальцы на горле ловят мягкое жужжание.",
    "Мягче и дальше впереди, чем русское «ж»; в конце beige голос не пропадает."
  ],
  p: [
    "Плотно сомкните губы и резко разомкните их.",
    "Язык свободен и не участвует, лежит внизу.",
    "Листок бумаги перед губами должен отскочить от толчка воздуха без голоса.",
    "Сильнее выдыхайте, чем в русском «п», особенно в начале pen."
  ],
  b: [
    "Сомкните губы мягче, чем для /p/, и разомкните без рывка.",
    "Язык спокойно лежит и готовится к следующему гласному.",
    "Голос начинается ещё при сомкнутых губах; бумага почти не шевелится.",
    "Не оглушайте на конце: job не должно звучать как «джоп»."
  ],
  t: [
    "Губы нейтральны, рот слегка открыт.",
    "Кончик языка касается бугорков за верхними зубами, а не самих зубов.",
    "Резкий щелчок с облачком воздуха без голоса; ладонь его чувствует.",
    "Не прижимайте язык к зубам, как в русском «т», и не смягчайте перед «и»."
  ],
  d: [
    "Губы не напрягаются, уголки в покое.",
    "Прижмите кончик языка к бугоркам за верхними зубами, края языка закрывают бока.",
    "Смычка с голосом, мягкий отпуск без сильного выдоха.",
    "Кончик выше, чем в русском «д», и на конце red остаётся звонким."
  ],
  k: [
    "Губы принимают форму соседнего гласного.",
    "Задней частью языка закройте проход у мягкого нёба и отпустите.",
    "Глухой щелчок в глубине рта с заметным выдохом.",
    "Перед «и» не смягчайте до «кь»: key начинается твёрдым взрывом."
  ],
  g: [
    "Губы расслаблены, рот приоткрыт на полпальца.",
    "Спинка языка плотно прижата к мягкому нёбу и легко отлипает.",
    "Голос звучит во время смычки, выдох слабый.",
    "Не превращайте конец dog в «к» и не смягчайте до «гь»."
  ],
  f: [
    "Коснитесь верхними зубами внутренней части нижней губы.",
    "Язык расслаблен и лежит внизу рта.",
    "Ровная струя воздуха без голоса: можно тянуть, пока хватает дыхания.",
    "Не прикусывайте губу сильно и не смыкайте обе губы."
  ],
  s: [
    "Лёгкая улыбка, зубы почти сомкнуты.",
    "Кончик языка близко к бугоркам за верхними зубами, но не касается их.",
    "Тонкий острый свист без голоса по центру языка.",
    "Кончик выше, чем в русском «с»; не высовывайте его, иначе выйдет /θ/."
  ],
  z: [
    "Уголки губ чуть в стороны, зубы близко друг к другу.",
    "Язык там же, где для /s/: желобок посередине, кончик у бугорков.",
    "Включите голос в свист: получится пчелиное жужжание.",
    "В конце eyes и busy держите голос, не переходите в «с»."
  ],
  m: [
    "Сомкните губы и держите их закрытыми до конца звука.",
    "Язык расслаблен на дне рта.",
    "Гудите через нос: зажали ноздри — звук пропал.",
    "Не смягчайте до «мь» в me и не сокращайте m в конце room."
  ],
  n: [
    "Губы разомкнуты, рот слегка приоткрыт.",
    "Кончик языка прижат к бугоркам за верхними зубами и не отрывается.",
    "Голос идёт носом, изо рта воздух не выходит.",
    "Кончик выше русского «н»; в конце green не смягчайте."
  ],
  l: [
    "Губы нейтральны, без округления.",
    "Кончик языка упирается в бугорки, по бокам языка остаются щели.",
    "Звонкий голос обтекает язык с боков; в конце слова приподнимите спинку.",
    "Не говорите мягкое «ль» перед гласной и не глотайте l в конце milk."
  ],
  j: [
    "Губы чуть растянуты, без кружка.",
    "Поднимите переднюю часть языка высоко к нёбу и сразу соскользните вниз.",
    "Быстрый голосовой переход в следующий гласный без шипения.",
    "Не делайте паузу после него и не превращайте в «дж»: yes начинается мягко."
  ]
};

export const PRONUNCIATION_CHECKLISTS_RU = Object.freeze(Object.fromEntries(
  Object.entries(CHECKLIST_TEXT).map(([id, rows]) => [id, Object.freeze(rows.map((text, index) => Object.freeze({ step: CHECKLIST_STEPS[index], text })))])
));

/* v5.92: «слоги и сочетания» — [сочетание, короткое слово для тренировки]. */
const COMBO_ROWS = {
  ii: [["sh + ee", "sheep"], ["s + ea", "sea"], ["t + ea", "team"], ["ee + n", "green"], ["l + ea", "leaf"], ["n + ee", "need"]],
  ih: [["sh + i", "ship"], ["s + i", "sit"], ["b + i", "big"], ["i + ll", "hill"], ["w + i", "win"], ["i + ng", "sing"]],
  uh: [["b + oo", "book"], ["g + oo", "good"], ["p + u", "pull"], ["f + oo", "foot"], ["w + oo", "wood"]],
  uu: [["f + oo", "food"], ["m + oo", "moon"], ["bl + ue", "blue"], ["sch + oo", "school"], ["tr + ue", "true"], ["s + ou", "soup"]],
  e: [["b + e", "bed"], ["p + e", "pen"], ["r + e", "red"], ["h + ea", "head"], ["t + e", "ten"], ["s + ai", "said"]],
  schwa: [["a + bout", "about"], ["so + fa", "sofa"], ["a + lone", "alone"], ["tea + cher", "teacher"], ["sup + port", "support"], ["prob + lem", "problem"]],
  er: [["b + ir", "bird"], ["w + or", "word"], ["f + ir", "first"], ["h + ear", "heard"], ["t + ur", "turn"], ["l + ear", "learn"]],
  or: [["l + aw", "law"], ["s + aw", "saw"], ["d + oor", "door"], ["f + our", "four"], ["th + ough", "thought"], ["w + al", "walk"]],
  ae: [["c + a", "cat"], ["b + a", "bad"], ["m + a", "man"], ["fl + a", "flat"], ["a + pp", "apple"], ["bl + a", "black"]],
  wedge: [["c + u", "cup"], ["b + u", "bus"], ["l + o", "love"], ["s + u", "sun"], ["m + o", "money"], ["bl + oo", "blood"]],
  aa: [["c + ar", "car"], ["f + a", "father"], ["p + ar", "park"], ["st + ar", "star"], ["h + ear", "heart"], ["c + al", "calm"]],
  o_short: [["h + o", "hot"], ["d + o", "dog"], ["b + o", "box"], ["cl + o", "clock"], ["st + o", "stop"], ["j + o", "job"]],
  ear: [["n + ear", "near"], ["h + ear", "hear"], ["cl + ear", "clear"], ["b + eer", "beer"], ["f + ear", "fear"], ["y + ear", "year"]],
  ei: [["d + ay", "day"], ["n + a", "name"], ["r + ai", "rain"], ["m + a", "make"], ["g + a", "game"], ["eigh + t", "eight"]],
  ure: [["c + ure", "cure"], ["p + ure", "pure"], ["t + our", "tour"], ["d + ur", "during"], ["sec + ure", "secure"]],
  oi: [["b + oy", "boy"], ["t + oy", "toy"], ["j + oi", "join"], ["p + oi", "point"], ["v + oi", "voice"], ["b + oil", "boil"]],
  ou: [["g + o", "go"], ["h + o", "home"], ["r + oa", "road"], ["sh + ow", "show"], ["o + pen", "open"], ["kn + ow", "know"]],
  air: [["h + air", "hair"], ["b + ear", "bear"], ["c + are", "care"], ["ch + air", "chair"], ["th + ere", "there"], ["sh + are", "share"]],
  ai: [["t + i", "time"], ["m + y", "my"], ["l + igh", "light"], ["f + i", "five"], ["b + uy", "buy"], ["fl + y", "fly"]],
  au: [["n + ow", "now"], ["h + ow", "how"], ["h + ou", "house"], ["d + ow", "down"], ["t + ow", "town"], ["cl + ou", "cloud"]],
  th_voiceless: [["th + i", "thin"], ["th + r", "three"], ["a + th", "bath"], ["o + th", "both"], ["th + ank", "thank"], ["m + th", "month"]],
  th_voiced: [["th + is", "this"], ["th + a", "that"], ["th + ey", "they"], ["mo + th", "mother"], ["ea + the", "breathe"], ["wi + th", "with"]],
  w: [["w + e", "wet"], ["w + i", "wine"], ["qu + i", "quick"], ["s + w", "swim"], ["tw + i", "twin"], ["w + o", "one"]],
  v: [["v + i", "vine"], ["v + e", "very"], ["v + oi", "voice"], ["lo + ve", "love"], ["se + ven", "seven"], ["fi + ve", "five"]],
  r: [["r + e", "red"], ["r + oa", "road"], ["tr + ee", "tree"], ["gr + ee", "green"], ["a + round", "around"], ["so + rr", "sorry"]],
  ng: [["si + ng", "sing"], ["so + ng", "song"], ["lo + ng", "long"], ["ri + ng", "ring"], ["si + nger", "singer"], ["ba + nk", "bank"]],
  h: [["h + a", "hat"], ["h + i", "high"], ["h + o", "home"], ["be + h", "behind"], ["a + h", "ahead"], ["wh + o", "who"]],
  tch: [["ch + air", "chair"], ["ch + ee", "cheese"], ["a + tch", "watch"], ["chur + ch", "church"], ["ma + tch", "match"], ["fu + tu", "future"]],
  dzh: [["j + o", "job"], ["j + u", "June"], ["bri + dge", "bridge"], ["ju + dge", "judge"], ["a + ge", "age"], ["ma + gi", "magic"]],
  sh: [["sh + i", "ship"], ["sh + e", "she"], ["a + sh", "wash"], ["fre + sh", "fresh"], ["na + tion", "nation"], ["o + cean", "ocean"]],
  zh: [["mea + sure", "measure"], ["vi + sion", "vision"], ["u + sual", "usual"], ["plea + sure", "pleasure"], ["bei + ge", "beige"]],
  p: [["p + e", "pen"], ["p + ea", "peace"], ["s + p", "spot"], ["sto + p", "stop"], ["a + pp", "apple"], ["pl + ea", "please"]],
  b: [["b + a", "bad"], ["b + oo", "book"], ["b + i", "big"], ["a + ble", "able"], ["cl + ub", "club"], ["jo + b", "job"]],
  t: [["t + e", "ten"], ["t + i", "time"], ["s + t", "stop"], ["ca + t", "cat"], ["un + til", "until"], ["bet + ter", "better"]],
  d: [["d + o", "dog"], ["d + ay", "day"], ["la + dd", "ladder"], ["re + d", "red"], ["nee + d", "need"], ["dr + i", "drink"]],
  k: [["c + a", "cat"], ["k + ey", "key"], ["ba + ck", "back"], ["s + ch", "school"], ["qu + i", "quick"], ["ta + ke", "take"]],
  g: [["g + o", "go"], ["g + a", "game"], ["bi + g", "big"], ["ba + g", "bag"], ["a + gain", "again"], ["gl + a", "glass"]],
  f: [["f + a", "fan"], ["f + i", "fish"], ["co + ff", "coffee"], ["lau + gh", "laugh"], ["ph + o", "photo"], ["fr + ee", "free"]],
  s: [["s + ee", "see"], ["s + i", "six"], ["cla + ss", "class"], ["mi + ss", "miss"], ["st + or", "story"], ["sn + ow", "snow"]],
  z: [["z + oo", "zoo"], ["z + ero", "zero"], ["ea + sy", "easy"], ["plea + se", "please"], ["ey + es", "eyes"], ["bu + sy", "busy"]],
  m: [["m + a", "man"], ["m + o", "mother"], ["su + mm", "summer"], ["co + me", "come"], ["sm + a", "small"], ["ti + me", "time"]],
  n: [["n + o", "no"], ["n + a", "name"], ["ni + ne", "nine"], ["di + nn", "dinner"], ["su + n", "sun"], ["gr + een", "green"]],
  l: [["l + i", "light"], ["l + o", "love"], ["mi + lk", "milk"], ["fu + ll", "full"], ["ye + ll", "yellow"], ["schoo + l", "school"]],
  j: [["y + e", "yes"], ["y + ea", "year"], ["y + ou", "you"], ["u + se", "use"], ["f + ew", "few"], ["m + u", "music"]]
};

export const PRONUNCIATION_COMBOS = Object.freeze(Object.fromEntries(
  Object.entries(COMBO_ROWS).map(([id, rows]) => [id, Object.freeze(rows.map(([cluster, word]) => Object.freeze({ cluster, word })))])
));

const EMPTY_ROWS = Object.freeze([]);

function phonemeKey(phoneme) {
  return String((typeof phoneme === "string" ? phoneme : phoneme?.id) || "");
}

export function phonemeChecklistFor(phoneme) {
  const key = phonemeKey(phoneme);
  return Object.prototype.hasOwnProperty.call(PRONUNCIATION_CHECKLISTS_RU, key) ? PRONUNCIATION_CHECKLISTS_RU[key] : EMPTY_ROWS;
}

export function phonemeCombosFor(phoneme) {
  const key = phonemeKey(phoneme);
  return Object.prototype.hasOwnProperty.call(PRONUNCIATION_COMBOS, key) ? PRONUNCIATION_COMBOS[key] : EMPTY_ROWS;
}

for (const item of PRONUNCIATION_PHONEMES) {
  if (!item) continue;
  item.checklist = phonemeChecklistFor(item);
  item.combos = phonemeCombosFor(item);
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

/* v5.92: позы языка в координатах профиля 360×225 (лицо смотрит влево):
   [кончик x, y, лопасть x, y, спинка x, y, опускание челюсти]. */
const TONGUE_POSES = Object.freeze({
  ii: [124, 136, 150, 103, 190, 120, 3], ih: [123, 136, 152, 110, 190, 122, 5], uh: [132, 140, 164, 118, 192, 108, 5],
  uu: [134, 140, 166, 113, 194, 102, 3], e: [123, 138, 154, 116, 192, 124, 8], schwa: [126, 137, 156, 120, 188, 117, 7],
  er: [127, 136, 156, 114, 186, 112, 6], or: [136, 143, 166, 127, 196, 111, 9], ae: [123, 143, 156, 131, 194, 133, 14],
  wedge: [126, 141, 158, 129, 192, 120, 9], aa: [132, 146, 162, 140, 201, 125, 15], o_short: [134, 145, 164, 135, 199, 118, 12],
  ear: [123, 136, 152, 110, 190, 122, 5], ei: [123, 138, 154, 115, 192, 123, 7], ure: [132, 140, 164, 118, 192, 108, 5],
  oi: [136, 143, 166, 127, 196, 111, 8], ou: [126, 137, 156, 120, 188, 117, 7], air: [123, 139, 154, 117, 192, 124, 8],
  ai: [127, 145, 158, 136, 196, 129, 13], au: [127, 145, 158, 136, 196, 129, 13],
  th_voiceless: [108, 128, 145, 119, 190, 122, 4], th_voiced: [108, 128, 146, 118, 190, 121, 4],
  t: [124, 111, 147, 122, 188, 120, 5], d: [124, 111, 147, 121, 188, 119, 5], n: [124, 111, 147, 122, 188, 121, 5],
  s: [123, 115, 146, 114, 190, 117, 2], z: [123, 115, 147, 114, 190, 116, 2], l: [124, 111, 149, 129, 188, 114, 5],
  r: [149, 103, 150, 124, 188, 115, 5], sh: [132, 116, 150, 102, 188, 116, 3], zh: [132, 116, 151, 102, 188, 115, 3],
  tch: [126, 111, 146, 104, 188, 116, 3], dzh: [126, 111, 147, 104, 188, 115, 3], j: [124, 134, 155, 98, 190, 116, 3],
  k: [128, 142, 160, 126, 204, 100, 7], g: [128, 142, 160, 127, 204, 101, 7], ng: [128, 142, 160, 124, 197, 108, 7],
  h: [124, 138, 156, 122, 190, 122, 7], p: [124, 138, 156, 122, 190, 122, 0], b: [124, 138, 156, 123, 190, 122, 0],
  m: [124, 138, 156, 121, 190, 121, 0], f: [124, 136, 156, 122, 190, 122, 2], v: [124, 136, 156, 121, 190, 121, 2],
  w: [134, 140, 166, 115, 194, 104, 2]
});

function tonguePoseFor(id) {
  const row = TONGUE_POSES[id] || TONGUE_POSES.schwa;
  return { tip: [row[0], row[1]], blade: [row[2], row[3]], back: [row[4], row[5]], jaw: row[6] };
}

/* Один непрерывный силуэт: корень → спинка → лопасть → кончик → дно рта. */
function tonguePathFor(id, { tip, blade, back, jaw }) {
  const [tx, ty] = tip;
  const [bx, by] = blade;
  const [kx, ky] = back;
  const floorY = 150 + Math.round(jaw * .7);
  const len = Math.hypot(kx - tx, ky - ty) || 1;
  const dx = Math.round(((kx - tx) / len) * 13);
  const dy = Math.round(((ky - ty) / len) * 13);
  const rise = `M 206 174 C 218 160 ${kx + 16} ${ky + 6} ${kx} ${ky}`;
  const floorX = Math.max(141, tx + 19);
  const floor = `C ${floorX + 7} ${floorY + 14} 186 178 206 174 Z`;
  if (id === "r") {
    return `${rise} C ${kx - 14} ${ky - 5} 163 126 ${bx} ${by} C 138 121 134 104 ${tx} ${ty} C 158 102 161 110 154 115 C 146 120 141 134 ${floorX} ${floorY} ${floor}`;
  }
  const front = `${rise} C ${kx - 14} ${ky - 5} ${bx + dx} ${by + dy} ${bx} ${by} C ${bx - dx} ${by - dy} ${tx + 10} ${ty - 4} ${tx} ${ty}`;
  if (id === "th_voiceless" || id === "th_voiced") {
    return `${front} C ${tx - 2} ${ty + 3} ${tx + 3} ${ty + 5} ${tx + 12} ${ty + 4} C ${tx + 22} ${ty + 4} ${floorX - 5} ${floorY - 10} ${floorX} ${floorY} ${floor}`;
  }
  return `${front} C ${tx - 3} ${ty + 4} ${tx + 2} ${ty + 9} ${tx + 11} ${ty + 10} C ${tx + 19} ${ty + 11} ${floorX - 3} ${floorY - 6} ${floorX} ${floorY} ${floor}`;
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
  const pose = tonguePoseFor(id);
  return {
    id, ipa: String(item?.ipa || ""), voiced: Boolean(item?.voiced), airflow, airflowKind: kind,
    airflowRu: PRONUNCIATION_AIRFLOW_RU[kind] || PRONUNCIATION_AIRFLOW_RU.oral,
    nasal, dental, labial, velar, alveolar, palatal, high, low, round,
    constriction: nasal ? "velum" : dental ? "teeth" : labial ? "lips" : alveolar ? "alveolar" : velar ? "velum" : palatal ? "palate" : "open",
    tonguePath: tonguePathFor(id, pose), tongueTip: pose.tip, tongueBlade: pose.blade, tongueBack: pose.back,
    jaw: pose.jaw, lipRound: ["uu", "uh", "or", "o_short", "w", "ou", "ure", "oi", "r", "sh", "zh", "tch", "dzh"].includes(id),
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

/* v5.92: профиль лицом влево — учебный сагиттальный разрез.
   Один язык одной кривой, зубы-резцы, нёбо, мягкое нёбо, носовая полость, гортань. */
const GLIDE_TARGETS = Object.freeze({ ear: "schwa", ei: "ih", ure: "schwa", oi: "ih", ou: "uh", air: "schwa", ai: "ih", au: "uh" });
const STOP_IDS = Object.freeze(["p", "b", "t", "d", "k", "g"]);
const AFFRICATE_IDS = Object.freeze(["tch", "dzh"]);
const FRICATIVE_IDS = Object.freeze(["f", "v", "th_voiceless", "th_voiced", "s", "z", "sh", "zh", "h"]);

/* Точка настоящего сужения/смычки; для гласных проход открыт — кольца нет. */
function constrictionRing(id, jaw) {
  const rings = {
    p: [97, 124, 7, 7], b: [97, 124, 7, 7], m: [97, 124, 7, 7], w: [90, 127, 6, 9],
    f: [115, 125, 8, 6], v: [115, 125, 8, 6],
    th_voiceless: [113, 127, 8, 6], th_voiced: [113, 127, 8, 6],
    t: [124, 110, 7, 6], d: [124, 110, 7, 6], n: [124, 110, 7, 6], l: [124, 110, 7, 6],
    s: [123, 112, 7, 6], z: [123, 112, 7, 6], r: [150, 98, 9, 6],
    sh: [143, 99, 10, 6], zh: [143, 99, 10, 6], tch: [127, 108, 8, 6], dzh: [127, 108, 8, 6],
    j: [156, 95, 11, 6], k: [204, 99, 8, 7], g: [204, 99, 8, 7], ng: [201, 109, 8, 8],
    h: [213, 196, 15, 8]
  };
  const ring = rings[id];
  return ring ? { x: ring[0], y: ring[1] + (id === "w" ? jaw * .5 : 0), rx: ring[2], ry: ring[3] } : null;
}

function palateY(x) {
  if (x <= 128) return 107;
  if (x < 152) return 107 - ((x - 128) / 24) * 14;
  return 93;
}

function airflowStream(model, jaw) {
  const [tx, ty] = model.tongueTip;
  const [bx, by] = model.tongueBlade;
  const [kx, ky] = model.tongueBack;
  const lipY = Math.round(124 + jaw * .4);
  const back = Math.round((ky + 93) / 2);
  const front = Math.round((by + palateY(bx)) / 2);
  const mouth = `M 218 180 C 226 152 218 ${back} ${Math.round(Math.max(kx, 188))} ${back} C ${Math.round(Math.max(kx, 188)) - 16} ${back} ${bx + 14} ${front} ${bx} ${front} C ${bx - 12} ${front} ${tx + 9} ${ty - 5} ${tx} ${ty - 3} C ${tx - 8} ${ty} 110 ${lipY} 98 ${lipY} L 84 ${lipY}`;
  return { mouth, lipY };
}

export function renderVocalTractSvg(phoneme, { doc = globalThis.document, showLabels = false } = {}) {
  if (!doc?.createElementNS) return null;
  const item = typeof phoneme === "string" ? phonemeGuide(phoneme) : phoneme;
  const model = vocalTractModel(item);
  const id = model.id;
  const root = svg(doc, "svg", {
    viewBox: "0 0 360 225", class: "vocal-tract", role: "img",
    "aria-label": `Артикуляция ${item?.ipa || ""}`,
    "data-phoneme": id, "data-view": "profile", "data-voiced": String(model.voiced), "data-airflow": model.airflow,
    "data-airflow-kind": model.airflowKind, "data-labels": String(Boolean(showLabels))
  });
  const j = model.jaw;
  const half = Math.round(j / 2);
  const labiodental = id === "f" || id === "v";
  const protrude = model.lipRound ? -5 : 0;
  const floorY = 150 + Math.round(j * .7);
  const anatomy = svg(doc, "g", { class: "vocal-anatomy" });
  anatomy.append(svg(doc, "path", {
    d: `M 170 8 C 136 10 112 30 106 54 C 104 62 108 68 104 74 C 98 84 86 90 82 96 C 79 101 86 107 94 108 C 100 108 101 112 99 115 C 92 117 90 121 96 124 C 90 ${126 + j} 89 ${133 + j} 99 ${138 + j} C 106 ${141 + j} 104 ${144 + j} 101 ${148 + j} C 96 ${154 + j} 101 ${164 + j} 112 ${169 + j} C 130 ${176 + half} 160 ${178 + half} 184 188 C 194 196 196 204 196 216 L 250 216 C 250 190 258 170 270 148 C 290 116 292 70 270 40 C 250 14 210 6 170 8 Z`,
    class: "vocal-outline vocal-profile"
  }));
  anatomy.append(svg(doc, "path", {
    d: "M 96 102 C 108 86 126 70 152 66 C 182 62 208 68 224 80 L 229 90 L 196 98 C 192 94 184 92 170 92 C 150 92 134 99 128 107 C 124 106 116 106 108 104 Z",
    class: "vocal-nasal-cavity"
  }));
  anatomy.append(svg(doc, "path", {
    d: `M 104 124 C 108 114 114 109 120 112 Q 123 105 128 107 C 134 99 150 92 170 92 C 184 92 192 94 196 98 L 230 90 C 234 130 232 162 227 196 L 207 196 L 206 174 C 184 178 160 ${floorY + 12} 142 ${floorY} C 124 ${146 + j} 116 ${138 + j} 106 ${126 + j} Z`,
    class: "vocal-mouth-cavity"
  }));
  anatomy.append(svg(doc, "path", { d: "M 230 90 C 234 130 232 162 227 196 L 226 216 M 206 208 L 206 216", class: "vocal-pharynx" }));
  anatomy.append(svg(doc, "path", { d: "M 93 103 C 96 99 101 99 104 103", class: "vocal-nose" }));
  anatomy.append(svg(doc, "path", { d: "M 120 112 Q 123 105 128 107 C 134 99 150 92 170 92 C 184 92 192 94 196 98", class: "vocal-palate vocal-hard-palate" }));
  anatomy.append(svg(doc, "path", {
    d: model.velumOpen ? "M 196 98 C 205 103 210 113 205 126" : "M 196 98 C 208 99 218 97 229 91",
    class: model.velumOpen ? "vocal-velum is-open" : "vocal-velum"
  }));
  anatomy.append(svg(doc, "path", { d: model.tonguePath, class: "vocal-tongue" }));
  const targetId = GLIDE_TARGETS[id];
  if (targetId) {
    const target = tonguePoseFor(targetId);
    const from = [(model.tongueBlade[0] + model.tongueBack[0]) / 2, (model.tongueBlade[1] + model.tongueBack[1]) / 2 + 9];
    const to = [(target.blade[0] + target.back[0]) / 2, (target.blade[1] + target.back[1]) / 2 + 9];
    const dx = to[0] - from[0];
    const dy = to[1] - from[1];
    const len = Math.hypot(dx, dy);
    if (len >= 6) {
      const ux = dx / len;
      const uy = dy / len;
      const p = value => value.toFixed(1);
      anatomy.append(svg(doc, "path", {
        d: `M ${p(from[0])} ${p(from[1])} L ${p(to[0])} ${p(to[1])} M ${p(to[0] - ux * 7 - uy * 4)} ${p(to[1] - uy * 7 + ux * 4)} L ${p(to[0])} ${p(to[1])} L ${p(to[0] - ux * 7 + uy * 4)} ${p(to[1] - uy * 7 - ux * 4)}`,
        class: "vocal-glide"
      }));
    }
  }
  anatomy.append(svg(doc, "path", { d: "M 112 108 L 121 110 L 120 120 Q 117 125 114 121 Z", class: "vocal-teeth vocal-teeth-upper" }));
  anatomy.append(svg(doc, "path", { d: `M 113 ${132 + j} Q 117 ${127 + j} 120 ${132 + j} L 121 ${146 + j} L 113 ${146 + j} Z`, class: "vocal-teeth vocal-teeth-lower" }));
  anatomy.append(svg(doc, "path", {
    d: "M 99 115 C 91 117 89 121 96 124 C 101 126 108 124 112 120 C 108 116 103 114 99 115 Z",
    class: "vocal-lips vocal-lip-upper", transform: `translate(${protrude} 0)`
  }));
  anatomy.append(svg(doc, "path", {
    d: labiodental
      ? "M 106 123 C 112 121 119 122 121 127 C 118 136 106 138 99 134 C 96 129 100 124 106 123 Z"
      : `M 96 ${124 + j} C 102 ${123 + j} 109 ${125 + j} 111 ${130 + j} C 106 ${137 + j} 96 ${139 + j} 92 ${133 + j} C 90 ${129 + j} 92 ${126 + j} 96 ${124 + j} Z`,
    class: "vocal-lips vocal-lip-lower", transform: `translate(${protrude} 0)`
  }));
  const ring = constrictionRing(id, j);
  if (ring) {
    anatomy.append(svg(doc, "ellipse", {
      cx: String(ring.x), cy: String(ring.y), rx: String(ring.rx), ry: String(ring.ry),
      class: "vocal-contact-ring", "data-constriction": model.constriction
    }));
  }
  const air = svg(doc, "g", { class: model.nasal ? "vocal-air vocal-air-nasal" : "vocal-air vocal-air-oral" });
  if (model.nasal) {
    air.append(svg(doc, "path", { d: "M 218 180 C 224 150 222 118 218 96 C 214 82 190 77 160 77 C 134 77 114 85 102 98 C 97 104 90 110 78 114", class: "vocal-nasal-flow" }));
    air.append(svg(doc, "path", { d: "M 83 106 L 76 115 L 88 116", class: "vocal-air-arrow" }));
  } else {
    const { mouth, lipY } = airflowStream(model, j);
    if (STOP_IDS.includes(id) || AFFRICATE_IDS.includes(id)) {
      const stopX = id === "k" || id === "g" ? 212 : (id === "p" || id === "b" ? 106 : 134);
      const behind = stopX === 212
        ? "M 218 180 C 224 152 222 128 214 112"
        : `M 218 180 C 226 150 214 ${Math.round((model.tongueBack[1] + 93) / 2)} 188 ${Math.round((model.tongueBack[1] + 93) / 2)} C 170 ${Math.round((model.tongueBack[1] + 93) / 2)} ${stopX + 14} ${stopX === 106 ? lipY : 104} ${stopX} ${stopX === 106 ? lipY : 106}`;
      air.append(svg(doc, "path", { d: behind, class: "vocal-oral-flow is-stop" }));
      air.append(svg(doc, "path", { d: `M 82 ${lipY} L 66 ${lipY} M 82 ${lipY - 5} L 72 ${lipY - 12} M 82 ${lipY + 5} L 72 ${lipY + 12}`, class: "vocal-air-burst" }));
      if (AFFRICATE_IDS.includes(id)) {
        air.append(svg(doc, "path", { d: `M 62 ${lipY} Q 58 ${lipY - 5} 54 ${lipY} Q 50 ${lipY + 5} 46 ${lipY}`, class: "vocal-air-friction" }));
      }
    } else if (FRICATIVE_IDS.includes(id)) {
      air.append(svg(doc, "path", { d: mouth, class: "vocal-oral-flow" }));
      air.append(svg(doc, "path", { d: `M 82 ${lipY} Q 78 ${lipY - 6} 74 ${lipY} Q 70 ${lipY + 6} 66 ${lipY} Q 62 ${lipY - 6} 58 ${lipY} Q 54 ${lipY + 6} 50 ${lipY}`, class: "vocal-air-friction" }));
    } else {
      air.append(svg(doc, "path", { d: `${mouth} L 58 ${lipY}`, class: "vocal-oral-flow" }));
      air.append(svg(doc, "path", { d: `M 66 ${lipY - 5} L 57 ${lipY} L 66 ${lipY + 5}`, class: "vocal-air-arrow" }));
    }
  }
  anatomy.append(air);
  const voice = svg(doc, "g", { class: "vocal-voice" });
  voice.append(svg(doc, "rect", { x: "204", y: "184", width: "20", height: "24", rx: "8", class: "vocal-larynx" }));
  if (model.voiceWave) {
    voice.append(svg(doc, "path", { d: "M 206 196 C 208 188 211 204 214 196 C 217 188 220 204 222 196", class: "vocal-throat-wave" }));
  } else {
    voice.append(svg(doc, "circle", { cx: "214", cy: "196", r: "5.5", class: "vocal-voiceless-ring" }));
  }
  anatomy.append(voice);
  root.append(anatomy);

  if (showLabels) {
    const labels = svg(doc, "g", { class: "vocal-callouts", "aria-hidden": "true" });
    const addLabel = (name, x, y, lineD, dotX, dotY) => {
      labels.append(svg(doc, "path", { d: lineD, class: "vocal-callout-line", "data-label": name }));
      labels.append(svg(doc, "circle", { cx: String(dotX), cy: String(dotY), r: "2", class: "vocal-callout-dot", "data-label": name }));
      labels.append(svg(doc, "text", { x: String(x), y: String(y), class: "vocal-callout", "data-label": name }, name));
    };
    const [blx, bly] = model.tongueBlade;
    const [bkx, bky] = model.tongueBack;
    const tongueX = Math.round((blx + bkx) / 2);
    const tongueY = Math.min(156, Math.round((bly + bky) / 2) + 18);
    const lipDot = model.nasal ? [97 + protrude, 133 + j] : [97 + protrude, 118];
    const lipStart = model.nasal ? [46, 150] : [46, 88];
    addLabel("губы", 8, lipStart[1], `M ${lipStart[0]} ${lipStart[1]} L ${lipDot[0]} ${lipDot[1]}`, lipDot[0], lipDot[1]);
    addLabel("зубы", 12, 204, `M 50 196 L 116 ${139 + j}`, 116, 139 + j);
    addLabel("нёбо", 180, 36, "M 192 44 L 172 92", 172, 92);
    addLabel("язык", 304, 132, `M 298 132 L ${tongueX} ${tongueY}`, tongueX, tongueY);
    addLabel("связки", 304, 196, "M 298 196 L 224 196", 224, 196);
    root.append(labels);
  }
  return root;
}

/* v5.92: «в зеркале» — полуширина и полувысота раствора рта для каждого звука. */
const MOUTH_APERTURE = Object.freeze({
  ii: [54, 8], ih: [48, 10], uh: [27, 11], uu: [18, 8], e: [50, 14], schwa: [42, 11], er: [41, 10], or: [27, 16],
  ae: [52, 25], wedge: [44, 16], aa: [42, 29], o_short: [32, 22],
  ear: [49, 10], ei: [50, 13], ure: [28, 11], oi: [27, 17], ou: [38, 12], air: [49, 14], ai: [46, 25], au: [45, 26],
  th_voiceless: [44, 9], th_voiced: [45, 9], w: [16, 7], v: [44, 6], f: [43, 6], r: [29, 11],
  ng: [42, 13], h: [40, 13], tch: [27, 9], dzh: [27, 10], sh: [25, 10], zh: [26, 10],
  p: [43, 0], b: [45, 0], m: [46, 0], t: [46, 11], d: [46, 12], n: [46, 10], l: [45, 13],
  k: [42, 14], g: [42, 15], s: [50, 6], z: [49, 6], j: [50, 9]
});

export function mouthOpennessRu(halfHeight) {
  const value = Number(halfHeight) || 0;
  if (value <= 0) return "сомкнут";
  if (value <= 10) return "узко";
  if (value <= 17) return "средне";
  return "широко";
}

let mouthClipSeq = 0;

/* v5.92: вид спереди «как в зеркале»: нос, губы с «луком Купидона», зубы внутри рта, язык. */
export function renderMirrorMouthSvg(phoneme, { doc = globalThis.document } = {}) {
  if (!doc?.createElementNS) return null;
  const item = typeof phoneme === "string" ? phonemeGuide(phoneme) : phoneme;
  const front = item?.front || { shape: "neutral", open: .55, round: false, spread: false, teeth: true, tongueTip: false, diphthong: false };
  const id = String(item?.id || "");
  const voiced = Boolean(item?.voiced);
  const [w, h] = MOUTH_APERTURE[id] || [42, 11];
  const round = Boolean(front.round) && front.shape !== "closed";
  const closed = front.shape === "closed" || h === 0;
  const labiodental = front.shape === "teeth";
  const dental = id === "th_voiceless" || id === "th_voiced";
  const cx = 130;
  const cy = 90;
  const left = cx - w - (round ? 13 : 9);
  const right = cx + w + (round ? 13 : 9);
  const lift = round ? 6 : 0;
  const root = svg(doc, "svg", {
    viewBox: "0 0 260 175", class: `pron-front is-${front.shape} is-${voiced ? "voiced" : "voiceless"} is-${id || "sound"}`,
    role: "img", "aria-label": `Губы и зубы ${item?.ipa || ""}`, "data-phoneme": id,
    "data-view": "front", "data-mirror-cue": item?.mirrorCue || "", "data-voiced": String(voiced),
    "data-openness": mouthOpennessRu(h)
  });
  root.append(svg(doc, "path", { d: "M 46 0 C 34 88 68 160 130 161 C 192 160 226 88 214 0", class: "pron-front-face" }));
  root.append(svg(doc, "path", { d: "M 120 28 C 120 34 111 34 112 39 C 114 44 121 42 123 41 C 126 46 134 46 137 41 C 139 42 146 44 148 39 C 149 34 140 34 140 28", class: "pron-front-nose" }));
  root.append(svg(doc, "path", { d: "M 125 47 L 123 53 M 135 47 L 137 53", class: "pron-front-philtrum" }));
  if (!front.diphthong) root.append(svg(doc, "path", { d: "M 114 145 C 123 150 137 150 146 145", class: "pron-front-philtrum" }));

  const upperTop = cy - h - 13 - lift;
  const lowerBottom = cy + h + 19 + lift;
  const lipClass = `pron-front-lips${closed ? " is-closed" : ""}${round ? " is-round" : ""}${front.spread ? " is-spread" : ""}`;
  root.append(svg(doc, "path", {
    d: `M ${left} ${cy} C ${cx - w * .7} ${upperTop + 4} ${cx - 18} ${upperTop - 4} ${cx - 7} ${upperTop + 1} Q ${cx} ${upperTop + 5} ${cx + 7} ${upperTop + 1} C ${cx + 18} ${upperTop - 4} ${cx + w * .7} ${upperTop + 4} ${right} ${cy} C ${cx + w * .72} ${lowerBottom} ${cx - w * .72} ${lowerBottom} ${left} ${cy} Z`,
    class: lipClass
  }));
  if (closed) {
    root.append(svg(doc, "path", { d: `M ${left + 5} ${cy} C ${cx - 20} ${cy - 3} ${cx - 9} ${cy + 2} ${cx} ${cy} C ${cx + 9} ${cy + 2} ${cx + 20} ${cy - 3} ${right - 5} ${cy}`, class: "pron-front-lip-inner" }));
  } else {
    const inL = cx - w;
    const inR = cx + w;
    const bow = round ? 0 : .5;
    const aperture = `M ${inL} ${cy} C ${cx - w * (bow || 1)} ${cy - h} ${cx + w * (bow || 1)} ${cy - h} ${inR} ${cy} C ${cx + w * (bow || 1)} ${cy + h} ${cx - w * (bow || 1)} ${cy + h} ${inL} ${cy} Z`;
    root.append(svg(doc, "path", { d: aperture, class: "pron-front-mouth" }));
    const clipId = `pron-mouth-${id || "sound"}-${++mouthClipSeq}`;
    const defs = svg(doc, "defs", {});
    const clip = svg(doc, "clipPath", { id: clipId });
    const clipShape = labiodental
      ? `M ${inL} ${cy} C ${cx - w * .5} ${cy - h} ${cx + w * .5} ${cy - h} ${inR} ${cy} C ${cx + w * .6} ${cy + h + 9} ${cx - w * .6} ${cy + h + 9} ${inL} ${cy} Z`
      : aperture;
    clip.append(svg(doc, "path", { d: clipShape }));
    defs.append(clip);
    root.append(defs);
    const inside = svg(doc, "g", { "clip-path": `url(#${clipId})`, class: "pron-front-inside" });
    const edge = h * .75;
    const span = round ? w * .8 : w;
    if (front.shape === "tongue" && !dental) {
      inside.append(svg(doc, "path", { d: `M ${cx - w * .55} ${cy + edge + 2} C ${cx - w * .42} ${cy - edge * .35} ${cx + w * .42} ${cy - edge * .35} ${cx + w * .55} ${cy + edge + 2} Z`, class: "pron-front-tongue-tip is-raised" }));
    }
    const addTeeth = (kind, y, height) => {
      inside.append(svg(doc, "rect", { x: String(cx - span), y: String(y), width: String(span * 2), height: String(height), rx: "3", class: `pron-front-teeth is-${kind}` }));
      for (let x = cx - span + 11; x < cx + span - 4; x += 11) {
        inside.append(svg(doc, "line", { x1: String(x), y1: String(y), x2: String(x), y2: String(y + height), class: "pron-front-tooth-line" }));
      }
    };
    if (labiodental) {
      addTeeth("upper", cy - edge - 2, edge * 2 + 6);
    } else if (!round && front.teeth !== false) {
      addTeeth("upper", cy - edge - 1, Math.max(4, Math.min(10, edge * .55)));
      if (h >= 9) addTeeth("lower", cy + edge - Math.min(7, edge * .45), Math.min(8, edge * .45) + 1);
    }
    root.append(inside);
    if (dental) {
      root.append(svg(doc, "path", { d: `M ${cx - 17} ${cy - 1} C ${cx - 13} ${cy - 5} ${cx + 13} ${cy - 5} ${cx + 17} ${cy - 1} C ${cx + 16} ${cy + 9} ${cx - 16} ${cy + 9} ${cx - 17} ${cy - 1} Z`, class: "pron-front-tongue-tip" }));
      root.append(svg(doc, "line", { x1: String(cx), y1: String(cy - 2), x2: String(cx), y2: String(cy + 5), class: "pron-front-tooth-line" }));
    }
  }

  if (front.diphthong) {
    root.append(svg(doc, "path", { d: "M 82 134 C 104 153 156 153 178 134", class: "pron-front-glide" }));
    root.append(svg(doc, "path", { d: "M 169 135 L 179 133 L 176 143", class: "pron-front-glide-arrow" }));
    root.append(svg(doc, "circle", { cx: "82", cy: "134", r: "3.6", class: "pron-front-glide-start" }));
    root.append(svg(doc, "text", { x: "74", y: "138", class: "pron-front-caption", "text-anchor": "end" }, "начало"));
    root.append(svg(doc, "text", { x: "186", y: "138", class: "pron-front-caption" }, "конец"));
    root.append(svg(doc, "text", { x: "130", y: "172", class: "pron-front-caption", "text-anchor": "middle" }, "форма губ меняется"));
  }

  root.append(svg(doc, "rect", { x: "4", y: "4", width: "92", height: "22", rx: "11", class: "pron-front-pill" }));
  root.append(svg(doc, "text", { x: "50", y: "19", class: "pron-front-pill-text", "text-anchor": "middle" }, `Рот: ${mouthOpennessRu(h)}`));
  root.append(svg(doc, "rect", { x: "164", y: "4", width: "92", height: "22", rx: "11", class: "pron-front-pill" }));
  root.append(svg(doc, "circle", { cx: "177", cy: "15", r: "4", class: voiced ? "pron-front-voice" : "pron-front-voiceless" }));
  root.append(svg(doc, "text", { x: "186", y: "19", class: "pron-front-pill-text" }, voiced ? "Голос" : "Без голоса"));
  return root;
}

function mapVowelPoint(point) {
  /* Трапеция: передний ряд слева, задний справа; высокие звуки сверху.
     v5.43 (AUDIT-W3): X инвертирован — /iː/, /æ/ («перед») больше не уезжают вправо. */
  return [74 + ((22 - point[0]) / 14) * 186, 50 + ((point[1] - 6) / 13) * 124];
}

const RU_VOWEL_LANDMARKS = Object.freeze([
  { label: "русс. «и»", point: [22.9, 6.6] }, { label: "русс. «э»", point: [19.4, 13.2] },
  { label: "русс. «а»", point: [16, 19] }, { label: "русс. «о»", point: [9, 11.4] }, { label: "русс. «у»", point: [8, 6.5] }
]);

const boxesOverlap = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/* Подбирает положение подписи без наложения на уже занятые прямоугольники. */
function placeLabel(x, y, width, height, taken, bounds = { x: 4, y: 30, w: 292, h: 182 }) {
  const options = [
    [x - width / 2, y + 8], [x + 9, y - height / 2], [x - width - 9, y - height / 2], [x - width / 2, y - height - 8],
    [x + 7, y + 7], [x - width - 7, y + 7], [x + 7, y - height - 7], [x - width - 7, y - height - 7],
    [x - width / 2, y + 20], [x - width / 2, y - height - 20], [x + 20, y - height / 2], [x - width - 20, y - height / 2]
  ];
  /* Плотные участки (например /ʊə/ рядом с «у»): расширяем поиск свободного места. */
  for (const dy of [22, -34, 32, -46, 44]) for (const dx of [-26, 26, -52, 52]) options.push([x - width / 2 + dx, y + dy]);
  let fallback = null;
  for (const [left, top] of options) {
    const box = { x: left, y: top, w: width, h: height };
    const inside = box.x >= bounds.x && box.y >= bounds.y && box.x + box.w <= bounds.x + bounds.w && box.y + box.h <= bounds.y + bounds.h;
    if (!inside) continue;
    if (!fallback) fallback = box;
    if (!taken.some(other => boxesOverlap(box, other))) { taken.push(box); return box; }
  }
  const box = fallback || { x: Math.max(bounds.x, x - width / 2), y: y + 8, w: width, h: height };
  taken.push(box);
  return box;
}

function vowelTrapezoidSvg(item, doc) {
  const root = svg(doc, "svg", {
    viewBox: "0 0 300 215", class: `pron-map pron-map-vowel is-${item.id}`, role: "img",
    "aria-label": `Позиция гласного ${item.ipa}`, "data-phoneme": item.id, "data-view": "map"
  });
  root.append(svg(doc, "path", { d: "M 52 36 H 284 L 272 188 H 84 Z", class: "pron-map-frame" }));
  root.append(svg(doc, "path", { d: "M 63 87 H 280 M 74 137 H 276 M 130 36 L 146 188 M 207 36 L 210 188", class: "pron-map-guide" }));
  const axis = (x, y, text, anchor) => root.append(svg(doc, "text", { x: String(x), y: String(y), class: "pron-map-label", "text-anchor": anchor || "start" }, text));
  axis(52, 24, "впереди"); axis(168, 24, "центр", "middle"); axis(284, 24, "сзади", "end");
  axis(2, 56, "высоко"); axis(2, 116, "средне"); axis(2, 172, "низко");

  const [startX, startY] = mapVowelPoint([item.vowel?.x ?? 0, item.vowel?.y ?? 0]);
  const end = item.vowel?.end ? mapVowelPoint([item.vowel.end.x, item.vowel.end.y]) : null;
  const taken = [{ x: startX - 9, y: startY - 9, w: 18, h: 18 }];
  if (end) taken.push({ x: end[0] - 9, y: end[1] - 9, w: 18, h: 18 });
  /* подписи оси «высоко / средне / низко» тоже заняты */
  for (const top of [46, 106, 162]) taken.push({ x: 0, y: top, w: 47, h: 13 });

  if (end) {
    const [endX, endY] = end;
    const upright = Math.abs(endY - startY) > Math.abs(endX - startX);
    const midX = (startX + endX) / 2 + (upright ? 30 : 0);
    const midY = upright ? (startY + endY) / 2 : Math.max(40, Math.min(startY, endY) - 22);
    root.append(svg(doc, "path", { d: `M ${startX.toFixed(1)} ${startY.toFixed(1)} Q ${midX.toFixed(1)} ${midY.toFixed(1)} ${endX.toFixed(1)} ${endY.toFixed(1)}`, class: "pron-map-glide" }));
    const len = Math.hypot(endX - midX, endY - midY) || 1;
    const ux = (endX - midX) / len;
    const uy = (endY - midY) / len;
    const p = value => value.toFixed(1);
    root.append(svg(doc, "circle", { cx: startX.toFixed(1), cy: startY.toFixed(1), r: "7", class: "pron-map-active" }));
    root.append(svg(doc, "path", {
      d: `M ${p(endX + ux * 3)} ${p(endY + uy * 3)} L ${p(endX - ux * 10 - uy * 7)} ${p(endY - uy * 10 + ux * 7)} L ${p(endX - ux * 10 + uy * 7)} ${p(endY - uy * 10 - ux * 7)} Z`,
      class: "pron-map-glide-end"
    }));
    taken.push({ x: (startX + endX) / 4 + midX / 2 - 8, y: (startY + endY) / 4 + midY / 2 - 6, w: 16, h: 12 });
  } else {
    root.append(svg(doc, "circle", { cx: startX.toFixed(1), cy: startY.toFixed(1), r: "7.5", class: "pron-map-active" }));
  }

  const landmarks = RU_VOWEL_LANDMARKS.map(mark => ({ ...mark, xy: mapVowelPoint(mark.point) }));
  for (const mark of landmarks) taken.push({ x: mark.xy[0] - 5, y: mark.xy[1] - 5, w: 10, h: 10 });
  const pillWidth = Math.max(30, Array.from(String(item.ipa)).length * 8 + 10);
  const pill = placeLabel(startX, startY, pillWidth, 18, taken);
  root.append(svg(doc, "rect", { x: pill.x.toFixed(1), y: pill.y.toFixed(1), width: String(pill.w), height: String(pill.h), rx: "9", class: "pron-map-pill" }));
  root.append(svg(doc, "text", { x: (pill.x + pill.w / 2).toFixed(1), y: (pill.y + 13).toFixed(1), class: "pron-map-ipa", "text-anchor": "middle" }, item.ipa));
  const caption = (point, text) => {
    const box = placeLabel(point[0], point[1], text.length * 6.2, 12, taken);
    root.append(svg(doc, "text", { x: (box.x + box.w / 2).toFixed(1), y: (box.y + 10).toFixed(1), class: "pron-map-glide-label", "text-anchor": "middle" }, text));
  };
  if (end) { caption([startX, startY], "начало"); caption(end, "конец"); }

  for (const mark of landmarks) {
    const [x, y] = mark.xy;
    root.append(svg(doc, "path", { d: `M ${x.toFixed(1)} ${(y - 4).toFixed(1)} l 4 4 l -4 4 l -4 -4 Z`, class: "pron-map-ref" }));
    const box = placeLabel(x, y, 50, 12, taken);
    root.append(svg(doc, "text", { x: (box.x + box.w / 2).toFixed(1), y: (box.y + 10).toFixed(1), class: "pron-map-ref-label", "text-anchor": "middle" }, mark.label));
  }
  return root;
}

function consonantMapSvg(item, doc) {
  const places = ["Губы", "Зубы", "Зубы и губа", "Альвеолы", "За альвеолами", "Нёбо", "Мягкое нёбо", "Гортань"];
  /* v5.43 (AUDIT-W3): без дубля x=66 — иначе «Зубы» и «Зубы и губа» стояли в одной точке.
     v5.92: шаг подобран так, чтобы двухрядные подписи не касались друг друга. */
  const xs = [18, 50, 88, 124, 164, 198, 240, 276];
  const roof = [80, 70, 74, 64, 56, 52, 60, 78];
  let activeIndex = places.indexOf(item.consonant?.place);
  if (activeIndex < 0) activeIndex = 3;
  const root = svg(doc, "svg", {
    viewBox: "0 0 300 175", class: `pron-map pron-map-consonant is-${item.id} is-${item.voiced ? "voiced" : "voiceless"}`,
    role: "img", "aria-label": `Место согласного ${item.ipa}`, "data-phoneme": item.id,
    "data-view": "map", "data-place": item.consonant?.place || "", "data-manner": item.consonant?.manner || "",
    "data-voicing": item.consonant?.voicing || "", "data-airflow": item.airflow || ""
  });
  /* Свод рта спереди назад: губы → зубы → бугорки → твёрдое и мягкое нёбо → горло. */
  root.append(svg(doc, "path", { d: "M 9 86 C 10 77 17 76 21 80 C 25 76 30 79 30 86 C 24 89 15 89 9 86 Z", class: "pron-map-lip" }));
  root.append(svg(doc, "path", { d: "M 40 62 C 46 62 48 70 50 80 C 54 72 58 70 62 72 M 62 72 C 80 70 104 70 124 64 C 140 56 166 48 198 52 C 222 54 232 56 244 62 C 262 70 270 82 272 92", class: "pron-map-roof" }));
  axisText(root, doc, 4, 50, "губы ←", "start");
  axisText(root, doc, 296, 50, "→ горло", "end");
  root.append(svg(doc, "line", { x1: "12", y1: "104", x2: "288", y2: "104", class: "pron-map-place-bar" }));
  places.forEach((place, index) => {
    root.append(svg(doc, "line", { x1: String(xs[index]), y1: "98", x2: String(xs[index]), y2: "110", class: "pron-map-tick" }));
    /* v5.43 (AUDIT-W3): подписи в два ряда, чтобы длинные русские названия не наезжали. */
    const labelY = index % 2 === 0 ? "128" : "150";
    const label = svg(doc, "text", { x: String(xs[index]), y: labelY, class: `pron-map-place-label${index === activeIndex ? " is-active" : ""}`, "text-anchor": "middle" }, place);
    root.append(label);
    if (index % 2 === 1) root.append(svg(doc, "line", { x1: String(xs[index]), y1: "112", x2: String(xs[index]), y2: "138", class: "pron-map-leader" }));
  });
  root.append(svg(doc, "line", { x1: String(xs[activeIndex]), y1: String(roof[activeIndex]), x2: String(xs[activeIndex]), y2: "96", class: "pron-map-drop" }));
  root.append(svg(doc, "circle", { cx: String(xs[activeIndex]), cy: String(roof[activeIndex]), r: "5", class: "pron-map-active-roof" }));
  root.append(svg(doc, "circle", { cx: String(xs[activeIndex]), cy: "104", r: "8", class: "pron-map-active" }));
  const badges = [
    ["способ", item.consonant?.manner || "Согласный"],
    /* v5.92: «поток» — куда идёт воздух; способ образования уже в первом бейдже. */
    ["поток", item.airflow === "nasal" ? "Носовой" : (item.id === "l" ? PRONUNCIATION_AIRFLOW_RU.lateral : PRONUNCIATION_AIRFLOW_RU.oral)],
    ["голос", item.consonant?.voicing || (item.voiced ? "Звонкий" : "Глухой")]
  ];
  badges.forEach((badge, index) => {
    const x = 4 + index * 100;
    root.append(svg(doc, "rect", { x: String(x), y: "4", width: "92", height: "32", rx: "10", class: "pron-map-badge" }));
    root.append(svg(doc, "text", { x: String(x + 46), y: "17", class: "pron-map-badge-label", "text-anchor": "middle" }, badge[0]));
    root.append(svg(doc, "text", { x: String(x + 46), y: "30", class: "pron-map-badge-value", "text-anchor": "middle" }, badge[1]));
  });
  return root;
}

function axisText(root, doc, x, y, text, anchor) {
  root.append(svg(doc, "text", { x: String(x), y: String(y), class: "pron-map-label", "text-anchor": anchor }, text));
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








