export type AppThemeId =
  | 'midnight'
  | 'nebula'
  | 'tokyo-night'
  | 'dracula'
  | 'catppuccin'
  | 'monokai'
  | 'nord'
  | 'gruvbox'
  | 'rose-velvet'
  | 'light-paper'
  | 'sakura-blush'
  | 'lavender-atelier';

export type CanvasSurfaceMode = 'auto' | 'black' | 'paper';

export interface CanvasSurfaceColors {
  bg: string;
  minorGrid: string;
  majorGrid: string;
  axis: string;
  gridText: string;
  isLightPaper: boolean;
}

export interface AppThemeDef {
  id: AppThemeId;
  nameEn: string;
  nameTr: string;
  family: 'Studio Dark' | 'Developer Classic' | 'Studio Atelier' | 'Studio Light';
  isLightUi?: boolean;
  taglineEn: string;
  taglineTr: string;
  /** Preview swatch hexes [deepBg, panelBg, accent, canvasBg] */
  swatches: [string, string, string, string];
  /**
   * Layer-Safe CAD Canvas palette:
   * Deliberately kept ultra-dark & low-saturation (<15% sat) so CMOS layers
   * (Red Poly, Green N-Diff, Amber P-Diff, Blue M1, Purple M2, Cyan M3, White Contacts)
   * maintain >7:1 contrast and NEVER blend into the theme background!
   */
  canvas: CanvasSurfaceColors;
}

export const EEENHUB_SUITE_THEME_KEY = 'eeenhub-suite-theme-v1';
export const THEME_STORAGE_KEY = 'vlsi-studio-theme-v1';
export const CANVAS_MODE_STORAGE_KEY = 'vlsi-studio-canvas-mode-v1';

