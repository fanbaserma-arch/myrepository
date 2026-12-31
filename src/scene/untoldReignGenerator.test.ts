import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { UNTOLD_AUTOPILOT_LIBRARY } from './untoldReignAutopilot';
import {
  AvoidIdeaSummary,
  computeLessonSignature,
  computePlotSignature,
  findMatchingDuplicateIdea,
  GeneratedScriptPayload,
  generateUntoldStoryPackage,
  isRoyalProtagonist,
  RawStoryIdea,
  ScoredStoryIdea,
  scoreAndRankIdeaBatch,
  UntoldLlmProvider,
  validateGeneratedStoryStrict,
} from './untoldReignGenerator';

interface ArchetypeSeed {
  protagonist: string;
  world: string;
  conflict: string;
  weapon: string;
  twist: string;
  lesson: string;
  question: string;
  titlePrefix: string;
  domainNoun: string;
  rivalNoun: string;
}

const ARCHETYPE_SEEDS: ArchetypeSeed[] = [
  {
    protagonist: 'Harbor Pilot',
    world: 'Salt-Marsh Estuary',
    conflict: 'Rival smuggling fleet dodged lantern patrols at midnight',
    weapon: 'Painted fake shoal buoys two fathoms shallower than real reefs',
    twist: 'Smugglers grounded their own hulls by trusting altered markers',
    lesson: 'Blindly copying shortcuts turns safety signals into traps.',
    question: 'Which map did you stop verifying?',
    titlePrefix: 'The Pilot Who Moved the Shoals',
    domainNoun: 'estuary',
    rivalNoun: 'smugglers',
  },
  {
    protagonist: 'Glassblower',
    world: 'Red-Cliff Guildhall',
    conflict: 'Syndicate taxed every furnace except crooked lenses',
    weapon: 'Ground convex workshop windows that magnified sunlight onto wax seals',
    twist: 'Tax collectors ruined their own ledgers while inspecting sunlit crates',
    lesson: 'Small distortions quietly rewrite who holds real leverage.',
    question: 'What flaw are you overlooking today?',
    titlePrefix: 'The Glassblower Who Bent Noon',
    domainNoun: 'furnace',
    rivalNoun: 'collectors',
  },
  {
    protagonist: 'Alpine Watchmaker',
    world: 'Frozen Trade Pass',
    conflict: 'Toll baron sped up border bells to fine delayed caravans',
    weapon: 'Adjusted guild pocket springs by four seconds each frosty dusk',
    twist: 'Caravans crossed on schedule while the baron fined his own couriers',
    lesson: 'Rigging the clock always exposes the hand holding the key.',
    question: 'Whose measure rules your timing?',
    titlePrefix: 'The Watchmaker Who Shifted Midnight',
    domainNoun: 'pass',
    rivalNoun: 'baron',
  },
  {
    protagonist: 'Cistern Counter',
    world: 'Desert Limestone Wells',
    conflict: 'Hoarder bribed sluice guards to drain public aqueducts dry',
    weapon: 'Added harmless desert chalk pebbles that stained stolen water slate-blue',
    twist: 'Hoarder poured tinted water across marble halls before visiting elders',
    lesson: 'Stolen abundance always stains the vessel pouring it.',
    question: 'Where does your supply trace back?',
    titlePrefix: 'The Water Counter Who Tinted Gold',
    domainNoun: 'cistern',
    rivalNoun: 'hoarder',
  },
  {
    protagonist: 'Blind Cartographer',
    world: 'Subterranean Slate Quarries',
    conflict: 'Overseers sealed lower shafts to trap competing miners inside',
    weapon: 'Carved raised acoustic notches along every limestone support beam',
    twist: 'Trapped crews tapped echoes straight out while overseers wandered lost',
    lesson: 'Attention sharpened by scarcity outlasts eyes spoiled by daylight.',
    question: 'What noise drowns your sharpest sense?',
    titlePrefix: 'The Cartographer Who Mapped Silence',
    domainNoun: 'quarry',
    rivalNoun: 'overseers',
  },
  {
    protagonist: 'Bridge Inspector',
    world: 'Canyon Rope Crossing',
    conflict: 'Timber contractor painted rotten cedar beams bright crimson',
    weapon: 'Replaced iron counterweight stones with balanced river oak buckets',
    twist: 'Only the contractor’s heaviest bullion wagon snapped the painted span',
    lesson: 'Fresh paint hides weakness only until real weight arrives.',
    question: 'What burden tests your foundation?',
    titlePrefix: 'The Inspector Who Weighed Paint',
    domainNoun: 'canyon',
    rivalNoun: 'contractor',
  },
  {
    protagonist: 'Spice Weighmaster',
    world: 'Floating River Bazaar',
    conflict: 'Fleet captain slipped damp gravel inside saffron sacks for profit',
    weapon: 'Set heated brass pans under scales before counting copper coins',
    twist: 'Steam hissed out of false sacks right before twenty docked barges',
    lesson: 'Quick weight shrinks fastest beneath honest heat.',
    question: 'What melts when scrutinized closely?',
    titlePrefix: 'The Weighmaster Who Heated Brass',
    domainNoun: 'bazaar',
    rivalNoun: 'captain',
  },
  {
    protagonist: 'Ink Maker',
    world: 'Mountain Paper Monastery',
    conflict: 'Forgers duplicated property deeds using stolen pine-soot bottles',
    weapon: 'Mixed walnut ash that faded pale whenever exposed to candle warmth',
    twist: 'Authentic charters glowed sharper while forged claims vanished over hearth embers',
    lesson: 'Truth deepens under warmth while counterfeit certainty fades.',
    question: 'What survives genuine heat?',
    titlePrefix: 'The Ink Maker Who Mixed Ash',
    domainNoun: 'scriptorium',
    rivalNoun: 'forgers',
  },
  {
    protagonist: 'Bell Founder',
    world: 'Coastal Storm Quarry',
    conflict: 'Port magistrate silenced fog bells to charge wreck salvage fees',
    weapon: 'Cast hollow copper whistles inside breakwater bollards along piers',
    twist: 'Rising gale winds blew warning notes louder without touching a single rope',
    lesson: 'Silencing warnings never stops the storm waiting outside.',
    question: 'Which alarm do you wish stayed quiet?',
    titlePrefix: 'The Founder Who Tuned Wind',
    domainNoun: 'harbor',
    rivalNoun: 'magistrate',
  },
  {
    protagonist: 'Glacier Guide',
    world: 'High Ice Caravan Trail',
    conflict: 'Merchant guild refused winter ropes to save twelve silver coins',
    weapon: 'Staked bright crimson linen flags along thawing crevasse lips',
    twist: 'Merchants chased bright cloth toward solid ice while smug cutters slid down',
    lesson: 'Frugal haste buys tomorrow’s rescue at tenfold cost.',
    question: 'What safeguard felt too expensive?',
    titlePrefix: 'The Guide Who Staked Linen',
    domainNoun: 'glacier',
    rivalNoun: 'merchants',
  },
  {
    protagonist: 'Potter',
    world: 'Kiln Terrace Village',
    conflict: 'Importer dumped cheap glazed bowls to bankrupt hillside artisans',
    weapon: 'Fired unglazed porous clay jugs stamped with local spring reeds',
    twist: 'Summer heat spoiled cider inside glossy imports while porous clay chilled drinks',
    lesson: 'Showy polish loses to quiet function when season turns harsh.',
    question: 'Where did gloss replace usefulness?',
    titlePrefix: 'The Potter Who Left Clay Raw',
    domainNoun: 'terrace',
    rivalNoun: 'importer',
  },
  {
    protagonist: 'Beekeeper',
    world: 'Terraced Clover Valley',
    conflict: 'Orchard landlord taxed honey jars after blossoming began',
    weapon: 'Relocated woven hives behind wild windbreaks three ridges uphill',
    twist: 'Orchard trees stayed blossomless until landlord begged bees back rent-free',
    lesson: 'Power forgets who quietly pollinates its harvest.',
    question: 'Whose unseen work keeps you thriving?',
    titlePrefix: 'The Beekeeper Who Moved Uphill',
    domainNoun: 'orchard',
    rivalNoun: 'landlord',
  },
  {
    protagonist: 'Salt Harvester',
    world: 'Tidal Evaporation Pans',
    conflict: 'Rail broker slashed crystal prices after harvest loans fell due',
    weapon: 'Flooded shallow brine dikes to harvest fine medicinal flakes instead',
    twist: 'Apothecaries bought entire winter yield before broker wagons even rolled in',
    lesson: 'Changing form beats begging a broken buyer.',
    question: 'What skill awaits a sharper market?',
    titlePrefix: 'The Harvester Who Changed Grain',
    domainNoun: 'saltpan',
    rivalNoun: 'broker',
  },
  {
    protagonist: 'Locksmith',
    world: 'Vaulted Guild Archive',
    conflict: 'Auditor demanded master keys to every citizen cellar door',
    weapon: 'Installed twin-pin cylinders locking shut whenever master blanks turned twice',
    twist: 'Auditor jammed every vault door simultaneously trying to raid unannounced',
    lesson: 'Excessive control often traps the hand turning the bolt.',
    question: 'What lock did suspicion seal on you?',
    titlePrefix: 'The Locksmith Who Reversed Pins',
    domainNoun: 'archive',
    rivalNoun: 'auditor',
  },
  {
    protagonist: 'Sign Painter',
    world: 'Foggy Canal Crossroads',
    conflict: 'Innkeeper bribed ferries to steer weary travelers into crooked alleys',
    weapon: 'Lettered arrows only legible when damp evening lanterns hit wet glass',
    twist: 'Daylight schemers saw blank timber while night travelers walked straight home',
    lesson: 'Integrity shines clearest during hours others hide inside.',
    question: 'Who guides your steps after dark?',
    titlePrefix: 'The Painter Who Used Dew',
    domainNoun: 'crossroads',
    rivalNoun: 'innkeeper',
  },
  {
    protagonist: 'Wool Dyer',
    world: 'Indigo Dye Vats',
    conflict: 'Rival cloth house copied scarlet thread using cheap bark stain',
    weapon: 'Wove single lemon-washed linen thread cleanly down every hem',
    twist: 'First rainstorm bled rival scarlet bolts while true indigo held sharp edges',
    lesson: 'Imitations unravel during the very storm they mocked.',
    question: 'What bleeds out under pressure?',
    titlePrefix: 'The Dyer Who Marked Hems',
    domainNoun: 'workshop',
    rivalNoun: 'clothiers',
  },
  {
    protagonist: 'Lighthouse Keeper',
    world: 'Basalt Cape Reef',
    conflict: 'Harbor syndicate cut lamp oil rations to favor private tugs',
    weapon: 'Polished angled brass mirrors catching distant moonrise beams cleanly',
    twist: 'Captains navigated crisp silver beams straight past syndicate tugboats',
    lesson: 'Focus multiplies even tiny surviving sparks of light.',
    question: 'Where do you waste clear energy?',
    titlePrefix: 'The Keeper Who Aimed Mirrors',
    domainNoun: 'headland',
    rivalNoun: 'syndicate',
  },
  {
    protagonist: 'Bookbinder',
    world: 'Rainy Harbor Library',
    conflict: 'Censor burned modern manuals but spared antique leather covers',
    weapon: 'Sewed practical navigation charts inside dull tax almanac spines',
    twist: 'Censors shelved every rebellious chart gently inside their own reading room',
    lesson: 'True survival travels wearing boring humble covers.',
    question: 'What wisdom hides behind plain packaging?',
    titlePrefix: 'The Binder Who Hid Charts',
    domainNoun: 'library',
    rivalNoun: 'censor',
  },
  {
    protagonist: 'Shepherd',
    world: 'Misty Chalk Downs',
    conflict: 'Fencing bailiff enclosed common grazing slopes overnight with stakes',
    weapon: 'Led nimble mountain goats along steep stone ledges nobody fenced',
    twist: 'Grass grew shoulder-high across enclosed pastures until wind tore fences loose',
    lesson: 'Stubborn walls collapse when life refuses their narrow lane.',
    question: 'Where can agility outgrow barriers?',
    titlePrefix: 'The Shepherd Who Climbed Chalk',
    domainNoun: 'downs',
    rivalNoun: 'bailiff',
  },
  {
    protagonist: 'Grain Miller',
    world: 'Windward Chalk Mill',
    conflict: 'Grain syndicate stockpiled flour awaiting winter panic prices',
    weapon: 'Ground roasted barley husk rations free outside river mill doors',
    twist: 'Households learned fresh stone baking while syndicate flour sprouted moths',
    lesson: 'Hoarded power spoils while shared craft keeps feeding everyone.',
    question: 'What shrinks fastest when hoarded tightly?',
    titlePrefix: 'The Miller Who Ground Free',
    domainNoun: 'windmills',
    rivalNoun: 'syndicate',
  },
  {
    protagonist: 'Lens Grinder',
    world: 'Hilltop Brass Observatory',
    conflict: 'Astrologer sold fake comet omens to panic farmers into cheap sales',
    weapon: 'Mounted open brass spyglasses right beside public market fountains',
    twist: 'Villagers counted harmless ice tails themselves and laughed omen fees away',
    lesson: 'Shared clarity destroys fear faster than any decree.',
    question: 'What fear vanishes once examined closer?',
    titlePrefix: 'The Grinder Who Opened Brass',
    domainNoun: 'observatory',
    rivalNoun: 'astrologer',
  },
  {
    protagonist: 'Violin Luthier',
    world: 'Cedar Timber Valley',
    conflict: 'Patron demanded gilded maple shells despite muted dull tone',
    weapon: 'Carved thin split spruce bellies hidden underneath plain charcoal varnish',
    twist: 'Silent stage halls echoed only plain spruce during blind winter trials',
    lesson: 'Hollow ornament loses inside any room built for listening.',
    question: 'What ornament mutes your true voice?',
    titlePrefix: 'The Luthier Who Varnished Plain',
    domainNoun: 'hall',
    rivalNoun: 'patron',
  },
];

