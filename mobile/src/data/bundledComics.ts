import type { ImageSourcePropType } from 'react-native';
import type {
  ChapterDetail,
  Comic,
  GlossaryEntry,
  LanguageOption,
  LocalModelItem,
} from '../api/types';
import { LocalImages } from '../theme/assets';

export const BUNDLED_PAGE_ASSETS: Record<string, ImageSourcePropType> = {
  'asset:magic-1-1': require('../../assets/images/comics/magic-and-languages_ch1_p1.png'),
  'asset:magic-1-2': require('../../assets/images/comics/magic-and-languages_ch1_p2.png'),
  'asset:magic-2-1': require('../../assets/images/comics/magic-and-languages_ch2_p1.png'),
  'asset:sakura-1-1': require('../../assets/images/comics/sakura-daydream_ch1_p1.png'),
  'asset:mint-1-1': require('../../assets/images/comics/mint-cat-bookshop_ch1_p1.png'),
  'asset:starlight-1-1': require('../../assets/images/comics/starlight-hoodie-club_ch1_p1.png'),
  'asset:hero-magic': LocalImages.heroMagicLanguages,
  'asset:hero-phone': LocalImages.heroReaderPhone,
  'asset:mint-cat': LocalImages.mascotMintCat,
  'asset:pastel-clouds': LocalImages.bgPastelClouds,
  'asset:bear-girl': LocalImages.avatarBearGirl,
  'asset:pink-halftone': LocalImages.bgPinkHalftone,
};

export interface BundledBubble {
  id: string;
  text: string;
  bbox: { x: number; y: number; w: number; h: number };
  speaker_hint?: string;
}

export const BUNDLED_LANGUAGES: LanguageOption[] = [
  { code: 'auto', name: 'Auto Detect', native: 'Auto' },
  { code: 'en', name: 'English', native: 'English' },
  { code: 'hi', name: 'Hindi', native: 'हिन्दी' },
  { code: 'as', name: 'Assamese', native: 'অসমীয়া' },
  { code: 'bn', name: 'Bengali', native: 'বাংলা' },
  { code: 'ja', name: 'Japanese', native: '日本語' },
  { code: 'ko', name: 'Korean', native: '한국어' },
  { code: 'zh', name: 'Chinese', native: '中文' },
  { code: 'es', name: 'Spanish', native: 'Español' },
  { code: 'fr', name: 'French', native: 'Français' },
  { code: 'de', name: 'German', native: 'Deutsch' },
  { code: 'pt', name: 'Portuguese', native: 'Português' },
  { code: 'id', name: 'Indonesian', native: 'Bahasa Indonesia' },
  { code: 'th', name: 'Thai', native: 'ไทย' },
  { code: 'vi', name: 'Vietnamese', native: 'Tiếng Việt' },
];

