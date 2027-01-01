import { UntoldSceneDraft, UntoldStoryTemplate } from './untoldReignQueue';

export const UNTOLD_AUTOPILOT_STYLE =
  'Richly detailed 2D digital storybook illustration, cinematic night scene on a deep black background, clean thin white and soft gold edge highlights, main character with a smooth round bright yellow head, other characters with round white heads, expressive friendly faces, detailed clothing and props, small soft yellow lamp and window lights, no orange glow or orange light wash, starry sky outdoors, no text, no watermark, full-bleed vertical 9:16 composition';

export interface AutopilotStorySpec extends UntoldStoryTemplate {
  id: string;
  quality_profile: 'bread_v2';
  min_duration_sec: number;
  max_duration_sec: number;
  export_resolution: '1080x1920';
  caption_style: {
    font_size: number;
    outline_w: number;
    max_words: number;
    active_color: string;
  };
}

export interface QualityCheckResult {
  id: string;
  label: string;
  passed: boolean;
  detail: string;
}

export interface AutopilotValidationReport {
  checks: QualityCheckResult[];
  passedCount: number;
  totalCount: number;
  allPassed: boolean;
  wordCount: number;
  durationSec: number;
}

interface RawBeat {
  narration: string;
  duration: number;
  location: string;
  time: 'dawn' | 'day' | 'dusk' | 'night';
  chars: string[];
  visual: string;
  camera?: 'wide' | 'medium' | 'close';
  mood?: string;
}

const CHARACTER_BIBLE: Record<string, string> = {
  KING: 'flat bright-yellow circular head, simple slanted black eyebrows, small black dot eyes, no nose, no ears, neat solid black rounded beard, simple flat gold crown with tiny red gem dots, deep emerald-green royal cloak with bright gold trim',
  VILLAGER: 'flat pale-white circular head, simple black dot eyes, simple small line mouth, no nose, no ears, no beard, no wrinkles, simple slate medieval tunic or rounded steel helmet',
  GENERAL: 'flat pale-white circular head, simple black dot eyes, simple small line mouth, no nose, no ears, no beard, rounded steel helmet, slate armor with crimson shoulder cape',
};

function buildScenes(beats: RawBeat[]): UntoldSceneDraft[] {
  return beats.map((beat, idx) => {
    const charDesc = beat.chars
      .map((c) => CHARACTER_BIBLE[c])
      .filter(Boolean)
      .join('; ');
    return {
      id: idx + 1,
      duration: Number(beat.duration.toFixed(1)),
      pause_after: idx === beats.length - 1 ? 0.25 : idx === 0 ? 0.08 : 0.12,
      rate: '+4%',
      pitch: '-4Hz',
      location: beat.location,
      time_of_day: beat.time,
      characters: beat.chars,
      action: beat.visual,
      mood: beat.mood ?? (idx === 0 ? 'paradox_hook' : idx === beats.length - 1 ? 'closing_question' : 'story_beat'),
      camera: beat.camera ?? (idx === 0 ? 'wide' : idx % 3 === 0 ? 'close' : 'medium'),
      motion: idx === 0 ? 'zoom_in' : idx % 2 === 0 ? 'zoom_in' : 'zoom_out',
      narration: beat.narration,
      image_prompt: `${UNTOLD_AUTOPILOT_STYLE}. ${beat.visual}${charDesc ? `. Characters: ${charDesc}` : ''}. Bright clear rim light, high contrast silhouettes, no black borders.`,
    };
  });
}

function makeStory(
  id: string,
  title: string,
  lesson: string,
  beats: RawBeat[],
): AutopilotStorySpec {
  const scenes = buildScenes(beats);
  const totalSec = Number(scenes.reduce((sum, sc) => sum + sc.duration, 0).toFixed(1));
  return {
    id,
    title,
    story_type: 'fictional_fable',
    philosophical_lesson: lesson,
    historical_basis: 'Original fictional allegory created for Untold_Reign.',
    label: 'Untold_Reign · Automaat (50-60s)',
    sources: [],
    target_duration_sec: totalSec,
    style_prefix: UNTOLD_AUTOPILOT_STYLE,
    character_bible: CHARACTER_BIBLE,
    quality_profile: 'bread_v2',
    min_duration_sec: 50,
    max_duration_sec: 60,
    export_resolution: '1080x1920',
    caption_style: {
      font_size: 72,
      outline_w: 6.5,
      max_words: 4,
      active_color: '#F4E34A',
    },
    scenes,
  };
}

