/* v4.5: каталог 74 детализированных иконок привычек (7 категорий).
   Чистые данные: ни DOM, ни побочных эффектов — модуль импортируется и в тестах,
   и в habits.js. Каждая иконка рисуется штрихом по viewBox 0 0 24 24 (2–5 примитивов),
   поэтому узнаётся без подписи и остаётся читаемой на 24×24 в карточке привычки. */

export const HABIT_ICON_CATEGORIES = Object.freeze([
  { id: "health", title: "Здоровье", name: "Здоровье", hint: "вода, сон, сердце, питание" },
  { id: "sport", title: "Спорт и движение", name: "Спорт и движение", hint: "бег, зал, велосипед, растяжка" },
  { id: "mind", title: "Ум и учёба", name: "Ум и учёба", hint: "книги, языки, код, карточки" },
  { id: "home", title: "Дом и быт", name: "Дом и быт", hint: "уборка, готовка, растения" },
  { id: "selfcare", title: "Уход за собой", name: "Уход за собой", hint: "душ, бритва, крем, массаж" },
  { id: "rhythm", title: "Ритм и фокус", name: "Ритм и фокус", hint: "кофе, медитация, план дня" },
  { id: "life", title: "Личное и хобби", name: "Личное и хобби", hint: "деньги, звонки, музыка" }
]);