export const BUNDLED_COMICS: Comic[] = [
  {
    id: 'comic-magic-languages',
    slug: 'magic-and-languages',
    title: 'Magic & Languages',
    authors: 'Hana Sora & KawaiiToon Studio',
    comic_type: 'Manga',
    genres: ['Fantasy', 'Comedy', 'Slice of Life', 'School'],
    synopsis:
      'When Miku discovers a glowing pastel grimoire in the school library, every speech bubble around her magically transforms across Japanese, Korean, French, and English!',
    status: 'Ongoing',
    original_language: 'ja',
    cover_url: 'asset:hero-magic',
    banner_url: 'asset:hero-magic',
    rating: 4.9,
    views: 48200,
    is_featured: true,
    is_public: true,
    allow_shared_cache: true,
    chapter_count: 2,
    updated_label: '12m ago',
    bookmarked: false,
    glossary_version: 1,
    chapters: [
      { id: 'ch-magic-2', chapter_number: 2, title: 'Chapter 2: Secret Library Club', page_count: 1, is_released: true },
      { id: 'ch-magic-1', chapter_number: 1, title: 'Chapter 1: The Glowing Grimoire', page_count: 2, is_released: true },
    ],
  },
  {
    id: 'comic-sakura-daydream',
    slug: 'sakura-daydream',
    title: 'Sakura Daydream',
    authors: 'Min-ji Park',
    comic_type: 'Manhwa',
    genres: ['Romance', 'School', 'Drama', '4-Koma'],
    synopsis:
      'Every spring beneath the sakura trees, two shy comic club members trade sketchbook panels instead of speaking aloud — until their drawings start predicting tomorrow.',
    status: 'Ongoing',
    original_language: 'ko',
    cover_url: 'asset:hero-phone',
    banner_url: 'asset:hero-phone',
    rating: 4.8,
    views: 35900,
    is_featured: true,
    is_public: true,
    allow_shared_cache: true,
    chapter_count: 1,
    updated_label: '48m ago',
    bookmarked: false,
    glossary_version: 1,
    chapters: [
      { id: 'ch-sakura-1', chapter_number: 1, title: 'Chapter 1: Cherry Blossom Notes', page_count: 1, is_released: true },
    ],
  },
  {
    id: 'comic-mint-cat',
    slug: 'mint-cat-bookshop',
    title: 'The Mint Cat Bookshop',
    authors: 'Lin Mei',
    comic_type: 'Manhua',
    genres: ['Fantasy', 'Slice of Life', 'Adventure', 'Comedy'],
    synopsis:
      'On a rainy alley corner hides a tiny bookshop run by a wise mint cat. Every guest who opens a dusty volume wakes up inside the comic panel of their own wish.',
    status: 'Ongoing',
    original_language: 'zh',
    cover_url: 'asset:mint-cat',
    banner_url: 'asset:pastel-clouds',
    rating: 4.9,
    views: 29400,
    is_featured: false,
    is_public: true,
    allow_shared_cache: true,
    chapter_count: 1,
    updated_label: '2h ago',
    bookmarked: false,
    glossary_version: 1,
    chapters: [
      { id: 'ch-mint-1', chapter_number: 1, title: 'Chapter 1: Rainy Day Opening', page_count: 1, is_released: true },
    ],
  },
  {
    id: 'comic-starlight-club',
    slug: 'starlight-hoodie-club',
    title: 'Starlight Hoodie Club',
    authors: 'Riko Tan',
    comic_type: 'Manga',
    genres: ['4-Koma', 'Comedy', 'Adventure', 'Action'],
    synopsis:
      'Four pastel-hoodie friends build a late-night scanlation club powered by snacks, stickers, and a curious baby-blue translation bot named Pip.',
    status: 'Completed',
    original_language: 'ja',
    cover_url: 'asset:bear-girl',
    banner_url: 'asset:pink-halftone',
    rating: 4.7,
    views: 19800,
    is_featured: false,
    is_public: true,
    allow_shared_cache: true,
    chapter_count: 1,
    updated_label: '1d ago',
    bookmarked: false,
    glossary_version: 1,
    chapters: [
      { id: 'ch-starlight-1', chapter_number: 1, title: 'Chapter 1: Hello, Pip!', page_count: 1, is_released: true },
    ],
  },
];