export const UNTOLD_AUTOPILOT_LIBRARY: AutopilotStorySpec[] = [
  makeStory(
    'bread-carts-gate',
    'The King Who Fed His Enemy',
    'Nothing is more expensive than what makes you stop trying.',
    [
      {
        narration: 'A king destroyed his enemy by feeding them.',
        duration: 1.8,
        location: 'enemy_gate',
        time: 'dawn',
        chars: ['VILLAGER'],
        visual: 'Dramatic bright dawn shot: wooden carts overflowing with warm golden bread loaves rolling straight up to a towering iron enemy fortress gate',
        camera: 'wide',
      },
      {
        narration: 'Every army had broken against their stone wall.',
        duration: 2.5,
        location: 'enemy_wall',
        time: 'day',
        chars: ['VILLAGER'],
        visual: 'Massive pale-slate fortress wall gleaming in crisp daylight with shattered siege ladders below and alert guards along the battlements',
        camera: 'wide',
      },
      {
        narration: 'Their soldiers forged sharp blades before sunrise.',
        duration: 2.5,
        location: 'enemy_forge',
        time: 'dawn',
        chars: ['VILLAGER'],
        visual: 'Glowing bright orange forge where disciplined pale-white head soldiers hammer steel swords beneath warm amber sparks',
        camera: 'medium',
      },
      {
        narration: 'So he burned his catapults and baked fresh loaves.',
        duration: 2.6,
        location: 'king_courtyard',
        time: 'day',
        chars: ['KING'],
        visual: 'King with bright yellow head and emerald cloak calmly watches wooden catapults become bright hearth ovens stacked with fresh golden bread',
        camera: 'medium',
      },
      {
        narration: 'His general called the plan madness.',
        duration: 2.3,
        location: 'king_courtyard',
        time: 'day',
        chars: ['KING', 'GENERAL'],
        visual: 'Armored general throws hands up in disbelief beside a basket of steaming bread while the king smiles calmly',
        camera: 'close',
      },
      {
        narration: 'Wagons rolled straight to their gate at dawn.',
        duration: 2.7,
        location: 'enemy_gate',
        time: 'dawn',
        chars: ['VILLAGER'],
        visual: 'Long bright line of golden bread wagons gliding smoothly down a sunlit dirt road toward the open iron gates',
        camera: 'wide',
      },
      {
        narration: 'Free bread, warm soup, and zero tribute.',
        duration: 2.6,
        location: 'enemy_square',
        time: 'day',
        chars: ['VILLAGER'],
        visual: 'Bright town square table piled with golden loaves and steaming clay bowls of amber soup surrounded by curious citizens',
        camera: 'medium',
      },
      {
        narration: 'Suspicious scouts sliced every loaf hunting for poison.',
        duration: 2.7,
        location: 'enemy_gate',
        time: 'day',
        chars: ['VILLAGER'],
        visual: 'Suspicious pale-white head scouts leaning over a bright wooden crate slicing golden loaves cleanly in half',
        camera: 'close',
      },
      {
        narration: 'Nothing waited inside except warm butter and salt.',
        duration: 2.6,
        location: 'enemy_square',
        time: 'day',
        chars: ['VILLAGER'],
        visual: 'Two surprised citizens taste warm sliced bread under clear golden light and smile widely',
        camera: 'medium',
      },
      {
        narration: 'Soon farmers sold their plows for softer mornings.',
        duration: 2.7,
        location: 'enemy_market',
        time: 'day',
        chars: ['VILLAGER'],
        visual: 'Rusting wooden plows stacked in a bright corner as villagers stroll leisurely carrying warm bread baskets',
        camera: 'wide',
      },
      {
        narration: 'Guards stopped drilling once dinner arrived free.',
        duration: 2.7,
        location: 'enemy_wall',
        time: 'dusk',
        chars: ['VILLAGER'],
        visual: 'Sleepy armored guards lounging comfortably on sunlit battlements holding bread loaves while spears lean neglected behind them',
        camera: 'medium',
      },
      {
        narration: 'Builders ignored wall cracks beside crowded bakeries.',
        duration: 2.7,
        location: 'enemy_wall_crack',
        time: 'dusk',
        chars: ['VILLAGER'],
        visual: 'Growing dark crack splitting a fortress wall right behind a glowing warm bakery awning filled with townsfolk',
        camera: 'medium',
      },
      {
        narration: 'One full year passed without a single hardship.',
        duration: 2.7,
        location: 'enemy_square',
        time: 'dusk',
        chars: ['VILLAGER'],
        visual: 'Festive town square bathed in bright lantern glow with citizens lounging happily on cushions beside golden bread crates',
        camera: 'wide',
      },
      {
        narration: 'One cold dawn, the wagons never arrived.',
        duration: 2.6,
        location: 'enemy_road',
        time: 'dawn',
        chars: ['VILLAGER'],
        visual: 'Stark empty dirt road glowing under a crisp pale blue dawn sky as anxious citizens stare out through wide open gates',
        camera: 'wide',
      },
      {
        narration: 'Shelves stood bare and the fields lay dead.',
        duration: 2.6,
        location: 'enemy_market',
        time: 'day',
        chars: ['VILLAGER'],
        visual: 'Bare wooden bread shelves and overgrown unplanted fields stretching beneath pale daylight clouds',
        camera: 'medium',
      },
      {
        narration: 'When the king rode forward, nobody drew steel.',
        duration: 2.7,
        location: 'enemy_gate',
        time: 'day',
        chars: ['KING', 'VILLAGER'],
        visual: 'Calm yellow-headed king standing cleanly at the open fortress gate while humbled citizens drop rusted spears',
        camera: 'wide',
      },
      {
        narration: 'They surrendered their keys for one more meal.',
        duration: 2.7,
        location: 'enemy_gate',
        time: 'day',
        chars: ['KING', 'VILLAGER'],
        visual: 'Pale-white head elder placing a large bright iron gate key into the calm yellow hands of the king',
        camera: 'close',
      },
      {
        narration: 'Hungry walls fight hard. Comfortable walls open themselves.',
        duration: 2.8,
        location: 'hilltop',
        time: 'dusk',
        chars: ['KING', 'GENERAL'],
        visual: 'High-contrast amber sunset behind the king and general overlooking the open fortress gates from a rocky hilltop',
        camera: 'wide',
      },
      {
        narration: 'Nothing is more expensive than what makes you stop trying.',
        duration: 2.9,
        location: 'empty_table',
        time: 'night',
        chars: ['VILLAGER'],
        visual: 'Bright warm single lantern illuminating a golden bread loaf sitting beside a heavy iron key on a clean slate table',
        camera: 'close',
      },
      {
        narration: 'What did comfort take from you?',
        duration: 2.6,
        location: 'open_gate_dawn',
        time: 'dawn',
        chars: ['KING'],
        visual: 'Luminous sunrise shining straight through giant open fortress gates casting long crisp golden rays forward',
        camera: 'wide',
      },
    ],
  ),
  makeStory(
    'compliments-fortress',
    'The King Who Weaponized Praise',
    'Praise feels safest right before it dulls your edge.',
    [
      {
        narration: 'A king conquered an unbeaten city using only applause.',
        duration: 1.8,
        location: 'rival_gate',
        time: 'dawn',
        chars: ['VILLAGER'],
        visual: 'Golden laurel banners and shining applause scrolls carried up to a towering iron fortress gate under bright dawn light',
        camera: 'wide',
      },
      {
        narration: 'Three fierce armies shattered outside those stone walls.',
        duration: 2.6,
        location: 'rival_wall',
        time: 'day',
        chars: ['VILLAGER'],
        visual: 'Monumental slate fortress wall in crisp sunlight flanked by broken catapult arms and alert spear guards',
        camera: 'wide',
      },
      {
        narration: 'So his scouts packed golden ribbons instead.',
        duration: 2.6,
        location: 'war_room',
        time: 'day',
        chars: ['KING', 'GENERAL'],
        visual: 'Yellow-headed king sliding golden laurel ribbons across a bright wooden war table beside a stunned general',
        camera: 'medium',
      },
      {
        narration: 'His generals roared laughing across the stone room.',
        duration: 2.5,
        location: 'war_room',
        time: 'day',
        chars: ['GENERAL'],
        visual: 'Armored general laughing heartily pointing at a gleaming chest full of rolled golden praise scrolls',
        camera: 'close',
      },
      {
        narration: 'Every month heralds cheered them as invincible.',
        duration: 2.6,
        location: 'rival_gate',
        time: 'day',
        chars: ['VILLAGER'],
        visual: 'Procession of bright amber-lit heralds waving golden silk banners outside the fortress gate',
        camera: 'wide',
      },
      {
        narration: 'At first guards checked every banner for blades.',
        duration: 2.6,
        location: 'rival_gate',
        time: 'day',
        chars: ['VILLAGER'],
        visual: 'Two cautious guards inspecting a glowing golden laurel trophy in bright courtyard light',
        camera: 'medium',
      },
      {
        narration: 'Only bright songs celebrating old victories waited.',
        duration: 2.6,
        location: 'rival_square',
        time: 'day',
        chars: ['VILLAGER'],
        visual: 'Cheerful townsfolk raising wooden cups beneath warm golden ribbons draped between stone towers',
        camera: 'medium',
      },
      {
        narration: 'Soon the soldiers skipped freezing dawn drills.',
        duration: 2.6,
        location: 'rival_wall',
        time: 'dusk',
        chars: ['VILLAGER'],
        visual: 'Relaxed guards leaning lazily against bright battlements eating while wooden spears rest unused',
        camera: 'medium',
      },
      {
        narration: 'Masons stopped patching tiny cracks in towers.',
        duration: 2.6,
        location: 'rival_crack',
        time: 'dusk',
        chars: ['VILLAGER'],
        visual: 'Mason tools lying idle beside a crisp sunlit fissure running down the tall fortress wall',
        camera: 'medium',
      },
      {
        narration: 'Anyone raising warnings got laughed out of council.',
        duration: 2.6,
        location: 'council_hall',
        time: 'day',
        chars: ['VILLAGER'],
        visual: 'Proud seated elders pointing dismissively at a lone worried messenger holding a cracked brick',
        camera: 'medium',
      },
      {
        narration: 'Young fighters polished statues, never sharpening swords.',
        duration: 2.7,
        location: 'rival_square',
        time: 'dusk',
        chars: ['VILLAGER'],
        visual: 'Young soldier proudly buffing a gleaming golden trophy pedestal beside a dull rusted blade',
        camera: 'close',
      },
      {
        narration: 'Then one autumn morning, heralds stopped coming.',
        duration: 2.7,
        location: 'rival_road',
        time: 'dawn',
        chars: ['VILLAGER'],
        visual: 'Empty sunlit dirt road stretching toward silent distant banners under crisp pale blue sky',
        camera: 'wide',
      },
      {
        narration: 'One silent army marched into plain view.',
        duration: 2.6,
        location: 'rival_road',
        time: 'dawn',
        chars: ['KING', 'VILLAGER'],
        visual: 'Clean sharp silhouettes of the king and calm disciplined soldiers approaching along the sunlit ridge',
        camera: 'wide',
      },
      {
        narration: 'Defenders sprinted up and grabbed rusted iron blades.',
        duration: 2.6,
        location: 'rival_wall',
        time: 'dawn',
        chars: ['VILLAGER'],
        visual: 'Panicked guard holding up a snapped orange-rusted sword on the bright ramparts',
        camera: 'close',
      },
      {
        narration: 'Nobody remembered how to hold their formation.',
        duration: 2.6,
        location: 'rival_wall',
        time: 'day',
        chars: ['VILLAGER'],
        visual: 'Scattered confused guards bumping shields against each other beside cracked wooden crates',
        camera: 'medium',
      },
      {
        narration: 'Before dusk, the giant gates swung wide open.',
        duration: 2.6,
        location: 'rival_gate',
        time: 'dusk',
        chars: ['VILLAGER'],
        visual: 'Massive wooden fortress gates parting wide as golden amber sunlight pours straight inside',
        camera: 'wide',
      },
      {
        narration: 'The king entered without firing one arrow.',
        duration: 2.6,
        location: 'rival_gate',
        time: 'dusk',
        chars: ['KING', 'VILLAGER'],
        visual: 'Composed yellow-headed king walking calmly past kneeling townsfolk and fallen blue banners',
        camera: 'wide',
      },
      {
        narration: 'I never broke their pride, he whispered quietly.',
        duration: 2.6,
        location: 'hilltop',
        time: 'dusk',
        chars: ['KING', 'GENERAL'],
        visual: 'Close bright side shot of king speaking quietly to his astonished armored general at sunset',
        camera: 'close',
      },
      {
        narration: 'I fed it until they stopped preparing.',
        duration: 2.6,
        location: 'hilltop',
        time: 'dusk',
        chars: ['KING'],
        visual: 'King calmly holding a golden laurel wreath over a glowing horizon silhouette of the captured city',
        camera: 'medium',
      },
      {
        narration: 'Praise feels safest right before it dulls your edge.',
        duration: 2.9,
        location: 'pedestal',
        time: 'night',
        chars: ['VILLAGER'],
        visual: 'Bright amber lantern spotlighting a gleaming golden wreath resting beside a broken iron sword',
        camera: 'close',
      },
      {
        narration: 'What did comfort take from you?',
        duration: 2.6,
        location: 'rival_gate_dawn',
        time: 'dawn',
        chars: ['KING'],
        visual: 'Radiant sunrise filling the giant arched fortress gateway with crisp golden light',
        camera: 'wide',
      },
    ],
  ),
  makeStory(
    'free-bridge-shortcut',
    'The Rival Who Built Free Bridges',
    'Every easy road steals a skill you used to trust.',
    [
      {
        narration: 'A rival conquered an island city by building bridges.',
        duration: 1.8,
        location: 'river_bridge',
        time: 'dawn',
        chars: ['VILLAGER'],
        visual: 'Gleaming golden timber bridge spanning a wide bright slate-blue river straight into a fortified island gate',
        camera: 'wide',
      },
      {
        narration: 'For decades, fierce rapids guarded every stone dock.',
        duration: 2.6,
        location: 'river_shore',
        time: 'day',
        chars: ['VILLAGER'],
        visual: 'Crisp churning river rapids crashing past sturdy oak watchtowers and alert oarsmen',
        camera: 'wide',
      },
      {
        narration: 'Local boatmen knew every hidden current by heart.',
        duration: 2.6,
        location: 'river_dock',
        time: 'day',
        chars: ['VILLAGER'],
        visual: 'Skilled pale-white head boatmen confidently steering wooden skiffs through swirling blue water',
        camera: 'medium',
      },
      {
        narration: 'Then a rival king gifted one stone bridge.',
        duration: 2.7,
        location: 'river_bridge',
        time: 'day',
        chars: ['KING', 'VILLAGER'],
        visual: 'Yellow-headed king waving cheerfully as clean carved stone arches connect both sunlit riverbanks',
        camera: 'wide',
      },
      {
        narration: 'No tolls, no guards, perfectly flat stone.',
        duration: 2.6,
        location: 'river_bridge',
        time: 'day',
        chars: ['VILLAGER'],
        visual: 'Bright stone bridge walkway glowing cleanly under amber lamps as townsfolk stroll across effortlessly',
        camera: 'medium',
      },
      {
        narration: 'Carts crossed faster than fighting any river tide.',
        duration: 2.6,
        location: 'river_bridge',
        time: 'day',
        chars: ['VILLAGER'],
        visual: 'Merchants rolling bright wooden carts smoothly across the sunlit bridge above calm blue water',
        camera: 'medium',
      },
      {
        narration: 'Boatmen tied up their oars and smiled happily.',
        duration: 2.6,
        location: 'river_dock',
        time: 'dusk',
        chars: ['VILLAGER'],
        visual: 'Rowboats bobbing empty beside coiled rope while boatmen relax happily along the bright stone pier',
        camera: 'medium',
      },
      {
        narration: 'Soon oak hulls rotted quietly beside the pier.',
        duration: 2.6,
        location: 'river_dock',
        time: 'day',
        chars: ['VILLAGER'],
        visual: 'Weathered cracked wooden rowboats resting half-sunk in bright reeds beside unused oars',
        camera: 'close',
      },
      {
        narration: 'Nobody taught their children how to read water.',
        duration: 2.6,
        location: 'river_shore',
        time: 'dusk',
        chars: ['VILLAGER'],
        visual: 'Young citizen walking casually past an old captain pointing quietly at an empty wooden skiff',
        camera: 'medium',
      },
      {
        narration: 'The whole island relied on one gleaming road.',
        duration: 2.6,
        location: 'river_bridge',
        time: 'dusk',
        chars: ['VILLAGER'],
        visual: 'Wide bright sunset view showing every single lantern-lit wagon squeezed onto one single bridge',
        camera: 'wide',
      },
      {
        narration: 'One winter night, he lowered two iron gates.',
        duration: 2.7,
        location: 'river_bridge',
        time: 'night',
        chars: ['KING', 'GENERAL'],
        visual: 'Crisp moonlit iron portcullis gates clanging shut across both ends of the bright lantern-lit bridge',
        camera: 'wide',
      },
      {
        narration: 'Their own bridge became a giant stone cage.',
        duration: 2.7,
        location: 'river_bridge',
        time: 'dawn',
        chars: ['VILLAGER'],
        visual: 'Shocked pale-white head citizens gripping bright iron gate bars staring across empty blue water',
        camera: 'close',
      },
      {
        narration: 'Citizens sprinted back toward the docks for boats.',
        duration: 2.7,
        location: 'river_dock',
        time: 'dawn',
        chars: ['VILLAGER'],
        visual: 'Frantic townsfolk kneeling beside splintered wooden planks along the foggy sunlit shoreline',
        camera: 'medium',
      },
      {
        narration: 'Not one hull could survive the fast rapids.',
        duration: 2.7,
        location: 'river_shore',
        time: 'day',
        chars: ['VILLAGER'],
        visual: 'Broken oar snapping cleanly against rushing blue rapids under crisp daylight sky',
        camera: 'close',
      },
      {
        narration: 'By noon, council elders surrendered their entire harbor.',
        duration: 2.7,
        location: 'river_bridge',
        time: 'day',
        chars: ['KING', 'VILLAGER'],
        visual: 'Humbled council elders handing a rolled bright parchment scroll to the calm king across the bridge',
        camera: 'medium',
      },
      {
        narration: 'The king raised those gates without drawing steel.',
        duration: 2.7,
        location: 'river_bridge',
        time: 'day',
        chars: ['KING'],
        visual: 'Calm yellow-headed king lifting the iron gate lever smoothly beneath warm golden banners',
        camera: 'medium',
      },
      {
        narration: 'We never blocked their river, he smiled.',
        duration: 2.6,
        location: 'hilltop',
        time: 'dusk',
        chars: ['KING', 'GENERAL'],
        visual: 'King and armored general watching the glowing bridge across bright twilight hills',
        camera: 'close',
      },
      {
        narration: 'Just made rowing feel unnecessary until forgotten.',
        duration: 2.7,
        location: 'hilltop',
        time: 'dusk',
        chars: ['KING'],
        visual: 'Warm glowing amber horizon framing the king silhouette beside a tall stone lantern',
        camera: 'medium',
      },
      {
        narration: 'Every easy road steals a skill you used to trust.',
        duration: 2.9,
        location: 'river_bridge',
        time: 'night',
        chars: ['VILLAGER'],
        visual: 'Bright warm lantern shining over an abandoned wooden oar lying on polished stone bridge tiles',
        camera: 'close',
      },
      {
        narration: 'Which shortcut quietly weakened you?',
        duration: 2.6,
        location: 'river_dawn',
        time: 'dawn',
        chars: ['KING'],
        visual: 'Bright golden sunrise reflecting boldly across crisp blue rapids beside the wide open stone bridge',
        camera: 'wide',
      },
    ],
  ),
  makeStory(
    'silent-alarm-bell',
    'The Spy Who Bought the Bell',
    'Peace feels wonderful until you forget how to wake up.',
    [
      {
        narration: 'A spy toppled a fortress by buying one bell.',
        duration: 1.8,
        location: 'bell_tower',
        time: 'dawn',
        chars: ['VILLAGER'],
        visual: 'Giant gleaming bronze alarm bell hanging high in a bright stone tower overlooking a sunlit fortress courtyard',
        camera: 'wide',
      },
      {
        narration: 'That bell had warned the town for fifty winters.',
        duration: 2.7,
        location: 'bell_tower',
        time: 'day',
        chars: ['VILLAGER'],
        visual: 'Watchman pulling a sturdy braided rope as golden sound waves ripple across a crisp blue morning sky',
        camera: 'medium',
      },
      {
        narration: 'Every citizen woke instantly at the first chime.',
        duration: 2.7,
        location: 'town_square',
        time: 'dawn',
        chars: ['VILLAGER'],
        visual: 'Alert townsfolk grabbing wooden shields and lanterns cleanly inside a bright cobblestone square',
        camera: 'wide',
      },
      {
        narration: 'Then a smiling stranger arrived carrying heavy gold.',
        duration: 2.7,
        location: 'town_square',
        time: 'day',
        chars: ['KING', 'VILLAGER'],
        visual: 'Yellow-headed king dressed cleanly in emerald cloak offering bright gold coin sacks beneath warm banners',
        camera: 'medium',
      },
      {
        narration: 'He complained the noisy bell ruined peaceful naps.',
        duration: 2.7,
        location: 'council_hall',
        time: 'day',
        chars: ['KING', 'VILLAGER'],
        visual: 'King gesturing politely toward the sunlit window while council elders nod curiously around a bright table',
        camera: 'medium',
      },
      {
        narration: 'He paid double to wrap it in thick silk.',
        duration: 2.7,
        location: 'bell_tower',
        time: 'dusk',
        chars: ['VILLAGER'],
        visual: 'Worker tying thick plush crimson silk neatly around the bronze clapper inside the glowing bell tower',
        camera: 'close',
      },
      {
        narration: 'That first silent morning felt like royal luxury.',
        duration: 2.7,
        location: 'town_square',
        time: 'dawn',
        chars: ['VILLAGER'],
        visual: 'Townsfolk stretching happily under clear golden sunrise light with quiet peaceful banners',
        camera: 'wide',
      },
      {
        narration: 'Families slept later and bolted every wooden shutter.',
        duration: 2.7,
        location: 'town_street',
        time: 'day',
        chars: ['VILLAGER'],
        visual: 'Tidy pale-slate houses with wooden shutters closed peacefully beneath bright afternoon clouds',
        camera: 'medium',
      },
      {
        narration: 'Watchmen swapped brass horns for warm wool blankets.',
        duration: 2.8,
        location: 'bell_tower',
        time: 'dusk',
        chars: ['VILLAGER'],
        visual: 'Sleepy guard wrapped snugly inside a bright wool blanket leaning beside an untouched brass watch horn',
        camera: 'close',
      },
      {
        narration: 'Weeks passed without a single drill in town.',
        duration: 2.8,
        location: 'town_square',
        time: 'day',
        chars: ['VILLAGER'],
        visual: 'Wide sunlit empty training yard where wooden practice dummies lean overgrown with bright vines',
        camera: 'wide',
      },
      {
        narration: 'When crows shrieked outside, everyone simply smiled inside.',
        duration: 2.8,
        location: 'town_street',
        time: 'dusk',
        chars: ['VILLAGER'],
        visual: 'Crows circling boldly against an amber evening sky above warmly glowing peaceful windows',
        camera: 'medium',
      },
      {
        narration: 'One quiet night, boots crept across the trench.',
        duration: 2.8,
        location: 'outer_wall',
        time: 'night',
        chars: ['KING', 'GENERAL'],
        visual: 'Crisp high-contrast moonlit ridge where yellow-headed king leads quiet disciplined silhouettes toward the gate',
        camera: 'wide',
      },
      {
        narration: 'One lookout spotted torches and yanked the rope.',
        duration: 2.8,
        location: 'bell_tower',
        time: 'night',
        chars: ['VILLAGER'],
        visual: 'Shocked guard pulling hard on the braided tower rope as amber torchlight glows brightly through the arch',
        camera: 'close',
      },
      {
        narration: 'The heavy bronze clapper struck thick silent silk.',
        duration: 2.8,
        location: 'bell_tower',
        time: 'night',
        chars: ['VILLAGER'],
        visual: 'Dramatic bright close-up of the bronze bell clapper pressing silently into thick crimson silk padding',
        camera: 'close',
      },
      {
        narration: 'Down below, every house slept through the breach.',
        duration: 2.8,
        location: 'town_square',
        time: 'night',
        chars: ['KING', 'VILLAGER'],
        visual: 'Bright amber lanterns lighting silent peaceful streets as calm soldiers march unopposed past closed doors',
        camera: 'wide',
      },
      {
        narration: 'By sunrise, the banners changed without one shout.',
        duration: 2.8,
        location: 'town_square',
        time: 'dawn',
        chars: ['KING', 'VILLAGER'],
        visual: 'Emerald and gold banners rippling crisply in bright dawn air above bewildered waking citizens',
        camera: 'wide',
      },
      {
        narration: 'Comfort muted their warning better than iron rams.',
        duration: 2.8,
        location: 'bell_tower',
        time: 'dawn',
        chars: ['KING'],
        visual: 'Calm yellow-headed king holding the bright crimson silk ribbon beside the silent sunlit bronze bell',
        camera: 'close',
      },
      {
        narration: 'Peace feels wonderful until you forget how to wake up.',
        duration: 2.9,
        location: 'bell_tower',
        time: 'dusk',
        chars: ['VILLAGER'],
        visual: 'Golden sunset gleaming on the bronze bell wrapped neatly in a bright crimson ribbon',
        camera: 'medium',
      },
      {
        narration: 'Which warning did you quietly mute?',
        duration: 2.8,
        location: 'dawn_sky',
        time: 'dawn',
        chars: ['KING'],
        visual: 'Bright open sunrise shining squarely behind the silent tower archway in crisp contrast',
        camera: 'wide',
      },
    ],
  ),
];