export const APP_THEMES: AppThemeDef[] = [
  {
    id: 'midnight',
    nameEn: 'Graphite Workstation',
    nameTr: 'Grafit İş İstasyonu (Varsayılan)',
    family: 'Studio Dark',
    taglineEn: 'Neutral carbon-graphite EDA chrome so physical CMOS mask layers stand out cleanly',
    taglineTr: 'Fiziksel CMOS katmanlarını öne çıkaran nötr grafit EDA iş istasyonu paleti',
    swatches: ['#111214', '#18191c', '#38bdf8', '#101114'],
    canvas: {
      bg: '#101114',
      minorGrid: '#191b20',
      majorGrid: '#24272e',
      axis: '#3a3e47',
      gridText: '#717682',
      isLightPaper: false,
    },
  },
  {
    id: 'nebula',
    nameEn: 'Cosmic Nebula',
    nameTr: 'Kozmik Nebula',
    family: 'Studio Dark',
    taglineEn: 'Cosmic deep-space indigo chrome with luminous cyan-violet highlights',
    taglineTr: 'Uzay derinliğinde indigo paneller ve parlak camgöbeği-mor vurgular',
    swatches: ['#070718', '#11122a', '#22d3ee', '#070812'],
    canvas: {
      bg: '#070812',
      minorGrid: '#14162c',
      majorGrid: '#1e2240',
      axis: '#39406b',
      gridText: '#7c86b8',
      isLightPaper: false,
    },
  },
  {
    id: 'tokyo-night',
    nameEn: 'Tokyo Night',
    nameTr: 'Tokyo Night',
    family: 'Developer Classic',
    taglineEn: 'Beloved VS Code neon night theme with crisp cornflower blue accents',
    taglineTr: 'Ünlü VS Code gece teması ve keskin mavi vurgular',
    swatches: ['#16161e', '#1a1b26', '#7aa2f7', '#0d0f17'],
    canvas: {
      bg: '#0d0f17',
      minorGrid: '#171b2b',
      majorGrid: '#22283e',
      axis: '#3b4261',
      gridText: '#6f7ba8',
      isLightPaper: false,
    },
  },
  {
    id: 'dracula',
    nameEn: 'Dracula',
    nameTr: 'Dracula',
    family: 'Developer Classic',
    taglineEn: 'Iconic dark purple-charcoal IDE palette with neutral layer-safe canvas',
    taglineTr: 'Efsanevi Dracula koyu IDE paleti + katman dostu nötr tuval',
    swatches: ['#191a24', '#282a36', '#bd93f9', '#111219'],
    canvas: {
      bg: '#111219',
      minorGrid: '#1c1d28',
      majorGrid: '#282a3a',
      axis: '#44475a',
      gridText: '#7982a9',
      isLightPaper: false,
    },
  },
  {
    id: 'catppuccin',
    nameEn: 'Catppuccin Mocha',
    nameTr: 'Catppuccin Mocha',
    family: 'Developer Classic',
    taglineEn: 'Soothing pastel-accented mocha dark surfaces crafted for long sessions',
    taglineTr: 'Uzun çalışma seansları için yumuşak pastel vurgulu mocha koyu tema',
    swatches: ['#11111b', '#1e1e2e', '#89b4fa', '#0c0c14'],
    canvas: {
      bg: '#0c0c14',
      minorGrid: '#181825',
      majorGrid: '#262638',
      axis: '#45475a',
      gridText: '#7f849c',
      isLightPaper: false,
    },
  },
  {
    id: 'monokai',
    nameEn: 'Monokai Pro',
    nameTr: 'Monokai Pro',
    family: 'Developer Classic',
    taglineEn: 'Warm charcoal studio chrome with signature golden highlights',
    taglineTr: 'Sıcak kömür grisi stüdyo arayüzü ve klasik altın vurgular',
    swatches: ['#19181a', '#2d2a2e', '#ffd866', '#131214'],
    canvas: {
      bg: '#131214',
      minorGrid: '#211f23',
      majorGrid: '#312e33',
      axis: '#4d4850',
      gridText: '#8b848e',
      isLightPaper: false,
    },
  },
  {
    id: 'nord',
    nameEn: 'Nord Arctic',
    nameTr: 'Nord Arktik',
    family: 'Developer Classic',
    taglineEn: 'Calm Scandinavian polar-night slate & frost cyan tones',
    taglineTr: 'Sakin İskandinav kutup gecesi grisi ve buz mavisi tonlar',
    swatches: ['#20252f', '#2e3440', '#88c0d0', '#141820'],
    canvas: {
      bg: '#141820',
      minorGrid: '#1f2531',
      majorGrid: '#2d3545',
      axis: '#4c566a',
      gridText: '#818fa8',
      isLightPaper: false,
    },
  },
  {
    id: 'gruvbox',
    nameEn: 'Gruvbox Dark',
    nameTr: 'Gruvbox Koyu',
    family: 'Developer Classic',
    taglineEn: 'Retro warm espresso workstation theme with amber-gold highlights',
    taglineTr: 'Retro sıcak kahve-kömür iş istasyonu teması ve kehribar vurgular',
    swatches: ['#1d2021', '#282828', '#fabd2f', '#131414'],
    canvas: {
      bg: '#131414',
      minorGrid: '#212221',
      majorGrid: '#32302f',
      axis: '#504945',
      gridText: '#928374',
      isLightPaper: false,
    },
  },
  {
    id: 'rose-velvet',
    nameEn: 'Rosé Velvet',
    nameTr: 'Gül Kadife (Koyu)',
    family: 'Studio Atelier',
    taglineEn: 'Velvety dark plum-rose studio chrome with warm blush highlights',
    taglineTr: 'Kadifemsi koyu mürdüm-gül stüdyo arayüzü ve sıcak pembe vurgular',
    swatches: ['#17111a', '#241a29', '#f472b6', '#100c13'],
    canvas: {
      bg: '#100c13',
      minorGrid: '#1e1624',
      majorGrid: '#2d2136',
      axis: '#4c385c',
      gridText: '#967aa8',
      isLightPaper: false,
    },
  },
  {
    id: 'light-paper',
    nameEn: 'Industrial Paper (Light)',
    nameTr: 'Aydınlık Stüdyo Kağıdı (Açık)',
    family: 'Studio Light',
    isLightUi: true,
    taglineEn: 'Crisp daylight drafting paper UI ideal for bright classrooms & projectors',
    taglineTr: 'Aydınlık sınıflar ve projektörler için net açık kağıt arayüzü',
    swatches: ['#f1f5f9', '#ffffff', '#0284c7', '#f4f6fa'],
    canvas: {
      bg: '#f4f6fa',
      minorGrid: '#e3e8f0',
      majorGrid: '#cbd5e1',
      axis: '#64748b',
      gridText: '#475569',
      isLightPaper: true,
    },
  },
  {
    id: 'sakura-blush',
    nameEn: 'Sakura Blush',
    nameTr: 'Sakura Pembe (Açık)',
    family: 'Studio Atelier',
    isLightUi: true,
    taglineEn: 'Airy cherry-blossom porcelain workspace with crisp rose-berry accents',
    taglineTr: 'Ferah kiraz çiçeği porselen arayüz ve net ahududu-gül vurgular',
    swatches: ['#fdf2f8', '#ffffff', '#db2777', '#fcf6f9'],
    canvas: {
      bg: '#fcf6f9',
      minorGrid: '#f3dfe9',
      majorGrid: '#e4c3d5',
      axis: '#9d6b86',
      gridText: '#7a4f67',
      isLightPaper: true,
    },
  },
  {
    id: 'lavender-atelier',
    nameEn: 'Lavender Atelier',
    nameTr: 'Lavanta Atölye (Açık)',
    family: 'Studio Atelier',
    isLightUi: true,
    taglineEn: 'Soft wisteria-lavender porcelain drafting desk with iris highlights',
    taglineTr: 'Yumuşak lavanta porselen çizim masası ve menekşe vurgular',
    swatches: ['#f5f3ff', '#ffffff', '#7c3aed', '#f8f6fe'],
    canvas: {
      bg: '#f8f6fe',
      minorGrid: '#e8e2f8',
      majorGrid: '#d3c8ef',
      axis: '#7c6fa3',
      gridText: '#5e5285',
      isLightPaper: true,
    },
  },
];

export function isLightTheme(themeId: AppThemeId): boolean {
  return Boolean(APP_THEMES.find((t) => t.id === themeId)?.isLightUi);
}

export const PURE_BLACK_CANVAS: CanvasSurfaceColors = {
  bg: '#000000',
  minorGrid: '#11161f',
  majorGrid: '#1e2532',
  axis: '#3b475c',
  gridText: '#7a879d',
  isLightPaper: false,
};

export const LIGHT_PAPER_CANVAS: CanvasSurfaceColors = {
  bg: '#f4f6fa',
  minorGrid: '#e3e8f0',
  majorGrid: '#cbd5e1',
  axis: '#64748b',
  gridText: '#475569',
  isLightPaper: true,
};

export function resolveCanvasColors(
  themeId: AppThemeId,
  canvasMode: CanvasSurfaceMode
): CanvasSurfaceColors {
  if (canvasMode === 'black') return PURE_BLACK_CANVAS;
  if (canvasMode === 'paper') return LIGHT_PAPER_CANVAS;
  const t = APP_THEMES.find((x) => x.id === themeId) ?? APP_THEMES[0];
  return t.canvas;
}
