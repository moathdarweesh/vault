// ==========================================================================
// Gym Tracker - Storage Layer
// Persists everything to localStorage under a single key.
// ==========================================================================

const STORAGE_KEY = VAULT_KEYS.store;   // registry: js/cloud.js
// The blob's SHAPE version, stamped on every blob. Bump it whenever a stored
// shape changes meaning: a build that loads a blob stamped HIGHER than its own
// keeps every field it does not know (loadState normalises, never rebuilds) and
// refuses to push it — see DB.schemaTooNew — so a stale tab can never write an
// older reading of the data over a newer one. Never lowered on load.
const SCHEMA_VERSION = 1;
const ENTITY_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

function entityIdSafe(value) {
  return typeof value === 'string' && ENTITY_ID_RE.test(value);
}

// Image slugs reference the free-exercise-db on GitHub.
// URL pattern: https://raw.githubusercontent.com/yuhonas/free-exercise-db/main/exercises/{slug}/0.jpg
const SEED_EXERCISES = [
  // The big three
  { name: 'Squat', category: 'Legs', imageSlug: 'Barbell_Squat' },
  { name: 'Bench Press', category: 'Chest', imageSlug: 'Barbell_Bench_Press_-_Medium_Grip' },
  { name: 'Deadlift', category: 'Back', imageSlug: 'Barbell_Deadlift' },

  // Chest
  { name: 'Incline Bench Press', category: 'Chest', imageSlug: 'Barbell_Incline_Bench_Press_-_Medium_Grip' },
  { name: 'Dumbbell Press', category: 'Chest', imageSlug: 'Dumbbell_Bench_Press' },
  { name: 'Dumbbell Fly', category: 'Chest', imageSlug: 'Dumbbell_Flyes' },
  { name: 'Push Up', category: 'Chest', imageSlug: 'Pushups' },

  // Back
  { name: 'Barbell Row', category: 'Back', imageSlug: 'Bent_Over_Barbell_Row' },
  { name: 'Pull Up', category: 'Back', imageSlug: 'Pullups' },
  { name: 'Dumbbell Row', category: 'Back', imageSlug: 'One-Arm_Dumbbell_Row' },

  // Legs
  { name: 'Front Squat', category: 'Legs', imageSlug: 'Front_Barbell_Squat' },
  { name: 'Romanian Deadlift', category: 'Legs', imageSlug: 'Romanian_Deadlift' },
  { name: 'Lunges', category: 'Legs', imageSlug: 'Dumbbell_Lunges' },
  { name: 'Calf Raise', category: 'Legs', imageSlug: 'Standing_Barbell_Calf_Raise' },

  // Shoulders
  { name: 'Overhead Press', category: 'Shoulders', imageSlug: 'Standing_Military_Press' },
  { name: 'Lateral Raise', category: 'Shoulders', imageSlug: 'Side_Lateral_Raise' },
  { name: 'Front Raise', category: 'Shoulders', imageSlug: 'Front_Dumbbell_Raise' },
  { name: 'Rear Delt Fly', category: 'Shoulders', imageSlug: 'Bent_Over_Low-Pulley_Side_Lateral' },
  { name: 'Shrugs', category: 'Shoulders', imageSlug: 'Barbell_Shrug' },

  // Arms
  { name: 'Barbell Curl', category: 'Arms', imageSlug: 'Barbell_Curl' },
  { name: 'EZ Bar Curl', category: 'Arms', imageSlug: 'EZ-Bar_Curl' },
  { name: 'Dumbbell Curl', category: 'Arms', imageSlug: 'Dumbbell_Bicep_Curl' },
  { name: 'Incline Dumbbell Curl', category: 'Arms', imageSlug: 'Incline_Dumbbell_Curl' },
  { name: 'Hammer Curl', category: 'Arms', imageSlug: 'Hammer_Curls' },
  { name: 'Concentration Curl', category: 'Arms', imageSlug: 'Concentration_Curls' },
  { name: 'Spider Curl', category: 'Arms', imageSlug: 'Spider_Curl' },
  { name: 'Reverse Curl', category: 'Arms', imageSlug: 'Reverse_Barbell_Curl' },
  { name: 'Chin-Up', category: 'Arms', imageSlug: 'Chin-Up' },
  { name: 'Tricep Pushdown', category: 'Arms', imageSlug: 'Triceps_Pushdown' },
  { name: 'Tricep Extension', category: 'Arms', imageSlug: 'Standing_Dumbbell_Triceps_Extension' },
  { name: 'Dips', category: 'Arms', imageSlug: 'Dips_-_Triceps_Version' },

  // Core
  { name: 'Plank', category: 'Core', imageSlug: 'Plank' },
  { name: 'Crunches', category: 'Core', imageSlug: 'Crunches' },
  { name: 'Leg Raise', category: 'Core', imageSlug: 'Hanging_Leg_Raise' },
  { name: 'Russian Twist', category: 'Core', imageSlug: 'Russian_Twist' },

  // Machines live in MACHINE_SEED below (each with a clean blueprint + photo).
];

// Exercise photos are BUNDLED inside the app under assets/ex/<slug>.jpg, so the
// library renders from our own origin — no dependency on the external image host,
// and the browser caches them for offline use. Any slug that isn't bundled (e.g.
// an admin-catalog extra added later) still falls back to the remote source so it
// isn't left blank. BUNDLED_EX_SLUGS is derived from the seed catalogs below.
const EXERCISE_IMAGE_LOCAL = 'assets/ex';
const EXERCISE_IMAGE_REMOTE = 'https://raw.githubusercontent.com/yuhonas/free-exercise-db/main/exercises';

function exerciseImageUrl(imageSlug) {
  // A slug is an identifier, and it is validated as one. It lands inside
  // style="background-image:url('…')" at three sites, where escapeHtml() is
  // no defence: the HTML parser decodes &#39; back to a quote BEFORE the CSS
  // parser reads the attribute (measured: `a'); position:fixed; …` injected a
  // full-screen overlay). The blob is untrusted — a backup, a cloud pull.
  if (!imageSlug || !/^[A-Za-z0-9_.-]+$/.test(String(imageSlug))) return '';
  if (BUNDLED_EX_SLUGS.has(imageSlug)) return `${EXERCISE_IMAGE_LOCAL}/${imageSlug}.jpg`;
  return `${EXERCISE_IMAGE_REMOTE}/${imageSlug}/0.jpg`;
}

// ==========================================================================
// Machine illustrations — clean SVG silhouettes of gym machines (no people)
// Used for exercises whose `machineType` field is set. Returns a data URI
// that can be used as a CSS background-image.
// ==========================================================================
// The last two colours in the app from the retired teal era: a navy plate with a
// #2dd4bf line, on the most-repeated surface in the product (every exercise card
// in the grid). Re-cut to the identity — a warm near-black plate from the surface
// ramp, and a warm neutral line at 5.49:1 on it. Deliberately NOT the accent: a
// whole grid of orange blueprints is the "accent as wallpaper" failure the v210
// pass removed. These are computed at render time, so changing them here repaints
// every card immediately; nothing is cached.
const MACHINE_SVG_BG = '#140f0a';
const MACHINE_SVG_STROKE = '#948878';

function machineSvgFor(type) {
  const bg = MACHINE_SVG_BG;
  const s = MACHINE_SVG_STROKE;
  const head = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 240 180' preserveAspectRatio='xMidYMid slice'><rect width='240' height='180' fill='${bg}'/><g stroke='${s}' stroke-width='3' fill='none' stroke-linecap='round' stroke-linejoin='round'>`;
  const tail = `</g></svg>`;

  // Each shape: stylized blueprint of the machine. Distinct silhouettes per type.
  const shapes = {
    chest_press:
      // Bench (back + seat), pivoting arms with handles, weight stack on right
      `<path d='M70 130 L70 70 L100 60'/><path d='M40 130 L120 130 L120 150 L40 150 Z'/><circle cx='100' cy='75' r='4'/><line x1='100' y1='75' x2='160' y2='55'/><circle cx='160' cy='55' r='6'/><line x1='100' y1='75' x2='160' y2='95'/><circle cx='160' cy='95' r='6'/><rect x='190' y='55' width='30' height='110'/><line x1='190' y1='80' x2='220' y2='80'/><line x1='190' y1='110' x2='220' y2='110'/><line x1='190' y1='140' x2='220' y2='140'/>`,

    pec_deck:
      // Vertical seat with two pads pivoting forward (front view)
      `<line x1='120' y1='40' x2='120' y2='130'/><path d='M100 130 L140 130 L140 150 L100 150 Z'/><circle cx='120' cy='80' r='4'/><line x1='120' y1='80' x2='65' y2='65'/><rect x='40' y='50' width='10' height='35' fill='${s}'/><line x1='120' y1='80' x2='175' y2='65'/><rect x='190' y='50' width='10' height='35' fill='${s}'/><line x1='75' y1='160' x2='165' y2='160'/>`,

    shoulder_press:
      // Vertical seat with handles overhead
      `<path d='M100 150 L100 90 L80 80'/><path d='M70 150 L130 150 L130 170 L70 170 Z'/><circle cx='100' cy='90' r='4'/><line x1='100' y1='90' x2='90' y2='40'/><circle cx='90' cy='40' r='5'/><line x1='100' y1='90' x2='130' y2='40'/><circle cx='130' cy='40' r='5'/><rect x='180' y='50' width='28' height='110'/><line x1='180' y1='75' x2='208' y2='75'/><line x1='180' y1='100' x2='208' y2='100'/><line x1='180' y1='125' x2='208' y2='125'/><line x1='180' y1='150' x2='208' y2='150'/>`,

    lateral_raise:
      // Seat with pads on swivels going up-out (deltoid raise)
      `<path d='M100 130 L100 70'/><path d='M80 130 L130 130 L130 155 L80 155 Z'/><circle cx='100' cy='80' r='4'/><line x1='100' y1='80' x2='55' y2='40'/><line x1='40' y1='32' x2='60' y2='40' stroke-width='5'/><line x1='100' y1='80' x2='150' y2='40'/><line x1='145' y1='32' x2='165' y2='40' stroke-width='5'/><rect x='180' y='60' width='28' height='100'/><line x1='180' y1='85' x2='208' y2='85'/><line x1='180' y1='115' x2='208' y2='115'/><line x1='180' y1='145' x2='208' y2='145'/>`,

    rear_delt_fly:
      // Seat with chest pad, arms extending behind (reverse fly machine)
      `<line x1='120' y1='40' x2='120' y2='130'/><path d='M100 130 L140 130 L140 150 L100 150 Z'/><line x1='100' y1='80' x2='130' y2='80' stroke-width='5'/><circle cx='120' cy='80' r='4'/><line x1='120' y1='80' x2='180' y2='100'/><circle cx='185' cy='100' r='5'/><line x1='120' y1='80' x2='60' y2='100'/><circle cx='55' cy='100' r='5'/><line x1='80' y1='160' x2='160' y2='160'/>`,

    lat_pulldown:
      // Vertical column, pulley at top with cable to bar, knee pad below
      `<line x1='40' y1='30' x2='40' y2='160'/><circle cx='90' cy='40' r='6'/><line x1='90' y1='46' x2='90' y2='95'/><line x1='55' y1='95' x2='125' y2='95'/><line x1='55' y1='95' x2='55' y2='105'/><line x1='125' y1='95' x2='125' y2='105'/><path d='M70 145 L130 145 L130 165 L70 165 Z'/><line x1='75' y1='130' x2='125' y2='130' stroke-width='5'/><rect x='180' y='80' width='28' height='80'/><line x1='180' y1='100' x2='208' y2='100'/><line x1='180' y1='125' x2='208' y2='125'/><line x1='180' y1='150' x2='208' y2='150'/>`,

    seated_row:
      // Bench with footrest in front, low cable to handle
      `<path d='M40 100 L100 100 L100 120 L40 120 Z'/><line x1='100' y1='110' x2='160' y2='110'/><circle cx='160' cy='110' r='6'/><rect x='180' y='100' width='28' height='60'/><line x1='180' y1='120' x2='208' y2='120'/><line x1='180' y1='140' x2='208' y2='140'/><rect x='30' y='130' width='25' height='40' fill='${s}' opacity='0.4'/>`,

    leg_press:
      // Angled platform sled
      `<line x1='30' y1='160' x2='130' y2='40'/><line x1='30' y1='160' x2='30' y2='140'/><rect x='100' y='30' width='50' height='14' transform='rotate(-50 125 37)' fill='${s}' opacity='0.3'/><line x1='40' y1='150' x2='75' y2='110'/><line x1='75' y1='110' x2='110' y2='75'/><circle cx='75' cy='110' r='6'/><line x1='30' y1='160' x2='150' y2='160'/><line x1='150' y1='160' x2='150' y2='140'/><rect x='180' y='80' width='28' height='80'/><line x1='180' y1='105' x2='208' y2='105'/><line x1='180' y1='130' x2='208' y2='130'/>`,

    leg_extension:
      // Seat with leg pivot pad in front
      `<path d='M40 80 L40 130'/><path d='M40 130 L100 130 L100 150 L40 150 Z'/><line x1='100' y1='130' x2='160' y2='100'/><line x1='150' y1='90' x2='170' y2='110' stroke-width='6'/><circle cx='100' cy='130' r='4'/><rect x='180' y='60' width='28' height='100'/><line x1='180' y1='85' x2='208' y2='85'/><line x1='180' y1='115' x2='208' y2='115'/><line x1='180' y1='145' x2='208' y2='145'/>`,

    leg_curl:
      // Lying / seated bench with calf pad rolling down
      `<path d='M40 90 L130 90 L130 110 L40 110 Z'/><line x1='130' y1='100' x2='180' y2='130'/><line x1='170' y1='120' x2='185' y2='140' stroke-width='6'/><circle cx='130' cy='100' r='4'/><rect x='180' y='40' width='28' height='60'/><line x1='180' y1='60' x2='208' y2='60'/><line x1='180' y1='80' x2='208' y2='80'/>`,

    hack_squat:
      // Standing angled sled with shoulder pads
      `<line x1='40' y1='160' x2='160' y2='40'/><line x1='130' y1='70' x2='180' y2='100'/><rect x='100' y='40' width='50' height='14' transform='rotate(-50 125 47)' fill='${s}' opacity='0.3'/><line x1='40' y1='160' x2='180' y2='160'/><line x1='180' y1='160' x2='180' y2='100'/><circle cx='130' cy='70' r='5'/><rect x='195' y='80' width='25' height='80'/><line x1='195' y1='100' x2='220' y2='100'/><line x1='195' y1='130' x2='220' y2='130'/>`,

    hip_abductor:
      // Seat with two leg pads spreading outward
      `<line x1='120' y1='40' x2='120' y2='90'/><path d='M90 90 L150 90 L150 110 L90 110 Z'/><line x1='100' y1='110' x2='60' y2='150'/><line x1='50' y1='140' x2='70' y2='160' stroke-width='6'/><line x1='140' y1='110' x2='180' y2='150'/><line x1='170' y1='140' x2='190' y2='160' stroke-width='6'/><line x1='80' y1='170' x2='160' y2='170'/>`,

    hip_adductor:
      // Seat with two leg pads pushing inward (knees together)
      `<line x1='120' y1='40' x2='120' y2='90'/><path d='M90 90 L150 90 L150 110 L90 110 Z'/><line x1='100' y1='110' x2='110' y2='160'/><line x1='100' y1='150' x2='120' y2='170' stroke-width='6'/><line x1='140' y1='110' x2='130' y2='160'/><line x1='120' y1='150' x2='140' y2='170' stroke-width='6'/><line x1='60' y1='170' x2='180' y2='170'/>`,

    preacher_curl:
      // Seat with angled arm pad and bar
      `<path d='M40 140 L110 140 L110 160 L40 160 Z'/><path d='M110 140 L160 90 L195 90'/><line x1='195' y1='90' x2='195' y2='75'/><circle cx='195' cy='70' r='5'/><line x1='180' y1='70' x2='210' y2='70'/><rect x='200' y='110' width='25' height='60'/><line x1='200' y1='130' x2='225' y2='130'/><line x1='200' y1='150' x2='225' y2='150'/>`,

    triceps_dip:
      // Seat with handles at sides, footrest below
      `<line x1='90' y1='30' x2='90' y2='100'/><path d='M70 100 L130 100 L130 120 L70 120 Z'/><line x1='65' y1='90' x2='65' y2='130'/><circle cx='65' cy='80' r='5'/><line x1='135' y1='90' x2='135' y2='130'/><circle cx='135' cy='80' r='5'/><rect x='80' y='150' width='40' height='10' fill='${s}' opacity='0.4'/><rect x='180' y='60' width='28' height='100'/><line x1='180' y1='85' x2='208' y2='85'/><line x1='180' y1='115' x2='208' y2='115'/><line x1='180' y1='145' x2='208' y2='145'/>`,

    ab_crunch:
      // Seat with chest pad and overhead handles
      `<line x1='90' y1='30' x2='90' y2='110'/><path d='M70 110 L130 110 L130 130 L70 130 Z'/><line x1='80' y1='50' x2='130' y2='50' stroke-width='5'/><circle cx='80' cy='40' r='5'/><circle cx='130' cy='40' r='5'/><line x1='80' y1='40' x2='80' y2='50'/><line x1='130' y1='40' x2='130' y2='50'/><rect x='180' y='60' width='28' height='100'/><line x1='180' y1='85' x2='208' y2='85'/><line x1='180' y1='115' x2='208' y2='115'/><line x1='180' y1='145' x2='208' y2='145'/>`,
    smith_machine:
      // Two vertical rails with a loaded barbell, bench below
      `<line x1='68' y1='28' x2='68' y2='162'/><line x1='172' y1='28' x2='172' y2='162'/><line x1='52' y1='82' x2='188' y2='82'/><circle cx='60' cy='82' r='10'/><circle cx='180' cy='82' r='10'/><path d='M88 130 L152 130 L152 150 L88 150 Z'/><line x1='100' y1='150' x2='100' y2='165'/><line x1='140' y1='150' x2='140' y2='165'/>`,

    incline_chest_press:
      // Inclined seat back, handles forward, weight stack on right
      `<line x1='72' y1='152' x2='98' y2='78'/><path d='M52 152 L112 152 L112 168 L52 168 Z'/><circle cx='98' cy='84' r='4'/><line x1='98' y1='84' x2='152' y2='68'/><circle cx='157' cy='66' r='6'/><line x1='98' y1='96' x2='152' y2='96'/><circle cx='157' cy='96' r='6'/><rect x='186' y='54' width='28' height='112'/><line x1='186' y1='80' x2='214' y2='80'/><line x1='186' y1='112' x2='214' y2='112'/><line x1='186' y1='144' x2='214' y2='144'/>`,

    cable_crossover:
      // Two tall towers, pulleys at top, cables to handles meeting centre
      `<rect x='28' y='28' width='22' height='134'/><rect x='190' y='28' width='22' height='134'/><circle cx='39' cy='40' r='5'/><circle cx='201' cy='40' r='5'/><line x1='39' y1='45' x2='102' y2='92'/><line x1='201' y1='45' x2='138' y2='92'/><circle cx='104' cy='95' r='4'/><circle cx='136' cy='95' r='4'/><line x1='28' y1='70' x2='50' y2='70'/><line x1='28' y1='100' x2='50' y2='100'/><line x1='190' y1='70' x2='212' y2='70'/><line x1='190' y1='100' x2='212' y2='100'/>`,

    cable_tower:
      // Single adjustable cable column with high pulley and bar
      `<rect x='178' y='28' width='28' height='134'/><circle cx='192' cy='40' r='6'/><line x1='192' y1='46' x2='118' y2='72'/><line x1='92' y1='72' x2='144' y2='72' stroke-width='5'/><line x1='178' y1='72' x2='206' y2='72'/><line x1='178' y1='98' x2='206' y2='98'/><line x1='178' y1='124' x2='206' y2='124'/><line x1='178' y1='150' x2='206' y2='150'/>`,

    t_bar_row:
      // Angled lever bar with a loaded plate and handles, floor pivot
      `<line x1='40' y1='152' x2='186' y2='64'/><circle cx='40' cy='152' r='5'/><circle cx='172' cy='72' r='13'/><line x1='92' y1='124' x2='118' y2='108' stroke-width='5'/><line x1='30' y1='166' x2='150' y2='166'/><line x1='58' y1='138' x2='58' y2='166'/>`,

    assisted_pullup:
      // Tall frame, overhead handles, knee-assist platform, stack
      `<line x1='50' y1='28' x2='50' y2='162'/><line x1='150' y1='28' x2='150' y2='162'/><line x1='50' y1='34' x2='150' y2='34'/><line x1='82' y1='34' x2='82' y2='56'/><line x1='118' y1='34' x2='118' y2='56'/><circle cx='82' cy='59' r='4'/><circle cx='118' cy='59' r='4'/><rect x='80' y='96' width='40' height='12' fill='${s}'/><rect x='180' y='70' width='26' height='92'/><line x1='180' y1='96' x2='206' y2='96'/><line x1='180' y1='128' x2='206' y2='128'/>`,

    back_extension:
      // 45-degree angled hip pad with ankle brace at the foot
      `<line x1='48' y1='160' x2='162' y2='58'/><rect x='92' y='92' width='42' height='12' transform='rotate(-42 113 98)' fill='${s}'/><line x1='150' y1='58' x2='172' y2='58' stroke-width='5'/><line x1='42' y1='160' x2='80' y2='160'/><line x1='54' y1='150' x2='54' y2='170'/><line x1='70' y1='150' x2='70' y2='170'/>`,

    hip_thrust:
      // Bench pad low, padded bar across the hips, plates on the bar
      `<rect x='38' y='118' width='92' height='12' fill='${s}' opacity='0.5'/><line x1='48' y1='130' x2='48' y2='156'/><line x1='120' y1='130' x2='120' y2='156'/><line x1='66' y1='92' x2='168' y2='92'/><circle cx='168' cy='92' r='11'/><circle cx='62' cy='92' r='11'/><rect x='96' y='98' width='40' height='13' fill='${s}'/>`,

    standing_calf:
      // Upright frame, shoulder pads on top, raised foot platform
      `<line x1='58' y1='38' x2='58' y2='160'/><line x1='182' y1='38' x2='182' y2='160'/><line x1='58' y1='50' x2='182' y2='50'/><rect x='95' y='56' width='50' height='12' fill='${s}'/><line x1='112' y1='68' x2='112' y2='138'/><line x1='128' y1='68' x2='128' y2='138'/><rect x='90' y='138' width='60' height='14'/>`,

    seated_calf:
      // Seat with knee pad over the thighs, foot platform in front
      `<path d='M48 88 L48 142'/><path d='M48 142 L100 142 L100 160 L48 160 Z'/><rect x='92' y='96' width='46' height='12' fill='${s}'/><line x1='100' y1='142' x2='162' y2='152'/><rect x='150' y='150' width='30' height='13'/>`,
  };

  const body = shapes[type] || shapes.chest_press;
  return head + body + tail;
}

// New machine entries (replace any existing entries with the listed names —
// see MACHINE_OLD_NAMES below). Each has both a real photo (imageSlug) and
// a vector blueprint (machineType) used as a fallback.
const MACHINE_SEED = [
  // ---- Chest ----
  { name: 'Chest Press Machine',          category: 'Chest',     machineType: 'chest_press',         imageSlug: 'Leverage_Chest_Press' },
  { name: 'Incline Chest Press Machine',  category: 'Chest',     machineType: 'incline_chest_press', imageSlug: 'Leverage_Incline_Chest_Press' },
  { name: 'Pec Deck Machine',             category: 'Chest',     machineType: 'pec_deck',            imageSlug: 'Butterfly' },
  { name: 'Cable Crossover',              category: 'Chest',     machineType: 'cable_crossover',     imageSlug: 'Cable_Crossover' },
  { name: 'Smith Machine Bench Press',    category: 'Chest',     machineType: 'smith_machine',       imageSlug: 'Smith_Machine_Bench_Press' },
  // ---- Shoulders ----
  { name: 'Shoulder Press Machine',       category: 'Shoulders', machineType: 'shoulder_press',      imageSlug: 'Seated_Cable_Shoulder_Press' },
  { name: 'Smith Machine Shoulder Press', category: 'Shoulders', machineType: 'smith_machine',       imageSlug: 'Smith_Machine_Overhead_Shoulder_Press' },
  { name: 'Lateral Raise Machine',        category: 'Shoulders', machineType: 'lateral_raise',       imageSlug: 'Side_Lateral_Raise' },
  { name: 'Cable Lateral Raise',          category: 'Shoulders', machineType: 'cable_tower',         imageSlug: 'Side_Lateral_Raise' },
  { name: 'Rear Delt Fly Machine',        category: 'Shoulders', machineType: 'rear_delt_fly',       imageSlug: 'Reverse_Machine_Flyes' },
  { name: 'Face Pull',                    category: 'Shoulders', machineType: 'cable_tower',         imageSlug: 'Face_Pull' },
  { name: 'Cable Upright Row',            category: 'Shoulders', machineType: 'cable_tower',         imageSlug: 'Upright_Cable_Row' },
  { name: 'Cable Shrug',                  category: 'Shoulders', machineType: 'cable_tower',         imageSlug: 'Cable_Shrugs' },
  // ---- Back ----
  { name: 'Lat Pulldown Machine',         category: 'Back',      machineType: 'lat_pulldown',        imageSlug: 'Wide-Grip_Lat_Pulldown' },
  { name: 'Seated Row Machine',           category: 'Back',      machineType: 'seated_row',          imageSlug: 'Seated_Cable_Rows' },
  { name: 'T-Bar Row Machine',            category: 'Back',      machineType: 't_bar_row',           imageSlug: 'T-Bar_Row_with_Handle' },
  { name: 'Iso-Lateral Row',              category: 'Back',      machineType: 't_bar_row',           imageSlug: 'Leverage_Iso_Row' },
  { name: 'Assisted Pull-Up Machine',     category: 'Back',      machineType: 'assisted_pullup',     imageSlug: 'Band_Assisted_Pull-Up' },
  { name: 'Back Extension',               category: 'Back',      machineType: 'back_extension',      imageSlug: 'Hyperextensions_With_No_Hyperextension_Bench' },
  // ---- Legs ----
  { name: 'Leg Press Machine',            category: 'Legs',      machineType: 'leg_press',           imageSlug: 'Leg_Press' },
  { name: 'Hack Squat Machine',           category: 'Legs',      machineType: 'hack_squat',          imageSlug: 'Hack_Squat' },
  { name: 'Smith Machine Squat',          category: 'Legs',      machineType: 'smith_machine',       imageSlug: 'Smith_Machine_Squat' },
  { name: 'Leg Extension Machine',        category: 'Legs',      machineType: 'leg_extension',       imageSlug: 'Leg_Extensions' },
  { name: 'Leg Curl Machine',             category: 'Legs',      machineType: 'leg_curl',            imageSlug: 'Lying_Leg_Curls' },
  { name: 'Seated Leg Curl',              category: 'Legs',      machineType: 'leg_curl',            imageSlug: 'Seated_Leg_Curl' },
  { name: 'Hip Abductor Machine',         category: 'Legs',      machineType: 'hip_abductor',        imageSlug: 'Thigh_Abductor' },
  { name: 'Hip Adductor Machine',         category: 'Legs',      machineType: 'hip_adductor',        imageSlug: 'Thigh_Adductor' },
  { name: 'Hip Thrust Machine',           category: 'Legs',      machineType: 'hip_thrust',          imageSlug: 'Barbell_Hip_Thrust' },
  { name: 'Calf Raise Machine',           category: 'Legs',      machineType: 'standing_calf',       imageSlug: 'Standing_Calf_Raises' },
  { name: 'Seated Calf Raise',            category: 'Legs',      machineType: 'seated_calf',         imageSlug: 'Seated_Calf_Raise' },
  // ---- Arms ----
  { name: 'Preacher Curl Machine',        category: 'Arms',      machineType: 'preacher_curl',       imageSlug: 'Preacher_Curl' },
  { name: 'Cable Curl',                   category: 'Arms',      machineType: 'cable_tower',         imageSlug: 'Standing_Biceps_Cable_Curl' },
  { name: 'Triceps Dip Machine',          category: 'Arms',      machineType: 'triceps_dip',         imageSlug: 'Dips_-_Triceps_Version' },
  { name: 'Assisted Dip Machine',         category: 'Arms',      machineType: 'assisted_pullup',     imageSlug: 'Dips_-_Triceps_Version' },
  { name: 'Cable Triceps Pushdown',       category: 'Arms',      machineType: 'cable_tower',         imageSlug: 'Triceps_Pushdown' },
  { name: 'Overhead Cable Triceps',       category: 'Arms',      machineType: 'cable_tower',         imageSlug: 'Cable_Rope_Overhead_Triceps_Extension' },
  // ---- Core ----
  { name: 'Ab Crunch Machine',            category: 'Core',      machineType: 'ab_crunch',           imageSlug: 'Ab_Crunch_Machine' },
  { name: 'Cable Crunch',                 category: 'Core',      machineType: 'cable_tower',         imageSlug: 'Cable_Crunch' },
];

// Old/legacy seed names that the new machine list supersedes — these get
// removed during migration so the user doesn't end up with duplicates.
const MACHINE_OLD_NAMES = new Set([
  'Chest Press Machine', 'Pec Deck',
  'Shoulder Press Machine', 'Reverse Pec Deck',
  'Lat Pulldown', 'Seated Row',
  'Leg Press', 'Leg Extension', 'Leg Curl',
  'Hack Squat', 'Hip Abductor', 'Hip Adductor',
  'Preacher Curl', 'Ab Crunch Machine',
]);
const MACHINE_NEW_NAMES = new Set(MACHINE_SEED.map((m) => m.name));

// Every image slug whose photo ships inside the app (downloaded into assets/ex/).
// exerciseImageUrl() serves these from the local folder and everything else from
// the remote host. Keep in sync: a new seed with a new imageSlug must also have
// its jpg bundled under assets/ex/.
const BUNDLED_EX_SLUGS = new Set(
  [...SEED_EXERCISES, ...MACHINE_SEED].map((e) => e.imageSlug).filter(Boolean)
);

const EXERCISE_CATEGORIES = ['Chest', 'Back', 'Legs', 'Shoulders', 'Arms', 'Core', 'Other'];

const CARDIO_TYPES = [
  { id: 'treadmill', label: 'Treadmill', iconName: 'treadmill' },
  { id: 'walking',   label: 'Walking',   iconName: 'walk' },
  { id: 'running',   label: 'Running',   iconName: 'run' },
  { id: 'cycling',   label: 'Cycling',   iconName: 'bike' },
];

const CARDIO_ICON_OPTIONS = ['run', 'walk', 'bike', 'treadmill', 'heart', 'heartPulse', 'flame', 'zap', 'clock'];

function uid() {
  if (crypto && crypto.randomUUID) return crypto.randomUUID();
  return 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 9);
}

// Starting UI language for a BRAND-NEW install. The app deliberately never ASKS
// which language to use (the login screen carries an ar/en toggle instead), so
// this guess is the only thing standing between an Arabic speaker and an English
// first screen. Consulted ONLY when building a fresh state — an existing user's
// saved `prefs.lang` is never overridden by the phone's locale.
// Starting THEME for a brand-new install, from the phone's own light/dark setting
// — the same principle as detectLang: don't ask for something the device already
// knows. Only consulted when building a fresh state; an existing user's chosen
// theme is never overridden. There are exactly two: dark and light (v210 cut the
// eleven alternate skins, each of which carried its own accent and so dropped the
// brand on every switch). Settings offers that pair and nothing else.
function pad2(n) { return String(n).padStart(2, '0'); }

// Comparators for ISO date / timestamp strings.
//
// These are ASCII and fixed-width, so `<` and `>` order them EXACTLY as
// localeCompare does — at roughly a tenth of the cost, because localeCompare
// routes every single comparison through the ICU collator. Sorting 2,000
// sessions makes ~22,000 comparisons, and these lists are re-sorted on most
// renders, so it is the multiplier under every other hot path in the app.
//
// NAMES DELIBERATELY STILL USE localeCompare (supplements, exercises, foods).
// Those are user-facing strings that are frequently Arabic, where code-point
// order is simply wrong — "ياسمين" would sort after "أحمد" by accident rather
// than by alphabet. Speed is not worth a mis-sorted list the user reads.
function isoAsc(a, b) { return a < b ? -1 : a > b ? 1 : 0; }
function isoDesc(a, b) { return a < b ? 1 : a > b ? -1 : 0; }

// Small stable integer id from a string — the native notification plugin keys
// everything by int, and reusing the same id lets a re-sync REPLACE an alarm
// instead of stacking a duplicate.
function hashId(str) {
  let h = 5381;
  for (let i = 0; i < str.length; i++) h = ((h << 5) + h + str.charCodeAt(i)) | 0;
  return Math.abs(h) % 2000000000;
}

// Retired colour skins (v210) → the mode each one most resembles. Only the two
// pale skins map to light; every other one was a dark surface.
const LEGACY_THEME_MAP = {
  forest: 'dark', ocean: 'dark', mocha: 'dark', olive: 'dark', aurora: 'dark',
  sunset: 'dark', nebula: 'dark', slate: 'dark', dusk: 'dark',
  sand: 'light', frost: 'light',
};

// The one way to read that map. A plain `MAP[theme]` reaches Object.prototype,
// so a tampered backup carrying theme:"constructor" resolves to a FUNCTION —
// which JSON.stringify then drops, taking the key with it. Everything that is
// not a known retired id or 'light' collapses to 'dark'.
function canonicalTheme(theme) {
  if (Object.prototype.hasOwnProperty.call(LEGACY_THEME_MAP, theme)) return LEGACY_THEME_MAP[theme];
  return theme === 'light' ? 'light' : 'dark';
}

function detectTheme() {
  try {
    return (window.matchMedia && matchMedia('(prefers-color-scheme: light)').matches) ? 'light' : 'dark';
  } catch (_) { return 'dark'; }
}

function detectLang() {
  try {
    const list = (navigator.languages && navigator.languages.length)
      ? navigator.languages
      : [navigator.language || ''];
    return list.some((l) => String(l).toLowerCase().startsWith('ar')) ? 'ar' : 'en';
  } catch (_) { return 'en'; }
}

// A factory, not one shared object: restDates/extraDates are mutated in place,
// so sharing their arrays would let one plan contaminate every later reset.
const RESET_PLAN_TAIL = () => ({ restDates: [], extraDates: [], restPromptAt: null });


