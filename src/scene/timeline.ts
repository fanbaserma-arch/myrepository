import { defaultEmotionForPose, sanitizeEmotion, sanitizePose } from './poses';
import {
  ALLOWED_CAMERAS,
  ALLOWED_FIGURE_FX,
  ALLOWED_LIGHTINGS,
  ALLOWED_PROPS,
  ALLOWED_SCENIC_ACTIONS,
  BarrierState,
  Beat,
  BeatArrow,
  BeatCamera,
  BeatEmotion,
  BeatFigure,
  BeatProp,
  BeatSpeechBubble,
  CharacterAccessory,
  ContrastTone,
  FigureAt,
  FigureFx,
  FigureWho,
  PoseName,
  RoomSetting,
  SceneLighting,
  ScenicAction,
  SpeechBubbleStyle,
  StoryStage,
  VideoTempo,
} from './types';

export const FPS = 30;
export const SLIDE_IN_FRAMES = 12;

export function sanitizeProp(prop: unknown): BeatProp {
  if (typeof prop === 'string' && (ALLOWED_PROPS as readonly string[]).includes(prop)) {
    return prop as BeatProp;
  }
  return 'none';
}

export function sanitizeLighting(lighting: unknown): SceneLighting {
  if (typeof lighting === 'string' && (ALLOWED_LIGHTINGS as readonly string[]).includes(lighting)) {
    return lighting as SceneLighting;
  }
  return 'default';
}

export function sanitizeCamera(camera: unknown): BeatCamera {
  if (typeof camera === 'string' && (ALLOWED_CAMERAS as readonly string[]).includes(camera)) {
    return camera as BeatCamera;
  }
  return 'normal';
}

export function sanitizeFigureFx(fx: unknown): FigureFx | undefined {
  if (typeof fx === 'string' && (ALLOWED_FIGURE_FX as readonly string[]).includes(fx)) {
    return fx === 'none' ? undefined : (fx as FigureFx);
  }
  return undefined;
}

export function sanitizeScenicAction(action: unknown): ScenicAction | undefined {
  if (typeof action === 'string' && (ALLOWED_SCENIC_ACTIONS as readonly string[]).includes(action)) {
    return action === 'none' ? undefined : (action as ScenicAction);
  }
  return undefined;
}

export function normalizeBeatTitle(raw: string): string {
  const words = raw
    .toUpperCase()
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean)
    .slice(0, 5);
  return words.join(' ');
}

const TWO_PERSON_RE = /\b(zij|ze|haar|hij|hem|vrouw|vrouwen|man|mannen|meisje|vriend|vriendin|vriendinnen|ander|anderen|mensen|iedereen|iemand|elkaar|samen|she|her|he|him|woman|women|girl|man|men|friend|friends|people|someone|everyone|they|them|each other|other person)\b/i;

