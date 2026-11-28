export type AppThemeId =
  | 'midnight'
  | 'nebula'
  | 'tokyo-night'
  | 'dracula'
  | 'catppuccin'
  | 'monokai'
  | 'nord'
  | 'gruvbox'
  | 'light-paper';

export type CanvasSurfaceMode = 'auto' | 'black' | 'paper';

export interface CanvasSurfaceColors {
  outerBg: string;
  domainBg: string;
  grid: string;
  border: string;
  isLightPaper: boolean;
}

export interface AppThemeDef {
  id: AppThemeId;
  nameEn: string;
  nameTr: string;
  family: 'Studio Dark' | 'Developer Classic' | 'Light Studio';
  taglineEn: string;
  taglineTr: string;
  /** Preview swatch hexes [deepBg, panelBg, accent, canvasBg] */
  swatches: [string, string, string, string];
  isLightUi: boolean;
  /**
   * Layer-Safe EM Canvas palette:
   * Neutral, low-saturation background so Maxwell wavefields (RdBu/Turbo/Inferno)
   * and RF materials (Copper, FR-4, Rogers, Silicon, Ports) preserve exact scientific contrast!
   */
  canvas: CanvasSurfaceColors;
}

export const EM_THEME_STORAGE_KEY = 'eeenhub-suite-theme-v1';
export const VLSI_THEME_FALLBACK_KEY = 'vlsi-studio-theme-v1';
export const EM_CANVAS_MODE_KEY = 'em-studio-canvas-mode-v1';

export const APP_THEMES: AppThemeDef[] = [
  {
    id: 'midnight',
    nameEn: 'Midnight Obsidian',
    nameTr: 'Gece Obsidyen (Varsayılan)',
    family: 'Studio Dark',
    taglineEn: 'Signature deep obsidian slate & electric sky accents',
    taglineTr: 'İmza derin koyu arduvaz ve elektrik mavisi vurgular',
    swatches: ['#020617', '#0f172a', '#38bdf8', '#090d16'],
    isLightUi: false,
    canvas: {
      outerBg: '#070b14',
      domainBg: '#0c1222',
      grid: 'rgba(148, 163, 184, 0.11)',
      border: '#334155',
      isLightPaper: false,
    },
  },
  {
    id: 'dracula',
    nameEn: 'Dracula',
    nameTr: 'Dracula',
    family: 'Developer Classic',
    taglineEn: 'Iconic dark purple-charcoal IDE palette with neutral layer-safe EM canvas',
    taglineTr: 'Efsanevi Dracula koyu IDE paleti + alan-güvenli nötr EM tuvali',
    swatches: ['#191a24', '#282a36', '#bd93f9', '#111219'],
    isLightUi: false,
    canvas: {
      outerBg: '#13141c',
      domainBg: '#111219',
      grid: 'rgba(189, 147, 249, 0.10)',
      border: '#44475a',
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
    isLightUi: false,
    canvas: {
      outerBg: '#11121a',
      domainBg: '#0d0f17',
      grid: 'rgba(122, 162, 247, 0.11)',
      border: '#3b4261',
      isLightPaper: false,
    },
  },
  {
    id: 'catppuccin',
    nameEn: 'Catppuccin Mocha',
    nameTr: 'Catppuccin Mocha',
    family: 'Developer Classic',
    taglineEn: 'Soothing pastel-accented mocha dark surfaces crafted for long lab sessions',
    taglineTr: 'Uzun lab seansları için yumuşak pastel vurgulu mocha koyu tema',
    swatches: ['#11111b', '#1e1e2e', '#89b4fa', '#0c0c14'],
    isLightUi: false,
    canvas: {
      outerBg: '#0e0e18',
      domainBg: '#0c0c14',
      grid: 'rgba(137, 180, 250, 0.10)',
      border: '#45475a',
      isLightPaper: false,
    },
  },
  {
    id: 'monokai',
    nameEn: 'Monokai Classic',
    nameTr: 'Monokai Klasik',
    family: 'Developer Classic',
    taglineEn: 'Warm charcoal studio chrome with signature golden highlights',
    taglineTr: 'Sıcak kömür grisi stüdyo arayüzü ve klasik altın vurgular',
    swatches: ['#19181a', '#2d2a2e', '#ffd866', '#131214'],
    isLightUi: false,
    canvas: {
      outerBg: '#141316',
      domainBg: '#121114',
      grid: 'rgba(255, 216, 102, 0.09)',
      border: '#4d4850',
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
    isLightUi: false,
    canvas: {
      outerBg: '#181c25',
      domainBg: '#141820',
      grid: 'rgba(136, 192, 208, 0.11)',
      border: '#4c566a',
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
    isLightUi: false,
    canvas: {
      outerBg: '#161819',
      domainBg: '#131414',
      grid: 'rgba(250, 189, 47, 0.09)',
      border: '#504945',
      isLightPaper: false,
    },
  },
  {
    id: 'nebula',
    nameEn: 'Cosmic Nebula',
    nameTr: 'Kozmik Nebula',
    family: 'Studio Dark',
    taglineEn: 'Deep-space indigo chrome with luminous cyan-violet highlights',
    taglineTr: 'Uzay derinliğinde indigo paneller ve parlak camgöbeği-mor vurgular',
    swatches: ['#070718', '#11122a', '#22d3ee', '#070812'],
    isLightUi: false,
    canvas: {
      outerBg: '#070714',
      domainBg: '#070812',
      grid: 'rgba(34, 211, 238, 0.10)',
      border: '#39406b',
      isLightPaper: false,
    },
  },
  {
    id: 'light-paper',
    nameEn: 'Industrial Paper (Light)',
    nameTr: 'Aydınlık Laboratuvar (Açık)',
    family: 'Light Studio',
    taglineEn: 'Crisp high-contrast daylight workstation ideal for projectors & lecture halls',
    taglineTr: 'Projeksiyon ve amfi sunumları için yüksek kontrastlı aydınlık çalışma ortamı',
    swatches: ['#eef2f6', '#ffffff', '#0284c7', '#f8fafc'],
    isLightUi: true,
    canvas: {
      outerBg: '#eef2f6',
      domainBg: '#ffffff',
      grid: 'rgba(15, 23, 42, 0.08)',
      border: '#94a3b8',
      isLightPaper: true,
    },
  },
];

export const PURE_BLACK_CANVAS: CanvasSurfaceColors = {
  outerBg: '#000000',
  domainBg: '#000000',
  grid: 'rgba(148, 163, 184, 0.12)',
  border: '#334155',
  isLightPaper: false,
};

export const LIGHT_PAPER_CANVAS: CanvasSurfaceColors = {
  outerBg: '#eef2f6',
  domainBg: '#ffffff',
  grid: 'rgba(15, 23, 42, 0.08)',
  border: '#94a3b8',
  isLightPaper: true,
};

export function getThemeDef(id: AppThemeId): AppThemeDef {
  return APP_THEMES.find((t) => t.id === id) || APP_THEMES[0];
}

export function resolveEmCanvasColors(
  themeId: AppThemeId,
  canvasMode: CanvasSurfaceMode
): CanvasSurfaceColors {
  if (canvasMode === 'black') return PURE_BLACK_CANVAS;
  if (canvasMode === 'paper') return LIGHT_PAPER_CANVAS;
  return getThemeDef(themeId).canvas;
}