function defaultState() {
  return {
    version: SCHEMA_VERSION,
    prefs: {
      lang: detectLang(),
      theme: detectTheme(),
      unit: 'kg',
      translateExercises: true,   // Arabic UI: transliterate built-in exercise names (kept for older readers)
      exNames: 'translit',        // 'translit' | 'ar' (translated) | 'en' — the one that decides since v299
      restSec: 90,                // guided run: default rest between sets, in seconds
      cardioGoal: 150,            // minutes a week (the WHO's floor); the Cardio hero's pace line
      sleepGoal: 480,             // minutes a night (8 h); the Sleep hero's line
    },
    exercises: [
      ...SEED_EXERCISES.map((e) => ({
        id: uid(),
        name: e.name,
        category: e.category,
        imageSlug: e.imageSlug || null,
        machineType: null,
        customImage: null,
        isCustom: false,
        inMyList: false,
        createdAt: new Date().toISOString(),
      })),
      ...MACHINE_SEED.map((m) => ({
        id: uid(),
        name: m.name,
        category: m.category,
        imageSlug: m.imageSlug || null,
        machineType: m.machineType,
        customImage: null,
        isCustom: false,
        inMyList: false,
        createdAt: new Date().toISOString(),
      })),
    ],
    sessions: [],
    cardio: [],
    cardioTypes: [], // user-defined custom cardio types (built-ins live in CARDIO_TYPES)
    // Scheduled cardio: "walk 30 min on Sun/Tue/Thu". A WEEKDAY pattern, and
    // deliberately NOT a field of `plan` — seven places rebuild that object from
    // a literal (setRotation and clearAll among them), so a field there is erased
    // by adopting a template or clearing the lifting plan. It also never touches
    // trainingDays/extraDates, so cardio can never advance the lifting cycle.
    cardioPlan: [],
    foods: [],
    sleep: [],
    // Workout plan — a CONTINUOUS ROTATION: an ordered cycle of workouts rolled
    // across training days (never reset weekly). See migratePlan()/DB.plan.
    plan: { mode: 'rotation', cycle: [], trainingDays: [], anchor: null, ...RESET_PLAN_TAIL() },
    supplements: [],
    // Reminder settings. Times are LOCAL "HH:MM" strings, never timestamps: a
    // reminder means "08:00 wherever you are", so it must survive a timezone
    // change and DST without shifting.
    reminders: { enabled: false, water: { on: false, from: '09:00', to: '21:00', everyMin: 120 } },
    // Notification config (APPLY-notifications.md §2). The per-day cap ledger
    // is NOT here — it is device-local; see DB.notif.
    notif: null,
    supplementLogs: {},
    foodLogs: {},
    // Saved meal bundles — "my usual breakfast" as one tap. Each item is a
    // frozen copy of the food at save time, NOT a reference into STATE.foods:
    // renaming or deleting a saved food must not silently rewrite history a
    // bundle was built from.
    mealBundles: [],
    shoppingLists: [],
    // Recipes — ingredients you enter once, totalled, and divided into servings.
    // NOT the same thing as a meal bundle: a bundle re-logs rows you already
    // logged; a recipe COMPUTES a total from parts that were never log rows.
    recipes: [],
    water: {}, // per-day water intake in ml, keyed by YYYY-MM-DD
    bodyweight: [], // [{ date:'YYYY-MM-DD', kg }] — one entry per day
    // Nutrition targets. `mode:'off'` → the Food page shows the "set up your
    // goal" prompt. When set, `targets` holds the daily goals the dashboard
    // counts down from; `profile` remembers the calculator inputs so the user
    // can re-open and tweak. All computed by DB.nutrition (Mifflin-St Jeor).
    nutrition: defaultNutrition(),
    health: { data: null, syncedAt: 0, hidden: [] },
    // The watch sessions the user DELETED, by hcKey, per domain — see
    // refuseHealthKey(). User intent, so it syncs with the blob; deliberately
    // not in hasUserData(): a list of refusals is not content.
    healthDeleted: { sleep: [], cardio: [] },
    // The planned training days that passed without a session (DB.skips). A
    // TOP-LEVEL key on purpose, never a field of plan (seven places rebuild that
    // object). last = the last day settled; '' = never, so tracking starts at
    // the first settle and nothing is backfilled for an existing user.
    skips: { last: '', days: {} },
    // The Claude connector's ledger (DB.inbox): which queued operations this
    // blob applied, refused or undone. Top level, never a field of plan; not in
    // hasUserData() (a ledger is not content); resetAll carries it over.
    inbox: { applied: [] },
  };
}

// A COPY BY NAME, never Object.assign, wherever a default is filled from a
// parsed blob. JSON.parse makes an OWN key literally called "__proto__";
// Object.assign copies own keys with [[Set]], which for that name invokes the
// inherited __proto__ SETTER and re-points the TARGET's prototype — so a synced
// or imported blob carrying {"__proto__":{"hasOwnProperty":1}} made the next
// hasOwnProperty on that object throw (OWASP audit 2026-09-27). Only the
// default's own fields are taken, and only when `src` owns that key.
function pickOwn(defaults, src) {
  const out = {};
  const s = src && typeof src === 'object' && !Array.isArray(src) ? src : {};
  for (const k of Object.keys(defaults)) out[k] = Object.prototype.hasOwnProperty.call(s, k) ? s[k] : defaults[k];
  return out;
}
// The three keys that can re-point or replace a prototype, dropped from every
// object in a parsed tree before any reader — the validator's first pass.
const PROTO_KEYS = ['__proto__', 'constructor', 'prototype'];
function stripProtoKeys(node, depth) {
  const d = depth || 0;
  if (!node || typeof node !== 'object' || d > 64) return;
  if (Array.isArray(node)) { for (const v of node) stripProtoKeys(v, d + 1); return; }
  for (const k of PROTO_KEYS) if (Object.prototype.hasOwnProperty.call(node, k)) delete node[k];
  for (const k of Object.keys(node)) stripProtoKeys(node[k], d + 1);
}
function defaultNutrition() {
  return {
    mode: 'off',                 // 'off' | 'calc' | 'manual'
    profile: {
      sex: 'male',               // 'male' | 'female'
      age: null,
      heightCm: null,
      weightKg: null,
      activity: 'moderate',      // sedentary|light|moderate|active|very_active
      goal: 'maintain',          // cut | maintain | bulk
    },
    targets: { calories: 0, protein: 0, carbs: 0, fat: 0 },
  };
}

// Count training-weekday dates x with anchor <= x < D (date-only). Used to find
// the rotation position: each elapsed training day advances one cycle slot.
//
// `rest` is the set of YYYY-MM-DD dates the user marked "not going today". They
// are skipped here, and that single line is the whole postpone behaviour: a day
// that does not count as elapsed does not advance the cycle, so the workout it
// would have carried lands on the next real training day and everything after
// it slides by one. Nothing is lost and nothing needs rescheduling — which is
// the point of a continuous rotation, as opposed to a fixed weekly grid where
// the same skip would simply forfeit that workout.
// `extra` is the MIRROR of `rest`: dates the user pulled INTO the rotation even
// though their weekday is not a training day. Counting one here is what slides
// everything after it forward — today takes the workout the next training day
// was going to carry, that day takes the one after, and the cycle stays intact.
// It is the same mechanism as a skip, run in the other direction.
function trainingDaysBetween(anchorStr, D, trainingDays, rest, extra) {
  const a = new Date(anchorStr + 'T00:00:00');
  const a0 = new Date(a.getFullYear(), a.getMonth(), a.getDate());
  const d0 = new Date(D.getFullYear(), D.getMonth(), D.getDate());
  if (d0 <= a0) return 0;
  let count = 0;
  const cur = new Date(a0);
  let guard = 0;
  while (cur < d0 && guard++ < 4000) {
    const iso = isoOf(cur);
    const scheduled = trainingDays.indexOf(cur.getDay()) !== -1 || !!(extra && extra[iso]);
    if (scheduled && !(rest && rest[iso])) count++;
    cur.setDate(cur.getDate() + 1);
  }
  return count;
}

// WHERE THE ROTATION STANDS ON DATE D, as a cycle index — workoutForDate's own
// count (elapsed training days since the anchor, modulo the cycle), whether or
// not D itself trains: on a rest day it is the workout that comes NEXT.
function planPosition(p, D) {
  const len = p && Array.isArray(p.cycle) ? p.cycle.length : 0;
  if (!len) return 0;
  const td = Array.isArray(p.trainingDays) ? p.trainingDays : [];
  const elapsed = trainingDaysBetween(p.anchor || todayISO(), D, td, restMap(p), extraMap(p));
  return ((elapsed % len) + len) % len;
}

// THE LATEST ANCHOR FROM WHICH PLAN p COUNTS EXACTLY k TRAINING DAYS TO D.
// The position is derived from the anchor, the weekdays and the cycle's
// length, and counted as if the CURRENT weekdays and length had always
// applied — so an edit to either one moved today's workout by an arbitrary
// offset (adding Saturday turned a Friday's Legs into Push). The edits read
// today's position BEFORE they change anything and re-anchor here AFTER, so
// today keeps its workout and the rest follows in order. Nothing new is
// stored: the position stays derived, and the cycle's order is untouched.
function anchorAt(p, D, k) {
  const td = Array.isArray(p.trainingDays) ? p.trainingDays : [];
  const rest = restMap(p), extra = extraMap(p);
  const cur = new Date(D.getFullYear(), D.getMonth(), D.getDate());
  let count = 0, guard = 0;
  while (count < k && guard++ < 4000) {
    cur.setDate(cur.getDate() - 1);
    const iso = isoOf(cur);
    if ((td.indexOf(cur.getDay()) !== -1 || !!extra[iso]) && !rest[iso]) count++;
  }
  // No training day to count back over (no weekdays at all): position 0.
  return count === k ? isoOf(cur) : isoOf(D);
}

// Date -> 'YYYY-MM-DD' using LOCAL fields. Never toISOString(): that converts to
// UTC first, so east of Greenwich an evening date comes back as the next day.
function isoOf(d) {
  return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
}

// A date list as a lookup object, tolerating a missing/!array field.
function dateSet(p, field) {
  const out = {};
  const list = p && Array.isArray(p[field]) ? p[field] : [];
  for (let i = 0; i < list.length; i++) out[list[i]] = true;
  return out;
}
function restMap(p) { return dateSet(p, 'restDates'); }
function extraMap(p) { return dateSet(p, 'extraDates'); }

// Convert a legacy day-of-week plan grid (or a missing/partial plan) into the
// rotation model. Distinct workouts in Sun→Sat order (first occurrence wins)
// become the cycle; the days that had a workout become the training days; the
// anchor defaults to today. Idempotent for an already-rotation plan.
// Optional per-slot prescriptions. They describe a plan, never completed work.
// Allow only IDs still in this slot; stale targets must not return after a swap.
function normalizePlanTargets(raw, ids) {
  const targets = {};
  if (!raw || typeof raw !== 'object') return targets;
  for (const id of ids) {
    if (!entityIdSafe(id) || !Object.prototype.hasOwnProperty.call(raw, id)) continue;
    const p = raw[id];
    if (!p || typeof p !== 'object') continue;
    const sets = Number.isInteger(p.sets) && p.sets >= 1 && p.sets <= 20 ? p.sets : null;
    const reps = typeof p.reps === 'string' ? p.reps.trim().slice(0, 50) : '';
    const notes = typeof p.notes === 'string' ? p.notes.trim().slice(0, 240) : '';
    if (sets || reps || notes) Object.defineProperty(targets, id, { value: { sets, reps, notes }, enumerable: true, configurable: true });
  }
  return targets;
}

function planSlot(s) {
  const exerciseIds = Array.isArray(s && s.exerciseIds) ? s.exerciseIds.slice() : [];
  return {
    name: (s && s.name) || 'Workout', exerciseIds,
    ...(s && s.targets ? { targets: normalizePlanTargets(s.targets, exerciseIds) } : {}),
  };
}

// ONE SET, AS IT IS STORED — the one spelling of that rule, for the load path
// and both write paths. Normalised, never REBUILT: reps and weight are numbers,
// `done` is kept only as its exception (false: a guided-run set saved before
// its ✓), and every other field rides through. The write paths rebuilt a set
// from reps/weight/done alone, so the first edit of a set's reps erased
// whatever a newer build had put on it — and the next push carried the loss
// to every device (v397).
function storedSet({ done, ...x }) {
  return { ...x, reps: Number(x.reps) || 0, weight: Number(x.weight) || 0, ...(done === false ? { done: false } : {}) };
}

function migratePlan(plan) {
  if (plan && plan.mode === 'rotation') {
    return {
      ...plan,   // any field this rebuild does not know rides through — it runs on EVERY load and used to erase them
      mode: 'rotation',
      cycle: (Array.isArray(plan.cycle) ? plan.cycle : []).map(planSlot),
      trainingDays: Array.isArray(plan.trainingDays) ? plan.trainingDays.slice() : [],
      // An EMPTY plan has no position to anchor, so none is invented: filling it
      // here with the load day, which the next save persisted, is what made a
      // rotation built by hand start on the wrong slot (addSlot anchors now).
      anchor: plan.anchor || ((Array.isArray(plan.cycle) && plan.cycle.length) ? todayISO() : null),
      // This runs on EVERY load, not just on the legacy grid, and it rebuilds the
      // object field by field — so anything omitted here is silently erased from
      // the saved blob on the next write. restDates predates nothing: an existing
      // user simply has no such field, hence the [] default.
      restDates: Array.isArray(plan.restDates) ? plan.restDates.slice() : [],
      extraDates: Array.isArray(plan.extraDates) ? plan.extraDates.slice() : [],
      restPromptAt: plan.restPromptAt || null,
    };
  }
  const grid = plan || {};
  const cycle = [], trainingDays = [], seen = {};
  for (let dow = 0; dow < 7; dow++) {
    const day = grid[String(dow)];
    if (day && Array.isArray(day.exerciseIds) && day.exerciseIds.length) {
      trainingDays.push(dow);
      const nm = day.name || 'Workout';
      const key = nm.toLowerCase();
      if (!seen[key]) { seen[key] = true; cycle.push({ name: nm, exerciseIds: day.exerciseIds.slice() }); }
    }
  }
  return { mode: 'rotation', cycle, trainingDays, anchor: todayISO(), ...RESET_PLAN_TAIL() };
}

// Set when the stored blob could not be parsed. While true the app runs
// READ-ONLY: every write is refused so the unreadable-but-possibly-recoverable
// bytes on disk are never replaced by an empty default state. Cleared only by a
// DELIBERATE whole-blob replacement (cloud pull / backup restore / reset).
let STATE_LOAD_FAILED = false;
// Set when the loaded blob was written by a NEWER build (see SCHEMA_VERSION).
let SCHEMA_TOO_NEW = false;

// ⚠️ A DELETED WATCH SESSION MUST STAY DELETED. Both Health Connect importers
// dedupe against the hcKeys of rows still STORED, and health.js reads from the
// newest remaining key minus a day — so deleting a watch night or walk put it
// straight back inside the next read, and it was imported again (at most ~20 s
// later: every foreground syncs). The refusal is kept as the session's own
// key, per domain, and both importers skip it.
//
// Pruned to what can still come back: HealthConnectPlugin.kt reads history back
// 30 days at most (its historyStart), so an older key guards nothing — two days
// of margin cover a session that began before that edge and still overlaps it.
// The ceiling is a belt for a blob that arrives stuffed.
//
// Declared ABOVE `let STATE = …loadState()` on purpose: loadState() calls
// cleanHealthDeleted(), and a const declared below that line would still be in
// its temporal dead zone at boot — a ReferenceError there is caught as "the blob
// is unreadable" and drops the whole app into READ-ONLY.
const HC_REFUSED_DAYS = 32;
const HC_REFUSED_MAX = 200;
function cleanHealthDeleted(v) {
  // Unknown keys ride through: a newer build's domain is kept, not erased.
  const out = v && typeof v === 'object' && !Array.isArray(v) ? { ...v } : {};
  for (const k of ['sleep', 'cardio']) {
    const list = Array.isArray(out[k]) ? out[k].filter((x) => typeof x === 'string' && x) : [];
    out[k] = [...new Set(list)].slice(-HC_REFUSED_MAX);
  }
  return out;
}
// Called only from DB.sleep.remove / DB.cardio.remove, whose own save() persists it.
function refuseHealthKey(domain, key) {
  if (typeof key !== 'string' || !key) return;
  const hd = STATE.healthDeleted = cleanHealthDeleted(STATE.healthDeleted);
  const floor = Date.now() - HC_REFUSED_DAYS * 86400000;
  hd[domain] = hd[domain].filter((k) => k !== key).concat([key])
    .filter((k) => Date.parse(k) >= floor).slice(-HC_REFUSED_MAX);
}

// The skip record (DB.skips), SHAPE only — the cleanHealthDeleted discipline.
// last is an ISO day or ''; an entry is an ISO-day key holding {at: string,
// seen: boolean}; anything else is dropped, and the newest SKIPS_MAX days are
// kept. Unknown fields ride through (a newer build's are kept, not erased) and
// the key order is left as it was, so a load that changes nothing writes
// nothing. The keys are checked because they are what a view puts in markup.
// Declared above "let STATE = …loadState()" for the reason at HC_REFUSED_DAYS.
const SKIPS_MAX = 400;
const ISO_DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
function cleanSkips(v) {
  const src = v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  const raw = src.days && typeof src.days === 'object' && !Array.isArray(src.days) ? src.days : {};
  const ok = Object.keys(raw).filter((k) => ISO_DAY_RE.test(k) && !!raw[k] && typeof raw[k] === 'object' &&
    !Array.isArray(raw[k]) && typeof raw[k].at === 'string' && typeof raw[k].seen === 'boolean');
  const keep = new Set(ok.slice().sort().slice(-SKIPS_MAX));
  const days = {};
  for (const k of ok) if (keep.has(k)) days[k] = { ...raw[k] };
  return { ...src, last: typeof src.last === 'string' && ISO_DAY_RE.test(src.last) ? src.last : '', days };
}

// THE CLAUDE CONNECTOR'S LEDGER (DB.inbox, backend/docs/MCP-DESIGN.md §5):
// which queued operations this blob has applied, refused or undone, as
// {id, at, o, c?} — at = the operation's server created_at, o the outcome, c a
// refusal code. SHAPE only, the cleanSkips discipline: an entry is a record
// with an entityIdSafe id; an unknown outcome is kept as 'refused' (so it is
// never applied); a code that is not a short string is dropped; a repeated id
// keeps its first entry; the newest INBOX_LEDGER_MAX by order are kept.
// Unknown fields ride through and the order is left as it was, so a load that
// changes nothing writes nothing. Normalised, never refused: one malformed
// entry is not worth refusing a pull. Declared above "let STATE = …loadState()"
// for the reason at HC_REFUSED_DAYS.
const INBOX_LEDGER_MAX = 500;
// trim() never drops an entry younger than this by the device's own clock: the
// server offers nothing older than 7 days, so a day more is always safe to keep.
const INBOX_KEEP_MIN_MS = 8 * 86400000;
const INBOX_OUTCOMES = ['applied', 'refused', 'undone'];
function cleanInbox(v) {
  const src = v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  const raw = Array.isArray(src.applied) ? src.applied : [];
  const seen = new Set();
  const applied = [];
  for (const e of raw) {
    if (!e || typeof e !== 'object' || Array.isArray(e) || !entityIdSafe(e.id) || seen.has(e.id)) continue;
    seen.add(e.id);
    const out = { ...e };
    if (INBOX_OUTCOMES.indexOf(out.o) === -1) out.o = 'refused';
    if (typeof out.at !== 'string' || out.at.length > 40) out.at = '';
    if ('c' in out && !(typeof out.c === 'string' && out.c.length <= 40)) delete out.c;
    applied.push(out);
  }
  return { ...src, applied: applied.slice(-INBOX_LEDGER_MAX) };
}


function loadState() {
  SCHEMA_TOO_NEW = false;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      const fresh = defaultState();
      localStorage.setItem(STORAGE_KEY, JSON.stringify(fresh));
      return fresh;
    }
    const parsed = JSON.parse(raw);
    SCHEMA_TOO_NEW = Number(parsed.version) > SCHEMA_VERSION;
    parsed.prefs = parsed.prefs || { lang: 'en', theme: 'dark', unit: 'kg' };
    // ENUMERABLE, so CLAMPED — not merely filled when empty. prefs.lang reaches
    // an href and prefs.unit five templates, and a backup, a pull or another
    // window can carry any string in either; every legal value is known, so
    // anything else becomes the default (theme is clamped the same way below,
    // by the v210 migration). Recorded so the corrected shape is persisted.
    const prefsBefore = parsed.prefs.lang + '|' + parsed.prefs.unit;
    parsed.prefs.lang = parsed.prefs.lang === 'ar' ? 'ar' : 'en';
    if (!parsed.prefs.theme) parsed.prefs.theme = 'dark';
    parsed.prefs.unit = parsed.prefs.unit === 'lb' ? 'lb' : 'kg';
    if (!parsed.prefs.exNames) parsed.prefs.exNames = parsed.prefs.translateExercises === false ? 'en' : 'translit';   // the boolean becomes the mode
    // Drop any leftover PIN/recovery fields from earlier versions
    if (parsed.prefs.pinHash !== undefined) delete parsed.prefs.pinHash;
    if (parsed.prefs.pinSalt !== undefined) delete parsed.prefs.pinSalt;
    if (parsed.prefs.pinSetAt !== undefined) delete parsed.prefs.pinSetAt;
    if (parsed.prefs.autoLock !== undefined) delete parsed.prefs.autoLock;
    if (parsed.prefs.securityQuestion !== undefined) delete parsed.prefs.securityQuestion;
    if (parsed.prefs.securityAnswerHash !== undefined) delete parsed.prefs.securityAnswerHash;
    if (parsed.prefs.securityAnswerSalt !== undefined) delete parsed.prefs.securityAnswerSalt;
    parsed.exercises = parsed.exercises || [];
    parsed.sessions = parsed.sessions || [];
    parsed.cardio = parsed.cardio || [];
    parsed.cardioTypes = parsed.cardioTypes || [];
    parsed.cardioPlan = parsed.cardioPlan || [];
    parsed.foods = parsed.foods || [];
    parsed.sleep = parsed.sleep || [];
    parsed.plan = migratePlan(parsed.plan);   // legacy dow-grid → continuous rotation
    parsed.supplements = parsed.supplements || [];
    parsed.reminders = parsed.reminders || { enabled: false, water: { on: false, from: '09:00', to: '21:00', everyMin: 120 } };
    parsed.supplementLogs = parsed.supplementLogs || {};
    parsed.foodLogs = parsed.foodLogs || {};
    parsed.water = parsed.water || {};
    parsed.skips = parsed.skips || { last: '', days: {} };   // v418 — an older blob is backfilled silently
    parsed.inbox = parsed.inbox || { applied: [] };          // the connector's ledger — backfilled silently too
    // SHAPE, not just presence. A pulled or imported blob with `sleep: {}` used
    // to pass validation (present) and throw at the first `[...STATE.sleep]`;
    // a session without `sets`, or with reps typed as '8x', broke Home and the
    // Console's SQL. This is the one place the blob is made well-formed.
    let normChanged = false;   // → migrated below: the well-formed copy must reach localStorage and the cloud, not just memory
    if (prefsBefore !== parsed.prefs.lang + '|' + parsed.prefs.unit) normChanged = true;
    // Raised to this build's schema, never lowered: the stamp is what lets an
    // OLDER build recognise this blob as one it must not push.
    if (!(Number(parsed.version) >= SCHEMA_VERSION)) { parsed.version = SCHEMA_VERSION; normChanged = true; }
    for (const k of ['exercises', 'sessions', 'cardio', 'cardioTypes', 'cardioPlan', 'foods', 'sleep', 'supplements', 'mealBundles', 'recipes', 'bodyweight', 'shoppingLists']) {
      if (k in parsed && !Array.isArray(parsed[k])) { parsed[k] = []; normChanged = true; }
    }
    for (const k of ['supplementLogs', 'foodLogs', 'water', 'skips', 'inbox']) {
      if (!parsed[k] || typeof parsed[k] !== 'object' || Array.isArray(parsed[k])) { parsed[k] = {}; normChanged = true; }
    }
    const sessionsBefore = JSON.stringify(parsed.sessions);
    // A set is normalised, never REBUILT: its unknown fields ride through. This
    // runs on every load and its result is written back, so a set rebuilt from
    // reps/weight/done alone erased whatever a NEWER build had added to it — and
    // the stale tab's next push carried the loss to every device, unconflicted.
    parsed.sessions = parsed.sessions.filter((s) => s && typeof s === 'object').map((s) => ({
      ...s,
      sets: Array.isArray(s.sets)
        ? s.sets.filter((x) => x && typeof x === 'object').map(storedSet)
        : [],
    }));
    if (JSON.stringify(parsed.sessions) !== sessionsBefore) normChanged = true;
    parsed.bodyweight = Array.isArray(parsed.bodyweight) ? parsed.bodyweight : [];
    parsed.mealBundles = Array.isArray(parsed.mealBundles) ? parsed.mealBundles : [];
    parsed.shoppingLists = Array.isArray(parsed.shoppingLists) ? parsed.shoppingLists : [];
    parsed.recipes = Array.isArray(parsed.recipes) ? parsed.recipes : [];
    // v419: a «shared» marker that is not one is dropped (cleanRecipeShared).
    for (const r of parsed.recipes) if (cleanRecipeShared(r)) normChanged = true;
    // Nutrition targets (added later) — backfill for existing users.
    if (!parsed.nutrition || typeof parsed.nutrition !== 'object') {
      parsed.nutrition = defaultNutrition();
    } else {
      const dn = defaultNutrition();
      parsed.nutrition.mode = parsed.nutrition.mode || 'off';
      // NAMED fields (pickOwn), never Object.assign: see its comment — a stray
      // "__proto__" key in the blob re-pointed these objects' prototypes.
      parsed.nutrition.profile = pickOwn(dn.profile, parsed.nutrition.profile);
      parsed.nutrition.targets = pickOwn(dn.targets, parsed.nutrition.targets);
    }
    parsed.health = parsed.health || { data: null, syncedAt: 0, hidden: [] };
    if (!Array.isArray(parsed.health.hidden)) parsed.health.hidden = [];
    // SHAPE only (strings, deduped, capped). The AGE prune runs at the next
    // delete, never here: a load that rewrote the list by the clock would change
    // the stored blob on a day nothing changed. An older blob without it is
    // backfilled silently, like cardioPlan.
    const refusedBefore = parsed.healthDeleted === undefined ? null : JSON.stringify(parsed.healthDeleted);
    parsed.healthDeleted = cleanHealthDeleted(parsed.healthDeleted);
    if (refusedBefore !== null && JSON.stringify(parsed.healthDeleted) !== refusedBefore) normChanged = true;
    // The skip record, the same way: a malformed day is dropped, never repaired,
    // and only a blob that actually changed is persisted.
    const skipsBefore = JSON.stringify(parsed.skips);
    parsed.skips = cleanSkips(parsed.skips);
    if (JSON.stringify(parsed.skips) !== skipsBefore) normChanged = true;
    // The connector's ledger, the same way (cleanInbox): normalised, and the
    // blob persisted only when that changed something.
    const inboxBefore = JSON.stringify(parsed.inbox);
    parsed.inbox = cleanInbox(parsed.inbox);
    if (JSON.stringify(parsed.inbox) !== inboxBefore) normChanged = true;
    // Scheduled-cardio ROWS, normalised like sessions. A row without a usable id
    // is DROPPED rather than repaired: the id is the join key the Home tick writes
    // into the cardio log as planId, and `undefined === undefined` would let one
    // imported walk tick every id-less row at once.
    const cardioPlanBefore = JSON.stringify(parsed.cardioPlan);
    parsed.cardioPlan = parsed.cardioPlan
      .filter((r) => r && typeof r === 'object' && !Array.isArray(r) && entityIdSafe(r.id) && typeof r.type === 'string' && r.type)
      .map((r) => ({
        ...r,
        days: (Array.isArray(r.days) ? r.days : [])
          .map(Number)
          .filter((d) => Number.isInteger(d) && d >= 0 && d <= 6)
          .filter((d, i, a) => a.indexOf(d) === i)
          .sort((a, b) => a - b),
        duration: Math.min(1440, Math.max(0, Math.round(Number(r.duration) || 0))),
      }));
    if (JSON.stringify(parsed.cardioPlan) !== cardioPlanBefore) normChanged = true;
    // Logged cardio ROWS, the same way: the two figures a week total adds up are
    // NUMBERS. A string from a backup or a pull turned `s + c.duration` into
    // string concatenation — markup in the Cardio tab's stat box, in Home's
    // data-count attribute and on the Compare panel. A legal figure is kept
    // exactly as it is (a watch import can carry a fraction); anything else is 0.
    const cardioBefore = JSON.stringify(parsed.cardio);
    const figure = (v) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : 0; };
    parsed.cardio = parsed.cardio
      .filter((r) => r && typeof r === 'object' && !Array.isArray(r))
      .map((r) => ({ ...r, duration: figure(r.duration), calories: figure(r.calories) }));
    if (JSON.stringify(parsed.cardio) !== cardioBefore) normChanged = true;

    // Migration: backfill missing fields + add any new seed exercises
    const seedByName = Object.fromEntries(SEED_EXERCISES.map((e) => [e.name, e]));
    let migrated = false;
    if (normChanged) migrated = true;   // persist the normalised shape: exportRaw() pushes the STORED string, not STATE

    // v210 cut the eleven alternate skins down to the two brand modes. This has
    // to REWRITE the stored value, not just correct it in memory: the blob is
    // synced whole, so a `nebula` left in localStorage keeps travelling to the
    // cloud and back and every future load has to keep guessing. Hence the
    // `migrated` flag below — that is what persists it. The two pale skins land
    // on light; everything else was a dark surface.
    {
      const want = canonicalTheme(parsed.prefs.theme);
      if (parsed.prefs.theme !== want) { parsed.prefs.theme = want; migrated = true; }
    }

    // Build a set of exerciseIds that have logged sessions (used for inMyList migration)
    const exercisesWithSessions = new Set((parsed.sessions || []).map((s) => s.exerciseId));

    // Recipes from v286–v290 stored `qty` as a NUMERIC MULTIPLIER over the row's
    // figures ("2 × egg"). Since v291 the row's figures ARE the amount used and
    // qty is a text label — so an old multiplier is folded into the figures
    // once, keeping every total the user saw, and the label is blanked.
    (parsed.recipes || []).forEach((r) => {
      (r && Array.isArray(r.items) ? r.items : []).forEach((it) => {
        if (!it || typeof it.qty !== 'number') return;
        const q = Number.isFinite(it.qty) ? Math.max(0, it.qty) : 1;
        if (q !== 1) ['calories', 'protein', 'carbs', 'fat'].forEach((k) => { it[k] = Math.round((Number(it[k]) || 0) * q * 10) / 10; });
        it.qty = '';
        migrated = true;
      });
    });

    parsed.exercises.forEach((ex) => {
      if (ex.imageSlug === undefined) { ex.imageSlug = null; migrated = true; }
      // An inline base64 string is moved to the side store by
      // withImageAccessors() below; flag the blob so the rewrite without it
      // is persisted. (Older blobs also carried `customImage: null`; that key
      // simply disappears on the same rewrite.)
      if (typeof ex.customImage === 'string' && ex.customImage) migrated = true;
      if (ex.imagePath === undefined) { ex.imagePath = null; migrated = true; }
      if (ex.machineType === undefined) { ex.machineType = null; migrated = true; }

      const seed = seedByName[ex.name];
      if (!ex.isCustom && seed && !ex.imageSlug && seed.imageSlug) {
        ex.imageSlug = seed.imageSlug;
        migrated = true;
      }

      // inMyList: custom exercises and ones the user has already used go to "my list"
      if (ex.inMyList === undefined) {
        ex.inMyList = !!ex.isCustom || exercisesWithSessions.has(ex.id);
        migrated = true;
      }
    });

    // Drop the legacy machine names that have been superseded (only when there
    // isn't an entry already using the new name).
    const beforeCount = parsed.exercises.length;
    parsed.exercises = parsed.exercises.filter((ex) => {
      if (ex.isCustom) return true;
      if (MACHINE_OLD_NAMES.has(ex.name) && !MACHINE_NEW_NAMES.has(ex.name)) return false;
      return true;
    });
    if (parsed.exercises.length !== beforeCount) migrated = true;

    // Refresh existing entries to point at the new machine illustrations, or add
    // them if missing. Idempotent — safe to run on every load.
    const exByName = Object.fromEntries(parsed.exercises.map((e) => [e.name, e]));
    MACHINE_SEED.forEach((m) => {
      const existing = exByName[m.name];
      if (existing && !existing.isCustom) {
        if (existing.machineType !== m.machineType) { existing.machineType = m.machineType; migrated = true; }
        if (existing.imageSlug !== (m.imageSlug || null)) { existing.imageSlug = m.imageSlug || null; migrated = true; }
        if (existing.category !== m.category) { existing.category = m.category; migrated = true; }
      } else if (!existing) {
        parsed.exercises.push({
          id: uid(),
          name: m.name,
          category: m.category,
          imageSlug: m.imageSlug || null,
          machineType: m.machineType,
          customImage: null,
          isCustom: false,
          inMyList: false,
          createdAt: new Date().toISOString(),
        });
        migrated = true;
      }
    });

    // Add any seed exercises that are missing for this user (new ones added in updates)
    const existingSeedNames = new Set(
      parsed.exercises.filter((e) => !e.isCustom).map((e) => e.name)
    );
    SEED_EXERCISES.forEach((seed) => {
      if (!existingSeedNames.has(seed.name)) {
        parsed.exercises.push({
          id: uid(),
          name: seed.name,
          category: seed.category,
          imageSlug: seed.imageSlug || null,
          machineType: null,
          customImage: null,
          isCustom: false,
          inMyList: false,
          createdAt: new Date().toISOString(),
        });
        migrated = true;
      }
    });

    withImageAccessors(parsed);   // moves inline photos out before the rewrite below
    if (migrated) {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(parsed));
      } catch (_) {
        // Deliberately swallowed, and deliberately NOT rethrown into the outer
        // catch: that catch means "this blob is unreadable" and would quarantine
        // a healthy one. The migration already applied in memory.
      }
    }

    return parsed;
  } catch (err) {
    // DO NOT overwrite the stored blob here. It may well be recoverable — a
    // truncated write, a quota-failed partial, a transient JSON error — and
    // replacing it with defaultState() is exactly how a recoverable glitch
    // becomes PERMANENT data loss (and then syncs that loss to the cloud).
    //
    // Instead: quarantine a copy, run READ-ONLY (save()/saveLocal() refuse to
    // write while this flag is set), and tell the app so it can warn the user.
    STATE_LOAD_FAILED = true;
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) localStorage.setItem(VAULT_KEYS.corrupt, raw);   // the registry's spelling — the one logout clears
    } catch (_) { /* quarantine is best-effort; never block the boot */ }
    console.error('[VAULT] Stored data could not be parsed — running READ-ONLY to protect it.', err);
    try {
      if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('vault:load-failed'));
    } catch (_) {}
    return defaultState();   // in-memory only — never persisted while READ-ONLY
  }
}