// Context-strict physical/relational cues (broad Dutch & English behavioral vocabulary!)
const LITTER_TRASH_RE = /\b(onverantwoord\w*|afval|troep|rommel|vuilnis|straat\s+gooi\w*|weggooi\w*|slordig\w*|nalatig\w*|lak\s+aan|scheit?\s+aan|irresponsib\w*|litter\w*|throw(?:s|ing)?\s+trash|dump(?:s|ing)?\s+trash|careless\w*)\b/i;
const NO_SELF_CONTROL_RE = /\b(geen\s+(?:zelf)?controle|zonder\s+controle|verliest?\s+(?:de\s+)?controle|zelfbeheersing\s+verlie\w*|impulsief|kort\s+lontje|ontplof\w*|no\s+self[- ]?control|out\s+of\s+control|lose(?:s|ing)?\s+control|short\s+fuse|snap(?:s|ped|ping)?)\b/i;
const ANGRY_GROUP_RE = /\b((?:boos|woedend|schreeuw\w*|uitval\w*|brul\w*|domineer\w*|kleineer\w*|pesten|bully|yell\w*|shout\w*|scream\w*).{0,32}(?:groep|mensen|tafel|team|vergadering|collega|iedereen|anderen|group|people|table|team|meeting|staff|everyone|others)|(?:baas|leider|manager|boss).{0,24}(?:boos|schreeuw\w*|brul\w*|woedend|yell\w*|shout\w*|angry))\b/i;
const PHONE_IGNORE_RE = /\b(telefoon|mobiel|smartphone|scherm|appje\w*|bericht\w*|scroll\w*|negeer\w*|negeren|ghost\w*|afgeleid|phone|screen|text(?:ing|s)?|ignor(?:e|es|ed|ing)|distract\w*|phub\w*)\b/i;
const MANIPULATE_RE = /\b(manipul\w*|touwtjes|schuldgevoel|bespeel\w*|bespelen|gaslight\w*|gebruik(?:t|en)?\s+mensen|controler(?:t|en)|guilt[- ]?trip\w*|pull(?:s|ing)?\s+strings|control\s+freak)\b/i;
const WEAR_MASK_RE = /\b(masker|liegen|liegt|leugen\w*|nep\w*|toneel\s+speel\w*|schijn|doet\s+alsof|verberg\w*|mask\w*|lie(?:s|d)?|lying|fake|pretend\w*|hide(?:s|ing)?\s+(?:behind|feelings)|two[- ]?faced)\b/i;
const OVERTHINK_RE = /\b(pieker\w*|overdenk\w*|overthink\w*|malende\s+gedachten|chaos\s+in\s+(?:je|het)\s+hoofd|overweldig\w*|duizelig|paniek|stress|angstig|overwhelm\w*|spiral\w*|racing\s+thoughts|anxious|anxiety|panic)\b/i;
const PEOPLE_PLEASE_RE = /\b(pleas\w*|klein\s+maak\w*|ineenkrimp\w*|niet\s+durf\w*|onderdanig|ja\s+knik\w*|iedereen\s+blij|bang\s+voor\s+conflict|people[- ]?pleas\w*|shrink(?:s|ing)?|cower\w*|intimidat\w*|afraid\s+to\s+say\s+no|pushover)\b/i;
const BRAG_EGO_RE = /\b(opschep\w*|ego|arrogant\w*|hoogmoed\w*|beter\s+voel\w*|neerkijk\w*|pronk\w*|narcis\w*|brag\w*|boast\w*|superior|look(?:s|ing)?\s+down\s+on|full\s+of\s+(?:him|her|them)self|narcissis\w*)\b/i;
const GOSSIP_RE = /\b(roddel\w*|achter\s+(?:je|zijn|haar|de)\s+rug|kwaadsprek\w*|stiekem\s+prat\w*|verrad\w*|gossip\w*|behind\s+(?:your|their|his|her)\s+back|backstab\w*|rumor\w*|betray\w*)\b/i;
const PROCRASTINATE_RE = /\b(uitstel\w*|morgen\s+wel|tijd\s+verspil\w*|niks\s+doet|lui\w*|procrastinat\w*|put(?:s|ting)?\s+off|wast(?:e|ing)\s+time|deadline|running\s+out\s+of\s+time)\b/i;
const SAD_LONELY_RE = /\b(verdriet\w*|somber\w*|eenzaam\w*|alleen\s+voel\w*|hopeloos|leeg\s+voel\w*|huil\w*|depress\w*|sad|lonely|alone|depress\w*|heartbroken|hopeless|crying|empty)\b/i;
const IN_LOVE_RE = /\b(verliefd|stapelverliefd|vlinders|hartjes|in\s+love|head\s+over\s+heels|crush|butterflies|smitten)\b/i;
const HUG_RE = /\b(knuffel\w*|omhelz\w*|vasthouden|houdt? elkaar vast|troost\w*|hugs?|hugging|embrace\w*|hold(?:s|ing)? close)\b/i;
const KISS_RE = /\b(kus\w*|zoen\w*|kiss(?:es|ed|ing)?)\b/i;
const WALK_AND_PUNCH_RE = /\b((?:loopt?|lopen|walk(?:s|ed|ing)?)\s+(?:naar|op|toward|up to).{0,24}(?:stoot|vuist|slaat|slaan|klap|punch|hit|strike)|punch(?:es|ed|ing)?\s+(?:in\s+the\s+face|him|her|someone)|stoot\s+in\s+(?:het\s+)?gezicht|klap\s+in\s+(?:het\s+)?gezicht)\b/i;
const PUNCH_RE = /\b(op de vuist|slaan|slaat|sloeg|sla\s+iemand|iemand\s+slaan|klap\w*|stomp\w*|vuistslag|gevecht|vechten|vecht|uithalen|haalt uit|stoot|punch(?:es|ed|ing)?|slap(?:s|ped|ping)?|hit(?:s|ting)?|brawl|strike)\b/i;
const DOOR_SLAM_RE = /\b(deur\s+dicht(?:gooi\w*|slaat|slaan|smijt\w*)|gooit?\s+de\s+deur\s+dicht|slam(?:s|med|ming)?\s+(?:the\s+)?door|shut(?:s|ting)?\s+the\s+door\s+hard|deur\s+in\s+(?:zijn|haar|het)\s+gezicht)\b/i;
const OPEN_DOOR_RE = /\b(op(?:ent|ende|enen)\s+de\s+deur|deur\s+open\w*|binnenlat\w*|open(?:s|ed|ing)?\s+(?:the\s+)?door|walk(?:s|ed)?\s+in|welcome\s+in|deur)\b/i;
const CLIMB_STAIRS_RE = /\b(trap\s+op\w*|loopt?\s+de\s+trap\s+op|klim(?:t|men)?\s+op|omhoog\s+klim\w*|climb(?:s|ed|ing)?\s+(?:the\s+)?stairs|walk(?:s|ed|ing)?\s+up\s+(?:the\s+)?stairs|upstairs|next\s+level|level\s+up|staircase|stairs)\b/i;
const SIT_THINK_RE = /\b(zitten?\s+(?:en\s+)?nadenk\w*|gaat?\s+zitten|zit\s+alleen|op\s+de\s+rand|sit(?:s|ting)?\s+(?:down|alone|thinking)|late\s+at\s+night\s+thinking)\b/i;
const WHISPER_RE = /\b(fluister\w*|stiekem|onder\s+vier\s+ogen|whisper(?:s|ed|ing)?|quietly\s+tell|in\s+your\s+ear)\b/i;
const CLAP_RE = /\b(klap(?:t|pen)\s+(?:in\s+(?:de\s+)?handen|voor)|applaus|braaf|clap(?:s|ped|ping)?|applause|well\s+done)\b/i;
const SALUTE_RE = /\b(saluut|salute|respect\s+toon|eerbied|eren|honor|tribute)\b/i;
const CHECK_WATCH_RE = /\b(horloge|kijkt?\s+op\s+(?:de\s+)?klok|kijkt?\s+hoe\s+laat|te\s+laat|check(?:s|ed|ing)?\s+(?:the\s+)?(?:watch|time)|running\s+late)\b/i;
const FALL_SHOCK_RE = /\b(valt?\s+achterover|achterover\s+dein\w*|schrikt?\s+zich\s+kapot|flabbergast|stumble(?:s|d)?\s+back|jaw\s+drop|fall(?:s|ing)?\s+back|shocked\s+stiff)\b/i;
const SHOUT_RE = /\b(schreeuw\w*|uitscheld\w*|uitval\w*|brul\w*|boos|woede|furie\w*|vloek\w*|scheld\w*|yell(?:s|ed|ing)?|shout(?:s|ed|ing)?|scream(?:s|ed|ing)?|angry|furious|rage)\b/i;
const ARGUE_RE = /\b(bekvecht\w*|ruzie\w*|verwijt\w*|felle discussie|argu(?:e|es|ed|ing|ment)|blame\w*)\b/i;
const WALK_TOWARD_RE = /\b(loopt? naar|lopen naar|komt? naar|komen naar|naar elkaar toe|stapt? op .* af|benadert|benaderen|ontmoet\w*|walk(?:s|ed|ing)? toward|approach(?:es|ed|ing)?|come(?:s)? closer|meet(?:s|ing)?)\b/i;
const WAVE_RE = /\b(zwaai\w*|hallo|hoi|groet\w*|begroet\w*|waves?|waving|greet\w*|say hi|say hello)\b/i;
const SHRUG_RE = /\b(weet het niet|geen idee|maakt niet uit|schouders? ophalen|haalt schouders? op|twijfelt? maar|shrug\w*|no idea|whatever|doesn't matter)\b/i;
const FACEPALM_RE = /\b(facepalm|gênant|genant|schaam\w*|stomme fout|oeps|spijt|had ik maar|cringe|embarrass\w*|regret\w*|ashamed)\b/i;
const CELEBRATE_RE = /\b(gelukt|feest\w*|juich\w*|gewonnen|overwinning|trots|eindelijk|succes|celebrat\w*|victory|proud|nailed it)\b/i;
const SHIELD_POSE_RE = /\b(zet een grens|grens aangev|bescherm\w* jezelf|zeg nee|hou afstand|stop het|set a boundary|protect yourself|say no|hold the line)\b/i;
const DIALOGUE_RE = /\b(zegt|zeg|praat|praten|gesprek|antwoord|vraagt|vraag|vertelt|vertel|flirt|fluistert|say|says|talk|talks|talking|speak|asks?|answers?|conversation)\b/i;

const POSE_KEYWORDS: Partial<Record<PoseName, RegExp[]>> = {
  litter_trash: [LITTER_TRASH_RE],
  scroll_phone: [PHONE_IGNORE_RE],
  cower_small: [PEOPLE_PLEASE_RE],
  pull_strings: [MANIPULATE_RE],
  wear_mask: [WEAR_MASK_RE],
  slump_sad: [SAD_LONELY_RE],
  brag_tall: [BRAG_EGO_RE],
  gossip_whisper: [GOSSIP_RE],
  walk_away: [
    /\b(loopt? weg|wegloop|weglopen|vertrek|verlaat|gaat weg|neemt afstand|excuseer|walk away|leaves?|leaving|walk out|pull away)\b/i,
  ],
  walk_and_punch: [WALK_AND_PUNCH_RE, NO_SELF_CONTROL_RE],
  walk_toward: [WALK_TOWARD_RE],
  door_slam: [DOOR_SLAM_RE],
  open_door: [OPEN_DOOR_RE],
  climb_stairs: [CLIMB_STAIRS_RE],
  sit_think: [SIT_THINK_RE, OVERTHINK_RE, PROCRASTINATE_RE],
  whisper: [WHISPER_RE],
  clap: [CLAP_RE],
  salute: [SALUTE_RE],
  check_watch: [CHECK_WATCH_RE, PROCRASTINATE_RE],
  fall_shock: [FALL_SHOCK_RE],
  hug: [HUG_RE],
  kiss: [KISS_RE],
  punch: [PUNCH_RE, NO_SELF_CONTROL_RE],
  shout: [ANGRY_GROUP_RE, ARGUE_RE],
  argue: [ARGUE_RE],
  wave: [WAVE_RE],
  shrug: [SHRUG_RE],
  facepalm: [FACEPALM_RE],
  celebrate: [CELEBRATE_RE],
  shield_pose: [SHIELD_POSE_RE],
  talk: [DIALOGUE_RE],
  listen: [/\b(luister\w*|aandacht|stil luistert|listen\w*|pay attention)\b/i],
  step_back: [
    /\b(stil|stilte|ongemakkelijk|schrik|deins|terug|angst|bang|gevaar|afwijz|twijfel|bevroren|bevries|fout|misluk|verlies|valkuil|gevaarlijk|manipul|schuld|awkward|fear|freeze|scared|danger|reject|step back|pull back|mistake|trap|guilt|panic|nervous|threat|against)\b/i,
  ],
  arms_crossed: [
    /\b(saai|gesloten|afwacht|koud|oordeel|verdedig|wacht|hoop|maanden|blijft|grens|weiger|boring|cold|closed|judge|hope|waiting|months|refuse|defend|resist|stubborn|crossed|guard)\b/i,
  ],
  lean_in: [
    /\b(aantrek|leuk|interesse|geheim|dichtbij|spanning|hart|aandacht|realiteit|eigenlijk|leunt|kijk goed|spiegel|attract|like[sd]?|secret|tension|heart|racing|attention|closer|reality|curious|whisper|lean|mirror)\b/i,
  ],
  point: [
    /\b(leiding|leider|besluit|keuze|kies|stap|actie|nu|direct|maak|neem|feit|regel|precies|wijs|kijk|zie|eerste|tweede|derde|lead|leader|decision|choose|choice|step up|move|action|rule|truth|now|control|trick|number|first|second|third|fourth|fifth|never|always|spot)\b/i,
  ],
  explain: [
    /\b(uitleg|betekent|daarom|hierdoor|brein|psycholog|onderzoek|werken|werkt|gebruik|methode|manier|because|means|brain|mind|psychology|research|studies|explain|use|using|way|how it works)\b/i,
  ],
  think: [
    /\b(waarom|hoezo|denk|nadenk|stel je voor|misschien|vraag je af|twijfel|bewust|onbewust|wonder|why|think|imagine|suppose|subconscious|psychology|question|unsure|notice)\b/i,
  ],
  nod: [
    /\b(klopt|ja|precies|begrijp|herken|natuurlijk|volgt|accepteer|eens|knik|logisch|rustig|oké|vertrouw|yes|true|agree|follow|understand|natural|calm|trust|exact|nod)\b/i,
  ],
  hands_up: [
    /\b(plots|ineens|schok|doorbraak|wint|vrij|bevrijd|alles|verrast|overwin|krachtig|bizar|suddenly|shock|breakthrough|free|everything|surprise|wow|insane|crazy|instant)\b/i,
  ],
  idle: [
    /\b(situatie|moment|dag|begin|eerst|example|party|situation|moment|daily|normal)\b/i,
  ],
};

interface IntentCue {
  prop: BeatProp;
  emotion: BeatEmotion;
  preferredPoses: PoseName[];
  patterns: RegExp[];
}

const SEMANTIC_INTENTS: IntentCue[] = [
  { prop: 'warning', emotion: 'arrogant', preferredPoses: ['litter_trash'], patterns: [LITTER_TRASH_RE] },
  { prop: 'fist', emotion: 'angry', preferredPoses: ['walk_and_punch', 'punch'], patterns: [NO_SELF_CONTROL_RE, WALK_AND_PUNCH_RE, PUNCH_RE] },
  { prop: 'none', emotion: 'angry', preferredPoses: ['shout'], patterns: [ANGRY_GROUP_RE] },
  { prop: 'phone', emotion: 'neutral', preferredPoses: ['scroll_phone'], patterns: [PHONE_IGNORE_RE] },
  { prop: 'chain', emotion: 'arrogant', preferredPoses: ['pull_strings'], patterns: [MANIPULATE_RE] },
  { prop: 'mask', emotion: 'ashamed', preferredPoses: ['wear_mask'], patterns: [WEAR_MASK_RE] },
  { prop: 'brain', emotion: 'overwhelmed', preferredPoses: ['sit_think', 'cower_small'], patterns: [OVERTHINK_RE] },
  { prop: 'warning', emotion: 'anxious', preferredPoses: ['cower_small'], patterns: [PEOPLE_PLEASE_RE] },
  { prop: 'crown', emotion: 'arrogant', preferredPoses: ['brag_tall'], patterns: [BRAG_EGO_RE] },
  { prop: 'speech', emotion: 'curious', preferredPoses: ['gossip_whisper'], patterns: [GOSSIP_RE] },
  { prop: 'clock', emotion: 'anxious', preferredPoses: ['check_watch', 'sit_think'], patterns: [PROCRASTINATE_RE] },
  { prop: 'moon', emotion: 'sad', preferredPoses: ['slump_sad'], patterns: [SAD_LONELY_RE] },
  { prop: 'heart', emotion: 'in_love', preferredPoses: ['lean_in', 'hug', 'kiss'], patterns: [IN_LOVE_RE] },
  { prop: 'door', emotion: 'tense', preferredPoses: ['door_slam', 'open_door'], patterns: [DOOR_SLAM_RE, OPEN_DOOR_RE] },
  { prop: 'stairs', emotion: 'confident', preferredPoses: ['climb_stairs', 'point'], patterns: [CLIMB_STAIRS_RE] },
  { prop: 'flame', emotion: 'angry', preferredPoses: ['shout', 'argue'], patterns: [ARGUE_RE] },
  { prop: 'broken_heart', emotion: 'sad', preferredPoses: ['slump_sad', 'facepalm'], patterns: [/\b(breuk|gebroken hart|hartzeer|afgewezen|liefdesverdriet|broken heart|breakup|heartbreak|rejected)\b/i] },
  { prop: 'key', emotion: 'confident', preferredPoses: ['explain', 'open_door'], patterns: [/\b(sleutel|toegang|ontgrendel\w*|key|unlock|access)\b/i] },
  { prop: 'magnet', emotion: 'confident', preferredPoses: ['lean_in', 'walk_toward'], patterns: [/\b(magneet|aantrekkingskracht|aantrek\w*|magnet\w*|charisma|pull people)\b/i] },
  { prop: 'mask', emotion: 'curious', preferredPoses: ['think', 'arms_crossed'], patterns: [/\b(masker|nep|schijn|toneel|fake|mask|pretend|hiding)\b/i] },
  { prop: 'hourglass', emotion: 'tense', preferredPoses: ['check_watch', 'sit_think'], patterns: [/\b(zandloper|geduld|tijd tikt|hourglass|patience|running out of time)\b/i] },
  { prop: 'mirror', emotion: 'curious', preferredPoses: ['think', 'nod'], patterns: [/\b(spiegel|reflect\w*|mirror|self-awareness|zelfbeeld)\b/i] },
  { prop: 'compass', emotion: 'confident', preferredPoses: ['point', 'climb_stairs'], patterns: [/\b(kompas|richting|pad|koers|compass|direction|path)\b/i] },
  { prop: 'mic', emotion: 'confident', preferredPoses: ['talk', 'explain'], patterns: [/\b(microfoon|stem|toon|podium|mic|microphone|voice|tone|speak up)\b/i] },
  { prop: 'trophy', emotion: 'happy', preferredPoses: ['celebrate', 'clap'], patterns: [/\b(trofee|beker|kampioen|gewonnen|trophy|champion|winner|win big)\b/i] },
  { prop: 'chain', emotion: 'tense', preferredPoses: ['arms_crossed', 'sit_think'], patterns: [/\b(ketting|vast|verslaaf\w*|gewoonte|chain|stuck|trapped|addict\w*)\b/i] },
  { prop: 'moon', emotion: 'curious', preferredPoses: ['sit_think', 'think'], patterns: [/\b(maan|nacht|slapen|wakker|night|sleep|awake|midnight|moon)\b/i] },
  { prop: 'phone', emotion: 'curious', preferredPoses: ['check_watch', 'listen'], patterns: [/\b(telefoon|bericht|appje|sms|phone|text|message|reply|ghost)\b/i] },
  { prop: 'check', emotion: 'happy', preferredPoses: ['nod', 'salute'], patterns: [/\b(bewezen|klaar|correct|check|proven|confirmed|exact rule)\b/i] },
  { prop: 'warning', emotion: 'shocked', preferredPoses: ['shield_pose', 'fall_shock'], patterns: [/\b(rode vlag\w*|red flag\w*|pas op|waarschuwing|gevaar|warning|danger)\b/i] },
  { prop: 'crown', emotion: 'confident', preferredPoses: ['salute', 'arms_crossed'], patterns: [/\b(respect|status|kroon|koning\w*|leider\w*|crown|alpha|authority)\b/i] },
  { prop: 'money', emotion: 'confident', preferredPoses: ['explain', 'point'], patterns: [/\b(geld|waarde|betaal|verdien\w*|invester\w*|money|price|value|rich|worth)\b/i] },
  { prop: 'lock', emotion: 'curious', preferredPoses: ['arms_crossed', 'think'], patterns: [/\b(slot|gesloten|blokkad\w*|vertrouwensbreuk|lock|closed off|guarded)\b/i] },
  { prop: 'target', emotion: 'confident', preferredPoses: ['point', 'lean_in'], patterns: [/\b(doel|doelwit|precies|raak|target|goal|aim)\b/i] },
  { prop: 'lightning', emotion: 'shocked', preferredPoses: ['celebrate', 'hands_up'], patterns: [/\b(bliksem|vonk|energie|instant|meteen|spark|lightning|chemistry|electric)\b/i] },
  { prop: 'star', emotion: 'happy', preferredPoses: ['celebrate', 'clap'], patterns: [/\b(ster|talent|uitblink\w*|geweldig|top|star|shine|amazing)\b/i] },
  { prop: 'scale', emotion: 'curious', preferredPoses: ['shrug', 'think'], patterns: [/\b(balans|weeg|eerlijk|vergelijk|afweging|balance|compare|fair|versus|\bvs\b)\b/i] },
  { prop: 'brain', emotion: 'curious', preferredPoses: ['think', 'sit_think'], patterns: [/\b(brein|hersenen|psycholog\w*|mindset|onbewust|subconscious|brain|mind)\b/i] },
  { prop: 'exclamation', emotion: 'shocked', preferredPoses: ['fall_shock', 'hands_up'], patterns: [/\b(schok|plots|ineens|valkuil|manipul|fout|wrong|trick|trap|shock|suddenly|mistake|never|destroy)\b/i] },
  { prop: 'question', emotion: 'curious', preferredPoses: ['think', 'lean_in'], patterns: [/\?/, /\b(waarom|hoe|wat als|twijfel|onzeker|why|how|wonder|doubt|confused|mystery|question)\b/i] },
  { prop: 'lightbulb', emotion: 'confident', preferredPoses: ['explain', 'point', 'hands_up'], patterns: [/\b(geheim|idee|inzicht|oplossing|doorbraak|slim|hack|secret|idea|insight|solution|breakthrough|realize|smart|genius|power of)\b/i] },
  { prop: 'eye', emotion: 'curious', preferredPoses: ['lean_in', 'point'], patterns: [/\b(oog|ogen|oogcontact|kijk|zie|observer|letten|merk|focus|aandacht|eye|eyes|eye contact|look|watch|notice|observe|attention|spot|stare)\b/i] },
  { prop: 'heart', emotion: 'happy', preferredPoses: ['hug', 'kiss', 'lean_in', 'nod'], patterns: [HUG_RE, KISS_RE, /\b(liefde|hart|gevoel|emotie|vertrouw|warm|love|heart|feel|feeling|emotion|trust|empathy|bond|care|flirt)\b/i] },
  { prop: 'clock', emotion: 'tense', preferredPoses: ['check_watch', 'arms_crossed', 'think'], patterns: [/\b(wacht|tijd|stil|stilte|pauze|seconde|seconden|minuut|uren|dagen|maanden|langzaam|geduld|wait|time|silence|quiet|pause|seconds?|minutes?|days?|hesitate)\b/i] },
  { prop: 'speech', emotion: 'confident', preferredPoses: ['talk', 'whisper', 'explain'], patterns: [DIALOGUE_RE, WHISPER_RE, /\b(woord|woorden|words?|story)\b/i] },
  { prop: 'shield', emotion: 'confident', preferredPoses: ['shield_pose', 'arms_crossed', 'point'], patterns: [SHIELD_POSE_RE, /\b(grens|grenzen|bescherm|verdedig|controle|weerstand|rustig|kalm|sterk|zelfverzekerd|boundary|boundaries|protect|defense|control|calm|strong|confident|armor)\b/i] },
  { prop: 'steps', emotion: 'confident', preferredPoses: ['climb_stairs', 'point', 'explain'], patterns: [/\b(stap|stappen|regel|nummer|eerste|tweede|derde|vijf|drie|groei|resultaat|step|steps|rule|number|first|second|third|fourth|fifth|1|2|3|4|5|growth|result)\b/i] },
];

function splitIntoClauses(script: string): string[] {
  const cleaned = script.replace(/\r\n/g, '\n').trim();
  if (!cleaned) return [];

  const sentences = cleaned
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.replace(/\s+/g, ' ').trim())
    .filter(Boolean);

  const clauses: string[] = [];
  for (const s of sentences) {
    const words = s.split(/\s+/);
    if (words.length <= 18) {
      clauses.push(s);
      continue;
    }
    const parts = s.split(/(?<=[;:\u2014,])\s+/).filter(Boolean);
    if (parts.length <= 1) {
      clauses.push(s);
      continue;
    }
    let acc = '';
    for (const part of parts) {
      if (!acc) {
        acc = part;
      } else if ((acc + ' ' + part).split(/\s+/).length <= 14) {
        acc = `${acc} ${part}`;
      } else {
        if (acc.split(/\s+/).length >= 4) {
          clauses.push(acc);
          acc = part;
        } else {
          acc = `${acc} ${part}`;
        }
      }
    }
    if (acc) clauses.push(acc);
  }
  return clauses;
}