function makeRawIdeaFromSeed(seed: ArchetypeSeed, variantIdx: number, scoreBoost: number): RawStoryIdea {
  return {
    title: `${seed.titlePrefix} #${variantIdx + 1}`,
    protagonist: seed.protagonist,
    world: seed.world,
    conflict: `${seed.conflict} across ${seed.domainNoun}`,
    weapon_or_trick: seed.weapon,
    twist: seed.twist,
    lesson: seed.lesson,
    hook: `A ${seed.protagonist.toLowerCase()} beat the ${seed.rivalNoun} with craft.`,
    plot_summary: `${seed.protagonist} faced ${seed.conflict}; ${seed.weapon}; ${seed.twist}.`,
    explanation: `Sterke openingshook uit de ${seed.world}, scherpe wending en een heldere les over ${seed.domainNoun}.`,
    scores: {
      curiosity_first_line: Math.min(10, 7.5 + scoreBoost),
      surprising_twist: Math.min(10, 7.4 + scoreBoost),
      instant_clarity: Math.min(10, 7.8 + scoreBoost),
      relatable_lesson: Math.min(10, 7.6 + scoreBoost),
    },
  };
}

function buildValidScriptFromWinner(winner: ScoredStoryIdea, seed: ArchetypeSeed): GeneratedScriptPayload {
  // Construct 19 scenes carefully landing in 143..156 words and 50..60 seconds
  const hookWords = winner.hook.trim().split(/\s+/).filter(Boolean).slice(0, 8).join(' ');
  const middleBeats = [
    `Strong rivals ruled the entire ${seed.domainNoun} easily.`,
    `Every challenger before failed outside stone walls.`,
    `Quietly, the clever ${seed.protagonist.toLowerCase()} studied daily habits.`,
    `Weeks passed while proud locals mocked silent craft.`,
    `Behind shutters, careful patience replaced noisy empty threats.`,
    `One bright dawn brought one modest hidden tool.`,
    `Suspicious captains sliced crates hunting sharp hidden blades.`,
    `Finding nothing dangerous, smug ${seed.rivalNoun} waved past.`,
    `Soon hurried routines bent around easy warm convenience.`,
    `Watchmen stopped checking iron locks once everything felt safe.`,
    `Seasons rolled smoothly inside lazy predictable comfort.`,
    `Sharp fighting instincts dulled right beneath steady applause.`,
    `Finally, sharp frost arrived and tested neglected beams.`,
    `Without hesitation, ${seed.twist.toLowerCase().split(/\s+/).slice(0, 8).join(' ')}.`,
    `Proud ${seed.rivalNoun} froze silent while quiet skill won.`,
    `Easy habits always crumble once true pressure returns.`,
  ];

  const scenes: GeneratedScriptPayload['scenes'] = [
    {
      narration: hookWords.endsWith('.') ? hookWords : `${hookWords}.`,
      duration: 1.8,
      location: `${seed.domainNoun}_gate`,
      time_of_day: 'dawn',
      characters: ['PROTAGONIST', 'RIVAL'],
      visual: `Bright sunrise dramatic wide shot of ${seed.protagonist} revealing ${seed.weapon} outside ${seed.world}`,
      camera: 'wide',
    },
    ...middleBeats.map((line, i) => ({
      narration: line,
      duration: 2.7,
      location: `${seed.domainNoun}_scene_${i + 2}`,
      time_of_day: (i % 2 === 0 ? 'day' : 'dusk') as 'day' | 'dusk',
      characters: [i % 2 === 0 ? 'PROTAGONIST' : 'RIVAL'],
      visual: `Crisp cel-shaded high-contrast frame depicting ${seed.protagonist} and ${seed.rivalNoun} during ${seed.domainNoun} turning point step ${i + 2}`,
      camera: (i % 3 === 0 ? 'close' : 'medium') as 'close' | 'medium',
    })),
    {
      narration: seed.lesson,
      duration: 2.9,
      location: `${seed.domainNoun}_lesson`,
      time_of_day: 'dusk',
      characters: ['PROTAGONIST'],
      visual: `Bright warm lantern spotlighting symbolic artifact from ${seed.weapon} inside ${seed.world}`,
      camera: 'close',
    },
    {
      narration: seed.question,
      duration: 2.6,
      location: `${seed.domainNoun}_dawn`,
      time_of_day: 'dawn',
      characters: ['PROTAGONIST'],
      visual: `Luminous golden sunrise across ${seed.world} framing the calm ${seed.protagonist} silhouette`,
      camera: 'wide',
    },
  ];

  return {
    character_roles: {
      PROTAGONIST: `flat bright-yellow circular head, tiny black dot eyes, no nose, no ears, practical ${seed.protagonist.toLowerCase()} cloak`,
      RIVAL: `flat pale-white circular head, tiny black dot eyes, simple line mouth, no nose, dark ${seed.rivalNoun} tunic`,
    },
    scenes,
  };
}