export const BUNDLED_CHAPTERS: Record<string, ChapterDetail> = {
  'ch-magic-1': {
    id: 'ch-magic-1',
    comic_id: 'comic-magic-languages',
    comic_title: 'Magic & Languages',
    original_language: 'ja',
    chapter_number: 1,
    title: 'Chapter 1: The Glowing Grimoire',
    next_chapter_id: 'ch-magic-2',
    pages: [
      { id: 'p-magic-1-1', page_number: 1, image_url: 'asset:magic-1-1', width: 800, height: 1160, image_hash: 'bundled-m11' },
      { id: 'p-magic-1-2', page_number: 2, image_url: 'asset:magic-1-2', width: 800, height: 1160, image_hash: 'bundled-m12' },
    ],
  },
  'ch-magic-2': {
    id: 'ch-magic-2',
    comic_id: 'comic-magic-languages',
    comic_title: 'Magic & Languages',
    original_language: 'ja',
    chapter_number: 2,
    title: 'Chapter 2: Secret Library Club',
    prev_chapter_id: 'ch-magic-1',
    pages: [
      { id: 'p-magic-2-1', page_number: 1, image_url: 'asset:magic-2-1', width: 800, height: 1160, image_hash: 'bundled-m21' },
    ],
  },
  'ch-sakura-1': {
    id: 'ch-sakura-1',
    comic_id: 'comic-sakura-daydream',
    comic_title: 'Sakura Daydream',
    original_language: 'ko',
    chapter_number: 1,
    title: 'Chapter 1: Cherry Blossom Notes',
    pages: [
      { id: 'p-sakura-1-1', page_number: 1, image_url: 'asset:sakura-1-1', width: 800, height: 1160, image_hash: 'bundled-s11' },
    ],
  },
  'ch-mint-1': {
    id: 'ch-mint-1',
    comic_id: 'comic-mint-cat',
    comic_title: 'The Mint Cat Bookshop',
    original_language: 'zh',
    chapter_number: 1,
    title: 'Chapter 1: Rainy Day Opening',
    pages: [
      { id: 'p-mint-1-1', page_number: 1, image_url: 'asset:mint-1-1', width: 800, height: 1160, image_hash: 'bundled-c11' },
    ],
  },
  'ch-starlight-1': {
    id: 'ch-starlight-1',
    comic_id: 'comic-starlight-club',
    comic_title: 'Starlight Hoodie Club',
    original_language: 'ja',
    chapter_number: 1,
    title: 'Chapter 1: Hello, Pip!',
    pages: [
      { id: 'p-starlight-1-1', page_number: 1, image_url: 'asset:starlight-1-1', width: 800, height: 1160, image_hash: 'bundled-h11' },
    ],
  },
};

export const BUNDLED_PAGE_BUBBLES: Record<string, BundledBubble[]> = {
  'p-magic-1-1': [
    { id: 'bubble_1', text: 'こんにちは！ この本すごい！', bbox: { x: 464, y: 62, w: 270, h: 100 }, speaker_hint: 'Miku' },
    { id: 'bubble_2', text: '待ってよ先輩、 文字が光ってる！', bbox: { x: 66, y: 406, w: 276, h: 100 }, speaker_hint: 'Miku' },
    { id: 'bubble_3', text: '魔法の辞典だ！ 読めるかな？', bbox: { x: 450, y: 612, w: 280, h: 102 }, speaker_hint: 'Sora' },
  ],
  'p-magic-1-2': [
    { id: 'bubble_1', text: 'わあ！全部 英語になった！', bbox: { x: 70, y: 70, w: 260, h: 98 }, speaker_hint: 'Miku' },
    { id: 'bubble_2', text: 'これで世界のみんなと 話せるね！', bbox: { x: 446, y: 614, w: 288, h: 102 }, speaker_hint: 'Yuna' },
  ],
  'p-magic-2-1': [
    { id: 'bubble_1', text: 'ここは秘密の 図書室だよ。', bbox: { x: 470, y: 68, w: 260, h: 96 }, speaker_hint: 'Aoi' },
    { id: 'bubble_2', text: '翻訳ロボットに まかせてね！', bbox: { x: 72, y: 620, w: 270, h: 100 }, speaker_hint: 'Pip' },
  ],
  'p-sakura-1-1': [
    { id: 'bubble_1', text: '안녕하세요! 오늘 만화 봤어?', bbox: { x: 66, y: 66, w: 270, h: 100 }, speaker_hint: 'Hana' },
    { id: 'bubble_2', text: '정말 예쁘다! 같이 읽자!', bbox: { x: 460, y: 612, w: 268, h: 100 }, speaker_hint: 'Minsu' },
  ],
  'p-mint-1-1': [
    { id: 'bubble_1', text: '欢迎光临！ 想看哪一本？', bbox: { x: 462, y: 66, w: 270, h: 98 }, speaker_hint: 'Minty' },
    { id: 'bubble_2', text: '太好了！ 这本书真温暖。', bbox: { x: 70, y: 616, w: 274, h: 98 }, speaker_hint: 'Mei' },
  ],
  'p-starlight-1-1': [
    { id: 'bubble_1', text: '今日も翻訳 がんばろう！', bbox: { x: 466, y: 68, w: 260, h: 96 }, speaker_hint: 'Haru' },
    { id: 'bubble_2', text: 'キャッシュのおかげで すごく速いよ！', bbox: { x: 66, y: 616, w: 284, h: 100 }, speaker_hint: 'Pip' },
  ],
};