// ==========================================================================
// CUSTOM-EXERCISE IMAGES LIVE BESIDE THE BLOB, NOT IN IT.
//
// Each photo is one localStorage key ('vault_img_<exerciseId>' → data URL) and
// every exercise object carries `customImage` as a NON-ENUMERABLE accessor onto
// that key. Readers and writers see the same property they always did;
// JSON.stringify(STATE) does not. What that buys:
//   · every save() writes the text blob, not the photos — a set commit no longer
//     stringifies multi-MB of base64 on the main thread;
//   · the pre-sync snapshot and the corrupt-blob copy are text too, so they fit;
//   · a cloud pull replaces the blob and LEAVES THE PHOTOS ALONE — they no
//     longer vanish after every foreground sync until the next heal;
//   · healing a photo from the bucket writes one key, not the whole blob.
// An inline `customImage` string found in a stored/imported/pulled blob (older
// builds, backups, another device's un-backed-up photo) is moved into the side
// store on load. The upload payload re-attaches un-backed-up photos so they
// still travel until the bucket has them (see Cloud.pushOnce).
// ==========================================================================
const IMG_KEY = VAULT_KEYS.img;
const IMG_AT_KEY = VAULT_KEYS.imgAt;
// True while this file evaluates (loadState may move inline photos out of a
// stored blob); a quota failure in that window has no listener yet in app.js,
// so it is remembered here and init() re-raises it — see DB.bootSaveFailed.
let BOOTING = true;
let BOOT_SAVE_FAILED = false;
function imgGet(id) { try { return localStorage.getItem(IMG_KEY + id) || null; } catch (_) { return null; } }
function imgSet(id, dataUrl) {
  try {
    if (dataUrl) localStorage.setItem(IMG_KEY + id, String(dataUrl));
    else localStorage.removeItem(IMG_KEY + id);
    return true;
  } catch (err) {
    // quota — report exactly like a blob write so the user is told. During this
    // file's own evaluation the event has no listener; keep the fact for init().
    if (BOOTING) BOOT_SAVE_FAILED = true;
    try { window.dispatchEvent(new CustomEvent('vault:save-failed', { detail: { quota: true } })); } catch (_) {}
    return false;
  }
}
// The stamp beside each side-store photo: the blob's `imageAt` at the moment the
// photo was stored here. It is how a device tells a photo it holds from a photo
// the account no longer has (removed elsewhere) or has replaced elsewhere.
function imgAtGet(id) { try { return localStorage.getItem(IMG_AT_KEY + id) || null; } catch (_) { return null; } }
function imgAtSet(id, at) { try { if (at) localStorage.setItem(IMG_AT_KEY + id, String(at)); else localStorage.removeItem(IMG_AT_KEY + id); } catch (_) {} }
function defineImgAccessor(ex) {
  if (!ex || typeof ex !== 'object' || !ex.id) return;
  const d = Object.getOwnPropertyDescriptor(ex, 'customImage');
  if (d && d.get) return;                        // already wired
  if (d) {
    // an inline value from an older blob, a backup file or a pull — move it.
    // If the side store refuses it (quota), the photo STAYS inline and no
    // accessor is defined: deleting it first would have persisted the blob
    // without the photo on exactly the phone that is already full.
    if (typeof d.value === 'string' && d.value) {
      if (!imgSet(ex.id, d.value)) return;
      imgAtSet(ex.id, ex.imageAt || null);
    }
    delete ex.customImage;
  } else if (ex.isCustom) {
    // No inline photo in this blob. Reconcile what THIS device holds with what
    // the account says — a pull replaces the blob but not the side store:
    //   · imageCleared with no imageAt → the photo was removed elsewhere; drop it
    //     (legacy blobs never carry imageCleared, so an old un-backed-up photo
    //     is never mistaken for a removed one);
    //   · a different imageAt from the one this copy was stored under → it was
    //     replaced elsewhere; drop it and let the boot heal refetch the bucket.
    const have = imgGet(ex.id);
    if (have) {
      const at = imgAtGet(ex.id);
      if (ex.imageCleared && !ex.imageAt) { imgSet(ex.id, null); imgAtSet(ex.id, null); }
      else if (ex.imageAt && at !== ex.imageAt) { imgSet(ex.id, null); imgAtSet(ex.id, null); }   // a null stamp is UNKNOWN, so it counts as different
    }
  }
  Object.defineProperty(ex, 'customImage', {
    get() { return imgGet(this.id); },
    set(v) { imgSet(this.id, v); },
    enumerable: false, configurable: true,
  });
}
function withImageAccessors(state) {
  try { (state && state.exercises || []).forEach(defineImgAccessor); } catch (_) {}
  return state;
}
// Drop side keys whose exercise no longer exists (deleted elsewhere, or a
// backup restored without it). NEVER while READ-ONLY: the in-memory default
// state has none of the user's exercises, and pruning against it would erase
// every photo on the device.
function imgPrune() {
  if (STATE_LOAD_FAILED) return;
  try {
    const keep = new Set((STATE.exercises || []).map((e) => e.id));
    Object.keys(localStorage).forEach((k) => {
      // Both prefixes named, neither derived from the other: nothing here relies
      // on 'vault_img_at_' happening to start with 'vault_img_'.
      const id = k.indexOf(IMG_AT_KEY) === 0 ? k.slice(IMG_AT_KEY.length)
        : k.indexOf(IMG_KEY) === 0 ? k.slice(IMG_KEY.length) : null;
      if (id !== null && !keep.has(id)) localStorage.removeItem(k);
    });
  } catch (_) {}
}

// PRE-PAINT MIRROR. index.html reads this tiny key in an inline script before
// the static body paints, so a light-theme or Arabic user never sees the black,
// English, left-to-right frame that used to precede app.js on a cold start.
// It is a mirror of prefs, never a source: the blob stays the truth.
function mirrorUi(extra) {
  try {
    const p = (STATE && STATE.prefs) || {};
    let cur = {}; try { cur = JSON.parse(localStorage.getItem(VAULT_KEYS.ui) || '{}') || {}; } catch (_) {}
    localStorage.setItem(VAULT_KEYS.ui, JSON.stringify({ ...cur, ...(extra || {}), theme: p.theme, lang: p.lang, textLg: p.textLg === true }));
  } catch (_) {}
}
let lastSaveResult = { ok: true, code: null, savedAt: '' };
let STATE = withImageAccessors(loadState());
let lastStoreBytes = null;
try { lastStoreBytes = localStorage.getItem(STORAGE_KEY); } catch (_) {}
BOOTING = false;
mirrorUi();
imgPrune();

// The one low-level write. Returns true when the bytes actually landed.
//
// Two failure modes are handled here rather than at ~55 call sites:
//   READ-ONLY  — the stored blob failed to parse; writing would destroy it.
//   QUOTA      — localStorage is full; the write throws. Silently swallowing
//                that means the app looks like it is saving while persisting
//                NOTHING, and every set logged afterwards is lost on reload.
function writeStore() {
  if (STATE_LOAD_FAILED) {
    lastSaveResult = { ok: false, code: 'READ_ONLY', savedAt: lastSaveResult.savedAt };
    console.error('[VAULT] Refusing to write: stored data is unreadable (READ-ONLY mode).');
    // Say so to the app, exactly like the quota branch below. This branch only
    // logged, so a corrupt store looked like a working app that saved nothing.
    try {
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('vault:save-failed', { detail: { quota: false, readonly: true } }));
      }
    } catch (_) {}
    return false;
  }
  try {
    const bytes = JSON.stringify(STATE);
    localStorage.setItem(STORAGE_KEY, bytes);
    lastStoreBytes = bytes;
    lastSaveResult = { ok: true, code: null, savedAt: new Date().toISOString() };
    try { window.dispatchEvent(new CustomEvent('vault:save-state')); } catch (_) {}
    return true;
  } catch (err) {
    const quota = err && (err.name === 'QuotaExceededError' ||
      err.name === 'NS_ERROR_DOM_QUOTA_REACHED' || err.code === 22 || err.code === 1014);
    lastSaveResult = { ok: false, code: quota ? 'QUOTA' : 'WRITE_FAILED', savedAt: lastSaveResult.savedAt };
    console.error('[VAULT] Save FAILED' + (quota ? ' (storage full)' : ''), err);
    try {
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('vault:save-failed', { detail: { quota: !!quota } }));
      }
    } catch (_) {}
    return false;
  }
}

function save() {
  if (!writeStore()) return Object.assign({}, lastSaveResult);
  // Notify the cloud-sync layer (if present + logged in) to push the change.
  if (typeof window !== 'undefined' && window.Cloud && window.Cloud.onLocalChange) {
    window.Cloud.onLocalChange();
  }
  return Object.assign({}, lastSaveResult);
}

// Persist WITHOUT telling the sync layer anything changed.
//
// Only for HOUSEKEEPING writes — data the device re-derives for itself (a Health
// Connect cache refresh, the global-exercise merge, the onboarding flag). These
// used to go through save(), which sets the sync "dirty" flag. On boot that
// happens BEFORE bootSync's network pull resolves, so bootSync would see
// `remoteNewer && isDirty` and report a CONFLICT that the user never caused —
// and choosing "Keep this device" then force-pushes over a NEWER cloud blob,
// skipping the empty-blob guard and the version compare. That is the same class
// of silent overwrite that once destroyed every custom exercise image.
//
// Nothing is lost by not flagging: these values are re-derivable, and they ride
// along in the payload of the next genuine user edit.
function saveLocal() {
  writeStore();
  return Object.assign({}, lastSaveResult);
}

// Re-read the whole state from localStorage. Used after cloud sync replaces the
// stored blob, so the in-memory STATE reflects the freshly pulled data.
function reloadState() {
  undoEntries.length = 0;
  // A cloud pull / backup restore / reset has DELIBERATELY replaced the stored
  // blob, so clear READ-ONLY mode first and let loadState() re-decide. Without
  // this, a device that once hit a corrupt blob could never be recovered — even
  // by pulling a known-good copy from the cloud.
  STATE_LOAD_FAILED = false;
  STATE = withImageAccessors(loadState());
  try { lastStoreBytes = localStorage.getItem(STORAGE_KEY); } catch (_) {}
  lastSaveResult = { ok: !STATE_LOAD_FAILED, code: STATE_LOAD_FAILED ? 'READ_ONLY' : null, savedAt: '' };
  try { window.dispatchEvent(new CustomEvent('vault:save-state')); } catch (_) {}
  imgPrune();
}

// THE WAY BACK from a whole-blob replacement whose LOAD failed. The import and
// the pull both write the new bytes and then reload; a load that throws leaves
// the device READ-ONLY on those bytes — and loadState has already copied them
// over the quarantine slot. Both keys go back to what they held, and the reload
// re-decides from the old bytes. A null snapshot value means the key was absent.
function storeSnapshot() {
  try { return { store: localStorage.getItem(STORAGE_KEY), corrupt: localStorage.getItem(VAULT_KEYS.corrupt) }; }
  catch (_) { return { store: null, corrupt: null }; }
}
function restoreStore(snap) {
  try {
    if (snap.store == null) localStorage.removeItem(STORAGE_KEY); else localStorage.setItem(STORAGE_KEY, snap.store);
    if (snap.corrupt == null) localStorage.removeItem(VAULT_KEYS.corrupt); else localStorage.setItem(VAULT_KEYS.corrupt, snap.corrupt);
  } catch (_) {}
  reloadState();
}

// ==========================================================================
// Public API
// ==========================================================================

// Only feature-owned slices participate in transactions; unrelated records are
// never restored by Undo. The stack is ephemeral and invalidated by reload.
const undoEntries = [];
// Forget every undo that would bring back anything of `id`: an entry whose
// before or after names it. For the writes that change what an entry points
// at from OUTSIDE the ledger (DB.exercises.remove purges sessions with a raw
// save). Ids are entityIdSafe, so the quoted form cannot match anything else.
function forgetUndoOf(id) {
  const key = JSON.stringify(String(id));
  for (let i = undoEntries.length - 1; i >= 0; i--) {
    if (JSON.stringify([undoEntries[i].before, undoEntries[i].after]).includes(key)) undoEntries.splice(i, 1);
  }
}
const copyData = value => value == null ? value : JSON.parse(JSON.stringify(value));
// CARRY a field written OUTSIDE the ledger into the ledger's snapshots of the
// recipes slice (v420): the «shared» marker and `noAuto`. DB.undo.apply refuses
// an entry whose `after` no longer equals the slice, and automatic sharing
// writes the marker a few seconds after every saved recipe — without this,
// every recipes Undo in «آخر التعديلات» (an edit, an add, a delete) answered
// STALE from then on, and blocked the older entries behind it. The snapshots
// then say what the slice says about the server; the field itself is never
// undone (an Undo cannot un-publish). `value` undefined deletes the field, as
// the writers do, so the key order stays in step with the slice.
function carryRecipeField(id, key, value) {
  for (const e of undoEntries) {
    if (e.read() !== STATE.recipes) continue;
    for (const snap of [e.before, e.after]) {
      const r = Array.isArray(snap) ? snap.find(x => x && x.id === id) : null;
      if (!r) continue;
      if (value === undefined) delete r[key]; else r[key] = copyData(value);
    }
  }
}
const operationOwner = () => typeof Cloud !== 'undefined' && Cloud.getLastUid ? Cloud.getLastUid() : '';
function changeSlice(read, write, next, label, remember = true) {
  // A REFUSAL NOBODY RECORDED IS A REFUSAL NOBODY CAN EXPLAIN. This returned
  // STALE to its caller and left `lastSaveResult` untouched, so DB.saveState()
  // still read {ok:true} and the save centre said "the latest change was not
  // saved" instead of "another window changed this". The result object is this
  // layer's one public answer about the last write; a write that was refused
  // has to be in it.
  try {
    if (localStorage.getItem(STORAGE_KEY) !== lastStoreBytes) {
      lastSaveResult = { ok: false, code: 'STALE', savedAt: lastSaveResult.savedAt };
      try { window.dispatchEvent(new CustomEvent('vault:save-state')); } catch (_) {}
      return { ok: false, code: 'STALE' };
    }
  } catch (_) { return { ok: false, code: 'WRITE_FAILED' }; }
  const before = copyData(read());
  if (JSON.stringify(before) === JSON.stringify(next)) return { ok: true, changed: false };
  write(copyData(next));
  const result = save();
  if (!result.ok) { write(before); return result; }
  const token = uid();
  if (remember) {
    undoEntries.push({ token, owner: operationOwner(), time: Date.now(), label, read, write, before, after: copyData(next) });
    while (undoEntries.length > 5 || JSON.stringify(undoEntries).length > 131072) undoEntries.shift();
  }
  return { ok: true, changed: true, undoToken: remember ? token : null };
}
function validDay(day) {
  // eslint-disable-next-line vault/no-utc-calendar-day -- a VALIDITY round-trip: parse and format are both UTC here, so a real date comes back unchanged and 2026-02-30 does not
  return /^\d{4}-\d{2}-\d{2}$/.test(day) && !isNaN(Date.parse(day)) && new Date(day).toISOString().slice(0, 10) === day;
}
// A food figure as the single-row write paths store it: finite and inside the
// 0–100000 range cleanMealItems and foodLogs.update already hold, anything
// else 0. CLAMPED, never refused, at these doors: every caller of foodLogs.add
// (the AI cards, barcode, voice, the library) treats it as a write that cannot
// fail, and the two entry forms refuse a negative themselves before calling.
function foodFigure(v) {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(100000, Math.max(0, n)) : 0;
}
// A serving count is a multiplier: (0, 20], the range foodLogs.update enforces.
// Number(-2) || 1 is -2, and a negative multiplier credits the day back.
function foodServings(v) {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.min(20, n) : 1;
}
// A LONE UTF-16 SURROGATE NEVER REACHES THE BLOB. Postgres jsonb refuses an
// unpaired \ud83d escape, so one such name would fail the whole sync push; a
// slice by code unit (ours at 80/24, the Worker's at 60) cuts an emoji in half
// and leaves exactly that. Applied AFTER any slice; a whole pair is kept.
// A loop, not a lookbehind regex: WebKit before 16.4 refuses `(?<!` at PARSE
// time, which would stop this whole file — and every DB.* with it — rather
// than one feature (the review of the fixes).
function wellFormedText(s) {
  s = String(s);
  if (!/[\uD800-\uDFFF]/.test(s)) return s;
  let out = '';
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c >= 0xD800 && c <= 0xDBFF) {
      const n = s.charCodeAt(i + 1);
      if (n >= 0xDC00 && n <= 0xDFFF) { out += s[i] + s[i + 1]; i++; }
      continue;
    }
    if (c >= 0xDC00 && c <= 0xDFFF) continue;
    out += s[i];
  }
  return out;
}
function cleanMealItems(items) {
  if (!Array.isArray(items) || !items.length || items.length > 30) return null;
  if (items.some(it => !it || typeof it !== 'object' || Array.isArray(it))) return null;
  const clean = items.map(it => ({ ...copyData(it), id: entityIdSafe(it.id) ? it.id : uid(),
    name: wellFormedText(String(it.name || '').trim().slice(0, 80)).trim(), servings: Number(it.servings ?? 1),
    calories: Number(it.calories || 0), protein: Number(it.protein || 0), carbs: Number(it.carbs || 0), fat: Number(it.fat || 0) }));
  return clean.every(it => it.name && it.servings > 0 && it.servings <= 20 && (!it.purchase ||
    Number.isFinite(it.purchase.quantity) && it.purchase.quantity > 0 && it.purchase.quantity <= 10000000 &&
    ['g','kg','ml','l','piece'].includes(it.purchase.unit) && ['raw','cooked','unspecified'].includes(it.purchase.preparation)) &&
    ['calories','protein','carbs','fat'].every(k => Number.isFinite(it[k]) && it[k] >= 0 && it[k] <= 100000)) ? clean : null;
}
// A RECIPE'S «SHARED» MARKER (v419): {id, at} — the published copy's id on the
// server (shared_recipes) and when it was published, written only by
// DB.recipes.setShared. A marker that is not one (an unsafe id, a missing,
// unreadable or over-long stamp) is DELETED on the way in, never refused with
// its blob: its id reaches a withdraw call and the view's «Stop sharing».
// Unknown fields of a valid marker ride through, as everywhere in the blob.
// Since v420 a marker may also carry `sig` — 8 hex characters naming the
// content that was published — and one without it is still a valid marker:
// this test is unchanged, and setShared is the one door that judges a sig.
// loadState() calls this at BOOT, from `let STATE = …loadState()` above: it may
// read no const declared below that line (the HC_REFUSED_DAYS reason).
function recipeSharedOk(s) {
  return !!s && typeof s === 'object' && !Array.isArray(s) && entityIdSafe(s.id) &&
    typeof s.at === 'string' && s.at.length <= 40 && !isNaN(Date.parse(s.at));
}
function cleanRecipeShared(r) {
  if (!r || typeof r !== 'object' || !('shared' in r) || recipeSharedOk(r.shared)) return false;
  delete r.shared;
  return true;
}
// A RECIPE'S SOURCE LINK (v425): the YouTube / TikTok / Instagram link that
// «استخراج وصفة» read the recipe from, kept on the recipe so its view can open
// the clip again. Accepted only as the exact string the user typed, and only
// when the import itself would have taken it: https, at most 300 characters,
// and a host FoodAI.rxLinkKind names — the SAME list, host for host
// (scripts/test-plan-import.js holds this list, foodai's and the Worker's
// equal). Nothing else: no javascript:, no http:, no other host. The view
// re-checks at draw (a blob can be imported), so an href is never anything
// but one of these.
function recipeLinkOk(url) {
  if (typeof url !== 'string' || !url || url.length > 300) return false;
  let u;
  try { u = new URL(url); } catch (_) { return false; }
  if (u.protocol !== 'https:') return false;
  return ['youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtu.be',
    'tiktok.com', 'www.tiktok.com', 'm.tiktok.com', 'vm.tiktok.com', 'vt.tiktok.com',
    'instagram.com', 'www.instagram.com'].indexOf(u.hostname) !== -1;
}