/**
 * Writes a grammatical 2-5 word headline directly from scene intent —
 * NEVER strips stopwords out of narration (which produced broken text like "DON'T NEED ARGUE").
 */
export function writeGrammaticalSceneHeadline(
  sentence: string,
  prop: BeatProp = 'none',
  emotion: BeatEmotion = 'neutral',
): string {
  const low = sentence.toLowerCase();
  const isNl = /\b(jij|je|het|een|maar|niet|waarom|luister|vraag|stilte|boos|rustig)\b/.test(low) &&
    !/\b(the|you|your|when|why|don't|stop|listen|ask|calm)\b/.test(low);

  if (/\b(argue|arguing|shout|shouting|yell|fight|ruzie|schreeuw|bekvecht)\b/.test(low)) {
    return isNl ? 'STOP MET SCHREEUWEN' : 'STOP ARGUING NOW';
  }
  if (/\b(feel attacked|attacked|defensive|aangevallen|verdedig)\b/.test(low)) {
    return isNl ? 'GEVOEL VAN AANVAL' : 'FEEL ATTACKED';
  }
  if (/\b(cross(?:es|ed)?\s+(?:their\s+)?arms|turn(?:s|ed)?\s+away|shut(?:s)?\s+down|armen over elkaar|draait weg)\b/.test(low)) {
    return isNl ? 'SLUIT ZICH AF' : 'WALLS GO UP';
  }
  if (/\b(pause|stop yourself|raise your hand|take a breath|pauze|stop jezelf|adem uit)\b/.test(low)) {
    return isNl ? 'PAUZEER EERST' : 'PAUSE BEFORE REACTING';
  }
  if (/\b(listen|lean in|nod|luister|knik)\b/.test(low)) {
    return isNl ? 'LUISTER ECHT' : 'REALLY LISTEN';
  }
  if (/\b(ask\s+(?:a\s+)?question|questions|vraag|vragen)\b/.test(low)) {
    return isNl ? 'STEL EEN VRAAG' : 'ASK ONE QUESTION';
  }
  if (/\b(love|heart|in love|verliefd|hart|liefde)\b/.test(low)) {
    return isNl ? 'ECHTE AANTREKKINGSKRACHT' : 'REAL CONNECTION';
  }
  if (/\b(silence|quiet|stilte|zwijg)\b/.test(low)) {
    return isNl ? 'GEBRUIK STILTE' : 'HOLD THE SILENCE';
  }
  if (/\b(boundary|say no|grens|grenzen|zeg nee)\b/.test(low)) {
    return isNl ? 'STEL EEN GRENS' : 'SET A BOUNDARY';
  }
  if (/\b(relaxed|calm|peace|both win|win any conversation|ontspannen|rustig|kalm)\b/.test(low)) {
    return isNl ? 'BEIDEN BLIJVEN RUSTIG' : 'STAY CALM, WIN';
  }
  if (/\b(respect|status|kroon)\b/.test(low)) {
    return isNl ? 'WIN DIRECT RESPECT' : 'EARN REAL RESPECT';
  }
  if (prop === 'question') return isNl ? 'STEL DE JUISTE VRAAG' : 'ASK, DON\'T TELL';
  if (prop === 'check') return isNl ? 'DIT WERKT DIRECT' : 'PROBLEM SOLVED';
  if (prop === 'flame' || emotion === 'angry') return isNl ? 'SPANNING LOOPT OP' : 'TEMPER RISES';
  if (prop === 'heart' || emotion === 'in_love') return isNl ? 'ECHTE WARMTE' : 'PURE CONNECTION';
  if (prop === 'shield') return isNl ? 'BLIJF STEVIG STAAN' : 'HOLD YOUR GROUND';
  if (prop === 'warning' || prop === 'exclamation') return isNl ? 'PAS OP HIERMEE' : 'AVOID THIS TRAP';
  if (prop === 'lightbulb') return isNl ? 'DE SLIMME OMSLAG' : 'THE SMART SHIFT';
  if (emotion === 'relaxed') return isNl ? 'BEIDEN ONTSPANNEN' : 'CALM CONTROL';
  return isNl ? 'HOUD DE REGIE' : 'READ THE ROOM';
}

function extractTitleFromSentence(sentence: string, prop: BeatProp = 'none', emotion: BeatEmotion = 'neutral'): string {
  return writeGrammaticalSceneHeadline(sentence, prop, emotion);
}

function isExplicitDialogueBeat(sentence: string): boolean {
  return (
    /^\s*(hij|zij|ze|man|vrouw|vriend|vriendin|ander|persoon\s*[ab]|he|she|guy|girl|friend|other|person\s*[ab]|voice\s*[ab])\s*:/i.test(sentence) ||
    /^\s*["“”][^"“”]{2,}["“”]\s*[.!?]?\s*$/.test(sentence)
  );
}

// Generic poses allowed during non-specific narration beats (keeps special actions strictly context-bound!)
const NEUTRAL_NARRATION_CYCLE: PoseName[] = [
  'explain',
  'think',
  'lean_in',
  'point',
  'arms_crossed',
  'nod',
  'listen',
  'step_back',
  'hands_up',
  'idle',
];

function rankPosesForSentence(sentence: string): PoseName[] {
  const scores = new Map<PoseName, number>();
  for (const p of NEUTRAL_NARRATION_CYCLE) scores.set(p, 0);

  for (const [pose, res] of Object.entries(POSE_KEYWORDS) as Array<[PoseName, RegExp[] | undefined]>) {
    if (!res) continue;
    for (const re of res) {
      if (re.test(sentence)) {
        scores.set(pose, (scores.get(pose) ?? 0) + 4);
      }
    }
  }

  for (const cue of SEMANTIC_INTENTS) {
    if (cue.patterns.some((p) => p.test(sentence))) {
      cue.preferredPoses.forEach((pp, i) => {
        scores.set(pp, (scores.get(pp) ?? 0) + Math.max(1, 3 - i));
      });
    }
  }

  if (sentence.includes('?')) {
    scores.set('think', (scores.get('think') ?? 0) + 3);
    scores.set('lean_in', (scores.get('lean_in') ?? 0) + 2);
  } else if (sentence.includes('!')) {
    scores.set('hands_up', (scores.get('hands_up') ?? 0) + 2);
    scores.set('point', (scores.get('point') ?? 0) + 2);
  }

  return [...scores.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([pose]) => pose);
}

function detectIntentForSentence(sentence: string, poseA: PoseName): { prop: BeatProp; emotion: BeatEmotion } {
  for (const cue of SEMANTIC_INTENTS) {
    if (cue.patterns.some((re) => re.test(sentence))) {
      return { prop: cue.prop, emotion: cue.emotion };
    }
  }
  return { prop: 'none', emotion: defaultEmotionForPose(poseA) };
}

function pickPartnerPose(
  poseA: PoseName,
  sentence: string,
  prevPoseB: PoseName | null,
): { poseB: PoseName; emotionB: BeatEmotion } {
  if (HUG_RE.test(sentence)) return { poseB: 'hug', emotionB: 'happy' };
  if (KISS_RE.test(sentence)) return { poseB: 'kiss', emotionB: 'in_love' };
  if (NO_SELF_CONTROL_RE.test(sentence) || WALK_AND_PUNCH_RE.test(sentence)) return { poseB: 'fall_shock', emotionB: 'shocked' };
  if (PUNCH_RE.test(sentence)) return { poseB: 'fall_shock', emotionB: 'shocked' };
  if (MANIPULATE_RE.test(sentence)) return { poseB: 'cower_small', emotionB: 'anxious' };
  if (GOSSIP_RE.test(sentence)) return { poseB: 'turn_away', emotionB: 'sad' };
  if (PHONE_IGNORE_RE.test(sentence)) return { poseB: 'slump_sad', emotionB: 'sad' };
  if (BRAG_EGO_RE.test(sentence)) return { poseB: 'cower_small', emotionB: 'anxious' };
  if (DOOR_SLAM_RE.test(sentence)) return { poseB: 'step_back', emotionB: 'shocked' };
  if (WHISPER_RE.test(sentence)) return { poseB: 'listen', emotionB: 'curious' };
  if (SHOUT_RE.test(sentence)) return { poseB: 'cower_small', emotionB: 'anxious' };
  if (ARGUE_RE.test(sentence)) return { poseB: 'argue', emotionB: 'angry' };
  if (WALK_TOWARD_RE.test(sentence)) return { poseB: 'walk_toward', emotionB: 'confident' };
  if (WAVE_RE.test(sentence)) return { poseB: 'wave', emotionB: 'happy' };
  if (isExplicitDialogueBeat(sentence) || poseA === 'talk') {
    return { poseB: 'listen', emotionB: 'curious' };
  }
  if (/\b(loopt? weg|walk away|verlaat|pull away)\b/i.test(sentence) && poseA !== 'walk_away') {
    return { poseB: 'walk_away', emotionB: 'tense' };
  }

  const candidatesByA: Partial<Record<PoseName, PoseName[]>> = {
    explain: ['nod', 'listen', 'think'],
    think: ['lean_in', 'explain', 'arms_crossed'],
    lean_in: ['step_back', 'nod', 'arms_crossed'],
    point: ['step_back', 'nod', 'hands_up'],
    arms_crossed: ['explain', 'walk_away', 'step_back'],
    step_back: ['lean_in', 'point', 'arms_crossed'],
    walk_away: ['arms_crossed', 'step_back', 'think'],
    nod: ['explain', 'lean_in', 'listen'],
    hands_up: ['step_back', 'nod', 'point'],
    listen: ['talk', 'explain', 'nod'],
    shield_pose: ['step_back', 'arms_crossed', 'point'],
    shrug: ['think', 'explain', 'nod'],
    facepalm: ['shrug', 'listen', 'nod'],
    celebrate: ['wave', 'hands_up', 'nod'],
    idle: ['explain', 'nod', 'listen'],
  };

  const list = candidatesByA[poseA] ?? ['nod', 'listen', 'think'];
  const nonRepeat = list.find((p) => p !== prevPoseB && p !== poseA) ?? list[0];
  let emotionB = defaultEmotionForPose(nonRepeat);
  if (poseA === 'point' && nonRepeat === 'step_back') emotionB = 'tense';
  if (poseA === 'explain' && nonRepeat === 'nod') emotionB = 'happy';
  return { poseB: nonRepeat, emotionB };
}

/**
 * Analyseert het script lokaal tot een gecontroleerde, hybride beat-choreografie:
 * zachte dagelijkse gebaren voor uitleg, en rijke interacties (naar elkaar toe lopen,
 * praten, bekvechten, vuist, knuffel, kus) UITSLUITEND wanneer de tekst er inhoudelijk om vraagt.
 */
export function splitScriptToBeats(script: string): Beat[] {
  const clauses = splitIntoClauses(script);
  if (clauses.length === 0) return [];

  const soloPositions: FigureAt[] = ['center', 'left', 'right', 'center'];
  let soloPosCursor = 0;
  let prevPoseA: PoseName | null = null;
  let prevPoseB: PoseName | null = null;
  let prevWasTwo = false;
  let sameLayoutStreak = 0;
  let prevHadArrow = false;
  let prevProp: BeatProp = 'none';
  let consecutiveTitles = 0;

  return clauses.map((say, idx) => {
    const isFirst = idx === 0;
    const isLast = idx === clauses.length - 1;
    const ranked = rankPosesForSentence(say);

    const isAngryGroup = ANGRY_GROUP_RE.test(say);
    const isLitter = LITTER_TRASH_RE.test(say);
    const isNoControl = NO_SELF_CONTROL_RE.test(say);
    const isManip = MANIPULATE_RE.test(say);
    const isPhoneIgnore = PHONE_IGNORE_RE.test(say);
    const isMask = WEAR_MASK_RE.test(say);
    const isOverthink = OVERTHINK_RE.test(say);
    const isPeoplePlease = PEOPLE_PLEASE_RE.test(say);
    const isBrag = BRAG_EGO_RE.test(say);
    const isGossip = GOSSIP_RE.test(say);
    const isProcrastinate = PROCRASTINATE_RE.test(say);
    const isSadLonely = SAD_LONELY_RE.test(say);
    const isInLove = IN_LOVE_RE.test(say);

    const mustPair =
      !isAngryGroup &&
      !isLitter &&
      (HUG_RE.test(say) ||
        KISS_RE.test(say) ||
        WALK_AND_PUNCH_RE.test(say) ||
        isNoControl ||
        PUNCH_RE.test(say) ||
        isManip ||
        isPhoneIgnore ||
        isGossip ||
        ARGUE_RE.test(say) ||
        SHOUT_RE.test(say) ||
        WHISPER_RE.test(say) ||
        WALK_TOWARD_RE.test(say) ||
        isExplicitDialogueBeat(say));

    let poseA: PoseName = ranked[0] ?? NEUTRAL_NARRATION_CYCLE[idx % NEUTRAL_NARRATION_CYCLE.length];
    if (isLitter) poseA = 'litter_trash';
    else if (isAngryGroup) poseA = 'shout';
    else if (isNoControl || WALK_AND_PUNCH_RE.test(say)) poseA = 'walk_and_punch';
    else if (PUNCH_RE.test(say)) poseA = 'punch';
    else if (isManip) poseA = 'pull_strings';
    else if (isGossip) poseA = 'gossip_whisper';
    else if (isPhoneIgnore) poseA = 'scroll_phone';
    else if (isMask) poseA = 'wear_mask';
    else if (isBrag) poseA = 'brag_tall';
    else if (isPeoplePlease) poseA = 'cower_small';
    else if (SIT_THINK_RE.test(say)) poseA = 'sit_think';
    else if (isSadLonely) poseA = 'slump_sad';
    else if (isOverthink) poseA = 'sit_think';
    else if (isProcrastinate) poseA = 'check_watch';
    else if (HUG_RE.test(say)) poseA = 'hug';
    else if (KISS_RE.test(say)) poseA = 'kiss';
    else if (DOOR_SLAM_RE.test(say)) poseA = 'door_slam';
    else if (CLIMB_STAIRS_RE.test(say)) poseA = 'climb_stairs';
    else if (WHISPER_RE.test(say)) poseA = 'whisper';
    else if (CLAP_RE.test(say)) poseA = 'clap';
    else if (SALUTE_RE.test(say)) poseA = 'salute';
    else if (CHECK_WATCH_RE.test(say)) poseA = 'check_watch';
    else if (FALL_SHOCK_RE.test(say)) poseA = 'fall_shock';
    else if (OPEN_DOOR_RE.test(say)) poseA = 'open_door';
    else if (SHOUT_RE.test(say)) poseA = 'shout';
    else if (ARGUE_RE.test(say)) poseA = 'argue';
    else if (WALK_TOWARD_RE.test(say)) poseA = 'walk_toward';
    else if (isExplicitDialogueBeat(say)) poseA = 'talk';
    else if (poseA === prevPoseA || (idx > 0 && poseA === 'idle' && ranked[1])) {
      poseA =
        ranked.find((p) => p !== prevPoseA && NEUTRAL_NARRATION_CYCLE.includes(p)) ??
        NEUTRAL_NARRATION_CYCLE[idx % NEUTRAL_NARRATION_CYCLE.length];
    }

    const intent = detectIntentForSentence(say, poseA);
    let emotionA: BeatEmotion = intent.emotion;
    if (isInLove) emotionA = 'in_love';
    else if (isAngryGroup || poseA === 'shout') emotionA = 'angry';
    else if (isLitter || isBrag || isManip) emotionA = 'arrogant';
    else if (isMask) emotionA = 'ashamed';
    else if (isOverthink) emotionA = 'overwhelmed';
    else if (isPeoplePlease) emotionA = 'anxious';
    else if (isSadLonely) emotionA = 'sad';
    else if (poseA === 'hug' || poseA === 'kiss' || poseA === 'celebrate' || poseA === 'wave' || poseA === 'clap') emotionA = 'happy';
    else if (poseA === 'punch' || poseA === 'walk_and_punch' || poseA === 'door_slam' || poseA === 'argue') emotionA = 'angry';
    else if (poseA === 'fall_shock') emotionA = 'shocked';

    let scenicAction: ScenicAction | undefined;
    if (isAngryGroup) scenicAction = 'table_group';
    else if (isLitter) scenicAction = 'trash_bin';
    else if (isManip) scenicAction = 'puppet_strings';
    else if (isPhoneIgnore) scenicAction = 'phone_glow';
    else if (isBrag) scenicAction = 'pedestal';
    else if (isGossip) scenicAction = 'gossip_arcs';
    else if (isProcrastinate) scenicAction = 'clock_giant';

    let fxA: FigureFx | undefined;
    if (poseA === 'shout') fxA = 'dragon_shout';
    else if (isInLove) fxA = 'love_hearts';
    else if (isOverthink) fxA = 'overthink_spiral';
    else if (isSadLonely) fxA = 'gloom_lines';
    else if (isPeoplePlease) fxA = 'sweat_drops';
    else if (poseA === 'celebrate') fxA = 'sparkles';

    let prop: BeatProp = intent.prop;
    if (scenicAction) {
      // Keep vivid situational scenes uncluttered by floating icon bubbles
      prop = 'none';
    } else if (prop === 'none' && (isFirst || isLast || idx % 3 === 0)) {
      const fallbackProps: BeatProp[] = ['lightbulb', 'eye', 'steps', 'brain', 'speech'];
      prop = fallbackProps[idx % fallbackProps.length];
    }
    if (prop !== 'none' && prop === prevProp) {
      prop = 'none';
    }
    if (poseA === 'hug' || poseA === 'kiss') {
      prop = 'none';
    }

    const semanticTwo = mustPair || TWO_PERSON_RE.test(say);
    let useTwo = !isAngryGroup && !isLitter && (mustPair || semanticTwo || (idx % 3 === 1 && !isFirst && !isLast));
    if (!mustPair && !isAngryGroup && !isLitter && idx > 0 && semanticTwo === prevWasTwo) {
      sameLayoutStreak += 1;
      if (sameLayoutStreak >= 2) {
        useTwo = !prevWasTwo;
        sameLayoutStreak = 0;
      }
    } else {
      sameLayoutStreak = 0;
    }

    let figures: BeatFigure[];
    let poseB: PoseName | null = null;
    const scaleA: number | undefined = isAngryGroup
      ? 1.48
      : isPeoplePlease
        ? 0.78
        : isManip
          ? 1.24
          : isBrag
            ? 1.15
            : undefined;
    if (useTwo) {
      const partner = pickPartnerPose(poseA, say, prevPoseB);
      poseB = partner.poseB;
      const flipRoles = !mustPair && idx % 2 === 1;
      const figA: BeatFigure = {
        who: 'a',
        pose: poseA,
        at: flipRoles ? 'right' : 'left',
        emotion: emotionA,
        ...(scaleA ? { scale: scaleA } : {}),
        ...(fxA ? { fx: fxA } : {}),
      };
      const figB: BeatFigure = {
        who: 'b',
        pose: poseB,
        at: flipRoles ? 'left' : 'right',
        emotion: partner.emotionB,
        ...(isManip ? { scale: 0.76 } : {}),
      };
      figures = [figA, figB];
    } else {
      const at = isAngryGroup || isLitter ? 'left' : soloPositions[soloPosCursor % soloPositions.length];
      soloPosCursor += 1;
      figures = [
        {
          who: 'a',
          pose: poseA,
          at,
          emotion: emotionA,
          ...(scaleA ? { scale: scaleA } : {}),
          ...(fxA ? { fx: fxA } : {}),
        },
      ];
    }

    let arrow: BeatArrow | undefined;
    const suppressArrow =
      Boolean(scenicAction) ||
      poseA === 'hug' ||
      poseA === 'kiss' ||
      poseA === 'punch' ||
      poseA === 'walk_and_punch' ||
      poseA === 'door_slam' ||
      poseA === 'climb_stairs' ||
      poseA === 'argue' ||
      poseA === 'shout';
    const isDirectional =
      poseA === 'point' || poseA === 'lean_in' || poseA === 'step_back' || poseB === 'walk_away' || poseA === 'hands_up';
    if (!suppressArrow && !prevHadArrow && prop === 'none' && (isDirectional || idx % 2 === 0 || isLast)) {
      if (useTwo) {
        arrow = poseA === 'step_back' ? { from: 'b', to: 'a' } : { from: 'a', to: 'b' };
      } else {
        arrow = { from: 'a', to: 'a' };
      }
    }

    let lighting: SceneLighting = 'default';
    if (isFirst) {
      lighting = useTwo ? 'dual_spot' : 'spotlight';
    } else if (poseA === 'hug' || poseA === 'kiss') {
      lighting = 'warm_glow';
    } else if (poseA === 'punch' || poseA === 'walk_and_punch' || poseA === 'door_slam' || poseA === 'fall_shock' || poseA === 'shout') {
      lighting = 'dramatic';
    } else if (poseA === 'celebrate' || poseA === 'clap' || poseA === 'salute' || isLast) {
      lighting = 'halo';
    } else if (useTwo && (poseA === 'argue' || poseA === 'talk' || poseA === 'whisper')) {
      lighting = 'dual_spot';
    } else if (poseA === 'sit_think' || poseA === 'climb_stairs' || poseA === 'open_door' || scenicAction) {
      lighting = 'spotlight';
    }

    const hasCue = /\b(maar|eigenlijk|realiteit|waarheid|oplossing|geheim|actie|leiding|stilte|but|truth|secret|lead|power|trick|argue|listen|question|calm|win)\b/i.test(say);
    const wantsTitle = isFirst || isLast || (consecutiveTitles < 2 && (hasCue || idx % 2 === 0));
    const title = wantsTitle ? extractTitleFromSentence(say, prop, emotionA) : '';

    prevPoseA = poseA;
    prevPoseB = poseB;
    prevWasTwo = useTwo;
    prevHadArrow = Boolean(arrow);
    prevProp = prop;
    consecutiveTitles = title ? consecutiveTitles + 1 : 0;

    return {
      say,
      figures,
      ...(arrow ? { arrow } : {}),
      ...(prop !== 'none' ? { prop } : {}),
      ...(lighting !== 'default' ? { lighting } : {}),
      ...(scenicAction ? { scenicAction } : {}),
      title,
    };
  });
}

export function estimateBeatSeconds(say: string, tempo: VideoTempo): number {
  const words = say.trim().split(/\s+/).filter(Boolean).length;
  if (words === 0) return 1.5;
  const wps = tempo === 'rustig' ? 1.9 : tempo === 'snel' ? 3.1 : 2.5;
  const pause = tempo === 'rustig' ? 0.45 : tempo === 'snel' ? 0.25 : 0.35;
  return Math.max(1.4, Math.round((words / wps + pause) * 10) / 10);
}

export function sanitizeBeats(beats: Beat[]): Beat[] {
  return beats.map((b) => {
    const rawFigs = Array.isArray(b.figures) && b.figures.length > 0
      ? b.figures.slice(0, 2)
      : [{ who: 'a' as FigureWho, pose: 'idle' as const, at: 'center' as FigureAt }];

    const figures: BeatFigure[] = rawFigs.map((f, idx) => {
      const cleanPose = sanitizePose(f.pose);
      const cleanEmotion = sanitizeEmotion(f.emotion) ?? defaultEmotionForPose(cleanPose);
      const figOut: BeatFigure = {
        who: f.who === 'b' ? 'b' : idx === 1 ? 'b' : 'a',
        pose: cleanPose,
        at: f.at === 'left' || f.at === 'right' || f.at === 'center' ? f.at : 'center',
        emotion: cleanEmotion,
      };
      if (typeof f.scale === 'number' && Number.isFinite(f.scale)) {
        figOut.scale = Math.max(0.45, Math.min(1.85, f.scale));
      }
      const cleanFx = sanitizeFigureFx(f.fx);
      if (cleanFx) {
        figOut.fx = cleanFx;
      }
      if (f.accessory === 'yellow_scarf' || f.accessory === 'plain') {
        figOut.accessory = f.accessory as CharacterAccessory;
      }
      return figOut;
    });

    const out: Beat = {
      say: String(b.say || '').trim(),
      figures,
      title: normalizeBeatTitle(String(b.title || '')),
    };

    const cleanProp = sanitizeProp(b.prop);
    if (cleanProp !== 'none') {
      out.prop = cleanProp;
    }

    const cleanLighting = sanitizeLighting(b.lighting);
    if (cleanLighting !== 'default') {
      out.lighting = cleanLighting;
    }

    const cleanCam = sanitizeCamera(b.camera);
    if (cleanCam !== 'normal') {
      out.camera = cleanCam;
    }
    if (b.cameraFocus === 'a' || b.cameraFocus === 'b' || b.cameraFocus === 'center') {
      out.cameraFocus = b.cameraFocus;
    }
    if (
      b.barrier === 'growing' ||
      b.barrier === 'tall' ||
      b.barrier === 'cracking' ||
      b.barrier === 'breaking' ||
      b.barrier === 'gone'
    ) {
      out.barrier = b.barrier as BarrierState;
    }
    if (b.contrastTone === 'wrong' || b.contrastTone === 'pause' || b.contrastTone === 'right') {
      out.contrastTone = b.contrastTone as ContrastTone;
    }
    if (b.roomSetting === 'conversation_room') {
      out.roomSetting = b.roomSetting as RoomSetting;
    }
    const cleanScenic = sanitizeScenicAction(b.scenicAction);
    if (cleanScenic) {
      out.scenicAction = cleanScenic;
    }
    if (
      b.storyStage === 'problem' ||
      b.storyStage === 'reaction' ||
      b.storyStage === 'turning_point' ||
      b.storyStage === 'new_behaviour' ||
      b.storyStage === 'result'
    ) {
      out.storyStage = b.storyStage as StoryStage;
    }
    if (typeof b.silentVisual === 'string' && b.silentVisual.trim().length > 0) {
      out.silentVisual = b.silentVisual.trim();
    }

    if (Array.isArray(b.speechBubbles) && b.speechBubbles.length > 0) {
      const bubbles: BeatSpeechBubble[] = b.speechBubbles
        .slice(0, 2)
        .filter((sb) => sb && typeof sb.text === 'string' && sb.text.trim().length > 0)
        .map((sb) => {
          const style: SpeechBubbleStyle =
            sb.style === 'shout' || sb.style === 'question' || sb.style === 'check' ? sb.style : 'normal';
          return {
            who: sb.who === 'b' ? 'b' : 'a',
            text: sb.text.trim().slice(0, 32),
            style,
          };
        });
      if (bubbles.length > 0) {
        out.speechBubbles = bubbles;
      }
    }

    if (b.arrow && (b.arrow.from === 'a' || b.arrow.from === 'b') && (b.arrow.to === 'a' || b.arrow.to === 'b')) {
      out.arrow = { from: b.arrow.from, to: b.arrow.to };
    }
    return out;
  });
}

const DECORATIVE_PROPS = new Set<BeatProp>(['heart', 'broken_heart', 'question', 'exclamation', 'star', 'lightning']);
const REQUIRED_STORY_STAGES: StoryStage[] = ['problem', 'reaction', 'turning_point', 'new_behaviour', 'result'];

export interface SilentStoryCheckResult {
  ok: boolean;
  issues: string[];
  hasTwoConsistentCharacters: boolean;
  hasConsistentPositions: boolean;
  hasConsistentSetting: boolean;
  hasContrastPair: boolean;
  hasDecorativeProps: boolean;
  hasAllFiveStages: boolean;
  hasBarrierArc: boolean;
  scenesWithDescriptions: number;
  totalScenes: number;
}

export function validateSilentStory(beats: Beat[]): SilentStoryCheckResult {
  const safe = sanitizeBeats(beats);
  const issues: string[] = [];

  const hasTwoConsistentCharacters = safe.length > 0 && safe.every((b) => {
    const a = b.figures.find((f) => f.who === 'a');
    const c = b.figures.find((f) => f.who === 'b');
    return Boolean(a && c && a.accessory === 'yellow_scarf' && c.accessory === 'plain');
  });
  if (!hasTwoConsistentCharacters) {
    issues.push('Every scene must show both Figure A (yellow scarf) and Figure B (plain) — no solo advice shots.');
  }

  const hasConsistentPositions = safe.length > 0 && safe.every((b) => {
    const a = b.figures.find((f) => f.who === 'a');
    const c = b.figures.find((f) => f.who === 'b');
    return Boolean(a && c && a.at === 'left' && c.at === 'right');
  });
  if (!hasConsistentPositions) {
    issues.push('Characters must keep consistent screen positions (A on left, B on right).');
  }

  const hasConsistentSetting = safe.length > 0 && safe.every((b) => b.roomSetting === 'conversation_room');
  if (!hasConsistentSetting) {
    issues.push('All scenes must share the same consistent room setting for visual contrast.');
  }

  const hasContrastPair = safe.some((b) => b.contrastTone === 'wrong') && safe.some((b) => b.contrastTone === 'right');
  if (!hasContrastPair) {
    issues.push('Must contrast the wrong way and the right way in the same setting.');
  }

  const decorativeHits = safe.filter((b) => b.prop && DECORATIVE_PROPS.has(b.prop));
  const hasDecorativeProps = decorativeHits.length > 0;
  if (hasDecorativeProps) {
    issues.push(`Remove decorative symbols (${decorativeHits.map((d) => d.prop).join(', ')}). Use only causal visuals.`);
  }

  const presentStages = new Set(safe.map((b) => b.storyStage).filter(Boolean));
  const hasAllFiveStages = REQUIRED_STORY_STAGES.every((s) => presentStages.has(s));
  if (!hasAllFiveStages) {
    const missing = REQUIRED_STORY_STAGES.filter((s) => !presentStages.has(s));
    issues.push(`Missing silent-story stage(s): ${missing.join(', ')}.`);
  }

  const barriers = new Set(safe.map((b) => b.barrier).filter(Boolean));
  const hasBarrierArc =
    (barriers.has('growing') || barriers.has('tall')) &&
    (barriers.has('cracking') || barriers.has('breaking') || barriers.has('gone'));
  if (!hasBarrierArc) {
    issues.push('Barrier wall should grow during conflict and crack/break during understanding.');
  }

  const scenesWithDescriptions = safe.filter((b) => Boolean(b.silentVisual && b.silentVisual.trim().length >= 16)).length;
  if (scenesWithDescriptions < safe.length) {
    issues.push(`Only ${scenesWithDescriptions}/${safe.length} scenes have pure visual (no-voiceover) descriptions.`);
  }

  return {
    ok: issues.length === 0,
    issues,
    hasTwoConsistentCharacters,
    hasConsistentPositions,
    hasConsistentSetting,
    hasContrastPair,
    hasDecorativeProps,
    hasAllFiveStages,
    hasBarrierArc,
    scenesWithDescriptions,
    totalScenes: safe.length,
  };
}

export interface StoryboardSceneValidation {
  index: number;
  headline: string;
  durationSec: number;
  issues: string[];
  ok: boolean;
}

export interface StoryboardValidationReport {
  ok: boolean;
  totalDurationSec: number;
  maxShotSec: number;
  hasForbiddenOutro: boolean;
  scenes: StoryboardSceneValidation[];
  summaryIssues: string[];
}

const FORBIDDEN_OUTRO_RE = /\b(follow for more|like and follow|subscribe|volg voor meer|abonneer)\b/i;

const EMOTION_SYMBOL_ALLOWLIST: Record<BeatEmotion, BeatProp[]> = {
  angry: ['flame', 'warning', 'exclamation', 'fist', 'lightning', 'none', 'speech'],
  tense: ['warning', 'flame', 'shield', 'clock', 'hourglass', 'broken_heart', 'chain', 'exclamation', 'lock', 'phone', 'speech', 'none'],
  shocked: ['exclamation', 'warning', 'lightning', 'question', 'none', 'speech'],
  curious: ['question', 'eye', 'lightbulb', 'brain', 'mirror', 'phone', 'mask', 'scale', 'speech', 'none', 'clock'],
  confident: ['shield', 'crown', 'target', 'key', 'lightbulb', 'speech', 'check', 'compass', 'mic', 'stairs', 'steps', 'trophy', 'none', 'magnet', 'money', 'clock', 'hourglass'],
  happy: ['heart', 'check', 'star', 'trophy', 'magnet', 'lightbulb', 'speech', 'none'],
  in_love: ['heart', 'star', 'magnet', 'none', 'eye', 'speech'],
  relaxed: ['check', 'heart', 'speech', 'compass', 'lightbulb', 'shield', 'crown', 'none'],
  sad: ['moon', 'broken_heart', 'clock', 'hourglass', 'chain', 'none', 'speech'],
  ashamed: ['mask', 'warning', 'moon', 'chain', 'none', 'speech'],
  anxious: ['clock', 'hourglass', 'warning', 'brain', 'exclamation', 'none', 'speech'],
  arrogant: ['crown', 'trophy', 'warning', 'flame', 'none', 'speech'],
  disgusted: ['warning', 'exclamation', 'mask', 'none', 'speech'],
  overwhelmed: ['brain', 'clock', 'hourglass', 'warning', 'exclamation', 'none', 'speech'],
  neutral: [...ALLOWED_PROPS],
};

export function validateSceneStoryboard(
  beat: Beat,
  index: number,
  tempo: VideoTempo,
  durationOverride?: number,
): StoryboardSceneValidation {
  const issues: string[] = [];
  const headlineWords = (beat.title || '').trim().split(/\s+/).filter(Boolean);
  const dur = durationOverride && durationOverride > 0 ? durationOverride : estimateBeatSeconds(beat.say, tempo);

  if (headlineWords.length < 2 || headlineWords.length > 5) {
    issues.push(`Headline "${beat.title}" should be 2-5 words (got ${headlineWords.length}).`);
  }
  if (/\b(DON'T NEED ARGUE|HERE'S TRICK STAY)\b/i.test(beat.title || '')) {
    issues.push(`Headline "${beat.title}" looks word-stripped instead of grammatical.`);
  }
  if (!Array.isArray(beat.figures) || beat.figures.length === 0) {
    issues.push('Scene must specify at least one figure with pose and emotion.');
  }
  if (dur > 2.5) {
    issues.push(`Shot duration ${dur.toFixed(1)}s exceeds 2.5s limit.`);
  }
  if (FORBIDDEN_OUTRO_RE.test(beat.say || '')) {
    issues.push('Contains forbidden outro CTA (e.g. "Follow for more").');
  }

  const prop = sanitizeProp(beat.prop);
  const primaryEmotion = beat.figures[0]?.emotion ?? defaultEmotionForPose(beat.figures[0]?.pose ?? 'idle');
  const allowedProps = EMOTION_SYMBOL_ALLOWLIST[primaryEmotion] ?? ALLOWED_PROPS;
  if (prop !== 'none' && !allowedProps.includes(prop)) {
    issues.push(`Symbol "${prop}" clashes with emotion "${primaryEmotion}".`);
  }

  // Voice-over mismatch guards for key emotional cues
  const lowSay = (beat.say || '').toLowerCase();
  if (/\b(angry|shout|yell|argue|furious)\b/.test(lowSay) && primaryEmotion === 'happy') {
    issues.push('Voice-over describes anger/arguing, but figure emotion is "happy".');
  }
  if (/\b(listen|nod)\b/.test(lowSay) && beat.figures.every((f) => f.pose === 'shout' || f.pose === 'argue')) {
    issues.push('Voice-over describes listening, but figures are shouting/arguing.');
  }

  return {
    index,
    headline: beat.title,
    durationSec: dur,
    issues,
    ok: issues.length === 0,
  };
}

export function validateFullStoryboard(
  beats: Beat[],
  tempo: VideoTempo,
  realDurations?: number[] | null,
): StoryboardValidationReport {
  const safe = sanitizeBeats(beats);
  const scenes = safe.map((b, i) =>
    validateSceneStoryboard(b, i, tempo, Array.isArray(realDurations) ? realDurations[i] : undefined),
  );
  const totalDurationSec = Math.round(scenes.reduce((s, sc) => s + sc.durationSec, 0) * 10) / 10;
  const maxShotSec = scenes.reduce((m, sc) => Math.max(m, sc.durationSec), 0);
  const hasForbiddenOutro = safe.some((b) => FORBIDDEN_OUTRO_RE.test(b.say || ''));
  const summaryIssues: string[] = [];
  if (totalDurationSec < 20 || totalDurationSec > 26) {
    summaryIssues.push(`Total duration ${totalDurationSec}s is outside 20-26s target.`);
  }
  if (maxShotSec > 2.5) {
    summaryIssues.push(`Longest shot is ${maxShotSec.toFixed(1)}s (> 2.5s limit).`);
  }
  if (hasForbiddenOutro) {
    summaryIssues.push('Script contains forbidden outro CTA.');
  }
  return {
    ok: summaryIssues.length === 0 && scenes.every((s) => s.ok),
    totalDurationSec,
    maxShotSec,
    hasForbiddenOutro,
    scenes,
    summaryIssues,
  };
}

export interface TimelineBeat {
  index: number;
  beat: Beat;
  startFrame: number;
  endFrame: number;
  durationFrames: number;
  durationSec: number;
}

export interface SceneTimeline {
  fps: number;
  totalFrames: number;
  totalSeconds: number;
  items: TimelineBeat[];
}

export function buildSceneTimeline(
  beats: Beat[],
  tempo: VideoTempo,
  realDurations?: number[] | null,
): SceneTimeline {
  const safeBeats = sanitizeBeats(beats);
  const items: TimelineBeat[] = [];
  let cumSec = 0;
  let prevEndFrame = 0;

  for (let i = 0; i < safeBeats.length; i++) {
    const beat = safeBeats[i];
    const hasReal = Array.isArray(realDurations) && typeof realDurations[i] === 'number' && realDurations[i] > 0;
    const durSec = hasReal ? realDurations[i] : estimateBeatSeconds(beat.say, tempo);
    cumSec += durSec;
    const endFrame = Math.max(prevEndFrame + 1, Math.round(cumSec * FPS));
    items.push({
      index: i,
      beat,
      startFrame: prevEndFrame,
      endFrame,
      durationFrames: endFrame - prevEndFrame,
      durationSec: durSec,
    });
    prevEndFrame = endFrame;
  }

  return {
    fps: FPS,
    totalFrames: Math.max(1, prevEndFrame),
    totalSeconds: Math.round(cumSec * 100) / 100,
    items,
  };
}

export function findBeatAtFrame(timeline: SceneTimeline, frame: number): { item: TimelineBeat; localFrame: number } | null {
  if (timeline.items.length === 0) return null;
  const clamped = Math.max(0, Math.min(timeline.totalFrames - 1, Math.floor(frame)));
  for (const item of timeline.items) {
    if (clamped >= item.startFrame && clamped < item.endFrame) {
      return { item, localFrame: clamped - item.startFrame };
    }
  }
  const last = timeline.items[timeline.items.length - 1];
  return { item: last, localFrame: Math.max(0, last.durationFrames - 1) };
}
