import { drawCanvasProp, drawFigureFx, drawPictogramFigureToContext, drawRoundedRectPath, drawScenicProp, hexToRgba } from './canvasRenderer';
import { defaultEmotionForPose, getPoseGeometry, poseShouldMirrorOnRight } from './poses';
import { DEVIL_PURPLE, GRAIN_DOTS, STAGE_ACCENT, STAGE_BG_COLOR } from './stageLayout';
import { BeatEmotion, BeatProp, FigureGender, PoseName, VideoFormat } from './types';
import { DATING_APPROACH_RE, GIRL_KEYWORD_RE } from './timeline';

export type ThumbnailVariant =
  | 'spotlight'
  | 'duel'
  | 'poster'
  | 'cinema'
  | 'editorial'
  | 'halo'
  | 'stairs'
  | 'split_vs'
  | 'noir'
  | 'frame';

export const THUMBNAIL_VARIANTS: Array<{ id: ThumbnailVariant; label: string; description: string }> = [
  { id: 'spotlight', label: 'Spotlight', description: 'Groot figuur in gele lichtbundel met krachtige kop' },
  { id: 'duel', label: 'Contrast', description: 'Twee figuren met gele pijl voor spanning of keuze' },
  { id: 'poster', label: 'Poster', description: 'Extra grote titel met dramatische close-up onderaan' },
  { id: 'cinema', label: 'Cinema', description: 'Filmische letterbox-balken met gouden horizon-gloed' },
  { id: 'editorial', label: 'Editorial', description: 'Magazine-indeling met verticale accentbalk' },
  { id: 'halo', label: 'Halo', description: 'Stralend rond tegenlicht achter figuur en symbool' },
  { id: 'stairs', label: 'Trap', description: 'Opklimmende treden met groei- of doorbraakgevoel' },
  { id: 'split_vs', label: 'Split VS', description: 'Sterk twee-kolommen contrast met VS-lijn in het midden' },
  { id: 'noir', label: 'Noir', description: 'Dramatische diagonale lichtbundel in donkere sfeer' },
  { id: 'frame', label: 'Kader', description: 'Strakke dubbele bioscooprand met scherp focuspunt' },
];

export const THUMBNAIL_ACCENTS: Array<{ hex: string; label: string }> = [
  { hex: '#F4E34A', label: 'Geel (standaard)' },
  { hex: '#A855F7', label: 'Paars (duivel / horror)' },
  { hex: '#FFFFFF', label: 'Wit (hoog contrast)' },
];

export type ThumbnailSide = 'left' | 'right';
export type ThumbnailArrowDirection = 'auto' | 'left_to_right' | 'right_to_left' | 'none';
export type ThumbnailGroupTone = 'none' | 'yellow' | 'white';

export interface ThumbnailRenderOptions {
  title: string;
  format: VideoFormat;
  variant?: ThumbnailVariant;
  prop?: BeatProp;
  pose?: PoseName;
  emotion?: BeatEmotion;
  gender?: FigureGender;
  primarySide?: ThumbnailSide;
  showSecondPerson?: boolean;
  secondGender?: FigureGender;
  secondPose?: PoseName;
  secondEmotion?: BeatEmotion;
  secondSide?: ThumbnailSide;
  arrowDirection?: ThumbnailArrowDirection;
  groupTone?: ThumbnailGroupTone;
  accentColor?: string;
  scriptHint?: string;
  characterScale?: number;
  secondCharacterScale?: number;
}

export interface ThumbnailDimensions {
  width: number;
  height: number;
}

export interface ThumbnailDefaults {
  variant: ThumbnailVariant;
  prop: BeatProp;
  pose: PoseName;
  emotion: BeatEmotion;
  gender: FigureGender;
  showSecondPerson: boolean;
  secondGender: FigureGender;
  secondPose: PoseName;
  secondEmotion: BeatEmotion;
}

export interface WrappedThumbnailTitle {
  lines: string[];
  fontSize: number;
  lineHeight: number;
  accentLineIndex: number;
}

/**
 * Exact video frame resolution for the generated standalone thumbnail.
 */
export function getThumbnailDimensions(format: VideoFormat): ThumbnailDimensions {
  return format === '16:9' ? { width: 1920, height: 1080 } : { width: 1080, height: 1920 };
}

/**
 * Sanitizes a video title into a safe downloadable PNG filename.
 */
export function sanitizeThumbnailFilename(title: string, format: VideoFormat): string {
  const base = title
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
  const dim = format === '16:9' ? '16x9' : '9x16';
  return `${base || 'video'}_thumbnail_${dim}.png`;
}

function toThumbnailTitleCase(text: string): string {
  return text
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => {
      // Preserve leading punctuation like "(" or quotes
      const m = /^([^A-Za-z0-9À-ÿ]*)(.*)$/.exec(word);
      const prefix = m ? m[1] : '';
      const rest = m ? m[2] : word;
      if (!rest) return word;
      // Preserve ALL-CAPS acronyms/emphasis words (>=2 letters)
      if (rest.length >= 2 && rest === rest.toUpperCase() && /[A-Z]/.test(rest)) {
        return word;
      }
      return `${prefix}${rest[0].toUpperCase()}${rest.slice(1)}`;
    })
    .join(' ');
}

/**
 * Tightens a full YouTube title into a punchier thumbnail headline so it stays
 * big and readable at mobile sizes without repeating filler words.
 * Example: "Never Ignore This Rule: How to Make People Like you"
 *       -> "Don't Ignore: How To Make People Like You"
 */