const DB = {
  search: {
    // ة → ه is the fold that was missing, and it was measured rather than
    // assumed: «تونه» found nothing while «تونة» found three, because the
    // catalogue's spelling and the typist's disagree on one letter. It is the
    // same class as the أ and ى folds already here.
    //
    // THE SYNONYM PASS CANONICALISES BOTH SIDES, which is what makes it
    // symmetric: the query and the catalogue entry are put through the same
    // table, so «فراخ» finds «دجاج» and a row named «فراخ» would be found by
    // «دجاج». It is per WORD, because the entries are phrases («صدر دجاج
    // مشوي») and only the word is the synonym. Read at call time through a
    // typeof guard: catalog.js loads before storage.js, but a guard costs
    // nothing and this file already guards every borrowed name that way.
    // fold() is the CHARACTER half on its own — case, width, digits, diacritics
    // and tatweel, the hamza/alef forms, ى and ة — and normalize() is fold plus
    // the food synonyms. Exercise search folds and nothing more: «فراخ» is
    // «دجاج» in a food search and means nothing in an exercise one. Exercise
    // search used to only lowercase, so the bare-alef «انكلاين», the way most
    // people type it, found none of the lifts the catalogue spells «إنكلاين».
    fold(value) {
      return String(value || '').toLowerCase().normalize('NFKC').replace(/[٠-٩۰-۹]/g, c => String('٠١٢٣٤٥٦٧٨٩'.includes(c) ? '٠١٢٣٤٥٦٧٨٩'.indexOf(c) : '۰۱۲۳۴۵۶۷۸۹'.indexOf(c)))
        .replace(/[\u064b-\u065f\u0670\u0640]/g, '').replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').trim();
    },
    normalize(value) {
      const base = this.fold(value);
      const syn = typeof FOOD_SYNONYMS !== 'undefined' ? FOOD_SYNONYMS : null;
      if (!syn || !base) return base;
      return base.split(/\s+/).map((w) => syn[w] || w).join(' ');
    },
    query(text, aliases = {}) {
      const q = this.normalize(text).slice(0, 160);
      if (!q) return [];
      const results = [], words = q.split(/\s+/);
      const add = (type, id, name, extra = '', date = '') => {
        const value = this.normalize(name + ' ' + extra);
        if (!words.every(word => value.includes(word))) return;
        const title = this.normalize(name);
        results.push({type, id, name, date, score: title === q ? 0 : title.startsWith(q) ? 1 : 2});
      };
      for (const ex of STATE.exercises) add('exercise',ex.id,ex.name,aliases[ex.id] || ex.category || '');
      for (const f of STATE.foods) add('food',f.id,f.name);
      for (const b of STATE.mealBundles || []) add('meal',b.id,b.name);
      for (const r of STATE.recipes || []) add('recipe',r.id,r.name);
      const exerciseNames = new Map(STATE.exercises.map(ex => [ex.id,ex.name]));
      for (const session of STATE.sessions) add('session',session.id,exerciseNames.get(session.exerciseId) || '',session.date + ' ' + (aliases[session.exerciseId] || ''),session.date);
      for (const date of Object.keys(STATE.foodLogs)) for (const food of STATE.foodLogs[date] || []) add('log',food.id,food.name,date,date);
      let date = q;
      if (q === 'today' || q === 'اليوم') date = todayISO();
      if (q === 'yesterday' || q === 'امس') { const d = new Date(); d.setDate(d.getDate()-1); date = `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`; }
      const match = q.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
      if (match) date = `${match[3]}-${match[2].padStart(2,'0')}-${match[1].padStart(2,'0')}`;
      if (validDay(date)) results.unshift({type:'date',id:date,date,name:date,score:-1});
      // THE CATALOGUE IS THE LAST GROUP, whatever its scores: the user's own
      // foods always rank above it. A new user who searched «رز» used to get
      // «no results» from an app that ships 219 dishes.
      return results.sort((a,b) => a.score-b.score || b.date.localeCompare(a.date)).slice(0,60).concat(this.catalog(text));
    },
    // The food catalogue (FOOD_PRESETS, plus the server presets once food.js
    // has merged them) matched by the SAME folding as query(), on both of a
    // preset's names. A preset the user already saved as a food is left out —
    // it is already above, under their own name. Read through typeof guards:
    // catalog.js loads before this file and food.js after, both long before
    // anyone types. `preset` is a copy of the figures, so a tap logs exactly
    // the row it showed even if the server catalogue lands in between.
    catalog(text, limit = 8) {
      const q = this.normalize(text).slice(0, 160);
      if (!q) return [];
      const words = q.split(/\s+/);
      // The catalogue is an EXTRA group: a search must never fail for want of
      // it. allFoodPresets() existing does not mean FOOD_PRESETS does (a page
      // or a test that loads food.js without catalog.js threw a ReferenceError
      // here and took the user's own results down with it).
      let presets = [];
      try { presets = typeof allFoodPresets === 'function' ? allFoodPresets() : typeof FOOD_PRESETS !== 'undefined' ? FOOD_PRESETS : []; } catch (_) { presets = []; }
      if (!Array.isArray(presets)) presets = [];
      const ar = (STATE.prefs && STATE.prefs.lang) === 'ar';
      const seen = new Set((STATE.foods || []).map(f => this.normalize(f.name)));
      const out = [];
      presets.forEach((p, i) => {
        if (!p || !p.en) return;
        const en = this.normalize(p.en), arName = this.normalize(p.ar);
        if (seen.has(en) || seen.has(arName)) return;
        const value = en + ' ' + arName;
        if (!words.every(word => value.includes(word))) return;
        seen.add(en); seen.add(arName);
        const title = ar ? arName : en;
        out.push({type:'catalog', id:String(i), name:ar ? p.ar : p.en, date:'', score:title === q ? 0 : title.startsWith(q) ? 1 : 2,
          preset:{en:p.en, ar:p.ar, s:p.s || '', sa:p.sa || '', cal:Number(p.cal) || 0, pro:Number(p.pro) || 0, carb:Number(p.carb) || 0, f:Number(p.f) || 0}});
      });
      return out.sort((a,b) => a.score-b.score).slice(0,limit);
    },
  },
  // ── THE ROUTINE, DERIVED ─────────────────────────────────────────────────
  //
  // What time you usually train, which weekdays you actually turn up on, how
  // many sessions a normal week holds for you. Every one of those is already
  // implied by the sessions in the blob, so NONE of it is stored: there is no
  // new key, no new blob field, nothing to migrate, nothing that can go stale
  // or disagree with the log it came from, and nothing extra to sync.
  //
  // ⚠️ THE HABIT IS WHAT YOU DID, NOT WHAT YOU PLANNED. The plan already says
  // which days are training days; asking it would only tell us what the user
  // once intended. These answers come from `createdAt` and `date` on real
  // sessions, which is why they can disagree with the plan - and that
  // disagreement is the whole point of a weekly review.
  //
  // Everything is null rather than a guess when there is not enough to say so.
  // A "usual hour" derived from two sessions is not a habit, it is two numbers.
  routine: {
    WINDOW: 56,          // eight weeks: long enough to average, short enough to be current
    MIN_SESSIONS: 6,     // under this there is no habit to report

    get() {
      const from = addDaysISO(todayISO(), -this.WINDOW);
      const rows = STATE.sessions.filter((s) => s.date >= from);
      if (rows.length < this.MIN_SESSIONS) return { enough: false, sessions: rows.length };

      // The HOUR comes from createdAt, which is when the row was written -
      // i.e. when you were actually in the gym. `date` is a calendar day and
      // carries no time at all.
      const hours = rows.map((s) => {
        const d = new Date(s.createdAt);
        return Number.isFinite(d.getTime()) ? d.getHours() : null;
      }).filter((h) => h !== null);
      // The MODE, not the mean: an average of 07:00 and 19:00 is 13:00, which
      // is a time this person has never trained.
      const byHour = {};
      hours.forEach((h) => { byHour[h] = (byHour[h] || 0) + 1; });
      const usualHour = hours.length ? Number(Object.keys(byHour).sort((a, b) => byHour[b] - byHour[a])[0]) : null;

      // DAYS are counted once each, not once per exercise: five exercises on a
      // Monday are one Monday.
      const days = [...new Set(rows.map((s) => s.date))];
      const byDow = {};
      days.forEach((iso) => { const d = new Date(iso + 'T12:00:00'); byDow[d.getDay()] = (byDow[d.getDay()] || 0) + 1; });
      const weeks = Math.max(1, Math.round(this.WINDOW / 7));
      // A weekday counts as usual when it carries at least a third of the
      // weeks - below that it is an exception, not a routine.
      const usualDays = Object.keys(byDow).map(Number).filter((d) => byDow[d] >= Math.max(2, weeks / 3)).sort();

      return {
        enough: true,
        sessions: rows.length,
        trainingDays: days.length,
        perWeek: Math.round((days.length / weeks) * 10) / 10,
        usualHour,
        usualDays,
        lastDate: days.sort().pop() || null,
      };
    },
  },

  undo: {
    list() {
      const owner = operationOwner();
      if (undoEntries.some(e => e.owner !== owner)) undoEntries.length = 0;
      while (undoEntries.length && Date.now() - undoEntries[0].time > 1800000) undoEntries.shift();
      return undoEntries.slice().reverse().map(({ token, label, time }) => ({ token, label, time }));
    },
    clear() { undoEntries.length = 0; },
    apply(token) {
      this.list();
      const entry = undoEntries[undoEntries.length - 1];
      if (!entry || entry.token !== token || JSON.stringify(entry.read()) !== JSON.stringify(entry.after)) return { ok: false, code: 'STALE' };
      const result = changeSlice(entry.read, entry.write, entry.before, entry.label, false);
      if (result.ok) undoEntries.pop();
      return result;
    },
  },
  // A copy: views can inspect the write outcome without owning persistence.
  saveState() {
    return STATE_LOAD_FAILED
      ? { ok: false, code: 'READ_ONLY', savedAt: lastSaveResult.savedAt }
      : Object.assign({}, lastSaveResult);
  },
  // For Compare page / debugging
  getAll() { return STATE; },

  // ----- User preferences -----
  prefs: {
    get() { return STATE.prefs || { lang: 'en', theme: 'dark', unit: 'kg' }; },
    // No `langPicked` companion flag any more: nothing needs to know whether the
    // choice was deliberate, because the app never asks. A fresh install gets
    // detectLang() and the login screen's ar/en toggle changes it.
    setLang(lang) { STATE.prefs.lang = lang === 'ar' ? 'ar' : 'en'; save(); mirrorUi(); },   // clamped like setUnit: the value reaches an href
    setTheme(theme) { STATE.prefs.theme = canonicalTheme(theme); save(); mirrorUi(); },
    mirrorUi(extra) { mirrorUi(extra); },
    setUnit(unit) { STATE.prefs.unit = unit === 'lb' ? 'lb' : 'kg'; save(); },
    // The three-way name mode; the boolean is kept in step for anything older.
    setExNames(mode) { const m = (mode === 'en' || mode === 'ar') ? mode : 'translit'; STATE.prefs.exNames = m; STATE.prefs.translateExercises = m !== 'en'; save(); },
    // Default rest between sets. Set from the idle rest bar's ±15; the live ±15
    // only move the running clock. 15 s to 10 min, whole seconds.
    // Haptics. Default ON: the buzz confirms a tap the thumb made without
    // looking, which is the whole gesture on the run screen. Stored as a
    // preference rather than read from the OS because there is no OS setting to
    // read - navigator.vibrate is silently ignored where it is unwanted, which
    // looks identical to a feature that does not work.
    haptics() { return STATE.prefs.haptics !== false; },
    setHaptics(on) { STATE.prefs.haptics = !!on; save(); },
    // The week whose review has been shown, as that week's START date. A
    // boolean would have to be reset by something, and whatever reset it would
    // be a second place that decides when a week ends.
    // LARGER TEXT. The app is written in pixels throughout - there is no rem
    // root to scale and no text-size-adjust - so honouring the OS font size
    // would mean rewriting thousands of declarations. What IS possible is this:
    // the type scale is already ELEVEN tokens, so raising those eleven raises
    // every size in the app from one place.
    textLg() { return STATE.prefs.textLg === true; },
    setTextLg(on) { STATE.prefs.textLg = !!on; save(); mirrorUi(); },
    reviewSeen() { return STATE.prefs.reviewSeen || ''; },
    // Housekeeping, like setOnboarded: written at load + 400 ms, BEFORE the boot
    // pull answers, where a dirty flag becomes a conflict the user never made.
    // The stamp rides along with the next genuine edit (see saveLocal).
    setReviewSeen(iso) { STATE.prefs.reviewSeen = String(iso || ''); saveLocal(); },
    reviewOff() { return STATE.prefs.reviewOff === true; },
    setReviewOff(off) { STATE.prefs.reviewOff = !!off; save(); },
    // AUTOMATIC RECIPE SHARING (v420). Default ON: every recipe a signed-in
    // user saves is sent for the automatic review and published without their
    // name, so an older blob — which has neither field — reads as on and unseen
    // and needs no migration. Both are read STRICTLY (`!== false`, `=== true`):
    // the values arrive from the synced blob and from imported backups, where
    // 0, '' or "false" must not read as a choice nobody made. The choice follows
    // the account (save). «Seen» records that the one-time notice was shown: it
    // is housekeeping, like setOnboarded, and rides along with the next genuine
    // edit (saveLocal) instead of marking the blob dirty by itself.
    autoShare() { return STATE.prefs.autoShare !== false; },
    setAutoShare(on) { STATE.prefs.autoShare = !!on; save(); },
    autoShareSeen() { return STATE.prefs.autoShareSeen === true; },
    setAutoShareSeen() { STATE.prefs.autoShareSeen = true; saveLocal(); },
    setRestSec(sec) { const n = Math.round(Number(sec)); STATE.prefs.restSec = Number.isFinite(n) ? Math.min(600, Math.max(15, n)) : 90; save(); },
    // THE TWO GOALS (v410) — the pace line on the Cardio hero and the line on
    // the Sleep hero. Whole minutes, clamped where they are READ as well as
    // where they are written: the value arrives from the synced blob and from
    // imported backups, and an older blob has neither field, so absence is the
    // default and no migration is needed. Edited from the hero's own goal
    // button and from the Settings «goals» rows, through one sheet.
    cardioGoal() { const n = Math.round(Number(STATE.prefs.cardioGoal)); return Number.isFinite(n) && n > 0 ? Math.min(1200, Math.max(30, n)) : 150; },
    setCardioGoal(min) { const n = Math.round(Number(min)); STATE.prefs.cardioGoal = Number.isFinite(n) && n > 0 ? Math.min(1200, Math.max(30, n)) : 150; save(); },
    sleepGoal() { const n = Math.round(Number(STATE.prefs.sleepGoal)); return Number.isFinite(n) && n > 0 ? Math.min(720, Math.max(240, n)) : 480; },
    setSleepGoal(min) { const n = Math.round(Number(min)); STATE.prefs.sleepGoal = Number.isFinite(n) && n > 0 ? Math.min(720, Math.max(240, n)) : 480; save(); },
    // First-run welcome flow: true once the user has seen (or skipped) it.
    onboarded() { return !!(STATE.prefs && STATE.prefs.onboarded); },
    // Housekeeping: set during boot (app.js auto-flags existing users so an update
    // never re-shows onboarding), which is BEFORE bootCloud resolves — flagging the
    // blob dirty here is what manufactured false sync conflicts. It still reaches
    // the cloud, riding along with the next genuine edit (see saveLocal).
    setOnboarded() { STATE.prefs.onboarded = true; saveLocal(); },
  },

  // ----- Workout plan — CONTINUOUS ROTATION -----
  // STATE.plan = { mode:'rotation', cycle:[{name,exerciseIds}], trainingDays:[dow], anchor:'YYYY-MM-DD' }.
  // The workout for a date = cycle[(training days elapsed since anchor) mod cycle.length];
  // rest days (weekday ∉ trainingDays) have no workout. The cycle rolls across weeks — never reset.
  plan: {
    get() { return STATE.plan || { mode: 'rotation', cycle: [], trainingDays: [], anchor: null, ...RESET_PLAN_TAIL() }; },

    // THE single source of truth: what workout (or null=rest) falls on date D.
    workoutForDate(D) {
      const p = STATE.plan;
      if (!p || p.mode !== 'rotation' || !Array.isArray(p.cycle) || !p.cycle.length) return null;
      const td = Array.isArray(p.trainingDays) ? p.trainingDays : [];
      const iso = isoOf(D);
      const extra = extraMap(p);
      // The weekday check yields to an extra day — that is the ONLY thing that
      // lets a scheduled rest weekday carry a workout. It used to return here
      // unconditionally, which is why "train tomorrow's session now" could not
      // work no matter what it wrote: the answer for today was decided before
      // any per-date list was consulted.
      if (td.indexOf(D.getDay()) === -1 && !extra[iso]) return null;   // scheduled rest weekday
      const rest = restMap(p);
      if (rest[iso]) return null;                                  // user took this day off
      const anchor = p.anchor || todayISO();
      const a = new Date(anchor + 'T00:00:00');
      const a0 = new Date(a.getFullYear(), a.getMonth(), a.getDate());
      const d0 = new Date(D.getFullYear(), D.getMonth(), D.getDate());
      if (d0 < a0) return null;                                    // before the plan started
      const elapsed = trainingDaysBetween(anchor, D, td, rest, extra);
      const len = p.cycle.length;
      return p.cycle[((elapsed % len) + len) % len];
    },

    // ----- "not going today" -----
    // A day the user opted out of. It is NOT the same as a non-training weekday:
    // this one was scheduled and was declined, so it also has to stop advancing
    // the cycle (see trainingDaysBetween) or the workout it carried is forfeited.
    isRest(D) {
      const p = STATE.plan;
      if (!p) return false;
      return !!restMap(p)[typeof D === 'string' ? D : isoOf(D)];
    },
    setRest(D, on) {
      const iso = typeof D === 'string' ? D : isoOf(D);
      if (!STATE.plan) return false;
      if (!Array.isArray(STATE.plan.restDates)) STATE.plan.restDates = [];
      const list = STATE.plan.restDates;
      const at = list.indexOf(iso);
      if (on && at === -1) list.push(iso);
      else if (!on && at !== -1) list.splice(at, 1);
      else return this.isRest(iso);                    // no change, no write
      // Opposites: declaring a rest clears a day pulled in earlier (see setExtra).
      if (on && Array.isArray(STATE.plan.extraDates)) {
        const x = STATE.plan.extraDates.indexOf(iso);
        if (x !== -1) STATE.plan.extraDates.splice(x, 1);
      }
      // Unbounded growth would bloat a blob that is synced whole on every save,
      // but the cutoff CANNOT be a rolling year. The position in the cycle is
      // derived by walking from the plan's ANCHOR, so a rest date from three
      // years ago is still counted on every render — dropping it makes that day
      // count as elapsed again and shifts today and every future day forward by
      // one slot, with the entry that would undo it already deleted. Only dates
      // before the anchor are unreachable by the walk, and only those are safe
      // to drop. Sorted so the prune is a cheap prefix drop.
      list.sort();
      const cutoff = STATE.plan.anchor || todayISO();
      while (list.length && list[0] < cutoff) list.shift();
      save();
      return this.isRest(iso);
    },

    // ----- "training today after all" — the mirror of the two above -----
    // A weekday that is NOT in the rotation, pulled in for this one date. It
    // advances the cycle exactly like a normal training day, so the session it
    // takes is the one the next training day was going to carry and the whole
    // plan slides forward by a day. Nothing is skipped and nothing is lost.
    isExtra(D) {
      const p = STATE.plan;
      if (!p) return false;
      return !!extraMap(p)[typeof D === 'string' ? D : isoOf(D)];
    },
    setExtra(D, on) {
      const iso = typeof D === 'string' ? D : isoOf(D);
      if (!STATE.plan) return false;
      if (!Array.isArray(STATE.plan.extraDates)) STATE.plan.extraDates = [];
      const list = STATE.plan.extraDates;
      const at = list.indexOf(iso);
      if (on && at === -1) list.push(iso);
      else if (!on && at !== -1) list.splice(at, 1);
      else return this.isExtra(iso);                   // no change, no write
      // The two lists are opposites, so a date must never sit in both: "I am
      // training today" has to clear "I am not training today", or the rest
      // entry silently wins in workoutForDate and the pull-forward does nothing.
      if (on && Array.isArray(STATE.plan.restDates)) {
        const r = STATE.plan.restDates.indexOf(iso);
        if (r !== -1) STATE.plan.restDates.splice(r, 1);
      }
      // Anchor-relative, not a rolling year — see the note in setRest(). A
      // dropped extraDate is counted the same way in reverse: the walk stops
      // seeing a day it used to count, and everything after it slides back.
      list.sort();
      const cutoff = STATE.plan.anchor || todayISO();
      while (list.length && list[0] < cutoff) list.shift();
      save();
      return this.isExtra(iso);
    },

    // ----- the rest-day sheet's once-a-day gate -----
    // The sheet argues a case; arguing it twice in one day turns advice into
    // nuisance, and nuisance gets ignored. One ISO date, not a list — only
    // "was it already shown TODAY" is ever asked.
    restPromptedToday() { return !!STATE.plan && STATE.plan.restPromptAt === todayISO(); },
    markRestPrompted() {
      if (!STATE.plan) return;
      if (STATE.plan.restPromptAt === todayISO()) return;   // no write, no sync churn
      STATE.plan.restPromptAt = todayISO();
      saveLocal();   // a UI nag-guard, not user data — must not flag the blob dirty
    },

    // Replace the whole rotation (used by the schedule modal on template adopt).
    setRotation({ cycle, trainingDays, anchor }) {
      STATE.plan = {
        mode: 'rotation',
        cycle: (cycle || []).map(planSlot),
        trainingDays: (trainingDays || []).slice().sort((a, b) => a - b),
        anchor: anchor || todayISO(),
        // Carried over, not reset. This also rebuilds the object field by field,
        // and a day the user has already declared off (tomorrow, say) is a fact
        // about their week, not about which template they picked.
        restDates: Array.isArray(STATE.plan && STATE.plan.restDates) ? STATE.plan.restDates.slice() : [],
        // Carried for the same reason as restDates: a day already pulled into
        // the rotation is a fact about the user's week, not about the template.
        extraDates: Array.isArray(STATE.plan && STATE.plan.extraDates) ? STATE.plan.extraDates.slice() : [],
        restPromptAt: (STATE.plan && STATE.plan.restPromptAt) || null,
      };
      save();
    },
    setTrainingDays(days) {
      // Today keeps its workout — see anchorAt. An empty cycle has no position,
      // so the plan simply starts today.
      const now = new Date(), at = planPosition(STATE.plan, now);
      STATE.plan.trainingDays = (days || []).slice().sort((a, b) => a - b);
      STATE.plan.anchor = anchorAt(STATE.plan, now, at);
      save();
    },

    // One checked write for the reviewed image draft AND its new exercises.
    // No partial catalog writes on cancel, validation failure or disk-full.
    restorePrevious({ plan, exercises, mappings, expectedPlan, expectedExercises, keepExceptions }) {
      if (JSON.stringify(STATE.plan) !== expectedPlan || JSON.stringify(DB.exercises.list().map(e => ({id:e.id,name:e.name,category:e.category}))) !== expectedExercises) return { ok:false, code:'STALE' };
      if (!plan || !Array.isArray(plan.cycle) || !plan.cycle.length || plan.cycle.length > 14 || !Array.isArray(plan.trainingDays) || !plan.trainingDays.length || plan.trainingDays.some(d => !Number.isInteger(d) || d < 0 || d > 6)) return {ok:false,code:'VALIDATION'};
      const additions = [], cycle = [], created = new Map();
      for (const slot of plan.cycle) {
        if (!slot || !Array.isArray(slot.exerciseIds) || !slot.exerciseIds.length || slot.exerciseIds.length > 20 || typeof slot.name !== 'string' || slot.name.length > 80) return {ok:false,code:'VALIDATION'};
        const ids = [], targets = {};
        for (const oldId of slot.exerciseIds) {
          let ex = STATE.exercises.find(e => e.id === oldId);
          if (!ex) {
            const chosen = mappings[oldId];
            ex = STATE.exercises.find(e => e.id === chosen) || created.get(oldId);
            if (!ex && chosen === 'new') {
              const old = exercises.find(e => e.id === oldId);
              if (!old || typeof old.name !== 'string' || !old.name.trim() || old.name.length > 100 || !EXERCISE_CATEGORIES.includes(old.category)) return {ok:false,code:'VALIDATION'};
              ex = {id:uid(),name:old.name,category:old.category,isCustom:true,inMyList:true,imageSlug:null,imagePath:null,createdAt:new Date().toISOString()};
              additions.push(ex); created.set(oldId,ex);
            }
          }
          if (!ex || ids.includes(ex.id)) return {ok:false,code:'VALIDATION'};
          ids.push(ex.id);
          if (Object.prototype.hasOwnProperty.call(slot.targets || {}, oldId)) Object.defineProperty(targets, ex.id, {value:copyData(slot.targets[oldId]),enumerable:true});
        }
        cycle.push(planSlot({name:slot.name,exerciseIds:ids,targets}));
      }
      const nextPlan = {...STATE.plan,mode:'rotation',cycle,trainingDays:[...new Set(plan.trainingDays)].sort(),anchor:todayISO(),
        restDates:keepExceptions ? (STATE.plan.restDates || []).filter(d => d >= todayISO()) : [],
        extraDates:keepExceptions ? (STATE.plan.extraDates || []).filter(d => d >= todayISO()) : [],restPromptAt:null};
      const addedIds = new Set(additions.map(e => e.id));
      return changeSlice(() => ({plan:STATE.plan, additions:STATE.exercises.filter(e => addedIds.has(e.id)), sessions:STATE.sessions.filter(s => addedIds.has(s.exerciseId))}), next => {
        STATE.plan = next.plan; STATE.exercises = STATE.exercises.filter(e => !addedIds.has(e.id)).concat(next.additions.map(e => { defineImgAccessor(e); return e; }));
      }, {plan:nextPlan,additions,sessions:[]}, 'cx_plan_history');
    },
    // THE SAVE NEVER DEMANDS WHAT THE USER ALREADY DID (v426). A row the review
    // could not link — `exerciseId` '' or an id that is no exercise — is a NEW
    // exercise named as the row, and a category outside the list is Other; a
    // name equal to a library name by DB.search.fold (hamza, ta-marbuta,
    // diacritics, case) reuses that exercise, so «بنش برس» and «بِنش بَرس» are
    // one. An exercise listed twice in one workout (a superset, a finisher) is
    // MERGED into one slot entry, never refused: sets summed — capped at the 20
    // normalizePlanTargets keeps, or the sum would vanish on the next load —
    // reps the first non-empty, notes joined with « · » (the review notes the
    // repeat on the second row; the store cannot call t()), the first row's
    // position kept. A refusal says WHERE: `at: { day, row, field }`, 1-based —
    // the numbers the review prints — for an empty day name, an empty row name,
    // bad sets and no training day; every other fault is the bare `invalid`.
    // The atomic write and the `changed`/`storage` answers are as before.
    importImagePlan({ days, trainingDays, append, expectedPlan }) {
      if (JSON.stringify(STATE.plan) !== expectedPlan) return { ok: false, reason: 'changed' };
      if (STATE_LOAD_FAILED) return { ok: false, reason: 'storage' };
      const invalid = (at) => (at ? { ok: false, reason: 'invalid', at } : { ok: false, reason: 'invalid' });
      if (!Array.isArray(days) || !days.length || days.length > 14) return invalid();
      if (!Array.isArray(trainingDays) || !trainingDays.length) return invalid({ field: 'trainingDays' });
      if (trainingDays.length > 7 || trainingDays.some((d) => !Number.isInteger(d) || d < 0 || d > 6) ||
          new Set(trainingDays).size !== trainingDays.length) return invalid();
      const fold = (v) => DB.search.fold(v);
      const additions = [], cycle = [], newByName = new Map();
      for (let d = 0; d < days.length; d++) {
        const day = days[d];
        if (!day || typeof day.name !== 'string' || day.name.length > 80 ||
            !Array.isArray(day.exercises) || !day.exercises.length || day.exercises.length > 20) return invalid();
        if (!day.name.trim()) return invalid({ day: d + 1, field: 'name' });
        const exerciseIds = [], targets = {};
        for (let r = 0; r < day.exercises.length; r++) {
          const row = day.exercises[r];
          if (!row || typeof row.name !== 'string' || row.name.length > 100 ||
              typeof row.reps !== 'string' || row.reps.length > 50 ||
              typeof row.notes !== 'string' || row.notes.length > 240) return invalid();
          if (!row.name.trim()) return invalid({ day: d + 1, row: r + 1, field: 'name' });
          if (row.sets !== null && (!Number.isInteger(row.sets) || row.sets < 1 || row.sets > 20)) return invalid({ day: d + 1, row: r + 1, field: 'sets' });
          let ex = STATE.exercises.find((e) => e.id === row.exerciseId);
          if (!ex) {
            const key = fold(row.name);
            ex = STATE.exercises.find((e) => fold(e.name) === key) || newByName.get(key);
            if (!ex) {
              ex = { id: uid(), name: row.name.trim(), category: EXERCISE_CATEGORIES.includes(row.category) ? row.category : 'Other',
                imageSlug: null, imagePath: null, imageAt: null, imageCleared: false, isCustom: true,
                inMyList: true, createdAt: new Date().toISOString() };
              additions.push(ex); newByName.set(key, ex);
            }
          }
          if (exerciseIds.includes(ex.id)) {
            const p = targets[ex.id];
            p.sets = p.sets === null ? row.sets : row.sets === null ? p.sets : Math.min(20, p.sets + row.sets);
            p.reps = p.reps || row.reps;
            p.notes = [p.notes, row.notes].filter(Boolean).join(' · ').slice(0, 240);
            continue;
          }
          exerciseIds.push(ex.id);
          Object.defineProperty(targets, ex.id, { value: { sets: row.sets, reps: row.reps, notes: row.notes }, enumerable: true });
        }
        cycle.push(planSlot({ name: day.name.trim(), exerciseIds, targets }));
      }
      const oldPlan = STATE.plan, oldExercises = STATE.exercises;
      // Appending keeps today's workout where it was (see anchorAt): the new
      // workouts join after the old ones, and the weekdays may change as well.
      const now = new Date();
      const keepAt = append && (oldPlan.cycle || []).length ? planPosition(oldPlan, now) : 0;
      STATE.plan = { ...oldPlan, mode: 'rotation',
        cycle: append ? [...(oldPlan.cycle || []), ...cycle] : cycle,
        trainingDays: trainingDays.slice().sort((a, b) => a - b),
        anchor: todayISO() };
      if (keepAt) STATE.plan.anchor = anchorAt(STATE.plan, now, keepAt);
      STATE.exercises = [...oldExercises, ...additions];
      if (!writeStore()) {
        STATE.plan = oldPlan; STATE.exercises = oldExercises;
        return { ok: false, reason: 'storage' };
      }
      additions.forEach(defineImgAccessor);
      if (typeof window !== 'undefined' && window.Cloud && window.Cloud.onLocalChange) window.Cloud.onLocalChange();
      return { ok: true };
    },
    // ----- cycle-slot editing (planner) -----
    addSlot(name) {
      if (!Array.isArray(STATE.plan.cycle)) STATE.plan.cycle = [];
      // The FIRST workout starts the plan today. `if (!anchor)` never fired: the
      // load path had already stamped an empty plan with the day the app was
      // first loaded, so a rotation built by hand began on whatever slot
      // `elapsed % length` landed on. Any later workout joins AFTER the
      // others, and today keeps its own — see anchorAt.
      const now = new Date(), at = planPosition(STATE.plan, now);
      STATE.plan.cycle.push({ name: name || 'Workout', exerciseIds: [] });
      STATE.plan.anchor = anchorAt(STATE.plan, now, at);
      save();
    },
    // «Remove from cycle» takes a whole workout in one tap, so it is ONE
    // undoable write over the plan: the slot, and the anchor that keeps today's
    // workout where it was — an earlier one gone slides today's down a place,
    // today's own gone hands today the one after it.
    removeSlot(i) {
      const cycle = STATE.plan && Array.isArray(STATE.plan.cycle) ? STATE.plan.cycle : null;
      if (!cycle || !(i >= 0 && i < cycle.length)) return { ok: false, code: 'VALIDATION' };
      const now = new Date(), at = planPosition(STATE.plan, now), len = cycle.length - 1;
      const next = copyData(STATE.plan);
      next.cycle.splice(i, 1);
      if (len) next.anchor = anchorAt(next, now, (i < at ? at - 1 : at) % len);
      return changeSlice(() => STATE.plan, (value) => { STATE.plan = value; }, next, 'day_cleared');
    },
    moveSlot(from, to) {
      const c = STATE.plan.cycle;
      if (!Array.isArray(c) || from < 0 || from >= c.length) return;
      to = Math.max(0, Math.min(to, c.length - 1));
      const [it] = c.splice(from, 1);
      c.splice(to, 0, it);
      save();
    },
    setSlotName(i, name) {
      const s = STATE.plan.cycle && STATE.plan.cycle[i];
      if (s) { s.name = name || 'Workout'; save(); }
    },
    setSlotTargets(i, targets, expectedPlan) {
      if (JSON.stringify(STATE.plan) !== expectedPlan) return { ok: false, reason: 'changed' };
      const slot = STATE.plan.cycle && STATE.plan.cycle[i];
      if (!slot) return { ok: false, reason: 'invalid' };
      const previous = slot.targets;
      slot.targets = normalizePlanTargets(targets, slot.exerciseIds);
      if (!writeStore()) {
        if (previous === undefined) delete slot.targets; else slot.targets = previous;
        return { ok: false, reason: 'storage' };
      }
      if (typeof window !== 'undefined' && window.Cloud && window.Cloud.onLocalChange) window.Cloud.onLocalChange();
      return { ok: true };
    },
    setSlotExercises(i, ids) {
      const s = STATE.plan.cycle && STATE.plan.cycle[i];
      if (s) { s.exerciseIds = (ids || []).slice(); if (s.targets) s.targets = normalizePlanTargets(s.targets, s.exerciseIds); save(); }
    },
    addExerciseToSlot(i, exId) {
      const s = STATE.plan.cycle && STATE.plan.cycle[i];
      if (s && s.exerciseIds.indexOf(exId) === -1) { s.exerciseIds.push(exId); save(); }
    },
    // One undoable write over the plan (v433), as removeSlot is: the id leaves
    // the slot and its prescription leaves with it; the Undo puts both back, in
    // place. The WHOLE plan is the slice — a slot has no id, and an
    // index-addressed slice could be undone onto another slot after a reorder.
    removeExerciseFromSlot(i, exId) {
      const cycle = STATE.plan && Array.isArray(STATE.plan.cycle) ? STATE.plan.cycle : null;
      if (!cycle || !cycle[i] || !Array.isArray(cycle[i].exerciseIds)) return { ok: false, code: 'VALIDATION' };
      const next = copyData(STATE.plan), slot = next.cycle[i];
      slot.exerciseIds = slot.exerciseIds.filter((id) => id !== exId);
      if (slot.targets) slot.targets = normalizePlanTargets(slot.targets, slot.exerciseIds);
      return changeSlice(() => STATE.plan, (value) => { STATE.plan = value; }, next, 'exercise_removed');
    },
    clearAll() {
      STATE.plan = { mode: 'rotation', cycle: [], trainingDays: [], anchor: todayISO(), ...RESET_PLAN_TAIL() };
      save();
    },
  },

  // ----- a planned training day that passed without a session (v418) -----
  // STATE.skips — top level, never a field of plan. A SKIP IS NOT A REST DAY:
  // plan.restDates POSTPONES the day's workout; a skip only records that the
  // day went by, and the rotation moves exactly as it always did for a missed
  // day. Where both could be said of one date, isRest() wins — has() and
  // list() ask it.
  //
  // "A session was logged" means ANY DB.sessions row dated that day (a minimum
  // session too). Cardio does not count: the owner's words were «ولا جلسة
  // بتمارين», and it is what the Program page's week wells count.
  skips: {
    MAX: SKIPS_MAX,
    BACKFILL_DAYS: 7,
    // Healed in memory, never written: loadState has already shaped every
    // STATE that came through a door; this covers one built any other way.
    _s() {
      const s = STATE.skips;
      if (!s || typeof s !== 'object' || Array.isArray(s) || !s.days || typeof s.days !== 'object' || Array.isArray(s.days)) STATE.skips = cleanSkips(s);
      return STATE.skips;
    },
    // An OWN entry or null — a date key, never a name off the prototype.
    _day(iso) {
      const days = this._s().days;
      return Object.prototype.hasOwnProperty.call(days, iso) ? days[iso] : null;
    },
    _trainedOn(iso) { return (STATE.sessions || []).some((s) => !!s && s.date === iso); },
    has(iso) { return !!this._day(iso) && !DB.plan.isRest(iso); },
    // Newest first, rest days excluded.
    list() {
      const days = this._s().days;
      return Object.keys(days).filter((d) => !DB.plan.isRest(d)).sort().reverse()
        .map((date) => ({ date, at: days[date].at, seen: days[date].seen }));
    },
    // Records every planned training day that passed with no session, from the
    // day after last up to yesterday — at most BACKFILL_DAYS back, so a month
    // away from the app does not come home to a month of failures. The FIRST
    // call only starts the clock. Idempotent: a second call the same day
    // changes nothing. Writes only when something changed, and returns the
    // dates it newly recorded. Its caller runs it only on a CURRENT blob, one a
    // pending pull can no longer replace (settleSkips() in app.js).
    settle(todayIso = todayISO()) {
      if (!ISO_DAY_RE.test(String(todayIso))) return [];
      const s = this._s();
      const yesterday = addDaysISO(todayIso, -1);
      if (!s.last) { s.last = yesterday; save(); return []; }
      const floor = addDaysISO(todayIso, -this.BACKFILL_DAYS);
      const after = addDaysISO(s.last, 1);
      const at = new Date().toISOString();
      const added = [];
      for (let d = after > floor ? after : floor; d <= yesterday; d = addDaysISO(d, 1)) {
        if (this._day(d) || DB.plan.isRest(d) || this._trainedOn(d)) continue;
        if (!DB.plan.workoutForDate(DB.notif._dateOf(d, 12))) continue;   // not a planned training day (noon: numeric, local)
        s.days[d] = { at, seen: false };
        added.push(d);
      }
      // Forward only: a device whose clock or time zone is behind the one that
      // settled last must not walk last back and write for nothing.
      const moved = yesterday > s.last;
      if (moved) s.last = yesterday;
      if (added.length) {
        const keys = Object.keys(s.days).sort();
        while (keys.length > this.MAX) delete s.days[keys.shift()];
      }
      if (added.length || moved) save();
      return added;
    },
    unseen() {
      const u = this.list().find((x) => !x.seen);
      return u ? { date: u.date, at: u.at } : null;
    },
    // Every entry, not only the newest: the card shows one day, and its answer
    // stands for the run of days behind it. No change, no write.
    markSeen() {
      const days = this._s().days;
      let changed = false;
      for (const d of Object.keys(days)) if (!days[d].seen) { days[d].seen = true; changed = true; }
      if (changed) save();
    },
    // «It was a rest day»: the record goes and the day becomes a declared rest
    // through the one writer of restDates, so the workout it carried moves to
    // the next training day exactly as a rest declared in advance would.
    // Returns the undo token {date, at, wasRest}: at is null when the day had
    // no entry, wasRest says the day was a rest day already.
    toRest(iso) {
      const e = this._day(iso);
      const wasRest = DB.plan.isRest(iso);
      if (e) delete this._s().days[iso];
      if (!wasRest) DB.plan.setRest(iso, true);   // its save() persists the deletion too
      else if (e) save();
      return { date: iso, at: e ? e.at : null, wasRest };
    },
    // The exact inverse of toRest(): the rest it declared is withdrawn and the
    // record comes back, marked seen — the user has already answered it.
    undoRest(token) {
      const tk = token && typeof token === 'object' ? token : {};
      if (!ISO_DAY_RE.test(String(tk.date))) return false;
      if (typeof tk.at === 'string') this._s().days[tk.date] = { at: tk.at, seen: true };
      if (!tk.wasRest && DB.plan.isRest(tk.date)) DB.plan.setRest(tk.date, false);   // its save() persists the entry too
      else save();
      return true;
    },
  },

  // ----- The Claude connector's inbox (backend/docs/MCP-DESIGN.md §5) -----
  // Claude never writes the blob: it queues OPERATIONS on the server, and the
  // signed-in app applies them here. STATE.inbox.applied is the LEDGER, and its
  // CLOUD copy is the truth the server reads («applied», «refused», «undone»;
  // anything else is still queued). So the effect and its entry always travel
  // in ONE save(), and a whole-blob replacement carries both or drops both: a
  // dropped operation is simply offered again. resetAll keeps the ledger (a
  // rebuild of the SAME blob); a pull, the conflict dialog, a restore or an
  // adopted window take the incoming blob's ledger as it is, never a merge.
  // EVERY RECORD ADDS, NONE OVERWRITES: a food row is a new row, water adds to
  // the day, and a weigh-in is written only for a day that has none — nothing
  // Claude sends can replace or lower what the owner entered.
  inbox: {
    MAX: INBOX_LEDGER_MAX,
    // THE ONE refused-character class (backend/docs/MCP-DESIGN.md §3), spelled as ESCAPES, as in the
    // SQL and the Worker's output cleaner: C0, DEL and C1 controls, the
    // line/paragraph separators, U+FFFD, the interlinear marks, and EVERY code
    // point Unicode draws as nothing (its default-ignorable set: the bidi
    // controls, the BOM, the fillers, the variation selectors, the tag plane),
    // which a model reads and a person cannot see. Four of that set stay
    // allowed, because writing needs them: U+200C and U+200D (Arabic script,
    // emoji), U+FE0E and U+FE0F (an emoji's form).
    BAD_TEXT: /[\u0000-\u001F\u007F-\u009F\u00AD\u034F\u061C\u115F\u1160\u17B4\u17B5\u180B-\u180F\u200B\u200E\u200F\u2028-\u202E\u2060-\u206F\u3164\uFE00-\uFE0D\uFEFF\uFFA0\uFFF0-\uFFFB\uFFFD\u{1BCA0}-\u{1BCA3}\u{1D173}-\u{1D17A}\u{E0000}-\u{E0FFF}]/u,
    // Which operations an Undo token takes back, newest last (memory only, like
    // the undo stack itself): applyConvenienceUndo is handed a token alone —
    // from the notice or from «آخر التعديلات» — and asks here for the ids it
    // flips with markUndone() once DB.undo.apply() has answered ok.
    _undo: [],
    // The operations this page applied as NO-OPS (a weigh-in equal to the one
    // the day holds; food rows already in the day by operationId): their
    // «applied» stands after an Undo, because what they name is still in the
    // data and was never theirs to take back. Memory only, as _undo is.
    _noop: new Set(),
    // Healed in memory, never written: loadState has already shaped every
    // STATE that came through a door; this covers one built any other way.
    _l() {
      const s = STATE.inbox;
      if (!s || typeof s !== 'object' || Array.isArray(s) || !Array.isArray(s.applied)) STATE.inbox = cleanInbox(s);
      return STATE.inbox;
    },
    _entry(id) {
      if (!entityIdSafe(id)) return null;
      return this._l().applied.find((e) => !!e && e.id === id) || null;
    },
    // Another window wrote since this one last read or wrote: the changeSlice test.
    _stale() {
      try { return localStorage.getItem(STORAGE_KEY) !== lastStoreBytes; } catch (_) { return true; }
    },
    has(id) { return !!this._entry(id); },
    outcomeOf(id) { const e = this._entry(id); return e ? e.o : null; },
    idsForUndo(token) {
      const u = this._undo.find((x) => x.token === token);
      return u ? u.ids.slice() : [];
    },
    // Drops the entries older than the server's keep_after (nothing older than
    // 7 days is ever offered again, and keep_after is 10 days back, by the
    // SERVER's clock), then keeps the newest MAX. Housekeeping any device would
    // re-derive, so saveLocal(); never over another window's write, never while
    // READ-ONLY. An entry whose stamp cannot be read is kept: its age is unknown.
    // …and never an entry younger than INBOX_KEEP_MIN_MS by THIS device's clock,
    // whatever the server says: a wrong keep_after must not bring an applied or
    // an undone record back. An unreadable keep_after still drops nothing by age.
    trim(keepAfter) {
      const floor = Math.min(Date.parse(keepAfter), Date.now() - INBOX_KEEP_MIN_MS);
      const L = this._l();
      const keep = L.applied.filter((e) => {
        const t = Date.parse(e && e.at);
        return !(Number.isFinite(floor) && Number.isFinite(t) && t < floor);
      }).slice(-INBOX_LEDGER_MAX);
      const dropped = L.applied.length - keep.length;
      if (!dropped || STATE_LOAD_FAILED || this._stale()) return 0;
      const prev = L.applied;
      L.applied = keep;
      if (!saveLocal().ok) { L.applied = prev; return 0; }
      return dropped;
    },
    // After the house Undo restored an inbox_applied slice: those entries say
    // «undone» from now on, and an undone operation is never applied again.
    // Only an «applied» entry flips; a refused one stays refused, and a no-op
    // (_noop) stays applied whoever passes its id.
    markUndone(ids) {
      const want = new Set((Array.isArray(ids) ? ids : [ids]).filter((id) => entityIdSafe(id) && !this._noop.has(id)));
      const flip = this._l().applied.filter((e) => !!e && want.has(e.id) && e.o === 'applied');
      if (!flip.length) return { ok: true, changed: false };
      if (this._stale()) return { ok: false, code: 'STALE' };
      for (const e of flip) e.o = 'undone';
      const r = save();
      if (!r.ok) { for (const e of flip) e.o = 'applied'; return r; }
      return { ok: true, changed: true };
    },
    // The store passes to ANOTHER account with nothing of the user's in it
    // (cloud.js guardForeignBlob, «nothing to protect»: a Reset kept this
    // ledger, then a logout that could not upload kept the store). The ledger
    // is the previous account's, not content, and the next account's first
    // push would carry it into its own row. Housekeeping (saveLocal): a pull
    // replaces the blob anyway, and a first push uploads what is stored. Never
    // over another window's write, never while READ-ONLY. Answers whether it
    // dropped anything.
    drop() {
      const L = this._l();
      if (!L.applied.length || STATE_LOAD_FAILED || this._stale()) return false;
      const prev = L.applied;
      L.applied = [];
      if (!saveLocal().ok) { L.applied = prev; return false; }
      this._undo.length = 0;
      this._noop.clear();
      return true;
    },
    // ONE operation, read as untrusted data against the batch's projection.
    // Answers {code} (a refusal, ledgered), {retry: true} (a day in this
    // device's future: this operation is skipped, neither written nor
    // ledgered), {noop: true} (applied, nothing to add), or the effect to add.
    // Exact key sets at both levels.
    _check(op, latest, proj) {
      const KINDS = { 'food.add': ['date', 'items'], 'water.add': ['date', 'ml'], 'weight.set': ['date', 'kg'] };
      if (typeof op.op !== 'string') return { code: 'bad_op' };
      const need = Object.prototype.hasOwnProperty.call(KINDS, op.op) ? KINDS[op.op] : null;
      if (!need) return { code: 'unknown_op' };
      const p = op.payload;
      if (!p || typeof p !== 'object' || Array.isArray(p)) return { code: 'bad_op' };
      const keys = Object.keys(p);
      // `repeat` is the SQL's (stripped before the row is stored); tolerated as a boolean.
      if (keys.some((k) => need.indexOf(k) === -1 && k !== 'repeat') || need.some((k) => !Object.prototype.hasOwnProperty.call(p, k))) return { code: 'bad_op' };
      if ('repeat' in p && typeof p.repeat !== 'boolean') return { code: 'bad_op' };
      if (typeof p.date !== 'string' || !validDay(p.date)) return { code: 'bad_date' };
      if (p.date > latest) return { retry: true };
      const num = (v, lo, hi) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
      const date = p.date;
      if (op.op === 'water.add') {
        if (!num(p.ml, 50, 3000) || !Number.isInteger(p.ml)) return { code: 'bad_number' };
        return { date, ml: p.ml };
      }
      if (op.op === 'weight.set') {
        if (!num(p.kg, 20, 400) || Math.abs(p.kg * 10 - Math.round(p.kg * 10)) > 1e-9) return { code: 'bad_number' };
        const kg = Math.round(p.kg * 10) / 10;
        const has = Object.prototype.hasOwnProperty.call(proj.weight, date) ? proj.weight[date]
          : (Array.isArray(STATE.bodyweight) ? STATE.bodyweight : []).find((e) => !!e && e.date === date) || null;
        if (has) return Math.round(Number(has.kg) * 10) / 10 === kg ? { date, noop: true } : { code: 'weight_exists' };
        return { date, kg };
      }
      const items = p.items;
      if (!Array.isArray(items) || items.length < 1 || items.length > 10) return { code: 'bad_items' };
      const FIELDS = ['name', 'calories', 'protein', 'carbs', 'fat'];
      const rows = [];
      for (const it of items) {
        if (!it || typeof it !== 'object' || Array.isArray(it)) return { code: 'bad_items' };
        if (Object.keys(it).some((k) => FIELDS.indexOf(k) === -1) || typeof it.name !== 'string' || !('calories' in it)) return { code: 'bad_items' };
        const name = it.name.trim();
        if (!name || [...name].length > 80 || this.BAD_TEXT.test(it.name) || wellFormedText(it.name) !== it.name) return { code: 'bad_text' };
        if (!num(it.calories, 0, 5000)) return { code: 'bad_number' };
        for (const k of ['protein', 'carbs', 'fat']) if (k in it && !num(it[k], 0, 500)) return { code: 'bad_number' };
        rows.push({ name, calories: it.calories, protein: 'protein' in it ? it.protein : 0, carbs: 'carbs' in it ? it.carbs : 0, fat: 'fat' in it ? it.fat : 0 });
      }
      // A row of this operation already in the day (an older ledger lost by a
      // build that did not carry it): applied, nothing added — addMany's rule.
      const day = Array.isArray(STATE.foodLogs[date]) ? STATE.foodLogs[date] : [];
      if (day.some((r) => !!r && r.operationId === op.id)) return { date, noop: true };
      return { date, rows };
    },
    // Applies a batch from Cloud.inboxPull() → {ok, changed, undoToken,
    // applied: [{id, op, date}], refused: [{id, op, code}], retry}.
    // ONE changeSlice (label inbox_applied, the house Undo) reads and restores
    // exactly the rows it adds, the touched days' water totals and the touched
    // days' weigh-ins; the ledger entries are OUTSIDE the slice — put into STATE
    // before the call and taken out again unless it answers ok — so the effect
    // and its record are one save(). An operation already in the ledger (any
    // outcome) is skipped: the same op twice applies once, and an undone or
    // refused one is never applied again. A write that fails but may pass later
    // (STALE, QUOTA, WRITE_FAILED, READ_ONLY) is RETRY: nothing written, nothing
    // ledgered, the drain stops. An operation dated later than this device's
    // tomorrow is SKIPPED alone — not written, not ledgered, so the server
    // offers it again — and the rest of the batch is applied; `retry` is then
    // true too. (It used to hold back the whole batch, and pulled oldest-first
    // it blocked every operation queued behind it until it expired.)
    // `changed` = the blob was written (effects, or refusals alone); undoToken
    // only when effects were. An op whose id is not entity-safe cannot be
    // ledgered: it is listed as refused (id null) and written nowhere.
    applyBatch(ops) {
      const empty = () => ({ ok: true, changed: false, undoToken: null, applied: [], refused: [], retry: false });
      const out = empty();
      if (!Array.isArray(ops) || !ops.length) return out;
      const latest = addDaysISO(todayISO(), 1);
      const proj = { food: {}, water: {}, weight: {} };
      const entries = [], ids = new Set(), seen = new Set(), effectIds = [], noops = [];
      const kind = (v) => (typeof v === 'string' && ['food.add', 'water.add', 'weight.set'].indexOf(v) !== -1 ? v : null);
      for (const op of ops) {
        if (!op || typeof op !== 'object' || Array.isArray(op)) continue;
        if (!entityIdSafe(op.id)) { out.refused.push({ id: null, op: kind(op.op), code: 'bad_op' }); continue; }
        if (seen.has(op.id) || this.has(op.id)) continue;
        seen.add(op.id);
        const t = typeof op.created_at === 'string' && op.created_at.length <= 40 ? Date.parse(op.created_at) : NaN;
        const at = Number.isFinite(t) ? op.created_at : new Date().toISOString();
        const v = this._check(op, latest, proj);
        // A day in this device's future: left for a later drain, the rest goes on.
        if (v.retry) { out.retry = true; continue; }
        if (v.code) {
          entries.push({ id: op.id, at, o: 'refused', c: v.code });
          out.refused.push({ id: op.id, op: kind(op.op), code: v.code });
          continue;
        }
        if (v.rows) {
          // FIELD BY FIELD, never the payload spread (cleanMealItems spreads).
          const addedAt = new Date(Number.isFinite(t) ? t : Date.now()).toISOString();
          const list = proj.food[v.date] || (proj.food[v.date] = []);
          for (const r of v.rows) {
            const row = { id: uid(), name: r.name, calories: r.calories, protein: r.protein, carbs: r.carbs, fat: r.fat,
              servings: 1, source: 'claude', operationId: op.id, addedAt };
            ids.add(row.id);
            list.push(row);
          }
        } else if (v.ml) {
          proj.water[v.date] = (proj.water[v.date] || 0) + v.ml;
        } else if (v.kg) {
          proj.weight[v.date] = { date: v.date, kg: v.kg };
        }
        if (v.noop) noops.push(op.id); else effectIds.push(op.id);
        entries.push({ id: op.id, at, o: 'applied' });
        out.applied.push({ id: op.id, op: op.op, date: v.date });
      }
      if (!entries.length) return out;
      const foodDays = Object.keys(proj.food).sort(), waterDays = Object.keys(proj.water).sort();
      const weightDays = Object.keys(proj.weight).sort();
      const own = (o, k) => !!o && typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, k);
      const read = () => {
        const food = {}, water = {}, weight = {};
        for (const d of foodDays) food[d] = (Array.isArray(STATE.foodLogs[d]) ? STATE.foodLogs[d] : []).filter((r) => !!r && ids.has(r.id));
        for (const d of waterDays) water[d] = own(STATE.water, d) ? STATE.water[d] : null;
        for (const d of weightDays) weight[d] = (Array.isArray(STATE.bodyweight) ? STATE.bodyweight : []).find((e) => !!e && e.date === d) || null;
        return { food, water, weight };
      };
      // Absence is restored as absence: an emptied day loses its key, so an
      // Undo on a device that held nothing leaves it holding nothing.
      const write = (v) => {
        for (const d of foodDays) {
          const rest = (Array.isArray(STATE.foodLogs[d]) ? STATE.foodLogs[d] : []).filter((r) => !(r && ids.has(r.id)));
          const add = v && v.food && Array.isArray(v.food[d]) ? v.food[d] : [];
          if (rest.length || add.length) STATE.foodLogs[d] = rest.concat(add); else delete STATE.foodLogs[d];
        }
        if (waterDays.length && (!STATE.water || typeof STATE.water !== 'object' || Array.isArray(STATE.water))) STATE.water = {};
        for (const d of waterDays) {
          const x = v && v.water ? v.water[d] : null;
          if (x == null) delete STATE.water[d]; else STATE.water[d] = x;
        }
        for (const d of weightDays) {
          const list = (Array.isArray(STATE.bodyweight) ? STATE.bodyweight : []).filter((e) => !(e && e.date === d));
          const row = v && v.weight ? v.weight[d] : null;
          if (row) list.push(row);
          STATE.bodyweight = list;
        }
      };
      const next = { food: {}, water: {}, weight: {} };
      for (const d of foodDays) next.food[d] = proj.food[d];
      for (const d of waterDays) {
        const cur = Number(DB.water.get(d));
        next.water[d] = (Number.isFinite(cur) ? cur : 0) + proj.water[d];
      }
      for (const d of weightDays) next.weight[d] = proj.weight[d];
      const L = this._l();
      const prev = L.applied;
      L.applied = prev.concat(entries).slice(-INBOX_LEDGER_MAX);
      let r = changeSlice(read, write, next, 'inbox_applied');
      const effects = !!(r.ok && r.changed);
      if (r.ok && !r.changed) r = save();   // the refusals (or no-ops) alone: the ledger still has to land
      if (!r.ok) {
        L.applied = prev;
        return Object.assign(empty(), { ok: false, code: r.code || 'WRITE_FAILED', retry: true });
      }
      out.changed = true;
      // An id that now carried an effect (offered again after a replacement
      // dropped its old entry) is no longer a no-op: its Undo must flip it.
      for (const id of effectIds) this._noop.delete(id);
      for (const id of noops) this._noop.add(id);
      while (this._noop.size > 200) this._noop.delete(this._noop.values().next().value);
      if (effects && r.undoToken) {
        out.undoToken = r.undoToken;
        // the ids whose EFFECT the token takes back: never a no-op's
        this._undo.push({ token: r.undoToken, ids: effectIds });
        while (this._undo.length > 10) this._undo.shift();
      }
      return out;
    },
  },

  // ----- Health Connect (Android) -----
  // Caches the last sync so the home screen can show cards offline, plus the
  // per-metric show/hide preferences for the home screen.
  health: {
    get() { return STATE.health || { data: null, syncedAt: 0, hidden: [] }; },
    setData(data) {
      const h = STATE.health || { hidden: [] };
      // Change-detect: a Health Connect re-read that returns the SAME numbers must
      // not rewrite the blob at all. Without this, every boot/foreground sync
      // touched storage (and used to flag the blob dirty) for no actual change.
      const same = JSON.stringify(h.data) === JSON.stringify(data);
      if (same && h.syncedAt) return;
      h.data = data;
      h.syncedAt = Date.now();
      if (!Array.isArray(h.hidden)) h.hidden = [];
      STATE.health = h;
      // Housekeeping: a device-local cache of data Health Connect owns. Never a
      // reason to flag the blob dirty (see saveLocal).
      saveLocal();
    },
    isHidden(key) { return (STATE.health?.hidden || []).includes(key); },
    toggle(key) {
      const h = STATE.health || { data: null, syncedAt: 0, hidden: [] };
      const set = new Set(h.hidden || []);
      if (set.has(key)) set.delete(key); else set.add(key);
      h.hidden = [...set];
      STATE.health = h;
      save();
    },
  },

  // ----- Supplements -----
  supplements: {
    list() { return [...(STATE.supplements || [])].sort((a, b) => a.name.localeCompare(b.name)); },
    add({ name, dose, color, times }) {
      const item = {
        id: uid(),
        name: name.trim(),
        dose: (dose || '').trim(),
        color: color || '#22d3ee',
        times: Array.isArray(times) ? times.slice() : [],   // local "HH:MM" reminder times
        createdAt: new Date().toISOString(),
      };
      STATE.supplements.push(item);
      save();
      return item;
    },
    update(id, data) {
      const s = STATE.supplements.find((x) => x.id === id);
      if (!s) return null;
      if (data.name != null) s.name = data.name.trim();
      if (data.dose != null) s.dose = (data.dose || '').trim();
      if (data.color != null) s.color = data.color;
      // This whitelist silently DROPS any field it doesn't name — reminder times
      // saved fine on a new supplement and vanished on an edit until this line.
      if (Array.isArray(data.times)) s.times = data.times.slice();
      save();
      return s;
    },
    remove(id) {
      STATE.supplements = STATE.supplements.filter((s) => s.id !== id);
      // Also clean logs for this supplement
      Object.keys(STATE.supplementLogs).forEach((d) => {
        if (STATE.supplementLogs[d] && STATE.supplementLogs[d][id]) {
          delete STATE.supplementLogs[d][id];
        }
      });
      save();
    },
    isTaken(supplementId, date) {
      const day = STATE.supplementLogs[date];
      return !!(day && day[supplementId]);
    },
    setTaken(supplementId, date, taken) {
      if (!STATE.supplementLogs[date]) STATE.supplementLogs[date] = {};
      if (taken) STATE.supplementLogs[date][supplementId] = true;
      else delete STATE.supplementLogs[date][supplementId];
      save();
    },
    streak(supplementId) {
      // Consecutive days ending today (or yesterday if not taken yet today).
      //
      // Walks the LOCAL calendar via todayISO()/addDaysISO(), which is the same
      // calendar every WRITE uses. This used to build the date with
      // `new Date().setHours(0,0,0,0)` + `.toISOString()`, whose UTC conversion
      // returns the PREVIOUS day anywhere east of UTC (e.g. UTC+3) — so the
      // streak read one day short and today's dose appeared to do nothing until
      // the next day. Third occurrence of this bug class in the codebase.
      let count = 0;
      let iso = todayISO();
      if (!this.isTaken(supplementId, iso)) iso = addDaysISO(iso, -1);
      while (this.isTaken(supplementId, iso)) {
        count += 1;
        iso = addDaysISO(iso, -1);
      }
      return count;
    },
  },

  // ----- Daily food log (date-keyed) -----
  foodLogs: {
    addMany(date, entries, operationId = uid()) {
      const clean = cleanMealItems(entries);
      if (!validDay(date) || !clean || !entityIdSafe(operationId)) return { ok: false, code: 'VALIDATION' };
      const list = STATE.foodLogs[date] || [];
      if (list.some(it => it.operationId === operationId)) return { ok: true, changed: false };
      const rows = clean.map(it => ({ ...it, id: uid(), operationId, addedAt: new Date().toISOString() }));
      // Read only the created rows: undo preserves other meals logged afterwards.
      const ids = new Set(rows.map(it => it.id));
      return changeSlice(() => (STATE.foodLogs[date] || []).filter(it => ids.has(it.id)), rowsToWrite => {
        const rest = (STATE.foodLogs[date] || []).filter(it => !ids.has(it.id));
        if (rest.length || rowsToWrite.length) STATE.foodLogs[date] = rest.concat(rowsToWrite);
        else delete STATE.foodLogs[date];
      }, rows, 'cx_meal_logged');
    },
    listForDate(date) {
      return STATE.foodLogs[date] || [];
    },
    add(date, entry) {
      // entry: { foodId, name, servings, calories, protein, carbs, fat, source }
      if (!STATE.foodLogs[date]) STATE.foodLogs[date] = [];
      // The range update() and cleanMealItems hold (foodFigure/foodServings).
      // This door took Number(x) || 0 unchecked, so one typed minus sign —
      // min="0" does not stop it — logged -300 kcal and the ring counted it back.
      const item = {
        id: uid(),
        foodId: entry.foodId || null,
        name: entry.name,
        servings: foodServings(entry.servings),
        calories: foodFigure(entry.calories),
        protein: foodFigure(entry.protein),
        carbs: foodFigure(entry.carbs),
        fat: foodFigure(entry.fat),
        source: entry.source || null,
        addedAt: new Date().toISOString(),
      };
      STATE.foodLogs[date].push(item);
      save();
      return item;
    },
    update(date, id, data) {
      const list = STATE.foodLogs[date] || [], old = list.find(x => x.id === id);
      if (!old) return null;
      const next = { ...old };
      for (const key of ['servings','calories','protein','carbs','fat']) {
        if (data[key] != null) next[key] = Number(data[key]);
        if (!Number.isFinite(next[key]) || next[key] < 0 || next[key] > 100000) return null;
      }
      if (next.servings <= 0 || next.servings > 20) return null;
      const result = changeSlice(() => (STATE.foodLogs[date] || []).find(x => x.id === id) || null,
        value => { STATE.foodLogs[date] = (STATE.foodLogs[date] || []).map(x => x.id === id ? value : x); }, next, 'fl_edited');
      return result.ok ? next : null;
    },
    remove(date, id) {
      const position = (STATE.foodLogs[date] || []).findIndex(x => x.id === id);
      return changeSlice(() => (STATE.foodLogs[date] || []).find(x => x.id === id) || null, next => {
        const list = (STATE.foodLogs[date] || []).filter(x => x.id !== id);
        if (next) list.splice(Math.min(Math.max(position,0),list.length),0,next);
        if (list.length) STATE.foodLogs[date] = list; else delete STATE.foodLogs[date];
      }, null, 'food_removed');
    },
    totalsForDate(date) {
      const list = this.listForDate(date);
      // Rows written before the v396 clamp can carry a typed minus or a
      // non-number ('abc' summed to NaN and printed «NaN» on every reader:
      // the tiles, Home, the calendar, the streak, the reminders). Each figure
      // counts as a finite number no lower than 0, else 0 — once, here.
      const n = (v) => { const x = Number(v); return Number.isFinite(x) && x > 0 ? x : 0; };
      return list.reduce(
        (acc, x) => {
          const m = n(x.servings) || 1;
          acc.calories += n(x.calories) * m;
          acc.protein += n(x.protein) * m;
          acc.carbs += n(x.carbs) * m;
          acc.fat += n(x.fat) * m;
          return acc;
        },
        { calories: 0, protein: 0, carbs: 0, fat: 0 }
      );
    },
  },

  // ===== Body weight log — one entry per day, kg canonical =====
  bodyweight: {
    list() {
      return (STATE.bodyweight || []).slice().sort((a, b) => isoAsc(a.date, b.date));
    },
    // Upsert today's (or any date's) weight. Same date overwrites — one point/day.
    log(date, kg) {
      const v = Math.round((Number(kg) || 0) * 10) / 10;
      if (v <= 0) return;
      if (!STATE.bodyweight) STATE.bodyweight = [];
      const existing = STATE.bodyweight.find((e) => e.date === date);
      if (existing) existing.kg = v;
      else STATE.bodyweight.push({ date, kg: v });
      save();
    },
    // One row, so the ledger holds one row (v433): the entry of that date, or
    // null — never the whole array (years of daily weights would evict every
    // other undoable change). An Undo after the same day was logged again is
    // refused (STALE): the newer figure is not the deletion's to overwrite.
    // The raw array's ORDER is not kept; every reader goes through list(), which sorts.
    remove(date) {
      return changeSlice(() => (STATE.bodyweight || []).find((e) => e.date === date) || null,
        (next) => { STATE.bodyweight = (STATE.bodyweight || []).filter((e) => e.date !== date); if (next) STATE.bodyweight.push(next); },
        null, 'weight_deleted');
    },
  },

  // ===== Water intake (per-day ml) =====
  water: {
    GOAL_ML: 2500, // default daily goal
    CUP_ML: 250,   // one cup / glass
    get(date) { return Math.max(0, (STATE.water && STATE.water[date]) || 0); },
    goal() { return this.GOAL_ML; },
    add(date, ml) {
      if (!STATE.water) STATE.water = {};
      STATE.water[date] = Math.max(0, this.get(date) + (Number(ml) || 0));
      save();
      return STATE.water[date];
    },
  },

  // ===== Nutrition targets / calorie calculator =====
  // Numbers come from the Mifflin-St Jeor equation (the current evidence-based
  // standard), NOT from an AI guess — deterministic and accurate. AI is used
  // for LOGGING (chat/photo/voice) and coaching, not for the target maths.
  nutrition: {
    // Activity multipliers applied to BMR to get TDEE (maintenance calories).
    ACTIVITY: { sedentary: 1.2, light: 1.375, moderate: 1.55, active: 1.725, very_active: 1.9 },
    // Calorie adjustment + protein target (g per kg bodyweight) per goal.
    GOAL: {
      cut:      { kcal: 0.80, protein: 2.2 },
      maintain: { kcal: 1.00, protein: 2.0 },
      bulk:     { kcal: 1.10, protein: 1.8 },
    },
    get() { return STATE.nutrition || defaultNutrition(); },
    hasTargets() {
      const n = this.get();
      return n.mode !== 'off' && n.targets && n.targets.calories > 0;
    },
    // Pure calculator — returns the computed targets for a profile without
    // saving, so the UI can preview live as the user edits the form.
    compute(profile) {
      const p = profile || {};
      const kg = Number(p.weightKg) || 0;
      const cm = Number(p.heightCm) || 0;
      const age = Number(p.age) || 0;
      if (kg <= 0 || cm <= 0 || age <= 0) return null;
      // Mifflin-St Jeor BMR
      let bmr = 10 * kg + 6.25 * cm - 5 * age + (p.sex === 'female' ? -161 : 5);
      const tdee = bmr * (this.ACTIVITY[p.activity] || 1.55);
      const g = this.GOAL[p.goal] || this.GOAL.maintain;
      const calories = Math.round(tdee * g.kcal);
      const protein = Math.round(kg * g.protein);          // g/kg bodyweight
      const fat = Math.round((calories * 0.25) / 9);        // 25% of kcal
      const carbs = Math.max(0, Math.round((calories - protein * 4 - fat * 9) / 4));
      return { calories, protein, carbs, fat, bmr: Math.round(bmr), tdee: Math.round(tdee) };
    },
    // Save the calculator profile and store the computed targets.
    setProfile(profile) {
      const n = this.get();
      n.profile = Object.assign({}, n.profile, profile);
      const c = this.compute(n.profile);
      if (c) { n.targets = { calories: c.calories, protein: c.protein, carbs: c.carbs, fat: c.fat }; n.mode = 'calc'; }
      STATE.nutrition = n;
      save();
      return n;
    },
    // Manual override — the user types the four numbers directly.
    setTargets(targets) {
      const n = this.get();
      n.targets = {
        calories: Math.max(0, Math.round(Number(targets.calories) || 0)),
        protein: Math.max(0, Math.round(Number(targets.protein) || 0)),
        carbs: Math.max(0, Math.round(Number(targets.carbs) || 0)),
        fat: Math.max(0, Math.round(Number(targets.fat) || 0)),
      };
      n.mode = 'manual';
      STATE.nutrition = n;
      save();
      return n;
    },
  },

  // ----- Bulk export / import (for backup) -----
  exportJSON() {
    // Photos are re-attached inline: a backup file must be complete on its own,
    // and importJSON()/loadState() move them back out on the way in.
    const out = JSON.parse(JSON.stringify(STATE));
    // One try PER PHOTO: a single unreadable side-store key used to abort the whole
    // loop and hand over a backup missing every photo after it, under a success
    // toast. A photo that cannot be read costs that photo, and says so.
    let lost = 0;
    (out.exercises || []).forEach((e) => { try { const img = imgGet(e.id); if (img) e.customImage = img; } catch (_) { lost++; } });
    if (lost) { try { console.warn('[VAULT] export: ' + lost + ' photo(s) could not be read and are not in the backup'); } catch (_) {} }
    return JSON.stringify(out, null, 2);
  },
  // 'Does this install hold user data?' — ONE list, here, next to the blob it
  // describes. cloud.js (the empty-blob push guard, the rescue snapshot) and
  // app.js (the one-time default-unit seed) all ask this; each used to carry
  // its own copy of the list, and the copies had drifted apart.
  _notifHasUserContent(n) {
    try {
      if (!n || !n.channels) return false;
      const c = n.channels;
      return !!((c.supps && Array.isArray(c.supps.doses) && c.supps.doses.length) ||
                (c.food && Array.isArray(c.food.meals) && c.food.meals.length));
    } catch (_) { return false; }
  },
  hasUserData(b = STATE) {
    try {
      if (!b || typeof b !== 'object') return false;
      return !!(
        (b.sessions && b.sessions.length) || (b.cardio && b.cardio.length) ||
        (b.sleep && b.sleep.length) || (b.foods && b.foods.length) ||
        (b.foodLogs && Object.keys(b.foodLogs).length) ||
        (b.supplements && b.supplements.length) ||
        (b.supplementLogs && Object.keys(b.supplementLogs).length) ||
        (b.exercises && b.exercises.some((e) => e && e.isCustom)) ||
        // Standalone tracking that isn't sessions/food — a device whose ONLY
        // content is these must NOT be treated as "empty" (else its plan / weight
        // / water / nutrition goal gets silently overwritten on first login and
        // never syncs up). Matches the new Weight/Water features.
        (b.bodyweight && b.bodyweight.length) ||
        (b.water && Object.keys(b.water).length) ||
        (b.cardioTypes && b.cardioTypes.length) ||
        // Mandatory, not optional: without it a device whose ONLY content is a
        // cardio schedule reads as "empty" to cloud.js, is pulled over with no
        // rescue snapshot, and is then refused a push.
        (b.cardioPlan && b.cardioPlan.length) ||
        (b.plan && Array.isArray(b.plan.cycle) && b.plan.cycle.length) ||
        (b.nutrition && b.nutrition.targets && b.nutrition.targets.calories) ||
        // Recipes, meal bundles and a configured notification setup are user
        // work too. A second device whose ONLY content was these read as
        // "empty": pulled over without a snapshot, and refused a push.
        (b.recipes && b.recipes.length) ||
        (b.mealBundles && b.mealBundles.length) ||
        (b.shoppingLists && b.shoppingLists.length) ||
        // healthDeleted is deliberately ABSENT: the keys of deleted watch
        // sessions are not content, and a device holding nothing else is empty.
        // skips is ABSENT for the same reason: which planned days went by
        // without a session follows from the plan and the log, it is not content.
        // inbox is ABSENT too: the connector's ledger records what was applied
        // elsewhere in the blob, and a ledger alone is not content.
        // notif counts ONLY for content the user typed (supplement doses, meal
        // times). The object itself is written into every blob at boot by
        // migrateFromReminders(), so counting its mere presence made a fresh
        // install read as "has data" and defeated every empty-device guard.
        this._notifHasUserContent(b.notif)
      );
    } catch (_) { return false; }
  },
  // Validate that a parsed blob has the expected shape before we accept it.
  // Lenient: only requires what must exist; optional arrays are checked only
  // when present (older backups may lack newer keys and still import fine).
  // THE definition of a well-formed blob. cloud.js (pull, restore, import) and
  // importJSON both come here — there used to be two copies, and they drifted.
  // Optional sections are checked only when present, so an older blob without
  // them is still valid; a present section of the wrong TYPE is not.
  _validateBlob(data) {
    if (!data || typeof data !== 'object' || Array.isArray(data)) return false;
    // FIRST, the keys that can re-point a prototype — "__proto__", "constructor",
    // "prototype" — dropped from every object in the tree (stripProtoKeys), so
    // no reader after this pass can be handed one. Cheap: one walk.
    stripProtoKeys(data);
    if (!Array.isArray(data.exercises)) return false;
    for (const k of ['sessions', 'cardio', 'cardioTypes', 'cardioPlan', 'sleep', 'foods', 'supplements', 'mealBundles', 'recipes', 'bodyweight', 'shoppingLists']) {
      if (k in data && data[k] != null && !Array.isArray(data[k])) return false;
    }
    // healthDeleted's two lists are NORMALISED on load (cleanHealthDeleted), not
    // refused here: a stray entry in a list of refusals is not worth a pull.
    for (const k of ['prefs', 'foodLogs', 'supplementLogs', 'water', 'notif', 'plan', 'nutrition', 'reminders', 'health', 'healthDeleted', 'skips', 'inbox']) {
      if (k in data && data[k] != null && (typeof data[k] !== 'object' || Array.isArray(data[k]))) return false;
    }
    // ELEMENTS, not just sections. A null or a bare value in a record list
    // passed both checks and then threw — at the first `ex.imageSlug` in
    // loadState (which quarantines the whole blob as unreadable) or at the first
    // view that reads a field. `sessions` is the one list loadState already
    // filters, so it is left to it. A food-log DAY is a list of rows and a
    // supplement-log day a map of ticks: their readers call .some / .reduce and
    // index by id, and a day of the wrong kind is refused, not guessed at.
    const isRecord = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
    for (const k of ['exercises', 'cardio', 'cardioTypes', 'cardioPlan', 'sleep', 'foods', 'supplements', 'mealBundles', 'recipes', 'bodyweight', 'shoppingLists']) {
      if (Array.isArray(data[k]) && !data[k].every(isRecord)) return false;
    }
    // A recipe's «shared» marker is NORMALISED, not refused (cleanRecipeShared):
    // a stale marker on one recipe is not worth refusing a pull or a restore.
    if (Array.isArray(data.recipes)) data.recipes.forEach(cleanRecipeShared);
    // The skip record's days are NORMALISED, not refused (cleanSkips): one
    // malformed entry in a list of skipped days is not worth refusing a pull.
    if (isRecord(data.skips)) data.skips = cleanSkips(data.skips);
    // The connector's ledger likewise (cleanInbox), and taken AS IT IS: a
    // replacement blob's ledger is never merged with the one it replaces.
    if (isRecord(data.inbox)) data.inbox = cleanInbox(data.inbox);
    if (isRecord(data.foodLogs) && !Object.keys(data.foodLogs).every((d) => data.foodLogs[d] == null || (Array.isArray(data.foodLogs[d]) && data.foodLogs[d].every(isRecord)))) return false;
    if (isRecord(data.supplementLogs) && !Object.keys(data.supplementLogs).every((d) => data.supplementLogs[d] == null || isRecord(data.supplementLogs[d]))) return false;
    // `name` on the list and `quantity`/`unit` on an item are LEGACY: a device on
    // an older build still syncs them into this row, so they are permitted and
    // never required. What must hold is the shape a reader depends on.
    if (Array.isArray(data.shoppingLists) && !data.shoppingLists.every(list => list &&
      (list.name == null || typeof list.name === 'string') &&
      Array.isArray(list.items) && list.items.every(it => it && typeof it.name === 'string' &&
        (it.amounts == null || Array.isArray(it.amounts) && it.amounts.every(a => typeof a === 'string')) &&
        (it.quantity == null || Number.isFinite(it.quantity) && it.quantity > 0) &&
        ['', 'g','kg','ml','l','piece'].includes(it.unit || '')))) return false;
    return true;
  },
  // Reject a blob whose entity IDs are not the safe charset our uid() produces.
  // IDs are interpolated into HTML `data-*` attributes across the render layer, so
  // an id like `"><img onerror=...>` from a hand-crafted import/backup would be an
  // attribute-breakout XSS. App-generated ids are always [A-Za-z0-9_-]; anything
  // else can only come from a tampered file, so we refuse the whole import.
  _idSafe(value) {
    return entityIdSafe(value);
  },
  _idsSafe(data) {
    const ok = (v) => v == null || this._idSafe(v);
    const listOk = (arr, keys) => !Array.isArray(arr) || arr.every((r) => !r || keys.every((k) => ok(r[k])));
    if (!listOk(data.exercises, ['id'])) return false;
    if (!listOk(data.sessions, ['id', 'exerciseId'])) return false;
    if (!listOk(data.cardio, ['id', 'type', 'planId'])) return false;
    if (!listOk(data.cardioTypes, ['id'])) return false;
    // Every scheduled row MUST carry a safe id — it is interpolated into
    // data-cardio-done / data-cardio-sched-edit, and it is the planId join key.
    if (Array.isArray(data.cardioPlan) && !data.cardioPlan.every((r) => r && entityIdSafe(r.id))) return false;
    if (!listOk(data.cardioPlan, ['id', 'type'])) return false;
    if (!listOk(data.sleep, ['id'])) return false;
    if (!listOk(data.foods, ['id'])) return false;
    if (!listOk(data.supplements, ['id'])) return false;
    for (const key of ['mealBundles', 'recipes', 'shoppingLists']) {
      if (!listOk(data[key], ['id'])) return false;
      if (Array.isArray(data[key]) && !data[key].every(x => x && Array.isArray(x.items) && listOk(x.items, ['id']))) return false;
    }
    const fl = data.foodLogs;
    if (fl && typeof fl === 'object' && !Array.isArray(fl)) {
      for (const d of Object.keys(fl)) if (!listOk(fl[d], ['id', 'foodId'])) return false;
    }
    const sl = data.supplementLogs;
    if (sl && typeof sl === 'object' && !Array.isArray(sl)) {
      for (const d of Object.keys(sl)) {
        const day = sl[d];
        if (day && typeof day === 'object') for (const sid of Object.keys(day)) if (!ok(sid)) return false;
      }
    }
    // skips carries no entity id: its keys are ISO days, and cleanSkips (on load
    // and in _validateBlob) drops any key that is not one.
    return true;
  },
  importJSON(json) {
    try {
      const data = JSON.parse(json);
      if (!this._validateBlob(data)) return false;
      if (!this._idsSafe(data)) return false;   // block attribute-breakout XSS via tampered ids

      // GO IN THROUGH THE SAME DOOR AS A CLOUD PULL: write the raw blob, then
      // let loadState() re-read it. This used to do `STATE = data; save();`,
      // which skipped every backfill loadState performs — and _validateBlob
      // deliberately only insists on `exercises`, so a legitimate backup can be
      // missing `prefs`, `cardio`, `sessions`, `foods`… Restoring one left
      // STATE.cardio undefined and the Cardio tab threw "not iterable"; a
      // missing `prefs` made every setter throw, which killed the mode toggle
      // outright. Routing through loadState() also picks up the schema
      // migrations for free — including the v210 clamp that rewrites a retired
      // theme id, which a backup taken before v210 still carries.
      //
      // Written with a bare setItem, not writeStore(): writeStore refuses while
      // READ-ONLY is set, and a restore is precisely the DELIBERATE whole-blob
      // replacement that is supposed to lift READ-ONLY. reloadState() clears the
      // flag and lets loadState() re-decide from the new bytes.
      const before = storeSnapshot();
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
      } catch (_) {
        return false;   // quota / private mode — say so rather than report success
      }
      reloadState();
      // A load that FAILED is a failed import, whatever the validators said: it
      // left the device READ-ONLY on a quarantined copy, and reporting success
      // here pushed those bytes to every device of the account. Put the previous
      // bytes back, and tell the caller the truth.
      if (STATE_LOAD_FAILED) {
        restoreStore(before);
        return false;
      }
      // The restored blob is now the device's truth and has to reach the cloud.
      if (typeof window !== 'undefined' && window.Cloud && window.Cloud.onLocalChange) {
        window.Cloud.onLocalChange();
      }
      return true;
    } catch (e) {
      return false;
    }
  },
  resetAll() {
    // A rebuild of the SAME blob keeps the connector's ledger: without it a
    // Reset, once pushed, would offer every operation of the last week again.
    const ledger = cleanInbox(STATE && STATE.inbox);
    STATE = withImageAccessors(defaultState());
    STATE.inbox = ledger;
    STATE_LOAD_FAILED = false;   // a reset is a deliberate replacement — see importJSON
    SCHEMA_TOO_NEW = false;      // …with this build's own default, not a newer build's blob
    imgPrune();                  // the wiped exercises' photos go with them
    save();
  },

  // ----- Exercises -----
  exercises: {
    list() {
      return [...STATE.exercises].sort((a, b) => {
        if (a.category !== b.category) {
          return EXERCISE_CATEGORIES.indexOf(a.category) - EXERCISE_CATEGORIES.indexOf(b.category);
        }
        return a.name.localeCompare(b.name);
      });
    },
    getById(id) {
      return STATE.exercises.find((e) => e.id === id);
    },
    add({ name, category, customImage, imagePath }) {
      const ex = {
        id: uid(),
        name: name.trim(),
        category: category || 'Other',
        imageSlug: null,
        customImage: customImage || null,
        // Storage path of the durable backup copy of customImage (set once the
        // upload lands — see Cloud.backupExerciseImage / syncExerciseImages).
        imagePath: imagePath || null,
        // When the photo was last set (syncs with the blob); imageCleared says
        // an explicit removal happened — see defineImgAccessor's reconciliation.
        imageAt: customImage ? new Date().toISOString() : null,
        imageCleared: false,
        isCustom: true,
        inMyList: true,
        createdAt: new Date().toISOString(),
      };
      STATE.exercises.push(ex);
      defineImgAccessor(ex);   // moves the inline photo to the side store
      save();
      return ex;
    },
    update(id, data) {
      const ex = STATE.exercises.find((x) => x.id === id);
      if (!ex) return null;
      defineImgAccessor(ex);
      if (data.name != null) ex.name = data.name.trim();
      if (data.category != null) ex.category = data.category;
      if (data.customImage !== undefined) {
        if (data.customImage) {
          // Same bytes as we already hold (the edit modal re-sends the photo on
          // every save) → nothing changes; a new stamp here would make every
          // other device drop and re-download an unchanged photo.
          if (data.customImage !== imgGet(id)) {
            ex.imageAt = new Date().toISOString();
            ex.imageCleared = false;
            // The bucket copy is now STALE. Drop the pointer so the upload runs
            // again (syncExerciseImages retries `customImage && !imagePath`) and
            // the push carries the new bytes inline until it lands.
            ex.imagePath = null;
            ex.customImage = data.customImage;   // side store, via the accessor
            imgAtSet(id, ex.imageAt);
          }
        } else {
          // An explicit removal. The tombstone travels in the blob so every
          // other device drops its copy on the next pull, instead of keeping
          // the photo and pushing it straight back into the account.
          ex.imageAt = null;
          ex.imageCleared = true;
          ex.imagePath = null;
          ex.customImage = null;
          imgAtSet(id, null);
        }
      }
      if (data.imagePath !== undefined) ex.imagePath = data.imagePath;
      save();
      return ex;
    },
    // The photo alone — no blob write, no cloud dirty flag. For the boot-time
    // heal from the bucket: a restored base64 is re-derivable, and writing the
    // whole blob once per healed image was the first-launch cost on a new phone.
    setImage(id, dataUrl) {
      const ex = STATE.exercises.find((x) => x.id === id);
      if (!ex) return false;
      defineImgAccessor(ex);
      const ok = imgSet(id, dataUrl);
      if (ok) imgAtSet(id, ex.imageAt || null);
      return ok;
    },
    getImage(id) { return imgGet(id); },
    remove(id) {
      STATE.exercises = STATE.exercises.filter((e) => e.id !== id);
      STATE.sessions = STATE.sessions.filter((s) => s.exerciseId !== id);
      // ...and the plan. A deleted exercise used to stay in its cycle slot as a
      // dangling id: readers that filter(Boolean) hid it, three that count did not.
      if (STATE.plan && Array.isArray(STATE.plan.cycle)) {
        STATE.plan.cycle.forEach((slot) => {
          if (slot && Array.isArray(slot.exerciseIds)) {
            slot.exerciseIds = slot.exerciseIds.filter((x) => x !== id);
            if (slot.targets) slot.targets = normalizePlanTargets(slot.targets, slot.exerciseIds);
          }
        });
      }
      imgSet(id, null); imgAtSet(id, null);
      // ...and every undo that would bring any of it back. The purge above is a
      // raw save, outside the ledger, so an earlier 'session_deleted' entry still
      // passed apply()'s check (the session reads null, and its `after` IS null)
      // and Recent changes re-inserted a session whose exercise was gone —
      // counted in the streak, the week and the calendar, with no page left to
      // delete it from.
      forgetUndoOf(id);
      save();
    },
    setInMyList(id, value) {
      const ex = STATE.exercises.find((x) => x.id === id);
      if (!ex) return null;
      ex.inMyList = !!value;
      save();
      return ex;
    },
    // Merge admin-curated GLOBAL exercises (pulled from Supabase, owner_id IS
    // NULL) into this device's library as ordinary, non-custom entries — same
    // shape as the built-in seed/machine catalog above. Additive + idempotent:
    // skips any name already present (case-insensitive) so calling this again
    // on every boot never duplicates and never touches what the user already
    // has. isCustom stays false so js/tables.js keeps mapping these by name to
    // the shared global catalog instead of re-uploading them as this user's
    // own customs. `list` items: { name, category, imageSlug, machineType }.
    mergeGlobal(list) {
      if (!Array.isArray(list) || !list.length) return 0;
      const existing = new Set(STATE.exercises.map((e) => (e.name || '').trim().toLowerCase()));
      let added = 0;
      list.forEach((g) => {
        const name = ((g && g.name) || '').trim();
        if (!name) return;
        const key = name.toLowerCase();
        if (existing.has(key)) return;
        existing.add(key);
        STATE.exercises.push({
          id: uid(),
          name,
          category: EXERCISE_CATEGORIES.includes(g.category) ? g.category : 'Other',
          imageSlug: g.imageSlug || null,
          machineType: g.machineType || null,
          isCustom: false,
          inMyList: false,
          createdAt: new Date().toISOString(),
        });
        defineImgAccessor(STATE.exercises[STATE.exercises.length - 1]);
        added++;
      });
      // Housekeeping: the global catalog is admin-owned and re-pulled on every
      // boot, so merging it must never flag the blob dirty (see saveLocal).
      if (added) saveLocal();
      return added;
    },
  },

  // ----- Sessions (workout sets logged per exercise) -----
  sessions: {
    listByExercise(exerciseId) {
      return STATE.sessions
        .filter((s) => s.exerciseId === exerciseId)
        .sort((a, b) => isoDesc(a.date, b.date) || isoDesc(a.createdAt, b.createdAt));
    },
    listAll() {
      return [...STATE.sessions].sort(
        (a, b) => isoDesc(a.date, b.date) || isoDesc(a.createdAt, b.createdAt)
      );
    },
    lastForExercise(exerciseId, excludeId = null) {
      const list = this.listByExercise(exerciseId).filter((s) => s.id !== excludeId);
      return list[0] || null;
    },
    get(id) {
      return STATE.sessions.find((s) => s.id === id) || null;
    },
    // `kind` is optional and today only ever 'minimum' — the reduced session the
    // rest-day sheet offers instead of nothing. It is written ONLY when present,
    // so the millions of ordinary sessions do not each carry a null field: the
    // blob is serialised whole and uploaded on every save.
    add({ exerciseId, date, sets, kind, replaces }) {
      const session = {
        id: uid(),
        exerciseId,
        date,
        ...(kind ? { kind } : {}),
        // The plan exercise a guided-run SWAP put this one in place of, for
        // that date only. The run's own list lives in viewContext and dies with
        // it — a closed app, the back arrow — and this is what lets the day be
        // rebuilt from the database with the substitute IN ITS PLACE (app.js
        // dayIds). Only ever an id, and only ever compared with the plan's own.
        ...(replaces && replaces !== exerciseId && entityIdSafe(replaces) ? { replaces } : {}),
        sets: sets.map(storedSet),
        createdAt: new Date().toISOString(),
      };
      const result = changeSlice(() => STATE.sessions.find(x => x.id === session.id) || null,
        next => { STATE.sessions = STATE.sessions.filter(x => x.id !== session.id); if (next) STATE.sessions.push(next); }, session, 'session_saved');
      return result.ok ? session : null;
    },
    update(id, { date, sets }) {
      const s = STATE.sessions.find((x) => x.id === id);
      if (!s) return null;
      const next = copyData(s);
      if (date) next.date = date;
      if (sets) next.sets = sets.map(storedSet);   // edited, never rebuilt — see storedSet
      const result = changeSlice(() => STATE.sessions.find(x => x.id === id) || null,
        value => { STATE.sessions = STATE.sessions.map(x => x.id === id ? value : x); }, next, 'session_updated');
      return result.ok ? next : null;
    },
    remove(id) {
      return changeSlice(() => STATE.sessions.find(x => x.id === id) || null,
        next => { STATE.sessions = STATE.sessions.filter(x => x.id !== id); if (next) STATE.sessions.push(next); }, null, 'session_deleted');
    },
    // Best stats across all sessions of an exercise
    bestStats(exerciseId, sessions) {
      const list = sessions || this.listByExercise(exerciseId);
      let maxWeight = 0;
      let maxReps = 0;
      let maxVolume = 0;
      let totalSets = 0;
      list.forEach((s) => {
        let sessionVol = 0;
        s.sets.forEach((set) => {
          if (set.weight > maxWeight) maxWeight = set.weight;
          if (set.reps > maxReps) maxReps = set.reps;
          sessionVol += set.reps * set.weight;
          totalSets += 1;
        });
        if (sessionVol > maxVolume) maxVolume = sessionVol;
      });
      return { maxWeight, maxReps, maxVolume, totalSets, sessionCount: list.length };
    },
    // Returns the best Epley 1RM (kg) across all sets of all sessions for an
    // exercise. Must scan raw per-set values because maxWeight and maxReps in
    // bestStats() can come from DIFFERENT sets, making the naive product wrong.
    bestOneRM(exerciseId, sessions) {
      let best = 0;
      (sessions || this.listByExercise(exerciseId)).forEach((s) => {
        (s.sets || []).forEach((set) => {
          if (set.reps > 0 && set.weight > 0) {
            const orm = set.weight * (1 + set.reps / 30);
            if (orm > best) best = orm;
          }
        });
      });
      return best; // 0 if no valid sets
    },
    // Snapshot of both PR values, optionally excluding one session id (edit path).
    // Returns { maxWeight, bestORM, sessionCount } for the exercise.
    prSnapshot(exerciseId, excludeId = null) {
      const sessions = excludeId
        ? this.listByExercise(exerciseId).filter((s) => s.id !== excludeId)
        : this.listByExercise(exerciseId);
      let maxWeight = 0, bestORM = 0;
      sessions.forEach((s) => {
        (s.sets || []).forEach((set) => {
          if (set.weight > maxWeight) maxWeight = set.weight;
          if (set.reps > 0 && set.weight > 0) {
            const orm = set.weight * (1 + set.reps / 30);
            if (orm > bestORM) bestORM = orm;
          }
        });
      });
      return { maxWeight, bestORM, sessionCount: sessions.length };
    },
    // ONE pass over every session, grouped by exercise, carrying everything
    // bestStats() and prSnapshot() return. Those three each re-filter the WHOLE
    // session list for one exercise — and listByExercise() sorts the match too,
    // which none of them need — so a screen asking about every exercise ran one
    // full scan plus one throwaway sort PER exercise. Measured at roughly fifty
    // times the cost of this single grouping pass on a real-sized log, on the
    // three screens that do exactly that: Program's top records, Personal
    // Records, and the exercise grid (which rebuilds on every filter tap and
    // every keystroke). The per-exercise functions keep their fetch fallback
    // for single-exercise callers, while a caller already holding that exercise's
    // sessions can pass the array and avoid paying for the same filter again.
    statsByExercise() {
      const idx = Object.create(null);
      STATE.sessions.forEach((s) => {
        let e = idx[s.exerciseId];
        if (!e) e = idx[s.exerciseId] = this.emptyStats();
        e.sessionCount += 1;
        let vol = 0;
        (s.sets || []).forEach((set) => {
          const w = Number(set.weight) || 0, r = Number(set.reps) || 0;
          if (w > e.maxWeight) e.maxWeight = w;
          if (r > e.maxReps) e.maxReps = r;
          vol += r * w;
          e.totalSets += 1;
          // Epley, per SET: maxWeight and maxReps can come from different sets,
          // so the product of the two maxima is not a real lift.
          if (r > 0 && w > 0) {
            const orm = w * (1 + r / 30);
            if (orm > e.bestORM) e.bestORM = orm;
          }
        });
        if (vol > e.maxVolume) e.maxVolume = vol;
      });
      return idx;
    },
    // The zero row, so a caller can look up an exercise with no sessions at all
    // without a null test at every use site.
    emptyStats() {
      return { maxWeight: 0, maxReps: 0, maxVolume: 0, totalSets: 0, sessionCount: 0, bestORM: 0 };
    },
  },

  // ----- Reminders -----

  // =========================================================================
  // NOTIFICATIONS — APPLY-notifications.md §2, §3, §6
  //
  // The spec asks for one key, `localStorage['vault.notif.v1']`, holding the
  // whole thing. It is split here, deliberately, along the line between a
  // PREFERENCE and a COUNTER:
  //
  //   · the config (window, channels) lives in the blob, reached through DB.*
  //     like everything else. Writing it straight to localStorage would break
  //     this project's one hard storage rule AND would mean the reminder times
  //     you set on the phone never reach the web, because only the blob syncs.
  //   · `day` — today's date, count and sent tags — stays device-local, and
  //     that is not a shortcut. It is the daily-cap ledger. Syncing it would let
  //     a cap spent on the phone silence the laptop, which is the opposite of
  //     what a per-device cap means.
  //
  // The SHAPE the spec specifies is kept exactly; only where each half is
  // written changes.
  // =========================================================================
  notif: {
    DAY_KEY: VAULT_KEYS.notifDay,
    // The delivered-notification LOG. Device-local for the same reason the day
    // ledger is, and one more: it records what THIS DEVICE actually showed. A
    // reminder that arrived on the phone was never seen on the laptop, so
    // syncing the log would make the laptop's history a lie. Config syncs
    // (a time set on the phone must reach the web); the record of what was
    // shown does not.
    LOG_KEY: VAULT_KEYS.notifLog,
    LOG_MAX: 120,
    // What sync() last armed, so a foreground can tell which of those alarms
    // fired while the app was dead. See Notify.reconcile().
    ARMED_KEY: VAULT_KEYS.notifArmed,
    // How many days ahead the native path arms. Owner's choice.
    //
    // This is the number that replaced an UNBOUNDED daily repeat. `{on:{hour,
    // minute}}` repeats forever at a wall-clock time, but every condition was
    // evaluated for the day it was armed — so the training alarm fired on rest
    // days and the streak alarm fired on a broken streak, until the next
    // foreground. Concrete dated alarms can express "not on Thursday"; a
    // repeat cannot. The cost is that they EXPIRE: go this many days without
    // opening the app and reminders stop until you do.
    ARM_DAYS: 7,
    // A runaway guard, not a policy. 7 days x a cap of 6 is 42; Android drops a
    // schedule that gets silly rather than erroring, so cap it well above the
    // real worst case and trim from the FURTHEST day first.
    MAX_ARMED: 60,
    MAX_WATER_SLOTS: 12,

    // ONE-TIME MIGRATION from the v208 DB.reminders config. Without it, "one
    // system" would silently discard every supplement time and water setting a
    // user had already configured — they would open the new page and find it
    // empty. Runs once: the marker is DB.notif existing at all.
    migrateFromReminders() {
      if (STATE.notif) return false;
      let r = null;
      try { r = DB.reminders.get(); } catch (_) { return false; }
      const next = this.defaults();
      if (r && r.enabled) {
        const doses = [];
        (STATE.supplements || []).forEach((sup) => {
          (sup.times || []).forEach((hhmm, i) => {
            doses.push({ id: 's' + sup.id + '_' + i, at: hhmm, name: sup.name || '' });
          });
        });
        next.channels.supps.doses = doses;
        next.channels.water.on = !!(r.water && r.water.on);
        if (r.water && r.water.everyMin) next.channels.water.everyMin = r.water.everyMin;
        if (r.water && r.water.from) next.window.start = r.water.from;
        if (r.water && r.water.to) next.window.end = r.water.to;
        // They had already granted permission for the old system, so do not ask
        // again — that would spend the one OS prompt on someone who said yes.
        next.asked = true;
      }
      STATE.notif = next;
      saveLocal();   // a derivation from data already in the blob, not new user data
      return true;
    },

    defaults() {
      return {
        asked: false,
        window: { start: '07:00', end: '23:30' },
        // 'auto' keeps the derived 3-then-6 ramp. A number overrides it; 'none'
        // removes the ceiling entirely. Exposed on the settings page by the
        // owner's decision — a guard that silently drops reminders is a guard
        // the user experiences as "it doesn't work".
        cap: 'auto',
        channels: {
          train: { on: true, mode: 'auto', at: '09:00', offsetMin: 30 },
          // A planned training day with no session logged by this time (v418).
          // ON by default on purpose: a v417 client rebuilds the channels by
          // name and drops this one, and a dropped channel returns as its default.
          missed: { on: true, at: '21:00' },
          supps: { on: true, doses: [] },
          water: { on: true, everyMin: 120 },
          // `meals` mirrors `supps.doses` exactly — {id, at, name} — because the
          // owner sets the times. That is also what finally gives {meal} a data
          // source: the app has no meal-window concept anywhere (the only
          // "meal" string in the codebase is a food-CATEGORY label), so this
          // template could never have been filled from anything else.
          food: { on: true, meals: [] },
          streak: { on: true },
        },
      };
    },

    // Same discipline as DB.reminders: get() fixes the shape, every setter
    // writes the WHOLE object back, so no setter can drop a sibling's field.
    get() {
      const d = this.defaults();
      const n = STATE.notif || {};
      const c = n.channels || {};
      // `cap` arrived after the first shipped shape, so an older blob has no
      // field at all — which must read as 'auto', not as 0.
      let cap = n.cap;
      if (cap !== 'none' && !(Number(cap) > 0)) cap = 'auto';
      // The missed channel's time is HEALED here, like the window's: this
      // object is synced, and a malformed time would arm nothing anywhere.
      const missed = pickOwn(d.channels.missed, c.missed);
      missed.at = this._validHHMM(missed.at, d.channels.missed.at);
      return {
        asked: !!n.asked,
        cap,
        // STRICT, not Object.assign: a malformed write (proven possible — a
        // string patch spreads to {"0":"1","1":"4",…}) must die HERE, on the
        // next read, instead of riding the blob to every device. Only start/end
        // survive, and only as valid HH:MM.
        window: {
          start: this._validHHMM((n.window || {}).start, d.window.start),
          end: this._validHHMM((n.window || {}).end, d.window.end),
        },
        // The channels too — by NAME (pickOwn), never Object.assign: `c` is the
        // blob's, and a stray "__proto__" key in it re-pointed the default's
        // prototype, so the next hasOwnProperty on the channel threw.
        channels: {
          train: pickOwn(d.channels.train, c.train),
          missed,
          supps: Object.assign(pickOwn(d.channels.supps, c.supps), {
            doses: Array.isArray((c.supps || {}).doses) ? c.supps.doses.slice() : [],
          }),
          water: pickOwn(d.channels.water, c.water),
          // The old shape was {on, delayMin} — a delay after a "meal window"
          // that never existed in the app. It is dropped rather than migrated:
          // there is no time to derive from it. `on` carries over untouched, so
          // a user who switched the channel off stays switched off.
          food: Object.assign(pickOwn(d.channels.food, c.food), {
            meals: Array.isArray((c.food || {}).meals) ? c.food.meals.slice() : [],
          }),
          streak: pickOwn(d.channels.streak, c.streak),
        },
      };
    },
    setAsked() { STATE.notif = Object.assign(this.get(), { asked: true }); save(); },
    setCap(v) {
      const cur = this.get();
      cur.cap = (v === 'none' || Number(v) > 0) ? v : 'auto';
      STATE.notif = cur;
      save();
    },

    // Project a supplement's OWN times into the dose list.
    //
    // There were two supplement-time UIs writing to two different stores: the
    // supplement editor wrote `sup.times`, which the scheduler never reads, and
    // the notifications page wrote channels.supps.doses, which it does. So a
    // time set on the supplement itself did nothing at all — it saved, it
    // displayed, and it never notified.
    //
    // Derived doses are marked `auto` and are replaced wholesale on every save,
    // so editing or deleting a time on the supplement is reflected exactly.
    // Doses added by hand on the notifications page carry no `auto` flag and are
    // never touched. They come out LINKED, which is what lets them fall silent
    // once the supplement is ticked off for the day.
    syncSuppDoses(suppId, name, times) {
      if (!suppId) return;
      const cur = this.get();
      const kept = cur.channels.supps.doses.filter((d) => {
        // Sweep only what THIS function owns: the doses it derived last time,
        // which it is about to rebuild. The `auto` test is load-bearing — on
        // `d.suppId === suppId` alone, a dose the user typed on the reminders
        // page and merely LINKED to this supplement was deleted the next time
        // they edited that supplement, silently and with no way back.
        if (d.auto && d.suppId === suppId) return false;
        // Also sweep the un-linked ids minted by migrateFromReminders(), or the
        // migrated copy and the derived one would both fire for the same dose.
        return String(d.id || '').indexOf('s' + suppId + '_') !== 0;
      });
      (times || []).forEach((at) => {
        if (!at) return;
        kept.push({ id: 's' + suppId + '_' + at, at, name: name || '', suppId, auto: true });
      });
      this.setChannel('supps', { doses: kept });
    },
    // Accepts "H:MM" / "HH:MM" and nothing else; anything malformed keeps the
    // fallback. The shape gate matters because this object is SYNCED: one bad
    // write here used to fan out to every device the account owns.
    _validHHMM(v, fallback) {
      const m = /^([0-9]{1,2}):([0-9]{2})$/.exec(String(v == null ? '' : v).trim());
      if (!m) return fallback;
      const h = Number(m[1]), mi = Number(m[2]);
      if (h > 23 || mi > 59) return fallback;
      return String(h).padStart(2, '0') + ':' + m[2];
    },
    setWindow(patch) {
      const cur = this.get();               // get() has already healed the shape
      const win = { start: cur.window.start, end: cur.window.end };
      if (patch && typeof patch === 'object' && !Array.isArray(patch)) {
        if ('start' in patch) win.start = this._validHHMM(patch.start, win.start);
        if ('end' in patch) win.end = this._validHHMM(patch.end, win.end);
      }
      STATE.notif = Object.assign(cur, { window: win });
      save();
    },
    setChannel(id, patch) {
      const cur = this.get();
      if (!cur.channels[id]) return;
      if (id === 'missed') {
        // Field by field: on, and a valid at — '25:99' keeps the time already set.
        const p = patch && typeof patch === 'object' && !Array.isArray(patch) ? patch : {};
        if ('on' in p) cur.channels.missed.on = !!p.on;
        if ('at' in p) cur.channels.missed.at = this._validHHMM(p.at, cur.channels.missed.at);
      } else cur.channels[id] = Object.assign(cur.channels[id], patch || {});
      STATE.notif = cur;
      save();
    },

    // ----- today's ledger (device-local, see the note above) ----------------
    day() {
      let d = null;
      try { d = JSON.parse(localStorage.getItem(this.DAY_KEY) || 'null'); } catch (_) { d = null; }
      const today = todayISO();
      if (!d || d.date !== today) d = { date: today, count: 0, sent: [] };
      return d;
    },
    _writeDay(d) {
      try { localStorage.setItem(this.DAY_KEY, JSON.stringify(d)); } catch (_) {}
    },
    markSent(tag) {
      const d = this.day();
      if (d.sent.indexOf(tag) !== -1) return false;   // the tag IS the dedupe
      d.sent.push(tag);
      d.count += 1;
      this._writeDay(d);
      return true;
    },
    alreadySent(tag) { return this.day().sent.indexOf(tag) !== -1; },

    // The cap is 6, or 3 while the account is under 14 days old — a new user
    // judges the app by its first week, and six a day in that week reads as
    // noise before any of it has proved useful. Not exposed as a setting.
    dailyCap(iso) {
      const set = this.get().cap;
      if (set === 'none') return Infinity;
      if (Number(set) > 0) return Number(set);
      const first = (STATE.sessions || []).concat(STATE.cardio || [])
        .map((s) => s.date).filter(Boolean).sort()[0];
      if (!first) return 3;
      // Measured against the DAY BEING SCHEDULED, not against now: arming a week
      // ahead crosses the 14-day line, and a day on the far side of it deserves
      // the cap it will actually have when it arrives.
      const on = this._dateOf(iso || todayISO()).getTime();
      const age = Math.floor((on - this._dateOf(first).getTime()) / 864e5);
      return age < 14 ? 3 : 6;
    },

    // ----- the wake window --------------------------------------------------
    // start > end means it crosses midnight (14:00 -> 06:00), so the test has
    // to be an OR rather than a range. Getting this wrong silently drops every
    // reminder for anyone on a night schedule.
    inWindow(hhmm) {
      const w = this.get().window;
      const t = this._min(hhmm), a = this._min(w.start), b = this._min(w.end);
      return a <= b ? (t >= a && t <= b) : (t >= a || t <= b);
    },

    // ----- small shared helpers ---------------------------------------------

    _min(hhmm) {
      const p = String(hhmm).split(':');
      return (Number(p[0]) || 0) * 60 + (Number(p[1]) || 0);
    },
    _hhmm(min) {
      const m = ((Math.round(min) % 1440) + 1440) % 1440;
      return pad2(Math.floor(m / 60)) + ':' + pad2(m % 60);
    },

    // The ONE writer of at/hour/minute. They used to be set in two places — the
    // item was built with all three, then the out-of-window deferral rewrote
    // only `at`. The in-app path reads `at` and the native path reads
    // hour/minute, so a deferred dose armed the OS alarm for the ORIGINAL time,
    // outside the window it had just been moved out of. One writer means they
    // can no longer disagree.
    _setAt(it, hhmm) {
      it.at = hhmm;
      it.hour = Math.floor(this._min(hhmm) / 60);
      it.minute = this._min(hhmm) % 60;
      return it;
    },

    // Numeric constructor, deliberately. `new Date('2026-08-04')` parses as UTC
    // and `toISOString()` converts back — both shift the day for anyone east of
    // UTC, which is the bug class CLAUDE.md records happening three times.
    _dateOf(iso, h, m) {
      const p = String(iso).split('-');
      return new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]), h || 0, m || 0, 0, 0);
    },

    // ⚠️ ONE ANSWER TO «IS THIS REMINDER STILL DUE?», asked when the timers are
    // ARMED (scheduleForDate) and again when one FIRES (deliver() in app.js).
    // It used to be asked at arm time only, and ticking a dose, eating to the
    // target or training does not re-arm — so the reminder arrived for the very
    // thing the user had just done. Only TODAY can be asked: whether tomorrow's
    // dose is ticked by 08:00 is not a fact yet, so any other date answers yes.
    stillDue(item) {
      const it = item || {};
      const iso = it.date || todayISO();
      if (iso !== todayISO()) return true;
      const p = it.payload || {};
      switch (it.channel) {
        // Both training reminders go quiet once ANY session is logged today, or
        // once the day is declared a rest (v418; cardio does not count, see
        // DB.skips). The training reminder used to arrive after the user had
        // already trained, and a rest taken at noon left the in-app timer live.
        case 'train':
        case 'missed': return !DB.skips._trainedOn(iso) && !DB.plan.isRest(iso);
        // A dose linked to a real supplement goes quiet once it is ticked off —
        // the permission sheet's promise, «logging something cancels its reminder».
        case 'supps': return !(p.suppId && DB.supplements.isTaken(p.suppId, iso));
        // Silent with no calorie target (a «N kcal left» with no N), and once
        // today's target is met.
        case 'food': {
          if (!DB.nutrition.hasTargets()) return false;
          const goal = Number((DB.nutrition.get().targets || {}).calories) || 0;
          return (DB.foodLogs.totalsForDate(iso).calories || 0) < goal;
        }
        // The streak is at risk only while today has nothing logged on it.
        case 'streak': return !this._activityOn(iso);
        case 'water': {
          const goal = (DB.water && DB.water.goal) ? DB.water.goal() : 0;
          return !(goal > 0 && DB.water.get(iso) >= goal);
        }
        default: return true;
      }
    },

    // Same definition computeStreak() uses: any session or cardio row on that
    // calendar day.
    _activityOn(iso) {
      if ((STATE.sessions || []).some((s) => s.date === iso)) return true;
      return (STATE.cardio || []).some((c) => c.date === iso);
    },

    // Consecutive active days ending the day BEFORE `iso`.
    //
    // Not computeStreak(): that one counts today when today has activity, so
    // asking it "is the streak at risk?" on a day you already trained returns a
    // healthy number and the last-call alarm fires anyway. What the streak
    // channel needs is the run that is standing there UNEXTENDED — which is
    // exactly the run ending yesterday.
    _streakEndingBefore(iso) {
      let n = 0;
      let cur = addDaysISO(iso, -1);
      while (this._activityOn(cur) && n < 3650) { n += 1; cur = addDaysISO(cur, -1); }
      return n;
    },

    // Pull a fixed time inside the wake window. Without this, a user whose day
    // ends at 18:00 is scheduled a 19:30 streak reminder and then has it dropped
    // by the window guard — the channel is on, configured, and silent forever.
    _clampToWindow(hhmm) {
      const w = this.get().window;
      const a = this._min(w.start), b = this._min(w.end), t = this._min(hhmm);
      if (a > b) {
        // Crosses midnight (22:00 -> 06:00). Inside is t >= a OR t <= b, so the
        // OUTSIDE band is (b, a) — the WIDEST part of the day, not the narrowest.
        // Returning hhmm unchanged here handed the window guard a 09:00 that it
        // then dropped, leaving the train and streak channels switched on,
        // configured, and permanently silent for anyone on a night schedule.
        if (t >= a || t <= b) return hhmm;
        // Outside: snap to whichever edge is nearer around the clock, keeping the
        // same 30-minute lead before the window closes that the day case uses.
        return (t - b) <= (a - t) ? this._hhmm(Math.max(0, b - 30)) : this._hhmm(a);
      }
      if (t >= a && t <= b) return hhmm;
      return this._hhmm(t > b ? Math.max(a, b - 30) : a);
    },

    // Where a reminder takes you when tapped. ONE map — it used to exist twice,
    // and the copy in notify.js keyed off `it.kind`, a field these items have
    // never carried, so every catch-up tap silently went to `supplements`.
    destFor(channel) {
      const map = {
        train: { view: 'session-day', context: { date: todayISO() } },
        missed: { view: 'home' },
        supps: { view: 'supplements' },
        water: { view: 'food' },
        food: { view: 'food' },
        streak: { view: 'home' },
      };
      return map[channel] || { view: 'home' };
    },

    // ----- §3: the schedule -------------------------------------------------
    //
    // Returns the reminders for ONE calendar date, already past every guard in
    // §6. It computes and nothing else: no sending, no timers, no platform
    // knowledge. That is what lets the executor be swapped without touching any
    // of this.
    //
    // PER DATE, not "today", and that is the whole point. Every condition here
    // — is it a training day, is the streak unextended, has the goal been met —
    // is a property of a SPECIFIC day. The native path used to arm an unbounded
    // daily repeat from a single day's answers, so a Monday rest day inherited
    // Sunday's training alarm forever.
    //
    // opts.includePast / opts.includeSent relax the two guards that only make
    // sense for "what is still coming". Notify.missed() asks the opposite
    // question and passes includePast — so there is one code path, not two that
    // can drift.
    scheduleForDate(iso, opts) {
      const o = opts || {};
      const out = [];
      const cfg = this.get();
      const ch = cfg.channels;
      const today = todayISO();
      const isToday = iso === today;
      const D = this._dateOf(iso);
      const dayOffset = Math.round((D.getTime() - this._dateOf(today).getTime()) / 864e5);
      const now = new Date();
      const nowMin = now.getHours() * 60 + now.getMinutes();

      // Every item carries BOTH shapes: `at`/`channel`/`payload` for the in-app
      // path, and `id`/`hour`/`minute` for the Capacitor plugin, which keys
      // notifications by INTEGER id. The id is derived from the tag, and the tag
      // carries the DATE and the TIME rather than an index — so it is stable
      // across runs and across a re-distribution, which is what lets a re-sync
      // REPLACE an alarm instead of orphaning it and arming a duplicate.
      const push = (at, channel, tag, payload) => {
        out.push(this._setAt({ date: iso, dayOffset, channel, tag, payload, id: hashId(tag) }, at));
      };

      // -- train ------------------------------------------------------------
      // Training days only, and never on a scheduled rest day — asked of THIS
      // date, so a rest day genuinely produces nothing.
      const workout = DB.plan.workoutForDate(D);
      if (ch.train.on && workout) {
        let at = ch.train.at || '09:00';
        if (ch.train.mode === 'auto') {
          // `createdAt`, not a start time — sessions do not record one. It is
          // the moment the set was logged, which happens during or right after
          // the workout, so its time-of-day is the closest thing the data has
          // to "when do they train". Checked: no session field named startedAt
          // exists anywhere, so averaging that would have silently found zero
          // samples and fallen back to 09:00 forever.
          const times = (STATE.sessions || [])
            .filter((s) => s.createdAt).slice(-10).map((s) => new Date(s.createdAt))
            .filter((d) => !isNaN(d));
          if (times.length >= 3) {
            const avg = times.reduce((a, d) => a + d.getHours() * 60 + d.getMinutes(), 0) / times.length;
            const mins = Math.max(0, Math.round(avg) - (Number(ch.train.offsetMin) || 30));
            at = this._hhmm(mins);
          }
          // Under three logged sessions there is no habit to infer, so the spec
          // fixes 09:00 rather than averaging one data point into a guess.
        }
        push(this._clampToWindow(at), 'train', 'train:' + iso,
          { name: workout.name || '' });
      }

      // -- missed -------------------------------------------------------------
      // The same training days, at the user's own evening time: no session yet,
      // and the day is about to be recorded as one without training. Not a
      // demand, and its words say so. Quiet once a session is logged
      // (stillDue(), in the guards below).
      if (ch.missed.on && workout) {
        push(this._clampToWindow(ch.missed.at), 'missed', 'missed:' + iso, { name: workout.name || '' });
      }

      // -- supps -------------------------------------------------------------
      // One per configured dose, at its own time. No time is ever suggested.
      if (ch.supps.on) {
        ch.supps.doses.forEach((d, i) => {
          if (!d || !d.at) return;
          // A ticked, linked dose goes quiet — stillDue(), in the guards below.
          push(d.at, 'supps', 'supps:' + (d.id || i) + ':' + iso,
            { name: d.name || '', suppId: d.suppId || null });
        });
      }

      // -- food --------------------------------------------------------------
      // Times the owner sets, exactly like a supplement dose. Silent with no
      // calorie target — a "you have N kcal left" with no N is the defect this
      // whole rebuild exists to remove — and silent once today's target is met.
      // (Today's met target is stillDue()'s to answer, in the guards below.)
      if (ch.food.on && DB.nutrition.hasTargets()) {
        ch.food.meals.forEach((m, i) => {
          if (!m || !m.at) return;
          push(m.at, 'food', 'food:' + (m.id || i) + ':' + iso,
            { name: m.name || '' });
        });
      }

      // -- streak -------------------------------------------------------------
      // All the conditions the old comment promised and only one of which was
      // implemented: a streak worth protecting, NOTHING LOGGED TODAY, and a time
      // that is actually inside the user's own window. Today only — whether a
      // future day will be "at risk" is unknowable, and arming it would be a
      // guess dressed as a fact.
      // (Nothing logged today is stillDue()'s to answer, in the guards below.)
      if (ch.streak.on && isToday) {
        const run = this._streakEndingBefore(iso);
        if (run >= 7) push(this._clampToWindow('19:30'), 'streak', 'streak:' + iso, { n: run });
      }

      // §6 guards, applied here so no caller can forget one.
      const kept = out.filter((it) => {
        if (isToday && !this.stillDue(it)) return false;   // the rule deliver() asks again at fire time
        if (isToday && !o.includeSent && this.alreadySent(it.tag)) return false;
        // Outside the wake window: supps and food defer to window.start (via
        // _setAt, so hour/minute move with it), everything else is dropped.
        if (!this.inWindow(it.at)) {
          if (it.channel !== 'supps' && it.channel !== 'food') return false;
          this._setAt(it, cfg.window.start);
        }
        // Past due is dropped BEFORE the cap is counted. It used to be dropped
        // by the caller, after — so opening the app in the evening spent the
        // whole day's allowance on reminders whose moment had already gone.
        if (isToday && !o.includePast && this._min(it.at) <= nowMin) return false;
        return true;
      });

      // Over the cap, food yields first; train/missed/supps/streak never do. (Water is
      // not in this list because it is no longer generate-then-trim — see below.)
      // noCap lets the notifications page compute how many were HELD BACK, by
      // asking the same question twice. Without it the cap does its work
      // invisibly, which is a large part of why the schedule felt broken.
      const cap = o.noCap ? Infinity : this.dailyCap(iso);
      const room = Math.max(0, cap - (isToday && !o.noCap ? this.day().count : 0));
      const rank = { food: 1, train: 9, missed: 9, supps: 9, streak: 9 };
      while (kept.length > room) {
        let victim = -1, worst = 9;
        for (let i = kept.length - 1; i >= 0; i--) {
          const r = rank[kept[i].channel];
          if (r < worst) { worst = r; victim = i; }
        }
        if (victim === -1 || worst === 9) break;   // nothing left that may yield
        kept.splice(victim, 1);
      }

      // -- water --------------------------------------------------------------
      // Water yields to every other channel, so it is generated LAST, into
      // whatever room is left. It is also DISTRIBUTED rather than stepped.
      //
      // The old loop stepped from window.start and stopped after 5, which with
      // the defaults died at 15:00 and never reached the 23:30 the user had set.
      // Raising the 5 could not fix it either: the cap then evicted the LATEST
      // slots first, truncating coverage back to the morning by another route.
      // Distributing n slots evenly inside the window means whatever count
      // survives still covers the whole day, which is the thing the user asked
      // for when they set the window.
      const goal = (DB.water && DB.water.goal) ? DB.water.goal() : 0;
      if (ch.water.on && goal > 0 && (!isToday || this.stillDue({ channel: 'water', date: iso }))) {
        const a = this._min(cfg.window.start), b = this._min(cfg.window.end);
        const span = (b >= a) ? (b - a) : (b + 1440 - a);
        const step = Math.max(30, Number(ch.water.everyMin) || 120);
        const free = Math.max(0, room - kept.length);
        const n = Math.min(Math.max(1, Math.round(span / step)), this.MAX_WATER_SLOTS, free);
        const waterStart = out.length;   // where water begins IN `out`, not in `kept`
        for (let k = 1; k <= n; k++) {
          // Deliberately strictly INSIDE the window: a reminder at the exact
          // minute the day starts is noise, and one at the minute it ends is
          // too late to act on. Rounded to 5 so it reads as a time, not a
          // computation.
          const at = this._hhmm(a + Math.round((span * k) / (n + 1) / 5) * 5);
          const tag = 'water:' + iso + ':' + at;
          if (isToday && !o.includeSent && this.alreadySent(tag)) continue;
          if (isToday && !o.includePast && this._min(at) <= nowMin) continue;
          push(at, 'water', tag, {});
        }
        // push() appends to `out`, not `kept` — move the new ones across.
        out.slice(waterStart).forEach((it) => kept.push(it));
      }

      return kept.sort((x, y) => (x.at < y.at ? -1 : x.at > y.at ? 1 : 0));
    },

    // Back-compat: everything that only ever meant "today".
    scheduleAll(opts) { return this.scheduleForDate(todayISO(), opts); },

    // What the NATIVE path arms: today plus the next `days` days, each computed
    // with its own conditions. Trimmed from the FURTHEST day first, so losing
    // the tail costs day 7 and never day 1.
    scheduleAhead(days) {
      const n = Math.max(0, days == null ? this.ARM_DAYS : days);
      let all = [];
      for (let i = 0; i <= n; i++) {
        try { all = all.concat(this.scheduleForDate(addDaysISO(todayISO(), i))); } catch (_) {}
      }
      if (all.length > this.MAX_ARMED) {
        all.sort((a, b) => (a.dayOffset - b.dayOffset) || (a.at < b.at ? -1 : 1));
        all = all.slice(0, this.MAX_ARMED);
      }
      return all;
    },

    // ----- §4: the words ----------------------------------------------------
    //
    // ONE builder, and every delivery path calls it. There used to be two: this
    // logic (in app.js) which read live DB data, and a second in notify.js which
    // read only `item.payload` and then STRIPPED any placeholder it could not
    // fill. The second one fed the OS notifications, the web notifications and
    // the catch-up — i.e. everything that actually reached a phone — so
    // '{cur} of {goal} ml' arrived reading literally "of ml", and
    // '{hours} hours left in your day' arrived at 09:00 with no number in it.
    //
    // THE RULE THAT KEEPS IT GONE: nothing is stripped. Every branch fills every
    // placeholder its key declares, and where a value is genuinely unavailable
    // it selects a DIFFERENT key rather than passing a template with a hole. A
    // stray '{' in the output is now a visible defect instead of a swallowed
    // one — which is exactly how the old one hid for so long.
    _fill(key, vars) {
      const tr = (typeof t === 'function') ? t : (k) => k;
      let s = tr(key);
      Object.keys(vars || {}).forEach((k) => { s = s.split('{' + k + '}').join(vars[k]); });
      return s;
    },

    /**
     * @param {object} item  one item from scheduleForDate()
     * @param {'live'|'plan'} [mode]  defaults from the item's own date.
     *   'live' — today. Read the user's numbers as they stand right now.
     *   'plan' — a day armed in advance. Its words are baked when the alarm is
     *            set, so they must be true at ANY hour of that day: the plan,
     *            the target, never "as of now" arithmetic.
     * @returns {{title:string, body:string}}
     */
    text(item, mode) {
      const tr = (typeof t === 'function') ? t : (k) => k;
      const num = (typeof fmtNum === 'function') ? fmtNum : ((n) => String(n));
      const it = item || {};
      const p = it.payload || {};
      const iso = it.date || todayISO();
      const live = (mode || (iso === todayISO() ? 'live' : 'plan')) === 'live';
      const F = (k, v) => this._fill(k, v || {});

      switch (it.channel) {
        case 'train': {
          // THE DAY, AND NOTHING ELSE (v445, the owner: «حط المختصر المفيد تماما»).
          // Until then the title counted the exercises and the body quoted the
          // last set of the newest session — whatever exercise that was, often
          // another day's. The day is named as every screen names it («دفع», not
          // the stored «Push»; planDayName lives in app.js, which loads after
          // this file). A day with no name of its own («Workout», the editor's
          // blank) takes the plain title: the label would name nothing.
          const day = p.name != null ? null : DB.plan.workoutForDate(this._dateOf(iso));
          const stored = p.name || (day && day.name);
          const name = stored && typeof planDayName === 'function' ? planDayName(stored) : stored;
          const own = !!name && name !== tr('workout_label') && stored !== 'Workout';
          return { title: own ? F('notif_train_title', { name }) : F('notif_train_title_plain', {}), body: F('notif_train_body', {}) };
        }

        // The evening one (v418): today's planned day, still without a session.
        // True at any hour of that day, so 'live' and 'plan' read the same.
        // The day named as every screen names it (planDayName, typeof-guarded).
        case 'missed': {
          const day = p.name != null ? null : DB.plan.workoutForDate(this._dateOf(iso, 12));
          const stored = p.name || (day && day.name);
          const slot = (stored && typeof planDayName === 'function' ? planDayName(stored) : stored) || tr('notif_ch_train');
          return { title: F('notif_missed_title', {}), body: F('notif_missed_body', { slot }) };
        }

        case 'supps':
          return {
            title: F('notif_supps_title', { name: p.name || tr('notif_ch_supps') }),
            // No «dose 1 of 2» (v445): it counted every dose of the day, so a lone
            // creatine dose read «2 of 2» beside another supplement's.
            body: F('notif_supps_body', {}),
          };

        case 'water': {
          // The time for it, and what is left IN CUPS (v445): the millilitres
          // went with the rest of the detail. Cups as Arabic counts them: one,
          // two, then 3–10 («كوب واحد», «كوبين», «{cups} أكواب»). GOAL_ML /
          // CUP_ML is 10, so nothing above ten is reachable; test-i18n.js fails
          // loudly if the goal ever outgrows that.
          const title = F('notif_water_title', {});
          // Armed for a later day: its words are baked now, and that day has no
          // figure yet. One cup is true at any hour of any day.
          if (!live) return { title, body: F('notif_water_body_ahead', {}) };
          const left = Math.max(0, DB.water.goal() - DB.water.get(iso));
          if (left <= 0) return { title, body: F('notif_water_body_done', {}) };
          const cups = Math.ceil(left / (DB.water.CUP_ML || 250));
          return { title, body: cups === 1 ? F('notif_water_body_1', {}) : cups === 2 ? F('notif_water_body_2', {}) : F('notif_water_body_n', { cups: num(cups) }) };
        }

        case 'food': {
          // The meal, and the calories left today (v445): the protein line went
          // with the rest of the detail. At or past the target it says so,
          // where it used to read «0 kcal left».
          const title = F('notif_food_title', { meal: p.name || tr('notif_ch_food') });
          if (!live) return { title, body: F('notif_food_body_ahead', {}) };
          const goalK = Math.round(Number((DB.nutrition.get().targets || {}).calories) || 0);
          const kcal = Math.round(goalK - (DB.foodLogs.totalsForDate(iso).calories || 0));
          return { title, body: kcal > 0 ? F('notif_food_body', { kcal: num(kcal) }) : F('notif_food_body_done', {}) };
        }

        // Armed only from a 7-day run (_streakEndingBefore ≥ 7): «سلسلة 7 أيام»
        // up to ten, «سلسلة 12 يوماً» after — one pasted form read «7 يوماً».
        case 'streak':
          return {
            title: (p.n || 0) <= 10 ? F('notif_streak_title_n', { n: num(p.n || 0) }) : F('notif_streak_title_many', { n: num(p.n) }),
            body: F('notif_streak_body', {}),
          };

        // Only ever one: «تذكير واحد اليوم», not «1 تذكيرات».
        default:
          return { title: F('notif_summary_title_1', {}), body: '' };
      }
    },

    // ----- the delivered-notification log -----------------------------------
    //
    // What this device actually SHOWED, so the notifications page can answer
    // "what did I get?" — a question nothing in the app could answer before,
    // because the only two records were per-day dedupe sets that both reset at
    // midnight. Device-local for the reason stated at LOG_KEY.
    //
    // Every write path funnels through logAdd, which dedupes on `tag`: the paths
    // race by design (the OS alarm fires AND a foreground reconciles it), and
    // one reminder must appear once.
    _readLog() {
      try {
        const v = JSON.parse(localStorage.getItem(this.LOG_KEY) || '[]');
        return Array.isArray(v) ? v : [];
      } catch (_) { return []; }
    },
    _writeLog(list) {
      try { localStorage.setItem(this.LOG_KEY, JSON.stringify(list.slice(0, this.LOG_MAX))); } catch (_) {}
    },
    logAdd(rec) {
      // Must never throw: it is called from inside notification delivery, and a
      // logging failure that breaks the reminder is worse than no log.
      try {
        if (!rec || !rec.tag) return null;
        const list = this._readLog();
        if (list.some((x) => x.tag === rec.tag)) return null;
        const full = {
          id: 'l' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
          tag: rec.tag,
          date: rec.date || todayISO(),
          at: rec.at || '',
          ts: rec.ts || Date.now(),
          channel: rec.channel || 'summary',
          title: rec.title || '',
          body: rec.body || '',
          // Stored, not re-rendered later: the notification really did say this,
          // and a record that re-renders would silently rewrite history when a
          // template or the UI language changes.
          lang: rec.lang || ((DB.prefs.get().lang) || 'en'),
          path: rec.path || 'bar',
          seen: !!rec.seen,
        };
        list.unshift(full);
        this._writeLog(list);
        return full;
      } catch (_) { return null; }
    },
    logList(limit) {
      const l = this._readLog();
      return limit ? l.slice(0, limit) : l;
    },
    logForDate(iso) { return this._readLog().filter((x) => x.date === iso); },
    logMarkSeen(id) {
      const l = this._readLog();
      let hit = false;
      l.forEach((x) => { if (x.id === id && !x.seen) { x.seen = true; hit = true; } });
      if (hit) this._writeLog(l);
    },
    logMarkAllSeen() {
      const l = this._readLog();
      if (!l.some((x) => !x.seen)) return;
      l.forEach((x) => { x.seen = true; });
      this._writeLog(l);
    },
    unseenCount() { return this._readLog().filter((x) => !x.seen).length; },
    logClear() { try { localStorage.removeItem(this.LOG_KEY); } catch (_) {} },

    // The manifest of what sync() last handed to the OS. Reconciliation compares
    // it against getPending() to learn which alarms fired while the app was
    // dead — only possible because the alarms are one-shots now: a daily repeat
    // never leaves getPending(), so "did it fire?" was unobservable.
    armedSet(list) {
      try {
        localStorage.setItem(this.ARMED_KEY, JSON.stringify((list || []).map((it) => ({
          tag: it.tag, id: it.id, date: it.date, at: it.at, channel: it.channel,
          title: it.title || '', body: it.body || '', lang: it.lang || '',
        }))));
      } catch (_) {}
    },
    armedGet() {
      try {
        const v = JSON.parse(localStorage.getItem(this.ARMED_KEY) || '[]');
        return Array.isArray(v) ? v : [];
      } catch (_) { return []; }
    },
  },
  reminders: {
    get() {
      const r = STATE.reminders || {};
      return {
        enabled: !!r.enabled,
        // Sound defaults ON: a reminder you cannot hear is a reminder you miss.
        // `!== false` so an older blob with no field at all still gets sound.
        sound: r.sound !== false,
        water: Object.assign({ on: false, from: '09:00', to: '21:00', everyMin: 120 }, r.water || {}),
      };
    },
    // NO SETTERS, deliberately — this namespace is READ-ONLY legacy now.
    //
    // What was here and why it is gone (v254):
    //   schedule()   the v208 alarm builder. DB.notif.scheduleForDate() replaced
    //                it at v242 and nothing has called this since; by v253 the
    //                only two mentions left in the repo were comments ABOUT it.
    //   setSound()   zero callers — the sound toggle it wrote lived in the
    //   setWater()   reminders modal, and both controls were deleted when
    //                scheduling moved to DB.notif.
    //   setEnabled() one caller, which set a flag that nothing read. The last
    //                real consumer was catchUp()'s gate, removed in v251 because
    //                the flag defaults to false and left in-app catch-up dead for
    //                every user who configured the new page.
    //
    // get() STAYS, and its full shape with it, for two live reasons:
    //   · `sound` picks which of the two IMMUTABLE OS channels a notification is
    //     posted through (js/notify.js channelId()). Nothing can change it any
    //     more — by the design rule that sound belongs to the OS, not to a second
    //     switch in the app — so it is effectively pinned to the alert channel.
    //     Kept because the two channels are real and the quiet one is one line
    //     away if that decision is ever revisited.
    //   · migrateFromReminders() reads `enabled`, `water.on/from/to/everyMin` to
    //     carry a pre-v210 user's settings into DB.notif. That runs ONCE per
    //     install, and an install that has never opened since v208 still needs
    //     it, so the fields cannot be dropped from the shape.
  },

  // ----- Cardio -----
  cardio: {
    list() {
      return [...STATE.cardio].sort((a, b) => isoDesc(a.date, b.date));
    },
    add({ type, date, duration, calories, planId }) {
      const entry = {
        id: uid(),
        type,
        date,
        duration: Number(duration) || 0,
        calories: Number(calories) || 0,
        // Set only when this row IS the completion of a scheduled item. There is
        // no second "done" store: a cardio row carrying planId is the tick.
        ...(entityIdSafe(planId) ? { planId } : {}),
        createdAt: new Date().toISOString(),
      };
      STATE.cardio.push(entry);
      save();
      return entry;
    },
    update(id, data) {
      const c = STATE.cardio.find((x) => x.id === id);
      if (!c) return null;
      Object.assign(c, {
        type: data.type ?? c.type,
        date: data.date ?? c.date,
        duration: data.duration != null ? Number(data.duration) : c.duration,
        calories: data.calories != null ? Number(data.calories) : c.calories,
      });
      save();
      return c;
    },
    remove(id) {
      const gone = STATE.cardio.find((c) => c.id === id);
      STATE.cardio = STATE.cardio.filter((c) => c.id !== id);
      if (gone && gone.hcKey) refuseHealthKey('cardio', gone.hcKey);   // or the next sync brings it back
      save();
    },
    // Import cardio exercise sessions read from Health Connect. The plugin maps
    // each session's exercise type to one of our cardio type ids. Deduped by the
    // session start time; a session the user deleted is refused (healthDeleted);
    // manual entries are untouched. Returns how many sessions were taken in.
    importFromHealth(sessions) {
      if (!Array.isArray(sessions) || !sessions.length) return 0;
      const pad = (n) => String(n).padStart(2, '0');
      const seen = new Set(STATE.cardio.map((c) => c.hcKey).filter(Boolean));
      const refused = new Set(cleanHealthDeleted(STATE.healthDeleted).cardio);
      let added = 0;
      sessions.forEach((s) => {
        if (!s || !s.start || !s.type || seen.has(s.start) || refused.has(s.start)) return;
        const end = new Date(s.end || s.start);
        if (isNaN(end.getTime())) return;
        const date = `${end.getFullYear()}-${pad(end.getMonth() + 1)}-${pad(end.getDate())}`;
        // TICKED FIRST, SYNCED SECOND. complete() claims a watch walk that is
        // already here; in the other order the tick had written its own row
        // (planAuto, 0 kcal) and this session was pushed beside it — the walk
        // counted twice in every total. The tick's row is ADOPTED instead: id
        // and planId kept, the watch's figures taken, and planAuto dropped,
        // because the row is the watch's walk now — an un-tick only unclaims it,
        // exactly as it does for a claimed row. Only a planAuto row: a row the
        // user typed is never the tick's to overwrite.
        const tick = STATE.cardio.find((c) => c && c.planAuto && !c.hcKey && c.date === date && c.type === s.type);
        if (tick) {
          delete tick.planAuto;
          Object.assign(tick, { duration: Number(s.minutes) || 0, calories: Number(s.calories) || 0, source: 'health', hcKey: s.start });
          seen.add(s.start);
          added++;
          return;
        }
        STATE.cardio.push({
          id: uid(),
          type: s.type,
          date,
          duration: Number(s.minutes) || 0,
          calories: Number(s.calories) || 0,
          source: 'health',
          hcKey: s.start,
          createdAt: new Date().toISOString(),
        });
        seen.add(s.start);
        added++;
      });
      if (added) save();
      return added;
    },
  },

  // ----- Custom cardio types -----
  // Built-in types live in CARDIO_TYPES (treadmill / walking / running / cycling).
  // Users can add their own via this API; everything is merged in `allTypes()`.
  cardioTypes: {
    allTypes() {
      // Built-ins first, then user-defined
      return [...CARDIO_TYPES, ...STATE.cardioTypes];
    },
    findById(id) {
      return CARDIO_TYPES.find((t) => t.id === id) || STATE.cardioTypes.find((t) => t.id === id) || null;
    },
    add({ label, iconName }) {
      const trimmed = (label || '').trim();
      if (!trimmed) return null;
      const entry = {
        id: 'custom-' + uid(),
        label: trimmed,
        iconName: iconName || 'heart',
        isCustom: true,
        createdAt: new Date().toISOString(),
      };
      STATE.cardioTypes.push(entry);
      save();
      return entry;
    },
    remove(id) {
      STATE.cardioTypes = STATE.cardioTypes.filter((t) => t.id !== id);
      save();
    },
  },

  // ----- Scheduled cardio -----
  // "Walk 30 minutes on Sun/Tue/Thu." A weekday pattern the user ticks off on Home.
  //
  // THERE IS NO SECOND "DONE" STORE. Completion is a real DB.cardio row carrying
  // `planId`. That is what buys the streak (computeStreak unions cardio dates), the
  // week strip, the stat strip and the day ledger for free — a private done-map
  // would have to be taught to every one of them.
  cardioPlan: {
    MAX: 20,
    list() { return (STATE.cardioPlan || []).map((r) => ({ ...r, days: r.days.slice() })); },

    // The LOCAL weekday of an ISO day. new Date('2026-09-13') parses as UTC and
    // returns the previous day for every UTC+ user — the bug class this codebase
    // has hit four times. Numeric constructor only.
    _dow(iso) {
      const p = String(iso || '').split('-').map(Number);
      if (p.length !== 3 || p.some((n) => !Number.isFinite(n))) return -1;
      return new Date(p[0], p[1] - 1, p[2]).getDay();
    },

    // Rows falling on `iso`, each carrying how it stands TODAY:
    //   doneId    — the cardio row that is its tick, or null
    //   doneAuto  — true when the tick CREATED that row (so an un-tick may delete
    //               it). False when the tick merely claimed a row that already
    //               existed, e.g. a walk imported from the watch.
    forDate(iso) {
      const dow = this._dow(iso);
      if (dow < 0) return [];
      const log = STATE.cardio || [];
      return (STATE.cardioPlan || [])
        .filter((r) => entityIdSafe(r.id) && Array.isArray(r.days) && r.days.indexOf(dow) !== -1)
        .map((r) => {
          // entityIdSafe above is what stops `undefined === undefined` matching
          // every id-less row against one imported walk.
          const hit = log.find((c) => c && c.planId === r.id && c.date === iso);
          return { ...r, days: r.days.slice(), doneId: hit ? hit.id : null, doneAuto: !!(hit && hit.planAuto) };
        });
    },

    add({ type, days, duration }) {
      const list = STATE.cardioPlan || (STATE.cardioPlan = []);
      if (list.length >= this.MAX) return { ok: false, code: 'LIMIT' };
      const clean = this._clean({ type, days, duration });
      if (!clean) return { ok: false, code: 'VALIDATION' };
      const entry = { id: uid(), ...clean, createdAt: new Date().toISOString() };
      return changeSlice(() => STATE.cardioPlan || [], (next) => { STATE.cardioPlan = next; },
        [...list, entry], 'cardio_sched_saved');
    },

    update(id, data) {
      const list = STATE.cardioPlan || [];
      const old = list.find((r) => r.id === id);
      if (!old) return { ok: false, code: 'STALE' };
      const clean = this._clean({ type: data.type ?? old.type, days: data.days ?? old.days, duration: data.duration ?? old.duration });
      if (!clean) return { ok: false, code: 'VALIDATION' };
      return changeSlice(() => STATE.cardioPlan || [], (next) => { STATE.cardioPlan = next; },
        list.map((r) => (r.id === id ? { ...old, ...clean } : r)), 'cardio_sched_saved');
    },

    // Deleting the SCHEDULE never touches the cardio LOG. Sessions already
    // performed are history and are not the schedule's to erase; the rows simply
    // stop being joined to anything.
    remove(id) {
      return changeSlice(() => STATE.cardioPlan || [], (next) => { STATE.cardioPlan = next; },
        (STATE.cardioPlan || []).filter((r) => r.id !== id), 'cardio_sched_deleted');
    },

    _clean({ type, days, duration }) {
      const d = (Array.isArray(days) ? days : []).map(Number)
        .filter((x) => Number.isInteger(x) && x >= 0 && x <= 6)
        .filter((x, i, a) => a.indexOf(x) === i).sort((a, b) => a - b);
      const mins = Math.round(Number(duration) || 0);
      if (typeof type !== 'string' || !type || !DB.cardioTypes.findById(type)) return null;
      if (!d.length || mins <= 0 || mins > 1440) return null;
      return { type, days: d, duration: mins };
    },

    // Tick. If an UNCLAIMED cardio row of the same type already exists on that day
    // — a walk Health Connect imported from the watch — CLAIM it instead of adding
    // a second. Without this, using the app after a watch-tracked walk guarantees
    // the minutes are counted twice and there is no way for the user to avoid it.
    complete(id, iso) {
      const row = (STATE.cardioPlan || []).find((r) => r.id === id);
      if (!row || !validDay(iso)) return { ok: false, code: 'VALIDATION' };
      const log = STATE.cardio || [];
      if (log.some((c) => c && c.planId === id && c.date === iso)) return { ok: true, changed: false };
      const claimable = log.find((c) => c && c.date === iso && c.type === row.type && !c.planId);
      const ids = new Set(log.filter((c) => c && c.date === iso).map((c) => c.id));
      const next = claimable
        ? log.filter((c) => ids.has(c.id)).map((c) => (c.id === claimable.id ? { ...c, planId: id } : c))
        : log.filter((c) => ids.has(c.id)).concat([{
            id: uid(), type: row.type, date: iso,
            duration: row.duration, calories: 0,
            planId: id, planAuto: true,          // planAuto: this row exists ONLY because of the tick
            createdAt: new Date().toISOString(),
          }]);
      return changeSlice(
        () => (STATE.cardio || []).filter((c) => c && c.date === iso),
        (rows) => { STATE.cardio = (STATE.cardio || []).filter((c) => !(c && c.date === iso)).concat(rows); },
        next, 'cardio_sched_done');
    },

    // Un-tick. NEVER hard-deletes a row the tick did not create: a claimed row (an
    // imported walk, or one the user has since corrected in the Cardio tab) is only
    // UNCLAIMED, so their minutes and calories survive.
    uncomplete(id, iso) {
      if (!validDay(iso)) return { ok: false, code: 'VALIDATION' };
      const log = STATE.cardio || [];
      const day = log.filter((c) => c && c.date === iso);
      if (!day.some((c) => c.planId === id)) return { ok: true, changed: false };
      const next = day.reduce((acc, c) => {
        if (c.planId !== id) { acc.push(c); return acc; }
        if (c.planAuto) return acc;                       // ours: drop it
        const { planId, ...rest } = c; acc.push(rest);    // theirs: unclaim only
        return acc;
      }, []);
      return changeSlice(
        () => (STATE.cardio || []).filter((c) => c && c.date === iso),
        (rows) => { STATE.cardio = (STATE.cardio || []).filter((c) => !(c && c.date === iso)).concat(rows); },
        next, 'cardio_sched_done');
    },
  },

  // ----- Foods (reference list only) -----
  // ----- Recipes -----
  // Each ingredient carries the macros FOR THE AMOUNT USED, and `qty` is that
  // amount as a text label ("200 غ") — totals SUM the rows as typed. The v286
  // shape (qty as a numeric multiplier) is folded into the figures on load.
  //
  // Totals are DERIVED on read, never stored. A stored total is a number that
  // can silently disagree with the ingredients it came from the moment one is
  // edited, and the recipe would then log calories nothing in it accounts for.
  recipes: {
    list() { return [...(STATE.recipes || [])]; },
    totals(rec) {
      const t = { calories: 0, protein: 0, carbs: 0, fat: 0 };
      ((rec && rec.items) || []).forEach((it) => {
        // SUMMED AS TYPED. The figures on a row are the figures FOR THAT
        // INGREDIENT AS USED — "200 g chicken breast: 330 kcal, 62 g protein" —
        // exactly what a person reads off a label or a search result. `qty` is
        // the amount as a label ("200 غ", "3 حبات"); it used to be a multiplier,
        // so typing 200 in the quantity box turned 330 kcal into 66,000.
        const q = 1;
        t.calories += (Number(it.calories) || 0) * q;
        t.protein  += (Number(it.protein)  || 0) * q;
        t.carbs    += (Number(it.carbs)    || 0) * q;
        t.fat      += (Number(it.fat)      || 0) * q;
      });
      return t;
    },
    // What ONE serving costs. Servings is clamped at 1: a recipe that makes
    // zero servings would divide by zero and log Infinity calories.
    perServing(rec) {
      const t = this.totals(rec);
      const n = Math.max(1, Number(rec && rec.servings) || 1);
      return {
        calories: Math.round(t.calories / n),
        protein: Math.round(t.protein / n * 10) / 10,
        carbs: Math.round(t.carbs / n * 10) / 10,
        fat: Math.round(t.fat / n * 10) / 10,
      };
    },
    add(data) { return this.update(null, data); },
    update(id, patch) {
      const list = STATE.recipes || [], old = list.find(x => x.id === id);
      if (id && !old) return null;
      const data = { ...old, ...patch }, name = wellFormedText(String(data.name || '')).trim();
      const clean = cleanMealItems((data.items || []).map(it => ({ ...it, servings: 1 })));
      const servings = Number(data.servings || 1);
      if (!clean || !name || name.length > 80 || !Number.isFinite(servings) || servings < 1 || servings > 99) return null;
      const entity = { ...old, id: old?.id || uid(), name, servings,
        items: clean.map(it => { const {servings, ...rest} = it; return {...rest, qty:wellFormedText(String(it.qty || '').slice(0,24))}; }),
        createdAt: old?.createdAt || new Date().toISOString(), updatedAt: new Date().toISOString() };
      // WHERE A RECIPE CAME FROM (v420): `origin: 'shared'` marks a copy saved
      // from the community list, `origin: 'builtin'` (v421) a copy of a ready
      // meal — so automatic sharing never publishes either back as the user's
      // own. Taken at CREATION only, and only as those two literals; an edit
      // keeps whatever `old` holds ({...old}) and takes none from a patch.
      if (!id && patch && (patch.origin === 'shared' || patch.origin === 'builtin')) entity.origin = patch.origin;
      // THE SOURCE LINK (v425): the clip «استخراج وصفة» read the recipe from.
      // The `origin` pattern — taken at CREATION only, by name, and only the
      // exact string recipeLinkOk accepts; an edit keeps whatever `old` holds
      // ({...old}) and takes none from a patch.
      if (!id && patch && recipeLinkOk(patch.link)) entity.link = patch.link;
      const result = changeSlice(() => STATE.recipes || [], next => { STATE.recipes = next; },
        old ? list.map(x => x.id === id ? entity : x) : [...list,entity], 'cx_meal_changed');
      return result.ok ? copyData(entity) : null;
    },
    remove(id) { return changeSlice(() => STATE.recipes || [], next => { STATE.recipes = next; }, (STATE.recipes || []).filter(x => x.id !== id), 'cx_meal_changed'); },
    // THE «SHARED» MARKER (v419): {id, at} of the copy FoodAI.shareRecipe
    // published, or null once it is withdrawn — so the view says «شاركها» or
    // «أزل من المشاركة» offline and on every device. NOT in the undo ledger
    // (remember=false): an Undo cannot un-publish, and a marker undone would
    // describe a server that disagrees. `update` keeps it ({...old}); `add`
    // never takes one, so a saved copy of someone's recipe is never "shared".
    // v420: an optional `sig` — the 8 lowercase hex characters naming the
    // content AS SENT, which is how automatic sharing tells an edited recipe
    // from a published one. It is copied BY NAME and only in that exact shape;
    // the marker is REBUILT, never spread, so every other key a caller hands
    // over is dropped, and a sig that is not one leaves the marker as {id, at}
    // (never a refusal: the copy IS published, and the marker is its only handle).
    setShared(id, shared) {
      const list = STATE.recipes || [], old = list.find(x => x.id === id);
      if (!id || !old) return { ok: false, code: 'STALE' };
      let entity;
      if (shared === null) { entity = { ...old }; delete entity.shared; }
      else if (!recipeSharedOk(shared)) return { ok: false, code: 'VALIDATION' };
      else {
        entity = { ...old, shared: { id: shared.id, at: shared.at } };
        if (typeof shared.sig === 'string' && /^[0-9a-f]{8}$/.test(shared.sig)) entity.shared.sig = shared.sig;
      }
      const w = changeSlice(() => STATE.recipes || [], next => { STATE.recipes = next; },
        list.map(x => x.id === id ? entity : x), 'cx_meal_changed', false);
      // The ledger's snapshots follow the marker (carryRecipeField), so an Undo
      // made before this write is still applicable after it.
      if (w.ok && w.changed) carryRecipeField(id, 'shared', entity.shared);
      return w;
    },
    // «NOT AUTOMATICALLY» (v420): `noAuto: true` on a recipe the user took out
    // of sharing, so automatic sharing does not publish it again; cleared when
    // they share it by hand. The field is true or ABSENT, never false. Outside
    // the undo ledger, like the marker it travels with: it records an answer
    // about the server, and an Undo that restored it would re-publish or
    // re-withdraw nothing. A call that changes nothing answers changed:false.
    setNoAuto(id, on) {
      const list = STATE.recipes || [], old = list.find(x => x.id === id);
      if (!id || !old) return { ok: false, code: 'STALE' };
      const entity = { ...old };
      if (on) entity.noAuto = true; else delete entity.noAuto;
      const w = changeSlice(() => STATE.recipes || [], next => { STATE.recipes = next; },
        list.map(x => x.id === id ? entity : x), 'cx_meal_changed', false);
      if (w.ok && w.changed) carryRecipeField(id, 'noAuto', entity.noAuto);
      return w;
    },
  },

  // ----- Meal bundles ("my usual breakfast" in one tap) -----
  mealBundles: {
    list() { return copyData(STATE.mealBundles || []).sort((a,b) => Number(!!b.favorite)-Number(!!a.favorite)); },
    update(id, data) {
      const list = STATE.mealBundles || [], old = list.find(b => b.id === id);
      if (id && !old) return { ok: false, code: 'STALE' };
      const items = cleanMealItems(data.items || old?.items);
      const name = String(data.name ?? old?.name ?? '').trim();
      if (!items || !name || name.length > 80 || (!old && list.length >= 100)) return { ok: false, code: 'VALIDATION' };
      const entity = { ...old, id: old?.id || uid(), name, items, favorite: !!(data.favorite ?? old?.favorite),
        createdAt: old?.createdAt || new Date().toISOString(), updatedAt: new Date().toISOString() };
      const result = changeSlice(() => STATE.mealBundles || [], next => { STATE.mealBundles = next; },
        old ? list.map(b => b.id === id ? entity : b) : [...list, entity], 'cx_meal_changed');
      return { ...result, entity: result.ok ? copyData(entity) : null };
    },
    // THE PORTION'S CEILING. log() multiplies every item's servings by the
    // portion and cleanMealItems refuses a row above 20 servings, so an item ×5
    // caps the portion at 4, not at the sheet's 20 — which the sheet used to
    // learn only as a generic VALIDATION after previewing the total as fine.
    // Floored to the sheet's 0.25 step; 20 is the portion's own limit. 0 means
    // no such meal.
    maxPortion(id) {
      const bundle = (STATE.mealBundles || []).find(b => b.id === id);
      if (!bundle || !Array.isArray(bundle.items) || !bundle.items.length) return 0;
      const most = Math.max(...bundle.items.map(it => Number(it && it.servings) || 1));
      return Math.min(20, Math.floor(20 / most * 4) / 4);
    },
    log(id, date, portion = 1, operationId = uid()) {
      const bundle = (STATE.mealBundles || []).find(b => b.id === id);
      if (!bundle || !Number.isFinite(portion) || portion <= 0 || portion > 20) return { ok: false, code: 'VALIDATION' };
      const max = this.maxPortion(id);
      if (portion > max) return { ok: false, code: 'PORTION', max };   // named, so a caller can say which limit
      return DB.foodLogs.addMany(date, bundle.items.map(it => ({ ...it, servings: (it.servings || 1) * portion, source: 'bundle', sourceId: id })), operationId);
    },
    remove(id) {
      return changeSlice(() => STATE.mealBundles || [], next => { STATE.mealBundles = next; },
        (STATE.mealBundles || []).filter(b => b.id !== id), 'bundle_deleted');
    },
  },

  // ONE RUNNING SHOPPING LIST. There is no create, no name, no list-of-lists —
  // the owner used the five-sheet version zero times and never once filled in the
  // quantity/unit/identity/preparation layer it was gated behind.
  //
  // It is still stored as `shoppingLists[0]`, an array of one, so every place the
  // blob already registers this slice keeps working untouched: defaultState, the
  // loadState backfill, the array-shape loop, _validateBlob, _idsSafe and
  // hasUserData. Adding a field to the blob means touching SIX places; changing
  // the contents of a slice that is already registered means touching none.
  //
  // ⚠️ IT IS NEVER MATERIALISED WHILE EMPTY. hasUserData() counts
  // `shoppingLists.length`, so a list auto-created on first render would make a
  // FRESH INSTALL read as "has data" — which is the exact failure that guard
  // exists to prevent: a second device pulled over without a rescue snapshot and
  // then refused a push. get() returns a virtual empty list and writes nothing;
  // removing the last item drops the list again.
  shopping: {
    MAX: 200,
    get() {
      const l = (STATE.shoppingLists || [])[0];
      return copyData(l && Array.isArray(l.items) ? l : { id: 'shopping', items: [] });
    },
    _commit(items, label, remember = true) {
      const cur = (STATE.shoppingLists || [])[0];
      const next = items.length ? [{ id: (cur && cur.id) || uid(), items }] : [];
      return changeSlice(() => STATE.shoppingLists || [], n => { STATE.shoppingLists = n; }, next, label, remember);
    },
    _clean(name) { return String(name || '').trim().slice(0, 120); },
    // Adds names, merging by NORMALISED name. DB.search.normalize is the app's one
    // normaliser — it already folds أ/إ/آ→ا, ى→ي, diacritics, tatweel and
    // Arabic-Indic digits — so there is no second one here.
    //
    // The amounts are the recipe's OWN WORDS, joined as text and never added up.
    // combine()'s old law ("never a name guess") was about ARITHMETIC: 500 g + 1 kg
    // is wrong unless you know the two rows are the same substance. Joining text
    // computes nothing, so «أرز · 200 غ + كوب» is true either way and a name match
    // becomes safe for the first time.
    //
    // An entry may name its `section` (v425: the «+» on a department's heading
    // adds INTO that department — «أضيف في مثلا قائمه الخضار»). A NEW row stores
    // it when it is one of SHOPPING_SECTIONS, and grouped() draws the row there
    // whatever the classifier would have said; an unknown section is dropped
    // (the classifier decides), never a refusal. A row merged by name keeps
    // whatever it had — an add never moves a row.
    addNames(entries, label) {
      if (!Array.isArray(entries) || !entries.length) return { ok: false, code: 'VALIDATION' };
      const items = this.get().items;
      let added = 0, relisted = 0;
      for (const e of entries) {
        const name = this._clean(e && e.name);
        if (!name) continue;
        const amount = this._clean(e && e.amount);
        const section = this._section(e && e.section);
        const key = DB.search.normalize(name);
        const found = items.find(it => DB.search.normalize(it.name) === key);
        if (found) {
          // Already on the list and you need it again — so it comes back unticked;
          // a row that WAS ticked is reported as relisted (v423), so the sheet can
          // say «أُعيد {n} إلى القائمة» where «أُضيف 0» said nothing.
          if (found.checked) relisted++;
          found.checked = false;
          if (amount && !found.amounts.includes(amount)) found.amounts = [...found.amounts, amount].slice(0, 6);
        } else {
          if (items.length >= this.MAX) break;
          const row = { id: uid(), name, amounts: amount ? [amount] : [], checked: false };
          if (section) row.section = section;   // only when pinned: a classified row carries no field
          items.push(row);
          added++;
        }
      }
      if (!added && !entries.length) return { ok: false, code: 'VALIDATION' };
      return { ...this._commit(items, label || 'cx_shopping_changed'), added, relisted };
    },
    // A recipe contributes name + its own qty TEXT. A meal bundle has no qty field
    // at all, so it contributes names only — that is not a degraded case, it is
    // everything a meal knows, and the old design treating it as an error is half
    // of why every row arrived saying «تحتاج تحديد الكمية».
    addFrom(type, id, label) {
      const src = (type === 'recipe' ? STATE.recipes : STATE.mealBundles) || [];
      const source = src.find(x => x.id === id);
      if (!source || !Array.isArray(source.items)) return { ok: false, code: 'VALIDATION' };
      return this.addNames(source.items.map(it => ({ name: it.name, amount: it.qty || '' })), label);
    },
    toggle(itemId) {
      const items = this.get().items;
      const it = items.find(x => x.id === itemId);
      if (!it) return { ok: false, code: 'STALE' };
      it.checked = !it.checked;
      // remember=false: a tick is undone by ticking again, and twenty of them
      // would flush «آخر التعديلات» of every change that actually matters.
      return this._commit(items, 'cx_shopping_changed', false);
    },
    removeItem(itemId) {
      const items = this.get().items.filter(x => x.id !== itemId);
      return this._commit(items, 'cx_shopping_changed');
    },
    clearChecked() {
      return this._commit(this.get().items.filter(x => !x.checked), 'cx_shopping_changed');
    },
    clearAll() { return this._commit([], 'cx_shopping_changed'); },
    // ---- THE AISLES (v423) -------------------------------------------------
    // «اخلي التطبيق يقسم المشتريات للاصناف المعروفه قسم الخضار والفواكه والخ» —
    // the list reads like the supermarket's own departments (SHOPPING_SECTIONS
    // and SHOPPING_LEXICON in js/catalog.js, where the department decisions are
    // written out). Both live in catalog.js, which loads before this file, and
    // are read through a typeof guard like every other borrowed name here — the
    // node suites load storage.js alone, and the classifier then answers `other`
    // for everything rather than caching an empty table.
    //
    // THE CLASSIFIER'S OWN FOLD, and why it is not DB.search.normalize: the
    // synonym pass works per WORD on the folded form, so «البندورة» (folded
    // «البندوره») never meets the key «بندوره». The leading «ال» has to come off
    // BEFORE the synonyms, which normalize cannot be asked to do; this fold is
    // DB.search.fold → «ال» off each word → the same synonym table → tokens.
    // Punctuation a list carries («بصل (2 كيلو)», «تونة/سردين», a full stop
    // glued on — «بيض.», a glued hyphen or dash — «طماطم-2كيلو», «سفن-أب»,
    // «حليب×2») is a word break; \p{Pd} is every dash a phone can type. A
    // decimal amount («1.5 كيلو طماطم») breaks into digit tokens that match
    // nothing, and «sugar-free gum» files by its first word, as the spaced
    // spelling already does. The MERGE key (addNames, listedFrom) stays
    // DB.search.normalize untouched — a classifier fold must never change
    // which rows are the same row.
    // A department id, or null: one of SHOPPING_SECTIONS and nothing else — a
    // row's stored `section` and an add's `e.section` both pass through here, so
    // a department a later build retires falls back to the classifier.
    _section(s) {
      const order = typeof SHOPPING_SECTIONS !== 'undefined' ? SHOPPING_SECTIONS : null;
      return order && typeof s === 'string' && order.includes(s) ? s : null;
    },
    _fold(text) {
      const syn = typeof FOOD_SYNONYMS !== 'undefined' ? FOOD_SYNONYMS : null;
      return DB.search.fold(String(text || '').replace(/[،,;:/()[\]«»"'·+&?؟!.×*\p{Pd}]+/gu, ' ')).split(/\s+/).filter(Boolean)
        // The article comes off a folded word — except «البان»: «ألبان» is the
        // broken plural of لبن, its أل the hamza plus the root's ل, which the
        // أ→ا fold makes look like the article. A list writes it («منتجات
        // ألبان»), and «بان كيك» must never meet it. The exemption sits here,
        // where the lexicon entry and the typed name both pass, so the one key
        // «البان» meets «ألبان», «الألبان» and «إلبان» alike — and «ألطماطم»,
        // the hamza typed onto a real article, still loses it.
        .map(w => (w.length > 3 && w.startsWith('ال') && w !== 'البان' ? w.slice(2) : w))
        .map(w => (syn && syn[w]) || w);
    },
    // The folded lexicon, built once per SHOPPING_LEXICON object and kept: a
    // Map from the folded entry to its department, the widest entry in words
    // (capped at three), and `mark` — the freezer's MARKER words
    // (SHOPPING_FROZEN_MARKERS, beside the lexicon in catalog.js) put through
    // the same fold, so «مجمّدة» meets its folded «مجمده». The first spelling
    // of a key wins, so a word listed under two departments keeps the earlier
    // one.
    _lexicon() {
      const lex = typeof SHOPPING_LEXICON !== 'undefined' ? SHOPPING_LEXICON : null;
      if (!lex) return null;
      if (this._lexFor !== lex) {
        const map = new Map();
        let width = 1;
        for (const section of Object.keys(lex)) {
          for (const entry of lex[section]) {
            const words = this._fold(entry);
            if (!words.length) continue;
            if (words.length > width) width = words.length;
            const key = words.join(' ');
            if (!map.has(key)) map.set(key, section);
          }
        }
        const marks = typeof SHOPPING_FROZEN_MARKERS !== 'undefined' ? SHOPPING_FROZEN_MARKERS : [];
        this._lex = { map, width: Math.min(width, 3), mark: new Set(marks.flatMap(m => this._fold(m))) };
        this._lexFor = lex;
      }
      return this._lex;
    },
    // A token with its plural or dual suffix stripped also matches: «بيضات»,
    // «بيضتان» and «بصلتين» are «بيض» and «بصل»; «tomatoes» is «tomato»,
    // «cherries» «cherry». The feminine dual («بيضتان») is tried both as the
    // bare stem and with its ta-marbuta put back (folded, that is «ه»). A
    // remainder shorter than two letters is not a word.
    _variants(w) {
      const out = [];
      const add = v => { if (v && v.length >= 2 && v !== w && !out.includes(v)) out.push(v); };
      if (/[؀-ۿ]/.test(w)) {
        for (const s of ['تان', 'تين', 'ات', 'ان', 'ين', 'ه']) {
          if (!w.endsWith(s)) continue;
          add(w.slice(0, -s.length));
          if (s === 'تان' || s === 'تين') add(w.slice(0, -s.length) + 'ه');
        }
      } else {
        if (w.endsWith('ies')) add(w.slice(0, -3) + 'y');
        if (w.endsWith('es')) add(w.slice(0, -2));
        if (w.endsWith('s')) add(w.slice(0, -1));
      }
      return out;
    },
    // The last resort: the whole folded name equals a FOOD_PRESETS entry (en or
    // ar), and its calorie category is mapped to a department. veg/fruit are the
    // fresh hall; protein the butcher (the fish the lexicon knows already went to
    // the counter); carbs the bakery when the entry names a bread, else the rice
    // and grains aisle; legumes the cans and pulses; fats by the entry's own name
    // (an oil, a butter, tahini, halawa → pantry; a nut or a seed → nuts; the
    // avocado → produce); drinks the drinks; meals are dishes and belong nowhere.
    _catalogueSection(name) {
      const fp = typeof FOOD_PRESETS !== 'undefined' ? FOOD_PRESETS : null;
      if (!fp) return 'other';
      if (this._catFor !== fp) {
        const map = new Map();
        for (const p of fp) for (const k of [this._fold(p.en).join(' '), this._fold(p.ar).join(' ')]) if (k && !map.has(k)) map.set(k, p);
        this._cat = map;
        this._catFor = fp;
      }
      const p = this._cat.get(this._fold(name).join(' '));
      if (!p) return 'other';
      const bread = /bread|toast|tortilla|tamees|pita/i.test(p.en) || /خبز|توست|تميس/.test(p.ar);
      // `fats` is two shelves (v425). The spreads are read FIRST: «Peanut Butter»
      // names a nut too, and it is a pantry jar.
      const named = p.en + ' ' + p.ar;
      const fats = /oil|butter|tahini|halawa|زيت|زبدة|طحين|حلاوة/i.test(named) ? 'pantry'
        : /nut|seed|لوز|كاجو|جوز|فستق|مكسرات|بذور/i.test(named) ? 'nuts'
        : /avocado|أفوكادو/i.test(named) ? 'produce' : 'pantry';
      const by = { veg: 'produce', fruit: 'produce', protein: 'meat', dairy: 'dairy', carbs: bread ? 'bakery' : 'grains', legumes: 'canned', fats, drinks: 'drinks' };
      return by[p.cat] || 'other';
    },
    // The department a name belongs to — one of SHOPPING_SECTIONS. At each
    // position in reading order the longest lexicon entry starting there is
    // tried first (three words, two, one), then the single token with a plural
    // or dual suffix off; the FIRST position that matches decides. The one
    // exception is the freezer's MARKER — «مجمد», «مثلج», «frozen»
    // (SHOPPING_FROZEN_MARKERS) — which wins wherever it stands, because «دجاج
    // مجمد» is bought from the freezer, not the butcher. The freezer's own
    // items («بيتزا», «كبة», «ثلج», nuggets) obey the first position like any
    // department: «جبنة بيتزا» is cheese and «لحم كبة» is mince, while the
    // head-final compounds («chicken nuggets», «مكعبات ثلج») are two-word
    // entries. Arabic puts the head first, which is why the first position is
    // the rule; the English modifier-first compounds («garlic bread», «milk
    // chocolate») are two-word entries too — reversing the rule for Latin
    // would send every «salmon fillet» to the butcher. A typed amount («2
    // كيلو طماطم») is tokens that match nothing and are walked past.
    sectionOf(name) {
      const lex = this._lexicon();
      if (!lex) return 'other';
      const tokens = this._fold(name);
      let first = null;
      for (let i = 0; i < tokens.length; i++) {
        let hit = null;
        for (let w = Math.min(lex.width, tokens.length - i); w >= 1 && !hit; w--) hit = lex.map.get(tokens.slice(i, i + w).join(' ')) || null;
        if (!hit) for (const v of this._variants(tokens[i])) { hit = lex.map.get(v) || null; if (hit) break; }
        if (hit === 'frozen' && (lex.mark.has(tokens[i]) || this._variants(tokens[i]).some(v => lex.mark.has(v)))) return 'frozen';
        if (hit && !first) first = hit;
      }
      return first || this._catalogueSection(name);
    },
    // The list in aisles: [{ section, items }] in SHOPPING_SECTIONS order, only
    // the sections that have rows, the rows in their stored order — a ticked row
    // never moves (v329), and grouping does not move it either. A row that
    // carries a valid `section` (added under a department's own «+», v425)
    // stands there whatever its name says; every other row asks the classifier.
    grouped() {
      const order = typeof SHOPPING_SECTIONS !== 'undefined' ? SHOPPING_SECTIONS : ['other'];
      const by = new Map();
      for (const it of this.get().items) {
        let section = this._section(it.section) || this.sectionOf(it.name);
        if (!order.includes(section)) section = 'other';
        (by.get(section) || by.set(section, []).get(section)).push(it);
      }
      return order.filter(s => by.has(s)).map(s => ({ section: s, items: by.get(s) }));
    },
    // How much of a source (a recipe or a meal) is on the list, by the SAME key
    // addNames merges on: `total` distinct ingredient names, `listed` of them on
    // the list, `unticked` of those not yet bought. total === 0 for an unknown
    // source. The sheet reads this to mark a chip whose recipe is already there
    // in full and unbought — pouring it again would add nothing and tell nobody,
    // which is why he tapped ten times (measured, v423).
    listedFrom(type, id) {
      const src = (type === 'recipe' ? STATE.recipes : STATE.mealBundles) || [];
      const source = src.find(x => x.id === id);
      if (!source || !Array.isArray(source.items)) return { total: 0, listed: 0, unticked: 0 };
      const keys = new Set();
      for (const it of source.items) {
        const name = this._clean(it && it.name);
        if (name) keys.add(DB.search.normalize(name));
      }
      const rows = new Map();
      for (const it of this.get().items) {
        const key = DB.search.normalize(it.name);
        if (!rows.has(key)) rows.set(key, it);
      }
      let listed = 0, unticked = 0;
      for (const key of keys) {
        const row = rows.get(key);
        if (!row) continue;
        listed++;
        if (!row.checked) unticked++;
      }
      return { total: keys.size, listed, unticked };
    },
  },

  foods: {
    list() {
      return [...STATE.foods].sort((a, b) => a.name.localeCompare(b.name));
    },
    add({ name, serving, calories, protein, carbs, fat }) {
      const food = {
        id: uid(),
        name: name.trim(),
        serving: (serving || '').trim(),
        // Clamped like DB.foodLogs.add: a saved food is re-logged by one tap, so
        // a negative figure kept here would credit the day back every time.
        calories: foodFigure(calories),
        protein: foodFigure(protein),
        carbs: foodFigure(carbs),
        fat: foodFigure(fat),
        createdAt: new Date().toISOString(),
      };
      STATE.foods.push(food);
      save();
      return food;
    },
    update(id, data) {
      const f = STATE.foods.find((x) => x.id === id);
      if (!f) return null;
      Object.assign(f, {
        name: data.name?.trim() ?? f.name,
        serving: data.serving?.trim() ?? f.serving,
        calories: data.calories != null ? foodFigure(data.calories) : f.calories,
        protein: data.protein != null ? foodFigure(data.protein) : f.protein,
        carbs: data.carbs != null ? foodFigure(data.carbs) : f.carbs,
        fat: data.fat != null ? foodFigure(data.fat) : (f.fat || 0),
      });
      save();
      return f;
    },
    remove(id) {
      STATE.foods = STATE.foods.filter((f) => f.id !== id);
      save();
    },
  },

  // ----- Sleep -----
  sleep: {
    list() {
      return [...STATE.sleep].sort((a, b) => isoDesc(a.date, b.date));
    },
    latest() {
      return this.list()[0] || null;
    },
    add({ date, sleepTime, wakeTime }) {
      const duration = computeSleepMinutes(sleepTime, wakeTime);
      const entry = {
        id: uid(),
        date,
        sleepTime,
        wakeTime,
        durationMinutes: duration,
        createdAt: new Date().toISOString(),
      };
      STATE.sleep.push(entry);
      save();
      return entry;
    },
    update(id, { date, sleepTime, wakeTime }) {
      const s = STATE.sleep.find((x) => x.id === id);
      if (!s) return null;
      if (date) s.date = date;
      if (sleepTime) s.sleepTime = sleepTime;
      if (wakeTime) s.wakeTime = wakeTime;
      s.durationMinutes = computeSleepMinutes(s.sleepTime, s.wakeTime);
      save();
      return s;
    },
    remove(id) {
      const gone = STATE.sleep.find((s) => s.id === id);
      STATE.sleep = STATE.sleep.filter((s) => s.id !== id);
      if (gone && gone.hcKey) refuseHealthKey('sleep', gone.hcKey);   // or the next sync brings it back
      save();
    },
    // Import sleep sessions read from Health Connect into the log. Deduped by
    // the session start time (hcKey) so re-syncing never creates duplicates; a
    // night the user deleted is refused (healthDeleted). Returns how many
    // sessions were taken in.
    importFromHealth(sessions) {
      if (!Array.isArray(sessions) || !sessions.length) return 0;
      const pad = (n) => String(n).padStart(2, '0');
      const byKey = {};
      STATE.sleep.forEach((s) => { if (s.hcKey) byKey[s.hcKey] = s; });
      const refused = new Set(cleanHealthDeleted(STATE.healthDeleted).sleep);
      let added = 0, changed = false;
      sessions.forEach((s) => {
        if (!s || !s.start || !s.end || refused.has(s.start)) return;
        const existing = byKey[s.start];
        if (existing) {
          // Already imported — but backfill sleep stages onto it if this newer
          // read carries them (e.g. after the stages-capable app build).
          if (s.stages && !existing.stages) { existing.stages = s.stages; changed = true; }
          return;
        }
        const start = new Date(s.start);
        const end = new Date(s.end);
        if (isNaN(start.getTime()) || isNaN(end.getTime())) return;
        const date = `${end.getFullYear()}-${pad(end.getMonth() + 1)}-${pad(end.getDate())}`;
        const night = {
          sleepTime: pad(start.getHours()) + ':' + pad(start.getMinutes()),
          wakeTime: pad(end.getHours()) + ':' + pad(end.getMinutes()),
          durationMinutes: s.minutes != null ? s.minutes : Math.round((end - start) / 60000),
          stages: s.stages || null,   // { deep, light, rem, awake } minutes, or null
          source: 'health',
          hcKey: s.start,
        };
        // THE SAME NIGHT, LOGGED BY HAND FIRST. The dedupe above knows only
        // watch keys, so the watch's copy was pushed beside the user's row: Home
        // summed the two («14:15») and the hero showed whichever sorted first —
        // the one without stages. When the two cover the same stretch (the
        // overlap is more than half of the LONGER of them), the watch's measured
        // night replaces the typed figures ON THE USER'S ROW, which keeps its id.
        // A nap beside the night, or a two-hour partial record inside an
        // eight-hour night, is a different stretch and stays a row of its own.
        const hand = STATE.sleep.find((x) => {
          if (!x || x.hcKey || x.date !== date) return false;
          const iv = sleepInterval(x);
          if (!iv) return false;
          const overlap = Math.min(iv.end, end.getTime()) - Math.max(iv.start, start.getTime());
          return overlap > 0.5 * Math.max(iv.end - iv.start, end - start);
        });
        if (hand) Object.assign(hand, night);
        else STATE.sleep.push({ id: uid(), date, ...night, createdAt: new Date().toISOString() });
        byKey[s.start] = hand || true;
        added++;
      });
      if (added || changed) save();
      return added;
    },
  },

  // ── the widget's launch url, run once per launch ─────────────────────────
  // @capacitor/app's getLaunchUrl() answers from the Bridge's intentUri, which
  // Bridge.java assigns ONCE, in its constructor — onNewIntent never touches it
  // — so for the whole life of the Activity it hands back the url the app was
  // LAUNCHED with. A WebView reload keeps the Bridge, so the post-release
  // reload, the account switch and the resume banner each ran the widget's
  // action again: +250 ml that nobody poured. sessionStorage lives exactly as
  // long as that WebView's session — a cold launch starts empty, a reload keeps
  // it — which is the lifetime this answer needs.
  launch: {
    spent(url) {
      try { return !!url && sessionStorage.getItem(VAULT_KEYS.quickLaunch) === String(url); } catch (_) { return false; }
    },
    spend(url) {
      try { if (url) sessionStorage.setItem(VAULT_KEYS.quickLaunch, String(url)); } catch (_) {}
    },
  },

  /* ===== THE HOME-SCREEN WIDGET SNAPSHOT =========================================
   *
   * A widget is NATIVE code running outside the WebView, so it cannot read the
   * localStorage everything else in this app lives in. It is handed a small
   * snapshot in shared native storage instead, and this is the writer.
   *
   * ⚠️ TODAY THIS IS INERT, ON PURPOSE. push() looks for a Capacitor Preferences
   * plugin that no shipped APK carries yet, and does nothing when it is absent —
   * the same shape every later module in this app uses (js/health.js and
   * js/notify.js both no-op off-native, and contract 26 enforces the guard). So
   * this ships to the web on an ordinary push, costs nothing, and starts landing
   * the day an APK carries the plugin. The alternative — holding the web half
   * back until the APK is ready — would mean shipping both at once, untested.
   *
   * ⚠️ WHAT IT MAY NOT CARRY. Numbers, and the plan slot's own name. No photos,
   * no session token, no logs, no food or exercise history. The snapshot sits in
   * native storage where it survives the app being closed, so anything in it is
   * readable by anyone holding the unlocked phone — and the widget draws it on
   * the home screen, which is the least private surface the phone has.
   */
  widget: {
    /**
     * Everything a widget can draw, for ONE calendar day.
     *
     * ⚠️ THE DAY IS RESOLVED HERE, AT WRITE TIME, NEVER PASSED IN FROM A RENDER.
     * This codebase has shipped the render-time-day bug six times (see the water
     * and supplement writes in v357). A widget makes it worse than a screen does:
     * a phone left untouched past midnight keeps the snapshot on screen for
     * hours, so a stale day is not a flicker, it is the whole display.
     */
    snapshot(date) {
      const iso = date || todayISO();
      const prefs = DB.prefs.get();
      const nut = DB.nutrition.get();
      const targets = (nut && nut.targets) || {};
      const eaten = DB.foodLogs.totalsForDate(iso);
      const slot = DB.plan.workoutForDate(new Date(iso + 'T12:00:00'));
      const weights = DB.bodyweight.list();
      const night = DB.sleep.latest();
      const due = DB.cardioPlan.forDate(iso);
      const next = due.find((r) => !r.doneId) || due[0] || null;

      // computeStreak lives in js/app.js, which loads AFTER this file — so it is
      // read at CALL time and guarded, exactly as DB.notif.text() reads t() and
      // fmtNum(). A snapshot taken before app.js has run reports no streak
      // rather than throwing.
      const streak = typeof computeStreak === 'function' ? computeStreak() : 0;

      const round = (n) => Math.round(Number(n) || 0);
      const kg = weights.length ? Number(weights[weights.length - 1].kg) : null;
      const older = weights.find((w) => w.date >= addDaysISO(iso, -30));

      return {
        v: 1,
        at: Date.now(),
        day: iso,
        lang: prefs.lang || 'en',
        unit: prefs.unit || 'kg',
        workout: slot ? { name: String(slot.name || ''), count: (slot.exerciseIds || []).length } : null,
        rest: !slot,
        kcal: targets.calories > 0 ? { eaten: round(eaten.calories), goal: round(targets.calories) } : null,
        protein: targets.protein > 0 ? { eaten: round(eaten.protein), goal: round(targets.protein) } : null,
        water: { ml: round(DB.water.get(iso)), goal: round(DB.water.goal()) },
        streak,
        cardio: next ? { type: String(next.type || ''), minutes: round(next.duration), done: !!next.doneId } : null,
        weight: kg == null ? null : {
          kg: Math.round(kg * 10) / 10,
          delta30: older && older.kg != null ? Math.round((kg - Number(older.kg)) * 10) / 10 : null,
        },
        sleep: night && night.durationMinutes ? { minutes: round(night.durationMinutes) } : null,
        // ⚠️ THE WIDGET DRAWS THESE WORDS, AND IT HAS NONE OF ITS OWN.
        // Android would give it strings.xml keyed on the SYSTEM locale — but
        // this app's language is a preference set INSIDE the app, so a widget
        // reading its own resources would sit in English beside an Arabic app
        // with no way to correct it. Eight short words cost ~140 bytes and buy
        // two things: the widget always matches the app, and a copy change
        // reaches it on an ordinary web push with no new APK.
        // GUARDED LIKE computeStreak ABOVE, AND FOR THE SAME REASON: t() lives
        // in js/ui.js, a later script. The fallback is {} and deliberately NOT
        // (k) => k: a raw key drawn on the home screen is the exact defect the
        // fingerprint net exists to catch, and VaultWidgetProvider.kt carries
        // its own English word for every key it is not handed.
        labels: typeof t !== 'function' ? {} : {
          today: t('today'), rest: t('rest_day'), exercises: t('exercises'),
          kcal: t('calories'), protein: t('protein_g'), water: t('water'),
          since: t('widget_since'), hoursShort: t('widget_hours_short'),
          // the three widgets added in build 24 draw these
          remaining: t('widget_remaining'), streakUnit: t('widget_streak_unit'),
          dayUnit: t('streak_days'), qWorkout: t('widget_q_workout'),
          qWeight: t('bodyweight'), qWater: t('widget_q_water'),
        },
      };
    },

    /** Hand the snapshot to the native side. A no-op wherever that side is absent. */
    push() {
      const P = this._plugin();
      if (!P) return false;
      try {
        P.set({ value: JSON.stringify(this.snapshot()) });
        return true;
      } catch (_) { return false; }
    },

    /**
     * ⚠️ CALLED ON LOGOUT, AND THAT IS NOT HOUSEKEEPING. The snapshot outlives
     * the WebView by design, so without this the next account on a shared phone
     * finds the previous user's weight and calories ON THE HOME SCREEN — the v351
     * leak, on the least private surface the device has.
     */
    clear() {
      const P = this._plugin();
      if (!P) return false;
      try { P.clear(); return true; } catch (_) { return false; }
    },

    // ⚠️ OUR OWN PLUGIN, NOT @capacitor/preferences — AND SO NEITHER CALL
    // ABOVE PASSES A `key`. That is not an omission: the plugin OWNS the
    // storage name, which is the whole reason it exists, so naming one here
    // would invite a caller to point it somewhere the widget does not read.
    // The name stays reserved in VAULT_KEYS so nothing claims it for a
    // localStorage key. Contract 40 keeps both halves in step.
    //
    // ⚠️ OUR OWN PLUGIN, NOT @capacitor/preferences. That one would store the
    // snapshot too, but it owns the SharedPreferences file NAME — and the
    // widget reads that exact file, so a rename upstream would stop the widget
    // updating with nothing to see. WidgetBridgePlugin.kt is thirty lines and
    // owns the name, and it adds no npm dependency to a project whose first
    // law is that it has none.
    _plugin() {
      try {
        return (window.Capacitor && Capacitor.Plugins && Capacitor.Plugins.WidgetBridge) || null;
      } catch (_) { return null; }
    },
  },
};

// Re-read STATE from localStorage (after cloud sync swaps in pulled data).
DB.reload = reloadState;
// For cloud.js's importRaw: the same way back importJSON takes when a
// replacement's load fails (see restoreStore).
DB._storeSnapshot = storeSnapshot;
DB._restoreStore = restoreStore;
// ANOTHER DOCUMENT OF THIS ORIGIN WROTE THE STORE. ADOPT IT, DO NOT PRUNE.
//
// changeSlice refuses a write over bytes it did not write, but writeStore - a
// plain save() - has no such guard, so the next ordinary save in this document
// rewrote the whole blob from stale memory and the sibling's work was gone.
// The `storage` event fires only in the OTHER documents of an origin, which is
// exactly the population that would otherwise do that.
//
// This is deliberately NOT reloadState(). That one is for a DELIBERATE whole-blob
// replacement - a cloud pull, a restore, a reset - and it does two things that
// would be wrong here:
//   - it clears STATE_LOAD_FAILED unconditionally, and READ-ONLY may only be
//     lifted by a deliberate replacement;
//   - it ends in imgPrune(), which deletes every vault_img_* key absent from the
//     newly loaded STATE - and photos are DEVICE-LOCAL, so adopting a sibling
//     write would take this document's photos with it.
//
// So: refresh STATE and the staleness marker, drop the undo stack (its `before`
// snapshots are against a state that no longer exists), and say so. While
// READ-ONLY it does nothing at all - the stored blob here is unparseable, and
// adopting is not the deliberate act that clears that.
function adoptForeignWrite() {
  if (STATE_LOAD_FAILED) return false;
  let raw = null;
  try { raw = localStorage.getItem(STORAGE_KEY); } catch (_) { return false; }
  if (raw === lastStoreBytes) return false;            // our own write, already current
  let parsed = null;
  try { parsed = JSON.parse(raw); } catch (_) { return false; }
  if (!DB._validateBlob(parsed)) return false;         // never adopt garbage or a clear
  undoEntries.length = 0;
  STATE = withImageAccessors(loadState());
  // Re-read rather than trusting `raw`: loadState() persists its migrations, so
  // the bytes on disk may already differ from the ones that arrived.
  try { lastStoreBytes = localStorage.getItem(STORAGE_KEY); } catch (_) {}
  lastSaveResult = { ok: true, code: null, savedAt: lastSaveResult.savedAt };
  try {
    window.dispatchEvent(new CustomEvent('vault:save-state'));
    window.dispatchEvent(new CustomEvent('vault:store-adopted'));
  } catch (_) {}
  return true;
}
DB.adoptForeignWrite = adoptForeignWrite;
// Installed here, beside the state it refreshes, because storage.js is the
// single owner of STATE.
try {
  window.addEventListener('storage', (e) => {
    if (!e || e.key !== STORAGE_KEY) return;
    adoptForeignWrite();
  });
} catch (_) {}

// True when the stored blob could not be parsed at boot and the app is running
// READ-ONLY on an in-memory default. The 'vault:load-failed' event fires
// before app.js loads (STATE is built at evaluation time), so init() asks.
DB.loadFailed = () => STATE_LOAD_FAILED;
// Was the loaded blob — or `blob`, when given — written by a NEWER build than
// this one? cloud.js refuses to push such a blob, and to force-push over one.
DB.schemaTooNew = (blob) => (blob === undefined ? SCHEMA_TOO_NEW : !!blob && Number(blob.version) > SCHEMA_VERSION);
/* THE QUARANTINED ORIGINAL, for the one rescue offered in READ-ONLY mode.

   loadState() copies the unparseable blob to VAULT_KEYS.corrupt and then runs
   on defaultState() IN MEMORY. Every export path serialises STATE — so the
   rescue button handed the user a file with none of their data in it and
   called it a success. These are the real bytes.

   Read through DB, never with a localStorage literal in app.js: contract 8
   refuses an unregistered key spelling, and view code does not touch storage
   directly. Returns null when nothing is quarantined — and the caller must
   then REFUSE, because a file whose hasUserData() is false is worse than no
   file at all. */
DB.corruptRaw = () => { try { return localStorage.getItem(VAULT_KEYS.corrupt) || null; } catch (_) { return null; } };
DB.bootSaveFailed = () => BOOT_SAVE_FAILED;   // a quota failure during this file's evaluation, re-raised by init()

// ==========================================================================
// Helpers exposed for the UI layer
// ==========================================================================

function computeSleepMinutes(sleepTime, wakeTime) {
  // sleepTime / wakeTime are "HH:MM"; assume wake is after sleep (cross midnight ok)
  if (!sleepTime || !wakeTime) return 0;
  const [sh, sm] = sleepTime.split(':').map(Number);
  const [wh, wm] = wakeTime.split(':').map(Number);
  let start = sh * 60 + sm;
  let end = wh * 60 + wm;
  if (end <= start) end += 24 * 60;
  return end - start;
}

// The stretch a logged night covers, in epoch ms, or null. It ENDS on its date
// at wakeTime (date = the morning you woke, as the import writes it) and began
// computeSleepMinutes() earlier — the day before when the clock wrapped. Built
// with the numeric Date constructor: a local wall clock, never a UTC parse.
function sleepInterval(row) {
  const d = String((row && row.date) || '').split('-').map(Number);
  const w = String((row && row.wakeTime) || '').split(':').map(Number);
  if (d.length !== 3 || w.length < 2 || d.concat(w).some((n) => !Number.isFinite(n))) return null;
  const end = new Date(d[0], d[1] - 1, d[2], w[0], w[1]).getTime();
  const mins = computeSleepMinutes(row.sleepTime, row.wakeTime);
  return Number.isFinite(end) && mins > 0 ? { start: end - mins * 60000, end } : null;
}

function todayISO() {
  const d = new Date();
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  // eslint-disable-next-line vault/no-utc-calendar-day -- THIS is the sanctioned one: the clock was shifted to local first, so the UTC slice IS the local day
  return d.toISOString().slice(0, 10);
}

// The calendar day a STORED TIMESTAMP fell on, in LOCAL time. Never
// `iso.slice(0, 10)`: that reads the UTC day, which is YESTERDAY for every UTC+
// user before 03:00 — the sixth appearance of this bug class, at six display
// sites, none of which contained a toISOString() for the lint rule to see.
function dayOfTimestamp(ts) {
  const d = new Date(ts);
  if (isNaN(d)) return '';
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// Add (or subtract) whole days to a 'YYYY-MM-DD' string and return the result in
// the SAME calendar (local) — never via toISOString(), whose UTC conversion rolls
// a local-midnight date back a day in any timezone east of UTC (e.g. UTC+3),
// which made the day steppers skip/stick.
function addDaysISO(iso, delta) {
  const d = new Date(iso + 'T00:00:00');
  d.setDate(d.getDate() + delta);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

// Localise dates to the UI language. 'ar-u-nu-latn' gives Arabic month names
// with LATIN digits, matching the app's number convention (fmtNum) and the
// home screen. Falls back to en-US.
function dateLocale() {
  try { return (STATE && STATE.prefs && STATE.prefs.lang === 'ar') ? 'ar-u-nu-latn' : 'en-US'; }
  catch (_) { return 'en-US'; }
}
// toLocaleDateString rebuilds the whole Intl.DateTimeFormat machinery on every
// call — measured at ~55µs against ~3.5µs for a reused formatter's .format(),
// and these two run once per row on screens that render hundreds of rows (an
// exercise's full history, the sleep log). Cached by locale so switching the UI
// language still switches the month names; two entries is the whole cache.
const DATE_FMT = { long: {}, short: {} };
function dateFmt(kind) {
  const loc = dateLocale();
  let f = DATE_FMT[kind][loc];
  if (!f) {
    const opts = kind === 'long'
      ? { month: 'short', day: 'numeric', year: 'numeric' }
      : { month: 'short', day: 'numeric' };
    try { f = new Intl.DateTimeFormat(loc, opts); }
    catch (_) { f = new Intl.DateTimeFormat('en-US', opts); }
    DATE_FMT[kind][loc] = f;
  }
  return f;
}
function formatDate(iso) {
  if (!iso) return '';
  return dateFmt('long').format(new Date(iso + 'T00:00:00'));
}

function formatDateShort(iso) {
  if (!iso) return '';
  return dateFmt('short').format(new Date(iso + 'T00:00:00'));
}

// THE week starts here, for everything: the calendar grid, the weekday strips,
// the planner's day order AND the 'this week' statistics. 0 = Sunday, which is
// the strips' order and the working week where this app lives. The stats used
// to start on Monday while every strip started on Sunday, so 'this week' counted
// a different seven days from the ones the calendar showed.
const WEEK_START = 0;
function weekOrder() { return [0, 1, 2, 3, 4, 5, 6].map((i) => (WEEK_START + i) % 7); }
function startOfWeek(date = new Date()) {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  const diff = (d.getDay() - WEEK_START + 7) % 7;
  d.setDate(d.getDate() - diff);
  return d;
}

function inRangeISO(iso, start, end) {
  if (!iso) return false;
  const d = new Date(iso + 'T00:00:00');
  return d >= start && d < end;
}

/* ⚠️ A DURATION IS A CLOCK READING. NEVER "4 س 55 د".

   The owner's rule, and it is absolute: «الوقت خليه يكون بالتطبيق كذا 4:59 —
   مش يكون 4 س 55 د، لا تخلي ولا شي زي كذا أبدًا». One shape, every duration,
   both languages — a clock reading needs no translating, which also retires
   the س/د abbreviations that used to live here.

   ALWAYS H:MM, including under an hour: 45 minutes is 0:45, not 45د. The
   sleep card must not change shape between a short night and a long one —
   a column of figures that switches format is the thing the reading eye
   actually trips over.

   Rounded HERE because the averages arrive fractional: 431.5 minutes used to
   render as "7س 11.5د". The padStart is what keeps 7:05 from reading 7:5.

   RTL is safe without a wrapper: digits are European Numbers and the colon is
   a Common Separator, so the bidi algorithm keeps "4:59" as ONE left-to-right
   run inside an Arabic line. The dir="ltr" on some call sites is older and
   harmless. */
function formatDuration(minutes) {
  const total = Math.max(0, Math.round(Number(minutes) || 0));
  return Math.floor(total / 60) + ':' + String(total % 60).padStart(2, '0');
}

function formatTime12(hhmm) {
  if (!hhmm) return '';
  const [h, m] = hhmm.split(':').map(Number);
  const ampm = h >= 12 ? 'PM' : 'AM';
  const h12 = ((h + 11) % 12) + 1;
  return h12 + ':' + String(m).padStart(2, '0') + ' ' + ampm;
}

// Expose helpers on window for app.js
window.DB = DB;
window.EXERCISE_CATEGORIES = EXERCISE_CATEGORIES;
window.CARDIO_ICON_OPTIONS = CARDIO_ICON_OPTIONS;
window.todayISO = todayISO;
window.addDaysISO = addDaysISO;
window.formatDate = formatDate;
window.formatDateShort = formatDateShort;
window.startOfWeek = startOfWeek;
window.weekOrder = weekOrder;
window.WEEK_START = WEEK_START;
window.inRangeISO = inRangeISO;
window.formatDuration = formatDuration;
window.formatTime12 = formatTime12;
window.uid = uid;
window.exerciseImageUrl = exerciseImageUrl;
window.machineSvgFor = machineSvgFor;