/* Порядок важен: первые иконки категории показываются первыми в пикере. */
export const HABIT_ICONS_DATA = Object.freeze([
  /* ---------- Здоровье (12) ---------- */
  { id: "water", cat: "health", label: "Вода / стакан", paths: ["M6 4h12l-1.4 15.2a2 2 0 0 1-2 1.8H9.4a2 2 0 0 1-2-1.8z", "M7 9.5h10", "M9.4 13.2c1.2 1 1.9 2.2 2.6 3.6 0.7-1.4 1.4-2.6 2.6-3.6"] },
  { id: "pill", cat: "health", label: "Таблетка", paths: ["M14.5 3.5l6 6-11 11-6-6z", "M9.5 8.5l6 6", "M11 5.5l2 2"] },
  { id: "vitamins", cat: "health", label: "Витамины", paths: ["M12 3l7 4v10l-7 4-7-4V7z", "M12 8.5v7", "M8.5 12h7", "M9.6 4.6L12 6l2.4-1.4"] },
  { id: "sleep", cat: "health", label: "Сон / луна", paths: ["M20.5 14.5A8.5 8.5 0 0 1 9.5 3.5a8.6 8.6 0 1 0 11 11z", "M16.5 4.2l.7 1.6 1.6.7-1.6.7-.7 1.6-.7-1.6-1.6-.7 1.6-.7z"] },
  { id: "heart", cat: "health", label: "Сердце / пульс", paths: ["M20.3 5.1a5.2 5.2 0 0 0-7.4 0L12 6l-.9-.9a5.2 5.2 0 1 0-7.4 7.4L12 20.9l8.3-8.4a5.2 5.2 0 0 0 0-7.4z", "M4.5 12.4h3.2l1.4-2.6 2 5.2 1.7-3.6 1.1 1h3.6"] },
  { id: "apple", cat: "health", label: "Яблоко / питание", paths: ["M12 7.4c-1.2-1.5-3-2-4.6-1.1C5.3 7.4 4.4 10 5.3 13c.9 3 3.1 5.6 4.7 6.4 1.1.5 2.9.5 4 0 1.6-.8 3.8-3.4 4.7-6.4.9-3 0-5.6-2.1-6.7-1.6-.9-3.4-.4-4.6 1.1z", "M12 7.4V5.2", "M12 5.2c.6-1.3 1.8-2 3-1.9-.2 1.4-1.4 2.4-3 1.9z"] },
  { id: "scale", cat: "health", label: "Весы", paths: ["M4 18.5h16", "M6.5 18.5V9.8L12 5l5.5 4.8v8.7", "M12 5V3", "M9.4 12.6a2.8 2.8 0 0 1 5.2 0", "M12 12.6l1.7-1.2"] },
  { id: "thermometer", cat: "health", label: "Термометр / медицина", paths: ["M14.5 14.2V5.4a2.4 2.4 0 0 0-4.8 0v8.8a4 4 0 1 0 4.8 0z", "M12.1 9v6.6", "M17.8 6.4h3", "M17.8 9.6h2"] },
  { id: "eyes", cat: "health", label: "Глаза / отдых", paths: ["M2.5 12S5.8 6.8 12 6.8 21.5 12 21.5 12 18.2 17.2 12 17.2 2.5 12 2.5 12z", "M12 14.6a2.6 2.6 0 1 0 0-5.2 2.6 2.6 0 0 0 0 5.2z", "M12 17.2v3.2"] },
  { id: "posture", cat: "health", label: "Осанка / спина", paths: ["M7.2 4.2h9.6v7.2H7.2z", "M6 11.4h12v4.8H6z", "M8.4 17.8h7.2v2.4H8.4z", "M9.6 7h4.8", "M9.6 9.4h3.2"] },
  { id: "breathing", cat: "health", label: "Дыхание", paths: ["M12 4.2c3.2 0 5.8 2.6 5.8 5.8", "M12 19.8c-3.2 0-5.8-2.6-5.8-5.8", "M7.2 12a4.8 4.8 0 0 1 9.6 0", "M12 8.4v2.2", "M12 16.4v-2.2"] },
  { id: "no_sugar", cat: "health", label: "Без сахара", paths: ["M12 12.6a3.8 3.8 0 1 0 0-7.6 3.8 3.8 0 0 0 0 7.6z", "M8.4 11l7.2-4.4", "M4 20l4.4-4.4", "M8.4 15.6l2 2", "M15.6 18.6h4.4M18.8 16.6v4"] },

  /* ---------- Спорт и движение (10) ---------- */
  { id: "sport", cat: "sport", label: "Гантель", paths: ["M4 9v6", "M20 9v6", "M7 7v10", "M17 7v10", "M7 12h10"] },
  { id: "run", cat: "sport", label: "Бег", paths: ["M3 16.4h17.8v2.2H3z", "M4.2 16.4c1-3.8 3-5.9 5.8-5.9 1.9 0 3 1.5 4.8 2.4 1.9.9 4.5.9 6.4.7v2.8z", "M5.6 12.3l3.1-2.7", "M9.6 13.7h4.2", "M2.2 8.4h3.7M2.2 11h2.5"] },
  { id: "walk", cat: "sport", label: "Ходьба / шаги", paths: ["M7 4.6c1.4 1.4 1.7 3.2 1.1 5.4-.5 1.7-1.6 2.7-2.7 2.2-1-.4-1.2-2-.6-3.7.5-1.6 1.3-3.1 2.2-3.9z", "M16.8 11.4c1.4 1.4 1.7 3.2 1.1 5.4-.5 1.7-1.6 2.7-2.7 2.2-1-.4-1.2-2-.6-3.7.5-1.6 1.3-3.1 2.2-3.9z", "M6 18.6h5", "M14 7h5"] },
  { id: "bike", cat: "sport", label: "Велосипед", paths: ["M6 18a3 3 0 1 0 0-6 3 3 0 0 0 0 6z", "M18 18a3 3 0 1 0 0-6 3 3 0 0 0 0 6z", "M6 15l4-6h5l3 6", "M9 9h6", "M12.6 5.6h2.8"] },
  { id: "stretch", cat: "sport", label: "Растяжка / йога", paths: ["M12 20c-4.2 0-7.5-2.2-8.3-5.1 2.5-.4 4.8.4 6.5 2.1", "M12 20c4.2 0 7.5-2.2 8.3-5.1-2.5-.4-4.8.4-6.5 2.1", "M12 17c-2.8-1.1-4.2-3.4-3.9-6 2.2.4 3.5 1.8 3.9 3.7", "M12 17c2.8-1.1 4.2-3.4 3.9-6-2.2.4-3.5 1.8-3.9 3.7", "M12 14.4c-1.5-1.8-1.7-4.2-.4-6.2 1.9 1.4 2.4 3.8.4 6.2z"] },
  { id: "swim", cat: "sport", label: "Плавание", paths: ["M3 10.5c1.8-1.5 3.6-1.5 5.4 0s3.6 1.5 5.4 0 3.6-1.5 5.4 0", "M3 15c1.8-1.5 3.6-1.5 5.4 0s3.6 1.5 5.4 0 3.6-1.5 5.4 0", "M3 19.5c1.8-1.5 3.6-1.5 5.4 0s3.6 1.5 5.4 0 3.6-1.5 5.4 0", "M17.5 4.2a2.3 2.3 0 1 0 0 4.6 2.3 2.3 0 0 0 0-4.6z"] },
  { id: "pushup", cat: "sport", label: "Отжимания / планка", paths: ["M3 15.2h18", "M5 18.8h14", "M7 15.2V9.4h10v5.8", "M9.2 11.8h5.6"] },
  { id: "jumprope", cat: "sport", label: "Скакалка", paths: ["M6 8.4v7.2a6 6 0 0 0 12 0V8.4", "M6 8.4a1.6 1.6 0 1 0 0-3.2 1.6 1.6 0 0 0 0 3.2z", "M18 8.4a1.6 1.6 0 1 0 0-3.2 1.6 1.6 0 0 0 0 3.2z", "M10.6 4.6h2.8"] },
  { id: "hike", cat: "sport", label: "Горы / поход", paths: ["M2.6 19.4l5.8-9.4 3.4 5.2 2.4-3.4 6.6 7.6z", "M8.4 10l1.8 2.8", "M15.6 6.4l1.2 1.8 1.8.4-1.4 1.4", "M12 19.4l2-3.2"] },
  { id: "workout_timer", cat: "sport", label: "Таймер тренировки", paths: ["M12 21a8 8 0 1 0 0-16 8 8 0 0 0 0 16z", "M12 9v4.4l2.8 1.8", "M9.4 2.6h5.2", "M18.4 6.4l1.6-1.6"] },

  /* ---------- Ум и учёба (12) ---------- */
  { id: "book", cat: "mind", label: "Книга", paths: ["M4 5a2 2 0 0 1 2-2h12v18H6a2 2 0 0 1-2-2z", "M8 3v18", "M11 7h5", "M11 11h5"] },
  { id: "headphones", cat: "mind", label: "Наушники / аудио", paths: ["M4 14v-2a8 8 0 0 1 16 0v2", "M4 14h2.6a1 1 0 0 1 1 1v3.4a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1z", "M20 14h-2.6a1 1 0 0 0-1 1v3.4a1 1 0 0 0 1 1H19a1 1 0 0 0 1-1z", "M19.4 18.4c0 1.6-2 2.8-4.4 2.8"] },
  { id: "language", cat: "mind", label: "Языки A/Я", paths: ["M4 6h9", "M8 4v2c0 4-2 7-4 8", "M6 12c1 2 3 4 5 5", "M13 20l4-10 4 10", "M14.5 17h5"] },
  { id: "journal", cat: "mind", label: "Письмо / дневник", paths: ["M6 3h12v18H6z", "M9 8h6", "M9 12h6", "M9 16h4", "M4.4 6h1.6v12H4.4z"] },
  { id: "math", cat: "mind", label: "Математика ∑", paths: ["M17.4 5H7.6l5 7-5 7h9.8", "M7.6 5v2.4", "M7.6 19v-2.4", "M17.4 5v2.4"] },
  { id: "code", cat: "mind", label: "Код </>", paths: ["M9 8l-4 4 4 4", "M15 8l4 4-4 4", "M13.4 5.6l-2.8 12.8"] },
  { id: "chess", cat: "mind", label: "Шахматы / логика", paths: ["M8 20h8v-2.4l-1.2-1.2h-5.6L8 17.6z", "M9.4 16.4l1-5.2h3.2l1 5.2", "M10 11.2a2.4 2.4 0 0 1 4 0", "M10.6 5.4h2.8", "M12 5.4V3.6"] },
  { id: "news", cat: "mind", label: "Глобус / новости", paths: ["M4 5h13v14H4z", "M17 9h3v8a2 2 0 0 1-2 2", "M7 9h6", "M7 13h6", "M7 17h4"] },
  { id: "idea", cat: "mind", label: "Лампочка / идея", paths: ["M9.4 17.4h5.2", "M10 20.4h4", "M12 3.4a5.6 5.6 0 0 0-3.2 10.2v1.4h6.4v-1.4A5.6 5.6 0 0 0 12 3.4z", "M12 8v3"] },
  { id: "diploma", cat: "mind", label: "Диплом / курс", paths: ["M5 4h14v10H5z", "M8 7.6h8", "M8 10.6h5", "M9.4 14l-1.4 6 4-2.2 4 2.2-1.4-6"] },
  { id: "microphone", cat: "mind", label: "Микрофон / речь", paths: ["M12 3.4a2.6 2.6 0 0 1 2.6 2.6v5a2.6 2.6 0 0 1-5.2 0V6a2.6 2.6 0 0 1 2.6-2.6z", "M5.6 11.4a6.4 6.4 0 0 0 12.8 0", "M12 17.8v2.8", "M8.6 20.6h6.8"] },
  { id: "srs_cards", cat: "mind", label: "Карточки SRS", paths: ["M7 5h12v12H7z", "M5 8H3v12h12v-2", "M10 9h6", "M10 12.6h4"] },

  /* ---------- Дом и быт (10) ---------- */
  { id: "broom", cat: "home", label: "Швабра / мыть пол", paths: ["M14 4l6 6", "M17 7l-9 9", "M8 16l-3 3 1 1 3-3", "M6 18l-1 3 3-1", "M11.6 15.6l-1.6-1.6"] },
  { id: "vacuum", cat: "home", label: "Пылесос / уборка", paths: ["M4.5 20h7", "M8 20v-3.4h5.6a3.8 3.8 0 0 0 0-7.6H9.8", "M9.8 9V6.2h3", "M15.6 16.6c2.6 0 2-4.4 4.8-4.4", "M6.4 11.4h1.2"] },
  { id: "laundry", cat: "home", label: "Стирка", paths: ["M5 3.4h14v17.2H5z", "M5 8h14", "M12 18a4 4 0 1 0 0-8 4 4 0 0 0 0 8z", "M12 15.4a1.4 1.4 0 1 0 0-2.8 1.4 1.4 0 0 0 0 2.8z", "M8.4 5.4h.01M11.4 5.4h.01"] },
  { id: "dishes", cat: "home", label: "Посуда", paths: ["M3.4 12.4h9.2a4.6 4.6 0 0 1-9.2 0z", "M3.4 12.4V9.6h9.2v2.8", "M16 3.6v16.8", "M16 3.6c2 2 2.6 4.6 2.6 8.4", "M19.4 20.4V11"] },
  { id: "cooking", cat: "home", label: "Готовка / сковорода", paths: ["M3.4 11.4h13a6 6 0 0 1-6 6h-1a6 6 0 0 1-6-6z", "M16.4 12.4h3.6", "M8 6.4V4.2", "M11.4 6.4V3.6", "M14.8 6.4V4.6"] },
  { id: "plant", cat: "home", label: "Полив растений", paths: ["M12 21V9", "M12 9c0-4 3-6 6-6 0 4-2 6-6 6z", "M12 13c0-3-2-5-5-5 0 3 2 5 5 5z", "M8.4 21h7.2"] },
  { id: "bed", cat: "home", label: "Заправка кровати", paths: ["M3 18v-6a3 3 0 0 1 3-3h12a3 3 0 0 1 3 3v6", "M3 18h18", "M7 9V6h10v3", "M6 12.4h5.2a1.6 1.6 0 0 1 0 3.2H6z"] },
  { id: "trash", cat: "home", label: "Вынос мусора", paths: ["M5 7h14", "M9.4 7V4.6h5.2V7", "M6.4 7l1 13h9.2l1-13", "M10 10.6v6", "M14 10.6v6"] },
  { id: "repair", cat: "home", label: "Ремонт / инструмент", paths: ["M14.4 3.6l6 6-2.4 2.4-6-6z", "M12 7.6L3.4 16.2l4.4 4.4 8.6-8.6", "M9.4 6.4l2.2 2.2", "M6.4 16.2l1.4 1.4"] },
  { id: "pet", cat: "home", label: "Питомец", paths: ["M12 12.4c-3 0-5 2.2-5 4.6 0 1.8 1.6 3 3.4 2.6 1.1-.2 2.1-.2 3.2 0 1.8.4 3.4-.8 3.4-2.6 0-2.4-2-4.6-5-4.6z", "M7.4 9.4a1.8 1.8 0 1 0 0-3.6 1.8 1.8 0 0 0 0 3.6z", "M16.6 9.4a1.8 1.8 0 1 0 0-3.6 1.8 1.8 0 0 0 0 3.6z", "M12 8.4a1.9 1.9 0 1 0 0-3.8 1.9 1.9 0 0 0 0 3.8z"] },

  /* ---------- Уход за собой (8) ---------- */
  { id: "razor", cat: "selfcare", label: "Бритва", paths: ["M4 20l6-6", "M14 4l6 6-8 8-6-6z", "M11 7l6 6", "M6 17l1 1"] },
  { id: "shower", cat: "selfcare", label: "Душ", paths: ["M3.5 8.6h13.2", "M5.2 8.6V6a3 3 0 0 1 3-3h2.2", "M6.4 12v2.4M9.4 12v3.8M12.4 12v2.4M15.4 12v3.8", "M7.6 18.6v1M14.6 18.6v1"] },
  { id: "teeth", cat: "selfcare", label: "Зубная щётка", paths: ["M6 4h12v6a6 6 0 0 1-12 0z", "M9 16v4", "M15 16v4", "M8.4 7.4h7.2"] },
  { id: "face_cream", cat: "selfcare", label: "Крем / уход за лицом", paths: ["M8 8.4h8v11.2a1.4 1.4 0 0 1-1.4 1.4H9.4A1.4 1.4 0 0 1 8 19.6z", "M9.6 8.4V6a2.4 2.4 0 0 1 4.8 0v2.4", "M10.4 12.4h3.2", "M10.4 15.6h3.2"] },
  { id: "perfume", cat: "selfcare", label: "Духи / флакон", paths: ["M8.4 9h7.2v10.4a1.6 1.6 0 0 1-1.6 1.6h-4a1.6 1.6 0 0 1-1.6-1.6z", "M10.4 9V6.4h3.2V9", "M12 3.4h.01", "M17 4.4c1.4.6 2 1.8 1.6 3.2"] },
  { id: "comb", cat: "selfcare", label: "Расчёска", paths: ["M4 19.4L17.6 5.8a2.2 2.2 0 0 1 3.1 3.1L7.1 22.5", "M7.6 15.8l3.1 3.1", "M10.7 12.7l3.1 3.1", "M13.8 9.6l3.1 3.1", "M16.9 6.5l3.1 3.1"] },
  { id: "sun", cat: "selfcare", label: "Солнце / витамин D", paths: ["M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z", "M12 2v2M12 20v2", "M4 12H2M22 12h-2", "M5 5l1.5 1.5M17.5 17.5L19 19", "M19 5l-1.5 1.5M6.5 17.5L5 19"] },
  { id: "massage", cat: "selfcare", label: "Массаж / спа", paths: ["M4 15.4c0-3.4 2.6-6 6-6h4c3.4 0 6 2.6 6 6", "M4 15.4h16", "M8.4 9.4a2.4 2.4 0 1 0 0-4.8 2.4 2.4 0 0 0 0 4.8z", "M15.6 9.4a2.4 2.4 0 1 0 0-4.8 2.4 2.4 0 0 0 0 4.8z"] },

  /* ---------- Ритм и фокус (10) ---------- */
  { id: "coffee", cat: "rhythm", label: "Кофе", paths: ["M4 8h12v6a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5z", "M16 9h2a2 2 0 0 1 0 4h-2", "M4 21h14", "M8 4.4c-.6.8-.6 1.6 0 2.4", "M12 3.6c-.6.8-.6 1.6 0 2.4"] },
  { id: "tea", cat: "rhythm", label: "Чай", paths: ["M5 9h11v6a4 4 0 0 1-4 4H9a4 4 0 0 1-4-4z", "M16 10h2.4a2 2 0 0 1 0 4H16", "M5 21h12", "M8.4 5.4c-.8.8-.8 1.8 0 2.6", "M12 4.4c-.8.8-.8 1.8 0 2.6"] },
  { id: "alarm", cat: "rhythm", label: "Будильник / подъём", paths: ["M12 21a8 8 0 1 0 0-16 8 8 0 0 0 0 16z", "M12 9v4.4l3 1.8", "M4.6 5.4L7 3M19.4 5.4L17 3", "M8 22l-1.4 1.6M16 22l1.4 1.6", "M12 5V3.4"] },
  { id: "meditation", cat: "rhythm", label: "Медитация / лотос", paths: ["M12 6a2 2 0 1 0 0-4 2 2 0 0 0 0 4z", "M4 20c2-4 5-6 8-6s6 2 8 6", "M8 12l4-3 4 3", "M9.4 20c.8-2.2 1.6-3.4 2.6-4.2 1 .8 1.8 2 2.6 4.2"] },
  { id: "phone_detox", cat: "rhythm", label: "Телефон / детокс", paths: ["M7.4 3h9.2v18H7.4z", "M10.4 5.6h3.2", "M11.4 18.4h1.2", "M3 3l18 18"] },
  { id: "checklist", cat: "rhythm", label: "Чек-лист / план", paths: ["M4 5h16v15H4z", "M7.4 9.4l1.6 1.6 2.6-2.6", "M7.4 14.6l1.6 1.6 2.6-2.6", "M13.4 10h4.2", "M13.4 15.2h4.2"] },
  { id: "focus", cat: "rhythm", label: "Фокус / помодоро", paths: ["M7 3h10v18H7z", "M11 18h2", "M10 8.4h4", "M10 12h4"] },
  { id: "fresh_air", cat: "rhythm", label: "Прогулка на воздухе", paths: ["M12 3.4a6.6 6.6 0 0 1 6.6 6.6c0 4-2.6 6.4-2.6 9.4H8c0-3-2.6-5.4-2.6-9.4A6.6 6.6 0 0 1 12 3.4z", "M9.4 19.4h5.2", "M12 8.4v4.6", "M9.8 11l2.2 2 2.2-2"] },
  { id: "gratitude", cat: "rhythm", label: "Благодарность", paths: ["M12 20.4c-4.4-2.8-7.2-5.2-7.2-8.4a3.8 3.8 0 0 1 7.2-1.8 3.8 3.8 0 0 1 7.2 1.8c0 3.2-2.8 5.6-7.2 8.4z", "M9 9.4c.4-.8 1.2-1.2 2-1.2", "M15.4 8.6c.6.2 1 .6 1.2 1.2"] },
  { id: "evening_ritual", cat: "rhythm", label: "Вечерний ритуал", paths: ["M20.5 14.5A8.5 8.5 0 0 1 9.5 3.5a8.6 8.6 0 1 0 11 11z", "M4 19.4h6", "M5.6 21.4h3.6", "M17 3.4v2.4", "M15.8 4.6h2.4"] },

  /* ---------- Финансы, люди и хобби (12) ---------- */
  { id: "money", cat: "life", label: "Кошелёк / расходы", paths: ["M3 7h18v10H3z", "M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z", "M3 7l2-3h11l2 3", "M17.4 12h.01"] },
  { id: "piggy_bank", cat: "life", label: "Копилка", paths: ["M4.4 12.4a6 6 0 0 1 6-6h3.2a6 6 0 0 1 6 6v2a3 3 0 0 1-3 3H7.4a3 3 0 0 1-3-3z", "M8.4 9.2a2.4 2.4 0 0 1 4.8 0", "M17.4 16.4v2.2M7.4 16.4v2.2", "M4.4 12.4H2.6", "M19.6 11.4l1.4-1.4"] },
  { id: "call_family", cat: "life", label: "Звонок близким", paths: ["M5 4h3.4l1.6 4-2 1.4a12 12 0 0 0 6 6l1.4-2 4 1.6V19a2 2 0 0 1-2 2A15 15 0 0 1 3 6a2 2 0 0 1 2-2z", "M15 4.4c2 .8 3.2 2 4 4", "M16.4 2.6c2.6 1 4.4 2.8 5.4 5.4"] },
  { id: "gift", cat: "life", label: "Подарок / забота", paths: ["M3.4 9.4h17.2v11.2H3.4z", "M3.4 9.4V6h17.2v3.4", "M12 6v14.6", "M12 6C10.8 3.6 9 3 7.6 3.8 6.2 4.6 6.4 6 12 6z", "M12 6c1.2-2.4 3-3 4.4-2.2C17.8 4.6 17.6 6 12 6z"] },
  { id: "music", cat: "life", label: "Музыка / нота", paths: ["M9 18a3 3 0 1 0 0-6 3 3 0 0 0 0 6z", "M12 15V4l8-2v11", "M20 13a3 3 0 1 0 0-6 3 3 0 0 0 0 6z"] },
  { id: "guitar", cat: "life", label: "Гитара / инструмент", paths: ["M14.4 3.6l6 6", "M17.4 6.6l-3 3", "M12 9.4a4.6 4.6 0 1 0 6 6l-6-6z", "M8.4 13.4l-5 5 2.2 2.2 5-5", "M10.4 15.4l-2 2"] },
  { id: "cinema", cat: "life", label: "Кино / камера", paths: ["M3 6h18v12H3z", "M3 10h18", "M7.4 6v4M12 6v4M16.6 6v4", "M8 14.4l4 2-4 2z", "M16 15.4h2.6"] },
  { id: "camera", cat: "life", label: "Фотоаппарат", paths: ["M4 8h3.4l1.6-2.4h6L16.6 8H20v11H4z", "M12 16.4a3.4 3.4 0 1 0 0-6.8 3.4 3.4 0 0 0 0 6.8z", "M17.4 10.6h.01"] },
  { id: "palette", cat: "life", label: "Палитра / рисование", paths: ["M12 3.4a8.6 8.6 0 1 0 0 17.2c1.6 0 2.4-1 2-2.4-.4-1.4.2-2.4 1.8-2.4h2.2a2.6 2.6 0 0 0 2.6-2.6c0-5.4-4.4-9.8-8.6-9.8z", "M8 8.4h.01", "M6.4 12.4h.01", "M10 16h.01", "M15.4 7.6h.01"] },
  { id: "suitcase", cat: "life", label: "Путешествие / чемодан", paths: ["M4 8h16v11H4z", "M9 8V5.4h6V8", "M9.4 12v4", "M14.6 12v4", "M4 12h16"] },
  { id: "flame", cat: "life", label: "Свеча / огонь", paths: ["M12 3s5 5 5 9a5 5 0 0 1-10 0c0-2 1-3 2-4 0 2 1 3 2 3 0-3 1-6 1-8z", "M9.4 21h5.2", "M10.4 17.6h3.2"] },
  { id: "target", cat: "life", label: "Цель", paths: ["M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z", "M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8z", "M12 13h.01", "M12 3v3", "M12 18v3"] }
]);