export function countWordsInStory(story: Pick<UntoldStoryTemplate, 'scenes'>): number {
  return story.scenes
    .map((sc) => sc.narration)
    .join(' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean).length;
}

export function validateUntoldAutopilotStory(story: AutopilotStorySpec): AutopilotValidationReport {
  const scenes = story.scenes ?? [];
  const durationSec = Number(scenes.reduce((acc, sc) => acc + sc.duration, 0).toFixed(1));
  const wordCount = countWordsInStory(story);
  const firstScene = scenes[0];
  const lastScene = scenes[scenes.length - 1];
  const secondLastScene = scenes[scenes.length - 2];

  const avgCutOk = scenes.slice(1).every((sc) => sc.duration >= 2.0 && sc.duration <= 3.0);
  const uniqueNarrations = new Set(scenes.map((sc) => sc.narration.trim().toLowerCase()));
  const noRepeats = uniqueNarrations.size === scenes.length;
  const endsWithQuestion = Boolean(lastScene?.narration.trim().endsWith('?'));
  const hasShortLesson = Boolean(secondLastScene && secondLastScene.narration.split(/\s+/).length <= 16);
  const hookWords = firstScene?.narration.trim().split(/\s+/).length ?? 0;
  const brightPrompts = scenes.every((sc) =>
    sc.image_prompt.toLowerCase().includes('high contrast') && sc.image_prompt.toLowerCase().includes('no black borders'),
  );
  const captionOk =
    story.caption_style.font_size >= 68 &&
    story.caption_style.outline_w >= 6.0 &&
    story.caption_style.max_words >= 2 &&
    story.caption_style.max_words <= 4 &&
    story.caption_style.active_color.toUpperCase() === '#F4E34A';

  const checks: QualityCheckResult[] = [
    {
      id: 'duration',
      label: 'Lengte 50–60 seconden',
      passed: durationSec >= 50 && durationSec <= 60,
      detail: `${durationSec.toFixed(1)}s`,
    },
    {
      id: 'words',
      label: '140–160 Engelse woorden',
      passed: wordCount >= 140 && wordCount <= 160,
      detail: `${wordCount} woorden`,
    },
    {
      id: 'hook',
      label: 'Tegenstrijdige hook + kernbeeld 1',
      passed: Boolean(firstScene && hookWords >= 5 && hookWords <= 12 && firstScene.image_prompt.length > 60),
      detail: `${hookWords} woorden`,
    },
    {
      id: 'first_cut',
      label: 'Beweging & nieuw beeld binnen 2s',
      passed: Boolean(firstScene && firstScene.duration <= 2.0 && firstScene.motion === 'zoom_in'),
      detail: firstScene ? `beeld 1 = ${firstScene.duration.toFixed(1)}s (${firstScene.motion})` : 'ontbreekt',
    },
    {
      id: 'captions',
      label: 'Ondertitels groot, vet, 2–4w, actief geel',
      passed: captionOk,
      detail: `${story.caption_style.font_size}px · rand ${story.caption_style.outline_w}px · max ${story.caption_style.max_words}w`,
    },
    {
      id: 'resolution',
      label: 'Export 1080×1920 volbeeld zonder balken',
      passed: story.export_resolution === '1080x1920',
      detail: story.export_resolution,
    },
    {
      id: 'pacing_lighting',
      label: 'Wissel elke 2–3s + lichter & contrast',
      passed: avgCutOk && brightPrompts,
      detail: `${scenes.length} scènes`,
    },
    {
      id: 'no_repeats',
      label: 'Elk punt één keer (geen herhaling)',
      passed: noRepeats,
      detail: noRepeats ? 'uniek' : 'dubbele regels',
    },
    {
      id: 'ending',
      label: 'Einde: 1 korte les + 1 vraag',
      passed: endsWithQuestion && hasShortLesson,
      detail: endsWithQuestion ? 'OK' : 'mist slotvraag',
    },
  ];

  const passedCount = checks.filter((c) => c.passed).length;
  return {
    checks,
    passedCount,
    totalCount: checks.length,
    allPassed: passedCount === checks.length,
    wordCount,
    durationSec,
  };
}

export function pickNextAutopilotStory(
  usedTitles: string[],
  preferredId?: string,
): AutopilotStorySpec {
  if (preferredId) {
    const found = UNTOLD_AUTOPILOT_LIBRARY.find((item) => item.id === preferredId);
    if (found) return found;
  }
  const usedLower = new Set(usedTitles.map((t) => t.trim().toLowerCase()));
  const fresh = UNTOLD_AUTOPILOT_LIBRARY.find(
    (item) => !usedLower.has(item.title.trim().toLowerCase()),
  );
  if (fresh) return fresh;
  const fallbackIdx = usedTitles.length % UNTOLD_AUTOPILOT_LIBRARY.length;
  return UNTOLD_AUTOPILOT_LIBRARY[fallbackIdx];
}