const ALT_SUBJECTS = [
  'amber', 'anchors', 'apricots', 'barometers', 'bellows', 'bobbins', 'buckets', 'cables', 'calipers', 'camels',
  'canoes', 'carriages', 'chalk', 'chisels', 'cinnamon', 'claviers', 'compacts', 'cork', 'cradles', 'crowbars',
  'crystals', 'daisies', 'dampers', 'derricks', 'dials', 'dominoes', 'dredgers', 'earrings', 'elixirs', 'emeralds',
  'engines', 'envelopes', 'eyeglass', 'falcons', 'feathers', 'fenders', 'ferries', 'flannels', 'flasks', 'flutes',
  'foils', 'fountains', 'funnels', 'furnaces', 'galleys', 'garlands', 'gaskets', 'gauges', 'gazebos', 'ginger',
  'girders', 'goblets', 'gondolas', 'granaries', 'grapnels', 'griddles', 'hammers', 'hampers', 'harpoons', 'harrows',
  'hatches', 'hazelnuts', 'hedges', 'helmets', 'hinges', 'hoists', 'holsters', 'hourglasses', 'icebergs', 'icicles',
  'incense', 'inkwells', 'ivory', 'jackets', 'jasper', 'javelins', 'joinery', 'juniper', 'kettles', 'keyrings',
  'knapsacks', 'ladders', 'ladles', 'lanterns', 'latches', 'lathes', 'lavender', 'ledgers', 'levees', 'levers',
  'lichen', 'lifeboats', 'lobsters', 'lockets', 'looms', 'magnets', 'mallets', 'mantels', 'marbles', 'meadows',
  'medals', 'meridian', 'millstones', 'minarets', 'mirages', 'mittens', 'monoliths', 'mosaics', 'mufflers', 'mulberries',
  'mustard', 'needles', 'nets', 'nickels', 'nutmeg', 'obelisks', 'ochre', 'olives', 'onions', 'opals',
  'orchids', 'organs', 'osprey', 'otters', 'outriggers', 'ovens', 'owls', 'oysters', 'paddles', 'padlocks',
  'pagodas', 'pallets', 'parchment', 'parsley', 'pavements', 'peaches', 'pebbles', 'pedals', 'pelicans', 'pendulums',
  'peppers', 'pergolas', 'pewter', 'pickaxes', 'pigeons', 'pillars', 'pincers', 'pistons', 'pitchers', 'planters',
  'plasters', 'platters', 'plummets', 'pockets', 'pontoons', 'poplars', 'porcelain', 'porters', 'pottery', 'pouches',
  'prisms', 'pulleys', 'pumice', 'pumps', 'pylons', 'quails', 'quartz', 'quivers', 'radishes', 'rafters',
];