export const HABIT_ICON_IDS = Object.freeze(HABIT_ICONS_DATA.map(icon => icon.id));
export const HABIT_ICON_COUNT = HABIT_ICON_IDS.length;
export const HABIT_ICON_PATHS = Object.freeze(Object.fromEntries(HABIT_ICONS_DATA.map(icon => [icon.id, Object.freeze([...icon.paths])])));
export const HABIT_ICON_LABELS = Object.freeze(Object.fromEntries(HABIT_ICONS_DATA.map(icon => [icon.id, icon.label])));
export const HABIT_ICON_CATEGORY_OF = Object.freeze(Object.fromEntries(HABIT_ICONS_DATA.map(icon => [icon.id, icon.cat])));

/* Прежние 28 ID из v4.4 — обратная совместимость обязательна: старые привычки
   не должны потерять иконку при обновлении. */
export const HABIT_ICON_LEGACY_IDS = Object.freeze([
  "book", "water", "sport", "pill", "broom", "sleep", "coffee", "razor",
  "news", "meditation", "walk", "language", "money", "vitamins", "sun", "music",
  "code", "shower", "teeth", "plant", "bike", "stretch", "journal", "focus",
  "bed", "heart", "flame", "target"
]);

export function habitIconsByCategory(categoryId) {
  if (!categoryId || categoryId === "all") return HABIT_ICON_IDS;
  return HABIT_ICONS_DATA.filter(icon => icon.cat === categoryId).map(icon => icon.id);
}