export function shortenThumbnailTitle(rawTitle: string): string {
  let clean = rawTitle.replace(/\s+/g, ' ').trim();
  if (!clean) return '';

  const prefixRewrites: Array<[RegExp, string]> = [
    [/^never\s+ignore\s+(?:this|the)\s+(?:rule|sign|trick|secret|tip)\s*:\s*/i, "Don't Ignore: "],
    [/^never\s+make\s+this\s+mistake\s*:\s*/i, 'Avoid This: '],
    [/^stop\s+making\s+this\s+mistake\s*:\s*/i, 'Stop This: '],
    [/^don'?t\s+ignore\s+this\s+(?:rule|sign|trick)\s*:\s*/i, "Don't Ignore: "],
    [/^the\s+real\s+secret\s+(?:to|behind)\s+/i, 'Secret: '],
    [/^here(?:'s|\s+is)\s+(?:the\s+)?(?:real\s+)?(?:reason|secret)\s+(?:why\s+)?/i, 'Why '],
    [/^maak\s+nooit\s+deze\s+fout\s*:\s*/i, 'Stop Deze Fout: '],
    [/^negeer\s+deze\s+regel\s+nooit\s*:\s*/i, 'Negeer Niet: '],
  ];

  for (const [pattern, replacement] of prefixRewrites) {
    if (pattern.test(clean)) {
      clean = clean.replace(pattern, replacement);
      break;
    }
  }

  // If the title is still very long and ends in a parenthetical "(Without ...)", tighten trailing spaces
  clean = clean.replace(/\s*:\s*/g, ': ').replace(/\s+/g, ' ').trim();
  if (clean.length > 52) {
    const parenIdx = clean.indexOf(' (');
    if (parenIdx >= 18) {
      clean = clean.slice(0, parenIdx).trim();
    }
  }

  return toThumbnailTitleCase(clean);
}

/**
 * Infers a fitting standalone thumbnail style, pose, emotion, and yellow icon
 * directly from title and script text (independent of any video beat).
 */
export function inferThumbnailDefaults(title: string, script = ''): ThumbnailDefaults {
  const text = `${title} ${script}`.toLowerCase();

  let prop: BeatProp = 'exclamation';
  let pose: PoseName = 'point';
  let variant: ThumbnailVariant = 'spotlight';

  const isRomanticTopic = GIRL_KEYWORD_RE.test(text) || DATING_APPROACH_RE.test(text);

  if (/(knuffel|kus|zoen|hug|kiss|romant)/.test(text)) {
    variant = 'halo';
  } else if (/(trap|groei|niveau|stairs|climb|level up)/.test(text)) {
    variant = 'stairs';
  } else if (/(vs|tegenover|verschil|conflict|bekvecht|ruzie|argue|fight|punch|stoot)/.test(text)) {
    variant = 'split_vs';
  } else if (/(deur|door|nacht|geheim|stilte|silence|night|shadow)/.test(text)) {
    variant = 'noir';
  } else if (/(hij|zij|partner|relatie|vriend|afstand|negeren|manipul)/.test(text)) {
    variant = 'duel';
  } else if (/(waarheid|nooit|stop|fout|echte reden|let op|pas op|schok)/.test(text)) {
    variant = 'poster';
  } else if (title.trim().split(/\s+/).length >= 9) {
    variant = 'editorial';
  }

  if (/(knuffel|omhelz|hug|embrace)/.test(text)) {
    prop = 'heart';
    pose = 'hug';
  } else if (/(kus|zoen|kiss)/.test(text)) {
    prop = 'heart';
    pose = 'kiss';
  } else if (/(stoot.*gezicht|walk.*punch|punch.*face)/.test(text)) {
    prop = 'fist';
    pose = 'walk_and_punch';
  } else if (/(deur.*dicht|slam.*door)/.test(text)) {
    prop = 'door';
    pose = 'door_slam';
  } else if (/(deur.*open|open.*door|deur)/.test(text)) {
    prop = 'door';
    pose = 'open_door';
  } else if (/(trap|stairs|climb|upstairs)/.test(text)) {
    prop = 'stairs';
    pose = 'climb_stairs';
  } else if (/(sleutel|unlock|key)/.test(text)) {
    prop = 'key';
    pose = 'open_door';
  } else if (/(magneet|magnet|charisma)/.test(text)) {
    prop = 'magnet';
    pose = 'lean_in';
  } else if (/(masker|mask|fake|pretend)/.test(text)) {
    prop = 'mask';
    pose = 'think';
  } else if (/(zandloper|hourglass|patience)/.test(text)) {
    prop = 'hourglass';
    pose = 'check_watch';
  } else if (/(spiegel|mirror)/.test(text)) {
    prop = 'mirror';
    pose = 'think';
  } else if (/(kompas|compass|direction)/.test(text)) {
    prop = 'compass';
    pose = 'point';
  } else if (/(\bmicrofoon\b|\bmic\b|\bvoice\b|\bstem\b)/.test(text)) {
    prop = 'mic';
    pose = 'talk';
  } else if (/(trofee|trophy|winner|kampioen)/.test(text)) {
    prop = 'trophy';
    pose = 'celebrate';
  } else if (/(ketting|chain|stuck|trapped)/.test(text)) {
    prop = 'chain';
    pose = 'sit_think';
  } else if (/(maan|moon|nacht|night|sleep)/.test(text)) {
    prop = 'moon';
    pose = 'sit_think';
  } else if (/(telefoon|phone|text|bericht)/.test(text)) {
    prop = 'phone';
    pose = 'check_watch';
  } else if (/(fluister|whisper)/.test(text)) {
    prop = 'speech';
    pose = 'whisper';
  } else if (/(applaus|clap)/.test(text)) {
    prop = 'star';
    pose = 'clap';
  } else if (/(subscribe|abonneer|abonneren|sub button)/.test(title.toLowerCase())) {
    prop = 'subscribe';
    pose = 'point';
  } else if (/(like button|like[- ]knop|duim omhoog|thumbs? up)/.test(title.toLowerCase())) {
    prop = 'like';
    pose = 'smile';
  } else if (/(saluut|salute|honor)/.test(text)) {
    prop = 'crown';
    pose = 'salute';
  } else if (/(onverantwoord|afval|troep|weggooien|slordig|litter|trash|irresponsible)/.test(text)) {
    prop = 'warning';
    pose = 'litter_trash';
  } else if (/(geen controle|zelfcontrole|impuls|no self[- ]?control|out of control|slaan|sla|vuist|klap|gevecht|fight|punch|brawl)/.test(text)) {
    prop = 'fist';
    pose = 'punch';
  } else if (/(manipul|touwtjes|schuldgevoel|guilt[- ]?trip|controler)/.test(text)) {
    prop = 'chain';
    pose = 'pull_strings';
  } else if (/(opschep|ego|arrogant|hoogmoed|brag|superior)/.test(text)) {
    prop = 'crown';
    pose = 'brag_tall';
  } else if (/(roddel|achter.*rug|gossip|betray)/.test(text)) {
    prop = 'speech';
    pose = 'gossip_whisper';
  } else if (/(boos|woede|furie|ruzie|bekvecht|schreeuw|angry|furious|rage|argue|yell|shout)/.test(text)) {
    prop = 'warning';
    pose = 'shout';
  } else if (/\b(smeek\w*|beg|begs|begging|plead\w*|op de knie\w*)\b/.test(text)) {
    prop = 'broken_heart';
    pose = 'beg';
  } else if (/(verdriet|eenzaam|somber|sad|lonely|depress)/.test(text)) {
    prop = 'moon';
    pose = 'slump_sad';
  } else if (/(verliefd|in love|crush|hartjes)/.test(text)) {
    prop = 'heart';
    pose = 'lean_in';
  } else if (/(breuk|hartzeer|gebroken|afwijz|broken heart|breakup)/.test(text)) {
    prop = 'broken_heart';
    pose = 'facepalm';
  } else if (/(kroon|respect|status|leider|koning|crown|leader)/.test(text)) {
    prop = 'crown';
    pose = 'arms_crossed';
  } else if (/(liefde|hart|gevoel|aantrekk|relatie|attract|romantic|chase|chemistry|dating|love|crush)/.test(text)) {
    prop = 'heart';
    pose = 'lean_in';
  } else if (/(geld|waarde|verdien|rijk|money|price|value|rich)/.test(text)) {
    prop = 'money';
    pose = 'explain';
  } else if (/(rode vlag|red flag|waarschuwing|gevaar|danger)/.test(text)) {
    prop = 'warning';
    pose = 'shield_pose';
  } else if (/(doel|focus|precies|target|goal)/.test(text)) {
    prop = 'target';
    pose = 'point';
  } else if (/(slot|gesloten|verborgen|lock|hidden)/.test(text)) {
    prop = 'lock';
    pose = 'think';
  } else if (/(bliksem|energie|snel|doorbraak|lightning|energy)/.test(text)) {
    prop = 'lightning';
    pose = 'celebrate';
  } else if (/(balans|keuze|eerlijk|vergelijk|balance|scale|choice)/.test(text)) {
    prop = 'scale';
    pose = 'shrug';
  } else if (/(ster|talent|beste|uitblink|star|shine)/.test(text)) {
    prop = 'star';
    pose = 'celebrate';
  } else if (/(brein|psycholog|mindset|gedacht|brain|mind)/.test(text)) {
    prop = 'brain';
    pose = 'think';
  } else if (/(\?|waarom|hoe|wat als|twijfel|vraag|why|how)/.test(text)) {
    prop = 'question';
    pose = 'think';
  } else if (/(geheim|idee|inzicht|truc|slim|secret|tip|ontdek|hack)/.test(text)) {
    prop = 'lightbulb';
    pose = 'explain';
  } else if (/(grens|bescherm|nee zeggen|shield|toxic|narcis)/.test(text)) {
    prop = 'shield';
    pose = 'shield_pose';
  } else if (/(tijd|wacht|minuut|seconde|uur|geduld|clock|wait|time)/.test(text)) {
    prop = 'clock';
    pose = 'think';
  } else if (/(oog|kijk|merk|signaal|lichaamstaal|zie|notice|eye|read)/.test(text)) {
    prop = 'eye';
    pose = 'lean_in';
  } else if (/(zeg|gesprek|antwoord|stilte|praten|zin|say|talk|text)/.test(text)) {
    prop = 'speech';
    pose = 'talk';
  } else if (/(stap|groei|beter|niveau|resultaat|gewoonte|step|habit)/.test(text)) {
    prop = 'steps';
    pose = 'point';
  } else if (/(stop|fout|nooit|mistake|shock|negeer)/.test(text)) {
    prop = 'exclamation';
    pose = 'hands_up';
  }

  const emotion = defaultEmotionForPose(pose);
  const showSecondPerson =
    isRomanticTopic || variant === 'duel' || variant === 'split_vs';
  const gender: FigureGender = isRomanticTopic ? 'boy' : 'neutral';
  const secondGender: FigureGender = isRomanticTopic ? 'girl' : 'neutral';
  const secondPose: PoseName =
    pose === 'hug' || pose === 'kiss'
      ? pose
      : isRomanticTopic
        ? 'hug'
        : pose === 'arms_crossed'
          ? 'point'
          : pose === 'argue'
            ? 'argue'
            : 'listen';
  const secondEmotion = isRomanticTopic ? 'in_love' : defaultEmotionForPose(secondPose);
  return {
    variant,
    prop,
    pose,
    emotion,
    gender,
    showSecondPerson,
    secondGender,
    secondPose,
    secondEmotion,
  };
}

function greedyWrapWords(words: string[], maxChars: number): string[] {
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    if (!cur) {
      cur = w;
    } else if (cur.length + 1 + w.length <= maxChars) {
      cur = `${cur} ${w}`;
    } else {
      lines.push(cur);
      cur = w;
    }
  }
  if (cur) lines.push(cur);
  return lines;
}

/**
 * Wraps the ENTIRE video title without EVER dropping or truncating words with "...".
 * Dynamically scales font size and line count so both punchy 3-word hooks and long
 * multi-sentence titles fit crisply inside the safe headline region above the figure.
 */
export function wrapThumbnailTitle(
  rawTitle: string,
  format: VideoFormat,
  variant: ThumbnailVariant = 'spotlight',
): WrappedThumbnailTitle {
  const clean = rawTitle.replace(/\s+/g, ' ').trim();
  const isVertical = format === '9:16';
  const { width, height } = getThumbnailDimensions(format);

  if (!clean) {
    return {
      lines: [],
      fontSize: isVertical ? 96 : 86,
      lineHeight: isVertical ? 108 : 96,
      accentLineIndex: 0,
    };
  }

  const words = clean.split(' ');
  const isEditorial = variant === 'editorial';
  const safeWidth = width * (isEditorial ? (isVertical ? 0.8 : 0.56) : isVertical ? 0.88 : 0.84);
  const maxBlockHeight = height * (
    isVertical
      ? variant === 'poster' || variant === 'editorial'
        ? 0.36
        : variant === 'cinema'
          ? 0.28
          : 0.32
      : variant === 'poster' || variant === 'editorial'
        ? 0.56
        : 0.36
  );

  const baseMaxFont = isVertical
    ? variant === 'poster'
      ? 110
      : variant === 'editorial'
        ? 94
        : 98
    : variant === 'poster'
      ? 106
      : variant === 'editorial'
        ? 90
        : 92;

  const baseChars = isVertical
    ? variant === 'poster'
      ? 12
      : isEditorial
        ? 15
        : 14
    : variant === 'poster'
      ? 17
      : isEditorial
        ? 19
        : 22;

  // Test candidate wrap widths from bold/punchy up to compact/multi-line and pick the largest readable font
  let bestLines: string[] = [clean];
  let bestFont = 30;
  const maxCharsFloor = Math.max(baseChars, Math.ceil(clean.length / 6));
  const longestWord = words.reduce((m, w) => Math.max(m, w.length), 1);

  for (let chars = Math.max(baseChars, longestWord); chars <= Math.max(maxCharsFloor, 46); chars += 2) {
    const candidateLines = greedyWrapWords(words, chars);
    const longestLen = candidateLines.reduce((m, l) => Math.max(m, l.length), 1);
    const fitW = Math.floor(safeWidth / Math.max(1, longestLen * 0.59));
    const fitH = Math.floor(maxBlockHeight / Math.max(1, candidateLines.length * 1.12));
    const candidateFont = Math.min(baseMaxFont, fitW, fitH);
    if (candidateFont > bestFont || (candidateFont === bestFont && candidateLines.length < bestLines.length)) {
      bestFont = candidateFont;
      bestLines = candidateLines;
    }
  }

  const fontSize = Math.max(30, bestFont);
  const lineHeight = Math.round(fontSize * 1.12);
  const accentLineIndex = bestLines.length >= 2 ? bestLines.length - 1 : 0;

  return { lines: bestLines, fontSize, lineHeight, accentLineIndex };
}

/**
 * Relative luminance WCAG contrast ratio helper (for verifying title legibility at 120px width).
 */
export function computeContrastRatio(hexFg: string, hexBg: string): number {
  const lum = (hex: string): number => {
    const clean = hex.replace('#', '');
    const rgb = [0, 2, 4].map((idx) => {
      const c = parseInt(clean.slice(idx, idx + 2), 16) / 255;
      return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
  };
  const l1 = Math.max(lum(hexFg), lum(hexBg));
  const l2 = Math.min(lum(hexFg), lum(hexBg));
  return Math.round(((l1 + 0.05) / (l2 + 0.05)) * 10) / 10;
}

function drawStaticFigure(
  ctx: CanvasRenderingContext2D,
  pose: PoseName,
  emotion: BeatEmotion,
  x: number,
  y: number,
  scale: number,
  facing: 1 | -1 = 1,
  eyeOffsetOverride?: number,
  localFrame = 22,
  isMain = true,
  gender: FigureGender = 'neutral',
  figureColor?: string,
): void {
  const geo = getPoseGeometry(pose, localFrame);
  const eyeOff = eyeOffsetOverride !== undefined ? eyeOffsetOverride : (geo.eyeOffsetX ?? 0);
  const isPurple = figureColor === DEVIL_PURPLE;
  const isDevilPose = pose === 'devil_scare' || pose === 'devil_taunt' || pose === 'devil_threat';
  const resolvedColor = figureColor ?? (isMain ? (isDevilPose ? DEVIL_PURPLE : STAGE_ACCENT) : '#FFFFFF');
  const glowColor = isMain
    ? (resolvedColor === DEVIL_PURPLE ? 'rgba(168, 85, 247, 0.48)' : 'rgba(244, 227, 74, 0.38)')
    : 'rgba(255, 255, 255, 0.22)';
  drawPictogramFigureToContext(ctx, {
    pose,
    geo,
    emotion,
    accessory: isDevilPose || (isMain && (isPurple || resolvedColor === DEVIL_PURPLE)) ? 'devil' : 'plain',
    x,
    y,
    scale,
    facing,
    eyeOff,
    localFrame,
    isTalking: Boolean(geo.forceTalking),
    eyesClosed: Boolean(geo.eyesClosed),
    isMain,
    color: resolvedColor,
    secondaryColor: '#FFFFFF',
    gender,
    glowColor,
    glowBlur: isMain ? 28 : 16,
  });
}


function drawFilmGrainAndVignette(ctx: CanvasRenderingContext2D, width: number, height: number): void {
  const tileCanvas = document.createElement('canvas');
  tileCanvas.width = 64;
  tileCanvas.height = 64;
  const tileCtx = tileCanvas.getContext('2d');
  if (tileCtx) {
    for (const d of GRAIN_DOTS) {
      tileCtx.fillStyle = d.light ? 'rgba(255, 255, 255, 0.04)' : 'rgba(0, 0, 0, 0.08)';
      tileCtx.fillRect(d.x, d.y, 1.5, 1.5);
    }
    const pat = ctx.createPattern(tileCanvas, 'repeat');
    if (pat) {
      ctx.fillStyle = pat;
      ctx.fillRect(0, 0, width, height);
    }
  }

  ctx.save();
  ctx.translate(width * 0.5, height * 0.5);
  ctx.scale(width * 0.78, height * 0.78);
  const vig = ctx.createRadialGradient(0, 0, 0.48, 0, 0, 1);
  vig.addColorStop(0, 'rgba(0, 0, 0, 0)');
  vig.addColorStop(1, 'rgba(0, 0, 0, 0.76)');
  ctx.fillStyle = vig;
  ctx.fillRect(-1.5, -1.5, 3, 3);
  ctx.restore();
}

function drawPropBadge(
  ctx: CanvasRenderingContext2D,
  prop: BeatProp,
  propX: number,
  propY: number,
  propScale: number,
  ringRadius: number,
  isVertical: boolean,
  accentColor: string = STAGE_ACCENT,
  canvasWidth?: number,
): void {
  if (prop === 'none') return;
  const isButtonPill = prop === 'like' || prop === 'subscribe';
  const effScale = isButtonPill
    ? Math.min(propScale, prop === 'subscribe' ? (isVertical ? 1.85 : 1.95) : (isVertical ? 2.0 : 2.1))
    : propScale;
  let safeX = propX;
  if (canvasWidth && isButtonPill) {
    const halfPillW = (prop === 'subscribe' ? 68 : 50) * effScale;
    const edgeMargin = isVertical ? 40 : 48;
    safeX = Math.max(halfPillW + edgeMargin, Math.min(canvasWidth - halfPillW - edgeMargin, propX));
  }

  if (!isButtonPill) {
    ctx.save();
    ctx.fillStyle = hexToRgba(accentColor, 0.13);
    ctx.strokeStyle = hexToRgba(accentColor, 0.46);
    ctx.lineWidth = isVertical ? 5 : 4;
    ctx.beginPath();
    ctx.arc(safeX, propY, ringRadius, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  drawCanvasProp(ctx, {
    kind: prop,
    x: safeX,
    y: propY,
    scale: effScale,
    opacity: 1,
  }, accentColor);
}

function drawThumbnailGroup(
  ctx: CanvasRenderingContext2D,
  groupTone: ThumbnailGroupTone,
  centerX: number,
  floorY: number,
  baseScale: number,
  facing: 1 | -1,
  isVertical: boolean,
): void {
  if (groupTone === 'none') return;
  const color = groupTone === 'yellow' ? STAGE_ACCENT : '#FFFFFF';
  const offsets = [-1, 0, 1];
  const spread = (isVertical ? 54 : 64) * baseScale;
  const poses: PoseName[] = ['listen', 'idle', 'listen'];
  const emotions: BeatEmotion[] = ['curious', 'tense', 'neutral'];

  offsets.forEach((dir, idx) => {
    const gx = centerX + dir * spread;
    const gy = floorY - (dir === 0 ? (isVertical ? 12 : 9) : 0);
    const gScale = baseScale * (dir === 0 ? 0.94 : 0.86);
    drawStaticFigure(
      ctx,
      poses[idx],
      emotions[idx],
      gx,
      gy,
      gScale,
      facing,
      facing * 3.5,
      22,
      false,
      'neutral',
      color,
    );
  });
}

/**
 * Renders a standalone high-contrast thumbnail in the exact format of the video
 * (1080×1920 for 9:16 or 1920×1080 for 16:9), with the ENTIRE video title rendered clearly.
 */
export function renderCustomThumbnail(
  ctx: CanvasRenderingContext2D,
  options: ThumbnailRenderOptions,
): void {
  const { width, height } = getThumbnailDimensions(options.format);
  const isVertical = options.format === '9:16';
  const inferred = inferThumbnailDefaults(options.title, options.scriptHint ?? '');
  const variant = options.variant ?? inferred.variant;
  const prop = options.prop ?? inferred.prop;
  const pose = options.pose ?? inferred.pose;
  const emotion = options.emotion ?? defaultEmotionForPose(pose);
  const isGirlTopic =
    GIRL_KEYWORD_RE.test(options.title) ||
    DATING_APPROACH_RE.test(options.title) ||
    (options.scriptHint ? GIRL_KEYWORD_RE.test(options.scriptHint) || DATING_APPROACH_RE.test(options.scriptHint) : false);
  const primaryGender: FigureGender = options.gender ?? (isGirlTopic ? 'boy' : inferred.gender);
  const pSide: ThumbnailSide = options.primarySide ?? 'left';
  const showSecond = options.showSecondPerson ?? (variant === 'duel' || variant === 'split_vs' || inferred.showSecondPerson);
  const secondGender: FigureGender = options.secondGender ?? (isGirlTopic ? 'girl' : inferred.secondGender);
  const secondPose: PoseName = options.secondPose ?? inferred.secondPose;
  const secondEmotion: BeatEmotion = options.secondEmotion ?? defaultEmotionForPose(secondPose);
  const sSide: ThumbnailSide = options.secondSide ?? 'right';
  const arrowDirection: ThumbnailArrowDirection = options.arrowDirection ?? 'auto';
  const groupTone = options.groupTone ?? 'none';
  const isPairClose = showSecond && (pose === 'hug' || pose === 'kiss' || secondPose === 'hug' || secondPose === 'kiss');
  const isSideBySideSplit = showSecond && pSide !== sSide;
  const charactersOnlyLeft = pSide === 'left' && (!showSecond || sSide === 'left');
  const charactersOnlyRight = pSide === 'right' && (!showSecond || sSide === 'right');
  const isLandscapeFlippedHeadline = !isVertical && (variant === 'poster' || variant === 'editorial') && charactersOnlyLeft;
  const isLandscapeSplitHeadline = !isVertical && (variant === 'poster' || variant === 'editorial') && isSideBySideSplit;
  const rawAccent = (options.accentColor || STAGE_ACCENT).toUpperCase();
  const accent = rawAccent === '#FFFFFF' ? '#FFFFFF' : (rawAccent === DEVIL_PURPLE ? DEVIL_PURPLE : STAGE_ACCENT);
  const isPurpleAccent = accent === DEVIL_PURPLE;
  const isDevilTheme = isPurpleAccent || pose === 'devil_scare' || pose === 'devil_taunt' || pose === 'devil_threat';
  const primaryColor = isDevilTheme ? DEVIL_PURPLE : STAGE_ACCENT;
  const charScaleA =
    typeof options.characterScale === 'number' && Number.isFinite(options.characterScale)
      ? Math.max(0.55, Math.min(1.75, options.characterScale))
      : 1;
  const charScaleB =
    typeof options.secondCharacterScale === 'number' && Number.isFinite(options.secondCharacterScale)
      ? Math.max(0.55, Math.min(1.75, options.secondCharacterScale))
      : 1;
  const wrapped = wrapThumbnailTitle(options.title, options.format, variant);

  ctx.save();
  ctx.fillStyle = STAGE_BG_COLOR;
  ctx.fillRect(0, 0, width, height);

  // Backdrop by style
  if (variant === 'duel') {
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(width * 0.56, 0);
    ctx.lineTo(width, 0);
    ctx.lineTo(width, height);
    ctx.lineTo(width * 0.44, height);
    ctx.closePath();
    const splitGrad = ctx.createLinearGradient(width * 0.45, 0, width, height);
    splitGrad.addColorStop(0, hexToRgba(accent, 0.14));
    splitGrad.addColorStop(0.55, hexToRgba(accent, 0.06));
    splitGrad.addColorStop(1, 'rgba(7, 8, 12, 0.0)');
    ctx.fillStyle = splitGrad;
    ctx.fill();

    ctx.strokeStyle = hexToRgba(accent, 0.35);
    ctx.lineWidth = isVertical ? 5 : 4;
    ctx.beginPath();
    ctx.moveTo(width * 0.56, 0);
    ctx.lineTo(width * 0.44, height);
    ctx.stroke();
    ctx.restore();
  } else if (variant === 'poster') {
    ctx.save();
    ctx.translate(width * 0.5, isVertical ? height * 0.58 : height * 0.62);
    ctx.scale(width * 0.68, height * 0.48);
    const halo = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    halo.addColorStop(0, hexToRgba(accent, 0.28));
    halo.addColorStop(0.5, hexToRgba(accent, 0.08));
    halo.addColorStop(1, 'rgba(7, 8, 12, 0)');
    ctx.fillStyle = halo;
    ctx.fillRect(-1.5, -1.5, 3, 3);
    ctx.restore();

    ctx.save();
    ctx.strokeStyle = hexToRgba(accent, 0.55);
    ctx.lineWidth = isVertical ? 10 : 8;
    ctx.lineCap = 'square';
    const m = isVertical ? 48 : 44;
    const len = isVertical ? 76 : 64;
    const corners: Array<[number, number, number, number]> = [
      [m, m, 1, 1],
      [width - m, m, -1, 1],
      [m, height - m, 1, -1],
      [width - m, height - m, -1, -1],
    ];
    for (const [cx, cy, dx, dy] of corners) {
      ctx.beginPath();
      ctx.moveTo(cx, cy + dy * len);
      ctx.lineTo(cx, cy);
      ctx.lineTo(cx + dx * len, cy);
      ctx.stroke();
    }
    ctx.restore();
  } else if (variant === 'cinema') {
    ctx.save();
    const horY = isVertical ? height * 0.82 : height * 0.84;
    const horGrad = ctx.createLinearGradient(0, horY - height * 0.48, 0, height);
    horGrad.addColorStop(0, 'rgba(7, 8, 12, 0)');
    horGrad.addColorStop(0.75, hexToRgba(accent, 0.16));
    horGrad.addColorStop(1, hexToRgba(accent, 0.05));
    ctx.fillStyle = horGrad;
    ctx.fillRect(0, 0, width, height);
    ctx.restore();
  } else if (variant === 'editorial') {
    // Crisp magazine vertical accent stripe + subtle soft gradient behind character side
    ctx.save();
    const stripeW = isVertical ? 14 : 16;
    const stripeX = isLandscapeFlippedHeadline
      ? width - width * 0.055 - stripeW
      : isVertical
        ? width * 0.06
        : width * 0.055;
    const stripeTop = isVertical ? height * 0.08 : height * 0.14;
    const stripeH = isVertical || isLandscapeSplitHeadline
      ? Math.min(height * 0.34, wrapped.lines.length * wrapped.lineHeight + 36)
      : height * 0.72;
    ctx.fillStyle = accent;
    drawRoundedRectPath(ctx, stripeX, stripeTop, stripeW, stripeH, 8);
    ctx.fill();

    if (isLandscapeFlippedHeadline) {
      const sideGrad = ctx.createLinearGradient(0, 0, width * 0.55, 0);
      sideGrad.addColorStop(0, hexToRgba(accent, 0.11));
      sideGrad.addColorStop(1, hexToRgba(accent, 0));
      ctx.fillStyle = sideGrad;
      ctx.fillRect(0, 0, width * 0.55, height);
    } else {
      const sideGrad = ctx.createLinearGradient(width * 0.45, 0, width, 0);
      sideGrad.addColorStop(0, hexToRgba(accent, 0));
      sideGrad.addColorStop(1, hexToRgba(accent, 0.11));
      ctx.fillStyle = sideGrad;
      ctx.fillRect(width * 0.45, 0, width * 0.55, height);
    }
    ctx.restore();
  } else if (variant === 'halo') {
    // Concentric radiant circular backdrop behind figure
    const cx = showSecond && pSide !== sSide
      ? isVertical
        ? width * 0.5
        : width * 0.54
      : pSide === 'right'
        ? isVertical
          ? width * 0.66
          : width * 0.68
        : isVertical
          ? width * 0.34
          : width * 0.32;
    const cy = isVertical ? height * 0.66 : height * 0.6;
    ctx.save();
    const radGrad = ctx.createRadialGradient(cx, cy, 40, cx, cy, isVertical ? 540 : 460);
    radGrad.addColorStop(0, hexToRgba(accent, 0.28));
    radGrad.addColorStop(0.55, hexToRgba(accent, 0.09));
    radGrad.addColorStop(1, 'rgba(7, 8, 12, 0)');
    ctx.fillStyle = radGrad;
    ctx.fillRect(0, 0, width, height);

    ctx.strokeStyle = hexToRgba(accent, 0.32);
    ctx.lineWidth = isVertical ? 5 : 4;
    ctx.beginPath();
    ctx.arc(cx, cy, isVertical ? 320 : 285, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = hexToRgba(accent, 0.15);
    ctx.lineWidth = isVertical ? 3 : 2.5;
    ctx.setLineDash([16, 18]);
    ctx.beginPath();
    ctx.arc(cx, cy, isVertical ? 395 : 350, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
  } else if (variant === 'stairs') {
    // Rising geometric stair steps backdrop
    ctx.save();
    ctx.fillStyle = hexToRgba(accent, 0.12);
    ctx.strokeStyle = hexToRgba(accent, 0.55);
    ctx.lineWidth = isVertical ? 6 : 5;
    const stepCount = 5;
    const startY = height * 0.92;
    const stepW = width / stepCount;
    const stepH = isVertical ? 96 : 64;
    ctx.beginPath();
    ctx.moveTo(0, height);
    for (let i = 0; i < stepCount; i++) {
      const sx = i * stepW;
      const sy = startY - i * stepH;
      ctx.lineTo(sx, sy);
      ctx.lineTo(sx + stepW, sy);
    }
    ctx.lineTo(width, height);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  } else if (variant === 'split_vs') {
    ctx.save();
    ctx.fillStyle = hexToRgba(accent, 0.16);
    ctx.fillRect(width * 0.5, 0, width * 0.5, height);
    ctx.strokeStyle = accent;
    ctx.lineWidth = isVertical ? 7 : 6;
    ctx.beginPath();
    ctx.moveTo(width * 0.5, 0);
    ctx.lineTo(width * 0.5, height);
    ctx.stroke();
    ctx.restore();
  } else if (variant === 'noir') {
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(width * 0.08, 0);
    ctx.lineTo(width * 0.36, 0);
    ctx.lineTo(width * 0.98, height);
    ctx.lineTo(width * 0.38, height);
    ctx.closePath();
    const beam = ctx.createLinearGradient(0, 0, width, height);
    beam.addColorStop(0, hexToRgba(accent, 0.24));
    beam.addColorStop(0.65, hexToRgba(accent, 0.1));
    beam.addColorStop(1, 'rgba(7, 8, 12, 0)');
    ctx.fillStyle = beam;
    ctx.fill();
    ctx.restore();
  } else if (variant === 'frame') {
    ctx.save();
    const m = isVertical ? 36 : 30;
    ctx.strokeStyle = hexToRgba(accent, 0.72);
    ctx.lineWidth = isVertical ? 8 : 6;
    drawRoundedRectPath(ctx, m, m, width - m * 2, height - m * 2, 24);
    ctx.stroke();
    ctx.strokeStyle = hexToRgba(accent, 0.28);
    ctx.lineWidth = 2;
    drawRoundedRectPath(ctx, m + 16, m + 16, width - (m + 16) * 2, height - (m + 16) * 2, 16);
    ctx.stroke();
    ctx.restore();
  } else {
    // Spotlight variant
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(width * 0.34, 0);
    ctx.lineTo(width * 0.66, 0);
    ctx.lineTo(width * 0.96, height);
    ctx.lineTo(width * 0.04, height);
    ctx.closePath();
    const beam = ctx.createLinearGradient(0, 0, 0, height);
    beam.addColorStop(0, hexToRgba(accent, 0.09));
    beam.addColorStop(0.55, hexToRgba(accent, 0.16));
    beam.addColorStop(1, hexToRgba(accent, 0.04));
    ctx.fillStyle = beam;
    ctx.fill();
    ctx.restore();
  }

  // Stage floor line (except poster close-up)
  const floorY = isVertical
    ? variant === 'poster'
      ? height * 0.96
      : variant === 'cinema'
        ? height * 0.84
        : height * 0.87
    : variant === 'poster'
      ? height * 0.98
      : variant === 'cinema'
        ? height * 0.85
        : height * 0.89;

  if (variant !== 'poster') {
    const floorGrad = ctx.createLinearGradient(width * 0.08, floorY, width * 0.92, floorY);
    floorGrad.addColorStop(0, hexToRgba(accent, 0));
    floorGrad.addColorStop(0.25, hexToRgba(accent, 0.42));
    floorGrad.addColorStop(0.75, hexToRgba(accent, 0.42));
    floorGrad.addColorStop(1, hexToRgba(accent, 0));
    ctx.fillStyle = floorGrad;
    ctx.fillRect(width * 0.08, floorY, width * 0.84, isVertical ? 4 : 3);
  }

  // Watermark prop circle on poster variant
  if (variant === 'poster' && prop !== 'none') {
    ctx.save();
    ctx.globalAlpha = 0.2;
    drawCanvasProp(ctx, {
      kind: prop,
      x: isVertical ? (pSide === 'right' ? width * 0.34 : width * 0.66) : isLandscapeFlippedHeadline ? width * 0.24 : width * 0.78,
      y: isVertical ? height * 0.58 : height * 0.5,
      scale: isVertical ? 4.4 : 4.2,
      opacity: 1,
    }, accent);
    ctx.restore();
  }

  const soloFigureX = (v: ThumbnailVariant): number => {
    if (pSide === 'right') {
      if (v === 'editorial') return isVertical ? width * 0.68 : width * 0.77;
      if (v === 'poster') return isVertical ? width * 0.66 : width * 0.74;
      if (v === 'halo') return isVertical ? width * 0.66 : width * 0.68;
      return isVertical ? width * 0.66 : width * 0.70;
    }
    if (v === 'editorial') return isVertical ? width * 0.32 : width * 0.25;
    if (v === 'poster') return isVertical ? width * 0.34 : width * 0.26;
    if (v === 'halo') return isVertical ? width * 0.34 : width * 0.32;
    return isVertical ? width * 0.34 : width * 0.30;
  };

  const soloFacing: 1 | -1 = pSide === 'right' ? -1 : 1;

  const oppositePropX = (): number => {
    if (charactersOnlyRight) {
      return isVertical ? width * 0.21 : width * 0.25;
    }
    return isVertical ? width * 0.79 : width * 0.75;
  };

  let renderedArrowPair: { primaryX: number; secondX: number; sameSide: boolean } | null = null;

  // Helper to draw a coordinated two-person pair honoring primarySide & secondSide
  const drawPairOnStage = (
    centerX: number,
    baseY: number,
    scaleVal: number,
    spreadPx: number,
  ): void => {
    const close = pose === 'hug' || pose === 'kiss' || secondPose === 'hug' || secondPose === 'kiss';
    const isPunch = pose === 'punch' || pose === 'walk_and_punch';
    const avgScaleMult = (charScaleA + charScaleB) * 0.5;
    const sameSide = pSide === sSide;
    const effSpread = close
      ? (isVertical ? (sameSide ? 66 : 76) : sameSide ? 58 : 66) * Math.max(0.85, Math.min(1.25, avgScaleMult))
      : isPunch
        ? sameSide
          ? (isVertical ? 105 : 118)
          : (isVertical ? 168 : 175)
        : sameSide
          ? (isVertical ? 102 : 115)
          : isVertical
            ? spreadPx
            : Math.max(spreadPx, width * 0.19);

    let primaryX: number;
    let secondX: number;
    if (sameSide) {
      const halfCenter = pSide === 'left'
        ? width * (isVertical ? 0.29 : 0.27)
        : width * (isVertical ? 0.71 : 0.73);
      if (pSide === 'left') {
        primaryX = Math.max(width * 0.14, halfCenter - effSpread);
        secondX = Math.min(width * 0.44, halfCenter + effSpread);
      } else {
        primaryX = Math.min(width * 0.86, halfCenter + effSpread);
        secondX = Math.max(width * 0.56, halfCenter - effSpread);
      }
    } else {
      const lx = centerX - effSpread;
      const rx = centerX + effSpread;
      primaryX = pSide === 'left' ? lx : rx;
      secondX = sSide === 'left' ? lx : rx;
    }

    const effectivePrimaryPose: PoseName =
      secondPose === 'hug' && (pose === 'point' || pose === 'idle' || pose === 'explain')
        ? 'hug'
        : secondPose === 'kiss' && (pose === 'point' || pose === 'idle' || pose === 'explain')
          ? 'kiss'
          : pose;
    const framePose = close ? 28 : isPunch ? 18 : 22;

    const primaryIsLeft = primaryX <= secondX;
    const pFace: 1 | -1 = primaryIsLeft ? 1 : close || poseShouldMirrorOnRight(effectivePrimaryPose) ? -1 : 1;
    const sFace: 1 | -1 = !primaryIsLeft ? 1 : close || poseShouldMirrorOnRight(secondPose) ? -1 : 1;
    const pEyeOff = primaryIsLeft ? (pFace === 1 ? 4.2 : -4.2) : pFace === -1 ? 4.2 : -4.2;
    const sEyeOff = !primaryIsLeft ? (sFace === 1 ? 4.2 : -4.2) : sFace === -1 ? 4.2 : -4.2;

    drawStaticFigure(ctx, effectivePrimaryPose, emotion, primaryX, baseY, scaleVal * charScaleA, pFace, pEyeOff, framePose, true, primaryGender, primaryColor);
    drawStaticFigure(
      ctx,
      secondPose,
      secondEmotion,
      secondX,
      baseY,
      scaleVal * charScaleB,
      sFace,
      sEyeOff,
      framePose,
      false,
      secondGender,
      '#FFFFFF',
    );
    if (close || emotion === 'in_love' || secondEmotion === 'in_love') {
      drawFigureFx(ctx, 'love_hearts', (primaryX + secondX) * 0.5, baseY - (isVertical ? 44 : 32), scaleVal * avgScaleMult * 0.94, 1, framePose, '#FFFFFF', accent);
    }
    renderedArrowPair = { primaryX, secondX, sameSide };
  };

  // Characters & props per style
  if (variant === 'duel' || variant === 'split_vs') {
    const isCloseCouple = isPairClose;
    const isPunchPose = pose === 'punch' || pose === 'walk_and_punch';
    const sameSide = showSecond && pSide === sSide;

    let primaryX: number;
    let secondX: number;
    if (!showSecond) {
      primaryX = pSide === 'right'
        ? (isVertical ? width * 0.72 : width * 0.72)
        : (isVertical ? width * 0.28 : width * 0.28);
      secondX = width * 0.72;
    } else if (sameSide) {
      const colCenter = pSide === 'left' ? width * 0.28 : width * 0.72;
      const halfGap = isCloseCouple ? (isVertical ? 68 : 60) : (isVertical ? 96 : 110);
      if (pSide === 'left') {
        primaryX = Math.max(width * 0.14, colCenter - halfGap);
        secondX = Math.min(width * 0.44, colCenter + halfGap);
      } else {
        primaryX = Math.min(width * 0.86, colCenter + halfGap);
        secondX = Math.max(width * 0.56, colCenter - halfGap);
      }
    } else {
      const leftSlotX = isCloseCouple
        ? width * 0.5 - (isVertical ? 76 : 66)
        : isPunchPose
          ? width * 0.5 - (isVertical ? 175 : 185)
          : isVertical
            ? width * 0.27
            : width * 0.28;
      const rightSlotX = isCloseCouple
        ? width * 0.5 + (isVertical ? 76 : 66)
        : isPunchPose
          ? width * 0.5 + (isVertical ? 175 : 185)
          : isVertical
            ? width * 0.73
            : width * 0.72;
      primaryX = pSide === 'left' ? leftSlotX : rightSlotX;
      secondX = sSide === 'left' ? leftSlotX : rightSlotX;
    }

    const figScale = isVertical ? 1.88 : 1.52;
    const scaleA = figScale * charScaleA;
    const scaleB = figScale * charScaleB;
    const effectivePrimaryPose: PoseName =
      showSecond && secondPose === 'hug' && (pose === 'point' || pose === 'idle' || pose === 'explain')
        ? 'hug'
        : showSecond && secondPose === 'kiss' && (pose === 'point' || pose === 'idle' || pose === 'explain')
          ? 'kiss'
          : pose;
    const framePose = isCloseCouple ? 28 : isPunchPose ? 18 : 22;

    const primaryIsLeft = !showSecond ? pSide === 'left' : primaryX <= secondX;
    const primaryFacing: 1 | -1 = !showSecond
      ? soloFacing
      : primaryIsLeft
        ? 1
        : isCloseCouple || poseShouldMirrorOnRight(effectivePrimaryPose)
          ? -1
          : 1;
    const secondFacing: 1 | -1 = !primaryIsLeft
      ? 1
      : isCloseCouple || poseShouldMirrorOnRight(secondPose)
        ? -1
        : 1;
    const pEyeOff = !showSecond ? 4.2 : primaryIsLeft ? (primaryFacing === 1 ? 4.2 : -4.2) : primaryFacing === -1 ? 4.2 : -4.2;
    const sEyeOff = !primaryIsLeft ? (secondFacing === 1 ? 4.2 : -4.2) : secondFacing === -1 ? 4.2 : -4.2;

    drawStaticFigure(ctx, effectivePrimaryPose, emotion, primaryX, floorY, scaleA, primaryFacing, pEyeOff, framePose, true, primaryGender, primaryColor);
    if (showSecond) {
      drawStaticFigure(
        ctx,
        secondPose,
        secondEmotion,
        secondX,
        floorY,
        scaleB,
        secondFacing,
        sEyeOff,
        framePose,
        false,
        secondGender,
        '#FFFFFF',
      );
      if (isCloseCouple || emotion === 'in_love' || secondEmotion === 'in_love') {
        drawFigureFx(ctx, 'love_hearts', (primaryX + secondX) * 0.5, floorY - (isVertical ? 44 : 32), ((scaleA + scaleB) * 0.5) * 0.94, 1, framePose, '#FFFFFF', accent);
      }
      renderedArrowPair = { primaryX, secondX, sameSide };
    }

    if (prop !== 'none') {
      const propX = sameSide ? oppositePropX() : width * 0.5;
      drawCanvasProp(ctx, {
        kind: prop,
        x: propX,
        y: isVertical ? floorY - 825 : floorY - 635,
        scale: isVertical ? 1.82 : 1.56,
        opacity: 1,
      }, accent);
    }
  } else if (variant === 'poster') {
    const figX = soloFigureX('poster');
    const figY = isVertical ? height * 1.08 : height * 1.09;
    const figScale = isVertical ? 2.42 : 2.1;
    if (showSecond) {
      const pairCenter = pSide === sSide ? figX : width * 0.5;
      drawPairOnStage(pairCenter, figY, figScale * 0.84, isVertical ? 170 : 155);
    } else {
      drawStaticFigure(ctx, pose, emotion, figX, figY, figScale * charScaleA, soloFacing, 0, 22, true, primaryGender, primaryColor);
    }
  } else if (variant === 'cinema') {
    const figX = soloFigureX('cinema');
    const figScale = isVertical ? 2.06 : 1.66;
    if (showSecond) {
      const pairCenter = pSide === sSide ? figX : width * 0.5;
      drawPairOnStage(pairCenter, floorY, figScale * 0.9, isVertical ? 158 : 148);
    } else {
      drawStaticFigure(ctx, pose, emotion, figX, floorY, figScale * charScaleA, soloFacing, 3.5, 22, true, primaryGender, primaryColor);
    }
    drawPropBadge(
      ctx,
      prop,
      oppositePropX(),
      isVertical ? floorY - 560 : floorY - 370,
      isVertical ? 2.3 : 2.35,
      isVertical ? 118 : 120,
      isVertical,
      accent,
      width,
    );
  } else if (variant === 'editorial') {
    const figX = soloFigureX('editorial');
    const figScale = isVertical ? 2.05 : 1.72;
    if (showSecond) {
      const pairCenter = pSide === sSide ? figX : width * 0.5;
      drawPairOnStage(pairCenter, floorY, figScale * 0.88, isVertical ? 150 : 138);
    } else {
      drawStaticFigure(ctx, pose, emotion, figX, floorY, figScale * charScaleA, soloFacing, 3.5, 22, true, primaryGender, primaryColor);
    }
    drawPropBadge(
      ctx,
      prop,
      isVertical ? oppositePropX() : isLandscapeSplitHeadline ? width * 0.5 : isLandscapeFlippedHeadline ? width * 0.46 : width * 0.56,
      isVertical ? floorY - 580 : floorY - 460,
      isVertical ? 2.25 : 2.0,
      isVertical ? 116 : 108,
      isVertical,
      accent,
      width,
    );
  } else if (variant === 'halo') {
    const figX = soloFigureX('halo');
    const figScale = isVertical ? 2.15 : 1.78;
    if (prop !== 'none') {
      drawPropBadge(
        ctx,
        prop,
        oppositePropX(),
        isVertical ? floorY - 620 : floorY - 455,
        isVertical ? 2.2 : 2.05,
        isVertical ? 112 : 106,
        isVertical,
        accent,
        width,
      );
    }
    if (showSecond) {
      const pairCenter = pSide === sSide ? figX : width * 0.5;
      drawPairOnStage(pairCenter, floorY, figScale * 0.92, isVertical ? 168 : 152);
    } else {
      drawStaticFigure(ctx, pose, emotion, figX, floorY, figScale * charScaleA, soloFacing, 2.5, 22, true, primaryGender, primaryColor);
    }
  } else {
    // Spotlight / stairs / noir / frame — upgrade angry/shout, litter_trash, brag_tall into rich situational scenes!
    const isAngryGroup = !showSecond && (emotion === 'angry' || pose === 'shout');
    const isLitter = !showSecond && pose === 'litter_trash';
    const isBrag = pose === 'brag_tall';
    if (isAngryGroup) {
      drawScenicProp(ctx, {
        kind: 'table_group',
        x: pSide === 'right' ? (isVertical ? width * 0.33 : width * 0.36) : (isVertical ? width * 0.67 : width * 0.64),
        y: floorY,
        scale: isVertical ? 1.18 : 1.12,
        facing: pSide === 'right' ? -1 : 1,
        progress: 1,
        localFrame: 22,
      }, '#FFFFFF', accent);
      const giantX = pSide === 'right' ? (isVertical ? width * 0.75 : width * 0.72) : (isVertical ? width * 0.25 : width * 0.28);
      const giantScale = (isVertical ? 2.48 : 2.1) * charScaleA;
      drawStaticFigure(ctx, 'shout', 'angry', giantX, floorY, giantScale, soloFacing, 6, 22, true, primaryGender, primaryColor);
      drawFigureFx(ctx, 'dragon_shout', giantX, floorY, giantScale, soloFacing, 22, '#FFFFFF', accent);
    } else if (isLitter) {
      drawScenicProp(ctx, {
        kind: 'trash_bin',
        x: pSide === 'right' ? (isVertical ? width * 0.28 : width * 0.34) : (isVertical ? width * 0.72 : width * 0.66),
        y: floorY,
        scale: isVertical ? 1.3 : 1.18,
        facing: 1,
        progress: 1,
        localFrame: 24,
      }, '#FFFFFF', accent);
      const figX = pSide === 'right' ? (isVertical ? width * 0.70 : width * 0.66) : (isVertical ? width * 0.30 : width * 0.34);
      const figScale = (isVertical ? 2.1 : 1.72) * charScaleA;
      drawStaticFigure(ctx, pose, emotion, figX, floorY, figScale, soloFacing, 5, 22, true, primaryGender, primaryColor);
    } else {
      const figX = soloFigureX(variant);
      const figY = isBrag
        ? floorY - (isVertical ? 112 : 94)
        : variant === 'stairs'
          ? floorY - (isVertical ? 140 : 100)
          : floorY;
      const figScale = isVertical ? 2.15 : 1.75;
      const scaledMain = figScale * charScaleA;
      if (isBrag) {
        drawScenicProp(ctx, { kind: 'pedestal', x: figX, y: floorY, scale: isVertical ? 1.18 : 1.0, facing: 1, progress: 1 }, '#FFFFFF', accent);
      }
      if (showSecond && !isBrag) {
        const pairCenter = pSide === sSide ? figX : width * 0.5;
        drawPairOnStage(pairCenter, figY, figScale * 0.9, isVertical ? 165 : 150);
      } else {
        drawStaticFigure(ctx, pose, emotion, figX, figY, scaledMain, soloFacing, 3.5, 22, true, primaryGender, primaryColor);
        if (showSecond && isBrag) {
          const bragSecondX = sSide === pSide
            ? pSide === 'left'
              ? figX + (isVertical ? 185 : 210)
              : figX - (isVertical ? 185 : 210)
            : sSide === 'left'
              ? (isVertical ? width * 0.28 : width * 0.30)
              : (isVertical ? width * 0.72 : width * 0.70);
          const bragSecondFace: 1 | -1 = bragSecondX > figX ? -1 : 1;
          drawStaticFigure(
            ctx,
            secondPose,
            secondEmotion,
            bragSecondX,
            floorY,
            figScale * 0.88 * charScaleB,
            bragSecondFace,
            4.2,
            22,
            false,
            secondGender,
            '#FFFFFF',
          );
          renderedArrowPair = { primaryX: figX, secondX: bragSecondX, sameSide: pSide === sSide };
        }
      }
      if (emotion === 'in_love' && !(showSecond && !isBrag)) {
        drawFigureFx(ctx, 'love_hearts', figX, figY, scaledMain, soloFacing, 22, '#FFFFFF', accent);
      } else if (emotion === 'sad') {
        drawFigureFx(ctx, 'gloom_lines', figX, figY, scaledMain, soloFacing, 22, '#FFFFFF', accent);
      } else if (emotion === 'overwhelmed') {
        drawFigureFx(ctx, 'overthink_spiral', figX, figY, scaledMain, soloFacing, 22, '#FFFFFF', accent);
      } else if (emotion === 'anxious' || emotion === 'ashamed') {
        drawFigureFx(ctx, 'sweat_drops', figX, figY, scaledMain, soloFacing, 22, '#FFFFFF', accent);
      }
      drawPropBadge(
        ctx,
        prop,
        oppositePropX(),
        isVertical ? floorY - (showSecond ? 640 : 560) : floorY - 415,
        isVertical ? (showSecond ? 2.2 : 2.65) : 2.45,
        isVertical ? (showSecond ? 114 : 138) : 128,
        isVertical,
        accent,
        width,
      );
    }
  }

  // Curved directional arrow (automatic in duel/split_vs with 2 people, or explicitly chosen by user in any style)
  const shouldDrawArrow =
    arrowDirection === 'left_to_right' ||
    arrowDirection === 'right_to_left' ||
    (arrowDirection === 'auto' && (variant === 'duel' || variant === 'split_vs') && showSecond && !isPairClose);

  if (shouldDrawArrow) {
    ctx.save();
    ctx.strokeStyle = accent;
    ctx.lineWidth = isVertical ? 12 : 10;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const baseArrowFloorY = variant === 'stairs' ? floorY - (isVertical ? 140 : 100) : floorY;
    const yStart = baseArrowFloorY - (isVertical ? 580 : 475);

    let ax1: number;
    let ax2: number;
    if (showSecond && renderedArrowPair) {
      const pair = renderedArrowPair as { primaryX: number; secondX: number; sameSide: boolean };
      const leftCharX = Math.min(pair.primaryX, pair.secondX);
      const rightCharX = Math.max(pair.primaryX, pair.secondX);
      const edgeOffset = pair.sameSide ? (isVertical ? 44 : 48) : (isVertical ? 78 : 90);
      const goLeftToRight =
        arrowDirection === 'left_to_right' ||
        (arrowDirection === 'auto' && pair.secondX >= pair.primaryX);
      if (goLeftToRight) {
        ax1 = leftCharX + edgeOffset;
        ax2 = rightCharX - edgeOffset;
      } else {
        ax1 = rightCharX - edgeOffset;
        ax2 = leftCharX + edgeOffset;
      }
    } else {
      const spanLeft = isVertical ? width * 0.24 : width * 0.26;
      const spanRight = isVertical ? width * 0.76 : width * 0.74;
      if (arrowDirection === 'right_to_left') {
        ax1 = spanRight;
        ax2 = spanLeft;
      } else {
        ax1 = spanLeft;
        ax2 = spanRight;
      }
    }

    const acx = (ax1 + ax2) / 2;
    const acy = yStart - (isVertical ? 102 : 86);
    ctx.beginPath();
    ctx.moveTo(ax1, yStart);
    ctx.quadraticCurveTo(acx, acy, ax2, yStart);
    ctx.stroke();

    const angle = Math.atan2(yStart - acy, ax2 - acx);
    const headLen = isVertical ? 36 : 28;
    ctx.beginPath();
    ctx.moveTo(ax2 - headLen * Math.cos(angle - Math.PI / 6), yStart - headLen * Math.sin(angle - Math.PI / 6));
    ctx.lineTo(ax2, yStart);
    ctx.lineTo(ax2 - headLen * Math.cos(angle + Math.PI / 6), yStart - headLen * Math.sin(angle + Math.PI / 6));
    ctx.stroke();
    ctx.restore();
  }

  if (groupTone !== 'none') {
    const isBothSidesTaken = showSecond && pSide !== sSide;
    const grpSide = isBothSidesTaken
      ? 'center'
      : pSide === 'left'
        ? 'right'
        : 'left';
    const groupCenterX = grpSide === 'center'
      ? width * 0.5
      : grpSide === 'left'
        ? (isVertical ? width * 0.26 : width * 0.28)
        : (isVertical ? width * 0.74 : width * 0.72);
    const groupFacing: 1 | -1 = grpSide === 'right' ? -1 : 1;
    const groupBaseY = isBothSidesTaken
      ? floorY - (isVertical ? 30 : 24)
      : floorY;
    const groupBaseScale = (isVertical ? 1.55 : 1.25) * (isBothSidesTaken ? 0.78 : 0.88);

    drawThumbnailGroup(
      ctx,
      groupTone,
      groupCenterX,
      groupBaseY,
      groupBaseScale,
      groupFacing,
      isVertical,
    );
  }

  // Subtle dark gradient at the top so the headline always hits max contrast
  const totalBlockH = wrapped.lines.length * wrapped.lineHeight;
  const topFadeH = Math.max(isVertical ? height * 0.4 : height * 0.46, totalBlockH + (isVertical ? 280 : 180));
  const topFade = ctx.createLinearGradient(0, 0, 0, topFadeH);
  topFade.addColorStop(0, 'rgba(7, 8, 12, 0.94)');
  topFade.addColorStop(0.72, 'rgba(7, 8, 12, 0.66)');
  topFade.addColorStop(1, 'rgba(7, 8, 12, 0)');
  ctx.fillStyle = topFade;
  ctx.fillRect(0, 0, width, topFadeH);

  // Title headline block (EVERY word of the title rendered cleanly!)
  if (wrapped.lines.length > 0) {
    const isLeftAligned = ((variant === 'poster' && !isVertical) || variant === 'editorial') && !isLandscapeFlippedHeadline && !isLandscapeSplitHeadline;
    const isRightAligned = isLandscapeFlippedHeadline;
    const textX = isRightAligned
      ? width * (variant === 'editorial' ? 0.91 : 0.92)
      : isLandscapeSplitHeadline
        ? width * 0.5
        : variant === 'editorial'
          ? (isVertical ? width * 0.1 : width * 0.09)
          : variant === 'poster' && !isVertical
            ? width * 0.08
            : width * 0.5;

    const topPadding = isVertical
      ? variant === 'cinema'
        ? height * 0.115
        : variant === 'editorial'
          ? height * 0.095
          : height * 0.085
      : variant === 'cinema'
        ? height * 0.14
        : height * 0.08;

    const blockCenterY =
      (variant === 'poster' || variant === 'editorial') && !isVertical && !isLandscapeSplitHeadline
        ? height * 0.49
        : Math.max(topPadding + totalBlockH / 2, isVertical ? height * 0.21 : height * 0.22);

    ctx.save();
    ctx.font = `900 ${wrapped.fontSize}px "Plus Jakarta Sans", "Liberation Sans", "DejaVu Sans", sans-serif`;
    ctx.textAlign = isRightAligned ? 'right' : isLeftAligned ? 'left' : 'center';
    ctx.textBaseline = 'middle';

    const accentIdx = wrapped.accentLineIndex;
    wrapped.lines.forEach((line, idx) => {
      const y = blockCenterY + (idx - (wrapped.lines.length - 1) / 2) * wrapped.lineHeight;
      const isAccent = idx === accentIdx;

      if (isAccent) {
        const metrics = ctx.measureText(line);
        const padX = isVertical ? 28 : 24;
        const padY = Math.round(wrapped.fontSize * 0.14);
        const maxSideW = isRightAligned ? textX - 44 : isLeftAligned ? width - (textX + 44) : width - 64;
        const boxW = Math.min(maxSideW, metrics.width + padX * 2);
        const boxH = wrapped.fontSize + padY * 1.85;
        const boxX = isRightAligned
          ? textX + padX - boxW
          : isLeftAligned
            ? textX - 10
            : width * 0.5 - boxW / 2;
        const boxY = y - boxH / 2;

        ctx.save();
        ctx.fillStyle = accent;
        ctx.shadowColor = hexToRgba(accent, 0.32);
        ctx.shadowBlur = 22;
        drawRoundedRectPath(ctx, boxX, boxY, boxW, boxH, isVertical ? 18 : 16);
        ctx.fill();
        ctx.restore();

        ctx.fillStyle = STAGE_BG_COLOR;
        const pillTextX = isRightAligned ? boxX + boxW - padX : isLeftAligned ? boxX + padX : textX;
        ctx.fillText(line, pillTextX, y + 2);
      } else {
        ctx.save();
        ctx.shadowColor = 'rgba(0, 0, 0, 0.88)';
        ctx.shadowBlur = 20;
        ctx.shadowOffsetY = 5;
        ctx.fillStyle = '#FFFFFF';
        ctx.fillText(line, textX, y);
        ctx.restore();
      }
    });

    ctx.restore();
  }

  // Cinema letterbox bars rendered last so they frame the shot sharply
  if (variant === 'cinema') {
    const barH = isVertical ? height * 0.07 : height * 0.085;
    ctx.fillStyle = STAGE_BG_COLOR;
    ctx.fillRect(0, 0, width, barH);
    ctx.fillRect(0, height - barH, width, barH);
    ctx.fillStyle = hexToRgba(accent, 0.45);
    ctx.fillRect(0, barH - 2, width, 2);
    ctx.fillRect(0, height - barH, width, 2);
  }

  drawFilmGrainAndVignette(ctx, width, height);
  ctx.restore();
}

/**
 * Generates a full-resolution PNG data URL matching the exact format of the video.
 */
export function generateThumbnailDataUrl(options: ThumbnailRenderOptions): string {
  const { width, height } = getThumbnailDimensions(options.format);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  renderCustomThumbnail(ctx, options);
  return canvas.toDataURL('image/png');
}