const ALT_OUTCOMES = [
  'storms', 'crowds', 'winter', 'drought', 'floods', 'distance', 'greed', 'rumor', 'hunger', 'silence',
  'darkness', 'thunder', 'panic', 'delays', 'glare', 'envy', 'fatigue', 'clutter', 'rivalry', 'frost',
  'gravity', 'friction', 'entropy', 'haste', 'pride', 'illusions', 'debts', 'scarcity', 'doubts', 'drift',
];

const ALT_TRADES = [
  'Cobbler', 'Thatcher', 'Ferryman', 'Cooper', 'Tanner', 'Saddler', 'Chandler', 'Cartwright', 'Weaver',
  'Apothecary', 'Surveyor', 'Smelter', 'Dredger', 'Fletcher', 'Brazier', 'Shipwright', 'Mason', 'Tinker', 'Clocksmith',
];
const ALT_RIVALS = [
  'syndicates', 'magistrates', 'overseers', 'monopolists', 'tollkeepers', 'speculators', 'collectors', 'brokers', 'wardens', 'commanders', 'councilors',
];
const ALT_CONFLICTS = [
  'blocked deliveries', 'rigged balances', 'hoarded rations', 'flooded quarries', 'burned records',
  'jammed sluices', 'taxed lanterns', 'halted ferries', 'muted sirens', 'locked granaries',
  'cut cables', 'dumped chalk', 'poisoned wells', 'forged permits', 'fenced pastures',
  'drained cisterns', 'seized anchors', 'bribed pilots', 'stole gauges',
];
const ALT_ACTIONS = [
  'etched', 'submerged', 'calibrated', 'braided', 'distilled', 'welded', 'chalked', 'tethered', 'carved', 'tinted',
  'salted', 'hinged', 'leveled', 'filtered', 'baked', 'cast', 'mirrored', 'woven', 'polished', 'anchored',
];
const ALT_LESSONS_ADJ = [
  'diligent', 'patient', 'vigilant', 'humble', 'inventive', 'honest', 'steady', 'curious', 'prudent', 'frugal', 'resilient', 'observant', 'quiet',
];
const ALT_LESSONS_VERB = [
  'outlasts', 'exposes', 'outweighs', 'disarms', 'outsmarts', 'stabilizes', 'illuminates', 'anchors', 'rescues', 'strengthens', 'defeats',
];
const ALT_LESSONS_FAIL = [
  'reckless greed', 'hollow boasting', 'complacent routine', 'flashy arrogance', 'hasty shortcuts', 'jealous hoarding', 'blind obedience', 'noisy spectacle', 'fragile vanity',
];