export const DEFAULT_GLOSSARIES: Record<string, GlossaryEntry[]> = {
  'comic-magic-languages': [
    { id: 'gl-1', comic_id: 'comic-magic-languages', original_term: 'ミク', translated_term: 'Miku', term_type: 'character', description: 'Energetic protagonist who loves languages.', version: 1 },
    { id: 'gl-2', comic_id: 'comic-magic-languages', original_term: '魔法の辞典', translated_term: 'Grimoire of Tongues', term_type: 'term', description: 'The glowing pastel spellbook.', version: 1 },
    { id: 'gl-3', comic_id: 'comic-magic-languages', original_term: '先輩', translated_term: 'senpai', term_type: 'honorific', description: 'Keep Japanese honorific for warmth.', version: 1 },
  ],
  'comic-sakura-daydream': [
    { id: 'gl-4', comic_id: 'comic-sakura-daydream', original_term: '하나', translated_term: 'Hana', term_type: 'character', description: 'Soft-spoken manga illustrator.', version: 1 },
    { id: 'gl-5', comic_id: 'comic-sakura-daydream', original_term: '민수 오빠', translated_term: 'Minsu-oppa', term_type: 'honorific', description: 'Senior club president.', version: 1 },
  ],
  'comic-mint-cat': [
    { id: 'gl-6', comic_id: 'comic-mint-cat', original_term: '薄荷猫', translated_term: 'Minty', term_type: 'character', description: 'Owner of the magical bookshop.', version: 1 },
  ],
  'comic-starlight-club': [
    { id: 'gl-7', comic_id: 'comic-starlight-club', original_term: 'ピップ', translated_term: 'Pip', term_type: 'character', description: 'Tiny blue reading robot mascot.', version: 1 },
  ],
};

export const BUNDLED_LOCAL_MODELS: LocalModelItem[] = [
  { id: 'paddleocr-multilingual', name: 'PaddleOCR (JP/KR/ZH/EN)', model_type: 'ocr', engine: 'paddleocr', source_language: 'auto', target_language: 'text', size_mb: 190, required_storage_mb: 420, description: 'High-accuracy comic text detection & OCR for optional server mode.', install_command: 'pip install paddleocr paddlepaddle', status: 'not_installed', progress: 0 },
  { id: 'argos-ja-en', name: 'Argos Translate: JA → EN', model_type: 'translation', engine: 'argostranslate', source_language: 'ja', target_language: 'en', size_mb: 115, required_storage_mb: 240, description: 'Offline Japanese to English neural translation on your backend server.', install_command: 'pip install argostranslate', status: 'not_installed', progress: 0 },
  { id: 'argos-ko-en', name: 'Argos Translate: KO → EN', model_type: 'translation', engine: 'argostranslate', source_language: 'ko', target_language: 'en', size_mb: 110, required_storage_mb: 230, description: 'Offline Korean to English translation for manhwa dialogue.', install_command: 'pip install argostranslate', status: 'not_installed', progress: 0 },
  { id: 'argos-zh-en', name: 'Argos Translate: ZH → EN', model_type: 'translation', engine: 'argostranslate', source_language: 'zh', target_language: 'en', size_mb: 108, required_storage_mb: 225, description: 'Offline Chinese to English translation for manhua dialogue.', install_command: 'pip install argostranslate', status: 'not_installed', progress: 0 },
  { id: 'opus-mt-en-hi', name: 'OPUS-MT: EN → HI (Hindi)', model_type: 'translation', engine: 'opus_mt', source_language: 'en', target_language: 'hi', size_mb: 295, required_storage_mb: 650, description: 'Helsinki-NLP offline English to Hindi model.', install_command: 'pip install transformers sentencepiece torch', status: 'not_installed', progress: 0 },
];