/* Поиск по русскому названию: «пол» найдёт швабру, «кофе» — кофе и кафе-кружку. */
export function searchHabitIcons(query, categoryId = "all") {
  const pool = habitIconsByCategory(categoryId);
  const needle = String(query || "").trim().toLowerCase();
  if (!needle) return pool;
  return pool.filter(id => HABIT_ICON_LABELS[id].toLowerCase().includes(needle));
}

export function isValidHabitIcon(id) {
  return Object.prototype.hasOwnProperty.call(HABIT_ICON_PATHS, id);
}


/* v5.9 (FIX-06): умный подбор иконки по названию и миграция устаревших/неизвестных ID. Никаких «◎» по умолчанию. */
const ICON_KEYWORDS = Object.freeze([
  ["vacuum", ["пылесос", "пропылесос"]], ["broom", ["подмет", "метл", "швабр", "полы", "пол ", "уборк", "убрат", "убери"]],
  ["laundry", ["стирк", "постира", "бельё", "белье"]], ["dishes", ["посуд", "помыть тарел"]], ["cooking", ["готов", "приготов", "ужин", "обед", "завтрак"]],
  ["plant", ["цвет", "растен", "полить"]], ["bed", ["заправ", "кровать", "постел"]], ["trash", ["мусор"]], ["repair", ["ремонт", "починить"]], ["pet", ["собак", "кошк", "питом", "гулять с"]],
  ["water", ["вод", "стакан"]], ["pill", ["таблет", "лекарств"]], ["vitamins", ["витамин"]], ["sleep", ["сон", "спать", "лечь"]], ["no_sugar", ["сахар", "сладк"]], ["apple", ["фрукт", "овощ", "питани"]],
  ["run", ["бег", "пробеж"]], ["walk", ["прогулк", "шаги", "пешком", "гулять"]], ["bike", ["велос"]], ["stretch", ["раст", "зарядк", "йог"]], ["swim", ["плава", "бассейн"]], ["pushup", ["отжим", "турник", "зал", "тренировк", "силов"]],
  ["book", ["чита", "книг"]], ["headphones", ["слуша", "аудио", "подкаст"]], ["language", ["английск", "язык", "слов"]], ["journal", ["дневник", "записать", "запись"]], ["code", ["код", "програм"]], ["math", ["матем"]], ["chess", ["шахмат"]],
  ["meditation", ["медит"]], ["coffee", ["кофе"]], ["tea", ["чай"]], ["alarm", ["подъём", "подъем", "проснуть", "будильник"]], ["shower", ["душ"]], ["teeth", ["зуб", "чистить зубы"]], ["razor", ["бритьё", "бритье", "побрить"]], ["face_cream", ["крем", "уход"]],
  ["money", ["деньги", "бюджет", "расход", "накоп"]], ["call_family", ["позвонить", "звонок", "родител", "семь"]], ["music", ["музык", "пианино"]], ["guitar", ["гитар"]], ["camera", ["фото"]], ["checklist", ["план", "список", "дела"]], ["focus", ["фокус", "работ"]]
]);
export const HABIT_ICON_FALLBACK = "checklist";
export function suggestHabitIcon(name) {
  const text = ` ${String(name || "").toLowerCase()} `;
  if (text.trim().length < 2) return "";
  for (const [id, words] of ICON_KEYWORDS) if (words.some(word => text.includes(word))) return id;
  return "";
}
const LEGACY_ICON_ALIASES = Object.freeze({ mop: "broom", clean: "broom", cleaning: "broom", vacuum_cleaner: "vacuum", dumbbell: "workout_timer", gym: "pushup", read: "book", reading: "book", drink: "water", glass: "water", moon: "sleep", bell: "alarm", star: "flame", circle: "target", dot: "target" });
/* Любой ID → реальный ID из каталога из 74. Для пустых/неизвестных — подбор по названию, иначе «Список дел». */
export function resolveHabitIcon(icon, name = "") {
  if (isValidHabitIcon(icon) && icon !== "target") return icon;
  const alias = LEGACY_ICON_ALIASES[icon];
  if (alias && isValidHabitIcon(alias)) return alias;
  const guessed = suggestHabitIcon(name);
  if (guessed && isValidHabitIcon(guessed)) return guessed;
  return isValidHabitIcon(icon) ? icon : HABIT_ICON_FALLBACK;
}