function makeFreshRunnerUpIdea(run: number, slot: number): RawStoryIdea {
  const idx = run * 9 + slot;
  const s1 = ALT_SUBJECTS[idx % ALT_SUBJECTS.length];
  const s2 = ALT_SUBJECTS[(idx + 37) % ALT_SUBJECTS.length];
  const s3 = ALT_SUBJECTS[(idx + 73) % ALT_SUBJECTS.length];
  const s4 = ALT_SUBJECTS[(idx + 113) % ALT_SUBJECTS.length];
  const s5 = ALT_SUBJECTS[(idx + 149) % ALT_SUBJECTS.length];

  const trade = ALT_TRADES[(run + slot) % ALT_TRADES.length];
  const rival = ALT_RIVALS[(run * 3 + slot) % ALT_RIVALS.length];
  const conflictVerb = ALT_CONFLICTS[(run * 5 + slot) % ALT_CONFLICTS.length];
  const actionVerb = ALT_ACTIONS[(run * 7 + slot) % ALT_ACTIONS.length];
  const outcome = ALT_OUTCOMES[(run * 11 + slot) % ALT_OUTCOMES.length];

  const lAdj = ALT_LESSONS_ADJ[(run * 2 + slot) % ALT_LESSONS_ADJ.length];
  const lVerb = ALT_LESSONS_VERB[(run * 3 + slot * 2) % ALT_LESSONS_VERB.length];
  const lFail = ALT_LESSONS_FAIL[(run * 5 + slot * 3) % ALT_LESSONS_FAIL.length];

  return {
    title: `The ${trade} of ${s1} (${run}-${slot})`,
    protagonist: `${trade} crafting ${s1}`,
    world: `${s2} district`,
    conflict: `${rival} ${conflictVerb} targeting ${s1} and ${s2}`,
    weapon_or_trick: `${actionVerb} hidden ${s3} inside ${s4}`,
    twist: `${rival} panicked over ${s5} as ${s3} flipped ${outcome}`,
    lesson: `${lAdj} ${s1} ${lVerb} ${lFail} during ${s5}.`,
    hook: `A ${trade.toLowerCase()} beat ${rival} using ${s1}.`,
    plot_summary: `${trade} ${actionVerb} ${s3} into ${s4} while ${rival} ${conflictVerb} over ${s1} and ${s2} until ${s5} settled ${outcome}.`,
    explanation: `Origineel alternatief #${slot} rond ${s1}, ${s3} en ${s5}.`,
    scores: {
      curiosity_first_line: Number((7.8 - slot * 0.1).toFixed(1)),
      surprising_twist: Number((7.7 - slot * 0.1).toFixed(1)),
      instant_clarity: Number((7.9 - slot * 0.1).toFixed(1)),
      relatable_lesson: Number((7.6 - slot * 0.1).toFixed(1)),
    },
  };
}

