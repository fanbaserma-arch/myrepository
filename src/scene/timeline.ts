import { defaultEmotionForPose, sanitizeEmotion, sanitizePose } from './poses';
import { sanitizeMotionCard, sanitizeStylePalette } from './hyperMotion';
import { SECTION_CARD_DURATION_SEC, splitScriptWithSections } from './sectionCard';
import { isStructuredBeatScript, splitStructuredScriptToBeats } from './structuredScript';
import { analyzePronounRoles } from './pronounRoles';
import {
  ALLOWED_CAMERAS,
  ALLOWED_FIGURE_FX,
  ALLOWED_LIGHTINGS,
  ALLOWED_PROPS,
  ALLOWED_ROOM_SETTINGS,
  ALLOWED_SCENIC_ACTIONS,
  BarrierState,
  Beat,
  BeatArrow,
  BeatBystanderGroup,
  BeatCamera,
  BeatEmotion,
  BeatFigure,
  BeatProp,
  BeatSpeechBubble,
  BystanderGroupTone,
  CharacterAccessory,
  ContrastTone,
  FigureAt,
  FigureFx,
  FigureGender,
  FigureWho,
  PoseName,
  RoomSetting,
  SceneLighting,
  ScenicAction,
  SpeechBubbleStyle,
  StoryStage,
  VideoFormat,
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

export function sanitizeRoomSetting(setting: unknown): RoomSetting {
  if (typeof setting === 'string' && (ALLOWED_ROOM_SETTINGS as readonly string[]).includes(setting)) {
    return setting as RoomSetting;
  }
  return 'none';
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

export const GIRL_KEYWORD_RE = /\b(meisje|meisjes|vrouw|vrouwen|dame|dames|vriendin|vriendinnen|girl|girls|woman|women|lady|ladies|girlfriend|girlfriends|she|her)\b/i;
export const DATING_APPROACH_RE = /\b(approach\w*|aanspreken|afstappen|versieren|date|dating|crush|flirt\w*|verliefd\w*|in\s+love|liefde\w*|love|liken|liket|liking\w*|likes?\s+(?:you|her|him|someone|a\s+girl|me|each\s+other)|make\s+(?:her|him|someone|them|people)\s+(?:to\s+)?like|get\s+(?:her|him|someone)\s+to\s+like|want\s+(?:her|him|someone)\s+to\s+like|if\s+(?:she|someone|they)\s+likes?|whether\s+(?:she|someone|they)\s+likes?|signs?\s+(?:she|someone)\s+likes?|leuk\s+vind\w*|vindt?\s+.*?\s*leuk|iemand\s+leuk|aardig\s+vind\w*|gek\s+op\s+(?:haar|jou|iemand)|haar\s+(?:krijgen|veroveren)|het\s+meisje\s+krijgen|attract\w*|aantrekk\w*|romant\w*|relatie|relationship|win\s+(?:her|someone)(?:\s+over)?|get\s+(?:the\s+)?girl|hartjes|knuffel\w*|omhelz\w*|hugs?|hugging|kiss\w*|kus\w*|zoen\w*)\b/i;
export const DARK_PSYCHOLOGY_RE = /\b(?:dark\s+psychology|dark\s+side|dark\s+triad|dark\s+empath|manipulat\w*|gaslight\w*|narcissis\w*|narcist\w*|psychopath\w*|psychopaat\w*|sociopath\w*|sociopaat\w*|machiavell\w*|mind\s+games?|machtsspel\w*|brainwash\w*|hersenspoel\w*|love\s+bomb\w*|silent\s+treatment|guilt\s+trip\w*|schuldgevoel\w*|coerc\w*|puppet\s+master|marionet\w*|pull(?:s|ed|ing)?\s+(?:their|the|your|his|her)\s+strings?|predator\w*|devil|duivel\w*|demon\w*|horror\w*|nightmare\w*|nachtmerrie\w*|monster\w*|sinister\w*|evil|kwaad\w*|giftig\w*|toxic|poison\w*|vergif\w*|valstrik\w*|terror\w*|donkere\s+psychologie|angstzaai\w*|fear\s+tactic\w*|psychological\s+warfare)\b/i;
export const DEVIL_SCARE_RE = /\b(?:scare[sd]?|scaring|jump\s*scare\w*|terrif(?:y|ies|ied|ying)|frighten\w*|spook\w*|intimidat\w*|intimideer\w*|afschrik\w*|bang\s+mak\w*|maakt?\s+.*?\s*bang|schrik\s+aanjag\w*|angst\s+aanjag\w*|angstzaai\w*|doodschrik\w*)\b/i;
export const DEVIL_THREAT_RE = /\b(?:threaten\w*|bedreig\w*|dreig(?:t|en|de)?|drietand|trident|pitchfork|hooivork|attack(?:s|ed|ing)?|strike\s+down|vernietig\w*|crush(?:es|ed|ing)?\s+(?:you|them|him|her))\b/i;
export const DEVIL_TAUNT_RE = /\b(?:taunt\w*|mock(?:s|ed|ing)?|evil\s+laugh\w*|smirk\w*|uitlach\w*|bespot\w*|grijns\w*|duivels\w*\s+lach\w*|tempt(?:s|ed|ing)?|verleid\w*)\b/i;

export function isDarkPsychologyText(text: string): boolean {
  return DARK_PSYCHOLOGY_RE.test(text || '');
}

const TWO_PERSON_RE = /\b(zij|ze|haar|hij|hem|vrouw|vrouwen|man|mannen|meisje|meisjes|vriend|vriendin|vriendinnen|dame|dames|ander|anderen|mensen|iedereen|iemand|elkaar|samen|collega|baas|vreemden|gesprekspartner|luisteraar|rivaal|she|her|he|him|woman|women|girl|girls|lady|ladies|girlfriend|girlfriends|man|men|friend|friends|people|someone|somebody|anyone|everyone|everybody|they|them|their|others|other people|strangers|coworkers|colleagues|teammates|bullies|bully|critics|boss|partner|listener|conversation partner|rival|each other|other person)\b/i;

const NEGATED_RETREAT_RE = /\b(?:don't|do not|never|stop|refuse to|won't|niet|nooit)\b[^.!?]{0,24}\b(?:back down|step back|retreat|shrink|cower|give in|fold|flinch|reject\s+yourself|give\s+up\s+on\s+yourself|terugdeinz\w*|toegev\w*|opgev\w*|wijken|afwijz\w*\s+jezelf)\b/i;
const NEGATED_SHOUT_RE = /\b(?:don't|do not|never|stop|no need to|niet|nooit)\b[^.!?]{0,20}\b(?:argue|shout|yell|scream|fight|schreeuw\w*|ruzie\w*)\b/i;
const NEGATED_WALK_AWAY_RE = /\b(?:don't|do not|never|niet|nooit)\b[^.!?]{0,18}\b(?:walk away|run away|leave|wegloop\w*|weglopen)\b/i;

export const POSITIVE_WARMTH_RE = /\b(warm\s+up|warmed\s+up|warms?\s+up|warmth|more\s+likeable|like\s+(?:you|her|him|them|someone|each\s+other)\s+better|liked\s+(?:them|you|him|her|better)|enjoy(?:ed|ing|s)?|feel(?:s|ing)?\s+(?:human|closer|safe|warm|heard|seen|valued)|rub\s+off|kind(?:ly|ness)?|generous|positive|friendly|smile[sd]?|smiling|trust(?:s|ed|ing)?|open(?:s|ed|ing)?\s+up|closer\s+to\s+you|warmer|appreciat\w*|positie\w*|warmte|warm\s+word\w*|leuk\s+vind\w*|vindt?\s+.*?\s*leuk|glimlach\w*|dichterbij|openstellen|vertrouwen)\b/i;
export const BENEFIT_FOR_A_ONLY_RE = /\b(?:good\s+for\s+you|helps?\s+you|works?\s+(?:really\s+)?well\s+for\s+you|works?\s+in\s+your\s+favor|gives?\s+you\s+(?:the\s+|an?\s+)?(?:edge|advantage|leverage|power|upper\s+hand|control|respect)|for\s+(?:the\s+)?yellow|benefits?\s+you|in\s+your\s+favor|your\s+advantage|goed\s+voor\s+jou|helpt\s+jou|werkt\s+(?:goed\s+)?voor\s+jou|in\s+jouw\s+voordeel|jouw\s+voordeel|geeft\s+jou\s+(?:kracht|voordeel|controle|respect)|goed\s+uitpakt?\s+voor\s+jou)\b/i;
export const EXPLICIT_RETREAT_RE = /\b(pull\s+away|step\s+back|walk\s+away|walks?\s+away|turns?\s+away|trekt\s+weg|draait\s+weg|loopt\s+weg|terugdein\w*)\b/i;
export const CONTRADICTED_POSITIVE_POSES = new Set<PoseName>([
  'step_back',
  'walk_away',
  'arms_crossed',
  'turn_away',
  'cower_small',
  'slump_sad',
  'beg',
  'fall_shock',
  'argue',
  'shout',
  'punch',
  'walk_and_punch',
  'door_slam',
  'gossip_whisper',
  'pull_strings',
  'litter_trash',
  'devil_scare',
  'devil_taunt',
  'devil_threat',
]);

function stripNegatedContrastClauses(sentence: string): string {
  return String(sentence || '')
    .replace(/\b(?:instead\s+of|rather\s+than|without|in\s+plaats\s+van|zonder)\b[^.!?]*/gi, '')
    .trim() || sentence;
}

// Context-strict physical/relational cues (broad Dutch & English behavioral vocabulary!)
const LITTER_TRASH_RE = /\b(onverantwoord\w*|afval|troep|rommel|vuilnis|straat\s+gooi\w*|weggooi\w*|slordig\w*|nalatig\w*|lak\s+aan|scheit?\s+aan|irresponsib\w*|litter\w*|throw(?:s|ing)?\s+trash|dump(?:s|ing)?\s+trash|careless\w*)\b/i;
const NO_SELF_CONTROL_RE = /\b(geen\s+(?:zelf)?controle|zonder\s+controle|verliest?\s+(?:de\s+)?controle|zelfbeheersing\s+verlie\w*|impulsief|kort\s+lontje|ontplof\w*|no\s+self[- ]?control|out\s+of\s+control|lose(?:s|ing)?\s+control|short\s+fuse|snaps?\s+(?:completely|in\s+half))\b/i;
const VERBAL_SNAP_RE = /\b(snap(?:s|ped|ping)?\s+(?:at|on)\s+(?:a\s+friend|someone|them|him|her|people)|snaps?\s+at)\b/i;
const ANGRY_GROUP_RE = /\b((?:boos|woedend|schreeuw\w*|uitval\w*|brul\w*|domineer\w*|kleineer\w*|pesten|bully|yell\w*|shout\w*|scream\w*).{0,32}(?:groep|mensen|tafel|team|vergadering|collega|iedereen|anderen|group|people|table|team|meeting|staff|everyone|others)|(?:baas|leider|manager|boss).{0,24}(?:boos|schreeuw\w*|brul\w*|woedend|yell\w*|shout\w*|angry))\b/i;
const PHONE_IGNORE_RE = /\b(telefoon|mobiel|smartphone|scherm|appje\w*|bericht\w*|scroll\w*|negeer\w*|negeren|ghost\w*|afgeleid|phone|screen|text(?:ing|s)?|ignor(?:e|es|ed|ing)|distract\w*|phub\w*)\b/i;
const MANIPULATE_RE = /\b(manipul\w*|touwtjes|schuldgevoel|bespeel\w*|bespelen|gaslight\w*|gebruik(?:t|en)?\s+mensen|controler(?:t|en)|guilt[- ]?trip\w*|pull(?:s|ing)?\s+strings|control\s+freak)\b/i;
const WEAR_MASK_RE = /\b(masker|liegen|liegt|leugen\w*|nep\w*|toneel\s+speel\w*|schijn|doet\s+alsof|verberg\w*|mask\w*|lie(?:s|d)?|lying|fake|pretend\w*|hide(?:s|ing)?\s+(?:behind|feelings)|two[- ]?faced)\b/i;
const OVERTHINK_RE = /\b(pieker\w*|overdenk\w*|overthink\w*|malende\s+gedachten|chaos\s+in\s+(?:je|het)\s+hoofd|overweldig\w*|duizelig|paniek|stress|angstig|overwhelm\w*|spiral\w*|racing\s+thoughts|anxious|anxiety|panic|replay(?:ing|s)?\s+(?:every|that|it|the)|awkward\s+sentence)\b/i;
const PEOPLE_PLEASE_RE = /\b(pleas\w*|klein\s+maak\w*|ineenkrimp\w*|niet\s+durf\w*|onderdanig|ja\s+knik\w*|iedereen\s+blij|bang\s+voor\s+conflict|people[- ]?pleas\w*|shrink(?:s|ing)?|cower\w*|intimidat\w*|afraid\s+to\s+say\s+no|pushover)\b/i;
const BRAG_EGO_RE = /\b(opschep\w*|ego|arrogant\w*|hoogmoed\w*|beter\s+voel\w*|neerkijk\w*|pronk\w*|narcis\w*|brag\w*|boast\w*|superior|look(?:s|ing)?\s+down\s+on|full\s+of\s+(?:him|her|them)self|narcissis\w*)\b/i;
const GOSSIP_RE = /\b(roddel\w*|achter\s+(?:je|zijn|haar|de)\s+rug|kwaadsprek\w*|stiekem\s+prat\w*|verrad\w*|gossip\w*|behind\s+(?:your|their|his|her)\s+back|backstab\w*|rumor\w*|betray\w*)\b/i;
const PROCRASTINATE_RE = /\b(uitstel\w*|morgen\s+wel|tijd\s+verspil\w*|niks\s+doet|lui\w*|procrastinat\w*|put(?:s|ting)?\s+off|wast(?:e|ing)\s+time|deadline|running\s+out\s+of\s+time)\b/i;
const SAD_LONELY_RE = /\b(verdriet\w*|somber\w*|eenzaam\w*|alleen\s+voel\w*|hopeloos|leeg\s+voel\w*|huil\w*|depress\w*|sad|lonely|alone|depress\w*|heartbroken|hopeless|crying|empty)\b/i;
const BEG_RE = /\b(beg|begging|begs|plead|pleading|pleads|on\s+(?:your|their|his|her|my)\s+knees|grovel\w*|smeek|smeken|smeekt|smekend|op\s+de\s+knie[eë]n|op\s+je\s+knie[eë]n)\b/i;
const IN_LOVE_RE = /\b(verliefd|stapelverliefd|vlinders|hartjes|in\s+love|head\s+over\s+heels|crush|butterflies|smitten)\b/i;
const HUG_RE = /\b(knuffel\w*|omhelz\w*|vasthouden|houdt? elkaar vast|troost\w*|hugs?|hugging|embrace\w*|hold(?:s|ing)? close)\b/i;
const KISS_RE = /\b(kus\w*|zoen\w*|kiss(?:es|ed|ing)?)\b/i;
const DOORWAY_FAST_WALK_RE = /\b(doorway\s+through|rush\s+(?:through|past)|hurry\s+through|fast\s+walk|quick\s+walk|door\s+door|deur\s+doorloop|rennen\s+door|doorloop\w*)\b/i;
const KING_THRONE_RE = /\b(strong\s+feel\s+like\s+a\s+king|koning|throne|troon|stoel\s+van\s+een\s+koning|koninklijk|king'?s?\s+chair|royal|powerful\s+seat)\b/i;
const PUT_ON_CROWN_RE = /\b(kroon\s+op\s*(?:zijn|haar|je|het)?\s*(?:hoofd)?|put\s+on\s+(?:a\s+)?crown|wears?\s+(?:a\s+)?crown|crowned)\b/i;

const WALK_AND_PUNCH_RE = /\b((?:loopt?|lopen|stapt?|stappen|komt?|walk(?:s|ed|ing)?)\s+(?:naar|op|toward|up to).{0,24}(?:stoot|vuist|slaat|slaan|klap|punch|hit|strike)|punch(?:es|ed|ing)?\s+(?:in\s+the\s+face|him|her|someone)|stoot\s+in\s+(?:het\s+)?gezicht|klap\s+in\s+(?:het\s+)?gezicht)\b/i;
const PUNCH_RE = /\b(op\s+de\s+vuist|vuist(?:en|slag)?|slaan|slaat|sloeg|sla\s+iemand|iemand\s+(?:een\s+(?:klap|stoot|dreun|tik|hoek)\s+gev\w*|slaan)|geef\w*\s+.*?\s+(?:klap|stoot|dreun)|klap\w*|stomp\w*|knok\w*|gevecht\w*|vecht(?:en|t)?|uithal(?:en|t)|haalt?\s+(?:\w+\s+){0,2}uit|uitgehaald|stoot|aanval\w*|knock[- ]?out|punch(?:es|ed|ing)?|slap(?:s|ped|ping)?|hit(?:s|ting)?\s+(?:him|her|someone|them)|brawl|fight(?:s|ing)?|strike)\b/i;
const DOOR_SLAM_RE = /\b(deur.{0,28}(?:dicht(?:gooi\w*|slaat|slaan|smijt\w*|klap\w*|knal\w*|doen|doet)?|in\s+(?:zijn|haar|het)\s+gezicht)|(?:gooit?|gooi|smijt\w*|klapt?|knalt?|sluit|dichtgooi\w*|dichtslaat|dichtslaan|dichtsmijt\w*).{0,24}\bdeur\b|buitensluit\w*|slam(?:s|med|ming)?\s+(?:the\s+)?door|shut(?:s|ting)?\s+(?:the\s+)?door\s*(?:hard|in\s+(?:their|his|her)\s+face)?|slammed\s+shut)\b/i;
const OPEN_DOOR_RE = /\b(op(?:ent|ende|enen)\s+(?:de\s+)?deur|deur\s+open(?:en|t|doen|doet|maken|maakt|gaat)?|doet?\s+(?:de\s+)?deur\s+open|open(?:en|t)\s+van\s+(?:de\s+)?deur|binnenlat\w*|nodig\w*\s+uit|open(?:s|ed|ing)?\s+(?:the\s+)?door|walk(?:s|ed)?\s+in|welcome\s+in)\b/i;
const CLIMB_STAIRS_RE = /\b(trap\s+op\w*|loopt?\s+de\s+trap\s+op|klim(?:t|men)?\s+(?:de\s+trap\s+)?op|omhoog\s+klim\w*|trede\s+omhoog|stap\s+omhoog|climb(?:s|ed|ing)?\s+(?:the\s+)?stairs|walk(?:s|ed|ing)?\s+up\s+(?:the\s+)?stairs|upstairs|next\s+level|level\s+up|staircase|stairs)\b/i;
const SIT_THINK_RE = /\b(zitten?\s+(?:en\s+)?nadenk\w*|gaat?\s+zitten|zit\s+alleen|op\s+de\s+rand|sit(?:s|ting)?\s+(?:down|alone|thinking)|late\s+at\s+night\s+thinking)\b/i;
const WHISPER_RE = /\b(fluister\w*|stiekem|onder\s+vier\s+ogen|whisper(?:s|ed|ing)?|quietly\s+tell|in\s+your\s+ear)\b/i;
const CLAP_RE = /\b(klap(?:t|pen)\s+(?:in\s+(?:de\s+)?handen|voor)|applaus|braaf|clap(?:s|ped|ping)?|applause|well\s+done)\b/i;
const SALUTE_RE = /\b(saluut|salute|respect\s+toon|eerbied|eren|discipline|honor|tribute)\b/i;
const CHECK_WATCH_RE = /\b(horloge|kijkt?\s+op\s+(?:de\s+|zijn\s+|haar\s+)?(?:klok|horloge)|kijkt?\s+hoe\s+laat|te\s+laat|haast|deadline|check(?:s|ed|ing)?\s+(?:the\s+|his\s+|her\s+|your\s+|my\s+)?(?:watch|time)|running\s+late)\b/i;
const FALL_SHOCK_RE = /\b(valt?\s+achterover|achterover\s+dein\w*|schrikt?\s+(?:zich\s+)?(?:kapot|dood|rot)|flabbergast|stumble(?:s|d)?\s+back|jaw\s+drop|fall(?:s|ing)?\s+back|shocked\s+stiff)\b/i;
const SHOUT_RE = /\b(schreeuw\w*|uitscheld\w*|uitval\w*|brul\w*|boos|woede|woedend|furie\w*|vloek\w*|scheld\w*|yell(?:s|ed|ing)?|shout(?:s|ed|ing)?|scream(?:s|ed|ing)?|angry|furious|rage)\b/i;
const ARGUE_RE = /\b(bekvecht\w*|ruzie\w*|verwijt\w*|felle\s+discussie|meningsverschil|botst|botsen|argu(?:e|es|ed|ing|ment)|blame\w*|clash(?:es|ing)?)\b/i;
const WALK_TOWARD_RE = /\b(loopt?\s+naar|lopen\s+naar|komt?\s+naar|komen\s+naar|naar\s+elkaar\s+toe|stapt?\s+op\s+.*?\s+af|benadert|benaderen|ontmoet\w*|walk(?:s|ed|ing)?\s+toward|approach(?:es|ed|ing)?|come(?:s)?\s+closer|meet(?:s|ing)?)\b/i;
const WAVE_RE = /\b(zwaai\w*|hallo|hoi|groet\w*|begroet\w*|afscheid|waves?|waving|greet\w*|say\s+hi|say\s+hello)\b/i;
const SHRUG_RE = /\b(weet\s+het\s+niet|geen\s+idee|maakt\s+niet\s+uit|schouders?\s+ophalen|haalt?\s+schouders?\s+op|twijfelt?\s+maar|onzeker|shrug\w*|no\s+idea|whatever|doesn't\s+matter)\b/i;
const FACEPALM_RE = /\b(facepalm|gênant|genant|schaam\w*|stomme\s+fout|oeps|spijt|had\s+ik\s+maar|domme\s+actie|cringe|embarrass\w*|regret\w*|ashamed)\b/i;
const CELEBRATE_RE = /\b(gelukt|feest\w*|juich\w*|gewonnen|overwinning|trots|eindelijk|succes|doorbraak|celebrat\w*|victory|proud|nailed\s+it|winner)\b/i;
const SHIELD_POSE_RE = /\b(zet\s+een\s+grens|grens\s+(?:aan|trek)\w*|bescherm\w*\s+jezelf|zeg\s+nee|hou\s+afstand|set\s+a\s+boundary|protect\s+yourself|say\s+no|hold\s+the\s+line)\b/i;
const STOP_HAND_RE = /\b(stop\s+jezelf|(?:even\s+)?stoppen|houd\s+jezelf\s+tegen|hand\s+omhoog|(?:tel(?:len)?\s+)?tot\s+tien(?:\s+tellen)?|wacht\s+even|adem\s+in|adem\s+uit|reageer\s+niet|pauzeer\w*|stop\s+even|hold\s+back|stop\s+yourself|raise(?:s|d)?\s+(?:a|your)\s+hand|take\s+a\s+breath|pause\s+first)\b/i;
const TURN_AWAY_RE = /\b(draai\w*\s+(?:zich\s+)?(?:koud\s+|boos\s+)?weg|keert?\s+(?:de\s+)?rug\s+toe|kijkt?\s+weg|sluit\s+zich\s+af|turn(?:s|ed|ing)?\s+away|cold\s+shoulder|shut(?:s)?\s+down)\b/i;
const UNCROSSED_RELAX_RE = /\b(ontspan\w*|laat\s+los|armen\s+(?:gaan\s+)?open|verzacht\w*|voelt?\s+veilig|rustig\s+word\w*|komt?\s+tot\s+rust|ademt?\s+opgelucht|vrede|relax(?:es|ed|ing)?|uncross\w*|let\s+guard\s+down|opens?\s+up|breathe[sd]?\s+easy|calms?\s+down)\b/i;
const DISGUSTED_RE = /\b(walg\w*|afkeer|misselijk|giftig|toxisch|vies|spuugzat|disgust\w*|toxic|gross|sick\s+of|repuls\w*)\b/i;
const DIALOGUE_RE = /\b(zegt|zeg|praat|praten|gesprek|antwoord|vraagt|vraag|vertelt|vertel|flirt|say|says|talk|talks|talking|speak|asks?|answers?|conversation)\b/i;
const SPILL_COFFEE_RE = /\b(spill(?:s|ed|ing)?\s+(?:your|the|a|some)?\s*coffee|koffie\s+mors\w*)\b/i;
const SEND_MESSAGE_RE = /\b(send(?:s|ing)?\s+(?:that|the|a|your)?\s*(?:message|text|dm|reply)|text(?:s|ed|ing)?\s+(?:you|them|her|him|back|conversation)|(?:app|whatsapp|chat|text)[ -]?(?:gesprek|conversation|thread)|stuur\s+(?:dat|een|het)?\s*(?:bericht|appje)|in\s+een\s+appje|op\s+whatsapp)\b/i;
const OTHER_PERSON_RETREAT_RE = /\b(?:she|they|someone|somebody|the\s+other\s+person|the\s+girl|the\s+woman|your\s+partner|the\s+partner|your\s+listener|the\s+listener|zij|ze|de\s+ander|het\s+meisje|de\s+vrouw)\b[^.!?]{0,36}\b(?:pull(?:s|ed|ing)?\s+away|step(?:s|ped|ping)?\s+back|walk(?:s|ed|ing)?\s+away|turn(?:s|ed|ing)?\s+away|feels?\s+pressured|trekt?\s+weg|loopt?\s+weg|stapt?\s+terug|draait?\s+weg|deinst?\s+terug)\b/i;
const OTHER_PERSON_WARM_RE = /\b(?:she|they|someone|somebody|the\s+other\s+person|the\s+girl|the\s+woman|your\s+partner|the\s+partner|your\s+listener|the\s+listener|the\s+man|the\s+rival|zij|ze|de\s+ander|het\s+meisje|de\s+vrouw)\b[^.!?]{0,36}\b(?:warm(?:s|ed|ing)?\s+up|smil(?:es?|ed|ing)|nod(?:s|ded|ding)?|laugh(?:s|ed|ing)?|enjoy(?:s|ed|ing)?|lacht?|glimlacht?|knikt?)\b/i;
const OTHER_PERSON_TALKING_RE = /\b(?:once|when|as|while|if)\s+(?:they|she|he|the\s+other\s+person|someone)\s*(?:'re|are|is)?\s*talking\b|\b(?:she|they|someone|somebody|the\s+other\s+person|the\s+girl|the\s+woman|zij|ze|de\s+ander|het\s+meisje)\s+(?:is\s+|are\s+|starts?\s+)?(?:talking|praten|aan\s+het\s+praten)\b/i;

const POSE_KEYWORDS: Partial<Record<PoseName, RegExp[]>> = {
  walk_fast: [/\b(rush\s+through\s+doorways|rush\s+through|hurry\s+through|fast\s+walk|quick\s+walk|doorway|doorways|deur\s+doorloop|rennen\s+door)\b/i],
  sit_throne: [KING_THRONE_RE],
  wear_crown: [PUT_ON_CROWN_RE],
  litter_trash: [LITTER_TRASH_RE],
  scroll_phone: [PHONE_IGNORE_RE],
  cower_small: [PEOPLE_PLEASE_RE],
  pull_strings: [MANIPULATE_RE],
  wear_mask: [WEAR_MASK_RE],
  slump_sad: [SAD_LONELY_RE],
  beg: [BEG_RE],
  brag_tall: [BRAG_EGO_RE],
  gossip_whisper: [GOSSIP_RE],
  devil_scare: [DEVIL_SCARE_RE],
  devil_threat: [DEVIL_THREAT_RE],
  devil_taunt: [DEVIL_TAUNT_RE],
  walk_away: [
    /\b(loopt?\s+weg|wegloop|weglopen|vertrek\w*|verlaat|gaat\s+weg|neemt\s+afstand|afstand\s+nem\w*|walk\s+away|leaves?|leaving|walk\s+out|pull\s+away)\b/i,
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
  turn_away: [TURN_AWAY_RE, DISGUSTED_RE],
  stop_hand: [STOP_HAND_RE],
  uncross: [UNCROSSED_RELAX_RE],
  hug: [HUG_RE],
  kiss: [KISS_RE],
  punch: [PUNCH_RE, NO_SELF_CONTROL_RE],
  shout: [ANGRY_GROUP_RE, SHOUT_RE],
  argue: [ARGUE_RE],
  wave: [WAVE_RE],
  shrug: [SHRUG_RE],
  facepalm: [FACEPALM_RE],
  celebrate: [CELEBRATE_RE],
  shield_pose: [SHIELD_POSE_RE],
  talk: [DIALOGUE_RE],
  listen: [/\b(luister\w*|aandacht|stil\s+luister\w*|oor\s+bied\w*|listen\w*|pay\s+attention)\b/i],
  step_back: [
    /\b(stilte|ongemakkelijk|schrik|deins|terug|angst|bang|gevaar|afwijz|twijfel|bevroren|bevries|fout|misluk|verlies|valkuil|gevaarlijk|schuld|awkward|fear|freeze|scared|danger|reject|step\s+back|pull\s+back|mistake|trap|guilt|panic|nervous|threat|against)\b/i,
  ],
  arms_crossed: [
    /\b(saai|gesloten|afwacht|koud|oordeel|verdedig|wacht|hoop|maanden|blijft|weiger|koppig|boring|cold|closed|judge|hope|waiting|months|refuse|defend|resist|stubborn|crossed|guard)\b/i,
  ],
  lean_in: [
    /\b(aantrek|leuk|interesse|geheim|dichtbij|spanning|hart|aandacht|realiteit|eigenlijk|leunt|kijk\s+goed|spiegel|oogcontact|attract|like[sd]?|secret|tension|heart|racing|attention|closer|reality|curious|lean|mirror)\b/i,
  ],
  point: [
    /\b(leiding|leider|besluit|keuze|kies|stap|actie|nu|direct|maak|neem|feit|regel|precies|wijs|kijk|zie|eerste|tweede|derde|lead|leader|decision|choose|choice|step\s+up|move|action|rule|truth|now|control|trick|number|first|second|third|fourth|fifth|never|always|spot)\b/i,
  ],
  explain: [
    /\b(uitleg|betekent|daarom|hierdoor|brein|psycholog|onderzoek|werken|werkt|gebruik|methode|manier|omdat|because|means|brain|mind|psychology|research|studies|explain|use|using|way|how\s+it\s+works)\b/i,
  ],
  think: [
    /\b(waarom|hoezo|denk|nadenk|stel\s+je\s+voor|misschien|vraag\s+je\s+af|twijfel|bewust|onbewust|wonder|why|think|imagine|suppose|subconscious|psychology|question|unsure|notice)\b/i,
  ],
  smile: [
    /\b(glimlach\w*|lach\w*|blij|vrolijk|warm|lief|klopt|ja|precies|begrijp|herken|natuurlijk|vertrouw|smile[sd]?|smiling|grin\w*|happy|warm|kind|friendly|yes|true|understand|calm|trust)\b/i,
  ],
  scared: [
    /\b(bang|angst\w*|doodsbang|geschrokken|huiver\w*|bibber\w*|scared|afraid|fear\w*|terrified|frighten\w*|panic\w*|trembl\w*)\b/i,
  ],
  hands_up: [
    /\b(plots|ineens|schok|doorbraak|wint|vrij|bevrijd|alles|verrast|overwin|krachtig|bizar|wow|suddenly|shock|breakthrough|free|everything|surprise|wow|insane|crazy|instant)\b/i,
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
  { prop: 'phone', emotion: 'confident', preferredPoses: ['scroll_phone'], patterns: [SEND_MESSAGE_RE] },
  { prop: 'phone', emotion: 'neutral', preferredPoses: ['scroll_phone'], patterns: [PHONE_IGNORE_RE] },
  { prop: 'chain', emotion: 'arrogant', preferredPoses: ['pull_strings'], patterns: [MANIPULATE_RE] },
  { prop: 'mask', emotion: 'ashamed', preferredPoses: ['wear_mask'], patterns: [WEAR_MASK_RE] },
  { prop: 'brain', emotion: 'overwhelmed', preferredPoses: ['sit_think', 'cower_small'], patterns: [OVERTHINK_RE] },
  { prop: 'warning', emotion: 'anxious', preferredPoses: ['cower_small'], patterns: [PEOPLE_PLEASE_RE] },
  { prop: 'crown', emotion: 'arrogant', preferredPoses: ['brag_tall'], patterns: [BRAG_EGO_RE] },
  { prop: 'speech', emotion: 'curious', preferredPoses: ['gossip_whisper'], patterns: [GOSSIP_RE] },
  { prop: 'clock', emotion: 'anxious', preferredPoses: ['check_watch', 'sit_think'], patterns: [PROCRASTINATE_RE, CHECK_WATCH_RE] },
  { prop: 'moon', emotion: 'sad', preferredPoses: ['slump_sad'], patterns: [SAD_LONELY_RE] },
  { prop: 'broken_heart', emotion: 'pleading', preferredPoses: ['beg'], patterns: [BEG_RE] },
  { prop: 'heart', emotion: 'in_love', preferredPoses: ['lean_in', 'hug', 'kiss'], patterns: [IN_LOVE_RE] },
  { prop: 'door', emotion: 'tense', preferredPoses: ['door_slam', 'open_door'], patterns: [DOOR_SLAM_RE, OPEN_DOOR_RE] },
  { prop: 'stairs', emotion: 'confident', preferredPoses: ['climb_stairs', 'point'], patterns: [CLIMB_STAIRS_RE] },
  { prop: 'flame', emotion: 'angry', preferredPoses: ['shout', 'argue'], patterns: [ARGUE_RE] },
  { prop: 'warning', emotion: 'disgusted', preferredPoses: ['turn_away', 'step_back'], patterns: [DISGUSTED_RE] },
  { prop: 'check', emotion: 'relaxed', preferredPoses: ['uncross', 'smile'], patterns: [UNCROSSED_RELAX_RE] },
  { prop: 'shield', emotion: 'confident', preferredPoses: ['stop_hand', 'shield_pose'], patterns: [STOP_HAND_RE, SHIELD_POSE_RE] },
  { prop: 'broken_heart', emotion: 'sad', preferredPoses: ['slump_sad', 'facepalm'], patterns: [/\b(breuk|gebroken hart|hartzeer|afgewezen|liefdesverdriet|broken heart|breakup|heartbreak|rejected)\b/i] },
  { prop: 'key', emotion: 'confident', preferredPoses: ['explain', 'open_door'], patterns: [/\b(sleutel|toegang|ontgrendel\w*|key|unlock|access)\b/i] },
  { prop: 'magnet', emotion: 'confident', preferredPoses: ['lean_in', 'walk_toward'], patterns: [/\b(magneet|aantrekkingskracht|aantrek\w*|magnet\w*|charisma|pull people)\b/i] },
  { prop: 'mask', emotion: 'curious', preferredPoses: ['think', 'arms_crossed'], patterns: [/\b(masker|nep|schijn|toneel|fake|mask|pretend|hiding)\b/i] },
  { prop: 'hourglass', emotion: 'tense', preferredPoses: ['check_watch', 'sit_think'], patterns: [/\b(zandloper|geduld|tijd tikt|hourglass|patience|running out of time)\b/i] },
  { prop: 'mirror', emotion: 'curious', preferredPoses: ['think', 'smile'], patterns: [/\b(spiegel|reflect\w*|mirror|self-awareness|zelfbeeld)\b/i] },
  { prop: 'compass', emotion: 'confident', preferredPoses: ['point', 'climb_stairs'], patterns: [/\b(kompas|richting|pad|koers|compass|direction|path)\b/i] },
  { prop: 'mic', emotion: 'confident', preferredPoses: ['talk', 'explain'], patterns: [/\b(microfoon|stem|toon|podium|mic|microphone|voice|tone|speak up)\b/i] },
  { prop: 'trophy', emotion: 'confident', preferredPoses: ['salute', 'point'], patterns: [/\b(trofee|beker|kampioen|gewonnen|trophy|champion|winner|win big)\b/i] },
  { prop: 'chain', emotion: 'tense', preferredPoses: ['arms_crossed', 'sit_think'], patterns: [/\b(ketting|vast|verslaaf\w*|gewoonte|chain|stuck|trapped|addict\w*)\b/i] },
  { prop: 'moon', emotion: 'curious', preferredPoses: ['sit_think', 'think'], patterns: [/\b(maan|nacht|slapen|wakker|night|sleep|awake|midnight|moon)\b/i] },
  { prop: 'phone', emotion: 'curious', preferredPoses: ['scroll_phone', 'listen'], patterns: [/\b(telefoon|bericht|appje|app-gesprek|whatsapp|chat|sms|phone|text|message|reply|ghost)\b/i] },
  { prop: 'subscribe', emotion: 'happy', preferredPoses: ['point', 'wave'], patterns: [/\b(subscribe\w*|abonneer\w*|abonneren|sub\s+button|bell\s+icon)\b/i] },
  { prop: 'like', emotion: 'happy', preferredPoses: ['smile', 'wave'], patterns: [/\b(like\s+button|hit\s+(?:the\s+)?like|like[- ]knop|duim\s+omhoog|thumbs?\s+up|smash\s+like)\b/i] },
  { prop: 'check', emotion: 'happy', preferredPoses: ['smile', 'salute'], patterns: [/\b(bewezen|klaar|correct|check|proven|confirmed|exact rule)\b/i] },
  { prop: 'warning', emotion: 'shocked', preferredPoses: ['shield_pose', 'fall_shock'], patterns: [/\b(rode vlag\w*|red flag\w*|pas op|waarschuwing|gevaar|warning|danger)\b/i] },
  { prop: 'crown', emotion: 'confident', preferredPoses: ['salute', 'arms_crossed'], patterns: [/\b(respect|status|kroon|koning\w*|leider\w*|crown|alpha|authority)\b/i] },
  { prop: 'money', emotion: 'confident', preferredPoses: ['explain', 'point'], patterns: [/\b(geld|waarde|betaal|verdien\w*|invester\w*|money|price|value|rich|worth\s+(?:\$|\d+|millions?|a\s+fortune))\b/i] },
  { prop: 'lock', emotion: 'curious', preferredPoses: ['arms_crossed', 'think'], patterns: [/\b(slot|gesloten|blokkad\w*|vertrouwensbreuk|lock|closed off|guarded)\b/i] },
  { prop: 'target', emotion: 'confident', preferredPoses: ['point', 'lean_in'], patterns: [/\b(doel|doelwit|precies|raak|target|goal|aim)\b/i] },
  { prop: 'lightning', emotion: 'shocked', preferredPoses: ['hands_up', 'point'], patterns: [/\b(bliksem|vonk|energie|instant|meteen|spark|lightning|chemistry|electric)\b/i] },
  { prop: 'star', emotion: 'confident', preferredPoses: ['explain', 'lean_in'], patterns: [/\b(ster|talent|uitblink\w*|geweldig|top|star|shine|amazing)\b/i] },
  { prop: 'scale', emotion: 'curious', preferredPoses: ['shrug', 'think'], patterns: [/\b(balans|weeg|eerlijk|vergelijk|afweging|balance|compare|fair|versus|\bvs\b)\b/i] },
  { prop: 'brain', emotion: 'curious', preferredPoses: ['think', 'sit_think'], patterns: [/\b(brein|hersenen|psycholog\w*|mindset|onbewust|subconscious|brain|mind)\b/i] },
  { prop: 'exclamation', emotion: 'shocked', preferredPoses: ['fall_shock', 'hands_up'], patterns: [/\b(schok|plots|ineens|valkuil|manipul|fout|wrong|trick|trap|shock|suddenly|mistake|never|destroy)\b/i] },
  { prop: 'question', emotion: 'curious', preferredPoses: ['think', 'lean_in'], patterns: [/\?/, /\b(waarom|hoe|wat als|twijfel|onzeker|why|how|wonder|doubt|confused|mystery|question)\b/i] },
  { prop: 'lightbulb', emotion: 'confident', preferredPoses: ['explain', 'point', 'hands_up'], patterns: [/\b(geheim|idee|inzicht|oplossing|doorbraak|slim|hack|secret|idea|insight|solution|breakthrough|realize|smart|genius|power of)\b/i] },
  { prop: 'eye', emotion: 'curious', preferredPoses: ['lean_in', 'point'], patterns: [/\b(oog|ogen|oogcontact|kijk|zie|observer|letten|merk|focus|aandacht|eye|eyes|eye contact|look|watch|notice|observe|attention|spot|stare)\b/i] },
  { prop: 'heart', emotion: 'happy', preferredPoses: ['hug', 'kiss', 'lean_in', 'smile'], patterns: [HUG_RE, KISS_RE, /\b(liefde|hart|gevoel|emotie|vertrouw|warm|love|heart|feel|feeling|emotion|trust|empathy|bond|care|flirt)\b/i] },
  { prop: 'clock', emotion: 'tense', preferredPoses: ['check_watch', 'arms_crossed', 'think'], patterns: [/\b(wacht|tijd|stil|stilte|pauze|seconde|seconden|minuut|uren|maanden|langzaam|geduld|wait|time|silence|quiet|pause|seconds?|minutes?|hesitate)\b/i] },
  { prop: 'speech', emotion: 'confident', preferredPoses: ['talk', 'whisper', 'explain'], patterns: [DIALOGUE_RE, WHISPER_RE, /\b(woord|woorden|words?|story)\b/i] },
  { prop: 'shield', emotion: 'confident', preferredPoses: ['shield_pose', 'arms_crossed', 'point'], patterns: [SHIELD_POSE_RE, NEGATED_RETREAT_RE, /\b(grens|grenzen|bescherm|verdedig|controle|weerstand|rustig|kalm|sterk|zelfverzekerd|boundary|boundaries|protect|defense|control|calm|strong|confident|armor|stand your ground|hold your ground)\b/i] },
  { prop: 'steps', emotion: 'confident', preferredPoses: ['climb_stairs', 'point', 'explain'], patterns: [/\b(stap(?!t?\s+(?:terug|weg))|stappen|regel|nummer|eerste|tweede|derde|vijf|drie|groei|resultaat|step(?:s)?(?!\s+(?:back|away|aside))|rule|number|first|second|third|fourth|fifth|1|2|3|4|5|growth|result)\b/i] },
];

function splitOutsideQuotes(text: string, isBoundary: (ch: string, nextCh: string, prevCh: string) => boolean): string[] {
  const out: string[] = [];
  let quoteChar: 'double' | 'single' | null = null;
  let cur = '';
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const prevCh = i > 0 ? text[i - 1] : '';
    const nextCh = text[i + 1] ?? '';
    const isDoubleQuote = ch === '"' || ch === '“' || ch === '”';
    const isSingleQuote = ch === "'" || ch === '‘' || ch === '’';
    const isSingleOpening =
      isSingleQuote &&
      quoteChar === null &&
      (i === 0 || /[\s:,—\-([]/.test(prevCh)) &&
      /[A-Za-zÀ-ÿ0-9]/.test(nextCh);
    const isSingleClosing =
      isSingleQuote &&
      quoteChar === 'single' &&
      !/[A-Za-zÀ-ÿ]/.test(nextCh);

    if (isDoubleQuote && quoteChar !== 'single') {
      const wasInQuotes = quoteChar === 'double';
      quoteChar = wasInQuotes ? null : 'double';
      cur += ch;
      // Split cleanly after closing quote that terminates a sentence (e.g. `." ` or `?" `)
      if (wasInQuotes && (prevCh === '.' || prevCh === '!' || prevCh === '?') && /\s/.test(nextCh)) {
        const rest = text.slice(i + 1).trimStart();
        const continuesSameSentence = /^[a-zà-ÿ]/.test(rest);
        if (!continuesSameSentence) {
          const trimmed = cur.replace(/\s+/g, ' ').trim();
          if (trimmed) out.push(trimmed);
          cur = '';
        }
      }
      continue;
    }
    if (isSingleOpening) {
      quoteChar = 'single';
      cur += ch;
      continue;
    }
    if (isSingleClosing) {
      quoteChar = null;
      cur += ch;
      if ((prevCh === '.' || prevCh === '!' || prevCh === '?') && /\s/.test(nextCh)) {
        const rest = text.slice(i + 1).trimStart();
        const continuesSameSentence = /^[a-zà-ÿ]/.test(rest);
        if (!continuesSameSentence) {
          const trimmed = cur.replace(/\s+/g, ' ').trim();
          if (trimmed) out.push(trimmed);
          cur = '';
        }
      }
      continue;
    }
    cur += ch;
    if (quoteChar === null && isBoundary(ch, nextCh, prevCh)) {
      const trimmed = cur.replace(/\s+/g, ' ').trim();
      if (trimmed) out.push(trimmed);
      cur = '';
    }
  }
  const rest = cur.replace(/\s+/g, ' ').trim();
  if (rest) out.push(rest);
  return out;
}

export function splitIntoSentences(script: string): string[] {
  const cleaned = script.replace(/\r\n/g, '\n').trim();
  if (!cleaned) return [];

  const paragraphs = cleaned.split(/\n+/).map((p) => p.replace(/\s+/g, ' ').trim()).filter(Boolean);
  const sentences: string[] = [];
  for (const para of paragraphs) {
    sentences.push(
      ...splitOutsideQuotes(para, (ch, nextCh, prevCh) => {
        if (ch !== '.' && ch !== '!' && ch !== '?') return false;
        // Do not split inside ellipsis ("...")
        if (ch === '.' && (nextCh === '.' || prevCh === '.')) return false;
        return /\s/.test(nextCh);
      }),
    );
  }
  return sentences.filter(Boolean);
}

export interface QuoteSentencePart {
  text: string;
  quoteCue?: { who: 'a' | 'b'; text: string; kind: 'speech' | 'thought' };
}

const TL_INLINE_DOUBLE_QUOTE_RE = /["“]([^"“”]{2,})["”]/;

export function splitQuotePartsFromSentence(sentence: string): QuoteSentencePart[] {
  const raw = String(sentence || '').replace(/\s+/g, ' ').trim();
  if (!raw) return [];
  // Keep explicit speaker-prefix lines ("You: 'Hold on'", "Person B: ...") intact as 1 beat
  if (TL_DIALOGUE_PREFIX_RE.test(raw)) return [{ text: raw }];
  // Keep already-standalone double-quoted beat intact as 1 beat
  if (TL_FULL_QUOTE_RE.test(raw)) return [{ text: raw }];

  const parts: QuoteSentencePart[] = [];
  let cursor = raw;
  let guard = 0;

  while (cursor && guard < 6) {
    guard += 1;
    // 1) Prefer attributed quote (supports both "..." and '...') so narration attribution metadata stays intact
    const mAttr = TL_INLINE_ATTR_QUOTE_RE.exec(cursor);
    const mDbl = TL_INLINE_DOUBLE_QUOTE_RE.exec(cursor);

    let chosenKind: 'attr' | 'dbl' | null = null;
    if (mAttr && mDbl) {
      chosenKind = mAttr.index <= mDbl.index ? 'attr' : 'dbl';
    } else if (mAttr) {
      chosenKind = 'attr';
    } else if (mDbl) {
      chosenKind = 'dbl';
    }

    if (!chosenKind) {
      if (cursor.trim()) parts.push({ text: cursor.trim() });
      break;
    }

    if (chosenKind === 'attr' && mAttr) {
      const attr = mAttr[1].toLowerCase().trim();
      const innerRaw = (mAttr[2] || mAttr[3] || '').trim();
      const openAfterAttr = mAttr[0].slice(mAttr[1].length).search(/["“”'‘’]/);
      const quoteCharIdx = mAttr.index + mAttr[1].length + Math.max(0, openAfterAttr);
      const leadIn = cursor.slice(0, quoteCharIdx).trim();
      let after = cursor.slice(mAttr.index + mAttr[0].length);
      // Consume the closing quote if still right at start of `after` (for single-quote lookahead)
      if (/^["“”'‘’]/.test(after)) {
        after = after.slice(1);
      }
      // Absorb lone trailing punctuation directly attached after closing quote (e.g. 'Hold on'.)
      let finalQuoteText = innerRaw;
      const punctAfter = /^\s*([.!?]+)(?=\s|$)/.exec(after);
      if (punctAfter) {
        if (!/[.!?]$/.test(finalQuoteText)) {
          finalQuoteText += punctAfter[1];
        }
        after = after.slice(punctAfter[0].length);
      }
      after = after.replace(/^\s*[,;—-]\s*/, '').trim();

      const isBrain = /\bbrain\b/.test(attr);
      const isThought = isBrain || /\b(think|thinks|thought|wonder|wonders|assume|assumes|denkt|dacht)\b/.test(attr);
      const isFirstOrSecondPersonLead = /^(?:i|you|jij)\s+/i.test(attr);
      const who: 'a' | 'b' =
        !isFirstOrSecondPersonLead &&
        (TL_FEMALE_ATTR_SUBJ_RE.test(attr) ||
          attr.includes('his brain') ||
          (isBrain && /\bwhy am i helping\b/i.test(finalQuoteText)))
          ? 'b'
          : 'a';

      if (leadIn) {
        parts.push({ text: leadIn });
      }
      parts.push({
        text: `"${finalQuoteText}"`,
        quoteCue: {
          who,
          text: finalQuoteText,
          kind: isThought ? 'thought' : 'speech',
        },
      });
      cursor = after;
      continue;
    }

    if (mDbl) {
      const innerRaw = mDbl[1].trim();
      const leadIn = cursor.slice(0, mDbl.index).trim();
      let after = cursor.slice(mDbl.index + mDbl[0].length);
      let finalQuoteText = innerRaw;
      const punctAfter = /^\s*([.!?]+)(?=\s|$)/.exec(after);
      if (punctAfter) {
        if (!/[.!?]$/.test(finalQuoteText)) {
          finalQuoteText += punctAfter[1];
        }
        after = after.slice(punctAfter[0].length);
      }
      after = after.replace(/^\s*[,;—-]\s*/, '').trim();

      if (leadIn) {
        parts.push({ text: leadIn });
      }
      parts.push({
        text: `"${finalQuoteText}"`,
        quoteCue: { who: 'a', text: finalQuoteText, kind: 'speech' },
      });
      cursor = after;
    }
  }

  return parts.filter((p) => p.text.trim().length > 0);
}

export function splitQuotesOutOfSentence(sentence: string): string[] {
  return splitQuotePartsFromSentence(sentence).map((p) => p.text);
}

export function splitCommaClausesOutsideQuotes(text: string): string[] {
  const cleaned = String(text || '').replace(/\s+/g, ' ').trim();
  if (!cleaned) return [];
  if (TL_FULL_QUOTE_RE.test(cleaned)) return [cleaned];
  return splitOutsideQuotes(cleaned, (ch, nextCh, prevCh) => {
    if (ch !== ',') return false;
    if (/\d/.test(prevCh) && /\d/.test(nextCh)) return false;
    return /\s/.test(nextCh);
  });
}

const HEADLINE_START_CONJ = new Set([
  'en', 'of', 'maar', 'want', 'dus', 'als', 'wanneer', 'omdat', 'terwijl', 'dat', 'toen', 'dan',
  'ook', 'nog', 'wel', 'er',
  'and', 'or', 'but', 'so', 'because', 'if', 'when', 'while', 'as', 'that', 'then', 'also',
]);

const HEADLINE_END_ORPHAN = new Set([
  ...HEADLINE_START_CONJ,
  'de', 'het', 'een', 'die', 'dit', 'deze', 'je', 'jij', 'zijn', 'haar', 'hun', 'mijn', 'ons',
  'in', 'op', 'aan', 'met', 'voor', 'naar', 'van', 'uit', 'bij', 'over', 'door', 'om', 'tot', 'te',
  'achter', 'tegen', 'zonder', 'tussen', 'naast', 'boven', 'onder', 'binnen', 'buiten', 'langs',
  'the', 'a', 'an', 'this', 'these', 'those', 'your', 'their', 'his', 'her', 'my', 'our',
  'to', 'of', 'in', 'on', 'at', 'for', 'with', 'from', 'by', 'about', 'into', 'behind', 'without',
  'between', 'under', 'above', 'around', 'beside',
]);

const HEADLINE_WEAK_WORDS = new Set([
  ...HEADLINE_END_ORPHAN,
  'wat', 'wie', 'hoe', 'jou', 'jouw', 'hij', 'hem', 'zij', 'ze', 'wij', 'we', 'hen',
  'ik', 'me', 'mij', 'u', 'uw', 'men', 'zich',
  'is', 'was', 'ben', 'bent', 'zijn', 'wordt', 'werd', 'kan', 'kun', 'kunt', 'moet',
  'mag', 'wil', 'zou', 'gaat', 'doet', 'heeft', 'heb', 'hebt', 'had',
  'al', 'heel', 'erg', 'zeer', 'even',
  'you', 'he', 'him', 'she', 'they', 'them', 'we', 'i', 'me', 'it', 'its',
  'is', 'are', 'was', 'were', 'be', 'been', 'being', 'am',
  'do', 'does', 'did', 'have', 'has', 'had', 'will', 'would', 'should',
  'can', 'could', 'may', 'might', 'very', 'really', 'actually', 'just',
]);

const HEADLINE_DANGLING_TAIL = new Set([
  ...HEADLINE_END_ORPHAN,
  'don\'t', 'dont', 'won\'t', 'wont', 'can\'t', 'cant', 'not', 'never', 'no', 'niet', 'nooit',
  'is', 'are', 'was', 'were', 'be', 'been', 'being', 'am', 'do', 'does', 'did',
  'have', 'has', 'had', 'will', 'would', 'should', 'can', 'could', 'may', 'might', 'must',
  'back', 'you', 'they', 'we', 'he', 'she', 'it', 'that', 'which', 'who', 'when', 'while', 'where',
  'after', 'before', 'until', 'during', 'through', 'against', 'every', 'each', 'some', 'many',
  'and', 'or', 'but', 'so', 'yet', 'as', 'if', 'than', 'like',
  'protect', 'create', 'build', 'keep', 'make', 'give', 'take', 'find', 'show', 'tell', 'stop', 'get',
  'zijn', 'waren', 'wordt', 'werd', 'kan', 'kun', 'moet', 'mag', 'wil', 'zou',
  'tijdens', 'terwijl', 'nadat', 'voordat', 'totdat', 'elke', 'ieder', 'iedere', 'sommige',
  'en', 'of', 'maar', 'dus', 'want', 'als', 'dan', 'zoals',
]);

const HEADLINE_WEAK_LEAD = new Set([
  'to', 'of', 'in', 'on', 'at', 'for', 'with', 'from', 'by', 'into', 'van', 'op', 'aan', 'met',
  'voor', 'naar', 'uit', 'door', 'om', 'tot', 'te', 'how', 'why', 'what', 'who', 'when', 'where',
  'which', 'hoe', 'waarom', 'wat', 'wie', 'wanneer', 'waar', 'welke', 'and', 'or', 'but', 'en',
  'of', 'maar',
]);

export function isHeadlineFragment(headline: string): boolean {
  const clean = (headline || '').trim();
  if (!clean) return false; // "" (no headline) is valid; sentence fragments are not
  const words = clean.split(/\s+/).filter(Boolean);
  if (words.length < 2 || words.length > 5) return true;
  const firstLow = words[0].toLowerCase().replace(/^[^a-z0-9']+|[^a-z0-9']+$/gi, '');
  const secondLow = (words[1] ?? '').toLowerCase().replace(/^[^a-z0-9']+|[^a-z0-9']+$/gi, '');
  const lastLow = words[words.length - 1].toLowerCase().replace(/^[^a-z0-9']+|[^a-z0-9']+$/gi, '');
  const isHowToHook = firstLow === 'how' && secondLow === 'to' && words.length >= 3;
  if (HEADLINE_START_CONJ.has(firstLow)) return true;
  if (HEADLINE_DANGLING_TAIL.has(lastLow)) return true;
  if (HEADLINE_WEAK_LEAD.has(firstLow) && !isHowToHook) {
    return true;
  }
  const hasContent = words.some((w) => !HEADLINE_WEAK_WORDS.has(w.toLowerCase()));
  return !hasContent;
}

const HEADLINE_FILLER_WORDS = new Set([
  'most', 'many', 'some', 'every', 'always', 'usually', 'often', 'sometimes', 'maybe', 'probably',
  'simply', 'literally', 'actually', 'basically', 'honestly', 'suddenly', 'finally', 'today',
  'people', 'someone', 'somebody', 'person', 'thing', 'things', 'way', 'time', 'times', 'moment',
  'reason', 'truth', 'secret', 'problem', 'fact', 'point', 'part', 'kind', 'type', 'case',
  'make', 'makes', 'made', 'get', 'gets', 'got', 'give', 'gives', 'take', 'takes', 'keep', 'keeps',
  'want', 'wants', 'need', 'needs', 'know', 'knows', 'think', 'thinks', 'feel', 'feels', 'seem',
  'start', 'starts', 'begin', 'begins', 'become', 'becomes', 'happen', 'happens', 'tell', 'tells',
  'meeste', 'mensen', 'iemand', 'dingen', 'manier', 'keer', 'moment', 'eigenlijk', 'gewoon',
  'simpel', 'vaak', 'soms', 'altijd', 'misschien', 'waarschijnlijk', 'ineens', 'vandaag', 'reden',
  'waarheid', 'geheim', 'probleem', 'feit', 'punt', 'soort', 'geval', 'krijgt', 'krijgen', 'maakt',
  'maken', 'geeft', 'geven', 'neemt', 'nemen', 'blijft', 'blijven', 'denkt', 'denken', 'voelt',
  'voelen', 'wordt', 'worden', 'gebeurt', 'gebeuren', 'vertelt', 'zegt', 'zeggen',
]);

const HEADLINE_HIGH_SIGNAL_RE =
  /^(?:respect|trust|silence|silent|calm|power|frame|control|status|ego|fear|pride|envy|guilt|shame|anger|boundary|boundaries|leverage|habit|habits|focus|attention|presence|signal|signals|pattern|truth|lie|lies|mistake|mistakes|reaction|react|smile|eyes|voice|tone|energy|value|worth|loyalty|curious|curiosity|mirror|tension|pause|breathe|listen|watch|strangers|stranger|choice|courage|discipline|comfort|doubt|confidence|confident|insecure|weak|strong|trap|secret|flip|shift|protect|expose|hide|hides|hiding|forget|forgets|remember|break|broken|lose|losing|win|winning|vertrouwen|stilte|rust|kracht|controle|status|angst|trots|jaloezie|schuld|boos|grens|grenzen|gewoonte|gewoontes|focus|aandacht|aanwezigheid|signaal|signalen|patroon|leugen|fout|fouten|reactie|glimlach|ogen|stem|toon|energie|waarde|loyaliteit|nieuwsgierig|spiegel|spanning|pauze|luister|kijk|vreemden|keuze|moed|discipline|comfort|twijfel|zelfvertrouwen|onzeker|zwak|sterk|valkuil|omslag|bescherm|verberg|verbergt|vergeet|vergeten|onthoud|breek|verlies|winnen|onverantwoord\w*|afval|terugdeinst)$/i;

const HEADLINE_PIVOT_PREFIX_RE = /^(?:but|instead|so|yet|until|then|actually|rather|however|because|maar|dus|toch|totdat|dan|juist|omdat|want|in\s+plaats)/i;

function extractDynamicScriptHeadline(sentence: string): string {
  const cleanedRaw = sentence
    .replace(/^\s*(?:you|me|protagonist|viewer|ik|jij|je|hij|zij|ze|man|vrouw|vriend|vriendin|ander|persoon\s*[ab]|he|she|guy|girl|friend|other|person\s*[ab]|voice\s*[ab])\s*:\s*/i, '')
    .replace(/["“”()[\]]+/g, '')
    .replace(/(?<![a-zA-ZÀ-ÿ])['‘’]|['‘’](?![a-zA-ZÀ-ÿ])/g, '')
    .replace(/’/g, "'")
    .trim();
  if (!cleanedRaw) return '';

  // Split into meaningful clauses while tracking whether a clause follows a contrast/payoff pivot
  const rawClauses = cleanedRaw
    .split(/[.!?;—:\n]+/)
    .flatMap((c) => {
      const sub = c.split(/,\s*/).map((s) => s.trim()).filter(Boolean);
      return sub.length > 1 ? sub : [c.trim()];
    })
    .filter(Boolean);

  let bestSpan = '';
  let bestScore = -Infinity;

  for (let ci = 0; ci < rawClauses.length; ci++) {
    const clauseText = rawClauses[ci];
    const hasPivot = ci > 0 && HEADLINE_PIVOT_PREFIX_RE.test(clauseText);
    // Favor later/payoff clauses instead of blindly locking onto the opener
    const clauseBias = hasPivot ? 3.5 : ci === rawClauses.length - 1 && rawClauses.length > 1 ? 1.8 : 0.0;

    const rawWords = clauseText
      .replace(/[^a-zA-ZÀ-ÿ0-9\s'-]/g, ' ')
      .split(/\s+/)
      .filter(Boolean);
    if (rawWords.length < 2) continue;

    let start = 0;
    let end = rawWords.length;
    while (start < end && HEADLINE_START_CONJ.has(rawWords[start].toLowerCase())) start++;
    while (end > start && HEADLINE_DANGLING_TAIL.has(rawWords[end - 1].toLowerCase())) end--;
    const words = end - start >= 2 ? rawWords.slice(start, end) : [];
    if (words.length < 2) continue;

    const scoreSlice = (slice: string[]): number => {
      const cand = slice.join(' ');
      if (isHeadlineFragment(cand)) return -Infinity;
      let coreCount = 0;
      let highSignalCount = 0;
      let fillerCount = 0;
      let longWordBonus = 0;
      let negationPivotBonus = 0;
      for (const w of slice) {
        const wl = w.toLowerCase();
        if (HEADLINE_WEAK_WORDS.has(wl)) continue;
        if (HEADLINE_FILLER_WORDS.has(wl)) {
          fillerCount += 1;
          coreCount += 0.35;
          continue;
        }
        coreCount += 1;
        if (HEADLINE_HIGH_SIGNAL_RE.test(wl)) highSignalCount += 1;
        if (wl.length >= 7) longWordBonus += 1.0;
        if (/^(?:never|stop|don't|dont|not|no|nooit|niet|geen)$/.test(wl)) negationPivotBonus += 1.4;
      }
      if (coreCount < 0.8) return -Infinity;
      const firstLow = slice[0].toLowerCase();
      const strongLeadBonus =
        !HEADLINE_WEAK_WORDS.has(firstLow) && !HEADLINE_FILLER_WORDS.has(firstLow) ? 1.8 : -0.8;
      const lenBonus = slice.length === 3 ? 2.0 : slice.length === 2 ? 1.2 : slice.length === 4 ? 1.0 : 0.0;
      // Penalize slices dominated by generic openers ("MOST PEOPLE", "WHEN YOU", etc.)
      const openerPenalty = ci === 0 && rawClauses.length > 1 && highSignalCount === 0 && fillerCount > 0 ? 3.0 : 0;
      return (
        coreCount * 4.2 +
        highSignalCount * 4.8 +
        longWordBonus +
        negationPivotBonus +
        strongLeadBonus +
        lenBonus +
        clauseBias -
        fillerCount * 1.4 -
        openerPenalty
      );
    };

    if (words.length <= 4) {
      const sc = scoreSlice(words);
      if (sc > bestScore) {
        bestScore = sc;
        bestSpan = words.join(' ');
      }
      if (words.length <= 2) continue;
    }

    for (let len = Math.min(4, words.length); len >= 2; len--) {
      for (let i = 0; i <= words.length - len; i++) {
        const slice = words.slice(i, i + len);
        const sc = scoreSlice(slice);
        if (sc > bestScore) {
          bestScore = sc;
          bestSpan = slice.join(' ');
        }
      }
    }
  }

  if (bestSpan && !isHeadlineFragment(bestSpan)) return bestSpan.toUpperCase();
  return '';
}

/**
 * Writes a grammatical 2-4 word headline directly from the actual script sentence & scene intent —
 * NEVER strips stopwords out of narration and NEVER emits broken sentence fragments.
 */
export function writeGrammaticalSceneHeadline(
  sentence: string,
  prop: BeatProp = 'none',
  emotion: BeatEmotion = 'neutral',
): string {
  const cleanSentence = (sentence || '').trim();
  if (!cleanSentence) return prop === 'none' && emotion === 'neutral' ? '' : '';
  const low = cleanSentence.toLowerCase();
  const isNl = /\b(de|het|een|je|jij|jou|jouw|als|dat|die|niet|geen|met|voor|maar|omdat|zoals|terwijl|blijf|houd|werkt|goed|luistert?|rustig|appje|app-gesprek|spanning|stuur|wacht|ander|iemand)\b/i.test(cleanSentence);

  if (/^\s*how\s+to\s+(?:destroy|ruin)\s+(?:someone'?s|your)\s+reputation\b/i.test(cleanSentence)) {
    return /\bdestroy\b/i.test(cleanSentence) ? "HOW TO DESTROY SOMEONE'S REPUTATION" : 'HOW TO RUIN REPUTATION';
  }
  if (NEGATED_RETREAT_RE.test(cleanSentence)) {
    return isNl ? 'BLIJF STANDVASTIG' : 'STAND YOUR GROUND';
  }
  if (SEND_MESSAGE_RE.test(cleanSentence) || PHONE_IGNORE_RE.test(cleanSentence)) {
    if (/\b(double text|spam|too fast|no reply|left on read|ignored|te snel|geen reactie|negeren)\b/.test(low)) {
      return isNl ? 'GELEZEN · GEEN REACTIE' : 'READ — NO REPLY';
    }
    if (/\b(calm|short|wait|brief|rustig|kort|wacht)\b/.test(low)) {
      return isNl ? 'RUSTIGE REACTIE' : 'ONE CALM REPLY';
    }
    return '';
  }
  if (BENEFIT_FOR_A_ONLY_RE.test(cleanSentence) && !OTHER_PERSON_WARM_RE.test(cleanSentence)) {
    return isNl ? 'JOUW VOORDEEL' : 'YOUR ADVANTAGE';
  }
  if (/\b(argue|arguing|shout|shouting|yell|yelling|ruzie\w*|schreeuw\w*|bekvecht\w*)\b/.test(low)) {
    if (ANGRY_GROUP_RE.test(cleanSentence)) {
      return isNl ? 'SCHREEUWEN TEGEN GROEP' : 'YELLING AT OTHERS';
    }
    return isNl ? 'STOP MET SCHREEUWEN' : 'STOP ARGUING NOW';
  }
  if (/\b(feel attacked|attacked|defensive|aangevallen|verdedig\w*)\b/.test(low)) {
    return isNl ? 'GEVOEL VAN AANVAL' : 'FEEL ATTACKED';
  }
  if (/\b(cross(?:es|ed)?\s+(?:their\s+)?arms|turn(?:s|ed)?\s+away|shut(?:s)?\s+down|armen over elkaar|draait?\s+weg)\b/.test(low)) {
    return isNl ? 'SLUIT ZICH AF' : 'WALLS GO UP';
  }
  if (/\b(stop yourself|raise your hand|take a breath|pauzeer\w*|stop jezelf|adem uit)\b/.test(low)) {
    return isNl ? 'PAUZEER EERST' : 'PAUSE BEFORE REACTING';
  }
  if (/\b(listen|lean in|nod|luister\w*|knik\w*)\b/.test(low)) {
    return isNl ? 'ECHT LUISTEREN' : 'REALLY LISTEN';
  }
  if (/\b(ask\s+(?:a|one)?\s*question|questions|stel\s+een\s+vraag|vragen)\b/.test(low)) {
    return isNl ? 'STEL ÉÉN VRAAG' : 'ASK ONE QUESTION';
  }
  if (/\b(silence|quiet|stilte|zwijg\w*)\b/.test(low)) {
    return isNl ? 'KRACHT VAN STILTE' : 'HOLD THE SILENCE';
  }
  if (/\b(boundary|boundaries|say no|grens|grenzen|zeg nee)\b/.test(low)) {
    return isNl ? 'STEL EEN GRENS' : 'SET A BOUNDARY';
  }
  if (/\b(win any conversation)\b/.test(low)) {
    return isNl ? 'WIN ELK GESPREK' : 'WIN THE ROOM';
  }

  return extractDynamicScriptHeadline(cleanSentence);
}

function extractTitleFromSentence(sentence: string, prop: BeatProp = 'none', emotion: BeatEmotion = 'neutral'): string {
  return writeGrammaticalSceneHeadline(sentence, prop, emotion);
}

export const MAX_SPEECH_BUBBLE_CHARS = 40;

export function stripOuterQuotes(raw: string): string {
  const txt = String(raw || '').trim();
  if (txt.length >= 2) {
    if ((txt.startsWith('"') || txt.startsWith('“') || txt.startsWith('”')) && (txt.endsWith('"') || txt.endsWith('“') || txt.endsWith('”'))) {
      return txt.slice(1, -1).trim();
    }
    if ((txt.startsWith("'") || txt.startsWith('‘') || txt.startsWith('’')) && (txt.endsWith("'") || txt.endsWith('‘') || txt.endsWith('’'))) {
      return txt.slice(1, -1).trim();
    }
  }
  return txt.replace(/^["“”]+|["“”]+$/g, '').trim();
}

const TL_FULL_QUOTE_RE =
  /^\s*["“”]([^"“”]{2,})["“”]\s*[.!?]?\s*$/;

const TL_DIALOGUE_PREFIX_RE =
  /^\s*(you|me|protagonist|viewer|ik|jij|je|hij|zij|ze|man|vrouw|vriend|vriendin|ander|baas|they|them|boss|persoon\s*([ab])|he|she|guy|girl|friend|other|person\s*([ab])|voice\s*([ab])|speaker\s*([ab])|her|him|someone|partner)\s*:\s*(.+)$/i;

const TL_INLINE_ATTR_QUOTE_RE =
  /\b(you\s+(?:[a-z]{2,18}\s+)?(?:say|ask|think|tell(?:\s+(?:them|him|her|yourself))?)|i\s+(?:[a-z]{2,18}\s+)?(?:text|texted|tell(?:\s+(?:them|you|him|her|everyone))?|say|ask|whisper)|(?:their|her|his|someone'?s|the\s+other\s+person'?s|the\s+rival'?s|the\s+listener'?s|the\s+partner'?s|your)\s+brain\s+(?:asks?|answers?|thinks?|says?|replies?)|and\s+think|smile\s+and\s+say|(?:she|her\s+friend|the\s+girl|the\s+woman|girl|woman|they|someone|somebody|the\s+other\s+person|(?:your|the)\s+(?:partner|listener|rival))\s+(?:smiles?\s+and\s+|laughs?\s+and\s+)?(?:[a-z]{2,18}\s+)?(?:says?|asks?|replies?|replied|answers?|tells?|whispers?|adds?|thinks?|wonders?|assumes?|said|asked|thought)|he\s+(?:[a-z]{2,18}\s+)?(?:says?|asks?|replies?|answers?|whispers?|thinks?)|hij\s+(?:zegt|zei|vraagt|vroeg|denkt|dacht)|(?:zij|ze|het\s+meisje|de\s+vrouw|de\s+ander|iemand)\s+(?:zegt|zei|vraagt|vroeg|denkt|dacht|antwoordt|antwoordde|fluistert|fluisterde)|(?:zegt|zei|vraagt|vroeg|denkt|dacht|antwoordt|antwoordde|fluistert|fluisterde)\s+(?:zij|ze|het\s+meisje|de\s+vrouw|hij|de\s+ander|iemand)|jij\s+(?:zegt|vraagt|denkt)|(?:[a-z]{2,18}\s+){0,2}(?:say|says|said|ask|asks|asked|reply|replies|replied|answer|answers|answered|tell(?:\s+(?:them|him|her|yourself))?|text(?:\s+(?:you|them|him|her))?|whisper|whispers|whispered|add|adds|added|think|thinks|thought|zeg|zegt|zei|vraag|vraagt|vroeg|antwoord|antwoordt|antwoordde|fluister|fluistert|fluisterde|denk|denkt|dacht))\s*[:,]?\s*(?:["“”]([^"“”]{2,})["“”]|['‘]((?:(?!['’](?![a-zA-Z])).){2,}?)['’](?=[\s.,!?;:)\]]|$))/i;

function isExplicitDialogueBeat(sentence: string): boolean {
  return TL_DIALOGUE_PREFIX_RE.test(sentence) || TL_FULL_QUOTE_RE.test(sentence);
}

function extractSpeakerQuoteCue(sentence: string): { who: 'a' | 'b'; text: string; kind: 'speech' | 'thought' } | null {
  const pref = TL_DIALOGUE_PREFIX_RE.exec(sentence);
  if (pref) {
    const label = pref[1].toLowerCase().trim();
    const ab = (pref[2] || pref[3] || pref[4] || pref[5] || '').toLowerCase();
    const who: 'a' | 'b' = ab === 'a' || ['you', 'me', 'protagonist', 'viewer', 'ik', 'jij', 'je'].includes(label) ? 'a' : 'b';
    return { who, text: stripOuterQuotes(pref[6]), kind: 'speech' };
  }
  const inline = TL_INLINE_ATTR_QUOTE_RE.exec(sentence);
  if (inline) {
    const attr = inline[1].toLowerCase().trim();
    const text = (inline[2] || inline[3] || '').trim();
    const isBrain = /\bbrain\b/.test(attr);
    const isThought = isBrain || /\b(think|thinks|thought|wonder|wonders|assume|assumes|denkt|dacht)\b/.test(attr);
    const isFirstOrSecondPersonLead = /^(?:i|you|jij)\s+/i.test(attr);
    const who: 'a' | 'b' =
      !isFirstOrSecondPersonLead &&
      (TL_FEMALE_ATTR_SUBJ_RE.test(attr) ||
        attr.includes('his brain') ||
        (isBrain && /\bwhy am i helping\b/i.test(text)))
        ? 'b'
        : 'a';
    return { who, text, kind: isThought ? 'thought' : 'speech' };
  }
  return null;
}

export function extractQuotedTextForBubble(sentence: string): { who: 'a' | 'b'; text: string; kind: 'speech' | 'thought' } | null {
  const cue = extractSpeakerQuoteCue(sentence);
  if (cue && cue.text) {
    return { who: cue.who, text: cue.text.slice(0, MAX_SPEECH_BUBBLE_CHARS), kind: cue.kind };
  }
  const mFull = TL_FULL_QUOTE_RE.exec(String(sentence || '').trim());
  if (mFull) {
    return { who: 'a', text: mFull[1].trim().slice(0, MAX_SPEECH_BUBBLE_CHARS), kind: 'speech' };
  }
  return null;
}

export function buildSeamlessLoopBridge(firstSentence: string, lang: 'en' | 'nl'): string {
  const cleanFirst = String(firstSentence || '')
    .replace(/^["“”'‘’]+/, '')
    .trim()
    .toLowerCase();
  const firstWord = (cleanFirst.split(/\s+/)[0] || '').replace(/[^a-zà-ÿ'-]/gi, '');
  if (lang === 'nl') {
    if (firstWord === 'waarom') return 'En dat is precies de reden';
    if (firstWord === 'wat') return 'En nu zie je meteen';
    if (firstWord === 'hoe') return 'En precies daarom snap je';
    if (firstWord === 'stop') return 'En precies daarom zeg ik';
    if (firstWord === 'nooit' || firstWord === 'altijd') return 'En precies daarom geldt';
    if (firstWord === 'wanneer' || firstWord === 'als' || firstWord === 'zodra') return 'En alles verandert meteen';
    if (firstWord === 'de' || firstWord === 'mensen') return 'En precies daarom begrijp je';
    return 'En dat is de reden voor';
  }
  if (firstWord === 'why') return 'And that is the exact reason';
  if (firstWord === 'what') return 'And now you finally know';
  if (firstWord === 'how') return 'And that is simply';
  if (firstWord === 'stop' || firstWord === 'never' || firstWord === "don't" || firstWord === 'dont') {
    return 'And that is why you should';
  }
  if (firstWord === 'when' || firstWord === 'if') return 'And everything shifts the moment';
  if (firstWord === 'most' || firstWord === 'people') return 'Which explains the exact reason';
  return 'And it all starts when';
}

export function isLoopBridgeLine(lastSay: string): boolean {
  const t = String(lastSay || '').trim();
  if (!t) return false;
  if (t.endsWith('...') || t.endsWith('…') || t.endsWith(',') || t.endsWith('—')) return true;
  if (!/[.!?]$/.test(t)) return true;
  return /\b(daarom|precies daarom|en dat is|de reden|dat verklaart|that is the exact reason|why you should|explains the exact reason|shifts the moment|finally know|all starts when|which is why|and that's why)\b/i.test(t);
}

// Broad expressive pose cycle for high visual variety across non-scenic narration beats
const NEUTRAL_NARRATION_CYCLE: PoseName[] = [
  'explain',
  'lean_in',
  'point',
  'think',
  'talk',
  'arms_crossed',
  'listen',
  'smile',
  'stop_hand',
  'shield_pose',
  'step_back',
  'shrug',
  'hands_up',
  'uncross',
  'walk_toward',
  'walk_away',
];

const ACTION_16_9_NARRATION_CYCLE: PoseName[] = [
  'walk_toward',
  'point',
  'lean_in',
  'explain',
  'talk',
  'hands_up',
  'uncross',
  'step_back',
  'shield_pose',
];

function rankPosesForSentence(sentence: string): PoseName[] {
  const scores = new Map<PoseName, number>();
  for (const p of NEUTRAL_NARRATION_CYCLE) scores.set(p, 0);
  const scoringText = stripNegatedContrastClauses(sentence);

  for (const [pose, res] of Object.entries(POSE_KEYWORDS) as Array<[PoseName, RegExp[] | undefined]>) {
    if (!res) continue;
    for (const re of res) {
      if (re.test(scoringText)) {
        scores.set(pose, (scores.get(pose) ?? 0) + 5);
      }
    }
  }

  for (const cue of SEMANTIC_INTENTS) {
    if (cue.patterns.some((p) => p.test(scoringText))) {
      cue.preferredPoses.forEach((pp, i) => {
        scores.set(pp, (scores.get(pp) ?? 0) + Math.max(1, 3 - i));
      });
    }
  }

  if (sentence.includes('?')) {
    scores.set('think', (scores.get('think') ?? 0) + 3);
    scores.set('shrug', (scores.get('shrug') ?? 0) + 2);
    scores.set('lean_in', (scores.get('lean_in') ?? 0) + 2);
  } else if (sentence.includes('!')) {
    scores.set('hands_up', (scores.get('hands_up') ?? 0) + 2);
    scores.set('point', (scores.get('point') ?? 0) + 2);
  }

  if (NEGATED_RETREAT_RE.test(sentence)) {
    scores.set('step_back', (scores.get('step_back') ?? 0) - 20);
    scores.set('cower_small', (scores.get('cower_small') ?? 0) - 20);
    scores.set('walk_away', (scores.get('walk_away') ?? 0) - 20);
    scores.set('shield_pose', (scores.get('shield_pose') ?? 0) + 12);
    scores.set('stop_hand', (scores.get('stop_hand') ?? 0) + 9);
  }
  if (NEGATED_WALK_AWAY_RE.test(sentence)) {
    scores.set('walk_away', (scores.get('walk_away') ?? 0) - 20);
    scores.set('shield_pose', (scores.get('shield_pose') ?? 0) + 8);
    scores.set('walk_toward', (scores.get('walk_toward') ?? 0) + 7);
  }
  if (NEGATED_SHOUT_RE.test(sentence)) {
    scores.set('shout', (scores.get('shout') ?? 0) - 12);
    scores.set('argue', (scores.get('argue') ?? 0) - 10);
    scores.set('stop_hand', (scores.get('stop_hand') ?? 0) + 8);
    scores.set('listen', (scores.get('listen') ?? 0) + 6);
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
  if (HUG_RE.test(sentence) || poseA === 'hug') return { poseB: 'hug', emotionB: 'happy' };
  if (KISS_RE.test(sentence) || poseA === 'kiss') return { poseB: 'kiss', emotionB: 'in_love' };
  if (NO_SELF_CONTROL_RE.test(sentence) || WALK_AND_PUNCH_RE.test(sentence) || poseA === 'walk_and_punch') {
    return { poseB: 'fall_shock', emotionB: 'shocked' };
  }
  if (PUNCH_RE.test(sentence) || poseA === 'punch') return { poseB: 'fall_shock', emotionB: 'shocked' };
  if (poseA === 'devil_scare') return { poseB: 'fall_shock', emotionB: 'shocked' };
  if (poseA === 'devil_threat') return { poseB: 'cower_small', emotionB: 'anxious' };
  if (poseA === 'devil_taunt') return { poseB: 'scared', emotionB: 'anxious' };
  if (MANIPULATE_RE.test(sentence) || poseA === 'pull_strings') return { poseB: 'cower_small', emotionB: 'anxious' };
  if (GOSSIP_RE.test(sentence) || poseA === 'gossip_whisper') return { poseB: 'turn_away', emotionB: 'sad' };
  if (PHONE_IGNORE_RE.test(sentence) && !SEND_MESSAGE_RE.test(sentence)) return { poseB: 'slump_sad', emotionB: 'sad' };
  if (SEND_MESSAGE_RE.test(sentence)) return { poseB: 'listen', emotionB: 'curious' };
  if (SPILL_COFFEE_RE.test(sentence)) return { poseB: 'step_back', emotionB: 'shocked' };
  if (BRAG_EGO_RE.test(sentence) || poseA === 'brag_tall') return { poseB: 'cower_small', emotionB: 'anxious' };
  if (DOOR_SLAM_RE.test(sentence) || poseA === 'door_slam') return { poseB: 'fall_shock', emotionB: 'shocked' };
  if (OPEN_DOOR_RE.test(sentence) || poseA === 'open_door') return { poseB: 'walk_toward', emotionB: 'curious' };
  if (WHISPER_RE.test(sentence) || poseA === 'whisper') return { poseB: 'listen', emotionB: 'curious' };
  if (ARGUE_RE.test(sentence) || poseA === 'argue') return { poseB: 'argue', emotionB: 'angry' };
  if (SHOUT_RE.test(sentence) || poseA === 'shout') return { poseB: 'cower_small', emotionB: 'anxious' };
  if (STOP_HAND_RE.test(sentence) || poseA === 'stop_hand') return { poseB: 'step_back', emotionB: 'shocked' };
  if (TURN_AWAY_RE.test(sentence) || poseA === 'turn_away') return { poseB: 'step_back', emotionB: 'tense' };
  if (/\b(push(?:es|ed|ing)?|pressur(?:e|ed|ing)|bully(?:ing)?|confront\w*|challeng\w*|duw(?:t|en)?|onder druk)\b/i.test(sentence) && (poseA === 'shield_pose' || poseA === 'arms_crossed' || poseA === 'stop_hand')) {
    return { poseB: 'point', emotionB: 'angry' };
  }
  if (UNCROSSED_RELAX_RE.test(sentence) || poseA === 'uncross') return { poseB: 'smile', emotionB: 'relaxed' };
  if (WALK_TOWARD_RE.test(sentence)) return { poseB: 'walk_toward', emotionB: 'confident' };
  if (WAVE_RE.test(sentence)) return { poseB: 'wave', emotionB: 'happy' };
  if (OTHER_PERSON_RETREAT_RE.test(sentence)) {
    return {
      poseB: /\b(walk(?:s|ed|ing)?\s+away|loopt?\s+weg|pull(?:s|ed|ing)?\s+away|trekt?\s+weg)\b/i.test(sentence) ? 'walk_away' : 'step_back',
      emotionB: 'tense',
    };
  }
  if (OTHER_PERSON_WARM_RE.test(sentence)) {
    return { poseB: 'smile', emotionB: 'happy' };
  }
  // When narration describes an advantage or good outcome solely for protagonist A, partner B observes calmly — never cheers or smiles
  if (BENEFIT_FOR_A_ONLY_RE.test(sentence)) {
    return { poseB: 'listen', emotionB: 'curious' };
  }
  if (/\b(scared|afraid|fear|terrified|bang|angst\w*|panic)\b/i.test(sentence)) {
    return { poseB: 'scared', emotionB: 'anxious' };
  }
  if (OTHER_PERSON_TALKING_RE.test(sentence)) {
    return { poseB: 'talk', emotionB: 'confident' };
  }
  if (OVERTHINK_RE.test(sentence) || poseA === 'sit_think' || poseA === 'cower_small' || poseA === 'slump_sad') {
    return { poseB: 'listen', emotionB: 'curious' };
  }
  if (WEAR_MASK_RE.test(sentence) || poseA === 'wear_mask') {
    return { poseB: 'arms_crossed', emotionB: 'tense' };
  }
  if (isExplicitDialogueBeat(sentence) || poseA === 'talk') {
    return { poseB: 'listen', emotionB: 'curious' };
  }
  if (/\b(loopt?\s+weg|walk\s+away|verlaat|pull\s+away)\b/i.test(sentence) && poseA !== 'walk_away') {
    return { poseB: 'walk_away', emotionB: 'tense' };
  }

  const isConflictLine = /\b(argue|shout|yell|angry|attack|blame|accus|threat|ruzie|schreeuw|boos|aanval|verwijt)\b/i.test(sentence);
  const isShockLine = /\b(shock|stun|gasp|spill|sudden|trap|destroy|schok|schrik|mors)\b/i.test(sentence);
  const candidatesByA: Partial<Record<PoseName, PoseName[]>> = {
    explain: ['listen', 'think', 'arms_crossed'],
    think: ['lean_in', 'explain', 'arms_crossed'],
    lean_in: ['listen', 'talk', 'think'],
    point: isConflictLine ? ['step_back', 'arms_crossed', 'listen'] : ['listen', 'think', 'arms_crossed'],
    arms_crossed: ['explain', 'walk_away', 'step_back'],
    step_back: isConflictLine ? ['point', 'arms_crossed', 'listen'] : ['listen', 'think', 'lean_in'],
    walk_away: ['arms_crossed', 'slump_sad', 'step_back'],
    smile: ['listen', 'lean_in', 'explain'],
    scared: ['step_back', 'arms_crossed', 'stop_hand'],
    hands_up: isShockLine ? ['fall_shock', 'step_back', 'scared'] : ['listen', 'lean_in', 'think'],
    listen: ['talk', 'explain', 'think'],
    shield_pose: isConflictLine ? ['step_back', 'arms_crossed', 'stop_hand'] : ['listen', 'think', 'arms_crossed'],
    stop_hand: ['step_back', 'listen', 'think'],
    uncross: ['smile', 'listen'],
    turn_away: ['step_back', 'slump_sad', 'arms_crossed'],
    shrug: ['think', 'explain', 'listen'],
    facepalm: ['shrug', 'listen', 'think'],
    celebrate: ['listen', 'think'],
    clap: ['listen', 'think'],
    beg: ['arms_crossed', 'step_back', 'turn_away', 'listen'],
    idle: ['explain', 'listen', 'think'],
  };

  const list = candidatesByA[poseA] ?? ['listen', 'think', 'arms_crossed'];
  const nonRepeat = list.find((p) => p !== prevPoseB && p !== poseA) ?? list[0];
  let emotionB = defaultEmotionForPose(nonRepeat);
  if (poseA === 'point' && nonRepeat === 'step_back') emotionB = 'tense';
  return { poseB: nonRepeat, emotionB };
}

export interface SplitScriptOptions {
  defaultPrimaryGender?: FigureGender;
  defaultSecondaryGender?: FigureGender;
  format?: VideoFormat;
}

/**
 * Analyseert het script per zin over alle 44 poses, emoties, camera's, decor-props
 * en tegenspelers zodat elke scène maximaal visueel spreekt en niet in herhaling valt.
 */
export interface ScriptNarrativeContext {
  isBehindBackStory: boolean;
  hasFriendGroup: boolean;
  targetGender: FigureGender;
}

export function analyzeScriptNarrativeContext(script: string): ScriptNarrativeContext {
  const s = String(script || '');
  const isBehindBackStory =
    /\b(ruin\s+(?:someone'?s|your)\s+reputation|destroy\s+(?:someone'?s|your)\s+reputation|behind\s+(?:your|their|his|her|someone'?s)\s+back)\b/i.test(s) ||
    (/\bdefend(?:ed)?\s+you\b/i.test(s) && /\b(friends?|everyone|tell\s+them|cut\s+them\s+off|told\s+you)\b/i.test(s));
  const hasFriendGroup = /\b(everyone|all\s+your\s+friends|friends|them|they|group|bystanders)\b/i.test(s);
  const targetGender: FigureGender = /\b(she'?s|she|her)\b/i.test(s)
    ? 'girl'
    : /\b(he'?s|he|his|him)\b/i.test(s)
      ? 'boy'
      : 'neutral';
  return { isBehindBackStory, hasFriendGroup, targetGender };
}

export function splitScriptToBeats(script: string, options?: SplitScriptOptions): Beat[] {
  if (isStructuredBeatScript(script)) {
    return splitStructuredScriptToBeats(script, {
      defaultPrimaryGender: options?.defaultPrimaryGender,
      defaultSecondaryGender: options?.defaultSecondaryGender,
      format: options?.format,
    });
  }
  const narrativeCtx = analyzeScriptNarrativeContext(script);
  const baseSegments = splitScriptWithSections(script, splitIntoSentences);
  type ExpandedSeg =
    | { kind: 'card'; card: import('./types').SectionCardData }
    | { kind: 'clause'; text: string; quoteCue?: QuoteSentencePart['quoteCue'] };
  const segments: ExpandedSeg[] = baseSegments.flatMap((seg): ExpandedSeg[] => {
    if (seg.kind === 'card') return [seg];
    return splitQuotePartsFromSentence(seg.text).flatMap((p): ExpandedSeg[] => {
      if (p.quoteCue) {
        return [
          {
            kind: 'clause',
            text: p.text,
            quoteCue: p.quoteCue,
          },
        ];
      }
      return splitCommaClausesOutsideQuotes(p.text).map((clauseText) => ({
        kind: 'clause',
        text: clauseText,
      }));
    });
  });
  const clauses = segments
    .filter((s): s is { kind: 'clause'; text: string; quoteCue?: QuoteSentencePart['quoteCue'] } => s.kind === 'clause')
    .map((s) => s.text);
  if (segments.length === 0) return [];

  const soloPositions: FigureAt[] = ['center', 'left', 'right', 'center'];
  let soloPosCursor = 0;
  let prevPoseA: PoseName | null = null;
  const recentPosesA: PoseName[] = [];
  let prevPoseB: PoseName | null = null;
  let prevWasTwo = false;
  let sameLayoutStreak = 0;
  let prevHadArrow = false;
  let prevProp: BeatProp = 'none';
  let prevCamera: BeatCamera = 'normal';
  let consecutiveTitles = 0;
  let extraTitlesCount = 0;
  let lastTitleIdx = -10;
  let spokenIdx = 0;
  const isWidescreen = options?.format === '16:9';
  const neutralCycle = isWidescreen ? ACTION_16_9_NARRATION_CYCLE : NEUTRAL_NARRATION_CYCLE;
  const scriptHasGirl = GIRL_KEYWORD_RE.test(script) || DATING_APPROACH_RE.test(script);
  const scriptIsDarkPsychology = isDarkPsychologyText(script);
  let activePhoneQuote: string | null = null;

  return segments.map((seg, segIdx) => {
    if (seg.kind === 'card') {
      const card = seg.card;
      const cardTitle = card.number ? `${card.number}. ${card.title}` : card.title;
      return {
        say: '',
        title: cardTitle.toUpperCase(),
        lighting: 'spotlight' as SceneLighting,
        figures: [{ who: 'a' as FigureWho, pose: 'idle' as PoseName, at: 'center' as FigureAt, emotion: 'confident' as BeatEmotion }],
        sectionCard: card,
      };
    }

    const say = seg.text;
    const carriedQuoteCue = seg.quoteCue;
    const nextSeg = segIdx + 1 < segments.length ? segments[segIdx + 1] : null;
    const idx = spokenIdx++;
    const isFirst = idx === 0;
    const isLast = idx === clauses.length - 1;
    const isNl = /\b(de|het|een|je|jij|jou|jouw|als|dat|die|niet|geen|met|voor|maar|omdat|zoals|terwijl|blijf|houd|werkt|goed|luistert?|rustig|appje|app-gesprek|spanning|stuur|wacht|ander|iemand)\b/i.test(say);
    const ranked = rankPosesForSentence(say);

    const isFastWalk = DOORWAY_FAST_WALK_RE.test(say);
    const isKingThrone = KING_THRONE_RE.test(say);
    const isPutOnCrown = PUT_ON_CROWN_RE.test(say);
    const isAngryGroup = ANGRY_GROUP_RE.test(say);
    const isLitter = LITTER_TRASH_RE.test(say);
    const isVerbalSnap = VERBAL_SNAP_RE.test(say);
    const isNoControl = !isVerbalSnap && NO_SELF_CONTROL_RE.test(say);
    const isManip = MANIPULATE_RE.test(say);
    const isDevilScare = (scriptIsDarkPsychology || isDarkPsychologyText(say)) && DEVIL_SCARE_RE.test(say);
    const isDevilThreat = (scriptIsDarkPsychology || isDarkPsychologyText(say)) && DEVIL_THREAT_RE.test(say);
    const isDevilTaunt = (scriptIsDarkPsychology || isDarkPsychologyText(say)) && DEVIL_TAUNT_RE.test(say);
    const isSendMessage = SEND_MESSAGE_RE.test(say);
    const isSpillCoffee = SPILL_COFFEE_RE.test(say);
    const isPhoneIgnore = !isSendMessage && PHONE_IGNORE_RE.test(say);
    const isMask = WEAR_MASK_RE.test(say);
    const isOverthink = OVERTHINK_RE.test(say);
    const isPeoplePlease = PEOPLE_PLEASE_RE.test(say);
    const isBrag = BRAG_EGO_RE.test(say);
    const isGossip = GOSSIP_RE.test(say);
    const isProcrastinate = !isSendMessage && PROCRASTINATE_RE.test(say);
    const isBeg = BEG_RE.test(say);
    const isSadLonely = SAD_LONELY_RE.test(say);
    const isInLove = IN_LOVE_RE.test(say);
    const isDoorSlam = DOOR_SLAM_RE.test(say);
    const isOpenDoor = !isDoorSlam && OPEN_DOOR_RE.test(say);
    const isPunch = !isVerbalSnap && (isNoControl || WALK_AND_PUNCH_RE.test(say) || PUNCH_RE.test(say));
    const isDisgusted = DISGUSTED_RE.test(say);
    const isRelaxedUncross = UNCROSSED_RELAX_RE.test(say);

    const isBehindBackQuoteReply = Boolean(activePhoneQuote && TL_FULL_QUOTE_RE.test(say));
    const isPhoneReplyContext =
      isSendMessage ||
      isBehindBackQuoteReply ||
      (narrativeCtx.isBehindBackStory && /\bthey\s+talked\b.*\bdefended\s+you\b/i.test(say));
    if (isSendMessage && nextSeg?.kind === 'clause' && TL_FULL_QUOTE_RE.test(nextSeg.text)) {
      activePhoneQuote = stripOuterQuotes(nextSeg.text);
    } else if (!isPhoneReplyContext) {
      activePhoneQuote = null;
    }

    const isGirlScene = GIRL_KEYWORD_RE.test(say) || DATING_APPROACH_RE.test(say);
    const hasOtherPerson = TWO_PERSON_RE.test(say) || isGirlScene || narrativeCtx.isBehindBackStory;
    const mustPair =
      !isAngryGroup &&
      !isLitter &&
      (HUG_RE.test(say) ||
        KISS_RE.test(say) ||
        isPunch ||
        isVerbalSnap ||
        isManip ||
        isPhoneIgnore ||
        isPhoneReplyContext ||
        isGossip ||
        narrativeCtx.isBehindBackStory ||
        ARGUE_RE.test(say) ||
        SHOUT_RE.test(say) ||
        WHISPER_RE.test(say) ||
        WALK_TOWARD_RE.test(say) ||
        isDoorSlam ||
        isExplicitDialogueBeat(say) ||
        (isGirlScene && (DATING_APPROACH_RE.test(say) || GIRL_KEYWORD_RE.test(say))) ||
        (scriptHasGirl && !isOverthink && (isFirst || idx === 1 || idx % 2 === 0)));

    const isNegatedRetreat = NEGATED_RETREAT_RE.test(say);
    const isNegatedShout = NEGATED_SHOUT_RE.test(say);
    const isNegatedWalkAway = NEGATED_WALK_AWAY_RE.test(say);
    const speechCue = carriedQuoteCue ?? extractQuotedTextForBubble(say);

    let explicitMatched = true;
    let poseA: PoseName = ranked[0] ?? neutralCycle[idx % neutralCycle.length];
    if (isFastWalk) poseA = 'walk_fast';
    else if (isKingThrone) poseA = 'sit_throne';
    else if (isPutOnCrown) poseA = 'wear_crown';
    else if (isLitter) poseA = 'litter_trash';
    else if (isAngryGroup) poseA = 'shout';
    else if (isVerbalSnap) poseA = 'listen';
    else if (isNoControl || WALK_AND_PUNCH_RE.test(say)) poseA = 'walk_and_punch';
    else if (PUNCH_RE.test(say) && !isVerbalSnap) poseA = 'punch';
    else if (isDoorSlam) poseA = 'door_slam';
    else if (isDevilScare) poseA = 'devil_scare';
    else if (isDevilThreat) poseA = 'devil_threat';
    else if (isDevilTaunt) poseA = 'devil_taunt';
    else if (isManip) poseA = 'pull_strings';
    else if (isGossip) poseA = narrativeCtx.isBehindBackStory ? 'whisper' : 'gossip_whisper';
    else if (isSendMessage || isPhoneReplyContext) poseA = 'scroll_phone';
    else if (isPhoneIgnore) poseA = 'scroll_phone';
    else if (isSpillCoffee) poseA = 'fall_shock';
    else if (isMask) poseA = 'wear_mask';
    else if (isBrag) poseA = 'brag_tall';
    else if (isNegatedRetreat) poseA = prevPoseA === 'shield_pose' ? 'stop_hand' : 'shield_pose';
    else if (isNegatedWalkAway) poseA = 'walk_toward';
    else if (isBeg) poseA = 'beg';
    else if (isPeoplePlease) poseA = 'cower_small';
    else if (CLIMB_STAIRS_RE.test(say)) poseA = 'climb_stairs';
    else if (SIT_THINK_RE.test(say)) poseA = 'sit_think';
    else if (isSadLonely) poseA = 'slump_sad';
    else if (isOverthink) poseA = 'sit_think';
    else if (isProcrastinate) poseA = 'check_watch';
    else if (HUG_RE.test(say)) poseA = 'hug';
    else if (KISS_RE.test(say)) poseA = 'kiss';
    else if (WHISPER_RE.test(say)) poseA = 'whisper';
    else if (isOpenDoor) poseA = 'open_door';
    else if (CLAP_RE.test(say)) poseA = 'clap';
    else if (CELEBRATE_RE.test(say)) poseA = 'celebrate';
    else if (SALUTE_RE.test(say)) poseA = 'salute';
    else if (CHECK_WATCH_RE.test(say)) poseA = 'check_watch';
    else if (FALL_SHOCK_RE.test(say)) poseA = 'fall_shock';
    else if (SHIELD_POSE_RE.test(say)) poseA = 'shield_pose';
    else if (STOP_HAND_RE.test(say)) poseA = 'stop_hand';
    else if (TURN_AWAY_RE.test(say)) poseA = 'turn_away';
    else if (isRelaxedUncross) poseA = 'uncross';
    else if (FACEPALM_RE.test(say)) poseA = 'facepalm';
    else if (SHRUG_RE.test(say)) poseA = 'shrug';
    else if (WAVE_RE.test(say)) poseA = 'wave';
    else if (ARGUE_RE.test(say) && !isNegatedShout) poseA = 'argue';
    else if (SHOUT_RE.test(say) && !isNegatedShout) poseA = prevPoseA === 'shout' ? 'argue' : 'shout';
    else if (isNegatedShout) poseA = 'stop_hand';
    else if (WALK_TOWARD_RE.test(say)) poseA = 'walk_toward';
    else if (speechCue?.who === 'a' || isExplicitDialogueBeat(say)) poseA = speechCue?.who === 'b' ? 'listen' : 'talk';
    else {
      explicitMatched = false;
      const nonRecentRanked = ranked.find((p) => !recentPosesA.includes(p) && p !== 'idle' && (!isWidescreen || (p !== 'think' && p !== 'arms_crossed')));
      const fallbackCycle = neutralCycle.find((p) => !recentPosesA.includes(p));
      poseA =
        nonRecentRanked ??
        fallbackCycle ??
        ranked.find((p) => p !== prevPoseA && p !== 'idle') ??
        neutralCycle[idx % neutralCycle.length];
    }

    const bIsActingAlone =
      OTHER_PERSON_RETREAT_RE.test(say) ||
      OTHER_PERSON_WARM_RE.test(say) ||
      OTHER_PERSON_TALKING_RE.test(say);
    const isDevilAction = isDevilScare || isDevilThreat || isDevilTaunt;
    if (bIsActingAlone && !isSpillCoffee && !isMask && !isNoControl && !isPunch && !isDoorSlam && !isDevilAction && !narrativeCtx.isBehindBackStory) {
      poseA = OTHER_PERSON_TALKING_RE.test(say)
        ? 'listen'
        : OTHER_PERSON_RETREAT_RE.test(say)
          ? 'explain'
          : 'lean_in';
    } else if (speechCue?.who === 'b' && !isMask && !isSpillCoffee && !isNoControl && !isPunch && !isDoorSlam && !isDevilAction && !isPhoneReplyContext) {
      poseA = speechCue.kind === 'thought' ? 'lean_in' : 'listen';
    }
    if (poseA === 'idle') {
      poseA = isFirst ? 'walk_toward' : 'explain';
    }
    if (isFirst && poseA === 'think' && hasOtherPerson) {
      poseA = 'lean_in';
    }

    if (explicitMatched && poseA === prevPoseA) {
      if (poseA === 'punch') poseA = 'walk_and_punch';
      else if (poseA === 'walk_and_punch') poseA = 'punch';
      else if (poseA === 'shout' && !isAngryGroup) poseA = 'argue';
      else if (poseA === 'argue') poseA = 'point';
      else if (poseA === 'celebrate') poseA = 'clap';
    }

    const intent = detectIntentForSentence(say, poseA);
    let emotionA: BeatEmotion = intent.emotion;
    if (isInLove) emotionA = 'in_love';
    else if (isDisgusted) emotionA = 'disgusted';
    else if (isRelaxedUncross) emotionA = 'relaxed';
    else if (isNegatedRetreat || isNegatedWalkAway || isNegatedShout) emotionA = 'confident';
    else if (isAngryGroup || poseA === 'shout' || isDevilScare || isDevilThreat) emotionA = 'angry';
    else if (isLitter || isBrag || isManip || isDevilTaunt) emotionA = 'arrogant';
    else if (isMask || poseA === 'facepalm') emotionA = 'ashamed';
    else if (isBeg || poseA === 'beg') emotionA = 'pleading';
    else if (isOverthink) emotionA = 'overwhelmed';
    else if (isPeoplePlease) emotionA = 'anxious';
    else if (isSadLonely) emotionA = 'sad';
    else if (poseA === 'hug' || poseA === 'kiss' || poseA === 'celebrate' || poseA === 'wave' || poseA === 'clap') emotionA = 'happy';
    else if (poseA === 'punch' || poseA === 'walk_and_punch' || poseA === 'door_slam' || poseA === 'argue') emotionA = 'angry';
    else if (isSendMessage || isPhoneReplyContext) emotionA = 'confident';
    else if (isSpillCoffee || poseA === 'fall_shock') emotionA = 'shocked';
    else if (poseA === 'stop_hand' || poseA === 'shield_pose' || poseA === 'climb_stairs' || poseA === 'salute') emotionA = 'confident';
    else if (isVerbalSnap) emotionA = 'tense';

    // Behind-the-back / reputation isolation choreography overrides for unmistakable roles & progression
    let bystanderGroup: import('./types').BeatBystanderGroup | undefined;
    let targetReaction: 'none' | 'flinch' | undefined;
    let warningAccent: boolean | undefined;
    let pauseBefore: boolean | undefined;
    let overrideBubble: BeatSpeechBubble[] | undefined;
    let suppressBubbles = false;
    let overrideCamera: BeatCamera | undefined;
    let overrideCameraFocus: FigureWho | 'center' | undefined;

    const isBehindBackTell =
      narrativeCtx.isBehindBackStory &&
      (/\b(behind\s+(?:your|their|his|her|someone'?s)\s+back|tell\s+everyone|going\s+through\s+a\s+lot|sounds?\s+sweet)\b/i.test(say));
    const isBehindBackDoubt =
      narrativeCtx.isBehindBackStory &&
      /\b(something'?s\s+wrong\s+with\s+you|now\s+they\s+think|cut\s+them\s+off|i\s+tell\s+them|told\s+you)\b/i.test(say);
    const isFriendsExit =
      narrativeCtx.isBehindBackStory &&
      /\bzero\s+bad\s+words\b/i.test(say);
    const isFriendsGone =
      /\b(all\s+your\s+friends\s+gone|friends\s+gone|no\s+one\s+left)\b/i.test(say);
    const isCheckQuestion =
      (narrativeCtx.isBehindBackStory || /\bdefended\s+you\b/i.test(script)) &&
      /\bwhat\s+did\s+they\s+say\b/i.test(say);
    const isAskLead =
      narrativeCtx.isBehindBackStory && /^\s*ask\s*,?\s*$/i.test(say);
    const isSomeoneDefendedQuote =
      narrativeCtx.isBehindBackStory &&
      !isPhoneReplyContext &&
      TL_FULL_QUOTE_RE.test(say) &&
      /\bi\s+defended\s+you\b/i.test(say);
    const isGoingThroughLotQuote =
      narrativeCtx.isBehindBackStory &&
      /\bgoing\s+through\s+a\s+lot\b/i.test(say);
    const isToldYouQuote =
      narrativeCtx.isBehindBackStory &&
      /\btold\s+you\b/i.test(say);

    if (isCheckQuestion) {
      warningAccent = true;
      pauseBefore = true;
      overrideCamera = 'normal';
      overrideCameraFocus = 'b';
      poseA = 'listen';
      emotionA = 'tense';
      overrideBubble = [{ who: 'b', text: stripOuterQuotes(say).slice(0, MAX_SPEECH_BUBBLE_CHARS), style: 'question' }];
    } else if (isAskLead) {
      overrideCamera = 'normal';
      poseA = 'listen';
      emotionA = 'tense';
    } else if (isSomeoneDefendedQuote) {
      overrideCamera = 'normal';
      poseA = 'talk';
      emotionA = 'confident';
      overrideBubble = [{ who: 'a', text: stripOuterQuotes(say).slice(0, MAX_SPEECH_BUBBLE_CHARS), style: 'normal' }];
    } else if (isFriendsGone) {
      overrideCamera = 'close_up_eyes';
      overrideCameraFocus = 'b';
      poseA = 'smile';
      emotionA = 'arrogant';
    } else if (isFriendsExit) {
      bystanderGroup = { count: 3, state: 'exit_frame', side: 'left', excludeTarget: true };
      overrideCamera = 'normal';
      poseA = 'arms_crossed';
      emotionA = 'confident';
    } else if (isPhoneReplyContext && !isSendMessage) {
      targetReaction = 'flinch';
      overrideCamera = 'normal';
      poseA = 'scroll_phone';
      emotionA = 'confident';
      overrideBubble = [{ who: 'a', text: stripOuterQuotes(say).slice(0, MAX_SPEECH_BUBBLE_CHARS), style: 'normal' }];
    } else if (isSendMessage) {
      overrideCamera = 'normal';
      poseA = 'scroll_phone';
      emotionA = 'confident';
      if (activePhoneQuote) {
        overrideBubble = [{ who: 'a', text: activePhoneQuote.slice(0, MAX_SPEECH_BUBBLE_CHARS), style: 'normal' }];
      }
    } else if (isBehindBackDoubt) {
      bystanderGroup = { count: 3, state: 'turn_away', side: 'left', excludeTarget: true };
      overrideCamera = 'normal';
      if (isToldYouQuote) {
        poseA = 'point';
        emotionA = 'arrogant';
        overrideBubble = [{ who: 'a', text: stripOuterQuotes(say).slice(0, MAX_SPEECH_BUBBLE_CHARS), style: 'normal' }];
      } else if (/\bsomething'?s\s+wrong\s+with\s+you\b/i.test(say)) {
        poseA = 'smile';
        emotionA = 'arrogant';
        suppressBubbles = true;
      } else {
        poseA = 'explain';
        emotionA = 'confident';
        suppressBubbles = true;
      }
    } else if (isBehindBackTell) {
      bystanderGroup = { count: 3, state: 'listen', side: 'left', excludeTarget: true };
      overrideCamera = 'normal';
      poseA = /\bsounds?\s+sweet\b/i.test(say) ? 'smile' : 'whisper';
      emotionA = /\bsounds?\s+sweet\b/i.test(say) ? 'arrogant' : 'confident';
      if (isGoingThroughLotQuote) {
        overrideBubble = [{ who: 'a', text: stripOuterQuotes(say).slice(0, MAX_SPEECH_BUBBLE_CHARS), style: 'normal' }];
      } else {
        suppressBubbles = true;
      }
    } else if (isFirst && narrativeCtx.isBehindBackStory) {
      overrideCamera = 'normal';
      poseA = 'explain';
      emotionA = 'confident';
    }

    let scenicAction: ScenicAction | undefined;
    if (isFastWalk) scenicAction = 'grand_doorway';
    else if (isKingThrone || isPutOnCrown) scenicAction = 'throne_chair';
    else if (isAngryGroup) scenicAction = 'table_group';
    else if (isLitter) scenicAction = 'trash_bin';
    else if (isManip) scenicAction = 'puppet_strings';
    else if (isSendMessage || isPhoneReplyContext || isPhoneIgnore || poseA === 'scroll_phone') scenicAction = 'phone_glow';
    else if (isBrag) scenicAction = 'pedestal';
    else if (isGossip && !bystanderGroup && !narrativeCtx.isBehindBackStory) scenicAction = 'gossip_arcs';
    else if (isProcrastinate || poseA === 'check_watch') scenicAction = 'clock_giant';

    const hasScenicScene =
      Boolean(scenicAction) ||
      poseA === 'walk_fast' ||
      poseA === 'sit_throne' ||
      poseA === 'wear_crown' ||
      poseA === 'door_slam' ||
      poseA === 'open_door' ||
      poseA === 'climb_stairs' ||
      poseA === 'sit_think' ||
      poseA === 'litter_trash' ||
      poseA === 'scroll_phone' ||
      poseA === 'pull_strings' ||
      poseA === 'brag_tall' ||
      poseA === 'gossip_whisper';

    let fxA: FigureFx | undefined;
    if (poseA === 'shout') fxA = 'dragon_shout';
    else if (emotionA === 'angry' && !isPunch) fxA = 'angry_steam';
    else if (isInLove) fxA = 'love_hearts';
    else if (isOverthink) fxA = 'overthink_spiral';
    else if (isSadLonely) fxA = 'gloom_lines';
    else if (isPeoplePlease) fxA = 'sweat_drops';
    else if (poseA === 'celebrate' || poseA === 'clap') fxA = 'sparkles';
    else if (poseA === 'fall_shock') fxA = 'shock_burst';
    else if ((poseA === 'talk' || poseA === 'argue') && speechCue?.who !== 'b' && !bystanderGroup) fxA = 'sound_waves';

    // Dynamic camera variety for high retention: mix close-ups on emotional punchlines, wide establishing shots, and power low-angles
    let camera: BeatCamera = overrideCamera ?? 'normal';
    let cameraFocus: FigureWho | 'center' | undefined = overrideCameraFocus;
    if (!overrideCamera) {
      const isPunchlineCloseupCue =
        /\b(oog|ogen|oogcontact|blik|staren|staart|kijk\w*\s+in|doorzien|eye|eyes|eye contact|gaze|stare|see through|all your friends gone|friends gone|no one left|zero bad words|ask your friends|ask yourself|end up alone|helemaal alleen|uitkomst)\b/i.test(say);
      const isBSpotlightPunch =
        /\b(all your friends gone|friends gone|no one left|left behind|alone|broken|scared|cut them off|alleen|verloren)\b/i.test(say);
      if (!hasScenicScene || (scenicAction !== 'phone_glow' && scenicAction !== 'table_group' && isPunchlineCloseupCue)) {
        if (
          (isInLove || isPunchlineCloseupCue || (isLast && clauses.length >= 4 && !isFirst && !narrativeCtx.isBehindBackStory)) &&
          prevCamera !== 'close_up_eyes' &&
          !isFirst &&
          !isPunch
        ) {
          camera = 'close_up_eyes';
          cameraFocus = isBSpotlightPunch ? 'b' : 'a';
        } else if (
          (poseA === 'slump_sad' || poseA === 'cower_small' || /\b(klein|alleen|verloren|vastzitten|midden\s+in|tiny|small|alone|trapped|lost)\b/i.test(say)) &&
          prevCamera !== 'overhead'
        ) {
          camera = 'overhead';
        } else if (
          (poseA === 'shield_pose' || poseA === 'celebrate' || poseA === 'point' || poseA === 'brag_tall' || /\b(kracht|macht|sterk|durf|leiding|baas|power|strong|leader|rise|confident|defend)\b/i.test(say)) &&
          prevCamera !== 'low_angle' &&
          !isFirst &&
          !bystanderGroup
        ) {
          camera = 'low_angle';
        } else if ((poseA === 'walk_away' || (!isFirst && idx % 4 === 1)) && prevCamera !== 'wide' && !bystanderGroup) {
          camera = 'wide';
        } else if (idx % 3 === 2 && prevCamera !== 'low_angle' && !isFirst && !bystanderGroup) {
          camera = 'low_angle';
        }
      } else if ((poseA === 'climb_stairs' || poseA === 'brag_tall' || isAngryGroup) && prevCamera !== 'low_angle') {
        camera = 'low_angle';
      }
    }

    let prop: BeatProp = intent.prop;
    if (scenicAction === 'phone_glow') {
      prop = 'phone';
    } else if (
      scenicAction ||
      bystanderGroup ||
      narrativeCtx.isBehindBackStory ||
      poseA === 'door_slam' ||
      poseA === 'open_door' ||
      poseA === 'climb_stairs' ||
      isVerbalSnap
    ) {
      // Keep behind-the-back and scenic frames strictly free of unrequested floating icons
      prop = 'none';
    } else if (prop === 'none' && (NEGATED_RETREAT_RE.test(say) || poseA === 'shield_pose')) {
      prop = 'shield';
    } else if (prop === 'none' && isFirst && !hasOtherPerson && !mustPair) {
      prop = 'exclamation';
    }
    if (prop !== 'none' && prop === prevProp) {
      prop = 'none';
    }
    if (poseA === 'hug' || poseA === 'kiss' || camera === 'close_up_eyes') {
      prop = 'none';
    }

    const useTwo = !isAngryGroup && !isLitter && (mustPair || hasOtherPerson || Boolean(speechCue?.who === 'b') || ((isWidescreen ? idx % 2 === 1 : idx % 3 === 1) && !isFirst && !isLast));
    let adjustedUseTwo = useTwo;
    if (!mustPair && !hasOtherPerson && !isAngryGroup && !isLitter && idx > 0 && hasOtherPerson === prevWasTwo) {
      sameLayoutStreak += 1;
      if (sameLayoutStreak >= 2) {
        adjustedUseTwo = !prevWasTwo;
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
    if (adjustedUseTwo) {
      const partner = pickPartnerPose(poseA, say, prevPoseB);
      const bExplicitlyActing =
        OTHER_PERSON_RETREAT_RE.test(say) ||
        OTHER_PERSON_WARM_RE.test(say) ||
        OTHER_PERSON_TALKING_RE.test(say);
      let emotionB: BeatEmotion = partner.emotionB;
      if (isCheckQuestion) {
        poseB = 'point';
        emotionB = 'tense';
      } else if (isAskLead) {
        poseB = 'think';
        emotionB = 'tense';
      } else if (isSomeoneDefendedQuote) {
        poseB = 'listen';
        emotionB = 'tense';
      } else if (isFriendsGone) {
        poseB = 'slump_sad';
        emotionB = 'sad';
      } else if (isFriendsExit) {
        poseB = 'slump_sad';
        emotionB = 'sad';
      } else if (targetReaction === 'flinch') {
        poseB = 'step_back';
        emotionB = 'anxious';
      } else if (isVerbalSnap) {
        poseB = 'argue';
        emotionB = 'angry';
      } else if (isBehindBackTell) {
        poseB = isGoingThroughLotQuote ? 'slump_sad' : 'turn_away';
        emotionB = isGoingThroughLotQuote ? 'sad' : 'tense';
      } else if (isBehindBackDoubt) {
        poseB = isToldYouQuote ? 'slump_sad' : /\bsomething'?s\s+wrong\s+with\s+you\b/i.test(say) ? 'step_back' : 'turn_away';
        emotionB = isToldYouQuote ? 'sad' : 'tense';
      } else {
        poseB =
          bExplicitlyActing
            ? partner.poseB
            : speechCue?.who === 'b'
              ? speechCue.kind === 'thought'
                ? 'think'
                : 'talk'
              : speechCue?.who === 'a'
                ? 'listen'
                : partner.poseB;
        emotionB =
          speechCue?.who === 'b'
            ? speechCue.kind === 'thought'
              ? 'curious'
              : 'confident'
            : partner.emotionB;
      }
      const isGirlContext = isGirlScene || scriptHasGirl;
      const resolvedPrimaryGender: FigureGender = options?.defaultPrimaryGender ?? (narrativeCtx.isBehindBackStory ? 'neutral' : (isGirlContext ? 'boy' : 'neutral'));
      const resolvedSecondaryGender: FigureGender = options?.defaultSecondaryGender ?? (narrativeCtx.isBehindBackStory ? narrativeCtx.targetGender : (isGirlContext ? 'girl' : 'neutral'));
      const figA: BeatFigure = {
        who: 'a',
        pose: poseA,
        at: 'left',
        emotion: emotionA,
        isMain: true,
        gender: resolvedPrimaryGender,
        ...(scaleA ? { scale: scaleA } : {}),
        ...(fxA ? { fx: fxA } : {}),
      };
      const figB: BeatFigure = {
        who: 'b',
        pose: poseB,
        at: 'right',
        emotion: emotionB,
        isMain: false,
        gender: resolvedSecondaryGender,
        ...(isManip ? { scale: 0.76 } : {}),
        ...((isCheckQuestion || (speechCue?.who === 'b' && speechCue.kind !== 'thought')) && !bystanderGroup ? { fx: 'sound_waves' as FigureFx } : {}),
      };
      figures = [figA, figB];
    } else {
      const at = isAngryGroup || isLitter || poseA === 'door_slam' || poseA === 'open_door'
        ? 'left'
        : soloPositions[soloPosCursor % soloPositions.length];
      soloPosCursor += 1;
      const isGirlContext = isGirlScene || scriptHasGirl;
      const resolvedPrimaryGender: FigureGender = options?.defaultPrimaryGender ?? (narrativeCtx.isBehindBackStory ? 'neutral' : (isGirlContext ? 'boy' : 'neutral'));
      figures = [
        {
          who: 'a',
          pose: poseA,
          at,
          emotion: emotionA,
          isMain: true,
          gender: resolvedPrimaryGender,
          ...(scaleA ? { scale: scaleA } : {}),
          ...(fxA ? { fx: fxA } : {}),
        },
      ];
    }

    // Canonical pronoun-to-character & group color mapping:
    // I/ik -> yellow ('a'), you/jij -> white ('b'), he/she/hij/zij(sg) -> 3rd person ('c'),
    // they/hen/hun/zij(pl) -> white group, we/wij/ons -> yellow group.
    const sayTrimmedForRoles = say.trim();
    const isQuotedOtherVoice =
      speechCue?.who === 'b' ||
      /^["“'‘].+["”'’][.?!]*$/.test(sayTrimmedForRoles) &&
        /\b(?:their|they|someone|he|she|hij|zij|iemand)\b/i.test(idx > 0 ? (clauses[idx - 1] ?? '') : '');
    const sayForRoles =
      speechCue?.who === 'b'
        ? say.replace(/["“][^"”]*["”]|'[^']*'/g, ' ')
        : say;
    const pronounRoles = analyzePronounRoles(
      isQuotedOtherVoice && /^["“'‘]/.test(sayTrimmedForRoles) ? '' : sayForRoles,
    );
    let opposingGroup: BeatBystanderGroup | undefined;
    const isReputationLockedBeat =
      narrativeCtx.isBehindBackStory &&
      (isBehindBackTell || isBehindBackDoubt || isGoingThroughLotQuote || isToldYouQuote || isFriendsExit || isFriendsGone || isCheckQuestion || isAskLead || isSomeoneDefendedQuote || isPhoneReplyContext || isSendMessage);
    const hasLockedBubbleSpeaker = Boolean(overrideBubble?.some((sb) => sb.who === 'a'));
    const beatIsDarkPre =
      scriptIsDarkPsychology || isDarkPsychologyText(say) || isDevilScare || isDevilThreat || isDevilTaunt;
    const isTwoPersonPhysicalAction =
      adjustedUseTwo &&
      (poseA === 'hug' ||
        poseA === 'kiss' ||
        poseA === 'punch' ||
        poseA === 'walk_and_punch' ||
        poseA === 'argue' ||
        poseA === 'door_slam' ||
        poseA === 'open_door' ||
        poseA === 'whisper');
    const isStrongSelfActionPose =
      poseA === 'door_slam' ||
      poseA === 'open_door' ||
      poseA === 'climb_stairs' ||
      poseA === 'sit_think' ||
      poseA === 'litter_trash' ||
      poseA === 'scroll_phone' ||
      poseA === 'pull_strings' ||
      poseA === 'wear_mask' ||
      poseA === 'brag_tall' ||
      poseA === 'sit_throne' ||
      poseA === 'beg' ||
      poseA === 'punch' ||
      poseA === 'walk_and_punch' ||
      poseA === 'hug' ||
      poseA === 'kiss' ||
      poseA === 'argue' ||
      poseA === 'shout';

    if (beatIsDarkPre || (isReputationLockedBeat && hasLockedBubbleSpeaker)) {
      if (bystanderGroup && !bystanderGroup.tone) {
        if (pronounRoles.hasWe) bystanderGroup = { ...bystanderGroup, tone: 'yellow' };
        else if (pronounRoles.hasThey) bystanderGroup = { ...bystanderGroup, tone: 'white' };
      }
    } else if (isTwoPersonPhysicalAction) {
      // Preserve both interacting characters for physical/door scenes (hug, kiss, punch, argue, door_slam, whisper)
      const hasI = pronounRoles.hasI;
      const hasYou = pronounRoles.hasYou;
      const hasThird = pronounRoles.hasThirdPerson;
      if (bystanderGroup && !bystanderGroup.tone) {
        if (pronounRoles.hasWe) bystanderGroup = { ...bystanderGroup, tone: 'yellow' };
        else if (pronounRoles.hasThey) bystanderGroup = { ...bystanderGroup, tone: 'white' };
      }
      if (hasThird && !hasI && !hasYou && !hasLockedBubbleSpeaker && !isReputationLockedBeat && figures.length >= 2) {
        const actor = figures[0];
        const partner = figures[1];
        figures = [
          {
            ...actor,
            who: 'c',
            isMain: false,
            gender: pronounRoles.thirdPersonGender !== 'neutral' ? pronounRoles.thirdPersonGender : actor.gender,
          },
          partner,
        ];
      }
    } else if (!isReputationLockedBeat) {
      const hasI = pronounRoles.hasI;
      const hasYou = pronounRoles.hasYou;
      const hasThird = pronounRoles.hasThirdPerson;
      const hasThey = pronounRoles.hasThey;
      const hasWe = pronounRoles.hasWe;
      const thirdGender: FigureGender = pronounRoles.thirdPersonGender;
      const baseGroupPose: BeatBystanderGroup['state'] =
        /\b(?:walk(?:s|ing)?\s+away|leave(?:s|ing)?|exit(?:s|ing)?|lopen?\s+weg|vertrekk)\b/i.test(say)
          ? 'exit_frame'
          : /\b(?:turn(?:s|ing)?\s+away|ignore(?:s|ing)?|draai(?:t|en)?\s+.*weg|neger)\b/i.test(say)
            ? 'turn_away'
            : /\b(?:glance(?:s|ing)?|stare(?:s|ing)?|look(?:s|ing)?\s+at|kijk(?:t|en)?\s+naar)\b/i.test(say)
              ? 'glance_target'
              : 'listen';

      // Group colors from pronouns ('we' -> yellow group, 'they' -> white group)
      if (hasWe && hasThey) {
        bystanderGroup = { count: 3, state: baseGroupPose, side: 'left', tone: 'yellow', excludeTarget: true };
        opposingGroup = { count: 3, state: 'listen', side: 'right', tone: 'white', excludeTarget: true };
      } else if (hasWe) {
        const groupSide: BeatBystanderGroup['side'] = hasYou || hasThird ? 'left' : 'center';
        bystanderGroup = {
          ...(bystanderGroup ?? { count: 3, state: baseGroupPose, excludeTarget: true }),
          side: groupSide,
          tone: 'yellow',
        };
      } else if (hasThey) {
        const hasSingleNonGroup = hasI || hasYou || hasThird;
        const groupSide: BeatBystanderGroup['side'] =
          hasSingleNonGroup ? 'right' : 'center';
        bystanderGroup = {
          ...(bystanderGroup ?? { count: 3, state: baseGroupPose, excludeTarget: true }),
          side: bystanderGroup ? bystanderGroup.side : groupSide,
          tone: 'white',
        };
      }

      const prevA = figures.find((f) => f.who === 'a');
      const prevB = figures.find((f) => f.who === 'b');

      // Build explicit pronoun-accurate foreground figures
      const makeC = (atSlot: FigureAt, isSoloActor = false): BeatFigure => {
        const cPose: PoseName = isSoloActor && isStrongSelfActionPose
          ? poseA
          : OTHER_PERSON_RETREAT_RE.test(say)
            ? /\b(?:walk|loopt?)\s*away|\bloopt?\s+weg\b|\bweglop/i.test(say)
              ? 'walk_away'
              : 'step_back'
            : OTHER_PERSON_TALKING_RE.test(say)
              ? 'talk'
              : OTHER_PERSON_WARM_RE.test(say)
                ? 'smile'
                : /\b(?:think|wonder|assum|believ|decid|denk|dacht|twijfel)/i.test(say)
                  ? 'think'
                  : isSoloActor
                    ? (poseA !== 'listen' && poseA !== 'idle' ? poseA : (poseB ?? 'listen'))
                    : (poseB ?? 'listen');
        const cEmo: BeatEmotion = isSoloActor && isStrongSelfActionPose
          ? emotionA
          : cPose === 'smile'
            ? 'happy'
            : cPose === 'walk_away' || cPose === 'step_back'
              ? 'tense'
              : cPose === 'think'
                ? 'curious'
                : cPose === 'beg'
                  ? 'pleading'
                  : emotionA === 'angry'
                    ? 'tense'
                    : 'neutral';
        const cFx: FigureFx | undefined =
          speechCue?.who === 'b' && speechCue.kind !== 'thought' && !bystanderGroup
            ? 'sound_waves'
            : isSoloActor && isStrongSelfActionPose
              ? fxA
              : undefined;
        return {
          who: 'c',
          pose: cPose,
          at: atSlot,
          emotion: cEmo,
          isMain: false,
          gender: thirdGender !== 'neutral' ? thirdGender : 'neutral',
          ...(isSoloActor && scaleA ? { scale: scaleA } : {}),
          ...(cFx ? { fx: cFx } : {}),
        };
      };

      const makeA = (atSlot: FigureAt): BeatFigure => ({
        ...(prevA ?? {
          who: 'a' as const,
          pose: poseA,
          emotion: emotionA,
          isMain: true,
          gender: options?.defaultPrimaryGender ?? 'boy',
        }),
        who: 'a',
        at: atSlot,
        isMain: true,
      });

      const makeB = (atSlot: FigureAt, inheritSelfAction = false): BeatFigure => {
        const base = prevB ?? {
          who: 'b' as const,
          pose: poseB ?? 'listen',
          emotion: 'neutral' as BeatEmotion,
          isMain: false,
          gender: options?.defaultSecondaryGender ?? 'neutral',
        };
        const shouldInherit =
          inheritSelfAction &&
          poseA === 'scroll_phone' &&
          (base.pose === 'listen' || base.pose === 'idle' || base.pose === 'step_back');
        return {
          ...base,
          who: 'b',
          at: atSlot,
          isMain: false,
          ...(shouldInherit ? { pose: poseA, emotion: emotionA, ...(fxA ? { fx: fxA } : {}) } : {}),
        };
      };

      if (hasI && hasYou && hasThird) {
        figures = [makeA('left'), makeB('center', true), makeC('right')];
      } else if (hasI && hasThird) {
        figures = [makeA('left'), makeC('right')];
      } else if (hasYou && hasThird) {
        const bRetreatConflict = OTHER_PERSON_RETREAT_RE.test(say) && !/\b(?:you|jij|je)\s+(?:walk|step|pull|turn|loop|draai|trek)/i.test(say);
        const bFig = makeB('left', true);
        if (bRetreatConflict && (bFig.pose === 'walk_away' || bFig.pose === 'step_back' || bFig.pose === 'turn_away')) {
          bFig.pose = /\b(?:talk|speak|praat|praten|zeg)/i.test(say) ? 'talk' : 'listen';
          bFig.emotion = 'neutral';
        }
        figures = [bFig, makeC('right')];
      } else if (hasThird && !hasI && !hasYou) {
        const cSide: FigureAt = bystanderGroup ? (bystanderGroup.side === 'left' ? 'right' : 'left') : 'center';
        figures = [makeC(cSide, true)];
      } else if (hasWe && hasThey && !hasI && !hasYou && !hasThird) {
        figures = [];
      } else if ((hasWe || hasThey) && !hasI && !hasYou && !hasThird) {
        figures = [];
      } else if (hasYou && !hasI && !hasThird && !hasWe && !hasThey && !adjustedUseTwo && !bystanderGroup) {
        // Pure solo "you/jij" line -> white character ('b') solo
        figures = [makeB('center', true)];
        figures[0].pose = poseA;
        figures[0].emotion = emotionA;
        if (fxA) figures[0].fx = fxA;
        if (scaleA) figures[0].scale = scaleA;
      } else if (hasI && !hasYou && !hasThird && (hasThey || hasWe)) {
        // "I watched them" -> yellow ('a') on opposite side of group
        figures = [makeA(bystanderGroup?.side === 'left' ? 'right' : 'left')];
      } else if (hasYou && !hasI && !hasThird && (hasThey || hasWe)) {
        // "They think you are confident" / "We watched you" -> white ('b') paired with group on opposite side
        const bIsThinking =
          (speechCue?.who === 'b' && speechCue.kind === 'thought') ||
          /\b(?:decid|think|wonder|assum|believ|denk|dacht|twijfel)/i.test(say);
        const bPose: PoseName = bIsThinking
          ? 'think'
          : poseA === 'scroll_phone'
            ? 'scroll_phone'
            : 'listen';
        figures = [makeB(bystanderGroup?.side === 'left' ? 'right' : 'left', true)];
        figures[0].pose = bPose;
        figures[0].emotion = bIsThinking ? 'curious' : 'confident';
        if (bIsThinking) delete figures[0].fx;
      }
    } else if (pronounRoles.hasThey && bystanderGroup && !bystanderGroup.tone) {
      // On "Now they think something's wrong with you" -> mark 'they' group white while keeping "tell everyone" gray
      bystanderGroup = { ...bystanderGroup, tone: 'white' };
    }

    // Speech bubbles strictly match the character who is speaking, shouting, asking, or landing the closing result
    let speechBubbles: BeatSpeechBubble[] | undefined;
    if (overrideBubble) {
      speechBubbles = overrideBubble;
    } else if (!suppressBubbles && !scenicAction && camera !== 'close_up_eyes') {
      if (speechCue && speechCue.text) {
        const bubbleWho: FigureWho =
          speechCue.who === 'b' && figures.some((f) => f.who === 'b')
            ? 'b'
            : pronounRoles.hasThirdPerson && speechCue.who === 'b' && figures.some((f) => f.who === 'c')
              ? 'c'
              : figures.some((f) => f.who === 'a')
                ? 'a'
                : (figures[0]?.who ?? (bystanderGroup?.tone === 'white' ? 'b' : 'a'));
        speechBubbles = [{ who: bubbleWho, text: speechCue.text.slice(0, MAX_SPEECH_BUBBLE_CHARS), style: speechCue.kind === 'thought' ? 'thought' : 'normal' }];
      } else if ((poseA === 'argue' || (poseA === 'shout' && adjustedUseTwo)) && adjustedUseTwo && figures.some((f) => f.who === 'a') && figures.some((f) => f.who === 'b')) {
        speechBubbles = [
          { who: 'a', text: isNl ? 'NEE!' : 'NO!', style: 'shout' },
          { who: 'b', text: isNl ? 'HOUD OP!' : 'STOP!', style: 'shout' },
        ];
      } else if (isLast && (poseA === 'celebrate' || poseA === 'uncross' || poseA === 'smile' || poseA === 'clap') && figures.some((f) => f.who === 'a')) {
        speechBubbles = [{ who: 'a', text: '✓', style: 'check' }];
      } else if (say.trim().endsWith('?') && prop === 'none' && !hasScenicScene && !narrativeCtx.isBehindBackStory && figures.length > 0) {
        speechBubbles = [{ who: figures[0].who, text: '?', style: 'question' }];
      }
    }
    if (speechBubbles) {
      prop = 'none';
    }

    let arrow: BeatArrow | undefined;
    const suppressArrow =
      hasScenicScene ||
      Boolean(speechBubbles) ||
      Boolean(bystanderGroup) ||
      Boolean(warningAccent) ||
      narrativeCtx.isBehindBackStory ||
      camera === 'close_up_eyes' ||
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
      if (figures.length >= 2) {
        const firstWho = figures[0].who;
        const secondWho = figures[1].who;
        arrow = poseA === 'step_back' ? { from: secondWho, to: firstWho } : { from: firstWho, to: secondWho };
      } else if (figures.length === 1) {
        const onlyWho = figures[0].who;
        arrow = { from: onlyWho, to: onlyWho };
      }
    }

    let lighting: SceneLighting = 'default';
    if (isFirst || isFriendsGone || isCheckQuestion) {
      lighting = 'spotlight';
    } else if (poseA === 'hug' || poseA === 'kiss') {
      lighting = 'warm_glow';
    } else if (poseA === 'punch' || poseA === 'walk_and_punch' || poseA === 'door_slam' || poseA === 'fall_shock' || poseA === 'shout') {
      lighting = 'dramatic';
    } else if (poseA === 'celebrate' || poseA === 'clap' || poseA === 'salute' || (isLast && !narrativeCtx.isBehindBackStory)) {
      lighting = 'halo';
    } else if (adjustedUseTwo && (poseA === 'argue' || poseA === 'talk' || poseA === 'whisper')) {
      lighting = 'dual_spot';
    } else if (poseA === 'sit_think' || poseA === 'climb_stairs' || poseA === 'open_door' || scenicAction) {
      lighting = 'spotlight';
    }

    const beatIsDark = scriptIsDarkPsychology || isDarkPsychologyText(say) || isDevilScare || isDevilThreat || isDevilTaunt;
    if (beatIsDark) {
      lighting = 'horror';
      for (const fobj of figures) {
        if (fobj.who === 'a' && !fobj.accessory) {
          fobj.accessory = 'devil';
        }
      }
    }

    // Selective headline placement: ALWAYS on beat 0 (hook), plus ONLY 2-3 spaced pivotal moments (never subtitle echoes on every beat)
    const totalSpoken = clauses.length;
    const maxExtraTitles = totalSpoken >= 9 ? 3 : totalSpoken >= 4 ? 2 : 1;
    const minSpacing = totalSpoken <= 3 ? 1 : 3;
    const candidateTitle = say.trim().split(/\s+/).filter(Boolean).length >= 2
      ? extractTitleFromSentence(say, prop, emotionA)
      : '';
    const hasKeyConcept =
      BENEFIT_FOR_A_ONLY_RE.test(say) ||
      NEGATED_RETREAT_RE.test(say) ||
      /\b(told you|all your friends|friends gone|no one left|zero bad words|ask your friends|ask yourself|ruin your reputation|truth is|never|instead|actually|end up alone|verloren|voordeel|waarheid)\b/i.test(say);
    const isStrongCandidate =
      candidateTitle.split(/\s+/).filter(Boolean).length >= 2 &&
      (/\b(truth|trust|silence|quiet|respect|power|control|advantage|voordeel|wrong|never|not|stop|friends|gone|alone|told|zero|reputation|defend|boundary|calm|pause)\b/i.test(candidateTitle) ||
        HEADLINE_HIGH_SIGNAL_RE.test(candidateTitle.split(/\s+/)[0] ?? ''));
    const canPlaceExtraTitle =
      !isFirst &&
      candidateTitle.length >= 3 &&
      extraTitlesCount < maxExtraTitles &&
      idx - lastTitleIdx >= minSpacing &&
      (hasKeyConcept || (isLast && isStrongCandidate) || (totalSpoken <= 3 && BENEFIT_FOR_A_ONLY_RE.test(say)));
    const fallbackFirstTitle =
      isFirst && candidateTitle.length < 3
        ? extractDynamicScriptHeadline(say) || extractDynamicScriptHeadline(clauses.slice(0, 2).join(' '))
        : '';
    const title = isFirst
      ? candidateTitle.length >= 3
        ? candidateTitle
        : fallbackFirstTitle
      : canPlaceExtraTitle
        ? candidateTitle
        : '';
    if (isFirst && title) {
      lastTitleIdx = idx;
    } else if (canPlaceExtraTitle && title) {
      extraTitlesCount += 1;
      lastTitleIdx = idx;
    }

    prevPoseA = poseA;
    recentPosesA.push(poseA);
    if (recentPosesA.length > 3) recentPosesA.shift();
    prevPoseB = poseB;
    prevWasTwo = adjustedUseTwo;
    prevHadArrow = Boolean(arrow);
    prevProp = prop;
    prevCamera = camera;
    consecutiveTitles = title ? consecutiveTitles + 1 : 0;

    return alignBeatChoreographyToSentence({
      say,
      figures,
      ...(arrow ? { arrow } : {}),
      ...(prop !== 'none' ? { prop } : {}),
      ...(lighting !== 'default' ? { lighting } : {}),
      ...(camera !== 'normal' ? { camera } : {}),
      ...(cameraFocus ? { cameraFocus } : {}),
      ...(speechBubbles ? { speechBubbles } : {}),
      ...(scenicAction ? { scenicAction } : {}),
      ...(bystanderGroup ? { bystanderGroup } : {}),
      ...(opposingGroup ? { opposingGroup } : {}),
      ...(targetReaction ? { targetReaction } : {}),
      ...(warningAccent ? { warningAccent } : {}),
      ...(pauseBefore ? { pauseBefore } : {}),
      title,
    }, scriptHasGirl, options);
  });
}

export function estimateBeatSeconds(say: string, tempo: VideoTempo): number {
  const words = say.trim().split(/\s+/).filter(Boolean).length;
  if (words === 0) return 1.5;
  const wps = tempo === 'rustig' ? 1.9 : tempo === 'snel' ? 3.1 : 2.5;
  const pause = tempo === 'rustig' ? 0.45 : tempo === 'snel' ? 0.25 : 0.35;
  return Math.max(1.4, Math.round((words / wps + pause) * 10) / 10);
}

const TL_FEMALE_ATTR_SUBJ_RE =
  /\b(their\s+brain|her\s+brain|her\s+friend|she|her|they|someone|somebody|other\s+person|rival|partner|listener|girl|woman|zij|ze|haar|meisje|vrouw|vriendin|de\s+ander|iemand)\b/i;
const TL_OTHER_PERSON_THOUGHT_RE =
  /\b(someone|somebody|she|her\s+brain|they|their\s+brain|the\s+other\s+person|your\s+partner|the\s+partner|your\s+listener|the\s+listener|the\s+rival|the\s+girl|the\s+woman|people|zij|ze|de\s+ander|iemand|het\s+meisje|je\s+gesprekspartner)\s+(?:is\s+|are\s+|was\s+|were\s+|may\s+|might\s+|regularly\s+|probably\s+|secretly\s+|quietly\s+)?(deciding|decides?|thinks?|thinking|thought|wonders?|wondering|assumes?|assuming|assumed|feels?|feeling|felt|notices?|noticed|believes?|expects?|denkt|denk|dacht|twijfelt|vraagt\s+zich\s+af|besluit|vindt|voelt)\b([^.!?]*)/i;
const TL_OTHER_PERSON_SPEECH_RE =
  /\b(someone|somebody|she|they|the\s+other\s+person|your\s+partner|the\s+partner|your\s+listener|the\s+listener|the\s+rival|the\s+girl|the\s+woman|zij|ze|de\s+ander|iemand|het\s+meisje|je\s+gesprekspartner)\s+(?:is\s+|was\s+)?(asks?|asking|asked|says?|saying|said|tells?|telling|replies|replied|whispers?|calls?|complains?|mentions?|answers?|vraagt|zegt|roept|antwoordt|fluistert)\b([^.!?]*)/i;

function trimSnippetForBubble(raw: string, isQuestion = false): string {
  let txt = String(raw || '').replace(/^[\s,:"“”'—-]+|[\s"“”]+$/g, '').trim();
  txt = txt.replace(/^(?:that|whether|if|about|how|to|of|dat)\s+/i, '').trim();
  const words = txt.split(/\s+/).filter(Boolean);
  if (words.length === 0) return isQuestion ? '?' : '...';
  const kept: string[] = [];
  for (const w of words.slice(0, 7)) {
    const cand = [...kept, w].join(' ');
    if (cand.length <= 36) kept.push(w);
    else break;
  }
  if (kept.length === 0) kept.push(words[0].slice(0, 34));
  // Never strand a dangling preposition right before a short pronoun ("with" -> "with you")
  const danglingPrepRe = /^(?:with|to|for|about|of|on|in|at|by|from|met|van|voor|op|aan|naar|over|bij)$/i;
  if (kept.length < words.length && danglingPrepRe.test(kept[kept.length - 1])) {
    const nextW = words[kept.length];
    const extended = [...kept, nextW].join(' ');
    if (extended.length <= MAX_SPEECH_BUBBLE_CHARS) {
      kept.push(nextW);
    } else if (kept.length >= 2) {
      kept.pop();
    }
  }
  let out = kept.join(' ').replace(/[,;:-]+$/, '');
  if (isQuestion && !out.endsWith('?')) out = out.replace(/[.!]+$/, '') + '?';
  return out.slice(0, MAX_SPEECH_BUBBLE_CHARS);
}

function detectBeatSpeechOrThought(beat: Beat): { who: 'a' | 'b'; text: string; kind: 'speech' | 'thought'; label?: string } | null {
  const rawSay = (beat.say ?? '').trim();
  if (!rawSay) return null;
  const figs = beat.figures ?? [];
  const figA = figs.find((f) => f.who !== 'b');
  const figB = figs.find((f) => f.who === 'b');
  const hasB = Boolean(figB);

  const mPref = TL_DIALOGUE_PREFIX_RE.exec(rawSay);
  if (mPref) {
    const label = mPref[1].trim();
    const low = label.toLowerCase();
    const ab = (mPref[2] || mPref[3] || mPref[4] || mPref[5] || '').toLowerCase();
    const text = stripOuterQuotes(mPref[6]);
    let who: 'a' | 'b' = 'a';
    if (ab === 'a' || ['you', 'me', 'zelf', 'protagonist', 'hoofdpersoon', 'viewer', 'ik', 'jij', 'je'].includes(low)) {
      who = 'a';
    } else if (ab === 'b' || ['zij', 'ze', 'vrouw', 'vriendin', 'vriend', 'ander', 'baas', 'she', 'her', 'woman', 'girl', 'friend', 'other', 'they', 'them', 'boss', 'someone', 'partner'].includes(low)) {
      who = 'b';
    } else if (['hij', 'he', 'man', 'guy'].includes(low)) {
      who = hasB && figB?.gender !== 'girl' && figA && ['idle', 'listen', 'step_back', 'arms_crossed'].includes(figA.pose) && figB && ['talk', 'explain', 'point', 'shout', 'argue', 'whisper', 'gossip_whisper'].includes(figB.pose) ? 'b' : 'a';
    } else {
      who = hasB ? 'b' : 'a';
    }
    return { who, text, kind: 'speech', label };
  }

  const mQuote = TL_FULL_QUOTE_RE.exec(rawSay);
  if (mQuote) {
    const text = mQuote[1].trim();
    const firstBubble = (beat.speechBubbles ?? []).find((sb) => sb.style !== 'check');
    const bSpeaker = firstBubble?.who;
    let who: 'a' | 'b' = 'a';
    if (bSpeaker === 'a' || bSpeaker === 'b') {
      who = bSpeaker === 'b' && hasB ? 'b' : 'a';
    } else if (/\b(?:i\s+defended\s+you|they\s+talked|told\s+you|going\s+through\s+a\s+lot)\b/i.test(text)) {
      who = 'a';
    } else if (/\bwhat\s+did\s+they\s+say\b/i.test(text)) {
      who = hasB ? 'b' : 'a';
    } else if (hasB && figA && ['idle', 'listen', 'step_back', 'arms_crossed', 'sit_think', 'cower_small'].includes(figA.pose) && figB && ['talk', 'explain', 'point', 'shout', 'argue', 'whisper', 'gossip_whisper'].includes(figB.pose)) {
      who = 'b';
    } else if (figA && ['talk', 'shout', 'argue', 'whisper'].includes(figA.pose)) {
      who = 'a';
    } else {
      who = figA ? 'a' : hasB ? 'b' : 'a';
    }
    return {
      who,
      text,
      kind: firstBubble?.style === 'thought' ? 'thought' : 'speech',
    };
  }

  const mInline = TL_INLINE_ATTR_QUOTE_RE.exec(rawSay);
  if (mInline) {
    const attr = mInline[1].toLowerCase().trim();
    const text = (mInline[2] || mInline[3] || '').trim();
    const isBrain = /\bbrain\b/.test(attr);
    const isThought = isBrain || /\b(think|thinks|thought|wonder|wonders|assume|assumes|denkt|dacht)\b/.test(attr);
    const isFirstOrSecondPersonLead = /^(?:i|you|jij)\s+/i.test(attr);
    let who: 'a' | 'b' = 'a';
    if (
      !isFirstOrSecondPersonLead &&
      (TL_FEMALE_ATTR_SUBJ_RE.test(attr) ||
        attr.includes('his brain') ||
        (isBrain && /\bwhy am i helping\b/i.test(text)))
    ) {
      who = 'b';
    } else if (attr.startsWith('he ') || attr.startsWith('hij ') || /\b(?:zei|vroeg|dacht)\s+hij\b/.test(attr)) {
      who = figB?.gender === 'girl' || !hasB ? 'a' : 'b';
    }
    return { who, text, kind: isThought ? 'thought' : 'speech', label: attr };
  }

  const mOtherSpeech = TL_OTHER_PERSON_SPEECH_RE.exec(rawSay);
  if (mOtherSpeech) {
    const verb = mOtherSpeech[2].toLowerCase().trim();
    const snippet = trimSnippetForBubble(mOtherSpeech[3] || '', verb.startsWith('ask') || verb.startsWith('vraagt'));
    if (snippet) return { who: 'b', text: snippet, kind: 'speech' };
  }

  const isGroupThinkAboutYou =
    Boolean(beat.bystanderGroup) ||
    /^\s*(?:now\s+)?they\s+think\b.*\bwith\s+you\b/i.test(rawSay);
  const mOtherThought = isGroupThinkAboutYou ? null : TL_OTHER_PERSON_THOUGHT_RE.exec(rawSay);
  if (mOtherThought) {
    const verb = mOtherThought[2].toLowerCase().trim();
    const isFeelWithRetreat =
      OTHER_PERSON_RETREAT_RE.test(rawSay) && /^(?:feels?|feeling|felt|voelt)$/.test(verb);
    if (!isFeelWithRetreat) {
      const tail = mOtherThought[3] || '';
      const isQ = verb.startsWith('decid') || verb.startsWith('wonder') || verb.startsWith('twijfel') || verb.startsWith('vraagt') || tail.toLowerCase().includes('whether') || rawSay.includes('?');
      return { who: 'b', text: trimSnippetForBubble(tail, isQ), kind: 'thought' };
    }
  }

  return null;
}

export function alignBeatChoreographyToSentence(
  beat: Beat,
  isRomanticContext = false,
  options?: SplitScriptOptions,
): Beat {
  if (beat.sectionCard || beat.manualOverride) return beat;
  const say = String(beat.say ?? '').trim();
  if (!say) return beat;

  const figs: BeatFigure[] = (beat.figures ?? []).map((f) => ({ ...f, isMain: f.who === 'a' }));
  if (figs.length === 0 && !beat.bystanderGroup) {
    figs.push({
      who: 'a',
      pose: 'explain',
      at: 'center',
      emotion: 'confident',
      isMain: true,
      gender: options?.defaultPrimaryGender ?? 'boy',
    });
  }

  const dlg = detectBeatSpeechOrThought({ ...beat, figures: figs });
  if (dlg?.who === 'b' && !figs.some((f) => f.who === 'b') && !figs.some((f) => f.who === 'c') && !beat.bystanderGroup) {
    if (figs.length > 0) figs[0] = { ...figs[0], at: 'left' };
    figs.push({
      who: 'b',
      pose: dlg.kind === 'thought' ? 'think' : 'talk',
      at: 'right',
      emotion: dlg.kind === 'thought' ? 'curious' : 'confident',
      isMain: false,
      gender: options?.defaultSecondaryGender ?? (isRomanticContext ? 'girl' : 'neutral'),
    });
  }

  const romanticHere = isRomanticContext || GIRL_KEYWORD_RE.test(say) || DATING_APPROACH_RE.test(say);
  if (romanticHere) {
    for (const f of figs) {
      if (f.who === 'c') continue;
      if (options?.defaultSecondaryGender) {
        if (!f.gender || f.gender === 'neutral') {
          f.gender = f.who === 'b' ? options.defaultSecondaryGender : (options?.defaultPrimaryGender ?? 'boy');
        }
      } else {
        if (!f.gender || f.gender === 'neutral') {
          f.gender = f.who === 'b' ? 'girl' : 'boy';
        }
      }
    }
  }

  let nextProp = beat.prop;
  let nextLighting = beat.lighting;
  const isHorrorOrDevil =
    beat.lighting === 'horror' ||
    isDarkPsychologyText(say) ||
    figs.some(
      (f) =>
        f.accessory === 'devil' ||
        f.pose === 'devil_scare' ||
        f.pose === 'devil_taunt' ||
        f.pose === 'devil_threat'
    );
  const aBenefitOnly = BENEFIT_FOR_A_ONLY_RE.test(say) && !OTHER_PERSON_WARM_RE.test(say);
  const isPositiveWarm =
    !isHorrorOrDevil &&
    !aBenefitOnly &&
    POSITIVE_WARMTH_RE.test(say) &&
    (!EXPLICIT_RETREAT_RE.test(say) || NEGATED_RETREAT_RE.test(say) || NEGATED_WALK_AWAY_RE.test(say));

  if (isPositiveWarm && beat.contrastTone !== 'wrong') {
    for (const f of figs) {
      if (CONTRADICTED_POSITIVE_POSES.has(f.pose) || f.pose === 'idle') {
        if (dlg && dlg.who === f.who) {
          f.pose = dlg.kind === 'thought' ? 'think' : 'talk';
        } else if (f.who === 'b') {
          f.pose = /\b(warm|smile|like|enjoy|friendly|positiv)\b/i.test(say) ? 'smile' : 'lean_in';
        } else {
          f.pose = /\b(closer|warm|approach|dichterbij)\b/i.test(say) ? 'walk_toward' : 'lean_in';
        }
      }
      const emo = f.emotion ?? 'neutral';
      if (['sad', 'tense', 'angry', 'anxious', 'disgusted', 'ashamed', 'overwhelmed', 'pleading', 'shocked', 'neutral'].includes(emo)) {
        f.emotion = f.who === 'a' && (f.pose === 'explain' || f.pose === 'point') ? 'confident' : 'happy';
      }
      if (f.fx && ['angry_steam', 'dragon_shout', 'gloom_lines', 'sweat_drops', 'overthink_spiral', 'shock_burst'].includes(f.fx)) {
        delete f.fx;
      }
    }
    if (nextProp && ['broken_heart', 'warning', 'fist', 'chain', 'exclamation'].includes(nextProp)) {
      nextProp = romanticHere || /\b(like|warm|love|kind|heart|positiv|friend)\b/i.test(say) ? 'heart' : 'star';
    }
    if (nextLighting === 'dramatic') {
      nextLighting = 'warm_glow';
    }
  }

  // Prevent white partner B from inappropriately cheering, clapping, or smiling when only A benefits
  const figAObj = figs.find((f) => f.who !== 'b');
  const figBObj = figs.find((f) => f.who === 'b');
  if (figBObj && aBenefitOnly && (figBObj.pose === 'celebrate' || figBObj.pose === 'clap' || figBObj.pose === 'smile' || figBObj.emotion === 'happy')) {
    figBObj.pose = 'listen';
    figBObj.emotion = 'curious';
  }
  if (figAObj && figBObj && !isPositiveWarm) {
    const aDistressed =
      ['overwhelmed', 'anxious', 'ashamed', 'sad', 'disgusted', 'pleading'].includes(figAObj.emotion ?? 'neutral') ||
      ['sit_think', 'cower_small', 'slump_sad', 'beg', 'wear_mask', 'facepalm'].includes(figAObj.pose);
    if (aDistressed && (figBObj.emotion === 'happy' || figBObj.pose === 'smile')) {
      figBObj.pose = figAObj.pose === 'wear_mask' ? 'arms_crossed' : 'listen';
      figBObj.emotion = figAObj.pose === 'wear_mask' ? 'tense' : 'curious';
    }
  }

  let nextBubbles = Array.isArray(beat.speechBubbles) ? beat.speechBubbles.map((sb) => ({ ...sb })) : undefined;
  const preserveExplicitWarningBubble = Boolean(beat.warningAccent && nextBubbles && nextBubbles.length > 0);
  if (dlg && !preserveExplicitWarningBubble && !(beat.bystanderGroup && !nextBubbles?.length && dlg.kind === 'thought')) {
    const bStyle: SpeechBubbleStyle = dlg.kind === 'thought' ? 'thought' : 'normal';
    const cleanDlgText = dlg.text.slice(0, MAX_SPEECH_BUBBLE_CHARS);
    const hasAttrLeak =
      Boolean(nextBubbles && nextBubbles.length === 1 && nextBubbles[0].style !== 'check' && dlg.label) &&
      nextBubbles![0].text.toLowerCase().includes(dlg.label!.toLowerCase()) &&
      /['‘’"“”:]/.test(nextBubbles![0].text);
    if (
      !nextBubbles ||
      nextBubbles.length === 0 ||
      hasAttrLeak ||
      (nextBubbles.length === 1 && nextBubbles[0].style !== 'check' && nextBubbles[0].who !== dlg.who)
    ) {
      nextBubbles = [{ who: dlg.who, text: cleanDlgText, style: bStyle }];
    } else if (nextBubbles.length === 1 && nextBubbles[0].who === dlg.who && dlg.kind === 'thought') {
      nextBubbles[0] = { ...nextBubbles[0], style: 'thought' };
    }
    for (const f of figs) {
      if (f.who === dlg.who) {
        if (dlg.kind === 'thought') {
          const isExplicitBRetreat = f.who === 'b' && OTHER_PERSON_RETREAT_RE.test(say);
          if (
            !isExplicitBRetreat &&
            ['talk', 'shout', 'argue', 'step_back', 'walk_away', 'smile', 'listen', 'idle', 'explain'].includes(f.pose)
          ) {
            f.pose = 'think';
          }
          if (!isPositiveWarm && f.emotion === 'happy') {
            f.emotion = 'curious';
          }
          if (f.fx === 'sound_waves' || f.fx === 'dragon_shout') delete f.fx;
        } else {
          if (['idle', 'listen', 'step_back'].includes(f.pose)) f.pose = 'talk';
          if (!f.fx && !beat.bystanderGroup) f.fx = 'sound_waves';
        }
      } else {
        if (f.fx === 'sound_waves' || f.fx === 'dragon_shout') delete f.fx;
        if (f.pose === 'talk' || (dlg.who === 'b' && f.pose === 'hands_up' && f.emotion === 'shocked')) {
          f.pose = 'listen';
          if (f.emotion === 'shocked') f.emotion = 'curious';
        }
      }
    }
  }

  return {
    ...beat,
    figures: figs,
    ...(nextProp && nextProp !== 'none' ? { prop: nextProp } : {}),
    ...(nextLighting && nextLighting !== 'default' ? { lighting: nextLighting } : {}),
    ...(nextBubbles && nextBubbles.length > 0 ? { speechBubbles: nextBubbles } : {}),
  };
}

export function sanitizeBeats(beats: Beat[], options?: SplitScriptOptions): Beat[] {
  const combinedSay = beats.map((b) => String(b?.say ?? '')).join(' ');
  const scriptHasGirl = GIRL_KEYWORD_RE.test(combinedSay) || DATING_APPROACH_RE.test(combinedSay);
  return beats.map((b) => {
    const isLoveOrGirl = scriptHasGirl || GIRL_KEYWORD_RE.test(String(b?.say ?? '')) || DATING_APPROACH_RE.test(String(b?.say ?? ''));
    const hasGroup = Boolean(b.bystanderGroup && typeof b.bystanderGroup === 'object');
    const rawFigs = Array.isArray(b.figures)
      ? b.figures.slice(0, 3)
      : hasGroup
        ? []
        : [{ who: 'a' as FigureWho, pose: 'idle' as const, at: 'center' as FigureAt }];

    const figures: BeatFigure[] = rawFigs.map((f, idx) => {
      const cleanPose = sanitizePose(f.pose);
      const cleanEmotion = sanitizeEmotion(f.emotion) ?? defaultEmotionForPose(cleanPose);
      const figWho: FigureWho =
        f.who === 'c' ? 'c' : f.who === 'b' ? 'b' : f.who === 'a' ? 'a' : idx === 1 ? 'b' : idx === 2 ? 'c' : 'a';
      const figOut: BeatFigure = {
        who: figWho,
        pose: cleanPose,
        at: f.at === 'left' || f.at === 'right' || f.at === 'center' ? f.at : 'center',
        emotion: cleanEmotion,
        isMain: figWho === 'a',
      };
      if (f.gender === 'girl' || f.gender === 'neutral' || f.gender === 'boy') {
        figOut.gender = f.gender;
      }
      if (options?.defaultSecondaryGender && !b.manualOverride && figWho === 'b') {
        figOut.gender = options.defaultSecondaryGender;
      } else if (!b.manualOverride && isLoveOrGirl && figWho !== 'c' && (!figOut.gender || figOut.gender === 'neutral')) {
        figOut.gender = figWho === 'b' ? 'girl' : 'boy';
      }
      if (options?.defaultPrimaryGender && !b.manualOverride && figWho === 'a') {
        figOut.gender = options.defaultPrimaryGender;
      }
      if (typeof f.scale === 'number' && Number.isFinite(f.scale)) {
        figOut.scale = Math.max(0.45, Math.min(1.85, f.scale));
      }
      const cleanFx = sanitizeFigureFx(f.fx);
      if (cleanFx) {
        figOut.fx = cleanFx;
      }
      if (f.accessory === 'yellow_scarf' || f.accessory === 'plain' || f.accessory === 'devil') {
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
    if (b.cameraFocus === 'a' || b.cameraFocus === 'b' || b.cameraFocus === 'c' || b.cameraFocus === 'center') {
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
    if (typeof b.roomSetting === 'string' && (ALLOWED_ROOM_SETTINGS as readonly string[]).includes(b.roomSetting) && b.roomSetting !== 'none') {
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
    if (b.hpcPhase === 'H' || b.hpcPhase === 'P' || b.hpcPhase === 'C') {
      out.hpcPhase = b.hpcPhase;
    }
    if (typeof b.captionFocus === 'string' && b.captionFocus.trim().length > 0) {
      out.captionFocus = b.captionFocus.trim().split(/\s+/).slice(0, 2).join(' ');
    }

    if (Array.isArray(b.speechBubbles)) {
      const bubbles: BeatSpeechBubble[] = b.speechBubbles
        .slice(0, 2)
        .filter((sb) => sb && typeof sb.text === 'string' && sb.text.trim().length > 0)
        .map((sb) => {
          const style: SpeechBubbleStyle =
            sb.style === 'shout' || sb.style === 'question' || sb.style === 'check' || sb.style === 'thought'
              ? sb.style
              : 'normal';
          return {
            who: sb.who === 'c' ? 'c' : sb.who === 'b' ? 'b' : 'a',
            text: sb.text.trim().slice(0, MAX_SPEECH_BUBBLE_CHARS),
            style,
          };
        });
      if (bubbles.length > 0) {
        out.speechBubbles = bubbles;
      } else if (b.manualOverride) {
        // Gebruiker heeft handmatig alle wolkjes weggehaald — respecteer die lege lijst
        out.speechBubbles = [];
      }
    }

    if (
      b.arrow &&
      (b.arrow.from === 'a' || b.arrow.from === 'b' || b.arrow.from === 'c') &&
      (b.arrow.to === 'a' || b.arrow.to === 'b' || b.arrow.to === 'c')
    ) {
      out.arrow = { from: b.arrow.from, to: b.arrow.to };
    }
    if (b.sectionCard && typeof b.sectionCard === 'object' && typeof b.sectionCard.title === 'string' && b.sectionCard.title.trim()) {
      const num = typeof b.sectionCard.number === 'string' && b.sectionCard.number.trim()
        ? b.sectionCard.number.trim().slice(0, 4)
        : undefined;
      out.sectionCard = num
        ? { number: num, title: b.sectionCard.title.trim().slice(0, 90) }
        : { title: b.sectionCard.title.trim().slice(0, 90) };
    }
    if (typeof b.sceneImageId === 'string' && b.sceneImageId.trim().length > 0) {
      out.sceneImageId = b.sceneImageId.trim().slice(0, 80);
    }
    if (typeof b.sceneImageUrl === 'string' && b.sceneImageUrl.trim().length > 0) {
      const trimmedUrl = b.sceneImageUrl.trim();
      if (
        trimmedUrl.startsWith('/assets/') ||
        trimmedUrl.startsWith('https://') ||
        trimmedUrl.startsWith('http://') ||
        trimmedUrl.startsWith('data:image/') ||
        trimmedUrl.startsWith('blob:')
      ) {
        out.sceneImageUrl = trimmedUrl;
      }
    }
    if (b.motionCard) {
      const safeCard = sanitizeMotionCard(b.motionCard);
      if (safeCard) {
        out.motionCard = safeCard;
      }
    }
    if (b.stylePalette) {
      const safePal = sanitizeStylePalette(b.stylePalette);
      if (safePal) {
        out.stylePalette = safePal;
      }
    }
    const sanitizeGroup = (raw: unknown): BeatBystanderGroup | undefined => {
      if (!raw || typeof raw !== 'object') return undefined;
      const bg = raw as Partial<BeatBystanderGroup>;
      const st =
        bg.state === 'turn_away' || bg.state === 'exit_frame' || bg.state === 'glance_target'
          ? bg.state
          : 'listen';
      const tone: BystanderGroupTone | undefined =
        bg.tone === 'white' || bg.tone === 'yellow' || bg.tone === 'gray' ? bg.tone : undefined;
      const side: BeatBystanderGroup['side'] =
        bg.side === 'right' || bg.side === 'center' ? bg.side : 'left';
      return {
        count: Math.max(2, Math.min(3, Math.round(Number(bg.count) || 3))),
        state: st,
        side,
        excludeTarget: bg.excludeTarget !== false,
        ...(tone ? { tone } : {}),
      };
    };
    const cleanGroup = sanitizeGroup(b.bystanderGroup);
    if (cleanGroup) {
      out.bystanderGroup = cleanGroup;
    }
    const cleanOppGroup = sanitizeGroup(b.opposingGroup);
    if (cleanOppGroup) {
      out.opposingGroup = cleanOppGroup;
    }
    if (b.targetReaction === 'flinch' || b.targetReaction === 'none') {
      out.targetReaction = b.targetReaction;
    }
    if (b.warningAccent === true) {
      out.warningAccent = true;
    }
    if (b.pauseBefore === true) {
      out.pauseBefore = true;
    }
    if (typeof b.targetDurationSec === 'number' && Number.isFinite(b.targetDurationSec) && b.targetDurationSec > 0) {
      out.targetDurationSec = Math.round(Math.max(0.4, Math.min(60, b.targetDurationSec)) * 100) / 100;
    }
    if (b.noBlink === true) {
      out.noBlink = true;
    }
    if (b.directToCamera === true) {
      out.directToCamera = true;
    }
    if (typeof b.onScreenText === 'string' && b.onScreenText.trim().length > 0) {
      out.onScreenText = b.onScreenText.trim().slice(0, 140);
    }
    if (typeof b.beatLabel === 'string' && b.beatLabel.trim().length > 0) {
      out.beatLabel = b.beatLabel.trim().slice(0, 60);
    }
    if (b.loopEnding === true) {
      out.loopEnding = true;
    }
    if (b.manualOverride === true) {
      out.manualOverride = true;
      return out;
    }
    if (out.beatLabel || out.directToCamera || out.noBlink) {
      return out;
    }
    return alignBeatChoreographyToSentence(out, isLoveOrGirl);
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
  curious: ['question', 'eye', 'lightbulb', 'brain', 'mirror', 'phone', 'mask', 'scale', 'speech', 'none', 'clock', 'like', 'subscribe'],
  confident: ['shield', 'crown', 'target', 'key', 'lightbulb', 'speech', 'check', 'compass', 'mic', 'stairs', 'steps', 'trophy', 'none', 'magnet', 'money', 'clock', 'hourglass', 'like', 'subscribe'],
  happy: ['heart', 'check', 'star', 'trophy', 'magnet', 'lightbulb', 'speech', 'none', 'like', 'subscribe'],
  in_love: ['heart', 'star', 'magnet', 'none', 'eye', 'speech'],
  relaxed: ['check', 'heart', 'speech', 'compass', 'lightbulb', 'shield', 'crown', 'none', 'like', 'subscribe'],
  sad: ['moon', 'broken_heart', 'clock', 'hourglass', 'chain', 'none', 'speech'],
  ashamed: ['mask', 'warning', 'moon', 'chain', 'none', 'speech'],
  anxious: ['clock', 'hourglass', 'warning', 'brain', 'exclamation', 'none', 'speech'],
  arrogant: ['crown', 'trophy', 'warning', 'flame', 'none', 'speech'],
  disgusted: ['warning', 'exclamation', 'mask', 'none', 'speech'],
  overwhelmed: ['brain', 'clock', 'hourglass', 'warning', 'exclamation', 'none', 'speech'],
  pleading: ['broken_heart', 'heart', 'warning', 'exclamation', 'chain', 'none', 'speech'],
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
    const durSec = hasReal
      ? realDurations[i]
      : beat.sectionCard
        ? SECTION_CARD_DURATION_SEC
        : typeof beat.targetDurationSec === 'number' && beat.targetDurationSec > 0
          ? beat.targetDurationSec
          : estimateBeatSeconds(beat.say, tempo);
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
