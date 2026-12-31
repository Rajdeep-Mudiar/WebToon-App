/** Bundled kawaii design assets copied from the project's images/ directory. */

export const LocalImages = {
  appIconCat: require('../../assets/images/app_icon_cat.png'),
  logoHeartBook: require('../../assets/images/logo_heart_book.png'),
  logoSparkleBook: require('../../assets/images/logo_sparkle_book.png'),
  heroMagicLanguages: require('../../assets/images/hero_magic_languages.png'),
  heroReaderPhone: require('../../assets/images/hero_reader_phone.png'),
  mascotAiRobot: require('../../assets/images/mascot_ai_robot.png'),
  mascotMintCat: require('../../assets/images/mascot_mint_cat.png'),
  iconBookStack: require('../../assets/images/icon_book_stack.png'),
  bgPastelClouds: require('../../assets/images/bg_pastel_clouds.png'),
  bgPinkHalftone: require('../../assets/images/bg_pink_halftone.png'),
  bgCloudPattern: require('../../assets/images/bg_cloud_pattern.png'),
  avatarBearGirl: require('../../assets/images/avatar_bear_girl.png'),
  avatarStarBoy: require('../../assets/images/avatar_star_boy.png'),
  avatarFairyGirl: require('../../assets/images/avatar_fairy_girl.png'),
  avatarLavenderGirl: require('../../assets/images/avatar_lavender_girl.png'),
  coverCozyManga: require('../../assets/images/cover_cozy_manga.png'),
  coverPolaroidPop: require('../../assets/images/cover_polaroid_pop.png'),
} as const;

export const AVATAR_OPTIONS = [
  { key: 'avatar_lavender_girl.png', label: 'Miku', source: LocalImages.avatarLavenderGirl },
  { key: 'avatar_bear_girl.png', label: 'Hana', source: LocalImages.avatarBearGirl },
  { key: 'avatar_star_boy.png', label: 'Haru', source: LocalImages.avatarStarBoy },
  { key: 'avatar_fairy_girl.png', label: 'Aoi', source: LocalImages.avatarFairyGirl },
] as const;

export function getAvatarSource(key?: string) {
  const match = AVATAR_OPTIONS.find((a) => a.key === key);
  return match ? match.source : LocalImages.avatarLavenderGirl;
}