test('20 consecutive generator runs produce 20 distinct plots and 20 distinct lessons without repeating or touching old library', async () => {
  const usedAvoidList: AvoidIdeaSummary[] = [];
  const winningPlots = new Set<string>();
  const winningLessons = new Set<string>();
  const nonRoyalCount = { count: 0 };

  for (let run = 0; run < 20; run++) {
    const primarySeed = ARCHETYPE_SEEDS[run];
    const seedByTitle = new Map<string, ArchetypeSeed>();

    const provider: UntoldLlmProvider = {
      model: 'gemini-helium',
      async generateTenIdeas() {
        const batch: RawStoryIdea[] = [];
        // Candidate 0: sneaky duplicate of an earlier run (different title, identical plot & lesson!)
        if (run > 0) {
          const prevSeed = ARCHETYPE_SEEDS[run - 1];
          const cloneIdea = makeRawIdeaFromSeed(prevSeed, run * 100 + 99, 2.4);
          cloneIdea.title = `Brand New Title Clone Run ${run}`;
          batch.push(cloneIdea);
        } else {
          // Candidate 0 in run 0: sneak in a clone of the old bread story with a new title
          batch.push({
            title: 'The Baker Who Starved Defenders With Free Rolls',
            protagonist: 'Baker',
            world: 'Stone Fortress',
            conflict: 'Every army broke against their stone wall',
            weapon_or_trick: 'Baked fresh free warm loaves and rolled bread wagons to their gate',
            twist: 'Hungry walls fought hard, comfortable citizens surrendered their keys for one meal',
            lesson: 'Nothing is more expensive than what makes you stop trying.',
            hook: 'A baker conquered a fortress with free bread.',
            plot_summary: 'Free warm bread carts weakened fortress guards until comfortable citizens surrendered their keys.',
            explanation: 'Hoogste score maar duplicaat van de bekende broodfabel.',
            scores: { curiosity_first_line: 10, surprising_twist: 10, instant_clarity: 10, relatable_lesson: 10 },
          });
        }

        const primaryIdea = makeRawIdeaFromSeed(primarySeed, run * 10, 1.9);
        seedByTitle.set(primaryIdea.title, primarySeed);
        batch.push(primaryIdea);

        for (let slot = 1; slot < 9; slot++) {
          batch.push(makeFreshRunnerUpIdea(run, slot));
        }
        return batch;
      },
      async expandWinnerToScript(winner) {
        const seed = seedByTitle.get(winner.title) ?? primarySeed;
        return buildValidScriptFromWinner(winner, seed);
      },
    };

    const pkg = await generateUntoldStoryPackage(provider, usedAvoidList, { batchId: `batch-run-${run}` });
    const { report, strictErrors } = validateGeneratedStoryStrict(pkg.story);

    assert.equal(strictErrors.length, 0, `Run ${run} strict errors: ${strictErrors.join('; ')}`);
    assert.equal(report.allPassed, true, `Run ${run} validation failed`);
    assert.ok(report.wordCount >= 140 && report.wordCount <= 160, `Run ${run} words: ${report.wordCount}`);
    assert.ok(report.durationSec >= 50 && report.durationSec <= 60, `Run ${run} sec: ${report.durationSec}`);
    assert.equal(pkg.allIdeas.length, 10, `Run ${run} must return all 10 scored ideas`);
    assert.ok(pkg.top3.length >= 1, `Run ${run} must return Top 3 ideas with explanations`);

    // Verify sneaky clone was rejected as duplicate even with different title & score 10/10
    const dupRejected = pkg.allIdeas.filter((i) => i.status === 'duplicate_rejected');
    assert.ok(dupRejected.length >= 1, `Run ${run} should mark sneaky renamed clone as duplicate_rejected`);

    const winner = pkg.allIdeas.find((i) => i.is_selected)!;
    assert.ok(winner, `Run ${run} must have 1 winner`);
    assert.equal(pkg.allIdeas.filter((i) => i.is_selected).length, 1);

    assert.equal(winningPlots.has(winner.plot_signature), false, `Duplicate winning plot on run ${run}`);
    assert.equal(winningLessons.has(winner.lesson_signature), false, `Duplicate winning lesson on run ${run}`);
    winningPlots.add(winner.plot_signature);
    winningLessons.add(winner.lesson_signature);

    if (!isRoyalProtagonist(winner.protagonist)) {
      nonRoyalCount.count += 1;
    }

    // Persist ALL 10 ideas (just like Supabase) into avoid list for subsequent runs
    for (const storedIdea of pkg.allIdeas) {
      usedAvoidList.push({
        title: storedIdea.title,
        lesson: storedIdea.lesson,
        conflict: storedIdea.conflict,
        weapon_or_trick: storedIdea.weapon_or_trick,
        twist: storedIdea.twist,
        plot_summary: storedIdea.plot_summary,
        plot_signature: storedIdea.plot_signature,
        lesson_signature: storedIdea.lesson_signature,
      });
    }
  }

  assert.equal(winningPlots.size, 20);
  assert.equal(winningLessons.size, 20);
  assert.ok(nonRoyalCount.count >= 16, `Expected diverse non-royal protagonists, got ${nonRoyalCount.count}/20`);
});

