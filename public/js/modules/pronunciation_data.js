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
export function vocalTractModel(phoneme) {
  const item = typeof phoneme === "string" ? phonemeGuide(phoneme) : phoneme;
  const id = String(item?.id || "");
  const airflow = String(item?.airflow || "oral");
  const nasal = airflow === "nasal" || id === "ng";
  const dental = id === "th_voiceless" || id === "th_voiced";
  const labial = ["p", "b", "m", "w", "v", "f"].includes(id);
  const velar = ["k", "g", "ng"].includes(id);
  const alveolar = ["t", "d", "n", "l", "s", "z", "r"].includes(id);
  const palatal = ["tch", "dzh", "sh", "zh", "j"].includes(id);
  const low = ["ae", "aa", "o_short", "wedge", "au"].includes(id);
  const high = ["ii", "ih", "uu", "uh", "j", "w"].includes(id);
  const round = ["uu", "uh", "or", "o_short", "w", "ou", "ure", "oi"].includes(id) || labial;
  const tipX = dental ? 48 : labial ? 54 : alveolar ? 62 : palatal ? 62 : 58;
  const tipY = dental ? 78 : alveolar ? 70 : labial ? 76 : high ? 58 : low ? 84 : 72;
  const backY = velar ? 44 : high ? 50 : low ? 76 : 60;
  const tonguePath = `M 30 98 C 38 92, ${tipX - 8} ${tipY + 7}, ${tipX} ${tipY} C ${tipX + 14} ${tipY - 8}, ${tipX + 26} ${backY + 18}, ${tipX + 42} ${backY} C 108 ${backY - 2}, 112 88, 112 98 Z`;
  return {
    id, ipa: String(item?.ipa || ""), voiced: Boolean(item?.voiced), airflow,
    nasal, dental, labial, velar, alveolar, palatal, high, low, round,
    constriction: nasal ? "velum" : dental ? "teeth" : labial ? "lips" : alveolar ? "alveolar" : velar ? "velum" : palatal ? "palate" : "open",
    tonguePath, tongueTip: [tipX, tipY], tongueBack: [tipX + 42, backY],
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

/* Настоящий разрез: лицо смотрит влево, видны нос, губы, зубы, альвеолы, нёбо и велум. */
export function renderVocalTractSvg(phoneme, { doc = globalThis.document } = {}) {
  if (!doc?.createElementNS) return null;
  const item = typeof phoneme === "string" ? phonemeGuide(phoneme) : phoneme;
  const model = vocalTractModel(item);
  const root = svg(doc, "svg", {
    viewBox: "0 0 180 124", class: "vocal-tract", role: "img",
    "aria-label": `Артикуляция ${item?.ipa || ""}`,
    "data-phoneme": model.id, "data-voiced": String(model.voiced), "data-airflow": model.airflow
  });
  root.append(svg(doc, "path", {
    d: "M 24 22 C 38 10, 72 10, 102 18 L 160 28 L 160 118 L 92 118 C 62 116, 42 105, 32 90 C 26 81, 22 72, 20 64 L 22 62 C 14 58, 12 54, 13 50 L 24 48 L 22 42 C 14 39, 14 34, 18 30 L 24 34 L 25 28 Z",
    class: "vocal-outline"
  }));
  root.append(svg(doc, "path", { d: "M 21 64 C 34 58, 46 58, 57 64", class: "vocal-lips" }));
  root.append(svg(doc, "path", { d: "M 21 76 C 34 82, 46 82, 57 76", class: "vocal-lips" }));
  root.append(svg(doc, "path", { d: "M 23 48 C 16 44, 15 39, 20 35", class: "vocal-nose" }));
  root.append(svg(doc, "rect", { x: "29", y: "65", width: "11", height: "8", rx: "2", class: "vocal-teeth" }));
  root.append(svg(doc, "rect", { x: "29", y: "76", width: "11", height: "8", rx: "2", class: "vocal-teeth" }));
  root.append(svg(doc, "path", { d: "M 40 64 C 48 56, 58 53, 70 52", class: "vocal-alveolar" }));
  root.append(svg(doc, "path", { d: "M 55 48 C 74 43, 98 44, 118 53", class: "vocal-palate" }));
  root.append(svg(doc, "path", {
    d: model.velumOpen ? "M 118 53 C 128 55, 135 62, 137 72" : "M 118 53 C 128 55, 132 59, 128 64",
    class: model.velumOpen ? "vocal-velum is-open" : "vocal-velum"
  }));
  root.append(svg(doc, "path", { d: model.tonguePath, class: "vocal-tongue" }));
  root.append(svg(doc, "circle", { cx: String(model.tongueTip[0]), cy: String(model.tongueTip[1]), r: "2.6", class: "vocal-tongue-tip" }));
  const air = svg(doc, "g", { class: model.nasal ? "vocal-air vocal-air-nasal" : "vocal-air vocal-air-oral" });
  if (model.nasal) {
    air.append(svg(doc, "path", { d: "M 118 58 C 112 44, 100 34, 82 31 C 62 27, 38 31, 20 39", class: "vocal-nasal-flow" }));
    air.append(svg(doc, "path", { d: "M 28 38 L 19 39 L 24 31", class: "vocal-air-arrow" }));
  } else {
    air.append(svg(doc, "path", { d: "M 28 72 L 5 72", class: "vocal-oral-flow" }));
    air.append(svg(doc, "path", { d: "M 11 67 L 4 72 L 11 77", class: "vocal-air-arrow" }));
  }
  root.append(air);
  const voice = svg(doc, "g", { class: "vocal-voice" });
  voice.append(svg(doc, "rect", { x: "119", y: "83", width: "14", height: "18", rx: "7", class: "vocal-larynx" }));
  if (model.voiceWave) {
    voice.append(svg(doc, "path", { d: "M 120 92 C 123 85, 126 99, 129 92 C 132 85, 135 99, 138 92", class: "vocal-throat-wave" }));
    voice.append(svg(doc, "text", { x: "121", y: "112", class: "vocal-voice-label" }, "Голос"));
  } else {
    voice.append(svg(doc, "circle", { cx: "128", cy: "92", r: "4", class: "vocal-voiceless-ring" }));
    voice.append(svg(doc, "text", { x: "112", y: "112", class: "vocal-voice-label" }, "Без голоса"));
  }
  root.append(voice);
  return root;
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