test('duplicate plot or lesson is rejected even when title and protagonist change', () => {
  const existing: AvoidIdeaSummary[] = [
    {
      title: 'The Pilot Who Moved the Shoals',
      lesson: 'Blindly copying shortcuts turns safety signals into traps.',
      conflict: 'Rival fleet dodged harbor lantern patrols at midnight',
      weapon_or_trick: 'Moved marker buoys to shallower limestone reefs',
      twist: 'Rival hulls ran aground trusting altered markers',
      plot_summary: 'Harbor pilot shifted buoys onto shallow reefs so smugglers grounded their hulls.',
    },
  ];

  const renamedSameLesson: RawStoryIdea = {
    title: 'Totally Unrelated Desert Title',
    protagonist: 'Camel Driver',
    world: 'Copper Dunes',
    conflict: 'Caravan raiders raced across uncharted dunes',
    weapon_or_trick: 'Placed mirrors along false canyon openings',
    twist: 'Raiders trapped themselves inside dry ravines',
    lesson: 'Blindly copying shortcuts turns safety signals into traps.',
    hook: 'A driver stopped raiders using dry sand.',
    plot_summary: 'Driver reflected dawn light to lure raiders inside a blind canyon.',
    explanation: 'Kopie van eerdere les.',
    scores: { curiosity_first_line: 9, surprising_twist: 9, instant_clarity: 9, relatable_lesson: 9 },
  };

  const matchLesson = findMatchingDuplicateIdea(renamedSameLesson, existing);
  assert.equal(matchLesson.isDuplicate, true);

  const renamedSamePlotDifferentLesson: RawStoryIdea = {
    title: 'Ocean Signal Trick With Brand New Name',
    protagonist: 'Tidal Diver',
    world: 'Coral Bay',
    conflict: 'Rival fleet dodged harbor lantern patrols at midnight',
    weapon_or_trick: 'Moved marker buoys to shallower limestone reefs',
    twist: 'Rival hulls ran aground trusting altered markers',
    lesson: 'Fresh moral sentence never seen before anywhere.',
    hook: 'One diver sank warships using empty cork.',
    plot_summary: 'Shifted marker buoys over shallow reefs so rival hulls ran aground trusting altered signals.',
    explanation: 'Kopie van eerder kernplot.',
    scores: { curiosity_first_line: 9, surprising_twist: 9, instant_clarity: 9, relatable_lesson: 9 },
  };

  const matchPlot = findMatchingDuplicateIdea(renamedSamePlotDifferentLesson, existing);
  assert.equal(matchPlot.isDuplicate, true);

  const ranked = scoreAndRankIdeaBatch([renamedSameLesson, renamedSamePlotDifferentLesson], existing, 'dup-batch');
  assert.equal(ranked.winner, null);
  assert.equal(ranked.rejectedDuplicatesCount, 2);
  assert.equal(computeLessonSignature(renamedSameLesson.lesson), computeLessonSignature(existing[0].lesson));
  assert.match(matchPlot.reason ?? '', /plot/i);
  assert.notEqual(computePlotSignature(renamedSamePlotDifferentLesson), '');
});

test('API errors reject loudly and never fall back silently to old 4-story library', async () => {
  const failingProvider: UntoldLlmProvider = {
    model: 'gemini-helium',
    async generateTenIdeas() {
      throw new Error('GEMINI_API_KEY ontbreekt op de server.');
    },
    async expandWinnerToScript() {
      throw new Error('Should never run when idea generation fails');
    },
  };

  await assert.rejects(
    () => generateUntoldStoryPackage(failingProvider, []),
    /GEMINI_API_KEY ontbreekt/,
  );

  // Also assert UntoldReignView does not import pickNextAutopilotStory or UNTOLD_AUTOPILOT_LIBRARY
  const viewPath = path.resolve(process.cwd(), 'src/components/UntoldReignView.tsx');
  const viewSource = fs.readFileSync(viewPath, 'utf8');
  assert.equal(viewSource.includes('pickNextAutopilotStory'), false);
  assert.equal(viewSource.includes('UNTOLD_AUTOPILOT_LIBRARY'), false);
  assert.ok(UNTOLD_AUTOPILOT_LIBRARY.length === 4);
});
