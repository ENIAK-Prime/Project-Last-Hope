(function () {
  "use strict";

  const ROWS = ["A", "B", "C", "D", "E", "F", "G", "H", "I"];
  const COLS = ["1", "2", "3", "4", "5", "6", "7", "8", "9"];
  const VALID_GRID_SIZES = [5, 7, 9];
  const VIEW_GRID_SIZE = 5; // Viewport always frames a crisp 5×5 window (no zoom-out on 7×7 / 9×9!)
  let GRID_SIZE = 5;

  // Movement Point math in integer half-points (1.0 MP = 2, 1.5 MP = 3, Max accrued 9 MP = 18)
  const MAX_MP_HALF = 18;
  const CARDINAL_COST = 2;
  const DIAGONAL_COST = 3;

  // Entity stat rankings (1..5; default 3 -> 800 HP, +2 MP/turn, 2 cards downloaded/turn)
  // STR (tgh): 500 base HP + 100 HP per point in STR (600, 700, 800, 900, 1000)
  // MBL: starts at 1.0 MP/turn at rank 1, +0.5 MP per additional rank (1, 1.5, 2, 2.5, 3)
  // TAC: starts at 1.0 card downloaded/turn at rank 1, +0.5 per additional rank (.5 grants +1 card on the next turn)
  // Abyss DMG (Void Space end-of-turn): starts at 90 at rank 1 STR, +45 per additional rank
  const STAT_RANK_MAX = 5;
  const TGH_MAX_HP = { 1: 600, 2: 700, 3: 800, 4: 900, 5: 1000 };
  const MBL_MP_GAIN_HALF = { 1: 2, 2: 3, 3: 4, 4: 5, 5: 6 };
  const MBL_TURN_SPEND_CAP_HALF = { 1: 6, 2: 6, 3: 12, 4: 12, 5: 18 }; // Max MP spendable per turn: 3 (MBL 1-2), 6 (MBL 3-4), 9 (MBL 5)
  const TAC_DL_HALF = { 1: 2, 2: 3, 3: 4, 4: 5, 5: 6 };
  const TGH_ABYSS_DMG = { 1: 90, 2: 135, 3: 180, 4: 225, 5: 270 };
  const LAVA_DMG = 30;
  const STORAGE_KEY = "project_last_hope_battlefield_v1";

  // 5 Player Classes (TESTER is Local-only and placed last; Online mode selects from MEMORY / SECURE / DETECT / BREACH)
  const CLASS_ORDER_ONLINE = ["memory", "secure", "detect", "breach"];
  const CLASS_ORDER_LOCAL = ["memory", "secure", "detect", "breach", "tester"];
  const PLAYER_CLASSES = {
    memory: {
      id: "memory",
      name: "MEMORY",
      role: "All-Rounder",
      stats: { tgh: 3, mbl: 3, tac: 3 },
      commands: ["solar_edge", "brace_for_impact", "quick_step"],
      modifiable: false,
      localOnly: false,
      desc: "Basic, all-rounder class. Balanced 3/3/3 stats with a versatile 3-Command toolkit for offense, defense, and mobility."
    },
    secure: {
      id: "secure",
      name: "SECURE",
      role: "Heavy",
      heavy: true,
      stats: { tgh: 5, mbl: 1, tac: 3 },
      commands: ["solar_palm", "brace_for_impact"],
      modifiable: false,
      localOnly: false,
      desc: "Heavy frontline class prioritizing Strength (5 STR / 1000 HP) at the expense of Mobility (1 MBL / max 3 MP spend per turn). HEAVY: stops pushed Tile Stones right before impact."
    },
    detect: {
      id: "detect",
      name: "DETECT",
      role: "Seeker",
      stats: { tgh: 1, mbl: 3, tac: 5 },
      commands: ["solar_edge", "solar_arrow"],
      modifiable: false,
      localOnly: false,
      desc: "Seeker class prioritizing Tactics (5 TAC / 3 downloads per turn) at the expense of Strength (1 STR / 600 HP)."
    },
    breach: {
      id: "breach",
      name: "BREACH",
      role: "Stealth",
      stats: { tgh: 3, mbl: 5, tac: 1 },
      commands: ["solar_fangs", "quick_step"],
      modifiable: false,
      localOnly: false,
      desc: "Stealth skirmisher prioritizing Mobility (5 MBL / +3 MP/turn & full 9 MP burst) at the expense of Tactics (1 TAC / 1 download per turn)."
    },
    tester: {
      id: "tester",
      name: "TESTER",
      role: "Local Sandbox",
      stats: { tgh: 3, mbl: 3, tac: 3 },
      commands: ["quick_draw", "card_return", "emergency_recall"],
      modifiable: true,
      localOnly: true,
      desc: "Local-only testing class. STR/MBL/TAC and Starter Deck (including the TESTER-exclusive all-cards TEST deck) can be freely customized in the Admin Console. Commands: Quick Draw, Card Return, Emergency Recall."
    }
  };

  // Battle Card catalog, Hand & Deck capacity
  // Reaction defending stats: COUNTER -> TAC (with RAPID/GUARD/CATCH triangle + CRUSH), DODGE -> MBL, BLOCK -> STR
  const DECK_MAX_SIZE = 30;
  const HAND_MAX_SIZE = 5;
  const STARTER_DECK_ORDER = ["standard", "secure", "detect", "breach", "tester"];
  const STARTER_DECK_META = {
    standard: {
      id: "standard",
      name: "Standard (MEMORY)",
      short: "Standard",
      summary: "All-rounder 30-card MEMORY starter deck blending Solar core cards with Shadow Scythe, Shadow Star (PHASING), Vulcan Shell (SECURE), and Hawk Tracer (DETECT)."
    },
    secure: {
      id: "secure",
      name: "SECURE Deck",
      short: "SECURE",
      summary: "Fortress STR deck featuring Vulcan Sledge (CRUSH), Vulcan Shell (HEAVY/SMART/CRATER), and Siege Mode (ROOTED / Refreshing Barrier / +2px Range)."
    },
    detect: {
      id: "detect",
      name: "DETECT Deck",
      short: "DETECT",
      summary: "Recon TAC deck featuring Hawk Knife (HOMING/STUN/HUNT), Hawk Tracer (SMART/HOMING), and Scout Drone (AIRBORNE Spotter & Target Lock)."
    },
    breach: {
      id: "breach",
      name: "BREACH Deck",
      short: "BREACH",
      summary: "High-speed MBL deck featuring Shadow Scythe (UNLIMITED TELEPORT/PHASING), Shadow Star (PHASING), and Demon Time (Ultra Instinct DODGE)."
    },
    tester: {
      id: "tester",
      name: "TESTER Deck (All Cards · ∞)",
      short: "TESTER (All Cards)",
      isTestDeck: true,
      summary: "TESTER-only deck with 1 reusable copy of every card (20 total). Download any card multiple times up to your TAC limit; downloaded cards are TEST copies that vanish on use."
    }
  };

  const STARTER_DECKS = {
    standard: [
      "solar_edge",
      "solar_palm", "solar_palm", "solar_palm",
      "solar_fangs", "solar_fangs", "solar_fangs",
      "shadow_scythe", "shadow_scythe", "shadow_scythe",
      "vulcan_buster", "vulcan_buster", "vulcan_buster",
      "hawk_tracer", "hawk_tracer", "hawk_tracer",
      "shadow_star", "shadow_star", "shadow_star",
      "tile_stone", "tile_stone", "tile_stone",
      "quick_step",
      "brace_for_impact",
      "quick_draw", "quick_draw",
      "card_return", "card_return",
      "emergency_recall", "emergency_recall"
    ],
    secure: [
      "solar_edge", "solar_edge", "solar_edge",
      "solar_palm", "solar_palm", "solar_palm",
      "vulcan_sledge", "vulcan_sledge", "vulcan_sledge",
      "solar_magnum", "solar_magnum", "solar_magnum",
      "vulcan_buster", "vulcan_buster", "vulcan_buster",
      "tile_stone", "tile_stone", "tile_stone",
      "quick_step", "quick_step", "quick_step",
      "siege_mode", "siege_mode", "siege_mode",
      "quick_draw", "quick_draw",
      "card_return", "card_return",
      "emergency_recall", "emergency_recall"
    ],
    detect: [
      "solar_edge", "solar_edge", "solar_edge",
      "solar_palm", "solar_palm", "solar_palm",
      "hawk_knife", "hawk_knife", "hawk_knife",
      "solar_arrow", "solar_arrow", "solar_arrow",
      "hawk_tracer", "hawk_tracer", "hawk_tracer",
      "scout_drone", "scout_drone", "scout_drone",
      "tile_stone", "tile_stone", "tile_stone",
      "quick_step", "quick_step", "quick_step",
      "quick_draw", "quick_draw",
      "card_return", "card_return",
      "emergency_recall", "emergency_recall"
    ],
    breach: [
      "solar_palm", "solar_palm", "solar_palm",
      "solar_fangs", "solar_fangs", "solar_fangs",
      "shadow_scythe", "shadow_scythe", "shadow_scythe",
      "solar_magnum", "solar_magnum", "solar_magnum",
      "shadow_star", "shadow_star", "shadow_star",
      "tile_stone", "tile_stone", "tile_stone",
      "demon_time", "demon_time", "demon_time",
      "brace_for_impact", "brace_for_impact", "brace_for_impact",
      "quick_draw", "quick_draw",
      "card_return", "card_return",
      "emergency_recall", "emergency_recall"
    ],
    tester: [
      "solar_edge", "solar_palm", "solar_fangs",
      "solar_arrow", "solar_magnum",
      "vulcan_sledge", "vulcan_buster", "siege_mode",
      "hawk_knife", "hawk_tracer", "scout_drone",
      "shadow_scythe", "shadow_star", "demon_time",
      "tile_stone", "quick_step", "brace_for_impact",
      "quick_draw", "card_return", "emergency_recall"
    ]
  };
  const STARTING_DECK = STARTER_DECKS.standard;
  const BATTLE_CARDS = {
    solar_fangs: {
      id: "solar_fangs",
      name: "Solar Fangs",
      kind: "melee",
      lungeHalf: 4, // Lunging: up to 2px (2.0 MP) free move into target's space
      throwable: true, // Outside lunge range -> becomes a SHOT dealing 20×MBL DMG (min 30)
      throwPerStat: 20,
      throwMinDmg: 30,
      reactionKind: "COUNTER",
      counterStyle: "RAPID",
      statKey: "mbl",
      statLabel: "MBL",
      baseDmg: 25,
      perStat: 25,
      minDmg: 75,
      flavor: "A pair of blessed daggers: one to strike with, and one to throw. Mercy to the Cruel is Cruelty to the Innocent."
    },
    solar_edge: {
      id: "solar_edge",
      name: "Solar Edge",
      kind: "melee",
      lungeHalf: 4,
      deflect: true, // Can Counter SHOT attacks from any distance!
      reactionKind: "COUNTER",
      counterStyle: "GUARD",
      statKey: "tac",
      statLabel: "TAC",
      baseDmg: 25,
      perStat: 25,
      minDmg: 75,
      flavor: "A sword of holy providence. Evil fears not the righteous. It must be made to fear it's prey."
    },
    solar_palm: {
      id: "solar_palm",
      name: "Solar Palm",
      kind: "melee",
      lungeHalf: 0,      // No lunge: strikes same-space or PULLs (REELs) within 2px
      pullRangeHalf: 4,  // Can PULL/REEL targets within 2px into user's space
      canPull: true,
      canPush: true, // On hit (attack or reaction), option to shove target to any space within 2px
      reactionKind: "COUNTER",
      counterStyle: "CATCH",
      statKey: "tgh",
      statLabel: "STR",
      baseDmg: 25,
      perStat: 25,
      minDmg: 75,
      flavor: "Sacred wraps to protect your hands. A righteous hand delivers Justice and Mercy with equal fervor."
    },
    solar_arrow: {
      id: "solar_arrow",
      name: "Solar Arrow",
      kind: "shot",
      reactionKind: null,
      statKey: "tac",
      statLabel: "TAC",
      baseDmg: 0,
      perStat: 20,
      minDmg: 30,
      shotClosePenaltyMaxHalf: 4, // -2 Attacker PRB (+2 Def PRB) against nearby targets (<= 2px)
      flavor: "Pull back and carefully aim a bow and arrow made of holy light! Best aimed at distant foes."
    },
    solar_magnum: {
      id: "solar_magnum",
      name: "Solar Magnum",
      kind: "shot",
      reactionKind: null,
      statKey: "tgh",
      statLabel: "STR",
      baseDmg: 0,
      perStat: 20,
      minDmg: 30,
      shotFarPenaltyMinHalf: 6, // -2 Attacker PRB (+2 Def PRB) against distant targets (> 3px)
      flavor: "A gilded pistol that fires a burning sphere of righteous energy! A bit easier to dodge from far away..."
    },
    quick_step: {
      id: "quick_step",
      name: "Quick Step",
      kind: "movement",
      reactionKind: "DODGE",
      defStatKey: "mbl",
      defStatLabel: "MBL",
      flavor: "A deft hop into a cardinally adjacent space. Quick enough to be used as a DODGE!"
    },
    brace_for_impact: {
      id: "brace_for_impact",
      name: "Brace for Impact",
      kind: "defense",
      hasBarrier: true,
      tempBlock: true, // Temp Block: vanishes the moment the player moves or attacks
      reactionKind: "BLOCK",
      defStatKey: "tgh",
      defStatLabel: "STR",
      baseBlock: 0,
      perStat: 20,
      flavor: "Cross your arms to generate a barrier to defend yourself! I hope you're tough..."
    },
    quick_draw: {
      id: "quick_draw",
      name: "Quick Draw",
      kind: "utility",
      reactionKind: "UTILITY",
      flavor: "Sacrifice to play a card directly from your deck! Always useful to have on hand..."
    },
    card_return: {
      id: "card_return",
      name: "Card Return",
      kind: "retrieval",
      isRetrieval: true,
      reactionKind: null,
      flavor: "Sacrifice to return 3 cards from the Discard Pile to your Deck! Keep the pressure on!"
    },
    emergency_recall: {
      id: "emergency_recall",
      name: "Emergency Recall",
      kind: "retrieval",
      isRetrieval: true,
      reactionKind: "RECALL",
      flavor: "Sacrifice to play a card directly from your Discard Pile!? Well that's just cheating!"
    },
    tile_stone: {
      id: "tile_stone",
      name: "Tile Stone",
      kind: "object",
      massive: true,
      reactionKind: "BLOCK",
      defStatKey: "tgh",
      defStatLabel: "STR",
      statKey: "tgh",
      statLabel: "STR",
      baseHp: 50,
      perStat: 50,
      reinforcedBonusHp: 100,
      flavor: "Creates a huge TileStone you can use for cover!"
    },
    vulcan_sledge: {
      id: "vulcan_sledge",
      name: "Vulcan Sledge",
      cardClass: "secure",
      kind: "melee",
      lungeHalf: 4,
      reactionKind: "COUNTER",
      counterStyle: "CRUSH", // Uncounterable (PRB=??? fails on any roll); +2 PRB vs non-Crush; mutual DMG if counter fails
      blockVsShot: true,     // Can be used as a BLOCK reaction vs SHOT attacks (generates Melee-Only copy)
      hasBarrier: true,
      fixedBlock: 50,
      grantBarrierHp: 50,    // Grants 50 HP barrier if user has no barrier (skipped on Melee-Only copy)
      blockCopyKind: "melee_only",
      shatterBarrierFullDmg: true, // If DMG > enemy barrier, shatters barrier with NO damage reduction
      canPush: true,
      pushDistHalf: 6,       // Forced 3px push (or edge of battlefield, whichever is closer)
      forcedPush: true,
      statKey: "tgh",
      statLabel: "STR",
      defStatKey: "tgh",
      defStatLabel: "STR",
      baseDmg: 25,
      perStat: 25,
      minDmg: 75,
      flavor: "A huge, mighty, metal fist to crush your enemies with! Unstoppable!"
    },
    vulcan_buster: {
      id: "vulcan_buster",
      name: "Vulcan Shell",
      cardClass: "secure",
      kind: "shot",
      reactionKind: "BLOCK",
      heavyShot: true,            // Deflections get -2 PRB and do NOT return damage to the attacker!
      smartShot: true,            // Arcs over cover walls without requiring LOS
      ignoresExistingCover: true, // Hits targets behind existing structures (still blockable by reactionary Tile Stone)
      crater: true,               // Can target empty non-Void spaces to destroy the tile into a Void Space!
      halfDamageBlock: true,      // Reduces incoming damage by half (rounded up)
      blockCopyKind: "shot_only", // Reaction discards & generates temporary Shot-Only copy in hand
      statKey: "tgh",
      statLabel: "STR",
      defStatKey: "tgh",
      defStatLabel: "STR",
      baseDmg: 0,
      perStat: 20,
      minDmg: 30,
      flavor: "An armored mortar shell that arcs over cover, craters empty ground, and doubles as a blast shield!"
    },
    hawk_tracer: {
      id: "hawk_tracer",
      name: "Hawk Tracer",
      cardClass: "detect",
      kind: "shot",
      reactionKind: null,
      smartShot: true,            // Does not require LOS to hit a target
      ignoresExistingCover: true, // Hits targets behind existing structures (still blockable by reactionary Tile Stone)
      homing: true,               // Cannot be DODGED (PRB=??? fails on any roll)
      statKey: "tac",
      statLabel: "TAC",
      baseDmg: 0,
      perStat: 20,
      minDmg: 30,
      flavor: "A high-tech hunter's rifle. Bullet bounces around in the air and traces a path to it's target!"
    },
    hawk_knife: {
      id: "hawk_knife",
      name: "Hawk Knife",
      cardClass: "detect",
      kind: "melee",
      lungeHalf: 4,
      deflect: true,
      reactionKind: "COUNTER",
      counterStyle: "GUARD",
      counterStun: true, // Successful counter applies STUN (skips enemy's next turn)
      appliesHunt: true, // Hitting a target marks them HUNTED for 1 turn (all SHOTs vs them become SMART & HOMING!)
      homing: true,      // Cannot be DODGED (PRB=??? fails on any roll)
      statKey: "tac",
      statLabel: "TAC",
      baseDmg: 25,
      perStat: 25,
      minDmg: 75,
      flavor: "A hunter's knife that seeks the blood of it's prey, yet to be spilled. Marks targets as HUNTED!"
    },
    shadow_star: {
      id: "shadow_star",
      name: "Shadow Star",
      cardClass: "breach",
      kind: "shot",
      reactionKind: null,
      phasing: true,              // Ignores barriers & structures completely; BLOCK shows PRB=??? (always succeeds for defender effect, still takes full HP DMG)
      ignoresExistingCover: true, // Ignores LOS blocking from structures
      statKey: "mbl",
      statLabel: "MBL",
      baseDmg: 0,
      perStat: 20,
      minDmg: 30,
      flavor: "A giant 4-point shuriken with neon patterns etched into it. Phases through defenses like a ghost!"
    },
    shadow_scythe: {
      id: "shadow_scythe",
      name: "Shadow Scythe",
      cardClass: "breach",
      kind: "melee",
      lungeHalf: 0,
      teleportAnywhere: true, // Teleports into target's space anywhere on the battlefield (0 MP cost) + optional return on hit!
      reactionKind: null,
      phasing: true,          // Ignores defense barriers; BLOCK shows PRB=??? (always succeeds for defender effect, still takes full HP DMG)
      statKey: "mbl",
      statLabel: "MBL",
      baseDmg: 25,
      perStat: 25,
      minDmg: 75,
      flavor: "A large and ominous tech-scythe with neon trim etched all over it. A ruthless murderer's weapon."
    },
    demon_time: {
      id: "demon_time",
      name: "Demon Time",
      cardClass: "breach",
      kind: "defense",
      buffKind: "demon_time", // Action: locks actions like Brace & grants Demon Time until next turn; Reaction: stationary DODGE, grants buff on first success!
      reactionKind: "DODGE",
      stationaryDodge: true,  // DODGE without MOVEMENT (stays in same space)
      statKey: "mbl",
      statLabel: "MBL",
      flavor: "Unlock your Ultra Instinct! Dodge EVERYTHING!"
    },
    siege_mode: {
      id: "siege_mode",
      name: "Siege Mode",
      cardClass: "secure",
      kind: "defense",
      buffKind: "siege_mode", // Action-only setup: activates at start of next turn (ROOTED + refreshing 25 HP Barrier + +2px non-SHOT range); voluntary move cancels!
      reactionKind: null,
      hasBarrier: true,
      rootedTag: true,
      statKey: "tgh",
      statLabel: "STR",
      flavor: "Become a fortress and lay siege to the battlefield!"
    },
    scout_drone: {
      id: "scout_drone",
      name: "Scout Drone",
      cardClass: "detect",
      kind: "object",
      objectKind: "scout_drone",
      usageTypeOverride: "other",
      reactionKind: null,
      airborneTag: true,
      baseHp: 120,
      statKey: "tac",
      statLabel: "TAC",
      flavor: "Deploy a hovering drone to help you land your shots! Only one can exist at a time!"
    },
    drone_lock: {
      id: "drone_lock",
      name: "Lock Target",
      cardClass: "detect",
      kind: "drone_cmd",
      isDroneCommand: true,
      reactionKind: null,
      flavor: "Lock onto a target to apply HUNT! Battlefield-wide while Airborne, or 3px radius while Low Hovering."
    },
    drone_reposition: {
      id: "drone_reposition",
      name: "Reposition",
      cardClass: "detect",
      kind: "drone_cmd",
      isDroneCommand: true,
      reactionKind: null,
      flavor: "Fly your Scout Drone up to 2px in any direction to claim cover or tile advantages."
    },
    drone_altitude: {
      id: "drone_altitude",
      name: "Take to the Skies",
      cardClass: "detect",
      kind: "drone_cmd",
      isDroneCommand: true,
      reactionKind: null,
      flavor: "Toggle your Scout Drone between AIRBORNE (SHOT-only, tile-immune, full-map lock) and LOW HOVER (cover & tile effects, 3px lock)."
    },
    evil_gaze: {
      id: "evil_gaze",
      name: "Evil Gaze",
      cardClass: "memory",
      kind: "shot",
      reactionKind: null,
      statKey: "tac",
      statLabel: "TAC",
      baseDmg: 50,
      perStat: 0,
      minDmg: 50,
      flavor: "An unnerving psychic gaze projected from a Night Watcher's single giant eye."
    },
    feral_swipe: {
      id: "feral_swipe",
      name: "Feral Swipe",
      cardClass: "memory",
      kind: "melee",
      lungeHalf: 4,             // Can LUNGE (2px range)
      reactionKind: "COUNTER",
      counterStyle: "FEEBLE",   // Inferior melee type: +1 for standard counters, +2 for CRUSH
      doubleHitChance: 1 / 3,   // 33% chance to strike again for free if it deals damage
      statKey: "mbl",
      statLabel: "MBL",
      baseDmg: 50,
      perStat: 0,
      minDmg: 50,
      flavor: "A sluggish, wild swipe from a shambling Lesser Husk."
    },
    black_needle: {
      id: "black_needle",
      name: "Black Needle",
      cardClass: "breach",
      kind: "melee",
      lungeHalf: 0,
      teleportRangeHalf: 4,     // Teleports directly to target within 2px
      phasing: true,            // PHASING: ignores barriers & structures
      reactionKind: "COUNTER",
      counterStyle: "RAPID",
      statKey: "mbl",
      statLabel: "MBL",
      baseDmg: 50,
      perStat: 0,
      minDmg: 50,
      flavor: "A sudden swarm-flash of dark needles that phases straight through defenses."
    },
    whip_strike: {
      id: "whip_strike",
      name: "Whip Strike",
      cardClass: "detect",
      kind: "melee",
      lungeHalf: 4,             // Can LUNGE (2px range)
      deflect: true,            // Can DEFLECT shots
      reactionKind: "COUNTER",
      counterStyle: "GUARD",
      statKey: "tac",
      statLabel: "TAC",
      baseDmg: 50,
      perStat: 0,
      minDmg: 50,
      flavor: "A lightning-fast serpent snap skilled at batting aside projectiles."
    },
    claw_grapple: {
      id: "claw_grapple",
      name: "Claw Grapple",
      cardClass: "secure",
      kind: "melee",
      lungeHalf: 4,             // Can LUNGE (2px range)
      reactionKind: "COUNTER",
      counterStyle: "CATCH",
      statKey: "tgh",
      statLabel: "STR",
      baseDmg: 50,
      perStat: 0,
      minDmg: 50,
      flavor: "A heavy clamping strike from a Rogue Guardian's oversized metallic pincer."
    },
    grav_eruption: {
      id: "grav_eruption",
      name: "Grav Eruption",
      cardClass: "secure",
      kind: "melee",
      lungeHalf: 0,
      aoe: true,                // AOE: can only be dodged by moving out of effect range or becoming intangible
      aoeRangeHalf: 4,          // 2px blast & pull radius
      canPull: true,
      hasBarrier: true,
      fixedBlock: 50,
      reactionKind: "COUNTER",
      counterStyle: "CRUSH",
      statKey: "tgh",
      statLabel: "STR",
      baseDmg: 100,
      perStat: 0,
      minDmg: 100,
      flavor: "Generates a 50 HP barrier, pulls foes within 2px, and erupts in a crushing gravity shockwave."
    }
  };

  // PvE Phantasm Enemy Catalog (flat Rank-3 stats by default; only Name, HP & Lore shown on inspection!)
  const PHANTASM_CATALOG = {
    night_watcher: {
      id: "night_watcher",
      name: "Night Watcher",
      phantasmClass: "memory",
      hp: 120,
      moveHalf: 3,               // 1.5px per turn
      strategy: "hover",
      prefMinHalf: 6,            // Preferred range: 3.0px
      prefMaxHalf: 8,            // Preferred range: 4.0px
      offRangeAttackChance: 1 / 3, // 33% chance to fire when not at preferred range
      attackCardId: "evil_gaze",
      defenseKind: "dodge",      // Attempts to dodge with 3 MBL
      airborne: false,
      stats: { tgh: 3, mbl: 3, tac: 3 },
      description: "A creepy little fluttering fellow about the size of a dog. A shadowy bat-like creature with one giant eye where it's whole face should be. Yeugh!",
      huntingAdvice: "They're pretty simple to take out, thankfully. You shouldn't have any issues."
    },
    lesser_husk: {
      id: "lesser_husk",
      name: "Lesser Husk",
      phantasmClass: "memory",
      hp: 180,
      moveHalf: 3,               // 1.5px per turn (allows diagonal movement)
      strategy: "chase",
      attackCardId: "feral_swipe",
      lungeRangeHalf: 4,         // Can LUNGE (2px range)
      defenseKind: "none",       // Never defends — always takes the hit!
      airborne: false,
      stats: { tgh: 3, mbl: 3, tac: 3 },
      description: "The digital remnants of a now-defunct human consciousness. A virtual zombie. It might've been somebody that you used to know...",
      huntingAdvice: "Thankfully, easily dispatched. Much like zombies in the TV shows and movies, they'll just try to slowly shamble towards you..."
    },
    stinger_swarm: {
      id: "stinger_swarm",
      name: "Stinger Swarm",
      phantasmClass: "breach",
      hp: 120,
      moveHalf: 3,               // 1.5px per turn
      strategy: "chase",
      attackCardId: "black_needle",
      teleportRangeHalf: 4,      // Can TELEPORT (2px range)
      defenseKind: "dodge",      // Dodges with 3 MBL + Swarm (+2 vs MELEE; bypassed by HOMING & counters)
      swarmMeleeDodgeBonus: 2,
      airborne: false,
      stats: { tgh: 3, mbl: 3, tac: 3 },
      description: "It's a swarm of angry, shadowy bees!? I guess we never did get over that horrible buzzing sound...",
      huntingAdvice: "Naturally, a cloud of very small individual targets can be a little tough to hit, but they all share a health pool."
    },
    black_racer: {
      id: "black_racer",
      name: "Black Racer",
      phantasmClass: "detect",
      hp: 180,
      moveHalf: 3,               // 1.5px per turn
      strategy: "chase",
      attackCardId: "whip_strike",
      lungeRangeHalf: 4,         // Can LUNGE (2px range)
      defenseKind: "counter_deflect", // Counters MELEE (Whip Strike Guard 3 TAC) & Deflects SHOT (+2 Calculation!)
      calcDeflectBonus: 2,
      airborne: false,
      stats: { tgh: 3, mbl: 3, tac: 3 },
      description: "A black serpent with a sinister gaze. Snakes are one of mankind's oldest and deepest fears for a reason...",
      huntingAdvice: "It's skilled at swatting away projectiles as it approaches. Let it get close and crush it with something heavy!"
    },
    rogue_guardian: {
      id: "rogue_guardian",
      name: "Rogue Guardian",
      phantasmClass: "secure",
      hp: 240,
      moveHalf: 6,               // 3px per turn
      strategy: "chase",
      attackCardId: "claw_grapple",
      secondaryCardId: "grav_eruption",
      lungeRangeHalf: 4,         // Can LUNGE (2px range)
      defenseKind: "grav_block", // When HP < 150, uses Grav Eruption as BLOCK (3 STR -> 50 HP barrier, erupts next turn!)
      gravThresholdHp: 150,
      gravBarrierHp: 50,
      gravRangeHalf: 4,          // 2px pull & AOE blast radius
      airborne: false,
      stats: { tgh: 3, mbl: 3, tac: 3 },
      description: "One of our Guardian programs turned against us, but how?!",
      huntingAdvice: "Get away from it when it enters it's defensive mode! It's about to explode!"
    }
  };

  function normalizePhantasmTypeId(id) {
    if (id === "ghost_wing") return "night_watcher";
    return PHANTASM_CATALOG[id] ? id : "night_watcher";
  }

  function isPhantasmCatalogId(id) {
    return Boolean(id && (id === "ghost_wing" || PHANTASM_CATALOG[id]));
  }

  // Exact Probability (PRB) chart for 1d8 defender reaction rolls (-4 to +4)
  const PRB_CHART = {
    "-4": { safeMin: 7, reroll: null },
    "-3": { safeMin: 7, reroll: 6 },
    "-2": { safeMin: 6, reroll: null },
    "-1": { safeMin: 6, reroll: 5 },
    "0":  { safeMin: 5, reroll: null },
    "1":  { safeMin: 5, reroll: 4 },
    "2":  { safeMin: 4, reroll: null },
    "3":  { safeMin: 4, reroll: 3 },
    "4":  { safeMin: 3, reroll: null }
  };

  function formatPrb(prb, calc = null) {
    if (calc && calc.prbMode) return "PRB=???";
    if (prb === 0) return "PRB=0";
    return prb > 0 ? `PRB+${prb}` : `PRB${prb}`;
  }

  function prbRuleText(prb, calc = null) {
    if (calc && calc.prbMode) return "Outcome: ???";
    const clamped = Math.max(-4, Math.min(4, prb));
    const entry = PRB_CHART[String(clamped)];
    const safeStr = `Safe: ${entry.safeMin}-8`;
    return entry.reroll !== null ? `${safeStr} · Reroll ${entry.reroll}` : `${safeStr} · No Reroll`;
  }

  function counterStyleAdvantage(defStyle, atkStyle) {
    if (!defStyle) return 0;
    // FEEBLE: inferior melee type — any standard counter gets +1, CRUSH gets +2 against it!
    if (atkStyle === "FEEBLE") {
      if (defStyle === "CRUSH") return 2;
      if (defStyle === "FEEBLE") return 0;
      return 1;
    }
    if (defStyle === "FEEBLE") {
      return atkStyle === "CRUSH" ? -2 : -1;
    }
    if (defStyle === "CRUSH") {
      return atkStyle === "CRUSH" ? 0 : 2;
    }
    if (!atkStyle || defStyle === atkStyle) return 0;
    if (
      (defStyle === "CATCH" && atkStyle === "GUARD") ||
      (defStyle === "GUARD" && atkStyle === "RAPID") ||
      (defStyle === "RAPID" && atkStyle === "CATCH")
    ) {
      return 2;
    }
    return -2;
  }

  function getEffectiveReactionKind(defCard, pa, copyKind = null, reactMode = null) {
    if (!defCard) return null;
    if (copyKind === "shot_only") return null;
    if (defCard.id === "solar_palm") {
      if (reactMode === "palm_block") return "BLOCK";
    }
    if (defCard.blockVsShot && pa && pa.isShot) {
      return copyKind === "melee_only" ? null : "BLOCK";
    }
    return defCard.reactionKind || null;
  }

  function effectiveStat(entity, statKey) {
    const base = entity.stats[statKey] || 1;
    if (statKey === "mbl" && entity.mblPenalty > 0) {
      return Math.max(1, base - entity.mblPenalty);
    }
    return base;
  }

  function calcAbyssDamage(entity) {
    const tgh = effectiveStat(entity, "tgh");
    return TGH_ABYSS_DMG[tgh] || (90 + 45 * Math.max(0, tgh - 1));
  }

  function isOnTileType(entity, type) {
    return tileAt(entity.row, entity.col) === type;
  }

  function effectiveDefenseBuff(entity) {
    return entity && entity.defenseBuff ? entity.defenseBuff : 0;
  }

  function setUnitDefenseBuff(entity, amount, type = "temp_block") {
    if (!entity) return;
    entity.defenseBuff = Math.max(0, Math.round(amount || 0));
    entity.defenseBuffType = entity.defenseBuff > 0 ? type : null;
  }

  function breakTempBlockIfAny(entity, reason = "abandoned defensive stance") {
    if (!entity || entity.defenseBuff <= 0 || entity.defenseBuffType !== "temp_block") return false;
    const lost = entity.defenseBuff;
    entity.defenseBuff = 0;
    entity.defenseBuffType = null;
    pushLog(`${entity.name}'s Temp Block (${lost} DEF) vanished (${reason})!`);
    return true;
  }

  function isEntityRooted(entity) {
    return Boolean(entity && entity.siegeState === "active");
  }

  function siegeRangeBonusHalf(entity) {
    return (entity && entity.siegeState === "active") ? 4 : 0;
  }

  function cancelSiegeModeOnMove(entity, reason = "moved") {
    if (!entity || !entity.siegeState) return false;
    const wasSetup = entity.siegeState === "setup";
    entity.siegeState = null;
    if (entity.defenseBuffType === "siege_barrier") {
      entity.defenseBuff = 0;
      entity.defenseBuffType = null;
    }
    pushLog(
      wasSetup
        ? `${entity.name} ${reason} — Siege Mode setup cancelled!`
        : `${entity.name} ${reason} — Siege Mode ended!`
    );
    return true;
  }

  function isScoutDroneObject(obj) {
    return Boolean(obj && obj.kind === "scout_drone");
  }

  function getUnitScoutDrone(ownerId) {
    if (!ownerId || !state || !Array.isArray(state.objects)) return null;
    for (let i = 0; i < state.objects.length; i++) {
      const o = state.objects[i];
      if (o.kind === "scout_drone" && o.ownerId === ownerId) return o;
    }
    return null;
  }

  function getScoutDroneAt(row, col, ignoreId = null) {
    if (!state || !Array.isArray(state.objects)) return null;
    for (let i = 0; i < state.objects.length; i++) {
      const o = state.objects[i];
      if (o.kind === "scout_drone" && o.id !== ignoreId && o.row === row && o.col === col) return o;
    }
    return null;
  }

  function clearDroneHuntLock(drone, reason = "") {
    if (!drone || !drone.lockedTargetId) return;
    const tgt = getCombatUnitById(drone.lockedTargetId);
    drone.lockedTargetId = null;
    if (tgt && tgt.hunted && tgt.huntedSource === "drone" && tgt.huntedBy === drone.ownerId) {
      tgt.hunted = false;
      tgt.huntedBy = null;
      tgt.huntedAppliedTurn = 0;
      tgt.huntedSource = null;
      if (reason) pushLog(`${drone.name} lost HUNT lock on ${tgt.name} (${reason}).`);
    }
  }

  function isDroneLockTargetInRange(drone, target) {
    if (!drone || !target) return false;
    if (drone.airborne) return true; // Battlefield-wide lock while Airborne!
    return calcGridDistHalf(drone.row, drone.col, target.row, target.col) <= 6; // 3px scan radius while Low Hovering
  }

  function syncDroneHuntLocks() {
    if (!state || !Array.isArray(state.objects)) return;
    state.objects.forEach((o) => {
      if (o.kind !== "scout_drone" || !o.lockedTargetId) return;
      const tgt = getCombatUnitById(o.lockedTargetId);
      if (!tgt || tgt.hp <= 0) {
        clearDroneHuntLock(o, "");
        return;
      }
      if (!isDroneLockTargetInRange(o, tgt)) {
        clearDroneHuntLock(o, "out of 3px Low-Hover scan range");
      }
    });
  }

  function getScoutDronePlacementTiles(user) {
    if (!user || getUnitScoutDrone(user.id)) return [];
    const out = [];
    for (let dr = -1; dr <= 1; dr++) {
      for (let dc = -1; dc <= 1; dc++) {
        if (dr === 0 && dc === 0) continue;
        const nr = user.row + dr, nc = user.col + dc;
        if (!canCreateTileStoneOn(nr, nc)) continue;
        if (isMassiveAt(nr, nc)) continue;
        if (getScoutDroneAt(nr, nc)) continue;
        out.push({ row: nr, col: nc });
      }
    }
    return out;
  }

  function getScoutDroneRepositionTiles(drone) {
    if (!drone) return [];
    const out = [];
    for (let r = 0; r < GRID_SIZE; r++) {
      for (let c = 0; c < GRID_SIZE; c++) {
        if (r === drone.row && c === drone.col) continue;
        const d = calcGridDistHalf(drone.row, drone.col, r, c);
        if (d > 4) continue; // up to 2px in any direction
        if (getScoutDroneAt(r, c, drone.id)) continue;
        if (!drone.airborne && isMassiveAt(r, c, drone.id)) continue;
        out.push({ row: r, col: c });
      }
    }
    return out;
  }

  function calcTileStoneHp(user, targetOnMetal = false) {
    const card = BATTLE_CARDS.tile_stone;
    const base = card.baseHp + card.perStat * effectiveStat(user, "tgh");
    const bonus = (isOnTileType(user, "metal") || targetOnMetal) ? card.reinforcedBonusHp : 0;
    return base + bonus;
  }

  function calcGridDistHalf(r1, c1, r2, c2) {
    const dr = Math.abs(r1 - r2);
    const dc = Math.abs(c1 - c2);
    const diag = Math.min(dr, dc);
    const straight = Math.max(dr, dc) - diag;
    return diag * 3 + straight * 2;
  }

  function getShotRangePenalty(atkCard, attacker, defender, isShot) {
    if (!isShot) return { defBonus: 0, label: "" };
    const distHalf = calcGridDistHalf(attacker.row, attacker.col, defender.row, defender.col);
    if (atkCard.shotClosePenaltyMaxHalf !== undefined && distHalf <= atkCard.shotClosePenaltyMaxHalf) {
      return { defBonus: 2, label: `Close Range (${formatMp(distHalf)}px: +2 Def PRB)` };
    }
    if (atkCard.shotFarPenaltyMinHalf !== undefined && distHalf > atkCard.shotFarPenaltyMinHalf) {
      return { defBonus: 2, label: `Long Range (${formatMp(distHalf)}px: +2 Def PRB)` };
    }
    return { defBonus: 0, label: "" };
  }

  function isReactionCardUsableAgainstAttack(defCard, pa, copyKind = null, reactMode = null) {
    if (!defCard || !pa) return false;
    const d = state.units[pa.defenderId];
    const siegeBonus = siegeRangeBonusHalf(d);
    const canCloseCounterShot = (a) => Boolean(a && d && calcGridDistHalf(a.row, a.col, d.row, d.col) <= siegeBonus);
    if (defCard.id === "solar_palm") {
      if (reactMode === "palm_block") return Boolean(d && getSolarPalmBlockPlans(pa, d).length > 0);
      if (reactMode === "counter") {
        if (!pa.isShot) return true;
        return canCloseCounterShot(getCombatUnitById(pa.attackerId));
      }
      // General check (e.g., Quick Draw / Recall eligibility): usable if Counter (or Stop Stone) or Pull Cover is available!
      const canCounter = !pa.isShot || canCloseCounterShot(getCombatUnitById(pa.attackerId));
      return canCounter || Boolean(d && getSolarPalmBlockPlans(pa, d).length > 0);
    }
    const effKind = getEffectiveReactionKind(defCard, pa, copyKind, reactMode);
    if (!effKind) return false;
    if (defCard.id === "tile_stone") {
      return Boolean(d && getTileStoneReactionPlan(pa, d).usable);
    }
    if (effKind === "DODGE" || effKind === "BLOCK") return true;
    if (effKind === "COUNTER") {
      if (pa.isStoneSlam) return Boolean(defCard.canPush);
      if (!pa.isShot) return true;
      // Against SHOT attacks: requires DEFLECT tag, OR attacker within close counter range (0px normally, 2px in Siege Mode!)
      if (defCard.deflect) return true;
      return canCloseCounterShot(getCombatUnitById(pa.attackerId));
    }
    return false;
  }

  function isTargetHunted(unit) {
    return Boolean(unit && unit.hunted);
  }

  // Compute defender's PRB for ANY Reaction card:
  // COUNTER/DEFLECT -> Defender TAC + Style triangle (±2/0 vs Melee, +2 CRUSH vs non-CRUSH, 0 vs Shot, -2 vs HEAVY Shot) (+2 Training Mat) (+2 Shot range penalty)
  // DODGE           -> Defender MBL (+2 Fog Space) (+2 Shot range penalty)
  // BLOCK           -> Defender STR (+2 Reinforced Tile) (+2 Shot range penalty)
  // Special Overrides (PRB=???):
  //   - CRUSH attack vs non-CRUSH COUNTER -> prbMode="auto_fail" (fails on any roll, even 8)
  //   - HOMING / HUNTED Shot vs DODGE     -> prbMode="auto_fail" (fails on any roll, even 8)
  //   - PHASING attack vs BLOCK           -> prbMode="phasing_block" (always succeeds for defender effect, attack still hits HP)
  function computeReactionPrb(attacker, atkCard, defender, defCard, isShot = false, copyKind = null, reactMode = null) {
    const effKind = getEffectiveReactionKind(defCard, { isShot }, copyKind, reactMode) || defCard.reactionKind;
    const atkStatVal = effectiveStat(attacker, atkCard.statKey);
    let defStatKey = "tac";
    let defStatLabel = "TAC";
    let styleAdv = 0;
    let tileBonus = 0;
    let tileBonusLabel = "";
    let heavyPenalty = 0;
    let heavyPenaltyLabel = "";

    if (effKind === "COUNTER") {
      defStatKey = "tac";
      defStatLabel = "TAC";
      styleAdv = isShot ? 0 : counterStyleAdvantage(defCard.counterStyle, atkCard.counterStyle);
      if (isShot && defCard.deflect && atkCard.heavyShot) {
        heavyPenalty = -2;
        heavyPenaltyLabel = "Heavy Shot (-2)";
      }
      if (isOnTileType(defender, "training_mat")) {
        tileBonus = 2;
        tileBonusLabel = "Training Mat (+2)";
      }
    } else if (effKind === "DODGE") {
      defStatKey = "mbl";
      defStatLabel = "MBL";
      if (isOnTileType(defender, "mist")) {
        tileBonus = 2;
        tileBonusLabel = "Fog Space (+2)";
      }
    } else if (effKind === "BLOCK") {
      defStatKey = "tgh";
      defStatLabel = "STR";
      if (isOnTileType(defender, "metal")) {
        tileBonus = 2;
        tileBonusLabel = "Reinforced (+2)";
      }
    }

    const rangePen = getShotRangePenalty(atkCard, attacker, defender, isShot);
    const rangeBonus = rangePen.defBonus;
    const rangeBonusLabel = rangePen.label;

    const defStatVal = effectiveStat(defender, defStatKey);
    const statDiff = defStatVal - atkStatVal;
    const prb = Math.max(-4, Math.min(4, statDiff + styleAdv + tileBonus + rangeBonus + heavyPenalty));

    const huntedShot = Boolean(isShot && isTargetHunted(defender));
    const effHoming = Boolean(atkCard.homing || huntedShot);
    let prbMode = null;
    let prbReason = null;
    if (effKind === "COUNTER" && !isShot && atkCard.counterStyle === "CRUSH" && defCard.counterStyle !== "CRUSH") {
      prbMode = "auto_fail";
      prbReason = "CRUSH";
    } else if (effKind === "DODGE" && effHoming) {
      prbMode = "auto_fail";
      prbReason = (huntedShot && !atkCard.homing) ? "HUNTED" : "HOMING";
    } else if (effKind === "DODGE" && atkCard.aoe) {
      // AOE attacks can ONLY be dodged by moving OUT of the AOE blast radius (or becoming intangible)!
      const aoeHalf = atkCard.aoeRangeHalf || 4;
      const canEscapeAoe = !defCard.stationaryDodge && getCardinalNeighbors(defender.row, defender.col).some((n) =>
        calcGridDistHalf(attacker.row, attacker.col, n.row, n.col) > aoeHalf
      );
      if (!canEscapeAoe) {
        prbMode = "auto_fail";
        prbReason = "AOE";
      }
    } else if (effKind === "BLOCK" && atkCard.phasing) {
      prbMode = "phasing_block";
      prbReason = "PHASING";
    }

    return {
      effKind,
      atkStatVal,
      defStatVal,
      defStatLabel,
      statDiff,
      styleAdv,
      tileBonus,
      tileBonusLabel,
      rangeBonus,
      rangeBonusLabel,
      heavyPenalty,
      heavyPenaltyLabel,
      prb,
      prbMode,
      prbReason,
      rule: PRB_CHART[String(prb)]
    };
  }

  function calcCardDamage(card, user, isShot = false) {
    if (isShot && card.throwable) {
      return Math.max(card.throwMinDmg || 30, (card.throwPerStat || 20) * effectiveStat(user, card.statKey));
    }
    const raw = card.baseDmg + card.perStat * effectiveStat(user, card.statKey);
    return card.minDmg ? Math.max(card.minDmg, raw) : raw;
  }

  function calcBaseBlockPower(card, defender) {
    if (card.fixedBlock !== undefined) return card.fixedBlock;
    return card.baseBlock + card.perStat * effectiveStat(defender, "tgh");
  }

  // Normal pre-emptive defense power (gets flat +50 boost on Reinforced Tile; replaces existing barrier)
  function calcBlockPower(card, defender) {
    const base = calcBaseBlockPower(card, defender);
    return isOnTileType(defender, "metal") ? base + 50 : base;
  }

  // Reaction BLOCK power (Reinforced Tile grants +2 PRB on reaction instead of +50 power; halfDamageBlock halves incoming DMG rounded up)
  function calcReactionBlockPower(card, defender, incomingDmg = 0) {
    if (card && card.halfDamageBlock) return Math.ceil(Math.max(0, incomingDmg) / 2);
    return calcBaseBlockPower(card, defender);
  }

  function handCardId(entry) {
    return typeof entry === "string" ? entry : (entry && entry.id) || null;
  }

  function handCopyKind(entry) {
    return typeof entry === "string" ? null : (entry && entry.copyKind) || null;
  }

  function copyKindLabel(copyKind) {
    if (copyKind === "practice") return "Practice";
    if (copyKind === "illusory") return "Illusory";
    if (copyKind === "melee_only") return "Melee-Only";
    if (copyKind === "shot_only") return "Shot-Only";
    if (copyKind === "test") return "TEST";
    return "";
  }

  function isDerivedTempCopy(copyKind) {
    return Boolean(copyKind && copyKind !== "test");
  }

  function copyTagPillHtml(copyKind) {
    if (copyKind === "illusory") return `<span class="card-tag-pill tag-illusory">ILLUSORY</span>`;
    if (copyKind === "practice") return `<span class="card-tag-pill tag-practice">PRACTICE · REACT ONLY</span>`;
    if (copyKind === "melee_only") return `<span class="card-tag-pill tag-melee-only">MELEE ONLY · VANISHES</span>`;
    if (copyKind === "shot_only") return `<span class="card-tag-pill tag-shot-only">SHOT ONLY · VANISHES</span>`;
    if (copyKind === "test") return `<span class="card-tag-pill tag-test">TEST · VANISHES</span>`;
    return "";
  }

  function getCardUsageType(card) {
    if (!card) return "other";
    if (card.usageTypeOverride) return card.usageTypeOverride;
    if (card.kind === "melee" || card.kind === "shot") return "attack";
    if (card.kind === "movement") return "movement";
    if (card.kind === "defense" || card.id === "tile_stone") return "defense";
    return "other";
  }

  function getCardClassKey(card) {
    return (card && card.cardClass) || "memory";
  }

  function getCardDeckListClasses(card) {
    return ` usage-${getCardUsageType(card)} class-${getCardClassKey(card)}`;
  }

  function cardTagsHtml(card, copyKind = null) {
    const clsKey = getCardClassKey(card);
    const classPill = `<span class="card-tag-pill tag-class-${clsKey}">${clsKey.toUpperCase()}</span>`;
    if (copyKind === "shot_only" && card.kind !== "shot") {
      return `
        <div class="card-tags-row">
          ${classPill}
          <span class="card-tag-pill tag-shot">SHOT</span>
        </div>`;
    }
    if (card.kind === "melee") {
      const pills = [classPill, `<span class="card-tag-pill tag-melee">MELEE</span>`];
      if (card.lungeHalf > 0) pills.push(`<span class="card-tag-pill tag-lunge">LUNGING</span>`);
      if (card.teleportAnywhere || card.teleportByMp || card.teleportRangeHalf) pills.push(`<span class="card-tag-pill tag-teleport">TELEPORT</span>`);
      if (card.aoe) pills.push(`<span class="card-tag-pill tag-aoe">AOE</span>`);
      if (card.crater) pills.push(`<span class="card-tag-pill tag-crater">CRATER</span>`);
      if (card.throwable && copyKind !== "melee_only") pills.push(`<span class="card-tag-pill tag-throw">THROWABLE</span>`);
      if (card.homing) pills.push(`<span class="card-tag-pill tag-homing">HOMING</span>`);
      if (card.phasing) pills.push(`<span class="card-tag-pill tag-phasing">PHASING</span>`);
      if (card.deflect) pills.push(`<span class="card-tag-pill tag-deflect">DEFLECT</span>`);
      if (card.canPull) pills.push(`<span class="card-tag-pill tag-pull">PULL</span>`);
      if (card.canPush) pills.push(`<span class="card-tag-pill tag-push">PUSH</span>`);
      if (card.blockVsShot && copyKind !== "melee_only") pills.push(`<span class="card-tag-pill tag-block">BLOCK</span>`);
      if (card.hasBarrier && copyKind !== "melee_only") pills.push(`<span class="card-tag-pill tag-barrier">BARRIER</span>`);
      if (card.reactionKind === "COUNTER" && card.counterStyle) {
        pills.push(`<span class="card-tag-pill style-${card.counterStyle.toLowerCase()}">COUNTER (${card.counterStyle})</span>`);
      }
      return `<div class="card-tags-row">${pills.join("")}</div>`;
    }
    if (card.kind === "shot") {
      const pills = [classPill, `<span class="card-tag-pill tag-shot">SHOT</span>`];
      if (card.heavyShot) pills.push(`<span class="card-tag-pill tag-heavy">HEAVY</span>`);
      if (card.smartShot) pills.push(`<span class="card-tag-pill tag-smart">SMART</span>`);
      if (card.crater) pills.push(`<span class="card-tag-pill tag-crater">CRATER</span>`);
      if (card.homing) pills.push(`<span class="card-tag-pill tag-homing">HOMING</span>`);
      if (card.phasing) pills.push(`<span class="card-tag-pill tag-phasing">PHASING</span>`);
      if (card.reactionKind === "BLOCK" && copyKind !== "shot_only") pills.push(`<span class="card-tag-pill tag-block">BLOCK</span>`);
      return `<div class="card-tags-row">${pills.join("")}</div>`;
    }
    if (card.id === "quick_step") {
      return `
        <div class="card-tags-row">
          ${classPill}
          <span class="card-tag-pill tag-move">MOVEMENT</span>
          <span class="card-tag-pill tag-dodge">DODGE</span>
        </div>`;
    }
    if (card.id === "quick_draw") {
      return `
        <div class="card-tags-row">
          ${classPill}
          <span class="card-tag-pill tag-utility">UTILITY</span>
          <span class="card-tag-pill tag-instant">INSTANT</span>
        </div>`;
    }
    if (card.id === "card_return") {
      return `
        <div class="card-tags-row">
          ${classPill}
          <span class="card-tag-pill tag-retrieval">RETRIEVAL</span>
          <span class="card-tag-pill tag-disc-count" style="margin-left:0">DECK +3</span>
        </div>`;
    }
    if (card.id === "emergency_recall") {
      return `
        <div class="card-tags-row">
          ${classPill}
          <span class="card-tag-pill tag-retrieval">RETRIEVAL</span>
          <span class="card-tag-pill tag-instant">INSTANT</span>
        </div>`;
    }
    if (card.id === "scout_drone") {
      return `
        <div class="card-tags-row">
          ${classPill}
          <span class="card-tag-pill tag-airborne">AIRBORNE</span>
          <span class="card-tag-pill tag-drone">DRONE</span>
        </div>`;
    }
    if (card.kind === "drone_cmd") {
      return `
        <div class="card-tags-row">
          ${classPill}
          <span class="card-tag-pill tag-drone">DRONE CMD</span>
        </div>`;
    }
    if (card.id === "demon_time") {
      return `
        <div class="card-tags-row">
          ${classPill}
          <span class="card-tag-pill tag-dodge">DODGE</span>
        </div>`;
    }
    if (card.id === "siege_mode") {
      return `
        <div class="card-tags-row">
          ${classPill}
          <span class="card-tag-pill tag-barrier">BARRIER</span>
          <span class="card-tag-pill tag-rooted">ROOTED</span>
        </div>`;
    }
    if (card.kind === "object") {
      return `
        <div class="card-tags-row">
          ${classPill}
          <span class="card-tag-pill tag-object">STRUCTURE</span>
          ${card.massive ? `<span class="card-tag-pill tag-massive">MASSIVE</span>` : ""}
          ${card.reactionKind === "BLOCK" ? `<span class="card-tag-pill tag-block">BLOCK</span>` : ""}
        </div>`;
    }
    return `
      <div class="card-tags-row">
        ${classPill}
        <span class="card-tag-pill tag-block">BLOCK</span>
        ${card.hasBarrier ? `<span class="card-tag-pill tag-barrier">BARRIER</span>` : ""}
      </div>`;
  }

  function getUnitClass(unit) {
    const cid = (unit && unit.classId && PLAYER_CLASSES[unit.classId]) ? unit.classId : "memory";
    return PLAYER_CLASSES[cid];
  }

  function isUnitStatsModifiable(unit) {
    return !isOnline() && Boolean(getUnitClass(unit).modifiable);
  }

  function getUnitCommands(unit) {
    const base = [...(getUnitClass(unit).commands || [])];
    if (unit && getUnitScoutDrone(unit.id)) {
      base.push("drone_lock", "drone_reposition", "drone_altitude");
    }
    return base;
  }

  function isCommandUsed(unit, cardId) {
    return Boolean(unit && unit.usedCommands && unit.usedCommands[cardId] > state.turnNumber);
  }

  function commandCooldownLabel(unit, cardId) {
    if (!unit || !unit.usedCommands) return null;
    const unlockTurn = unit.usedCommands[cardId];
    if (!unlockTurn || unlockTurn <= state.turnNumber) return null;
    return unlockTurn >= state.turnNumber + 2 ? "USED THIS TURN" : "USED LAST TURN";
  }

  function markCommandUsed(unit, cardId) {
    if (!unit.usedCommands || Array.isArray(unit.usedCommands)) unit.usedCommands = {};
    // Locks for the rest of this turn AND through the entire next turn (Action locks Reaction; Reaction locks next Action)
    unit.usedCommands[cardId] = state.turnNumber + 2;
  }

  function pruneExpiredCommands(unit) {
    if (!unit || !unit.usedCommands || Array.isArray(unit.usedCommands)) {
      if (unit) unit.usedCommands = {};
      return;
    }
    Object.keys(unit.usedCommands).forEach((cid) => {
      if (unit.usedCommands[cid] <= state.turnNumber) delete unit.usedCommands[cid];
    });
  }

  function isTestDeckUnit(unit) {
    return Boolean(unit && unit.deckId === "tester" && unit.classId === "tester");
  }

  function getDeckMaxSize(unit) {
    return isTestDeckUnit(unit) ? STARTER_DECKS.tester.length : DECK_MAX_SIZE;
  }

  function getStarterDeckIdForClass(classId, unitId = null) {
    if (classId === "secure") return "secure";
    if (classId === "detect") return "detect";
    if (classId === "breach") return "breach";
    if (classId === "tester" && unitId) {
      try {
        if (state && state.selectedDecks && STARTER_DECKS[state.selectedDecks[unitId]]) {
          return state.selectedDecks[unitId];
        }
      } catch (_) {}
      return "tester";
    }
    return "standard";
  }

  function getStarterDeckCards(deckId) {
    return [...(STARTER_DECKS[deckId] || STARTER_DECKS.standard)];
  }

  function makeEntity(id, name, role, row, col, stats = { tgh: 3, mbl: 3, tac: 3 }, classId = "memory", deckId = null) {
    const cls = PLAYER_CLASSES[classId] || PLAYER_CLASSES.memory;
    const effStats = cls.modifiable ? { ...stats } : { ...cls.stats };
    const maxHp = TGH_MAX_HP[effStats.tgh] || 800;
    const effDeckId = (deckId && STARTER_DECKS[deckId]) ? deckId : getStarterDeckIdForClass(cls.id, id);
    return {
      id,
      name,
      role,
      classId: cls.id,
      deckId: effDeckId,
      row,
      col,
      stats: effStats,
      hp: maxHp,
      maxHp,
      mpHalf: 0,
      defenseBuff: 0,
      defenseBuffType: null, // null | "temp_block" | "barrier" | "siege_barrier"
      demonTime: false,      // Demon Time buff active until start of unit's next turn
      siegeState: null,      // null | "setup" | "active"
      stunned: false,
      hunted: false,         // HUNT debuff (incoming SHOTs become SMART & HOMING)
      huntedBy: null,        // unitId of the hunter who applied HUNT
      huntedAppliedTurn: 0,  // turnNumber when HUNT was applied
      huntedSource: null,    // "knife" | "drone" | null
      lastMoveDir: null,      // { dr, dc } of most recent step into current space (used by Ice Tile slide)
      mblSlowPending: false,
      mblSlowSource: null,    // "Ocean" | "Ice" | null
      mblPenalty: 0,
      mblPenaltySource: null, // "Ocean" | "Ice" | null
      turnStartDlCarryHalf: 0,
      dlCarryHalf: 0,         // .5 carry-over (+1 card downloadable on the next turn)
      dlBudget: 0,            // cards downloadable on current turn
      deck: getStarterDeckCards(effDeckId),
      hand: [],
      usedCommands: {},       // { [cardId]: unlockTurnNumber } — locks for current turn + next turn (Action <-> Reaction)
      stagedDownloads: [], // indices into deck; toggleable until End Turn locks them in
      downloading: [],     // locked-in cardIds arriving at start of next turn
      discard: []
    };
  }

  function tacDownloadRateHalf(entity) {
    return TAC_DL_HALF[effectiveStat(entity, "tac")] || 4;
  }

  function beginTurnDownloadBudget(entity) {
    entity.turnStartDlCarryHalf = entity.dlCarryHalf;
    const totalHalf = entity.turnStartDlCarryHalf + tacDownloadRateHalf(entity);
    entity.dlBudget = Math.floor(totalHalf / 2);
    entity.dlCarryHalf = totalHalf % 2;
  }

  function recomputeCurrentTurnDownloadBudget(entity) {
    const totalHalf = entity.turnStartDlCarryHalf + tacDownloadRateHalf(entity);
    entity.dlBudget = Math.floor(totalHalf / 2);
    entity.dlCarryHalf = totalHalf % 2;
    if (entity.stagedDownloads.length > entity.dlBudget) {
      entity.stagedDownloads = entity.stagedDownloads.slice(0, entity.dlBudget);
    }
  }

  function formatTacRateText(tacRank) {
    const half = TAC_DL_HALF[tacRank] || 4;
    const base = Math.floor(half / 2);
    return half % 2 === 1
      ? `${formatMp(half)}/turn (${base} cards, +1 every other turn)`
      : `${base} card${base === 1 ? "" : "s"}/turn`;
  }

  function entityMpGainHalf(entity) {
    return MBL_MP_GAIN_HALF[effectiveStat(entity, "mbl")] || 4;
  }

  function entityTurnMpCapHalf(entity) {
    return MBL_TURN_SPEND_CAP_HALF[effectiveStat(entity, "mbl")] || 12;
  }

  function remainingTurnMpHalf(entity) {
    const cap = entityTurnMpCapHalf(entity);
    const remCap = Math.max(0, cap - state.mpSpentThisTurnHalf);
    return Math.min(entity.mpHalf, remCap);
  }

  function earnTurnMp(entity) {
    const before = entity.mpHalf;
    entity.mpHalf = Math.min(MAX_MP_HALF, entity.mpHalf + entityMpGainHalf(entity));
    return entity.mpHalf - before;
  }

  function makeDefaultGrid(size = GRID_SIZE) {
    return Array.from({ length: size }, () => Array.from({ length: size }, () => "concrete"));
  }

  function makeDefaultSpawns(size = GRID_SIZE) {
    return {
      p1: { row: Math.max(0, Math.floor(size / 2) - 1), col: 0 },
      p2: { row: Math.min(size - 1, Math.ceil(size / 2)), col: size - 1 }
    };
  }

  function storageKeyForSize(size = GRID_SIZE) {
    return size === 5 ? STORAGE_KEY : `${STORAGE_KEY}_${size}x${size}`;
  }

  // All 20 tiles from the reference sheet (in palette order)
  const TILE_ORDER = [
    "concrete", "earth",
    "cracked",  "ash",
    "void",     "sand",
    "metal",    "glass",
    "cloud",    "coal",
    "ocean",    "lava",
    "ice",      "magnet",
    "thin_ice", "circuit",
    "bounce",   "fan",
    "mist",     "dark",
    "training_mat",
    "cracked_crumbling", "thin_ice_crumbling"
  ];

  const TILE_META = {
    concrete: { label: "Concrete Tile",   short: "Concrete" },
    cracked:  { label: "Cracked Tile",    short: "Cracked" },
    void:     { label: "Void Space",      short: "Void" },
    metal:    { label: "Reinforced Tile", short: "Reinforced" },
    cloud:    { label: "Cloud Space",     short: "Cloud" },
    ocean:    { label: "Ocean Space",     short: "Ocean" },
    ice:      { label: "Ice Tile",        short: "Ice" },
    thin_ice: { label: "Thin Ice Tile",   short: "Thin Ice" },
    bounce:   { label: "Bounce Tile",     short: "Bounce" },
    mist:     { label: "Fog Space",       short: "Fog" },
    earth:    { label: "Earth Tile",      short: "Earth" },
    ash:      { label: "Ash Tile",        short: "Ash" },
    sand:     { label: "Sand Tile",       short: "Sand" },
    glass:    { label: "Glass Tile",      short: "Glass" },
    coal:     { label: "Coal Tile",       short: "Coal" },
    lava:     { label: "Lava Tile",       short: "Lava" },
    magnet:   { label: "Magnet Tile",     short: "Magnet" },
    circuit:  { label: "Circuit Tile",    short: "Circuit" },
    fan:      { label: "Fan Tile",        short: "Fan" },
    dark:     { label: "Dark Tile",       short: "Dark" },
    training_mat: { label: "Training Mat", short: "Train Mat" },
    cracked_crumbling:  { label: "Crumbling Cracked",  short: "Crum. Cracked" },
    thin_ice_crumbling: { label: "Crumbling Thin Ice", short: "Crum. Thin Ice" },
    half:     { label: "Half Space",      short: "Half (+0.5)" }
  };

  const TILE_DESCRIPTIONS = {
    concrete: "When destroyed, becomes a Cracked Tile.",
    cracked:  "If a player starts their turn on this tile, it begins crumbling and becomes a Void Space after 2 rounds.",
    void:     "Walkable, but ending your turn here deals Abyss damage (90 at 1 STR, +45 per additional STR). Only moving and downloading are allowed while standing on a Void Space. Tile Stones cannot be created here — pushing one into a Void Space fills and transforms it into the tile type the stone mimics!",
    metal:    "While standing on a Reinforced Tile: BLOCK reactions gain +2 PRB; pre-emptive defense gains +50 Defense Power (replaces existing barrier); placing a Tile Stone from or onto here grants +100 HP.",
    cloud:    "Structures (like Tile Stone) cannot be created here. If pushed or pulled onto a Cloud Space, they fall through and vanish!",
    ocean:    "MBL -1 on turn start.",
    ice:      "MBL -1 on turn start. End turn here and slide over 1 space!",
    thin_ice: "End turn here and slide over 1 space! If a player starts their turn on this tile, it begins crumbling and becomes an Ocean Space after 2 rounds.",
    bounce:   "To be announced.",
    mist:     "While standing in a Fog Space: DODGE reactions gain +2 PRB. Using a Movement card as a normal action creates an Illusory Copy in Hand (lasts until used; vanishes instead of going to Discard). Structures standing here become INTANGIBLE (semi-transparent; lose MASSIVE, don't obstruct movement, attacks, or LOS, but can still be PUSHED/PULLED with Solar Palm).",
    earth:    "To be announced.",
    ash:      "To be announced.",
    sand:     "To be announced.",
    glass:    "To be announced.",
    coal:     "To be announced.",
    lava:     "Take 30 damage when stepping onto a Lava Tile, and when starting your turn on one.",
    magnet:   "Pulls any unit that ends their turn cardinally adjacent into this space (choose which if adjacent to multiple; ignored if already on a Magnet Tile).",
    circuit:  "To be announced.",
    fan:      "To be announced.",
    dark:     "To be announced.",
    training_mat: "While standing on a Training Mat: COUNTER reactions gain +2 PRB. If a COUNTER reaction fails here, gain a temporary Practice Copy in Hand (Reaction-only; vanishes on use).",
    cracked_crumbling:  "[Test] Places a Cracked Tile already crumbling (2R → Void Space).",
    thin_ice_crumbling: "[Test] Places a Thin Ice Tile already crumbling (2R → Ocean Space).",
    half:     "Non-standable spacer showing that moving diagonally across it costs an extra +0.5 MP (+0.5px)."
  };

  function loadPersistedBattlefield(size = GRID_SIZE) {
    const fallback = {
      grid: makeDefaultGrid(size),
      spawns: makeDefaultSpawns(size),
      baseObjects: []
    };
    try {
      const raw = window.localStorage.getItem(storageKeyForSize(size));
      if (!raw) return fallback;
      const parsed = JSON.parse(raw);
      const validGrid = Array.isArray(parsed.grid) && parsed.grid.length === size &&
        parsed.grid.every((row) => Array.isArray(row) && row.length === size && row.every((k) => Boolean(TILE_META[k]) && k !== "half"));
      const validSpawn = (s) => s && Number.isInteger(s.row) && Number.isInteger(s.col) && s.row >= 0 && s.row < size && s.col >= 0 && s.col < size;
      const grid = validGrid ? parsed.grid.map((r) => [...r]) : fallback.grid;
      const seenObj = new Set();
      const baseObjects = [];
      if (Array.isArray(parsed.baseObjects)) {
        parsed.baseObjects.forEach((o) => {
          if (!o || o.kind !== "tile_stone") return;
          if (!Number.isInteger(o.row) || !Number.isInteger(o.col) || o.row < 0 || o.row >= size || o.col < 0 || o.col >= size) return;
          const k = `${o.row},${o.col}`;
          if (seenObj.has(k)) return;
          const rawCell = grid[o.row][o.col];
          const actualCell = rawCell === "cracked_crumbling" ? "cracked" : rawCell === "thin_ice_crumbling" ? "thin_ice" : rawCell;
          if (actualCell === "void" || actualCell === "cloud") return;
          seenObj.add(k);
          const mimicTile = (o.mimicTile && TILE_META[o.mimicTile] && o.mimicTile !== "half" && o.mimicTile !== "void" && o.mimicTile !== "cloud")
            ? o.mimicTile
            : actualCell;
          const reinforcedBonus = mimicTile === "metal" || actualCell === "metal";
          const hp = Number.isFinite(o.hp) && o.hp > 0 ? Math.round(o.hp) : (200 + (reinforcedBonus ? 100 : 0));
          baseObjects.push({ kind: "tile_stone", row: o.row, col: o.col, mimicTile, reinforcedBonus, hp });
        });
      }
      return {
        grid,
        spawns: (parsed.spawns && validSpawn(parsed.spawns.p1) && validSpawn(parsed.spawns.p2))
          ? { p1: { row: parsed.spawns.p1.row, col: parsed.spawns.p1.col }, p2: { row: parsed.spawns.p2.row, col: parsed.spawns.p2.col } }
          : fallback.spawns,
        baseObjects
      };
    } catch (e) {
      return fallback;
    }
  }

  function savePersistedBattlefield() {
    try {
      window.localStorage.setItem(storageKeyForSize(GRID_SIZE), JSON.stringify({
        grid: state.baseGrid,
        spawns: state.spawns,
        baseObjects: state.baseObjects
      }));
    } catch (e) {
      // ignore storage quota/privacy restrictions
    }
  }

  const initialSaved = loadPersistedBattlefield(GRID_SIZE);

  const CELL = 48;
  const HALF_DIAM = 24;
  const OCT_CUT = 12;
  const CELL_C = (CELL - 1) / 2; // 23.5
  const LAVA_FRAMES = 24;
  const COAL_FRAMES = 10;
  const CIRCUIT_FRAMES = 20;
  const MAGNET_FRAMES = 32;
  const OCEAN_FRAMES = 28;
  const MIST_FRAMES = 24;
  const FAN_FRAMES = 16;
  const DARK_FRAMES = 32;
  const CLOUD_FRAMES = 48;
  const SAND_FRAMES = 32;
  const EARTH_FRAMES = 24;

  const BOARD_PAD = 24;
  const HALF_OVERHANG = HALF_DIAM / 2;
  const NATIVE_BOARD_W = VIEW_GRID_SIZE * CELL + HALF_DIAM;
  const NATIVE_BOARD_H = VIEW_GRID_SIZE * CELL + HALF_DIAM;
  const ORIGIN_X = BOARD_PAD + HALF_OVERHANG;
  const ORIGIN_Y = BOARD_PAD + HALF_OVERHANG;
  const LOGICAL_W = NATIVE_BOARD_W + BOARD_PAD * 2;
  const LOGICAL_H = NATIVE_BOARD_H + BOARD_PAD * 2;

  const state = {
    battlefieldName: "The Battlefield",
    baseGrid: initialSaved.grid.map((row) => [...row]),
    grid: initialSaved.grid.map((row) => [...row]),
    baseObjects: initialSaved.baseObjects.map((o) => ({ ...o })),
    spawns: {
      p1: { ...initialSaved.spawns.p1 },
      p2: { ...initialSaved.spawns.p2 }
    },
    crumbleTimers: new Map(), // "r,c" -> { row, col, roundsLeft, target, source }
    roundCount: 0,
    turnNumber: 1,
    activeSide: "p1", // "p1" | "p2"
    winnerId: null,
    busy: false,
    modalMode: null, // null | "deck" | "hand" | "discard" | "quick_draw" | "card_return" | "emergency_recall"
    quickDrawHandIndex: null,
    quickDrawCommandId: null,
    quickDrawFromRecall: null, // { source, discardIdx } when Quick Draw is played via Emergency Recall
    retrievalSource: null, // { mode: "hand", handIdx } | { mode: "command", commandId } | { mode: "quick_draw", qdHandIdx, qdCommandId, deckIdx }
    returnSelectedIndices: [],
    statsEditorUnitId: null, // null | "p1" | "p2"
    mapEditorOpen: false,
    editorBrush: "concrete",
    isPainting: false,
    objectPlacerOpen: false,
    objectBrush: "tile_stone",
    spawnEditMode: null, // null | "select_tile" (Entity Placer active)
    spawnEditUnitId: "p1", // "p1" | "p2"
    objectPusherOpen: false,
    objectPusherTarget: null, // null | { kind: "object"|"unit", id: string }
    objectPusherChoices: null, // null | [{ kind, id, label, row, col }, ...] when multiple targets share a space
    customStats: {
      p1: { tgh: 3, mbl: 3, tac: 3 },
      p2: { tgh: 3, mbl: 3, tac: 3 }
    },
    selectedClasses: {
      p1: "memory",
      p2: "memory"
    },
    selectedDecks: {
      p1: "standard",
      p2: "standard"
    },
    mpSpentThisTurnHalf: 0,
    quickStepActive: false,
    quickStepHandIndex: null,
    quickStepCommandId: null,
    quickStepDeckIndex: null,
    quickStepQuickDrawHandIndex: null,
    quickStepQuickDrawCommandId: null,
    quickStepRecallInfo: null, // { source, discardIdx, qdDeckIdx } when Quick Step is launched via Emergency Recall
    palmApproach: null,        // { sourceInfo, fromLabel, toLabel, distStr } when choosing Lunge vs Pull for Solar Palm
    actionConfirm: null,       // { kind: "command"|"hand", cardId?, handIdx? } secondary confirmation screen from Actions nametags
    attackTargetChoice: null,  // { cardId, src, enemyInfo, objTargets } disambiguation modal if a single clicked tile has >1 action
    attackTargetSelect: null,  // { cardId, src, usedCopyKind, enemyInfo, objTargets, tiles: Map<key, {row,col,enemy,objs}> } on-board target picker
    pushChoice: null,          // { pushKind: "unit"|"tile_stone", pusherId, targetId, stoneId, options: [{row,col}...] }
    tileStonePlaceActive: false,
    tileStonePlaceSrc: null,   // { kind: "hand"|"quick_draw"|"recall", ... }
    dronePlaceActive: false,
    dronePlaceSrc: null,       // { kind: "hand"|"quick_draw"|"recall", ... }
    droneRepositionActive: false,
    gameMode: "pvp",           // "pvp" | "pve" (PvE against AI Phantasms)
    basePhantasms: [],         // saved Phantasm spawn blueprints for PvE Reset Battlefield
    pveAiQueue: null,          // pending Phantasm object IDs acting during Phantasm Turn
    pveAiPaused: false,        // paused while Player 1 resolves a Reaction to a Phantasm attack
    objects: [],               // Battlefield objects (Tile Stones, Scout Drones & Phantasms)
    objectAnim: null,          // { objId, path, segIdx, progress, speed, onDone }
    objSeq: 0,
    shotBeam: null,            // { _id, fromRow, fromCol, toRow, toCol, color, framesLeft, maxFrames }
    hasAttackedThisTurn: false, // locks normal Brace for Impact once an attack card is used this turn
    hasBracedThisTurn: false,   // locks Actions after pre-emptive Brace so player can still queue Downloads before End Turn
    pendingAttack: null,
    units: {
      p1: makeEntity("p1", "Player 1", "P1", initialSaved.spawns.p1.row, initialSaved.spawns.p1.col, { tgh: 3, mbl: 3, tac: 3 }, "memory", "standard"),
      p2: makeEntity("p2", "Player 2", "P2", initialSaved.spawns.p2.row, initialSaved.spawns.p2.col, { tgh: 3, mbl: 3, tac: 3 }, "memory", "standard")
    },
    hoveredTile: null,
    inspectedTile: { row: 1, col: 0 },
    touchPendingMove: null, // { row, col } for 2-tap move confirmation on touch devices only
    touchEntityTooltipId: null, // unitId toggled open via tap on touch devices
    mobileSpacePopup: null, // { row, col } currently shown in mobile single-tap space readout popup
    reachable: new Map(),
    activePathAnim: null,
    magnetBeam: null,
    magnetChoice: null, // { unitId, options: [{row,col}...], onComplete }
    hitFx: null, // { row, col, dmg, cardName, framesLeft, maxFrames }
    showCoords: false,
    showReachable: true,
    animate: true,
    viewMode: "se",   // "2d" | "side" | "se" (default: SE Corner Ortho!)
    projMode: "ortho", // "ortho" | "persp"
    appMode: "menu",   // "menu" | "sandbox" | "online" | "tutorial"
    modeConfirm: null, // null | "gauntlet" | "sandbox" | "online" | "tutorial"
    tutorial: null,    // null | { step, forceRoll, aiBusy, finished }
    sandboxTour: null, // null | { step }
    camRow: 2,        // current smooth camera center row (locked to 2 on 5×5; 1 on 3×3 hub; pans on 7×7/9×9)
    camCol: 2,        // current smooth camera center col
    camTargetRow: 2,
    camTargetCol: 2,
    tick: 0,
    log: [],
    timers: [],
    fxSeq: 0,
    clashSeq: 0,
    shotSeq: 0
  };

  // ---------------------------------------------------------------------------
  // Online Multiplayer State (PeerJS / WebRTC — Host-Authoritative)
  // Camera & display settings (viewMode, projMode, showCoords, animate) stay
  // 100% local per player so P2 can customize their view independently!
  // ---------------------------------------------------------------------------
  const PEER_PREFIX = "plh-battle-v1-";
  const BUILD_VERSION = "v112";
  const PLAYER_NAME_KEY = "project_last_hope_player_name_v1";
  const TUTORIAL_VISITED_KEY = "plh_tutorial_visited_v1";
  const SANDBOX_TOUR_SEEN_KEY = "plh_sandbox_tour_seen_v1";
  const PALETTE_UNLOCKED_KEY = "plh_palette_unlocked_v1";
  const P1_PALETTE_KEY = "plh_p1_palette_v1";
  const PALETTE_CYCLE = ["cyan", "red", "green"];
  const PALETTE_LABELS = { cyan: "Blue", red: "Red", green: "Green" };

  const HUB_MODES = {
    "1,0": {
      key: "gauntlet",
      row: 1,
      col: 0,
      coord: "B1",
      tile: "coal",
      title: "Gauntlet Mode",
      shortLabel: "GAUNTLET",
      subtitle: "Endless PvE Survival vs. Phantasms",
      question: "Challenge the Gauntlet?",
      desc: "Face escalating waves of randomized battlefields and Phantasm encounters! Your Deck refreshes between waves, your HP carries over (+100 HP heal per cleared wave), and each Class tracks its own Best Wave & Time.",
      detail: "Coming in the next update! Complete How to Play and practice in Sandbox Mode to prepare your classes.",
      cta: "Coming Next Update",
      comingSoon: true
    },
    "0,1": {
      key: "sandbox",
      row: 0,
      col: 1,
      coord: "A2",
      tile: "sand",
      title: "Sandbox Mode",
      shortLabel: "SANDBOX",
      subtitle: "Full Battlefield & Admin Testing Suite",
      question: "Enter Sandbox Mode?",
      desc: "Experiment freely with all 21 tile types, Tile Stones, Phantasms, 5×5 / 7×7 / 9×9 arenas, PvE AI testing, and custom TESTER stats & decks using the Admin Console.",
      detail: "Includes a quick guided tour of the Admin Console tools and a button to return to the Main Menu anytime.",
      cta: "Enter Sandbox",
      comingSoon: false
    },
    "1,2": {
      key: "online",
      row: 1,
      col: 2,
      coord: "B3",
      tile: "dark",
      title: "Online Duel",
      shortLabel: "ONLINE DUEL",
      subtitle: "Peer-to-Peer 1v1 Match vs. a Friend",
      question: "Start an Online Duel?",
      desc: "Host a room or join a friend's room code for a live 1v1 tactical duel with pre-battle Class selection, selectable battlefield sizes, live chat, and mutual rematch/restart.",
      detail: "Opens the Online Match lobby immediately. You can return to the Main Menu anytime.",
      cta: "Open Online Lobby",
      comingSoon: false
    },
    "2,1": {
      key: "tutorial",
      row: 2,
      col: 1,
      coord: "C2",
      tile: "training_mat",
      title: "How to Play",
      shortLabel: "HOW TO PLAY",
      subtitle: "Interactive Guided Battle Tutorial",
      question: "Enter How to Play?",
      desc: "Play a quick, scripted match against a Training AI covering Space Inspection, Movement Points, Downloading Cards, Commands vs. Hand Cards, and 1d8 Clash Reactions.",
      detail: "Includes a Skip Tutorial button anytime. Visiting How to Play unlocks all other game modes on the Main Menu!",
      cta: "Start Tutorial",
      comingSoon: false
    }
  };

  function hasVisitedTutorial() {
    try { return localStorage.getItem(TUTORIAL_VISITED_KEY) === "1"; } catch (_) { return false; }
  }
  function markTutorialVisited() {
    try { localStorage.setItem(TUTORIAL_VISITED_KEY, "1"); } catch (_) {}
  }
  function hasSeenSandboxTour() {
    try { return localStorage.getItem(SANDBOX_TOUR_SEEN_KEY) === "1"; } catch (_) { return false; }
  }
  function markSandboxTourSeen() {
    try { localStorage.setItem(SANDBOX_TOUR_SEEN_KEY, "1"); } catch (_) {}
  }
  function hasUnlockedPaletteSwap() {
    try { return localStorage.getItem(PALETTE_UNLOCKED_KEY) === "1"; } catch (_) { return false; }
  }
  function unlockPaletteSwap() {
    try { localStorage.setItem(PALETTE_UNLOCKED_KEY, "1"); } catch (_) {}
  }
  function loadSavedP1Palette() {
    try {
      const saved = localStorage.getItem(P1_PALETTE_KEY);
      if (saved && PALETTE_CYCLE.includes(saved)) return saved;
    } catch (_) {}
    return "cyan";
  }
  function saveP1Palette(pk) {
    try { localStorage.setItem(P1_PALETTE_KEY, pk); } catch (_) {}
  }
  const isMenuMode = () => state.appMode === "menu";
  const isSandboxMode = () => state.appMode === "sandbox";
  const isTutorialMode = () => state.appMode === "tutorial";
  const isOnlineAppMode = () => state.appMode === "online";
  function getHubModeAt(row, col) {
    return HUB_MODES[tileKey(row, col)] || null;
  }
  function isHubModeLocked(modeObj) {
    return Boolean(modeObj && modeObj.key !== "tutorial" && !hasVisitedTutorial());
  }

  // Tutorial interaction lock helpers (single source of truth across HUD, modals & board)
  function tutPart() {
    return (isTutorialMode() && state.tutorial) ? state.tutorial.part : 99;
  }
  function tutCanInspectBoard() {
    if (!isTutorialMode() || !state.tutorial) return true;
    if (state.tutorial.wrongMovePopup || state.tutorial.waitingDeckAuto) return false;
    const p = state.tutorial.part;
    return (p >= 2 && p <= 16) || p >= 21;
  }
  function tutCanMove() {
    if (!isTutorialMode() || !state.tutorial) return true;
    if (state.tutorial.wrongMovePopup || state.tutorial.waitingDeckAuto) return false;
    return state.tutorial.part === 4.5 || state.tutorial.part >= 21;
  }
  function tutShowWalkable() {
    if (!isTutorialMode() || !state.tutorial) return true;
    const p = state.tutorial.part;
    return p === 4 || p === 4.5 || p >= 21;
  }
  function tutCanClickDeck() {
    if (!isTutorialMode() || !state.tutorial) return true;
    return state.tutorial.part === 10 || state.tutorial.part >= 21;
  }
  function tutCanClickActions() {
    if (!isTutorialMode() || !state.tutorial) return true;
    return state.tutorial.part >= 21;
  }
  function tutCanClickDiscard() {
    if (!isTutorialMode() || !state.tutorial) return true;
    return state.tutorial.part >= 21;
  }
  function tutCanClickEndTurn() {
    if (!isTutorialMode() || !state.tutorial) return true;
    const p = state.tutorial.part;
    if (p === 5) return true; // Trick step! Triggers Part 6 instead of ending turn
    if (p === 10) return state.units.p1 && state.units.p1.stagedDownloads.length > 0;
    return p >= 21;
  }
  function tutCanCloseCardModal() {
    if (!isTutorialMode() || !state.tutorial) return true;
    const p = state.tutorial.part;
    if (p === 9 || p === 18) return false;
    return true;
  }
  function tutReactionLockMode() {
    if (!isTutorialMode() || !state.tutorial) return null;
    const p = state.tutorial.part;
    if (p >= 13 && p <= 15) return "all";
    if (p === 16) return "only_brace";
    return null;
  }

  function loadSavedPlayerName() {
    try { return (localStorage.getItem(PLAYER_NAME_KEY) || "").trim().slice(0, 18); } catch (_) { return ""; }
  }

  function sanitizePlayerName(raw, fallback) {
    const clean = String(raw || "").replace(/[<>]/g, "").replace(/\s+/g, " ").trim().slice(0, 18);
    return clean || fallback;
  }

  const net = {
    mode: "local",       // "local" | "host" | "guest"
    localSide: null,     // null | "p1" | "p2" (NEVER mutated during remote action execution!)
    actingAsSide: null,  // temporary "p2" while Host executes a validated Guest action
    status: "offline",   // "offline" | "connecting" | "waiting" | "connected" | "error"
    roomCode: "",
    peer: null,
    conn: null,
    errorMsg: "",
    matchStarted: false,
    firstTurnSide: "p1",
    hostSelectedSize: 5,
    modalOpen: false,
    chatOpen: false,
    chatMessages: [],
    unreadChat: 0,
    namePromptOpen: false,
    namePromptAfter: null, // "show_mp" | null
    classPromptOpen: false,
    classPromptAfter: null, // "show_mp" | null
    classPendingId: null,   // classId currently open in the confirmation feature popup
    classReady: { p1: false, p2: false },
    playerClasses: { p1: null, p2: null },
    playerNames: { p1: "Player 1", p2: "Player 2" },
    restartRequester: null,        // null | "p1" | "p2" (pending mutual restart request)
    restartSeq: 0,                 // increments on Host each time a mutual restart executes
    lastAppliedRestartSeq: 0,      // tracked on Guest to trigger class re-pick on every restart
    restartModalDismissed: false,  // requester may temporarily hide their waiting popup while keeping request active
    savedMyName: loadSavedPlayerName(),
    lastSentSig: "",
    lastAppliedFxId: 0,
    lastAppliedShotId: 0,
    lastRenderedClashId: 0,
    suppressBroadcast: false,
    guestGlide: { p1: null, p2: null }
  };

  const isOnline = () => net.mode !== "local";
  const isHost = () => net.mode === "host";
  const isGuest = () => net.mode === "guest";
  const isOnlineConnected = () => net.mode !== "local" && net.status === "connected";
  const areOnlineClassesReady = () => net.mode === "local" || (net.classReady.p1 && net.classReady.p2);
  const isLocalPlayerSide = (side) => net.mode === "local" || (net.status === "connected" && net.localSide === side);
  const isViewerTurn = () => net.mode === "local" || (net.status === "connected" && net.localSide === state.activeSide);
  const canControlSide = (side) => net.mode === "local" || (net.status === "connected" && (net.actingAsSide || net.localSide) === side);
  const isMyTurn = () => net.mode === "local" || (net.status === "connected" && (net.actingAsSide || net.localSide) === state.activeSide);
  const canUseAdminTools = () => {
    if (isMenuMode() || isTutorialMode()) return false;
    if (isOnlineAppMode() && !isOnline()) return false;
    return net.mode === "local" || (net.mode === "host" && !net.matchStarted);
  };

  function markMatchStarted() {
    if (!isOnline() || net.matchStarted) return;
    net.matchStarted = true;
    if (isAdminBoardMode()) exitAdminBoardModes();
    if (state.statsEditorUnitId) closeStatsModal();
  }

  const tileAt = (row, col) => {
    const r = state.grid && state.grid[row];
    return (r && r[col]) ? r[col] : "concrete";
  };
  const isPveMode = () => !isOnline() && state.gameMode === "pve";
  const isPhantasmObject = (obj) => Boolean(obj && obj.kind === "phantasm");
  const getLivingPhantasms = () => state.objects.filter((o) => isPhantasmObject(o) && o.hp > 0);
  const getCombatUnitById = (id) => (id && state.units[id]) || objectById(id) || null;
  const opponentIdOf = (id) => (id === "p1" ? "p2" : "p1");
  const areSharingSpace = () =>
    !isPveMode() && state.units.p1.row === state.units.p2.row && state.units.p1.col === state.units.p2.col;

  function makeDefaultPhantasms(size = GRID_SIZE) {
    if (size === 9) {
      return [
        { typeId: "night_watcher", row: 1, col: 8 },
        { typeId: "night_watcher", row: 3, col: 8 },
        { typeId: "night_watcher", row: 5, col: 8 },
        { typeId: "night_watcher", row: 7, col: 7 }
      ];
    }
    if (size === 7) {
      return [
        { typeId: "night_watcher", row: 1, col: 6 },
        { typeId: "night_watcher", row: 3, col: 6 },
        { typeId: "night_watcher", row: 5, col: 5 }
      ];
    }
    return [
      { typeId: "night_watcher", row: 1, col: 4 },
      { typeId: "night_watcher", row: 4, col: 3 }
    ];
  }

  function makePhantasmObj(typeId, row, col) {
    const normId = normalizePhantasmTypeId(typeId);
    const spec = PHANTASM_CATALOG[normId] || PHANTASM_CATALOG.night_watcher;
    return {
      id: `obj_${++state.objSeq}`,
      kind: "phantasm",
      phantasmType: spec.id,
      name: spec.name,
      ownerId: "p2",
      row,
      col,
      hp: spec.hp,
      maxHp: spec.hp,
      massive: false,
      airborne: !!spec.airborne,
      stats: { ...spec.stats },
      defenseBuff: 0,
      defenseBuffType: null,
      gravCharging: false,
      mblPenalty: 0,
      mblPenaltySource: null,
      stunned: false,
      hunted: false,
      huntedBy: null,
      huntedAppliedTurn: 0,
      huntedSource: null
    };
  }

  function checkPveVictory() {
    if (!isPveMode() || state.winnerId) return false;
    if (getLivingPhantasms().length === 0) {
      state.winnerId = "p1";
      state.pveAiQueue = null;
      state.pveAiPaused = false;
      state.busy = false;
      pushLog(`${state.units.p1.name} defeated all Phantasms and wins the battle!`);
      refreshReachable();
      syncUI();
      return true;
    }
    return false;
  }
  const isAdminBoardMode = () => state.mapEditorOpen || state.objectPlacerOpen || state.spawnEditMode !== null || state.objectPusherOpen;

  // ---------------------------------------------------------------------------
  // Matrix code rain background (Green on P1 turn, Red on P2 turn)
  // ---------------------------------------------------------------------------
  const matrixCanvas = document.getElementById("matrix-bg");
  const mctx = matrixCanvas.getContext("2d");
  const gameScreenEl = document.getElementById("game-screen");
  const tooltipEl = document.getElementById("entity-tooltip");
  const cursorTooltipEl = document.getElementById("cursor-tooltip");
  const mobileSpacePopupEl = document.getElementById("mobile-space-popup");
  const mobileInspectSvgEl = document.getElementById("mobile-inspect-svg");
  let mobileInspectSeq = 0;
  let mobileInspectTimers = [];
  const deckOverlayEl = document.getElementById("deck-overlay");
  const reactOverlayEl = document.getElementById("react-overlay");
  const reactModalEl = document.getElementById("react-modal");
  const statsOverlayEl = document.getElementById("stats-overlay");
  const statsModalEl = document.getElementById("stats-modal");
  const mpOverlayEl = document.getElementById("mp-overlay");
  const chatOverlayEl = document.getElementById("chat-overlay");
  const nameOverlayEl = document.getElementById("name-overlay");
  const classOverlayEl = document.getElementById("class-overlay");
  const restartOverlayEl = document.getElementById("restart-overlay");
  const btnRestartMatchEl = document.getElementById("btn-restart-match");
  const btnPveModeEl = document.getElementById("btn-pve-mode");
  const btnChatEl = document.getElementById("btn-chat");
  const chatUnreadBadgeEl = document.getElementById("chat-unread-badge");
  const victoryOverlayEl = document.getElementById("victory-overlay");
  const deckInspectBarEl = document.getElementById("deck-inspect-bar");
  const inspectorDescEl = document.getElementById("inspector-desc");
  const adminConsoleEl = document.getElementById("admin-console");
  const adminToolsWrapEl = document.getElementById("admin-tools-wrap");
  const adminLockBadgeEl = document.getElementById("admin-lock-badge");
  const mobileAdminToggleEl = document.getElementById("mobile-admin-toggle");
  const isCardModalOpen = () => state.modalMode !== null;
  const isMobileViewport = () => window.innerWidth <= 900;
  let lastPointerType = "mouse";
  let touchNoteTimer = null;
  const isRestartModalOpen = () => Boolean(restartOverlayEl && restartOverlayEl.classList.contains("open"));
  const isAnyModalOpen = () => isCardModalOpen() || state.statsEditorUnitId !== null || state.modeConfirm !== null || net.modalOpen || net.chatOpen || net.namePromptOpen || net.classPromptOpen || isRestartModalOpen();

  const CODE_GLYPHS = "01{}[]()<>/=;:+*#&$@%0123456789ABCDEFabcdef_|-~^";
  const MATRIX_FONT_SIZE = 13;
  let matrixCols = [];
  let matrixW = 0;
  let matrixH = 0;

  function randomGlyph() {
    return CODE_GLYPHS[Math.floor(Math.random() * CODE_GLYPHS.length)];
  }

  function resizeMatrix() {
    const rect = gameScreenEl.getBoundingClientRect();
    matrixW = Math.max(320, Math.floor(rect.width));
    matrixH = Math.max(320, Math.floor(rect.height));
    matrixCanvas.width = matrixW;
    matrixCanvas.height = matrixH;

    const colSpacing = 18;
    const count = Math.ceil(matrixW / colSpacing);
    matrixCols = [];
    for (let i = 0; i < count; i++) {
      const len = 8 + Math.floor(Math.random() * 14);
      const chars = Array.from({ length: len }, randomGlyph);
      matrixCols.push({
        x: i * colSpacing + 4,
        y: Math.random() * (matrixH + len * MATRIX_FONT_SIZE) - len * MATRIX_FONT_SIZE,
        speed: 0.45 + Math.random() * 0.85,
        depth: 0.4 + Math.random() * 0.6,
        chars,
        mutateTimer: Math.floor(Math.random() * 20)
      });
    }
  }

  function getActivePaletteKey() {
    return state.activeSide === "p2" ? P2_PAL_KEY : P1_PAL_KEY;
  }
  function getPaletteAccentRgba(palKey, a) {
    if (palKey === "red") return `rgba(255, 68, 88, ${a})`;
    if (palKey === "green") return `rgba(34, 197, 94, ${a})`;
    return `rgba(56, 189, 248, ${a})`;
  }
  function getPaletteStrokeRgba(palKey, a) {
    if (palKey === "red") return `rgba(255, 100, 118, ${a})`;
    if (palKey === "green") return `rgba(74, 222, 128, ${a})`;
    return `rgba(96, 205, 255, ${a})`;
  }

  function renderMatrix(stepMotion) {
    const pal = getActivePaletteKey();
    mctx.fillStyle = pal === "red" ? "#0c0203" : pal === "green" ? "#020c06" : "#020710";
    mctx.fillRect(0, 0, matrixW, matrixH);

    const grad = mctx.createRadialGradient(
      matrixW * 0.65, matrixH * 0.5, 20,
      matrixW * 0.65, matrixH * 0.5, Math.max(matrixW, matrixH) * 0.62
    );
    grad.addColorStop(0, pal === "red" ? "rgba(64, 10, 16, 0.42)" : pal === "green" ? "rgba(10, 66, 30, 0.42)" : "rgba(10, 42, 78, 0.42)");
    grad.addColorStop(1, pal === "red" ? "rgba(10, 2, 3, 0)" : pal === "green" ? "rgba(2, 12, 6, 0)" : "rgba(2, 7, 16, 0)");
    mctx.fillStyle = grad;
    mctx.fillRect(0, 0, matrixW, matrixH);

    mctx.font = `${MATRIX_FONT_SIZE}px ui-monospace, SFMono-Regular, Consolas, monospace`;
    mctx.textAlign = "left";
    mctx.textBaseline = "top";

    for (let i = 0; i < matrixCols.length; i++) {
      const col = matrixCols[i];
      if (stepMotion) {
        col.y += col.speed;
        col.mutateTimer++;
        if (col.mutateTimer >= 12) {
          col.mutateTimer = 0;
          col.chars[Math.floor(Math.random() * col.chars.length)] = randomGlyph();
        }
        if (col.y - col.chars.length * MATRIX_FONT_SIZE > matrixH + 20) {
          col.y = -MATRIX_FONT_SIZE * (2 + Math.random() * 8);
          col.speed = 0.45 + Math.random() * 0.85;
        }
      }

      const len = col.chars.length;
      for (let j = 0; j < len; j++) {
        const cy = col.y - j * MATRIX_FONT_SIZE;
        if (cy < -MATRIX_FONT_SIZE || cy > matrixH) continue;

        const fade = (1 - j / len) * col.depth;
        if (pal === "red") {
          if (j === 0) mctx.fillStyle = `rgba(255, 196, 204, ${(0.76 * col.depth).toFixed(2)})`;
          else if (j < 3) mctx.fillStyle = `rgba(255, 68, 88, ${(0.62 * fade).toFixed(2)})`;
          else mctx.fillStyle = `rgba(204, 24, 44, ${(0.46 * fade).toFixed(2)})`;
        } else if (pal === "green") {
          if (j === 0) mctx.fillStyle = `rgba(200, 255, 218, ${(0.78 * col.depth).toFixed(2)})`;
          else if (j < 3) mctx.fillStyle = `rgba(52, 224, 118, ${(0.62 * fade).toFixed(2)})`;
          else mctx.fillStyle = `rgba(16, 158, 72, ${(0.46 * fade).toFixed(2)})`;
        } else {
          if (j === 0) mctx.fillStyle = `rgba(196, 238, 255, ${(0.78 * col.depth).toFixed(2)})`;
          else if (j < 3) mctx.fillStyle = `rgba(56, 189, 248, ${(0.62 * fade).toFixed(2)})`;
          else mctx.fillStyle = `rgba(14, 132, 214, ${(0.46 * fade).toFixed(2)})`;
        }
        mctx.fillText(col.chars[j], col.x, cy);
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------------------
  function formatMp(halfPts) {
    const val = halfPts / 2;
    return Number.isInteger(val) ? String(val) : val.toFixed(1);
  }

  function coordLabel(row, col) {
    return ROWS[row] + COLS[col];
  }

  function tileKey(row, col) {
    return `${row},${col}`;
  }

  function unitsAt(row, col) {
    const list = [];
    if (state.units.p1.row === row && state.units.p1.col === col) list.push(state.units.p1);
    if (!isPveMode() && state.units.p2.row === row && state.units.p2.col === col) list.push(state.units.p2);
    return list;
  }

  function objectAt(row, col, ignoreId = null) {
    for (let i = 0; i < state.objects.length; i++) {
      const o = state.objects[i];
      if (o.id !== ignoreId && o.row === row && o.col === col) return o;
    }
    return null;
  }

  function objectById(id) {
    for (let i = 0; i < state.objects.length; i++) {
      if (state.objects[i].id === id) return state.objects[i];
    }
    return null;
  }

  function isStructureObject(obj) {
    return Boolean(obj && obj.kind === "tile_stone");
  }

  function isObjectIntangible(obj) {
    return Boolean(obj && isStructureObject(obj) && tileAt(obj.row, obj.col) === "mist");
  }

  function isObjectMassive(obj) {
    return Boolean(obj && obj.massive && !isObjectIntangible(obj));
  }

  function canCreateTileStoneOn(row, col) {
    if (row < 0 || row >= GRID_SIZE || col < 0 || col >= GRID_SIZE) return false;
    const t = tileAt(row, col);
    return t !== "void" && t !== "cloud";
  }

  function isMassiveAt(row, col, ignoreId = null) {
    for (let i = 0; i < state.objects.length; i++) {
      const o = state.objects[i];
      if (o.id !== ignoreId && o.row === row && o.col === col && isObjectMassive(o)) return true;
    }
    return false;
  }

  function isEntityHeavy(unit) {
    return Boolean(unit && (getUnitClass(unit).heavy || isEntityRooted(unit)));
  }

  function isObjectHeavy(obj) {
    return Boolean(obj && obj.heavy);
  }

  // Exact slab segment-vs-AABB intersection for Line-of-Sight checks
  function segmentIntersectsAABB(x0, y0, x1, y1, minX, minY, maxX, maxY) {
    const dx = x1 - x0, dy = y1 - y0;
    let tMin = 0, tMax = 1;
    if (Math.abs(dx) < 1e-8) {
      if (x0 < minX || x0 > maxX) return false;
    } else {
      let tx1 = (minX - x0) / dx, tx2 = (maxX - x0) / dx;
      if (tx1 > tx2) { const tmp = tx1; tx1 = tx2; tx2 = tmp; }
      tMin = Math.max(tMin, tx1);
      tMax = Math.min(tMax, tx2);
      if (tMin > tMax) return false;
    }
    if (Math.abs(dy) < 1e-8) {
      if (y0 < minY || y0 > maxY) return false;
    } else {
      let ty1 = (minY - y0) / dy, ty2 = (maxY - y0) / dy;
      if (ty1 > ty2) { const tmp = ty1; ty1 = ty2; ty2 = tmp; }
      tMin = Math.max(tMin, ty1);
      tMax = Math.min(tMax, ty2);
      if (tMin > tMax) return false;
    }
    return tMax >= 0 && tMin <= 1;
  }

  // Line-of-Sight: blocked if any MASSIVE object (Tile Stone) stands along the line between source & target
  function hasLineOfSight(fromRow, fromCol, toRow, toCol, ignoreObjId = null, extraBlock = null) {
    if (fromRow === toRow && fromCol === toCol) return true;
    const x0 = fromCol + 0.5, y0 = fromRow + 0.5;
    const x1 = toCol + 0.5, y1 = toRow + 0.5;
    const halfW = 0.38;
    if (extraBlock && !(extraBlock.row === fromRow && extraBlock.col === fromCol) && !(extraBlock.row === toRow && extraBlock.col === toCol)) {
      const ecx = extraBlock.col + 0.5, ecy = extraBlock.row + 0.5;
      if (segmentIntersectsAABB(x0, y0, x1, y1, ecx - halfW, ecy - halfW, ecx + halfW, ecy + halfW)) {
        return false;
      }
    }
    for (let i = 0; i < state.objects.length; i++) {
      const o = state.objects[i];
      if (!isObjectMassive(o) || o.id === ignoreObjId) continue;
      if ((o.row === fromRow && o.col === fromCol) || (o.row === toRow && o.col === toCol)) continue;
      const cx = o.col + 0.5, cy = o.row + 0.5;
      if (segmentIntersectsAABB(x0, y0, x1, y1, cx - halfW, cy - halfW, cx + halfW, cy + halfW)) {
        return false;
      }
    }
    return true;
  }

  // Tile Stone BLOCK Reaction eligibility & auto-placement solver (against SHOTS & non-adjacent LUNGES)
  function getTileStoneReactionPlan(pa, defender) {
    if (!pa || !defender) return { usable: false, reason: "The enemy is too close!" };
    const attacker = getCombatUnitById(pa.attackerId);
    if (!attacker) return { usable: false, reason: "The enemy is too close!" };
    const isOpenForStone = (r, c) =>
      r >= 0 && r < GRID_SIZE && c >= 0 && c < GRID_SIZE &&
      canCreateTileStoneOn(r, c) && tileAt(r, c) !== "mist" && !objectAt(r, c) && unitsAt(r, c).length === 0;

    if (pa.isShot) {
      if (Math.max(Math.abs(attacker.row - defender.row), Math.abs(attacker.col - defender.col)) <= 1) {
        return { usable: false, reason: "The enemy is too close!" };
      }
      // Prefer open tile adjacent to defender that directly breaks LOS from attacker
      const prefR = defender.row + Math.sign(attacker.row - defender.row);
      const prefC = defender.col + Math.sign(attacker.col - defender.col);
      if (isOpenForStone(prefR, prefC) && !hasLineOfSight(attacker.row, attacker.col, defender.row, defender.col, null, { row: prefR, col: prefC })) {
        return { usable: true, mode: "shot", placeRow: prefR, placeCol: prefC, bounceRow: null, bounceCol: null };
      }
      // Check all 8 adjacent open tiles around defender that block LOS, then any open tile strictly between them
      const adjCands = [];
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          if (dr === 0 && dc === 0) continue;
          const r = defender.row + dr, c = defender.col + dc;
          if (!isOpenForStone(r, c)) continue;
          if (!hasLineOfSight(attacker.row, attacker.col, defender.row, defender.col, null, { row: r, col: c })) {
            adjCands.push({ row: r, col: c, d: Math.hypot(r - attacker.row, c - attacker.col) });
          }
        }
      }
      if (adjCands.length > 0) {
        adjCands.sort((a, b) => a.d - b.d);
        return { usable: true, mode: "shot", placeRow: adjCands[0].row, placeCol: adjCands[0].col, bounceRow: null, bounceCol: null };
      }
      const lineCands = [];
      for (let r = 0; r < GRID_SIZE; r++) {
        for (let c = 0; c < GRID_SIZE; c++) {
          if (!isOpenForStone(r, c)) continue;
          if (!hasLineOfSight(attacker.row, attacker.col, defender.row, defender.col, null, { row: r, col: c })) {
            lineCands.push({ row: r, col: c, d: Math.hypot(r - defender.row, c - defender.col) });
          }
        }
      }
      if (lineCands.length > 0) {
        lineCands.sort((a, b) => a.d - b.d);
        return { usable: true, mode: "shot", placeRow: lineCands[0].row, placeCol: lineCands[0].col, bounceRow: null, bounceCol: null };
      }
      return { usable: false, reason: "No open space to block LOS!" };
    }

    if (pa.isLunge && pa.lungedFrom) {
      const origDr = Math.abs(pa.lungedFrom.row - defender.row);
      const origDc = Math.abs(pa.lungedFrom.col - defender.col);
      // Directly nearby (cardinal or diagonal adjacent) lunges cannot be intercepted by Tile Stone!
      if (Math.max(origDr, origDc) <= 1) {
        return { usable: false, reason: "The enemy is too close!" };
      }
      const stepR = Math.sign(pa.lungedFrom.row - defender.row);
      const stepC = Math.sign(pa.lungedFrom.col - defender.col);
      const placeR = defender.row + stepR;
      const placeC = defender.col + stepC;
      const bounceR = placeR + stepR;
      const bounceC = placeC + stepC;
      const canBounce = bounceR >= 0 && bounceR < GRID_SIZE && bounceC >= 0 && bounceC < GRID_SIZE && !isMassiveAt(bounceR, bounceC);
      if (isOpenForStone(placeR, placeC) && canBounce) {
        return { usable: true, mode: "lunge", placeRow: placeR, placeCol: placeC, bounceRow: bounceR, bounceCol: bounceC };
      }
      if (placeR >= 0 && placeR < GRID_SIZE && placeC >= 0 && placeC < GRID_SIZE) {
        const pt = tileAt(placeR, placeC);
        if (pt === "void") return { usable: false, reason: "Cannot create on Void Space!" };
        if (pt === "cloud") return { usable: false, reason: "Cannot create on Cloud Space!" };
        if (pt === "mist") return { usable: false, reason: "Cannot block on Fog Space (Intangible)!" };
      }
      return { usable: false, reason: "No open space to block Lunge!" };
    }

    return { usable: false, reason: "The enemy is too close!" };
  }

  // Solar Palm BLOCK Reaction: find all Tile Stones within 2px PULL reach (clear LOS) that can be pulled
  // into a solid open intercept space between defender and attacker (works against SHOTs & 2px LUNGES).
  function getSolarPalmBlockPlans(pa, defender) {
    if (!pa || !defender || !state.objects.length) return [];
    const attacker = getCombatUnitById(pa.attackerId);
    if (!attacker) return [];
    const isSolidOpen = (r, c, movingStoneId) =>
      r >= 0 && r < GRID_SIZE && c >= 0 && c < GRID_SIZE &&
      canCreateTileStoneOn(r, c) && tileAt(r, c) !== "mist" &&
      !objectAt(r, c, movingStoneId) && unitsAt(r, c).length === 0;

    const plans = [];

    if (pa.isShot) {
      if (Math.max(Math.abs(attacker.row - defender.row), Math.abs(attacker.col - defender.col)) <= 1) return [];
      const maxPullHalf = 4 + siegeRangeBonusHalf(defender);
      state.objects.forEach((stone) => {
        if (!isStructureObject(stone)) return;
        const distHalf = calcGridDistHalf(defender.row, defender.col, stone.row, stone.col);
        if (distHalf === 0 || distHalf > maxPullHalf) return;
        if (!hasLineOfSight(defender.row, defender.col, stone.row, stone.col, stone.id)) return;
        const prefR = defender.row + Math.sign(attacker.row - defender.row);
        const prefC = defender.col + Math.sign(attacker.col - defender.col);
        let chosen = null;
        if ((prefR !== stone.row || prefC !== stone.col) && isSolidOpen(prefR, prefC, stone.id) &&
            !hasLineOfSight(attacker.row, attacker.col, defender.row, defender.col, stone.id, { row: prefR, col: prefC })) {
          chosen = { row: prefR, col: prefC };
        }
        if (!chosen) {
          const adjCands = [];
          for (let dr = -1; dr <= 1; dr++) {
            for (let dc = -1; dc <= 1; dc++) {
              if (dr === 0 && dc === 0) continue;
              const r = defender.row + dr, c = defender.col + dc;
              if (r === stone.row && c === stone.col) continue;
              if (!isSolidOpen(r, c, stone.id)) continue;
              if (!hasLineOfSight(attacker.row, attacker.col, defender.row, defender.col, stone.id, { row: r, col: c })) {
                adjCands.push({ row: r, col: c, d: Math.hypot(r - attacker.row, c - attacker.col) });
              }
            }
          }
          if (adjCands.length > 0) {
            adjCands.sort((a, b) => a.d - b.d);
            chosen = { row: adjCands[0].row, col: adjCands[0].col };
          }
        }
        if (chosen) {
          plans.push({
            stone,
            stoneId: stone.id,
            mode: "shot",
            placeRow: chosen.row,
            placeCol: chosen.col,
            bounceRow: null,
            bounceCol: null
          });
        }
      });
      return plans;
    }

    if (pa.isLunge && pa.lungedFrom) {
      const origDr = Math.abs(pa.lungedFrom.row - defender.row);
      const origDc = Math.abs(pa.lungedFrom.col - defender.col);
      if (Math.max(origDr, origDc) <= 1) return [];
      const stepR = Math.sign(pa.lungedFrom.row - defender.row);
      const stepC = Math.sign(pa.lungedFrom.col - defender.col);
      const placeR = defender.row + stepR;
      const placeC = defender.col + stepC;
      const bounceR = placeR + stepR;
      const bounceC = placeC + stepC;
      const maxPullHalf = 4 + siegeRangeBonusHalf(defender);
      state.objects.forEach((stone) => {
        if (!isStructureObject(stone)) return;
        if (stone.row === placeR && stone.col === placeC) return;
        const distHalf = calcGridDistHalf(defender.row, defender.col, stone.row, stone.col);
        if (distHalf === 0 || distHalf > maxPullHalf) return;
        if (!hasLineOfSight(defender.row, defender.col, stone.row, stone.col, stone.id)) return;
        const canBounce = bounceR >= 0 && bounceR < GRID_SIZE && bounceC >= 0 && bounceC < GRID_SIZE && !isMassiveAt(bounceR, bounceC, stone.id);
        if (isSolidOpen(placeR, placeC, stone.id) && canBounce) {
          plans.push({
            stone,
            stoneId: stone.id,
            mode: "lunge",
            placeRow: placeR,
            placeCol: placeC,
            bounceRow: bounceR,
            bounceCol: bounceC
          });
        }
      });
      return plans;
    }

    return [];
  }

  function getTileStonePlacementTiles(user) {
    const out = [];
    for (let dr = -1; dr <= 1; dr++) {
      for (let dc = -1; dc <= 1; dc++) {
        if (dr === 0 && dc === 0) continue;
        const nr = user.row + dr, nc = user.col + dc;
        if (!canCreateTileStoneOn(nr, nc)) continue;
        if (unitsAt(nr, nc).length > 0) continue;
        if (objectAt(nr, nc)) continue;
        out.push({ row: nr, col: nc });
      }
    }
    return out;
  }

  function getTileStonePushOptions(obj, pusher = null) {
    const out = [];
    if (pusher) {
      const maxPushHalf = 4 + siegeRangeBonusHalf(pusher);
      // Push range centered on the player (2px normally, 4px in Siege Mode)
      for (let r = 0; r < GRID_SIZE; r++) {
        for (let c = 0; c < GRID_SIZE; c++) {
          if (r === obj.row && c === obj.col) continue;
          if (r === pusher.row && c === pusher.col) {
            const pt = tileAt(r, c);
            if (pt !== "mist" && pt !== "cloud") continue;
          }
          const d = calcGridDistHalf(pusher.row, pusher.col, r, c);
          if (d <= maxPushHalf) out.push({ row: r, col: c });
        }
      }
      return out;
    }
    const dirs = [
      [-1, 0, 2], [1, 0, 2], [0, -1, 2], [0, 1, 2],
      [-1, -1, 1], [-1, 1, 1], [1, -1, 1], [1, 1, 1]
    ];
    for (let i = 0; i < dirs.length; i++) {
      const [dr, dc, maxSteps] = dirs[i];
      for (let step = 1; step <= maxSteps; step++) {
        const nr = obj.row + dr * step;
        const nc = obj.col + dc * step;
        if (nr < 0 || nr >= GRID_SIZE || nc < 0 || nc >= GRID_SIZE) break;
        out.push({ row: nr, col: nc });
      }
    }
    return out;
  }

  function findCardinalMagnets(row, col) {
    if (tileAt(row, col) === "magnet") return [];
    const cardinals = [[-1, 0], [1, 0], [0, -1], [0, 1]];
    const found = [];
    for (let i = 0; i < cardinals.length; i++) {
      const nr = row + cardinals[i][0];
      const nc = col + cardinals[i][1];
      if (nr >= 0 && nr < GRID_SIZE && nc >= 0 && nc < GRID_SIZE && tileAt(nr, nc) === "magnet" && !isMassiveAt(nr, nc)) {
        found.push({ row: nr, col: nc });
      }
    }
    return found;
  }

  function getCardinalNeighbors(row, col) {
    const dirs = [
      { dr: -1, dc: 0, arrow: "↑" },
      { dr:  1, dc: 0, arrow: "↓" },
      { dr:  0, dc: -1, arrow: "←" },
      { dr:  0, dc:  1, arrow: "→" }
    ];
    const list = [];
    for (let i = 0; i < dirs.length; i++) {
      const nr = row + dirs[i].dr;
      const nc = col + dirs[i].dc;
      if (nr >= 0 && nr < GRID_SIZE && nc >= 0 && nc < GRID_SIZE && !isMassiveAt(nr, nc)) {
        list.push({ row: nr, col: nc, arrow: dirs[i].arrow });
      }
    }
    return list;
  }

  // Half Space rule: exists iff bordered by >= 3 solid (non-hole) tiles/border walls.
  // Outer border walls count as solid, enabling all outer-edge Half Spaces;
  // interior corners with >= 2 adjacent Holes (<= 2 non-hole tiles) vanish into Void.
  function isHalfSpaceVoid(hr, hc) {
    let solidNeighbors = 0;
    const adj = [[hr - 1, hc - 1], [hr - 1, hc], [hr, hc - 1], [hr, hc]];
    for (let i = 0; i < adj.length; i++) {
      const r = adj[i][0], c = adj[i][1];
      const inBounds = r >= 0 && r < GRID_SIZE && c >= 0 && c < GRID_SIZE;
      if (!inBounds || tileAt(r, c) !== "void") {
        solidNeighbors++;
      }
    }
    return solidNeighbors <= 2;
  }

  function formatLogEntryForViewer(entry, viewerSide) {
    if (typeof entry === "string") return entry;
    if (!entry || typeof entry !== "object") return "";
    if (!isOnline() || viewerSide === entry.owner) return entry.priv || entry.pub || "";
    return entry.pub || "";
  }

  function renderLog() {
    const ul = document.getElementById("turn-log");
    if (!ul) return;
    ul.innerHTML = "";
    state.log.forEach((msg) => {
      const li = document.createElement("li");
      li.textContent = formatLogEntryForViewer(msg, net.localSide);
      ul.appendChild(li);
    });
  }

  function pushLog(entry) {
    state.log.unshift(entry);
    if (state.log.length > 24) state.log.pop();
    renderLog();
  }

  function scheduleTimeout(fn, ms) {
    const id = setTimeout(() => {
      state.timers = state.timers.filter((t) => t !== id);
      fn();
    }, ms);
    state.timers.push(id);
    return id;
  }

  function clearScheduledTimeouts() {
    state.timers.forEach((id) => clearTimeout(id));
    state.timers = [];
  }

  // ---------------------------------------------------------------------------
  // Dijkstra movement range calculator (allows moving into opponent's space!)
  // ---------------------------------------------------------------------------
  const DIRS = [
    [-1,  0, CARDINAL_COST], [ 1,  0, CARDINAL_COST],
    [ 0, -1, CARDINAL_COST], [ 0,  1, CARDINAL_COST],
    [-1, -1, DIAGONAL_COST], [-1,  1, DIAGONAL_COST],
    [ 1, -1, DIAGONAL_COST], [ 1,  1, DIAGONAL_COST]
  ];

  function computeReachable(moverId) {
    const mover = state.units[moverId];
    const maxCost = isMenuMode() ? 18 : (moverId === state.activeSide ? remainingTurnMpHalf(mover) : mover.mpHalf);

    const dist = new Map();
    const prev = new Map();
    const startKey = tileKey(mover.row, mover.col);
    dist.set(startKey, 0);

    const queue = [{ row: mover.row, col: mover.col, cost: 0 }];

    while (queue.length > 0) {
      queue.sort((a, b) => a.cost - b.cost);
      const cur = queue.shift();
      const curKey = tileKey(cur.row, cur.col);
      if (cur.cost > dist.get(curKey)) continue;

      for (let i = 0; i < DIRS.length; i++) {
        const nr = cur.row + DIRS[i][0];
        const nc = cur.col + DIRS[i][1];
        const stepCost = DIRS[i][2];

        if (nr < 0 || nr >= GRID_SIZE || nc < 0 || nc >= GRID_SIZE) continue;
        if (isMassiveAt(nr, nc)) continue;
        if (isMenuMode()) {
          const hm = getHubModeAt(nr, nc);
          if (hm && isHubModeLocked(hm)) continue;
        }

        const nextCost = cur.cost + stepCost;
        if (nextCost > maxCost) continue;

        const nKey = tileKey(nr, nc);
        if (!dist.has(nKey) || nextCost < dist.get(nKey)) {
          dist.set(nKey, nextCost);
          prev.set(nKey, { row: cur.row, col: cur.col });
          queue.push({ row: nr, col: nc, cost: nextCost });
        }
      }
    }

    const result = new Map();
    dist.forEach((costHalf, key) => {
      if (key === startKey) return;
      const [r, c] = key.split(",").map(Number);
      const path = [];
      let trace = { row: r, col: c };
      while (trace) {
        path.unshift(trace);
        trace = prev.get(tileKey(trace.row, trace.col));
      }
      result.set(key, { row: r, col: c, costHalf, path });
    });

    return result;
  }

  // Shortest pixel (px) distance path between two units up to maxHalfPts (1px = 2 half-pts, 1.5px = 3 half-pts).
  // Used for Lunging melee attacks (2px = 4 half-pts, 0 MP cost).
  function findLungePath(fromUnit, toUnit, maxHalfPts) {
    if (fromUnit.row === toUnit.row && fromUnit.col === toUnit.col) {
      return { costHalf: 0, path: [{ row: fromUnit.row, col: fromUnit.col }] };
    }
    const dist = new Map();
    const prev = new Map();
    const startKey = tileKey(fromUnit.row, fromUnit.col);
    const goalKey = tileKey(toUnit.row, toUnit.col);
    dist.set(startKey, 0);
    const queue = [{ row: fromUnit.row, col: fromUnit.col, cost: 0 }];

    while (queue.length > 0) {
      queue.sort((a, b) => a.cost - b.cost);
      const cur = queue.shift();
      const curKey = tileKey(cur.row, cur.col);
      if (cur.cost > dist.get(curKey)) continue;
      if (curKey === goalKey) break;

      for (let i = 0; i < DIRS.length; i++) {
        const nr = cur.row + DIRS[i][0];
        const nc = cur.col + DIRS[i][1];
        const stepCost = DIRS[i][2];
        if (nr < 0 || nr >= GRID_SIZE || nc < 0 || nc >= GRID_SIZE) continue;
        if (isMassiveAt(nr, nc)) continue;
        const nextCost = cur.cost + stepCost;
        if (nextCost > maxHalfPts) continue;
        const nKey = tileKey(nr, nc);
        if (!dist.has(nKey) || nextCost < dist.get(nKey)) {
          dist.set(nKey, nextCost);
          prev.set(nKey, { row: cur.row, col: cur.col });
          queue.push({ row: nr, col: nc, cost: nextCost });
        }
      }
    }

    if (!dist.has(goalKey)) return null;
    const path = [];
    let trace = { row: toUnit.row, col: toUnit.col };
    while (trace) {
      path.unshift(trace);
      trace = prev.get(tileKey(trace.row, trace.col));
    }
    return { costHalf: dist.get(goalKey), path };
  }

  function getMeleeStrikeInfo(attacker, target, card) {
    if (attacker.row === target.row && attacker.col === target.col) {
      return { canHit: true, isLunge: false, isTeleport: false, costHalf: 0, path: null };
    }
    if (card.teleportAnywhere) {
      const distHalf = calcGridDistHalf(attacker.row, attacker.col, target.row, target.col);
      return { canHit: true, isLunge: false, isTeleport: true, costHalf: distHalf, path: null };
    }
    if (card.teleportByMp) {
      const distHalf = calcGridDistHalf(attacker.row, attacker.col, target.row, target.col);
      if (distHalf <= attacker.mpHalf) {
        return { canHit: true, isLunge: false, isTeleport: true, costHalf: distHalf, path: null };
      }
      return { canHit: false, isLunge: false, isTeleport: true, costHalf: distHalf, path: null };
    }
    if (card.lungeHalf > 0) {
      const effLungeHalf = card.lungeHalf + siegeRangeBonusHalf(attacker);
      const lunge = findLungePath(attacker, target, effLungeHalf);
      if (lunge) {
        return { canHit: true, isLunge: true, isTeleport: false, costHalf: lunge.costHalf, path: lunge.path };
      }
    }
    return { canHit: false, isLunge: false, isTeleport: false, costHalf: Infinity, path: null };
  }

  // Melee / Palm reach to a Tile Stone, Low-Hovering Scout Drone, or Phantasm
  function getMeleeStrikeInfoForObject(attacker, obj, card) {
    const isDrone = isScoutDroneObject(obj);
    const isPhantasm = isPhantasmObject(obj);
    if ((isDrone || isPhantasm) && obj.airborne) {
      return { canHit: false, isLunge: false, isTeleport: false, costHalf: Infinity, path: null };
    }
    if ((isDrone || isPhantasm) && card.teleportAnywhere) {
      const distHalf = calcGridDistHalf(attacker.row, attacker.col, obj.row, obj.col);
      return { canHit: true, isLunge: false, isTeleport: distHalf > 0, costHalf: distHalf, path: null, standRow: obj.row, standCol: obj.col };
    }
    const intangible = isObjectIntangible(obj) || isDrone || isPhantasm;
    const dr = Math.abs(attacker.row - obj.row);
    const dc = Math.abs(attacker.col - obj.col);
    if (isPhantasm) {
      if (dr === 0 && dc === 0) {
        return { canHit: true, isLunge: false, isTeleport: false, costHalf: 0, path: null, standRow: obj.row, standCol: obj.col };
      }
      if (card.lungeHalf > 0) {
        const effLungeHalf = card.lungeHalf + siegeRangeBonusHalf(attacker);
        const lunge = findLungePath(attacker, obj, effLungeHalf);
        if (lunge) {
          return { canHit: true, isLunge: true, isTeleport: false, costHalf: lunge.costHalf, path: lunge.path, standRow: obj.row, standCol: obj.col };
        }
      }
      return { canHit: false, isLunge: false, isTeleport: false, costHalf: Infinity, path: null };
    }
    if ((intangible && dr === 0 && dc === 0) || Math.max(dr, dc) === 1) {
      return { canHit: true, isLunge: false, costHalf: 0, path: null, standRow: attacker.row, standCol: attacker.col };
    }
    if (card.lungeHalf > 0) {
      const effLungeHalf = card.lungeHalf + siegeRangeBonusHalf(attacker);
      let best = null;
      for (let r = obj.row - 1; r <= obj.row + 1; r++) {
        for (let c = obj.col - 1; c <= obj.col + 1; c++) {
          if (!intangible && r === obj.row && c === obj.col) continue;
          if (r < 0 || r >= GRID_SIZE || c < 0 || c >= GRID_SIZE) continue;
          if (isMassiveAt(r, c)) continue;
          const p = findLungePath(attacker, { row: r, col: c }, effLungeHalf);
          if (p && (!best || p.costHalf < best.costHalf)) {
            best = { canHit: true, isLunge: p.costHalf > 0, costHalf: p.costHalf, path: p.path, standRow: r, standCol: c };
          }
        }
      }
      if (best) return best;
    }
    return { canHit: false, isLunge: false, costHalf: Infinity, path: null };
  }

  // Solar Palm PULL (Reel) eligibility on a Tile Stone or Phantasm (within 2px normally, 4px in Siege Mode; clear LOS)
  function getPalmPullInfoForObject(user, obj) {
    const isPhantasm = isPhantasmObject(obj);
    if (!isStructureObject(obj) && !isPhantasm) return null;
    const maxPullHalf = 4 + siegeRangeBonusHalf(user);
    const distHalf = calcGridDistHalf(user.row, user.col, obj.row, obj.col);
    if (distHalf === 0 || distHalf > maxPullHalf) return null;
    if (!hasLineOfSight(user.row, user.col, obj.row, obj.col, obj.id)) return null;
    if (isPhantasm) {
      const pullPath = findLungePath(user, obj, maxPullHalf);
      if (!pullPath) return null;
      return { distHalf, landRow: user.row, landCol: user.col, path: [...pullPath.path].reverse() };
    }
    if (Math.max(Math.abs(user.row - obj.row), Math.abs(user.col - obj.col)) <= 1) {
      const userTile = tileAt(user.row, user.col);
      if (userTile !== "mist" && userTile !== "cloud") return null;
      return { distHalf, landRow: user.row, landCol: user.col, dr: user.row - obj.row, dc: user.col - obj.col };
    }
    const stepR = Math.sign(obj.row - user.row);
    const stepC = Math.sign(obj.col - user.col);
    const landR = user.row + stepR;
    const landC = user.col + stepC;
    if (landR < 0 || landR >= GRID_SIZE || landC < 0 || landC >= GRID_SIZE) return null;
    return { distHalf, landRow: landR, landCol: landC, dr: -stepR, dc: -stepC };
  }

  // Enumerate all Tile Stone, enemy Scout Drone, & Phantasm targets valid for a given attack card from `user`
  function getAttackableObjectsForCard(user, card, copyKind = null) {
    if (!state.objects.length || !card) return [];
    const isMeleeOnly = copyKind === "melee_only";
    const isShotOnly = copyKind === "shot_only";
    const out = [];
    state.objects.forEach((obj) => {
      if (isPhantasmObject(obj)) {
        if (obj.hp <= 0) return;
        const shotBypassCover = Boolean(obj.airborne || card.smartShot || card.ignoresExistingCover || card.phasing || obj.hunted);
        const losOk = shotBypassCover || hasLineOfSight(user.row, user.col, obj.row, obj.col, obj.id);
        if (card.kind === "shot" || isShotOnly) {
          if (losOk) out.push({ obj, asShot: true, strike: null, pullInfo: null, intangible: false, isPhantasm: true });
        } else if (card.kind === "melee") {
          const strike = obj.airborne ? { canHit: false, isLunge: false, costHalf: Infinity, path: null } : getMeleeStrikeInfoForObject(user, obj, card);
          const pullInfo = (!obj.airborne && card.canPull && !strike.canHit) ? getPalmPullInfoForObject(user, obj) : null;
          const asThrow = !isMeleeOnly && !strike.canHit && !pullInfo && Boolean(card.throwable) && losOk;
          if (strike.canHit || pullInfo || asThrow) {
            out.push({ obj, asShot: asThrow, strike, pullInfo, intangible: false, isPhantasm: true });
          }
        }
        return;
      }
      if (isScoutDroneObject(obj)) {
        // Only enemy Scout Drones can be attacked!
        if (obj.ownerId === user.id) return;
        const shotBypassCover = Boolean(obj.airborne || card.smartShot || card.ignoresExistingCover || card.phasing);
        const losOk = shotBypassCover || hasLineOfSight(user.row, user.col, obj.row, obj.col, obj.id);
        if (card.kind === "shot" || isShotOnly) {
          if (losOk) out.push({ obj, asShot: true, strike: null, pullInfo: null, intangible: false, isDrone: true });
        } else if (card.kind === "melee") {
          const strike = obj.airborne ? { canHit: false, isLunge: false, costHalf: Infinity, path: null } : getMeleeStrikeInfoForObject(user, obj, card);
          const asThrow = !isMeleeOnly && !strike.canHit && Boolean(card.throwable) && losOk;
          if (strike.canHit || asThrow) {
            out.push({ obj, asShot: asThrow, strike, pullInfo: null, intangible: false, isDrone: true });
          }
        }
        return;
      }
      // PHASING attacks pass straight through structures like a ghost to hit HP directly!
      if (card.phasing) return;
      const intangible = isObjectIntangible(obj);
      // INTANGIBLE Structures cannot be hit/blocked by normal attacks — only Solar Palm can PUSH/PULL them!
      if (intangible && card.id !== "solar_palm") return;
      if (card.kind === "shot" || isShotOnly) {
        if (hasLineOfSight(user.row, user.col, obj.row, obj.col, obj.id)) {
          out.push({ obj, asShot: true, strike: null, pullInfo: null, intangible });
        }
      } else if (card.kind === "melee") {
        const strike = getMeleeStrikeInfoForObject(user, obj, card);
        const pullInfo = card.canPull ? getPalmPullInfoForObject(user, obj) : null;
        const asThrow = !intangible && !isMeleeOnly && !strike.canHit && Boolean(card.throwable) && hasLineOfSight(user.row, user.col, obj.row, obj.col, obj.id);
        if (strike.canHit || pullInfo || asThrow) {
          out.push({ obj, asShot: asThrow, strike, pullInfo, intangible });
        }
      }
    });
    return out;
  }

  // Determine what a tile becomes when hit by a CRATER attack (null = cannot be cratered, e.g. Void or Cloud)
  function getCraterResultTile(tileType) {
    if (tileType === "void" || tileType === "cloud") return null;
    if (tileType === "concrete") return "cracked";
    if (tileType === "metal") return "concrete";
    if (tileType === "ice" || tileType === "thin_ice") return "ocean";
    return "void";
  }

  // Enumerate all empty craterable tiles that a CRATER attack card can target!
  function getCraterableEmptyTiles(user, card, copyKind = null) {
    if (!user || !card || !card.crater) return [];
    const isMeleeOnly = copyKind === "melee_only";
    const isShotOnly = copyKind === "shot_only";
    const asShot = isShotOnly || card.kind === "shot" || (card.kind === "melee" && !isMeleeOnly && Boolean(card.throwable));
    const out = [];
    for (let r = 0; r < GRID_SIZE; r++) {
      for (let c = 0; c < GRID_SIZE; c++) {
        if (!getCraterResultTile(tileAt(r, c))) continue;
        if (state.units.p1.row === r && state.units.p1.col === c) continue;
        if (!isPveMode() && state.units.p2.row === r && state.units.p2.col === c) continue;
        if (state.objects.some((o) => o.row === r && o.col === c && (!isPhantasmObject(o) || o.hp > 0))) continue;
        if (asShot) {
          const bypassLos = Boolean(card.smartShot || card.ignoresExistingCover || card.phasing);
          if (!bypassLos && !hasLineOfSight(user.row, user.col, r, c)) continue;
          out.push({ row: r, col: c });
        } else if (card.kind === "melee") {
          const distHalf = calcGridDistHalf(user.row, user.col, r, c);
          const maxRange = Math.max(2, (card.lungeHalf || 0) + getSiegeRangeBonusHalf(user));
          if (distHalf <= maxRange) out.push({ row: r, col: c });
        }
      }
    }
    return out;
  }

  function refreshReachable() {
    if (!state.busy && !state.winnerId && !state.pendingAttack && !state.quickStepActive && !state.tileStonePlaceActive && !state.dronePlaceActive && !state.droneRepositionActive && !state.attackTargetSelect && !state.pushChoice && !isAdminBoardMode() && isMyTurn() && areOnlineClassesReady()) {
      state.reachable = computeReachable(state.activeSide);
    } else {
      state.reachable = new Map();
    }
  }

  // ---------------------------------------------------------------------------
  // Pixel-art sprite baker
  // ---------------------------------------------------------------------------
  function makeCanvas(w, h) {
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    return c;
  }

  function hexToRgb(hex) {
    const n = parseInt(hex.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }

  function setPx(data, w, x, y, rgb, a = 255) {
    if (x < 0 || y < 0 || x >= w) return;
    const i = (y * w + x) * 4;
    data[i] = rgb[0];
    data[i + 1] = rgb[1];
    data[i + 2] = rgb[2];
    data[i + 3] = a;
  }

  function octDist(x, y) { return Math.abs(x - CELL_C) + Math.abs(y - CELL_C); }
  function isOctInside(x, y) { return octDist(x, y) <= 35; }
  function isOctBorder(x, y) {
    if (!isOctInside(x, y)) return false;
    return x === 0 || y === 0 || x === CELL - 1 || y === CELL - 1 || octDist(x, y) >= 34.5;
  }
  function isOctBevelTL(x, y) { return x === 1 || y === 1 || (octDist(x, y) >= 33.5 && x + y < CELL - 1); }
  function isOctBevelBR(x, y) { return x === CELL - 2 || y === CELL - 2 || (octDist(x, y) >= 33.5 && x + y >= CELL - 1); }
  function isOctBevelTL2(x, y) { return x === 2 || y === 2 || (octDist(x, y) >= 32.5 && x + y < CELL - 1); }
  function isOctBevelBR2(x, y) { return x === CELL - 3 || y === CELL - 3 || (octDist(x, y) >= 32.5 && x + y >= CELL - 1); }

  function hash2D(x, y, seed = 0) {
    let n = (x * 374761393 + y * 668265263 + seed * 1442695041) | 0;
    n = (n ^ (n >> 13)) * 1274126177;
    return ((n ^ (n >> 16)) >>> 0) / 4294967295;
  }

  function smoothNoise2D(x, y, scale, seed) {
    const sx = x / scale, sy = y / scale;
    const x0 = Math.floor(sx), y0 = Math.floor(sy);
    const fx = sx - x0, fy = sy - y0;
    const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
    const a = hash2D(x0, y0, seed), b = hash2D(x0 + 1, y0, seed);
    const c = hash2D(x0, y0 + 1, seed), d = hash2D(x0 + 1, y0 + 1, seed);
    return (a + (b - a) * ux) * (1 - uy) + (c + (d - c) * ux) * uy;
  }

  const CONCRETE_PAL = [
    hexToRgb("#464a50"), hexToRgb("#5c6068"), hexToRgb("#72767e"),
    hexToRgb("#848890"), hexToRgb("#969aa2"), hexToRgb("#a5a9b1"),
    hexToRgb("#b6bac2"), hexToRgb("#c9cdd4"), hexToRgb("#d8dce2")
  ];

  function concreteShadeRgb(v) {
    if (v < 0.14) return CONCRETE_PAL[0];
    if (v < 0.28) return CONCRETE_PAL[1];
    if (v < 0.41) return CONCRETE_PAL[2];
    if (v < 0.52) return CONCRETE_PAL[3];
    if (v < 0.65) return CONCRETE_PAL[4];
    if (v < 0.77) return CONCRETE_PAL[5];
    if (v < 0.87) return CONCRETE_PAL[6];
    if (v < 0.94) return CONCRETE_PAL[7];
    return CONCRETE_PAL[8];
  }

  // Expansion Plaza poured-concrete slab shader (shared by Concrete & Cracked Concrete, 48x48)
  function sampleExpansionConcrete(x, y, weatheredShift = 0) {
    const dx = x - CELL_C, dy = y - CELL_C, od = octDist(x, y);
    const halfC = CELL / 2;
    const qx = x < halfC ? 0 : 1, qy = y < halfC ? 0 : 1;
    const qIdx = qx * 2 + qy;
    const qShift = qIdx === 0 ? 0.04 : qIdx === 3 ? -0.04 : (qx === 1 ? 0.015 : -0.015);
    const brush = (y & 1) ? 0.020 : -0.016;
    const seed = 37 + qx * 5 + qy * 13;

    const mottle = (smoothNoise2D(x, y, 8.5, seed) - 0.5) * 0.17;
    const fine = (hash2D(x, y, seed + 31) - 0.5) * 0.105;
    const pore = hash2D(x, y, seed + 79) < 0.028 ? -0.14 : (hash2D(x, y, seed + 97) > 0.974 ? 0.10 : 0);
    const dirLight = ((CELL_C - x) + (CELL_C - y)) * 0.0029;
    let v = 0.58 + weatheredShift + mottle + fine + pore + dirLight + qShift + brush;

    if (isOctBevelTL(x, y)) return concreteShadeRgb(((x === 1 && y <= 21) || (y === 1 && x <= 21) ? 0.96 : 0.89) + weatheredShift);
    if (isOctBevelBR(x, y)) return concreteShadeRgb(((x === CELL - 2 && y >= 26) || (y === CELL - 2 && x >= 26) ? 0.19 : 0.30) + weatheredShift);
    if (isOctBevelTL2(x, y)) return concreteShadeRgb(Math.min(0.86, v + 0.18));
    if (isOctBevelBR2(x, y)) return concreteShadeRgb(Math.max(0.28, v - 0.17));

    if (x === 23 || y === 23) return concreteShadeRgb(0.16);
    if (x === 24 || y === 24) return concreteShadeRgb(0.87 + weatheredShift);
    if (x === 22 || y === 22) v -= 0.12;
    if (Math.abs(dx) <= 3.2 && Math.abs(dy) <= 3.2 && (Math.abs(dx) + Math.abs(dy) <= 3.8)) v -= 0.14;
    return concreteShadeRgb(v);
  }

  function bakeConcreteTile() {
    const c = makeCanvas(CELL, CELL), ctx = c.getContext("2d"), img = ctx.createImageData(CELL, CELL), d = img.data;
    const cBorder = hexToRgb("#090b0f");
    for (let y = 0; y < CELL; y++) for (let x = 0; x < CELL; x++) {
      if (!isOctInside(x, y)) continue;
      if (isOctBorder(x, y)) { setPx(d, CELL, x, y, cBorder); continue; }
      setPx(d, CELL, x, y, sampleExpansionConcrete(x, y, 0));
    }
    ctx.putImageData(img, 0, 0); return c;
  }

  const COAL_CHUNKS = [
    { x: 10.2, y: 4.3, r: 1.05 }, { x: 17.8, y: 3.9, r: 0.95 }, { x: 24.1, y: 6.4, r: 1.00 },
    { x: 5.4, y: 9.8, r: 0.98 }, { x: 12.6, y: 9.1, r: 1.08 }, { x: 19.7, y: 10.3, r: 0.96 }, { x: 26.8, y: 11.7, r: 1.02 },
    { x: 3.9, y: 16.3, r: 0.96 }, { x: 9.8, y: 15.4, r: 1.04 }, { x: 16.4, y: 16.8, r: 1.12 }, { x: 23.2, y: 15.9, r: 0.97 }, { x: 28.1, y: 18.2, r: 0.94 },
    { x: 6.2, y: 22.1, r: 1.02 }, { x: 13.1, y: 22.8, r: 0.96 }, { x: 20.5, y: 22.3, r: 1.06 }, { x: 26.2, y: 23.9, r: 0.95 },
    { x: 10.4, y: 27.5, r: 0.98 }, { x: 17.3, y: 27.9, r: 1.04 }, { x: 23.1, y: 27.2, r: 0.95 }
  ].map((ch) => ({ x: ch.x * 1.5, y: ch.y * 1.5, r: ch.r }));
  const COAL_EMBERS = [
    { x: 8.5, y: 12.2, phase: 0.0, rad: 4.8 }, { x: 21.8, y: 19.4, phase: 2.1, rad: 5.2 },
    { x: 14.2, y: 25.2, phase: 4.3, rad: 4.5 }, { x: 22.5, y: 8.6, phase: 1.2, rad: 4.2 }, { x: 6.8, y: 20.5, phase: 3.5, rad: 4.0 }
  ].map((em) => ({ x: em.x * 1.5, y: em.y * 1.5, phase: em.phase, rad: em.rad * 1.5 }));

  function bakeCoalTile(fi) {
    const c = makeCanvas(CELL, CELL), ctx = c.getContext("2d"), img = ctx.createImageData(CELL, CELL), d = img.data;
    const animAngle = (fi / COAL_FRAMES) * Math.PI * 2;
    const cBorder = hexToRgb("#08090c"), cCrevice = hexToRgb("#0d0c0e"), cCoalDark = hexToRgb("#16171b");
    const cCoalMid = hexToRgb("#22242a"), cCoalHi = hexToRgb("#31343c"), cCoalSpec = hexToRgb("#41454f");
    const cEmberLow = hexToRgb("#541108"), cEmberMid = hexToRgb("#8f1f0c"), cEmberHot = hexToRgb("#cc3812");
    for (let y = 0; y < CELL; y++) for (let x = 0; x < CELL; x++) {
      if (!isOctInside(x, y)) continue;
      if (isOctBorder(x, y)) { setPx(d, CELL, x, y, cBorder); continue; }
      let d1 = 999, d2 = 999, best = COAL_CHUNKS[0];
      for (let i = 0; i < COAL_CHUNKS.length; i++) {
        const ch = COAL_CHUNKS[i], dist = Math.hypot(x - ch.x, y - ch.y) / ch.r;
        if (dist < d1) { d2 = d1; d1 = dist; best = ch; } else if (dist < d2) d2 = dist;
      }
      const seam = d2 - d1, grit = hash2D(x, y, 53);
      let rgb = cCoalMid;
      if (seam < 1.15) {
        let glow = 0;
        for (let i = 0; i < COAL_EMBERS.length; i++) {
          const em = COAL_EMBERS[i], ed = Math.hypot(x - em.x, y - em.y);
          if (ed < em.rad) glow = Math.max(glow, (1 - ed / em.rad) * (0.65 + 0.35 * Math.sin(animAngle + em.phase)));
        }
        const heat = glow + (Math.hypot(x - CELL_C, y - CELL_C) > 15.8 ? 0.28 : 0) + (1.15 - seam) * 0.28 + (grit - 0.5) * 0.25;
        rgb = heat > 0.96 ? cEmberHot : heat > 0.66 ? cEmberMid : heat > 0.42 ? cEmberLow : cCrevice;
      } else {
        const lx = x - best.x, ly = y - best.y;
        rgb = (lx < -0.6 && ly < -0.6 && d1 < 3.3) ? (grit > 0.62 ? cCoalSpec : cCoalHi) : (lx + ly < 0.9 && d1 < 4.3) ? (grit < 0.22 ? cCoalDark : cCoalMid) : cCoalDark;
      }
      setPx(d, CELL, x, y, rgb);
    }
    ctx.putImageData(img, 0, 0); return c;
  }

  const MAGMA_SHADOWS = [
    { x: 8.5, y: 9.0, rx: 8.0, ry: 6.2, phase: 0.4 }, { x: 23.0, y: 11.5, rx: 7.0, ry: 7.2, phase: 2.3 },
    { x: 13.0, y: 23.2, rx: 8.2, ry: 5.8, phase: 4.1 }, { x: 23.8, y: 23.8, rx: 6.2, ry: 5.5, phase: 1.5 }, { x: 7.0, y: 20.0, rx: 5.6, ry: 6.0, phase: 3.2 }
  ].map((s) => ({ x: s.x * 1.5, y: s.y * 1.5, rx: s.rx * 1.5, ry: s.ry * 1.5, phase: s.phase }));
  const MAGMA_BUBBLES = [
    { x: 11.5, y: 13.0, maxR: 2.6, offset: 0.00 }, { x: 21.0, y: 18.5, maxR: 2.8, offset: 0.34 }, { x: 16.0, y: 22.5, maxR: 2.3, offset: 0.68 }
  ].map((b) => ({ x: b.x * 1.5, y: b.y * 1.5, maxR: b.maxR * 1.5, offset: b.offset }));

  function bakeLavaTile(fi) {
    const c = makeCanvas(CELL, CELL), ctx = c.getContext("2d"), img = ctx.createImageData(CELL, CELL), d = img.data;
    const u = fi / LAVA_FRAMES, angle = u * Math.PI * 2;
    const cBorder = hexToRgb("#0a0506"), cAbyss = hexToRgb("#290503"), cShadow = hexToRgb("#540b03"), cDeepRed = hexToRgb("#941600");
    const cMagmaRed = hexToRgb("#cf2c00"), cOrange = hexToRgb("#fa5e00"), cGold = hexToRgb("#ffaa00"), cHotCore = hexToRgb("#fff275");
    for (let y = 0; y < CELL; y++) for (let x = 0; x < CELL; x++) {
      if (!isOctInside(x, y)) continue;
      if (isOctBorder(x, y)) { setPx(d, CELL, x, y, cBorder); continue; }
      const rimCool = Math.max(0, (Math.hypot(x - CELL_C, y - CELL_C) - 12.3) / 12.8) * 0.38;
      let heat = 0.67 - rimCool + Math.sin(x * 0.16 + y * 0.113 + angle) * 0.11 + Math.cos(x * 0.127 - y * 0.173 - angle) * 0.11 + (hash2D(x, y, 91) - 0.5) * 0.10;
      let shadowAmt = 0;
      for (let i = 0; i < MAGMA_SHADOWS.length; i++) {
        const s = MAGMA_SHADOWS[i], nd = Math.hypot((x - (s.x + Math.cos(angle + s.phase) * 1.65)) / s.rx, (y - (s.y + Math.sin(angle + s.phase) * 1.35)) / s.ry);
        if (nd < 1.0) shadowAmt = Math.max(shadowAmt, (1 - nd * nd) * (0.44 + 0.08 * Math.sin(angle + s.phase)));
      }
      heat -= shadowAmt;
      for (let i = 0; i < MAGMA_BUBBLES.length; i++) {
        const b = MAGMA_BUBBLES[i], life = (u + b.offset) % 1; if (life >= 0.44) continue;
        const p = life / 0.44, dist = Math.hypot(x - b.x, y - b.y);
        if (p < 0.72) {
          const swell = Math.sin((p / 0.72) * Math.PI * 0.5), curR = 1.0 + b.maxR * swell;
          if (dist <= curR + 1.35) {
            if (dist > curR - 0.65 && (x - b.x) + (y - b.y) > 0.75) heat -= 0.22 * swell;
            else if (dist <= curR) {
              const dome = 1 - (dist / curR) * (dist / curR);
              const glint = Math.hypot(x - (b.x - 0.85), y - (b.y - 0.85)) < curR * 0.45 ? 0.16 : 0;
              heat = Math.max(heat, 0.52 + dome * (0.36 * swell + 0.14) + glint * swell);
            }
          }
        } else {
          const pt = (p - 0.72) / 0.28, popR = b.maxR * (0.95 + pt * 0.18);
          if (dist < popR - 1.0) heat -= 0.36 * (1 - pt);
          else if (Math.abs(dist - popR) <= 0.95) heat = Math.max(heat, 0.96 - pt * 0.38);
        }
      }
      setPx(d, CELL, x, y, heat > 0.90 ? cHotCore : heat > 0.72 ? cGold : heat > 0.54 ? cOrange : heat > 0.38 ? cMagmaRed : heat > 0.24 ? cDeepRed : heat > 0.12 ? cShadow : cAbyss);
    }
    ctx.putImageData(img, 0, 0); return c;
  }

  // Dual-Bus Trace Matrix motherboard traces, gold vias & surface-mount SMD chips (48x48)
  const CIRCUIT_TRACES = [
    [[16, 2], [4, 14]], [[21, 2], [13, 10], [13, 18], [2, 18]], [[25, 2], [18, 9], [18, 21], [2, 21]],
    [[33, 3], [24, 12], [24, 18], [44, 18]], [[44, 24], [29, 24], [20, 33], [20, 45]],
    [[44, 28], [32, 28], [24, 36], [24, 45]], [[3, 30], [10, 30], [15, 35], [15, 45]], [[42, 35], [32, 45]]
  ].map((pts) => {
    const pixels = [];
    for (let i = 0; i < pts.length - 1; i++) {
      const [x0, y0] = pts[i], [x1, y1] = pts[i + 1], steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0));
      for (let s = 0; s <= steps; s++) {
        const px = Math.round(x0 + ((x1 - x0) * s) / Math.max(1, steps)), py = Math.round(y0 + ((y1 - y0) * s) / Math.max(1, steps));
        if (!pixels.length || pixels[pixels.length - 1][0] !== px || pixels[pixels.length - 1][1] !== py) pixels.push([px, py]);
      }
    }
    return pixels;
  });

  function bakeCircuitTile(fi) {
    const c = makeCanvas(CELL, CELL), ctx = c.getContext("2d"), img = ctx.createImageData(CELL, CELL), d = img.data;
    const u = fi / CIRCUIT_FRAMES;
    const cBorder = hexToRgb("#040905"), cPcbDeep = hexToRgb("#042a0a"), cPcbBase = hexToRgb("#084b14");
    const cPcbWeave = hexToRgb("#0a5918"), cPcbHi = hexToRgb("#0f6b1f");
    const cTrSh = hexToRgb("#05330c"), cTrBase = hexToRgb("#158a24"), cTrHi = hexToRgb("#28b83a");
    const cPulse = hexToRgb("#6dff82"), cPulseHot = hexToRgb("#dcffe2");
    const cGoldDk = hexToRgb("#8a6614"), cGold = hexToRgb("#d4a428"), cGoldHi = hexToRgb("#f7d463"), cHole = hexToRgb("#071209");
    const cIcOut = hexToRgb("#0b0d10"), cIcTop = hexToRgb("#272d36"), cSilv = hexToRgb("#aeb8c7"), cSilvHi = hexToRgb("#e6edf7");

    const okPx = (x, y) => x >= 0 && y >= 0 && x < CELL && y < CELL && isOctInside(x, y) && !isOctBorder(x, y);

    for (let y = 0; y < CELL; y++) for (let x = 0; x < CELL; x++) {
      if (!isOctInside(x, y)) continue;
      if (isOctBorder(x, y)) { setPx(d, CELL, x, y, cBorder); continue; }
      if (isOctBevelTL(x, y)) { setPx(d, CELL, x, y, cPcbHi); continue; }
      if (isOctBevelBR(x, y)) { setPx(d, CELL, x, y, cPcbDeep); continue; }
      const weave = ((x & 1) === 0 && (y & 1) === 0) || hash2D(x, y, 17) > 0.87;
      setPx(d, CELL, x, y, weave ? cPcbWeave : cPcbBase);
    }

    // Copper trace drop shadows + animated traveling pulses
    CIRCUIT_TRACES.forEach((pts) => pts.forEach(([tx, ty]) => { if (okPx(tx, ty + 1)) setPx(d, CELL, tx, ty + 1, cTrSh); }));
    CIRCUIT_TRACES.forEach((pts, ti) => {
      const pp = ((u + ti * 0.21) % 1) * (pts.length + 14) - 7, on = (ti % 2) === 0;
      pts.forEach(([tx, ty], i) => {
        if (!okPx(tx, ty)) return;
        const dp = Math.abs(i - pp);
        setPx(d, CELL, tx, ty, (on && dp < 1.2) ? cPulseHot : (on && dp < 3.0) ? cPulse : (on && dp < 4.8) ? cTrHi : cTrBase);
      });
    });

    // Gold-plated through-hole vias (crisp 3x3 ring pads with dark drill hole)
    const vias = [[9, 24], [36, 13], [29, 37], [19, 12], [35, 34]];
    for (let i = 0; i < vias.length; i++) {
      const [vx, vy] = vias[i];
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const tx = vx + dx, ty = vy + dy;
        if (!okPx(tx, ty)) continue;
        setPx(d, CELL, tx, ty, (dx === 0 && dy === 0) ? cHole : (dx + dy < 0) ? cGoldHi : (dx + dy > 0) ? cGoldDk : cGold);
      }
    }

    // Flat surface-mount SMD micro-components (scaled cleanly for 48x48)
    const smds = [[28, 6, true, true], [7, 33, false, false], [35, 20, true, false]];
    for (let i = 0; i < smds.length; i++) {
      const [x0, y0, horiz, goldCaps] = smds[i];
      const capHi = goldCaps ? cGoldHi : cSilvHi, capDk = goldCaps ? cGold : cSilv;
      if (horiz) {
        for (let dy = 0; dy < 3; dy++) for (let dx = 0; dx < 6; dx++) {
          if (okPx(x0 + dx, y0 + dy)) setPx(d, CELL, x0 + dx, y0 + dy, (dx === 0 || dx === 5) ? (dy === 0 ? capHi : capDk) : (dy === 0 ? cIcTop : dy === 1 ? cIcTop : cIcOut));
        }
      } else {
        for (let dy = 0; dy < 6; dy++) for (let dx = 0; dx < 3; dx++) {
          if (okPx(x0 + dx, y0 + dy)) setPx(d, CELL, x0 + dx, y0 + dy, (dy === 0 || dy === 5) ? (dx === 0 ? capHi : capDk) : (dx <= 1 ? cIcTop : cIcOut));
        }
      }
    }
    ctx.putImageData(img, 0, 0); return c;
  }

  function bakeMagnetTile(fi) {
    const c = makeCanvas(CELL, CELL), ctx = c.getContext("2d"), img = ctx.createImageData(CELL, CELL), d = img.data;
    const u = fi / MAGNET_FRAMES;
    const R_BASIN = 15.3, R_CORE = 9.6;
    const cBd = hexToRgb("#07090e");
    const DK = ["#0d1017","#171c27","#222a39","#313b4f","#455168"].map(hexToRgb);
    const SV = ["#3d4654","#5a6578","#7e8ba0","#a8b5c7","#d4e0ed","#f0f6fc"].map(hexToRgb);
    const RD = ["#47090e","#7d121c","#b81d29","#df343f","#ff6668","#ffb3ad"].map(hexToRgb);
    const BL = ["#091347","#122680","#1e46bd","#356be8","#6ca0ff","#b8d6ff"].map(hexToRgb);
    const FLX_R = hexToRgb("#ff7a8a"), FLX_R2 = hexToRgb("#ffd1d8");
    const FLX_B = hexToRgb("#7cb2ff"), FLX_B2 = hexToRgb("#d4e6ff");
    const cGrate = hexToRgb("#3a3f4a"), cGrateHi = hexToRgb("#59606e");
    const lerpRgb = (a, b, t) => {
      const k = Math.max(0, Math.min(1, t));
      return [Math.round(a[0] + (b[0] - a[0]) * k), Math.round(a[1] + (b[1] - a[1]) * k), Math.round(a[2] + (b[2] - a[2]) * k)];
    };
    const brushed = (x, y) => (hash2D(x, y, 41) - 0.5) * 0.22 + (Math.abs((x - y) + 4.5) < 6 ? 0.24 : 0);
    const pick = (pal, v) => pal[Math.max(0, Math.min(pal.length - 1, Math.floor(v * pal.length)))];
    const ringInten = (r, p) => {
      const startR = R_BASIN + 1.25, endR = R_CORE - 0.85, wr = startR - p * (startR - endR);
      const edgeFade = Math.min(1, Math.max(0, (R_BASIN + 0.5 - r) / 1.5)) * Math.min(1, Math.max(0, (r - (R_CORE - 0.35)) / 1.25));
      const timeFade = Math.sin(p * Math.PI), diff = r - wr, sigma = 0.92;
      return Math.exp(-(diff * diff) / (2 * sigma * sigma)) * (0.25 + 0.75 * timeFade) * (0.35 + 0.65 * edgeFade);
    };

    for (let y = 0; y < CELL; y++) for (let x = 0; x < CELL; x++) {
      if (!isOctInside(x, y)) continue;
      if (isOctBorder(x, y)) { setPx(d, CELL, x, y, cBd); continue; }
      const dx = x - CELL_C, dy = y - CELL_C, adx = Math.abs(dx), ady = Math.abs(dy);
      const r = Math.hypot(dx, dy), diag = dx + dy;

      // 1. Outer chamfered red (top-left) & blue (bottom-right) steel pole housing
      if (r >= R_BASIN) {
        if (r < R_BASIN + 1.5) { setPx(d, CELL, x, y, diag < 0 ? DK[0] : SV[3]); continue; }
        if (Math.abs(diag) <= 1.85) { setPx(d, CELL, x, y, Math.abs(diag) < 0.70 ? SV[3] : DK[0]); continue; }
        const pal = diag < 0 ? RD : BL;
        const bevel = isOctBevelTL(x, y) ? 0.25 : isOctBevelBR(x, y) ? -0.25 : 0;
        const isTab = (adx <= 3.4 && ady >= 18.2) || (ady <= 3.4 && adx >= 18.2);
        setPx(d, CELL, x, y, isTab ? SV[3] : pick(pal, 0.50 + brushed(x, y) * 0.35 + bevel));
        continue;
      }

      // 2. Solid non-blinking reversed split core (Blue top-left, Red bottom-right)
      if (r <= R_CORE) {
        if (r > R_CORE - 1.45) {
          const baseCol = diag < 0 ? SV[4] : DK[2];
          const absorb = Math.max(ringInten(R_CORE + 0.25, u), ringInten(R_CORE + 0.25, (u + 0.5) % 1));
          setPx(d, CELL, x, y, lerpRgb(baseCol, diag < 0 ? FLX_R : FLX_B, absorb * 0.35));
          continue;
        }
        if (Math.abs(diag) <= 1.05) { setPx(d, CELL, x, y, DK[0]); continue; }
        const pal = diag > 0 ? RD : BL, innerR = R_CORE - 1.45;
        const bevel = (r > innerR - 1.4) ? (diag < 0 ? 0.20 : -0.22) : 0;
        setPx(d, CELL, x, y, pick(pal, 0.54 + brushed(x, y) * 0.30 + bevel));
        continue;
      }

      // 3. Recessed flux trench with smooth dual inward rings flowing UNDER a thin Fan-style wire grate
      const nearLipSh = r > R_BASIN - 1.8 && diag < 0;
      const nearCoreSh = r < R_CORE + 1.5 && diag > 0;
      const baseWell = (nearLipSh || nearCoreSh) ? DK[0] : ((x + y) & 1 ? DK[0] : DK[1]);
      const inten = Math.max(ringInten(r, u), ringInten(r, (u + 0.5) % 1));
      const midGlow = diag < 0 ? FLX_R : FLX_B, hiGlow = diag < 0 ? FLX_R2 : FLX_B2;
      let col = inten <= 0.03 ? baseWell : inten < 0.68 ? lerpRgb(baseWell, midGlow, inten / 0.68) : lerpRgb(midGlow, hiGlow, (inten - 0.68) / 0.32);

      // Thin criss-cross wire grate over the recessed basin (matches Fan Tile grate)
      if (x % 6 === 0 || y % 6 === 0) {
        const gBase = ((x + y) % 12 === 0) ? cGrateHi : cGrate;
        col = lerpRgb(gBase, midGlow, inten * 0.18);
      }
      setPx(d, CELL, x, y, col);
    }
    ctx.putImageData(img, 0, 0); return c;
  }

  function bakeSoilTile(fi) {
    const c = makeCanvas(CELL, CELL), ctx = c.getContext("2d"), img = ctx.createImageData(CELL, CELL), d = img.data;
    const ang = (fi / EARTH_FRAMES) * Math.PI * 2;
    const okPx = (x, y) => x >= 0 && y >= 0 && x < CELL && y < CELL && isOctInside(x, y) && !isOctBorder(x, y);
    const cBorder = hexToRgb("#0a0704");
    const SOIL = ["#2c1507","#42220d","#592f14","#713f1c","#895128","#a0653a","#b77b4e"].map(hexToRgb);
    const soilShade = (v) => SOIL[v < 0.16 ? 0 : v < 0.30 ? 1 : v < 0.46 ? 2 : v < 0.62 ? 3 : v < 0.76 ? 4 : v < 0.89 ? 5 : 6];
    const G = ["#132b09","#1e4210","#2d6319","#438722","#61ad2f","#86cf42","#b2eb65"].map(hexToRgb);
    const ST_DK = hexToRgb("#504b45"), ST_MD = hexToRgb("#7d776f"), ST_HI = hexToRgb("#b4aea3");
    const ST2_DK = hexToRgb("#5d5348"), ST2_MD = hexToRgb("#8c8071"), ST2_HI = hexToRgb("#c4b9a8");
    const BK_DK = hexToRgb("#4c2e15"), BK_MD = hexToRgb("#855a30"), BK_LT = hexToRgb("#b58854"), BK_HI = hexToRgb("#dbba88");
    const FL_HI = hexToRgb("#ffb3d9"), FL_MD = hexToRgb("#ff6eb0"), FL_DK = hexToRgb("#d93d84"), FL_CT = hexToRgb("#ffe86e");

    // 1. Textured warm topsoil base (static, 48x48)
    for (let y = 0; y < CELL; y++) for (let x = 0; x < CELL; x++) {
      if (!isOctInside(x, y)) continue;
      if (isOctBorder(x, y)) { setPx(d, CELL, x, y, cBorder); continue; }
      const tl = isOctBevelTL(x, y) ? 0.18 : 0;
      const br = isOctBevelBR(x, y) ? -0.22 : 0;
      const clod = (smoothNoise2D(x, y, 7.6, 29) - 0.5) * 0.30;
      const grit = (hash2D(x, y, 70) - 0.5) * 0.14;
      const spec = hash2D(x, y, 102) < 0.04 ? -0.14 : (hash2D(x, y, 118) > 0.96 ? 0.12 : 0);
      const dir = ((CELL_C - x) + (CELL_C - y)) * 0.0034;
      setPx(d, CELL, x, y, soilShade(0.45 + tl + br + clod + grit + spec + dir));
    }

    // Gentle travelling wind breeze at (x, y): soft 0..+1.55px tip sway
    const breezeAt = (x, y) => (Math.sin(ang - (x * 0.095 + y * 0.035)) * 0.5 + 0.5) * 1.55;

    // Helper: zoomed-in curved crisp grass blade clipped cleanly inside the top edge (tips finish at y >= 3)
    const drawBigBlade = (bx, by, h, bend, wideBase, tone, onDirt) => {
      const effH = Math.min(h, Math.max(3, by - 3));
      const effBend = bend + breezeAt(bx, by);
      const shCol = onDirt ? SOIL[0] : G[0];
      if (okPx(bx, by + 1)) setPx(d, CELL, bx, by + 1, shCol);
      if (wideBase && okPx(bx + 1, by + 1)) setPx(d, CELL, bx + 1, by + 1, shCol);
      const ramp = tone === 0 ? [0, 1, 2, 2, 3] : tone === 1 ? [1, 2, 3, 4, 5] : [1, 3, 4, 5, 6];
      const shSide = effBend >= 0 ? 1 : -1;
      const inSafe = (tx, ty) => okPx(tx, ty) && ty >= 3;
      for (let i = 0; i < effH; i++) {
        const t = i / Math.max(1, effH - 1), x = Math.round(bx + effBend * t * t), y = by - i;
        const isWide = wideBase && t < 0.54;
        const sx = isWide ? (shSide > 0 ? x + 2 : x - 1) : (x + shSide);
        if (i > 0 && i < effH - 1 && inSafe(sx, y)) setPx(d, CELL, sx, y, shCol);
      }
      for (let i = 0; i < effH; i++) {
        const t = i / Math.max(1, effH - 1), x = Math.round(bx + effBend * t * t), y = by - i;
        const ci = ramp[Math.min(ramp.length - 1, Math.floor(t * ramp.length))];
        const isWide = wideBase && t < 0.54;
        if (isWide) {
          const cHi = G[Math.min(G.length - 1, ci + (tone === 2 && t > 0.2 ? 1 : 0))];
          const cLo = G[Math.max(0, ci - 1)];
          if (inSafe(x, y)) setPx(d, CELL, x, y, cHi);
          if (inSafe(x + 1, y)) setPx(d, CELL, x + 1, y, cLo);
        } else if (inSafe(x, y)) {
          setPx(d, CELL, x, y, G[ci]);
        }
      }
    };

    // 2. Dense zero-dirt Wildwood grass clumps (top clump tucked cleanly below y >= 7)
    const zones = [[13.5, 33.0, 12.2, 11.2], [24.0, 14.5, 10.2, 5.6]];
    const mask = new Uint8Array(CELL * CELL), seed = 53;
    for (let y = 7; y < CELL; y++) for (let x = 0; x < CELL; x++) {
      if (!okPx(x, y)) continue;
      const n = smoothNoise2D(x, y, 6.4, seed), f = hash2D(x, y, seed + 13);
      let val = 0;
      for (const [zx, zy, rx, ry] of zones) {
        const nd = Math.hypot((x - zx) / rx, (y - zy) / ry) + (n - 0.5) * 0.42 + (f - 0.5) * 0.10;
        if (nd < 1) val = Math.max(val, 1 - nd);
      }
      if (val > 0.18) { mask[y * CELL + x] = 1; setPx(d, CELL, x, y, f < 0.65 ? G[0] : G[1]); }
      else if (val > 0.05) setPx(d, CELL, x, y, SOIL[0]);
    }
    const roots = [];
    for (let by = 9; by < CELL - 2; by += 4) for (let bx = 3; bx < CELL - 3; bx += 4) {
      const jx = bx + Math.round((hash2D(bx, by, seed + 41) - 0.5) * 2.5);
      const jy = by + Math.round((hash2D(bx, by, seed + 47) - 0.5) * 2.5);
      if (jy < 9 || !okPx(jx, jy) || !mask[jy * CELL + jx]) continue;
      const r1 = hash2D(bx, by, seed + 61), r2 = hash2D(bx, by, seed + 73), r3 = hash2D(bx, by, seed + 89);
      roots.push({ x: jx, y: jy, h: 7 + Math.floor(r1 * 5), bend: (r2 - 0.5) * 7.2, wide: r3 > 0.42, tone: r1 > 0.52 ? 2 : (r1 > 0.20 ? 1 : 0) });
    }
    roots.sort((a, b) => a.y - b.y);
    for (const rt of roots) drawBigBlade(rt.x - 1, rt.y, Math.max(6, rt.h - 2), -rt.bend * 0.7, false, 0, false);
    for (const rt of roots) drawBigBlade(rt.x, rt.y, rt.h, rt.bend, rt.wide, rt.tone, false);

    // 3. Small faceted stones (crisp 48x48 rock clusters)
    const drawStone = (cx, cy, size, warm) => {
      const dk = warm ? ST2_DK : ST_DK, md = warm ? ST2_MD : ST_MD, hi = warm ? ST2_HI : ST_HI;
      const pts = size === 0
        ? [[-1,1,SOIL[0]],[0,1,SOIL[0]],[1,1,SOIL[0]],[-1,-1,hi],[0,-1,hi],[1,-1,md],[-1,0,md],[0,0,md],[1,0,dk]]
        : [[-2,2,SOIL[0]],[-1,2,SOIL[0]],[0,2,SOIL[0]],[1,2,SOIL[0]],[2,1,SOIL[0]],
           [-1,-2,hi],[0,-2,hi],[1,-2,md],[-2,-1,hi],[-1,-1,hi],[0,-1,md],[1,-1,md],[2,-1,dk],
           [-2,0,md],[-1,0,md],[0,0,md],[1,0,dk],[2,0,dk],[-1,1,dk],[0,1,dk],[1,1,dk]];
      for (const [dx, dy, col] of pts) if (okPx(cx + dx, cy + dy)) setPx(d, CELL, cx + dx, cy + dy, col);
    };
    drawStone(18, 21, 1, true);
    drawStone(37, 15, 1, false);
    drawStone(29, 39, 0, false);

    // 4. Chunky fallen wooden stick with Y-fork & shadow (scaled cleanly 1.5x)
    const sx = 30, sy = 28;
    for (let i = -7; i <= 7; i++) {
      const bx = sx + i, by = sy - Math.round(i * 0.52);
      if (okPx(bx, by + 2)) setPx(d, CELL, bx, by + 2, SOIL[0]);
      if (okPx(bx, by + 1)) setPx(d, CELL, bx, by + 1, (i & 1) ? BK_DK : BK_MD);
      if (okPx(bx, by)) setPx(d, CELL, bx, by, (i % 3 === 0) ? BK_HI : BK_LT);
      if (okPx(bx, by - 1)) setPx(d, CELL, bx, by - 1, (i & 1) ? BK_HI : BK_LT);
    }
    // Y-fork branch jutting up-left from mid-stick
    const fork = [[-2,-2,BK_MD],[-3,-3,BK_HI],[-3,-2,BK_DK],[-4,-4,BK_HI],[-4,-3,BK_MD],[-5,-5,BK_LT],[-5,-4,BK_DK],[-2,-1,SOIL[0]]];
    for (const [dx, dy, col] of fork) if (okPx(sx + dx, sy + dy)) setPx(d, CELL, sx + dx, sy + dy, col);

    // 5. Bold loose stray grass tufts on open dirt (gently swaying with the same breeze)
    const drawTuft = (bx, by, style) => {
      if (style === 0) {
        drawBigBlade(bx - 2, by, 7, -3.2, false, 1, true);
        drawBigBlade(bx + 2, by, 7, 3.4, false, 2, true);
        drawBigBlade(bx, by + 1, 9, -0.8, true, 2, true);
      } else if (style === 1) {
        drawBigBlade(bx - 1, by, 9, -3.6, true, 2, true);
        drawBigBlade(bx + 2, by, 6, 2.8, false, 1, true);
      } else {
        drawBigBlade(bx - 2, by, 6, -2.6, false, 1, true);
        drawBigBlade(bx + 1, by, 9, 3.2, true, 2, true);
      }
    };
    drawTuft(37, 24, 1);
    drawTuft(34, 37, 2);
    drawTuft(10, 20, 0);

    // 6. Small pink meadow flower nestled off-center in lower-left grass (subtle 1px wind nod)
    const fShift = Math.sin(ang - (12 * 0.095 + 33 * 0.035)) > 0.55 ? 1 : 0;
    const fx = 12 + fShift, fy = 33;
    if (okPx(12, 36)) setPx(d, CELL, 12, 36, G[0]);
    if (okPx(12, 35)) setPx(d, CELL, 12, 35, G[2]);
    for (const [dx, dy, col] of [
      [0,-2,FL_HI],[-1,-1,FL_HI],[0,-1,FL_HI],[1,-1,FL_MD],
      [-2,0,FL_HI],[-1,0,FL_MD],[0,0,FL_CT],[1,0,FL_MD],[2,0,FL_DK],
      [-1,1,FL_MD],[0,1,FL_DK],[1,1,FL_DK],[0,2,FL_DK]
    ]) {
      if (okPx(fx + dx, fy + dy)) setPx(d, CELL, fx + dx, fy + dy, col);
    }

    ctx.putImageData(img, 0, 0); return c;
  }

  function drawFishShadow(d, fx, fy, vx, vy, wag, fc, fs) {
    const ln = Math.hypot(vx, vy) || 1, dx = vx / ln, dy = vy / ln, pxD = -dy, pyD = dx;
    const pts = [
      [3.3,0,0],[2.3,0,1],[1.4,0,1],[1.2,1.0,0],[1.2,-1.0,0],
      [0.4,0,1],[0.4,1.1,0],[0.4,-1.1,0],[-0.6,0,1],[-0.6,0.9,0],[-0.6,-0.9,0],
      [-1.7,0.3*wag,1],[-2.9,0.75*wag,0],[-3.9,1.25*wag+1.0,0],[-3.9,1.25*wag-1.0,0]
    ];
    for (const [al, ac, cr] of pts) {
      const rx = Math.round(fx + dx * al + pxD * ac), ry = Math.round(fy + dy * al + pyD * ac);
      if (isOctInside(rx, ry) && !isOctBorder(rx, ry)) setPx(d, CELL, rx, ry, cr ? fc : fs);
    }
  }

  function bakeOceanTile(fi) {
    const c = makeCanvas(CELL, CELL), ctx = c.getContext("2d"), img = ctx.createImageData(CELL, CELL), d = img.data;
    const ang = (fi / OCEAN_FRAMES) * Math.PI * 2;
    const bd = hexToRgb("#040b14"), ed = hexToRgb("#04264a"), dp = hexToRgb("#053363"), md = hexToRgb("#084582"), lt = hexToRgb("#0c579e"), rp = hexToRgb("#146ec2");
    const fc = hexToRgb("#021630"), fs = hexToRgb("#042347");
    for (let y = 0; y < CELL; y++) for (let x = 0; x < CELL; x++) {
      if (!isOctInside(x, y)) continue;
      if (isOctBorder(x, y)) { setPx(d, CELL, x, y, bd); continue; }
      const isE = isOctBevelTL(x, y) || isOctBevelBR(x, y);
      const wv = Math.sin(x * 0.187 + y * 0.28 - ang) * 0.5 + Math.cos(x * 0.127 - y * 0.233 + ang) * 0.35;
      const v = (1 - Math.max(0, (Math.hypot(x - CELL_C, y - CELL_C) - 7.5) / 19.5) * 0.48) + wv * 0.22 + (hash2D(x, y, 83) - 0.5) * 0.08;
      setPx(d, CELL, x, y, isE ? ed : v > 1.18 ? rp : v > 0.88 ? lt : v > 0.62 ? md : dp);
    }
    drawFishShadow(d, 20.2 + Math.cos(ang) * 8.6, 18.3 + Math.sin(ang) * 5.4, -Math.sin(ang) * 8.6, Math.cos(ang) * 5.4, Math.sin(ang * 4), fc, fs);
    const a2 = -ang + 2.2;
    drawFishShadow(d, 27.3 + Math.cos(a2) * 7.8, 30.9 + Math.sin(a2) * 4.8, Math.sin(a2) * 7.8, -Math.cos(a2) * 4.8, Math.sin(ang * 4 + 1.7), fc, fs);
    ctx.putImageData(img, 0, 0); return c;
  }

  // Swatch-friendly transparent Void icon (2D/3D boards punch Void out completely to reveal the Matrix background)
  function bakeVoidTile() {
    const c = makeCanvas(CELL, CELL), ctx = c.getContext("2d"), img = ctx.createImageData(CELL, CELL), d = img.data;
    const rim = hexToRgb("#4f6b7a");
    const tint = hexToRgb("#061016");
    for (let y = 0; y < CELL; y++) for (let x = 0; x < CELL; x++) {
      if (!isOctInside(x, y)) continue;
      if (isOctBorder(x, y)) {
        if (((x + y) % 6) < 3) setPx(d, CELL, x, y, rim, 195);
      } else {
        setPx(d, CELL, x, y, tint, 58);
      }
    }
    ctx.putImageData(img, 0, 0); return c;
  }

  function bakeVoidHalfSpace() {
    const c = makeCanvas(HALF_DIAM, HALF_DIAM);
    return c;
  }

  // Sharpened 24x24 Machined Armored Junction Half-Space (stepped bevels, recessed seam, inner plate & metallic studs)
  function bakeHalfSpace() {
    const c = makeCanvas(HALF_DIAM, HALF_DIAM), ctx = c.getContext("2d"), img = ctx.createImageData(HALF_DIAM, HALF_DIAM), d = img.data;
    const hc = (HALF_DIAM - 1) / 2; // 11.5
    const bd = hexToRgb("#07090d");
    const rimHi = hexToRgb("#68707d"), rimLt = hexToRgb("#505663"), rimMid = hexToRgb("#3a3f4a");
    const rimDk = hexToRgb("#262a33"), rimLo = hexToRgb("#181b21");
    const groove = hexToRgb("#111319");
    const capHi = hexToRgb("#5d6472"), capMid = hexToRgb("#404551"), capDk = hexToRgb("#2a2e37");
    const studHi = hexToRgb("#8a94a6"), studDk = hexToRgb("#1b1f27");

    for (let y = 0; y < HALF_DIAM; y++) for (let x = 0; x < HALF_DIAM; x++) {
      const dx = x - hc, dy = y - hc;
      const md = Math.abs(dx) + Math.abs(dy);
      if (md > 12) continue;
      const tl = (dx + dy) < 0;
      const grain = (hash2D(x, y, 19) - 0.5) * 0.1;
      let col;
      if (md >= 11.0) {
        col = bd;
      } else if (md >= 9.6) {
        // Sharp outer directional chamfer bevel
        col = tl ? (dx < 0 && dy < 0 ? rimHi : rimLt) : (dx > 0 && dy > 0 ? rimLo : rimDk);
      } else if (md >= 7.2) {
        // Brushed outer armor collar
        col = tl ? (grain > 0.02 ? rimLt : rimMid) : (grain < -0.02 ? rimDk : rimMid);
      } else if (md >= 6.0) {
        // Recessed machined groove
        col = groove;
      } else if (md >= 4.7) {
        // Raised inner diamond plate bevel
        col = tl ? capHi : capDk;
      } else {
        // Center machined cap
        col = md <= 1.5 ? (tl ? studHi : capHi) : (tl ? capMid : (grain < 0 ? capDk : capMid));
      }
      // Four tiny corner anchor rivets inside the collar
      if (Math.abs(Math.abs(dx) - 4.0) <= 0.6 && Math.abs(Math.abs(dy) - 4.0) <= 0.6) {
        col = tl ? studHi : studDk;
      }
      setPx(d, HALF_DIAM, x, y, col);
    }
    ctx.putImageData(img, 0, 0); return c;
  }

  // ---------------------------------------------------------------------------
  // Cyber-Fighter Character Sprites (3D Front Idle, Back Idle, Same-Space Clash)
  // & Front-Facing Stealth V-Brow Helmet Icons (2D Top-Down + HUD Swatches)
  // ---------------------------------------------------------------------------
  const CHAR_W = 36, CHAR_H = 42;
  const CHAR_IDLE_BEAT = 11;
  const CHAR_IDLE_TL = [1, 2, 2, 2, 3, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  const CHAR_IDLE_TOTAL = CHAR_IDLE_TL.length * CHAR_IDLE_BEAT;
  const CLASH_SHOVE_TL = [0, 1];
  const CLASH_SHOVE_BEAT = 7;
  const HELMET_FRAMES = 8;

  const CHAR_PALETTES = {
    cyan: {
      k: hexToRgb("#04070d"), 0: hexToRgb("#0b1220"), 1: hexToRgb("#162338"),
      2: hexToRgb("#263957"), 3: hexToRgb("#3f5b82"), 4: hexToRgb("#6f93bf"),
      d: hexToRgb("#0b4661"), n: hexToRgb("#00d2ff"), h: hexToRgb("#7cf5ff"), w: hexToRgb("#ebfeff"),
      glowCss: "rgba(0, 210, 255, 0.24)", sparkCss: "#7cf5ff"
    },
    green: {
      k: hexToRgb("#040a06"), 0: hexToRgb("#0b1a12"), 1: hexToRgb("#152c20"),
      2: hexToRgb("#234433"), 3: hexToRgb("#396851"), 4: hexToRgb("#639b7e"),
      d: hexToRgb("#0c4d2a"), n: hexToRgb("#18ee78"), h: hexToRgb("#82ffb8"), w: hexToRgb("#ecfff4"),
      glowCss: "rgba(24, 238, 120, 0.22)", sparkCss: "#82ffb8"
    },
    red: {
      k: hexToRgb("#0d0406"), 0: hexToRgb("#1c0d12"), 1: hexToRgb("#2e1820"),
      2: hexToRgb("#462531"), 3: hexToRgb("#693949"), 4: hexToRgb("#965b6e"),
      d: hexToRgb("#63101e"), n: hexToRgb("#ff2846"), h: hexToRgb("#ff7d90"), w: hexToRgb("#ffe8ec"),
      glowCss: "rgba(255, 40, 70, 0.24)", sparkCss: "#ff7d90"
    }
  };
  let P1_PAL_KEY = hasUnlockedPaletteSwap() ? loadSavedP1Palette() : "cyan";
  let P2_PAL_KEY = PALETTE_CYCLE[(PALETTE_CYCLE.indexOf(P1_PAL_KEY) + 1) % PALETTE_CYCLE.length];

  // 20x20 Option #2 Stealth V-Brow Helmet Icon (2D battlefield & HUD swatches)
  const HELMET_2D_ROWS = [
    ".......kkkkkk.......",
    "......k344443k......",
    ".....k23444432k.....",
    "....k23n3223n32k....",
    "...k123h2222h321k...",
    "...k122n2112n221k...",
    "..k12221111112221k..",
    "..k110kk1111kk011k..",
    ".k210kwwk00khhk012k.",
    ".knh0khnnkknhhk0hnk.",
    ".k210knhnnnnnhk012k.",
    ".k100kdnnhhnndk001k.",
    "..k110kkkkkkkk011k..",
    "..k23210011001232k..",
    "...k23210kk01232k...",
    "....k1221221221k....",
    ".....k12333321k.....",
    "......k012210k......",
    ".......kk00kk.......",
    ".........kk........."
  ];

  // Finalized 36x42 Front-View Idle frames (locked head, Paint-edited)
  const CHAR_FRONT_FRAMES = [
    [
      "....................................",
      "....................................",
      "....................................",
      "....................................",
      "............kkkkkkkkkk..............",
      "............k3344whn30kk............",
      "............k233whn44321k...........",
      "............k223220234321k..........",
      ".............k22nh02222221..........",
      ".............kkknh0nnnhwwk..........",
      "..............kknh0nnnhhnk..........",
      "..............k12112nnnnk1..........",
      "...............k1222d3331...........",
      "...........kkkkk01dd3331k...........",
      "..........k23432k1223322kk..........",
      ".........k234nh2k234nhh232k.........",
      ".........k122221k12nhwwh232k........",
      "........k01n1n11k12nhwwhk12k........",
      ".......k012n1k.k012dn21n1kkkkkk.....",
      "......kk234n2k.k0121n11n0kk444kk....",
      ".....k234nhn2k..k01dnhhn0k44443kk...",
      ".....k2332221k..k01nhwwh1k44432hk...",
      ".....k122221kk..k12222221kk342wnk...",
      ".....khwh2213k..k123nh321k122hnk....",
      ".....knhn2343k..k1222221k.kkkkk.....",
      ".....k2224441k..k0122210k...........",
      "......k13441k..k12n1k12n1k..........",
      ".......kkkkk..k1210k..k1210kkk......",
      ".............k23nn2k..k234n2nhk.....",
      ".............34nhwhk...k234nhwhk....",
      "............k322221k...k2332222.....",
      "...........k321221k.....k23321k.....",
      "..........232nhn21......k232nhnk....",
      ".........232hhw221......k2322hwhk...",
      "........k23222210k......k2322222....",
      ".......k23432210k.......k23432221...",
      "......k234322210k.......k234322221..",
      ".....knhnhwhwhnhk.......knhnhnhwhwk.",
      ".....k112222211kk.......k112222211k.",
      "......kkkkkkkkkk.........kkkkkkkkk..",
      "....................................",
      "...................................."
    ],
    [
      "....................................",
      "....................................",
      "....................................",
      "....................................",
      "............kkkkkkkkkk..............",
      "............k3344whn30kk............",
      "............k233whn44321k...........",
      "............k223220234321k..........",
      ".............k22nh02222221..........",
      ".............kkknh0nnnhwwk..........",
      "..............kknh0nnnhhnk..........",
      "..............k12112nnnnk1..........",
      "...............k1222d3331...........",
      "...........kkkkk01dd3331k...........",
      "..........k23432k11223322k..........",
      ".........k234nh2k2234nhh22k.........",
      ".........k122221k112nhwwh2kk........",
      "........k01n1n11k112nhwwh2kk........",
      ".......k012n1k.k0112dn21nkkkkkk.....",
      "......kk234n2k.k0121n11n0kk444kk....",
      ".....k234nhn2k..k01dnhhn0k44443kk...",
      ".....k2332221k..k01nhwwh1k44432hk...",
      ".....k122221kk..k12222221kk342wnk...",
      ".....khwh2213k..k123nh321k122hnk....",
      ".....knhn2343k..k1222221k.kkkkk.....",
      ".....k2224441k..k0122210k...........",
      "......k13441k..k12n1k12n1k..........",
      ".......kkkkk..k1210k..k1210kkk......",
      ".............k23nn2k..k234n2nhk.....",
      ".............34nhwhk...k234nhwhk....",
      "............k322221k...k2332222.....",
      "...........k321221k.....k23321k.....",
      "..........232nhn21......k232nhnk....",
      ".........232hhw221......k2322hwhk...",
      "........k23222210k......k2322222....",
      ".......k23432210k.......k23432221...",
      "......k234322210k.......k234322221..",
      ".....knhnhwhwhnhk.......knhnhnhwhwk.",
      ".....k112222211kk.......k112222211k.",
      "......kkkkkkkkkk.........kkkkkkkkk..",
      "....................................",
      "...................................."
    ],
    [
      "....................................",
      "....................................",
      "....................................",
      "....................................",
      "............kkkkkkkkkk..............",
      "............k3344whn30kk............",
      "............k233whn44321k...........",
      "............k223220234321k..........",
      ".............k22nh02222221..........",
      ".............kkknh0nnnhwwk..........",
      "..............kknh0nnnhhnk..........",
      "..............k12112nnnnk1..........",
      "...............k1222d3331...........",
      "...........kkkkk01dd3331k...........",
      "..........k23432k11223322k..........",
      ".........k234nh2k2234nhh22k.........",
      ".........k122221k112nhwwh2kk........",
      "........k01n1n11k112nhwwh2kk........",
      ".......kk012n1kk0112dn21nkkkkkk.....",
      ".......kk234n2kk0121n11n0kk444kk....",
      "......k234nhn2..k01dnhhn0k44443kk...",
      "......k2332221..k01nhwwh1k44432hk...",
      "......k122221k..k12222221kk342wnk...",
      "......khwh2213k.k123nh321k122hnk....",
      "......knhn2343k.k1222221k.kkkkk.....",
      "......k2224441k.k0122210k...........",
      ".......k13441k.k12n1k12n1k..........",
      "........kkkkk.k1210k..k1210kkk......",
      ".............k23nn2k..k234n2nhk.....",
      ".............34nhwhk...k234nhwhk....",
      "............k322221k...k2332222.....",
      "...........k321221k.....k23321k.....",
      "..........232nhn21......k232nhnk....",
      ".........232hhw221......k2322hwhk...",
      "........k23222210k......k2322222....",
      ".......k23432210k.......k23432221...",
      "......k234322210k.......k234322221..",
      ".....knhnhwhwhnhk.......knhnhnhwhwk.",
      ".....k112222211kk.......k112222211k.",
      "......kkkkkkkkkk.........kkkkkkkkk..",
      "....................................",
      "...................................."
    ],
    [
      "....................................",
      "....................................",
      "....................................",
      "....................................",
      "............kkkkkkkkkk..............",
      "............k3344whn30kk............",
      "............k233whn44321k...........",
      "............k223220234321k..........",
      ".............k22nh02222221..........",
      ".............kkknh0nnnhwwk..........",
      "..............kknh0nnnhhnk..........",
      "..............k12112nnnnk1..........",
      "...............k1222d3331...........",
      "...........kkkkk01dd3331k...........",
      "..........k23432k1223322kk..........",
      ".........k234nh2k234nhh232k.........",
      ".........k122221k12nhwwh232k........",
      "........k01n1n11k12nhwwhk12k........",
      "........k012n1kk012dn21n1kkkkkk.....",
      ".......kk234n2kk0121n11n0kk444kk....",
      "......k234nhn2..k01dnhhn0k44443kk...",
      "......k2332221..k01nhwwh1k44432hk...",
      "......k122221k..k12222221kk342wnk...",
      "......khwh2213k.k123nh321k122hnk....",
      "......knhn2343k.k1222221k.kkkkk.....",
      "......k2224441k.k0122210k...........",
      ".......k13441k.k12n1k12n1k..........",
      "........kkkkk.k1210k..k1210kkk......",
      ".............k23nn2k..k234n2nhk.....",
      ".............34nhwhk...k234nhwhk....",
      "............k322221k...k2332222.....",
      "...........k321221k.....k23321k.....",
      "..........232nhn21......k232nhnk....",
      ".........232hhw221......k2322hwhk...",
      "........k23222210k......k2322222....",
      ".......k23432210k.......k23432221...",
      "......k234322210k.......k234322221..",
      ".....knhnhwhwhnhk.......knhnhnhwhwk.",
      ".....k112222211kk.......k112222211k.",
      "......kkkkkkkkkk.........kkkkkkkkk..",
      "....................................",
      "...................................."
    ]
  ];

  // Finalized 36x42 Back-View Idle frames (latest Paint-edited v4)
  const CHAR_BACK_FRAMES = [
    [
      "....................................",
      "....................................",
      "....................................",
      "....................................",
      "............kkkkkkkkkk..............",
      "............k334444333kk............",
      "............k2233333322wk...........",
      "............k2222222222hwk..........",
      ".............k1111112222hk..........",
      ".............kk1n11n2222nk..........",
      "..............k1n12n2222nk..........",
      "..............k12n22n2221k..........",
      "...............k12222221k...........",
      "...........kkkkk01dnhnd1kkkkk.......",
      "..........k23432k1233332k23432k.....",
      ".........k234nh2k1n2332n2k2hn43k....",
      ".........k122221k1h1221h1k12221k....",
      "........k01n1n11k1n1221n1k11n10k....",
      ".......k012n1k.k01n1221n1k.k1n20k...",
      "......kk234n2k.k012n22n20k.k2n43kk..",
      ".....k234nhn2k..k01222210...k2nhn4k.",
      ".....k2332221k...knhwwhk....k12223k.",
      ".....k122221kk...1222222....kk1221k.",
      ".....kh222343k...122222k....k312whk.",
      ".....kn234443k...k2222kk....k342nhk.",
      ".....k2234331k..kkk22kk0k...k14422k.",
      "......k13441k..kkkk1k1kkkk..k14431k.",
      ".......kkkkk..k1kkkk..kkkk1k.kkkkk..",
      ".............k23kkkk..kkkk21k.......",
      "............k132221k...k23221k......",
      "...........k1232221k...k233221k.....",
      "...........k2kkkkkk.....kkkkk21k....",
      "..........k2322221k.....k2322221k...",
      ".........k2322222k......k23222221k..",
      "........k23222210k......k2322222kk..",
      ".......k2kkkkkk0k.......kkkkkkkk1k..",
      "......k234322210k.......k234322221k.",
      ".....knhnhwhwhnhk.......knhnhnhwhwk.",
      ".....k112222211kk.......k112222211k.",
      "......kkkkkkkkkk.........kkkkkkkkk..",
      "....................................",
      "...................................."
    ],
    [
      "....................................",
      "....................................",
      "....................................",
      "....................................",
      "............kkkkkkkkkk..............",
      "............k334444333kk............",
      "............k2233333322wk...........",
      "............k2222222222hwk..........",
      ".............k1111112222hk..........",
      ".............kk1n11n2222nk..........",
      "..............k1n12n2222nk..........",
      "..............k12n22n2221k..........",
      "...............k12222221k...........",
      "...........kkkkk01dnhnd1kkkkk.......",
      "..........k23432k1233332k23432k.....",
      ".........k234nh2k1n3333n2k2hn43k....",
      ".........k122221k1h1221h1k12221k....",
      "........k01n1n11k1n1221n1k11n10k....",
      ".......k012n1k.k01n1221n1k.k1n20k...",
      "......kk234n2k.k012n22n20k.k2n43kk..",
      ".....k234nhn2k..k01222210...k2nhn4k.",
      ".....k2332221k...0nhwwhk....k12223k.",
      ".....k122221kk...1222222....kk1221k.",
      ".....kh222343k...122222k....k312whk.",
      ".....kn234443k...k2222kk....k342nhk.",
      ".....k2234331k..kkk22kk0k...k14422k.",
      "......k13441k..kkkk1k1kkkk..k14431k.",
      ".......kkkkk..k1kkkk..kkkk1k.kkkkk..",
      ".............k23kkkk..kkkk21k.......",
      "............k132221k...k23221k......",
      "...........k1232221k...k233221k.....",
      "...........k2kkkkkk.....kkkkk21k....",
      "..........k2322221k.....k2322221k...",
      ".........k2322222kk.....k23222221k..",
      "........k23222210k......k2322222kk..",
      ".......k2kkkkkk0k.......kkkkkkkk1k..",
      "......k234322210k.......k234322221k.",
      ".....knhnhwhwhnhk.......knhnhnhwhwk.",
      ".....k112222211kk.......k112222211k.",
      "......kkkkkkkkkk.........kkkkkkkkk..",
      "....................................",
      "...................................."
    ],
    [
      "....................................",
      "....................................",
      "....................................",
      "....................................",
      ".............kkkkkkkkkk.............",
      ".............k334444333kk...........",
      ".............k2233333322wk..........",
      ".............k2222222222hwk.........",
      "..............k1111112222hk.........",
      "..............kk1n11n2222nk.........",
      "...............k1n12n2222nk.........",
      "...............k12n22n2221k.........",
      "................k12222221k..........",
      "...........kkkkk01dnhnd1kkkkk.......",
      "..........k23432k1233332k23432k.....",
      ".........k234nh2k1n3333n2k2hn43k....",
      ".........k122221k1h1221h1k12221k....",
      "........k01n1n11k1n1221n1k11n10k....",
      "........k012n1kk01n1221n1kk1n20k....",
      ".......kk234n2kk012n22n20kk2n43kk...",
      "......k234nhn2k.k01222210..k2nhn4k..",
      "......k2332221k..0nhwwhk...k12223k..",
      "......k122221kk..1222222...kk1221k..",
      "......kh222343k..122222k...k312whk..",
      "......kn234443k..k2222kk...k342nhk..",
      "......k2234331k.kkk22kk0k..k14422k..",
      ".......k13441k.kkkk1k1kkkk.k14431k..",
      "........kkkkk.k1kkkk..kkkk1kkkkkk...",
      ".............k23kkkk..kkkk21k.......",
      "............k132221k...k23221k......",
      "...........k1232221k...k233221k.....",
      "...........k2kkkkkk.....kkkkk21k....",
      "..........k2322221k.....k2322221k...",
      ".........k2322222kk.....k23222221k..",
      "........k23222210k......k2322222kk..",
      ".......k2kkkkkk0k.......kkkkkkkk1k..",
      "......k234322210k.......k234322221k.",
      ".....knhnhwhwhnhk.......knhnhnhwhwk.",
      ".....k112222211kk.......k112222211k.",
      "......kkkkkkkkkk.........kkkkkkkkk..",
      "....................................",
      "...................................."
    ],
    [
      "....................................",
      "....................................",
      "....................................",
      "....................................",
      ".............kkkkkkkkkk.............",
      ".............k334444333kk...........",
      ".............k2233333322wk..........",
      ".............k2222222222hwk.........",
      "..............k1111112222hk.........",
      "..............kk1n11n2222nk.........",
      "...............k1n12n2222nk.........",
      "...............k12n22n2221k.........",
      "................k12222221k..........",
      "...........kkkkk01dnhnd1kkkkk.......",
      "..........k23432k1233332k23432k.....",
      ".........k234nh2k1n2332n2k2hn43k....",
      ".........k122221k1h1221h1k12221k....",
      "........k01n1n11k1n1221n1k11n10k....",
      "........k012n1kk01n1221n1kk1n20k....",
      ".......kk234n2kk012n22n20kk2n43kk...",
      "......k234nhn2k.k01222210..k2nhn4k..",
      "......k2332221k..0nhwwhk...k12223k..",
      "......k122221kk..1222222...kk1221k..",
      "......kh222343k..122222k...k312whk..",
      "......kn234443k..k2222kk...k342nhk..",
      "......k2234331k.kkk22kk0k..k14422k..",
      ".......k13441k.kkkk1k1kkkk.k14431k..",
      "........kkkkk.k1kkkk..kkkk1kkkkkk...",
      ".............k23kkkk..kkkk21k.......",
      "............k132221k...k23221k......",
      "...........k1232221k...k233221k.....",
      "...........k2kkkkkk.....kkkkk21k....",
      "..........k2322221k.....k2322221k...",
      ".........k2322222kk.....k23222221k..",
      "........k23222210k......k2322222kk..",
      ".......k2kkkkkk0k.......kkkkkkkk1k..",
      "......k234322210k.......k234322221k.",
      ".....knhnhwhwhnhk.......knhnhnhwhwk.",
      ".....k112222211kk.......k112222211k.",
      "......kkkkkkkkkk.........kkkkkkkkk..",
      "....................................",
      "...................................."
    ]
  ];

  // Finalized 36x42 Same-Space Wario Shoulder-Bash Clash sprite (v16)
  const CHAR_CLASH_ROWS = [
    "....................................",
    "....................................",
    "....................................",
    "....................................",
    ".................kkkkkkkkkk.........",
    ".................k3344whn30kk.......",
    ".................k233whn44321k......",
    "........kkkkk....k223220234321k.....",
    ".......k44443kk...k22nh02222221.....",
    "......k44432whk...kkknh0nnnhwwk.....",
    "......k342whnhk....kknh0nnnhhnk.....",
    "......k122hn21k...kk12112nnnnk1.....",
    "......k234nh21k..k23k1222d3331.kkkk.",
    "......k234nhn2k.k234k01dd3331kk2343k",
    "......k2332221kkk01nk1223322k234nh2k",
    ".......k232222121012k1223321k234nh2k",
    "........kkkkkkk121kk1111kkkkk233221k",
    "...............kkkkk11k44443kk22221k",
    "................k1101k44432whk01n12k",
    "................k0110k342whnhk012n2k",
    ".................k010kk234nh2k234n2k",
    ".................k0111k234nhn234nh2k",
    "..................k122kk23322233221k",
    "..................k123nhkkkkkkkkkkk.",
    ".................k1222221k..........",
    "................k0122210k...........",
    "...............k12n1k12n1k..........",
    "..............k1210k..k1210kkk......",
    ".............k23nn2k..k234n2nhk.....",
    "............k34nhwhk...k234nhwhk....",
    "............k322221k...k2332222k....",
    "...........k321221k.....k23321k.....",
    "..........k232nhn21.....k232nhnk....",
    "..........k232hhw21.....k2322hwhk...",
    ".........k23222210k.....k2322222k...",
    "........k23432210k......k23432221k..",
    "........k234322210k.....k234322221k.",
    ".......knhnhwhwhnhk.....knhnhnhwhwk.",
    ".......k112222211kk.....k112222211k.",
    "........kkkkkkkkkk.......kkkkkkkkk..",
    "....................................",
    "...................................."
  ];

  function bakePixelGrid(rows, palKey, hum = 0.14, flipX = false) {
    const h = rows.length, w = rows[0].length;
    const pal = CHAR_PALETTES[palKey];
    const c = makeCanvas(w, h), ctx2 = c.getContext("2d"), img = ctx2.createImageData(w, h), d = img.data;
    for (let y = 0; y < h; y++) {
      const row = rows[y];
      for (let x = 0; x < w; x++) {
        const ch = row[x];
        if (!ch || ch === ".") continue;
        let col = pal[ch];
        if (ch === "n") col = lerpRgb(pal.n, pal.h, hum);
        else if (ch === "h") col = lerpRgb(pal.h, pal.w, hum * 0.85);
        setPx(d, w, flipX ? (w - 1 - x) : x, y, col, 255);
      }
    }
    ctx2.putImageData(img, 0, 0);
    return c;
  }

  function bakeHelmetTileIcon(palKey, frameIdx) {
    const phase = (frameIdx / HELMET_FRAMES) * Math.PI * 2;
    const hum = (Math.sin(phase) * 0.5 + 0.5) * 0.24;
    const icon = bakePixelGrid(HELMET_2D_ROWS, palKey, hum, false);
    const c = makeCanvas(CELL, CELL), ctx2 = c.getContext("2d");
    ctx2.imageSmoothingEnabled = false;
    const off = Math.floor((CELL - icon.width) / 2);
    ctx2.drawImage(icon, off, off);
    return c;
  }

  function bakeFighterSet(palKey) {
    return {
      front: CHAR_FRONT_FRAMES.map((rows) => ({
        r: bakePixelGrid(rows, palKey, 0.14, false),
        l: bakePixelGrid(rows, palKey, 0.14, true)
      })),
      back: CHAR_BACK_FRAMES.map((rows) => ({
        r: bakePixelGrid(rows, palKey, 0.14, false),
        l: bakePixelGrid(rows, palKey, 0.14, true)
      })),
      clash: {
        r: bakePixelGrid(CHAR_CLASH_ROWS, palKey, 0.16, false),
        l: bakePixelGrid(CHAR_CLASH_ROWS, palKey, 0.16, true)
      }
    };
  }

  function drawClashSparks(targetCtx, cx, cy, pxScale, p1PalKey, p2PalKey, sparkStep) {
    const p1c = CHAR_PALETTES[p1PalKey].sparkCss;
    const p2c = CHAR_PALETTES[p2PalKey].sparkCss;
    const s = Math.max(1, pxScale);
    const sparkSets = [
      [[0, -2, "#ffffff"], [-1, -4, p1c], [1, -3, p2c], [0, 2, "#ffffff"], [-2, 1, p1c]],
      [[0, -1, "#ffffff"], [1, -5, p2c], [-2, -3, p1c], [2, 1, p2c], [0, 3, "#ffffff"]],
      [[0, 0, "#ffffff"], [-1, -3, "#ffffff"], [2, -4, p2c], [-1, 2, p1c], [1, 3, p2c]],
      [[0, -2, "#ffffff"], [0, -5, "#ffffff"], [-2, -1, p1c], [2, -2, p2c]]
    ];
    const pts = sparkSets[sparkStep % sparkSets.length];
    targetCtx.save();
    for (let i = 0; i < pts.length; i++) {
      const pt = pts[i];
      targetCtx.fillStyle = pt[2];
      targetCtx.fillRect(cx + pt[0] * pxScale - s * 0.5, cy + pt[1] * pxScale - s * 0.5, s, s);
    }
    targetCtx.restore();
  }

  // Sharpened Armored Perimeter Border Walls (2D frame matching the 24x24 Machined Half-Spaces)
  function bakeBoardFrame(size = GRID_SIZE) {
    const pad = 2;
    const inner = size * CELL + HALF_DIAM;
    const fw = inner + pad * 2;
    const c = makeCanvas(fw, fw), ctx = c.getContext("2d"), img = ctx.createImageData(fw, fw), d = img.data;
    const cBlack = hexToRgb("#06070a");
    const cRimHi = hexToRgb("#646c7a");
    const cWallLt = hexToRgb("#454b57");
    const cWall = hexToRgb("#353942");
    const cWallDk = hexToRgb("#252931");
    const cRimLo = hexToRgb("#171a20");
    const cGroove = hexToRgb("#111319");
    const cRivetHi = hexToRgb("#8791a3");
    const halfOff = HALF_DIAM / 2 - 0.5; // 11.5
    const band = HALF_DIAM / 2 - 1;      // 11px deep perimeter wall band

    for (let fy = 0; fy < fw; fy++) {
      for (let fx = 0; fx < fw; fx++) {
        let col = cBlack;
        if (fx >= pad && fy >= pad && fx < fw - pad && fy < fw - pad) {
          const ix = fx - pad, iy = fy - pad;
          const isN = iy < band, isS = iy > inner - 1 - band;
          const isW = ix < band, isE = ix > inner - 1 - band;
          if (isN || isS || isW || isE) {
            const hc = Math.max(0, Math.min(size, Math.round((ix - halfOff) / CELL)));
            const hr = Math.max(0, Math.min(size, Math.round((iy - halfOff) / CELL)));
            const md = Math.abs(ix - (hc * CELL + halfOff)) + Math.abs(iy - (hr * CELL + halfOff));
            if (md > HALF_DIAM / 2 + 1.0) {
              // Determine distance from outer edge & inner edge of this wall segment
              const horiz = (isN || isS) && !(isW && !isN && !isS) && !(isE && !isN && !isS);
              const dOut = isN ? iy : isS ? (inner - 1 - iy) : isW ? ix : (inner - 1 - ix);
              const dIn = (band - 1) - dOut;
              const along = horiz ? ((ix - halfOff) % CELL + CELL) % CELL : ((iy - halfOff) % CELL + CELL) % CELL;
              const fromMid = Math.abs(along - CELL / 2);
              const grain = (hash2D(ix, iy, 31) - 0.5) * 0.1;

              if (md <= HALF_DIAM / 2 + 2.1) {
                // Diagonal chamfer edge bordering the Half-Space diamond
                col = (isN || isW) ? cWallLt : cRimLo;
              } else if (dOut === 0) {
                col = (isN || isW) ? cRimHi : cRimLo;
              } else if (dOut === 1) {
                col = (isN || isW) ? cWallLt : cWallDk;
              } else if (dIn === 0) {
                col = (isN || isW) ? cRimLo : cRimHi;
              } else if (dIn === 1) {
                col = (isN || isW) ? cWallDk : cWallLt;
              } else if (dOut === 4 || dOut === 5) {
                // Raised center structural rail along the border wall
                col = dOut === 4 ? cWallLt : (grain > 0.02 ? cWallLt : cWall);
              } else {
                col = grain < -0.02 ? cWallDk : cWall;
              }

              // Crisp twin recessed expansion seams + corner rivets on each wall piece
              if (dOut >= 2 && dIn >= 2) {
                if (Math.abs(fromMid - 7.5) <= 0.55) {
                  col = cGroove;
                } else if (Math.abs(fromMid - 8.5) <= 0.5 && dOut >= 3 && dIn >= 3) {
                  col = cWallLt;
                } else if (Math.abs(fromMid - 11.5) <= 0.55 && Math.abs(dOut - 4.5) <= 0.6) {
                  col = dOut < 4.5 ? cRivetHi : cGroove;
                }
              }
            }
          }
        }
        setPx(d, fw, fx, fy, col);
      }
    }
    ctx.putImageData(img, 0, 0);
    return c;
  }

  // Segment distance helper for multi-branch pixel-art cracks & circuit traces
  function distToSegment(px, py, x1, y1, x2, y2) {
    const dx = x2 - x1, dy = y2 - y1;
    const lenSq = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
    return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
  }

  function minSegmentsDist(x, y, segs) {
    let best = 999;
    for (let i = 0; i < segs.length; i++) {
      const s = segs[i];
      const dist = distToSegment(x, y, s[0], s[1], s[2], s[3]);
      if (dist < best) best = dist;
    }
    return best;
  }

  // Faceted Stress Cells: 15-cell dark-gray Voronoi crack web for Cracked Concrete (48x48)
  const CRACKED_STRESS_CELLS = [
    [8.0, 5.0], [16.0, 4.5], [23.5, 6.0],
    [5.0, 12.5], [12.0, 11.5], [19.5, 11.0], [26.5, 13.5],
    [6.5, 20.0], [13.5, 18.0], [20.5, 19.0], [27.0, 21.0],
    [10.0, 26.5], [17.0, 25.5], [23.0, 27.0], [15.5, 14.5]
  ].map(([x, y]) => [x * 1.5, y * 1.5]);

  function voronoiCellInfo(x, y, pts) {
    let d1 = 999, d2 = 999, idx = 0;
    for (let i = 0; i < pts.length; i++) {
      const dist = Math.hypot(x - pts[i][0], y - pts[i][1]);
      if (dist < d1) { d2 = d1; d1 = dist; idx = i; }
      else if (dist < d2) { d2 = dist; }
    }
    return { seam: d2 - d1, idx };
  }

  function bakeCrackedTile(crumbling = false) {
    const c = makeCanvas(CELL, CELL), ctx = c.getContext("2d"), img = ctx.createImageData(CELL, CELL), d = img.data;
    const cBorder = hexToRgb("#090b0f");
    const cVoid = hexToRgb("#040508"), cVoidEd = hexToRgb("#171920");
    const cGrayCore = hexToRgb("#3a3e46"), cGrayMid = hexToRgb("#494e57");
    const cLipHi = hexToRgb("#cdd1d8"), cLipSoft = hexToRgb("#c2c6ce");

    for (let y = 0; y < CELL; y++) for (let x = 0; x < CELL; x++) {
      if (!isOctInside(x, y)) continue;
      if (isOctBorder(x, y)) { setPx(d, CELL, x, y, cBorder); continue; }

      const od = octDist(x, y);
      if (crumbling) {
        if (x <= 1 || y <= 1 || x >= CELL - 2 || y >= CELL - 2 || od >= 33.5) {
          setPx(d, CELL, x, y, sampleExpansionConcrete(x, y, -0.10));
          continue;
        }
        const info = voronoiCellInfo(x, y, CRACKED_STRESS_CELLS);
        if (info.seam <= 1.85) {
          setPx(d, CELL, x, y, info.seam <= 1.15 ? cVoid : cVoidEd);
          continue;
        }
        if (voronoiCellInfo(x - 1, y - 1, CRACKED_STRESS_CELLS).seam <= 1.55) {
          setPx(d, CELL, x, y, cLipHi);
          continue;
        }
        if (info.seam <= 2.55) {
          setPx(d, CELL, x, y, cGrayCore);
          continue;
        }
        const cellTint = (hash2D(info.idx, 7, 53) - 0.5) * 0.22;
        setPx(d, CELL, x, y, sampleExpansionConcrete(x, y, -0.09 + cellTint));
        continue;
      }

      if (x <= 3 || y <= 3 || x >= CELL - 4 || y >= CELL - 4 || od >= 31.5) {
        setPx(d, CELL, x, y, sampleExpansionConcrete(x, y, -0.02));
        continue;
      }

      const info = voronoiCellInfo(x, y, CRACKED_STRESS_CELLS);
      if (info.seam <= 1.05) {
        setPx(d, CELL, x, y, info.seam <= 0.56 ? cGrayCore : cGrayMid);
        continue;
      }
      if (voronoiCellInfo(x - 1, y - 1, CRACKED_STRESS_CELLS).seam <= 0.78) {
        setPx(d, CELL, x, y, cLipSoft);
        continue;
      }
      // Darken concrete right around the cracks for a subtly sunken-in appearance
      const sinkShift = info.seam <= 1.95 ? -0.17 : info.seam <= 2.70 ? -0.10 : 0;
      const cellTint = (hash2D(info.idx, 7, 53) - 0.5) * 0.14;
      setPx(d, CELL, x, y, sampleExpansionConcrete(x, y, -0.02 + cellTint + sinkShift));
    }
    ctx.putImageData(img, 0, 0); return c;
  }

  // Option #2: Recessed Diamond Vault Hatch (48x48) with 4 larger machined slotted corner screws
  function bakeMetalTile() {
    const c = makeCanvas(CELL, CELL), ctx = c.getContext("2d"), img = ctx.createImageData(CELL, CELL), d = img.data;
    const cBorder = hexToRgb("#080a0f"), cGroove = hexToRgb("#1a1f28");
    const cDk = hexToRgb("#323b4a"), cSl = hexToRgb("#59667a");
    const cMid = hexToRgb("#8a98ae"), cLight = hexToRgb("#b5c3d6"), cHi = hexToRgb("#d8e3f0"), cSpec = hexToRgb("#f4f9ff");
    const cBlueCore = hexToRgb("#6d89ab");
    const brushed = (x, y, base, alt) => (Math.abs((x + y) - 38) <= 2.5 || Math.abs((x + y) - 56) <= 1.5) ? cSpec : (((x - y) & 3) === 0 ? alt : base);

    for (let y = 0; y < CELL; y++) for (let x = 0; x < CELL; x++) {
      if (!isOctInside(x, y)) continue;
      if (isOctBorder(x, y)) { setPx(d, CELL, x, y, cBorder); continue; }
      if (isOctBevelTL(x, y)) { setPx(d, CELL, x, y, cSpec); continue; }
      if (isOctBevelBR(x, y)) { setPx(d, CELL, x, y, cDk); continue; }

      const dx = x - CELL_C, dy = y - CELL_C, adx = Math.abs(dx), ady = Math.abs(dy), od = octDist(x, y);
      // Outer brushed bright-steel plates divided along cardinal seams
      let col = brushed(x, y, cLight, cMid);
      if (adx <= 0.8 || ady <= 0.8) col = cGroove;
      else if ((dx === -1.5 || dy === -1.5) && od > 18) col = cSpec;

      // Recessed dark machined diamond trench around the central vault hatch
      if (od <= 19.5 && od > 16.0) {
        col = od > 18.2 ? cGroove : (dx + dy < 0 ? cDk : cSl);
      } else if (od <= 16.0) {
        // Raised beveled central diamond armor panel
        if (od >= 14.8) col = (dx + dy < 0) ? cSpec : cGroove;
        else if (od >= 13.4) col = (dx + dy < 0) ? cHi : cMid;
        else col = brushed(x, y, cHi, cLight);
        // Horizontal central locking bar across the diamond hatch
        if (ady <= 2.6 && adx <= 9.5) {
          col = ady >= 1.8 ? (dy < 0 ? cSpec : cGroove) : cLight;
          if (adx <= 2.5 && ady <= 1.2) col = cBlueCore;
        }
      }
      setPx(d, CELL, x, y, col);
    }

    // 4 larger machined slotted screw heads in the four corner panels
    const screws = [
      { bx: 10.5, by: 10.5, ang: 0.78 },
      { bx: 36.5, by: 10.5, ang: -0.68 },
      { bx: 10.5, by: 36.5, ang: -0.75 },
      { bx: 36.5, by: 36.5, ang: 0.65 }
    ];
    const rOuter = 3.2, rInner = 2.45;
    for (let i = 0; i < screws.length; i++) {
      const { bx, by, ang } = screws[i];
      const ca = Math.cos(ang), sa = Math.sin(ang);
      for (let y = Math.floor(by - rOuter - 1); y <= Math.ceil(by + rOuter + 1); y++) {
        for (let x = Math.floor(bx - rOuter - 1); x <= Math.ceil(bx + rOuter + 1); x++) {
          if (!isOctInside(x, y) || isOctBorder(x, y)) continue;
          const sdx = x - bx, sdy = y - by, dist = Math.hypot(sdx, sdy);
          if (dist > rOuter) continue;
          let col;
          if (dist > rInner) {
            // Countersunk dark socket rim with subtle lower-right lip catch
            col = (sdx + sdy > 0.6) ? cSpec : cGroove;
          } else {
            // Slotted screw head face: rotated coordinates (u along slot, v perpendicular)
            const u = sdx * ca + sdy * sa;
            const v = -sdx * sa + sdy * ca;
            if (Math.abs(v) <= 0.58 && Math.abs(u) <= rInner - 0.35) {
              col = cGroove;
            } else if (v > 0.58 && v <= 1.35 && Math.abs(u) <= rInner - 0.55) {
              col = cSpec;
            } else {
              col = (sdx + sdy < -0.5) ? cHi : (sdx + sdy > 0.8 ? cSl : cLight);
            }
          }
          setPx(d, CELL, x, y, col);
        }
      }
    }
    ctx.putImageData(img, 0, 0); return c;
  }

  function wrapCloudDx(x, cx) {
    let dx = x - cx;
    while (dx > CELL / 2) dx -= CELL;
    while (dx < -CELL / 2) dx += CELL;
    return dx;
  }

  function bakeCloudTile(fi) {
    const c = makeCanvas(CELL, CELL), ctx = c.getContext("2d"), img = ctx.createImageData(CELL, CELL), d = img.data;
    const cBorder = hexToRgb("#0c0f14");
    const cW = hexToRgb("#ffffff"), cHi = hexToRgb("#f1f6fb"), cMid = hexToRgb("#d7e3f0");
    const cSh = hexToRgb("#adc0d6"), cDeep = hexToRgb("#849cb8");
    const layers = [
      [[7.5, 10.5, 10.8, 0.6, 0], [24, 7.5, 12.0, 0.75, 2], [40.5, 12, 10.5, 0.6, 4]],
      [[3, 24, 11.4, 0.6, 1], [18, 21, 12.9, 0.75, 3], [33, 22.5, 12.0, 0.6, 5], [45, 25.5, 10.2, 0.45, 2]],
      [[10.5, 37.5, 12.3, 0.45, 0.5], [27, 36, 13.2, 0.6, 2.5], [42, 39, 11.4, 0.45, 4.5]]
    ];
    const phase = (fi / CLOUD_FRAMES) * Math.PI * 2;
    for (let y = 0; y < CELL; y++) for (let x = 0; x < CELL; x++) {
      if (!isOctInside(x, y)) continue;
      if (isOctBorder(x, y)) { setPx(d, CELL, x, y, cBorder); continue; }
      let col = cDeep;
      for (let li = 0; li < layers.length; li++) {
        const puffs = layers[li];
        for (let pi = 0; pi < puffs.length; pi++) {
          const [pcx, pcy, pr, bobAmp, bobPh] = puffs[pi];
          const cx = (pcx + fi) % CELL;
          const cy = pcy + Math.sin(phase + bobPh) * bobAmp;
          const dx = wrapCloudDx(x, cx), dy = y - cy;
          const dist = Math.hypot(dx, dy);
          if (dist <= pr) {
            const light = (-dx * 0.38 - dy * 0.88) / pr;
            col = light > 0.22 ? cW : light > -0.10 ? cHi : light > -0.40 ? cMid : light > -0.66 ? cSh : cDeep;
          }
        }
      }
      setPx(d, CELL, x, y, col);
    }
    ctx.putImageData(img, 0, 0); return c;
  }

  // Frosted Skate Rink (Ice) & Scratched Thin Crust (Thin Ice, 48x48)
  const ICE_SKATE_SCRATCHES = [
    [5.0, 11.0, 19.0, 7.5],
    [10.0, 19.5, 26.0, 15.0],
    [7.0, 24.0, 20.0, 22.0],
    [13.0, 13.5, 24.5, 9.5]
  ].map((s) => s.map((v) => v * 1.5));
  const THIN_ICE_CELLS = [
    [8.5, 5.0], [17.0, 4.5], [24.0, 7.0],
    [5.5, 12.5], [13.0, 11.5], [21.0, 12.5], [27.0, 15.5],
    [6.5, 21.0], [14.0, 19.0], [21.5, 20.5],
    [10.5, 26.5], [18.0, 26.5], [24.0, 25.5]
  ].map(([x, y]) => [x * 1.5, y * 1.5]);

  function bakeIceBase(withCrack, crumbling = false) {
    const c = makeCanvas(CELL, CELL), ctx = c.getContext("2d"), img = ctx.createImageData(CELL, CELL), d = img.data;
    const cBorder = hexToRgb("#07101c");
    const cSea0 = hexToRgb("#052a54"), cSea1 = hexToRgb("#083e75"), cSea2 = hexToRgb("#0c5396");
    const cWat1 = hexToRgb("#12477d"), cWat2 = hexToRgb("#2165a3");
    const cIce0 = hexToRgb("#3985cc"), cIce1 = hexToRgb("#58a8ea"), cIce2 = hexToRgb("#7ec4fb"), cIce3 = hexToRgb("#a8ddff");
    const cFrost = hexToRgb("#d5f1ff"), cSheen = hexToRgb("#ebf9ff"), cWhite = hexToRgb("#ffffff");

    for (let y = 0; y < CELL; y++) for (let x = 0; x < CELL; x++) {
      if (!isOctInside(x, y)) continue;
      if (isOctBorder(x, y)) { setPx(d, CELL, x, y, cBorder); continue; }

      const od = octDist(x, y);
      const tl1 = isOctBevelTL(x, y);
      const br1 = isOctBevelBR(x, y);

      if (withCrack && crumbling) {
        if (tl1) { setPx(d, CELL, x, y, cIce2); continue; }
        if (br1) { setPx(d, CELL, x, y, cSea0); continue; }
        const inf = voronoiCellInfo(x, y, THIN_ICE_CELLS);
        let rgb;
        if (inf.seam <= 2.0) {
          if (inf.seam <= 1.2) {
            const wv = Math.sin(x * 0.20 + y * 0.27) * 0.5 + Math.cos(x * 0.14 - y * 0.22) * 0.35;
            rgb = wv > 0.35 ? cSea2 : wv > -0.20 ? cSea1 : cSea0;
          } else {
            rgb = cWat1;
          }
        } else if (voronoiCellInfo(x - 1, y - 1, THIN_ICE_CELLS).seam <= 1.6) {
          rgb = cWhite;
        } else if (inf.seam <= 2.55) {
          rgb = cFrost;
        } else {
          const r = Math.hypot(x - CELL_C, y - CELL_C);
          const shardShift = (hash2D(inf.idx, 7, 53) - 0.5) * 0.18;
          const sd = 0.46 - Math.max(0, 1 - r / 19.5) * 0.40 + shardShift + (smoothNoise2D(x, y, 8.5, 17) - 0.5) * 0.14;
          rgb = sd < 0.18 ? cSea1 : sd < 0.32 ? cWat1 : sd < 0.46 ? cWat2 : sd < 0.58 ? cIce0 : cIce2;
        }
        setPx(d, CELL, x, y, rgb);
        continue;
      }

      if (tl1) { setPx(d, CELL, x, y, cWhite); continue; }
      if (br1) { setPx(d, CELL, x, y, cIce0); continue; }
      if (isOctBevelTL2(x, y)) { setPx(d, CELL, x, y, cFrost); continue; }
      if (isOctBevelBR2(x, y)) { setPx(d, CELL, x, y, cIce1); continue; }

      if (withCrack) {
        const dx = x - CELL_C, dy = y - CELL_C, r = Math.hypot(dx, dy);
        const cornerFrost = od >= 26.2 + (smoothNoise2D(x, y, 5.2, 29) - 0.5) * 3.6;
        const inf = voronoiCellInfo(x, y, THIN_ICE_CELLS);
        let rgb;
        if (inf.seam <= 0.92) rgb = inf.seam <= 0.48 ? cWat2 : cSheen;
        else if (voronoiCellInfo(x - 1, y - 1, THIN_ICE_CELLS).seam <= 0.72) rgb = cWhite;
        else if (cornerFrost) rgb = (x + y < CELL - 1) ? cSheen : cFrost;
        else if (minSegmentsDist(x, y, ICE_SKATE_SCRATCHES) <= 0.62 && hash2D(x, y, 17) > 0.25) rgb = cFrost;
        else {
          const shade = 0.72 - Math.max(0, 1 - r / 20.2) * 0.34 + (smoothNoise2D(x, y, 8.5, 17) - 0.5) * 0.16;
          rgb = shade < 0.38 ? cIce0 : shade < 0.52 ? cIce1 : shade < 0.66 ? cIce2 : cIce3;
        }
        setPx(d, CELL, x, y, rgb);
      } else {
        const cornerFrost = od >= 25.4 + (smoothNoise2D(x, y, 5.2, 29) - 0.5) * 3.8;
        let rgb;
        if (cornerFrost) {
          rgb = (x + y < CELL - 1) ? cSheen : cFrost;
        } else {
          const scratch = minSegmentsDist(x, y, ICE_SKATE_SCRATCHES);
          if (scratch <= 0.65) rgb = cWhite;
          else if (scratch <= 1.35 && hash2D(x, y, 13) > 0.4) rgb = cSheen;
          else {
            const sheen = Math.abs((x - y) + 1.5) <= 5.2;
            const v = 0.58 + (smoothNoise2D(x, y, 8.5, 17) - 0.5) * 0.18 + (sheen ? 0.18 : 0);
            rgb = v > 0.78 ? cFrost : v > 0.58 ? cIce3 : v > 0.42 ? cIce2 : cIce1;
          }
        }
        setPx(d, CELL, x, y, rgb);
      }
    }
    ctx.putImageData(img, 0, 0); return c;
  }

  function bakeTrainingMatTile() {
    const c = makeCanvas(CELL, CELL), ctx = c.getContext("2d"), img = ctx.createImageData(CELL, CELL), d = img.data;
    const cBorder = hexToRgb("#090b0f");
    const straw = ["#8a733e", "#a38a4d", "#bda35e", "#d4bc74", "#e6d18a", "#f2e1a4"].map(hexToRgb);
    const blueDk = hexToRgb("#16233b"), blueMd = hexToRgb("#213659"), blueHi = hexToRgb("#324e7a");
    const blueDeep = hexToRgb("#0e1728"), blueLip = hexToRgb("#101a2e"), brass = hexToRgb("#d9b355");
    for (let y = 0; y < CELL; y++) for (let x = 0; x < CELL; x++) {
      if (!isOctInside(x, y)) continue;
      if (isOctBorder(x, y)) { setPx(d, CELL, x, y, cBorder); continue; }
      // North & South indigo-blue lacquered frame bands (no east/west side frames, 48x48)
      if (y <= 6 || y >= 41) {
        let col = ((x ^ y) & 2) ? blueMd : blueDk;
        if (isOctBevelTL(x, y)) col = blueHi;
        else if (isOctBevelBR(x, y)) col = blueDeep;
        if (y === 6 || y === 41) col = blueLip;
        const isPin = ((x >= 13 && x <= 14) || (x >= 33 && x <= 34)) && ((y >= 3 && y <= 4) || (y >= 43 && y <= 44));
        if (isPin) col = brass;
        setPx(d, CELL, x, y, col); continue;
      }
      // Woven golden-straw bamboo tatami mat spanning open east-to-west
      const rib = (y & 1) ? 0.10 : -0.09;
      const stitch = (((x + ((y & 1) ? 3 : 0)) % 6) === 0) ? -0.10 : 0.03;
      const mottle = (smoothNoise2D(x, y, 9.5, 88) - 0.5) * 0.18;
      const grain = (hash2D(x >> 1, y, 141) - 0.5) * 0.12;
      const light = ((CELL_C - x) + (CELL_C - y)) * 0.003;
      const t = Math.max(0, Math.min(1, 0.54 + rib + stitch + mottle + grain + light));
      let col = straw[Math.min(straw.length - 1, Math.floor(t * straw.length))];
      if (isOctBevelTL(x, y)) col = lerpRgb(col, hexToRgb("#fff5cc"), 0.40);
      else if (isOctBevelBR(x, y)) col = lerpRgb(col, hexToRgb("#473715"), 0.48);
      if (y === 7) col = lerpRgb(col, hexToRgb("#2e200e"), 0.36);
      else if (y === 40) col = lerpRgb(col, hexToRgb("#fff2bd"), 0.22);
      setPx(d, CELL, x, y, col);
    }
    ctx.putImageData(img, 0, 0); return c;
  }

  function bakeBounceTile() {
    const c = makeCanvas(CELL, CELL), ctx = c.getContext("2d"), img = ctx.createImageData(CELL, CELL), d = img.data;
    const cBorder = hexToRgb("#0a050a"), cNotch = hexToRgb("#260618"), cDk = hexToRgb("#8a064b");
    const cMid = hexToRgb("#c80b6e"), cHi = hexToRgb("#ee2b93"), cWhite = hexToRgb("#ffffff");
    for (let y = 0; y < CELL; y++) for (let x = 0; x < CELL; x++) {
      if (!isOctInside(x, y)) continue;
      if (isOctBorder(x, y)) { setPx(d, CELL, x, y, cBorder); continue; }
      const dx = x - CELL_C, dy = y - CELL_C, od = octDist(x, y);
      const isOuterRing = x <= 3 || y <= 3 || x >= CELL - 4 || y >= CELL - 4 || od >= 31.2;
      let rgb = cMid;
      if (isOuterRing) {
        const notch = ((Math.floor(x / 4) + Math.floor(y / 4)) & 1) === 0;
        rgb = notch ? cNotch : cDk;
      } else {
        if (x === 4 || y === 4 || (od >= 29.4 && x + y < CELL - 1)) rgb = cHi;
        else if (x === CELL - 5 || y === CELL - 5 || (od >= 29.4 && x + y >= CELL - 1)) rgb = cDk;
        if (Math.max(Math.abs(dx), Math.abs(dy)) <= 9.3 && Math.abs(Math.abs(dx) - Math.abs(dy)) <= 1.9) {
          rgb = cWhite;
        }
      }
      setPx(d, CELL, x, y, rgb);
    }
    ctx.putImageData(img, 0, 0); return c;
  }

  function bakeMistTile(fi) {
    const c = makeCanvas(CELL, CELL), ctx = c.getContext("2d"), img = ctx.createImageData(CELL, CELL), d = img.data;
    const ang = (fi / MIST_FRAMES) * Math.PI * 2;
    const cBorder = hexToRgb("#08090d");
    const cFloor = hexToRgb("#202328"), cFloorShade = hexToRgb("#1a1d22");
    const cFloorLo = hexToRgb("#121418"), cFloorHi = hexToRgb("#2d3139");
    const cM0 = hexToRgb("#343b47"), cM1 = hexToRgb("#5e697c"), cM2 = hexToRgb("#9ba8be"), cM3 = hexToRgb("#dfe7f4");
    for (let y = 0; y < CELL; y++) for (let x = 0; x < CELL; x++) {
      if (!isOctInside(x, y)) continue;
      if (isOctBorder(x, y)) { setPx(d, CELL, x, y, cBorder); continue; }
      // Reversed bevel (shadow top/left, light catch bottom/right) for a sunken-in pit look
      let baseCol = cFloor;
      if (isOctBevelTL(x, y)) baseCol = cFloorLo;
      else if (isOctBevelBR(x, y)) baseCol = cFloorHi;
      else if (isOctBevelTL2(x, y)) baseCol = cFloorShade;

      // Full-space seamless rolling cloud sheet (exact CELL periodic tiling)
      const phx = (x / CELL) * Math.PI * 2;
      const phy = (y / CELL) * Math.PI * 2;
      const w1 = Math.sin(phx - ang + Math.sin(phy + ang) * 0.65) * 0.5 + 0.5;
      const w2 = Math.cos(phx * 2 - ang + phy) * 0.5 + 0.5;
      const w3 = Math.sin(phy * 2 + phx - ang) * 0.5 + 0.5;
      const dither = ((x + y) & 1) ? 0.055 : -0.055;
      const v = w1 * 0.52 + w2 * 0.30 + w3 * 0.18 + dither;
      setPx(d, CELL, x, y, v > 0.78 ? cM3 : v > 0.56 ? cM2 : v > 0.35 ? cM1 : v > 0.21 ? cM0 : baseCol);
    }
    ctx.putImageData(img, 0, 0); return c;
  }

  // Set 3 Option #2 (48x48): Two Asymmetric Jagged Basalt Slabs in Bright Gray Volcanic Ash + Subtle Glowing Red Cracks
  function bakeAshTile() {
    const c = makeCanvas(CELL, CELL), ctx = c.getContext("2d"), img = ctx.createImageData(CELL, CELL), d = img.data;
    const cBorder = hexToRgb("#08090c");
    const ashPal = ["#747780", "#898c96", "#9fa2ac", "#b4b7c0", "#c9ccd4", "#dcdee4"].map(hexToRgb);
    const ashEdge = hexToRgb("#eaecf0");
    const ashDrop = hexToRgb("#595c64");
    const charPal = ["#141317", "#1d1c21", "#28272d", "#35333b", "#44424b"].map(hexToRgb);
    const crkDim = hexToRgb("#6b110d"), crkMid = hexToRgb("#c21f17"), crkHot = hexToRgb("#ff472b");
    const pick = (pal, t) => pal[Math.max(0, Math.min(pal.length - 1, Math.floor(t * pal.length)))];
    const inPoly = (x, y, poly) => {
      let inside = false;
      for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
        const xi = poly[i][0], yi = poly[i][1], xj = poly[j][0], yj = poly[j][1];
        if (((yi > y) !== (yj > y)) && (x < (xj - xi) * (y - yi) / (yj - yi) + xi)) inside = !inside;
      }
      return inside;
    };

    const polyA = [[2, 16], [4, 9], [9, 4], [16, 4], [18, 9], [14, 12], [17, 16], [12, 18], [9, 15], [5, 18]].map(([x, y]) => [x * 1.5, y * 1.5]);
    const polyB = [[17, 28], [19, 21], [24, 18], [29, 15], [30, 22], [26, 28]].map(([x, y]) => [x * 1.5, y * 1.5]);
    const mask = new Uint8Array(CELL * CELL);
    for (let y = 0; y < CELL; y++) for (let x = 0; x < CELL; x++) {
      if (!isOctInside(x, y) || isOctBorder(x, y)) continue;
      const jx = x + (smoothNoise2D(x, y, 3.4, 41) - 0.5) * 3.0;
      const jy = y + (smoothNoise2D(x, y, 3.4, 53) - 0.5) * 3.0;
      if (inPoly(jx, jy, polyA) || inPoly(jx, jy, polyB)) mask[y * CELL + x] = 1;
    }

    const seed = 23, ca = Math.cos(-0.5), sa = Math.sin(-0.5);
    for (let y = 0; y < CELL; y++) for (let x = 0; x < CELL; x++) {
      if (!isOctInside(x, y)) continue;
      if (isOctBorder(x, y)) { setPx(d, CELL, x, y, cBorder); continue; }
      if (mask[y * CELL + x]) {
        const shadowTop = (y > 1 && isOctInside(x, y - 1) && !isOctBorder(x, y - 1) && !mask[(y - 1) * CELL + x]) ||
                          (x > 1 && isOctInside(x - 1, y) && !isOctBorder(x - 1, y) && !mask[y * CELL + (x - 1)]);
        const rough = (smoothNoise2D(x, y, 4.4, seed + 17) - 0.5) * 0.52;
        const pit = hash2D(x, y, seed + 46) < 0.14 ? -0.26 : (hash2D(x, y, seed + 58) > 0.90 ? 0.20 : 0);
        const lt = ((CELL_C - x) + (CELL_C - y)) * 0.0054;
        let col = shadowTop ? charPal[0] : pick(charPal, 0.46 + rough + pit + lt);
        if (isOctBevelTL(x, y)) col = charPal[3];
        else if (isOctBevelBR(x, y)) col = charPal[0];
        setPx(d, CELL, x, y, col);
        continue;
      }
      const du = x * ca + y * sa;
      const drift = Math.sin(du * 0.19 + smoothNoise2D(x, y, 8.2, seed + 5) * 2.1) * 0.15;
      const mottle = (smoothNoise2D(x, y, 7.0, seed + 11) - 0.5) * 0.24;
      const grain = (hash2D(x, y, seed + 63) - 0.5) * 0.15;
      const speck = hash2D(x, y, seed + 91) < 0.04 ? -0.22 : (hash2D(x, y, seed + 97) > 0.94 ? 0.20 : 0);
      const lt = ((CELL_C - x) + (CELL_C - y)) * 0.0034;
      let col = pick(ashPal, 0.56 + drift + mottle + grain + speck + lt);
      const nearCharBR = (y < CELL - 2 && mask[(y + 1) * CELL + x]) || (x < CELL - 2 && mask[y * CELL + (x + 1)]);
      const nearCharTL = (y > 1 && mask[(y - 1) * CELL + x]) || (x > 1 && mask[y * CELL + (x - 1)]);
      if (nearCharBR) col = ashEdge;
      else if (nearCharTL) col = ashDrop;
      if (isOctBevelTL(x, y)) col = ashPal[5];
      else if (isOctBevelBR(x, y)) col = ashPal[0];
      setPx(d, CELL, x, y, col);
    }

    // Subtle glowing crimson cracks tucked inside the two exposed basalt slabs
    const crackPaths = [
      { pts: [[12, 15], [16, 17], [19, 20], [21, 22]], hot: true },
      { pts: [[16, 17], [19, 12]], hot: false },
      { pts: [[31, 36], [36, 33], [39, 30]], hot: true }
    ];
    const setCrackPx = (cx, cy, col, onlyIfNotHot) => {
      if (cx <= 1 || cy <= 1 || cx >= CELL - 2 || cy >= CELL - 2) return;
      if (!isOctInside(cx, cy) || isOctBorder(cx, cy) || !mask[cy * CELL + cx]) return;
      if (onlyIfNotHot) {
        const i = (cy * CELL + cx) * 4;
        if (d[i] === crkHot[0] || d[i] === crkMid[0]) return;
      }
      setPx(d, CELL, cx, cy, col);
    };
    for (let pi = 0; pi < crackPaths.length; pi++) {
      const path = crackPaths[pi];
      for (let s = 0; s < path.pts.length - 1; s++) {
        const x0 = path.pts[s][0], y0 = path.pts[s][1], x1 = path.pts[s + 1][0], y1 = path.pts[s + 1][1];
        const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1);
        for (let t = 0; t <= steps; t++) {
          const cx = Math.round(x0 + (x1 - x0) * (t / steps));
          const cy = Math.round(y0 + (y1 - y0) * (t / steps));
          const frac = (s + t / steps) / Math.max(1, path.pts.length - 1);
          const isTip = (s === 0 && t === 0) || (s === path.pts.length - 2 && t === steps);
          const isCore = !isTip && Math.abs(frac - 0.45) < 0.28 && path.hot;
          const col = isTip ? crkDim : isCore ? crkHot : crkMid;
          if (isCore) {
            setCrackPx(cx, cy + 1, crkDim, true);
            setCrackPx(cx + 1, cy, crkDim, true);
          }
          setCrackPx(cx, cy, col, false);
        }
      }
    }
    ctx.putImageData(img, 0, 0); return c;
  }

  function bakeSandTile(fi) {
    const c = makeCanvas(CELL, CELL), ctx = c.getContext("2d"), img = ctx.createImageData(CELL, CELL), d = img.data;
    const cBorder = hexToRgb("#0c0a06"), s0 = hexToRgb("#9c7c3c"), s1 = hexToRgb("#ba9952"), s2 = hexToRgb("#d8ba72");
    const s3 = hexToRgb("#ecd494"), s4 = hexToRgb("#f8e8ba"), sAir = hexToRgb("#fff4d4");
    const ang = (fi / SAND_FRAMES) * Math.PI * 2;
    const front = (fi / SAND_FRAMES) * 66 - 9;

    for (let y = 0; y < CELL; y++) for (let x = 0; x < CELL; x++) {
      if (!isOctInside(x, y)) continue;
      if (isOctBorder(x, y)) { setPx(d, CELL, x, y, cBorder); continue; }
      // Two broad, sweeping golden desert dunes (48x48)
      const curve = x + Math.sin(y * 0.133) * 5.1;
      const dune = Math.sin(curve * 0.253 - 0.6) * 0.68 + Math.cos(curve * 0.127 + y * 0.067) * 0.20;
      const grit = (hash2D(x, y, 29) - 0.5) * 0.20;
      const rim = isOctBevelBR(x, y) ? -0.34 : 0;
      const v = dune + grit + rim;
      let col = v > 0.52 ? s4 : v > 0.16 ? s3 : v > -0.22 ? s2 : v > -0.56 ? s1 : s0;

      // Subtle periodic diagonal wind gust sweeping a whisper-thin sand haze across the dunes
      const diag = x * 0.85 + y * 0.35;
      const dist = Math.abs(diag - front);
      if (dist < 6.5) {
        const gust = Math.max(0, 1 - dist / 6.5);
        const streak = Math.sin(y * 0.44 - x * 0.10 + ang) * 0.5 + 0.5;
        if (gust * streak > 0.58 && ((x + y) & 1) === 0) {
          col = [
            Math.round(col[0] + (sAir[0] - col[0]) * 0.45),
            Math.round(col[1] + (sAir[1] - col[1]) * 0.45),
            Math.round(col[2] + (sAir[2] - col[2]) * 0.45)
          ];
        }
      }
      setPx(d, CELL, x, y, col);
    }

    // A few tiny lifted sand grains riding the passing wind gust
    for (let i = 0; i < 5; i++) {
      const gx = Math.round(front - i * 2.0 + (i % 2) * 3);
      const gy = 8 + i * 8 + Math.round(Math.sin(fi * 0.35 + i) * 1.5);
      if (gx >= 2 && gx < CELL - 2 && gy >= 2 && gy < CELL - 2 && isOctInside(gx, gy) && !isOctBorder(gx, gy)) {
        setPx(d, CELL, gx, gy, sAir);
      }
    }
    ctx.putImageData(img, 0, 0); return c;
  }

  function bakeGlassTile() {
    const c = makeCanvas(CELL, CELL), ctx = c.getContext("2d"), img = ctx.createImageData(CELL, CELL), d = img.data;
    const cBorder = hexToRgb("#071412"), cEdge = hexToRgb("#5fd9b8"), cBase = hexToRgb("#8bf7d7");
    const cLt = hexToRgb("#b2ffe8"), cWhite = hexToRgb("#ffffff");
    for (let y = 0; y < CELL; y++) for (let x = 0; x < CELL; x++) {
      if (!isOctInside(x, y)) continue;
      if (isOctBorder(x, y)) { setPx(d, CELL, x, y, cBorder); continue; }
      const sum = x + y;
      let rgb = cBase;
      if (isOctBevelTL(x, y)) rgb = cLt;
      else if (isOctBevelBR(x, y)) rgb = cEdge;
      if (Math.abs(sum - 46.0) <= 2.1 || Math.abs(sum - 56.5) <= 1.25 || Math.abs(sum - 34.5) <= 1.1) rgb = cWhite;
      else if (Math.abs(sum - 46.0) <= 3.4) rgb = cLt;
      setPx(d, CELL, x, y, rgb);
    }
    ctx.putImageData(img, 0, 0); return c;
  }

  function bakeFanTile(fi) {
    const c = makeCanvas(CELL, CELL), ctx = c.getContext("2d"), img = ctx.createImageData(CELL, CELL), d = img.data;
    const rot = (fi / FAN_FRAMES) * (Math.PI / 2); // 4-fold symmetry seamless loop
    const cBorder = hexToRgb("#08090c"), cPit = hexToRgb("#111318"), cHousing = hexToRgb("#262930");
    const cBladeDk = hexToRgb("#7c828d"), cBlade = hexToRgb("#aeb5c0"), cBladeHi = hexToRgb("#d6dce6");
    const cGrate = hexToRgb("#3a3f4a"), cGrateHi = hexToRgb("#59606e");
    for (let y = 0; y < CELL; y++) for (let x = 0; x < CELL; x++) {
      if (!isOctInside(x, y)) continue;
      if (isOctBorder(x, y)) { setPx(d, CELL, x, y, cBorder); continue; }
      const dx = x - CELL_C, dy = y - CELL_C, r = Math.hypot(dx, dy);
      let rgb = r > 18.9 ? cHousing : cPit;
      if (r <= 4.6) {
        rgb = dx + dy < -0.7 ? cBladeHi : cBladeDk;
      } else if (r <= 18.3) {
        const ang = Math.atan2(dy, dx) + rot;
        const sector = ((ang % (Math.PI / 2)) + Math.PI / 2) % (Math.PI / 2);
        const bladeSpan = 0.72 + (r / 18.3) * 0.25;
        if (sector < bladeSpan) {
          rgb = sector < 0.22 ? cBladeHi : sector > bladeSpan - 0.18 ? cBladeDk : cBlade;
        }
      }
      // Criss-cross wire safety grate on top
      if (x % 6 === 0 || y % 6 === 0) {
        rgb = ((x + y) % 12 === 0) ? cGrateHi : cGrate;
      }
      setPx(d, CELL, x, y, rgb);
    }
    ctx.putImageData(img, 0, 0); return c;
  }

  // Counter-Flow Diamond Dark Tile (48x48): brushed dark gunmetal + central diamond ring + counter-flowing pink/purple PCB traces
  const DARK_TRACES_A = [
    [13, 2, 13, 6], [13, 6, 15.5, 8.5],
    [18, 29, 18, 25], [18, 25, 15.5, 22.5],
    [2, 18, 6, 18], [6, 18, 8.5, 15.5],
    [29, 13, 25, 13], [25, 13, 22.5, 15.5]
  ].map((s) => s.map((v) => v * 1.5));
  const DARK_TRACES_B = [
    [18, 2, 18, 5], [18, 5, 22, 9],
    [13, 29, 13, 26], [13, 26, 9, 22],
    [2, 13, 5, 13], [5, 13, 9, 9],
    [29, 18, 26, 18], [26, 18, 22, 22]
  ].map((s) => s.map((v) => v * 1.5));

  function lerpRgb(a, b, t) {
    return [
      Math.round(a[0] + (b[0] - a[0]) * t),
      Math.round(a[1] + (b[1] - a[1]) * t),
      Math.round(a[2] + (b[2] - a[2]) * t)
    ];
  }

  function bakeDarkTile(fi) {
    const c = makeCanvas(CELL, CELL), ctx = c.getContext("2d"), img = ctx.createImageData(CELL, CELL), d = img.data;
    const ang = (fi / DARK_FRAMES) * Math.PI * 2;
    const cBorder = hexToRgb("#040407"), cGroove = hexToRgb("#06070b");
    const cObsDk = hexToRgb("#0a0b10"), cObs = hexToRgb("#11131b"), cObsMid = hexToRgb("#191d28"), cObsHi = hexToRgb("#282d3d");
    const cPurp = hexToRgb("#9d4edd"), cPink = hexToRgb("#ff2a9d");
    const cPurpHot = hexToRgb("#e6b8ff"), cPinkHot = hexToRgb("#ffa3d8");
    const cPurpDim = hexToRgb("#3b1260"), cPinkDim = hexToRgb("#610f40");

    const sA = 0.5 + 0.5 * Math.sin(ang);
    const sB = 1 - sA;
    const neonA = lerpRgb(cPurp, cPink, sA), neonHotA = lerpRgb(cPurpHot, cPinkHot, sA), neonDimA = lerpRgb(cPurpDim, cPinkDim, sA);
    const neonB = lerpRgb(cPurp, cPink, sB), neonHotB = lerpRgb(cPurpHot, cPinkHot, sB), neonDimB = lerpRgb(cPurpDim, cPinkDim, sB);

    for (let y = 0; y < CELL; y++) for (let x = 0; x < CELL; x++) {
      if (!isOctInside(x, y)) continue;
      if (isOctBorder(x, y)) { setPx(d, CELL, x, y, cBorder); continue; }

      const od = octDist(x, y), r = Math.hypot(x - CELL_C, y - CELL_C);
      // Brushed dark gunmetal with crisp bevel
      let col;
      if (isOctBevelTL(x, y)) col = cObsHi;
      else if (isOctBevelBR(x, y)) col = cGroove;
      else col = ((x - y) & 3) === 0 ? cObsMid : ((x - y) & 1) ? cObs : cObsDk;

      const pIn  = 0.5 + 0.5 * Math.sin(r * 0.295 + ang * 2);
      const pOut = 0.5 + 0.5 * Math.sin(r * 0.295 - ang * 2);
      const dA = minSegmentsDist(x, y, DARK_TRACES_A);
      const dB = minSegmentsDist(x, y, DARK_TRACES_B);

      if (dA <= 0.80) col = pIn > 0.76 ? neonHotA : neonA;
      else if (dB <= 0.80) col = pOut > 0.76 ? neonHotB : neonB;
      else if (dA <= 1.75) col = neonDimA;
      else if (dB <= 1.75) col = neonDimB;

      if (Math.abs(od - 11.25) <= 0.95) col = pOut > 0.8 ? neonHotA : neonA;
      else if (Math.abs(od - 11.25) <= 2.2 && od > 11.25) col = neonDimA;
      else if (od < 10.2) col = od < 3.3 ? neonHotB : (od < 5.0 ? neonDimB : cObsDk);

      setPx(d, CELL, x, y, col);
    }
    ctx.putImageData(img, 0, 0); return c;
  }

  // Custom 36x36 Pixel-Art Tile Stone Face: Concrete Tile slab with 4 tetrahedral Half-Space corner caps
  // Sized 36x36 inside each 48x48 tile so the underlying tile edges stay visible & pixel density matches 1:1!
  const TILE_STONE_SZ = 36;
  const tileStoneFaceCache = {};

  function bakeTileStoneFace(mimicTile = "concrete", shadeShift = 0, damaged = false) {
    const S = TILE_STONE_SZ;
    const c = makeCanvas(S, S), ctx = c.getContext("2d"), img = ctx.createImageData(S, S), d = img.data;
    const mid = (S - 1) / 2; // 17.5
    const octLim = 25.0;     // corner triangles have ~9.5px legs -> crisp tetrahedral half-space corner caps
    const cBorder = hexToRgb("#080a0e");
    const cMiter = hexToRgb("#111319");
    const hsMul = Math.max(0.55, 1 + shadeShift * 1.45);
    const scaleRgb = (hex, m) => hexToRgb(hex).map((v) => Math.max(0, Math.min(255, Math.round(v * m))));
    const hsHi = scaleRgb("#6e7786", hsMul);
    const hsLt = scaleRgb("#545b68", hsMul);
    const hsMid = scaleRgb("#3c414d", hsMul);
    const hsDk = scaleRgb("#262a33", hsMul);
    const hsLo = scaleRgb("#171a21", hsMul);
    const hsStud = scaleRgb("#949eb0", hsMul);
    const crackDk = hexToRgb("#181b21");
    const crackMid = hexToRgb("#343840");

    // Sample the static (frame 0, non-animated) sprite of the mimicked tile type
    const safeType = (mimicTile && mimicTile !== "void" && mimicTile !== "cloud" && TILE_META[mimicTile]) ? mimicTile : "concrete";
    const srcCanvas = getTileSprite(safeType, ZERO_IDX);
    const srcW = srcCanvas.width || CELL;
    const srcH = srcCanvas.height || CELL;
    const srcData = srcCanvas.getContext("2d").getImageData(0, 0, srcW, srcH).data;
    const faceMul = Math.max(0.54, 1 + shadeShift * 1.38);
    const baseSlate = [18, 23, 33];

    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      // Crisp 1px outer cube border
      if (x === 0 || y === 0 || x === S - 1 || y === S - 1) {
        setPx(d, S, x, y, cBorder);
        continue;
      }
      const dx = x - mid, dy = y - mid;
      const adx = Math.abs(dx), ady = Math.abs(dy);
      const od = adx + ady;

      // 4 Tetrahedral Half-Space corner caps (triangles outside octagonal core)
      if (od > octLim) {
        const onMiter = od <= octLim + 1.25;
        const onOuterRim = x === 1 || y === 1 || x === S - 2 || y === S - 2;
        const isTLCorner = dx < 0 && dy < 0;
        const isBRCorner = dx > 0 && dy > 0;
        const onTetraRidge = Math.abs(adx - ady) <= 0.75;
        const upperFacet = adx < ady ? (dy < 0) : (dx < 0);
        const nearRivet = Math.hypot(adx - 14.0, ady - 14.0) <= 1.25;

        let col;
        if (onMiter) {
          col = cMiter;
        } else if (nearRivet) {
          col = (dx + dy < 0) ? hsStud : hsLt;
        } else if (onOuterRim) {
          col = isTLCorner ? hsHi : isBRCorner ? hsLo : (dx + dy < 0 ? hsLt : hsDk);
        } else if (onTetraRidge) {
          col = isTLCorner ? hsHi : isBRCorner ? hsDk : hsLt;
        } else {
          col = upperFacet ? (isTLCorner ? hsLt : hsMid) : (isBRCorner ? hsLo : hsDk);
        }
        if (!onMiter && !nearRivet && hash2D(x, y, 71) > 0.88) {
          col = col.map((v) => Math.max(0, Math.min(255, v + 8)));
        }
        setPx(d, S, x, y, col);
        continue;
      }

      // Inner octagonal surface mimicking the static tile texture 1:1
      const sx = Math.max(2, Math.min(srcW - 3, Math.round(2 + ((x - 1) / (S - 3)) * (srcW - 5))));
      const sy = Math.max(2, Math.min(srcH - 3, Math.round(2 + ((y - 1) / (S - 3)) * (srcH - 5))));
      const si = (sy * srcW + sx) * 4;
      const sa = srcData[si + 3] / 255;
      let r = srcData[si] * sa + baseSlate[0] * (1 - sa);
      let g = srcData[si + 1] * sa + baseSlate[1] * (1 - sa);
      let b = srcData[si + 2] * sa + baseSlate[2] * (1 - sa);

      const dirLift = ((mid - x) + (mid - y)) * 0.42;
      r = r * faceMul + dirLift;
      g = g * faceMul + dirLift;
      b = b * faceMul + dirLift;

      const onOctRimTL = (x === 1 || y === 1 || (od >= octLim - 1.15 && dx + dy < 0));
      const onOctRimBR = (x === S - 2 || y === S - 2 || (od >= octLim - 1.15 && dx + dy >= 0));
      if (onOctRimTL) { r += 24; g += 24; b += 24; }
      else if (onOctRimBR) { r -= 30; g -= 30; b -= 30; }

      let rgb = [
        Math.max(0, Math.min(255, Math.round(r))),
        Math.max(0, Math.min(255, Math.round(g))),
        Math.max(0, Math.min(255, Math.round(b)))
      ];

      // Structural damage cracks when Tile Stone is below 50% HP
      if (damaged) {
        const dCrk1 = Math.abs((x - 17) * 0.72 - (y - 17) * 0.68 + Math.sin(y * 0.45) * 1.4);
        const dCrk2 = Math.abs((x - 18) * 0.45 + (y - 17) * 0.89 + Math.cos(x * 0.5) * 1.3);
        if ((dCrk1 < 0.75 && x >= 8 && x <= 27) || (dCrk2 < 0.72 && y >= 10 && y <= 28 && x >= 11)) {
          rgb = crackDk;
        } else if ((dCrk1 < 1.55 && x >= 8 && x <= 27) || (dCrk2 < 1.45 && y >= 10 && y <= 28 && x >= 11)) {
          rgb = crackMid;
        }
      }
      setPx(d, S, x, y, rgb);
    }
    ctx.putImageData(img, 0, 0);
    return c;
  }

  function getTileStoneFaces(mimicTile = "concrete") {
    const key = (mimicTile && mimicTile !== "void" && mimicTile !== "cloud" && TILE_META[mimicTile]) ? mimicTile : "concrete";
    if (!tileStoneFaceCache[key]) {
      tileStoneFaceCache[key] = {
        top: bakeTileStoneFace(key, 0.03, false),
        front: bakeTileStoneFace(key, -0.14, false),
        side: bakeTileStoneFace(key, -0.26, false),
        topDmg: bakeTileStoneFace(key, 0.03, true),
        frontDmg: bakeTileStoneFace(key, -0.14, true),
        sideDmg: bakeTileStoneFace(key, -0.26, true)
      };
    }
    return tileStoneFaceCache[key];
  }

  // Scout Drone: 4-frame 28x28 Option-1 X-Frame Quadcopter viewed from 3/4 above (spinning foreshortened rotors, armored top deck, underslung camera gimbal)
  function bakeScoutDroneFrames(isP2) {
    const S = 28;
    const outCol = hexToRgb("#070a10");
    const hullDeep = hexToRgb("#1a2230");
    const hullDark = hexToRgb("#2a3446");
    const hullMid = hexToRgb("#4b5a72");
    const hullHi = hexToRgb("#8a9cb5");
    const hullSpec = hexToRgb("#dce4ef");
    const lensDark = hexToRgb("#0b111d");
    const glowDeep = hexToRgb(isP2 ? "#9f1239" : "#0369a1");
    const glowMid = hexToRgb(isP2 ? "#f43f5e" : "#38bdf8");
    const glowHi = hexToRgb(isP2 ? "#fda4af" : "#bae6fd");
    const white = hexToRgb("#ffffff");

    const blendPx = (d, x, y, col, a = 255) => {
      x = Math.round(x); y = Math.round(y);
      if (x < 0 || y < 0 || x >= S || y >= S) return;
      const i = (y * S + x) * 4;
      if (a < 255 && d[i + 3] > 0) {
        const fa = a / 255;
        d[i]     = Math.round(d[i] * (1 - fa) + col[0] * fa);
        d[i + 1] = Math.round(d[i + 1] * (1 - fa) + col[1] * fa);
        d[i + 2] = Math.round(d[i + 2] * (1 - fa) + col[2] * fa);
        d[i + 3] = Math.min(255, Math.round(d[i + 3] + a * (1 - d[i + 3] / 255)));
        return;
      }
      d[i] = col[0]; d[i + 1] = col[1]; d[i + 2] = col[2]; d[i + 3] = a;
    };
    const drawLine = (d, x0, y0, x1, y1, col, a = 255) => {
      const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)) * 2 + 1;
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        blendPx(d, x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, col, a);
      }
    };
    const drawTopRotor = (d, cx, cy, rx, ry, f) => {
      for (let y = Math.floor(cy - ry - 1); y <= Math.ceil(cy + ry + 1); y++) {
        for (let x = Math.floor(cx - rx - 1); x <= Math.ceil(cx + rx + 1); x++) {
          const r = Math.hypot((x - cx) / rx, (y - cy) / ry);
          if (r <= 1.05 && r >= 0.72) blendPx(d, x, y, hullSpec, 125);
          else if (r < 0.72) blendPx(d, x, y, glowHi, 65);
        }
      }
      const ang1 = (f / 4) * Math.PI + 0.25;
      const ang2 = ang1 + Math.PI * 0.5;
      [ang1, ang2].forEach((a, idx) => {
        const dx = Math.cos(a) * rx * 0.96;
        const dy = Math.sin(a) * ry * 0.96;
        drawLine(d, cx - dx, cy - dy, cx + dx, cy + dy, idx === 0 ? hullSpec : glowHi, 195);
      });
      blendPx(d, cx, cy, hullDark, 255);
      blendPx(d, cx, cy - 0.5, hullSpec, 255);
    };

    return [0, 1, 2, 3].map((f) => {
      const c = makeCanvas(S, S);
      const ctx = c.getContext("2d");
      const img = ctx.createImageData(S, S);
      const d = img.data;

      // Rear X-frame arms (higher & slightly tucked for 3D perspective depth)
      drawLine(d, 11, 12, 6, 8, hullDark); drawLine(d, 11, 13, 6, 9, hullDeep);
      drawLine(d, 16, 12, 21, 8, hullDark); drawLine(d, 16, 13, 21, 9, hullDeep);
      // Front X-frame arms (lower & slightly wider closer to camera)
      drawLine(d, 11, 16, 5, 19, hullMid); drawLine(d, 11, 17, 5, 20, hullDeep);
      drawLine(d, 16, 16, 22, 19, hullMid); drawLine(d, 16, 17, 22, 20, hullDeep);

      // Central 3D armored hull (bright top deck + shaded lower belly)
      for (let y = 11; y <= 18; y++) {
        const hw = (y === 11 || y === 18) ? 3 : 4;
        for (let x = 14 - hw; x <= 13 + hw; x++) {
          const col = y <= 12 ? hullSpec : y <= 15 ? hullHi : y === 16 ? hullDark : hullDeep;
          blendPx(d, x, y, col, 255);
        }
      }
      // Team dorsal stripe & blinking rear beacon
      for (let x = 11; x <= 16; x++) blendPx(d, x, 13, glowMid, 255);
      blendPx(d, 13, 12, glowHi, 255); blendPx(d, 14, 12, glowHi, 255);
      blendPx(d, 13.5, 10, f % 2 ? glowHi : glowDeep, 255);

      // Underslung sniper-optic camera gimbal peeking beneath the front nose
      for (let y = 18; y <= 21; y++) {
        for (let x = 12; x <= 15; x++) blendPx(d, x, y, lensDark, 255);
      }
      blendPx(d, 13, 19, glowMid, 255);
      blendPx(d, 14, 19, glowHi, 255);
      blendPx(d, 13, 20, white, 255);

      // 1px dark outline around solid hull pixels before painting translucent spinning rotors
      const solid = new Uint8Array(S * S);
      for (let i = 0; i < S * S; i++) if (d[i * 4 + 3] >= 240) solid[i] = 1;
      for (let y = 1; y < S - 1; y++) {
        for (let x = 1; x < S - 1; x++) {
          const idx = y * S + x;
          if (solid[idx]) continue;
          if (solid[idx - 1] || solid[idx + 1] || solid[idx - S] || solid[idx + S]) {
            blendPx(d, x, y, outCol, 245);
          }
        }
      }

      // 4 spinning foreshortened 3/4 elliptical rotors (rear smaller, front larger)
      drawTopRotor(d, 6, 8, 4.0, 2.0, f);
      drawTopRotor(d, 21, 8, 4.0, 2.0, (f + 2) % 4);
      drawTopRotor(d, 5, 19, 4.5, 2.3, (f + 1) % 4);
      drawTopRotor(d, 22, 19, 4.5, 2.3, (f + 3) % 4);

      ctx.putImageData(img, 0, 0);
      return c;
    });
  }

  // Ghost Wing Phantasm: 6-frame 32x32 rapid erratic bat-flutter
  // variant: "front" (centered staring eye), "back" (shadowy back view, no eye), "clash" (eye locked left staring intensely at opposing fighter)
  function bakeGhostWingFrames(variant = "front") {
    const S = 32;
    const core = hexToRgb("#05060a");
    const mid = hexToRgb("#121624");
    const mist = hexToRgb("#29324a");
    const backRidge = hexToRgb("#1c2235");
    const sock = hexToRgb("#020205");
    const scleraEdge = hexToRgb("#cbd5e1");
    const scleraMid = hexToRgb("#f1f5f9");
    const scleraHi = hexToRgb("#ffffff");
    const slitCol = hexToRgb("#040407");
    const slitRim = hexToRgb("#475569");

    const blendPx = (d, x, y, col, a = 255) => {
      x = Math.round(x); y = Math.round(y);
      if (x < 0 || y < 0 || x >= S || y >= S) return;
      const i = (y * S + x) * 4;
      if (a < 255 && d[i + 3] > 0) {
        const fa = a / 255;
        d[i]     = Math.round(d[i] * (1 - fa) + col[0] * fa);
        d[i + 1] = Math.round(d[i + 1] * (1 - fa) + col[1] * fa);
        d[i + 2] = Math.round(d[i + 2] * (1 - fa) + col[2] * fa);
        d[i + 3] = Math.min(255, Math.round(d[i + 3] + a * (1 - d[i + 3] / 255)));
        return;
      }
      d[i] = col[0]; d[i + 1] = col[1]; d[i + 2] = col[2]; d[i + 3] = a;
    };

    // 6-frame rapid, erratic bat wing-beat cycle (Frame 0 = balanced poise for static/swatches)
    const poses = [
      { lFlap: -2.4, rFlap: -2.4, lIn:  0.0, rIn:  0.0, bodyY: 16.0, eyeDx:  0.0, eyeDy:  0.0 },
      { lFlap: -6.4, rFlap: -5.8, lIn:  1.8, rIn:  1.5, bodyY: 17.3, eyeDx: -0.3, eyeDy:  0.3 },
      { lFlap: -0.2, rFlap:  0.6, lIn: -1.1, rIn: -1.0, bodyY: 15.2, eyeDx:  0.2, eyeDy: -0.2 },
      { lFlap:  5.4, rFlap:  5.8, lIn:  1.9, rIn:  1.7, bodyY: 14.3, eyeDx:  0.0, eyeDy: -0.4 },
      { lFlap: -4.6, rFlap:  1.6, lIn:  1.1, rIn:  0.2, bodyY: 16.3, eyeDx: -0.4, eyeDy:  0.1 },
      { lFlap:  2.0, rFlap: -5.0, lIn:  0.3, rIn:  1.2, bodyY: 15.7, eyeDx:  0.4, eyeDy: -0.1 }
    ];

    return poses.map((p, f) => {
      const c = makeCanvas(S, S);
      const ctx = c.getContext("2d");
      const img = ctx.createImageData(S, S);
      const d = img.data;
      const bodyY = p.bodyY;
      const balls = [
        // Central shadowy blob body + wispy bottom tendrils
        { x: 15.5, y: bodyY, rx: 4.9, ry: 4.7, w: 1.32 },
        { x: 13.8, y: bodyY + 4.9 + (f % 2 ? 0.7 : -0.4), rx: 1.9, ry: 2.3, w: 0.50 },
        { x: 17.3, y: bodyY + 4.7 + (f % 2 ? -0.4 : 0.7), rx: 1.8, ry: 2.1, w: 0.46 },
        // Left bat-smoke wing (inner shoulder + sweeping outer tip)
        { x: 9.6 + p.lIn * 0.35,  y: bodyY - 0.5 + p.lFlap * 0.48, rx: 3.7, ry: 2.7, w: 0.84 },
        { x: 4.4 + p.lIn,         y: bodyY - 1.3 + p.lFlap,        rx: 3.4, ry: 1.9, w: 0.72 },
        // Right bat-smoke wing (inner shoulder + sweeping outer tip)
        { x: 21.4 - p.rIn * 0.35, y: bodyY - 0.5 + p.rFlap * 0.48, rx: 3.7, ry: 2.7, w: 0.84 },
        { x: 26.6 - p.rIn,        y: bodyY - 1.3 + p.rFlap,        rx: 3.4, ry: 1.9, w: 0.72 },
        // Little bat-like shadowy ear tufts
        { x: 12.5, y: bodyY - 4.3, rx: 1.35, ry: 1.8, w: 0.50 },
        { x: 18.5, y: bodyY - 4.3, rx: 1.35, ry: 1.8, w: 0.50 }
      ];
      for (let y = 0; y < S; y++) {
        for (let x = 0; x < S; x++) {
          let sum = 0;
          for (let i = 0; i < balls.length; i++) {
            const b = balls[i];
            const dx = (x - b.x) / b.rx, dy = (y - b.y) / b.ry;
            const d2 = dx * dx + dy * dy;
            if (d2 < 3.2) sum += b.w / (d2 + 0.18);
          }
          const v = sum + (hash2D(x, y, f * 7 + 9) - 0.5) * 0.18;
          if (v >= 1.50) blendPx(d, x, y, v < 1.96 ? mid : core, 255);
          else if (v >= 1.12) blendPx(d, x, y, mist, 130);
        }
      }
      // Trailing erratic shadow-smoke motes kicked off by wing beats
      [
        [3.2 + p.lIn, bodyY + 2.2 - p.lFlap * 0.35],
        [27.8 - p.rIn, bodyY + 2.0 - p.rFlap * 0.35],
        [15.2 + (f % 3 - 1), bodyY + 8.3]
      ].forEach(([sx, sy]) => {
        blendPx(d, sx, sy, mid, 190);
      });

      if (variant === "back") {
        // Backward-facing shadowy silhouette: no eye visible, subtle dark smoky back-spine highlight
        for (let dy = -2; dy <= 2; dy++) {
          blendPx(d, 15, bodyY + dy, backRidge, 150);
          blendPx(d, 16, bodyY + dy, mid, 190);
        }
        ctx.putImageData(img, 0, 0);
        return c;
      }

      // Giant stark-white eye with thin vertical reptilian slit pupil (in "clash", shifted left to stare hard at opposing player!)
      const isClash = variant === "clash";
      const ecx = (isClash ? 13.0 : 15.5) + (isClash ? p.eyeDx * 0.4 : p.eyeDx);
      const ecy = bodyY - 0.1 + (isClash ? p.eyeDy * 0.5 : p.eyeDy);
      const erx = isClash ? 4.0 : 4.4;
      const ery = isClash ? 3.9 : 3.7;
      const slitCx = isClash ? (ecx - 1.15) : ecx;
      for (let y = Math.floor(ecy - ery - 2); y <= Math.ceil(ecy + ery + 2); y++) {
        for (let x = Math.floor(ecx - erx - 2); x <= Math.ceil(ecx + erx + 2); x++) {
          const nx = (x - ecx) / erx, ny = (y - ecy) / ery;
          const dist = Math.hypot(nx, ny);
          if (dist > 1.24) continue;
          if (dist > 1.0) { blendPx(d, x, y, sock, 240); continue; }
          let col = dist > 0.85 ? scleraEdge : dist > 0.62 ? scleraMid : scleraHi;
          const ay = Math.abs(y - ecy);
          const ax = Math.abs(x - slitCx);
          const slitHalfH = ery * 0.80;
          if (ay <= slitHalfH) {
            const taper = Math.max(0, 1 - (ay / slitHalfH) * (ay / slitHalfH));
            const halfW = 0.35 + 0.55 * taper;
            if (ax <= halfW) col = slitCol;
            else if (ax <= halfW + 0.55 && ay <= slitHalfH * 0.72) col = slitRim;
          }
          if (Math.hypot(x - (ecx - erx * 0.36), y - (ecy - ery * 0.32)) <= 0.92) col = scleraHi;
          blendPx(d, x, y, col, 255);
        }
      }
      ctx.putImageData(img, 0, 0);
      return c;
    });
  }

  function ghostWingFlightState(obj) {
    if (!state.animate) return { fIdx: 0, bobZ: 0, swayX: 0, tilt: 0 };
    const seed = (obj.id && obj.id.charCodeAt(obj.id.length - 1)) || 0;
    const phase = state.tick + seed * 37;
    const jitterStep = Math.floor(Math.sin(phase * 0.09) * 1.6);
    const len = sprites.ghostWingFrames.length;
    const fIdx = (((Math.floor((phase + jitterStep) / 3)) % len) + len) % len;
    const bobZ = Math.sin(phase * 0.46) * 2.1 + Math.sin(phase * 0.19 + 1.4) * 2.0 + Math.cos(phase * 0.73) * 0.9;
    const swayX = Math.sin(phase * 0.21 + 0.5) * 2.4 + Math.cos(phase * 0.59) * 1.1;
    const tilt = Math.sin(phase * 0.29 + 0.8) * 0.17 + Math.sin(phase * 0.69) * 0.08;
    return { fIdx, bobZ, swayX, tilt };
  }

  // Lesser Husk Phantasm: 36x44 Option-2 Crooked Staggerer
  // variant: "front" (tilted white slit eyes), "back" (facing away, hunched spine, no eyes), "clash" (standing straight with both arms raised above head ready to pounce downward!)
  function bakeLesserHuskFrames(variant = "front") {
    const W = 36, H = 44;
    const core = hexToRgb("#040407");
    const deep = hexToRgb("#0a0a11");
    const shad = hexToRgb("#16131d");
    const backRidge = hexToRgb("#211824");
    const redOut = hexToRgb("#cbd5e1");   // MEMORY silvery-white outline
    const redSoft = hexToRgb("#94a3b8");
    const redGlint = hexToRgb("#f8fafc");
    const eyeW = hexToRgb("#ffffff");
    const eyeRim = hexToRgb("#d8e2ef");

    const putPx = (d, x, y, col, a = 255) => {
      x = Math.round(x); y = Math.round(y);
      if (x < 0 || y < 0 || x >= W || y >= H) return;
      const i = (y * W + x) * 4;
      d[i] = col[0]; d[i + 1] = col[1]; d[i + 2] = col[2]; d[i + 3] = a;
    };
    const stampCap = (solid, dm, ax, ay, bx, by, rA, rB) => {
      const dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy || 0.0001;
      const rMax = Math.max(rA, rB) + 2.5;
      const minX = Math.max(1, Math.floor(Math.min(ax, bx) - rMax));
      const maxX = Math.min(W - 2, Math.ceil(Math.max(ax, bx) + rMax));
      const minY = Math.max(1, Math.floor(Math.min(ay, by) - rMax));
      const maxY = Math.min(H - 2, Math.ceil(Math.max(ay, by) + rMax));
      for (let y = minY; y <= maxY; y++) {
        for (let x = minX; x <= maxX; x++) {
          const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / len2));
          const cx = ax + dx * t, cy = ay + dy * t;
          const dist = Math.hypot(x - cx, y - cy) - (rA + (rB - rA) * t);
          const idx = y * W + x;
          if (dist < dm[idx]) dm[idx] = dist;
          if (dist <= 0) solid[idx] = 1;
        }
      }
    };
    const stampOv = (solid, dm, cx, cy, rx, ry) => {
      const minX = Math.max(1, Math.floor(cx - rx - 2.5));
      const maxX = Math.min(W - 2, Math.ceil(cx + rx + 2.5));
      const minY = Math.max(1, Math.floor(cy - ry - 2.5));
      const maxY = Math.min(H - 2, Math.ceil(cy + ry + 2.5));
      for (let y = minY; y <= maxY; y++) {
        for (let x = minX; x <= maxX; x++) {
          const dist = (Math.hypot((x - cx) / rx, (y - cy) / ry) - 1) * Math.min(rx, ry);
          const idx = y * W + x;
          if (dist < dm[idx]) dm[idx] = dist;
          if (dist <= 0) solid[idx] = 1;
        }
      }
    };

    const frameCount = variant === "clash" ? 6 : 8;
    return Array.from({ length: frameCount }, (_, fIdx) => {
      const c = makeCanvas(W, H);
      const ctx = c.getContext("2d");
      const img = ctx.createImageData(W, H);
      const d = img.data;
      const solid = new Uint8Array(W * H);
      const dm = new Float32Array(W * H).fill(99);

      let headX = 14, headY = 12;

      if (variant === "clash") {
        // CLASH POSE: standing up tall & straight with BOTH arms raised high above its head, poised to pounce downward onto the player!
        const t = (fIdx / frameCount) * Math.PI * 2;
        const coil = Math.sin(t) * 0.9;
        const tremble = Math.sin(t * 2) * 0.45;

        // Firm wide upright stance (planted feet)
        const footLx = 13.5, footRx = 22.8, footY = 39.4;
        const kneeLx = 14.4, kneeRx = 21.8, kneeY = 32.8 + coil * 0.3;
        const hipX = 18.2, hipY = 26.8 + coil * 0.4;
        const shX = 18.2 + tremble, shY = 16.4 + coil * 0.65;

        // Upright straight legs
        stampCap(solid, dm, hipX - 2.5, hipY, kneeLx, kneeY, 1.65, 1.48);
        stampCap(solid, dm, kneeLx, kneeY, footLx, footY, 1.48, 1.42);
        stampCap(solid, dm, footLx, footY, footLx - 1.8, footY, 1.3, 1.1);
        stampCap(solid, dm, hipX + 2.5, hipY, kneeRx, kneeY, 1.65, 1.48);
        stampCap(solid, dm, kneeRx, kneeY, footRx, footY, 1.48, 1.42);
        stampCap(solid, dm, footRx, footY, footRx - 1.5, footY, 1.3, 1.1);

        // Tall straight upright torso & neck
        stampCap(solid, dm, hipX, hipY, shX, shY, 2.75, 3.4);
        headX = shX - 0.6;
        headY = shY - 4.4 + coil * 0.35;
        stampCap(solid, dm, shX, shY, headX, headY + 1.8, 2.1, 1.8);
        stampOv(solid, dm, headX, headY, 3.5, 3.6);

        // BOTH arms raised HIGH above head, crooked forward like it wants to pounce downward!
        // Front/left arm arcing high overhead & forward toward player
        const shFx = shX - 2.6, shFy = shY + 0.6;
        const elbFx = shFx - 3.6, elbFy = shFy - 6.4 - coil * 0.7;
        const hndFx = elbFx - 3.4, hndFy = elbFy - 2.2 + coil * 0.5;
        stampCap(solid, dm, shFx, shFy, elbFx, elbFy, 1.38, 1.24);
        stampCap(solid, dm, elbFx, elbFy, hndFx, hndFy, 1.24, 1.15);
        // Hooked pouncing claw tips angled down-left
        stampCap(solid, dm, hndFx, hndFy, hndFx - 1.6, hndFy + 2.0, 1.0, 0.7);

        // Back/right arm raised even higher overhead ready to slam down
        const shBx = shX + 2.8, shBy = shY + 0.6;
        const elbBx = shBx + 2.8, elbBy = shBy - 7.4 - coil * 0.8;
        const hndBx = elbBx - 4.8, hndBy = elbBy - 3.0 + coil * 0.4;
        stampCap(solid, dm, shBx, shBy, elbBx, elbBy, 1.38, 1.24);
        stampCap(solid, dm, elbBx, elbBy, hndBx, hndBy, 1.24, 1.15);
        stampCap(solid, dm, hndBx, hndBy, hndBx - 1.8, hndBy + 1.8, 1.0, 0.7);
      } else {
        const t = (fIdx / 8) * Math.PI * 2;
        const lurch = Math.sin(t) * 1.45 + Math.sin(t * 2 - 0.5) * 0.35;
        const slump = Math.max(0, Math.sin(t - 0.2)) * 1.35;
        const sway = Math.sin(t + 1.2) * 0.95;

        // Planted feet (no marching-in-place)
        const footLx = 14.5, footRx = 21.8, footY = 39.2;
        const kneeLx = footLx + 0.6 - lurch * 0.25;
        const kneeRx = footRx - 0.5 - lurch * 0.2;
        const kneeY = 32.5 + slump * 0.35;
        const hipX = 18.4 - lurch * 0.4 + sway * 0.35;
        const hipY = 26.8 + slump * 0.5;
        const shX = hipX - 1.3 - lurch * 0.9 + sway * 0.65;
        const shY = 16.0 + slump * 0.95;

        // Connected legs
        stampCap(solid, dm, hipX - 2.4, hipY, kneeLx, kneeY, 1.65, 1.45);
        stampCap(solid, dm, kneeLx, kneeY, footLx, footY, 1.45, 1.40);
        stampCap(solid, dm, footLx, footY, footLx - 1.8, footY, 1.3, 1.1);
        stampCap(solid, dm, hipX + 2.4, hipY, kneeRx, kneeY, 1.65, 1.45);
        stampCap(solid, dm, kneeRx, kneeY, footRx, footY, 1.45, 1.40);
        stampCap(solid, dm, footRx, footY, footRx - 1.6, footY, 1.3, 1.1);

        // Connected crooked hunched spine & torso
        const midX = (hipX + shX) * 0.5 + 1.8;
        const midY = (hipY + shY) * 0.5 - 0.5;
        stampCap(solid, dm, hipX, hipY, midX, midY, 2.6, 3.15);
        stampCap(solid, dm, midX, midY, shX + 1.2, shY, 3.15, 3.3);

        // Connected neck & hunched head
        headX = shX - 3.8;
        headY = shY - 3.0;
        stampCap(solid, dm, shX, shY + 0.4, headX + 1.0, headY + 1.2, 2.3, 2.0);
        stampOv(solid, dm, headX, headY, 3.5, 3.6);

        // Connected forward reaching arm + dangling back arm
        const armSway = Math.sin(t - 0.5) * 1.15;
        const shFx = shX - 2.0, shFy = shY + 1.2;
        const elbFx = shFx - 3.5 - lurch * 0.4 + armSway * 0.4;
        const elbFy = shFy + 4.8 + slump * 0.4;
        const hndFx = shFx - 6.4 - lurch * 0.55 + armSway;
        const hndFy = shFy + 9.2 + slump * 0.4;
        stampCap(solid, dm, shFx, shFy, elbFx, elbFy, 1.35, 1.24);
        stampCap(solid, dm, elbFx, elbFy, hndFx, hndFy, 1.24, 1.15);

        const shBx = shX + 3.2, shBy = shY + 1.8;
        const elbBx = shBx + 1.1 + sway * 0.3;
        const elbBy = shBy + 5.7;
        const hndBx = shBx - 0.4 - lurch * 0.35 + armSway * 0.6;
        const hndBy = shBy + 11.4;
        stampCap(solid, dm, shBx, shBy, elbBx, elbBy, 1.35, 1.24);
        stampCap(solid, dm, elbBx, elbBy, hndBx, hndBy, 1.24, 1.15);
      }

      for (let y = 1; y < H - 1; y++) {
        for (let x = 1; x < W - 1; x++) {
          const idx = y * W + x;
          if (!solid[idx]) continue;
          const dEdge = -dm[idx];
          putPx(d, x, y, dEdge < 0.75 ? shad : dEdge < 1.8 ? deep : core, 255);
        }
      }
      // Faint dark-red 1px outline with subtle digital shimmer
      for (let y = 1; y < H - 1; y++) {
        for (let x = 1; x < W - 1; x++) {
          const idx = y * W + x;
          if (solid[idx]) continue;
          if (!(solid[idx - 1] || solid[idx + 1] || solid[idx - W] || solid[idx + W])) continue;
          const fl = hash2D(x, y, fIdx + 19);
          putPx(d, x, y, fl > 0.78 ? redGlint : fl > 0.32 ? redOut : redSoft, 195);
        }
      }

      if (variant === "back") {
        // Backward-facing view: no eyes visible; subtle dark hunched spine ridge along back
        const rx = Math.round(headX + 5.2);
        const ry = Math.round(headY + 4.5);
        for (let s = 0; s < 6; s++) {
          const sx = rx + Math.round(Math.sin(s * 0.5) * 0.6);
          const sy = ry + s * 2;
          if (sy > 1 && sy < H - 1 && solid[sy * W + sx]) {
            putPx(d, sx, sy, backRidge, 255);
          }
        }
        ctx.putImageData(img, 0, 0);
        return c;
      }

      // Two thin stark-white vertical slit eyes (no pupils), with character's left eye (our right) slightly higher for a tilted-head look!
      const lx = Math.round(headX - (variant === "clash" ? 2.4 : 2.3));
      const rx = Math.round(headX + (variant === "clash" ? 0.1 : 0.3));
      const ey = Math.round(headY - 0.1);
      // Viewer's left eye (slightly lower)
      putPx(d, lx, ey,     eyeW, 255);
      putPx(d, lx, ey + 1, eyeW, 255);
      putPx(d, lx, ey + 2, eyeRim, 220);
      // Viewer's right eye (character's left eye — 1px higher so head reads tilted!)
      putPx(d, rx, ey - 1, eyeW, 255);
      putPx(d, rx, ey,     eyeW, 255);
      putPx(d, rx, ey + 1, eyeRim, 220);

      ctx.putImageData(img, 0, 0);
      return c;
    });
  }

  // Lesser Husk 2D Grid forward-facing head icon (28x28, faint dark-red rim, tilted thin white slit eyes)
  function bakeLesserHuskHeadIcon() {
    const S = 28;
    const core = hexToRgb("#040407");
    const deep = hexToRgb("#0a0a11");
    const shad = hexToRgb("#16131d");
    const redOut = hexToRgb("#cbd5e1");   // MEMORY silvery-white outline
    const eyeW = hexToRgb("#ffffff");
    const eyeRim = hexToRgb("#d8e2ef");
    const c = makeCanvas(S, S);
    const ctx = c.getContext("2d");
    const img = ctx.createImageData(S, S);
    const d = img.data;
    const solid = new Uint8Array(S * S);
    const dm = new Float32Array(S * S).fill(99);

    const stampOv = (cx, cy, rx, ry) => {
      for (let y = 1; y < S - 1; y++) {
        for (let x = 1; x < S - 1; x++) {
          const dist = (Math.hypot((x - cx) / rx, (y - cy) / ry) - 1) * Math.min(rx, ry);
          const idx = y * S + x;
          if (dist < dm[idx]) dm[idx] = dist;
          if (dist <= 0) solid[idx] = 1;
        }
      }
    };
    const putPx = (x, y, col, a = 255) => {
      x = Math.round(x); y = Math.round(y);
      if (x < 0 || y < 0 || x >= S || y >= S) return;
      const i = (y * S + x) * 4;
      d[i] = col[0]; d[i + 1] = col[1]; d[i + 2] = col[2]; d[i + 3] = a;
    };

    // Slightly tilted hunched head + shoulder hint
    stampOv(13.5, 13.4, 6.8, 7.6);
    stampOv(13.5, 21.2, 9.2, 3.6);

    for (let y = 1; y < S - 1; y++) {
      for (let x = 1; x < S - 1; x++) {
        const idx = y * S + x;
        if (!solid[idx]) continue;
        const dEdge = -dm[idx];
        putPx(x, y, dEdge < 0.9 ? shad : dEdge < 2.1 ? deep : core, 255);
      }
    }
    for (let y = 1; y < S - 1; y++) {
      for (let x = 1; x < S - 1; x++) {
        const idx = y * S + x;
        if (solid[idx]) continue;
        if (solid[idx - 1] || solid[idx + 1] || solid[idx - S] || solid[idx + S]) {
          putPx(x, y, redOut, 200);
        }
      }
    }
    // Thin white slit eyes (no pupils) — character's left eye (our right) slightly higher!
    putPx(10, 13, eyeW, 255);
    putPx(10, 14, eyeW, 255);
    putPx(10, 15, eyeRim, 220);

    putPx(16, 11, eyeW, 255);
    putPx(16, 12, eyeW, 255);
    putPx(16, 13, eyeRim, 220);

    ctx.putImageData(img, 0, 0);
    return c;
  }

  // Stinger Swarm Phantasm (BREACH): Option-3 Jagged Needle-Cluster (8-frame 32x32 buzzing cloud of tiny black shadow-wasps, no eyes)
  // variant: "front", "back" (darker rear buzz cloud), "clash" (dense aggressive swarm darting left toward opposing fighter)
  function bakeStingerSwarmFrames(variant = "front") {
    const S = 32;
    const core = hexToRgb("#040407");
    const deep = hexToRgb("#11131b");
    const wing = hexToRgb("#4c556b");
    const mist = hexToRgb("#1c202c");
    const redTip = hexToRgb("#9f1b2f");

    const blendPx = (d, x, y, col, a = 255) => {
      x = Math.round(x); y = Math.round(y);
      if (x < 0 || y < 0 || x >= S || y >= S) return;
      const i = (y * S + x) * 4;
      if (a < 255 && d[i + 3] > 0) {
        const fa = a / 255;
        d[i]     = Math.round(d[i] * (1 - fa) + col[0] * fa);
        d[i + 1] = Math.round(d[i + 1] * (1 - fa) + col[1] * fa);
        d[i + 2] = Math.round(d[i + 2] * (1 - fa) + col[2] * fa);
        d[i + 3] = Math.min(255, Math.round(d[i + 3] + a * (1 - d[i + 3] / 255)));
        return;
      }
      d[i] = col[0]; d[i + 1] = col[1]; d[i + 2] = col[2]; d[i + 3] = a;
    };

    const bugs = Array.from({ length: 14 }, (_, i) => ({
      a0: i * 2.39996,
      rx: 2.4 + (i % 5) * 2.05,
      ry: 1.9 + ((i * 3) % 5) * 1.45,
      spd: (i % 2 ? 1 : -1) * (1 + (i % 3) * 0.5)
    }));

    return [0, 1, 2, 3, 4, 5, 6, 7].map((f) => {
      const c = makeCanvas(S, S);
      const ctx = c.getContext("2d");
      const img = ctx.createImageData(S, S);
      const d = img.data;
      const t = (f / 8) * Math.PI * 2;
      const cx = variant === "clash" ? 14.0 : 15.5;
      const cy = 15.5;
      const spread = variant === "clash" ? 0.84 : 1.05;

      for (let y = 6; y < 26; y++) {
        for (let x = 5; x < 27; x++) {
          const dist = Math.hypot((x - cx) / (7.2 * spread), (y - cy) / (5.4 * spread));
          if (dist < 1.0 && hash2D(x, y, f * 5 + 3) > 0.62) {
            blendPx(d, x, y, mist, 80);
          }
        }
      }

      bugs.forEach((b, i) => {
        const ang = b.a0 + t * b.spd;
        const jx = (hash2D(i, f, 7) - 0.5) * 2.4;
        const jy = (hash2D(f, i, 13) - 0.5) * 2.2;
        const bx = cx + Math.cos(ang) * (b.rx * spread) + jx;
        const by = cy + Math.sin(ang) * (b.ry * spread) + jy;
        blendPx(d, bx, by, core, 255);
        blendPx(d, bx + 1, by, core, 255);
        blendPx(d, bx, by + 1, deep, 255);
        const dir = variant === "back" ? 1 : -1;
        blendPx(d, bx + dir, by + 1, (variant !== "back" && i % 3 === 0) ? redTip : core, 240);
        blendPx(d, bx - dir * 2, by, deep, 220);
        const wingUp = (f + i) % 2 === 0;
        blendPx(d, bx + (wingUp ? 0 : 1), by - 1, wing, 195);
      });

      ctx.putImageData(img, 0, 0);
      return c;
    });
  }

  // Black Racer Phantasm (DETECT): Option-3 3/4 Arched Stalker (40x32)
  // variant: "front" (still winding diagonal body, subtle sizing-up head bob), "back" (facing away, no eyes), "clash" (coiled tightly, leaning head back ready to strike!)
  function bakeBlackRacerFrames(variant = "front") {
    const W = 40, H = 32;
    const core = hexToRgb("#040508");
    const deep = hexToRgb("#0d111a");
    const sheen = hexToRgb("#223044");
    const blueRim = hexToRgb("#2e5175");
    const eyeW = hexToRgb("#ffffff");
    const eyeGold = hexToRgb("#fef08a");
    const tongue = hexToRgb("#e11d48");

    const putPx = (d, x, y, col, a = 255) => {
      x = Math.round(x); y = Math.round(y);
      if (x < 0 || y < 0 || x >= W || y >= H) return;
      const i = (y * W + x) * 4;
      d[i] = col[0]; d[i + 1] = col[1]; d[i + 2] = col[2]; d[i + 3] = a;
    };
    const stampCap = (solid, dm, ax, ay, bx, by, rA, rB) => {
      const dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy || 0.0001;
      const rMax = Math.max(rA, rB) + 2;
      for (let y = Math.max(1, Math.floor(Math.min(ay, by) - rMax)); y <= Math.min(H - 2, Math.ceil(Math.max(ay, by) + rMax)); y++) {
        for (let x = Math.max(1, Math.floor(Math.min(ax, bx) - rMax)); x <= Math.min(W - 2, Math.ceil(Math.max(ax, bx) + rMax)); x++) {
          const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / len2));
          const dist = Math.hypot(x - (ax + dx * t), y - (ay + dy * t)) - (rA + (rB - rA) * t);
          const idx = y * W + x;
          if (dist < dm[idx]) dm[idx] = dist;
          if (dist <= 0) solid[idx] = 1;
        }
      }
    };

    const count = variant === "clash" ? 6 : 8;
    return Array.from({ length: count }, (_, f) => {
      const c = makeCanvas(W, H);
      const ctx = c.getContext("2d");
      const img = ctx.createImageData(W, H);
      const d = img.data;
      const solid = new Uint8Array(W * H);
      const dm = new Float32Array(W * H).fill(99);
      const t = (f / count) * Math.PI * 2;

      let hx = 11.5, hy = 10.2;
      if (variant === "clash") {
        // CLASH POSE: coiled tightly on the ground with neck arched & head leaned BACK ready to strike left at Player 1!
        const tense = Math.sin(t) * 0.85;
        const coilPts = [
          { x: 14, y: 26, r: 2.3 }, { x: 22, y: 28, r: 2.3 }, { x: 30, y: 26, r: 2.1 },
          { x: 31, y: 22, r: 2.0 }, { x: 24, y: 20, r: 2.1 }, { x: 16, y: 21, r: 2.2 },
          { x: 14, y: 24, r: 2.1 }, { x: 22, y: 24.5, r: 2.0 }, { x: 27, y: 22, r: 1.9 },
          { x: 27 + tense * 0.4, y: 16.5 + tense * 0.4, r: 2.0 },
          { x: 24 + tense * 0.6, y: 10.8 + tense * 0.6, r: 2.1 },
          { x: 18.5 + tense * 0.7, y: 9.2 + tense * 0.5, r: 2.2 }
        ];
        for (let i = 0; i < coilPts.length - 1; i++) {
          stampCap(solid, dm, coilPts[i].x, coilPts[i].y, coilPts[i + 1].x, coilPts[i + 1].y, coilPts[i].r, coilPts[i + 1].r);
        }
        stampCap(solid, dm, 30, 26, 35, 24.5, 1.4, 0.7);
        hx = 18.5 + tense * 0.7;
        hy = 9.2 + tense * 0.5;
        stampCap(solid, dm, hx - 3.6, hy + 0.6, hx + 1.4, hy - 0.6, 1.45, 2.55);
      } else {
        const headBobY = Math.sin(t) * 1.15;
        const headSwayX = Math.sin(t * 0.5) * 0.6;
        const bodyPts = [
          { x: 11.5 + headSwayX, y: 10.2 + headBobY, r: 2.2 },
          { x: 13.8 + headSwayX * 0.5, y: 14.0 + headBobY * 0.5, r: 2.1 },
          { x: 13.2, y: 19.2, r: 2.35 },
          { x: 17.5, y: 23.0, r: 2.45 },
          { x: 23.8, y: 21.8, r: 2.25 },
          { x: 27.6, y: 17.8, r: 1.95 },
          { x: 32.0, y: 18.8, r: 1.45 },
          { x: 35.6, y: 16.5, r: 0.90 }
        ];
        for (let i = 0; i < bodyPts.length - 1; i++) {
          stampCap(solid, dm, bodyPts[i].x, bodyPts[i].y, bodyPts[i + 1].x, bodyPts[i + 1].y, bodyPts[i].r, bodyPts[i + 1].r);
        }
        hx = bodyPts[0].x;
        hy = bodyPts[0].y;
        stampCap(solid, dm, hx - 2.6, hy + 1.4, hx + 1.4, hy - 0.4, 1.55, 2.55);
      }

      for (let y = 1; y < H - 1; y++) {
        for (let x = 1; x < W - 1; x++) {
          const idx = y * W + x;
          if (!solid[idx]) continue;
          const dEdge = -dm[idx];
          putPx(d, x, y, dEdge < 0.72 ? sheen : dEdge < 1.45 ? deep : core, 255);
        }
      }
      for (let y = 1; y < H - 1; y++) {
        for (let x = 1; x < W - 1; x++) {
          const idx = y * W + x;
          if (solid[idx]) continue;
          if (solid[idx - 1] || solid[idx + 1] || solid[idx - W] || solid[idx + W]) {
            putPx(d, x, y, variant === "clash" ? blueRim : sheen, 130);
          }
        }
      }

      if (variant !== "back") {
        putPx(d, hx - 2.0, hy - 0.1, eyeGold, 245);
        putPx(d, hx - 0.2, hy + 0.4, eyeW, 255);
        putPx(d, hx + 0.7, hy + 0.2, eyeGold, 245);
        if ((variant === "front" && f === 3) || (variant === "clash" && (f === 2 || f === 3))) {
          putPx(d, hx - 4.2, hy + 1.6, tongue, 240);
          putPx(d, hx - 5.4, hy + 1.2, tongue, 220);
          putPx(d, hx - 5.2, hy + 2.4, tongue, 220);
        }
      }

      ctx.putImageData(img, 0, 0);
      return c;
    });
  }

  // Black Racer 2D Grid forward-facing viper head icon (28x28)
  function bakeBlackRacerHeadIcon() {
    const S = 28;
    const core = hexToRgb("#040508");
    const deep = hexToRgb("#0d111a");
    const sheen = hexToRgb("#2e5175");
    const eyeW = hexToRgb("#ffffff");
    const eyeGold = hexToRgb("#fef08a");
    const c = makeCanvas(S, S);
    const ctx = c.getContext("2d");
    const img = ctx.createImageData(S, S);
    const d = img.data;
    const solid = new Uint8Array(S * S);
    const putPx = (x, y, col, a = 255) => {
      x = Math.round(x); y = Math.round(y);
      if (x < 0 || y < 0 || x >= S || y >= S) return;
      const i = (y * S + x) * 4;
      d[i] = col[0]; d[i + 1] = col[1]; d[i + 2] = col[2]; d[i + 3] = a;
    };
    for (let y = 5; y <= 23; y++) {
      let hw = 0;
      if (y <= 13) hw = Math.round(2.5 + (y - 5) * 0.78);
      else if (y <= 20) hw = Math.round(8.8 - (y - 13) * 0.85);
      else hw = 3;
      for (let x = 14 - hw; x <= 13 + hw; x++) {
        if (x > 1 && x < S - 2) solid[y * S + x] = 1;
      }
    }
    for (let y = 1; y < S - 1; y++) {
      for (let x = 1; x < S - 1; x++) {
        const idx = y * S + x;
        if (solid[idx]) {
          const edge = !(solid[idx - 1] && solid[idx + 1] && solid[idx - S] && solid[idx + S]);
          putPx(x, y, edge ? deep : core, 255);
        } else if (solid[idx - 1] || solid[idx + 1] || solid[idx - S] || solid[idx + S]) {
          putPx(x, y, sheen, 180);
        }
      }
    }
    putPx(8, 12, eyeGold); putPx(9, 13, eyeW); putPx(10, 13, eyeGold);
    putPx(19, 12, eyeGold); putPx(18, 13, eyeW); putPx(17, 13, eyeGold);
    ctx.putImageData(img, 0, 0);
    return c;
  }

  // Rogue Guardian Phantasm (SECURE): Option-2 3/4 Fiddler-Aegis Futuristic Metallic Crab (48x38)
  // variant: "front" (3/4 chrome fiddler crab), "back" (3/4 rear carapace & legs, no eyes), "clash" (BOTH claws raised high above its head in threatening posture!)
  function bakeRogueGuardianFrames(variant = "front", friendly = false) {
    const W = 48, H = 38;
    const P = {
      out: hexToRgb("#090d14"),
      joint: hexToRgb("#242e3e"),
      mDeep: hexToRgb("#475569"),
      mDark: hexToRgb("#64748b"),
      mMid: hexToRgb("#94a3b8"),
      mLight: hexToRgb("#cbd5e1"),
      mSpec: hexToRgb("#eef2f6"),
      white: hexToRgb("#ffffff"),
      ledDeep: hexToRgb(friendly ? "#0284c7" : "#9333ea"),
      ledMid: hexToRgb(friendly ? "#38bdf8" : "#f43f5e"),
      ledHi: hexToRgb(friendly ? "#bae6fd" : "#fda4af")
    };
    const putPx = (d, x, y, col, a = 255) => {
      x = Math.round(x); y = Math.round(y);
      if (x < 0 || y < 0 || x >= W || y >= H) return;
      const i = (y * W + x) * 4;
      d[i] = col[0]; d[i + 1] = col[1]; d[i + 2] = col[2]; d[i + 3] = a;
    };
    const drawTaper = (d, x0, y0, x1, y1, r0, r1, col, hiCol = null) => {
      const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)) * 2 + 2;
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const cx = x0 + (x1 - x0) * t, cy = y0 + (y1 - y0) * t;
        const r = r0 + (r1 - r0) * t;
        for (let dy = -Math.ceil(r); dy <= Math.ceil(r); dy++) {
          for (let dx = -Math.ceil(r); dx <= Math.ceil(r); dx++) {
            if (Math.hypot(dx, dy) <= r) {
              putPx(d, cx + dx, cy + dy, (hiCol && dy < -r * 0.2) ? hiCol : col);
            }
          }
        }
      }
    };
    const drawLeg = (d, sx, sy, kx, ky, fx, fy, isFar) => {
      drawTaper(d, sx, sy, kx, ky, 1.35, 1.0, isFar ? P.mDeep : P.mDark, isFar ? P.mDark : P.mLight);
      drawTaper(d, kx, ky, fx, fy, 1.0, 0.45, isFar ? P.joint : P.mDeep, isFar ? null : P.mMid);
      putPx(d, kx, ky, P.joint);
      putPx(d, kx, ky - 1, isFar ? P.mMid : P.mSpec);
    };
    const drawClaw = (d, shX, shY, elX, elY, wristX, wristY, dirX, dirY, sc, openAmt, isFar) => {
      const baseC = isFar ? P.mDark : P.mMid;
      const litC = isFar ? P.mMid : P.mLight;
      const specC = isFar ? P.mLight : P.mSpec;
      drawTaper(d, shX, shY, elX, elY, 1.15 * sc, 1.35 * sc, P.joint, baseC);
      drawTaper(d, elX, elY, wristX, wristY, 1.35 * sc, 2.0 * sc, baseC, litC);
      putPx(d, elX, elY, P.ledDeep);
      const palmX = wristX + dirX * 2.2 * sc, palmY = wristY + dirY * 2.2 * sc;
      drawTaper(d, wristX, wristY, palmX, palmY, 2.0 * sc, 2.2 * sc, litC, specC);
      const px = -dirY, py = dirX;
      const spread = (2.7 + openAmt * 1.1) * sc;
      const u1x = palmX + dirX * 2.6 * sc + px * spread;
      const u1y = palmY + dirY * 2.6 * sc + py * spread;
      const u2x = palmX + dirX * 6.0 * sc + px * (spread * 0.35);
      const u2y = palmY + dirY * 6.0 * sc + py * (spread * 0.35);
      drawTaper(d, palmX + px * 0.9 * sc, palmY + py * 0.9 * sc, u1x, u1y, 1.45 * sc, 1.1 * sc, litC, specC);
      drawTaper(d, u1x, u1y, u2x, u2y, 1.1 * sc, 0.45 * sc, specC, P.white);
      const l1x = palmX + dirX * 2.3 * sc - px * (spread * 0.85);
      const l1y = palmY + dirY * 2.3 * sc - py * (spread * 0.85);
      const l2x = palmX + dirX * 5.2 * sc - px * (spread * 0.25);
      const l2y = palmY + dirY * 5.2 * sc - py * (spread * 0.25);
      drawTaper(d, palmX - px * 0.8 * sc, palmY - py * 0.8 * sc, l1x, l1y, 1.25 * sc, 0.95 * sc, P.mDark, litC);
      drawTaper(d, l1x, l1y, l2x, l2y, 0.95 * sc, 0.45 * sc, litC, null);
      putPx(d, palmX + dirX * 0.8 * sc, palmY + dirY * 0.8 * sc, P.ledMid);
      putPx(d, wristX, wristY, P.ledHi);
    };

    return [0, 1, 2, 3].map((f) => {
      const c = makeCanvas(W, H);
      const ctx = c.getContext("2d");
      const img = ctx.createImageData(W, H);
      const d = img.data;
      const bob = (f === 1 || f === 2) ? 1 : 0;
      const step = f === 0 ? -1.0 : f === 2 ? 1.0 : 0;
      const openAmt = f === 2 ? 1.0 : f === 3 ? 0.4 : 0.0;

      if (variant === "clash") {
        // CLASH POSE: threatening crab stance with BOTH claws (including the huge fiddler claw!) raised HIGH ABOVE ITS HEAD!
        drawLeg(d, 19, 25 + bob, 13, 21 + bob, 9,  32 + step * 0.6, true);
        drawLeg(d, 23, 24 + bob, 18, 20 + bob, 14, 33 - step * 0.6, true);
        drawClaw(d, 18, 21 + bob, 13, 15 + bob, 11, 11 + bob, -0.45, -0.89, 0.72, 0.9 + openAmt * 0.4, true);

        const cx = 26, cy = 23 + bob;
        for (let y = 16 + bob; y <= 29 + bob; y++) {
          for (let x = 16; x <= 37; x++) {
            const dx = (x - cx) / 10.2, dy = (y - cy) / 5.8;
            if (Math.hypot(dx, dy) > 1.0) continue;
            const sh = dx * 0.35 + dy * 0.88;
            let col = sh < -0.5 ? P.white : sh < -0.1 ? P.mSpec : sh < 0.35 ? P.mLight : sh < 0.68 ? P.mMid : P.mDark;
            if (dy > 0.2 && dy < 0.38 && dx > -0.6 && dx < 0.8) col = P.joint;
            if (dx > 0.1 && dx < 0.72 && Math.abs(dy + 0.05) < 0.14) col = P.ledMid;
            putPx(d, x, y, col);
          }
        }
        drawTaper(d, 19, 19 + bob, 17, 15 + bob, 0.65, 0.65, P.mDark);
        putPx(d, 16, 14 + bob, P.ledMid); putPx(d, 17, 14 + bob, P.white);
        drawTaper(d, 23, 19 + bob, 22, 15 + bob, 0.65, 0.65, P.mDark);
        putPx(d, 21, 14 + bob, P.ledHi); putPx(d, 22, 14 + bob, P.white);

        drawLeg(d, 28, 26 + bob, 33, 24 + bob, 32, 34 + step * 0.5, false);
        drawLeg(d, 32, 24 + bob, 38, 22 + bob, 40, 33 - step * 0.5, false);
        drawLeg(d, 34, 22 + bob, 41, 19 + bob, 44, 30 + step * 0.5, false);

        drawClaw(d, 25, 22 + bob, 26, 16 + bob, 23, 11 + bob, -0.55, -0.83, 1.38, 0.9 + openAmt * 0.4, false);
        putPx(d, 22, 10 + bob, P.white);
        putPx(d, 21, 10 + bob, P.ledHi);
      } else {
        drawLeg(d, 19, 21 + bob, 13, 15 + bob, 8,  26 + step, true);
        drawLeg(d, 23, 18 + bob, 18, 12 + bob, 13, 23 - step, true);
        drawClaw(d, 17, 19 + bob, 14, 15 + bob, 12, 15 + bob, -0.85, -0.5, 0.62, openAmt * 0.5, true);

        const cx = 27, cy = 19 + bob;
        for (let y = 12 + bob; y <= 25 + bob; y++) {
          for (let x = 16; x <= 38; x++) {
            const dx = (x - cx) / 10.5, dy = (y - cy) / 5.8;
            if (Math.hypot(dx, dy) > 1.0) continue;
            const sh = dx * 0.35 + dy * 0.88;
            let col = sh < -0.5 ? P.white : sh < -0.1 ? P.mSpec : sh < 0.35 ? P.mLight : sh < 0.68 ? P.mMid : P.mDark;
            if (dy > 0.2 && dy < 0.38 && dx > -0.6 && dx < 0.8) col = P.joint;
            if (dx > 0.1 && dx < 0.72 && Math.abs(dy + 0.05) < 0.14) col = P.ledMid;
            if (variant === "back" && Math.abs(dx - 0.1) < 0.12 && dy > -0.6 && dy < 0.5) col = P.joint;
            putPx(d, x, y, col);
          }
        }
        if (variant !== "back") {
          drawTaper(d, 19, 15 + bob, 17, 11 + bob, 0.65, 0.65, P.mDark);
          putPx(d, 16, 10 + bob, P.ledMid); putPx(d, 17, 10 + bob, P.white);
          drawTaper(d, 23, 15 + bob, 22, 11 + bob, 0.65, 0.65, P.mDark);
          putPx(d, 21, 10 + bob, P.ledHi); putPx(d, 22, 10 + bob, P.white);
        }
        drawLeg(d, 29, 23 + bob, 34, 21 + bob, 33, 32 + step, false);
        drawLeg(d, 33, 21 + bob, 39, 18 + bob, 41, 31 - step, false);
        drawLeg(d, 35, 19 + bob, 42, 15 + bob, 45, 27 + step, false);
        drawClaw(d, 24, 23 + bob, 21, 27 + bob, 17, 26 + bob, -0.95, -0.22, 1.48, openAmt, false);
        putPx(d, 16, 25 + bob, P.white);
        putPx(d, 15, 25 + bob, P.ledHi);
        putPx(d, 14, 25 + bob, P.ledMid);
      }

      const solid = new Uint8Array(W * H);
      for (let i = 0; i < W * H; i++) if (d[i * 4 + 3] > 200) solid[i] = 1;
      for (let y = 1; y < H - 1; y++) {
        for (let x = 1; x < W - 1; x++) {
          const idx = y * W + x;
          if (solid[idx]) continue;
          if (solid[idx - 1] || solid[idx + 1] || solid[idx - W] || solid[idx + W]) putPx(d, x, y, P.out);
        }
      }
      ctx.putImageData(img, 0, 0);
      return c;
    });
  }

  // Rogue Guardian 2D Grid forward-facing metallic crab head/carapace icon (28x28)
  function bakeRogueGuardianHeadIcon() {
    const S = 28;
    const out = hexToRgb("#090d14");
    const joint = hexToRgb("#242e3e");
    const mDark = hexToRgb("#64748b");
    const mMid = hexToRgb("#94a3b8");
    const mLight = hexToRgb("#cbd5e1");
    const mSpec = hexToRgb("#f1f5f9");
    const ledMid = hexToRgb("#f43f5e");
    const ledHi = hexToRgb("#fda4af");
    const white = hexToRgb("#ffffff");
    const c = makeCanvas(S, S);
    const ctx = c.getContext("2d");
    const img = ctx.createImageData(S, S);
    const d = img.data;
    const putPx = (x, y, col, a = 255) => {
      x = Math.round(x); y = Math.round(y);
      if (x < 0 || y < 0 || x >= S || y >= S) return;
      const i = (y * S + x) * 4;
      d[i] = col[0]; d[i + 1] = col[1]; d[i + 2] = col[2]; d[i + 3] = a;
    };
    for (let y = 10; y <= 23; y++) {
      for (let x = 4; x <= 23; x++) {
        const r = Math.hypot((x - 13.5) / 9.2, (y - 16.5) / 6.2);
        if (r > 1.0) continue;
        let col = y <= 13 ? mSpec : y <= 17 ? mLight : y <= 20 ? mMid : mDark;
        if (y === 18 && x >= 7 && x <= 20) col = joint;
        putPx(x, y, col);
      }
    }
    putPx(9, 10, joint); putPx(8, 9, mDark); putPx(8, 8, ledMid); putPx(9, 8, white);
    putPx(18, 10, joint); putPx(19, 9, mDark); putPx(19, 8, ledHi); putPx(18, 8, white);
    for (let x = 10; x <= 17; x++) putPx(x, 15, (x === 13 || x === 14) ? white : ledMid);
    const solid = new Uint8Array(S * S);
    for (let i = 0; i < S * S; i++) if (d[i * 4 + 3] > 200) solid[i] = 1;
    for (let y = 1; y < S - 1; y++) {
      for (let x = 1; x < S - 1; x++) {
        const idx = y * S + x;
        if (solid[idx]) continue;
        if (solid[idx - 1] || solid[idx + 1] || solid[idx - S] || solid[idx + S]) putPx(x, y, out);
      }
    }
    ctx.putImageData(img, 0, 0);
    return c;
  }

  const ZERO_IDX = { lava: 0, coal: 0, circuit: 0, magnet: 0, ocean: 0, mist: 0, fan: 0, dark: 0, cloud: 0, sand: 0, earth: 0 };

  const sprites = {
    boardFrames: { 5: bakeBoardFrame(5) },
    concrete: bakeConcreteTile(),
    tileStone: null,
    droneP1Frames: bakeScoutDroneFrames(false),
    droneP2Frames: bakeScoutDroneFrames(true),
    ghostWingFrames: bakeGhostWingFrames("front"),
    ghostWingBackFrames: bakeGhostWingFrames("back"),
    ghostWingClashFrames: bakeGhostWingFrames("clash"),
    lesserHuskFrames: bakeLesserHuskFrames("front"),
    lesserHuskBackFrames: bakeLesserHuskFrames("back"),
    lesserHuskClashFrames: bakeLesserHuskFrames("clash"),
    lesserHuskHead: bakeLesserHuskHeadIcon(),
    stingerSwarmFrames: bakeStingerSwarmFrames("front"),
    stingerSwarmBackFrames: bakeStingerSwarmFrames("back"),
    stingerSwarmClashFrames: bakeStingerSwarmFrames("clash"),
    blackRacerFrames: bakeBlackRacerFrames("front"),
    blackRacerBackFrames: bakeBlackRacerFrames("back"),
    blackRacerClashFrames: bakeBlackRacerFrames("clash"),
    blackRacerHead: bakeBlackRacerHeadIcon(),
    rogueGuardianFrames: bakeRogueGuardianFrames("front"),
    rogueGuardianBackFrames: bakeRogueGuardianFrames("back"),
    rogueGuardianClashFrames: bakeRogueGuardianFrames("clash"),
    rogueGuardianHead: bakeRogueGuardianHeadIcon(),
    cracked: bakeCrackedTile(false),
    crackedCrumbling: bakeCrackedTile(true),
    voidTile: bakeVoidTile(),
    metal: bakeMetalTile(),
    cloudFrames: Array.from({ length: CLOUD_FRAMES }, (_, i) => bakeCloudTile(i)),
    ice: bakeIceBase(false, false),
    thin_ice: bakeIceBase(true, false),
    thinIceCrumbling: bakeIceBase(true, true),
    bounce: bakeBounceTile(),
    mistFrames: Array.from({ length: MIST_FRAMES }, (_, i) => bakeMistTile(i)),
    earthFrames: Array.from({ length: EARTH_FRAMES }, (_, i) => bakeSoilTile(i)),
    ash: bakeAshTile(),
    sandFrames: Array.from({ length: SAND_FRAMES }, (_, i) => bakeSandTile(i)),
    glass: bakeGlassTile(),
    coalFrames: Array.from({ length: COAL_FRAMES }, (_, i) => bakeCoalTile(i)),
    lavaFrames: Array.from({ length: LAVA_FRAMES }, (_, i) => bakeLavaTile(i)),
    magnetFrames: Array.from({ length: MAGNET_FRAMES }, (_, i) => bakeMagnetTile(i)),
    circuitFrames: Array.from({ length: CIRCUIT_FRAMES }, (_, i) => bakeCircuitTile(i)),
    oceanFrames: Array.from({ length: OCEAN_FRAMES }, (_, i) => bakeOceanTile(i)),
    fanFrames: Array.from({ length: FAN_FRAMES }, (_, i) => bakeFanTile(i)),
    darkFrames: Array.from({ length: DARK_FRAMES }, (_, i) => bakeDarkTile(i)),
    training_mat: bakeTrainingMatTile(),
    voidHalf: bakeVoidHalfSpace(),
    half: bakeHalfSpace(),
    palettes: PALETTE_CYCLE.reduce((acc, pk) => {
      acc[pk] = {
        fighter: bakeFighterSet(pk),
        helmetFrames: Array.from({ length: HELMET_FRAMES }, (_, i) => bakeHelmetTileIcon(pk, i)),
        helmet0: bakeHelmetTileIcon(pk, 0)
      };
      return acc;
    }, {}),
    p1HelmetFrames: null,
    p2HelmetFrames: null,
    p1: null,
    p2: null,
    fighters: { p1: null, p2: null }
  };

  function applyPlayerPalette(p1Key, persist = true, refreshUi = true) {
    const validKey = PALETTE_CYCLE.includes(p1Key) ? p1Key : "cyan";
    P1_PAL_KEY = validKey;
    P2_PAL_KEY = PALETTE_CYCLE[(PALETTE_CYCLE.indexOf(validKey) + 1) % PALETTE_CYCLE.length];
    const p1Set = sprites.palettes[P1_PAL_KEY];
    const p2Set = sprites.palettes[P2_PAL_KEY];
    sprites.p1HelmetFrames = p1Set.helmetFrames;
    sprites.p2HelmetFrames = p2Set.helmetFrames;
    sprites.p1 = p1Set.helmet0;
    sprites.p2 = p2Set.helmet0;
    sprites.fighters.p1 = p1Set.fighter;
    sprites.fighters.p2 = p2Set.fighter;
    if (persist) saveP1Palette(validKey);
    if (refreshUi) {
      if (typeof initUnitSwatches === "function") initUnitSwatches();
      if (typeof syncUI === "function") syncUI();
    }
  }

  function cyclePlayerPalette() {
    const nextIdx = (PALETTE_CYCLE.indexOf(P1_PAL_KEY) + 1) % PALETTE_CYCLE.length;
    const nextKey = PALETTE_CYCLE[nextIdx];
    applyPlayerPalette(nextKey, true, true);
    const p1Lbl = PALETTE_LABELS[P1_PAL_KEY] || P1_PAL_KEY;
    const p2Lbl = PALETTE_LABELS[P2_PAL_KEY] || P2_PAL_KEY;
    state.hitFx = {
      row: state.units.p1.row,
      col: state.units.p1.col,
      text: `${p1Lbl.toUpperCase()} / ${p2Lbl.toUpperCase()}!`,
      fxType: P1_PAL_KEY === "green" ? "counter" : P1_PAL_KEY === "red" ? "lava" : "dodge",
      framesLeft: 46,
      maxFrames: 46
    };
  }

  applyPlayerPalette(P1_PAL_KEY, false, false);

  function getTileSprite(type, idx) {
    if (type === "coal") return sprites.coalFrames[idx.coal];
    if (type === "lava") return sprites.lavaFrames[idx.lava];
    if (type === "circuit") return sprites.circuitFrames[idx.circuit];
    if (type === "magnet") return sprites.magnetFrames[idx.magnet];
    if (type === "ocean") return sprites.oceanFrames[idx.ocean];
    if (type === "mist") return sprites.mistFrames[idx.mist];
    if (type === "fan") return sprites.fanFrames[idx.fan];
    if (type === "dark") return sprites.darkFrames[idx.dark];
    if (type === "cracked") return sprites.cracked;
    if (type === "cracked_crumbling") return sprites.crackedCrumbling;
    if (type === "void") return sprites.voidTile;
    if (type === "metal") return sprites.metal;
    if (type === "cloud") return sprites.cloudFrames[idx.cloud];
    if (type === "ice") return sprites.ice;
    if (type === "thin_ice") return sprites.thin_ice;
    if (type === "thin_ice_crumbling") return sprites.thinIceCrumbling;
    if (type === "bounce") return sprites.bounce;
    if (type === "training_mat") return sprites.training_mat;
    if (type === "earth") return sprites.earthFrames[idx.earth];
    if (type === "ash") return sprites.ash;
    if (type === "sand") return sprites.sandFrames[idx.sand];
    if (type === "glass") return sprites.glass;
    return sprites.concrete;
  }

  sprites.tileStone = getTileStoneFaces("concrete");

  // ---------------------------------------------------------------------------
  // Turn, Movement, Magnet Pull & Battle Card Combat
  // ---------------------------------------------------------------------------
  function animateUnitAlongPath(unitId, path, speed, onDone) {
    hideEntityTooltip();
    if (!state.animate && path && path.length >= 2) {
      const u = state.units[unitId];
      for (let i = 1; i < path.length; i++) {
        const prev = path[i - 1], arrived = path[i];
        const dr = Math.sign(arrived.row - prev.row), dc = Math.sign(arrived.col - prev.col);
        if (dr !== 0 || dc !== 0) u.lastMoveDir = { dr, dc };
        u.row = arrived.row;
        u.col = arrived.col;
        if (tileAt(arrived.row, arrived.col) === "lava") {
          const died = applyLavaDamage(u, "stepped onto");
          if (died) {
            state.activePathAnim = null;
            state.magnetBeam = null;
            state.busy = false;
            refreshReachable();
            syncUI();
            return;
          }
        }
      }
      state.activePathAnim = null;
      state.busy = false;
      if (onDone) onDone();
      return;
    }
    state.busy = true;
    state.activePathAnim = { unitId, path, segIdx: 0, progress: 0, speed, onDone };
    refreshReachable();
    syncUI();
  }

  function triggerCrumbleAt(row, col) {
    const t = tileAt(row, col);
    if (t !== "cracked" && t !== "thin_ice") return;
    const k = tileKey(row, col);
    if (state.crumbleTimers.has(k)) return;
    const target = t === "cracked" ? "void" : "ocean";
    state.crumbleTimers.set(k, { row, col, roundsLeft: 2, target, source: t });
    pushLog(`${coordLabel(row, col)} (${TILE_META[t].label}) started crumbling — becomes ${TILE_META[target].label} in 2 rounds!`);
  }

  function tickCrumbleTimers() {
    if (state.crumbleTimers.size === 0) return;
    let changed = false;
    state.crumbleTimers.forEach((entry, key) => {
      entry.roundsLeft--;
      if (entry.roundsLeft <= 0) {
        state.grid[entry.row][entry.col] = entry.target;
        state.crumbleTimers.delete(key);
        changed = true;
        pushLog(`${coordLabel(entry.row, entry.col)} crumbled into a ${TILE_META[entry.target].label}!`);
        if (!state.hitFx) {
          state.hitFx = {
            row: entry.row,
            col: entry.col,
            text: entry.target === "void" ? "CRUMBLED!" : "SHATTERED!",
            fxType: entry.target === "void" ? "abyss" : "dodge",
            framesLeft: 44,
            maxFrames: 44
          };
        }
      }
    });
  }

  function applyLavaDamage(unit, reasonText) {
    unit.hp = Math.max(0, unit.hp - LAVA_DMG);
    state.hitFx = {
      row: unit.row,
      col: unit.col,
      text: `LAVA -${LAVA_DMG}`,
      fxType: "lava",
      framesLeft: 44,
      maxFrames: 44
    };
    pushLog(`${unit.name} ${reasonText} a Lava Tile — took ${LAVA_DMG} Lava DMG! (${unit.hp}/${unit.maxHp} HP)`);
    if (unit.hp <= 0) {
      const victorId = opponentIdOf(unit.id);
      state.winnerId = victorId;
      pushLog(`${state.units[victorId].name} wins the battle!`);
      return true;
    }
    return false;
  }

  function animateObjectAlongPath(objId, path, speed, onDone) {
    state.busy = true;
    hideEntityTooltip();
    state.objectAnim = { objId, path, segIdx: 0, progress: 0, speed, onDone };
    refreshReachable();
    syncUI();
  }

  function stepPathAnimation() {
    ["p1", "p2"].forEach((uid) => {
      const g = net.guestGlide[uid];
      if (!g) return;
      g.t += 0.16;
      if (g.t >= 1) net.guestGlide[uid] = null;
    });

    if (state.objectAnim) {
      const oanim = state.objectAnim;
      oanim.progress += oanim.speed;
      if (oanim.progress >= 1) {
        oanim.progress = 0;
        oanim.segIdx++;
        const arrived = oanim.path[oanim.segIdx];
        const obj = objectById(oanim.objId);
        if (obj && arrived) {
          obj.row = arrived.row;
          obj.col = arrived.col;
        }
        if (oanim.segIdx >= oanim.path.length - 1) {
          const done = oanim.onDone;
          state.objectAnim = null;
          state.busy = false;
          if (done) done();
        }
      }
      return;
    }

    const anim = state.activePathAnim;
    if (!anim) return;

    anim.progress += anim.speed;
    if (anim.progress >= 1) {
      anim.progress = 0;
      const prev = anim.path[anim.segIdx];
      anim.segIdx++;
      const arrived = anim.path[anim.segIdx];
      const u = state.units[anim.unitId];
      const dr = Math.sign(arrived.row - prev.row);
      const dc = Math.sign(arrived.col - prev.col);
      if (dr !== 0 || dc !== 0) {
        u.lastMoveDir = { dr, dc };
      }
      u.row = arrived.row;
      u.col = arrived.col;

      if (tileAt(arrived.row, arrived.col) === "lava") {
        const died = applyLavaDamage(u, "stepped onto");
        if (died) {
          state.activePathAnim = null;
          state.magnetBeam = null;
          state.busy = false;
          refreshReachable();
          syncUI();
          return;
        }
        syncUI();
      }

      if (anim.segIdx >= anim.path.length - 1) {
        const done = anim.onDone;
        state.activePathAnim = null;
        state.busy = false;
        if (done) done();
      }
    }
  }

  function getUnitDrawPos(unitId) {
    const anim = state.activePathAnim;
    if (anim && anim.unitId === unitId) {
      const a = anim.path[anim.segIdx];
      const b = anim.path[anim.segIdx + 1];
      const t = anim.progress;
      const ease = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
      return {
        x: ORIGIN_X + (a.col + (b.col - a.col) * ease) * CELL,
        y: ORIGIN_Y + (a.row + (b.row - a.row) * ease) * CELL,
        shared: false
      };
    }
    const g = net.guestGlide[unitId];
    if (g) {
      const t = Math.min(1, g.t);
      const ease = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
      return {
        x: ORIGIN_X + (g.fromCol + (g.toCol - g.fromCol) * ease) * CELL,
        y: ORIGIN_Y + (g.fromRow + (g.toRow - g.fromRow) * ease) * CELL,
        shared: false
      };
    }
    const u = state.units[unitId];
    const shared = areSharingSpace();
    const shove = shared && state.animate
      ? (CLASH_SHOVE_TL[Math.floor(state.tick / CLASH_SHOVE_BEAT) % CLASH_SHOVE_TL.length] - 0.5)
      : 0;
    const offsetX = shared ? (unitId === "p1" ? -10.5 : 10.5) + shove : 0;
    return {
      x: ORIGIN_X + u.col * CELL + offsetX,
      y: ORIGIN_Y + u.row * CELL,
      shared
    };
  }

  function resolveEndOfTurnIceSlide(unitId, onComplete) {
    const u = state.units[unitId];
    const t = tileAt(u.row, u.col);
    if (t !== "ice" && t !== "thin_ice") { onComplete(); return; }

    const isSolidIce = t === "ice";
    const tileLabel = TILE_META[t].label;

    // Ending your turn on a solid Ice Tile triggers -1 MBL next turn (even after sliding off)
    if (isSolidIce && u.stats.mbl > 1) {
      u.mblSlowPending = true;
      u.mblSlowSource = "Ice";
    }

    const dir = u.lastMoveDir;
    if (!dir) {
      if (isSolidIce) {
        pushLog(`${u.name} ended turn on an ${tileLabel}${u.stats.mbl > 1 ? " — MBL -1 on next turn start!" : "."}`);
      }
      onComplete();
      return;
    }

    const sr = u.row + dir.dr;
    const sc = u.col + dir.dc;
    if (sr < 0 || sr >= GRID_SIZE || sc < 0 || sc >= GRID_SIZE) {
      pushLog(`${u.name} ended turn on a ${tileLabel} (blocked by border wall)${isSolidIce && u.stats.mbl > 1 ? " — MBL -1 next turn!" : "."}`);
      onComplete();
      return;
    }
    if (isMassiveAt(sr, sc)) {
      pushLog(`${u.name} ended turn on a ${tileLabel} (blocked by Tile Stone at ${coordLabel(sr, sc)})${isSolidIce && u.stats.mbl > 1 ? " — MBL -1 next turn!" : "."}`);
      onComplete();
      return;
    }

    const fromCoord = coordLabel(u.row, u.col);
    const toCoord = coordLabel(sr, sc);
    state.busy = true;
    state.hitFx = {
      row: u.row,
      col: u.col,
      text: "SLIDE!",
      fxType: "dodge",
      framesLeft: 34,
      maxFrames: 34
    };
    syncUI();

    scheduleTimeout(() => {
      animateUnitAlongPath(
        unitId,
        [{ row: u.row, col: u.col }, { row: sr, col: sc }],
        0.15,
        () => {
          state.inspectedTile = { row: sr, col: sc };
          pushLog(`${u.name} slid on ${TILE_META[t].short} ${fromCoord} → ${toCoord}!${isSolidIce && u.stats.mbl > 1 ? " (MBL -1 next turn)" : ""}`);
          state.busy = true;
          syncUI();
          scheduleTimeout(onComplete, 220);
        }
      );
    }, 160);
  }

  function pullUnitIntoMagnet(unitId, magnet, onComplete) {
    const u = state.units[unitId];
    const fromCoord = coordLabel(u.row, u.col);
    const toCoord = coordLabel(magnet.row, magnet.col);
    state.busy = true;
    state.magnetBeam = { fromRow: u.row, fromCol: u.col, toRow: magnet.row, toCol: magnet.col };
    syncUI();

    scheduleTimeout(() => {
      animateUnitAlongPath(
        unitId,
        [{ row: u.row, col: u.col }, { row: magnet.row, col: magnet.col }],
        0.16,
        () => {
          state.magnetBeam = null;
          state.inspectedTile = { row: magnet.row, col: magnet.col };
          pushLog(`Magnet pulled ${u.name} ${fromCoord} → ${toCoord}!`);
          state.busy = true;
          syncUI();
          scheduleTimeout(onComplete, 300);
        }
      );
    }, 220);
  }

  function resolveEndOfTurnMagnet(unitId, onComplete) {
    const u = state.units[unitId];
    const magnets = findCardinalMagnets(u.row, u.col);
    if (magnets.length === 0) { onComplete(); return; }
    if (magnets.length === 1) { pullUnitIntoMagnet(unitId, magnets[0], onComplete); return; }

    // 2+ adjacent Magnet Tiles: let the player choose which one pulls them!
    state.busy = false;
    state.magnetChoice = { unitId, options: magnets, onComplete };
    const listStr = magnets.map((m) => coordLabel(m.row, m.col)).join(" / ");
    pushLog(`Multiple Magnets adjacent (${listStr}) — click a highlighted Magnet Tile to choose pull!`);
    syncUI();
  }

  function moveActiveUnitTo(row, col) {
    if (state.busy || state.winnerId || isCardModalOpen() || !isMyTurn() || !areOnlineClassesReady()) return;
    const entry = state.reachable.get(tileKey(row, col));
    if (!entry) return;
    if (isGuest()) {
      sendGuestAction("MOVE", { row, col });
      return;
    }

    markMatchStarted();
    const mover = state.units[state.activeSide];
    breakTempBlockIfAny(mover, "moved");
    cancelSiegeModeOnMove(mover, "moved");
    const fromLabel = coordLabel(mover.row, mover.col);
    const toLabel = coordLabel(row, col);
    if (!isMenuMode()) {
      mover.mpHalf -= entry.costHalf;
      state.mpSpentThisTurnHalf += entry.costHalf;
    }

    animateUnitAlongPath(mover.id, entry.path, 0.11, () => {
      if (isMenuMode()) {
        mover.mpHalf = MAX_MP_HALF;
        state.mpSpentThisTurnHalf = 0;
        state.inspectedTile = { row, col };
        refreshReachable();
        syncUI();
        const hubMode = getHubModeAt(row, col);
        if (hubMode) openModeConfirmModal(hubMode.key);
        return;
      }
      pushLog(`${mover.name} moved ${fromLabel} → ${toLabel} (${formatMp(entry.costHalf)} MP).`);
      state.inspectedTile = { row, col };
      syncDroneHuntLocks();
      refreshReachable();
      syncUI();
      if (isTutorialMode()) onTutorialPlayerMoved(row, col);
    });
  }

  function mustDownloadToEndTurn(unit) {
    return (
      unit.hand.length < HAND_MAX_SIZE &&
      unit.stagedDownloads.length === 0 &&
      unit.deck.length > 0
    );
  }

  function endActiveTurn(forceEnd = false) {
    if (state.busy || state.winnerId || state.pendingAttack || state.magnetChoice || state.pushChoice) return;
    if (!forceEnd && !isMyTurn()) return;
    const endingId = state.activeSide;
    const endingUnit = state.units[endingId];
    if (!forceEnd && mustDownloadToEndTurn(endingUnit)) return;
    if (!forceEnd && isGuest()) {
      hideMobileSpacePopup(false);
      sendGuestAction("END_TURN", {});
      return;
    }
    hideMobileSpacePopup(false);
    markMatchStarted();

    // Lock in any staged card downloads now that the turn is ending
    if (endingUnit.stagedDownloads.length > 0) {
      const testDeck = isTestDeckUnit(endingUnit);
      const lockedNames = [];
      if (testDeck) {
        endingUnit.stagedDownloads.forEach((idx) => {
          if (idx >= 0 && idx < endingUnit.deck.length) {
            const cardId = endingUnit.deck[idx];
            endingUnit.downloading.push(cardId);
            lockedNames.push(BATTLE_CARDS[cardId].name);
          }
        });
      } else {
        const sorted = [...endingUnit.stagedDownloads].sort((a, b) => b - a);
        sorted.forEach((idx) => {
          if (idx >= 0 && idx < endingUnit.deck.length) {
            const [cardId] = endingUnit.deck.splice(idx, 1);
            endingUnit.downloading.push(cardId);
            lockedNames.unshift(BATTLE_CARDS[cardId].name);
          }
        });
      }
      endingUnit.stagedDownloads = [];
      if (lockedNames.length > 0) {
        const cnt = lockedNames.length;
        pushLog({
          owner: endingId,
          priv: `${endingUnit.name} locked in download: ${lockedNames.join(" & ")} (arrives next turn${testDeck ? " as TEST copies" : ""}).`,
          pub: `${endingUnit.name} locked in ${cnt} card download${cnt === 1 ? "" : "s"} (arrives next turn).`
        });
      }
    }

    state.quickStepActive = false;
    state.quickStepHandIndex = null;
    state.quickStepCommandId = null;
    state.quickStepDeckIndex = null;
    state.quickStepQuickDrawHandIndex = null;
    state.quickStepQuickDrawCommandId = null;
    state.quickStepRecallInfo = null;
    state.tileStonePlaceActive = false;
    state.tileStonePlaceSrc = null;
    state.dronePlaceActive = false;
    state.dronePlaceSrc = null;
    state.droneRepositionActive = false;
    state.attackTargetChoice = null;
    state.touchPendingMove = null;
    state.touchEntityTooltipId = null;
    closeCardModal();
    hideEntityTooltip();
    hideCursorTooltip();
    state.busy = true;
    state.reachable = new Map();
    syncUI();

    resolveEndOfTurnIceSlide(endingId, () => {
      resolveEndOfTurnMagnet(endingId, () => {
        // Clear ending player's active MBL slow (lasts strictly for that one turn)
        endingUnit.mblPenalty = 0;
        endingUnit.mblPenaltySource = null;

        // Expire non-Drone HUNT debuffs once the hunter finishes their 1 follow-up turn
        ["p1", "p2"].forEach((uid) => {
          const u = state.units[uid];
          if (u && u.hunted && u.huntedSource !== "drone" && u.huntedBy === endingId && state.turnNumber > (u.huntedAppliedTurn || 0)) {
            u.hunted = false;
            u.huntedBy = null;
            u.huntedAppliedTurn = 0;
            u.huntedSource = null;
            pushLog(`HUNT wore off on ${u.name}.`);
          }
        });

        // Low-Hovering Scout Drone end-of-turn Void Space check (Airborne drones are immune to all tile effects!)
        const endDrone = getUnitScoutDrone(endingId);
        if (endDrone && !endDrone.airborne && tileAt(endDrone.row, endDrone.col) === "void") {
          endDrone.hp = Math.max(0, endDrone.hp - 50);
          if (endDrone.hp <= 0) {
            clearDroneHuntLock(endDrone, "drone destroyed by Void");
            state.objects = state.objects.filter((o) => o.id !== endDrone.id);
            pushLog(`${endDrone.name} hovered low over a Void Space and was destroyed by the Abyss!`);
          } else {
            pushLog(`${endDrone.name} hovered low over a Void Space — took 50 Abyss DMG (${endDrone.hp}/${endDrone.maxHp} HP)!`);
          }
        }

        // Apply end-of-turn tile effect on the space the ending unit finishes on
        const endTile = tileAt(endingUnit.row, endingUnit.col);
        if (endTile === "ocean") {
          if (endingUnit.stats.mbl > 1) {
            endingUnit.mblSlowPending = true;
            endingUnit.mblSlowSource = "Ocean";
            pushLog(`${endingUnit.name} ended turn in an Ocean Space — MBL -1 on next turn start!`);
          } else {
            pushLog(`${endingUnit.name} ended turn in an Ocean Space (MBL is already 1 — no penalty).`);
          }
        } else if (endTile === "void") {
          const abyssDmg = calcAbyssDamage(endingUnit);
          endingUnit.hp = Math.max(0, endingUnit.hp - abyssDmg);
          state.hitFx = {
            row: endingUnit.row,
            col: endingUnit.col,
            text: `ABYSS -${abyssDmg}`,
            fxType: "abyss",
            framesLeft: 50,
            maxFrames: 50
          };
          pushLog(`${endingUnit.name} ended turn on a Void Space — took ${abyssDmg} Abyss DMG! (${endingUnit.hp}/${endingUnit.maxHp} HP)`);
          if (endingUnit.hp <= 0) {
            const victorId = isPveMode() ? "phantasms" : opponentIdOf(endingId);
            state.winnerId = victorId;
            pushLog(victorId === "phantasms" ? "Phantasms win the battle!" : `${state.units[victorId].name} wins the battle!`);
            state.busy = false;
            refreshReachable();
            syncUI();
            return;
          }
        }

        // PvE Mode: after Player 1 ends turn, hand off to the AI Phantasm Pack!
        if (isPveMode() && endingId === "p1") {
          if (checkPveVictory()) return;
          state.turnNumber++;
          state.activeSide = "p2";
          state.hasAttackedThisTurn = false;
          state.hasBracedThisTurn = false;
          state.mpSpentThisTurnHalf = 0;
          pruneExpiredCommands(state.units.p1);
          runPhantasmTurn();
          return;
        }

        let nextId = opponentIdOf(endingId);
        const roundStartSide = isOnline() ? net.firstTurnSide : "p1";
        let roundCompleted = nextId === roundStartSide;
        state.turnNumber++;
        if (roundCompleted) {
          state.roundCount++;
          pushLog(`--- Round ${state.roundCount} completed ---`);
          // Cracked Tiles & Thin Ice crumble by Rounds (so players always get their next turn to move off)
          tickCrumbleTimers();
        }

        // STUN check (e.g. from Hawk Knife counter): skip stunned player's turn and pass straight to opponent!
        if (state.units[nextId].stunned) {
          const stunnedUnit = state.units[nextId];
          stunnedUnit.stunned = false;
          state.hitFx = {
            row: stunnedUnit.row,
            col: stunnedUnit.col,
            text: "STUNNED! SKIP",
            fxType: "attack",
            framesLeft: 52,
            maxFrames: 52
          };
          pushLog(`${stunnedUnit.name} is STUNNED — their turn is skipped!`);
          nextId = opponentIdOf(nextId);
          roundCompleted = nextId === roundStartSide;
          state.turnNumber++;
          if (roundCompleted) {
            state.roundCount++;
            pushLog(`--- Round ${state.roundCount} completed ---`);
            tickCrumbleTimers();
          }
        }

        state.activeSide = nextId;
        state.hasAttackedThisTurn = false;
        state.hasBracedThisTurn = false;
        state.mpSpentThisTurnHalf = 0;
        pruneExpiredCommands(state.units.p1);
        pruneExpiredCommands(state.units.p2);
        const nextUnit = state.units[nextId];
        // Demon Time expires at the start of the buffed player's next turn
        if (nextUnit.demonTime) {
          nextUnit.demonTime = false;
          pushLog(`Demon Time wore off on ${nextUnit.name}.`);
        }
        // Siege Mode: activates at start of next turn (+25 HP Barrier, or +75 HP initial on Reinforced Tile!), then refreshes to 25 HP each turn while rooted!
        if (nextUnit.siegeState === "setup") {
          nextUnit.siegeState = "active";
          const onReinf = isOnTileType(nextUnit, "metal");
          const initBarrier = onReinf ? 75 : 25;
          if (initBarrier > effectiveDefenseBuff(nextUnit)) {
            setUnitDefenseBuff(nextUnit, initBarrier, "siege_barrier");
          }
          state.hitFx = { row: nextUnit.row, col: nextUnit.col, text: "SIEGE MODE!", fxType: "block", framesLeft: 46, maxFrames: 46 };
          pushLog(`${nextUnit.name}'s SIEGE MODE activated! (+${initBarrier} HP Barrier${onReinf ? " · +50 Reinforced!" : ""} · ROOTED · +2px non-SHOT range!)`);
        } else if (nextUnit.siegeState === "active") {
          if (effectiveDefenseBuff(nextUnit) < 25) {
            setUnitDefenseBuff(nextUnit, 25, "siege_barrier");
            pushLog(`${nextUnit.name}'s Siege Mode refreshed its 25 HP Barrier!`);
          }
        }
        // Low-Hovering Scout Drone start-of-turn Lava burn (Airborne drones are immune!)
        const nextDrone = getUnitScoutDrone(nextId);
        if (nextDrone && !nextDrone.airborne && tileAt(nextDrone.row, nextDrone.col) === "lava") {
          nextDrone.hp = Math.max(0, nextDrone.hp - 30);
          if (nextDrone.hp <= 0) {
            clearDroneHuntLock(nextDrone, "drone burned by Lava");
            state.objects = state.objects.filter((o) => o.id !== nextDrone.id);
            pushLog(`${nextDrone.name} hovered low over Lava and was destroyed!`);
          } else {
            pushLog(`${nextDrone.name} hovered low over Lava — took 30 burn DMG (${nextDrone.hp}/${nextDrone.maxHp} HP)!`);
          }
        }
        syncDroneHuntLocks();
        // Temp Block stays active while holding defensive stance (vanishes on move or attack instead of on turn start)
        // Activate Ocean Space / Ice Tile MBL -1 penalty on turn start
        const standingCold = isOnTileType(nextUnit, "ocean") || isOnTileType(nextUnit, "ice");
        if (nextUnit.mblSlowPending || standingCold) {
          const src = nextUnit.mblSlowSource || (isOnTileType(nextUnit, "ice") ? "Ice" : "Ocean");
          nextUnit.mblSlowPending = false;
          nextUnit.mblSlowSource = null;
          if (nextUnit.stats.mbl > 1) {
            nextUnit.mblPenalty = 1;
            nextUnit.mblPenaltySource = src;
            pushLog(`${nextUnit.name} is slowed by ${src} (-1 MBL this turn: effective MBL ${effectiveStat(nextUnit, "mbl")})!`);
          }
        }
        // Cracked & Thin Ice begin crumbling if a player starts their turn on them
        triggerCrumbleAt(nextUnit.row, nextUnit.col);
        // Lava Tile burn on turn start (30 damage)
        if (isOnTileType(nextUnit, "lava")) {
          if (applyLavaDamage(nextUnit, "started turn on")) {
            state.busy = false;
            refreshReachable();
            syncUI();
            return;
          }
        }
        // Complete any locked-in card downloads into Hand (takes 1 turn to finish)
        if (nextUnit.downloading.length > 0) {
          const arrivedNames = [];
          const testDeck = isTestDeckUnit(nextUnit);
          while (nextUnit.downloading.length > 0 && nextUnit.hand.length < HAND_MAX_SIZE) {
            const dlCardId = nextUnit.downloading.shift();
            nextUnit.hand.push(testDeck ? { id: dlCardId, copyKind: "test" } : dlCardId);
            arrivedNames.push(BATTLE_CARDS[dlCardId].name);
          }
          if (arrivedNames.length > 0) {
            const cnt = arrivedNames.length;
            pushLog({
              owner: nextId,
              priv: `${nextUnit.name} downloaded ${arrivedNames.join(" & ")}${testDeck ? " (TEST copies)" : ""} into Hand (${nextUnit.hand.length}/${HAND_MAX_SIZE})!`,
              pub: `${nextUnit.name} downloaded ${cnt} card${cnt === 1 ? "" : "s"} into Hand (${nextUnit.hand.length}/${HAND_MAX_SIZE})!`
            });
          }
        }
        const gained = earnTurnMp(nextUnit);
        beginTurnDownloadBudget(nextUnit);
        if (gained > 0) {
          pushLog(`${nextUnit.name} turn: +${formatMp(gained)} MP (${formatMp(nextUnit.mpHalf)}/9 MP) · DL limit: ${nextUnit.dlBudget}.`);
        }
        if (GRID_SIZE > VIEW_GRID_SIZE) {
          centerCameraOnTile(nextUnit.row, nextUnit.col, false);
        }
        state.busy = false;
        refreshReachable();
        syncUI();
        if (isTutorialMode()) onTutorialTurnChanged();
      });
    });
  }

  // ---------------------------------------------------------------------------
  // PvE Phantasm AI Turn Engine (Night Watcher, Lesser Husk, Stinger Swarm, Black Racer, Rogue Guardian)
  // ---------------------------------------------------------------------------
  function getPhantasmMoveCandidates(ph, maxMoveHalf) {
    // Multi-step Dijkstra up to maxMoveHalf (supports 1.5px Phantasms AND 3px Rogue Guardian around obstacles!)
    const bestCost = new Map();
    const bestNode = new Map();
    const startKey = tileKey(ph.row, ph.col);
    const startNode = { row: ph.row, col: ph.col, costHalf: 0, path: [{ row: ph.row, col: ph.col }] };
    bestCost.set(startKey, 0);
    bestNode.set(startKey, startNode);
    const queue = [startNode];

    while (queue.length > 0) {
      queue.sort((a, b) => a.costHalf - b.costHalf);
      const cur = queue.shift();
      if (cur.costHalf > bestCost.get(tileKey(cur.row, cur.col))) continue;
      for (let i = 0; i < DIRS.length; i++) {
        const [dr, dc, stepCost] = DIRS[i];
        const ncHalf = cur.costHalf + stepCost;
        if (ncHalf > maxMoveHalf) continue;
        const nr = cur.row + dr, nc = cur.col + dc;
        if (nr < 0 || nr >= GRID_SIZE || nc < 0 || nc >= GRID_SIZE) continue;
        if (isMassiveAt(nr, nc, ph.id)) continue;
        const k = tileKey(nr, nc);
        const prev = bestCost.get(k);
        if (prev === undefined || ncHalf < prev) {
          bestCost.set(k, ncHalf);
          const node = { row: nr, col: nc, costHalf: ncHalf, path: [...cur.path, { row: nr, col: nc }] };
          bestNode.set(k, node);
          queue.push(node);
        }
      }
    }
    return Array.from(bestNode.values());
  }

  function findPhantasmLungePath(ph, target, maxHalf = 4) {
    if (!ph || !target) return null;
    if (ph.row === target.row && ph.col === target.col) {
      return { costHalf: 0, path: [{ row: ph.row, col: ph.col }] };
    }
    if (!hasLineOfSight(ph.row, ph.col, target.row, target.col, ph.id)) return null;
    const cands = getPhantasmMoveCandidates(ph, maxHalf);
    return cands.find((c) => c.row === target.row && c.col === target.col) || null;
  }

  function pickNightWatcherMove(ph) {
    const p1 = state.units.p1;
    const spec = PHANTASM_CATALOG[ph.phantasmType] || PHANTASM_CATALOG.night_watcher;
    const others = getLivingPhantasms().filter((o) => o.id !== ph.id);
    const cands = getPhantasmMoveCandidates(ph, spec.moveHalf || 3);
    let best = cands[0];
    let bestScore = -Infinity;

    cands.forEach((c) => {
      const distHalf = calcGridDistHalf(c.row, c.col, p1.row, p1.col);
      let score = 0;
      if (distHalf >= spec.prefMinHalf && distHalf <= spec.prefMaxHalf) {
        score += 42;
      } else {
        const delta = distHalf < spec.prefMinHalf ? (spec.prefMinHalf - distHalf) : (distHalf - spec.prefMaxHalf);
        score += Math.max(-20, 30 - delta * 8);
      }
      if (hasLineOfSight(c.row, c.col, p1.row, p1.col, ph.id)) score += 16;
      if (c.row === p1.row && c.col === p1.col) score -= 50;
      if (others.some((o) => o.row === c.row && o.col === c.col)) score -= 45;
      if (others.length > 0 && (c.row !== p1.row || c.col !== p1.col)) {
        const ang = Math.atan2(c.row - p1.row, c.col - p1.col);
        let minAngDiff = Math.PI;
        others.forEach((o) => {
          const oAng = Math.atan2(o.row - p1.row, o.col - p1.col);
          let diff = Math.abs(ang - oAng);
          if (diff > Math.PI) diff = 2 * Math.PI - diff;
          if (diff < minAngDiff) minAngDiff = diff;
        });
        score += (minAngDiff / Math.PI) * 26;
      }
      const t = tileAt(c.row, c.col);
      if (t === "void") score -= 65;
      else if (t === "lava") score -= 45;
      else if (t === "ocean" || t === "ice") score -= 8;
      score += (Math.random() - 0.5) * 1.5;
      if (score > bestScore) {
        bestScore = score;
        best = c;
      }
    });
    return best;
  }

  function pickChasePhantasmMove(ph) {
    const p1 = state.units.p1;
    const spec = PHANTASM_CATALOG[ph.phantasmType] || PHANTASM_CATALOG.lesser_husk;
    const others = getLivingPhantasms().filter((o) => o.id !== ph.id);
    const cands = getPhantasmMoveCandidates(ph, spec.moveHalf || 3);
    if (ph.row === p1.row && ph.col === p1.col) return cands[0];

    let best = cands[0];
    let bestScore = -Infinity;
    cands.forEach((c) => {
      const distHalf = calcGridDistHalf(c.row, c.col, p1.row, p1.col);
      const euclid = Math.hypot(c.row - p1.row, c.col - p1.col);
      let score = 120 - distHalf * 18 - euclid * 4;
      if (others.some((o) => o.row === c.row && o.col === c.col)) score -= 28;
      const t = tileAt(c.row, c.col);
      if (t === "void") score -= 85;
      else if (t === "lava") score -= 42;
      else if (t === "ocean" || t === "ice") score -= 6;
      score += (Math.random() - 0.5) * 0.4;
      if (score > bestScore) {
        bestScore = score;
        best = c;
      }
    });
    return best;
  }

  function runPhantasmTurn() {
    if (!isPveMode() || state.winnerId) return;
    state.busy = true;
    state.reachable = new Map();

    const aliveStart = getLivingPhantasms();
    aliveStart.forEach((ph) => {
      if (!ph.airborne && tileAt(ph.row, ph.col) === "lava") {
        ph.hp = Math.max(0, ph.hp - LAVA_DMG);
        if (ph.hp <= 0) {
          state.objects = state.objects.filter((o) => o.id !== ph.id);
          pushLog(`${ph.name} hovered over Lava and burned away!`);
        } else {
          pushLog(`${ph.name} hovered over Lava — took ${LAVA_DMG} burn DMG (${ph.hp}/${ph.maxHp} HP).`);
        }
      }
    });
    if (checkPveVictory()) return;

    const queue = getLivingPhantasms().map((p) => p.id);
    state.pveAiQueue = queue;
    state.pveAiPaused = false;
    pushLog(`--- Phantasm Turn (${queue.length} active) ---`);
    syncUI();
    scheduleTimeout(stepNextPhantasmAI, 340);
  }

  function resumePveAiQueueIfPending() {
    if (!isPveMode() || state.winnerId) return false;
    if (!state.pveAiPaused) return false;
    if (state.pendingAttack || state.pushChoice || state.magnetChoice || state.busy) return false;
    state.pveAiPaused = false;
    if (checkPveVictory()) return true;
    state.busy = true;
    syncUI();
    scheduleTimeout(stepNextPhantasmAI, 360);
    return true;
  }

  function stepNextPhantasmAI() {
    if (!isPveMode() || state.winnerId) {
      state.pveAiQueue = null;
      state.pveAiPaused = false;
      state.busy = false;
      syncUI();
      return;
    }
    if (!Array.isArray(state.pveAiQueue) || state.pveAiQueue.length === 0) {
      finishPhantasmTurn();
      return;
    }
    const nextPhId = state.pveAiQueue.shift();
    const ph = objectById(nextPhId);
    if (!ph || !isPhantasmObject(ph) || ph.hp <= 0) {
      scheduleTimeout(stepNextPhantasmAI, 80);
      return;
    }
    if (ph.stunned) {
      ph.stunned = false;
      pushLog(`${ph.name} (${coordLabel(ph.row, ph.col)}) is STUNNED and skips its turn!`);
      scheduleTimeout(stepNextPhantasmAI, 260);
      return;
    }
    actSinglePhantasm(ph);
  }

  function actSinglePhantasm(ph) {
    const p1 = state.units.p1;
    const spec = PHANTASM_CATALOG[ph.phantasmType] || PHANTASM_CATALOG.night_watcher;

    // Post-eruption movement step for Rogue Guardian (erupted first while stationary, now moves up to 3px without attacking again!)
    if (ph.pendingPostEruptMove) {
      ph.pendingPostEruptMove = false;
      const moveAfter = pickChasePhantasmMove(ph);
      if (moveAfter && (moveAfter.row !== ph.row || moveAfter.col !== ph.col)) {
        const fromLbl = coordLabel(ph.row, ph.col);
        const toLbl = coordLabel(moveAfter.row, moveAfter.col);
        animateObjectAlongPath(ph.id, moveAfter.path, 0.16, () => {
          triggerCrumbleAt(moveAfter.row, moveAfter.col);
          syncDroneHuntLocks();
          pushLog(`${ph.name} scuttled ${fromLbl} → ${toLbl} after erupting.`);
          state.busy = true;
          scheduleTimeout(stepNextPhantasmAI, 220);
        });
      } else {
        scheduleTimeout(stepNextPhantasmAI, 200);
      }
      return;
    }

    // Rogue Guardian: if Grav Eruption defensive mode was triggered, ERUPT FIRST while stationary (pulls <= 2px, 100 DMG CRUSH AOE), then move afterward!
    if (ph.phantasmType === "rogue_guardian" && ph.gravCharging) {
      ph.gravCharging = false;
      const gravId = spec.secondaryCardId || "grav_eruption";
      const gravCard = BATTLE_CARDS[gravId];
      const rangeHalf = spec.gravRangeHalf || 4;
      const distHalf = calcGridDistHalf(ph.row, ph.col, p1.row, p1.col);
      const fromLbl = coordLabel(ph.row, ph.col);

      if (distHalf <= rangeHalf) {
        // Queue post-eruption 3px move right after the player resolves the Grav Eruption reaction!
        ph.pendingPostEruptMove = true;
        if (Array.isArray(state.pveAiQueue)) state.pveAiQueue.unshift(ph.id);
        const triggerPrompt = (pulledFrom) => {
          state.busy = false;
          state.pveAiPaused = true;
          state.hitFx = { row: ph.row, col: ph.col, text: "GRAV ERUPTION!", fxType: "attack", framesLeft: 48, maxFrames: 48 };
          pushLog(`${ph.name} (${fromLbl}) unleashed ${gravCard.name} (100 DMG CRUSH AOE)!`);
          openReactionPrompt(ph.id, "p1", gravId, { isShot: false, pulledFrom });
        };
        if (distHalf > 0 && !isEntityRooted(p1)) {
          const pulledFrom = { row: p1.row, col: p1.col };
          const p1FromLbl = coordLabel(p1.row, p1.col);
          pushLog(`${ph.name}'s ${gravCard.name} pulled ${p1.name} ${p1FromLbl} → ${fromLbl}!`);
          animateUnitAlongPath("p1", [{ row: p1.row, col: p1.col }, { row: ph.row, col: ph.col }], 0.2, () => {
            syncDroneHuntLocks();
            triggerPrompt(pulledFrom);
          });
        } else {
          triggerPrompt(null);
        }
        return;
      }

      // Player escaped > 2px away — Grav Eruption misses harmlessly, then Guardian moves!
      state.hitFx = { row: ph.row, col: ph.col, text: "ERUPTION WHIFFED!", fxType: "block", framesLeft: 48, maxFrames: 48 };
      pushLog(`${ph.name} (${fromLbl}) unleashed ${gravCard.name}, but ${p1.name} escaped outside its 2px AOE!`);
      ph.pendingPostEruptMove = true;
      if (Array.isArray(state.pveAiQueue)) state.pveAiQueue.unshift(ph.id);
      scheduleTimeout(stepNextPhantasmAI, 320);
      return;
    }

    // Chase-strategy Phantasms (Lesser Husk, Stinger Swarm, Black Racer, Rogue Guardian)
    if (spec.strategy === "chase") {
      const tryChaseAttack = () => {
        if (state.winnerId || !objectById(ph.id) || ph.hp <= 0) {
          scheduleTimeout(stepNextPhantasmAI, 120);
          return;
        }
        const atkCardId = spec.attackCardId;
        const atkCard = BATTLE_CARDS[atkCardId];
        const distHalf = calcGridDistHalf(ph.row, ph.col, p1.row, p1.col);

        // Teleport melee (Stinger Swarm: Black Needle within 2px, PHASING)
        if (spec.teleportRangeHalf) {
          if (distHalf <= spec.teleportRangeHalf) {
            const fromLbl = coordLabel(ph.row, ph.col);
            const toLbl = coordLabel(p1.row, p1.col);
            const teleportedFrom = distHalf > 0 ? { row: ph.row, col: ph.col } : null;
            if (teleportedFrom) {
              ph.row = p1.row;
              ph.col = p1.col;
              syncDroneHuntLocks();
              pushLog(`${ph.name} darted through shadow ${fromLbl} → ${toLbl} and struck with ${atkCard.name} (${atkCard.counterStyle} PHASING MELEE)!`);
            } else {
              pushLog(`${ph.name} (${toLbl}) struck with ${atkCard.name} (${atkCard.counterStyle} PHASING MELEE)!`);
            }
            state.busy = false;
            state.pveAiPaused = true;
            openReactionPrompt(ph.id, "p1", atkCardId, { isShot: false, isTeleport: !!teleportedFrom, teleportedFrom });
            return;
          }
          scheduleTimeout(stepNextPhantasmAI, 220);
          return;
        }

        // Lunge / Melee (Lesser Husk Feral Swipe, Black Racer Whip Strike, Rogue Guardian Claw Grapple — 2px lunge!)
        const lungeInfo = findPhantasmLungePath(ph, p1, spec.lungeRangeHalf || 4);
        if (lungeInfo) {
          const fromLbl = coordLabel(ph.row, ph.col);
          const toLbl = coordLabel(p1.row, p1.col);
          const isLunge = lungeInfo.costHalf > 0 && lungeInfo.path.length >= 2;
          const lungedFrom = isLunge ? { row: ph.row, col: ph.col } : null;
          if (isLunge) {
            animateObjectAlongPath(ph.id, lungeInfo.path, 0.22, () => {
              triggerCrumbleAt(p1.row, p1.col);
              syncDroneHuntLocks();
              pushLog(`${ph.name} lunged ${fromLbl} → ${toLbl} with ${atkCard.name} (${atkCard.counterStyle} MELEE) at ${p1.name}!`);
              state.busy = false;
              state.pveAiPaused = true;
              openReactionPrompt(ph.id, "p1", atkCardId, { isShot: false, isLunge: true, lungedFrom, lungePath: lungeInfo.path });
            });
          } else {
            pushLog(`${ph.name} (${toLbl}) struck ${p1.name} with ${atkCard.name} (${atkCard.counterStyle} MELEE)!`);
            state.busy = false;
            state.pveAiPaused = true;
            openReactionPrompt(ph.id, "p1", atkCardId, { isShot: false });
          }
          return;
        }
        scheduleTimeout(stepNextPhantasmAI, 220);
      };

      const move = pickChasePhantasmMove(ph);
      if (move && (move.row !== ph.row || move.col !== ph.col)) {
        const fromLbl = coordLabel(ph.row, ph.col);
        const toLbl = coordLabel(move.row, move.col);
        const moveVerb = ph.phantasmType === "stinger_swarm" ? "buzzed"
          : ph.phantasmType === "black_racer" ? "slithered"
          : ph.phantasmType === "rogue_guardian" ? "scuttled"
          : "shambled";
        animateObjectAlongPath(ph.id, move.path, 0.15, () => {
          triggerCrumbleAt(move.row, move.col);
          syncDroneHuntLocks();
          pushLog(`${ph.name} ${moveVerb} ${fromLbl} → ${toLbl}.`);
          state.busy = true;
          scheduleTimeout(tryChaseAttack, 220);
        });
      } else {
        scheduleTimeout(tryChaseAttack, 200);
      }
      return;
    }

    // Hover/Ranged strategy (Night Watcher: prefers 3-4px range, 33% off-range Evil Gaze SHOT)
    const tryAttack = () => {
      if (state.winnerId || !objectById(ph.id) || ph.hp <= 0) {
        scheduleTimeout(stepNextPhantasmAI, 120);
        return;
      }
      const distHalf = calcGridDistHalf(ph.row, ph.col, p1.row, p1.col);
      const inPrefRange = distHalf >= spec.prefMinHalf && distHalf <= spec.prefMaxHalf;
      const losOk = hasLineOfSight(ph.row, ph.col, p1.row, p1.col, ph.id);
      const wantsAttack = losOk && (inPrefRange || Math.random() < (spec.offRangeAttackChance || (1 / 3)));
      if (wantsAttack) {
        const atkCardId = spec.attackCardId || "evil_gaze";
        const atkCard = BATTLE_CARDS[atkCardId];
        state.busy = false;
        state.pveAiPaused = true;
        fireShotBeam(ph, p1, "#f43f5e");
        pushLog(`${ph.name} (${coordLabel(ph.row, ph.col)}) unleashed ${atkCard.name} (SHOT, ${formatMp(distHalf)}px) at ${p1.name}!`);
        openReactionPrompt(ph.id, "p1", atkCardId, { isShot: true });
        return;
      }
      scheduleTimeout(stepNextPhantasmAI, 240);
    };

    const move = pickNightWatcherMove(ph);
    if (move && (move.row !== ph.row || move.col !== ph.col)) {
      const fromLbl = coordLabel(ph.row, ph.col);
      const toLbl = coordLabel(move.row, move.col);
      animateObjectAlongPath(ph.id, move.path, 0.16, () => {
        triggerCrumbleAt(move.row, move.col);
        syncDroneHuntLocks();
        pushLog(`${ph.name} fluttered ${fromLbl} → ${toLbl}.`);
        state.busy = true;
        scheduleTimeout(tryAttack, 240);
      });
    } else {
      scheduleTimeout(tryAttack, 200);
    }
  }

  function finishPhantasmTurn() {
    state.pveAiQueue = null;
    state.pveAiPaused = false;
    getLivingPhantasms().forEach((ph) => {
      if (!ph.airborne && tileAt(ph.row, ph.col) === "void") {
        ph.hp = Math.max(0, ph.hp - 180);
        if (ph.hp <= 0) {
          state.objects = state.objects.filter((o) => o.id !== ph.id);
          pushLog(`${ph.name} fell into a Void Space and vanished!`);
        }
      }
    });
    if (checkPveVictory()) return;

    state.roundCount++;
    state.turnNumber++;
    pushLog(`--- Round ${state.roundCount} completed ---`);
    tickCrumbleTimers();

    state.activeSide = "p1";
    state.hasAttackedThisTurn = false;
    state.hasBracedThisTurn = false;
    state.mpSpentThisTurnHalf = 0;
    pruneExpiredCommands(state.units.p1);
    const nextUnit = state.units.p1;

    if (nextUnit.demonTime) {
      nextUnit.demonTime = false;
      pushLog(`Demon Time wore off on ${nextUnit.name}.`);
    }
    if (nextUnit.siegeState === "setup") {
      nextUnit.siegeState = "active";
      const onReinf = isOnTileType(nextUnit, "metal");
      const initBarrier = onReinf ? 75 : 25;
      if (initBarrier > effectiveDefenseBuff(nextUnit)) {
        setUnitDefenseBuff(nextUnit, initBarrier, "siege_barrier");
      }
      state.hitFx = { row: nextUnit.row, col: nextUnit.col, text: "SIEGE MODE!", fxType: "block", framesLeft: 46, maxFrames: 46 };
      pushLog(`${nextUnit.name}'s SIEGE MODE activated! (+${initBarrier} HP Barrier${onReinf ? " · +50 Reinforced!" : ""} · ROOTED · +2px non-SHOT range!)`);
    } else if (nextUnit.siegeState === "active") {
      if (effectiveDefenseBuff(nextUnit) < 25) {
        setUnitDefenseBuff(nextUnit, 25, "siege_barrier");
        pushLog(`${nextUnit.name}'s Siege Mode refreshed its 25 HP Barrier!`);
      }
    }
    const nextDrone = getUnitScoutDrone("p1");
    if (nextDrone && !nextDrone.airborne && tileAt(nextDrone.row, nextDrone.col) === "lava") {
      nextDrone.hp = Math.max(0, nextDrone.hp - LAVA_DMG);
      if (nextDrone.hp <= 0) {
        clearDroneHuntLock(nextDrone, "drone burned by Lava");
        state.objects = state.objects.filter((o) => o.id !== nextDrone.id);
        pushLog(`${nextDrone.name} hovered low over Lava and was destroyed!`);
      } else {
        pushLog(`${nextDrone.name} hovered low over Lava — took ${LAVA_DMG} burn DMG (${nextDrone.hp}/${nextDrone.maxHp} HP)!`);
      }
    }
    syncDroneHuntLocks();
    const standingCold = isOnTileType(nextUnit, "ocean") || isOnTileType(nextUnit, "ice");
    if (nextUnit.mblSlowPending || standingCold) {
      const src = nextUnit.mblSlowSource || (isOnTileType(nextUnit, "ice") ? "Ice" : "Ocean");
      nextUnit.mblSlowPending = false;
      nextUnit.mblSlowSource = null;
      if (nextUnit.stats.mbl > 1) {
        nextUnit.mblPenalty = 1;
        nextUnit.mblPenaltySource = src;
        pushLog(`${nextUnit.name} is slowed by ${src} (-1 MBL this turn: effective MBL ${effectiveStat(nextUnit, "mbl")})!`);
      }
    }
    triggerCrumbleAt(nextUnit.row, nextUnit.col);
    if (isOnTileType(nextUnit, "lava")) {
      if (applyLavaDamage(nextUnit, "started turn on")) {
        state.busy = false;
        refreshReachable();
        syncUI();
        return;
      }
    }
    if (nextUnit.downloading.length > 0) {
      const arrivedNames = [];
      const testDeck = isTestDeckUnit(nextUnit);
      while (nextUnit.downloading.length > 0 && nextUnit.hand.length < HAND_MAX_SIZE) {
        const dlCardId = nextUnit.downloading.shift();
        nextUnit.hand.push(testDeck ? { id: dlCardId, copyKind: "test" } : dlCardId);
        arrivedNames.push(BATTLE_CARDS[dlCardId].name);
      }
      if (arrivedNames.length > 0) {
        pushLog(`${nextUnit.name} downloaded ${arrivedNames.join(" & ")} into Hand (${nextUnit.hand.length}/${HAND_MAX_SIZE})!`);
      }
    }
    const gained = earnTurnMp(nextUnit);
    beginTurnDownloadBudget(nextUnit);
    pushLog(`${nextUnit.name} turn: +${formatMp(gained)} MP (${formatMp(nextUnit.mpHalf)}/9 MP) · DL limit: ${nextUnit.dlBudget}.`);
    if (GRID_SIZE > VIEW_GRID_SIZE) {
      centerCameraOnTile(nextUnit.row, nextUnit.col, false);
    }
    state.busy = false;
    refreshReachable();
    syncUI();
  }

  function togglePveMode() {
    if (isOnline()) return;
    state.gameMode = state.gameMode === "pve" ? "pvp" : "pve";
    if (state.gameMode === "pve") {
      if (!Array.isArray(state.basePhantasms) || state.basePhantasms.length === 0) {
        state.basePhantasms = makeDefaultPhantasms(GRID_SIZE);
      }
      if (state.spawnEditUnitId === "p2") state.spawnEditUnitId = "night_watcher";
    } else {
      if (isPhantasmCatalogId(state.spawnEditUnitId)) state.spawnEditUnitId = "p2";
    }
    resetBattlefield();
    if (state.gameMode === "pve") {
      pushLog(`[PvE Mode] Battle against Phantasms started! Click any Phantasm to inspect it.`);
    } else {
      pushLog(`[Local Mode] Switched back to Local PvP.`);
    }
    syncUI();
  }

  function toggleStageDownload(deckIndex, removeOnly = false) {
    if (state.busy || state.winnerId || state.pendingAttack || !isMyTurn()) return;
    if (isGuest()) {
      sendGuestAction("STAGE_DL", { deckIndex, removeOnly });
      return;
    }
    const activeUnit = state.units[state.activeSide];
    if (deckIndex < 0 || deckIndex >= activeUnit.deck.length) return;

    const testDeck = isTestDeckUnit(activeUnit);
    if (testDeck) {
      const lastPos = activeUnit.stagedDownloads.lastIndexOf(deckIndex);
      if (removeOnly) {
        if (lastPos !== -1) {
          activeUnit.stagedDownloads.splice(lastPos, 1);
          hideCursorTooltip();
          renderCardModal();
          syncUI();
        }
        return;
      }
      const atCap =
        activeUnit.stagedDownloads.length >= activeUnit.dlBudget ||
        activeUnit.hand.length + activeUnit.stagedDownloads.length >= HAND_MAX_SIZE;
      if (atCap) {
        if (lastPos !== -1) {
          activeUnit.stagedDownloads.splice(lastPos, 1);
          hideCursorTooltip();
          renderCardModal();
          syncUI();
        }
        return;
      }
      activeUnit.stagedDownloads.push(deckIndex);
      hideCursorTooltip();
      renderCardModal();
      syncUI();
      return;
    }

    const existingPos = activeUnit.stagedDownloads.indexOf(deckIndex);
    if (existingPos !== -1) {
      activeUnit.stagedDownloads.splice(existingPos, 1);
      hideCursorTooltip();
      renderCardModal();
      syncUI();
      return;
    }
    if (removeOnly) return;

    if (
      activeUnit.stagedDownloads.length >= activeUnit.dlBudget ||
      activeUnit.hand.length + activeUnit.stagedDownloads.length >= HAND_MAX_SIZE
    ) {
      return;
    }

    activeUnit.stagedDownloads.push(deckIndex);
    hideCursorTooltip();
    renderCardModal();
    syncUI();
  }

  function discardFromHand(unit, handIndex) {
    if (handIndex < 0 || handIndex >= unit.hand.length) return null;
    const [entry] = unit.hand.splice(handIndex, 1);
    const cardId = handCardId(entry);
    const copyKind = handCopyKind(entry);
    if (!copyKind && cardId) unit.discard.push(cardId);
    return cardId;
  }

  function discardFromDeck(unit, deckIndex) {
    if (deckIndex < 0 || deckIndex >= unit.deck.length) return null;
    if (isTestDeckUnit(unit)) return unit.deck[deckIndex];
    const [cardId] = unit.deck.splice(deckIndex, 1);
    unit.stagedDownloads = unit.stagedDownloads
      .filter((i) => i !== deckIndex)
      .map((i) => (i > deckIndex ? i - 1 : i));
    unit.discard.push(cardId);
    return cardId;
  }

  function getDeckCardGroups(unit, filterFn) {
    const map = new Map();
    unit.deck.forEach((cardId, idx) => {
      if (filterFn && !filterFn(cardId, idx)) return;
      const staged = unit.stagedDownloads.includes(idx);
      let entry = map.get(cardId);
      if (!entry) {
        entry = { cardId, count: 0, pickDeckIdx: idx, pickIsStaged: staged };
        map.set(cardId, entry);
      } else if (entry.pickIsStaged && !staged) {
        entry.pickDeckIdx = idx;
        entry.pickIsStaged = false;
      }
      entry.count++;
    });
    return Array.from(map.values());
  }

  function isRetrievalCard(cardId) {
    return Boolean(BATTLE_CARDS[cardId] && BATTLE_CARDS[cardId].isRetrieval);
  }

  function getEligibleReturnDiscardIndices(unit) {
    const out = [];
    unit.discard.forEach((cid, idx) => {
      if (!isRetrievalCard(cid)) out.push(idx);
    });
    return out;
  }

  function getDiscardCardGroups(unit, filterFn) {
    const map = new Map();
    unit.discard.forEach((cardId, idx) => {
      if (filterFn && !filterFn(cardId, idx)) return;
      let entry = map.get(cardId);
      if (!entry) {
        entry = { cardId, count: 0, pickDiscardIdx: idx };
        map.set(cardId, entry);
      }
      entry.count++;
    });
    return Array.from(map.values());
  }

  function consumeRetrievalSource(unit, src) {
    if (!src) return;
    if (src.mode === "command") {
      markCommandUsed(unit, src.commandId);
    } else if (src.mode === "hand") {
      discardFromHand(unit, src.handIdx);
    } else if (src.mode === "quick_draw") {
      if (src.qdCommandId) markCommandUsed(unit, src.qdCommandId);
      else discardFromHand(unit, src.qdHandIdx);
      discardFromDeck(unit, src.deckIdx);
    }
  }

  function recycleDiscardIndex(unit, discardIdx) {
    if (discardIdx < 0 || discardIdx >= unit.discard.length) return null;
    const [cid] = unit.discard.splice(discardIdx, 1);
    unit.discard.push(cid);
    return cid;
  }

  function getPushTilesForTarget(targetUnit, maxDistHalf = 4) {
    const out = [];
    for (let r = 0; r < GRID_SIZE; r++) {
      for (let c = 0; c < GRID_SIZE; c++) {
        const d = calcGridDistHalf(targetUnit.row, targetUnit.col, r, c);
        if (d > 0 && d <= maxDistHalf && !isMassiveAt(r, c)) out.push({ row: r, col: c });
      }
    }
    return out;
  }

  function getForcedPushTilesForTarget(targetUnit, exactDistHalf = 6) {
    const vr = targetUnit.row, vc = targetUnit.col;
    const out = [];
    for (let r = 0; r < GRID_SIZE; r++) {
      for (let c = 0; c < GRID_SIZE; c++) {
        if (r === vr && c === vc) continue;
        if (isMassiveAt(r, c)) continue;
        const d = calcGridDistHalf(vr, vc, r, c);
        if (d === exactDistHalf) {
          out.push({ row: r, col: c });
        } else if (d > 0 && d < exactDistHalf) {
          const nextR = r + Math.sign(r - vr);
          const nextC = c + Math.sign(c - vc);
          if (nextR < 0 || nextR >= GRID_SIZE || nextC < 0 || nextC >= GRID_SIZE) {
            out.push({ row: r, col: c });
          }
        }
      }
    }
    if (out.length === 0) {
      let maxD = 0;
      const cands = [];
      for (let r = 0; r < GRID_SIZE; r++) {
        for (let c = 0; c < GRID_SIZE; c++) {
          if ((r === vr && c === vc) || isMassiveAt(r, c)) continue;
          const d = calcGridDistHalf(vr, vc, r, c);
          if (d > 0 && d <= exactDistHalf) {
            cands.push({ row: r, col: c, d });
            if (d > maxD) maxD = d;
          }
        }
      }
      return cands.filter((x) => x.d === maxD).map(({ row, col }) => ({ row, col }));
    }
    return out;
  }

  function offerSolarPalmPush(pusherId, targetId, card = null, fromSiege = false) {
    const pusher = state.units[pusherId];
    const targetUnit = getCombatUnitById(targetId);
    if (!targetUnit || targetUnit.hp <= 0) return;
    if (isEntityRooted(targetUnit)) {
      pushLog(`${targetUnit.name} is ROOTED (Siege Mode) — immune to ${card ? card.name : "Solar Palm"} PUSH!`);
      refreshReachable();
      syncUI();
      return;
    }
    const siegeActive = Boolean(fromSiege || (pusher && pusher.siegeState === "active"));
    // Siege Mode bonus: Vulcan Sledge gains the option to skip its forced push, and all pushes gain +2px range!
    const forced = Boolean(card && card.forcedPush && !siegeActive);
    const baseDistHalf = (card && card.pushDistHalf) || 4;
    const distHalf = baseDistHalf + (siegeActive ? 4 : 0);
    const options = (card && card.forcedPush)
      ? getForcedPushTilesForTarget(targetUnit, distHalf)
      : getPushTilesForTarget(targetUnit, distHalf);
    if (options.length === 0) return;
    state.pushChoice = {
      pushKind: "unit",
      pusherId,
      targetId,
      options,
      forced,
      cardName: card ? card.name : "Solar Palm"
    };
    refreshReachable();
    syncUI();
  }

  function findOpenDisplacementTile(fromRow, fromCol, dr, dc, ignoreObjId = null) {
    const primaryR = fromRow + dr, primaryC = fromCol + dc;
    if (primaryR >= 0 && primaryR < GRID_SIZE && primaryC >= 0 && primaryC < GRID_SIZE && !isMassiveAt(primaryR, primaryC, ignoreObjId)) {
      return { row: primaryR, col: primaryC };
    }
    // Fallback to any adjacent open space if the direct shove direction hits a border wall or another MASSIVE object
    const fallbacks = [
      [-1, 0], [1, 0], [0, -1], [0, 1],
      [-1, -1], [-1, 1], [1, -1], [1, 1]
    ];
    for (let i = 0; i < fallbacks.length; i++) {
      const r = fromRow + fallbacks[i][0], c = fromCol + fallbacks[i][1];
      if (r < 0 || r >= GRID_SIZE || c < 0 || c >= GRID_SIZE) continue;
      if (!isMassiveAt(r, c, ignoreObjId)) return { row: r, col: c };
    }
    return null;
  }

  function applyDirectCrushDamageToUnit(pusher, victim, dmg, sourceLabel) {
    let absorbed = 0;
    let finalDmg = dmg;
    const effBuff = effectiveDefenseBuff(victim);
    if (effBuff > 0) {
      absorbed = Math.min(dmg, effBuff);
      finalDmg = dmg - absorbed;
      victim.defenseBuff = Math.max(0, effBuff - absorbed);
      if (victim.defenseBuff === 0) victim.defenseBuffType = null;
    }
    victim.hp = Math.max(0, victim.hp - finalDmg);
    state.hitFx = {
      row: victim.row,
      col: victim.col,
      text: absorbed > 0 && finalDmg === 0 ? "BRACED! 0" : `CRUSH -${finalDmg}`,
      fxType: absorbed > 0 ? "block" : "attack",
      framesLeft: 48,
      maxFrames: 48
    };
    if (absorbed > 0) {
      pushLog(`${victim.name}'s Brace absorbed ${absorbed} DMG from ${sourceLabel}! Took ${finalDmg} DMG (${victim.hp}/${victim.maxHp} HP).`);
    } else {
      pushLog(`${victim.name} was struck by ${sourceLabel} for ${finalDmg} DMG! (${victim.hp}/${victim.maxHp} HP)`);
    }
    if (victim.hp <= 0 && !state.winnerId) {
      state.winnerId = opponentIdOf(victim.id);
      pushLog(`${state.units[state.winnerId].name} wins the battle!`);
    }
  }

  function resolveTileStoneSlide(pusher, stone, destRow, destCol, verb = "pushed", opts = {}) {
    const noDamage = Boolean(opts && opts.noDamage);
    const isAdmin = Boolean(opts && opts.isAdmin);
    const actorPrefix = isAdmin ? "[Admin Pusher] Pushed" : `${pusher.name} ${verb}`;
    const startRow = stone.row, startCol = stone.col;

    // Build step sequence: for player-centered Solar Palm pushes, trace outward from pusher -> dest (skipping stone's current tile);
    // for pulls or Admin Object Pusher, trace directly from stone -> dest.
    const stepCoords = [];
    let dr = Math.sign(destRow - startRow);
    let dc = Math.sign(destCol - startCol);
    if (!isAdmin && verb === "pushed" && pusher) {
      if (destRow === pusher.row && destCol === pusher.col) {
        stepCoords.push({ row: destRow, col: destCol });
      } else {
        dr = Math.sign(destRow - pusher.row);
        dc = Math.sign(destCol - pusher.col);
        const raySteps = Math.max(Math.abs(destRow - pusher.row), Math.abs(destCol - pusher.col));
        for (let s = 1; s <= raySteps; s++) {
          const r = pusher.row + dr * s;
          const c = pusher.col + dc * s;
          if (r === startRow && c === startCol) continue;
          stepCoords.push({ row: r, col: c });
        }
      }
    } else {
      const steps = Math.max(Math.abs(destRow - startRow), Math.abs(destCol - startCol));
      for (let s = 1; s <= steps; s++) {
        stepCoords.push({ row: startRow + dr * s, col: startCol + dc * s });
      }
    }
    if (stepCoords.length <= 0) { refreshReachable(); syncUI(); return; }

    let curR = startRow, curC = startCol;
    const stonePath = [{ row: curR, col: curC }];
    let heavyBlocker = null;
    let impact = null;
    let fallOutcome = null; // { kind: "void" | "cloud", row, col }

    for (let s = 0; s < stepCoords.length; s++) {
      const nr = stepCoords[s].row;
      const nc = stepCoords[s].col;
      if (nr < 0 || nr >= GRID_SIZE || nc < 0 || nc >= GRID_SIZE) break;

      const nextTile = tileAt(nr, nc);

      // Void Space: Tile Stone vanishes & transforms the hole into the tile type it mimics!
      // Cloud Space: Structure falls straight through and vanishes (does not transform the space).
      if (nextTile === "void" || nextTile === "cloud") {
        curR = nr;
        curC = nc;
        stonePath.push({ row: curR, col: curC });
        fallOutcome = { kind: nextTile, row: nr, col: nc };
        break;
      }

      const hitUnits = unitsAt(nr, nc).filter((u) => isAdmin || !pusher || u.id !== pusher.id);
      const hitObj = objectAt(nr, nc, stone.id);

      // Fog Space: Structure becomes INTANGIBLE while in the space (coexists with players, no crush / HEAVY stop)
      if (nextTile === "mist") {
        if (hitObj && s === stepCoords.length - 1) break;
        curR = nr;
        curC = nc;
        stonePath.push({ row: curR, col: curC });
        continue;
      }

      const heavyUnit = hitUnits.find((u) => isEntityHeavy(u));
      if (heavyUnit || isObjectHeavy(hitObj)) {
        heavyBlocker = heavyUnit || hitObj;
        break;
      }
      if (hitUnits.length > 0 || hitObj) {
        const displaceTo = findOpenDisplacementTile(nr, nc, dr, dc, stone.id);
        impact = { row: nr, col: nc, prevRow: curR, prevCol: curC, units: hitUnits, obj: hitObj, displaceTo };
        if (displaceTo && (noDamage || !hitUnits.some((u) => pusher && u.id !== pusher.id))) {
          curR = nr;
          curC = nc;
          stonePath.push({ row: curR, col: curC });
        }
        break;
      }
      curR = nr;
      curC = nc;
      stonePath.push({ row: curR, col: curC });
    }

    const fromLabel = coordLabel(startRow, startCol);
    const followIntoTile = opts && opts.followIntoTile ? { ...opts.followIntoTile } : null;
    const finishAndFollow = (inspectPt) => {
      const vacated = !objectById(stone.id) || stone.row !== startRow || stone.col !== startCol;
      if (followIntoTile && vacated && pusher && !isMassiveAt(followIntoTile.row, followIntoTile.col) && (pusher.row !== followIntoTile.row || pusher.col !== followIntoTile.col)) {
        breakTempBlockIfAny(pusher, "relocated into Tile Stone's space");
        const stepFrom = coordLabel(pusher.row, pusher.col);
        const stepTo = coordLabel(followIntoTile.row, followIntoTile.col);
        animateUnitAlongPath(pusher.id, [{ row: pusher.row, col: pusher.col }, followIntoTile], 0.2, () => {
          pushLog(`${pusher.name} stepped ${stepFrom} → ${stepTo} into the Tile Stone's previous space!`);
          state.inspectedTile = inspectPt || followIntoTile;
          refreshReachable();
          syncUI();
        });
        return;
      }
      if (opts && opts.offerPushAfterPull && !state.winnerId && !state.pendingAttack && pusher && objectById(stone.id)) {
        const canFollowPush = getMeleeStrikeInfoForObject(pusher, stone, BATTLE_CARDS.solar_palm).canHit;
        const pushOpts = canFollowPush ? getTileStonePushOptions(stone, pusher) : [];
        if (pushOpts.length > 0) {
          state.pushChoice = {
            pushKind: "tile_stone",
            pusherId: pusher.id,
            stoneId: stone.id,
            options: pushOpts,
            followIntoTile: null
          };
          if (inspectPt) state.inspectedTile = inspectPt;
          refreshReachable();
          syncUI();
          return;
        }
      }
      if (inspectPt) state.inspectedTile = inspectPt;
      refreshReachable();
      syncUI();
    };
    const finishSlide = () => {
      const toLabel = coordLabel(stone.row, stone.col);

      if (fallOutcome && fallOutcome.kind === "void") {
        const mimic = stone.mimicTile || "concrete";
        const mimicLabel = (TILE_META[mimic] && TILE_META[mimic].label) || "Concrete Tile";
        const mimicShort = (TILE_META[mimic] && TILE_META[mimic].short) || "Tile";
        const holeLbl = coordLabel(fallOutcome.row, fallOutcome.col);
        state.objects = state.objects.filter((o) => o.id !== stone.id);
        state.grid[fallOutcome.row][fallOutcome.col] = mimic;
        state.crumbleTimers.delete(tileKey(fallOutcome.row, fallOutcome.col));
        state.hitFx = { row: fallOutcome.row, col: fallOutcome.col, text: `FILLED → ${mimicShort.toUpperCase()}`, fxType: "block", framesLeft: 50, maxFrames: 50 };
        pushLog(`${actorPrefix} Tile Stone (${fromLabel} → ${holeLbl}) into a Void Space — it vanished and transformed the hole into a ${mimicLabel}!`);
        finishAndFollow({ row: fallOutcome.row, col: fallOutcome.col });
        return;
      }

      if (fallOutcome && fallOutcome.kind === "cloud") {
        const cloudLbl = coordLabel(fallOutcome.row, fallOutcome.col);
        state.objects = state.objects.filter((o) => o.id !== stone.id);
        state.hitFx = { row: fallOutcome.row, col: fallOutcome.col, text: "FELL THROUGH!", fxType: "dodge", framesLeft: 48, maxFrames: 48 };
        pushLog(`${actorPrefix} Tile Stone (${fromLabel} → ${cloudLbl}) onto a Cloud Space — it fell through and vanished!`);
        finishAndFollow({ row: fallOutcome.row, col: fallOutcome.col });
        return;
      }

      if (heavyBlocker) {
        state.hitFx = { row: heavyBlocker.row, col: heavyBlocker.col, text: "HEAVY! BLOCKED", fxType: "block", framesLeft: 48, maxFrames: 48 };
        pushLog(`${actorPrefix} Tile Stone (${fromLabel} → ${toLabel}), stopped right before ${heavyBlocker.name} (HEAVY)!`);
        finishAndFollow({ row: stone.row, col: stone.col });
        return;
      }

      if (impact) {
        const enemyTarget = !noDamage && pusher ? impact.units.find((u) => u.id !== pusher.id) : null;
        if (enemyTarget) {
          const palmDmg = calcCardDamage(BATTLE_CARDS.solar_palm, pusher, false);
          const slamDmg = Math.min(stone.hp, palmDmg);
          pushLog(`${actorPrefix} Tile Stone (${fromLabel} → ${coordLabel(impact.row, impact.col)}) straight at ${enemyTarget.name} (${slamDmg} STR-capped DMG) — ${enemyTarget.name} may react!`);
          openReactionPrompt(pusher.id, enemyTarget.id, "solar_palm", {
            isShot: false,
            isStoneSlam: true,
            slamDmg,
            slamStoneId: stone.id,
            slamImpactRow: impact.row,
            slamImpactCol: impact.col,
            slamDisplaceTo: impact.displaceTo ? { row: impact.displaceTo.row, col: impact.displaceTo.col } : null,
            slamFollowIntoTile: followIntoTile ? { row: followIntoTile.row, col: followIntoTile.col } : null
          });
          return;
        }
        const palmDmg = pusher ? calcCardDamage(BATTLE_CARDS.solar_palm, pusher, false) : stone.hp;
        const crushDmg = noDamage ? 0 : Math.min(stone.hp, palmDmg);
        const sourceLabel = `pushed Tile Stone (${crushDmg} DMG)`;
        if (impact.obj) {
          const hitIsPhantasm = isPhantasmObject(impact.obj);
          const objLbl = hitIsPhantasm ? impact.obj.name : "Tile Stone";
          if (!noDamage) impact.obj.hp = Math.max(0, impact.obj.hp - crushDmg);
          if (!noDamage && impact.obj.hp <= 0) {
            state.objects = state.objects.filter((o) => o.id !== impact.obj.id);
            pushLog(`${objLbl} at ${coordLabel(impact.row, impact.col)} took ${crushDmg} collision DMG and was ${hitIsPhantasm ? "DEFEATED" : "SHATTERED"}!`);
            if (hitIsPhantasm && checkPveVictory()) return;
          } else if (impact.displaceTo) {
            const dispTile = tileAt(impact.displaceTo.row, impact.displaceTo.col);
            const oldLbl = coordLabel(impact.obj.row, impact.obj.col);
            const dispLbl = coordLabel(impact.displaceTo.row, impact.displaceTo.col);
            if (dispTile === "void") {
              const dMimic = impact.obj.mimicTile || "concrete";
              const dLabel = (TILE_META[dMimic] && TILE_META[dMimic].label) || "Concrete Tile";
              state.objects = state.objects.filter((o) => o.id !== impact.obj.id);
              state.grid[impact.displaceTo.row][impact.displaceTo.col] = dMimic;
              state.crumbleTimers.delete(tileKey(impact.displaceTo.row, impact.displaceTo.col));
              pushLog(`Tile Stone at ${oldLbl} was shoved into Void Space ${dispLbl}, vanished, and transformed it into a ${dLabel}!`);
            } else if (dispTile === "cloud") {
              state.objects = state.objects.filter((o) => o.id !== impact.obj.id);
              pushLog(`Tile Stone at ${oldLbl} was shoved onto Cloud Space ${dispLbl} and fell through!`);
            } else if (!objectAt(impact.displaceTo.row, impact.displaceTo.col, impact.obj.id) && (dispTile === "mist" || unitsAt(impact.displaceTo.row, impact.displaceTo.col).length === 0)) {
              impact.obj.row = impact.displaceTo.row;
              impact.obj.col = impact.displaceTo.col;
              pushLog(
                noDamage
                  ? `[Admin Pusher] Tile Stone at ${oldLbl} was shoved → ${dispLbl} (0 DMG${dispTile === "mist" ? ", now INTANGIBLE" : ""})!`
                  : `Tile Stone at ${oldLbl} was shoved → ${dispLbl} and took ${crushDmg} DMG (${impact.obj.hp}/${impact.obj.maxHp} HP)${dispTile === "mist" ? " (now INTANGIBLE)" : ""}!`
              );
            } else if (!noDamage) {
              pushLog(`Tile Stone at ${coordLabel(impact.row, impact.col)} took ${crushDmg} collision DMG (${impact.obj.hp}/${impact.obj.maxHp} HP)!`);
            }
          } else if (!noDamage) {
            pushLog(`Tile Stone at ${coordLabel(impact.row, impact.col)} took ${crushDmg} collision DMG (${impact.obj.hp}/${impact.obj.maxHp} HP)!`);
          }
        }
        if (impact.units.length > 0) {
          impact.units.forEach((u) => {
            if (impact.displaceTo) {
              const oldLbl = coordLabel(u.row, u.col);
              u.row = impact.displaceTo.row;
              u.col = impact.displaceTo.col;
              pushLog(`${u.name} was pushed out of ${oldLbl} → ${coordLabel(u.row, u.col)} by the Tile Stone${noDamage ? " (0 DMG, spawn unchanged)" : ""}!`);
            }
            if (noDamage) {
              state.hitFx = { row: u.row, col: u.col, text: "SHOVED! 0", fxType: "dodge", framesLeft: 42, maxFrames: 42 };
            } else {
              applyDirectCrushDamageToUnit(pusher, u, crushDmg, sourceLabel);
            }
          });
        }
        finishAndFollow({ row: stone.row, col: stone.col });
        return;
      }

      const nowIntangible = isObjectIntangible(stone);
      state.hitFx = { row: stone.row, col: stone.col, text: nowIntangible ? "INTANGIBLE!" : (verb === "pulled" ? "PULLED!" : "PUSHED!"), fxType: "dodge", framesLeft: 40, maxFrames: 40 };
      pushLog(`${actorPrefix} Tile Stone ${fromLabel} → ${toLabel}${isAdmin ? "" : " with Solar Palm"}${nowIntangible ? " (now INTANGIBLE in Fog Space)" : ""}!`);
      finishAndFollow({ row: stone.row, col: stone.col });
    };

    if (stonePath.length >= 2) {
      animateObjectAlongPath(stone.id, stonePath, 0.2, finishSlide);
    } else {
      finishSlide();
    }
  }

  function executeSolarPalmPush(row, col) {
    const pc = state.pushChoice;
    if (!pc || !canControlSide(pc.pusherId)) return;
    const valid = pc.options.some((o) => o.row === row && o.col === col);
    if (!valid) return;
    if (isGuest()) {
      sendGuestAction("PUSH_CHOICE", { row, col });
      return;
    }
    const pusher = state.units[pc.pusherId];
    state.pushChoice = null;
    state.touchPendingMove = null;
    if (pc.pushKind === "teleport_return") {
      breakTempBlockIfAny(pusher, "teleported back");
      cancelSiegeModeOnMove(pusher, "teleported back");
      const fromLabel = coordLabel(pusher.row, pusher.col);
      const toLabel = coordLabel(row, col);
      pusher.row = row;
      pusher.col = col;
      pusher.lastMoveDir = null;
      state.hitFx = { row, col, text: "RETURN!", fxType: "abyss", framesLeft: 42, maxFrames: 42 };
      pushLog(`${pusher.name} teleported back ${fromLabel} → ${toLabel} with ${pc.cardName || "Shadow Scythe"}!`);
      state.inspectedTile = { row, col };
      triggerCrumbleAt(row, col);
      syncDroneHuntLocks();
      refreshReachable();
      syncUI();
      return;
    }
    if (pc.pushKind === "jump_out") {
      breakTempBlockIfAny(pusher, "jumped out");
      cancelSiegeModeOnMove(pusher, "jumped out");
      const fromLabel = coordLabel(pusher.row, pusher.col);
      const toLabel = coordLabel(row, col);
      animateUnitAlongPath(pusher.id, [{ row: pusher.row, col: pusher.col }, { row, col }], 0.16, () => {
        state.hitFx = { row, col, text: "JUMP OUT!", fxType: "dodge", framesLeft: 40, maxFrames: 40 };
        pushLog(`${pusher.name} jumped out ${fromLabel} → ${toLabel} with ${pc.cardName || "Solar Fangs"}!`);
        state.inspectedTile = { row, col };
        syncDroneHuntLocks();
        refreshReachable();
        syncUI();
      });
      return;
    }
    if (pc.pushKind === "tile_stone") {
      const stone = objectById(pc.stoneId);
      if (!stone) { refreshReachable(); syncUI(); return; }
      resolveTileStoneSlide(pusher, stone, row, col, "pushed", { followIntoTile: pc.followIntoTile || null });
      return;
    }
    const target = getCombatUnitById(pc.targetId);
    if (!target) { refreshReachable(); syncUI(); return; }
    const fromLabel = coordLabel(target.row, target.col);
    const toLabel = coordLabel(row, col);
    const pushCardName = pc.cardName || "Solar Palm";
    if (isPhantasmObject(target)) {
      animateObjectAlongPath(target.id, [{ row: target.row, col: target.col }, { row, col }], 0.18, () => {
        state.hitFx = { row, col, text: "PUSHED!", fxType: "dodge", framesLeft: 42, maxFrames: 42 };
        pushLog(`${pusher.name} shoved ${target.name} ${fromLabel} → ${toLabel} with ${pushCardName} PUSH!`);
        state.inspectedTile = { row, col };
        syncDroneHuntLocks();
        refreshReachable();
        syncUI();
      });
      return;
    }
    animateUnitAlongPath(target.id, [{ row: target.row, col: target.col }, { row, col }], 0.18, () => {
      state.hitFx = { row, col, text: "PUSHED!", fxType: "dodge", framesLeft: 42, maxFrames: 42 };
      pushLog(`${pusher.name} shoved ${target.name} ${fromLabel} → ${toLabel} with ${pushCardName} PUSH!`);
      state.inspectedTile = { row, col };
      refreshReachable();
      syncUI();
    });
  }

  function skipSolarPalmPush() {
    const pc = state.pushChoice;
    if (!pc || pc.forced || !canControlSide(pc.pusherId)) return;
    if (isGuest()) {
      sendGuestAction("PUSH_SKIP", {});
      return;
    }
    const pusher = state.units[pc.pusherId];
    const targetName = pc.pushKind === "tile_stone" ? "the Tile Stone" : ((getCombatUnitById(pc.targetId) && getCombatUnitById(pc.targetId).name) || "the target");
    state.pushChoice = null;
    state.touchPendingMove = null;
    if (pc.pushKind === "teleport_return") {
      pushLog(`${pusher.name} chose to stay at ${coordLabel(pusher.row, pusher.col)} (did not return with ${pc.cardName || "Shadow Scythe"}).`);
    } else if (pc.pushKind === "jump_out") {
      pushLog(`${pusher.name} chose to stay at ${coordLabel(pusher.row, pusher.col)} (skipped ${pc.cardName || "Solar Fangs"} Jump-Out).`);
    } else {
      pushLog(`${pusher.name} chose not to push ${targetName}.`);
    }
    refreshReachable();
    syncUI();
  }

  function startScoutDronePlacement(src) {
    const activeUnit = state.units[state.activeSide];
    if (getScoutDronePlacementTiles(activeUnit).length === 0) return;
    closeCardModal();
    state.dronePlaceActive = true;
    state.dronePlaceSrc = src;
    state.droneRepositionActive = false;
    refreshReachable();
    syncUI();
  }

  function executeScoutDronePlace(row, col) {
    if (!isMyTurn() || !state.dronePlaceActive) return;
    const activeUnit = state.units[state.activeSide];
    const valid = getScoutDronePlacementTiles(activeUnit).some((t) => t.row === row && t.col === col);
    if (!valid) {
      state.dronePlaceActive = false;
      state.dronePlaceSrc = null;
      refreshReachable();
      syncUI();
      return;
    }
    const src = state.dronePlaceSrc;
    if (isGuest()) {
      sendGuestAction("PLACE_SCOUT_DRONE", { row, col, src });
      state.dronePlaceActive = false;
      state.dronePlaceSrc = null;
      refreshReachable();
      syncUI();
      return;
    }
    markMatchStarted();
    consumeAttackCardSource(activeUnit, src);
    state.dronePlaceActive = false;
    state.dronePlaceSrc = null;

    const drone = {
      id: `obj_${++state.objSeq}`,
      kind: "scout_drone",
      name: `${activeUnit.name}'s Scout Drone`,
      ownerId: activeUnit.id,
      row,
      col,
      hp: 120,
      maxHp: 120,
      massive: false,
      airborne: false,       // Starts in Low-Hovering state so player can deploy behind cover!
      lockedTargetId: null
    };
    state.objects.push(drone);
    state.hitFx = { row, col, text: "DRONE 120HP", fxType: "dodge", framesLeft: 44, maxFrames: 44 };
    const via = formatAttackSourcePrefix(src);
    pushLog(`${activeUnit.name} ${via}deployed a Scout Drone at ${coordLabel(row, col)} (120 HP · Low Hover — 3 Drone Commands added)!`);
    state.inspectedTile = { row, col };
    refreshReachable();
    syncUI();
  }

  function executeDroneLockCommand() {
    if (state.busy || state.winnerId || state.pendingAttack || state.pushChoice || !isMyTurn()) return;
    const activeUnit = state.units[state.activeSide];
    const drone = getUnitScoutDrone(activeUnit.id);
    if (!drone || isCommandUsed(activeUnit, "drone_lock")) return;
    let target = null;
    if (isPveMode()) {
      const inRangePhs = getLivingPhantasms().filter((ph) => isDroneLockTargetInRange(drone, ph));
      if (inRangePhs.length === 0) return;
      inRangePhs.sort((a, b) => {
        const aLocked = a.id === drone.lockedTargetId ? 1 : 0;
        const bLocked = b.id === drone.lockedTargetId ? 1 : 0;
        if (aLocked !== bLocked) return aLocked - bLocked;
        return calcGridDistHalf(drone.row, drone.col, a.row, a.col) - calcGridDistHalf(drone.row, drone.col, b.row, b.col);
      });
      target = inRangePhs[0];
    } else {
      const targetId = opponentIdOf(activeUnit.id);
      target = state.units[targetId];
      if (!target || !isDroneLockTargetInRange(drone, target)) return;
    }
    const targetId = target.id;
    if (isGuest()) {
      closeCardModal();
      sendGuestAction("PLAY_COMMAND", { cardId: "drone_lock" });
      return;
    }
    markMatchStarted();
    markCommandUsed(activeUnit, "drone_lock");
    closeCardModal();
    if (drone.lockedTargetId && drone.lockedTargetId !== targetId) {
      clearDroneHuntLock(drone, "swapped target");
    }
    drone.lockedTargetId = targetId;
    target.hunted = true;
    target.huntedBy = activeUnit.id;
    target.huntedAppliedTurn = state.turnNumber;
    target.huntedSource = "drone";
    state.hitFx = { row: target.row, col: target.col, text: "LOCKED! HUNT", fxType: "attack", framesLeft: 46, maxFrames: 46 };
    pushLog(`${drone.name} locked onto ${target.name} (${drone.airborne ? "AIRBORNE" : "3px Low-Hover"}) — ${target.name} is HUNTED (incoming SHOTs become SMART & HOMING)!`);
    refreshReachable();
    syncUI();
  }

  function startDroneRepositionCommand() {
    if (state.busy || state.winnerId || state.pendingAttack || state.pushChoice || !isMyTurn()) return;
    const activeUnit = state.units[state.activeSide];
    const drone = getUnitScoutDrone(activeUnit.id);
    if (!drone || isCommandUsed(activeUnit, "drone_reposition")) return;
    if (getScoutDroneRepositionTiles(drone).length === 0) return;
    closeCardModal();
    state.droneRepositionActive = true;
    refreshReachable();
    syncUI();
  }

  function executeDroneReposition(row, col) {
    if (!isMyTurn() || !state.droneRepositionActive) return;
    const activeUnit = state.units[state.activeSide];
    const drone = getUnitScoutDrone(activeUnit.id);
    const valid = drone && getScoutDroneRepositionTiles(drone).some((t) => t.row === row && t.col === col);
    if (!valid) {
      state.droneRepositionActive = false;
      refreshReachable();
      syncUI();
      return;
    }
    if (isGuest()) {
      sendGuestAction("DRONE_REPOSITION", { row, col });
      state.droneRepositionActive = false;
      refreshReachable();
      syncUI();
      return;
    }
    markMatchStarted();
    markCommandUsed(activeUnit, "drone_reposition");
    state.droneRepositionActive = false;
    const fromLbl = coordLabel(drone.row, drone.col);
    const toLbl = coordLabel(row, col);
    animateObjectAlongPath(drone.id, [{ row: drone.row, col: drone.col }, { row, col }], 0.18, () => {
      pushLog(`${drone.name} repositioned ${fromLbl} → ${toLbl} (${drone.airborne ? "Airborne" : "Low Hover"}).`);
      state.inspectedTile = { row, col };
      syncDroneHuntLocks();
      refreshReachable();
      syncUI();
    });
  }

  function executeDroneAltitudeCommand() {
    if (state.busy || state.winnerId || state.pendingAttack || state.pushChoice || !isMyTurn()) return;
    const activeUnit = state.units[state.activeSide];
    const drone = getUnitScoutDrone(activeUnit.id);
    if (!drone || isCommandUsed(activeUnit, "drone_altitude")) return;
    // Prevent lowering directly into a Massive Tile Stone on the same square
    if (drone.airborne && isMassiveAt(drone.row, drone.col, drone.id)) return;
    if (isGuest()) {
      closeCardModal();
      sendGuestAction("PLAY_COMMAND", { cardId: "drone_altitude" });
      return;
    }
    markMatchStarted();
    markCommandUsed(activeUnit, "drone_altitude");
    closeCardModal();
    drone.airborne = !drone.airborne;
    if (drone.airborne) {
      state.hitFx = { row: drone.row, col: drone.col, text: "AIRBORNE!", fxType: "dodge", framesLeft: 44, maxFrames: 44 };
      pushLog(`${drone.name} took to the skies! (AIRBORNE: SHOT-only · Tile-immune · Full-map Lock Target)`);
    } else {
      state.hitFx = { row: drone.row, col: drone.col, text: "HOVER LOW", fxType: "block", framesLeft: 44, maxFrames: 44 };
      pushLog(`${drone.name} lowered to Hover Low! (Loses AIRBORNE · Can use cover & tile effects · 3px scan radius)`);
      syncDroneHuntLocks();
    }
    refreshReachable();
    syncUI();
  }

  function executeDefenseOrBuffAction(activeUnit, card, viaLabel, vanishSuffix) {
    closeCardModal();
    if (card.buffKind === "demon_time") {
      activeUnit.demonTime = true;
      state.hasBracedThisTurn = true;
      state.hitFx = { row: activeUnit.row, col: activeUnit.col, text: "DEMON TIME!", fxType: "abyss", framesLeft: 48, maxFrames: 48 };
      pushLog(`${activeUnit.name} ${viaLabel}activated DEMON TIME${vanishSuffix} — Ultra Instinct DODGE active until start of next turn (Actions locked; download if needed, then End Turn).`);
      refreshReachable();
      syncUI();
      return;
    }
    if (card.buffKind === "siege_mode") {
      activeUnit.siegeState = "setup";
      state.hitFx = { row: activeUnit.row, col: activeUnit.col, text: "SIEGE SETUP!", fxType: "block", framesLeft: 48, maxFrames: 48 };
      pushLog(`${activeUnit.name} ${viaLabel}began setting up SIEGE MODE${vanishSuffix} — activates at start of next turn (voluntary movement cancels setup!).`);
      refreshReachable();
      syncUI();
      return;
    }
    const buffVal = calcBlockPower(card, activeUnit);
    setUnitDefenseBuff(activeUnit, buffVal, card.tempBlock ? "temp_block" : "barrier");
    const effBuff = effectiveDefenseBuff(activeUnit);
    state.hitFx = {
      row: activeUnit.row,
      col: activeUnit.col,
      text: card.tempBlock ? `TEMP +${effBuff}` : `DEF +${effBuff}`,
      fxType: "block",
      framesLeft: 44,
      maxFrames: 44
    };
    const reinfNote = isOnTileType(activeUnit, "metal") ? " (+50 Reinforced!)" : "";
    const tempNote = card.tempBlock ? " Temp Block (vanishes on move/attack)" : " DEF Buff";
    pushLog(`${activeUnit.name} ${viaLabel}activated ${card.name} (+${effBuff}${tempNote}${reinfNote}${vanishSuffix}) — Actions locked for this turn (download cards if needed, then End Turn).`);
    state.hasBracedThisTurn = true;
    refreshReachable();
    syncUI();
  }

  function startTileStonePlacement(src) {
    const activeUnit = state.units[state.activeSide];
    if (getTileStonePlacementTiles(activeUnit).length === 0) return;
    closeCardModal();
    state.tileStonePlaceActive = true;
    state.tileStonePlaceSrc = src;
    refreshReachable();
    syncUI();
  }

  function executeTileStonePlace(row, col) {
    if (!isMyTurn() || !state.tileStonePlaceActive) return;
    const activeUnit = state.units[state.activeSide];
    const valid = getTileStonePlacementTiles(activeUnit).some((t) => t.row === row && t.col === col);
    if (!valid) {
      state.tileStonePlaceActive = false;
      state.tileStonePlaceSrc = null;
      refreshReachable();
      syncUI();
      return;
    }
    const src = state.tileStonePlaceSrc;
    if (isGuest()) {
      sendGuestAction("PLACE_TILE_STONE", { row, col, src });
      state.tileStonePlaceActive = false;
      state.tileStonePlaceSrc = null;
      refreshReachable();
      syncUI();
      return;
    }
    markMatchStarted();
    consumeAttackCardSource(activeUnit, src);
    state.tileStonePlaceActive = false;
    state.tileStonePlaceSrc = null;

    const mimicTile = tileAt(row, col);
    const targetOnMetal = mimicTile === "metal";
    const reinforcedBonus = isOnTileType(activeUnit, "metal") || targetOnMetal;
    const hp = calcTileStoneHp(activeUnit, targetOnMetal);
    const obj = {
      id: `obj_${++state.objSeq}`,
      kind: "tile_stone",
      name: "Tile Stone",
      ownerId: activeUnit.id,
      row,
      col,
      hp,
      maxHp: hp,
      massive: true,
      reinforcedBonus,
      mimicTile
    };
    state.objects.push(obj);
    const intangNote = mimicTile === "mist" ? " · INTANGIBLE" : "";
    const mimicName = (TILE_META[mimicTile] && TILE_META[mimicTile].label) || "Concrete Tile";
    state.hitFx = { row, col, text: mimicTile === "mist" ? `INTANG ${hp}HP` : `STONE ${hp}HP`, fxType: "block", framesLeft: 44, maxFrames: 44 };
    const via = formatAttackSourcePrefix(src);
    pushLog(`${activeUnit.name} ${via}created a Tile Stone (${mimicName}) at ${coordLabel(row, col)} (${hp} HP${reinforcedBonus ? " · +100 Reinforced!" : ""}${intangNote})!`);
    state.inspectedTile = { row, col };
    refreshReachable();
    syncUI();
  }

  function fireShotBeam(fromUnit, toUnit, color = "#fb923c") {
    state.shotBeam = {
      _id: ++state.shotSeq,
      fromRow: fromUnit.row,
      fromCol: fromUnit.col,
      toRow: toUnit.row,
      toCol: toUnit.col,
      color,
      framesLeft: 26,
      maxFrames: 26
    };
  }

  function isCardPlayableOnTurn(unit, cardId) {
    const card = BATTLE_CARDS[cardId];
    if (!card) return false;
    if (card.kind === "utility") return getDeckCardGroups(unit, (cid) => cid !== "quick_draw").length > 0;
    if (card.id === "card_return") return getEligibleReturnDiscardIndices(unit).length > 0;
    if (card.id === "emergency_recall") {
      return getDiscardCardGroups(unit, (cid) => !isRetrievalCard(cid)).length > 0;
    }
    if (card.kind === "movement") return getCardinalNeighbors(unit.row, unit.col).length > 0;
    if (card.kind === "object") {
      if (card.objectKind === "scout_drone") return getScoutDronePlacementTiles(unit).length > 0;
      return getTileStonePlacementTiles(unit).length > 0;
    }
    if (card.kind === "defense") {
      if (card.buffKind === "siege_mode") return !unit.siegeState;
      return !state.hasAttackedThisTurn;
    }
    if (card.kind === "shot") {
      const target = state.units[opponentIdOf(unit.id)];
      return getEnemyAttackInfo(unit, target, card).canHit || getAttackableObjectsForCard(unit, card).length > 0 || getCraterableEmptyTiles(unit, card).length > 0;
    }
    if (card.kind === "melee") {
      const target = state.units[opponentIdOf(unit.id)];
      return getEnemyAttackInfo(unit, target, card).canHit || getAttackableObjectsForCard(unit, card).length > 0 || getCraterableEmptyTiles(unit, card).length > 0;
    }
    return false;
  }

  function consumeAttackCardSource(activeUnit, src) {
    if (src.kind === "command") {
      markCommandUsed(activeUnit, src.commandId);
    } else if (src.kind === "hand") {
      discardFromHand(activeUnit, src.handIndex);
    } else if (src.kind === "recall") {
      recycleDiscardIndex(activeUnit, src.discardIdx);
      consumeRetrievalSource(activeUnit, src.retrievalSource);
    } else if (src.kind === "quick_draw") {
      if (src.fromRecall) {
        recycleDiscardIndex(activeUnit, src.fromRecall.discardIdx);
        consumeRetrievalSource(activeUnit, src.fromRecall.source);
        discardFromDeck(activeUnit, src.deckIndex);
      } else if (src.qdCommandId) {
        markCommandUsed(activeUnit, src.qdCommandId);
        discardFromDeck(activeUnit, src.deckIndex);
      } else {
        discardFromHand(activeUnit, src.qdHandIdx);
        discardFromDeck(activeUnit, src.deckIndex);
      }
    }
  }

  function formatAttackSourcePrefix(src) {
    if (src.kind === "command") return "[Command] ";
    if (src.kind === "recall") {
      const via = src.retrievalSource && src.retrievalSource.mode === "command"
        ? "Command: Emergency Recall"
        : src.retrievalSource && src.retrievalSource.mode === "quick_draw"
          ? "Quick Draw → Emergency Recall"
          : "Emergency Recall";
      return `used ${via} to `;
    }
    if (src.kind === "quick_draw") {
      const via = src.qdCommandId
        ? "Command: Quick Draw"
        : src.fromRecall
          ? "Emergency Recall → Quick Draw"
          : "Quick Draw";
      return `used ${via} to `;
    }
    return "";
  }

  function getEnemyAttackInfo(attacker, target, card, copyKind = null) {
    if (isPveMode() && attacker && attacker.id === "p1") {
      return { canHit: false, asShot: false, strike: { canHit: false, isLunge: false, path: null, costHalf: Infinity }, losBlocked: false, canPullEnemy: false, pullOnly: false };
    }
    const isMeleeOnly = copyKind === "melee_only";
    const isShotOnly = copyKind === "shot_only";
    let strike = (card.kind === "melee" && !isShotOnly)
      ? getMeleeStrikeInfo(attacker, target, card)
      : { canHit: false, isLunge: false, path: null, costHalf: Infinity };
    const asShot = isShotOnly
      ? true
      : isMeleeOnly
        ? false
        : (card.kind === "shot" || (card.kind === "melee" && Boolean(card.throwable) && !strike.canHit));
    const losClear = Boolean(card.ignoresExistingCover || card.smartShot || card.phasing || (asShot && isTargetHunted(target))) || hasLineOfSight(attacker.row, attacker.col, target.row, target.col);
    if (asShot) {
      return { canHit: losClear, asShot: true, strike, losBlocked: !losClear, canPullEnemy: false, pullOnly: false };
    }
    if (!strike.canHit && card.canPull && card.pullRangeHalf > 0 && !isEntityRooted(target)) {
      const effPullHalf = card.pullRangeHalf + siegeRangeBonusHalf(attacker);
      const pullPath = findLungePath(attacker, target, effPullHalf);
      if (pullPath) {
        if (!losClear) {
          return { canHit: false, asShot: false, strike, losBlocked: true, canPullEnemy: false, pullOnly: true };
        }
        strike = { canHit: true, isLunge: false, isPullOnly: true, isTeleport: false, costHalf: pullPath.costHalf, path: pullPath.path };
        return { canHit: true, asShot: false, strike, losBlocked: false, canPullEnemy: true, pullOnly: true };
      }
    }
    const canPullEnemy = Boolean(card.canPull && !isEntityRooted(target) && strike.canHit && strike.isLunge && losClear);
    return { canHit: strike.canHit, asShot: false, strike, losBlocked: false, canPullEnemy, pullOnly: false };
  }

  function launchObjectAttackCard(cardId, src, objId, objMode = "attack") {
    if (state.busy || state.winnerId || state.pendingAttack || state.pushChoice || !isMyTurn()) return;
    if (!areOnlineClassesReady()) return;
    const activeUnit = state.units[state.activeSide];
    if (src && src.kind === "command") {
      if (!getUnitCommands(activeUnit).includes(src.commandId) || isCommandUsed(activeUnit, src.commandId)) return;
    }
    const obj = objectById(objId);
    const card = BATTLE_CARDS[cardId];
    if (!obj || !card) return;

    const usedCopyKind = (src && src.kind === "hand" && activeUnit.hand[src.handIndex] !== undefined)
      ? handCopyKind(activeUnit.hand[src.handIndex])
      : null;

    if (isGuest()) {
      closeCardModal();
      sendGuestAction("ATTACK_OBJECT", { cardId, src, objId, objMode });
      return;
    }

    markMatchStarted();
    breakTempBlockIfAny(activeUnit, "attacked");
    consumeAttackCardSource(activeUnit, src);
    state.hasAttackedThisTurn = true;
    closeCardModal();

    const via = formatAttackSourcePrefix(src);

    // Direct combat against a PvE Phantasm (takes full damage, supports Pull/Push, Lunge, Teleport, Shot, Hunt, Twin-Fangs!)
    if (isPhantasmObject(obj)) {
      const isMeleeOnly = usedCopyKind === "melee_only";
      const isShotOnly = usedCopyKind === "shot_only";
      const strike = (card.kind === "melee" && !isShotOnly)
        ? getMeleeStrikeInfoForObject(activeUnit, obj, card)
        : { canHit: false, isLunge: false, isTeleport: false, path: null, costHalf: Infinity };
      const pullInfo = (!strike.canHit && card.canPull && !isShotOnly) ? getPalmPullInfoForObject(activeUnit, obj) : null;
      const asShot = isShotOnly ? true : isMeleeOnly ? false : (card.kind === "shot" || (card.kind === "melee" && card.throwable && !strike.canHit && !pullInfo));
      const wasInSiege = activeUnit.siegeState === "active";

      let gainedFangsCopy = null;
      if (card.throwable && !isDerivedTempCopy(usedCopyKind) && activeUnit.hand.length < HAND_MAX_SIZE) {
        gainedFangsCopy = asShot ? "melee_only" : "shot_only";
        activeUnit.hand.push({ id: cardId, copyKind: gainedFangsCopy });
      }
      const fangsNote = gainedFangsCopy ? ` Gained a ${copyKindLabel(gainedFangsCopy)} copy of ${card.name} in Hand!` : "";
      let barrierNote = "";
      if (card.grantBarrierHp && !isDerivedTempCopy(usedCopyKind) && card.kind === "melee" && effectiveDefenseBuff(activeUnit) <= 0) {
        setUnitDefenseBuff(activeUnit, card.grantBarrierHp, "barrier");
        barrierNote = ` (+${card.grantBarrierHp} HP barrier!)`;
      }
      const dmg = calcCardDamage(card, activeUnit, asShot);
      const teleportedFrom = strike.isTeleport ? { row: activeUnit.row, col: activeUnit.col } : null;

      const finishPhantasmHit = () => {
        const lbl = coordLabel(obj.row, obj.col);
        const phSpec = PHANTASM_CATALOG[obj.phantasmType] || PHANTASM_CATALOG.night_watcher;
        const roll1d8Prb = (prb) => {
          const clamped = Math.max(-4, Math.min(4, prb));
          const rule = PRB_CHART[String(clamped)];
          const rollVals = [];
          let rerolls = 0;
          let succeeded = false;
          while (true) {
            const rolled = 1 + Math.floor(Math.random() * 8);
            rollVals.push(rolled);
            if (rolled >= rule.safeMin) { succeeded = true; break; }
            if (rule.reroll !== null && rolled === rule.reroll && rerolls < 3) { rerolls++; continue; }
            succeeded = false; break;
          }
          return { prb: clamped, succeeded, rollStr: rollVals.join("→") };
        };

        // 1. Night Watcher & Stinger Swarm: automatic DODGE (3 MBL; Stinger Swarm gets +2 vs MELEE from Swarm; bypassed by HOMING!)
        const isHomingAttack = Boolean(card.homing || (asShot && obj.hunted));
        if (phSpec.defenseKind === "dodge" && !isHomingAttack) {
          const atkStatVal = effectiveStat(activeUnit, card.statKey);
          const defStatVal = effectiveStat(obj, "mbl");
          const swarmBonus = (!asShot && phSpec.swarmMeleeDodgeBonus) ? phSpec.swarmMeleeDodgeBonus : 0;
          const fogBonus = (!obj.airborne && tileAt(obj.row, obj.col) === "mist") ? 2 : 0;
          const rangePen = asShot ? getShotRangePenalty(card, activeUnit, obj, true) : { defBonus: 0 };
          const res = roll1d8Prb((defStatVal - atkStatVal) + swarmBonus + fogBonus + rangePen.defBonus);
          if (res.succeeded) {
            const fxLabel = swarmBonus > 0 ? "SWARM DODGE!" : "DODGED!";
            state.hitFx = { row: obj.row, col: obj.col, text: fxLabel, fxType: "dodge", framesLeft: 46, maxFrames: 46 };
            pushLog(`${activeUnit.name} ${via}attacked ${obj.name} (${lbl}) with ${card.name} — ${obj.name} dodged (${formatPrb(res.prb)}, d8: ${res.rollStr})!${barrierNote}${fangsNote}`);
            refreshReachable();
            syncUI();
            return;
          }
          pushLog(`${obj.name}'s dodge failed (${formatPrb(res.prb)}, d8: ${res.rollStr}).`);
        }

        // 2. Black Racer: Counter MELEE with Whip Strike (GUARD, 3 TAC) & Deflect SHOT (+2 Calculation!)
        if (phSpec.defenseKind === "counter_deflect") {
          const atkStatVal = effectiveStat(activeUnit, card.statKey);
          const defStatVal = effectiveStat(obj, "tac");
          const matBonus = (!obj.airborne && tileAt(obj.row, obj.col) === "training_mat") ? 2 : 0;
          if (asShot) {
            const calcBonus = phSpec.calcDeflectBonus || 2;
            const heavyPen = card.heavyShot ? -2 : 0;
            const rangePen = getShotRangePenalty(card, activeUnit, obj, true);
            const res = roll1d8Prb((defStatVal - atkStatVal) + calcBonus + heavyPen + matBonus + rangePen.defBonus);
            if (res.succeeded) {
              if (card.heavyShot) {
                state.hitFx = { row: obj.row, col: obj.col, text: "DEFLECTED!", fxType: "counter", framesLeft: 46, maxFrames: 46 };
                pushLog(`${obj.name} DEFLECTED HEAVY ${card.name} (${formatPrb(res.prb)}, d8: ${res.rollStr}) harmlessly (no return damage)!${barrierNote}${fangsNote}`);
                refreshReachable();
                syncUI();
                return;
              }
              fireShotBeam(obj, activeUnit, "#38bdf8");
              pushLog(`${obj.name} DEFLECTED ${card.name} (${formatPrb(res.prb)}, d8: ${res.rollStr}) straight back at ${activeUnit.name} for ${dmg} DMG!${barrierNote}${fangsNote}`);
              applyDamageHit(obj, activeUnit, BATTLE_CARDS.whip_strike, "counter", false, { dmgOverride: dmg, reflectedName: card.name, reflectedPhasing: !!card.phasing, skipPush: true });
              return;
            }
            pushLog(`${obj.name}'s Deflect failed (${formatPrb(res.prb)}, d8: ${res.rollStr}).`);
          } else {
            // MELEE Counter with Whip Strike (GUARD) — CRUSH attacks auto-fail!
            if (card.counterStyle === "CRUSH") {
              const rolled = 1 + Math.floor(Math.random() * 8);
              pushLog(`${obj.name} tried to counter CRUSH ${card.name} (PRB=???, d8: ${rolled}) — UNCOUNTERABLE!`);
            } else {
              const styleAdv = counterStyleAdvantage("GUARD", card.counterStyle);
              const res = roll1d8Prb((defStatVal - atkStatVal) + styleAdv + matBonus);
              if (res.succeeded) {
                pushLog(`${obj.name} COUNTERED ${card.name} with Whip Strike (${formatPrb(res.prb)}, d8: ${res.rollStr})!${barrierNote}${fangsNote}`);
                applyDamageHit(obj, activeUnit, BATTLE_CARDS.whip_strike, "counter", false, { skipPush: true });
                return;
              }
              pushLog(`${obj.name}'s Whip Strike counter failed (${formatPrb(res.prb)}, d8: ${res.rollStr}).`);
            }
          }
        }

        // 3. Rogue Guardian: When HP < 150, uses Grav Eruption as BLOCK reaction (3 STR -> 50 HP barrier, primes eruption for next turn!)
        let applyGravBarrierAfter = false;
        if (phSpec.defenseKind === "grav_block" && obj.hp < (phSpec.gravThresholdHp || 150)) {
          const atkStatVal = effectiveStat(activeUnit, card.statKey);
          const defStatVal = effectiveStat(obj, "tgh");
          const reinfBonus = (!obj.airborne && tileAt(obj.row, obj.col) === "metal") ? 2 : 0;
          const rangePen = asShot ? getShotRangePenalty(card, activeUnit, obj, true) : { defBonus: 0 };
          const barrierVal = phSpec.gravBarrierHp || 50;
          obj.gravCharging = true;
          if (card.phasing) {
            obj.defenseBuff = Math.max(obj.defenseBuff || 0, barrierVal);
            obj.defenseBuffType = "barrier";
            pushLog(`${obj.name} entered DEFENSIVE MODE (Grav Eruption primed · +${barrierVal} HP Barrier), but PHASING ${card.name} passes straight through!`);
          } else {
            const res = roll1d8Prb((defStatVal - atkStatVal) + reinfBonus + rangePen.defBonus);
            if (res.succeeded) {
              obj.defenseBuff = Math.max(obj.defenseBuff || 0, barrierVal);
              obj.defenseBuffType = "barrier";
              pushLog(`${obj.name} BLOCKED with Grav Eruption (${formatPrb(res.prb)}, d8: ${res.rollStr}) — +${barrierVal} HP Barrier applied before impact & eruption primed for its turn!`);
            } else {
              applyGravBarrierAfter = true;
              pushLog(`${obj.name}'s Grav Eruption block failed (${formatPrb(res.prb)}, d8: ${res.rollStr}) — taking impact first, then barrier & eruption prime!`);
            }
          }
        }

        // Resolve damage against Phantasm's active Barrier (if any) + HP!
        let finalDmg = dmg;
        let absorbed = 0;
        let shattered = 0;
        let phased = false;
        const effBuff = effectiveDefenseBuff(obj);
        if (effBuff > 0) {
          if (card.phasing) {
            phased = true;
          } else if (card.shatterBarrierFullDmg && dmg > effBuff) {
            shattered = effBuff;
            obj.defenseBuff = 0;
            obj.defenseBuffType = null;
          } else {
            absorbed = Math.min(dmg, effBuff);
            finalDmg = dmg - absorbed;
            obj.defenseBuff = Math.max(0, effBuff - absorbed);
            if (obj.defenseBuff === 0) obj.defenseBuffType = null;
          }
        }

        obj.hp = Math.max(0, obj.hp - finalDmg);
        if (obj.hp <= 0) {
          state.objects = state.objects.filter((o) => o.id !== obj.id);
          syncDroneHuntLocks();
          state.hitFx = { row: obj.row, col: obj.col, text: `-${finalDmg} SLAIN!`, fxType: "attack", framesLeft: 48, maxFrames: 48 };
          pushLog(`${activeUnit.name} ${via}defeated ${obj.name} at ${lbl} with ${card.name} (${finalDmg} DMG)!${barrierNote}${fangsNote}`);
          if (checkPveVictory()) return;
        } else {
          if (applyGravBarrierAfter) {
            const barrierVal = phSpec.gravBarrierHp || 50;
            obj.defenseBuff = Math.max(obj.defenseBuff || 0, barrierVal);
            obj.defenseBuffType = "barrier";
          }
          state.hitFx = {
            row: obj.row,
            col: obj.col,
            text: phased ? `PHASE -${finalDmg}` : shattered > 0 ? `CRUSH -${finalDmg}` : absorbed > 0 ? (finalDmg === 0 ? "BLOCKED! 0" : `BLK -${finalDmg}`) : `-${finalDmg} HP`,
            fxType: phased ? "abyss" : absorbed > 0 ? "block" : "attack",
            framesLeft: 44,
            maxFrames: 44
          };
          const defNote = phased ? ` (PHASING bypassed ${effBuff} DEF)` : shattered > 0 ? ` (SHATTERED ${shattered} DEF!)` : absorbed > 0 ? ` (Barrier absorbed ${absorbed})` : "";
          pushLog(`${activeUnit.name} ${via}hit ${obj.name} at ${lbl} with ${card.name} for ${finalDmg} DMG${defNote} (${obj.hp}/${obj.maxHp} HP left).${barrierNote}${fangsNote}`);
          if (card.appliesHunt && !asShot) {
            obj.hunted = true;
            obj.huntedBy = activeUnit.id;
            obj.huntedAppliedTurn = state.turnNumber;
            obj.huntedSource = "knife";
            pushLog(`${obj.name} is now HUNTED for 1 turn!`);
          }
          if (card.canPush) {
            offerSolarPalmPush(activeUnit.id, obj.id, card, wasInSiege);
            return;
          }
        }
        if (card.teleportAnywhere && !asShot && teleportedFrom && (activeUnit.row !== teleportedFrom.row || activeUnit.col !== teleportedFrom.col) && !isMassiveAt(teleportedFrom.row, teleportedFrom.col)) {
          state.pushChoice = {
            pushKind: "teleport_return",
            pusherId: activeUnit.id,
            targetId: obj.id,
            options: [{ row: teleportedFrom.row, col: teleportedFrom.col }],
            forced: false,
            cardName: card.name
          };
          refreshReachable();
          syncUI();
          return;
        }
        if (card.id === "solar_fangs" && !asShot && strike.isLunge) {
          const jumpOpts = getPushTilesForTarget(obj, 4);
          if (jumpOpts.length > 0) {
            state.pushChoice = {
              pushKind: "jump_out",
              pusherId: activeUnit.id,
              targetId: obj.id,
              options: jumpOpts,
              forced: false,
              cardName: card.name
            };
            refreshReachable();
            syncUI();
            return;
          }
        }
        refreshReachable();
        syncUI();
      };

      if (asShot) {
        const shotColor = card.id === "solar_arrow" ? "#fde047" : card.id === "solar_magnum" ? "#fb923c" : card.id === "vulcan_buster" ? "#c084fc" : card.id === "hawk_tracer" ? "#38bdf8" : card.id === "shadow_star" ? "#f43f5e" : "#67e8f9";
        fireShotBeam(activeUnit, obj, shotColor);
        finishPhantasmHit();
      } else if (pullInfo && pullInfo.path) {
        animateObjectAlongPath(obj.id, pullInfo.path, 0.2, () => {
          pushLog(`${activeUnit.name} ${via}reeled ${obj.name} into ${coordLabel(activeUnit.row, activeUnit.col)} with ${card.name} PULL!`);
          finishPhantasmHit();
        });
      } else if (strike.canHit && strike.isTeleport) {
        cancelSiegeModeOnMove(activeUnit, "teleported");
        activeUnit.row = obj.row;
        activeUnit.col = obj.col;
        activeUnit.lastMoveDir = null;
        syncDroneHuntLocks();
        finishPhantasmHit();
      } else if (strike.canHit && strike.isLunge && strike.path) {
        cancelSiegeModeOnMove(activeUnit, "lunged");
        animateUnitAlongPath(activeUnit.id, strike.path, 0.22, () => {
          syncDroneHuntLocks();
          finishPhantasmHit();
        });
      } else {
        finishPhantasmHit();
      }
      return;
    }

    // Solar Palm against Tile Stone: 0 DMG — PUSH or PULL!
    if (card.id === "solar_palm") {
      if (objMode === "pull") {
        const pullInfo = getPalmPullInfoForObject(activeUnit, obj);
        if (!pullInfo) { refreshReachable(); syncUI(); return; }
        resolveTileStoneSlide(activeUnit, obj, pullInfo.landRow, pullInfo.landCol, "pulled", { offerPushAfterPull: true });
        return;
      }
      const strike = getMeleeStrikeInfoForObject(activeUnit, obj, card);
      const didLunge = Boolean(strike.canHit && strike.isLunge && strike.path);
      const openPush = () => {
        const opts = getTileStonePushOptions(obj, activeUnit);
        if (opts.length === 0) { refreshReachable(); syncUI(); return; }
        pushLog(`${activeUnit.name} ${via}struck Tile Stone at ${coordLabel(obj.row, obj.col)} with Solar Palm (0 DMG) — choose PUSH direction!`);
        state.pushChoice = {
          pushKind: "tile_stone",
          pusherId: activeUnit.id,
          stoneId: obj.id,
          options: opts,
          followIntoTile: didLunge ? { row: obj.row, col: obj.col } : null
        };
        refreshReachable();
        syncUI();
      };
      if (didLunge) {
        animateUnitAlongPath(activeUnit.id, strike.path, 0.22, openPush);
      } else {
        openPush();
      }
      return;
    }

    // Standard Melee / Shot attack against a Tile Stone or enemy Scout Drone!
    const isMeleeOnly = usedCopyKind === "melee_only";
    const isShotOnly = usedCopyKind === "shot_only";
    const strike = (card.kind === "melee" && !isShotOnly)
      ? getMeleeStrikeInfoForObject(activeUnit, obj, card)
      : { canHit: false, isLunge: false, path: null, costHalf: Infinity };
    const asShot = isShotOnly ? true : isMeleeOnly ? false : (card.kind === "shot" || (card.kind === "melee" && card.throwable && !strike.canHit));

    let gainedFangsCopy = null;
    if (card.throwable && !isDerivedTempCopy(usedCopyKind) && activeUnit.hand.length < HAND_MAX_SIZE) {
      gainedFangsCopy = asShot ? "melee_only" : "shot_only";
      activeUnit.hand.push({ id: cardId, copyKind: gainedFangsCopy });
    }
    const fangsNote = gainedFangsCopy ? ` Gained a ${copyKindLabel(gainedFangsCopy)} copy of ${card.name} in Hand!` : "";
    const dmg = calcCardDamage(card, activeUnit, asShot);

    if (isScoutDroneObject(obj)) {
      const resolveDroneStrike = () => {
        const lbl = coordLabel(obj.row, obj.col);
        // Incoming SHOTs trigger Scout Drone auto-dodge (uses owner's MBL stat; +2 if Low Hovering on Fog Space; HOMING auto-fails dodge!)
        if (asShot) {
          const owner = state.units[obj.ownerId];
          const atkStatVal = effectiveStat(activeUnit, card.statKey);
          const defStatVal = owner ? effectiveStat(owner, "mbl") : 3;
          const fogBonus = (!obj.airborne && tileAt(obj.row, obj.col) === "mist") ? 2 : 0;
          const rangePen = getShotRangePenalty(card, activeUnit, obj, true);
          const prb = Math.max(-4, Math.min(4, (defStatVal - atkStatVal) + fogBonus + rangePen.defBonus));
          const rule = PRB_CHART[String(prb)];
          const isHoming = Boolean(card.homing);
          let dodged = false;
          const rollVals = [];
          if (isHoming) {
            const rolled = 1 + Math.floor(Math.random() * 8);
            rollVals.push(rolled);
            dodged = false;
          } else {
            let rerolls = 0;
            while (true) {
              const rolled = 1 + Math.floor(Math.random() * 8);
              rollVals.push(rolled);
              if (rolled >= rule.safeMin) { dodged = true; break; }
              if (rule.reroll !== null && rolled === rule.reroll && rerolls < 3) { rerolls++; continue; }
              dodged = false; break;
            }
          }
          const rollStr = rollVals.join("→");
          const prbStr = isHoming ? "PRB=???" : formatPrb(prb);
          if (dodged) {
            state.hitFx = { row: obj.row, col: obj.col, text: "DRONE DODGED!", fxType: "dodge", framesLeft: 46, maxFrames: 46 };
            pushLog(`${activeUnit.name} ${via}shot ${card.name} at ${obj.name} (${lbl}) — Drone auto-dodged (${prbStr}, d8: ${rollStr})!${fangsNote}`);
            refreshReachable();
            syncUI();
            return;
          }
          pushLog(`${obj.name} auto-dodge failed (${prbStr}, d8: ${rollStr}${isHoming ? " · HOMING!" : ""}).`);
        }

        obj.hp = Math.max(0, obj.hp - dmg);
        if (obj.hp <= 0) {
          clearDroneHuntLock(obj, "drone destroyed");
          state.objects = state.objects.filter((o) => o.id !== obj.id);
          state.hitFx = { row: obj.row, col: obj.col, text: "DRONE DOWN!", fxType: "attack", framesLeft: 48, maxFrames: 48 };
          pushLog(`${activeUnit.name} ${via}destroyed ${obj.name} at ${lbl} with ${card.name} (${dmg} DMG)!${fangsNote}`);
        } else {
          state.hitFx = { row: obj.row, col: obj.col, text: `-${dmg} HP`, fxType: "attack", framesLeft: 44, maxFrames: 44 };
          pushLog(`${activeUnit.name} ${via}hit ${obj.name} at ${lbl} with ${card.name} for ${dmg} DMG (${obj.hp}/${obj.maxHp} HP left).${fangsNote}`);
        }
        refreshReachable();
        syncUI();
      };

      if (asShot) {
        const shotColor = card.id === "solar_arrow" ? "#fde047" : card.id === "solar_magnum" ? "#fb923c" : card.id === "vulcan_buster" ? "#c084fc" : card.id === "hawk_tracer" ? "#38bdf8" : card.id === "shadow_star" ? "#f43f5e" : "#67e8f9";
        fireShotBeam(activeUnit, obj, shotColor);
        resolveDroneStrike();
      } else if (strike.canHit && strike.isTeleport) {
        cancelSiegeModeOnMove(activeUnit, "teleported");
        activeUnit.row = obj.row;
        activeUnit.col = obj.col;
        activeUnit.lastMoveDir = null;
        syncDroneHuntLocks();
        resolveDroneStrike();
      } else if (strike.canHit && strike.isLunge && strike.path) {
        cancelSiegeModeOnMove(activeUnit, "lunged");
        animateUnitAlongPath(activeUnit.id, strike.path, 0.22, () => {
          syncDroneHuntLocks();
          resolveDroneStrike();
        });
      } else {
        resolveDroneStrike();
      }
      return;
    }

    const dealToStone = () => {
      obj.hp = Math.max(0, obj.hp - dmg);
      const lbl = coordLabel(obj.row, obj.col);
      if (obj.hp <= 0) {
        state.objects = state.objects.filter((o) => o.id !== obj.id);
        state.hitFx = { row: obj.row, col: obj.col, text: "SHATTERED!", fxType: "attack", framesLeft: 48, maxFrames: 48 };
        pushLog(`${activeUnit.name} ${via}destroyed the Tile Stone at ${lbl} with ${card.name} (${dmg} DMG)!${fangsNote}`);
      } else {
        state.hitFx = { row: obj.row, col: obj.col, text: `-${dmg} HP`, fxType: "attack", framesLeft: 44, maxFrames: 44 };
        pushLog(`${activeUnit.name} ${via}hit Tile Stone at ${lbl} with ${card.name} for ${dmg} DMG (${obj.hp}/${obj.maxHp} HP left).${fangsNote}`);
      }
      refreshReachable();
      syncUI();
    };

    if (asShot) {
      const shotColor = card.id === "solar_arrow" ? "#fde047" : card.id === "solar_magnum" ? "#fb923c" : "#67e8f9";
      fireShotBeam(activeUnit, obj, shotColor);
      dealToStone();
    } else if (strike.canHit && strike.isLunge && strike.path) {
      cancelSiegeModeOnMove(activeUnit, "lunged");
      animateUnitAlongPath(activeUnit.id, strike.path, 0.22, () => {
        syncDroneHuntLocks();
        dealToStone();
      });
    } else {
      dealToStone();
    }
  }

  function launchAttackCard(cardId, src, palmMode = "lunge") {
    if (state.busy || state.winnerId || state.pendingAttack || state.pushChoice || !isMyTurn()) return;
    if (!areOnlineClassesReady()) return;
    const activeUnit = state.units[state.activeSide];
    if (src && src.kind === "command") {
      if (!getUnitCommands(activeUnit).includes(src.commandId) || isCommandUsed(activeUnit, src.commandId)) return;
    }
    const targetId = opponentIdOf(state.activeSide);
    const targetUnit = state.units[targetId];
    const card = BATTLE_CARDS[cardId];
    if (!card) return;

    const usedCopyKind = (src && src.kind === "hand" && activeUnit.hand[src.handIndex] !== undefined)
      ? handCopyKind(activeUnit.hand[src.handIndex])
      : null;

    const enemyInfo = getEnemyAttackInfo(activeUnit, targetUnit, card, usedCopyKind);
    if (!enemyInfo.canHit) return;
    const strike = enemyInfo.strike;
    const asShot = enemyInfo.asShot;
    if (enemyInfo.pullOnly) palmMode = "pull";
    if (palmMode === "pull" && !enemyInfo.canPullEnemy) palmMode = "lunge";

    if (isGuest()) {
      closeCardModal();
      sendGuestAction("ATTACK_CARD", { cardId, src, palmMode });
      return;
    }

    markMatchStarted();
    breakTempBlockIfAny(activeUnit, "attacked");
    consumeAttackCardSource(activeUnit, src);
    state.hasAttackedThisTurn = true;
    closeCardModal();

    // Solar Fangs twin-dagger effect: using a real (or TEST) Throwable melee card grants a temporary complementary copy!
    let gainedFangsCopy = null;
    if (card.throwable && !isDerivedTempCopy(usedCopyKind) && activeUnit.hand.length < HAND_MAX_SIZE) {
      gainedFangsCopy = asShot ? "melee_only" : "shot_only";
      activeUnit.hand.push({ id: cardId, copyKind: gainedFangsCopy });
    }
    const fangsNote = gainedFangsCopy
      ? ` Gained a ${copyKindLabel(gainedFangsCopy)} copy of ${card.name} in Hand (vanishes on use)!`
      : "";
    const vanishNote = usedCopyKind ? ` (${copyKindLabel(usedCopyKind)} copy vanished)` : "";

    // Vulcan Sledge: grants a small 50 HP barrier if user doesn't have one (skipped on Melee-Only copy)
    let barrierNote = "";
    if (card.grantBarrierHp && !isDerivedTempCopy(usedCopyKind) && card.kind === "melee" && effectiveDefenseBuff(activeUnit) <= 0) {
      setUnitDefenseBuff(activeUnit, card.grantBarrierHp, "barrier");
      barrierNote = ` (+${card.grantBarrierHp} HP barrier!)`;
    }

    const via = formatAttackSourcePrefix(src);
    if (asShot) {
      const shotColor = card.id === "solar_arrow"
        ? "#fde047"
        : card.id === "solar_magnum"
          ? "#fb923c"
          : card.id === "vulcan_buster"
            ? "#c084fc"
            : card.id === "hawk_tracer"
              ? "#38bdf8"
              : card.id === "shadow_star"
                ? "#f43f5e"
                : "#67e8f9";
      fireShotBeam(activeUnit, targetUnit, shotColor);
      const verb = card.throwable ? "threw" : "fired";
      const distHalf = calcGridDistHalf(activeUnit.row, activeUnit.col, targetUnit.row, targetUnit.col);
      pushLog(`${activeUnit.name} ${via}${verb} ${card.name} (SHOT, ${formatMp(distHalf)}px) at ${targetUnit.name}${vanishNote}!${fangsNote}`);
      openReactionPrompt(state.activeSide, targetId, cardId, { isShot: true });
      return;
    }

    if (strike.isTeleport) {
      const teleportedFrom = { row: activeUnit.row, col: activeUnit.col };
      const fromLabel = coordLabel(activeUnit.row, activeUnit.col);
      const toLabel = coordLabel(targetUnit.row, targetUnit.col);
      const pxDist = formatMp(strike.costHalf);
      cancelSiegeModeOnMove(activeUnit, "teleported");
      activeUnit.row = targetUnit.row;
      activeUnit.col = targetUnit.col;
      activeUnit.lastMoveDir = null;
      syncDroneHuntLocks();
      state.hitFx = { row: targetUnit.row, col: targetUnit.col, text: "TELEPORT!", fxType: "abyss", framesLeft: 40, maxFrames: 40 };
      pushLog(`${activeUnit.name} ${via}teleported ${fromLabel} → ${toLabel} (${pxDist}px, 0 MP) with ${card.name}${vanishNote}!${barrierNote}${fangsNote}`);
      state.inspectedTile = { row: targetUnit.row, col: targetUnit.col };
      openReactionPrompt(state.activeSide, targetId, cardId, { isShot: false, isTeleport: true, teleportedFrom });
      return;
    }

    if (card.canPull && (strike.isLunge || strike.isPullOnly) && palmMode === "pull" && strike.path) {
      const pulledFrom = { row: targetUnit.row, col: targetUnit.col };
      const fromLabel = coordLabel(targetUnit.row, targetUnit.col);
      const toLabel = coordLabel(activeUnit.row, activeUnit.col);
      const revPath = [...strike.path].reverse();
      animateUnitAlongPath(targetUnit.id, revPath, 0.22, () => {
        pushLog(`${activeUnit.name} ${via}reeled ${targetUnit.name} ${fromLabel} → ${toLabel} with ${card.name} PULL!${fangsNote}`);
        state.inspectedTile = { row: activeUnit.row, col: activeUnit.col };
        openReactionPrompt(state.activeSide, targetId, cardId, { isShot: false, pulledFrom });
      });
      return;
    }

    if (strike.isLunge && strike.path) {
      const lungedFrom = { row: activeUnit.row, col: activeUnit.col };
      const lungePath = strike.path.map((pt) => ({ row: pt.row, col: pt.col }));
      const fromLabel = coordLabel(activeUnit.row, activeUnit.col);
      const toLabel = coordLabel(targetUnit.row, targetUnit.col);
      const pxDist = formatMp(strike.costHalf);
      const wasInSiege = activeUnit.siegeState === "active";
      cancelSiegeModeOnMove(activeUnit, "lunged");
      animateUnitAlongPath(activeUnit.id, strike.path, 0.22, () => {
        pushLog(`${activeUnit.name} ${via}lunged ${fromLabel} → ${toLabel} (${pxDist}px, 0 MP) with ${card.name}${vanishNote}!${barrierNote}${fangsNote}`);
        state.inspectedTile = { row: targetUnit.row, col: targetUnit.col };
        syncDroneHuntLocks();
        openReactionPrompt(state.activeSide, targetId, cardId, { isShot: false, isLunge: true, lungedFrom, lungePath, fromSiege: wasInSiege });
      });
    } else {
      const wasInSiege = activeUnit.siegeState === "active";
      if (via || usedCopyKind || gainedFangsCopy || barrierNote) {
        pushLog(`${activeUnit.name} ${via}attacked with ${card.name}${vanishNote}!${barrierNote}${fangsNote}`);
      }
      openReactionPrompt(state.activeSide, targetId, cardId, { isShot: false, fromSiege: wasInSiege });
    }
  }

  function launchCraterTileAttack(cardId, src, row, col) {
    if (state.busy || state.winnerId || state.pendingAttack || state.pushChoice || !isMyTurn()) return;
    if (!areOnlineClassesReady()) return;
    const activeUnit = state.units[state.activeSide];
    if (src && src.kind === "command") {
      if (!getUnitCommands(activeUnit).includes(src.commandId) || isCommandUsed(activeUnit, src.commandId)) return;
    }
    const card = BATTLE_CARDS[cardId];
    if (!card || !card.crater) return;
    const usedCopyKind = (src && src.kind === "hand" && activeUnit.hand[src.handIndex] !== undefined)
      ? handCopyKind(activeUnit.hand[src.handIndex])
      : null;
    const validCrater = getCraterableEmptyTiles(activeUnit, card, usedCopyKind).some((t) => t.row === row && t.col === col);
    if (!validCrater) return;

    if (isGuest()) {
      closeCardModal();
      sendGuestAction("ATTACK_CRATER", { cardId, src, row, col });
      return;
    }

    markMatchStarted();
    breakTempBlockIfAny(activeUnit, "attacked");
    consumeAttackCardSource(activeUnit, src);
    state.hasAttackedThisTurn = true;
    closeCardModal();

    const isMeleeOnly = usedCopyKind === "melee_only";
    const isShotOnly = usedCopyKind === "shot_only";
    const asShot = isShotOnly || card.kind === "shot" || (card.kind === "melee" && !isMeleeOnly && Boolean(card.throwable));
    const via = formatAttackSourcePrefix(src);
    const vanishNote = usedCopyKind ? ` (${copyKindLabel(usedCopyKind)} copy vanished)` : "";
    const prevTile = tileAt(row, col);
    const prevLabel = (TILE_META[prevTile] && TILE_META[prevTile].label) || "tile";

    if (asShot) {
      const shotColor = card.id === "solar_arrow"
        ? "#fde047"
        : card.id === "solar_magnum"
          ? "#fb923c"
          : card.id === "vulcan_buster"
            ? "#c084fc"
            : card.id === "hawk_tracer"
              ? "#38bdf8"
              : card.id === "shadow_star"
                ? "#f43f5e"
                : "#67e8f9";
      fireShotBeam(activeUnit, { row, col }, shotColor);
    }

    const nextTile = getCraterResultTile(prevTile) || "void";
    const nextLabel = (TILE_META[nextTile] && TILE_META[nextTile].label) || "Void Space";
    state.grid[row][col] = nextTile;
    state.crumbleTimers.delete(tileKey(row, col));
    const fxText = nextTile === "cracked"
      ? "CRACKED!"
      : nextTile === "ocean"
        ? "SHATTERED!"
        : nextTile === "concrete"
          ? "DEGRADED!"
          : "CRATERED!";
    const fxType = nextTile === "ocean" ? "dodge" : nextTile === "void" ? "abyss" : "attack";
    state.hitFx = { row, col, text: fxText, fxType, framesLeft: 48, maxFrames: 48 };
    const verb = asShot ? "fired" : "slammed";
    const resultVerb = nextTile === "cracked"
      ? "cracked"
      : nextTile === "ocean"
        ? "shattered"
        : nextTile === "concrete"
          ? "stripped"
          : "destroyed";
    const article = /^[AEIOU]/i.test(nextLabel) ? "an" : "a";
    pushLog(`${activeUnit.name} ${via}${verb} ${card.name} (CRATER) at ${coordLabel(row, col)}${vanishNote} — ${resultVerb} the ${prevLabel} into ${article} ${nextLabel}!`);
    state.inspectedTile = { row, col };
    refreshReachable();
    syncUI();
  }

  function promptOrLaunchAttackCard(cardId, src) {
    const activeUnit = state.units[state.activeSide];
    const targetUnit = state.units[opponentIdOf(state.activeSide)];
    const card = BATTLE_CARDS[cardId];
    if (!card) return;
    const usedCopyKind = (src && src.kind === "hand" && activeUnit.hand[src.handIndex] !== undefined)
      ? handCopyKind(activeUnit.hand[src.handIndex])
      : null;
    const enemyInfo = getEnemyAttackInfo(activeUnit, targetUnit, card, usedCopyKind);
    const objTargets = getAttackableObjectsForCard(activeUnit, card, usedCopyKind);
    const craterTiles = card.crater ? getCraterableEmptyTiles(activeUnit, card, usedCopyKind) : [];

    if (objTargets.length > 0 || craterTiles.length > 0) {
      if (!enemyInfo.canHit && craterTiles.length === 0 && objTargets.length === 1) {
        const ot = objTargets[0];
        if (card.id === "solar_palm") {
          const canPush = ot.strike && ot.strike.canHit;
          const canPull = Boolean(ot.pullInfo);
          if (canPush && !canPull) { launchObjectAttackCard(cardId, src, ot.obj.id, "push"); return; }
          if (canPull && !canPush) { launchObjectAttackCard(cardId, src, ot.obj.id, "pull"); return; }
        } else {
          launchObjectAttackCard(cardId, src, ot.obj.id, "attack");
          return;
        }
      }
      if (!enemyInfo.canHit && objTargets.length === 0 && craterTiles.length === 1) {
        launchCraterTileAttack(cardId, src, craterTiles[0].row, craterTiles[0].col);
        return;
      }
      // Group valid targets by battlefield square so the player can click directly on highlighted tiles!
      const tiles = new Map();
      if (enemyInfo.canHit) {
        const ek = tileKey(targetUnit.row, targetUnit.col);
        tiles.set(ek, { row: targetUnit.row, col: targetUnit.col, enemy: true, objs: [], crater: false });
      }
      objTargets.forEach((ot) => {
        const ok = tileKey(ot.obj.row, ot.obj.col);
        if (!tiles.has(ok)) tiles.set(ok, { row: ot.obj.row, col: ot.obj.col, enemy: false, objs: [], crater: false });
        tiles.get(ok).objs.push(ot);
      });
      craterTiles.forEach((ct) => {
        const ck = tileKey(ct.row, ct.col);
        if (!tiles.has(ck)) tiles.set(ck, { row: ct.row, col: ct.col, enemy: false, objs: [], crater: true });
      });
      if (tiles.size > 1) {
        closeCardModal();
        state.attackTargetSelect = { cardId, src, usedCopyKind, enemyInfo, objTargets, tiles, hasCrater: craterTiles.length > 0 };
        state.touchPendingMove = null;
        hideCursorTooltip();
        refreshReachable();
        syncUI();
        return;
      }
      state.attackTargetChoice = { cardId, src, usedCopyKind, enemyInfo, objTargets };
      state.modalMode = "attack_target";
      hideCursorTooltip();
      renderCardModal();
      return;
    }

    if (!enemyInfo.canHit) return;
    if (enemyInfo.pullOnly) {
      launchAttackCard(cardId, src, "pull");
      return;
    }
    if (card.canPull && enemyInfo.canPullEnemy) {
      const strike = enemyInfo.strike;
      state.palmApproach = {
        cardId,
        src,
        fromLabel: coordLabel(activeUnit.row, activeUnit.col),
        toLabel: coordLabel(targetUnit.row, targetUnit.col),
        distStr: formatMp(strike.costHalf)
      };
      state.modalMode = "palm_approach";
      hideCursorTooltip();
      renderCardModal();
      return;
    }
    launchAttackCard(cardId, src, "lunge");
  }

  function cancelAttackTargetSelect() {
    if (!state.attackTargetSelect) return;
    state.attackTargetSelect = null;
    state.touchPendingMove = null;
    refreshReachable();
    syncUI();
  }

  function handleAttackTargetSelectClick(hit) {
    const sel = state.attackTargetSelect;
    if (!sel) return;
    state.touchPendingMove = null;
    if (!hit) {
      cancelAttackTargetSelect();
      return;
    }
    const entry = sel.tiles.get(tileKey(hit.row, hit.col));
    if (!entry) {
      cancelAttackTargetSelect();
      return;
    }
    state.attackTargetSelect = null;
    const card = BATTLE_CARDS[sel.cardId];
    if (entry.crater && !entry.enemy && entry.objs.length === 0) {
      launchCraterTileAttack(sel.cardId, sel.src, entry.row, entry.col);
      return;
    }
    if (entry.enemy && entry.objs.length === 0) {
      if (sel.enemyInfo.pullOnly) {
        launchAttackCard(sel.cardId, sel.src, "pull");
        return;
      }
      if (card && card.canPull && sel.enemyInfo.canPullEnemy) {
        const activeUnit = state.units[state.activeSide];
        const targetUnit = state.units[opponentIdOf(state.activeSide)];
        state.palmApproach = {
          cardId: sel.cardId,
          src: sel.src,
          fromLabel: coordLabel(activeUnit.row, activeUnit.col),
          toLabel: coordLabel(targetUnit.row, targetUnit.col),
          distStr: formatMp(sel.enemyInfo.strike.costHalf)
        };
        state.modalMode = "palm_approach";
        renderCardModal();
        deckOverlayEl.classList.add("open");
        deckOverlayEl.setAttribute("aria-hidden", "false");
        refreshReachable();
        syncUI();
        return;
      }
      launchAttackCard(sel.cardId, sel.src, "lunge");
      return;
    }
    if (!entry.enemy && entry.objs.length === 1) {
      const ot = entry.objs[0];
      if (card && card.id === "solar_palm") {
        const canPush = ot.strike && ot.strike.canHit;
        const canPull = Boolean(ot.pullInfo);
        if (canPush && !canPull) { launchObjectAttackCard(sel.cardId, sel.src, ot.obj.id, "push"); return; }
        if (canPull && !canPush) { launchObjectAttackCard(sel.cardId, sel.src, ot.obj.id, "pull"); return; }
      } else {
        launchObjectAttackCard(sel.cardId, sel.src, ot.obj.id, "attack");
        return;
      }
    }
    // Same-square disambiguation (e.g. Enemy + Intangible Tile Stone sharing a Fog square, or single Stone with both Push & Pull)
    state.attackTargetChoice = {
      cardId: sel.cardId,
      src: sel.src,
      usedCopyKind: sel.usedCopyKind,
      enemyInfo: entry.enemy ? sel.enemyInfo : { canHit: false, asShot: false, losBlocked: false },
      objTargets: entry.objs
    };
    state.modalMode = "attack_target";
    hideCursorTooltip();
    renderCardModal();
    deckOverlayEl.classList.add("open");
    deckOverlayEl.setAttribute("aria-hidden", "false");
    refreshReachable();
    syncUI();
  }

  function playCommandCard(cardId) {
    if (state.busy || state.winnerId || state.pendingAttack || state.pushChoice || state.hasBracedThisTurn || !isMyTurn() || !areOnlineClassesReady()) return;
    const activeUnit = state.units[state.activeSide];
    if (isOnTileType(activeUnit, "void")) return;
    if (!getUnitCommands(activeUnit).includes(cardId) || isCommandUsed(activeUnit, cardId)) return;
    const card = BATTLE_CARDS[cardId];
    if (!card) return;

    if (card.kind === "utility") {
      const deckChoices = getDeckCardGroups(activeUnit, (cid) => cid !== "quick_draw");
      if (deckChoices.length === 0) return;
      state.quickDrawHandIndex = null;
      state.quickDrawCommandId = cardId;
      state.quickDrawFromRecall = null;
      state.modalMode = "quick_draw";
      hideCursorTooltip();
      renderCardModal();
      return;
    }

    if (card.id === "card_return") {
      if (getEligibleReturnDiscardIndices(activeUnit).length === 0) return;
      state.retrievalSource = { mode: "command", commandId: cardId };
      state.returnSelectedIndices = [];
      state.modalMode = "card_return";
      hideCursorTooltip();
      renderCardModal();
      return;
    }

    if (card.id === "emergency_recall") {
      if (getDiscardCardGroups(activeUnit, (cid) => !isRetrievalCard(cid)).length === 0) return;
      state.retrievalSource = { mode: "command", commandId: cardId };
      state.modalMode = "emergency_recall";
      hideCursorTooltip();
      renderCardModal();
      return;
    }

    if (card.kind === "movement") {
      if (getCardinalNeighbors(activeUnit.row, activeUnit.col).length === 0) return;
      closeCardModal();
      state.quickStepActive = true;
      state.quickStepHandIndex = null;
      state.quickStepCommandId = cardId;
      state.quickStepDeckIndex = null;
      state.quickStepQuickDrawHandIndex = null;
      state.quickStepQuickDrawCommandId = null;
      state.quickStepRecallInfo = null;
      refreshReachable();
      syncUI();
      return;
    }

    if (card.kind === "drone_cmd") {
      if (card.id === "drone_lock") { executeDroneLockCommand(); return; }
      if (card.id === "drone_reposition") { startDroneRepositionCommand(); return; }
      if (card.id === "drone_altitude") { executeDroneAltitudeCommand(); return; }
      return;
    }

    if (card.kind === "defense") {
      if (card.buffKind === "siege_mode" ? Boolean(activeUnit.siegeState) : state.hasAttackedThisTurn) return;
      if (isGuest()) {
        closeCardModal();
        sendGuestAction("PLAY_COMMAND", { cardId });
        return;
      }
      markMatchStarted();
      markCommandUsed(activeUnit, cardId);
      executeDefenseOrBuffAction(activeUnit, card, "used Command to ", "");
      return;
    }

    if (card.kind === "melee" || card.kind === "shot") {
      promptOrLaunchAttackCard(cardId, { kind: "command", commandId: cardId });
    }
  }

  function playHandCard(handIndex) {
    if (state.busy || state.winnerId || state.pendingAttack || state.pushChoice || state.hasBracedThisTurn || !isMyTurn() || !areOnlineClassesReady()) return;
    const activeUnit = state.units[state.activeSide];
    if (isOnTileType(activeUnit, "void")) return;
    const entry = activeUnit.hand[handIndex];
    const cardId = handCardId(entry);
    const copyKind = handCopyKind(entry);
    if (copyKind === "practice") return; // Practice Copies can ONLY be used as Reactions
    const card = BATTLE_CARDS[cardId];
    if (!card) return;

    if (card.kind === "utility") {
      const deckChoices = getDeckCardGroups(activeUnit, (cid) => cid !== "quick_draw");
      if (deckChoices.length === 0) return;
      state.quickDrawHandIndex = handIndex;
      state.quickDrawCommandId = null;
      state.quickDrawFromRecall = null;
      state.modalMode = "quick_draw";
      hideCursorTooltip();
      renderCardModal();
      return;
    }

    if (card.id === "card_return") {
      if (getEligibleReturnDiscardIndices(activeUnit).length === 0) return;
      state.retrievalSource = { mode: "hand", handIdx: handIndex };
      state.returnSelectedIndices = [];
      state.modalMode = "card_return";
      hideCursorTooltip();
      renderCardModal();
      return;
    }

    if (card.id === "emergency_recall") {
      if (getDiscardCardGroups(activeUnit, (cid) => !isRetrievalCard(cid)).length === 0) return;
      state.retrievalSource = { mode: "hand", handIdx: handIndex };
      state.modalMode = "emergency_recall";
      hideCursorTooltip();
      renderCardModal();
      return;
    }

    if (card.kind === "movement") {
      if (getCardinalNeighbors(activeUnit.row, activeUnit.col).length === 0) return;
      closeCardModal();
      state.quickStepActive = true;
      state.quickStepHandIndex = handIndex;
      state.quickStepCommandId = null;
      state.quickStepDeckIndex = null;
      state.quickStepQuickDrawHandIndex = null;
      state.quickStepRecallInfo = null;
      refreshReachable();
      syncUI();
      return;
    }

    if (card.kind === "defense") {
      if (card.buffKind === "siege_mode" ? Boolean(activeUnit.siegeState) : state.hasAttackedThisTurn) return;
      if (isGuest()) {
        closeCardModal();
        sendGuestAction("PLAY_HAND", { handIndex });
        return;
      }
      markMatchStarted();
      discardFromHand(activeUnit, handIndex);
      const vanNote = copyKind ? ` (${copyKindLabel(copyKind)} Copy vanished)` : "";
      executeDefenseOrBuffAction(activeUnit, card, "", vanNote);
      return;
    }

    if (card.kind === "object") {
      if (card.objectKind === "scout_drone") {
        startScoutDronePlacement({ kind: "hand", handIndex });
      } else {
        startTileStonePlacement({ kind: "hand", handIndex });
      }
      return;
    }

    if (card.kind === "melee" || card.kind === "shot") {
      promptOrLaunchAttackCard(cardId, { kind: "hand", handIndex });
    }
  }

  function confirmCardReturn() {
    if (state.busy || state.winnerId || state.pendingAttack || !isMyTurn()) return;
    const activeUnit = state.units[state.activeSide];
    const src = state.retrievalSource;
    if (!src) return;
    const eligible = getEligibleReturnDiscardIndices(activeUnit);
    const needed = Math.min(3, eligible.length);
    if (needed === 0 || state.returnSelectedIndices.length !== needed) return;
    if (isGuest()) {
      sendGuestAction("CARD_RETURN", { source: src, indices: [...state.returnSelectedIndices] });
      closeCardModal();
      return;
    }

    markMatchStarted();
    // Pull chosen non-Retrieval cards from Discard BEFORE discarding Card Return (and Quick Draw if chained)
    const sorted = [...state.returnSelectedIndices].sort((a, b) => b - a);
    const returnedNames = [];
    sorted.forEach((dIdx) => {
      const [cid] = activeUnit.discard.splice(dIdx, 1);
      if (cid) {
        activeUnit.deck.push(cid);
        returnedNames.unshift(BATTLE_CARDS[cid].name);
      }
    });
    consumeRetrievalSource(activeUnit, src);
    closeCardModal();
    state.hitFx = {
      row: activeUnit.row,
      col: activeUnit.col,
      text: `DECK +${returnedNames.length}`,
      fxType: "dodge",
      framesLeft: 42,
      maxFrames: 42
    };
    const viaStr = src.mode === "command"
      ? "Command: Card Return"
      : src.mode === "quick_draw"
        ? (src.qdCommandId ? "Command: Quick Draw → Card Return" : "Quick Draw → Card Return")
        : "Card Return";
    const returnedList = returnedNames.length > 2
      ? `${returnedNames.slice(0, -1).join(", ")} & ${returnedNames[returnedNames.length - 1]}`
      : returnedNames.join(" & ");
    pushLog(`${activeUnit.name} used ${viaStr} to return ${returnedList} from Discard back into Deck!`);
    refreshReachable();
    syncUI();
  }

  function playEmergencyRecallCard(discardIdx) {
    if (state.busy || state.winnerId || state.pendingAttack || !isMyTurn()) return;
    const activeUnit = state.units[state.activeSide];
    if (isOnTileType(activeUnit, "void")) return;
    const src = state.retrievalSource;
    if (!src) return;
    const cardId = activeUnit.discard[discardIdx];
    const card = BATTLE_CARDS[cardId];
    if (!card || card.isRetrieval) return;

    if (card.kind === "utility") {
      const deckChoices = getDeckCardGroups(activeUnit, (cid) => cid !== "quick_draw");
      if (deckChoices.length === 0) return;
      state.quickDrawFromRecall = { source: src, discardIdx };
      state.quickDrawHandIndex = null;
      state.quickDrawCommandId = null;
      state.modalMode = "quick_draw";
      hideCursorTooltip();
      renderCardModal();
      return;
    }

    if (card.kind === "movement") {
      if (getCardinalNeighbors(activeUnit.row, activeUnit.col).length === 0) return;
      closeCardModal();
      state.quickStepActive = true;
      state.quickStepHandIndex = null;
      state.quickStepDeckIndex = null;
      state.quickStepQuickDrawHandIndex = null;
      state.quickStepQuickDrawCommandId = null;
      state.quickStepRecallInfo = { source: src, discardIdx, qdDeckIdx: null };
      refreshReachable();
      syncUI();
      return;
    }

    if (card.kind === "defense") {
      if (card.buffKind === "siege_mode" ? Boolean(activeUnit.siegeState) : state.hasAttackedThisTurn) return;
      if (isGuest()) {
        sendGuestAction("RECALL_PLAY", { source: src, discardIdx });
        closeCardModal();
        return;
      }
      markMatchStarted();
      recycleDiscardIndex(activeUnit, discardIdx);
      consumeRetrievalSource(activeUnit, src);
      const viaStr = src.mode === "command"
        ? "used Command: Emergency Recall to "
        : src.mode === "quick_draw"
          ? (src.qdCommandId ? "used Command: Quick Draw → Emergency Recall to " : "used Quick Draw → Emergency Recall to ")
          : "used Emergency Recall to ";
      executeDefenseOrBuffAction(activeUnit, card, viaStr, "");
      return;
    }

    if (card.kind === "object") {
      if (card.objectKind === "scout_drone") {
        startScoutDronePlacement({ kind: "recall", discardIdx, retrievalSource: src });
      } else {
        startTileStonePlacement({ kind: "recall", discardIdx, retrievalSource: src });
      }
      return;
    }

    if (card.kind === "melee" || card.kind === "shot") {
      promptOrLaunchAttackCard(cardId, { kind: "recall", discardIdx, retrievalSource: src });
    }
  }

  function playQuickDrawFromDeck(deckIndex) {
    if (state.busy || state.winnerId || state.pendingAttack || !isMyTurn()) return;
    const activeUnit = state.units[state.activeSide];
    if (isOnTileType(activeUnit, "void")) return;
    const qdHandIdx = state.quickDrawHandIndex;
    const qdCommandId = state.quickDrawCommandId;
    const fromRecall = state.quickDrawFromRecall;
    if (!fromRecall && !qdCommandId && (qdHandIdx === null || handCardId(activeUnit.hand[qdHandIdx]) !== "quick_draw")) return;
    if (qdCommandId && (!getUnitCommands(activeUnit).includes(qdCommandId) || isCommandUsed(activeUnit, qdCommandId))) return;
    const cardId = activeUnit.deck[deckIndex];
    const card = BATTLE_CARDS[cardId];
    if (!card || card.kind === "utility") return;

    if (card.id === "card_return") {
      if (getEligibleReturnDiscardIndices(activeUnit).length === 0) return;
      state.retrievalSource = { mode: "quick_draw", qdHandIdx, qdCommandId, deckIdx: deckIndex };
      state.returnSelectedIndices = [];
      state.modalMode = "card_return";
      hideCursorTooltip();
      renderCardModal();
      return;
    }

    if (card.id === "emergency_recall") {
      if (getDiscardCardGroups(activeUnit, (cid) => !isRetrievalCard(cid)).length === 0) return;
      state.retrievalSource = { mode: "quick_draw", qdHandIdx, qdCommandId, deckIdx: deckIndex };
      state.modalMode = "emergency_recall";
      hideCursorTooltip();
      renderCardModal();
      return;
    }

    if (card.kind === "movement") {
      if (getCardinalNeighbors(activeUnit.row, activeUnit.col).length === 0) return;
      closeCardModal();
      state.quickStepActive = true;
      state.quickStepHandIndex = null;
      state.quickStepCommandId = null;
      if (fromRecall) {
        state.quickStepDeckIndex = null;
        state.quickStepQuickDrawHandIndex = null;
        state.quickStepQuickDrawCommandId = null;
        state.quickStepRecallInfo = { source: fromRecall.source, discardIdx: fromRecall.discardIdx, qdDeckIdx: deckIndex };
      } else {
        state.quickStepDeckIndex = deckIndex;
        state.quickStepQuickDrawHandIndex = qdHandIdx;
        state.quickStepQuickDrawCommandId = qdCommandId;
        state.quickStepRecallInfo = null;
      }
      refreshReachable();
      syncUI();
      return;
    }

    if (card.kind === "defense") {
      if (card.buffKind === "siege_mode" ? Boolean(activeUnit.siegeState) : state.hasAttackedThisTurn) return;
      if (isGuest()) {
        sendGuestAction("QUICK_DRAW_PLAY", { qdHandIdx, qdCommandId, fromRecall, deckIndex });
        closeCardModal();
        return;
      }
      markMatchStarted();
      if (fromRecall) {
        recycleDiscardIndex(activeUnit, fromRecall.discardIdx);
        consumeRetrievalSource(activeUnit, fromRecall.source);
        discardFromDeck(activeUnit, deckIndex);
      } else if (qdCommandId) {
        markCommandUsed(activeUnit, qdCommandId);
        discardFromDeck(activeUnit, deckIndex);
      } else {
        discardFromHand(activeUnit, qdHandIdx);
        discardFromDeck(activeUnit, deckIndex);
      }
      const viaStr = qdCommandId ? "used Command: Quick Draw to " : fromRecall ? "used Emergency Recall → Quick Draw to " : "used Quick Draw to ";
      executeDefenseOrBuffAction(activeUnit, card, viaStr, " from Deck");
      return;
    }

    if (card.kind === "object") {
      if (card.objectKind === "scout_drone") {
        startScoutDronePlacement({ kind: "quick_draw", qdHandIdx, qdCommandId, fromRecall, deckIndex });
      } else {
        startTileStonePlacement({ kind: "quick_draw", qdHandIdx, qdCommandId, fromRecall, deckIndex });
      }
      return;
    }

    if (card.kind === "melee" || card.kind === "shot") {
      promptOrLaunchAttackCard(cardId, { kind: "quick_draw", qdHandIdx, qdCommandId, fromRecall, deckIndex });
    }
  }

  function executeQuickStepMove(row, col) {
    if (!isMyTurn()) return;
    const activeUnit = state.units[state.activeSide];
    const valid = getCardinalNeighbors(activeUnit.row, activeUnit.col).some((n) => n.row === row && n.col === col);
    if (!valid) {
      state.quickStepActive = false;
      state.quickStepHandIndex = null;
      state.quickStepCommandId = null;
      state.quickStepDeckIndex = null;
      state.quickStepQuickDrawHandIndex = null;
      state.quickStepQuickDrawCommandId = null;
      state.quickStepRecallInfo = null;
      refreshReachable();
      syncUI();
      return;
    }

    if (isGuest()) {
      sendGuestAction("QUICK_STEP", {
        row,
        col,
        handIdx: state.quickStepHandIndex,
        commandId: state.quickStepCommandId,
        deckIdx: state.quickStepDeckIndex,
        qdHandIdx: state.quickStepQuickDrawHandIndex,
        qdCommandId: state.quickStepQuickDrawCommandId,
        recallInfo: state.quickStepRecallInfo
      });
      state.quickStepActive = false;
      state.quickStepHandIndex = null;
      state.quickStepCommandId = null;
      state.quickStepDeckIndex = null;
      state.quickStepQuickDrawHandIndex = null;
      state.quickStepQuickDrawCommandId = null;
      state.quickStepRecallInfo = null;
      refreshReachable();
      syncUI();
      return;
    }

    markMatchStarted();
    breakTempBlockIfAny(activeUnit, "moved with Quick Step");
    const fromLabel = coordLabel(activeUnit.row, activeUnit.col);
    const toLabel = coordLabel(row, col);
    const startedOnFog = isOnTileType(activeUnit, "mist");
    const recallInfo = state.quickStepRecallInfo;
    const commandId = state.quickStepCommandId;
    const qdCommandId = state.quickStepQuickDrawCommandId;
    const viaQuickDraw = state.quickStepDeckIndex !== null && (state.quickStepQuickDrawHandIndex !== null || qdCommandId !== null);
    const usedCopyKind = (!recallInfo && !viaQuickDraw && !commandId && state.quickStepHandIndex !== null)
      ? handCopyKind(activeUnit.hand[state.quickStepHandIndex])
      : null;

    if (commandId) {
      if (!getUnitCommands(activeUnit).includes(commandId) || isCommandUsed(activeUnit, commandId)) return;
      markCommandUsed(activeUnit, commandId);
    } else if (recallInfo) {
      recycleDiscardIndex(activeUnit, recallInfo.discardIdx);
      consumeRetrievalSource(activeUnit, recallInfo.source);
      if (recallInfo.qdDeckIdx !== null) discardFromDeck(activeUnit, recallInfo.qdDeckIdx);
    } else if (viaQuickDraw) {
      if (qdCommandId) {
        if (!getUnitCommands(activeUnit).includes(qdCommandId) || isCommandUsed(activeUnit, qdCommandId)) return;
        markCommandUsed(activeUnit, qdCommandId);
      } else {
        discardFromHand(activeUnit, state.quickStepQuickDrawHandIndex);
      }
      discardFromDeck(activeUnit, state.quickStepDeckIndex);
    } else if (state.quickStepHandIndex !== null) {
      discardFromHand(activeUnit, state.quickStepHandIndex);
    }
    state.quickStepActive = false;
    state.quickStepHandIndex = null;
    state.quickStepCommandId = null;
    state.quickStepDeckIndex = null;
    state.quickStepQuickDrawHandIndex = null;
    state.quickStepQuickDrawCommandId = null;
    state.quickStepRecallInfo = null;

    // Fog Space: using a real (or TEST) Movement card (or Command Quick Step) as a normal action grants an Illusory Copy in Hand!
    let gainedIllusory = false;
    if (startedOnFog && !isDerivedTempCopy(usedCopyKind) && activeUnit.hand.length < HAND_MAX_SIZE) {
      activeUnit.hand.push({ id: "quick_step", copyKind: "illusory" });
      gainedIllusory = true;
    }

    animateUnitAlongPath(activeUnit.id, [{ row: activeUnit.row, col: activeUnit.col }, { row, col }], 0.16, () => {
      cancelSiegeModeOnMove(activeUnit, "used Quick Step");
      const fogNote = gainedIllusory ? " Fog Space created an Illusory Copy in Hand!" : "";
      const vanNote = usedCopyKind ? `${copyKindLabel(usedCopyKind)} Copy vanished` : "discarded";
      pushLog(
        commandId
          ? `${activeUnit.name} used Command: Quick Step ${fromLabel} → ${toLabel} (0 MP).${fogNote}`
          : recallInfo
            ? `${activeUnit.name} used Emergency Recall for Quick Step: ${fromLabel} → ${toLabel} (0 MP).${fogNote}`
            : viaQuickDraw
              ? `${activeUnit.name} used ${qdCommandId ? "Command: Quick Draw" : "Quick Draw"} for Quick Step from Deck: ${fromLabel} → ${toLabel} (0 MP).${fogNote}`
              : `${activeUnit.name} used Quick Step: ${fromLabel} → ${toLabel} (0 MP, ${vanNote}).${fogNote}`
      );
      if (gainedIllusory) {
        state.hitFx = { row, col, text: "ILLUSORY!", fxType: "dodge", framesLeft: 42, maxFrames: 42 };
      }
      state.inspectedTile = { row, col };
      syncDroneHuntLocks();
      refreshReachable();
      syncUI();
    });
  }

  function openReactionPrompt(attackerId, defenderId, atkCardId, opts = {}) {
    if (state.statsEditorUnitId) closeStatsModal();
    state.pendingAttack = {
      attackerId,
      defenderId,
      atkCardId,
      isShot: !!opts.isShot,
      isLunge: !!opts.isLunge,
      fromSiege: !!opts.fromSiege,
      isStoneSlam: !!opts.isStoneSlam,
      slamDmg: Number.isFinite(opts.slamDmg) ? opts.slamDmg : null,
      slamStoneId: opts.slamStoneId || null,
      slamImpactRow: Number.isFinite(opts.slamImpactRow) ? opts.slamImpactRow : null,
      slamImpactCol: Number.isFinite(opts.slamImpactCol) ? opts.slamImpactCol : null,
      slamDisplaceTo: opts.slamDisplaceTo ? { row: opts.slamDisplaceTo.row, col: opts.slamDisplaceTo.col } : null,
      slamFollowIntoTile: opts.slamFollowIntoTile ? { row: opts.slamFollowIntoTile.row, col: opts.slamFollowIntoTile.col } : null,
      lungedFrom: opts.lungedFrom ? { row: opts.lungedFrom.row, col: opts.lungedFrom.col } : null,
      lungePath: Array.isArray(opts.lungePath) ? opts.lungePath.map((p) => ({ row: p.row, col: p.col })) : null,
      pulledFrom: opts.pulledFrom ? { row: opts.pulledFrom.row, col: opts.pulledFrom.col } : null,
      teleportedFrom: opts.teleportedFrom ? { row: opts.teleportedFrom.row, col: opts.teleportedFrom.col } : null,
      phase: "choose"
    };
    hideEntityTooltip();
    hideMobileSpacePopup(false);
    renderPendingAttackModal();
    refreshReachable();
    syncUI();
    if (isTutorialMode() && defenderId === "p2") {
      scheduleTutorialAiDefense();
    }
  }

  function finalizeTileStoneSlam(pa, outcome, opts = {}) {
    const attacker = getCombatUnitById(pa.attackerId);
    const defender = state.units[pa.defenderId];
    const stone = pa.slamStoneId ? objectById(pa.slamStoneId) : null;
    const impactRow = pa.slamImpactRow;
    const impactCol = pa.slamImpactCol;
    const slamDmg = Number.isFinite(pa.slamDmg) ? pa.slamDmg : 0;

    const runFollow = (inspectPt) => {
      const fTile = pa.slamFollowIntoTile;
      if (fTile && !state.winnerId && attacker && !isMassiveAt(fTile.row, fTile.col) && (attacker.row !== fTile.row || attacker.col !== fTile.col)) {
        breakTempBlockIfAny(attacker, "relocated into Tile Stone's space");
        const stepFrom = coordLabel(attacker.row, attacker.col);
        const stepTo = coordLabel(fTile.row, fTile.col);
        animateUnitAlongPath(attacker.id, [{ row: attacker.row, col: attacker.col }, fTile], 0.2, () => {
          pushLog(`${attacker.name} stepped ${stepFrom} → ${stepTo} into the Tile Stone's previous space!`);
          state.inspectedTile = inspectPt || fTile;
          refreshReachable();
          syncUI();
        });
        return;
      }
      if (inspectPt) state.inspectedTile = inspectPt;
      refreshReachable();
      syncUI();
    };

    if (outcome === "hit") {
      if (pa.slamDisplaceTo && !isMassiveAt(pa.slamDisplaceTo.row, pa.slamDisplaceTo.col, stone ? stone.id : null)) {
        const oldLbl = coordLabel(defender.row, defender.col);
        defender.row = pa.slamDisplaceTo.row;
        defender.col = pa.slamDisplaceTo.col;
        pushLog(`${defender.name} was shoved ${oldLbl} → ${coordLabel(defender.row, defender.col)} by the pushed Tile Stone!`);
        if (stone && Number.isFinite(impactRow) && Number.isFinite(impactCol)) {
          stone.row = impactRow;
          stone.col = impactCol;
        }
      }
      applyDirectCrushDamageToUnit(attacker, defender, slamDmg, `pushed Tile Stone (${slamDmg} DMG)`);
      runFollow({ row: defender.row, col: defender.col });
      return;
    }

    if (outcome === "block") {
      const chip = Math.max(0, opts.chip || 0);
      if (chip > 0) defender.hp = Math.max(0, defender.hp - chip);
      state.hitFx = {
        row: defender.row,
        col: defender.col,
        text: chip > 0 ? `BLK -${chip}` : "BLOCKED! 0",
        fxType: "block",
        framesLeft: 46,
        maxFrames: 46
      };
      if (chip > 0) {
        pushLog(`${defender.name} took ${chip} chip DMG from the pushed Tile Stone (${defender.hp}/${defender.maxHp} HP) and stopped it!`);
        if (defender.hp <= 0) {
          state.winnerId = attacker.id;
          pushLog(`${attacker.name} wins the battle!`);
        }
      } else {
        pushLog(`${defender.name} completely blocked and stopped the pushed Tile Stone (0 DMG)!`);
      }
      runFollow({ row: defender.row, col: defender.col });
      return;
    }

    if (outcome === "dodge") {
      if (stone && !opts.skipStoneAdvance && Number.isFinite(impactRow) && Number.isFinite(impactCol) && unitsAt(impactRow, impactCol).length === 0 && !objectAt(impactRow, impactCol, stone.id)) {
        const t = tileAt(impactRow, impactCol);
        if (t === "void") {
          const mimic = stone.mimicTile || "concrete";
          const mimicLabel = (TILE_META[mimic] && TILE_META[mimic].label) || "Concrete Tile";
          state.objects = state.objects.filter((o) => o.id !== stone.id);
          state.grid[impactRow][impactCol] = mimic;
          state.crumbleTimers.delete(tileKey(impactRow, impactCol));
          pushLog(`The Tile Stone slid into vacated Void Space ${coordLabel(impactRow, impactCol)} and transformed it into ${mimicLabel}!`);
        } else if (t === "cloud") {
          state.objects = state.objects.filter((o) => o.id !== stone.id);
          pushLog(`The Tile Stone slid onto vacated Cloud Space ${coordLabel(impactRow, impactCol)} and fell through!`);
        } else {
          stone.row = impactRow;
          stone.col = impactCol;
          pushLog(`The Tile Stone slid into ${defender.name}'s vacated space (${coordLabel(impactRow, impactCol)})!`);
        }
      }
      runFollow({ row: defender.row, col: defender.col });
      return;
    }

    if (outcome === "counter") {
      const defCard = opts.defCard || null;
      const defDmg = (defCard && defCard.id !== "solar_palm") ? calcCardDamage(defCard, defender, false) : 0;
      if (stone && defDmg > 0) {
        stone.hp = Math.max(0, stone.hp - defDmg);
        const sLbl = coordLabel(stone.row, stone.col);
        if (stone.hp <= 0) {
          state.objects = state.objects.filter((o) => o.id !== stone.id);
          state.hitFx = { row: stone.row, col: stone.col, text: "SHATTERED!", fxType: "counter", framesLeft: 48, maxFrames: 48 };
          pushLog(`${defender.name} stopped the incoming Tile Stone with ${defCard.name} (${defDmg} DMG) and SHATTERED it at ${sLbl} (0 DMG taken)!`);
        } else {
          state.hitFx = { row: stone.row, col: stone.col, text: `STOP -${defDmg}`, fxType: "counter", framesLeft: 46, maxFrames: 46 };
          pushLog(`${defender.name} stopped the incoming Tile Stone in its tracks with ${defCard.name}, dealing ${defDmg} DMG (${stone.hp}/${stone.maxHp} HP left, no push afterward)!`);
        }
      } else {
        state.hitFx = { row: defender.row, col: defender.col, text: "STOPPED!", fxType: "counter", framesLeft: 44, maxFrames: 44 };
        pushLog(`${defender.name} stopped the incoming Tile Stone in its tracks with ${defCard ? defCard.name : "PUSH"} (0 DMG taken, no push afterward)!`);
      }
      runFollow({ row: defender.row, col: defender.col });
      return;
    }

    if (outcome === "crush_mutual") {
      const defCard = opts.defCard || null;
      const defDmg = defCard ? calcCardDamage(defCard, defender, false) : 0;
      if (pa.slamDisplaceTo && !isMassiveAt(pa.slamDisplaceTo.row, pa.slamDisplaceTo.col, stone ? stone.id : null)) {
        defender.row = pa.slamDisplaceTo.row;
        defender.col = pa.slamDisplaceTo.col;
        if (stone && Number.isFinite(impactRow) && Number.isFinite(impactCol)) {
          stone.row = impactRow;
          stone.col = impactCol;
        }
      }
      applyDirectCrushDamageToUnit(attacker, defender, slamDmg, `pushed Tile Stone (${slamDmg} DMG)`);
      if (stone && defDmg > 0) {
        stone.hp = Math.max(0, stone.hp - defDmg);
        if (stone.hp <= 0) {
          state.objects = state.objects.filter((o) => o.id !== stone.id);
          pushLog(`${defender.name}'s ${defCard.name} (CRUSH) STILL shattered the Tile Stone for ${defDmg} DMG!`);
        } else {
          pushLog(`${defender.name}'s ${defCard.name} (CRUSH) STILL struck the Tile Stone for ${defDmg} DMG (${stone.hp}/${stone.maxHp} HP left)!`);
        }
      }
      runFollow({ row: defender.row, col: defender.col });
    }
  }

  function closeReactionOverlay() {
    state.pendingAttack = null;
    net.lastRenderedClashId = 0;
    reactOverlayEl.classList.remove("open");
    reactOverlayEl.setAttribute("aria-hidden", "true");
    refreshReachable();
    syncUI();
  }

  function resolveReactionSkip() {
    const pa = state.pendingAttack;
    if (!pa || !canControlSide(pa.defenderId)) return;
    if (isGuest()) {
      sendGuestAction("REACT_SKIP", {});
      return;
    }
    const attacker = getCombatUnitById(pa.attackerId);
    const defender = state.units[pa.defenderId];
    const atkCard = BATTLE_CARDS[pa.atkCardId];
    const isShot = !!pa.isShot;
    const isLunge = !!pa.isLunge;
    const fromSiege = !!pa.fromSiege;
    const teleportedFrom = pa.teleportedFrom ? { ...pa.teleportedFrom } : null;
    const savedPa = pa.isStoneSlam ? { ...pa } : null;
    closeReactionOverlay();
    if (savedPa) {
      finalizeTileStoneSlam(savedPa, "hit");
      return;
    }
    applyDamageHit(attacker, defender, atkCard, "attack", isShot, { isLunge, teleportedFrom, fromSiege });
  }

  function formatIncomingBannerHtml(attacker, defender, atkCard, isShot) {
    const pa = state.pendingAttack;
    const isSlam = Boolean(pa && pa.isStoneSlam);
    const atkDmg = isSlam ? pa.slamDmg : calcCardDamage(atkCard, attacker, isShot);
    const rangePen = isSlam ? { defBonus: 0, label: "" } : getShotRangePenalty(atkCard, attacker, defender, isShot);
    const badges = [];
    if (isSlam) {
      badges.push(`<span class="card-tag-pill tag-object">TILE STONE SLAM</span>`);
      badges.push(`<span class="card-tag-pill style-catch">CATCH</span>`);
    } else if (isShot) {
      badges.push(`<span class="card-tag-pill tag-shot">SHOT</span>`);
    } else if (atkCard.counterStyle) {
      badges.push(`<span class="card-tag-pill style-${atkCard.counterStyle.toLowerCase()}">${atkCard.counterStyle}</span>`);
    } else {
      badges.push(`<span class="card-tag-pill tag-melee">MELEE</span>`);
    }
    const huntedShot = Boolean(!isSlam && isShot && isTargetHunted(defender));
    if (!isSlam && isShot && atkCard.heavyShot) badges.push(`<span class="card-tag-pill tag-heavy">HEAVY</span>`);
    if (!isSlam && isShot && (atkCard.smartShot || huntedShot)) badges.push(`<span class="card-tag-pill tag-smart">SMART</span>`);
    if (!isSlam && (atkCard.homing || huntedShot)) badges.push(`<span class="card-tag-pill tag-homing">HOMING</span>`);
    if (huntedShot) badges.push(`<span class="card-tag-pill tag-hunt">HUNTED TARGET</span>`);
    if (!isSlam && atkCard.phasing) badges.push(`<span class="card-tag-pill tag-phasing">PHASING</span>`);
    if (rangePen.defBonus > 0) badges.push(`<span class="prb-badge pos">${rangePen.label}</span>`);
    return isSlam
      ? `
        <span>Incoming: <strong>${attacker.name}'s Pushed Tile Stone</strong> (${atkDmg} STR-capped DMG)</span>
        <span style="display:inline-flex;gap:5px;align-items:center;flex-wrap:wrap">${badges.join("")}</span>
      `
      : `
        <span>Incoming: <strong>${attacker.name}'s ${atkCard.name}</strong> (${atkDmg} ${atkCard.statLabel}-based DMG)</span>
        <span style="display:inline-flex;gap:5px;align-items:center;flex-wrap:wrap">${badges.join("")}</span>
      `;
  }

  function isPalmStoneBoardPickActive() {
    const pa = state.pendingAttack;
    return Boolean(pa && pa.phase === "palm_stone_choose" && pa.palmStonePick && isLocalPlayerSide(pa.defenderId));
  }

  function cancelPalmStoneBoardPick() {
    const pa = state.pendingAttack;
    if (!pa || pa.phase !== "palm_stone_choose") return;
    const ret = (pa.palmStonePick && pa.palmStonePick.returnPhase) || "choose";
    pa.palmStonePick = null;
    pa.phase = ret;
    state.touchPendingMove = null;
    renderPendingAttackModal();
    syncUI();
  }

  function handlePalmStoneBoardClick(hit) {
    const pa = state.pendingAttack;
    if (!isPalmStoneBoardPickActive()) return;
    state.touchPendingMove = null;
    if (!hit) {
      cancelPalmStoneBoardPick();
      return;
    }
    const pick = pa.palmStonePick;
    const defender = state.units[pa.defenderId];
    const plans = (pick.plans && pick.plans.length) ? pick.plans : getSolarPalmBlockPlans(pa, defender);
    const chosenPlan = plans.find((p) => p.stone && p.stone.row === hit.row && p.stone.col === hit.col);
    if (!chosenPlan) {
      cancelPalmStoneBoardPick();
      return;
    }
    pa.palmStonePick = null;
    startReactionClash("solar_palm", pick.handIdx, {
      ...pick.baseSpecial,
      reactMode: pick.reactMode,
      stoneId: chosenPlan.stoneId
    });
  }

  function renderPendingAttackModal() {
    const pa = state.pendingAttack;
    if (!pa) {
      reactOverlayEl.classList.remove("open");
      reactOverlayEl.setAttribute("aria-hidden", "true");
      return;
    }
    if (pa.phase === "palm_stone_choose" && isLocalPlayerSide(pa.defenderId)) {
      // Cut directly to the battlefield so the player selects highlighted stones & sees the blue cover space!
      reactOverlayEl.classList.remove("open");
      reactOverlayEl.setAttribute("aria-hidden", "true");
      hideEntityTooltip();
      hideCursorTooltip();
      hideMobileSpacePopup(false);
      syncUI();
      return;
    }
    reactOverlayEl.classList.add("open");
    reactOverlayEl.setAttribute("aria-hidden", "false");
    if (pa.phase === "clash" && pa.clash) {
      if (net.lastRenderedClashId !== pa.clash.clashId) {
        net.lastRenderedClashId = pa.clash.clashId;
        playSyncedClashAnimation(pa);
      }
      return;
    }
    if (pa.phase === "quick_draw_choose" && isLocalPlayerSide(pa.defenderId)) {
      renderReactionQuickDraw();
    } else if (pa.phase === "recall_choose" && isLocalPlayerSide(pa.defenderId)) {
      renderReactionRecall();
    } else {
      renderReactionChoose();
    }
  }

  function buildSolarPalmSpecialReactCards(pa, attacker, defender, opts = {}) {
    const out = [];
    const defCard = BATTLE_CARDS.solar_palm;
    const isShot = !!pa.isShot;
    const atkCard = BATTLE_CARDS[pa.atkCardId];
    const isCmd = Boolean(opts.isCommand);
    const copyKind = opts.copyKind || null;
    const cmdUsed = isCmd && isCommandUsed(defender, "solar_palm");
    const cmdCdLbl = isCmd ? commandCooldownLabel(defender, "solar_palm") : null;
    const cmdCtaUsed = cmdCdLbl === "USED LAST TURN" ? "Cooldown (Used Last Turn)" : "Used This Turn";
    const spendLbl = opts.spendLbl || (isCmd ? "COMMAND" : copyKind ? "VANISHES" : "DISCARDS");
    const extraPrefixPill = opts.prefixPillHtml || "";
    const cardBaseCls = isCmd
      ? (" card-command" + (cmdUsed ? " card-command-used" : ""))
      : (copyKind ? ` card-${copyKind}` : "");
    const badgeRow = isCmd
      ? `<div class="card-tags-row"><span class="card-tag-pill ${cmdUsed ? "tag-command-used" : "tag-command"}">${cmdUsed ? cmdCdLbl : "COMMAND"}</span></div>`
      : (copyKind ? `<div class="card-tags-row">${copyTagPillHtml(copyKind)}</div>` : "");

    const launchWithMode = (reactMode, plans) => {
      if (cmdUsed || !plans.length) return;
      const baseSpecial = opts.baseSpecialInfo ? { ...opts.baseSpecialInfo } : (isCmd ? { kind: "command", commandId: "solar_palm" } : { kind: "hand" });
      pa.palmStonePick = {
        reactMode,
        handIdx: opts.handIdx !== undefined ? opts.handIdx : null,
        baseSpecial,
        returnPhase: opts.returnPhase || "choose",
        plans
      };
      pa.phase = "palm_stone_choose";
      renderPendingAttackModal();
    };

    // 1. BLOCK (Pull Tile Stone into intercept tile — stays in own space!)
    const blockPlans = getSolarPalmBlockPlans(pa, defender);
    if (blockPlans.length > 0) {
      const calc = computeReactionPrb(attacker, atkCard, defender, defCard, isShot, copyKind, "palm_block");
      const prbClass = calc.prbMode ? "mystery" : (calc.prb > 0 ? "pos" : calc.prb < 0 ? "neg" : "neu");
      const reinfNote = !calc.prbMode && calc.tileBonus > 0 ? ` · <strong>${calc.tileBonusLabel}</strong>` : "";
      const rngNote = !calc.prbMode && calc.rangeBonus > 0 ? ` · <strong>${calc.rangeBonusLabel}</strong>` : "";
      const preview = blockPlans.length === 1
        ? `Pulls Stone <strong>${coordLabel(blockPlans[0].stone.row, blockPlans[0].stone.col)} → ${coordLabel(blockPlans[0].placeRow, blockPlans[0].placeCol)}</strong> (${blockPlans[0].stone.hp} HP, 0 overflow)${blockPlans[0].mode === "lunge" ? ` · Forces ${attacker.name} → <strong>${coordLabel(blockPlans[0].bounceRow, blockPlans[0].bounceCol)}</strong>` : ""}`
        : `Choose 1 of <strong>${blockPlans.length} Tile Stones</strong> to PULL into cover (0 overflow DMG)`;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "battle-card card-object" + cardBaseCls;
      btn.disabled = cmdUsed;
      btn.innerHTML = `
        <div class="card-tags-row">
          ${extraPrefixPill}
          <span class="card-tag-pill tag-class-memory">MEMORY</span>
          <span class="card-tag-pill tag-pull">PULL</span>
          <span class="card-tag-pill tag-block">BLOCK</span>
        </div>
        ${badgeRow}
        <span class="card-name">Solar Palm · Pull Cover</span>
        <span class="prb-badge ${prbClass}">${formatPrb(calc.prb, calc)}</span>
        <span class="card-desc">${prbRuleText(calc.prb, calc)}<br/>STR · ${preview}${reinfNote}${rngNote}</span>
        <span class="card-cta" style="color:#f5d0fe">${cmdUsed ? cmdCtaUsed : blockPlans.length > 1 ? `▶ PICK STONE TO PULL (${spendLbl})` : `▶ BLOCK W/ PULL (${spendLbl})`}</span>
      `;
      btn.addEventListener("click", () => launchWithMode("palm_block", blockPlans));
      out.push(btn);
    }

    return out;
  }

  function renderReactionPalmStoneChoose() {
    const pa = state.pendingAttack;
    if (!pa || !pa.palmStonePick) {
      if (pa) pa.phase = "choose";
      renderReactionChoose();
      return;
    }
    const pick = pa.palmStonePick;
    const attacker = getCombatUnitById(pa.attackerId);
    const defender = state.units[pa.defenderId];
    const atkCard = BATTLE_CARDS[pa.atkCardId];
    const isShot = !!pa.isShot;
    const plans = getSolarPalmBlockPlans(pa, defender);
    const calc = computeReactionPrb(attacker, atkCard, defender, BATTLE_CARDS.solar_palm, isShot, null, "palm_block");
    const prbClass = calc.prbMode ? "mystery" : (calc.prb > 0 ? "pos" : calc.prb < 0 ? "neg" : "neu");

    reactModalEl.className = "deck-modal react-modal " + (defender.id === "p1" ? "def-p1" : "def-p2");
    document.getElementById("react-title").textContent = `${defender.name} — Solar Palm BLOCK: Choose Tile Stone`;
    document.getElementById("react-sub").textContent = "Select which Tile Stone to PULL between you and the attacker to absorb the hit.";

    const body = document.getElementById("react-body");
    body.innerHTML = "";

    const incoming = document.createElement("div");
    incoming.className = "react-incoming";
    incoming.innerHTML = formatIncomingBannerHtml(attacker, defender, atkCard, isShot);
    body.appendChild(incoming);

    const grid = document.createElement("div");
    grid.className = "deck-cards";
    plans.forEach((plan) => {
      const st = plan.stone;
      const fromLbl = coordLabel(st.row, st.col);
      const mimicLbl = (TILE_META[st.mimicTile || "concrete"] && TILE_META[st.mimicTile || "concrete"].label) || "Concrete Tile";
      const intang = isObjectIntangible(st);
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "battle-card card-object";
      btn.innerHTML = `
        <div class="card-tags-row">
          <span class="card-tag-pill tag-pull">PULL · BLOCK</span>
          <span class="card-tag-pill ${intang ? "tag-intangible" : "tag-massive"}">${intang ? "INTANGIBLE" : "MASSIVE"}</span>
        </div>
        <span class="card-name">Tile Stone (${fromLbl})</span>
        <span class="prb-badge ${prbClass}">${formatPrb(calc.prb, calc)}</span>
        <span class="card-desc">Pull <strong>${fromLbl} → ${coordLabel(plan.placeRow, plan.placeCol)}</strong> (${st.hp}/${st.maxHp} HP · ${mimicLbl})${plan.mode === "lunge" ? ` · Forces ${attacker.name} → <strong>${coordLabel(plan.bounceRow, plan.bounceCol)}</strong>` : ""}</span>
        <span class="card-cta">▶ PULL ${fromLbl} TO BLOCK</span>
      `;
      btn.addEventListener("click", () => {
        const chosen = pa.palmStonePick;
        pa.palmStonePick = null;
        startReactionClash("solar_palm", chosen.handIdx, {
          ...chosen.baseSpecial,
          reactMode: chosen.reactMode,
          stoneId: plan.stoneId
        });
      });
      grid.appendChild(btn);
    });
    body.appendChild(grid);

    const foot = document.createElement("div");
    foot.className = "react-footer";
    const backBtn = document.createElement("button");
    backBtn.type = "button";
    backBtn.className = "qd-back-btn";
    backBtn.textContent = "← Back to Reactions";
    backBtn.addEventListener("click", () => {
      const ret = (pa.palmStonePick && pa.palmStonePick.returnPhase) || "choose";
      pa.palmStonePick = null;
      pa.phase = ret;
      renderPendingAttackModal();
    });
    foot.appendChild(backBtn);
    body.appendChild(foot);
  }

  function renderReactionChoose() {
    const pa = state.pendingAttack;
    if (!pa) return;
    const attacker = getCombatUnitById(pa.attackerId);
    const defender = state.units[pa.defenderId];
    const atkCard = BATTLE_CARDS[pa.atkCardId];
    const isShot = !!pa.isShot;
    const atkDmg = pa.isStoneSlam ? pa.slamDmg : calcCardDamage(atkCard, attacker, isShot);

    reactModalEl.className = "deck-modal react-modal " + (defender.id === "p1" ? "def-p1" : "def-p2");
    if (!isLocalPlayerSide(pa.defenderId)) {
      document.getElementById("react-title").textContent = `${defender.name} — Reacting…`;
      document.getElementById("react-sub").textContent = pa.isStoneSlam
        ? `${attacker.name} pushed a Tile Stone at ${defender.name} (${atkDmg} STR-capped DMG)`
        : `${attacker.name} attacked with ${atkCard.name} (${atkDmg} ${atkCard.statLabel}-based DMG)`;
      const body = document.getElementById("react-body");
      body.innerHTML = `
        <div class="react-incoming">${formatIncomingBannerHtml(attacker, defender, atkCard, isShot)}</div>
        <div class="react-wait-box">Waiting for <strong>${defender.name}</strong> to choose a reaction…</div>
      `;
      return;
    }
    document.getElementById("react-title").textContent = `${defender.name} — React!`;
    const defTileBonuses = [];
    if (isOnTileType(defender, "mist")) defTileBonuses.push("Fog Space: +2 DODGE PRB");
    if (isOnTileType(defender, "metal")) defTileBonuses.push("Reinforced: +2 BLOCK PRB");
    if (isOnTileType(defender, "training_mat")) defTileBonuses.push("Training Mat: +2 COUNTER PRB");
    if (isOnTileType(defender, "void")) defTileBonuses.push("Void Space: Actions Locked");
    if (pa.pulledFrom) defTileBonuses.push(`Pulled from ${coordLabel(pa.pulledFrom.row, pa.pulledFrom.col)}: Counter can return free!`);
    document.getElementById("react-sub").textContent =
      `COUNTER uses TAC ${effectiveStat(defender, "tac")} · DODGE uses MBL ${effectiveStat(defender, "mbl")} · BLOCK uses STR ${effectiveStat(defender, "tgh")}`
      + (defTileBonuses.length ? ` · ${defTileBonuses.join(" · ")}` : "");

    const body = document.getElementById("react-body");
    body.innerHTML = "";

    const incoming = document.createElement("div");
    incoming.className = "react-incoming";
    incoming.innerHTML = formatIncomingBannerHtml(attacker, defender, atkCard, isShot);
    body.appendChild(incoming);

    const grid = document.createElement("div");
    grid.className = "deck-cards actions-divided";
    if (isOnTileType(defender, "void")) {
      const voidMsg = document.createElement("div");
      voidMsg.className = "empty-pile-msg";
      voidMsg.textContent = `${defender.name} is standing on a Void Space — cannot perform reactions! Only moving and downloading are allowed on Void Spaces.`;
      grid.appendChild(voidMsg);
    } else {
      const buildStandardReactCard = (defCardId, defCard, opts = {}) => {
        const copyKind = opts.copyKind || null;
        const isCmd = Boolean(opts.isCommand);
        const cmdUsed = isCmd && isCommandUsed(defender, defCardId);
        const cmdCdLbl = isCmd ? commandCooldownLabel(defender, defCardId) : null;
        const cmdCtaUsed = cmdCdLbl === "USED LAST TURN" ? "Cooldown (Used Last Turn)" : "Used This Turn";
        const effReactKind = getEffectiveReactionKind(defCard, pa, copyKind, defCardId === "solar_palm" ? "counter" : null);
        const usableVsAtk = isReactionCardUsableAgainstAttack(defCard, pa, copyKind, defCardId === "solar_palm" ? "counter" : null);
        const calc = computeReactionPrb(attacker, atkCard, defender, defCard, isShot, copyKind, defCardId === "solar_palm" ? "counter" : null);
        const prbClass = calc.prbMode ? "mystery" : (calc.prb > 0 ? "pos" : calc.prb < 0 ? "neg" : "neu");

        let cardExtraCls = isCmd
          ? (" card-command" + (cmdUsed ? " card-command-used" : ""))
          : (copyKind ? ` card-${copyKind}` : "");
        let detailLine = "";
        const spendLbl = isCmd ? "COMMAND" : copyKind ? "VANISHES" : "DISCARDS";
        let ctaText = cmdUsed ? cmdCtaUsed : `▶ REACT (${spendLbl})`;

        if (effReactKind === "COUNTER") {
          const isDeflectShot = isShot && defCard.deflect;
          const isHeavyShot = Boolean(isDeflectShot && atkCard.heavyShot);
          const isStoneStop = Boolean(pa.isStoneSlam && defCard.canPush);
          const defDmg = isDeflectShot ? (isHeavyShot ? 0 : atkDmg) : calcCardDamage(defCard, defender, false);
          const advText = !calc.prbMode ? (calc.styleAdv > 0 ? " (+2)" : calc.styleAdv < 0 ? " (-2)" : "") : "";
          const heavyNote = !calc.prbMode && calc.heavyPenalty < 0 ? ` · <strong>${calc.heavyPenaltyLabel}</strong>` : "";
          const matNote = !calc.prbMode && calc.tileBonus > 0 ? ` · <strong>${calc.tileBonusLabel}</strong>` : "";
          const rngNote = !calc.prbMode && calc.rangeBonus > 0 ? ` · <strong>${calc.rangeBonusLabel}</strong>` : "";
          const stunNote = (!pa.isStoneSlam && !isHeavyShot && defCard.counterStun) ? ` · <strong>STUNS</strong>` : "";
          const dmgPart = isDeflectShot
            ? (isHeavyShot
                ? `Neutralizes HEAVY Shot (<strong>0 return DMG</strong>) · <strong>Not consumed!</strong>`
                : `Returns <strong>${defDmg} Shot DMG</strong> · <strong>Not consumed!</strong>`)
            : isStoneStop
              ? (defCard.id === "solar_palm"
                  ? `Stops stone in its tracks (0 DMG; no push afterward)`
                  : `Stops stone &amp; deals <strong>${defDmg} ${defCard.statLabel}-based DMG</strong> to it (no push afterward)`)
              : `<strong>${defDmg} ${defCard.statLabel}-based DMG</strong>`;
          detailLine = usableVsAtk
            ? `${prbRuleText(calc.prb, calc)}<br/>${isDeflectShot ? "DEFLECT" : isStoneStop ? "STOP STONE" : "COUNTER"} · ${dmgPart}${advText}${heavyNote}${stunNote}${matNote}${rngNote}`
            : pa.isStoneSlam
              ? `Cannot counter an incoming Tile Stone — only <strong>PUSH</strong> reactions (Solar Palm, Vulcan Sledge) can stop it.`
              : `Cannot counter a distant SHOT without the <strong>DEFLECT</strong> tag (must share same space).`;
          ctaText = cmdUsed
            ? cmdCtaUsed
            : !usableVsAtk
              ? (pa.isStoneSlam ? "Needs PUSH to Stop Stone" : "Needs DEFLECT or Same Space")
              : isDeflectShot
                ? (isCmd ? "▶ DEFLECT (KEEPS CMD)" : "▶ DEFLECT (KEEPS CARD)")
                : isStoneStop
                  ? `▶ STOP STONE (${spendLbl})`
                  : `▶ COUNTER (${spendLbl})`;
        } else if (effReactKind === "DODGE") {
          cardExtraCls += " card-dodge";
          const fogNote = !calc.prbMode && calc.tileBonus > 0 ? ` · <strong>${calc.tileBonusLabel}</strong>` : "";
          const rngNote = !calc.prbMode && calc.rangeBonus > 0 ? ` · <strong>${calc.rangeBonusLabel}</strong>` : "";
          const dodgeDesc = defCard.stationaryDodge
            ? `MBL · Stationary DODGE (grants Demon Time until next turn on success!)`
            : `MBL · Evade &amp; move 1 cardinal`;
          detailLine = `${prbRuleText(calc.prb, calc)}<br/>${dodgeDesc}${fogNote}${rngNote}`;
          ctaText = cmdUsed ? cmdCtaUsed : `▶ DODGE (${spendLbl})`;
        } else if (effReactKind === "BLOCK") {
          if (defCard.id === "tile_stone") {
            cardExtraCls += " card-object";
            const plan = getTileStoneReactionPlan(pa, defender);
            const reinfNote = !calc.prbMode && calc.tileBonus > 0 ? ` · <strong>${calc.tileBonusLabel}</strong>` : "";
            const rngNote = !calc.prbMode && calc.rangeBonus > 0 ? ` · <strong>${calc.rangeBonusLabel}</strong>` : "";
            if (!plan.usable) {
              detailLine = `<strong>${plan.reason}</strong><br/>Tile Stone can only block SHOTs or 2px LUNGES with space between you and the attacker.`;
              ctaText = plan.reason;
            } else {
              const targetOnMetal = tileAt(plan.placeRow, plan.placeCol) === "metal";
              const stHp = calcTileStoneHp(defender, targetOnMetal);
              const stDmg = atkCard.id === "solar_palm" ? 0 : atkDmg;
              const remHp = Math.max(0, stHp - stDmg);
              const placeLbl = coordLabel(plan.placeRow, plan.placeCol);
              const bounceNote = plan.mode === "lunge" ? ` · Forces ${attacker.name} → <strong>${coordLabel(plan.bounceRow, plan.bounceCol)}</strong>` : "";
              detailLine = `${prbRuleText(calc.prb, calc)}<br/>STR · Drops <strong>${stHp} HP</strong> Stone at <strong>${placeLbl}</strong> (${remHp > 0 ? remHp + " HP left" : "shatters"}, 0 overflow)${bounceNote}${reinfNote}${rngNote}`;
              ctaText = cmdUsed ? cmdCtaUsed : `▶ BLOCK W/ STONE (${spendLbl})`;
            }
          } else {
            cardExtraCls += " card-block";
            const blk = calcReactionBlockPower(defCard, defender, atkDmg);
            const chip = Math.max(0, atkDmg - blk);
            const reinfNote = !calc.prbMode && calc.tileBonus > 0 ? ` · <strong>${calc.tileBonusLabel}</strong>` : "";
            const rngNote = !calc.prbMode && calc.rangeBonus > 0 ? ` · <strong>${calc.rangeBonusLabel}</strong>` : "";
            const copyNote = defCard.blockCopyKind && !isDerivedTempCopy(copyKind) ? ` · Gains <strong>${copyKindLabel(defCard.blockCopyKind)}</strong> copy` : "";
            const keepNote = defCard.keepOnBlockReaction ? ` · <strong>Not consumed!</strong>` : "";
            const blkDesc = defCard.halfDamageBlock
              ? `Halves DMG — blocks <strong>${blk}</strong> (${chip} chip)`
              : `Blocks <strong>${blk}</strong> DMG (${chip > 0 ? chip + " chip" : "0 chip"})`;
            detailLine = `${prbRuleText(calc.prb, calc)}<br/>STR · ${blkDesc}${keepNote}${copyNote}${reinfNote}${rngNote}`;
            ctaText = cmdUsed
              ? cmdCtaUsed
              : defCard.keepOnBlockReaction
                ? (isCmd ? "▶ BLOCK (KEEPS CMD)" : "▶ BLOCK (KEEPS CARD)")
                : `▶ BLOCK (${spendLbl})`;
          }
        } else {
          detailLine = `Cannot react to this attack (${copyKind ? copyKindLabel(copyKind) + " copy" : "unavailable"}).`;
          ctaText = "Cannot React";
        }

        const badgeRow = isCmd
          ? `<div class="card-tags-row"><span class="card-tag-pill ${cmdUsed ? "tag-command-used" : "tag-command"}">${cmdUsed ? cmdCdLbl : "COMMAND"}</span></div>`
          : (copyKind ? `<div class="card-tags-row">${copyTagPillHtml(copyKind)}</div>` : "");

        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "battle-card" + cardExtraCls;
        btn.dataset.reactCardId = defCardId;
        btn.disabled = !usableVsAtk || cmdUsed;
        btn.innerHTML = `
          ${cardTagsHtml(defCard, copyKind)}
          ${badgeRow}
          <span class="card-name">${defCard.name}</span>
          <span class="prb-badge ${prbClass}">${formatPrb(calc.prb, calc)}</span>
          <span class="card-desc">${detailLine}</span>
          <span class="card-cta">${ctaText}</span>
        `;
        btn.addEventListener("click", () => {
          if (!usableVsAtk || cmdUsed) return;
          if (isCmd) startReactionClash(defCardId, null, { kind: "command", commandId: defCardId });
          else startReactionClash(defCardId, opts.handIdx);
        });
        return btn;
      };

      const reactCmdIds = getUnitCommands(defender).filter((cid) => BATTLE_CARDS[cid] && Boolean(BATTLE_CARDS[cid].reactionKind));
      if (reactCmdIds.length > 0) {
        const cmdSec = document.createElement("div");
        cmdSec.className = "actions-group";
        const cmdHead = document.createElement("div");
        cmdHead.className = "actions-group-head commands-head";
        cmdHead.innerHTML = `<span>Commands (${getUnitClass(defender).name})</span><span class="actions-group-sub">Permanent · Locks next turn on use · Never Discarded</span>`;
        cmdSec.appendChild(cmdHead);
        const cmdGrid = document.createElement("div");
        cmdGrid.className = "actions-subgrid";
        reactCmdIds.forEach((cid) => {
          const defCard = BATTLE_CARDS[cid];
          const cmdUsed = isCommandUsed(defender, cid);
          const cdLbl = commandCooldownLabel(defender, cid);
          const cmdBadgeHtml = `<div class="card-tags-row"><span class="card-tag-pill ${cmdUsed ? "tag-command-used" : "tag-command"}">${cmdUsed ? cdLbl : "COMMAND"}</span></div>`;
          const usedCls = " card-command" + (cmdUsed ? " card-command-used" : "");

          if (defCard.kind === "utility") {
            const deckReacts = getEligibleDeckReactionGroups(defender, true);
            const totalAvail = deckReacts.reduce((sum, g) => sum + g.count, 0);
            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = "battle-card card-utility" + usedCls;
            btn.disabled = cmdUsed || totalAvail === 0;
            btn.innerHTML = `
              ${cardTagsHtml(defCard)}
              ${cmdBadgeHtml}
              <span class="card-name">${defCard.name}</span>
              <span class="prb-badge util">DECK REACT</span>
              <span class="card-desc">Instantly react with any Reaction card still in your Deck (${totalAvail} left).</span>
              <span class="card-cta" style="color:#e9d5ff">${cmdUsed ? (cdLbl === "USED LAST TURN" ? "Cooldown (Used Last Turn)" : "Used This Turn") : totalAvail > 0 ? "▶ PICK FROM DECK (CMD)" : "No Reactions in Deck"}</span>
            `;
            btn.addEventListener("click", () => {
              if (cmdUsed || totalAvail === 0) return;
              pa.phase = "quick_draw_choose";
              pa.quickDrawHandIndex = null;
              pa.quickDrawCommandId = cid;
              pa.quickDrawFromRecall = null;
              pa.recallFromQuickDraw = null;
              renderReactionQuickDraw();
            });
            cmdGrid.appendChild(btn);
            return;
          }

          if (defCard.id === "emergency_recall") {
            const discReacts = getEligibleDiscardReactionGroups(defender, true);
            const totalAvail = discReacts.reduce((sum, g) => sum + g.count, 0);
            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = "battle-card card-retrieval" + usedCls;
            btn.disabled = cmdUsed || totalAvail === 0;
            btn.innerHTML = `
              ${cardTagsHtml(defCard)}
              ${cmdBadgeHtml}
              <span class="card-name">${defCard.name}</span>
              <span class="prb-badge retr">DISCARD REACT</span>
              <span class="card-desc">Instantly react with a non-Retrieval Reaction card from Discard (${totalAvail} left).</span>
              <span class="card-cta" style="color:#99f6e4">${cmdUsed ? (cdLbl === "USED LAST TURN" ? "Cooldown (Used Last Turn)" : "Used This Turn") : totalAvail > 0 ? "▶ PICK FROM DISCARD (CMD)" : "No Reactions in Discard"}</span>
            `;
            btn.addEventListener("click", () => {
              if (cmdUsed || totalAvail === 0) return;
              pa.phase = "recall_choose";
              pa.recallHandIndex = null;
              pa.recallCommandId = cid;
              pa.recallFromQuickDraw = null;
              pa.quickDrawFromRecall = null;
              renderReactionRecall();
            });
            cmdGrid.appendChild(btn);
            return;
          }

          if (cid === "solar_palm") {
            const extraCards = buildSolarPalmSpecialReactCards(pa, attacker, defender, { isCommand: true, returnPhase: "choose" });
            const canCtr = isReactionCardUsableAgainstAttack(BATTLE_CARDS.solar_palm, pa, null, "counter");
            if (canCtr || extraCards.length === 0) {
              cmdGrid.appendChild(buildStandardReactCard(cid, BATTLE_CARDS[cid], { isCommand: true }));
            }
            extraCards.forEach((el) => cmdGrid.appendChild(el));
          } else {
            cmdGrid.appendChild(buildStandardReactCard(cid, BATTLE_CARDS[cid], { isCommand: true }));
          }
        });
        cmdSec.appendChild(cmdGrid);
        grid.appendChild(cmdSec);
      }

      const handSec = document.createElement("div");
      handSec.className = "actions-group";
      const handHead = document.createElement("div");
      handHead.className = "actions-group-head";
      handHead.innerHTML = `<span>Cards in Hand (${defender.hand.length}/${HAND_MAX_SIZE})</span><span class="actions-group-sub">Used cards go to Discard</span>`;
      handSec.appendChild(handHead);

      const reactHandEntries = defender.hand
        .map((entry, handIdx) => {
          const defCardId = handCardId(entry);
          const copyKind = handCopyKind(entry);
          return { defCardId, copyKind, handIdx, defCard: BATTLE_CARDS[defCardId] };
        })
        .filter((e) => e.defCard && Boolean(e.defCard.reactionKind) && e.copyKind !== "shot_only");

      if (reactHandEntries.length === 0) {
        const emptyMsg = document.createElement("div");
        emptyMsg.className = "empty-pile-msg";
        emptyMsg.textContent = defender.hand.length === 0
          ? `${defender.name}'s Hand is empty (0/${HAND_MAX_SIZE}).`
          : `${defender.name} has no Reaction cards in Hand.`;
        handSec.appendChild(emptyMsg);
      } else {
        const handGrid = document.createElement("div");
        handGrid.className = "actions-subgrid";
        reactHandEntries.forEach(({ defCardId, copyKind, handIdx, defCard }) => {
          if (defCard.kind === "utility") {
            const deckReacts = getEligibleDeckReactionGroups(defender, true);
            const totalAvail = deckReacts.reduce((sum, g) => sum + g.count, 0);
            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = "battle-card card-utility" + (copyKind ? ` card-${copyKind}` : "");
            btn.disabled = totalAvail === 0;
            btn.innerHTML = `
              ${cardTagsHtml(defCard)}
              ${copyKind ? `<div class="card-tags-row">${copyTagPillHtml(copyKind)}</div>` : ""}
              <span class="card-name">${defCard.name}</span>
              <span class="prb-badge util">DECK REACT</span>
              <span class="card-desc">Sacrifice to instantly react with any Reaction card still in your Deck (${totalAvail} left).</span>
              <span class="card-cta" style="color:#e9d5ff">${totalAvail > 0 ? "▶ PICK FROM DECK" : "No Reactions in Deck"}</span>
            `;
            btn.addEventListener("click", () => {
              pa.phase = "quick_draw_choose";
              pa.quickDrawHandIndex = handIdx;
              pa.quickDrawCommandId = null;
              pa.quickDrawFromRecall = null;
              pa.recallFromQuickDraw = null;
              renderReactionQuickDraw();
            });
            handGrid.appendChild(btn);
            return;
          }

          if (defCard.id === "emergency_recall") {
            const discReacts = getEligibleDiscardReactionGroups(defender, true);
            const totalAvail = discReacts.reduce((sum, g) => sum + g.count, 0);
            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = "battle-card card-retrieval" + (copyKind ? ` card-${copyKind}` : "");
            btn.disabled = totalAvail === 0;
            btn.innerHTML = `
              ${cardTagsHtml(defCard)}
              ${copyKind ? `<div class="card-tags-row">${copyTagPillHtml(copyKind)}</div>` : ""}
              <span class="card-name">${defCard.name}</span>
              <span class="prb-badge retr">DISCARD REACT</span>
              <span class="card-desc">Sacrifice to instantly react with a non-Retrieval Reaction card from Discard (${totalAvail} left).</span>
              <span class="card-cta" style="color:#99f6e4">${totalAvail > 0 ? "▶ PICK FROM DISCARD" : "No Reactions in Discard"}</span>
            `;
            btn.addEventListener("click", () => {
              pa.phase = "recall_choose";
              pa.recallHandIndex = handIdx;
              pa.recallCommandId = null;
              pa.recallFromQuickDraw = null;
              pa.quickDrawFromRecall = null;
              renderReactionRecall();
            });
            handGrid.appendChild(btn);
            return;
          }

          if (defCardId === "solar_palm") {
            const extraCards = buildSolarPalmSpecialReactCards(pa, attacker, defender, { copyKind, handIdx, returnPhase: "choose" });
            const canCtr = isReactionCardUsableAgainstAttack(defCard, pa, copyKind, "counter");
            if (canCtr || extraCards.length === 0) {
              handGrid.appendChild(buildStandardReactCard(defCardId, defCard, { copyKind, handIdx }));
            }
            extraCards.forEach((el) => handGrid.appendChild(el));
            return;
          }
          handGrid.appendChild(buildStandardReactCard(defCardId, defCard, { copyKind, handIdx }));
        });
        handSec.appendChild(handGrid);
      }
      grid.appendChild(handSec);
    }
    body.appendChild(grid);

    const foot = document.createElement("div");
    foot.className = "react-footer";
    const skipBtn = document.createElement("button");
    skipBtn.type = "button";
    const effDef = effectiveDefenseBuff(defender);
    if (defender.demonTime && !isOnTileType(defender, "void")) {
      const dtCalc = computeReactionPrb(attacker, atkCard, defender, BATTLE_CARDS.demon_time, isShot);
      skipBtn.className = "take-hit-btn demon-time";
      skipBtn.textContent = `⚡ DODGE WITH DEMON TIME (${formatPrb(dtCalc.prb, dtCalc)} · Free Ultra Instinct)`;
      skipBtn.addEventListener("click", () => startReactionClash("demon_time", null, { kind: "demon_time_buff" }));
    } else if (effDef > 0 && !atkCard.phasing) {
      const remChip = (atkCard.shatterBarrierFullDmg && atkDmg > effDef) ? atkDmg : Math.max(0, atkDmg - effDef);
      skipBtn.className = "take-hit-btn braced";
      skipBtn.textContent = (atkCard.shatterBarrierFullDmg && atkDmg > effDef)
        ? `Take Hit (${atkCard.name} shatters ${effDef} DEF → -${atkDmg} HP!)`
        : remChip > 0
          ? `Guard with Barrier (${effDef} DEF → -${remChip} chip)`
          : `Guard with Barrier (${effDef} DEF → 0 DMG!)`;
      skipBtn.addEventListener("click", resolveReactionSkip);
    } else {
      skipBtn.className = "take-hit-btn";
      skipBtn.textContent = (effDef > 0 && atkCard.phasing)
        ? `Take Hit (-${atkDmg} HP, PHASING ignores Barrier!)`
        : `Take Hit (-${atkDmg} HP, No Reaction)`;
      skipBtn.addEventListener("click", resolveReactionSkip);
    }
    foot.appendChild(skipBtn);
    body.appendChild(foot);

    // Tutorial Reaction Spotlight & Locks (Parts 13-16)
    const tutLock = (pa.defenderId === "p1") ? tutReactionLockMode() : null;
    if (tutLock) {
      const cards = Array.from(body.querySelectorAll(".battle-card"));
      const takeBtn = body.querySelector(".take-hit-btn");
      if (tutLock === "all") {
        cards.forEach((b) => { b.disabled = true; b.classList.add("tut-react-locked"); });
        if (takeBtn) { takeBtn.disabled = true; takeBtn.classList.add("tut-react-locked"); }
        if (tutPart() === 15) {
          body.querySelectorAll(".prb-badge").forEach((el) => el.classList.add("tut-prb-highlight"));
        }
      } else if (tutLock === "only_brace") {
        cards.forEach((b) => {
          if (b.dataset.reactCardId === "brace_for_impact") {
            b.disabled = false;
            b.classList.add("tut-highlight");
          } else {
            b.disabled = true;
            b.classList.add("tut-react-locked");
          }
        });
        if (takeBtn) {
          takeBtn.disabled = true;
          takeBtn.classList.add("tut-highlight");
        }
      }
    }
  }

  function getEligibleDiscardReactionGroups(defender, allowQuickDraw = false) {
    const pa = state.pendingAttack;
    const hasBasicDeckReacts = getDeckCardGroups(defender, (cid) => {
      const c = BATTLE_CARDS[cid];
      return isReactionCardUsableAgainstAttack(c, pa);
    }).length > 0;
    return getDiscardCardGroups(defender, (cid) => {
      const c = BATTLE_CARDS[cid];
      if (!c || c.isRetrieval) return false;
      if (isReactionCardUsableAgainstAttack(c, pa)) return true;
      if (allowQuickDraw && c.kind === "utility" && hasBasicDeckReacts) return true;
      return false;
    });
  }

  function getEligibleDeckReactionGroups(defender, allowRecall = false) {
    const pa = state.pendingAttack;
    const hasBasicDiscardReacts = getEligibleDiscardReactionGroups(defender, false).length > 0;
    return getDeckCardGroups(defender, (cid) => {
      const c = BATTLE_CARDS[cid];
      if (!c) return false;
      if (isReactionCardUsableAgainstAttack(c, pa)) return true;
      if (allowRecall && c.id === "emergency_recall" && hasBasicDiscardReacts) return true;
      return false;
    });
  }

  function renderReactionQuickDraw() {
    const pa = state.pendingAttack;
    if (!pa) return;
    const attacker = getCombatUnitById(pa.attackerId);
    const defender = state.units[pa.defenderId];
    const atkCard = BATTLE_CARDS[pa.atkCardId];
    const isShot = !!pa.isShot;
    const atkDmg = pa.isStoneSlam ? pa.slamDmg : calcCardDamage(atkCard, attacker, isShot);
    const fromRecall = pa.quickDrawFromRecall || null;

    document.getElementById("react-title").textContent = fromRecall
      ? `${defender.name} — Recall → Quick Draw Reaction`
      : `${defender.name} — Quick Draw Reaction`;
    document.getElementById("react-sub").textContent = fromRecall
      ? `Pick a Reaction card from your Deck to react immediately via Emergency Recall → Quick Draw.`
      : `Sacrifice Quick Draw to instantly react with any Reaction card still in your Deck (both go to Discard).`;

    const body = document.getElementById("react-body");
    body.innerHTML = "";

    const incoming = document.createElement("div");
    incoming.className = "react-incoming";
    incoming.innerHTML = formatIncomingBannerHtml(attacker, defender, atkCard, isShot);
    body.appendChild(incoming);

    const grid = document.createElement("div");
    grid.className = "deck-cards";
    const groups = getEligibleDeckReactionGroups(defender, !fromRecall);

    if (groups.length === 0) {
      const emptyMsg = document.createElement("div");
      emptyMsg.className = "empty-pile-msg";
      emptyMsg.textContent = "No Reaction cards remaining in Deck.";
      grid.appendChild(emptyMsg);
    } else {
      groups.forEach((grp) => {
        const defCard = BATTLE_CARDS[grp.cardId];
        if (defCard.id === "emergency_recall") {
          const discReacts = getEligibleDiscardReactionGroups(defender, false);
          const totalDisc = discReacts.reduce((sum, g) => sum + g.count, 0);
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = "battle-card card-retrieval";
          btn.disabled = totalDisc === 0;
          btn.innerHTML = `
            <div class="card-tags-row">
              <span class="card-tag-pill tag-utility">DECK ×${grp.count}</span>
              <span class="card-tag-pill tag-retrieval">RETRIEVAL</span>
            </div>
            <span class="card-name">${defCard.name}</span>
            <span class="prb-badge retr">DISCARD REACT</span>
            <span class="card-desc">Sacrifice Quick Draw &amp; Emergency Recall to react with a non-Retrieval card from Discard (${totalDisc} left).</span>
            <span class="card-cta" style="color:#99f6e4">${totalDisc > 0 ? "▶ PICK FROM DISCARD (QD)" : "No Reactions in Discard"}</span>
          `;
          btn.addEventListener("click", () => {
            pa.phase = "recall_choose";
            pa.recallFromQuickDraw = { quickDrawHandIdx: pa.quickDrawHandIndex, quickDrawCommandId: pa.quickDrawCommandId || null, deckIdx: grp.pickDeckIdx };
            pa.recallHandIndex = null;
            pa.recallCommandId = null;
            renderReactionRecall();
          });
          grid.appendChild(btn);
          return;
        }

        if (defCard.id === "solar_palm") {
          const baseSp = fromRecall
            ? { kind: "recall_qd", recallHandIdx: fromRecall.recallHandIdx, recallCommandId: fromRecall.recallCommandId || null, discardIdx: fromRecall.discardIdx, deckIdx: grp.pickDeckIdx }
            : { kind: "quick_draw", quickDrawHandIdx: pa.quickDrawHandIndex, quickDrawCommandId: pa.quickDrawCommandId || null, deckIdx: grp.pickDeckIdx };
          const spCards = buildSolarPalmSpecialReactCards(pa, attacker, defender, {
            spendLbl: "QUICK DRAW",
            prefixPillHtml: `<span class="card-tag-pill tag-utility">DECK ×${grp.count}</span>`,
            baseSpecialInfo: baseSp,
            returnPhase: "quick_draw_choose"
          });
          const canCtr = isReactionCardUsableAgainstAttack(defCard, pa, null, "counter");
          spCards.forEach((el) => grid.appendChild(el));
          if (!canCtr) return;
        }

        const effReactKind = getEffectiveReactionKind(defCard, pa, null, defCard.id === "solar_palm" ? "counter" : null);
        const calc = computeReactionPrb(attacker, atkCard, defender, defCard, isShot, null, defCard.id === "solar_palm" ? "counter" : null);
        const prbClass = calc.prbMode ? "mystery" : (calc.prb > 0 ? "pos" : calc.prb < 0 ? "neg" : "neu");

        let cardExtraCls = "";
        let detailLine = "";
        let ctaText = "▶ REACT (FROM DECK)";

        if (effReactKind === "COUNTER") {
          const isDeflectShot = isShot && defCard.deflect;
          const isHeavyShot = Boolean(isDeflectShot && atkCard.heavyShot);
          const isStoneStop = Boolean(pa.isStoneSlam && defCard.canPush);
          const defDmg = isDeflectShot ? (isHeavyShot ? 0 : atkDmg) : calcCardDamage(defCard, defender, false);
          const advText = !calc.prbMode ? (calc.styleAdv > 0 ? " (+2)" : calc.styleAdv < 0 ? " (-2)" : "") : "";
          const heavyNote = !calc.prbMode && calc.heavyPenalty < 0 ? ` · <strong>${calc.heavyPenaltyLabel}</strong>` : "";
          const matNote = !calc.prbMode && calc.tileBonus > 0 ? ` · <strong>${calc.tileBonusLabel}</strong>` : "";
          const rngNote = !calc.prbMode && calc.rangeBonus > 0 ? ` · <strong>${calc.rangeBonusLabel}</strong>` : "";
          const stunNote = (!pa.isStoneSlam && !isHeavyShot && defCard.counterStun) ? ` · <strong>STUNS</strong>` : "";
          const dmgPart = isDeflectShot
            ? (isHeavyShot
                ? `Neutralizes HEAVY Shot (<strong>0 return DMG</strong>) · <strong>Not consumed!</strong>`
                : `Returns <strong>${defDmg} Shot DMG</strong> · <strong>Not consumed!</strong>`)
            : isStoneStop
              ? (defCard.id === "solar_palm"
                  ? `Stops stone in its tracks (0 DMG; no push afterward)`
                  : `Stops stone &amp; deals <strong>${defDmg} ${defCard.statLabel}-based DMG</strong> to it (no push afterward)`)
              : `<strong>${defDmg} ${defCard.statLabel}-based DMG</strong>`;
          detailLine = `${prbRuleText(calc.prb, calc)}<br/>${isDeflectShot ? "DEFLECT" : isStoneStop ? "STOP STONE" : "COUNTER"} · ${dmgPart}${advText}${heavyNote}${stunNote}${matNote}${rngNote}`;
          ctaText = isDeflectShot ? "▶ DEFLECT (QUICK DRAW)" : isStoneStop ? "▶ STOP STONE (QUICK DRAW)" : "▶ COUNTER (QUICK DRAW)";
        } else if (effReactKind === "DODGE") {
          cardExtraCls = " card-dodge";
          const fogNote = !calc.prbMode && calc.tileBonus > 0 ? ` · <strong>${calc.tileBonusLabel}</strong>` : "";
          const rngNote = !calc.prbMode && calc.rangeBonus > 0 ? ` · <strong>${calc.rangeBonusLabel}</strong>` : "";
          const dodgeDesc = defCard.stationaryDodge
            ? `MBL · Stationary DODGE (grants Demon Time until next turn on success!)`
            : `MBL · Evade &amp; move 1 cardinal`;
          detailLine = `${prbRuleText(calc.prb, calc)}<br/>${dodgeDesc}${fogNote}${rngNote}`;
          ctaText = "▶ DODGE (QUICK DRAW)";
        } else if (effReactKind === "BLOCK") {
          if (defCard.id === "tile_stone") {
            cardExtraCls = " card-object";
            const plan = getTileStoneReactionPlan(pa, defender);
            const targetOnMetal = tileAt(plan.placeRow, plan.placeCol) === "metal";
            const stHp = calcTileStoneHp(defender, targetOnMetal);
            const stDmg = atkCard.id === "solar_palm" ? 0 : atkDmg;
            const remHp = Math.max(0, stHp - stDmg);
            const reinfNote = !calc.prbMode && calc.tileBonus > 0 ? ` · <strong>${calc.tileBonusLabel}</strong>` : "";
            const rngNote = !calc.prbMode && calc.rangeBonus > 0 ? ` · <strong>${calc.rangeBonusLabel}</strong>` : "";
            const bounceNote = plan.mode === "lunge" ? ` · Forces ${attacker.name} → <strong>${coordLabel(plan.bounceRow, plan.bounceCol)}</strong>` : "";
            detailLine = `${prbRuleText(calc.prb, calc)}<br/>STR · Drops <strong>${stHp} HP</strong> Stone at <strong>${coordLabel(plan.placeRow, plan.placeCol)}</strong> (${remHp > 0 ? remHp + " HP left" : "shatters"}, 0 overflow)${bounceNote}${reinfNote}${rngNote}`;
            ctaText = "▶ BLOCK W/ STONE (QUICK DRAW)";
          } else {
            cardExtraCls = " card-block";
            const blk = calcReactionBlockPower(defCard, defender, atkDmg);
            const chip = Math.max(0, atkDmg - blk);
            const reinfNote = !calc.prbMode && calc.tileBonus > 0 ? ` · <strong>${calc.tileBonusLabel}</strong>` : "";
            const rngNote = !calc.prbMode && calc.rangeBonus > 0 ? ` · <strong>${calc.rangeBonusLabel}</strong>` : "";
            const blkDesc = defCard.halfDamageBlock
              ? `Halves DMG — blocks <strong>${blk}</strong> (${chip} chip)`
              : `Blocks <strong>${blk}</strong> DMG (${chip > 0 ? chip + " chip" : "0 chip"})`;
            const keepNote = defCard.keepOnBlockReaction ? ` · <strong>Not consumed!</strong>` : "";
            detailLine = `${prbRuleText(calc.prb, calc)}<br/>STR · ${blkDesc}${keepNote}${reinfNote}${rngNote}`;
            ctaText = "▶ BLOCK (QUICK DRAW)";
          }
        }

        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "battle-card" + cardExtraCls;
        const reactTagHtml = effReactKind === "COUNTER" && defCard.counterStyle
          ? `<span class="card-tag-pill style-${defCard.counterStyle.toLowerCase()}">${defCard.counterStyle}</span>`
          : `<span class="card-tag-pill ${effReactKind === "DODGE" ? "tag-dodge" : "tag-block"}">${effReactKind}</span>`;
        btn.innerHTML = `
          <div class="card-tags-row">
            <span class="card-tag-pill tag-utility">DECK ×${grp.count}</span>
            ${reactTagHtml}
          </div>
          <span class="card-name">${defCard.name}</span>
          <span class="prb-badge ${prbClass}">${formatPrb(calc.prb, calc)}</span>
          <span class="card-desc">${detailLine}</span>
          <span class="card-cta">${ctaText}</span>
        `;
        btn.addEventListener("click", () => {
          if (fromRecall) {
            startReactionClash(grp.cardId, null, {
              kind: "recall_qd",
              recallHandIdx: fromRecall.recallHandIdx,
              recallCommandId: fromRecall.recallCommandId || null,
              discardIdx: fromRecall.discardIdx,
              deckIdx: grp.pickDeckIdx
            });
          } else {
            startReactionClash(grp.cardId, null, {
              kind: "quick_draw",
              quickDrawHandIdx: pa.quickDrawHandIndex,
              quickDrawCommandId: pa.quickDrawCommandId || null,
              deckIdx: grp.pickDeckIdx
            });
          }
        });
        grid.appendChild(btn);
      });
    }
    body.appendChild(grid);

    const foot = document.createElement("div");
    foot.className = "react-footer";
    foot.style.justifyContent = "space-between";

    const backBtn = document.createElement("button");
    backBtn.type = "button";
    backBtn.className = "qd-back-btn";
    backBtn.textContent = fromRecall ? "← Back to Discard" : "← Back to Hand";
    backBtn.addEventListener("click", () => {
      if (fromRecall) {
        pa.phase = "recall_choose";
        pa.recallHandIndex = fromRecall.recallHandIdx;
        pa.recallCommandId = fromRecall.recallCommandId || null;
        pa.quickDrawFromRecall = null;
        renderReactionRecall();
      } else {
        pa.phase = "choose";
        pa.quickDrawHandIndex = null;
        pa.quickDrawCommandId = null;
        renderReactionChoose();
      }
    });
    foot.appendChild(backBtn);

    const skipBtn = document.createElement("button");
    skipBtn.type = "button";
    const effDef = effectiveDefenseBuff(defender);
    if (effDef > 0 && !atkCard.phasing) {
      const remChip = (atkCard.shatterBarrierFullDmg && atkDmg > effDef) ? atkDmg : Math.max(0, atkDmg - effDef);
      skipBtn.className = "take-hit-btn braced";
      skipBtn.textContent = (atkCard.shatterBarrierFullDmg && atkDmg > effDef)
        ? `Take Hit (${atkCard.name} shatters ${effDef} DEF → -${atkDmg} HP!)`
        : remChip > 0
          ? `Guard with Brace Buff (${effDef} DEF → -${remChip} chip)`
          : `Guard with Brace Buff (${effDef} DEF → 0 DMG!)`;
    } else {
      skipBtn.className = "take-hit-btn";
      skipBtn.textContent = (effDef > 0 && atkCard.phasing)
        ? `Take Hit (-${atkDmg} HP, PHASING ignores Barrier!)`
        : `Take Hit (-${atkDmg} HP, No Reaction)`;
    }
    skipBtn.addEventListener("click", resolveReactionSkip);
    foot.appendChild(skipBtn);
    body.appendChild(foot);

    // Tutorial Reaction Spotlight & Locks (Parts 13-16)
    const tutLock = (pa.defenderId === "p1") ? tutReactionLockMode() : null;
    if (tutLock) {
      const cards = Array.from(body.querySelectorAll(".battle-card"));
      const takeBtn = body.querySelector(".take-hit-btn");
      if (tutLock === "all") {
        cards.forEach((b) => { b.disabled = true; b.classList.add("tut-react-locked"); });
        if (takeBtn) { takeBtn.disabled = true; takeBtn.classList.add("tut-react-locked"); }
        if (tutPart() === 15) {
          body.querySelectorAll(".prb-badge").forEach((el) => el.classList.add("tut-prb-highlight"));
        }
      } else if (tutLock === "only_brace") {
        cards.forEach((b) => {
          if (b.dataset.reactCardId === "brace_for_impact") {
            b.disabled = false;
            b.classList.add("tut-highlight");
          } else {
            b.disabled = true;
            b.classList.add("tut-react-locked");
          }
        });
        if (takeBtn) {
          takeBtn.disabled = true;
          takeBtn.classList.add("tut-highlight");
        }
      }
    }
  }

  function renderReactionRecall() {
    const pa = state.pendingAttack;
    if (!pa) return;
    const attacker = getCombatUnitById(pa.attackerId);
    const defender = state.units[pa.defenderId];
    const atkCard = BATTLE_CARDS[pa.atkCardId];
    const isShot = !!pa.isShot;
    const atkDmg = pa.isStoneSlam ? pa.slamDmg : calcCardDamage(atkCard, attacker, isShot);
    const fromQd = pa.recallFromQuickDraw || null;

    document.getElementById("react-title").textContent = fromQd
      ? `${defender.name} — Quick Draw → Recall Reaction`
      : `${defender.name} — Emergency Recall Reaction`;
    document.getElementById("react-sub").textContent = fromQd
      ? `Pick a non-Retrieval Reaction card from Discard to react immediately via Quick Draw → Emergency Recall.`
      : `Sacrifice Emergency Recall to instantly react with a non-Retrieval Reaction card from your Discard Pile.`;

    const body = document.getElementById("react-body");
    body.innerHTML = "";

    const incoming = document.createElement("div");
    incoming.className = "react-incoming";
    incoming.innerHTML = formatIncomingBannerHtml(attacker, defender, atkCard, isShot);
    body.appendChild(incoming);

    const grid = document.createElement("div");
    grid.className = "deck-cards";
    const groups = getEligibleDiscardReactionGroups(defender, !fromQd);

    if (groups.length === 0) {
      const emptyMsg = document.createElement("div");
      emptyMsg.className = "empty-pile-msg";
      emptyMsg.textContent = "No eligible Reaction cards in Discard Pile.";
      grid.appendChild(emptyMsg);
    } else {
      groups.forEach((grp) => {
        const defCard = BATTLE_CARDS[grp.cardId];
        if (defCard.kind === "utility") {
          const deckReacts = getEligibleDeckReactionGroups(defender, false);
          const totalDeck = deckReacts.reduce((sum, g) => sum + g.count, 0);
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = "battle-card card-utility";
          btn.disabled = totalDeck === 0;
          btn.innerHTML = `
            <div class="card-tags-row">
              <span class="card-tag-pill tag-retrieval">DISC ×${grp.count}</span>
              <span class="card-tag-pill tag-utility">UTILITY</span>
            </div>
            <span class="card-name">${defCard.name}</span>
            <span class="prb-badge util">DECK REACT</span>
            <span class="card-desc">Recall Quick Draw to immediately react with any Reaction card still in your Deck (${totalDeck} left).</span>
            <span class="card-cta" style="color:#e9d5ff">${totalDeck > 0 ? "▶ PICK FROM DECK (RECALL)" : "No Reactions in Deck"}</span>
          `;
          btn.addEventListener("click", () => {
            pa.phase = "quick_draw_choose";
            pa.quickDrawFromRecall = { recallHandIdx: pa.recallHandIndex, recallCommandId: pa.recallCommandId || null, discardIdx: grp.pickDiscardIdx };
            pa.quickDrawHandIndex = null;
            pa.quickDrawCommandId = null;
            renderReactionQuickDraw();
          });
          grid.appendChild(btn);
          return;
        }

        if (defCard.id === "solar_palm") {
          const baseSp = fromQd
            ? { kind: "qd_recall", quickDrawHandIdx: fromQd.quickDrawHandIdx, quickDrawCommandId: fromQd.quickDrawCommandId || null, deckIdx: fromQd.deckIdx, discardIdx: grp.pickDiscardIdx }
            : { kind: "recall", recallHandIdx: pa.recallHandIndex, recallCommandId: pa.recallCommandId || null, discardIdx: grp.pickDiscardIdx };
          const spCards = buildSolarPalmSpecialReactCards(pa, attacker, defender, {
            spendLbl: "RECALL",
            prefixPillHtml: `<span class="card-tag-pill tag-retrieval">DISC ×${grp.count}</span>`,
            baseSpecialInfo: baseSp,
            returnPhase: "recall_choose"
          });
          const canCtr = isReactionCardUsableAgainstAttack(defCard, pa, null, "counter");
          spCards.forEach((el) => grid.appendChild(el));
          if (!canCtr) return;
        }

        const effReactKind = getEffectiveReactionKind(defCard, pa, null, defCard.id === "solar_palm" ? "counter" : null);
        const calc = computeReactionPrb(attacker, atkCard, defender, defCard, isShot, null, defCard.id === "solar_palm" ? "counter" : null);
        const prbClass = calc.prbMode ? "mystery" : (calc.prb > 0 ? "pos" : calc.prb < 0 ? "neg" : "neu");

        let cardExtraCls = "";
        let detailLine = "";
        let ctaText = "▶ REACT (RECALL)";

        if (effReactKind === "COUNTER") {
          const isDeflectShot = isShot && defCard.deflect;
          const isHeavyShot = Boolean(isDeflectShot && atkCard.heavyShot);
          const isStoneStop = Boolean(pa.isStoneSlam && defCard.canPush);
          const defDmg = isDeflectShot ? (isHeavyShot ? 0 : atkDmg) : calcCardDamage(defCard, defender, false);
          const advText = !calc.prbMode ? (calc.styleAdv > 0 ? " (+2)" : calc.styleAdv < 0 ? " (-2)" : "") : "";
          const heavyNote = !calc.prbMode && calc.heavyPenalty < 0 ? ` · <strong>${calc.heavyPenaltyLabel}</strong>` : "";
          const matNote = !calc.prbMode && calc.tileBonus > 0 ? ` · <strong>${calc.tileBonusLabel}</strong>` : "";
          const rngNote = !calc.prbMode && calc.rangeBonus > 0 ? ` · <strong>${calc.rangeBonusLabel}</strong>` : "";
          const stunNote = (!pa.isStoneSlam && !isHeavyShot && defCard.counterStun) ? ` · <strong>STUNS</strong>` : "";
          const dmgPart = isDeflectShot
            ? (isHeavyShot
                ? `Neutralizes HEAVY Shot (<strong>0 return DMG</strong>) · <strong>Not consumed!</strong>`
                : `Returns <strong>${defDmg} Shot DMG</strong> · <strong>Not consumed!</strong>`)
            : isStoneStop
              ? (defCard.id === "solar_palm"
                  ? `Stops stone in its tracks (0 DMG; no push afterward)`
                  : `Stops stone &amp; deals <strong>${defDmg} ${defCard.statLabel}-based DMG</strong> to it (no push afterward)`)
              : `<strong>${defDmg} ${defCard.statLabel}-based DMG</strong>`;
          detailLine = `${prbRuleText(calc.prb, calc)}<br/>${isDeflectShot ? "DEFLECT" : isStoneStop ? "STOP STONE" : "COUNTER"} · ${dmgPart}${advText}${heavyNote}${stunNote}${matNote}${rngNote}`;
          ctaText = isDeflectShot ? "▶ DEFLECT (RECALL)" : isStoneStop ? "▶ STOP STONE (RECALL)" : "▶ COUNTER (RECALL)";
        } else if (effReactKind === "DODGE") {
          cardExtraCls = " card-dodge";
          const fogNote = !calc.prbMode && calc.tileBonus > 0 ? ` · <strong>${calc.tileBonusLabel}</strong>` : "";
          const rngNote = !calc.prbMode && calc.rangeBonus > 0 ? ` · <strong>${calc.rangeBonusLabel}</strong>` : "";
          const dodgeDesc = defCard.stationaryDodge
            ? `MBL · Stationary DODGE (grants Demon Time until next turn on success!)`
            : `MBL · Evade &amp; move 1 cardinal`;
          detailLine = `${prbRuleText(calc.prb, calc)}<br/>${dodgeDesc}${fogNote}${rngNote}`;
          ctaText = "▶ DODGE (RECALL)";
        } else if (effReactKind === "BLOCK") {
          if (defCard.id === "tile_stone") {
            cardExtraCls = " card-object";
            const plan = getTileStoneReactionPlan(pa, defender);
            const targetOnMetal = tileAt(plan.placeRow, plan.placeCol) === "metal";
            const stHp = calcTileStoneHp(defender, targetOnMetal);
            const stDmg = atkCard.id === "solar_palm" ? 0 : atkDmg;
            const remHp = Math.max(0, stHp - stDmg);
            const reinfNote = !calc.prbMode && calc.tileBonus > 0 ? ` · <strong>${calc.tileBonusLabel}</strong>` : "";
            const rngNote = !calc.prbMode && calc.rangeBonus > 0 ? ` · <strong>${calc.rangeBonusLabel}</strong>` : "";
            const bounceNote = plan.mode === "lunge" ? ` · Forces ${attacker.name} → <strong>${coordLabel(plan.bounceRow, plan.bounceCol)}</strong>` : "";
            detailLine = `${prbRuleText(calc.prb, calc)}<br/>STR · Drops <strong>${stHp} HP</strong> Stone at <strong>${coordLabel(plan.placeRow, plan.placeCol)}</strong> (${remHp > 0 ? remHp + " HP left" : "shatters"}, 0 overflow)${bounceNote}${reinfNote}${rngNote}`;
            ctaText = "▶ BLOCK W/ STONE (RECALL)";
          } else {
            cardExtraCls = " card-block";
            const blk = calcReactionBlockPower(defCard, defender, atkDmg);
            const chip = Math.max(0, atkDmg - blk);
            const reinfNote = !calc.prbMode && calc.tileBonus > 0 ? ` · <strong>${calc.tileBonusLabel}</strong>` : "";
            const rngNote = !calc.prbMode && calc.rangeBonus > 0 ? ` · <strong>${calc.rangeBonusLabel}</strong>` : "";
            const blkDesc = defCard.halfDamageBlock
              ? `Halves DMG — blocks <strong>${blk}</strong> (${chip} chip)`
              : `Blocks <strong>${blk}</strong> DMG (${chip > 0 ? chip + " chip" : "0 chip"})`;
            const keepNote = defCard.keepOnBlockReaction ? ` · <strong>Not consumed!</strong>` : "";
            detailLine = `${prbRuleText(calc.prb, calc)}<br/>STR · ${blkDesc}${keepNote}${reinfNote}${rngNote}`;
            ctaText = "▶ BLOCK (RECALL)";
          }
        }

        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "battle-card" + cardExtraCls;
        const reactTagHtml = effReactKind === "COUNTER" && defCard.counterStyle
          ? `<span class="card-tag-pill style-${defCard.counterStyle.toLowerCase()}">${defCard.counterStyle}</span>`
          : `<span class="card-tag-pill ${effReactKind === "DODGE" ? "tag-dodge" : "tag-block"}">${effReactKind}</span>`;
        btn.innerHTML = `
          <div class="card-tags-row">
            <span class="card-tag-pill tag-retrieval">DISC ×${grp.count}</span>
            ${reactTagHtml}
          </div>
          <span class="card-name">${defCard.name}</span>
          <span class="prb-badge ${prbClass}">${formatPrb(calc.prb, calc)}</span>
          <span class="card-desc">${detailLine}</span>
          <span class="card-cta">${ctaText}</span>
        `;
        btn.addEventListener("click", () => {
          if (fromQd) {
            startReactionClash(grp.cardId, null, {
              kind: "qd_recall",
              quickDrawHandIdx: fromQd.quickDrawHandIdx,
              quickDrawCommandId: fromQd.quickDrawCommandId || null,
              deckIdx: fromQd.deckIdx,
              discardIdx: grp.pickDiscardIdx
            });
          } else {
            startReactionClash(grp.cardId, null, {
              kind: "recall",
              recallHandIdx: pa.recallHandIndex,
              recallCommandId: pa.recallCommandId || null,
              discardIdx: grp.pickDiscardIdx
            });
          }
        });
        grid.appendChild(btn);
      });
    }
    body.appendChild(grid);

    const foot = document.createElement("div");
    foot.className = "react-footer";
    foot.style.justifyContent = "space-between";

    const backBtn = document.createElement("button");
    backBtn.type = "button";
    backBtn.className = "qd-back-btn";
    backBtn.textContent = fromQd ? "← Back to Deck" : "← Back to Hand";
    backBtn.addEventListener("click", () => {
      if (fromQd) {
        pa.phase = "quick_draw_choose";
        pa.quickDrawHandIndex = fromQd.quickDrawHandIdx;
        pa.quickDrawCommandId = fromQd.quickDrawCommandId || null;
        pa.recallFromQuickDraw = null;
        renderReactionQuickDraw();
      } else {
        pa.phase = "choose";
        pa.recallHandIndex = null;
        pa.recallCommandId = null;
        renderReactionChoose();
      }
    });
    foot.appendChild(backBtn);

    const skipBtn = document.createElement("button");
    skipBtn.type = "button";
    const effDef = effectiveDefenseBuff(defender);
    if (effDef > 0 && !atkCard.phasing) {
      const remChip = (atkCard.shatterBarrierFullDmg && atkDmg > effDef) ? atkDmg : Math.max(0, atkDmg - effDef);
      skipBtn.className = "take-hit-btn braced";
      skipBtn.textContent = (atkCard.shatterBarrierFullDmg && atkDmg > effDef)
        ? `Take Hit (${atkCard.name} shatters ${effDef} DEF → -${atkDmg} HP!)`
        : remChip > 0
          ? `Guard with Brace Buff (${effDef} DEF → -${remChip} chip)`
          : `Guard with Brace Buff (${effDef} DEF → 0 DMG!)`;
    } else {
      skipBtn.className = "take-hit-btn";
      skipBtn.textContent = (effDef > 0 && atkCard.phasing)
        ? `Take Hit (-${atkDmg} HP, PHASING ignores Barrier!)`
        : `Take Hit (-${atkDmg} HP, No Reaction)`;
    }
    skipBtn.addEventListener("click", resolveReactionSkip);
    foot.appendChild(skipBtn);
    body.appendChild(foot);

    // Tutorial Reaction Spotlight & Locks (Parts 13-16)
    const tutLock = (pa.defenderId === "p1") ? tutReactionLockMode() : null;
    if (tutLock) {
      const cards = Array.from(body.querySelectorAll(".battle-card"));
      const takeBtn = body.querySelector(".take-hit-btn");
      if (tutLock === "all") {
        cards.forEach((b) => { b.disabled = true; b.classList.add("tut-react-locked"); });
        if (takeBtn) { takeBtn.disabled = true; takeBtn.classList.add("tut-react-locked"); }
        if (tutPart() === 15) {
          body.querySelectorAll(".prb-badge").forEach((el) => el.classList.add("tut-prb-highlight"));
        }
      } else if (tutLock === "only_brace") {
        cards.forEach((b) => {
          if (b.dataset.reactCardId === "brace_for_impact") {
            b.disabled = false;
            b.classList.add("tut-highlight");
          } else {
            b.disabled = true;
            b.classList.add("tut-react-locked");
          }
        });
        if (takeBtn) {
          takeBtn.disabled = true;
          takeBtn.classList.add("tut-highlight");
        }
      }
    }
  }

  function startReactionClash(defCardId, defHandIndex, specialInfo = null) {
    const pa = state.pendingAttack;
    if (!pa || (pa.phase !== "choose" && pa.phase !== "quick_draw_choose" && pa.phase !== "recall_choose" && pa.phase !== "palm_stone_choose")) return;
    if (!canControlSide(pa.defenderId)) return;
    if (isGuest()) {
      sendGuestAction("REACT_START", { defCardId, defHandIndex, specialInfo });
      const body = document.getElementById("react-body");
      if (body) body.innerHTML = `<div class="react-wait-box">Rolling 1d8 Clash with Host…</div>`;
      return;
    }

    const attacker = getCombatUnitById(pa.attackerId);
    const defender = state.units[pa.defenderId];
    const atkCard = BATTLE_CARDS[pa.atkCardId];
    const defCard = BATTLE_CARDS[defCardId];
    if (!defCard) return;
    if (isTutorialMode() && state.tutorial && state.tutorial.part === 16 && pa.defenderId === "p1") {
      state.tutorial.part = 16.5;
      renderTutorialBanner();
    }

    const srcKind = specialInfo && specialInfo.kind
      ? specialInfo.kind
      : (specialInfo && specialInfo.quickDrawHandIdx !== undefined ? "quick_draw" : "hand");
    const reactMode = (specialInfo && specialInfo.reactMode) || (defCardId === "solar_palm" ? "counter" : null);
    const chosenStoneId = (specialInfo && specialInfo.stoneId) || null;
    const usedCopyKind = (srcKind === "hand" && defHandIndex !== null) ? handCopyKind(defender.hand[defHandIndex]) : null;
    if (usedCopyKind === "shot_only") return;
    if (!isReactionCardUsableAgainstAttack(defCard, pa, usedCopyKind, reactMode)) return;
    const effReactKind = getEffectiveReactionKind(defCard, pa, usedCopyKind, reactMode);
    const onTrainingMat = isOnTileType(defender, "training_mat");

    let palmBlockPlan = null;
    if (defCardId === "solar_palm" && reactMode === "palm_block") {
      const bPlans = getSolarPalmBlockPlans(pa, defender);
      const picked = bPlans.find((p) => p.stoneId === chosenStoneId) || bPlans[0];
      if (!picked) return;
      palmBlockPlan = {
        stoneId: picked.stoneId,
        mode: picked.mode,
        placeRow: picked.placeRow,
        placeCol: picked.placeCol,
        bounceRow: picked.bounceRow,
        bounceCol: picked.bounceCol
      };
    }

    // Validate Command availability before rolling
    if (srcKind === "command") {
      if (!getUnitCommands(defender).includes(specialInfo.commandId) || isCommandUsed(defender, specialInfo.commandId)) return;
    } else if ((srcKind === "qd_recall" || srcKind === "quick_draw") && specialInfo.quickDrawCommandId) {
      if (!getUnitCommands(defender).includes(specialInfo.quickDrawCommandId) || isCommandUsed(defender, specialInfo.quickDrawCommandId)) return;
    } else if ((srcKind === "recall_qd" || srcKind === "recall") && specialInfo.recallCommandId) {
      if (!getUnitCommands(defender).includes(specialInfo.recallCommandId) || isCommandUsed(defender, specialInfo.recallCommandId)) return;
    }

    const calc = computeReactionPrb(attacker, atkCard, defender, defCard, !!pa.isShot, usedCopyKind, reactMode);

    // Pre-roll deterministic 1d8 sequence on Host so both devices animate identical rolls!
    const rolls = [];
    let rerollCount = 0;
    let succeeded = false;
    const tutForce = (isTutorialMode() && state.tutorial) ? state.tutorial.forceRoll : null;
    if (tutForce === "p1_success" && pa.defenderId === "p1") {
      rolls.push({ val: 8, kind: "safe" });
      succeeded = true;
    } else if (tutForce === "ai_fail" && pa.defenderId === "p2") {
      rolls.push({ val: 1, kind: "fail" });
      succeeded = false;
    } else if (calc.prbMode === "auto_fail") {
      const rolled = 1 + Math.floor(Math.random() * 8);
      rolls.push({ val: rolled, kind: "fail" });
      succeeded = false;
    } else if (calc.prbMode === "phasing_block") {
      const rolled = 1 + Math.floor(Math.random() * 8);
      rolls.push({ val: rolled, kind: "safe" });
      succeeded = true;
    } else {
      while (true) {
        const rolled = 1 + Math.floor(Math.random() * 8);
        if (rolled >= calc.rule.safeMin) {
          rolls.push({ val: rolled, kind: "safe" });
          succeeded = true;
          break;
        } else if (calc.rule.reroll !== null && rolled === calc.rule.reroll) {
          rerollCount++;
          rolls.push({ val: rolled, kind: "reroll" });
          if (rerollCount >= 3) {
            succeeded = false;
            break;
          }
        } else {
          rolls.push({ val: rolled, kind: "fail" });
          succeeded = false;
          break;
        }
      }
    }

    // DEFLECT vs Shot (Solar Edge, Hawk Knife) & Repeatable BLOCK cards (Vulcan Shell): NEVER consumed on reaction!
    const keepDeflectCard = Boolean(
      (pa.isShot && defCard.deflect && effReactKind === "COUNTER") ||
      (defCard.keepOnBlockReaction && effReactKind === "BLOCK")
    );

    const pullKeptDeckCardToHand = (deckIdx) => {
      if (deckIdx < 0 || deckIdx >= defender.deck.length) return;
      if (defender.hand.length >= HAND_MAX_SIZE) return;
      if (isTestDeckUnit(defender)) {
        defender.hand.push({ id: defender.deck[deckIdx], copyKind: "test" });
      } else {
        const [cid] = defender.deck.splice(deckIdx, 1);
        defender.stagedDownloads = defender.stagedDownloads
          .filter((i) => i !== deckIdx)
          .map((i) => (i > deckIdx ? i - 1 : i));
        defender.hand.push(cid);
      }
    };

    // Used reaction card (and sacrificed Quick Draw / Emergency Recall) go to Discard Pile (Commands mark 1/turn & never discard; temp copies vanish!)
    if (srcKind === "demon_time_buff") {
      pushLog(`${defender.name} triggered Demon Time (Ultra Instinct DODGE)!`);
    } else if (srcKind === "command") {
      if (keepDeflectCard) {
        pushLog(`${defender.name} used Command: ${defCard.name} to Deflect — not consumed!`);
      } else {
        markCommandUsed(defender, specialInfo.commandId);
        pushLog(`${defender.name} used Command: ${defCard.name} to react!`);
      }
    } else if (srcKind === "qd_recall") {
      if (keepDeflectCard && defender.hand.length < HAND_MAX_SIZE && specialInfo.discardIdx >= 0 && specialInfo.discardIdx < defender.discard.length) {
        const [cid] = defender.discard.splice(specialInfo.discardIdx, 1);
        defender.hand.push(cid);
      } else {
        recycleDiscardIndex(defender, specialInfo.discardIdx);
      }
      if (specialInfo.quickDrawCommandId) {
        markCommandUsed(defender, specialInfo.quickDrawCommandId);
      } else {
        discardFromHand(defender, specialInfo.quickDrawHandIdx);
      }
      discardFromDeck(defender, specialInfo.deckIdx);
      pushLog(`${defender.name} used ${specialInfo.quickDrawCommandId ? "Command: Quick Draw" : "Quick Draw"} → Emergency Recall to react with ${defCard.name} from Discard${keepDeflectCard ? ` (${defCard.name} kept in Hand!)` : "!"}`);
    } else if (srcKind === "recall_qd") {
      recycleDiscardIndex(defender, specialInfo.discardIdx);
      if (specialInfo.recallCommandId) {
        markCommandUsed(defender, specialInfo.recallCommandId);
      } else {
        discardFromHand(defender, specialInfo.recallHandIdx);
      }
      if (keepDeflectCard) {
        pullKeptDeckCardToHand(specialInfo.deckIdx);
      } else {
        discardFromDeck(defender, specialInfo.deckIdx);
      }
      pushLog(`${defender.name} used ${specialInfo.recallCommandId ? "Command: Emergency Recall" : "Emergency Recall"} → Quick Draw to react with ${defCard.name} from Deck${keepDeflectCard ? ` (${defCard.name} kept!)` : "!"}`);
    } else if (srcKind === "recall") {
      if (keepDeflectCard && defender.hand.length < HAND_MAX_SIZE && specialInfo.discardIdx >= 0 && specialInfo.discardIdx < defender.discard.length) {
        const [cid] = defender.discard.splice(specialInfo.discardIdx, 1);
        defender.hand.push(cid);
      } else {
        recycleDiscardIndex(defender, specialInfo.discardIdx);
      }
      if (specialInfo.recallCommandId) {
        markCommandUsed(defender, specialInfo.recallCommandId);
      } else {
        discardFromHand(defender, specialInfo.recallHandIdx);
      }
      pushLog(`${defender.name} used ${specialInfo.recallCommandId ? "Command: Emergency Recall" : "Emergency Recall"} to react with ${defCard.name} from Discard${keepDeflectCard ? ` (${defCard.name} kept in Hand!)` : "!"}`);
    } else if (srcKind === "quick_draw") {
      if (specialInfo.quickDrawCommandId) {
        markCommandUsed(defender, specialInfo.quickDrawCommandId);
      } else {
        discardFromHand(defender, specialInfo.quickDrawHandIdx);
      }
      if (keepDeflectCard) {
        pullKeptDeckCardToHand(specialInfo.deckIdx);
      } else {
        discardFromDeck(defender, specialInfo.deckIdx);
      }
      pushLog(`${defender.name} used ${specialInfo.quickDrawCommandId ? "Command: Quick Draw" : "Quick Draw"} to react with ${defCard.name} from Deck${keepDeflectCard ? ` (${defCard.name} kept!)` : "!"}`);
    } else {
      if (keepDeflectCard) {
        const reactVerb = effReactKind === "BLOCK" ? "BLOCK" : "DEFLECT";
        pushLog(`${defender.name} attempted ${reactVerb} with ${defCard.name} — kept in Hand!`);
      } else {
        discardFromHand(defender, defHandIndex);
        if (usedCopyKind) {
          pushLog(`${defender.name}'s ${copyKindLabel(usedCopyKind)} Copy of ${defCard.name} vanished on use.`);
        }
      }
    }

    // Countering with a real (or TEST) Throwable melee card (Solar Fangs) grants a Shot-Only copy in Hand!
    if (defCard.throwable && !isDerivedTempCopy(usedCopyKind) && defender.hand.length < HAND_MAX_SIZE) {
      defender.hand.push({ id: defCardId, copyKind: "shot_only" });
      pushLog(`${defender.name} gained a Shot-Only copy of ${defCard.name} in Hand (vanishes on use)!`);
    }

    // Vulcan Sledge (BLOCK vs Shot) / Vulcan Buster (BLOCK reaction): regardless of success or failure, grants temporary copy!
    if (defCard.blockCopyKind && effReactKind === "BLOCK" && !isDerivedTempCopy(usedCopyKind) && defender.hand.length < HAND_MAX_SIZE) {
      defender.hand.push({ id: defCardId, copyKind: defCard.blockCopyKind });
      pushLog(`${defender.name} gained a ${copyKindLabel(defCard.blockCopyKind)} copy of ${defCard.name} in Hand (vanishes on use)!`);
    }

    // Vulcan Sledge used as a real (or TEST) Melee COUNTER grants 50 HP barrier if defender has none (skipped on Melee-Only copy)
    if (defCard.grantBarrierHp && effReactKind === "COUNTER" && !isDerivedTempCopy(usedCopyKind) && effectiveDefenseBuff(defender) <= 0) {
      setUnitDefenseBuff(defender, defCard.grantBarrierHp, "barrier");
      pushLog(`${defender.name}'s ${defCard.name} granted a ${defCard.grantBarrierHp} HP barrier!`);
    }

    let gainedPractice = false;
    if (!succeeded && !keepDeflectCard && effReactKind === "COUNTER" && onTrainingMat && !isDerivedTempCopy(usedCopyKind) && defender.hand.length < HAND_MAX_SIZE) {
      defender.hand.push({ id: defCardId, copyKind: "practice" });
      gainedPractice = true;
    }

    const stonePlan = defCardId === "tile_stone" ? getTileStoneReactionPlan(pa, defender) : null;
    pa.palmStonePick = null;
    pa.phase = "clash";
    pa.defCardId = defCardId;
    pa.clash = {
      clashId: ++state.clashSeq,
      defCardId,
      effReactKind,
      reactMode,
      usedCopyKind,
      keptCard: keepDeflectCard,
      calc,
      rolls,
      succeeded,
      gainedPractice,
      stonePlan,
      palmBlockPlan,
      stoneId: palmBlockPlan ? palmBlockPlan.stoneId : null,
      rollSummary: rolls.map((r) => r.val).join("→")
    };

    renderPendingAttackModal();
    syncUI();
  }

  function resolveReactionDodgeStep(row, col) {
    const pa = state.pendingAttack;
    if (!pa || !pa.clash || !canControlSide(pa.defenderId)) return;
    if (isGuest()) {
      sendGuestAction("REACT_DODGE_DIR", { row, col });
      return;
    }
    const defender = state.units[pa.defenderId];
    const valid = getCardinalNeighbors(defender.row, defender.col).some((n) => n.row === row && n.col === col);
    if (!valid) return;
    const { calc, rollSummary } = pa.clash;
    const savedPa = pa.isStoneSlam ? { ...pa } : null;
    const fromLabel = coordLabel(defender.row, defender.col);
    const toLabel = coordLabel(row, col);
    closeReactionOverlay();
    breakTempBlockIfAny(defender, "dodged with Quick Step");
    cancelSiegeModeOnMove(defender, "dodged with Quick Step");
    pushLog(`Quick Step (${formatPrb(calc.prb)}, d8: ${rollSummary}) DODGED! ${defender.name} stepped ${fromLabel} → ${toLabel}.`);
    state.hitFx = { row: defender.row, col: defender.col, text: "DODGED!", fxType: "dodge", framesLeft: 44, maxFrames: 44 };
    animateUnitAlongPath(defender.id, [{ row: defender.row, col: defender.col }, { row, col }], 0.16, () => {
      syncDroneHuntLocks();
      if (savedPa) {
        finalizeTileStoneSlam(savedPa, "dodge");
        return;
      }
      if (resumePveAiQueueIfPending()) return;
      if (onTutorialReactionResolved()) return;
      refreshReachable();
      syncUI();
    });
  }

  function resolveReactionContinue(returnToPulled = false) {
    const pa = state.pendingAttack;
    if (!pa || !pa.clash) return;
    if (isGuest()) {
      sendGuestAction("REACT_CONTINUE", { returnToPulled: !!returnToPulled });
      return;
    }
    const attacker = getCombatUnitById(pa.attackerId);
    const defender = state.units[pa.defenderId];
    const atkCard = BATTLE_CARDS[pa.atkCardId];
    const isShot = !!pa.isShot;
    const isLunge = !!pa.isLunge;
    const fromSiege = !!pa.fromSiege;
    const isStoneSlam = !!pa.isStoneSlam;
    const teleportedFrom = pa.teleportedFrom ? { ...pa.teleportedFrom } : null;
    const savedSlamPa = isStoneSlam ? { ...pa } : null;
    const pulledFrom = pa.pulledFrom ? { ...pa.pulledFrom } : null;
    const { defCardId, calc, succeeded, gainedPractice, rollSummary } = pa.clash;
    const defCard = BATTLE_CARDS[defCardId];
    const effReactKind = pa.clash.effReactKind || calc.effKind || defCard.reactionKind;
    const reactMode = pa.clash.reactMode || null;
    const atkDmg = isStoneSlam ? pa.slamDmg : calcCardDamage(atkCard, attacker, isShot);
    const savedPalmBlockPlan = pa.clash.palmBlockPlan ? { ...pa.clash.palmBlockPlan } : null;
    const savedStoneId = pa.clash.stoneId || null;
    closeReactionOverlay();

    // PHASING vs BLOCK: Block always succeeds so defender gains their defensive effect,
    // BUT the Phasing attack ignores barriers & structures and STILL deals full damage directly to HP!
    if (succeeded && effReactKind === "BLOCK" && calc.prbMode === "phasing_block") {
      if (reactMode === "palm_block" && savedPalmBlockPlan) {
        const stone = objectById(savedPalmBlockPlan.stoneId);
        if (stone) {
          const oldLbl = coordLabel(stone.row, stone.col);
          const placeLbl = coordLabel(savedPalmBlockPlan.placeRow, savedPalmBlockPlan.placeCol);
          animateObjectAlongPath(stone.id, [{ row: stone.row, col: stone.col }, { row: savedPalmBlockPlan.placeRow, col: savedPalmBlockPlan.placeCol }], 0.2, () => {
            pushLog(`Solar Palm PULL (PRB=???, d8: ${rollSummary}) moved Tile Stone ${oldLbl} → ${placeLbl} — but ${atkCard.name} (PHASING) passed right through it!`);
            applyDamageHit(attacker, defender, atkCard, "attack", isShot, { isLunge, teleportedFrom, fromSiege });
          });
          return;
        }
      }
      if (defCard.id === "tile_stone") {
        const plan = pa.clash.stonePlan || getTileStoneReactionPlan(pa, defender);
        if (plan && plan.usable) {
          const mimicTile = tileAt(plan.placeRow, plan.placeCol);
          const targetOnMetal = mimicTile === "metal";
          const reinforcedBonus = isOnTileType(defender, "metal") || targetOnMetal;
          const stoneMaxHp = calcTileStoneHp(defender, targetOnMetal);
          state.objects.push({
            id: `obj_${++state.objSeq}`,
            kind: "tile_stone",
            name: "Tile Stone",
            ownerId: defender.id,
            row: plan.placeRow,
            col: plan.placeCol,
            hp: stoneMaxHp,
            maxHp: stoneMaxHp,
            massive: true,
            reinforcedBonus,
            mimicTile
          });
          pushLog(`Tile Stone (PRB=???, d8: ${rollSummary}) created at ${coordLabel(plan.placeRow, plan.placeCol)} (${stoneMaxHp} HP) — but ${atkCard.name} (PHASING) passed right through it!`);
        }
      } else if (defCard.halfDamageBlock) {
        pushLog(`${defCard.name} (PRB=???, d8: ${rollSummary}) activated its half-damage shield — but ${atkCard.name} (PHASING) passed straight through it!`);
      } else {
        const blk = calcReactionBlockPower(defCard, defender, atkDmg);
        if (blk > effectiveDefenseBuff(defender)) {
          setUnitDefenseBuff(defender, blk, defCard.tempBlock ? "temp_block" : "barrier");
        }
        pushLog(`${defCard.name} (PRB=???, d8: ${rollSummary}) raised a ${blk} HP ${defCard.tempBlock ? "Temp Block" : "barrier"} — but ${atkCard.name} (PHASING) passed straight through it!`);
      }
      applyDamageHit(attacker, defender, atkCard, "attack", isShot, { isLunge, teleportedFrom, fromSiege });
      return;
    }

    if (succeeded && effReactKind === "BLOCK") {
      if (reactMode === "palm_block" && savedPalmBlockPlan) {
        const stone = objectById(savedPalmBlockPlan.stoneId);
        if (stone) {
          const oldLbl = coordLabel(stone.row, stone.col);
          const placeLbl = coordLabel(savedPalmBlockPlan.placeRow, savedPalmBlockPlan.placeCol);
          animateObjectAlongPath(stone.id, [{ row: stone.row, col: stone.col }, { row: savedPalmBlockPlan.placeRow, col: savedPalmBlockPlan.placeCol }], 0.2, () => {
            const stoneDmg = atkCard.id === "solar_palm" ? 0 : atkDmg;
            stone.hp = Math.max(0, stone.hp - stoneDmg);
            if (stone.hp <= 0) {
              state.objects = state.objects.filter((o) => o.id !== stone.id);
              state.hitFx = { row: savedPalmBlockPlan.placeRow, col: savedPalmBlockPlan.placeCol, text: "SHATTERED! 0", fxType: "block", framesLeft: 48, maxFrames: 48 };
              pushLog(`Solar Palm PULL (${formatPrb(calc.prb, calc)}, d8: ${rollSummary}) moved Tile Stone ${oldLbl} → ${placeLbl} to BLOCK ${atkCard.name} (shattered, 0 overflow DMG to ${defender.name})!`);
            } else {
              state.hitFx = { row: savedPalmBlockPlan.placeRow, col: savedPalmBlockPlan.placeCol, text: `BLOCKED! ${stone.hp}HP`, fxType: "block", framesLeft: 48, maxFrames: 48 };
              pushLog(`Solar Palm PULL (${formatPrb(calc.prb, calc)}, d8: ${rollSummary}) moved Tile Stone ${oldLbl} → ${placeLbl} to BLOCK ${atkCard.name} (${stone.hp}/${stone.maxHp} HP left — 0 DMG to ${defender.name})!`);
            }
            if (savedPalmBlockPlan.mode === "lunge" && savedPalmBlockPlan.bounceRow !== null && savedPalmBlockPlan.bounceCol !== null) {
              const bounceLbl = coordLabel(savedPalmBlockPlan.bounceRow, savedPalmBlockPlan.bounceCol);
              const bouncePath = [{ row: attacker.row, col: attacker.col }, { row: savedPalmBlockPlan.bounceRow, col: savedPalmBlockPlan.bounceCol }];
              const onBounceDone = () => {
                pushLog(`${attacker.name} was forced back to ${bounceLbl} opposite the Tile Stone!`);
                if (resumePveAiQueueIfPending()) return;
                refreshReachable();
                syncUI();
              };
              if (isPhantasmObject(attacker)) animateObjectAlongPath(attacker.id, bouncePath, 0.2, onBounceDone);
              else animateUnitAlongPath(attacker.id, bouncePath, 0.2, onBounceDone);
              return;
            }
            if (resumePveAiQueueIfPending()) return;
            refreshReachable();
            syncUI();
          });
          return;
        }
      }
      if (defCard.id === "tile_stone") {
        const plan = pa.clash.stonePlan || getTileStoneReactionPlan(pa, defender);
        if (plan && plan.usable) {
          const mimicTile = tileAt(plan.placeRow, plan.placeCol);
          const targetOnMetal = mimicTile === "metal";
          const reinforcedBonus = isOnTileType(defender, "metal") || targetOnMetal;
          const stoneMaxHp = calcTileStoneHp(defender, targetOnMetal);
          const stoneDmg = atkCard.id === "solar_palm" ? 0 : atkDmg;
          const remHp = Math.max(0, stoneMaxHp - stoneDmg);
          const placeLbl = coordLabel(plan.placeRow, plan.placeCol);

          if (remHp > 0) {
            state.objects.push({
              id: `obj_${++state.objSeq}`,
              kind: "tile_stone",
              name: "Tile Stone",
              ownerId: defender.id,
              row: plan.placeRow,
              col: plan.placeCol,
              hp: remHp,
              maxHp: stoneMaxHp,
              massive: true,
              reinforcedBonus,
              mimicTile
            });
            state.hitFx = { row: plan.placeRow, col: plan.placeCol, text: `BLOCKED! ${remHp}HP`, fxType: "block", framesLeft: 48, maxFrames: 48 };
            pushLog(`Tile Stone (${formatPrb(calc.prb, calc)}, d8: ${rollSummary}) BLOCKED ${atkCard.name} at ${placeLbl} (${remHp}/${stoneMaxHp} HP left${reinforcedBonus ? " · +100 Reinforced!" : ""}) — 0 DMG to ${defender.name}!`);
          } else {
            state.hitFx = { row: plan.placeRow, col: plan.placeCol, text: "SHATTERED! 0", fxType: "block", framesLeft: 48, maxFrames: 48 };
            pushLog(`Tile Stone (${formatPrb(calc.prb, calc)}, d8: ${rollSummary}) BLOCKED ${atkCard.name} at ${placeLbl} and shattered (0 overflow DMG to ${defender.name})!`);
          }

          if (plan.mode === "lunge" && plan.bounceRow !== null && plan.bounceCol !== null) {
            const bounceLbl = coordLabel(plan.bounceRow, plan.bounceCol);
            const bouncePath = [{ row: attacker.row, col: attacker.col }, { row: plan.bounceRow, col: plan.bounceCol }];
            const onBounceDone = () => {
              pushLog(`${attacker.name} was forced back to ${bounceLbl} opposite the Tile Stone!`);
              if (resumePveAiQueueIfPending()) return;
              refreshReachable();
              syncUI();
            };
            if (isPhantasmObject(attacker)) animateObjectAlongPath(attacker.id, bouncePath, 0.2, onBounceDone);
            else animateUnitAlongPath(attacker.id, bouncePath, 0.2, onBounceDone);
            return;
          }
          if (resumePveAiQueueIfPending()) return;
          refreshReachable();
          syncUI();
          return;
        }
      }
      const blk = calcReactionBlockPower(defCard, defender, atkDmg);
      const chip = Math.max(0, atkDmg - blk);
      const remBarrier = defCard.halfDamageBlock ? 0 : Math.max(0, blk - atkDmg);
      if (defCard.grantBarrierHp && remBarrier > 0 && remBarrier > effectiveDefenseBuff(defender)) {
        setUnitDefenseBuff(defender, remBarrier, defCard.tempBlock ? "temp_block" : "barrier");
      }
      if (defCard.halfDamageBlock) {
        pushLog(`${defCard.name} (${formatPrb(calc.prb, calc)}, d8: ${rollSummary}) HALVED incoming damage (blocked ${blk} DMG, ${chip} chip)!`);
      } else {
        pushLog(`${defCard.name} (${formatPrb(calc.prb, calc)}, d8: ${rollSummary}) BLOCKED ${blk} DMG${defCard.grantBarrierHp && remBarrier > 0 ? ` (${remBarrier} HP ${defCard.tempBlock ? "Temp Block" : "barrier"} remaining)` : ""}!`);
      }
      if (savedSlamPa) {
        finalizeTileStoneSlam(savedSlamPa, "block", { chip });
        return;
      }
      applyBlockResult(attacker, defender, atkCard, chip);
      return;
    }
    if (succeeded && effReactKind === "COUNTER") {
      if (savedSlamPa) {
        pushLog(`Counter (${formatPrb(calc.prb, calc)}, d8: ${rollSummary}) SUCCEEDED against the incoming Tile Stone!`);
        finalizeTileStoneSlam(savedSlamPa, "counter", { defCard });
        return;
      }
      const isDeflectShot = isShot && defCard.deflect;
      const isHeavyShot = Boolean(isDeflectShot && atkCard.heavyShot);
      if (isDeflectShot && isHeavyShot) {
        state.hitFx = { row: defender.row, col: defender.col, text: "DEFLECTED!", fxType: "counter", framesLeft: 44, maxFrames: 44 };
        pushLog(`DEFLECT (${formatPrb(calc.prb, calc)}, d8: ${rollSummary}) SUCCEEDED! ${defender.name} deflected HEAVY ${atkCard.name} harmlessly (no return damage · ${defCard.name} kept!)`);
        refreshReachable();
        syncUI();
        return;
      }
      if (isDeflectShot) {
        fireShotBeam(defender, attacker, defender.id === "p1" ? "#38bdf8" : "#ff5466");
        pushLog(`DEFLECT (${formatPrb(calc.prb, calc)}, d8: ${rollSummary}) SUCCEEDED! ${defender.name} reflected ${atkCard.name} back at ${attacker.name} for ${atkDmg} Shot DMG (${defCard.name} kept!)`);
      } else {
        pushLog(`Counter (${formatPrb(calc.prb, calc)}, d8: ${rollSummary}) SUCCEEDED!`);
      }
      if (defCard.counterStun) {
        attacker.stunned = true;
        pushLog(`${defCard.name} STUNNED ${attacker.name} — their next turn will be skipped!`);
      }
      const counterOpts = isDeflectShot
        ? { dmgOverride: atkDmg, reflectedName: atkCard.name, reflectedPhasing: !!atkCard.phasing }
        : {};
      if (returnToPulled && pulledFrom) {
        const fromLabel = coordLabel(defender.row, defender.col);
        const toLabel = coordLabel(pulledFrom.row, pulledFrom.col);
        animateUnitAlongPath(defender.id, [{ row: defender.row, col: defender.col }, pulledFrom], 0.2, () => {
          pushLog(`${defender.name} returned ${fromLabel} → ${toLabel} for free after countering Solar Palm PULL!`);
          applyDamageHit(defender, attacker, defCard, "counter", false, counterOpts);
        });
        return;
      }
      applyDamageHit(defender, attacker, defCard, "counter", false, counterOpts);
      return;
    }
    if (succeeded && effReactKind === "DODGE") {
      if (defCard.stationaryDodge) {
        const justUnlocked = !defender.demonTime;
        defender.demonTime = true;
        pushLog(
          justUnlocked
            ? `Demon Time (${formatPrb(calc.prb, calc)}, d8: ${rollSummary}) DODGED! ${defender.name} unlocked DEMON TIME until start of next turn (stayed at ${coordLabel(defender.row, defender.col)})!`
            : `Demon Time (${formatPrb(calc.prb, calc)}, d8: ${rollSummary}) DODGED! ${defender.name} evaded cleanly in place!`
        );
        state.hitFx = { row: defender.row, col: defender.col, text: justUnlocked ? "DEMON TIME!" : "DODGED!", fxType: "abyss", framesLeft: 46, maxFrames: 46 };
      } else {
        pushLog(`Quick Step (${formatPrb(calc.prb, calc)}, d8: ${rollSummary}) DODGED!`);
        state.hitFx = { row: defender.row, col: defender.col, text: "DODGED!", fxType: "dodge", framesLeft: 44, maxFrames: 44 };
      }
      if (savedSlamPa) {
        finalizeTileStoneSlam(savedSlamPa, "dodge", { skipStoneAdvance: true });
        return;
      }
      if (resumePveAiQueueIfPending()) return;
      refreshReachable();
      syncUI();
      return;
    }

    // Failed CRUSH Counter: because of the Crush property, BOTH parties take damage!
    if (!succeeded && effReactKind === "COUNTER" && defCard.counterStyle === "CRUSH") {
      pushLog(
        `CRUSH COUNTER (${formatPrb(calc.prb, calc)}, d8: ${rollSummary}) FAILED — mutual impact! Both ${defender.name} and ${isStoneSlam ? "the Tile Stone" : attacker.name} take damage!`
        + (gainedPractice ? ` Training Mat granted ${defender.name} a Practice Copy of ${defCard.name} (Reaction-only)!` : "")
      );
      if (savedSlamPa) {
        finalizeTileStoneSlam(savedSlamPa, "crush_mutual", { defCard });
        return;
      }
      applyDamageHit(attacker, defender, atkCard, "attack", isShot, { skipPush: true });
      if (!state.winnerId) {
        applyDamageHit(defender, attacker, defCard, "counter", false, { skipPush: !defCard.forcedPush });
      }
      return;
    }

    pushLog(
      `${effReactKind} (${formatPrb(calc.prb, calc)}, d8: ${rollSummary}) FAILED.`
      + (gainedPractice ? ` Training Mat granted ${defender.name} a Practice Copy of ${defCard.name} (Reaction-only)!` : "")
    );
    if (savedSlamPa) {
      finalizeTileStoneSlam(savedSlamPa, "hit");
      return;
    }
    applyDamageHit(attacker, defender, atkCard, "attack", isShot, { isLunge, teleportedFrom, fromSiege });
  }

  function playSyncedClashAnimation(pa) {
    const { defCardId, calc, rolls, succeeded, gainedPractice, clashId } = pa.clash;
    const attacker = getCombatUnitById(pa.attackerId);
    const defender = state.units[pa.defenderId];
    const atkCard = BATTLE_CARDS[pa.atkCardId];
    const defCard = BATTLE_CARDS[defCardId];
    const isShot = !!pa.isShot;
    const effReactKind = pa.clash.effReactKind || calc.effKind || defCard.reactionKind;
    const isDeflectShot = isShot && defCard.deflect && effReactKind === "COUNTER";

    reactModalEl.className = "deck-modal react-modal " + (defender.id === "p1" ? "def-p1" : "def-p2");
    const kindTitle = isDeflectShot
      ? "Deflect Clash"
      : (pa.isStoneSlam && effReactKind === "COUNTER")
        ? "Stop Stone Clash"
        : effReactKind === "COUNTER"
          ? "Counter Clash"
          : effReactKind === "DODGE"
            ? "Evasive Dodge"
            : "Defensive Block";

    document.getElementById("react-title").textContent = `${kindTitle} — ${formatPrb(calc.prb, calc)}`;
    document.getElementById("react-sub").textContent =
      `${defender.name}'s ${defCard.name} (${isDeflectShot ? "DEFLECT" : effReactKind}) vs ${attacker.name}'s ${pa.isStoneSlam ? "Pushed Tile Stone" : atkCard.name}`;

    const body = document.getElementById("react-body");
    const statDiffStr = calc.statDiff > 0 ? `+${calc.statDiff}` : String(calc.statDiff);
    const rangeB = calc.rangeBonus || 0;
    const heavyP = calc.heavyPenalty || 0;
    const totalMod = calc.styleAdv + calc.tileBonus + rangeB + heavyP;
    const modParts = [];
    if (effReactKind === "COUNTER" && !isShot) {
      modParts.push(`${defCard.counterStyle || "MELEE"} vs ${atkCard.counterStyle || "MELEE"} (${calc.styleAdv > 0 ? "+" + calc.styleAdv : calc.styleAdv})`);
    } else if (isDeflectShot) {
      modParts.push(heavyP < 0 ? `Deflect vs HEAVY SHOT (${heavyP})` : "Deflect vs SHOT (0)");
    }
    if (calc.tileBonus > 0) modParts.push(calc.tileBonusLabel);
    if (rangeB > 0) modParts.push(calc.rangeBonusLabel);
    const styleStepText = calc.prbMode
      ? `Special Property → <strong>???</strong>`
      : modParts.length
        ? `${modParts.join(" · ")} → <strong>${totalMod > 0 ? "+" + totalMod : totalMod}</strong>`
        : `${effReactKind} (No Mod) → <strong>0</strong>`;
    const prbClass = calc.prbMode ? "mystery" : (calc.prb > 0 ? "pos" : calc.prb < 0 ? "neg" : "neu");

    body.innerHTML = `
      <div class="clash-box">
        <div class="clash-steps">
          <div class="clash-step">
            <div class="clash-step-lbl">1. Stat Compare</div>
            <div>Def ${calc.defStatLabel} (${calc.defStatVal}) vs Atk ${atkCard.statLabel} (${calc.atkStatVal}) → <strong>${statDiffStr}</strong></div>
          </div>
          <div class="clash-step">
            <div class="clash-step-lbl">2. Matchup Mod</div>
            <div>${styleStepText}</div>
          </div>
          <div class="clash-step">
            <div class="clash-step-lbl">3. Defender PRB</div>
            <div><span class="prb-badge ${prbClass}">${formatPrb(calc.prb, calc)}</span></div>
          </div>
        </div>
        <div class="clash-roll-stage">
          <div id="clash-die" class="die-box">?</div>
          <div class="roll-meta">
            <div><strong>1d8 Roll</strong> · ${prbRuleText(calc.prb, calc)}</div>
            <div id="clash-roll-status">Rolling 1d8…</div>
            <div id="clash-roll-history" class="roll-history"></div>
          </div>
        </div>
        <div id="clash-outcome"></div>
        <div id="clash-actions" class="react-footer"></div>
      </div>
    `;

    const shownRolls = [];
    let attemptIdx = 0;

    function renderHistory(el, list) {
      el.innerHTML = list.map((r) => {
        const icon = r.kind === "safe" ? "✓" : r.kind === "reroll" ? "↻" : "✕";
        return `<span class="roll-chip ${r.kind}">Roll ${r.val} ${icon}</span>`;
      }).join("");
    }

    function playNextAttempt() {
      const dieEl = document.getElementById("clash-die");
      const statusEl = document.getElementById("clash-roll-status");
      const histEl = document.getElementById("clash-roll-history");
      if (!dieEl || !state.pendingAttack || !state.pendingAttack.clash || state.pendingAttack.clash.clashId !== clashId) return;

      dieEl.className = "die-box";
      statusEl.textContent = attemptIdx > 0 ? `Rerolling (attempt ${attemptIdx + 1})…` : "Rolling 1d8…";

      let spinSteps = 0;
      function spinTick() {
        if (!state.pendingAttack || !state.pendingAttack.clash || state.pendingAttack.clash.clashId !== clashId) return;
        spinSteps++;
        dieEl.textContent = String(1 + Math.floor(Math.random() * 8));
        if (spinSteps < 8) {
          scheduleTimeout(spinTick, 45);
          return;
        }

        const r = rolls[attemptIdx];
        attemptIdx++;
        shownRolls.push(r);
        dieEl.textContent = String(r.val);
        renderHistory(histEl, shownRolls);

        if (r.kind === "safe") {
          dieEl.className = "die-box safe";
          statusEl.textContent = calc.prbMode === "phasing_block"
            ? `Rolled ${r.val} — BLOCK triggers, but PHASING passes right through!`
            : `Rolled ${r.val} — SAFE! ${effReactKind} succeeds!`;
          showClashOutcome();
        } else if (r.kind === "reroll") {
          if (attemptIdx >= rolls.length) {
            dieEl.className = "die-box fail";
            statusEl.textContent = `Rolled ${r.val} three times in a row — ${effReactKind} fails!`;
            showClashOutcome();
          } else {
            dieEl.className = "die-box reroll";
            statusEl.textContent = `Rolled ${r.val} — REROLL! (${attemptIdx}/3)`;
            scheduleTimeout(playNextAttempt, 620);
          }
        } else {
          dieEl.className = "die-box fail";
          statusEl.textContent = calc.prbReason === "CRUSH"
            ? `Rolled ${r.val} — CRUSH attacks cannot be countered! Counter fails!`
            : calc.prbReason === "HUNTED"
              ? `Rolled ${r.val} — HUNTED targets cannot dodge SHOT attacks! Dodge fails!`
              : calc.prbReason === "HOMING"
                ? `Rolled ${r.val} — HOMING attacks cannot be dodged! Dodge fails!`
              : `Rolled ${r.val} — Not safe. ${effReactKind} fails!`;
          showClashOutcome();
        }
      }

      spinTick();
    }

    function showClashOutcome() {
      if (!state.pendingAttack || !state.pendingAttack.clash || state.pendingAttack.clash.clashId !== clashId) return;
      const outEl = document.getElementById("clash-outcome");
      const actEl = document.getElementById("clash-actions");
      const atkDmg = pa.isStoneSlam ? pa.slamDmg : calcCardDamage(atkCard, attacker, isShot);
      const atkSourceName = pa.isStoneSlam ? "Pushed Tile Stone" : atkCard.name;
      actEl.innerHTML = "";

      if (succeeded && effReactKind === "DODGE" && !defCard.stationaryDodge) {
        const rawNeighbors = getCardinalNeighbors(defender.row, defender.col);
        const neighbors = atkCard.aoe
          ? rawNeighbors.filter((n) => calcGridDistHalf(attacker.row, attacker.col, n.row, n.col) > (atkCard.aoeRangeHalf || 4))
          : rawNeighbors;
        outEl.className = "clash-outcome success";
        if (neighbors.length > 0) {
          if (isLocalPlayerSide(pa.defenderId)) {
            outEl.textContent = `DODGE SUCCESS! ${defender.name} avoids all damage — choose a cardinal space to Quick Step into:`;
            const dirRow = document.createElement("div");
            dirRow.className = "dodge-dir-row";
            neighbors.forEach((n) => {
              const btn = document.createElement("button");
              btn.type = "button";
              btn.className = "dodge-dir-btn";
              btn.textContent = `${n.arrow} ${coordLabel(n.row, n.col)}`;
              btn.addEventListener("click", () => resolveReactionDodgeStep(n.row, n.col));
              dirRow.appendChild(btn);
            });
            actEl.style.justifyContent = "center";
            actEl.appendChild(dirRow);
          } else {
            outEl.textContent = `DODGE SUCCESS! Waiting for ${defender.name} to pick a Dodge space…`;
          }
          return;
        }
      }

      if (succeeded && effReactKind === "BLOCK" && calc.prbMode === "phasing_block") {
        outEl.className = "clash-outcome failed";
        outEl.textContent = pa.clash.reactMode === "palm_block"
          ? `PHASING! Solar Palm pulls the Tile Stone into place, but ${atkCard.name} phases straight through it to hit ${defender.name} for ${atkDmg} direct HP DMG!`
          : `PHASING! ${defCard.name} activates its defensive effect, but ${atkCard.name} phases straight through to hit ${defender.name} for ${atkDmg} direct HP DMG!`;
      } else if (succeeded && effReactKind === "BLOCK") {
        outEl.className = "clash-outcome success";
        if (pa.clash.reactMode === "palm_block" && pa.clash.palmBlockPlan) {
          const pbp = pa.clash.palmBlockPlan;
          const st = objectById(pbp.stoneId);
          const stHp = st ? st.hp : 0;
          const stDmg = atkCard.id === "solar_palm" ? 0 : atkDmg;
          const remHp = Math.max(0, stHp - stDmg);
          const placeLbl = coordLabel(pbp.placeRow, pbp.placeCol);
          const bounceTxt = pbp.mode === "lunge" ? ` & forces ${attacker.name} back to ${coordLabel(pbp.bounceRow, pbp.bounceCol)}` : "";
          outEl.textContent = remHp > 0
            ? `BLOCK SUCCESS! Solar Palm pulls Tile Stone → ${placeLbl} to absorb ${atkCard.name} (${remHp}/${st ? st.maxHp : stHp} HP left, 0 DMG to ${defender.name})${bounceTxt}!`
            : `BLOCK SUCCESS! Solar Palm pulls Tile Stone → ${placeLbl} to absorb ${atkCard.name} (shatters, 0 overflow DMG to ${defender.name})${bounceTxt}!`;
        } else if (defCard.id === "tile_stone") {
          const plan = pa.clash.stonePlan || getTileStoneReactionPlan(pa, defender);
          if (plan && plan.usable) {
            const stHp = calcTileStoneHp(defender, tileAt(plan.placeRow, plan.placeCol) === "metal");
            const stDmg = atkCard.id === "solar_palm" ? 0 : atkDmg;
            const remHp = Math.max(0, stHp - stDmg);
            const placeLbl = coordLabel(plan.placeRow, plan.placeCol);
            const bounceTxt = plan.mode === "lunge" ? ` & forces ${attacker.name} back to ${coordLabel(plan.bounceRow, plan.bounceCol)}` : "";
            outEl.textContent = remHp > 0
              ? `BLOCK SUCCESS! Tile Stone placed at ${placeLbl} absorbs ${atkCard.name} (${remHp}/${stHp} HP left, 0 DMG to ${defender.name})${bounceTxt}!`
              : `BLOCK SUCCESS! Tile Stone placed at ${placeLbl} absorbs ${atkCard.name} and shatters (0 overflow DMG to ${defender.name})${bounceTxt}!`;
          } else {
            outEl.textContent = `BLOCK SUCCESS! Tile Stone completely blocks ${atkCard.name} (0 DMG to ${defender.name})!`;
          }
        } else {
          const blk = calcReactionBlockPower(defCard, defender, atkDmg);
          const chip = Math.max(0, atkDmg - blk);
          outEl.textContent = defCard.halfDamageBlock
            ? (chip > 0
                ? `BLOCK SUCCESS! ${defCard.name} halves ${atkSourceName} (blocks ${blk} DMG) — ${defender.name} takes ${chip} chip DMG!`
                : `BLOCK SUCCESS! ${defCard.name} completely negates ${atkSourceName} (${atkDmg} DMG)!`)
            : (chip > 0
                ? `BLOCK SUCCESS! ${defCard.name} blocks ${blk} DMG — ${defender.name} takes ${chip} chip DMG!`
                : `BLOCK SUCCESS! ${defCard.name} (${blk} Power) completely negates ${atkSourceName} (${atkDmg} DMG)!`);
        }
      } else if (succeeded && effReactKind === "COUNTER") {
        const isHeavyShot = Boolean(isDeflectShot && atkCard.heavyShot);
        const defDmg = isDeflectShot ? (isHeavyShot ? 0 : atkDmg) : calcCardDamage(defCard, defender, false);
        const stunSuffix = (!pa.isStoneSlam && !isHeavyShot && defCard.counterStun) ? ` & STUNS ${attacker.name} (skips next turn)!` : "!";
        outEl.className = "clash-outcome success";
        outEl.textContent = pa.isStoneSlam
          ? (defCard.id === "solar_palm"
              ? `STOP SUCCESS! ${defender.name} stops the incoming Tile Stone in its tracks with ${defCard.name} (0 DMG taken, no push afterward)!`
              : `STOP SUCCESS! ${defender.name} stops the incoming Tile Stone with ${defCard.name}, dealing ${defDmg} DMG to it (0 DMG taken, no push afterward)!`)
          : isDeflectShot
            ? (isHeavyShot
                ? `DEFLECT SUCCESS! ${defender.name} knocks aside the HEAVY ${atkCard.name} harmlessly (no return damage · ${defCard.name} kept)!`
                : `DEFLECT SUCCESS! ${defender.name} reflects ${atkCard.name} back at ${attacker.name} for ${defDmg} Shot DMG (${defCard.name} kept)${stunSuffix}`)
            : `COUNTER SUCCESS! ${defender.name} avoids damage & hits ${attacker.name} with ${defCard.name} for ${defDmg} DMG${stunSuffix}`;
        if (pa.pulledFrom) {
          const origLbl = coordLabel(pa.pulledFrom.row, pa.pulledFrom.col);
          if (isLocalPlayerSide(pa.defenderId)) {
            outEl.textContent += ` Choose whether to return to ${origLbl} for free:`;
            const row = document.createElement("div");
            row.className = "dodge-dir-row";
            const retBtn = document.createElement("button");
            retBtn.type = "button";
            retBtn.className = "dodge-dir-btn";
            retBtn.textContent = `↩ Return to ${origLbl} (Free)`;
            retBtn.addEventListener("click", () => resolveReactionContinue(true));
            const stayBtn = document.createElement("button");
            stayBtn.type = "button";
            stayBtn.className = "end-turn-btn";
            stayBtn.textContent = `Stay at ${coordLabel(defender.row, defender.col)}`;
            stayBtn.addEventListener("click", () => resolveReactionContinue(false));
            row.appendChild(retBtn);
            row.appendChild(stayBtn);
            actEl.style.justifyContent = "center";
            actEl.appendChild(row);
          } else {
            outEl.textContent += ` Waiting for ${defender.name} to choose Stay or Return to ${origLbl}…`;
          }
          return;
        }
      } else if (succeeded && effReactKind === "DODGE") {
        outEl.className = "clash-outcome success";
        outEl.textContent = defCard.stationaryDodge
          ? (!defender.demonTime
              ? `DEMON TIME DODGE SUCCESS! ${defender.name} evades in place & unlocks DEMON TIME until start of next turn!`
              : `DEMON TIME DODGE SUCCESS! ${defender.name} avoids all damage in place!`)
          : `DODGE SUCCESS! ${defender.name} avoids all damage!`;
      } else if (!succeeded && effReactKind === "COUNTER" && defCard.counterStyle === "CRUSH") {
        const defDmg = calcCardDamage(defCard, defender, false);
        outEl.className = "clash-outcome failed";
        outEl.textContent = pa.isStoneSlam
          ? `CRUSH COUNTER FAILED — MUTUAL IMPACT! The Pushed Tile Stone slams ${defender.name} for ${atkDmg} DMG AND ${defCard.name} STILL strikes the stone for ${defDmg} DMG!`
          : `CRUSH COUNTER FAILED — MUTUAL IMPACT! ${attacker.name} hits for ${atkDmg} DMG AND ${defender.name}'s ${defCard.name} STILL strikes back for ${defDmg} DMG!`
          + (gainedPractice ? ` Training Mat granted a Practice Copy of ${defCard.name} (Reaction-only)!` : "");
      } else {
        outEl.className = "clash-outcome failed";
        const keptNote = (isDeflectShot || (effReactKind === "BLOCK" && defCard.keepOnBlockReaction))
          ? ` (${defCard.name} not consumed!)`
          : "";
        outEl.textContent = `${isDeflectShot ? "DEFLECT" : effReactKind} FAILED! ${attacker.name}'s ${atkSourceName} hits ${defender.name} for ${atkDmg} DMG!${keptNote}`
          + (gainedPractice ? ` Training Mat granted a Practice Copy of ${defCard.name} (Reaction-only)!` : "");
      }

      const contBtn = document.createElement("button");
      contBtn.type = "button";
      contBtn.className = "end-turn-btn";
      contBtn.textContent = "Continue";
      contBtn.addEventListener("click", () => resolveReactionContinue(false));
      actEl.appendChild(contBtn);
    }

    playNextAttempt();
  }

  function applyBlockResult(attacker, defender, atkCard, chipDmg) {
    if (chipDmg > 0) {
      defender.hp = Math.max(0, defender.hp - chipDmg);
    }
    state.hitFx = {
      row: defender.row,
      col: defender.col,
      text: chipDmg > 0 ? `BLK -${chipDmg}` : "BLOCKED!",
      fxType: "block",
      framesLeft: 48,
      maxFrames: 48
    };
    if (chipDmg > 0) {
      pushLog(`${defender.name} took ${chipDmg} chip DMG (${defender.hp}/${defender.maxHp} HP).`);
      if (defender.hp <= 0) {
        state.winnerId = isPhantasmObject(attacker) ? "phantasms" : attacker.id;
        pushLog(state.winnerId === "phantasms" ? "Phantasms win the battle!" : `${attacker.name} wins the battle!`);
        refreshReachable();
        syncUI();
        return;
      }
      // Feral Swipe 33% free follow-up strike if the attack dealt damage!
      if (atkCard && atkCard.doubleHitChance && Math.random() < atkCard.doubleHitChance) {
        pushLog(`⚡ Rapid follow-up! ${attacker.name} lunged in for a free second ${atkCard.name}!`);
        applyDamageHit(attacker, defender, atkCard, "attack", false, { isFollowUp: true, skipPush: true });
        return;
      }
    } else {
      pushLog(`${defender.name} negated all damage from ${atkCard.name}!`);
    }
    if (resumePveAiQueueIfPending()) return;
    if (onTutorialReactionResolved()) return;
    syncUI();
  }

  function applyDamageHit(dealer, victim, card, fxType, isShot = false, opts = {}) {
    const rawDmg = (opts && Number.isFinite(opts.dmgOverride)) ? opts.dmgOverride : calcCardDamage(card, dealer, isShot);
    let finalDmg = rawDmg;
    let absorbed = 0;
    let shatteredBarrier = 0;
    let phasedThrough = false;

    const effPhasing = Boolean(card.phasing || (opts && opts.reflectedPhasing));
    const effBuff = effectiveDefenseBuff(victim);
    if (effBuff > 0) {
      if (effPhasing) {
        // PHASING completely ignores barriers and hits HP directly!
        phasedThrough = true;
      } else if (card.shatterBarrierFullDmg && rawDmg > effBuff) {
        // Vulcan Sledge: if damage exceeds enemy's barrier, shatter barrier with ZERO damage reduction!
        shatteredBarrier = effBuff;
        victim.defenseBuff = 0;
        victim.defenseBuffType = null;
      } else {
        absorbed = Math.min(rawDmg, effBuff);
        finalDmg = rawDmg - absorbed;
        victim.defenseBuff = Math.max(0, effBuff - absorbed);
      if (victim.defenseBuff === 0) victim.defenseBuffType = null;
      }
    }

    victim.hp = Math.max(0, victim.hp - finalDmg);

    const isBracedNegate = absorbed > 0 && finalDmg === 0;
    state.hitFx = {
      row: victim.row,
      col: victim.col,
      text: phasedThrough
        ? `PHASE -${finalDmg}`
        : shatteredBarrier > 0
          ? `CRUSH -${finalDmg}`
          : isBracedNegate
            ? "BRACED! 0"
            : absorbed > 0
              ? `DEF -${finalDmg}`
              : fxType === "counter"
                ? `CTR -${finalDmg}`
                : `-${finalDmg}`,
      fxType: phasedThrough ? "abyss" : absorbed > 0 ? "block" : fxType,
      framesLeft: 48,
      maxFrames: 48
    };

    const verb = (opts && opts.reflectedName)
      ? `deflected ${opts.reflectedName} back with`
      : fxType === "counter"
        ? "countered with"
        : isShot
          ? "shot with"
          : "hit with";
    if (phasedThrough) {
      pushLog(`${dealer.name} ${verb} ${card.name} (PHASING) — bypassed ${victim.name}'s ${effBuff} DEF barrier for ${finalDmg} direct HP DMG! (${victim.hp}/${victim.maxHp} HP)`);
    } else if (shatteredBarrier > 0) {
      pushLog(`${dealer.name}'s ${card.name} SHATTERED ${victim.name}'s ${shatteredBarrier} DEF barrier with NO reduction for ${finalDmg} DMG! (${victim.hp}/${victim.maxHp} HP)`);
    } else if (absorbed > 0) {
      pushLog(`${victim.name}'s Brace Buff absorbed ${absorbed} DMG from ${opts && opts.reflectedName ? opts.reflectedName : card.name}! Took ${finalDmg} DMG (${victim.hp}/${victim.maxHp} HP).`);
    } else {
      pushLog(`${dealer.name} ${verb} ${card.name} for ${finalDmg} DMG! (${victim.name}: ${victim.hp}/${victim.maxHp} HP)`);
    }

    if (victim.hp <= 0) {
      if (isPhantasmObject(victim)) {
        state.objects = state.objects.filter((o) => o.id !== victim.id);
        syncDroneHuntLocks();
        pushLog(`${victim.name} was defeated!`);
        if (checkPveVictory()) return;
        if (resumePveAiQueueIfPending()) return;
        refreshReachable();
        syncUI();
        return;
      }
      state.winnerId = isPhantasmObject(dealer) ? "phantasms" : dealer.id;
      pushLog(state.winnerId === "phantasms" ? "Phantasms win the battle!" : `${dealer.name} wins the battle!`);
      refreshReachable();
      syncUI();
      return;
    }

    // Feral Swipe 33% free follow-up hit if the first strike dealt damage!
    if (card.doubleHitChance && fxType === "attack" && !(opts && opts.isFollowUp) && finalDmg > 0 && victim.hp > 0) {
      if (Math.random() < card.doubleHitChance) {
        pushLog(`⚡ Rapid follow-up! ${dealer.name} lashed out with a free second ${card.name}!`);
        applyDamageHit(dealer, victim, card, "attack", false, { isFollowUp: true, skipPush: true });
        return;
      }
    }

    // Hawk Knife HUNT debuff: hitting the target marks them HUNTED for 1 turn (all SHOTs vs them become SMART & HOMING!)
    if (card.appliesHunt && !isShot && !(opts && opts.reflectedName)) {
      victim.hunted = true;
      victim.huntedBy = dealer.id;
      victim.huntedAppliedTurn = state.turnNumber;
      victim.huntedSource = "knife";
      pushLog(`${victim.name} is now HUNTED by ${dealer.name} for 1 turn — all SHOT attacks against them become SMART & HOMING!`);
    }

    // Solar Palm (optional 2px) / Vulcan Sledge (forced 3px or edge; skippable & +2px in Siege Mode!) PUSH on hit!
    if (card.canPush && !(opts && opts.skipPush)) {
      offerSolarPalmPush(dealer.id, victim.id, card, Boolean(opts && opts.fromSiege));
      return;
    }

    // Shadow Scythe Unlimited Teleport: optional return to origin space on hit!
    if (card.teleportAnywhere && !isShot && fxType === "attack" && opts && opts.teleportedFrom && !opts.skipPush) {
      const origin = opts.teleportedFrom;
      if ((dealer.row !== origin.row || dealer.col !== origin.col) && !isMassiveAt(origin.row, origin.col)) {
        state.pushChoice = {
          pushKind: "teleport_return",
          pusherId: dealer.id,
          targetId: victim.id,
          options: [{ row: origin.row, col: origin.col }],
          forced: false,
          cardName: card.name
        };
        pushLog(`${dealer.name} struck with ${card.name} — click ${coordLabel(origin.row, origin.col)} to teleport back, or press Stay Here!`);
        refreshReachable();
        syncUI();
        return;
      }
    }

    // Solar Fangs Melee Lunge: optional Jump-Out to any non-Massive space within 2px of target on hit!
    if (card.id === "solar_fangs" && !isShot && fxType === "attack" && opts && opts.isLunge && !opts.skipPush) {
      const jumpOpts = getPushTilesForTarget(victim, 4);
      if (jumpOpts.length > 0) {
        state.pushChoice = {
          pushKind: "jump_out",
          pusherId: dealer.id,
          targetId: victim.id,
          options: jumpOpts,
          forced: false,
          cardName: card.name
        };
        pushLog(`${dealer.name} landed a Solar Fangs Lunge — click any highlighted space within 2px of ${victim.name} to Jump-Out, or Skip!`);
        refreshReachable();
        syncUI();
        return;
      }
    }

    if (resumePveAiQueueIfPending()) return;
    if (onTutorialReactionResolved()) return;
    syncUI();
  }

  function openCardModal(mode) {
    if (state.busy || state.winnerId || state.pendingAttack || state.magnetChoice || state.pushChoice) return;
    if (!areOnlineClassesReady()) return;
    const viewerSide = isOnline() ? net.localSide : state.activeSide;
    const viewerUnit = state.units[viewerSide];
    if (mode === "hand" && isMyTurn() && (isOnTileType(viewerUnit, "void") || state.hasBracedThisTurn)) return;
    if (state.statsEditorUnitId) closeStatsModal();
    if (net.modalOpen) closeMpModal();
    if (net.chatOpen) closeChatModal();
    exitAdminBoardModes();
    state.quickStepActive = false;
    state.quickStepHandIndex = null;
    state.quickStepCommandId = null;
    state.quickStepDeckIndex = null;
    state.quickStepQuickDrawHandIndex = null;
    state.quickStepQuickDrawCommandId = null;
    state.quickStepRecallInfo = null;
    state.tileStonePlaceActive = false;
    state.tileStonePlaceSrc = null;
    state.dronePlaceActive = false;
    state.dronePlaceSrc = null;
    state.droneRepositionActive = false;
    state.quickDrawHandIndex = null;
    state.quickDrawCommandId = null;
    state.quickDrawFromRecall = null;
    state.palmApproach = null;
    state.actionConfirm = null;
    state.attackTargetChoice = null;
    state.attackTargetSelect = null;
    state.retrievalSource = null;
    state.returnSelectedIndices = [];
    state.touchPendingMove = null;
    state.touchEntityTooltipId = null;
    state.modalMode = mode;
    hideEntityTooltip();
    hideCursorTooltip();
    hideMobileSpacePopup(false);
    hideModalCardInspect();
    renderCardModal();
    deckOverlayEl.classList.add("open");
    deckOverlayEl.setAttribute("aria-hidden", "false");
    refreshReachable();
    syncUI();
  }

  function closeCardModal() {
    state.modalMode = null;
    state.quickDrawHandIndex = null;
    state.quickDrawCommandId = null;
    state.quickDrawFromRecall = null;
    state.palmApproach = null;
    state.actionConfirm = null;
    state.attackTargetChoice = null;
    state.attackTargetSelect = null;
    state.retrievalSource = null;
    state.returnSelectedIndices = [];
    hideCursorTooltip();
    hideModalCardInspect();
    deckOverlayEl.classList.remove("open");
    deckOverlayEl.setAttribute("aria-hidden", "true");
  }

  function buildActionCardDetails(user, target, card, opts = {}) {
    const isCmd = Boolean(opts.isCommand);
    const copyKind = opts.copyKind || null;
    const canAct = Boolean(opts.canAct);
    const canQuickStep = getCardinalNeighbors(user.row, user.col).length > 0;
    const used = isCmd && isCommandUsed(user, card.id);
    const cdLbl = isCmd ? commandCooldownLabel(user, card.id) : null;
    const ctaUsed = cdLbl === "USED LAST TURN" ? "Cooldown (Used Last Turn)" : "Used This Turn";
    const isPractice = !isCmd && copyKind === "practice";
    const spendWord = isCmd ? "COMMAND" : copyKind ? "VANISHES" : "DISCARDS";

    const cmdPillRow = isCmd
      ? `<div class="card-tags-row"><span class="card-tag-pill ${used ? "tag-command-used" : "tag-command"}">${used ? cdLbl : "COMMAND"}</span></div>`
      : (copyKind ? `<div class="card-tags-row">${copyTagPillHtml(copyKind)}</div>` : "");
    const usedCls = isCmd
      ? (" card-command" + (used ? " card-command-used" : ""))
      : (copyKind ? ` card-${copyKind}` : "");

    let displayName = card.name;
    let cardCls = usedCls;
    let statLine = "";
    let statCls = "";
    let ctaLabel = "";
    let ctaColor = "";
    let playable = true;
    let statusNote = isCmd
      ? "Permanent Command · Locks next turn on use · Never discarded."
      : copyKind
        ? `${copyKindLabel(copyKind)} temporary copy · Vanishes on use.`
        : "Card in Hand · Sent to Discard Pile after use.";

    if (card.kind === "melee") {
      const isMeleeOnly = !isCmd && copyKind === "melee_only";
      const isShotOnly = !isCmd && copyKind === "shot_only";
      const enemyInfo = getEnemyAttackInfo(user, target, card, copyKind);
      const objTargets = getAttackableObjectsForCard(user, card, copyKind);
      const strike = enemyInfo.strike;
      const asThrow = enemyInfo.asShot;
      const anyTarget = enemyInfo.canHit || objTargets.length > 0;
      const dmg = calcCardDamage(card, user, isCmd ? (asThrow && !(!enemyInfo.canHit && objTargets.length > 0 && !objTargets[0].asShot)) : asThrow);
      const distHalf = calcGridDistHalf(user.row, user.col, target.row, target.col);
      cardCls = (asThrow ? " card-shot" : "") + usedCls;
      playable = !used && !isPractice && anyTarget;
      statCls = asThrow ? "shot" : "";
      statLine = asThrow
        ? `${dmg} ${card.statLabel}-based SHOT DMG`
        : `${dmg} ${card.statLabel}-based DMG`;
      if (used) {
        ctaLabel = ctaUsed;
      } else if (isPractice) {
        ctaLabel = "Reaction Only (Vanishes on Use)";
      } else if (!anyTarget) {
        const effLunge = (card.lungeHalf || 0) + siegeRangeBonusHalf(user);
        const effPull = (card.pullRangeHalf || 0) + siegeRangeBonusHalf(user);
        ctaLabel = enemyInfo.losBlocked
          ? "Blocked by Tile Stone (LOS)"
          : card.teleportByMp
            ? `Out of Teleport Range (>${formatMp(user.mpHalf)}px)`
            : card.pullRangeHalf
              ? `Out of Pull Range (>${formatMp(effPull)}px)`
              : `Out of Range (>${formatMp(effLunge)}px)`;
      } else if (!enemyInfo.canHit && objTargets.length > 0) {
        const hasPhantasm = objTargets.some((ot) => ot.isPhantasm);
        ctaLabel = hasPhantasm
          ? `▶ TARGET PHANTASM (${isCmd ? "CMD" : spendWord})`
          : card.id === "solar_palm"
            ? `▶ PUSH / PULL TILE STONE (${isCmd ? "CMD" : spendWord})`
            : `▶ TARGET TILE STONE (${isCmd ? "CMD" : spendWord})`;
      } else if (isShotOnly) {
        ctaLabel = `▶ THROW SHOT (${formatMp(distHalf)}px · VANISHES)`;
      } else if (asThrow) {
        ctaLabel = `▶ THROW SHOT (${spendWord})`;
      } else if (strike.isTeleport) {
        ctaLabel = `▶ TELEPORT ${formatMp(strike.costHalf)}px (0 MP${isCmd ? " · CMD" : ""})`;
      } else if (strike.isPullOnly) {
        ctaLabel = `▶ PULL / REEL ${formatMp(strike.costHalf)}px (${isCmd ? "CMD" : spendWord})`;
      } else if (strike.isLunge) {
        ctaLabel = (card.canPull && enemyInfo.canPullEnemy)
          ? `▶ LUNGE / PULL ${formatMp(strike.costHalf)}px`
          : `▶ LUNGE ${formatMp(strike.costHalf)}px (${isCmd ? "COMMAND" : isMeleeOnly ? "VANISHES" : "0 MP"})`;
      } else {
        ctaLabel = `▶ ATTACK (${spendWord})`;
      }
    } else if (card.kind === "shot") {
      const enemyInfo = getEnemyAttackInfo(user, target, card, copyKind);
      const objTargets = getAttackableObjectsForCard(user, card, copyKind);
      const craterTiles = card.crater ? getCraterableEmptyTiles(user, card, copyKind) : [];
      const anyTarget = enemyInfo.canHit || objTargets.length > 0 || craterTiles.length > 0;
      const dmg = calcCardDamage(card, user, true);
      const distHalf = calcGridDistHalf(user.row, user.col, target.row, target.col);
      const rangePen = getShotRangePenalty(card, user, target, true);
      const penTag = rangePen.defBonus > 0 ? " (-2 PRB)" : "";
      cardCls = " card-shot" + usedCls;
      playable = !used && !isPractice && anyTarget;
      statCls = "shot";
      statLine = `${dmg} ${card.statLabel}-based DMG`;
      ctaColor = "#fed7aa";
      ctaLabel = used
        ? ctaUsed
        : isPractice
          ? "Reaction Only"
          : !anyTarget
            ? "Blocked by Tile Stone (LOS)"
            : (!enemyInfo.canHit && objTargets.length === 0 && craterTiles.length > 0)
              ? `▶ CRATER EMPTY SPACE${isCmd ? " (CMD)" : ""}`
              : (!enemyInfo.canHit && objTargets.length > 0)
                ? (objTargets.some((ot) => ot.isPhantasm) ? `▶ SHOOT PHANTASM${isCmd ? " (CMD)" : ""}` : `▶ SHOOT TILE STONE${isCmd ? " (CMD)" : ""}`)
                : card.crater
                  ? `▶ FIRE SHOT / CRATER (${formatMp(distHalf)}px${penTag}${isCmd ? " · CMD" : ""})`
                  : `▶ FIRE SHOT (${formatMp(distHalf)}px${penTag}${isCmd ? " · CMD" : ""})`;
    } else if (card.kind === "object" && card.objectKind === "scout_drone") {
      const hasDrone = Boolean(getUnitScoutDrone(user.id));
      const canPlace = !hasDrone && getScoutDronePlacementTiles(user).length > 0;
      cardCls = " card-object" + usedCls;
      playable = !used && !isPractice && canPlace;
      statCls = "object";
      statLine = "120 HP · LOW HOVER DEPLOY";
      ctaColor = "#bfdbfe";
      ctaLabel = used
        ? ctaUsed
        : hasDrone
          ? "Drone Already Active (Max 1)"
          : canPlace
            ? `▶ DEPLOY ADJACENT (${spendWord})`
            : "No Open Adjacent Space";
    } else if (card.kind === "object") {
      const canPlace = getTileStonePlacementTiles(user).length > 0;
      const stoneHp = calcTileStoneHp(user, false);
      const onMetal = isOnTileType(user, "metal");
      cardCls = " card-object" + usedCls;
      playable = !used && !isPractice && canPlace;
      statCls = "object";
      statLine = `${stoneHp} STR-based HP${onMetal ? " (+100)" : ""}`;
      ctaColor = "#cbd5e1";
      ctaLabel = used
        ? ctaUsed
        : canPlace
          ? `▶ PLACE ADJACENT (${spendWord})`
          : "No Open Adjacent Space";
    } else if (card.kind === "movement") {
      cardCls = " card-dodge" + usedCls;
      playable = !used && !isPractice && canQuickStep;
      statCls = "dodge";
      statLine = "0 MP STEP";
      ctaColor = "#a5f3fc";
      ctaLabel = used
        ? ctaUsed
        : isPractice
          ? "Reaction Only"
          : canQuickStep
            ? `▶ MOVE FREE (${spendWord})`
            : "No Open Space";
    } else if (card.kind === "utility") {
      const deckAvail = getDeckCardGroups(user, (cid) => cid !== "quick_draw");
      const totalInDeck = deckAvail.reduce((sum, g) => sum + g.count, 0);
      cardCls = " card-utility" + usedCls;
      playable = !used && !isPractice && totalInDeck > 0;
      statCls = "utility";
      statLine = "PLAY FROM DECK";
      ctaColor = "#e9d5ff";
      ctaLabel = used
        ? ctaUsed
        : totalInDeck > 0
          ? `▶ CHOOSE FROM DECK${isCmd ? " (CMD)" : ""}`
          : "Deck Empty";
    } else if (card.id === "card_return") {
      const eligCount = getEligibleReturnDiscardIndices(user).length;
      const retAmt = Math.min(3, eligCount);
      cardCls = " card-retrieval" + usedCls;
      playable = !used && !isPractice && eligCount > 0;
      statCls = "retrieval";
      statLine = "RETURN 3 CARDS";
      ctaColor = "#99f6e4";
      ctaLabel = used
        ? ctaUsed
        : eligCount > 0
          ? `▶ PICK ${retAmt} FROM DISCARD${isCmd ? " (CMD)" : ""}`
          : "No Eligible Discards";
    } else if (card.id === "emergency_recall") {
      const discGrps = getDiscardCardGroups(user, (cid) => !isRetrievalCard(cid));
      const totalElig = discGrps.reduce((sum, g) => sum + g.count, 0);
      cardCls = " card-retrieval" + usedCls;
      playable = !used && !isPractice && totalElig > 0;
      statCls = "retrieval";
      statLine = "PLAY FROM DISCARD";
      ctaColor = "#99f6e4";
      ctaLabel = used
        ? ctaUsed
        : totalElig > 0
          ? `▶ CHOOSE FROM DISCARD${isCmd ? " (CMD)" : ""}`
          : "No Eligible Discards";
    } else if (card.kind === "drone_cmd") {
      const drone = getUnitScoutDrone(user.id);
      cardCls = " card-utility" + usedCls;
      if (card.id === "drone_lock") {
        const inRange = isPveMode()
          ? Boolean(drone && getLivingPhantasms().some((ph) => isDroneLockTargetInRange(drone, ph)))
          : Boolean(drone && isDroneLockTargetInRange(drone, target));
        const alreadyLocked = !isPveMode() && Boolean(drone && drone.lockedTargetId === target.id && target.hunted && target.huntedSource === "drone");
        playable = !used && Boolean(drone) && inRange;
        displayName = "Lock Target";
        statCls = "utility";
        statLine = drone && drone.airborne ? "FULL FIELD (AIRBORNE)" : "3px SCAN (LOW HOVER)";
        ctaColor = "#bfdbfe";
        ctaLabel = used
          ? ctaUsed
          : !inRange
            ? "Target > 3px (Take to Skies!)"
            : alreadyLocked
              ? "▶ REFRESH HUNT LOCK"
              : isPveMode()
                ? "▶ LOCK PHANTASM (HUNT)"
                : `▶ LOCK ${target.name.toUpperCase()} (HUNT)`;
      } else if (card.id === "drone_reposition") {
        const moveOpts = drone ? getScoutDroneRepositionTiles(drone) : [];
        playable = !used && Boolean(drone) && moveOpts.length > 0;
        displayName = "Reposition";
        statCls = "dodge";
        statLine = "UP TO 2px MOVE";
        ctaColor = "#a5f3fc";
        ctaLabel = used ? ctaUsed : moveOpts.length > 0 ? "▶ MOVE DRONE (2px)" : "No Open Space";
      } else {
        const isAir = Boolean(drone && drone.airborne);
        const blockedBelow = isAir && drone && isMassiveAt(drone.row, drone.col, drone.id);
        playable = !used && Boolean(drone) && !blockedBelow;
        displayName = isAir ? "Hover Low" : "Take to the Skies";
        statCls = "object";
        statLine = isAir ? "DROP TO LOW HOVER" : "ASCEND TO AIRBORNE";
        ctaColor = "#e2e8f0";
        ctaLabel = used
          ? ctaUsed
          : blockedBelow
            ? "Blocked by Tile Stone Below!"
            : isAir
              ? "▶ LOWER TO LOW HOVER"
              : "▶ TAKE TO THE SKIES";
      }
    } else if (card.buffKind === "demon_time") {
      playable = !used && !isPractice && !state.hasAttackedThisTurn;
      cardCls = " card-dodge" + usedCls;
      statCls = "dodge";
      statLine = "ULTRA INSTINCT DODGE";
      ctaColor = playable ? "#f0abfc" : "#94a3b8";
      ctaLabel = used
        ? ctaUsed
        : isPractice
          ? "Reaction Only"
          : playable
            ? `▶ ACTIVATE (${copyKind ? "VANISHES · LOCKS ACTIONS" : "LOCKS ACTIONS"})`
            : "Locked (Attacked)";
    } else if (card.buffKind === "siege_mode") {
      const alreadySiege = Boolean(user.siegeState);
      playable = !used && !isPractice && !alreadySiege;
      cardCls = " card-block" + usedCls;
      statCls = "block";
      statLine = "25 HP/t · ROOTED · +2px RANGE";
      ctaColor = playable ? "#d8b4fe" : "#94a3b8";
      ctaLabel = used
        ? ctaUsed
        : alreadySiege
          ? (user.siegeState === "setup" ? "Setting Up (Next Turn)" : "Siege Mode Active")
          : `▶ BEGIN SETUP (${spendWord})`;
    } else {
      const blk = calcBlockPower(card, user);
      playable = !used && !isPractice && !state.hasAttackedThisTurn;
      cardCls = " card-block" + usedCls;
      statCls = "block";
      statLine = `+${blk} STR-based DEF${isOnTileType(user, "metal") ? " (+50)" : ""}`;
      ctaColor = playable ? "#e2e8f0" : "#94a3b8";
      ctaLabel = used
        ? ctaUsed
        : isPractice
          ? "Reaction Only"
          : playable
            ? `▶ BRACE (${isCmd ? "COMMAND · LOCKS ACTIONS" : copyKind ? "VANISHES · LOCKS ACTIONS" : "LOCKS ACTIONS"})`
            : "Locked (Attacked)";
    }

    if (!canAct) {
      playable = false;
      statusNote = "Opponent's turn — inspecting card details (actions unlock on your turn).";
    } else if (!playable) {
      statusNote = ctaLabel;
    }

    let chipText = "";
    let chipCls = "";
    if (isCmd) {
      chipText = used ? (cdLbl === "USED LAST TURN" ? "CD" : "USED") : "CMD";
      chipCls = used ? "used" : "cmd";
    } else if (copyKind) {
      chipText = copyKind === "shot_only" ? "SHOT" : copyKind === "melee_only" ? "MELEE" : copyKind === "practice" ? "PRAC" : copyKind === "illusory" ? "ILLUS" : "TEST";
      chipCls = "copy";
    }

    return {
      displayName,
      cardCls,
      tagsHtml: cardTagsHtml(card, copyKind),
      badgeHtml: cmdPillRow,
      statLine,
      statCls,
      flavor: card.flavor || "",
      ctaLabel: canAct ? ctaLabel : "Opponent's Turn (Inspecting)",
      ctaColor,
      playable,
      used,
      statusNote,
      chipText,
      chipCls
    };
  }

  function buildCardInfoParts(cardId, user) {
    const card = BATTLE_CARDS[cardId];
    if (!card) return null;
    let powerText = "";
    let powerCls = "";
    const flavor = card.flavor || "";
    if (card.kind === "melee") {
      const dmg = calcCardDamage(card, user, false);
      const throwNote = card.throwable ? ` · Throw: ${calcCardDamage(card, user, true)} ${card.statLabel}-based SHOT` : "";
      powerText = `${dmg} ${card.statLabel}-based DMG${throwNote}`;
    } else if (card.kind === "shot") {
      const dmg = calcCardDamage(card, user, true);
      powerText = `${dmg} ${card.statLabel}-based DMG`;
      powerCls = "shot";
    } else if (card.kind === "movement") {
      powerText = "0 MP STEP";
      powerCls = "dodge";
    } else if (card.kind === "utility") {
      powerText = "PLAY FROM DECK";
      powerCls = "utility";
    } else if (card.id === "card_return") {
      powerText = "RETURN 3 CARDS";
      powerCls = "retrieval";
    } else if (card.id === "emergency_recall") {
      powerText = "PLAY FROM DISCARD";
      powerCls = "retrieval";
    } else if (card.kind === "object" && card.objectKind === "scout_drone") {
      powerText = "120 HP · AIRBORNE DRONE (MAX 1)";
      powerCls = "object";
    } else if (card.kind === "object") {
      const hpVal = calcTileStoneHp(user, false);
      const reinf = isOnTileType(user, "metal") ? " (+100)" : "";
      powerText = `${hpVal} STR-based HP${reinf}`;
      powerCls = "object";
    } else if (card.buffKind === "demon_time") {
      powerText = "ULTRA INSTINCT DODGE";
      powerCls = "dodge";
    } else if (card.buffKind === "siege_mode") {
      powerText = "25 HP/t BARRIER · ROOTED · +2px RANGE";
      powerCls = "block";
    } else if (card.kind === "drone_cmd") {
      powerText = "SCOUT DRONE COMMAND";
      powerCls = "utility";
    } else {
      const preBlk = calcBlockPower(card, user);
      const reinf = isOnTileType(user, "metal") ? " (+50)" : "";
      powerText = `+${preBlk} STR-based DEF${reinf}`;
      powerCls = "block";
    }
    return { card, powerText, powerCls, descHtml: flavor };
  }

  function showModalCardInspect(cardId, user, hintText) {
    if (!deckInspectBarEl) return;
    const info = buildCardInfoParts(cardId, user);
    if (!info) return;
    deckInspectBarEl.classList.remove("hidden");
    deckInspectBarEl.innerHTML = `
      <div class="dib-top">
        <div class="dib-title-row">
          ${cardTagsHtml(info.card)}
          <span class="dib-name">${info.card.name}</span>
          <span class="dib-power ${info.powerCls}">${info.powerText}</span>
        </div>
        <button type="button" class="dib-close" aria-label="Close card details">✕</button>
      </div>
      <div class="dib-desc">${info.descHtml}</div>
      ${hintText ? `<div class="dib-hint">${hintText}</div>` : ""}
    `;
    const closeBtn = deckInspectBarEl.querySelector(".dib-close");
    if (closeBtn) closeBtn.addEventListener("click", hideModalCardInspect);
  }

  function hideModalCardInspect() {
    if (!deckInspectBarEl) return;
    deckInspectBarEl.classList.add("hidden");
    deckInspectBarEl.innerHTML = "";
  }

  function attachCardHoverTooltip(el, cardId, user, hintText) {
    const onMove = (e) => {
      if (lastPointerType === "touch") return;
      showCardTooltip(cardId, user, hintText, e.clientX, e.clientY);
    };
    el.addEventListener("mouseenter", onMove);
    el.addEventListener("mousemove", onMove);
    el.addEventListener("mouseleave", hideCursorTooltip);
  }

  function appendTouchInfoButton(containerEl, cardId, user, hintText) {
    const infoBtn = document.createElement("span");
    infoBtn.className = "touch-info-btn";
    infoBtn.setAttribute("role", "button");
    infoBtn.setAttribute("tabindex", "0");
    infoBtn.setAttribute("aria-label", `Inspect ${BATTLE_CARDS[cardId].name}`);
    infoBtn.textContent = "i";
    infoBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      e.preventDefault();
      showModalCardInspect(cardId, user, hintText);
    });
    containerEl.appendChild(infoBtn);
  }

  function renderCardModal() {
    if (!state.modalMode) return;
    const viewerSide = isOnline() ? net.localSide : state.activeSide;
    const user = state.units[viewerSide];
    const canAct = isMyTurn();
    const titleEl = document.getElementById("deck-modal-title");
    const subEl = document.getElementById("deck-modal-sub");
    const dlBanner = document.getElementById("deck-dl-banner");
    const grid = document.getElementById("deck-cards");
    grid.innerHTML = "";

    const dlLimit = user.dlBudget || 1;
    if (canAct && user.stagedDownloads.length > 0 && (state.modalMode === "deck" || state.modalMode === "hand")) {
      dlBanner.classList.remove("hidden");
      dlBanner.innerHTML = "";
      const lbl = document.createElement("span");
      lbl.textContent = `⬇ Queued (${user.stagedDownloads.length}/${dlLimit}) — locks on End Turn:`;
      const chips = document.createElement("div");
      chips.className = "dl-chips";
      user.stagedDownloads.forEach((dIdx) => {
        const cid = user.deck[dIdx];
        if (!cid) return;
        const chip = document.createElement("button");
        chip.type = "button";
        chip.className = "dl-chip";
        chip.title = "Click to de-select download";
        chip.innerHTML = `<span>${BATTLE_CARDS[cid].name}</span><span>✕</span>`;
        chip.addEventListener("click", () => toggleStageDownload(dIdx, true));
        chips.appendChild(chip);
      });
      dlBanner.appendChild(lbl);
      dlBanner.appendChild(chips);
    } else {
      dlBanner.classList.add("hidden");
      dlBanner.innerHTML = "";
    }

    if (state.modalMode === "deck") {
      grid.className = "deck-cards compact-list";
      const testDeck = isTestDeckUnit(user);
      const dlCount = user.stagedDownloads.length;
      const atTurnCap = dlCount >= dlLimit;
      const atHandCap = user.hand.length + dlCount >= HAND_MAX_SIZE;
      const canSelectMore = canAct && !atTurnCap && !atHandCap;
      const carryNote = user.dlCarryHalf > 0
        ? " · +1 bonus next turn"
        : (user.turnStartDlCarryHalf > 0 ? " · +1 TAC bonus active!" : "");
      titleEl.textContent = testDeck
        ? `${user.name} TESTER Deck (${user.deck.length}/${getDeckMaxSize(user)} · ∞ TEST)`
        : `${user.name} Deck (${user.deck.length}/${getDeckMaxSize(user)})`;
      if (!canAct) {
        subEl.textContent = isHost() && net.status === "waiting"
          ? "Waiting for Player 2 to join — browsing your Deck (actions unlock once connected)."
          : "Opponent's turn — inspecting your Deck (downloads unlock on your turn).";
      } else if (testDeck) {
        subEl.textContent = atTurnCap
          ? `TESTER Deck: Queued ${dlLimit}/${dlLimit} TEST copies (vanish on use; locks on End Turn)${carryNote}. Click − or a chip to remove.`
          : atHandCap
            ? `TESTER Deck: Hand capacity full (${HAND_MAX_SIZE}/${HAND_MAX_SIZE} w/ queued). Remove a queued card or play from Hand.`
            : `TESTER Deck: Click any card multiple times to queue TEST copies (${dlCount}/${dlLimit}${carryNote}). TEST copies vanish on use!`;
      } else if (atTurnCap) {
        subEl.textContent = `Selected ${dlLimit}/${dlLimit} cards (locks on End Turn)${carryNote}. Click a selected card to de-select.`;
      } else if (atHandCap) {
        subEl.textContent = `Hand capacity full (${HAND_MAX_SIZE}/${HAND_MAX_SIZE} w/ queued). De-select or use a card from Hand first.`;
      } else {
        subEl.textContent = `Click names to queue Download (${dlCount}/${dlLimit}${carryNote}). Click again to de-select.`;
      }

      if (user.deck.length === 0) {
        const empty = document.createElement("div");
        empty.className = "empty-pile-msg";
        empty.textContent = "Deck is empty — all cards have been downloaded.";
        grid.appendChild(empty);
        return;
      }

      user.deck.forEach((cardId, idx) => {
        const card = BATTLE_CARDS[cardId];
        const stagedCount = testDeck
          ? user.stagedDownloads.filter((i) => i === idx).length
          : (user.stagedDownloads.includes(idx) ? 1 : 0);
        const isSelected = stagedCount > 0;
        const btn = document.createElement("button");
        btn.type = "button";
        const typeCls = getCardDeckListClasses(card);
        const stateCls = isSelected ? " selected-dl" : (canSelectMore ? "" : " locked");
        btn.className = "deck-name-item" + typeCls + stateCls;
        btn.setAttribute("aria-disabled", (isSelected || canSelectMore) ? "false" : "true");
        const nameSpan = document.createElement("span");
        nameSpan.textContent = card.name;
        const rightWrap = document.createElement("span");
        rightWrap.className = "deck-item-right";
        if (isSelected) {
          const mark = document.createElement("span");
          mark.className = "dl-mark";
          mark.textContent = testDeck ? `⬇ ×${stagedCount}` : "⬇ ✕";
          rightWrap.appendChild(mark);
          if (testDeck && canAct) {
            const minus = document.createElement("span");
            minus.className = "dl-minus-btn";
            minus.title = "Remove 1 queued copy";
            minus.textContent = "−";
            minus.addEventListener("click", (ev) => {
              ev.stopPropagation();
              toggleStageDownload(idx, true);
            });
            rightWrap.appendChild(minus);
          }
        }

        const hint = testDeck
          ? (canSelectMore
              ? `Click to queue ${stagedCount > 0 ? "another" : "a"} TEST copy (${dlCount + 1}/${dlLimit} · vanishes on use)${stagedCount > 0 ? "; click − to remove" : ""}`
              : isSelected
                ? `Limit reached (${dlCount}/${dlLimit}) — click to remove 1 queued copy`
                : `Limit reached (${dlCount}/${dlLimit}) — remove a queued card to swap`)
          : isSelected
            ? "Queued for download — click to de-select (locks on End Turn)"
            : canSelectMore
              ? `Click to select for Download (${dlCount + 1}/${dlLimit} · arrives next turn)`
              : atTurnCap
                ? `Download limit reached (${dlLimit}/${dlLimit}) — de-select one to swap`
                : `Hand capacity full (${HAND_MAX_SIZE}/${HAND_MAX_SIZE})`;
        appendTouchInfoButton(rightWrap, cardId, user, hint);
        btn.appendChild(nameSpan);
        btn.appendChild(rightWrap);
        attachCardHoverTooltip(btn, cardId, user, hint);

        btn.addEventListener("click", () => {
          if (canAct && (isSelected || canSelectMore)) toggleStageDownload(idx);
        });
        grid.appendChild(btn);
      });
      return;
    }

    if (state.modalMode === "attack_target" && state.attackTargetChoice) {
      const tc = state.attackTargetChoice;
      const card = BATTLE_CARDS[tc.cardId];
      const target = state.units[opponentIdOf(viewerSide)];
      dlBanner.classList.remove("hidden");
      dlBanner.innerHTML = "";
      const backBtn = document.createElement("button");
      backBtn.type = "button";
      backBtn.className = "qd-back-btn";
      backBtn.textContent = tc.src.kind === "quick_draw" ? "← Back to Quick Draw" : tc.src.kind === "recall" ? "← Back to Emergency Recall" : "← Back to Actions";
      backBtn.addEventListener("click", () => {
        state.attackTargetChoice = null;
        state.modalMode = tc.src.kind === "quick_draw" ? "quick_draw" : tc.src.kind === "recall" ? "emergency_recall" : "hand";
        renderCardModal();
      });
      const sameSpaceStone = tc.enemyInfo.canHit
        ? tc.objTargets.find((ot) => ot.obj.row === target.row && ot.obj.col === target.col)
        : null;
      const note = document.createElement("span");
      note.textContent = sameSpaceStone
        ? `Multiple targets share ${coordLabel(target.row, target.col)} — choose whether to target ${target.name} or the Intangible Tile Stone!`
        : `Choose your target for ${card.name}!`;
      dlBanner.appendChild(backBtn);
      dlBanner.appendChild(note);

      titleEl.textContent = sameSpaceStone
        ? `${card.name} — Choose Target in ${coordLabel(target.row, target.col)}`
        : `${card.name} — Select Target`;
      subEl.textContent = card.id === "solar_palm"
        ? (sameSpaceStone
            ? `${target.name} and an Intangible Tile Stone share ${coordLabel(target.row, target.col)}! Pick which target to strike, PUSH, or PULL.`
            : "Solar Palm deals 0 DMG to Tile Stones and lets you PUSH or PULL them!")
        : "Target your opponent (requires Line of Sight for Shots) or attack a Tile Stone to chip/shatter it.";
      grid.className = "deck-cards";

      if (tc.enemyInfo.canHit) {
        const dmg = calcCardDamage(card, user, tc.enemyInfo.asShot);
        if (card.canPull && tc.enemyInfo.canPullEnemy) {
          const strike = tc.enemyInfo.strike;
          if (!tc.enemyInfo.pullOnly) {
            const lungeBtn = document.createElement("button");
            lungeBtn.type = "button";
            lungeBtn.className = "battle-card";
            lungeBtn.innerHTML = `
              <div class="card-tags-row"><span class="card-tag-pill tag-lunge">LUNGE · ENEMY</span></div>
              <span class="card-name">Lunge ${target.name} (${coordLabel(target.row, target.col)})</span>
              <span class="card-dmg-stat">${dmg} ${card.statLabel}-based DMG</span>
              <span class="card-desc">Lunge ${formatMp(strike.costHalf)}px (0 MP) into ${target.name}'s space and strike!</span>
              <span class="card-cta">▶ LUNGE &amp; STRIKE</span>
            `;
            lungeBtn.addEventListener("click", () => {
              const cur = state.attackTargetChoice;
              state.attackTargetChoice = null;
              launchAttackCard(cur.cardId, cur.src, "lunge");
            });
            grid.appendChild(lungeBtn);
          }

          const pullBtn = document.createElement("button");
          pullBtn.type = "button";
          pullBtn.className = "battle-card";
          pullBtn.style.borderColor = "rgba(232, 121, 249, 0.65)";
          pullBtn.innerHTML = `
            <div class="card-tags-row"><span class="card-tag-pill tag-pull">PULL · ENEMY</span></div>
            <span class="card-name">Reel ${target.name} (${coordLabel(target.row, target.col)})</span>
            <span class="card-dmg-stat">${dmg} ${card.statLabel}-based DMG</span>
            <span class="card-desc">Pull ${target.name} into your space (${coordLabel(user.row, user.col)}) and strike!</span>
            <span class="card-cta" style="color:#f5d0fe">▶ PULL &amp; STRIKE</span>
          `;
          pullBtn.addEventListener("click", () => {
            const cur = state.attackTargetChoice;
            state.attackTargetChoice = null;
            launchAttackCard(cur.cardId, cur.src, "pull");
          });
          grid.appendChild(pullBtn);
        } else {
          const enemyBtn = document.createElement("button");
          enemyBtn.type = "button";
          enemyBtn.className = "battle-card" + (tc.enemyInfo.asShot ? " card-shot" : "");
          enemyBtn.innerHTML = `
            <div class="card-tags-row"><span class="card-tag-pill ${tc.enemyInfo.asShot ? "tag-shot" : ""}">${tc.enemyInfo.asShot ? "SHOT · ENEMY" : "MELEE · ENEMY"}</span></div>
            <span class="card-name">${target.name} (${coordLabel(target.row, target.col)})</span>
            <span class="card-dmg-stat${tc.enemyInfo.asShot ? " shot" : ""}">${dmg} ${card.statLabel}-based DMG</span>
            <span class="card-desc">Target ${target.name} (${target.hp}/${target.maxHp} HP).</span>
            <span class="card-cta">${tc.enemyInfo.asShot ? "▶ FIRE AT ENEMY" : "▶ STRIKE ENEMY"}</span>
          `;
          enemyBtn.addEventListener("click", () => {
            const cur = state.attackTargetChoice;
            state.attackTargetChoice = null;
            launchAttackCard(cur.cardId, cur.src, "lunge");
          });
          grid.appendChild(enemyBtn);
        }
      } else if (tc.enemyInfo.losBlocked) {
        const blockedBtn = document.createElement("button");
        blockedBtn.type = "button";
        blockedBtn.className = "battle-card card-shot";
        blockedBtn.disabled = true;
        blockedBtn.innerHTML = `
          <div class="card-tags-row"><span class="card-tag-pill tag-massive">LOS BLOCKED</span></div>
          <span class="card-name">${target.name} (${coordLabel(target.row, target.col)})</span>
          <span class="card-dmg-stat shot">LINE OF SIGHT BLOCKED</span>
          <span class="card-desc">A Tile Stone stands between you and ${target.name}. Destroy or shove it out of the way!</span>
          <span class="card-cta">Blocked by Cover</span>
        `;
        grid.appendChild(blockedBtn);
      }

      tc.objTargets.forEach((ot) => {
        const stone = ot.obj;
        const lbl = coordLabel(stone.row, stone.col);
        if (isPhantasmObject(stone)) {
          const dmg = calcCardDamage(card, user, ot.asShot);
          const pBtn = document.createElement("button");
          pBtn.type = "button";
          pBtn.className = "battle-card" + (ot.asShot ? " card-shot" : "");
          pBtn.innerHTML = `
            <div class="card-tags-row"><span class="card-tag-pill tag-phantasm">PHANTASM</span></div>
            <span class="card-name">${stone.name} (${lbl})</span>
            <span class="card-dmg-stat${ot.asShot ? " shot" : ""}">${stone.hp}/${stone.maxHp} HP · -${dmg} DMG</span>
            <span class="card-desc">${dmg >= stone.hp ? "Defeats this Phantasm immediately!" : `Deals ${dmg} DMG (${stone.hp - dmg}/${stone.maxHp} HP left).`}</span>
            <span class="card-cta">▶ ${ot.asShot ? "SHOOT" : ot.pullInfo ? "PULL & STRIKE" : "STRIKE"} ${stone.name.toUpperCase()}</span>
          `;
          pBtn.addEventListener("click", () => {
            const cur = state.attackTargetChoice;
            state.attackTargetChoice = null;
            launchObjectAttackCard(cur.cardId, cur.src, stone.id, ot.pullInfo ? "pull" : "attack");
          });
          grid.appendChild(pBtn);
          return;
        }
        if (isScoutDroneObject(stone)) {
          const dmg = calcCardDamage(card, user, ot.asShot);
          const dBtn = document.createElement("button");
          dBtn.type = "button";
          dBtn.className = "battle-card card-shot";
          const altPill = stone.airborne
            ? `<span class="card-tag-pill tag-airborne">AIRBORNE</span>`
            : `<span class="card-tag-pill tag-drone">LOW HOVER</span>`;
          dBtn.innerHTML = `
            <div class="card-tags-row">${altPill}<span class="card-tag-pill tag-detect">DRONE</span></div>
            <span class="card-name">${stone.name || "Scout Drone"} (${lbl})</span>
            <span class="card-dmg-stat shot">${stone.hp}/${stone.maxHp} HP · -${dmg} DMG</span>
            <span class="card-desc">${ot.asShot ? "Auto-dodges incoming SHOTs using owner's MBL!" : "Hovering low — direct MELEE hit (cannot dodge)!"}</span>
            <span class="card-cta">▶ ${ot.asShot ? "SHOOT" : "STRIKE"} SCOUT DRONE</span>
          `;
          dBtn.addEventListener("click", () => {
            const cur = state.attackTargetChoice;
            state.attackTargetChoice = null;
            launchObjectAttackCard(cur.cardId, cur.src, stone.id, "attack");
          });
          grid.appendChild(dBtn);
          return;
        }
        const intang = isObjectIntangible(stone);
        const mimicName = (TILE_META[stone.mimicTile || "concrete"] && TILE_META[stone.mimicTile || "concrete"].label) || "Concrete Tile";
        const statePill = intang
          ? `<span class="card-tag-pill tag-intangible">INTANGIBLE</span>`
          : `<span class="card-tag-pill tag-massive">MASSIVE</span>`;
        if (card.id === "solar_palm") {
          if (ot.strike && ot.strike.canHit) {
            const pushBtn = document.createElement("button");
            pushBtn.type = "button";
            pushBtn.className = "battle-card card-object";
            pushBtn.innerHTML = `
              <div class="card-tags-row"><span class="card-tag-pill tag-push">PUSH</span>${statePill}</div>
              <span class="card-name">Push ${intang ? "Intangible " : ""}Tile Stone (${lbl})</span>
              <span class="card-dmg-stat object">${stone.hp}/${stone.maxHp} HP · ${mimicName}</span>
              <span class="card-desc">Shove this Tile Stone up to 2px (0 DMG)! ${intang ? "Becomes solid off Fog; fills Void Spaces or falls through Cloud Spaces." : `Deals up to ${Math.min(stone.hp, calcCardDamage(card, user, false))} DMG (capped by Solar Palm / Stone HP) to non-HEAVY targets it slams into (reactable).`}</span>
              <span class="card-cta" style="color:#fed7aa">▶ PUSH TILE STONE</span>
            `;
            pushBtn.addEventListener("click", () => {
              const cur = state.attackTargetChoice;
              state.attackTargetChoice = null;
              launchObjectAttackCard(cur.cardId, cur.src, stone.id, "push");
            });
            grid.appendChild(pushBtn);
          }
          if (ot.pullInfo) {
            const pullBtn = document.createElement("button");
            pullBtn.type = "button";
            pullBtn.className = "battle-card card-object";
            pullBtn.style.borderColor = "rgba(232, 121, 249, 0.65)";
            pullBtn.innerHTML = `
              <div class="card-tags-row"><span class="card-tag-pill tag-pull">PULL</span>${statePill}</div>
              <span class="card-name">Pull ${intang ? "Intangible " : ""}Tile Stone (${lbl})</span>
              <span class="card-dmg-stat object">${stone.hp}/${stone.maxHp} HP · ${mimicName}</span>
              <span class="card-desc">Reel this Tile Stone to ${coordLabel(ot.pullInfo.landRow, ot.pullInfo.landCol)} (0 DMG)!</span>
              <span class="card-cta" style="color:#f5d0fe">▶ PULL TILE STONE</span>
            `;
            pullBtn.addEventListener("click", () => {
              const cur = state.attackTargetChoice;
              state.attackTargetChoice = null;
              launchObjectAttackCard(cur.cardId, cur.src, stone.id, "pull");
            });
            grid.appendChild(pullBtn);
          }
        } else {
          const dmg = calcCardDamage(card, user, ot.asShot);
          const oBtn = document.createElement("button");
          oBtn.type = "button";
          oBtn.className = "battle-card card-object";
          oBtn.innerHTML = `
            <div class="card-tags-row"><span class="card-tag-pill tag-object">STRUCTURE</span>${statePill}</div>
            <span class="card-name">Tile Stone (${lbl})</span>
            <span class="card-dmg-stat object">${stone.hp}/${stone.maxHp} HP · -${dmg} DMG</span>
            <span class="card-desc">${dmg >= stone.hp ? "Destroys this Tile Stone immediately!" : `Reduces Tile Stone to ${stone.hp - dmg}/${stone.maxHp} HP.`} (Mimics ${mimicName})</span>
            <span class="card-cta">▶ ${ot.asShot ? "SHOOT" : "STRIKE"} TILE STONE</span>
          `;
          oBtn.addEventListener("click", () => {
            const cur = state.attackTargetChoice;
            state.attackTargetChoice = null;
            launchObjectAttackCard(cur.cardId, cur.src, stone.id, "attack");
          });
          grid.appendChild(oBtn);
        }
      });
      return;
    }

    if (state.modalMode === "palm_approach" && state.palmApproach) {
      const pa = state.palmApproach;
      const card = BATTLE_CARDS[pa.cardId];
      const target = state.units[opponentIdOf(viewerSide)];
      const dmg = calcCardDamage(card, user, false);
      dlBanner.classList.remove("hidden");
      dlBanner.innerHTML = "";
      const backBtn = document.createElement("button");
      backBtn.type = "button";
      backBtn.className = "qd-back-btn";
      backBtn.textContent = pa.src.kind === "quick_draw" ? "← Back to Quick Draw" : pa.src.kind === "recall" ? "← Back to Emergency Recall" : "← Back to Actions";
      backBtn.addEventListener("click", () => {
        state.palmApproach = null;
        state.modalMode = pa.src.kind === "quick_draw" ? "quick_draw" : pa.src.kind === "recall" ? "emergency_recall" : "hand";
        renderCardModal();
      });
      const note = document.createElement("span");
      note.textContent = `${target.name} is ${pa.distStr}px away — choose LUNGE or PULL (REEL)!`;
      dlBanner.appendChild(backBtn);
      dlBanner.appendChild(note);

      titleEl.textContent = `${card.name} — Choose Approach`;
      subEl.textContent = `${dmg} STR-based DMG · Target at ${pa.toLabel}`;
      grid.className = "palm-approach-grid";

      const lungeBtn = document.createElement("button");
      lungeBtn.type = "button";
      lungeBtn.className = "battle-card";
      lungeBtn.innerHTML = `
        <div class="card-tags-row"><span class="card-tag-pill tag-lunge">LUNGE</span></div>
        <span class="card-name">Lunge to ${pa.toLabel}</span>
        <span class="card-dmg-stat">${dmg} STR-based DMG</span>
        <span class="card-desc">Move ${pa.fromLabel} → ${pa.toLabel} (0 MP) into ${target.name}'s space and strike!</span>
        <span class="card-cta">▶ LUNGE &amp; STRIKE</span>
      `;
      lungeBtn.addEventListener("click", () => {
        const cur = state.palmApproach;
        state.palmApproach = null;
        launchAttackCard(cur.cardId, cur.src, "lunge");
      });

      const pullBtn = document.createElement("button");
      pullBtn.type = "button";
      pullBtn.className = "battle-card";
      pullBtn.style.borderColor = "rgba(232, 121, 249, 0.65)";
      pullBtn.innerHTML = `
        <div class="card-tags-row"><span class="card-tag-pill tag-pull">PULL / REEL</span></div>
        <span class="card-name">Reel ${target.name} to ${pa.fromLabel}</span>
        <span class="card-dmg-stat">${dmg} STR-based DMG</span>
        <span class="card-desc">Pull ${target.name} ${pa.toLabel} → ${pa.fromLabel} into your space and strike! (If they Counter, they can return to ${pa.toLabel} free.)</span>
        <span class="card-cta" style="color:#f5d0fe">▶ PULL &amp; STRIKE</span>
      `;
      pullBtn.addEventListener("click", () => {
        const cur = state.palmApproach;
        state.palmApproach = null;
        launchAttackCard(cur.cardId, cur.src, "pull");
      });

      grid.appendChild(lungeBtn);
      grid.appendChild(pullBtn);
      return;
    }

    if (state.modalMode === "action_confirm" && state.actionConfirm) {
      const ac = state.actionConfirm;
      const target = state.units[opponentIdOf(viewerSide)];
      const isCmd = ac.kind === "command";
      const entry = !isCmd ? user.hand[ac.handIdx] : null;
      const cardId = isCmd ? ac.cardId : (entry !== undefined ? handCardId(entry) : null);
      const copyKind = !isCmd && entry !== undefined ? handCopyKind(entry) : null;
      const card = cardId ? BATTLE_CARDS[cardId] : null;
      if (!card) {
        state.actionConfirm = null;
        state.modalMode = "hand";
        renderCardModal();
        return;
      }
      const det = buildActionCardDetails(user, target, card, { isCommand: isCmd, copyKind, canAct });

      dlBanner.classList.remove("hidden");
      dlBanner.innerHTML = "";
      const backTopBtn = document.createElement("button");
      backTopBtn.type = "button";
      backTopBtn.className = "qd-back-btn";
      backTopBtn.textContent = "← Back to Actions";
      backTopBtn.addEventListener("click", () => {
        state.actionConfirm = null;
        state.modalMode = "hand";
        hideCursorTooltip();
        renderCardModal();
      });
      const bannerNote = document.createElement("span");
      bannerNote.textContent = isCmd
        ? `Confirm Command (${getUnitClass(user).name}) · Permanent 1/turn`
        : `Confirm Action from Hand (${user.hand.length}/${HAND_MAX_SIZE})`;
      dlBanner.appendChild(backTopBtn);
      dlBanner.appendChild(bannerNote);

      titleEl.textContent = `Confirm — ${det.displayName}`;
      subEl.textContent = "Review card details below before activating.";
      grid.className = "deck-cards action-confirm-view";

      const panel = document.createElement("div");
      panel.className = "action-confirm-card" + det.cardCls;
      panel.innerHTML = `
        ${det.tagsHtml}
        ${det.badgeHtml}
        <div class="action-confirm-name">${det.displayName}</div>
        <div class="action-confirm-stat${det.statCls ? " " + det.statCls : ""}">${det.statLine}</div>
        <div class="action-confirm-flavor">${det.flavor}</div>
        <div class="action-confirm-status${det.playable ? "" : " blocked"}">${det.statusNote}</div>
      `;

      const actionsRow = document.createElement("div");
      actionsRow.className = "action-confirm-actions";

      const cancelBtn = document.createElement("button");
      cancelBtn.type = "button";
      cancelBtn.className = "qd-back-btn";
      cancelBtn.textContent = "← Back";
      cancelBtn.addEventListener("click", () => {
        state.actionConfirm = null;
        state.modalMode = "hand";
        hideCursorTooltip();
        renderCardModal();
      });

      const confirmBtn = document.createElement("button");
      confirmBtn.type = "button";
      confirmBtn.id = "btn-confirm-action";
      confirmBtn.className = "action-confirm-use-btn";
      confirmBtn.disabled = !det.playable;
      confirmBtn.textContent = det.ctaLabel;
      if (det.playable && det.ctaColor) confirmBtn.style.color = det.ctaColor;
      confirmBtn.addEventListener("click", () => {
        if (!det.playable) return;
        state.actionConfirm = null;
        if (isCmd) playCommandCard(cardId);
        else playHandCard(ac.handIdx);
      });

      actionsRow.appendChild(cancelBtn);
      actionsRow.appendChild(confirmBtn);
      panel.appendChild(actionsRow);
      grid.appendChild(panel);
      return;
    }

    if (state.modalMode === "hand") {
      grid.className = "deck-cards actions-divided";
      const target = state.units[opponentIdOf(viewerSide)];
      const inRange = areSharingSpace();
      const lungeCheck = findLungePath(user, target, 4);
      const cls = getUnitClass(user);
      const cmdIds = getUnitCommands(user);
      titleEl.textContent = `${user.name} Actions · ${cls.name}`;
      subEl.textContent = !canAct
        ? "Opponent's turn — click any Command or Hand nametag to inspect its details."
        : state.hasAttackedThisTurn
          ? "Attacked this turn (Brace/Demon Time locked) · Click any nametag to view details & confirm."
          : inRange
            ? "Melee range! Click any Command or Hand nametag to view details & confirm."
            : lungeCheck
              ? `Lunge range (${formatMp(lungeCheck.costHalf)}px)! Click any nametag to view details & confirm.`
              : "Click any Command or Hand nametag to view its full details and confirm use.";

      // --- TOP SECTION: Permanent Class Commands as compact Deck-style nametags ---
      const cmdGroup = document.createElement("div");
      cmdGroup.id = "tut-actions-cmd-group";
      cmdGroup.className = "actions-group" + (isTutorialMode() && tutPart() === 18 ? " tut-section-highlight" : "");
      const cmdHead = document.createElement("div");
      cmdHead.className = "actions-group-head commands-head";
      cmdHead.innerHTML = `<span>Commands · ${cls.name}</span><span class="actions-group-sub">Permanent · Locks next turn on use · Click to inspect &amp; confirm</span>`;
      cmdGroup.appendChild(cmdHead);

      const cmdGrid = document.createElement("div");
      cmdGrid.className = "actions-nametag-grid";
      cmdIds.forEach((cardId) => {
        const card = BATTLE_CARDS[cardId];
        if (!card) return;
        const det = buildActionCardDetails(user, target, card, { isCommand: true, canAct });
        const btn = document.createElement("button");
        btn.type = "button";
        const typeCls = getCardDeckListClasses(card);
        btn.className = "deck-name-item action-tag-item is-command" + typeCls + (det.playable ? "" : " action-unavailable");
        btn.setAttribute("data-action-kind", "command");
        btn.setAttribute("data-card-id", cardId);
        const nameSpan = document.createElement("span");
        nameSpan.textContent = det.displayName;
        const rightWrap = document.createElement("span");
        rightWrap.className = "deck-item-right";
        if (det.chipText) {
          const chip = document.createElement("span");
          chip.className = "action-tag-chip " + det.chipCls;
          chip.textContent = det.chipText;
          rightWrap.appendChild(chip);
        }
        btn.appendChild(nameSpan);
        btn.appendChild(rightWrap);
        btn.addEventListener("click", () => {
          if (!tutCanClickActions()) return;
          state.actionConfirm = { kind: "command", cardId };
          state.modalMode = "action_confirm";
          hideCursorTooltip();
          renderCardModal();
        });
        cmdGrid.appendChild(btn);
      });
      cmdGroup.appendChild(cmdGrid);
      grid.appendChild(cmdGroup);

      // --- BOTTOM SECTION: Cards in Hand as compact Deck-style nametags ---
      const handGroup = document.createElement("div");
      handGroup.id = "tut-actions-hand-group";
      handGroup.className = "actions-group" + (isTutorialMode() && tutPart() === 9 ? " tut-section-highlight" : "");
      const handHead = document.createElement("div");
      handHead.className = "actions-group-head";
      handHead.innerHTML = `<span>Cards in Hand (${user.hand.length}/${HAND_MAX_SIZE})</span><span class="actions-group-sub">Click any card nametag to inspect &amp; confirm</span>`;
      handGroup.appendChild(handHead);

      if (user.hand.length === 0) {
        const empty = document.createElement("div");
        empty.className = "empty-pile-msg";
        empty.textContent = "Hand is empty! Download cards from your Deck, or use a Command above.";
        handGroup.appendChild(empty);
        grid.appendChild(handGroup);
        return;
      }

      const handGrid = document.createElement("div");
      handGrid.className = "actions-nametag-grid";
      user.hand.forEach((entry, handIdx) => {
        const cardId = handCardId(entry);
        const copyKind = handCopyKind(entry);
        const card = BATTLE_CARDS[cardId];
        if (!card) return;
        const det = buildActionCardDetails(user, target, card, { isCommand: false, copyKind, canAct });
        const btn = document.createElement("button");
        btn.type = "button";
        const typeCls = getCardDeckListClasses(card);
        btn.className = "deck-name-item action-tag-item" + typeCls + (det.playable ? "" : " action-unavailable");
        btn.setAttribute("data-action-kind", "hand");
        btn.setAttribute("data-card-id", cardId);
        const nameSpan = document.createElement("span");
        nameSpan.textContent = det.displayName;
        const rightWrap = document.createElement("span");
        rightWrap.className = "deck-item-right";
        if (det.chipText) {
          const chip = document.createElement("span");
          chip.className = "action-tag-chip " + det.chipCls;
          chip.textContent = det.chipText;
          rightWrap.appendChild(chip);
        }
        btn.appendChild(nameSpan);
        btn.appendChild(rightWrap);
        btn.addEventListener("click", () => {
          if (!tutCanClickActions()) return;
          state.actionConfirm = { kind: "hand", handIdx };
          state.modalMode = "action_confirm";
          hideCursorTooltip();
          renderCardModal();
        });
        handGrid.appendChild(btn);
      });
      handGroup.appendChild(handGrid);
      grid.appendChild(handGroup);
      return;
    }

    if (state.modalMode === "card_return") {
      const eligible = getEligibleReturnDiscardIndices(user);
      const needed = Math.min(3, eligible.length);
      const selCount = state.returnSelectedIndices.length;

      dlBanner.classList.remove("hidden");
      dlBanner.innerHTML = "";
      const backBtn = document.createElement("button");
      backBtn.type = "button";
      backBtn.className = "qd-back-btn";
      backBtn.textContent = state.retrievalSource && state.retrievalSource.mode === "quick_draw" ? "← Back to Quick Draw" : "← Back to Actions";
      backBtn.addEventListener("click", () => {
        const wasQd = state.retrievalSource && state.retrievalSource.mode === "quick_draw";
        state.retrievalSource = null;
        state.returnSelectedIndices = [];
        state.modalMode = wasQd ? "quick_draw" : "hand";
        renderCardModal();
      });
      const note = document.createElement("span");
      note.textContent = `Selected ${selCount}/${needed} non-Retrieval card${needed === 1 ? "" : "s"} to return to Deck.`;
      const confirmBtn = document.createElement("button");
      confirmBtn.type = "button";
      confirmBtn.className = "retr-confirm-btn";
      confirmBtn.disabled = selCount !== needed || needed === 0;
      confirmBtn.textContent = `✓ Return ${selCount}/${needed} to Deck`;
      confirmBtn.addEventListener("click", confirmCardReturn);
      dlBanner.appendChild(backBtn);
      dlBanner.appendChild(note);
      dlBanner.appendChild(confirmBtn);

      grid.className = "deck-cards compact-list";
      titleEl.textContent = `${user.name} — Card Return (Discard → Deck)`;
      subEl.textContent = `Select ${needed} non-Retrieval card${needed === 1 ? "" : "s"} from Discard to return to Deck. Retrieval cards cannot be targeted.`;

      if (eligible.length === 0) {
        const empty = document.createElement("div");
        empty.className = "empty-pile-msg";
        empty.textContent = "No eligible non-Retrieval cards in Discard Pile.";
        grid.appendChild(empty);
        return;
      }

      user.discard.forEach((cardId, dIdx) => {
        const card = BATTLE_CARDS[cardId];
        const blocked = isRetrievalCard(cardId);
        const isSel = state.returnSelectedIndices.includes(dIdx);
        const canPick = !blocked && (isSel || selCount < needed);
        const btn = document.createElement("button");
        btn.type = "button";
        const typeCls = getCardDeckListClasses(card);
        const stateCls = isSel ? " selected-return" : (canPick ? "" : " locked");
        btn.className = "deck-name-item" + typeCls + stateCls;
        const nameSpan = document.createElement("span");
        nameSpan.textContent = card.name;
        const rightWrap = document.createElement("span");
        rightWrap.className = "deck-item-right";
        if (isSel) {
          const mark = document.createElement("span");
          mark.className = "dl-mark";
          mark.style.color = "#5eead4";
          mark.textContent = "↩ ✕";
          rightWrap.appendChild(mark);
        } else if (blocked) {
          const mark = document.createElement("span");
          mark.className = "dl-mark";
          mark.style.color = "#94a3b8";
          mark.textContent = "RETR";
          rightWrap.appendChild(mark);
        }
        const retrHint = blocked ? "Retrieval cards cannot be returned by Card Return" : isSel ? "Selected for return — click to de-select" : canPick ? "Click to select for return to Deck" : `Selection full (${needed}/${needed})`;
        appendTouchInfoButton(rightWrap, cardId, user, retrHint);
        btn.appendChild(nameSpan);
        btn.appendChild(rightWrap);
        attachCardHoverTooltip(btn, cardId, user, retrHint);
        btn.addEventListener("click", () => {
          if (blocked) return;
          const pos = state.returnSelectedIndices.indexOf(dIdx);
          if (pos !== -1) state.returnSelectedIndices.splice(pos, 1);
          else if (state.returnSelectedIndices.length < needed) state.returnSelectedIndices.push(dIdx);
          hideCursorTooltip();
          renderCardModal();
        });
        grid.appendChild(btn);
      });
      return;
    }

    if (state.modalMode === "emergency_recall") {
      dlBanner.classList.remove("hidden");
      dlBanner.innerHTML = "";
      const backBtn = document.createElement("button");
      backBtn.type = "button";
      backBtn.className = "qd-back-btn";
      backBtn.textContent = state.retrievalSource && state.retrievalSource.mode === "quick_draw" ? "← Back to Quick Draw" : "← Back to Actions";
      backBtn.addEventListener("click", () => {
        const wasQd = state.retrievalSource && state.retrievalSource.mode === "quick_draw";
        state.retrievalSource = null;
        state.modalMode = wasQd ? "quick_draw" : "hand";
        renderCardModal();
      });
      const note = document.createElement("span");
      note.textContent = "Pick a non-Retrieval card from Discard to play immediately (sacrifices Emergency Recall).";
      dlBanner.appendChild(backBtn);
      dlBanner.appendChild(note);

      grid.className = "deck-cards";
      const target = state.units[opponentIdOf(state.activeSide)];
      const canQuickStep = getCardinalNeighbors(user.row, user.col).length > 0;
      const groups = getDiscardCardGroups(user, (cid) => !isRetrievalCard(cid));
      titleEl.textContent = `${user.name} — Emergency Recall (from Discard)`;
      subEl.textContent = "Draw & immediately play any non-Retrieval card from your Discard Pile.";

      if (groups.length === 0) {
        const empty = document.createElement("div");
        empty.className = "empty-pile-msg";
        empty.textContent = "No eligible non-Retrieval cards in Discard Pile.";
        grid.appendChild(empty);
        return;
      }

      groups.forEach((grp) => {
        const card = BATTLE_CARDS[grp.cardId];
        const btn = document.createElement("button");
        btn.type = "button";
        const countPill = `<span class="card-tag-pill tag-disc-count">DISC ×${grp.count}</span>`;

        if (card.kind === "melee") {
          const enemyInfo = getEnemyAttackInfo(user, target, card, null);
          const objTargets = getAttackableObjectsForCard(user, card, null);
          const strike = enemyInfo.strike;
          const asThrow = enemyInfo.asShot;
          const anyTarget = enemyInfo.canHit || objTargets.length > 0;
          const dmg = calcCardDamage(card, user, asThrow && !(!enemyInfo.canHit && objTargets.length > 0 && !objTargets[0].asShot));
          btn.className = "battle-card" + (asThrow ? " card-shot" : "");
          btn.disabled = !anyTarget;
          const ctaLabel = !anyTarget
            ? (enemyInfo.losBlocked ? "Blocked by Tile Stone (LOS)" : card.teleportByMp ? `Out of Teleport Range (>${formatMp(user.mpHalf)}px)` : card.pullRangeHalf ? `Out of Pull Range (>${formatMp(card.pullRangeHalf)}px)` : `Out of Range (>${formatMp(card.lungeHalf)}px)`)
            : !enemyInfo.canHit && objTargets.length > 0
              ? (card.id === "solar_palm" ? "▶ PUSH / PULL TILE STONE (RECALL)" : "▶ TARGET TILE STONE (RECALL)")
              : asThrow
                ? "▶ THROW SHOT (RECALL)"
                : strike.isTeleport
                  ? `▶ TELEPORT ${formatMp(strike.costHalf)}px (0 MP · RECALL)`
                  : strike.isPullOnly
                    ? `▶ PULL / REEL ${formatMp(strike.costHalf)}px (RECALL)`
                    : strike.isLunge
                      ? (card.canPull && enemyInfo.canPullEnemy ? `▶ LUNGE / PULL ${formatMp(strike.costHalf)}px` : `▶ LUNGE ${formatMp(strike.costHalf)}px (RECALL)`)
                      : "▶ ATTACK (RECALL)";
          btn.innerHTML = `
            ${cardTagsHtml(card)}
            <div class="card-tags-row">${countPill}</div>
            <span class="card-name">${card.name}</span>
            <span class="card-dmg-stat${asThrow ? " shot" : ""}">${dmg} ${card.statLabel}-based${asThrow ? " SHOT" : ""} DMG</span>
            <span class="card-flavor">${card.flavor}</span>
            <span class="card-cta">${ctaLabel}</span>
          `;
        } else if (card.kind === "shot") {
          const dmg = calcCardDamage(card, user, true);
          const distHalf = calcGridDistHalf(user.row, user.col, target.row, target.col);
          btn.className = "battle-card card-shot";
          btn.innerHTML = `
            ${cardTagsHtml(card)}
            <div class="card-tags-row">${countPill}</div>
            <span class="card-name">${card.name}</span>
            <span class="card-dmg-stat shot">${dmg} ${card.statLabel}-based DMG</span>
            <span class="card-flavor">${card.flavor}</span>
            <span class="card-cta" style="color:#fed7aa">▶ FIRE SHOT (${formatMp(distHalf)}px · RECALL)</span>
          `;
        } else if (card.kind === "movement") {
          btn.className = "battle-card card-dodge";
          btn.disabled = !canQuickStep;
          btn.innerHTML = `
            ${cardTagsHtml(card)}
            <div class="card-tags-row">${countPill}</div>
            <span class="card-name">${card.name}</span>
            <span class="card-dmg-stat dodge">0 MP STEP</span>
            <span class="card-flavor">${card.flavor}</span>
            <span class="card-cta" style="color:#a5f3fc">${canQuickStep ? "▶ MOVE FREE (RECALL)" : "No Open Space"}</span>
          `;
        } else if (card.kind === "object" && card.objectKind === "scout_drone") {
          const hasDrone = Boolean(getUnitScoutDrone(user.id));
          const canPlace = !hasDrone && getScoutDronePlacementTiles(user).length > 0;
          btn.className = "battle-card card-object";
          btn.disabled = !canPlace;
          btn.innerHTML = `
            ${cardTagsHtml(card)}
            <div class="card-tags-row">${countPill}</div>
            <span class="card-name">${card.name}</span>
            <span class="card-dmg-stat object">120 HP · LOW HOVER DEPLOY</span>
            <span class="card-flavor">${card.flavor}</span>
            <span class="card-cta" style="color:#bfdbfe">${hasDrone ? "Drone Already Active (Max 1)" : canPlace ? "▶ DEPLOY ADJACENT (RECALL)" : "No Open Adjacent Space"}</span>
          `;
        } else if (card.kind === "object") {
          const canPlace = getTileStonePlacementTiles(user).length > 0;
          const stoneHp = calcTileStoneHp(user, false);
          btn.className = "battle-card card-object";
          btn.disabled = !canPlace;
          btn.innerHTML = `
            ${cardTagsHtml(card)}
            <div class="card-tags-row">${countPill}</div>
            <span class="card-name">${card.name}</span>
            <span class="card-dmg-stat object">${stoneHp} STR-based HP${isOnTileType(user, "metal") ? " (+100)" : ""}</span>
            <span class="card-flavor">${card.flavor}</span>
            <span class="card-cta" style="color:#cbd5e1">${canPlace ? "▶ PLACE ADJACENT (RECALL)" : "No Open Adjacent Space"}</span>
          `;
        } else if (card.kind === "utility") {
          const deckAvail = getDeckCardGroups(user, (cid) => cid !== "quick_draw");
          const totalInDeck = deckAvail.reduce((sum, g) => sum + g.count, 0);
          btn.className = "battle-card card-utility";
          btn.disabled = totalInDeck === 0;
          btn.innerHTML = `
            ${cardTagsHtml(card)}
            <div class="card-tags-row">${countPill}</div>
            <span class="card-name">${card.name}</span>
            <span class="card-dmg-stat utility">PLAY FROM DECK</span>
            <span class="card-flavor">${card.flavor}</span>
            <span class="card-cta" style="color:#e9d5ff">${totalInDeck > 0 ? "▶ PLAY FROM DECK (RECALL)" : "Deck Empty"}</span>
          `;
        } else if (card.buffKind === "demon_time") {
          const canUse = !state.hasAttackedThisTurn;
          btn.className = "battle-card card-dodge";
          btn.disabled = !canUse;
          btn.innerHTML = `
            ${cardTagsHtml(card)}
            <div class="card-tags-row">${countPill}</div>
            <span class="card-name">${card.name}</span>
            <span class="card-dmg-stat dodge">ULTRA INSTINCT DODGE</span>
            <span class="card-flavor">${card.flavor}</span>
            <span class="card-cta" style="color:${canUse ? "#f0abfc" : "#94a3b8"}">${canUse ? "▶ ACTIVATE (RECALL)" : "Locked (Attacked)"}</span>
          `;
        } else if (card.buffKind === "siege_mode") {
          const canUse = !user.siegeState;
          btn.className = "battle-card card-block";
          btn.disabled = !canUse;
          btn.innerHTML = `
            ${cardTagsHtml(card)}
            <div class="card-tags-row">${countPill}</div>
            <span class="card-name">${card.name}</span>
            <span class="card-dmg-stat block">25 HP/t · ROOTED · +2px RANGE</span>
            <span class="card-flavor">${card.flavor}</span>
            <span class="card-cta" style="color:${canUse ? "#d8b4fe" : "#94a3b8"}">${canUse ? "▶ BEGIN SETUP (RECALL)" : "Already Active/Setting Up"}</span>
          `;
        } else {
          const blk = calcBlockPower(card, user);
          const canBrace = !state.hasAttackedThisTurn;
          btn.className = "battle-card card-block";
          btn.disabled = !canBrace;
          btn.innerHTML = `
            ${cardTagsHtml(card)}
            <div class="card-tags-row">${countPill}</div>
            <span class="card-name">${card.name}</span>
            <span class="card-dmg-stat block">+${blk} STR-based DEF${isOnTileType(user, "metal") ? " (+50)" : ""}</span>
            <span class="card-flavor">${card.flavor}</span>
            <span class="card-cta" style="color:${canBrace ? "#e2e8f0" : "#94a3b8"}">${canBrace ? "▶ BRACE (RECALL)" : "Locked (Attacked)"}</span>
          `;
        }

        btn.addEventListener("click", () => playEmergencyRecallCard(grp.pickDiscardIdx));
        grid.appendChild(btn);
      });
      return;
    }

    if (state.modalMode === "quick_draw") {
      dlBanner.classList.remove("hidden");
      dlBanner.innerHTML = "";
      const backBtn = document.createElement("button");
      backBtn.type = "button";
      backBtn.className = "qd-back-btn";
      backBtn.textContent = state.quickDrawFromRecall ? "← Back to Emergency Recall" : "← Back to Actions";
      backBtn.addEventListener("click", () => {
        if (state.quickDrawFromRecall) {
          state.retrievalSource = state.quickDrawFromRecall.source;
          state.quickDrawFromRecall = null;
          state.modalMode = "emergency_recall";
        } else {
          state.quickDrawHandIndex = null;
          state.quickDrawCommandId = null;
          state.modalMode = "hand";
        }
        renderCardModal();
      });
      const note = document.createElement("span");
      note.textContent = state.quickDrawCommandId
        ? "Pick a card from your Deck to play immediately (uses Command: Quick Draw)."
        : "Pick a card from your Deck to play immediately (sacrifices Quick Draw).";
      dlBanner.appendChild(backBtn);
      dlBanner.appendChild(note);

      grid.className = "deck-cards";
      const target = state.units[opponentIdOf(state.activeSide)];
      const canQuickStep = getCardinalNeighbors(user.row, user.col).length > 0;
      const groups = getDeckCardGroups(user, (cid) => cid !== "quick_draw" && (!state.quickDrawFromRecall || !isRetrievalCard(cid)));
      titleEl.textContent = `${user.name} — Quick Draw from Deck`;
      subEl.textContent = isTestDeckUnit(user)
        ? "TESTER Deck: played card is a TEST copy that vanishes on use (stays in Deck)."
        : state.quickDrawCommandId
          ? "Command: Quick Draw locks for 1 turn; the chosen Deck card goes to Discard."
          : "Both Quick Draw and the chosen Deck card go to your Discard Pile.";

      if (groups.length === 0) {
        const empty = document.createElement("div");
        empty.className = "empty-pile-msg";
        empty.textContent = "No playable cards remaining in Deck.";
        grid.appendChild(empty);
        return;
      }

      groups.forEach((grp) => {
        const card = BATTLE_CARDS[grp.cardId];
        const btn = document.createElement("button");
        btn.type = "button";
        const countPill = `<span class="card-tag-pill tag-deck-count">DECK ×${grp.count}</span>`;

        if (card.kind === "melee") {
          const enemyInfo = getEnemyAttackInfo(user, target, card, null);
          const objTargets = getAttackableObjectsForCard(user, card, null);
          const strike = enemyInfo.strike;
          const asThrow = enemyInfo.asShot;
          const anyTarget = enemyInfo.canHit || objTargets.length > 0;
          const dmg = calcCardDamage(card, user, asThrow && !(!enemyInfo.canHit && objTargets.length > 0 && !objTargets[0].asShot));
          btn.className = "battle-card" + (asThrow ? " card-shot" : "");
          btn.disabled = !anyTarget;
          const ctaLabel = !anyTarget
            ? (enemyInfo.losBlocked ? "Blocked by Tile Stone (LOS)" : card.teleportByMp ? `Out of Teleport Range (>${formatMp(user.mpHalf)}px)` : card.pullRangeHalf ? `Out of Pull Range (>${formatMp(card.pullRangeHalf)}px)` : `Out of Range (>${formatMp(card.lungeHalf)}px)`)
            : !enemyInfo.canHit && objTargets.length > 0
              ? (card.id === "solar_palm" ? "▶ PUSH / PULL TILE STONE (QD)" : "▶ TARGET TILE STONE (QD)")
              : asThrow
                ? "▶ THROW SHOT (QUICK DRAW)"
                : strike.isTeleport
                  ? `▶ TELEPORT ${formatMp(strike.costHalf)}px (0 MP · QD)`
                  : strike.isPullOnly
                    ? `▶ PULL / REEL ${formatMp(strike.costHalf)}px (QD)`
                    : strike.isLunge
                      ? (card.canPull && enemyInfo.canPullEnemy ? `▶ LUNGE / PULL ${formatMp(strike.costHalf)}px` : `▶ LUNGE ${formatMp(strike.costHalf)}px (QUICK DRAW)`)
                      : "▶ ATTACK (QUICK DRAW)";
          btn.innerHTML = `
            ${cardTagsHtml(card)}
            <div class="card-tags-row">${countPill}</div>
            <span class="card-name">${card.name}</span>
            <span class="card-dmg-stat${asThrow ? " shot" : ""}">${dmg} ${card.statLabel}-based${asThrow ? " SHOT" : ""} DMG</span>
            <span class="card-flavor">${card.flavor}</span>
            <span class="card-cta">${ctaLabel}</span>
          `;
        } else if (card.kind === "shot") {
          const dmg = calcCardDamage(card, user, true);
          const distHalf = calcGridDistHalf(user.row, user.col, target.row, target.col);
          btn.className = "battle-card card-shot";
          btn.innerHTML = `
            ${cardTagsHtml(card)}
            <div class="card-tags-row">${countPill}</div>
            <span class="card-name">${card.name}</span>
            <span class="card-dmg-stat shot">${dmg} ${card.statLabel}-based DMG</span>
            <span class="card-flavor">${card.flavor}</span>
            <span class="card-cta" style="color:#fed7aa">▶ FIRE SHOT (${formatMp(distHalf)}px · QD)</span>
          `;
        } else if (card.kind === "movement") {
          btn.className = "battle-card card-dodge";
          btn.disabled = !canQuickStep;
          btn.innerHTML = `
            ${cardTagsHtml(card)}
            <div class="card-tags-row">${countPill}</div>
            <span class="card-name">${card.name}</span>
            <span class="card-dmg-stat dodge">0 MP STEP</span>
            <span class="card-flavor">${card.flavor}</span>
            <span class="card-cta" style="color:#a5f3fc">${canQuickStep ? "▶ MOVE FREE (QUICK DRAW)" : "No Open Space"}</span>
          `;
        } else if (card.kind === "object" && card.objectKind === "scout_drone") {
          const hasDrone = Boolean(getUnitScoutDrone(user.id));
          const canPlace = !hasDrone && getScoutDronePlacementTiles(user).length > 0;
          btn.className = "battle-card card-object";
          btn.disabled = !canPlace;
          btn.innerHTML = `
            ${cardTagsHtml(card)}
            <div class="card-tags-row">${countPill}</div>
            <span class="card-name">${card.name}</span>
            <span class="card-dmg-stat object">120 HP · LOW HOVER DEPLOY</span>
            <span class="card-flavor">${card.flavor}</span>
            <span class="card-cta" style="color:#bfdbfe">${hasDrone ? "Drone Already Active (Max 1)" : canPlace ? "▶ DEPLOY ADJACENT (QD)" : "No Open Adjacent Space"}</span>
          `;
        } else if (card.kind === "object") {
          const canPlace = getTileStonePlacementTiles(user).length > 0;
          const stoneHp = calcTileStoneHp(user, false);
          btn.className = "battle-card card-object";
          btn.disabled = !canPlace;
          btn.innerHTML = `
            ${cardTagsHtml(card)}
            <div class="card-tags-row">${countPill}</div>
            <span class="card-name">${card.name}</span>
            <span class="card-dmg-stat object">${stoneHp} STR-based HP${isOnTileType(user, "metal") ? " (+100)" : ""}</span>
            <span class="card-flavor">${card.flavor}</span>
            <span class="card-cta" style="color:#cbd5e1">${canPlace ? "▶ PLACE ADJACENT (QD)" : "No Open Adjacent Space"}</span>
          `;
        } else if (card.id === "card_return") {
          const eligCount = getEligibleReturnDiscardIndices(user).length;
          btn.className = "battle-card card-retrieval";
          btn.disabled = eligCount === 0;
          btn.innerHTML = `
            ${cardTagsHtml(card)}
            <div class="card-tags-row">${countPill}</div>
            <span class="card-name">${card.name}</span>
            <span class="card-dmg-stat retrieval">RETURN 3 CARDS</span>
            <span class="card-flavor">${card.flavor}</span>
            <span class="card-cta" style="color:#99f6e4">${eligCount > 0 ? "▶ PICK FROM DISCARD (QD)" : "No Eligible Discards"}</span>
          `;
        } else if (card.id === "emergency_recall") {
          const discElig = getDiscardCardGroups(user, (cid) => !isRetrievalCard(cid)).reduce((s, g) => s + g.count, 0);
          btn.className = "battle-card card-retrieval";
          btn.disabled = discElig === 0;
          btn.innerHTML = `
            ${cardTagsHtml(card)}
            <div class="card-tags-row">${countPill}</div>
            <span class="card-name">${card.name}</span>
            <span class="card-dmg-stat retrieval">PLAY FROM DISCARD</span>
            <span class="card-flavor">${card.flavor}</span>
            <span class="card-cta" style="color:#99f6e4">${discElig > 0 ? "▶ PICK FROM DISCARD (QD)" : "No Eligible Discards"}</span>
          `;
        } else if (card.buffKind === "demon_time") {
          const canUse = !state.hasAttackedThisTurn;
          btn.className = "battle-card card-dodge";
          btn.disabled = !canUse;
          btn.innerHTML = `
            ${cardTagsHtml(card)}
            <div class="card-tags-row">${countPill}</div>
            <span class="card-name">${card.name}</span>
            <span class="card-dmg-stat dodge">ULTRA INSTINCT DODGE</span>
            <span class="card-flavor">${card.flavor}</span>
            <span class="card-cta" style="color:${canUse ? "#f0abfc" : "#94a3b8"}">${canUse ? "▶ ACTIVATE (QUICK DRAW)" : "Locked (Attacked)"}</span>
          `;
        } else if (card.buffKind === "siege_mode") {
          const canUse = !user.siegeState;
          btn.className = "battle-card card-block";
          btn.disabled = !canUse;
          btn.innerHTML = `
            ${cardTagsHtml(card)}
            <div class="card-tags-row">${countPill}</div>
            <span class="card-name">${card.name}</span>
            <span class="card-dmg-stat block">25 HP/t · ROOTED · +2px RANGE</span>
            <span class="card-flavor">${card.flavor}</span>
            <span class="card-cta" style="color:${canUse ? "#d8b4fe" : "#94a3b8"}">${canUse ? "▶ BEGIN SETUP (QUICK DRAW)" : "Already Active/Setting Up"}</span>
          `;
        } else {
          const blk = calcBlockPower(card, user);
          const canBrace = !state.hasAttackedThisTurn;
          btn.className = "battle-card card-block";
          btn.disabled = !canBrace;
          btn.innerHTML = `
            ${cardTagsHtml(card)}
            <div class="card-tags-row">${countPill}</div>
            <span class="card-name">${card.name}</span>
            <span class="card-dmg-stat block">+${blk} STR-based DEF${isOnTileType(user, "metal") ? " (+50)" : ""}</span>
            <span class="card-flavor">${card.flavor}</span>
            <span class="card-cta" style="color:${canBrace ? "#e2e8f0" : "#94a3b8"}">${canBrace ? "▶ BRACE (QUICK DRAW)" : "Locked (Attacked)"}</span>
          `;
        }

        btn.addEventListener("click", () => playQuickDrawFromDeck(grp.pickDeckIdx));
        grid.appendChild(btn);
      });
      return;
    }

    // Discard Pile view
    grid.className = "deck-cards compact-list";
    titleEl.textContent = `${user.name} Discard Pile (${user.discard.length})`;
    subEl.textContent = "Used cards are sent here and cannot be downloaded or used currently. Hover card names to inspect.";
    if (user.discard.length === 0) {
      const empty = document.createElement("div");
      empty.className = "empty-pile-msg";
      empty.textContent = "No discarded cards yet.";
      grid.appendChild(empty);
      return;
    }
    user.discard.forEach((cardId) => {
      const card = BATTLE_CARDS[cardId];
      const item = document.createElement("div");
      const typeCls = getCardDeckListClasses(card);
      item.className = "deck-name-item discarded" + typeCls;
      const nameSpan = document.createElement("span");
      nameSpan.textContent = card.name;
      const rightWrap = document.createElement("span");
      rightWrap.className = "deck-item-right";
      const discHint = "Discarded — cannot be downloaded or used currently";
      appendTouchInfoButton(rightWrap, cardId, user, discHint);
      item.appendChild(nameSpan);
      item.appendChild(rightWrap);
      attachCardHoverTooltip(item, cardId, user, discHint);
      item.addEventListener("click", () => {
        if (lastPointerType === "touch" || isMobileViewport()) {
          showModalCardInspect(cardId, user, discHint);
        }
      });
      grid.appendChild(item);
    });
  }

  function openStatsModal(unitId) {
    if (!canUseAdminTools()) return;
    if (!state.units[unitId]) return;
    if (isCardModalOpen()) closeCardModal();
    if (net.modalOpen) closeMpModal();
    if (net.chatOpen) closeChatModal();
    exitAdminBoardModes();
    state.statsEditorUnitId = unitId;
    hideEntityTooltip();
    hideMobileSpacePopup(false);
    hideCursorTooltip();
    renderStatsModal();
    statsOverlayEl.classList.add("open");
    statsOverlayEl.setAttribute("aria-hidden", "false");
  }

  function closeStatsModal() {
    state.statsEditorUnitId = null;
    statsOverlayEl.classList.remove("open");
    statsOverlayEl.setAttribute("aria-hidden", "true");
  }

  function setUnitClass(unitId, classId, opts = {}) {
    if (!opts.fromOnline && !canUseAdminTools()) return;
    const cls = PLAYER_CLASSES[classId];
    if (!cls) return;
    if (isOnline() && cls.localOnly) return;
    const unit = state.units[unitId];
    if (!unit) return;

    state.selectedClasses[unitId] = cls.id;
    unit.classId = cls.id;
    const targetStats = cls.modifiable ? { ...state.customStats[unitId] } : { ...cls.stats };
    const oldMax = unit.maxHp;
    unit.stats = { ...targetStats };
    const newMax = TGH_MAX_HP[unit.stats.tgh] || 800;
    unit.maxHp = newMax;
    if (opts.resetHp || unit.hp >= oldMax) {
      unit.hp = newMax;
    } else {
      unit.hp = Math.max(1, Math.min(newMax, unit.hp + (newMax - oldMax)));
    }
    const nextCd = {};
    if (unit.usedCommands && !Array.isArray(unit.usedCommands)) {
      cls.commands.forEach((cid) => {
        if (unit.usedCommands[cid] > state.turnNumber) nextCd[cid] = unit.usedCommands[cid];
      });
    }
    unit.usedCommands = nextCd;

    // Assign the class's matched Starter Deck (TESTER uses its selected Admin Console deck, defaulting to Standard)
    const nextDeckId = getStarterDeckIdForClass(cls.id, unitId);
    const deckChanged = unit.deckId !== nextDeckId;
    if (deckChanged || opts.resetHp) {
      unit.deckId = nextDeckId;
      unit.deck = getStarterDeckCards(nextDeckId);
      unit.hand = [];
      unit.discard = [];
      unit.stagedDownloads = [];
      unit.downloading = [];
    }

    if (!net.matchStarted && state.turnNumber === 1 && state.roundCount === 0 && unitId === state.activeSide) {
      unit.mpHalf = 0;
      earnTurnMp(unit);
      recomputeCurrentTurnDownloadBudget(unit);
    } else if (unitId === state.activeSide) {
      recomputeCurrentTurnDownloadBudget(unit);
    }

    if (!opts.silent) {
      const deckMeta = STARTER_DECK_META[unit.deckId] || STARTER_DECK_META.standard;
      pushLog(`${opts.fromOnline ? "[Online]" : "[Admin]"} ${unit.name} Class → ${cls.name} (${unit.stats.tgh}/${unit.stats.mbl}/${unit.stats.tac}) · Deck: ${deckMeta.name}.`);
    }
    refreshReachable();
    syncUI();
  }

  function setUnitDeck(unitId, deckId) {
    if (!canUseAdminTools()) return;
    if (!STARTER_DECKS[deckId]) return;
    const unit = state.units[unitId];
    if (!unit || unit.classId !== "tester") return;
    state.selectedDecks[unitId] = deckId;
    unit.deckId = deckId;
    unit.deck = getStarterDeckCards(deckId);
    unit.hand = [];
    unit.discard = [];
    unit.stagedDownloads = [];
    unit.downloading = [];
    const deckMeta = STARTER_DECK_META[deckId] || STARTER_DECK_META.standard;
    pushLog(`[Admin] ${unit.name} (TESTER) Starter Deck → ${deckMeta.name} (${unit.deck.length} cards).`);
    refreshReachable();
    syncUI();
  }

  function setUnitStat(unitId, statKey, rawVal) {
    if (!canUseAdminTools()) return;
    const unit = state.units[unitId];
    if (!unit || !isUnitStatsModifiable(unit)) return;
    const clamped = Math.max(1, Math.min(STAT_RANK_MAX, rawVal));
    const prevVal = unit.stats[statKey];
    if (prevVal === clamped) return;

    state.customStats[unitId][statKey] = clamped;
    unit.stats[statKey] = clamped;

    if (statKey === "tgh") {
      const oldMax = unit.maxHp;
      const newMax = TGH_MAX_HP[clamped] || 800;
      unit.maxHp = newMax;
      if (unit.hp >= oldMax) {
        unit.hp = newMax;
      } else {
        unit.hp = Math.max(1, Math.min(newMax, unit.hp + (newMax - oldMax)));
      }
      pushLog(`[Admin] ${unit.name} STR → ${clamped} (Max HP: ${newMax}).`);
    } else if (statKey === "mbl") {
      const gainStr = formatMp(MBL_MP_GAIN_HALF[clamped] || 4);
      const capStr = formatMp(MBL_TURN_SPEND_CAP_HALF[clamped] || 12);
      pushLog(`[Admin] ${unit.name} MBL → ${clamped} (+${gainStr} MP/turn, max ${capStr} MP spend/turn).`);
    } else if (statKey === "tac") {
      if (unitId === state.activeSide) {
        recomputeCurrentTurnDownloadBudget(unit);
      }
      pushLog(`[Admin] ${unit.name} TAC → ${clamped} (Downloads: ${formatTacRateText(clamped)}).`);
    }

    refreshReachable();
    syncUI();
  }

  function resetUnitStats(unitId) {
    if (!canUseAdminTools()) return;
    const unit = state.units[unitId];
    if (!unit || !isUnitStatsModifiable(unit)) return;
    state.customStats[unitId] = { tgh: 3, mbl: 3, tac: 3 };
    const oldMax = unit.maxHp;
    const newMax = TGH_MAX_HP[3];
    unit.stats = { tgh: 3, mbl: 3, tac: 3 };
    unit.maxHp = newMax;
    unit.hp = unit.hp >= oldMax ? newMax : Math.max(1, Math.min(newMax, unit.hp + (newMax - oldMax)));
    if (unitId === state.activeSide) {
      recomputeCurrentTurnDownloadBudget(unit);
    }
    pushLog(`[Admin] ${unit.name} stats reset to 3/3/3.`);
    refreshReachable();
    syncUI();
  }

  function renderStatsModal() {
    const uid = state.statsEditorUnitId;
    if (!uid) return;
    const unit = state.units[uid];
    const cls = getUnitClass(unit);
    const editable = isUnitStatsModifiable(unit);
    statsModalEl.className = "deck-modal stats-modal " + (uid === "p1" ? "unit-p1" : "unit-p2");
    document.getElementById("stats-modal-title").textContent = `${unit.name} — ${cls.name} (${cls.role})`;
    document.getElementById("stats-modal-sub").textContent =
      `HP: ${unit.hp}/${unit.maxHp} · MP: ${formatMp(unit.mpHalf)}/9 (+${formatMp(entityMpGainHalf(unit))}/turn, cap ${formatMp(entityTurnMpCapHalf(unit))}) · DL: ${formatMp(tacDownloadRateHalf(unit))}/turn`;

    const body = document.getElementById("stats-modal-body");
    body.innerHTML = "";

    const classBox = document.createElement("div");
    classBox.className = "class-picker-box";
    const classHeader = document.createElement("div");
    classHeader.className = "class-picker-label";
    classHeader.innerHTML = `<span>Class Selection</span><span>${isOnline() ? "Chosen Pre-Battle" : "5 Classes"}</span>`;
    classBox.appendChild(classHeader);

    if (!isOnline()) {
      const btnRow = document.createElement("div");
      btnRow.className = "class-picker-row";
      CLASS_ORDER_LOCAL.forEach((cid) => {
        const cObj = PLAYER_CLASSES[cid];
        const cBtn = document.createElement("button");
        cBtn.type = "button";
        cBtn.className = "class-pill-btn" + (cid === "tester" ? " class-pill-tester" : "") + (cls.id === cid ? " active" : "");
        cBtn.textContent = cObj.name;
        cBtn.addEventListener("click", () => setUnitClass(uid, cid));
        btnRow.appendChild(cBtn);
      });
      classBox.appendChild(btnRow);
    }

    const cDesc = document.createElement("div");
    cDesc.className = "class-picker-desc";
    cDesc.textContent = cls.desc;
    classBox.appendChild(cDesc);

    const cmdLine = document.createElement("div");
    cmdLine.className = "class-commands-summary";
    const cmdNames = cls.commands.map((cid) => `<span class="card-tag-pill tag-command">${BATTLE_CARDS[cid].name}</span>`).join("");
    cmdLine.innerHTML = `<strong>Commands (1/turn):</strong> ${cmdNames}`;
    classBox.appendChild(cmdLine);

    const activeDeckId = unit.deckId || getStarterDeckIdForClass(cls.id, uid);
    const activeDeckMeta = STARTER_DECK_META[activeDeckId] || STARTER_DECK_META.standard;
    const deckBox = document.createElement("div");
    deckBox.className = "tester-deck-picker";
    if (cls.id === "tester" && !isOnline()) {
      const dHead = document.createElement("div");
      dHead.className = "class-picker-label";
      dHead.innerHTML = `<span>Starter Deck (TESTER)</span><span>${activeDeckMeta.name}</span>`;
      deckBox.appendChild(dHead);

      const dRow = document.createElement("div");
      dRow.className = "deck-pill-row";
      STARTER_DECK_ORDER.forEach((did) => {
        const dm = STARTER_DECK_META[did];
        const dBtn = document.createElement("button");
        dBtn.type = "button";
        dBtn.className = `deck-pill-btn deck-${did}` + (activeDeckId === did ? " active" : "");
        dBtn.textContent = dm.short;
        dBtn.addEventListener("click", () => setUnitDeck(uid, did));
        dRow.appendChild(dBtn);
      });
      deckBox.appendChild(dRow);

      const dDesc = document.createElement("div");
      dDesc.className = "class-deck-summary";
      dDesc.textContent = activeDeckMeta.summary;
      deckBox.appendChild(dDesc);
    } else {
      const dLine = document.createElement("div");
      dLine.className = "class-deck-summary";
      dLine.innerHTML = `<strong>Starter Deck:</strong> ${activeDeckMeta.name} — ${activeDeckMeta.summary}`;
      deckBox.appendChild(dLine);
    }
    classBox.appendChild(deckBox);
    body.appendChild(classBox);

    if (!editable) {
      const lockBanner = document.createElement("div");
      lockBanner.className = "stats-locked-banner";
      lockBanner.textContent = `${cls.name} uses a fixed stat spread (${cls.stats.tgh}/${cls.stats.mbl}/${cls.stats.tac}).${isOnline() ? "" : " Switch to TESTER to customize stats."}`;
      body.appendChild(lockBanner);
    }

    const rows = [
      {
        key: "tgh",
        code: "STR",
        full: "Strength",
        val: unit.stats.tgh,
        effectHtml: `Max HP: <strong>${TGH_MAX_HP[unit.stats.tgh]} HP</strong> (500 base, +100/rank)`,
        extraHtml: `Solar Palm: ${Math.max(75, 25 + 25 * unit.stats.tgh)} DMG · Magnum: ${Math.max(30, 20 * unit.stats.tgh)} DMG · Brace: ${20 * unit.stats.tgh} DEF`
      },
      {
        key: "mbl",
        code: "MBL",
        full: "Mobility",
        val: unit.stats.mbl,
        effectHtml: `MP Earned: <strong>+${formatMp(MBL_MP_GAIN_HALF[unit.stats.mbl])} MP/turn</strong> · Max Spend: <strong>${formatMp(MBL_TURN_SPEND_CAP_HALF[unit.stats.mbl])} MP/turn</strong>`,
        extraHtml: `Solar Fangs: ${Math.max(75, 25 + 25 * unit.stats.mbl)} DMG (Throw: ${Math.max(30, 20 * unit.stats.mbl)}) · Dodge PRB stat`
      },
      {
        key: "tac",
        code: "TAC",
        full: "Tactics",
        val: unit.stats.tac,
        effectHtml: `Downloads: <strong>${formatTacRateText(unit.stats.tac)}</strong> (1.0 base, +0.5/rank)`,
        extraHtml: `Solar Edge: ${Math.max(75, 25 + 25 * unit.stats.tac)} DMG · Arrow: ${Math.max(30, 20 * unit.stats.tac)} DMG · Counter PRB stat`
      }
    ];

    rows.forEach((r) => {
      const box = document.createElement("div");
      box.className = "stat-edit-row";

      const top = document.createElement("div");
      top.className = "stat-edit-top";
      top.innerHTML = `
        <div class="stat-edit-name">
          <span class="stat-edit-code">${r.code}</span>
          <span class="stat-edit-full">${r.full}</span>
        </div>
      `;

      const stepper = document.createElement("div");
      stepper.className = "stat-stepper";

      const minusBtn = document.createElement("button");
      minusBtn.type = "button";
      minusBtn.className = "stat-step-btn";
      minusBtn.textContent = "−";
      minusBtn.disabled = !editable || r.val <= 1;
      minusBtn.addEventListener("click", () => setUnitStat(uid, r.key, r.val - 1));

      const valSpan = document.createElement("span");
      valSpan.className = "stat-rank-val";
      valSpan.textContent = `${r.val}/5`;

      const plusBtn = document.createElement("button");
      plusBtn.type = "button";
      plusBtn.className = "stat-step-btn";
      plusBtn.textContent = "+";
      plusBtn.disabled = !editable || r.val >= STAT_RANK_MAX;
      plusBtn.addEventListener("click", () => setUnitStat(uid, r.key, r.val + 1));

      stepper.appendChild(minusBtn);
      stepper.appendChild(valSpan);
      stepper.appendChild(plusBtn);
      top.appendChild(stepper);

      const pips = document.createElement("div");
      pips.className = "stat-rank-pips";
      for (let rank = 1; rank <= STAT_RANK_MAX; rank++) {
        const pipBtn = document.createElement("button");
        pipBtn.type = "button";
        pipBtn.className = "stat-rank-pip" + (rank <= r.val ? " on" : "");
        pipBtn.disabled = !editable;
        pipBtn.title = editable ? `Set ${r.code} to ${rank}` : `${cls.name} stats are fixed`;
        pipBtn.addEventListener("click", () => setUnitStat(uid, r.key, rank));
        pips.appendChild(pipBtn);
      }

      const eff = document.createElement("div");
      eff.className = "stat-effect-line";
      eff.innerHTML = r.effectHtml;

      const extra = document.createElement("div");
      extra.className = "stat-effect-muted";
      extra.textContent = r.extraHtml;

      box.appendChild(top);
      box.appendChild(pips);
      box.appendChild(eff);
      box.appendChild(extra);
      body.appendChild(box);
    });

    const foot = document.createElement("div");
    foot.className = "stats-footer";
    const note = document.createElement("span");
    note.className = "stats-live-note";
    note.textContent = editable
      ? "TESTER stats apply live & persist on Reset."
      : `${cls.name} fixed stats persist on Reset.`;
    foot.appendChild(note);
    if (editable) {
      const resetBtn = document.createElement("button");
      resetBtn.type = "button";
      resetBtn.className = "stats-reset-btn";
      resetBtn.textContent = "Reset to 3/3/3";
      resetBtn.addEventListener("click", () => resetUnitStats(uid));
      foot.appendChild(resetBtn);
    }
    body.appendChild(foot);
  }

  // ---------------------------------------------------------------------------
  // Admin Tools: Tile Painter, Object Placer & Entity Placer
  // ---------------------------------------------------------------------------
  const ADMIN_OBJECTS = [
    { id: "tile_stone", label: "Tile Stone", short: "Tile Stone" }
  ];

  function exitAdminBoardModes() {
    state.mapEditorOpen = false;
    state.isPainting = false;
    state.objectPlacerOpen = false;
    state.spawnEditMode = null;
    state.objectPusherOpen = false;
    state.objectPusherTarget = null;
    state.objectPusherChoices = null;
  }

  function toggleMapEditor() {
    if (!canUseAdminTools()) return;
    if (state.busy || state.pendingAttack || state.magnetChoice) return;
    if (state.mapEditorOpen) {
      state.mapEditorOpen = false;
      state.isPainting = false;
    } else {
      closeCardModal();
      closeStatsModal();
      state.quickStepActive = false;
      state.quickStepHandIndex = null;
      state.tileStonePlaceActive = false;
      state.tileStonePlaceSrc = null;
      state.objectPlacerOpen = false;
      state.spawnEditMode = null;
      state.objectPusherOpen = false;
      state.objectPusherTarget = null;
      state.objectPusherChoices = null;
      state.mapEditorOpen = true;
      buildTilePalette();
    }
    refreshReachable();
    syncUI();
  }

  function toggleObjectPlacer() {
    if (!canUseAdminTools()) return;
    if (state.busy || state.pendingAttack || state.magnetChoice) return;
    if (state.objectPlacerOpen) {
      state.objectPlacerOpen = false;
    } else {
      closeCardModal();
      closeStatsModal();
      state.quickStepActive = false;
      state.quickStepHandIndex = null;
      state.tileStonePlaceActive = false;
      state.tileStonePlaceSrc = null;
      state.mapEditorOpen = false;
      state.isPainting = false;
      state.spawnEditMode = null;
      state.objectPusherOpen = false;
      state.objectPusherTarget = null;
      state.objectPusherChoices = null;
      state.objectPlacerOpen = true;
      buildObjectPalette();
    }
    refreshReachable();
    syncUI();
  }

  function toggleMoveSpawn() {
    if (!canUseAdminTools()) return;
    if (state.busy || state.pendingAttack || state.magnetChoice) return;
    if (state.spawnEditMode !== null) {
      state.spawnEditMode = null;
    } else {
      closeCardModal();
      closeStatsModal();
      state.quickStepActive = false;
      state.quickStepHandIndex = null;
      state.tileStonePlaceActive = false;
      state.tileStonePlaceSrc = null;
      state.mapEditorOpen = false;
      state.isPainting = false;
      state.objectPlacerOpen = false;
      state.objectPusherOpen = false;
      state.objectPusherTarget = null;
      state.objectPusherChoices = null;
      state.spawnEditMode = "select_tile";
      if (!state.spawnEditUnitId) state.spawnEditUnitId = "p1";
    }
    refreshReachable();
    syncUI();
  }

  function toggleObjectPusher() {
    if (!canUseAdminTools()) return;
    if (state.busy || state.pendingAttack || state.magnetChoice) return;
    if (state.objectPusherOpen) {
      state.objectPusherOpen = false;
      state.objectPusherTarget = null;
      state.objectPusherChoices = null;
    } else {
      closeCardModal();
      closeStatsModal();
      state.quickStepActive = false;
      state.quickStepHandIndex = null;
      state.tileStonePlaceActive = false;
      state.tileStonePlaceSrc = null;
      state.mapEditorOpen = false;
      state.isPainting = false;
      state.objectPlacerOpen = false;
      state.spawnEditMode = null;
      state.objectPusherOpen = true;
      state.objectPusherTarget = null;
      state.objectPusherChoices = null;
    }
    refreshReachable();
    syncUI();
  }

  function getObjectPusherTargetEntity() {
    const t = state.objectPusherTarget;
    if (!t) return null;
    if (t.kind === "object") {
      const obj = objectById(t.id);
      return obj ? { kind: "object", id: obj.id, obj, row: obj.row, col: obj.col, label: `Tile Stone (${coordLabel(obj.row, obj.col)})` } : null;
    }
    const unit = state.units[t.id];
    return unit ? { kind: "unit", id: unit.id, unit, row: unit.row, col: unit.col, label: `${unit.name} (${coordLabel(unit.row, unit.col)})` } : null;
  }

  function getObjectPusherOptions() {
    const cur = getObjectPusherTargetEntity();
    if (!cur) return [];
    const out = [];
    if (cur.kind === "object") {
      // Unlimited-range 8-way straight/diagonal Solar Palm push rays across the full board
      const dirs = [
        [-1, 0], [1, 0], [0, -1], [0, 1],
        [-1, -1], [-1, 1], [1, -1], [1, 1]
      ];
      for (let i = 0; i < dirs.length; i++) {
        const [dr, dc] = dirs[i];
        for (let step = 1; step < GRID_SIZE; step++) {
          const nr = cur.row + dr * step;
          const nc = cur.col + dc * step;
          if (nr < 0 || nr >= GRID_SIZE || nc < 0 || nc >= GRID_SIZE) break;
          out.push({ row: nr, col: nc });
        }
      }
      return out;
    }
    // Player target: unlimited range to any non-MASSIVE space on the board (does not change spawn!)
    for (let r = 0; r < GRID_SIZE; r++) {
      for (let c = 0; c < GRID_SIZE; c++) {
        if (r === cur.row && c === cur.col) continue;
        if (!isMassiveAt(r, c)) out.push({ row: r, col: c });
      }
    }
    return out;
  }

  function getPushableTargetsAt(row, col) {
    const list = [];
    const obj = objectAt(row, col);
    if (obj) {
      const intang = isObjectIntangible(obj) ? " · INTANGIBLE" : "";
      list.push({ kind: "object", id: obj.id, label: `Tile Stone${intang}`, row, col });
    }
    unitsAt(row, col).forEach((u) => {
      list.push({ kind: "unit", id: u.id, label: u.name, row, col });
    });
    return list;
  }

  function selectObjectPusherTarget(kind, id) {
    state.objectPusherTarget = { kind, id };
    const cur = getObjectPusherTargetEntity();
    if (!cur) {
      state.objectPusherTarget = null;
    } else {
      state.inspectedTile = { row: cur.row, col: cur.col };
    }
    syncUI();
  }

  function handleObjectPusherClick(hit) {
    if (!hit || !canUseAdminTools() || state.busy) return;
    const cur = getObjectPusherTargetEntity();

    if (cur) {
      // Clicking the selected target's own tile deselects it
      if (hit.row === cur.row && hit.col === cur.col) {
        state.objectPusherTarget = null;
        state.objectPusherChoices = null;
        syncUI();
        return;
      }
      const opts = getObjectPusherOptions();
      const valid = opts.some((o) => o.row === hit.row && o.col === hit.col);
      if (valid) {
        state.objectPusherTarget = null;
        state.objectPusherChoices = null;
        if (cur.kind === "object") {
          resolveTileStoneSlide(state.units[state.activeSide], cur.obj, hit.row, hit.col, "pushed", { noDamage: true, isAdmin: true });
        } else {
          const u = cur.unit;
          const fromLbl = coordLabel(u.row, u.col);
          const toLbl = coordLabel(hit.row, hit.col);
          animateUnitAlongPath(u.id, [{ row: u.row, col: u.col }, { row: hit.row, col: hit.col }], 0.18, () => {
            state.hitFx = { row: hit.row, col: hit.col, text: "PUSHED!", fxType: "dodge", framesLeft: 40, maxFrames: 40 };
            pushLog(`[Admin Pusher] Pushed ${u.name} ${fromLbl} → ${toLbl} (0 DMG, spawn unchanged).`);
            state.inspectedTile = { row: hit.row, col: hit.col };
            refreshReachable();
            syncUI();
          });
        }
        return;
      }
    }

    // Pick pushable target(s) on the clicked tile
    const found = getPushableTargetsAt(hit.row, hit.col);
    if (found.length === 0) {
      state.objectPusherTarget = null;
      state.objectPusherChoices = null;
      state.inspectedTile = { row: hit.row, col: hit.col };
      syncUI();
      return;
    }
    if (found.length === 1) {
      state.objectPusherChoices = null;
      selectObjectPusherTarget(found[0].kind, found[0].id);
      return;
    }
    // Multiple valid targets share this space (e.g., Player + Intangible Tile Stone, or P1 + P2)
    state.objectPusherChoices = found;
    state.objectPusherTarget = { kind: found[0].kind, id: found[0].id };
    state.inspectedTile = { row: hit.row, col: hit.col };
    syncUI();
  }

  function buildObjectPalette() {
    const container = document.getElementById("object-palette");
    if (!container) return;
    container.innerHTML = "";
    ADMIN_OBJECTS.forEach((objMeta) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "tile-brush-btn" + (state.objectBrush === objMeta.id ? " selected" : "");
      const c = document.createElement("canvas");
      c.className = "sprite-swatch small";
      c.width = 24;
      c.height = 24;
      const sctx = c.getContext("2d");
      sctx.imageSmoothingEnabled = false;
      sctx.clearRect(0, 0, 24, 24);
      if (objMeta.id === "tile_stone") {
        sctx.drawImage(sprites.tileStone.top, 2, 2, 20, 20);
      }
      const span = document.createElement("span");
      span.textContent = objMeta.short;
      btn.appendChild(c);
      btn.appendChild(span);

      const onHover = (e) => showCustomTileTooltip(
        "Tile Stone (STRUCTURE · MASSIVE)",
        "Click an open space (except Void or Cloud Space) to place a Tile Stone mimicking that tile's surface (200 HP, or 300 HP on Reinforced; INTANGIBLE on Fog Space). Click an existing Tile Stone to remove it.",
        e.clientX, e.clientY
      );
      btn.addEventListener("mouseenter", onHover);
      btn.addEventListener("mousemove", onHover);
      btn.addEventListener("mouseleave", hideCursorTooltip);
      btn.addEventListener("click", () => {
        state.objectBrush = objMeta.id;
        buildObjectPalette();
        syncUI();
      });
      container.appendChild(btn);
    });
  }

  function handleObjectPlacerClick(hit) {
    if (!hit || !canUseAdminTools()) return;
    const existing = objectAt(hit.row, hit.col);
    if (existing) {
      state.objects = state.objects.filter((o) => o.id !== existing.id);
      state.baseObjects = state.baseObjects.filter((o) => !(o.row === hit.row && o.col === hit.col));
      savePersistedBattlefield();
      pushLog(`[Admin] Removed ${existing.name} from ${coordLabel(hit.row, hit.col)} (saved to Map Editor).`);
      state.inspectedTile = { row: hit.row, col: hit.col };
      refreshReachable();
      syncUI();
      return;
    }
    const tType = tileAt(hit.row, hit.col);
    if (!canCreateTileStoneOn(hit.row, hit.col)) {
      pushLog(`[Admin] Cannot place Tile Stone on a ${TILE_META[tType].label} (${coordLabel(hit.row, hit.col)}).`);
      return;
    }
    if (tType !== "mist" && unitsAt(hit.row, hit.col).length > 0) {
      pushLog(`[Admin] Space ${coordLabel(hit.row, hit.col)} is occupied by a player.`);
      return;
    }
    if (state.objectBrush === "tile_stone") {
      const onMetal = tType === "metal";
      const hp = 200 + (onMetal ? 100 : 0);
      state.objects.push({
        id: `obj_${++state.objSeq}`,
        kind: "tile_stone",
        name: "Tile Stone",
        ownerId: state.activeSide,
        row: hit.row,
        col: hit.col,
        hp,
        maxHp: hp,
        massive: true,
        reinforcedBonus: onMetal,
        mimicTile: tType
      });
      state.baseObjects = state.baseObjects.filter((o) => !(o.row === hit.row && o.col === hit.col));
      state.baseObjects.push({
        kind: "tile_stone",
        row: hit.row,
        col: hit.col,
        mimicTile: tType,
        reinforcedBonus: onMetal,
        hp
      });
      savePersistedBattlefield();
      const mimicName = (TILE_META[tType] && TILE_META[tType].label) || "Concrete Tile";
      state.hitFx = { row: hit.row, col: hit.col, text: tType === "mist" ? `INTANG ${hp}HP` : `STONE ${hp}HP`, fxType: "block", framesLeft: 36, maxFrames: 36 };
      pushLog(`[Admin] Placed Tile Stone (${mimicName}) at ${coordLabel(hit.row, hit.col)} (${hp} HP${onMetal ? " · +100 Reinforced!" : ""}${tType === "mist" ? " · INTANGIBLE" : ""}) — saved to Map Editor.`);
      state.inspectedTile = { row: hit.row, col: hit.col };
      refreshReachable();
      syncUI();
    }
  }

  function buildTilePalette() {
    const container = document.getElementById("tile-palette");
    if (!container) return;
    container.innerHTML = "";
    TILE_ORDER.forEach((tileKeyName) => {
      const meta = TILE_META[tileKeyName];
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "tile-brush-btn" + (state.editorBrush === tileKeyName ? " selected" : "");
      const c = document.createElement("canvas");
      c.className = "sprite-swatch small";
      c.width = 24;
      c.height = 24;
      drawSwatch(c, tileKeyName);
      const span = document.createElement("span");
      span.textContent = meta.short;
      btn.appendChild(c);
      btn.appendChild(span);

      const onHover = (e) => showTileTooltip(tileKeyName, meta.label, e.clientX, e.clientY);
      btn.addEventListener("mouseenter", onHover);
      btn.addEventListener("mousemove", onHover);
      btn.addEventListener("mouseleave", hideCursorTooltip);

      btn.addEventListener("click", () => {
        state.editorBrush = tileKeyName;
        buildTilePalette();
        syncUI();
      });
      container.appendChild(btn);
    });
  }

  function paintTileAt(row, col) {
    if (!canUseAdminTools()) return;
    const brush = state.editorBrush;
    const isCrumCracked = brush === "cracked_crumbling";
    const isCrumThinIce = brush === "thin_ice_crumbling";
    const actualTile = isCrumCracked ? "cracked" : isCrumThinIce ? "thin_ice" : brush;
    const k = tileKey(row, col);
    const wantCrum = isCrumCracked || isCrumThinIce;
    if (state.grid[row][col] === actualTile && state.baseGrid[row][col] === brush && state.crumbleTimers.has(k) === wantCrum) return;
    state.baseGrid[row][col] = brush;
    state.grid[row][col] = actualTile;
    if (wantCrum) {
      state.crumbleTimers.set(k, {
        row, col, roundsLeft: 2,
        target: isCrumCracked ? "void" : "ocean",
        source: actualTile
      });
    } else {
      state.crumbleTimers.delete(k);
    }
    // Keep saved Map Editor Tile Stones consistent if the underlying tile is repainted
    if (actualTile === "void" || actualTile === "cloud") {
      state.baseObjects = state.baseObjects.filter((o) => !(o.row === row && o.col === col));
      state.objects = state.objects.filter((o) => !(o.row === row && o.col === col));
    } else {
      const savedObj = state.baseObjects.find((o) => o.row === row && o.col === col);
      if (savedObj && savedObj.kind === "tile_stone") {
        const onMetal = actualTile === "metal";
        savedObj.mimicTile = actualTile;
        savedObj.reinforcedBonus = onMetal;
        savedObj.hp = 200 + (onMetal ? 100 : 0);
        const liveObj = objectAt(row, col);
        if (liveObj && liveObj.kind === "tile_stone" && liveObj.hp === liveObj.maxHp) {
          liveObj.mimicTile = actualTile;
          liveObj.reinforcedBonus = onMetal;
          liveObj.hp = savedObj.hp;
          liveObj.maxHp = savedObj.hp;
        }
      }
    }
    savePersistedBattlefield();
    state.inspectedTile = { row, col };
    refreshReachable();
    syncUI();
  }

  function handleSpawnEditClick(hit) {
    if (!hit || !state.spawnEditUnitId) return;
    if (isMassiveAt(hit.row, hit.col)) {
      pushLog(`[Admin] Cannot place entity on ${coordLabel(hit.row, hit.col)} — occupied by a MASSIVE object.`);
      return;
    }
    const uid = state.spawnEditUnitId;
    if (isPhantasmCatalogId(uid) && isPveMode()) {
      const existing = state.objects.find((o) => isPhantasmObject(o) && o.row === hit.row && o.col === hit.col);
      if (existing) {
        state.objects = state.objects.filter((o) => o.id !== existing.id);
        state.basePhantasms = (state.basePhantasms || []).filter((p) => !(p.row === hit.row && p.col === hit.col));
        pushLog(`[Admin] Removed ${existing.name} from ${coordLabel(hit.row, hit.col)}.`);
      } else {
        const ph = makePhantasmObj(uid, hit.row, hit.col);
        state.objects.push(ph);
        state.basePhantasms = [...(state.basePhantasms || []), { typeId: uid, row: hit.row, col: hit.col }];
        pushLog(`[Admin] Placed ${ph.name} at ${coordLabel(hit.row, hit.col)}.`);
      }
      state.inspectedTile = { row: hit.row, col: hit.col };
      refreshReachable();
      syncUI();
      return;
    }
    const unit = state.units[uid];
    if (!unit) return;
    state.spawns[uid] = { row: hit.row, col: hit.col };
    savePersistedBattlefield();
    unit.row = hit.row;
    unit.col = hit.col;
    unit.lastMoveDir = null;
    state.inspectedTile = { row: hit.row, col: hit.col };
    pushLog(`[Admin] Placed ${unit.name} at ${coordLabel(hit.row, hit.col)} (spawn point updated).`);
    refreshReachable();
    syncUI();
  }

  function getBoardFrameSprite(size = GRID_SIZE) {
    if (!sprites.boardFrames[size]) {
      sprites.boardFrames[size] = bakeBoardFrame(size);
    }
    return sprites.boardFrames[size];
  }

  function camMinBound() {
    return GRID_SIZE < VIEW_GRID_SIZE ? (GRID_SIZE - 1) / 2 : 2;
  }

  function camMaxBound() {
    return GRID_SIZE < VIEW_GRID_SIZE ? (GRID_SIZE - 1) / 2 : Math.max(2, GRID_SIZE - 3);
  }

  function clampCamVal(v) {
    return Math.max(camMinBound(), Math.min(camMaxBound(), v));
  }

  function clampCamTarget() {
    state.camTargetRow = clampCamVal(state.camTargetRow);
    state.camTargetCol = clampCamVal(state.camTargetCol);
    state.camRow = clampCamVal(state.camRow);
    state.camCol = clampCamVal(state.camCol);
  }

  function centerCameraOnTile(row, col, instant = false) {
    const tr = clampCamVal(row);
    const tc = clampCamVal(col);
    state.camTargetRow = tr;
    state.camTargetCol = tc;
    if (instant || GRID_SIZE <= VIEW_GRID_SIZE) {
      state.camRow = tr;
      state.camCol = tc;
    }
    syncScrollControlsUI();
  }

  function getScreenDirDelta(dir) {
    if (state.viewMode === "se") {
      if (dir === "up") return { dr: -1, dc: -1 };
      if (dir === "down") return { dr: 1, dc: 1 };
      if (dir === "left") return { dr: 1, dc: -1 };
      if (dir === "right") return { dr: -1, dc: 1 };
      return { dr: 0, dc: 0 };
    }
    if (dir === "up") return { dr: -1, dc: 0 };
    if (dir === "down") return { dr: 1, dc: 0 };
    if (dir === "left") return { dr: 0, dc: -1 };
    if (dir === "right") return { dr: 0, dc: 1 };
    return { dr: 0, dc: 0 };
  }

  function canPanCameraDir(dir) {
    if (GRID_SIZE <= VIEW_GRID_SIZE) return false;
    const { dr, dc } = getScreenDirDelta(dir);
    const curR = Math.round(state.camTargetRow);
    const curC = Math.round(state.camTargetCol);
    const nr = clampCamVal(curR + dr);
    const nc = clampCamVal(curC + dc);
    return nr !== curR || nc !== curC;
  }

  function panCameraByScreenDir(dir) {
    if (GRID_SIZE <= VIEW_GRID_SIZE) return false;
    const { dr, dc } = getScreenDirDelta(dir);
    const curR = Math.round(state.camTargetRow);
    const curC = Math.round(state.camTargetCol);
    const nr = clampCamVal(curR + dr);
    const nc = clampCamVal(curC + dc);
    if (nr === curR && nc === curC) {
      syncScrollControlsUI();
      return false;
    }
    state.camTargetRow = nr;
    state.camTargetCol = nc;
    syncScrollControlsUI();
    return true;
  }

  let lastCamPanMs = 0;

  function stepCameraPan() {
    clampCamTarget();
    const now = performance.now();
    const dt = lastCamPanMs ? Math.min(0.1, Math.max(0.008, (now - lastCamPanMs) / 1000)) : 0.016;
    lastCamPanMs = now;
    const dr = state.camTargetRow - state.camRow;
    const dc = state.camTargetCol - state.camCol;
    if (!state.animate || (Math.abs(dr) < 0.004 && Math.abs(dc) < 0.004)) {
      if (state.camRow !== state.camTargetRow || state.camCol !== state.camTargetCol) {
        state.camRow = state.camTargetRow;
        state.camCol = state.camTargetCol;
        return true;
      }
      return false;
    }
    const alpha = 1 - Math.exp(-16 * dt);
    state.camRow += dr * alpha;
    state.camCol += dc * alpha;
    return true;
  }

  function syncScrollControlsUI() {
    const show = GRID_SIZE > VIEW_GRID_SIZE;
    const dirs = [
      ["up", "btn-scroll-up"],
      ["down", "btn-scroll-down"],
      ["left", "btn-scroll-left"],
      ["right", "btn-scroll-right"]
    ];
    dirs.forEach(([dir, id]) => {
      const btn = document.getElementById(id);
      if (!btn) return;
      btn.classList.toggle("hidden", !show);
      btn.disabled = !show || !canPanCameraDir(dir);
    });
  }

  function setBattlefieldSize(size, opts = {}) {
    const nextSize = Number(size);
    if (!VALID_GRID_SIZES.includes(nextSize)) return false;
    if (!opts.fromOnline && !canUseAdminTools()) return false;
    net.hostSelectedSize = nextSize;
    if (nextSize === GRID_SIZE && !opts.force) {
      syncUI();
      return true;
    }
    GRID_SIZE = nextSize;
    lastProj3D = null;
    getBoardFrameSprite(GRID_SIZE);
    const saved = loadPersistedBattlefield(GRID_SIZE);
    state.battlefieldName = state.battlefieldName || "The Battlefield";
    state.baseGrid = saved.grid.map((r) => [...r]);
    state.baseObjects = Array.isArray(saved.baseObjects) ? saved.baseObjects.map((o) => ({ ...o })) : [];
    state.spawns = { p1: { ...saved.spawns.p1 }, p2: { ...saved.spawns.p2 } };
    if (isPveMode()) state.basePhantasms = makeDefaultPhantasms(GRID_SIZE);
    resetBattlefield();
    if (!opts.silent) {
      pushLog(`[Admin] Battlefield resized to ${GRID_SIZE}×${GRID_SIZE} (${ROWS[0]}${COLS[0]}–${ROWS[GRID_SIZE - 1]}${COLS[GRID_SIZE - 1]}).`);
    }
    if (isHost() && !opts.fromOnline) {
      broadcastNetState(true);
    }
    return true;
  }

  function resetBattlefield() {
    if (isGuest()) return;
    clearScheduledTimeouts();
    net.matchStarted = false;
    net.guestGlide = { p1: null, p2: null };
    net.lastRenderedClashId = 0;
    net.lastAppliedFxId = 0;
    net.lastAppliedShotId = 0;
    state.crumbleTimers.clear();
    state.grid = state.baseGrid.map((row, r) => row.map((cell, c) => {
      if (cell === "cracked_crumbling") {
        state.crumbleTimers.set(tileKey(r, c), { row: r, col: c, roundsLeft: 2, target: "void", source: "cracked" });
        return "cracked";
      }
      if (cell === "thin_ice_crumbling") {
        state.crumbleTimers.set(tileKey(r, c), { row: r, col: c, roundsLeft: 2, target: "ocean", source: "thin_ice" });
        return "thin_ice";
      }
      return cell;
    }));
    const startSide = isOnline() ? net.firstTurnSide : "p1";
    state.roundCount = 0;
    state.turnNumber = 1;
    state.activeSide = startSide;
    state.winnerId = null;
    state.busy = false;
    state.mpSpentThisTurnHalf = 0;
    state.quickStepActive = false;
    state.quickStepHandIndex = null;
    state.quickStepCommandId = null;
    state.quickStepDeckIndex = null;
    state.quickStepQuickDrawHandIndex = null;
    state.quickStepQuickDrawCommandId = null;
    state.quickStepRecallInfo = null;
    state.quickDrawHandIndex = null;
    state.quickDrawCommandId = null;
    state.quickDrawFromRecall = null;
    state.palmApproach = null;
    state.actionConfirm = null;
    state.attackTargetChoice = null;
    state.attackTargetSelect = null;
    state.pushChoice = null;
    state.tileStonePlaceActive = false;
    state.tileStonePlaceSrc = null;
    state.dronePlaceActive = false;
    state.dronePlaceSrc = null;
    state.droneRepositionActive = false;
    state.pveAiQueue = null;
    state.pveAiPaused = false;
    state.objects = [];
    state.baseObjects.forEach((bo) => {
      if (!bo || bo.kind !== "tile_stone") return;
      const tType = tileAt(bo.row, bo.col);
      if (tType === "void" || tType === "cloud") return;
      const onMetal = tType === "metal" || !!bo.reinforcedBonus;
      const mimicTile = (bo.mimicTile && TILE_META[bo.mimicTile] && bo.mimicTile !== "half" && bo.mimicTile !== "void" && bo.mimicTile !== "cloud")
        ? bo.mimicTile
        : tType;
      const hp = 200 + (onMetal ? 100 : 0);
      state.objects.push({
        id: `obj_${++state.objSeq}`,
        kind: "tile_stone",
        name: "Tile Stone",
        ownerId: startSide,
        row: bo.row,
        col: bo.col,
        hp,
        maxHp: hp,
        massive: true,
        reinforcedBonus: onMetal,
        mimicTile
      });
    });
    if (isPveMode()) {
      const bp = (Array.isArray(state.basePhantasms) && state.basePhantasms.length > 0)
        ? state.basePhantasms.filter((p) => p && p.row >= 0 && p.row < GRID_SIZE && p.col >= 0 && p.col < GRID_SIZE)
        : makeDefaultPhantasms(GRID_SIZE);
      state.basePhantasms = bp.map((p) => ({ ...p }));
      bp.forEach((p) => {
        if (!isMassiveAt(p.row, p.col)) {
          state.objects.push(makePhantasmObj(p.typeId || "night_watcher", p.row, p.col));
        }
      });
    }
    state.objectAnim = null;
    state.shotBeam = null;
    state.retrievalSource = null;
    state.returnSelectedIndices = [];
    state.hasAttackedThisTurn = false;
    state.hasBracedThisTurn = false;
    state.activePathAnim = null;
    state.magnetBeam = null;
    state.magnetChoice = null;
    state.hitFx = null;
    state.hoveredTile = null;
    state.touchPendingMove = null;
    state.touchEntityTooltipId = null;
    state.isPainting = false;
    state.objectPlacerOpen = false;
    state.spawnEditMode = null;
    state.objectPusherOpen = false;
    state.objectPusherTarget = null;
    state.objectPusherChoices = null;
    closeCardModal();
    state.pendingAttack = null;
    net.lastRenderedClashId = 0;
    if (reactOverlayEl) {
      reactOverlayEl.classList.remove("open");
      reactOverlayEl.setAttribute("aria-hidden", "true");
    }
    closeStatsModal();
    hideEntityTooltip();
    hideCursorTooltip();
    hideMobileSpacePopup(false);
    const p1Name = isOnline() ? net.playerNames.p1 : "Player 1";
    const p2Name = isOnline() ? net.playerNames.p2 : "Player 2";
    const p1Class = isOnline() ? (net.playerClasses.p1 || "memory") : (state.selectedClasses.p1 || "memory");
    const p2Class = isOnline() ? (net.playerClasses.p2 || "memory") : (state.selectedClasses.p2 || "memory");
    const p1DeckId = getStarterDeckIdForClass(p1Class, "p1");
    const p2DeckId = getStarterDeckIdForClass(p2Class, "p2");
    state.units.p1 = makeEntity("p1", p1Name, "P1", state.spawns.p1.row, state.spawns.p1.col, state.customStats.p1, p1Class, p1DeckId);
    state.units.p2 = makeEntity("p2", p2Name, "P2", state.spawns.p2.row, state.spawns.p2.col, state.customStats.p2, p2Class, p2DeckId);
    const firstUnit = state.units[startSide];
    if ((isOnTileType(firstUnit, "ocean") || isOnTileType(firstUnit, "ice")) && firstUnit.stats.mbl > 1) {
      firstUnit.mblPenalty = 1;
      firstUnit.mblPenaltySource = isOnTileType(firstUnit, "ice") ? "Ice" : "Ocean";
    }
    const startGain = earnTurnMp(firstUnit);
    beginTurnDownloadBudget(firstUnit);
    state.inspectedTile = { row: state.spawns[startSide].row, col: state.spawns[startSide].col };
    centerCameraOnTile(firstUnit.row, firstUnit.col, true);
    state.log = [
      isPveMode()
        ? `${state.battlefieldName} (PvE): ${p1Name} at ${coordLabel(state.spawns.p1.row, state.spawns.p1.col)} vs ${getLivingPhantasms().length} Phantasm${getLivingPhantasms().length === 1 ? "" : "s"}. ${firstUnit.name} moves first (+${formatMp(startGain)} MP)!`
        : `${state.battlefieldName}: ${p1Name} at ${coordLabel(state.spawns.p1.row, state.spawns.p1.col)}, ${p2Name} at ${coordLabel(state.spawns.p2.row, state.spawns.p2.col)}. ${firstUnit.name} moves first (+${formatMp(startGain)} MP)!`
    ];
    if (isOnTileType(firstUnit, "lava")) {
      applyLavaDamage(firstUnit, "started turn on");
    }
    triggerCrumbleAt(firstUnit.row, firstUnit.col);
    renderLog();
    initUnitSwatches();
    refreshReachable();
    syncUI();
  }

  // ---------------------------------------------------------------------------
  // Battlefield canvas rendering
  // ---------------------------------------------------------------------------
  const canvas = document.getElementById("battlefield-canvas");
  const ctx = canvas.getContext("2d");

  let canvasScale = 3;
  let lastCanvasDpr = 0;
  let lastCanvasMode = "";
  let canvasCssW = LOGICAL_W * 3;
  let canvasCssH = LOGICAL_H * 3;
  let lastProj3D = null;
  let lastUnitScreen = { p1: null, p2: null };

  function resizeBattlefieldCanvas() {
    const parent = canvas.closest(".battlefield-area") || canvas.parentElement;
    const rect = parent ? parent.getBoundingClientRect() : { width: 660, height: 600 };
    const mobile = isMobileViewport();
    const effectiveW = mobile ? Math.min(rect.width || window.innerWidth, window.innerWidth - 16) : rect.width;
    const availW = Math.max(240, effectiveW - (mobile ? 18 : 36));
    const availH = Math.max(240, rect.height - (mobile ? 76 : 86));
    const dpr = window.devicePixelRatio || 1;

    if (state.viewMode === "2d") {
      if (mobile) {
        const cssSize = Math.max(240, Math.min(Math.floor(availW), 440));
        const physScale = Math.max(2, Math.min(8, Math.round((cssSize * dpr) / LOGICAL_W)));
        if (canvasScale !== physScale || lastCanvasDpr !== dpr || lastCanvasMode !== "2d-m" || canvasCssW !== cssSize || canvas.width !== LOGICAL_W * physScale) {
          canvasScale = physScale;
          lastCanvasDpr = dpr;
          lastCanvasMode = "2d-m";
          canvasCssW = cssSize;
          canvasCssH = cssSize;
          canvas.width = LOGICAL_W * physScale;
          canvas.height = LOGICAL_H * physScale;
          canvas.style.width = `${cssSize}px`;
          canvas.style.height = `${cssSize}px`;
        }
      } else {
        const cssSize = Math.max(360, Math.min(Math.floor(availW), Math.floor(availH), 624));
        const physScale = Math.max(2, Math.min(6, Math.round((cssSize * dpr) / LOGICAL_W)));
        if (canvasScale !== physScale || lastCanvasDpr !== dpr || lastCanvasMode !== "2d" || canvasCssW !== cssSize || canvas.width !== LOGICAL_W * physScale) {
          canvasScale = physScale;
          lastCanvasDpr = dpr;
          lastCanvasMode = "2d";
          canvasCssW = cssSize;
          canvasCssH = cssSize;
          canvas.width = LOGICAL_W * physScale;
          canvas.height = LOGICAL_H * physScale;
          canvas.style.width = `${cssSize}px`;
          canvas.style.height = `${cssSize}px`;
        }
      }
    } else {
      const isSEView = state.viewMode === "se";
      const cw = mobile
        ? Math.max(260, Math.min(Math.floor(availW), 540))
        : Math.max(320, Math.min(Math.floor(availW), isSEView ? 820 : 760));
      const ch = mobile
        ? Math.max(240, Math.min(Math.round(cw * 0.86), 440))
        : Math.max(320, Math.min(Math.floor(availH), isSEView ? 650 : 570));
      const bw = Math.round(cw * dpr);
      const bh = Math.round(ch * dpr);
      const modeTag = state.viewMode + (mobile ? "-m" : "");
      if (lastCanvasMode !== modeTag || lastCanvasDpr !== dpr || canvas.width !== bw || canvas.height !== bh) {
        lastCanvasDpr = dpr;
        lastCanvasMode = modeTag;
        canvasCssW = cw;
        canvasCssH = ch;
        canvas.width = bw;
        canvas.height = bh;
        canvas.style.width = `${cw}px`;
        canvas.style.height = `${ch}px`;
      }
    }
  }
  resizeBattlefieldCanvas();

  // ---------------------------------------------------------------------------
  // 3D / Orthographic Angled Battlefield Renderer (45° Side & SE Corner)
  // ---------------------------------------------------------------------------
  const S45 = Math.SQRT1_2;
  const TILE_SIDE_PAL = {
    concrete: ["#696d75", "#575b63", "#444850"],
    cracked:  ["#5e626a", "#4c5058", "#3b3e46"],
    ash:      ["#62656e", "#484b52", "#2d2f35"],
    metal:    ["#8896aa", "#647082", "#404a58"],
    ice:      ["#6bb8f0", "#4694d4", "#296ca8"],
    thin_ice: ["#5ea8e0", "#3a7eb8", "#205587"],
    cloud:    ["#d7e3f0", "#adc0d6", "#849cb8"],
    sand:     ["#d4b572", "#b39350", "#8a6d33"],
    earth:    ["#753c12", "#582b0a", "#3b1c06"],
    coal:     ["#2c2f38", "#1f2128", "#131419"],
    glass:    ["#8ef0cf", "#58c9a5", "#349477"],
    bounce:   ["#b80d66", "#8a074b", "#590430"],
    magnet:   ["#636f82", "#424c5c", "#262d38"],
    circuit:  ["#0e6b1a", "#084b14", "#042a0a"],
    fan:      ["#5e6470", "#444954", "#2d313a"],
    dark:     ["#32203d", "#211529", "#130c18"],
    ocean:    ["#094580", "#063261", "#042347"],
    mist:     ["#262930", "#1b1d23", "#121418"],
    lava:     ["#6e1808", "#4a1006", "#2c0803"],
    training_mat: ["#324e7a", "#213659", "#14223b"]
  };

  function tileHeight3D(t) {
    if (t === "void") return 15.75;
    if (t === "ocean") return 12.6;
    if (t === "mist" || t === "lava") return 13.2;
    return 15.75;
  }

  function tileWx(c) { return (c - (GRID_SIZE - 1) / 2) * CELL; }
  function tileWy(r) { return (r - (GRID_SIZE - 1) / 2) * CELL; }

  function makeProjector3D(viewMode, projMode, cw, ch, panWx = 0, panWy = 0) {
    const isSE = viewMode === "se";
    const isPersp = projMode === "persp";
    const isSmall = GRID_SIZE === 3;
    const camDist = isSE ? 645 : 585;
    const spanW = (isSE ? (isPersp ? 378 : 374) : 309) * (isSmall ? 0.68 : 1);
    const spanH = (isSE ? (isPersp ? 290 : 270) : 246) * (isSmall ? 0.68 : 1);
    const padX = isSE ? 12 : 44;
    const padY = isSE ? 14 : 44;
    const scale = Math.min((cw - padX) / spanW, (ch - padY) / spanH);
    const cx = cw * 0.5;
    const cy = ch * (isSE ? (isPersp ? 0.455 : 0.515) : 0.538);

    function project(wx, wy, wz = 0) {
      const lx = wx - panWx;
      const ly = wy - panWy;
      const u = isSE ? (lx - ly) * S45 : lx;
      const v = isSE ? (lx + ly) * S45 : ly;
      const zDepth = v * S45 + wz * S45;
      const k = isPersp ? (camDist / Math.max(135, camDist - zDepth)) * scale : scale;
      return { x: cx + u * k, y: cy + (v * S45 - wz * S45) * k, k, v };
    }

    function unproject(sx, sy, targetZ = 15.75) {
      const dx = sx - cx, dy = sy - cy;
      let u, v;
      if (!isPersp) {
        u = dx / scale;
        v = (dy / scale + targetZ * S45) / S45;
      } else {
        const a = dy / (camDist * scale);
        const b = targetZ * S45;
        const t = (a * (camDist - b) + b) / (1 + a);
        v = t / S45;
        const k = (camDist / Math.max(90, camDist - (t + b))) * scale;
        u = dx / k;
      }
      const lx = isSE ? (u + v) * S45 : u;
      const ly = isSE ? (v - u) * S45 : v;
      return { wx: lx + panWx, wy: ly + panWy };
    }

    return { project, unproject, scale, isSE, isPersp, panWx, panWy };
  }

  function fillPoly3D(pts, fill, stroke, lw = 1) {
    ctx.beginPath();
    for (let i = 0; i < pts.length; i++) {
      if (i === 0) ctx.moveTo(pts[i].x, pts[i].y);
      else ctx.lineTo(pts[i].x, pts[i].y);
    }
    ctx.closePath();
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw; ctx.stroke(); }
  }

  function octVerts3D(cx, cy, h, cut) {
    return [
      [cx - h + cut, cy - h], [cx + h - cut, cy - h],
      [cx + h, cy - h + cut], [cx + h, cy + h - cut],
      [cx + h - cut, cy + h], [cx - h + cut, cy + h],
      [cx - h, cy + h - cut], [cx - h, cy - h + cut]
    ];
  }

  function drawTexturedTri3D(img, s0, s1, s2, p0, p1, p2, padPx = 0.85) {
    ctx.save();
    // Expand clip triangle slightly outward from centroid to eliminate subpixel anti-aliasing seams between sub-triangles
    const mx = (p0.x + p1.x + p2.x) / 3, my = (p0.y + p1.y + p2.y) / 3;
    const exp = (p) => {
      if (padPx <= 0) return p;
      const vx = p.x - mx, vy = p.y - my, len = Math.hypot(vx, vy) || 1;
      return { x: p.x + (vx / len) * padPx, y: p.y + (vy / len) * padPx };
    };
    const e0 = exp(p0), e1 = exp(p1), e2 = exp(p2);
    ctx.beginPath();
    ctx.moveTo(e0.x, e0.y); ctx.lineTo(e1.x, e1.y); ctx.lineTo(e2.x, e2.y);
    ctx.closePath();
    ctx.clip();
    const du1 = s1.u - s0.u, dv1 = s1.v - s0.v, du2 = s2.u - s0.u, dv2 = s2.v - s0.v;
    const det = du1 * dv2 - du2 * dv1;
    if (Math.abs(det) < 1e-6) { ctx.restore(); return; }
    const dx1 = p1.x - p0.x, dy1 = p1.y - p0.y, dx2 = p2.x - p0.x, dy2 = p2.y - p0.y;
    const a = (dx1 * dv2 - dx2 * dv1) / det, b = (dy1 * dv2 - dy2 * dv1) / det;
    const c = (dx2 * du1 - dx1 * du2) / det, d = (dy2 * du1 - dy1 * du2) / det;
    ctx.transform(a, b, c, d, p0.x - a * s0.u - c * s0.v, p0.y - b * s0.u - d * s0.v);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(img, 0, 0);
    ctx.restore();
  }

  function drawTexturedQuad3D(img, imgW, imgH, proj, wx0, wy0, wx1, wy1, wz, subdiv = 3, clipVerts = null) {
    if (!proj.isPersp) {
      // Exact single-pass affine mapping in Orthographic mode (zero triangles, zero seams!)
      const p00 = proj.project(wx0, wy0, wz), p10 = proj.project(wx1, wy0, wz), p01 = proj.project(wx0, wy1, wz);
      ctx.save();
      ctx.transform(
        (p10.x - p00.x) / imgW, (p10.y - p00.y) / imgW,
        (p01.x - p00.x) / imgH, (p01.y - p00.y) / imgH,
        p00.x, p00.y
      );
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(img, 0, 0);
      ctx.restore();
      return;
    }
    ctx.save();
    if (clipVerts) {
      ctx.beginPath();
      for (let i = 0; i < clipVerts.length; i++) {
        const cp = proj.project(clipVerts[i][0], clipVerts[i][1], wz);
        if (i === 0) ctx.moveTo(cp.x, cp.y); else ctx.lineTo(cp.x, cp.y);
      }
      ctx.closePath();
      ctx.clip();
    }
    for (let iy = 0; iy < subdiv; iy++) {
      const ty0 = iy / subdiv, ty1 = (iy + 1) / subdiv;
      const y0 = wy0 + (wy1 - wy0) * ty0, y1 = wy0 + (wy1 - wy0) * ty1;
      const v0 = imgH * ty0, v1 = imgH * ty1;
      for (let ix = 0; ix < subdiv; ix++) {
        const tx0 = ix / subdiv, tx1 = (ix + 1) / subdiv;
        const x0 = wx0 + (wx1 - wx0) * tx0, x1 = wx0 + (wx1 - wx0) * tx1;
        const u0 = imgW * tx0, u1 = imgW * tx1;
        const p00 = proj.project(x0, y0, wz), p10 = proj.project(x1, y0, wz);
        const p11 = proj.project(x1, y1, wz), p01 = proj.project(x0, y1, wz);
        drawTexturedTri3D(img, { u: u0, v: v0 }, { u: u1, v: v0 }, { u: u1, v: v1 }, p00, p10, p11, 0.85);
        drawTexturedTri3D(img, { u: u0, v: v0 }, { u: u1, v: v1 }, { u: u0, v: v1 }, p00, p11, p01, 0.85);
      }
    }
    ctx.restore();
  }

  function drawExtrudedSides3D(proj, verts, zBot, zTop, shadeFn, outline = "#080a0e") {
    const camX = proj.isSE ? 1 : 0, camY = 1;
    for (let i = 0; i < verts.length; i++) {
      const a = verts[i], b = verts[(i + 1) % verts.length];
      const nx = b[1] - a[1], ny = -(b[0] - a[0]);
      if (nx * camX + ny * camY <= 0.01) continue;
      const nLen = Math.hypot(nx, ny) || 1;
      fillPoly3D([
        proj.project(a[0], a[1], zTop), proj.project(b[0], b[1], zTop),
        proj.project(b[0], b[1], zBot), proj.project(a[0], a[1], zBot)
      ], shadeFn(nx / nLen, ny / nLen), outline, 1);
    }
  }

  function renderBattlefield3D(idx) {
    const isP2 = state.activeSide === "p2";
    const dpr = window.devicePixelRatio || 1;
    const cw = canvasCssW, ch = canvasCssH;
    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cw, ch);

    const panWx = (state.camCol - (GRID_SIZE - 1) / 2) * CELL;
    const panWy = (state.camRow - (GRID_SIZE - 1) / 2) * CELL;
    const proj = makeProjector3D(state.viewMode, state.projMode, cw, ch, panWx, panWy);
    lastProj3D = proj;

    const zBase = 3.0, zHalf = 15.75, zBorder = 15.75;
    const halfSpan = (GRID_SIZE * CELL) / 2;
    const B = halfSpan + 12;
    const wIn = halfSpan + 0.6;
    const wMid = halfSpan + 5.7;
    const wOut = halfSpan + 11.1;
    const rIn = halfSpan + 3.5;
    const rOut = halfSpan + 8.4;

    // Painter-sorted individual Border Wall segments, Half Spaces & Tiles (no solid underside sheet so Void spaces open transparently onto the Matrix backdrop!)
    const items = [];

    // Individual sharpened trapezoidal border wall pieces tucked snugly between the outer Half Spaces (48-unit grid)
    for (let i = 0; i < GRID_SIZE; i++) {
      const cx = tileWx(i), cy = tileWy(i);
      // North edge piece (between North Half Spaces, flush against row 0)
      items.push({
        kind: "border", edge: "n", wx: cx, wy: -wMid, depth: (proj.isSE ? (cx - wMid) : -wMid) - 0.05,
        verts: [[cx - 22.5, -wOut], [cx + 22.5, -wOut], [cx + 12.3, -wIn], [cx - 12.3, -wIn]],
        rail:  [[cx - 19.2, -rOut], [cx + 19.2, -rOut], [cx + 14.5, -rIn], [cx - 14.5, -rIn]]
      });
      // South edge piece (between South Half Spaces, flush against bottom row)
      items.push({
        kind: "border", edge: "s", wx: cx, wy: wMid, depth: (proj.isSE ? (cx + wMid) : wMid) + 0.05,
        verts: [[cx - 12.3, wIn], [cx + 12.3, wIn], [cx + 22.5, wOut], [cx - 22.5, wOut]],
        rail:  [[cx - 14.5, rIn], [cx + 14.5, rIn], [cx + 19.2, rOut], [cx - 19.2, rOut]]
      });
      // West edge piece (between West Half Spaces, flush against col 0)
      items.push({
        kind: "border", edge: "w", wx: -wMid, wy: cy, depth: (proj.isSE ? (-wMid + cy) : cy) - 0.05,
        verts: [[-wOut, cy - 22.5], [-wIn, cy - 12.3], [-wIn, cy + 12.3], [-wOut, cy + 22.5]],
        rail:  [[-rOut, cy - 19.2], [-rIn, cy - 14.5], [-rIn, cy + 14.5], [-rOut, cy + 19.2]]
      });
      // East edge piece (between East Half Spaces, flush against rightmost col)
      items.push({
        kind: "border", edge: "e", wx: wMid, wy: cy, depth: (proj.isSE ? (wMid + cy) : cy) + 0.05,
        verts: [[wIn, cy - 12.3], [wOut, cy - 22.5], [wOut, cy + 22.5], [wIn, cy + 12.3]],
        rail:  [[rIn, cy - 14.5], [rOut, cy - 19.2], [rOut, cy + 19.2], [rIn, cy + 14.5]]
      });
    }

    for (let hr = 0; hr <= GRID_SIZE; hr++) {
      for (let hc = 0; hc <= GRID_SIZE; hc++) {
        const wx = (hc - GRID_SIZE / 2) * CELL, wy = (hr - GRID_SIZE / 2) * CELL;
        items.push({ kind: "half", hr, hc, wx, wy, depth: (proj.isSE ? (wx + wy) : wy) - 0.02 });
      }
    }
    for (let r = 0; r < GRID_SIZE; r++) {
      for (let c = 0; c < GRID_SIZE; c++) {
        const wx = tileWx(c), wy = tileWy(r);
        items.push({ kind: "tile", r, c, wx, wy, depth: proj.isSE ? (wx + wy) : wy });
      }
    }
    items.sort((a, b) => a.depth - b.depth);

    const cPulse = 0.55 + 0.45 * Math.sin(state.tick * 0.22);
    const qsNeighbors = state.quickStepActive ? getCardinalNeighbors(state.units[state.activeSide].row, state.units[state.activeSide].col) : [];
    const qsSet = new Set(qsNeighbors.map((n) => tileKey(n.row, n.col)));
    const tsPlaceOpts = state.tileStonePlaceActive ? getTileStonePlacementTiles(state.units[state.activeSide]) : [];
    const tsPlaceSet = new Set(tsPlaceOpts.map((n) => tileKey(n.row, n.col)));
    const dronePlaceOpts = state.dronePlaceActive ? getScoutDronePlacementTiles(state.units[state.activeSide]) : [];
    const dronePlaceSet = new Set(dronePlaceOpts.map((n) => tileKey(n.row, n.col)));
    const activeDrone = state.droneRepositionActive ? getUnitScoutDrone(state.activeSide) : null;
    const droneRepoOpts = activeDrone ? getScoutDroneRepositionTiles(activeDrone) : [];
    const droneRepoSet = new Set(droneRepoOpts.map((n) => tileKey(n.row, n.col)));
    const atkTargetTiles = state.attackTargetSelect ? state.attackTargetSelect.tiles : null;
    const palmPickActive = isPalmStoneBoardPickActive();
    const palmCoverPlans = palmPickActive
      ? ((state.pendingAttack.palmStonePick.plans && state.pendingAttack.palmStonePick.plans.length)
          ? state.pendingAttack.palmStonePick.plans
          : getSolarPalmBlockPlans(state.pendingAttack, state.units[state.pendingAttack.defenderId]))
      : null;
    const palmStoneMap = palmCoverPlans ? new Map(palmCoverPlans.map((p) => [tileKey(p.stone.row, p.stone.col), p])) : null;
    const palmHoveredPlan = (palmStoneMap && state.hoveredTile)
      ? (palmStoneMap.get(tileKey(state.hoveredTile.row, state.hoveredTile.col)) || null)
      : null;
    const palmCoverSet = palmCoverPlans
      ? new Set(
          palmHoveredPlan
            ? [tileKey(palmHoveredPlan.placeRow, palmHoveredPlan.placeCol)]
            : palmCoverPlans.map((p) => tileKey(p.placeRow, p.placeCol))
        )
      : null;
    const magOptSet = state.magnetChoice ? new Set(state.magnetChoice.options.map((m) => tileKey(m.row, m.col))) : null;
    const pushOptSet = state.pushChoice ? new Set(state.pushChoice.options.map((m) => tileKey(m.row, m.col))) : null;
    const adminPusherCur = state.objectPusherOpen ? getObjectPusherTargetEntity() : null;
    const adminPusherOptSet = adminPusherCur ? new Set(getObjectPusherOptions().map((m) => tileKey(m.row, m.col))) : null;
    const adminPusherPickSet = (state.objectPusherOpen && !adminPusherCur)
      ? new Set([
          tileKey(state.units.p1.row, state.units.p1.col),
          tileKey(state.units.p2.row, state.units.p2.col),
          ...state.objects.map((o) => tileKey(o.row, o.col))
        ])
      : null;

    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      if (it.kind === "border") {
        drawExtrudedSides3D(proj, it.verts, zBase, zBorder, (nx, ny) => {
          const l = -nx * 0.45 + ny * 0.55;
          return l > 0.35 ? "#393e48" : l > 0.05 ? "#282c34" : "#191c22";
        }, "#07090d");
        const topPts = it.verts.map(([x, y]) => proj.project(x, y, zBorder));
        fillPoly3D(topPts, "#333740", "#07090d", 1.1);
        // Raised machined center rail + crisp bevel highlight
        const railPts = it.rail.map(([x, y]) => proj.project(x, y, zBorder + 0.45));
        fillPoly3D(railPts, "#464c58", "#656d7d", 0.9);
        // Twin recessed expansion seams + metallic rivets along the wall piece
        const horiz = it.edge === "n" || it.edge === "s";
        [-8.0, 8.0].forEach((off) => {
          const a = horiz ? proj.project(it.wx + off, it.wy - 3.6, zBorder + 0.5) : proj.project(it.wx - 3.6, it.wy + off, zBorder + 0.5);
          const b = horiz ? proj.project(it.wx + off, it.wy + 3.6, zBorder + 0.5) : proj.project(it.wx + 3.6, it.wy + off, zBorder + 0.5);
          ctx.save();
          ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y);
          ctx.strokeStyle = "#12151b"; ctx.lineWidth = 1.2; ctx.stroke();
          ctx.restore();
        });
        [-12.2, 12.2].forEach((off) => {
          const rp = horiz ? proj.project(it.wx + off, it.wy, zBorder + 0.55) : proj.project(it.wx, it.wy + off, zBorder + 0.55);
          ctx.save();
          ctx.fillStyle = "#8a94a6";
          ctx.beginPath(); ctx.arc(rp.x, rp.y, Math.max(1.1, rp.k * 1.1), 0, Math.PI * 2); ctx.fill();
          ctx.restore();
        });
      } else if (it.kind === "half") {
        if (isHalfSpaceVoid(it.hr, it.hc)) continue;
        const hR = 12.15;
        const dVerts = [
          [it.wx, it.wy - hR], [it.wx + hR, it.wy], [it.wx, it.wy + hR], [it.wx - hR, it.wy]
        ];
        drawExtrudedSides3D(proj, dVerts, zBase, zHalf, (nx) => (nx > 0 ? "#1b1d22" : "#30343d"), "#07090d");
        drawTexturedQuad3D(sprites.half, HALF_DIAM, HALF_DIAM, proj, it.wx - hR, it.wy - hR, it.wx + hR, it.wy + hR, zHalf, 2, dVerts);
      } else {
        const tType = tileAt(it.r, it.c);
        const k = tileKey(it.r, it.c);
        const zTop = tileHeight3D(tType);
        const octV = octVerts3D(it.wx, it.wy, 24.0, 12.0);
        if (tType !== "void") {
          const pal = TILE_SIDE_PAL[tType] || TILE_SIDE_PAL.concrete;
          drawExtrudedSides3D(proj, octV, zBase, zTop, (nx, ny) => {
            const l = -nx * 0.45 + ny * 0.55;
            return l > 0.35 ? pal[0] : l > 0.05 ? pal[1] : pal[2];
          }, "#090b0f");
          const crumbling = state.crumbleTimers.has(k);
          const tileSp = crumbling && tType === "cracked"
            ? sprites.crackedCrumbling
            : crumbling && tType === "thin_ice"
              ? sprites.thinIceCrumbling
              : getTileSprite(tType, idx);
          drawTexturedQuad3D(tileSp, CELL, CELL, proj, it.wx - 24, it.wy - 24, it.wx + 24, it.wy + 24, zTop, 3, octV);
        }
        // Void spaces draw no slab or fill — opening a transparent hole straight through to the Matrix background!

        // Per-tile highlights mapped onto the tile's top plane
        const hPts = octVerts3D(it.wx, it.wy, 22.0, 11.0).map(([x, y]) => proj.project(x, y, zTop + 0.2));
        const crEntry = state.crumbleTimers.get(k);
        if (crEntry) {
          fillPoly3D(hPts, null, crEntry.roundsLeft === 1 ? `rgba(255, 78, 92, ${cPulse.toFixed(2)})` : `rgba(255, 196, 64, ${cPulse.toFixed(2)})`, 1.6);
        }

        if (state.spawnEditMode === "select_tile" || state.objectPlacerOpen) {
          fillPoly3D(hPts, "rgba(255, 196, 56, 0.14)", "rgba(255, 213, 112, 0.55)", 1.1);
          if (state.hoveredTile && state.hoveredTile.row === it.r && state.hoveredTile.col === it.c) {
            fillPoly3D(hPts, "rgba(255, 224, 112, 0.34)", "#ffe070", 2.0);
          }
        } else if (state.objectPusherOpen) {
          const isHov = state.hoveredTile && state.hoveredTile.row === it.r && state.hoveredTile.col === it.c;
          if (adminPusherCur && adminPusherCur.row === it.r && adminPusherCur.col === it.c) {
            fillPoly3D(hPts, "rgba(56, 189, 248, 0.34)", "#7dd3fc", 2.2);
          } else if (adminPusherOptSet && adminPusherOptSet.has(k)) {
            const pPulse = 0.65 + 0.35 * Math.sin(state.tick * 0.22);
            fillPoly3D(hPts, isHov ? "rgba(251, 146, 60, 0.48)" : `rgba(251, 146, 60, ${(0.22 * pPulse).toFixed(2)})`, isHov ? "#fff7ed" : "#fb923c", isHov ? 2.2 : 1.6);
          } else if (adminPusherPickSet && adminPusherPickSet.has(k)) {
            const pPulse = 0.65 + 0.35 * Math.sin(state.tick * 0.2);
            fillPoly3D(hPts, isHov ? "rgba(255, 224, 112, 0.38)" : `rgba(251, 146, 60, ${(0.24 * pPulse).toFixed(2)})`, isHov ? "#ffe070" : "#fdba74", isHov ? 2.2 : 1.7);
          }
        } else if (state.mapEditorOpen && state.hoveredTile && state.hoveredTile.row === it.r && state.hoveredTile.col === it.c) {
          fillPoly3D(hPts, "rgba(255, 196, 56, 0.25)", "#ffd570", 2.0);
        } else if (state.quickStepActive && qsSet.has(k)) {
          const isHov = state.hoveredTile && state.hoveredTile.row === it.r && state.hoveredTile.col === it.c;
          fillPoly3D(hPts, isHov ? "rgba(56, 189, 248, 0.42)" : "rgba(56, 189, 248, 0.24)", isHov ? "#e0f2fe" : "#38bdf8", isHov ? 2.1 : 1.5);
        } else if (state.tileStonePlaceActive && tsPlaceSet.has(k)) {
          const isHov = state.hoveredTile && state.hoveredTile.row === it.r && state.hoveredTile.col === it.c;
          const isMetal = tType === "metal";
          fillPoly3D(hPts, isHov ? "rgba(251, 191, 36, 0.46)" : isMetal ? "rgba(251, 191, 36, 0.28)" : "rgba(203, 213, 225, 0.26)", isHov ? "#fef3c7" : isMetal ? "#fbbf24" : "#e2e8f0", isHov ? 2.2 : 1.6);
        } else if ((state.dronePlaceActive && dronePlaceSet.has(k)) || (state.droneRepositionActive && droneRepoSet.has(k))) {
          const isHov = state.hoveredTile && state.hoveredTile.row === it.r && state.hoveredTile.col === it.c;
          const dPulse = 0.65 + 0.35 * Math.sin(state.tick * 0.22);
          fillPoly3D(hPts, isHov ? "rgba(56, 189, 248, 0.50)" : `rgba(56, 189, 248, ${(0.24 * dPulse).toFixed(2)})`, isHov ? "#e0f2fe" : "#38bdf8", isHov ? 2.3 : 1.7);
        } else if (palmPickActive && (palmStoneMap.has(k) || palmCoverSet.has(k))) {
          const pPulse = 0.65 + 0.35 * Math.sin(state.tick * 0.24);
          const isHov = state.hoveredTile && state.hoveredTile.row === it.r && state.hoveredTile.col === it.c;
          if (palmStoneMap.has(k)) {
            fillPoly3D(hPts, isHov ? "rgba(217, 70, 239, 0.52)" : `rgba(217, 70, 239, ${(0.28 * pPulse).toFixed(2)})`, isHov ? "#fdf4ff" : "#e879f9", isHov ? 2.5 : 1.9);
          } else {
            fillPoly3D(hPts, palmHoveredPlan ? "rgba(56, 189, 248, 0.52)" : `rgba(56, 189, 248, ${(0.32 * pPulse).toFixed(2)})`, palmHoveredPlan ? "#e0f2fe" : "#38bdf8", palmHoveredPlan ? 2.5 : 2.0);
          }
        } else if (atkTargetTiles && atkTargetTiles.has(k)) {
          const tPulse = 0.65 + 0.35 * Math.sin(state.tick * 0.24);
          const isHov = state.hoveredTile && state.hoveredTile.row === it.r && state.hoveredTile.col === it.c;
          const ent = atkTargetTiles.get(k);
          const isPullOnlyStone = !ent.enemy && !ent.crater && state.attackTargetSelect.cardId === "solar_palm" && ent.objs.every((o) => !o.strike || !o.strike.canHit);
          if (ent.enemy) {
            fillPoly3D(hPts, isHov ? "rgba(255, 78, 108, 0.5)" : `rgba(255, 78, 108, ${(0.26 * tPulse).toFixed(2)})`, isHov ? "#ffe070" : "#ff6b81", isHov ? 2.4 : 1.8);
          } else if (ent.crater) {
            fillPoly3D(hPts, isHov ? "rgba(245, 158, 11, 0.48)" : `rgba(245, 158, 11, ${(0.10 * tPulse).toFixed(2)})`, isHov ? "#fef08a" : "rgba(251, 191, 36, 0.48)", isHov ? 2.4 : 1.2);
          } else if (isPullOnlyStone) {
            fillPoly3D(hPts, isHov ? "rgba(217, 70, 239, 0.48)" : `rgba(217, 70, 239, ${(0.24 * tPulse).toFixed(2)})`, isHov ? "#fdf4ff" : "#e879f9", isHov ? 2.4 : 1.8);
          } else {
            fillPoly3D(hPts, isHov ? "rgba(251, 146, 60, 0.48)" : `rgba(251, 146, 60, ${(0.24 * tPulse).toFixed(2)})`, isHov ? "#fff7ed" : "#fb923c", isHov ? 2.4 : 1.8);
          }
        } else if (pushOptSet && pushOptSet.has(k)) {
          const pPulse = 0.65 + 0.35 * Math.sin(state.tick * 0.22);
          const isHov = state.hoveredTile && state.hoveredTile.row === it.r && state.hoveredTile.col === it.c;
          const isReturn = state.pushChoice && state.pushChoice.pushKind === "teleport_return";
          fillPoly3D(
            hPts,
            isReturn
              ? (isHov ? "rgba(244, 63, 94, 0.52)" : `rgba(244, 63, 94, ${(0.26 * pPulse).toFixed(2)})`)
              : (isHov ? "rgba(251, 146, 60, 0.48)" : `rgba(251, 146, 60, ${(0.24 * pPulse).toFixed(2)})`),
            isReturn ? (isHov ? "#ffe4e6" : "#fb7185") : (isHov ? "#fff7ed" : "#fb923c"),
            isHov ? 2.4 : 1.8
          );
        } else if (magOptSet && magOptSet.has(k)) {
          const mPulse = 0.65 + 0.35 * Math.sin(state.tick * 0.2);
          const isHov = state.hoveredTile && state.hoveredTile.row === it.r && state.hoveredTile.col === it.c;
          fillPoly3D(hPts, isHov ? "rgba(120, 195, 255, 0.42)" : `rgba(110, 175, 255, ${(0.24 * mPulse).toFixed(2)})`, isHov ? "#ffffff" : "#78c8ff", isHov ? 2.2 : 1.7);
        } else if (!state.busy && !state.winnerId && !isAnyModalOpen() && !isAdminBoardMode() && !state.pendingAttack && !state.quickStepActive && !state.tileStonePlaceActive && !state.dronePlaceActive && !state.droneRepositionActive && !state.attackTargetSelect && !state.magnetChoice && !state.pushChoice) {
          const actPal3D = getActivePaletteKey();
          if (state.showReachable && tutShowWalkable() && state.reachable.has(k)) {
            fillPoly3D(hPts, getPaletteAccentRgba(actPal3D, 0.18), getPaletteStrokeRgba(actPal3D, 0.78), 1.3);
          }
          if (isMenuMode()) {
            const hm = getHubModeAt(it.r, it.c);
            if (hm) {
              const lockedMode = isHubModeLocked(hm);
              if (lockedMode) {
                fillPoly3D(hPts, "rgba(6, 10, 18, 0.56)", "rgba(148, 163, 184, 0.35)", 1.2);
              } else if (hm.key === "tutorial" && !hasVisitedTutorial()) {
                const bPulse = 0.55 + 0.45 * Math.sin(state.tick * 0.16);
                fillPoly3D(hPts, `rgba(74, 222, 128, ${(0.22 * bPulse).toFixed(2)})`, "#4ade80", 2.2);
              }
            }
          } else if (isTutorialMode() && state.tutorial && (state.tutorial.part === 4 || state.tutorial.part === 4.5) && it.r === 3 && it.c === 2) {
            const bPulse = 0.55 + 0.45 * Math.sin(state.tick * 0.18);
            fillPoly3D(hPts, `rgba(74, 222, 128, ${(0.26 * bPulse).toFixed(2)})`, "#4ade80", 2.4);
          }
          if (tutCanInspectBoard() && state.hoveredTile && state.hoveredTile.row === it.r && state.hoveredTile.col === it.c) {
            if (tutCanMove() && state.reachable.has(k)) {
              fillPoly3D(hPts, "rgba(255, 224, 112, 0.26)", "#ffe070", 2.0);
            } else if (tType !== "void") {
              fillPoly3D(hPts, null, getPaletteStrokeRgba(actPal3D, 0.5), 1.3);
            }
          }
        }
      }
    }

    // Crumbling countdown badges (2R / 1R) — hidden on mobile (shown in tap space readout popup)
    if (!isMobileViewport()) {
      state.crumbleTimers.forEach((entry) => {
        const p = proj.project(tileWx(entry.col), tileWy(entry.row) + 13.5, tileHeight3D(tileAt(entry.row, entry.col)) + 2.0);
        ctx.save();
        ctx.font = "bold 10px ui-monospace, SFMono-Regular, Consolas, monospace";
        ctx.textAlign = "center"; ctx.textBaseline = "middle";
        ctx.fillStyle = "rgba(8, 8, 12, 0.88)";
        ctx.fillRect(p.x - 11, p.y - 7, 22, 13);
        ctx.fillStyle = entry.roundsLeft === 1 ? "#ff6b7a" : "#ffd570";
        ctx.fillText(`${entry.roundsLeft}R`, p.x, p.y);
        ctx.restore();
      });
    }

    // Magnet Choice beams
    if (state.magnetChoice) {
      const mc = state.magnetChoice, u = state.units[mc.unitId];
      const uP = proj.project(tileWx(u.col), tileWy(u.row), tileHeight3D(tileAt(u.row, u.col)) + 9);
      mc.options.forEach((mag) => {
        const mP = proj.project(tileWx(mag.col), tileWy(mag.row), tileHeight3D("magnet") + 6);
        ctx.save();
        ctx.beginPath(); ctx.moveTo(uP.x, uP.y); ctx.lineTo(mP.x, mP.y);
        ctx.strokeStyle = "rgba(120, 195, 255, 0.88)";
        ctx.lineWidth = 2.4; ctx.setLineDash([4, 3]); ctx.stroke();
        ctx.restore();
      });
    }

    // Hover / pending-move path, magnet preview, Ice/Thin Ice slide preview & MP cost badge
    const previewTile3D = state.touchPendingMove || state.hoveredTile;
    // Active 3D dashed pull trajectory & COVER label when picking a Solar Palm Pull Cover stone on-board
    if (palmPickActive && palmCoverPlans && palmCoverPlans.length > 0) {
      const shownPlans = palmHoveredPlan ? [palmHoveredPlan] : (palmCoverPlans.length === 1 ? [palmCoverPlans[0]] : []);
      shownPlans.forEach((plan) => {
        const spFrom = proj.project(tileWx(plan.stone.col), tileWy(plan.stone.row), tileHeight3D(tileAt(plan.stone.row, plan.stone.col)) + 4);
        const spTo = proj.project(tileWx(plan.placeCol), tileWy(plan.placeRow), tileHeight3D(tileAt(plan.placeRow, plan.placeCol)) + 4);
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(spFrom.x, spFrom.y);
        ctx.lineTo(spTo.x, spTo.y);
        ctx.strokeStyle = "#7dd3fc";
        ctx.lineWidth = 2.8;
        ctx.setLineDash([6, 4]);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = "#bae6fd";
        ctx.beginPath();
        ctx.arc(spTo.x, spTo.y, 4.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      });
      const labeledCover = new Set();
      (palmHoveredPlan ? [palmHoveredPlan] : palmCoverPlans).forEach((plan) => {
        const ck = tileKey(plan.placeRow, plan.placeCol);
        if (labeledCover.has(ck)) return;
        labeledCover.add(ck);
        const cp = proj.project(tileWx(plan.placeCol), tileWy(plan.placeRow), tileHeight3D(tileAt(plan.placeRow, plan.placeCol)) + 3.5);
        ctx.save();
        ctx.font = "bold 10px ui-monospace, SFMono-Regular, Consolas, monospace";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillStyle = "rgba(7, 25, 44, 0.88)";
        ctx.fillRect(cp.x - 22, cp.y - 7.5, 44, 15);
        ctx.strokeStyle = "#38bdf8";
        ctx.lineWidth = 1.1;
        ctx.strokeRect(cp.x - 22, cp.y - 7.5, 44, 15);
        ctx.fillStyle = "#bae6fd";
        ctx.fillText("COVER", cp.x, cp.y + 0.5);
        ctx.restore();
      });
    }

    if (tutCanInspectBoard() && !state.busy && !state.winnerId && !isAnyModalOpen() && !isAdminBoardMode() && !state.pendingAttack && !state.quickStepActive && !state.tileStonePlaceActive && !state.dronePlaceActive && !state.droneRepositionActive && !state.magnetChoice && !state.pushChoice && !state.attackTargetSelect && previewTile3D) {
      const hKey = tileKey(previewTile3D.row, previewTile3D.col);
      const entry = tutCanMove() ? state.reachable.get(hKey) : null;
      if (entry && entry.path && entry.path.length >= 2) {
        ctx.save();
        ctx.beginPath();
        for (let i = 0; i < entry.path.length; i++) {
          const pt = entry.path[i];
          const sp = proj.project(tileWx(pt.col), tileWy(pt.row), tileHeight3D(tileAt(pt.row, pt.col)) + 3.5);
          if (i === 0) ctx.moveTo(sp.x, sp.y); else ctx.lineTo(sp.x, sp.y);
        }
        ctx.strokeStyle = "rgba(255, 228, 128, 0.95)";
        ctx.lineWidth = 2.4; ctx.setLineDash([5, 4]); ctx.lineCap = "round"; ctx.lineJoin = "round"; ctx.stroke();
        ctx.setLineDash([]); ctx.fillStyle = "rgba(255, 228, 128, 0.95)";
        for (let i = 1; i < entry.path.length; i++) {
          const pt = entry.path[i];
          const sp = proj.project(tileWx(pt.col), tileWy(pt.row), tileHeight3D(tileAt(pt.row, pt.col)) + 3.5);
          ctx.beginPath(); ctx.arc(sp.x, sp.y, i === entry.path.length - 1 ? 3.8 : 2.5, 0, Math.PI * 2); ctx.fill();
        }
        ctx.restore();

        const destZ = tileHeight3D(tileAt(previewTile3D.row, previewTile3D.col));
        const destP = proj.project(tileWx(previewTile3D.col), tileWy(previewTile3D.row), destZ + 4.5);
        const nearMags = findCardinalMagnets(previewTile3D.row, previewTile3D.col);
        nearMags.forEach((nm) => {
          const mp = proj.project(tileWx(nm.col), tileWy(nm.row), tileHeight3D("magnet") + 4.5);
          ctx.save(); ctx.beginPath(); ctx.moveTo(destP.x, destP.y); ctx.lineTo(mp.x, mp.y);
          ctx.strokeStyle = "rgba(255, 110, 140, 0.88)"; ctx.lineWidth = 2.2; ctx.setLineDash([4, 3]); ctx.stroke(); ctx.restore();
        });

        const hoverType = tileAt(previewTile3D.row, previewTile3D.col);
        if (hoverType === "ice" || hoverType === "thin_ice") {
          const pPrev = entry.path[entry.path.length - 2], pEnd = entry.path[entry.path.length - 1];
          const sr = pEnd.row + Math.sign(pEnd.row - pPrev.row), sc = pEnd.col + Math.sign(pEnd.col - pPrev.col);
          if (sr >= 0 && sr < GRID_SIZE && sc >= 0 && sc < GRID_SIZE) {
            const sp2 = proj.project(tileWx(sc), tileWy(sr), tileHeight3D(tileAt(sr, sc)) + 4.5);
            ctx.save(); ctx.beginPath(); ctx.moveTo(destP.x, destP.y); ctx.lineTo(sp2.x, sp2.y);
            ctx.strokeStyle = "rgba(125, 226, 255, 0.92)"; ctx.lineWidth = 2.4; ctx.setLineDash([4, 3]); ctx.stroke(); ctx.restore();
          }
        }

        const badgeP = proj.project(tileWx(previewTile3D.col), tileWy(previewTile3D.row), destZ + 21);
        const costText = `${formatMp(entry.costHalf)} MP`;
        ctx.save();
        ctx.font = "bold 10px ui-monospace, SFMono-Regular, Consolas, monospace";
        const tw = ctx.measureText(costText).width + 10;
        ctx.fillStyle = "rgba(10, 10, 12, 0.92)";
        ctx.fillRect(badgeP.x - tw / 2, badgeP.y - 8, tw, 15);
        ctx.strokeStyle = "rgba(255, 224, 112, 0.65)"; ctx.lineWidth = 1;
        ctx.strokeRect(badgeP.x - tw / 2, badgeP.y - 8, tw, 15);
        ctx.fillStyle = "#ffe08a"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
        ctx.fillText(costText, badgeP.x, badgeP.y);
        ctx.restore();
      }
    }

    // Active Shot / Deflect projectile beam FX (3D)
    if (state.shotBeam) {
      const sb = state.shotBeam;
      const frac = 1 - sb.framesLeft / sb.maxFrames;
      const alpha = Math.max(0, sb.framesLeft / sb.maxFrames);
      const p0 = proj.project(tileWx(sb.fromCol), tileWy(sb.fromRow), 27);
      const p1 = proj.project(tileWx(sb.toCol), tileWy(sb.toRow), 27);
      const curX = p0.x + (p1.x - p0.x) * Math.min(1, frac * 1.65);
      const curY = p0.y + (p1.y - p0.y) * Math.min(1, frac * 1.65);
      ctx.save();
      ctx.globalAlpha = Math.min(1, alpha * 1.35);
      ctx.beginPath(); ctx.moveTo(p0.x, p0.y); ctx.lineTo(curX, curY);
      ctx.strokeStyle = sb.color || "#fb923c";
      ctx.lineWidth = 4.2; ctx.lineCap = "round"; ctx.stroke();
      ctx.beginPath(); ctx.arc(curX, curY, 5.5, 0, Math.PI * 2);
      ctx.fillStyle = "#ffffff"; ctx.fill();
      ctx.restore();
      sb.framesLeft--;
      if (sb.framesLeft <= 0) state.shotBeam = null;
    }

    // Active Magnet pull plasma beam
    if (state.magnetBeam) {
      const b = state.magnetBeam;
      const pulse = 0.65 + 0.35 * Math.sin(state.tick * 0.45);
      const p0 = proj.project(tileWx(b.fromCol), tileWy(b.fromRow), 24);
      const p1 = proj.project(tileWx(b.toCol), tileWy(b.toRow), 24);
      ctx.save();
      ctx.beginPath(); ctx.moveTo(p0.x, p0.y); ctx.lineTo(p1.x, p1.y);
      ctx.strokeStyle = `rgba(110, 175, 255, ${pulse})`; ctx.lineWidth = 4.5; ctx.stroke();
      ctx.strokeStyle = `rgba(255, 95, 110, ${pulse})`; ctx.lineWidth = 2.0; ctx.setLineDash([5, 3]); ctx.stroke();
      ctx.restore();
    }

    // Spawn markers in Move Spawn Point mode
    if (state.spawnEditMode !== null) {
      const spList = isPveMode() ? [["p1", "#93e1ff"]] : [["p1", "#93e1ff"], ["p2", "#ffa3ad"]];
      spList.forEach(([uid, col]) => {
        const sp = state.spawns[uid];
        const p = proj.project(tileWx(sp.col), tileWy(sp.row) - 13.5, tileHeight3D(tileAt(sp.row, sp.col)) + 6);
        ctx.save();
        ctx.font = "bold 10px ui-monospace, SFMono-Regular, Consolas, monospace";
        ctx.textAlign = "center"; ctx.textBaseline = "middle";
        ctx.fillStyle = "rgba(6, 8, 10, 0.88)"; ctx.fillRect(p.x - 10, p.y - 6.5, 20, 13);
        ctx.fillStyle = col; ctx.fillText(uid === "p1" ? "S1" : "S2", p.x, p.y);
        ctx.restore();
      });
    }

    // Helper: draw a textured 3D vertical quad (p00=TL, p10=TR, p01=BL, p11=BR) preserving crisp pixel art
    function drawTexturedVertQuad3D(img, p00, p10, p01, p11) {
      const iw = img.width, ih = img.height;
      if (!proj.isPersp) {
        ctx.save();
        ctx.transform(
          (p10.x - p00.x) / iw, (p10.y - p00.y) / iw,
          (p01.x - p00.x) / ih, (p01.y - p00.y) / ih,
          p00.x, p00.y
        );
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(img, 0, 0);
        ctx.restore();
        return;
      }
      const lerpP = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
      const subdiv = 2;
      for (let iy = 0; iy < subdiv; iy++) {
        const ty0 = iy / subdiv, ty1 = (iy + 1) / subdiv;
        const l0 = lerpP(p00, p01, ty0), r0 = lerpP(p10, p11, ty0);
        const l1 = lerpP(p00, p01, ty1), r1 = lerpP(p10, p11, ty1);
        const v0 = ih * ty0, v1 = ih * ty1;
        for (let ix = 0; ix < subdiv; ix++) {
          const tx0 = ix / subdiv, tx1 = (ix + 1) / subdiv;
          const q00 = lerpP(l0, r0, tx0), q10 = lerpP(l0, r0, tx1);
          const q01 = lerpP(l1, r1, tx0), q11 = lerpP(l1, r1, tx1);
          const u0 = iw * tx0, u1 = iw * tx1;
          drawTexturedTri3D(img, { u: u0, v: v0 }, { u: u1, v: v0 }, { u: u1, v: v1 }, q00, q10, q11, 0.7);
          drawTexturedTri3D(img, { u: u0, v: v0 }, { u: u1, v: v1 }, { u: u0, v: v1 }, q00, q11, q01, 0.7);
        }
      }
    }

    function drawTileStone3D(obj, wx, wy, zFloor) {
      const h = 17.5;     // slightly smaller than 24-half-width tile so underlying tile edges remain visible
      const cubeH = 34.0;
      const z0 = zFloor + 0.15;
      const z1 = z0 + cubeH;
      const isDmg = obj.hp < obj.maxHp * 0.5;
      const intangible = isObjectIntangible(obj);
      const faces = getTileStoneFaces(obj.mimicTile || "concrete");
      const topImg = isDmg ? faces.topDmg : faces.top;
      const frontImg = isDmg ? faces.frontDmg : faces.front;
      const sideImg = isDmg ? faces.sideDmg : faces.side;
      const edgeStroke = intangible ? "rgba(186, 230, 253, 0.82)" : "#090b0f";

      ctx.save();
      if (intangible) ctx.globalAlpha = 0.46;

      // Ground contact shadow on the tile beneath the cube
      const shPts = [
        [wx - h - 1.6, wy - h - 0.8], [wx + h + 1.8, wy - h - 0.8],
        [wx + h + 1.8, wy + h + 2.2], [wx - h - 1.6, wy + h + 2.2]
      ].map(([x, y]) => proj.project(x, y, zFloor + 0.1));
      fillPoly3D(shPts, intangible ? "rgba(56, 189, 248, 0.24)" : "rgba(3, 6, 12, 0.52)", null, 0);

      // Cube corners (top & bottom)
      const tNW = proj.project(wx - h, wy - h, z1), tNE = proj.project(wx + h, wy - h, z1);
      const tSE = proj.project(wx + h, wy + h, z1), tSW = proj.project(wx - h, wy + h, z1);
      const bNW = proj.project(wx - h, wy - h, z0), bNE = proj.project(wx + h, wy - h, z0);
      const bSE = proj.project(wx + h, wy + h, z0), bSW = proj.project(wx - h, wy + h, z0);

      // Visible vertical faces (South always faces viewer; in SE Corner view East also faces viewer; in Side Persp draw visible outer side)
      const showEast = proj.isSE || (proj.isPersp && wx < -6);
      const showWest = !proj.isSE && proj.isPersp && wx > 6;
      if (showWest) {
        drawTexturedVertQuad3D(sideImg, tNW, tSW, bNW, bSW);
        fillPoly3D([tNW, tSW, bSW, bNW], null, edgeStroke, 1.1);
      }
      if (showEast) {
        drawTexturedVertQuad3D(sideImg, tSE, tNE, bSE, bNE);
        fillPoly3D([tSE, tNE, bNE, bSE], null, edgeStroke, 1.1);
      }
      // South (front) face
      drawTexturedVertQuad3D(frontImg, tSW, tSE, bSW, bSE);
      fillPoly3D([tSW, tSE, bSE, bSW], null, edgeStroke, 1.1);

      // Top face mimicking static tile texture + tetrahedral Half-Space corners
      drawTexturedQuad3D(topImg, TILE_STONE_SZ, TILE_STONE_SZ, proj, wx - h, wy - h, wx + h, wy + h, z1, 2);
      fillPoly3D([tNW, tNE, tSE, tSW], null, edgeStroke, 1.1);
      ctx.restore();
    }

    function drawScoutDrone3D(obj, wx, wy, zFloor) {
      const isP2Drone = obj.ownerId === "p2";
      const isAir = Boolean(obj.airborne);
      const bob = state.animate ? Math.sin(state.tick * 0.14 + (isP2Drone ? 2.1 : 0)) * (isAir ? 2.0 : 0.9) : 0;
      // Airborne flies high (> 2 Tile Stones tall: 78 vs cubeH=34) so it clearly towers above ground units & head-height Ghost Wings
      const zHover = zFloor + (isAir ? 78.0 : 9.5) + bob;
      const groundP = proj.project(wx, wy, zFloor + 0.25);
      const droneP = proj.project(wx, wy, zHover);
      const pxScale = snapPxScale(droneP.k);
      const ownerLineCol = isP2Drone ? "rgba(251, 113, 133, 0.85)" : "rgba(56, 189, 248, 0.85)";
      const ownerDotCol = isP2Drone ? "#fda4af" : "#7dd3fc";

      // Ground shadow showing the exact tile space the Scout Drone is hovering over
      ctx.save();
      const shR = (isAir ? 8.2 : 11.5) * groundP.k;
      const shRy = (isAir ? 3.0 : 4.4) * groundP.k;
      ctx.fillStyle = isAir ? "rgba(3, 6, 12, 0.42)" : "rgba(3, 6, 12, 0.62)";
      ctx.beginPath();
      ctx.ellipse(groundP.x, groundP.y, shR, shRy, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = isP2Drone ? "rgba(251, 113, 133, 0.72)" : "rgba(56, 189, 248, 0.75)";
      ctx.lineWidth = 1.3;
      ctx.stroke();

      // Thin dotted altitude tether line in owner's color pointing straight from the high-flying drone to its tile
      if (isAir) {
        ctx.beginPath();
        ctx.moveTo(droneP.x, droneP.y + 7 * pxScale);
        ctx.lineTo(groundP.x, groundP.y);
        ctx.strokeStyle = ownerLineCol;
        ctx.lineWidth = 1.5;
        ctx.lineCap = "round";
        ctx.setLineDash([2, 4]);
        ctx.stroke();
        ctx.setLineDash([]);
        // Crisp center pip on the ground tile so there is zero ambiguity which tile it hovers over
        ctx.beginPath();
        ctx.arc(groundP.x, groundP.y, 2.2 * groundP.k, 0, Math.PI * 2);
        ctx.fillStyle = ownerDotCol;
        ctx.fill();
      }

      // Red lock-on targeting laser from drone optic lens to its HUNTED target
      if (obj.lockedTargetId) {
        const lockedU = getCombatUnitById(obj.lockedTargetId);
        if (lockedU && lockedU.hunted && lockedU.huntedSource === "drone") {
          const tgtP = proj.project(tileWx(lockedU.col), tileWy(lockedU.row), tileHeight3D(tileAt(lockedU.row, lockedU.col)) + 16);
          const lPulse = 0.55 + 0.35 * Math.sin(state.tick * 0.25);
          ctx.beginPath();
          ctx.moveTo(droneP.x, droneP.y);
          ctx.lineTo(tgtP.x, tgtP.y);
          ctx.strokeStyle = `rgba(248, 113, 113, ${lPulse.toFixed(2)})`;
          ctx.lineWidth = 1.8;
          ctx.setLineDash([5, 3]);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.beginPath();
          ctx.arc(tgtP.x, tgtP.y, 4.2 * tgtP.k, 0, Math.PI * 2);
          ctx.strokeStyle = `rgba(254, 202, 202, ${lPulse.toFixed(2)})`;
          ctx.lineWidth = 1.5;
          ctx.stroke();
        }
      }
      ctx.restore();

      // Pixel-art Scout Drone sprite (Option-1 X-Frame Quadcopter, 4-frame spinning rotors)
      const dFrames = isP2Drone ? sprites.droneP2Frames : sprites.droneP1Frames;
      const dIdx = state.animate ? Math.floor(state.tick / (isAir ? 4 : 6)) % dFrames.length : 0;
      const sp = dFrames[dIdx];
      const w = snapDev(28 * pxScale), h = snapDev(28 * pxScale);
      const dx = snapDev(droneP.x - w * 0.5);
      const dy = snapDev(droneP.y - h * 0.55);
      ctx.save();
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(sp, dx, dy, w, h);
      ctx.restore();
    }

    function drawPhantasm3D(obj, wx, wy, zFloor) {
      const p1P = proj.project(tileWx(state.units.p1.col), tileWy(state.units.p1.row), zFloor + 0.35);
      const seed = (obj.id && obj.id.charCodeAt(obj.id.length - 1)) || 0;

      if (obj.phantasmType === "lesser_husk") {
        const phase = state.tick + seed * 29;
        const fIdx = state.animate ? Math.floor(phase / 18) % sprites.lesserHuskFrames.length : 0;
        const tilt = state.animate ? Math.sin(phase * 0.042) * 0.042 + Math.cos(phase * 0.084) * 0.018 : 0;
        const groundP = proj.project(wx, wy, zFloor + 0.35);
        const pxScale = snapPxScale(groundP.k);
        const fy = snapDev(groundP.y + 1.2 * pxScale);
        const sdx = p1P.x - groundP.x;
        const useBack = (p1P.y - groundP.y) < -4;
        const flipX = sdx > 4;

        ctx.save();
        ctx.fillStyle = "rgba(4, 4, 8, 0.60)";
        ctx.beginPath();
        ctx.ellipse(groundP.x, fy, 11.2 * pxScale, 3.6 * pxScale, 0, 0, Math.PI * 2);
        ctx.fill();
        if (obj.hunted) {
          const hPulse = 0.6 + 0.35 * Math.sin(state.tick * 0.22);
          ctx.strokeStyle = `rgba(248, 113, 113, ${hPulse.toFixed(2)})`;
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.ellipse(groundP.x, fy, 14.0 * pxScale, 4.8 * pxScale, 0, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.restore();

        const sp = useBack ? sprites.lesserHuskBackFrames[fIdx] : sprites.lesserHuskFrames[fIdx];
        const w = snapDev(36 * pxScale), h = snapDev(44 * pxScale);
        ctx.save();
        ctx.imageSmoothingEnabled = false;
        ctx.translate(snapDev(groundP.x), fy);
        if (flipX) ctx.scale(-1, 1);
        if (tilt) ctx.rotate(tilt);
        ctx.drawImage(sp, -w * 0.5, -h * 0.89, w, h);
        ctx.restore();
        return;
      }

      if (obj.phantasmType === "stinger_swarm") {
        const phase = state.tick + seed * 23;
        const fIdx = state.animate ? Math.floor(phase / 4) % sprites.stingerSwarmFrames.length : 0;
        const bobZ = state.animate ? Math.sin(phase * 0.22) * 2.4 + Math.cos(phase * 0.41) * 1.0 : 0;
        const swayX = state.animate ? Math.sin(phase * 0.17) * 1.8 : 0;
        const groundP = proj.project(wx + swayX * 0.3, wy, zFloor + 0.25);
        const hoverP = proj.project(wx + swayX * 0.7, wy, zFloor + 20.0 + bobZ);
        const pxScale = snapPxScale(hoverP.k);
        const useBack = (p1P.y - groundP.y) < -4;

        ctx.save();
        ctx.fillStyle = "rgba(3, 5, 10, 0.42)";
        ctx.beginPath();
        ctx.ellipse(groundP.x, groundP.y, 10.5 * groundP.k, 3.6 * groundP.k, 0, 0, Math.PI * 2);
        ctx.fill();
        if (obj.hunted) {
          const hPulse = 0.6 + 0.35 * Math.sin(state.tick * 0.22);
          ctx.strokeStyle = `rgba(248, 113, 113, ${hPulse.toFixed(2)})`;
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.ellipse(groundP.x, groundP.y, 13.0 * groundP.k, 4.6 * groundP.k, 0, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.restore();

        const sp = useBack ? sprites.stingerSwarmBackFrames[fIdx] : sprites.stingerSwarmFrames[fIdx];
        const w = snapDev(32 * pxScale), h = snapDev(32 * pxScale);
        ctx.save();
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(sp, snapDev(hoverP.x - w * 0.5), snapDev(hoverP.y - h * 0.55), w, h);
        ctx.restore();
        return;
      }

      if (obj.phantasmType === "black_racer") {
        const phase = state.tick + seed * 17;
        const fIdx = state.animate ? Math.floor(phase / 11) % sprites.blackRacerFrames.length : 0;
        const groundP = proj.project(wx, wy, zFloor + 0.35);
        const pxScale = snapPxScale(groundP.k);
        const fy = snapDev(groundP.y + 2.2 * pxScale);
        const useBack = (p1P.y - groundP.y) < -4;
        const flipX = (p1P.x - groundP.x) > 4;

        ctx.save();
        ctx.fillStyle = "rgba(4, 5, 10, 0.52)";
        ctx.beginPath();
        ctx.ellipse(groundP.x, fy, 15.5 * pxScale, 4.6 * pxScale, 0, 0, Math.PI * 2);
        ctx.fill();
        if (obj.hunted) {
          const hPulse = 0.6 + 0.35 * Math.sin(state.tick * 0.22);
          ctx.strokeStyle = `rgba(248, 113, 113, ${hPulse.toFixed(2)})`;
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.ellipse(groundP.x, fy, 18.0 * pxScale, 5.8 * pxScale, 0, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.restore();

        const sp = useBack ? sprites.blackRacerBackFrames[fIdx] : sprites.blackRacerFrames[fIdx];
        const w = snapDev(40 * pxScale), h = snapDev(32 * pxScale);
        ctx.save();
        ctx.imageSmoothingEnabled = false;
        ctx.translate(snapDev(groundP.x), fy);
        if (flipX) ctx.scale(-1, 1);
        ctx.drawImage(sp, -w * 0.5, -h * 0.80, w, h);
        ctx.restore();
        return;
      }

      if (obj.phantasmType === "rogue_guardian") {
        const phase = state.tick + seed * 13;
        const fIdx = state.animate ? Math.floor(phase / 12) % sprites.rogueGuardianFrames.length : 0;
        const groundP = proj.project(wx, wy, zFloor + 0.35);
        const pxScale = snapPxScale(groundP.k);
        const fy = snapDev(groundP.y + 2.0 * pxScale);
        const useBack = (p1P.y - groundP.y) < -4;
        const flipX = (p1P.x - groundP.x) > 4;

        ctx.save();
        ctx.fillStyle = "rgba(4, 5, 10, 0.56)";
        ctx.beginPath();
        ctx.ellipse(groundP.x, fy, 16.5 * pxScale, 4.8 * pxScale, 0, 0, Math.PI * 2);
        ctx.fill();
        // Visible pulsing purple-crimson defensive charging dome when Grav Eruption is primed!
        if (obj.gravCharging || obj.defenseBuff > 0) {
          const gPulse = 0.62 + 0.36 * Math.sin(state.tick * 0.24);
          ctx.beginPath();
          ctx.ellipse(groundP.x, fy - 14 * pxScale, 20.5 * pxScale, 16.5 * pxScale, 0, 0, Math.PI * 2);
          ctx.fillStyle = obj.gravCharging
            ? `rgba(168, 85, 247, ${(0.24 * gPulse).toFixed(2)})`
            : `rgba(148, 163, 184, ${(0.20 * gPulse).toFixed(2)})`;
          ctx.fill();
          ctx.lineWidth = obj.gravCharging ? 2.2 : 1.6;
          ctx.strokeStyle = obj.gravCharging
            ? `rgba(244, 63, 94, ${gPulse.toFixed(2)})`
            : `rgba(226, 232, 240, ${gPulse.toFixed(2)})`;
          ctx.stroke();
        }
        if (obj.hunted) {
          const hPulse = 0.6 + 0.35 * Math.sin(state.tick * 0.22);
          ctx.strokeStyle = `rgba(248, 113, 113, ${hPulse.toFixed(2)})`;
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.ellipse(groundP.x, fy, 19.0 * pxScale, 5.8 * pxScale, 0, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.restore();

        const sp = useBack ? sprites.rogueGuardianBackFrames[fIdx] : sprites.rogueGuardianFrames[fIdx];
        const w = snapDev(46 * pxScale), h = snapDev(36 * pxScale);
        ctx.save();
        ctx.imageSmoothingEnabled = false;
        ctx.translate(snapDev(groundP.x), fy);
        if (flipX) ctx.scale(-1, 1);
        ctx.drawImage(sp, -w * 0.5, -h * 0.86, w, h);
        ctx.restore();
        return;
      }

      // Default: Night Watcher (formerly Ghost Wing)
      const fl = ghostWingFlightState(obj);
      const groundP = proj.project(wx + fl.swayX * 0.35, wy, zFloor + 0.25);
      const hoverP = proj.project(wx + fl.swayX * 0.75, wy, zFloor + 30.0 + fl.bobZ);
      const pxScale = snapPxScale(hoverP.k);
      const shScale = Math.max(0.76, Math.min(1.16, 1 - fl.bobZ * 0.025));
      const useBack = (p1P.y - groundP.y) < -4;

      ctx.save();
      ctx.fillStyle = "rgba(3, 5, 10, 0.46)";
      ctx.beginPath();
      ctx.ellipse(groundP.x, groundP.y, 8.8 * shScale * groundP.k, 3.1 * shScale * groundP.k, 0, 0, Math.PI * 2);
      ctx.fill();
      if (obj.hunted) {
        const hPulse = 0.6 + 0.35 * Math.sin(state.tick * 0.22);
        ctx.strokeStyle = `rgba(248, 113, 113, ${hPulse.toFixed(2)})`;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.ellipse(groundP.x, groundP.y, 12.2 * groundP.k, 4.4 * groundP.k, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();

      const sp = useBack ? sprites.ghostWingBackFrames[fl.fIdx] : sprites.ghostWingFrames[fl.fIdx];
      const w = snapDev(30 * pxScale), h = snapDev(30 * pxScale);
      const cx = snapDev(hoverP.x);
      const cy = snapDev(hoverP.y - 1.5 * pxScale);
      ctx.save();
      ctx.imageSmoothingEnabled = false;
      ctx.translate(cx, cy);
      if (fl.tilt) ctx.rotate(fl.tilt);
      ctx.drawImage(sp, -w * 0.5, -h * 0.5, w, h);
      ctx.restore();
    }

    // Shared-space PvE Clash pose: Player 1 (clash.r on left) vs Phantasm clash sprite (on right, keeping to its side!)
    function drawPveClash3D(clashPhs, clashWx, clashWy, zFloor) {
      const ground = proj.project(clashWx, clashWy, zFloor + 0.35);
      const pxScale = snapPxScale(ground.k);
      const w = snapDev(CHAR_W * pxScale), h = snapDev(CHAR_H * pxScale);
      const cx = snapDev(ground.x);
      const fy = snapDev(ground.y + 1.5 * pxScale);

      // Shared ground contact shadow + Player 1 blue aura & active ring
      ctx.save();
      ctx.fillStyle = "rgba(3, 6, 12, 0.60)";
      ctx.beginPath();
      ctx.ellipse(cx, fy + 0.9 * pxScale, 21.0 * pxScale, 5.2 * pxScale, 0, 0, Math.PI * 2);
      ctx.fill();

      const g1 = ctx.createRadialGradient(cx - 10 * pxScale, fy, 1, cx - 10 * pxScale, fy, 14 * pxScale);
      g1.addColorStop(0, CHAR_PALETTES[P1_PAL_KEY].glowCss); g1.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = g1;
      ctx.beginPath(); ctx.ellipse(cx - 10 * pxScale, fy, 14 * pxScale, 5.4 * pxScale, 0, 0, Math.PI * 2); ctx.fill();

      if (!state.winnerId && state.activeSide === "p1") {
        const pulse = 0.55 + 0.35 * Math.sin(state.tick * 0.12);
        ctx.beginPath(); ctx.ellipse(cx - 10.5 * pxScale, fy + 0.5, 11.5 * pxScale, 4.4 * pxScale, 0, 0, Math.PI * 2);
        ctx.lineWidth = 1.9;
        ctx.strokeStyle = `rgba(56, 189, 248, ${pulse})`;
        ctx.stroke();
      }
      ctx.restore();

      const p1Obj = state.units.p1;
      if (p1Obj.defenseBuff > 0) {
        const shPulse = 0.65 + 0.3 * Math.sin(state.tick * 0.14);
        ctx.save();
        ctx.beginPath(); ctx.ellipse(cx - 10.5 * pxScale, fy - 19 * pxScale, 12 * pxScale, 19 * pxScale, 0, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(148, 163, 184, ${(0.22 * shPulse).toFixed(2)})`; ctx.fill();
        ctx.lineWidth = 1.8; ctx.strokeStyle = `rgba(226, 232, 240, ${shPulse.toFixed(2)})`; ctx.stroke();
        ctx.restore();
      }

      // Player 1 on left in right-facing Clash stance
      const drawY = snapDev(fy - 39.0 * pxScale);
      const p1X = snapDev(cx - 33.0 * pxScale);
      ctx.save();
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(sprites.fighters.p1.clash.r, p1X, drawY, w, h);
      ctx.restore();
      lastUnitScreen.p1 = { x: cx - 11 * pxScale, y: fy - 19 * pxScale, r: 13.5 * pxScale };

      // Draw each clashing Phantasm on the right side in its dedicated Clash pose
      clashPhs.forEach((ph, idx) => {
        const extraOff = idx * 6 * pxScale;
        if (ph.hunted) {
          const hPulse = 0.6 + 0.35 * Math.sin(state.tick * 0.22);
          ctx.save();
          ctx.strokeStyle = `rgba(248, 113, 113, ${hPulse.toFixed(2)})`;
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.ellipse(cx + 12 * pxScale + extraOff, fy + 0.5, 11.5 * pxScale, 4.2 * pxScale, 0, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }

        if (ph.phantasmType === "lesser_husk") {
          const seed = (ph.id && ph.id.charCodeAt(ph.id.length - 1)) || 0;
          const phase = state.tick + seed * 19;
          const fIdx = state.animate ? Math.floor(phase / 12) % sprites.lesserHuskClashFrames.length : 0;
          const sp = sprites.lesserHuskClashFrames[fIdx];
          const hw = snapDev(36 * pxScale), hh = snapDev(44 * pxScale);
          const hx = snapDev(cx + 11.5 * pxScale + extraOff);
          ctx.save();
          ctx.imageSmoothingEnabled = false;
          ctx.translate(hx, fy);
          ctx.drawImage(sp, -hw * 0.5, -hh * 0.89, hw, hh);
          ctx.restore();
        } else if (ph.phantasmType === "stinger_swarm") {
          const seed = (ph.id && ph.id.charCodeAt(ph.id.length - 1)) || 0;
          const phase = state.tick + seed * 23;
          const fIdx = state.animate ? Math.floor(phase / 3) % sprites.stingerSwarmClashFrames.length : 0;
          const hoverP = proj.project(clashWx, clashWy, zFloor + 21.0 + (state.animate ? Math.sin(phase * 0.25) * 1.8 : 0));
          const swScale = snapPxScale(hoverP.k);
          const sw = snapDev(32 * swScale), sh = snapDev(32 * swScale);
          ctx.save();
          ctx.imageSmoothingEnabled = false;
          ctx.drawImage(sprites.stingerSwarmClashFrames[fIdx], snapDev(cx + 12.5 * pxScale + extraOff - sw * 0.5), snapDev(hoverP.y - sh * 0.55), sw, sh);
          ctx.restore();
        } else if (ph.phantasmType === "black_racer") {
          // Black Racer Clash: coiled tightly on its right side, head leaned back ready to strike!
          const seed = (ph.id && ph.id.charCodeAt(ph.id.length - 1)) || 0;
          const phase = state.tick + seed * 17;
          const fIdx = state.animate ? Math.floor(phase / 9) % sprites.blackRacerClashFrames.length : 0;
          const sp = sprites.blackRacerClashFrames[fIdx];
          const rw = snapDev(38 * pxScale), rh = snapDev(30 * pxScale);
          ctx.save();
          ctx.imageSmoothingEnabled = false;
          ctx.drawImage(sp, snapDev(cx + 13.5 * pxScale + extraOff - rw * 0.5), snapDev(fy - rh * 0.84), rw, rh);
          ctx.restore();
        } else if (ph.phantasmType === "rogue_guardian") {
          // Rogue Guardian Clash: threatening stance with BOTH metallic crab claws raised high above its head!
          const seed = (ph.id && ph.id.charCodeAt(ph.id.length - 1)) || 0;
          const phase = state.tick + seed * 13;
          const fIdx = state.animate ? Math.floor(phase / 10) % sprites.rogueGuardianClashFrames.length : 0;
          const sp = sprites.rogueGuardianClashFrames[fIdx];
          const cw = snapDev(44 * pxScale), ch = snapDev(35 * pxScale);
          const rx = snapDev(cx + 14.5 * pxScale + extraOff);
          if (ph.gravCharging || ph.defenseBuff > 0) {
            const gPulse = 0.62 + 0.36 * Math.sin(state.tick * 0.24);
            ctx.save();
            ctx.beginPath();
            ctx.ellipse(rx, fy - 14 * pxScale, 18 * pxScale, 16 * pxScale, 0, 0, Math.PI * 2);
            ctx.fillStyle = ph.gravCharging ? `rgba(168, 85, 247, ${(0.24 * gPulse).toFixed(2)})` : `rgba(148, 163, 184, ${(0.20 * gPulse).toFixed(2)})`;
            ctx.fill();
            ctx.lineWidth = 2.0;
            ctx.strokeStyle = ph.gravCharging ? `rgba(244, 63, 94, ${gPulse.toFixed(2)})` : `rgba(226, 232, 240, ${gPulse.toFixed(2)})`;
            ctx.stroke();
            ctx.restore();
          }
          ctx.save();
          ctx.imageSmoothingEnabled = false;
          ctx.drawImage(sp, snapDev(rx - cw * 0.5), snapDev(fy - ch * 0.86), cw, ch);
          ctx.restore();
        } else {
          // Night Watcher Clash: tilted diagonally on its right side, giant eye staring straight at Player 1!
          const fl = ghostWingFlightState(ph);
          const hoverP = proj.project(clashWx, clashWy, zFloor + 29.0 + fl.bobZ * 0.65);
          const gwScale = snapPxScale(hoverP.k);
          const gw = snapDev(30 * gwScale), gh = snapDev(30 * gwScale);
          const gx = snapDev(cx + 13.5 * pxScale + extraOff);
          const gy = snapDev(hoverP.y - 1.5 * gwScale);
          const diagTilt = -0.36 + (state.animate ? fl.tilt * 0.35 : 0);
          ctx.save();
          ctx.imageSmoothingEnabled = false;
          ctx.translate(gx, gy);
          ctx.rotate(diagTilt);
          ctx.drawImage(sprites.ghostWingClashFrames[fl.fIdx], -gw * 0.5, -gh * 0.5, gw, gh);
          ctx.restore();
        }
      });
    }

    // Build depth-sorted draw queue combining Tile Stones, Scout Drones, and Cyber-Fighters!
    // In Ortho mode, lock to crisp integer pixel multiples; in 3D Persp mode, scale smoothly with depth (snapped to whole device pixels for w/h/pos so sprites never jitter or drop suddenly across the E1–A5 line).
    const snapPxScale = (rawK) => proj.isPersp
      ? Math.max(0.75, rawK * 0.90)
      : Math.max(1, Math.round(rawK * 0.90 * dpr)) / dpr;
    const snapDev = (v) => Math.round(v * dpr) / dpr;
    const shared = !isMenuMode() && areSharingSpace() && !state.activePathAnim;
    const pveClashPhantasms = (isPveMode() && !state.activePathAnim)
      ? getLivingPhantasms().filter((ph) =>
          ph.row === state.units.p1.row &&
          ph.col === state.units.p1.col &&
          !(state.objectAnim && state.objectAnim.objId === ph.id)
        )
      : [];
    const pveClashIds = new Set(pveClashPhantasms.map((p) => p.id));
    lastUnitScreen = { p1: null, p2: null };

    const stoneDrawItems = state.objects
      .filter((obj) => !pveClashIds.has(obj.id))
      .map((obj) => {
      let colF = obj.col, rowF = obj.row, zFloor = tileHeight3D(tileAt(obj.row, obj.col));
      if (state.objectAnim && state.objectAnim.objId === obj.id) {
        const oa = state.objectAnim;
        const a = oa.path[oa.segIdx], b = oa.path[oa.segIdx + 1], t = oa.progress;
        const ease = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
        colF = a.col + (b.col - a.col) * ease;
        rowF = a.row + (b.row - a.row) * ease;
        zFloor = tileHeight3D(tileAt(a.row, a.col)) * (1 - ease) + tileHeight3D(tileAt(b.row, b.col)) * ease;
      }
      const wx = tileWx(colF), wy = tileWy(rowF);
      const baseDepth = proj.isSE ? (wx + wy) : wy;
      if (isScoutDroneObject(obj)) {
        return { kind: "drone", obj, wx, wy, zFloor, depth: obj.airborne ? (baseDepth + 44) : (baseDepth + 1.5) };
      }
      if (isPhantasmObject(obj)) {
        return { kind: "phantasm", obj, wx, wy, zFloor, depth: baseDepth + 0.6 };
      }
      return { kind: "stone", obj, wx, wy, zFloor, depth: isObjectIntangible(obj) ? (baseDepth - 0.5) : baseDepth };
    });

    if (shared) {
      const u = state.units.p1;
      const zFloor = tileHeight3D(tileAt(u.row, u.col));
      const clashWx = tileWx(u.col), clashWy = tileWy(u.row);
      const clashDepth = proj.isSE ? (clashWx + clashWy) : clashWy;
      const drawList = [...stoneDrawItems, { kind: "clash", depth: clashDepth }].sort((a, b) => a.depth - b.depth);

      for (let i = 0; i < drawList.length; i++) {
        const item = drawList[i];
        if (item.kind === "stone") {
          drawTileStone3D(item.obj, item.wx, item.wy, item.zFloor);
          continue;
        }
        if (item.kind === "drone") {
          drawScoutDrone3D(item.obj, item.wx, item.wy, item.zFloor);
          continue;
        }
      const ground = proj.project(clashWx, clashWy, zFloor + 0.35);
      const pxScale = snapPxScale(ground.k);
      const w = snapDev(CHAR_W * pxScale), h = snapDev(CHAR_H * pxScale);
      const shove = state.animate
        ? CLASH_SHOVE_TL[Math.floor(state.tick / CLASH_SHOVE_BEAT) % CLASH_SHOVE_TL.length]
        : 0;
      const cx = snapDev(ground.x) + shove * pxScale;
      const fy = snapDev(ground.y + 1.5 * pxScale);

      // Shared ground contact shadow + dual-color energy aura
      ctx.save();
      ctx.fillStyle = "rgba(3, 6, 12, 0.64)";
      ctx.beginPath();
      ctx.ellipse(cx, fy + 0.9 * pxScale, 20.5 * pxScale, 5.2 * pxScale, 0, 0, Math.PI * 2);
      ctx.fill();

      const g1 = ctx.createRadialGradient(cx - 9 * pxScale, fy, 1, cx - 9 * pxScale, fy, 14 * pxScale);
      g1.addColorStop(0, CHAR_PALETTES[P1_PAL_KEY].glowCss); g1.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = g1;
      ctx.beginPath(); ctx.ellipse(cx - 9 * pxScale, fy, 14 * pxScale, 5.4 * pxScale, 0, 0, Math.PI * 2); ctx.fill();

      const g2 = ctx.createRadialGradient(cx + 9 * pxScale, fy, 1, cx + 9 * pxScale, fy, 14 * pxScale);
      g2.addColorStop(0, CHAR_PALETTES[P2_PAL_KEY].glowCss); g2.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = g2;
      ctx.beginPath(); ctx.ellipse(cx + 9 * pxScale, fy, 14 * pxScale, 5.4 * pxScale, 0, 0, Math.PI * 2); ctx.fill();

      // Active unit / Spawn select ground ring
      if (state.spawnEditMode === "select_unit") {
        const pulse = 0.6 + 0.4 * Math.sin(state.tick * 0.18);
        ctx.beginPath(); ctx.ellipse(cx, fy + 0.5, 22 * pxScale, 6.6 * pxScale, 0, 0, Math.PI * 2);
        ctx.lineWidth = 2.2; ctx.strokeStyle = `rgba(255, 224, 112, ${pulse.toFixed(2)})`; ctx.stroke();
      } else if (!state.winnerId) {
        const pulse = 0.55 + 0.35 * Math.sin(state.tick * 0.12);
        const rxA = state.activeSide === "p1" ? (cx - 9.5 * pxScale) : (cx + 9.5 * pxScale);
        ctx.beginPath(); ctx.ellipse(rxA, fy + 0.5, 11.5 * pxScale, 4.4 * pxScale, 0, 0, Math.PI * 2);
        ctx.lineWidth = 1.9;
        ctx.strokeStyle = isP2 ? `rgba(255, 100, 118, ${pulse})` : `rgba(56, 189, 248, ${pulse})`;
        ctx.stroke();
      }
      ctx.restore();

      const drawY = snapDev(fy - 39.0 * pxScale);
      const p1X = snapDev(cx - 35.0 * pxScale);
      const p2X = snapDev(cx - 1.0 * pxScale);

      // Brace for Impact shield aura on either clashing fighter
      [["p1", cx - 10 * pxScale], ["p2", cx + 10 * pxScale]].forEach(([uid, bx]) => {
        if (state.units[uid].defenseBuff > 0) {
          const shPulse = 0.65 + 0.3 * Math.sin(state.tick * 0.14);
          ctx.save();
          ctx.beginPath(); ctx.ellipse(bx, fy - 19 * pxScale, 12 * pxScale, 19 * pxScale, 0, 0, Math.PI * 2);
          ctx.fillStyle = `rgba(148, 163, 184, ${(0.22 * shPulse).toFixed(2)})`; ctx.fill();
          ctx.lineWidth = 1.8; ctx.strokeStyle = `rgba(226, 232, 240, ${shPulse.toFixed(2)})`; ctx.stroke();
          ctx.restore();
        }
      });

      ctx.save();
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(sprites.fighters.p1.clash.r, p1X, drawY, w, h);
      ctx.drawImage(sprites.fighters.p2.clash.l, p2X, drawY, w, h);
      ctx.restore();

      // Pixel-art friction sparks crackling right along the locked shoulder seam
      const sparkStep = state.animate ? Math.floor(state.tick / 5) : 0;
      drawClashSparks(ctx, cx, drawY + 17.5 * pxScale, pxScale, P1_PAL_KEY, P2_PAL_KEY, sparkStep);

      lastUnitScreen.p1 = { x: cx - 11 * pxScale, y: fy - 19 * pxScale, r: 13.5 * pxScale };
      lastUnitScreen.p2 = { x: cx + 11 * pxScale, y: fy - 19 * pxScale, r: 13.5 * pxScale };
      }
    } else if (pveClashPhantasms.length > 0) {
      const u = state.units.p1;
      const zFloor = tileHeight3D(tileAt(u.row, u.col));
      const clashWx = tileWx(u.col), clashWy = tileWy(u.row);
      const clashDepth = proj.isSE ? (clashWx + clashWy) : clashWy;
      const drawList = [...stoneDrawItems, { kind: "pve_clash", depth: clashDepth }].sort((a, b) => a.depth - b.depth);

      for (let i = 0; i < drawList.length; i++) {
        const item = drawList[i];
        if (item.kind === "stone") {
          drawTileStone3D(item.obj, item.wx, item.wy, item.zFloor);
          continue;
        }
        if (item.kind === "drone") {
          drawScoutDrone3D(item.obj, item.wx, item.wy, item.zFloor);
          continue;
        }
        if (item.kind === "phantasm") {
          drawPhantasm3D(item.obj, item.wx, item.wy, item.zFloor);
          continue;
        }
        drawPveClash3D(pveClashPhantasms, clashWx, clashWy, zFloor);
      }
    } else {
      const activeUids3D = isPveMode() ? ["p1"] : ["p1", "p2"];
      const unitRenderList = activeUids3D.map((uid) => {
        const anim = state.activePathAnim;
        let colF, rowF, zFloor, moveTarget = null;
        if (anim && anim.unitId === uid) {
          const a = anim.path[anim.segIdx], b = anim.path[anim.segIdx + 1], t = anim.progress;
          const ease = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
          colF = a.col + (b.col - a.col) * ease;
          rowF = a.row + (b.row - a.row) * ease;
          zFloor = tileHeight3D(tileAt(a.row, a.col)) * (1 - ease) + tileHeight3D(tileAt(b.row, b.col)) * ease;
          moveTarget = { col: b.col, row: b.row };
        } else {
          const u = state.units[uid];
          colF = u.col; rowF = u.row;
          zFloor = tileHeight3D(tileAt(u.row, u.col));
        }
        const wx = tileWx(colF), wy = tileWy(rowF);
        return { kind: "unit", uid, wx, wy, zFloor, moveTarget, depth: proj.isSE ? (wx + wy) : wy };
      });

      const unitMap3D = {};
      unitRenderList.forEach((ur) => { unitMap3D[ur.uid] = ur; });

      const combinedList = [...unitRenderList, ...stoneDrawItems].sort((a, b) => a.depth - b.depth);

      for (let i = 0; i < combinedList.length; i++) {
        const ur = combinedList[i];
        if (ur.kind === "stone") {
          drawTileStone3D(ur.obj, ur.wx, ur.wy, ur.zFloor);
          continue;
        }
        if (ur.kind === "drone") {
          drawScoutDrone3D(ur.obj, ur.wx, ur.wy, ur.zFloor);
          continue;
        }
        if (ur.kind === "phantasm") {
          drawPhantasm3D(ur.obj, ur.wx, ur.wy, ur.zFloor);
          continue;
        }
        const palKey = ur.uid === "p1" ? P1_PAL_KEY : P2_PAL_KEY;
        const ground = proj.project(ur.wx, ur.wy, ur.zFloor + 0.35);
        const pxScale = snapPxScale(ground.k);
        const fy = snapDev(ground.y + 1.2 * pxScale);

        // Screen-space facing toward movement target (when moving) or opponent (when idle)
        let tgtWx, tgtWy;
        if (ur.moveTarget) {
          tgtWx = tileWx(ur.moveTarget.col);
          tgtWy = tileWy(ur.moveTarget.row);
        } else if (isPveMode()) {
          const phs = getLivingPhantasms();
          if (phs.length > 0) {
            phs.sort((a, b) => calcGridDistHalf(state.units.p1.row, state.units.p1.col, a.row, a.col) - calcGridDistHalf(state.units.p1.row, state.units.p1.col, b.row, b.col));
            tgtWx = tileWx(phs[0].col); tgtWy = tileWy(phs[0].row);
          } else {
            tgtWx = ur.wx + CELL; tgtWy = ur.wy;
          }
        } else {
          const opp = unitMap3D[opponentIdOf(ur.uid)];
          tgtWx = opp.wx; tgtWy = opp.wy;
        }
        const tgtP = proj.project(tgtWx, tgtWy, ur.zFloor + 0.25);
        const sdx = tgtP.x - ground.x;
        const sdy = tgtP.y - ground.y;
        const useBack = sdy < -4;
        const flipX = Math.abs(sdx) > 4 ? (sdx < 0) : (ur.uid === "p2");

        // Contact drop shadow + neon ground aura
        ctx.save();
        ctx.fillStyle = "rgba(3, 6, 12, 0.58)";
        ctx.beginPath();
        ctx.ellipse(ground.x, fy + 0.8 * pxScale, 12.6 * pxScale, 4.2 * pxScale, 0, 0, Math.PI * 2);
        ctx.fill();

        const g = ctx.createRadialGradient(ground.x, fy, 1, ground.x, fy, 14 * pxScale);
        g.addColorStop(0, CHAR_PALETTES[palKey].glowCss); g.addColorStop(1, "rgba(0,0,0,0)");
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.ellipse(ground.x, fy, 14 * pxScale, 5.0 * pxScale, 0, 0, Math.PI * 2); ctx.fill();

        // Active unit / Spawn select ground ring
        if (state.spawnEditMode === "select_unit") {
          const pulse = 0.6 + 0.4 * Math.sin(state.tick * 0.18);
          ctx.beginPath(); ctx.ellipse(ground.x, fy + 0.4, 15.2 * pxScale, 5.6 * pxScale, 0, 0, Math.PI * 2);
          ctx.lineWidth = 2.2; ctx.strokeStyle = `rgba(255, 224, 112, ${pulse.toFixed(2)})`; ctx.stroke();
        } else if (!state.activePathAnim && !state.winnerId && ur.uid === state.activeSide) {
          const pulse = 0.55 + 0.35 * Math.sin(state.tick * 0.12);
          ctx.beginPath(); ctx.ellipse(ground.x, fy + 0.4, 14.5 * pxScale, 5.2 * pxScale, 0, 0, Math.PI * 2);
          ctx.lineWidth = 1.9;
          ctx.strokeStyle = getPaletteStrokeRgba(getActivePaletteKey(), pulse);
          ctx.stroke();
        }
        ctx.restore();

        // Brace / Siege / Demon Time visual auras around fighter
        const uObj3D = state.units[ur.uid];
        if (uObj3D.siegeState === "active" || uObj3D.siegeState === "setup") {
          const sPulse = 0.65 + 0.3 * Math.sin(state.tick * 0.14);
          ctx.save();
          ctx.beginPath(); ctx.ellipse(ground.x, fy + 0.5, 16.5 * pxScale, 6.2 * pxScale, 0, 0, Math.PI * 2);
          ctx.lineWidth = uObj3D.siegeState === "active" ? 2.4 : 1.5;
          if (uObj3D.siegeState === "setup") ctx.setLineDash([4, 3]);
          ctx.strokeStyle = `rgba(192, 132, 252, ${sPulse.toFixed(2)})`;
          ctx.stroke();
          ctx.restore();
        }
        if (uObj3D.demonTime) {
          const dPulse = 0.65 + 0.35 * Math.sin(state.tick * 0.24);
          ctx.save();
          ctx.beginPath(); ctx.ellipse(ground.x, fy - 19 * pxScale, 15 * pxScale, 21 * pxScale, 0, 0, Math.PI * 2);
          ctx.fillStyle = `rgba(217, 70, 239, ${(0.18 * dPulse).toFixed(2)})`; ctx.fill();
          ctx.lineWidth = 1.9; ctx.strokeStyle = `rgba(240, 171, 252, ${dPulse.toFixed(2)})`; ctx.stroke();
          ctx.restore();
        }
        if (uObj3D.defenseBuff > 0) {
          const shPulse = 0.65 + 0.3 * Math.sin(state.tick * 0.14);
          ctx.save();
          ctx.beginPath(); ctx.ellipse(ground.x, fy - 19 * pxScale, 13 * pxScale, 19.5 * pxScale, 0, 0, Math.PI * 2);
          ctx.fillStyle = `rgba(148, 163, 184, ${(0.22 * shPulse).toFixed(2)})`; ctx.fill();
          ctx.lineWidth = 1.8; ctx.strokeStyle = `rgba(226, 232, 240, ${shPulse.toFixed(2)})`; ctx.stroke();
          ctx.restore();
        }

        const fOffset = ur.uid === "p2" ? 82 : 0;
        const fIdx = state.animate ? CHAR_IDLE_TL[Math.floor(((state.tick + fOffset) % CHAR_IDLE_TOTAL) / CHAR_IDLE_BEAT)] : 0;
        const fSet = sprites.fighters[ur.uid];
        const spImg = (useBack ? fSet.back[fIdx] : fSet.front[fIdx])[flipX ? "l" : "r"];
        const w = snapDev(CHAR_W * pxScale), h = snapDev(CHAR_H * pxScale);
        const dx = snapDev(ground.x - (CHAR_W * 0.52) * pxScale);
        const dy = snapDev(fy - 39.0 * pxScale);

        ctx.save();
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(spImg, dx, dy, w, h);
        ctx.restore();

        lastUnitScreen[ur.uid] = { x: ground.x, y: fy - 19 * pxScale, r: 14.5 * pxScale };
      }
    }

    if (isMenuMode()) {
      // Crisp floating Hub Mode labels & lock pills above the 4 mode tiles!
      Object.values(HUB_MODES).forEach((hm) => {
        const lockedMode = isHubModeLocked(hm);
        const topZ = tileHeight3D(tileAt(hm.row, hm.col)) + (hm.key === "gauntlet" || hm.key === "online" ? 44 : 16);
        const lp = proj.project(tileWx(hm.col), tileWy(hm.row), topZ);
        const txt = lockedMode ? `🔒 ${hm.shortLabel}` : hm.shortLabel;
        ctx.save();
        ctx.font = "bold 10.5px ui-monospace, SFMono-Regular, Consolas, monospace";
        const tw = ctx.measureText(txt).width + 12;
        const bx = Math.round(lp.x - tw * 0.5), by = Math.round(lp.y - 10);
        ctx.fillStyle = lockedMode ? "rgba(10, 14, 22, 0.88)" : (hm.key === "tutorial" && !hasVisitedTutorial()) ? "rgba(6, 38, 22, 0.94)" : "rgba(8, 22, 36, 0.9)";
        ctx.strokeStyle = lockedMode ? "rgba(148, 163, 184, 0.45)" : (hm.key === "tutorial" && !hasVisitedTutorial()) ? "#4ade80" : "rgba(56, 189, 248, 0.72)";
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.roundRect(bx, by, tw, 18, 5);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = lockedMode ? "#94a3b8" : (hm.key === "tutorial" && !hasVisitedTutorial()) ? "#bbf7d0" : "#e0f2fe";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(txt, lp.x, by + 9.5);
        ctx.restore();
      });
    }

    // Floating hit / damage / slide / lava / abyss VFX
    if (state.hitFx) {
      const fx = state.hitFx;
      const prog = 1 - fx.framesLeft / fx.maxFrames;
      const baseZ = tileHeight3D(tileAt(fx.row, fx.col));
      const p = proj.project(tileWx(fx.col), tileWy(fx.row), baseZ + 18);
      if (prog < 0.45) {
        const a = 1 - prog / 0.45;
        ctx.save();
        ctx.beginPath(); ctx.arc(p.x, p.y, (6 + prog * 36) * p.k, 0, Math.PI * 2);
        const fillCol = fx.fxType === "counter" ? `rgba(74,255,170,${(0.55 * a).toFixed(2)})`
          : fx.fxType === "dodge" ? `rgba(56,189,248,${(0.5 * a).toFixed(2)})`
          : fx.fxType === "block" ? `rgba(203,213,225,${(0.5 * a).toFixed(2)})`
          : fx.fxType === "abyss" ? `rgba(168,85,247,${(0.58 * a).toFixed(2)})`
          : fx.fxType === "lava" ? `rgba(255,106,26,${(0.58 * a).toFixed(2)})`
          : `rgba(255,215,70,${(0.55 * a).toFixed(2)})`;
        ctx.fillStyle = fillCol; ctx.fill();
        ctx.lineWidth = 2; ctx.strokeStyle = "rgba(255,255,255," + (0.85 * a).toFixed(2) + ")"; ctx.stroke();
        ctx.restore();
      }
      const floatY = p.y - 12 - prog * 28;
      const textAlpha = prog > 0.7 ? Math.max(0, 1 - (prog - 0.7) / 0.3) : 1;
      const label = fx.text || `-${fx.dmg}`;
      ctx.save();
      ctx.font = "bold 13px ui-monospace, SFMono-Regular, Consolas, monospace";
      ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.fillStyle = `rgba(10, 6, 0, ${(0.92 * textAlpha).toFixed(2)})`;
      ctx.fillText(label, p.x + 1.2, floatY + 1.2);
      ctx.fillStyle = fx.fxType === "counter" ? `rgba(120,255,196,${textAlpha.toFixed(2)})`
        : fx.fxType === "dodge" ? `rgba(125,211,252,${textAlpha.toFixed(2)})`
        : fx.fxType === "block" ? `rgba(226,232,240,${textAlpha.toFixed(2)})`
        : fx.fxType === "abyss" ? `rgba(216,180,254,${textAlpha.toFixed(2)})`
        : fx.fxType === "lava" ? `rgba(255,160,72,${textAlpha.toFixed(2)})`
        : `rgba(255,224,92,${textAlpha.toFixed(2)})`;
      ctx.fillText(label, p.x, floatY);
      ctx.restore();
      fx.framesLeft--;
      if (fx.framesLeft <= 0) state.hitFx = null;
    }

    // Coordinate labels along outer 3D edges (pinned to canvas top/left in Side view when scrolled on larger boards)
    if (state.showCoords) {
      ctx.save();
      ctx.font = "bold 12px ui-monospace, SFMono-Regular, Consolas, monospace";
      ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.fillStyle = isP2 ? "#ffa8b2" : "#93e1ff";
      ctx.shadowColor = "rgba(0,0,0,0.9)"; ctx.shadowBlur = 4;
      for (let c = 0; c < GRID_SIZE; c++) {
        const p = proj.project(tileWx(c), -B - 19, 15.75);
        const ly = (!proj.isSE && GRID_SIZE > VIEW_GRID_SIZE) ? Math.max(14, p.y) : p.y;
        if (p.x >= 10 && p.x <= cw - 10 && ly >= 8 && ly <= ch - 8) {
          ctx.fillText(COLS[c], p.x, ly);
        }
      }
      for (let r = 0; r < GRID_SIZE; r++) {
        const p = proj.project(-B - 20, tileWy(r), 15.75);
        const lx = (!proj.isSE && GRID_SIZE > VIEW_GRID_SIZE) ? Math.max(14, p.x) : p.x;
        if (lx >= 8 && lx <= cw - 8 && p.y >= 10 && p.y <= ch - 10) {
          ctx.fillText(ROWS[r], lx, p.y);
        }
      }
      if (proj.isSE) {
        const peLast = proj.project(B + 20, B + 20, zBase);
        if (peLast.x >= 10 && peLast.x <= cw - 10 && peLast.y >= 10 && peLast.y <= ch + 18) {
          ctx.font = "bold 10px ui-monospace, SFMono-Regular, Consolas, monospace";
          ctx.fillText(`SE (${ROWS[GRID_SIZE - 1]}${COLS[GRID_SIZE - 1]})`, peLast.x, Math.min(ch - 10, peLast.y + 8));
        }
      }
      ctx.restore();
    }

    ctx.restore();
  }

  function drawOctagonPath(c, cx, cy, half, cut) {
    c.beginPath();
    c.moveTo(cx - half + cut, cy - half);
    c.lineTo(cx + half - cut, cy - half);
    c.lineTo(cx + half, cy - half + cut);
    c.lineTo(cx + half, cy + half - cut);
    c.lineTo(cx + half - cut, cy + half);
    c.lineTo(cx - half + cut, cy + half);
    c.lineTo(cx - half, cy + half - cut);
    c.lineTo(cx - half, cy - half + cut);
    c.closePath();
  }

  function drawMovePath(path, strokeColor) {
    if (!path || path.length < 2) return;
    ctx.save();
    ctx.beginPath();
    for (let i = 0; i < path.length; i++) {
      const px = ORIGIN_X + path[i].col * CELL + CELL / 2;
      const py = ORIGIN_Y + path[i].row * CELL + CELL / 2;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.strokeStyle = strokeColor;
    ctx.lineWidth = 2.8;
    ctx.setLineDash([4.5, 3.5]);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.stroke();

    ctx.setLineDash([]);
    ctx.fillStyle = strokeColor;
    for (let i = 1; i < path.length; i++) {
      const px = ORIGIN_X + path[i].col * CELL + CELL / 2;
      const py = ORIGIN_Y + path[i].row * CELL + CELL / 2;
      ctx.beginPath();
      ctx.arc(px, py, i === path.length - 1 ? 3.8 : 2.5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  function renderBattlefield() {
    const idx = {
      lava:    state.animate ? Math.floor(state.tick / 14) % LAVA_FRAMES : 0,
      coal:    state.animate ? Math.floor(state.tick / 15) % COAL_FRAMES : 0,
      circuit: state.animate ? Math.floor(state.tick / 8)  % CIRCUIT_FRAMES : 0,
      magnet:  state.animate ? Math.floor(state.tick / 4)  % MAGNET_FRAMES : 0,
      ocean:   state.animate ? Math.floor(state.tick / 9)  % OCEAN_FRAMES : 0,
      mist:    state.animate ? Math.floor(state.tick / 9)  % MIST_FRAMES : 0,
      fan:     state.animate ? Math.floor(state.tick / 4)  % FAN_FRAMES : 0,
      dark:    state.animate ? Math.floor(state.tick / 5)  % DARK_FRAMES : 0,
      cloud:   state.animate ? Math.floor(state.tick / 16) % CLOUD_FRAMES : 0,
      sand:    state.animate ? Math.floor(state.tick / 9)  % SAND_FRAMES : 0,
      earth:   state.animate ? Math.floor(state.tick / 7)  % EARTH_FRAMES : 0
    };
    if (state.viewMode !== "2d") {
      renderBattlefield3D(idx);
      return;
    }
    lastProj3D = null;
    const isP2 = state.activeSide === "p2";
    const panPxX = (state.camCol - 2) * CELL;
    const panPxY = (state.camRow - 2) * CELL;
    const clipX = ORIGIN_X - HALF_OVERHANG - 2;
    const clipY = ORIGIN_Y - HALF_OVERHANG - 2;
    const clipW = NATIVE_BOARD_W + 4;
    const clipH = NATIVE_BOARD_H + 4;
    ctx.save();
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.imageSmoothingEnabled = false;
    ctx.scale(canvasScale, canvasScale);

    // Clip the 2D battlefield to the crisp 5×5 frame window and pan smoothly across 7×7 / 9×9 boards
    ctx.save();
    ctx.beginPath();
    ctx.rect(clipX, clipY, clipW, clipH);
    ctx.clip();
    ctx.translate(-panPxX, -panPxY);

    ctx.drawImage(getBoardFrameSprite(GRID_SIZE), ORIGIN_X - HALF_OVERHANG - 2, ORIGIN_Y - HALF_OVERHANG - 2);

    // Punch out Void tile octagons and Void half-space diamonds so the live Matrix background shows right through!
    ctx.save();
    ctx.globalCompositeOperation = "destination-out";
    ctx.fillStyle = "#000000";
    for (let r = 0; r < GRID_SIZE; r++) {
      for (let c = 0; c < GRID_SIZE; c++) {
        if (tileAt(r, c) !== "void") continue;
        drawOctagonPath(ctx, ORIGIN_X + c * CELL + CELL / 2, ORIGIN_Y + r * CELL + CELL / 2, CELL / 2 + 0.4, OCT_CUT);
        ctx.fill();
      }
    }
    for (let hr = 0; hr <= GRID_SIZE; hr++) {
      for (let hc = 0; hc <= GRID_SIZE; hc++) {
        if (!isHalfSpaceVoid(hr, hc)) continue;
        const hx = ORIGIN_X + hc * CELL;
        const hy = ORIGIN_Y + hr * CELL;
        const r = HALF_DIAM / 2 + 0.4;
        ctx.beginPath();
        ctx.moveTo(hx, hy - r);
        ctx.lineTo(hx + r, hy);
        ctx.lineTo(hx, hy + r);
        ctx.lineTo(hx - r, hy);
        ctx.closePath();
        ctx.fill();
      }
    }
    ctx.restore();

    for (let hr = 0; hr <= GRID_SIZE; hr++) {
      for (let hc = 0; hc <= GRID_SIZE; hc++) {
        if (!isHalfSpaceVoid(hr, hc)) {
          ctx.drawImage(sprites.half, ORIGIN_X + hc * CELL - HALF_DIAM / 2, ORIGIN_Y + hr * CELL - HALF_DIAM / 2);
        }
      }
    }

    for (let r = 0; r < GRID_SIZE; r++) {
      for (let c = 0; c < GRID_SIZE; c++) {
        const tType = tileAt(r, c);
        if (tType === "void") continue;
        const crumbling = state.crumbleTimers.has(tileKey(r, c));
        const tileSp = crumbling && tType === "cracked"
          ? sprites.crackedCrumbling
          : crumbling && tType === "thin_ice"
            ? sprites.thinIceCrumbling
            : getTileSprite(tType, idx);
        ctx.drawImage(tileSp, ORIGIN_X + c * CELL, ORIGIN_Y + r * CELL);
      }
    }

    // Crumbling Cracked / Thin Ice countdown badges
    if (state.crumbleTimers.size > 0) {
      const cPulse = 0.55 + 0.45 * Math.sin(state.tick * 0.22);
      state.crumbleTimers.forEach((entry) => {
        const cx = ORIGIN_X + entry.col * CELL + CELL / 2;
        const cy = ORIGIN_Y + entry.row * CELL + CELL / 2;
        drawOctagonPath(ctx, cx, cy, CELL / 2 - 2.0, OCT_CUT - 0.5);
        ctx.lineWidth = 2.0;
        ctx.strokeStyle = entry.roundsLeft === 1
          ? `rgba(255, 78, 92, ${cPulse.toFixed(2)})`
          : `rgba(255, 196, 64, ${cPulse.toFixed(2)})`;
        ctx.stroke();

        if (!isMobileViewport()) {
          ctx.save();
          ctx.font = "bold 9.5px ui-monospace, SFMono-Regular, Consolas, monospace";
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          const bx = cx, by = ORIGIN_Y + entry.row * CELL + CELL - 7.5;
          ctx.fillStyle = "rgba(8, 8, 12, 0.88)";
          ctx.fillRect(bx - 10, by - 5.5, 20, 10.5);
          ctx.fillStyle = entry.roundsLeft === 1 ? "#ff6b7a" : "#ffd570";
          ctx.fillText(`${entry.roundsLeft}R`, bx, by);
          ctx.restore();
        }
      });
    }

    // Admin Mode overlays: Tile Painter hover brush, Object Placer, OR Entity Placer indicators
    if (state.spawnEditMode === "select_tile" || state.objectPlacerOpen) {
      for (let r = 0; r < GRID_SIZE; r++) {
        for (let c = 0; c < GRID_SIZE; c++) {
          const cx = ORIGIN_X + c * CELL + CELL / 2;
          const cy = ORIGIN_Y + r * CELL + CELL / 2;
          drawOctagonPath(ctx, cx, cy, CELL / 2 - 1.8, OCT_CUT - 0.4);
          ctx.fillStyle = "rgba(255, 213, 112, 0.14)";
          ctx.fill();
          ctx.lineWidth = 1.6;
          ctx.strokeStyle = "rgba(255, 213, 112, 0.72)";
          ctx.stroke();
        }
      }
      if (state.hoveredTile) {
        const cx = ORIGIN_X + state.hoveredTile.col * CELL + CELL / 2;
        const cy = ORIGIN_Y + state.hoveredTile.row * CELL + CELL / 2;
        drawOctagonPath(ctx, cx, cy, CELL / 2 - 1.5, OCT_CUT - 0.4);
        ctx.fillStyle = "rgba(255, 224, 112, 0.34)";
        ctx.fill();
        ctx.lineWidth = 2.4;
        ctx.strokeStyle = "#ffe070";
        ctx.stroke();
      }
    } else if (state.objectPusherOpen) {
      const cur = getObjectPusherTargetEntity();
      const pulse = 0.65 + 0.35 * Math.sin(state.tick * 0.22);
      if (cur) {
        const tcx = ORIGIN_X + cur.col * CELL + CELL / 2;
        const tcy = ORIGIN_Y + cur.row * CELL + CELL / 2;
        drawOctagonPath(ctx, tcx, tcy, CELL / 2 - 1.6, OCT_CUT - 0.4);
        ctx.fillStyle = "rgba(56, 189, 248, 0.30)";
        ctx.fill();
        ctx.lineWidth = 2.4;
        ctx.strokeStyle = "#7dd3fc";
        ctx.stroke();

        getObjectPusherOptions().forEach((o) => {
          const ocx = ORIGIN_X + o.col * CELL + CELL / 2;
          const ocy = ORIGIN_Y + o.row * CELL + CELL / 2;
          const isHov = state.hoveredTile && state.hoveredTile.row === o.row && state.hoveredTile.col === o.col;
          drawOctagonPath(ctx, ocx, ocy, CELL / 2 - 1.6, OCT_CUT - 0.4);
          ctx.fillStyle = isHov ? "rgba(251, 146, 60, 0.45)" : `rgba(251, 146, 60, ${(0.20 * pulse).toFixed(2)})`;
          ctx.fill();
          ctx.lineWidth = isHov ? 2.6 : 1.8;
          ctx.strokeStyle = isHov ? "#fff7ed" : "#fb923c";
          ctx.stroke();
          if (isHov) {
            ctx.save();
            ctx.beginPath();
            ctx.moveTo(tcx, tcy);
            ctx.lineTo(ocx, ocy);
            ctx.strokeStyle = "#fed7aa";
            ctx.lineWidth = 2.6;
            ctx.setLineDash([4, 3]);
            ctx.stroke();
            ctx.restore();
          }
        });
      } else {
        const pickKeys = new Set([
          tileKey(state.units.p1.row, state.units.p1.col),
          tileKey(state.units.p2.row, state.units.p2.col),
          ...state.objects.map((o) => tileKey(o.row, o.col))
        ]);
        pickKeys.forEach((k) => {
          const [r, c] = k.split(",").map(Number);
          const cx = ORIGIN_X + c * CELL + CELL / 2;
          const cy = ORIGIN_Y + r * CELL + CELL / 2;
          const isHov = state.hoveredTile && state.hoveredTile.row === r && state.hoveredTile.col === c;
          drawOctagonPath(ctx, cx, cy, CELL / 2 - 1.6, OCT_CUT - 0.4);
          ctx.fillStyle = isHov ? "rgba(255, 224, 112, 0.36)" : `rgba(251, 146, 60, ${(0.22 * pulse).toFixed(2)})`;
          ctx.fill();
          ctx.lineWidth = isHov ? 2.6 : 1.9;
          ctx.strokeStyle = isHov ? "#ffe070" : "#fdba74";
          ctx.stroke();
        });
      }
    } else if (state.mapEditorOpen && !isAnyModalOpen() && state.hoveredTile) {
      const cx = ORIGIN_X + state.hoveredTile.col * CELL + CELL / 2;
      const cy = ORIGIN_Y + state.hoveredTile.row * CELL + CELL / 2;
      drawOctagonPath(ctx, cx, cy, CELL / 2 - 1.5, OCT_CUT - 0.4);
      ctx.fillStyle = "rgba(255, 213, 112, 0.22)";
      ctx.fill();
      ctx.lineWidth = 2.4;
      ctx.strokeStyle = "#ffe070";
      ctx.stroke();
    } else if (state.quickStepActive && !state.busy && !state.winnerId) {
      const au = state.units[state.activeSide];
      getCardinalNeighbors(au.row, au.col).forEach((n) => {
        const cx = ORIGIN_X + n.col * CELL + CELL / 2;
        const cy = ORIGIN_Y + n.row * CELL + CELL / 2;
        drawOctagonPath(ctx, cx, cy, CELL / 2 - 1.8, OCT_CUT - 0.4);
        ctx.fillStyle = "rgba(34, 211, 238, 0.24)";
        ctx.fill();
        ctx.lineWidth = 2.2;
        ctx.strokeStyle = "#67e8f9";
        ctx.stroke();
      });
    } else if (state.tileStonePlaceActive) {
      const au = state.units[state.activeSide];
      const pulse = 0.65 + 0.35 * Math.sin(state.tick * 0.22);
      getTileStonePlacementTiles(au).forEach((t) => {
        const cx = ORIGIN_X + t.col * CELL + CELL / 2;
        const cy = ORIGIN_Y + t.row * CELL + CELL / 2;
        const isHov = state.hoveredTile && state.hoveredTile.row === t.row && state.hoveredTile.col === t.col;
        const isMetal = tileAt(t.row, t.col) === "metal";
        drawOctagonPath(ctx, cx, cy, CELL / 2 - 1.6, OCT_CUT - 0.4);
        ctx.fillStyle = isHov ? "rgba(251, 191, 36, 0.44)" : isMetal ? `rgba(251, 191, 36, ${(0.24 * pulse).toFixed(2)})` : `rgba(203, 213, 225, ${(0.22 * pulse).toFixed(2)})`;
        ctx.fill();
        ctx.lineWidth = isHov ? 2.6 : 1.9;
        ctx.strokeStyle = isHov ? "#fef3c7" : isMetal ? "#fbbf24" : "#cbd5e1";
        ctx.stroke();
      });
    } else if (state.dronePlaceActive || state.droneRepositionActive) {
      const au = state.units[state.activeSide];
      const dOpts = state.dronePlaceActive
        ? getScoutDronePlacementTiles(au)
        : (getUnitScoutDrone(au.id) ? getScoutDroneRepositionTiles(getUnitScoutDrone(au.id)) : []);
      const pulse = 0.65 + 0.35 * Math.sin(state.tick * 0.22);
      dOpts.forEach((t) => {
        const cx = ORIGIN_X + t.col * CELL + CELL / 2;
        const cy = ORIGIN_Y + t.row * CELL + CELL / 2;
        const isHov = state.hoveredTile && state.hoveredTile.row === t.row && state.hoveredTile.col === t.col;
        drawOctagonPath(ctx, cx, cy, CELL / 2 - 1.6, OCT_CUT - 0.4);
        ctx.fillStyle = isHov ? "rgba(56, 189, 248, 0.48)" : `rgba(56, 189, 248, ${(0.22 * pulse).toFixed(2)})`;
        ctx.fill();
        ctx.lineWidth = isHov ? 2.6 : 1.9;
        ctx.strokeStyle = isHov ? "#e0f2fe" : "#38bdf8";
        ctx.stroke();
      });
    } else if (isPalmStoneBoardPickActive()) {
      const pa = state.pendingAttack;
      const pick = pa.palmStonePick;
      const plans = (pick.plans && pick.plans.length) ? pick.plans : getSolarPalmBlockPlans(pa, state.units[pa.defenderId]);
      const pulse = 0.65 + 0.35 * Math.sin(state.tick * 0.24);
      const hoveredPlan = state.hoveredTile
        ? (plans.find((p) => p.stone.row === state.hoveredTile.row && p.stone.col === state.hoveredTile.col) || null)
        : null;
      const drawnCover = new Set();
      (hoveredPlan ? [hoveredPlan] : plans).forEach((plan) => {
        const ck = tileKey(plan.placeRow, plan.placeCol);
        if (drawnCover.has(ck)) return;
        drawnCover.add(ck);
        const ccx = ORIGIN_X + plan.placeCol * CELL + CELL / 2;
        const ccy = ORIGIN_Y + plan.placeRow * CELL + CELL / 2;
        drawOctagonPath(ctx, ccx, ccy, CELL / 2 - 1.6, OCT_CUT - 0.4);
        ctx.fillStyle = hoveredPlan ? "rgba(56, 189, 248, 0.50)" : `rgba(56, 189, 248, ${(0.30 * pulse).toFixed(2)})`;
        ctx.fill();
        ctx.lineWidth = hoveredPlan ? 2.8 : 2.2;
        ctx.strokeStyle = hoveredPlan ? "#e0f2fe" : "#38bdf8";
        ctx.stroke();
        ctx.save();
        ctx.font = "bold 8.5px ui-monospace, SFMono-Regular, Consolas, monospace";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillStyle = "rgba(7, 25, 44, 0.9)";
        ctx.fillRect(ccx - 16, ccy - 5.5, 32, 11);
        ctx.fillStyle = "#bae6fd";
        ctx.fillText("COVER", ccx, ccy + 0.3);
        ctx.restore();
      });
      plans.forEach((plan) => {
        const st = plan.stone;
        const scx = ORIGIN_X + st.col * CELL + CELL / 2;
        const scy = ORIGIN_Y + st.row * CELL + CELL / 2;
        const isHov = state.hoveredTile && state.hoveredTile.row === st.row && state.hoveredTile.col === st.col;
        drawOctagonPath(ctx, scx, scy, CELL / 2 - 1.6, OCT_CUT - 0.4);
        ctx.fillStyle = isHov ? "rgba(217, 70, 239, 0.50)" : `rgba(217, 70, 239, ${(0.26 * pulse).toFixed(2)})`;
        ctx.fill();
        ctx.lineWidth = isHov ? 2.8 : 2.1;
        ctx.strokeStyle = isHov ? "#fdf4ff" : "#e879f9";
        ctx.stroke();
        if (isHov || plans.length === 1) {
          const ccx = ORIGIN_X + plan.placeCol * CELL + CELL / 2;
          const ccy = ORIGIN_Y + plan.placeRow * CELL + CELL / 2;
          ctx.save();
          ctx.beginPath();
          ctx.moveTo(scx, scy);
          ctx.lineTo(ccx, ccy);
          ctx.strokeStyle = "#7dd3fc";
          ctx.lineWidth = 2.6;
          ctx.setLineDash([4, 3]);
          ctx.stroke();
          ctx.restore();
        }
      });
    } else if (state.attackTargetSelect) {
      const sel = state.attackTargetSelect;
      const au = state.units[state.activeSide];
      const acx = ORIGIN_X + au.col * CELL + CELL / 2;
      const acy = ORIGIN_Y + au.row * CELL + CELL / 2;
      const pulse = 0.65 + 0.35 * Math.sin(state.tick * 0.24);
      sel.tiles.forEach((ent) => {
        const tcx = ORIGIN_X + ent.col * CELL + CELL / 2;
        const tcy = ORIGIN_Y + ent.row * CELL + CELL / 2;
        const isHov = state.hoveredTile && state.hoveredTile.row === ent.row && state.hoveredTile.col === ent.col;
        const isPullOnlyStone = !ent.enemy && !ent.crater && sel.cardId === "solar_palm" && ent.objs.every((o) => !o.strike || !o.strike.canHit);
        drawOctagonPath(ctx, tcx, tcy, CELL / 2 - 1.6, OCT_CUT - 0.4);
        if (ent.enemy) {
          ctx.fillStyle = isHov ? "rgba(255, 78, 108, 0.48)" : `rgba(255, 78, 108, ${(0.24 * pulse).toFixed(2)})`;
          ctx.strokeStyle = isHov ? "#ffe070" : "#ff6b81";
        } else if (ent.crater) {
          ctx.fillStyle = isHov ? "rgba(245, 158, 11, 0.46)" : `rgba(245, 158, 11, ${(0.09 * pulse).toFixed(2)})`;
          ctx.strokeStyle = isHov ? "#fef08a" : "rgba(251, 191, 36, 0.46)";
        } else if (isPullOnlyStone) {
          ctx.fillStyle = isHov ? "rgba(217, 70, 239, 0.46)" : `rgba(217, 70, 239, ${(0.22 * pulse).toFixed(2)})`;
          ctx.strokeStyle = isHov ? "#fdf4ff" : "#e879f9";
        } else {
          ctx.fillStyle = isHov ? "rgba(251, 146, 60, 0.46)" : `rgba(251, 146, 60, ${(0.22 * pulse).toFixed(2)})`;
          ctx.strokeStyle = isHov ? "#fff7ed" : "#fb923c";
        }
        ctx.fill();
        ctx.lineWidth = isHov ? 2.8 : (ent.crater ? 1.3 : 2.1);
        ctx.stroke();
        if (isHov) {
          ctx.save();
          ctx.beginPath();
          ctx.moveTo(acx, acy);
          ctx.lineTo(tcx, tcy);
          ctx.strokeStyle = ent.enemy ? "#ffe070" : ent.crater ? "#fef08a" : isPullOnlyStone ? "#f5d0fe" : "#fed7aa";
          ctx.lineWidth = 2.6;
          ctx.setLineDash([4, 3]);
          ctx.stroke();
          ctx.restore();
        }
      });
    } else if (state.pushChoice) {
      const pc = state.pushChoice;
      const isReturn = pc.pushKind === "teleport_return";
      const target = pc.pushKind === "tile_stone" ? objectById(pc.stoneId) : isReturn ? state.units[pc.pusherId] : state.units[pc.targetId];
      if (target) {
      const tcx = ORIGIN_X + target.col * CELL + CELL / 2;
      const tcy = ORIGIN_Y + target.row * CELL + CELL / 2;
      const pulse = 0.65 + 0.35 * Math.sin(state.tick * 0.24);
      pc.options.forEach((o) => {
        const ocx = ORIGIN_X + o.col * CELL + CELL / 2;
        const ocy = ORIGIN_Y + o.row * CELL + CELL / 2;
        const isHov = state.hoveredTile && state.hoveredTile.row === o.row && state.hoveredTile.col === o.col;
        drawOctagonPath(ctx, ocx, ocy, CELL / 2 - 1.6, OCT_CUT - 0.4);
        ctx.fillStyle = isReturn
          ? (isHov ? "rgba(244, 63, 94, 0.50)" : `rgba(244, 63, 94, ${(0.26 * pulse).toFixed(2)})`)
          : (isHov ? "rgba(251, 146, 60, 0.45)" : `rgba(251, 146, 60, ${(0.22 * pulse).toFixed(2)})`);
        ctx.fill();
        ctx.lineWidth = isHov ? 2.8 : 2.0;
        ctx.strokeStyle = isReturn ? (isHov ? "#ffe4e6" : "#fb7185") : (isHov ? "#fff7ed" : "#fb923c");
        ctx.stroke();
        if (isHov || isReturn) {
          ctx.save();
          ctx.beginPath();
          ctx.moveTo(tcx, tcy);
          ctx.lineTo(ocx, ocy);
          ctx.strokeStyle = isReturn ? "#fda4af" : "#fed7aa";
          ctx.lineWidth = 2.8;
          ctx.setLineDash([4, 3]);
          ctx.stroke();
          ctx.restore();
        }
      });
      }
    } else if (state.magnetChoice) {
      const mc = state.magnetChoice;
      const u = state.units[mc.unitId];
      const ucx = ORIGIN_X + u.col * CELL + CELL / 2;
      const ucy = ORIGIN_Y + u.row * CELL + CELL / 2;
      const pulse = 0.65 + 0.35 * Math.sin(state.tick * 0.25);
      mc.options.forEach((m) => {
        const mcx = ORIGIN_X + m.col * CELL + CELL / 2;
        const mcy = ORIGIN_Y + m.row * CELL + CELL / 2;
        const isHov = state.hoveredTile && state.hoveredTile.row === m.row && state.hoveredTile.col === m.col;
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(ucx, ucy);
        ctx.lineTo(mcx, mcy);
        ctx.strokeStyle = isHov ? "#ffe070" : `rgba(110, 185, 255, ${pulse.toFixed(2)})`;
        ctx.lineWidth = isHov ? 3.2 : 2.4;
        ctx.setLineDash([4, 3]);
        ctx.stroke();
        ctx.restore();

        drawOctagonPath(ctx, mcx, mcy, CELL / 2 - 1.5, OCT_CUT - 0.4);
        ctx.fillStyle = isHov ? "rgba(255, 224, 112, 0.36)" : `rgba(255, 95, 130, ${(0.22 * pulse).toFixed(2)})`;
        ctx.fill();
        ctx.lineWidth = isHov ? 2.8 : 2.2;
        ctx.strokeStyle = isHov ? "#ffe070" : "#ff6b8b";
        ctx.stroke();
      });
    } else if (state.showReachable && tutShowWalkable() && !state.busy && !state.winnerId && state.reachable.size > 0) {
      const actPal2D = getActivePaletteKey();
      state.reachable.forEach((entry) => {
        const cx = ORIGIN_X + entry.col * CELL + CELL / 2;
        const cy = ORIGIN_Y + entry.row * CELL + CELL / 2;
        drawOctagonPath(ctx, cx, cy, CELL / 2 - 1.8, OCT_CUT - 0.4);
        ctx.fillStyle = getPaletteAccentRgba(actPal2D, 0.18);
        ctx.fill();
        ctx.lineWidth = 1.6;
        ctx.strokeStyle = getPaletteStrokeRgba(actPal2D, 0.78);
        ctx.stroke();
      });
    }

    // Main Menu Hub locked-tile shading & Tutorial D3 pulse (2D view parity)
    if (!state.busy && !state.winnerId && !isAnyModalOpen()) {
      if (isMenuMode()) {
        Object.values(HUB_MODES).forEach((hm) => {
          const cx = ORIGIN_X + hm.col * CELL + CELL / 2;
          const cy = ORIGIN_Y + hm.row * CELL + CELL / 2;
          const lockedMode = isHubModeLocked(hm);
          if (lockedMode) {
            drawOctagonPath(ctx, cx, cy, CELL / 2 - 1.5, OCT_CUT - 0.4);
            ctx.fillStyle = "rgba(6, 10, 18, 0.56)";
            ctx.fill();
            ctx.lineWidth = 1.4;
            ctx.strokeStyle = "rgba(148, 163, 184, 0.4)";
            ctx.stroke();
          } else if (hm.key === "tutorial" && !hasVisitedTutorial()) {
            const bPulse = 0.55 + 0.45 * Math.sin(state.tick * 0.16);
            drawOctagonPath(ctx, cx, cy, CELL / 2 - 1.5, OCT_CUT - 0.4);
            ctx.fillStyle = `rgba(74, 222, 128, ${(0.22 * bPulse).toFixed(2)})`;
            ctx.fill();
            ctx.lineWidth = 2.4;
            ctx.strokeStyle = "#4ade80";
            ctx.stroke();
          }
        });
      } else if (isTutorialMode() && state.tutorial && (state.tutorial.part === 4 || state.tutorial.part === 4.5)) {
        const cx = ORIGIN_X + 2 * CELL + CELL / 2;
        const cy = ORIGIN_Y + 3 * CELL + CELL / 2;
        const bPulse = 0.55 + 0.45 * Math.sin(state.tick * 0.18);
        drawOctagonPath(ctx, cx, cy, CELL / 2 - 1.5, OCT_CUT - 0.4);
        ctx.fillStyle = `rgba(74, 222, 128, ${(0.26 * bPulse).toFixed(2)})`;
        ctx.fill();
        ctx.lineWidth = 2.4;
        ctx.strokeStyle = "#4ade80";
        ctx.stroke();
      }
    }

    // Hover / pending-move path preview (normal gameplay mode only)
    const previewTile2D = state.touchPendingMove || state.hoveredTile;
    if (tutCanInspectBoard() && !state.busy && !state.winnerId && !isAnyModalOpen() && !isAdminBoardMode() && !state.pushChoice && !state.attackTargetSelect && !state.quickStepActive && !state.tileStonePlaceActive && !state.dronePlaceActive && !state.droneRepositionActive && previewTile2D) {
      const hKey = tileKey(previewTile2D.row, previewTile2D.col);
      const entry = tutCanMove() ? state.reachable.get(hKey) : null;
      const cx = ORIGIN_X + previewTile2D.col * CELL + CELL / 2;
      const cy = ORIGIN_Y + previewTile2D.row * CELL + CELL / 2;

      if (entry) {
        drawOctagonPath(ctx, cx, cy, CELL / 2 - 1.5, OCT_CUT - 0.4);
        ctx.fillStyle = "rgba(255, 224, 112, 0.24)";
        ctx.fill();
        ctx.lineWidth = 2.4;
        ctx.strokeStyle = "#ffe070";
        ctx.stroke();

        drawMovePath(entry.path, "rgba(255, 228, 128, 0.94)");

        const nearMags = findCardinalMagnets(previewTile2D.row, previewTile2D.col);
        nearMags.forEach((nearMag) => {
          ctx.save();
          ctx.beginPath();
          ctx.moveTo(cx, cy);
          ctx.lineTo(ORIGIN_X + nearMag.col * CELL + CELL / 2, ORIGIN_Y + nearMag.row * CELL + CELL / 2);
          ctx.strokeStyle = "rgba(255, 110, 140, 0.85)";
          ctx.lineWidth = 2.2;
          ctx.setLineDash([3, 3]);
          ctx.stroke();
          ctx.restore();
        });

        // Ice / Thin Ice slide preview arrow showing 1-space continuation on end turn
        const hoverType = tileAt(previewTile2D.row, previewTile2D.col);
        if ((hoverType === "ice" || hoverType === "thin_ice") && entry.path.length >= 2) {
          const pPrev = entry.path[entry.path.length - 2];
          const pEnd = entry.path[entry.path.length - 1];
          const sdr = Math.sign(pEnd.row - pPrev.row);
          const sdc = Math.sign(pEnd.col - pPrev.col);
          const sr = pEnd.row + sdr;
          const sc = pEnd.col + sdc;
          if (sr >= 0 && sr < GRID_SIZE && sc >= 0 && sc < GRID_SIZE) {
            ctx.save();
            ctx.beginPath();
            ctx.moveTo(cx, cy);
            ctx.lineTo(ORIGIN_X + sc * CELL + CELL / 2, ORIGIN_Y + sr * CELL + CELL / 2);
            ctx.strokeStyle = "rgba(125, 226, 255, 0.9)";
            ctx.lineWidth = 2.4;
            ctx.setLineDash([4, 3]);
            ctx.stroke();
            ctx.restore();
          }
        }

        const costText = `${formatMp(entry.costHalf)}`;
        ctx.font = "bold 11px ui-monospace, SFMono-Regular, Consolas, monospace";
        const tw = ctx.measureText(costText).width + 8;
        ctx.fillStyle = "rgba(10, 10, 12, 0.9)";
        ctx.fillRect(cx - tw / 2, cy - 19, tw, 13);
        ctx.fillStyle = "#ffe08a";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(costText, cx, cy - 12.5);
      } else if (tileAt(previewTile2D.row, previewTile2D.col) !== "void") {
        drawOctagonPath(ctx, cx, cy, CELL / 2 - 1.5, OCT_CUT - 0.4);
        ctx.lineWidth = 1.6;
        ctx.strokeStyle = isP2 ? "rgba(255, 200, 206, 0.48)" : "rgba(220, 255, 232, 0.45)";
        ctx.stroke();
      }
    }

    // Shot / Deflect projectile beam FX (2D)
    if (state.shotBeam) {
      const sb = state.shotBeam;
      const frac = 1 - sb.framesLeft / sb.maxFrames;
      const alpha = Math.max(0, sb.framesLeft / sb.maxFrames);
      const x0 = ORIGIN_X + sb.fromCol * CELL + CELL / 2, y0 = ORIGIN_Y + sb.fromRow * CELL + CELL / 2;
      const x1 = ORIGIN_X + sb.toCol * CELL + CELL / 2, y1 = ORIGIN_Y + sb.toRow * CELL + CELL / 2;
      const cx = x0 + (x1 - x0) * Math.min(1, frac * 1.65);
      const cy = y0 + (y1 - y0) * Math.min(1, frac * 1.65);
      ctx.save();
      ctx.globalAlpha = Math.min(1, alpha * 1.35);
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(cx, cy);
      ctx.strokeStyle = sb.color || "#fb923c";
      ctx.lineWidth = 4.4;
      ctx.lineCap = "round";
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(cx, cy, 5.0, 0, Math.PI * 2);
      ctx.fillStyle = "#ffffff";
      ctx.fill();
      ctx.restore();
      sb.framesLeft--;
      if (sb.framesLeft <= 0) state.shotBeam = null;
    }

    // Magnet pull beam
    if (state.magnetBeam) {
      const b = state.magnetBeam;
      const pulse = 0.65 + 0.35 * Math.sin(state.tick * 0.45);
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(ORIGIN_X + b.fromCol * CELL + CELL / 2, ORIGIN_Y + b.fromRow * CELL + CELL / 2);
      ctx.lineTo(ORIGIN_X + b.toCol * CELL + CELL / 2, ORIGIN_Y + b.toRow * CELL + CELL / 2);
      ctx.strokeStyle = `rgba(110, 175, 255, ${pulse})`;
      ctx.lineWidth = 4.4;
      ctx.stroke();
      ctx.strokeStyle = `rgba(255, 95, 110, ${pulse})`;
      ctx.lineWidth = 2.0;
      ctx.setLineDash([4.5, 3]);
      ctx.stroke();
      ctx.restore();
    }

    // Spawn markers when moving spawn points
    if (state.spawnEditMode !== null) {
      [["p1", "#93e1ff"], ["p2", "#ffa3ad"]].forEach(([uid, col]) => {
        const sp = state.spawns[uid];
        const sx = ORIGIN_X + sp.col * CELL + CELL / 2;
        const sy = ORIGIN_Y + sp.row * CELL + 8.0;
        ctx.save();
        ctx.font = "bold 9px ui-monospace, SFMono-Regular, Consolas, monospace";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillStyle = "rgba(6, 8, 10, 0.85)";
        ctx.fillRect(sx - 9, sy - 5, 18, 10);
        ctx.fillStyle = col;
        ctx.fillText(uid === "p1" ? "S1" : "S2", sx, sy);
        ctx.restore();
      });
    }

    // Active unit pulse ring (or pulsing gold rings on selectable units in Move Spawn Point Step 1)
    if (state.spawnEditMode === "select_unit") {
      const pulse = 0.6 + 0.4 * Math.sin(state.tick * 0.18);
      ["p1", "p2"].forEach((uid) => {
        const pos = getUnitDrawPos(uid);
        ctx.beginPath();
        ctx.arc(pos.x + CELL / 2, pos.y + CELL / 2, pos.shared ? 11.5 : 13.8, 0, Math.PI * 2);
        ctx.lineWidth = 2.4;
        ctx.strokeStyle = `rgba(255, 224, 112, ${pulse.toFixed(2)})`;
        ctx.stroke();
      });
    } else if (!state.activePathAnim && !state.winnerId) {
      const activePos = getUnitDrawPos(state.activeSide);
      const pulse = 0.55 + 0.35 * Math.sin(state.tick * 0.12);
      ctx.beginPath();
      ctx.arc(activePos.x + CELL / 2, activePos.y + CELL / 2, activePos.shared ? 11.0 : 13.2, 0, Math.PI * 2);
      ctx.lineWidth = 2.0;
      ctx.strokeStyle = getPaletteStrokeRgba(getActivePaletteKey(), pulse);
      ctx.stroke();
    }

    // Draw Battlefield Objects (Tile Stones — 36x36 centered inside 48x48 tile so tile edges stay visible!)
    state.objects.forEach((obj) => {
      if (isScoutDroneObject(obj) || isPhantasmObject(obj)) return;
      let colF = obj.col, rowF = obj.row;
      if (state.objectAnim && state.objectAnim.objId === obj.id) {
        const oa = state.objectAnim;
        const a = oa.path[oa.segIdx], b = oa.path[oa.segIdx + 1], t = oa.progress;
        const ease = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
        colF = a.col + (b.col - a.col) * ease;
        rowF = a.row + (b.row - a.row) * ease;
      }
      const ox = Math.round(ORIGIN_X + colF * CELL + (CELL - TILE_STONE_SZ) / 2);
      const oy = Math.round(ORIGIN_Y + rowF * CELL + (CELL - TILE_STONE_SZ) / 2);
      const isDmg = obj.hp < obj.maxHp * 0.5;
      const intangible = isObjectIntangible(obj);
      const faces = getTileStoneFaces(obj.mimicTile || "concrete");
      ctx.save();
      if (intangible) ctx.globalAlpha = 0.45;
      // Subtle drop shadow around the raised stone block
      ctx.fillStyle = intangible ? "rgba(56, 189, 248, 0.25)" : "rgba(0, 0, 0, 0.48)";
      ctx.fillRect(ox + 2, oy + 3, TILE_STONE_SZ, TILE_STONE_SZ);
      ctx.drawImage(isDmg ? faces.topDmg : faces.top, ox, oy);
      if (intangible) {
        ctx.strokeStyle = "rgba(186, 230, 253, 0.85)";
        ctx.lineWidth = 1;
        ctx.strokeRect(ox + 0.5, oy + 0.5, TILE_STONE_SZ - 1, TILE_STONE_SZ - 1);
      }
      ctx.restore();
    });

    // Draw P1 & P2 Full-Size Front-Facing Helmet Icons (clash head-to-head with sparks when sharing a space!)
    const p1Pos = getUnitDrawPos("p1");
    const p2Pos = getUnitDrawPos("p2");

    // Subtle ground shadows + Brace for Impact shield aura
    const drawUids2D = isPveMode() ? [["p1", p1Pos]] : [["p1", p1Pos], ["p2", p2Pos]];
    drawUids2D.forEach(([uid, pos]) => {
      ctx.save();
      ctx.fillStyle = "rgba(0, 0, 0, 0.42)";
      ctx.beginPath();
      ctx.ellipse(pos.x + CELL / 2, pos.y + CELL / 2 + 9.5, 9.0, 3.2, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      if (state.units[uid].defenseBuff > 0) {
        const shPulse = 0.65 + 0.3 * Math.sin(state.tick * 0.14);
        ctx.save();
        ctx.beginPath();
        ctx.arc(pos.x + CELL / 2, pos.y + CELL / 2, pos.shared ? 11.0 : 12.8, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(148, 163, 184, ${(0.22 * shPulse).toFixed(2)})`;
        ctx.fill();
        ctx.lineWidth = 2.0;
        ctx.strokeStyle = `rgba(226, 232, 240, ${shPulse.toFixed(2)})`;
        ctx.stroke();
        ctx.restore();
      }
    });

    const hIdx1 = state.animate ? Math.floor(state.tick / 10) % HELMET_FRAMES : 0;
    const hIdx2 = state.animate ? Math.floor((state.tick + 32) / 10) % HELMET_FRAMES : 0;
    if (!isPveMode()) ctx.drawImage(sprites.p2HelmetFrames[hIdx2], Math.round(p2Pos.x), Math.round(p2Pos.y));
    ctx.drawImage(sprites.p1HelmetFrames[hIdx1], Math.round(p1Pos.x), Math.round(p1Pos.y));

    if (p1Pos.shared) {
      const seamX = (p1Pos.x + p2Pos.x) * 0.5 + CELL / 2;
      const seamY = p1Pos.y + CELL / 2;
      const sparkStep = state.animate ? Math.floor(state.tick / 5) : 0;
      drawClashSparks(ctx, seamX, seamY, 1.35, P1_PAL_KEY, P2_PAL_KEY, sparkStep);
    }

    // Draw PvE Phantasms on 2D Grid: crisp forward-facing head icons (still Ghost Wing sprite; Lesser Husk forward head icon)
    state.objects.forEach((obj) => {
      if (!isPhantasmObject(obj)) return;
      let colF = obj.col, rowF = obj.row;
      if (state.objectAnim && state.objectAnim.objId === obj.id) {
        const oa = state.objectAnim;
        const a = oa.path[oa.segIdx], b = oa.path[oa.segIdx + 1], t = oa.progress;
        const ease = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
        colF = a.col + (b.col - a.col) * ease;
        rowF = a.row + (b.row - a.row) * ease;
      }
      const sharesWithP1 = isPveMode() && state.units.p1.row === obj.row && state.units.p1.col === obj.col && !(state.objectAnim && state.objectAnim.objId === obj.id);
      const cx = ORIGIN_X + colF * CELL + CELL / 2 + (sharesWithP1 ? 8 : 0);
      const cy = ORIGIN_Y + rowF * CELL + CELL / 2;
      if (obj.gravCharging || obj.defenseBuff > 0) {
        const gPulse = 0.62 + 0.36 * Math.sin(state.tick * 0.24);
        ctx.save();
        ctx.strokeStyle = obj.gravCharging ? `rgba(244, 63, 94, ${gPulse.toFixed(2)})` : `rgba(226, 232, 240, ${gPulse.toFixed(2)})`;
        ctx.fillStyle = obj.gravCharging ? `rgba(168, 85, 247, ${(0.22 * gPulse).toFixed(2)})` : `rgba(148, 163, 184, ${(0.18 * gPulse).toFixed(2)})`;
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.arc(cx, cy, 17, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
      if (obj.hunted) {
        ctx.save();
        ctx.strokeStyle = "rgba(248, 113, 113, 0.85)";
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(cx, cy, 16, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
      ctx.save();
      ctx.imageSmoothingEnabled = false;
      if (obj.phantasmType === "lesser_husk") {
        ctx.drawImage(sprites.lesserHuskHead, Math.round(cx - 15), Math.round(cy - 15), 30, 30);
      } else if (obj.phantasmType === "stinger_swarm") {
        ctx.drawImage(sprites.stingerSwarmFrames[0], Math.round(cx - 16), Math.round(cy - 16), 32, 32);
      } else if (obj.phantasmType === "black_racer") {
        ctx.drawImage(sprites.blackRacerHead, Math.round(cx - 15), Math.round(cy - 15), 30, 30);
      } else if (obj.phantasmType === "rogue_guardian") {
        ctx.drawImage(sprites.rogueGuardianHead, Math.round(cx - 15), Math.round(cy - 15), 30, 30);
      } else {
        ctx.drawImage(sprites.ghostWingFrames[0], Math.round(cx - 16), Math.round(cy - 16), 32, 32);
      }
      ctx.restore();
    });

    // Draw Scout Drones (hovering over the tile with a ground shadow + tether + lock laser!)
    state.objects.forEach((obj) => {
      if (!isScoutDroneObject(obj)) return;
      let colF = obj.col, rowF = obj.row;
      if (state.objectAnim && state.objectAnim.objId === obj.id) {
        const oa = state.objectAnim;
        const a = oa.path[oa.segIdx], b = oa.path[oa.segIdx + 1], t = oa.progress;
        const ease = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
        colF = a.col + (b.col - a.col) * ease;
        rowF = a.row + (b.row - a.row) * ease;
      }
      const isP2Drone = obj.ownerId === "p2";
      const isAir = Boolean(obj.airborne);
      const cx = ORIGIN_X + colF * CELL + CELL / 2;
      const cy = ORIGIN_Y + rowF * CELL + CELL / 2;
      // On 2D grid: animated spinning rotors + hover bob when Airborne (flying); crisp still image when Low Hovering!
      const bob = (isAir && state.animate) ? Math.sin(state.tick * 0.14 + (isP2Drone ? 2.1 : 0)) * 1.8 : 0;
      const liftY = isAir ? (12 + bob) : 1;
      const shY = cy + 10;
      const dY = cy - liftY;

      ctx.save();
      // Ground shadow showing the exact tile the drone hovers over
      ctx.fillStyle = isAir ? "rgba(0, 0, 0, 0.42)" : "rgba(0, 0, 0, 0.58)";
      ctx.beginPath();
      ctx.ellipse(cx, shY, isAir ? 7.5 : 10.5, isAir ? 2.8 : 3.8, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = isP2Drone ? "rgba(244, 63, 94, 0.58)" : "rgba(56, 189, 248, 0.62)";
      ctx.lineWidth = 1.1;
      ctx.stroke();

      if (isAir) {
        ctx.beginPath();
        ctx.moveTo(cx, dY + 8);
        ctx.lineTo(cx, shY);
        ctx.strokeStyle = isP2Drone ? "rgba(251, 113, 133, 0.82)" : "rgba(56, 189, 248, 0.82)";
        ctx.lineWidth = 1.4;
        ctx.lineCap = "round";
        ctx.setLineDash([1.8, 3.2]);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.arc(cx, shY, 1.8, 0, Math.PI * 2);
        ctx.fillStyle = isP2Drone ? "#fda4af" : "#7dd3fc";
        ctx.fill();
      }

      if (obj.lockedTargetId) {
        const lockedU = getCombatUnitById(obj.lockedTargetId);
        if (lockedU && lockedU.hunted && lockedU.huntedSource === "drone") {
          const lx = ORIGIN_X + lockedU.col * CELL + CELL / 2;
          const ly = ORIGIN_Y + lockedU.row * CELL + CELL / 2;
          const lPulse = 0.55 + 0.35 * Math.sin(state.tick * 0.25);
          ctx.beginPath();
          ctx.moveTo(cx, dY);
          ctx.lineTo(lx, ly);
          ctx.strokeStyle = `rgba(248, 113, 113, ${lPulse.toFixed(2)})`;
          ctx.lineWidth = 1.8;
          ctx.setLineDash([4, 3]);
          ctx.stroke();
          ctx.setLineDash([]);
        }
      }
      ctx.restore();

      const dFrames = isP2Drone ? sprites.droneP2Frames : sprites.droneP1Frames;
      const dIdx = (isAir && state.animate) ? Math.floor(state.tick / 4) % dFrames.length : 0;
      const sp = dFrames[dIdx];
      ctx.drawImage(sp, Math.round(cx - 14), Math.round(dY - 14), 28, 28);
    });

    if (isMenuMode()) {
      Object.values(HUB_MODES).forEach((hm) => {
        const lockedMode = isHubModeLocked(hm);
        const cx = ORIGIN_X + hm.col * CELL + CELL / 2;
        const cy = ORIGIN_Y + hm.row * CELL + CELL - 6;
        const txt = lockedMode ? `🔒 ${hm.shortLabel}` : hm.shortLabel;
        ctx.save();
        ctx.font = "bold 7.5px ui-monospace, SFMono-Regular, Consolas, monospace";
        const tw = ctx.measureText(txt).width + 8;
        const bx = Math.round(cx - tw * 0.5), by = Math.round(cy - 6);
        ctx.fillStyle = lockedMode ? "rgba(10, 14, 22, 0.9)" : (hm.key === "tutorial" && !hasVisitedTutorial()) ? "rgba(6, 38, 22, 0.94)" : "rgba(8, 22, 36, 0.92)";
        ctx.strokeStyle = lockedMode ? "rgba(148, 163, 184, 0.45)" : (hm.key === "tutorial" && !hasVisitedTutorial()) ? "#4ade80" : "rgba(56, 189, 248, 0.75)";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.roundRect(bx, by, tw, 12, 3);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = lockedMode ? "#94a3b8" : (hm.key === "tutorial" && !hasVisitedTutorial()) ? "#bbf7d0" : "#e0f2fe";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(txt, cx, by + 6.3);
        ctx.restore();
      });
    }

    // Strike / Counter / Dodge / Block VFX
    if (state.hitFx) {
      const fx = state.hitFx;
      const prog = 1 - fx.framesLeft / fx.maxFrames;
      const cx = ORIGIN_X + fx.col * CELL + CELL / 2;
      const cy = ORIGIN_Y + fx.row * CELL + CELL / 2;

      if (prog < 0.45) {
        const a = 1 - prog / 0.45;
        ctx.save();
        ctx.beginPath();
        ctx.arc(cx, cy, 6 + prog * 34, 0, Math.PI * 2);
        const fillCol = fx.fxType === "counter"
          ? `rgba(74, 255, 170, ${(0.55 * a).toFixed(2)})`
          : fx.fxType === "dodge"
            ? `rgba(56, 189, 248, ${(0.5 * a).toFixed(2)})`
            : fx.fxType === "block"
              ? `rgba(203, 213, 225, ${(0.5 * a).toFixed(2)})`
              : fx.fxType === "abyss"
                ? `rgba(168, 85, 247, ${(0.58 * a).toFixed(2)})`
                : fx.fxType === "lava"
                  ? `rgba(255, 106, 26, ${(0.58 * a).toFixed(2)})`
                  : `rgba(255, 215, 70, ${(0.55 * a).toFixed(2)})`;
        const strokeCol = fx.fxType === "counter"
          ? `rgba(180, 255, 220, ${a.toFixed(2)})`
          : fx.fxType === "dodge"
            ? `rgba(165, 243, 252, ${a.toFixed(2)})`
            : fx.fxType === "block"
              ? `rgba(241, 245, 249, ${a.toFixed(2)})`
              : fx.fxType === "abyss"
                ? `rgba(233, 213, 255, ${a.toFixed(2)})`
                : fx.fxType === "lava"
                  ? `rgba(255, 200, 120, ${a.toFixed(2)})`
                  : `rgba(255, 245, 180, ${a.toFixed(2)})`;
        ctx.fillStyle = fillCol;
        ctx.fill();
        ctx.strokeStyle = strokeCol;
        ctx.lineWidth = 2.4;
        ctx.stroke();
        ctx.restore();
      }

      const floatY = cy - 12 - prog * 20;
      const textAlpha = prog > 0.7 ? Math.max(0, 1 - (prog - 0.7) / 0.3) : 1;
      const label = fx.text || `-${fx.dmg}`;
      ctx.save();
      ctx.font = "bold 12.5px ui-monospace, SFMono-Regular, Consolas, monospace";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = `rgba(10, 6, 0, ${(0.9 * textAlpha).toFixed(2)})`;
      ctx.fillText(label, cx + 1.1, floatY + 1.1);
      ctx.fillStyle = fx.fxType === "counter"
        ? `rgba(120, 255, 196, ${textAlpha.toFixed(2)})`
        : fx.fxType === "dodge"
          ? `rgba(125, 211, 252, ${textAlpha.toFixed(2)})`
          : fx.fxType === "block"
            ? `rgba(226, 232, 240, ${textAlpha.toFixed(2)})`
            : fx.fxType === "abyss"
              ? `rgba(216, 180, 254, ${textAlpha.toFixed(2)})`
              : fx.fxType === "lava"
                ? `rgba(255, 160, 72, ${textAlpha.toFixed(2)})`
                : `rgba(255, 224, 92, ${textAlpha.toFixed(2)})`;
      ctx.fillText(label, cx, floatY);
      ctx.restore();

      fx.framesLeft--;
      if (fx.framesLeft <= 0) state.hitFx = null;
    }

    // End 2D viewport clip + pan transform
    ctx.restore();

    if (state.showCoords) {
      ctx.fillStyle = isP2 ? "#ffa8b2" : "#93e1ff";
      ctx.font = "bold 13px ui-monospace, SFMono-Regular, Consolas, monospace";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      const lblPos = (BOARD_PAD - 2) / 2;
      for (let c = 0; c < GRID_SIZE; c++) {
        const lx = ORIGIN_X + c * CELL + CELL / 2 - panPxX;
        if (lx >= clipX + 6 && lx <= clipX + clipW - 6) ctx.fillText(COLS[c], lx, lblPos);
      }
      for (let r = 0; r < GRID_SIZE; r++) {
        const ly = ORIGIN_Y + r * CELL + CELL / 2 - panPxY;
        if (ly >= clipY + 6 && ly <= clipY + clipH - 6) ctx.fillText(ROWS[r], lblPos, ly);
      }
    }

    ctx.restore();
  }

  function canvasToBoardXY(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    const sx = clientX - rect.left;
    const sy = clientY - rect.top;
    if (state.viewMode !== "2d" && lastProj3D) {
      const { wx, wy } = lastProj3D.unproject(sx, sy, 15.75);
      return { bx: wx + (GRID_SIZE * CELL) / 2, by: wy + (GRID_SIZE * CELL) / 2, sx, sy, inViewport: true };
    }
    const logX = (sx / rect.width) * LOGICAL_W;
    const logY = (sy / rect.height) * LOGICAL_H;
    const clipX = ORIGIN_X - HALF_OVERHANG - 2;
    const clipY = ORIGIN_Y - HALF_OVERHANG - 2;
    const inViewport = logX >= clipX && logX <= clipX + NATIVE_BOARD_W + 4 && logY >= clipY && logY <= clipY + NATIVE_BOARD_H + 4;
    const panPxX = (state.camCol - 2) * CELL;
    const panPxY = (state.camRow - 2) * CELL;
    return {
      bx: logX - ORIGIN_X + panPxX,
      by: logY - ORIGIN_Y + panPxY,
      sx,
      sy,
      inViewport
    };
  }

  function hitTestTile(clientX, clientY) {
    const { bx, by, inViewport } = canvasToBoardXY(clientX, clientY);
    if (!inViewport) return null;
    const col = Math.floor(bx / CELL), row = Math.floor(by / CELL);
    if (row < 0 || row >= GRID_SIZE || col < 0 || col >= GRID_SIZE) return null;
    const lx = bx - col * CELL;
    const ly = by - row * CELL;
    return Math.abs(lx - CELL / 2) + Math.abs(ly - CELL / 2) <= 35.5 ? { row, col, lx, ly } : null;
  }

  function hitTestUnitIcon(bx, by, sx, sy) {
    if (state.activePathAnim) return null;
    if (state.viewMode !== "2d" && sx !== undefined && lastUnitScreen.p1) {
      let best = null, bestDist = Infinity;
      ["p1", "p2"].forEach((uid) => {
        const sp = lastUnitScreen[uid];
        if (!sp) return;
        const d = Math.hypot(sx - sp.x, sy - sp.y);
        if (d <= sp.r && d < bestDist) { bestDist = d; best = state.units[uid]; }
      });
      return best;
    }
    let best = null;
    let bestDist = Infinity;
    ["p1", "p2"].forEach((uid) => {
      const pos = getUnitDrawPos(uid);
      const cx = pos.x - ORIGIN_X + CELL / 2;
      const cy = pos.y - ORIGIN_Y + CELL / 2;
      const radius = pos.shared ? 11.5 : 14.0;
      const d = Math.hypot(bx - cx, by - cy);
      if (d <= radius && d < bestDist) {
        bestDist = d;
        best = state.units[uid];
      }
    });
    return best;
  }

  function hitTestHalfSpace(bx, by) {
    const hc = Math.round(bx / CELL);
    const hr = Math.round(by / CELL);
    if (hr < 0 || hr > GRID_SIZE || hc < 0 || hc > GRID_SIZE) return null;
    const dist = Math.abs(bx - hc * CELL) + Math.abs(by - hr * CELL);
    if (dist <= HALF_DIAM / 2 + 0.5) {
      return { hr, hc, isVoid: isHalfSpaceVoid(hr, hc) };
    }
    return null;
  }

  function hitTestBorder(bx, by) {
    const pad = HALF_DIAM / 2 + 2;
    const minCoord = -pad;
    const maxCoord = GRID_SIZE * CELL + pad;
    if (bx < minCoord || bx > maxCoord || by < minCoord || by > maxCoord) return false;
    return bx < 0 || by < 0 || bx > GRID_SIZE * CELL || by > GRID_SIZE * CELL;
  }

  // ---------------------------------------------------------------------------
  // UI synchronization
  // ---------------------------------------------------------------------------
  function drawSwatch(el, key) {
    const sctx = el.getContext("2d");
    sctx.imageSmoothingEnabled = false;
    sctx.clearRect(0, 0, el.width, el.height);

    const baseBg = getTileSprite("concrete", ZERO_IDX);

    if (key === "half") {
      const pad = el.width * 0.14;
      sctx.drawImage(sprites.half, pad, pad, el.width - pad * 2, el.height - pad * 2);
    } else if (key === "p1") {
      sctx.drawImage(baseBg, 0, 0, el.width, el.height);
      sctx.drawImage(sprites.p1, 10, 10, 28, 28, 2, 2, el.width - 4, el.height - 4);
    } else if (key === "p2") {
      sctx.drawImage(baseBg, 0, 0, el.width, el.height);
      sctx.drawImage(isPveMode() ? sprites.ghostWingFrames[0] : sprites.p2, isPveMode() ? 0 : 10, isPveMode() ? 0 : 10, isPveMode() ? 32 : 28, isPveMode() ? 32 : 28, 2, 2, el.width - 4, el.height - 4);
    } else {
      sctx.drawImage(getTileSprite(key, ZERO_IDX), 0, 0, el.width, el.height);
    }
  }

  function initUnitSwatches() {
    document.querySelectorAll('canvas[data-swatch="p1"], canvas[data-swatch="p2"]').forEach((el) => {
      drawSwatch(el, el.dataset.swatch);
    });
  }

  function renderMpPips(mpHalf) {
    const container = document.getElementById("mp-pips");
    if (!container) return;
    container.innerHTML = "";
    const totalFull = MAX_MP_HALF / 2;
    for (let i = 0; i < totalFull; i++) {
      const pip = document.createElement("div");
      pip.className = "mp-pip";
      const fill = document.createElement("div");
      fill.className = "mp-pip-fill";
      const pipHalf = Math.max(0, Math.min(2, mpHalf - i * 2));
      fill.style.width = `${(pipHalf / 2) * 100}%`;
      pip.appendChild(fill);
      container.appendChild(pip);
    }
  }

  function syncUI() {
    const isP1 = state.activeSide === "p1";
    const activeUnit = state.units[state.activeSide];
    const shared = areSharingSpace();

    // Dynamic Blue / Red / Green UI theme based on active player's palette
    const activePalKey = getActivePaletteKey();
    gameScreenEl.classList.toggle("theme-p1", activePalKey === "cyan");
    gameScreenEl.classList.toggle("theme-p2", activePalKey === "red");
    gameScreenEl.classList.toggle("theme-green", activePalKey === "green");

    // Sync Admin Tile Painter, Object Placer & Entity Placer UI
    const mapEdBtn = document.getElementById("btn-map-editor");
    const mapEdState = document.getElementById("map-editor-state");
    const mapEdPanel = document.getElementById("map-editor-panel");
    const brushNameEl = document.getElementById("brush-name");
    if (mapEdBtn) mapEdBtn.classList.toggle("active", state.mapEditorOpen);
    if (mapEdState) mapEdState.textContent = state.mapEditorOpen ? "ON" : "OFF";
    if (mapEdPanel) mapEdPanel.classList.toggle("hidden", !state.mapEditorOpen);
    if (brushNameEl) brushNameEl.textContent = TILE_META[state.editorBrush].label;

    const objBtn = document.getElementById("btn-object-placer");
    const objState = document.getElementById("object-placer-state");
    const objPanel = document.getElementById("object-placer-panel");
    const objBrushNameEl = document.getElementById("object-brush-name");
    if (objBtn) objBtn.classList.toggle("active", state.objectPlacerOpen);
    if (objState) objState.textContent = state.objectPlacerOpen ? "ON" : "OFF";
    if (objPanel) objPanel.classList.toggle("hidden", !state.objectPlacerOpen);
    const activeObjMeta = ADMIN_OBJECTS.find((o) => o.id === state.objectBrush) || ADMIN_OBJECTS[0];
    if (objBrushNameEl && activeObjMeta) objBrushNameEl.textContent = activeObjMeta.label;

    const spBtn = document.getElementById("btn-move-spawn");
    const spState = document.getElementById("move-spawn-state");
    const epPanel = document.getElementById("entity-placer-panel");
    const epSelect = document.getElementById("entity-placer-select");
    const spPrompt = document.getElementById("spawn-prompt");
    const spActive = state.spawnEditMode !== null;
    if (spBtn) spBtn.classList.toggle("active", spActive);
    if (spState) spState.textContent = spActive ? "ON" : "OFF";
    if (epPanel) epPanel.classList.toggle("hidden", !spActive);
    if (epSelect) {
      const opt1 = epSelect.querySelector('option[value="p1"]');
      const opt2 = epSelect.querySelector('option[value="p2"]');
      if (opt1) opt1.textContent = `${state.units.p1.name} (P1)`;
      if (opt2) {
        opt2.textContent = `${state.units.p2.name} (P2)`;
        opt2.hidden = isPveMode();
        opt2.disabled = isPveMode();
      }
      Object.keys(PHANTASM_CATALOG).forEach((pid) => {
        const optP = epSelect.querySelector(`option[value="${pid}"]`);
        if (optP) {
          optP.hidden = !isPveMode();
          optP.disabled = !isPveMode();
        }
      });
      if (isPveMode() && state.spawnEditUnitId === "p2") state.spawnEditUnitId = "night_watcher";
      if (!isPveMode() && isPhantasmCatalogId(state.spawnEditUnitId)) state.spawnEditUnitId = "p2";
      if (state.spawnEditUnitId === "ghost_wing") state.spawnEditUnitId = "night_watcher";
      epSelect.value = state.spawnEditUnitId || "p1";
    }
    if (spPrompt) {
      if (spActive && state.spawnEditUnitId) {
        spPrompt.classList.remove("hidden");
        spPrompt.textContent = isPhantasmCatalogId(state.spawnEditUnitId)
          ? `Placing ${PHANTASM_CATALOG[state.spawnEditUnitId].name} (Phantasm) — click open spaces to add, or click an existing Phantasm to remove.`
          : `Placing ${state.units[state.spawnEditUnitId].name} — click spaces to move & set spawn.`;
      } else {
        spPrompt.classList.add("hidden");
        spPrompt.textContent = "";
      }
    }

    const pushToolBtn = document.getElementById("btn-object-pusher");
    const pushToolState = document.getElementById("object-pusher-state");
    const pushToolPanel = document.getElementById("object-pusher-panel");
    const pushTargetRow = document.getElementById("object-pusher-target-row");
    const pushToolPrompt = document.getElementById("object-pusher-prompt");
    if (pushToolBtn) pushToolBtn.classList.toggle("active", state.objectPusherOpen);
    if (pushToolState) pushToolState.textContent = state.objectPusherOpen ? "ON" : "OFF";
    if (pushToolPanel) pushToolPanel.classList.toggle("hidden", !state.objectPusherOpen);
    if (state.objectPusherOpen) {
      const curPushTarget = getObjectPusherTargetEntity();
      if (!curPushTarget) state.objectPusherTarget = null;
      if (pushTargetRow) {
        pushTargetRow.innerHTML = "";
        const hasChoices = Array.isArray(state.objectPusherChoices) && state.objectPusherChoices.length > 1;
        if (hasChoices) {
          pushTargetRow.classList.remove("hidden");
          state.objectPusherChoices.forEach((ch) => {
            const chip = document.createElement("button");
            chip.type = "button";
            const isSel = Boolean(curPushTarget && curPushTarget.kind === ch.kind && curPushTarget.id === ch.id);
            chip.className = "pusher-target-chip" + (isSel ? " active" : "");
            chip.textContent = ch.label;
            chip.addEventListener("click", () => selectObjectPusherTarget(ch.kind, ch.id));
            pushTargetRow.appendChild(chip);
          });
        } else if (curPushTarget) {
          pushTargetRow.classList.remove("hidden");
          const clearChip = document.createElement("button");
          clearChip.type = "button";
          clearChip.className = "pusher-target-chip clear-chip";
          clearChip.textContent = "✕ Clear Target";
          clearChip.addEventListener("click", () => {
            state.objectPusherTarget = null;
            state.objectPusherChoices = null;
            syncUI();
          });
          pushTargetRow.appendChild(clearChip);
        } else {
          pushTargetRow.classList.add("hidden");
        }
      }
      if (pushToolPrompt) {
        pushToolPrompt.textContent = curPushTarget
          ? `Pushing ${curPushTarget.label} — click any highlighted space (0 DMG, unlimited range).`
          : "Click any Tile Stone or Player on the board to push/pull (0 DMG, spawn unchanged).";
      }
    }

    document.getElementById("turn-pill").textContent = isOnline()
      ? (isViewerTurn() ? `YOUR TURN (${state.activeSide.toUpperCase()})` : `${activeUnit.name.toUpperCase()} TURN`)
      : isPveMode()
        ? (isP1 ? "P1 TURN" : "PHANTASM TURN")
        : (isP1 ? "P1 TURN" : "P2 TURN");
    const roundEl = document.getElementById("round-num");
    if (roundEl) roundEl.textContent = `ROUNDS ${state.roundCount}`;
    document.getElementById("turn-num").textContent = `TURN ${String(state.turnNumber).padStart(2, "0")}`;

    // Sync App Mode layout classes & top controls (Menu Hub / Sandbox / Online Duel / How to Play Tutorial)
    if (gameScreenEl) {
      gameScreenEl.classList.toggle("mode-menu", isMenuMode());
      gameScreenEl.classList.toggle("mode-sandbox", isSandboxMode());
      gameScreenEl.classList.toggle("mode-online", isOnlineAppMode());
      gameScreenEl.classList.toggle("mode-tutorial", isTutorialMode());
    }
    const hubHeaderEl = document.getElementById("hub-header");
    const hubLockPillEl = document.getElementById("hub-lock-pill");
    if (hubHeaderEl) hubHeaderEl.classList.toggle("hidden", !isMenuMode());
    if (hubLockPillEl) hubLockPillEl.classList.toggle("hidden", !isMenuMode() || hasVisitedTutorial());
    const tutBannerEl = document.getElementById("tutorial-banner");
    if (tutBannerEl) {
      const showTut = isTutorialMode() && state.tutorial && !(state.tutorial.part === 21 && state.tutorial.dismissed21);
      tutBannerEl.classList.toggle("hidden", !showTut);
    }
    syncTutorialBannerHost();
    const btnMainMenuEl = document.getElementById("btn-main-menu");
    const btnSkipTutEl = document.getElementById("btn-skip-tutorial");
    const btnAdminTourEl = document.getElementById("btn-admin-tour");
    const btnAdminPveEl = document.getElementById("btn-admin-pve");
    const adminPveStateEl = document.getElementById("admin-pve-state");
    if (btnMainMenuEl) btnMainMenuEl.classList.toggle("hidden", isMenuMode());
    if (btnSkipTutEl) btnSkipTutEl.classList.toggle("hidden", !isTutorialMode());
    if (btnAdminTourEl) btnAdminTourEl.classList.toggle("hidden", !isSandboxMode());
    if (btnAdminPveEl) btnAdminPveEl.classList.toggle("active", isPveMode());
    if (adminPveStateEl) adminPveStateEl.textContent = isPveMode() ? "ON" : "OFF";

    // Sync Online Multiplayer header bar, PvE Mode toggle, Chat button & Host pre-match controls
    const netPillEl = document.getElementById("net-status-pill");
    const netBtnEl = document.getElementById("btn-online-lobby");
    const firstTurnBtnEl = document.getElementById("btn-first-turn");
    if (netPillEl) {
      if (isSandboxMode()) {
        netPillEl.className = isPveMode() ? "net-pill pve" : "net-pill local";
        netPillEl.textContent = isPveMode() ? "SANDBOX · PVE" : "SANDBOX";
      } else if (isTutorialMode()) {
        netPillEl.className = "net-pill local";
        netPillEl.textContent = "HOW TO PLAY";
      } else if (!isOnline()) {
        netPillEl.className = isPveMode() ? "net-pill pve" : "net-pill local";
        netPillEl.textContent = isPveMode() ? "PVE · PHANTASMS" : "ONLINE DUEL";
      } else if (net.status === "connected") {
        netPillEl.className = "net-pill " + (isHost() ? "host" : "guest");
        netPillEl.textContent = isHost() ? "ONLINE · P1" : "ONLINE · P2";
      } else if (net.status === "waiting") {
        netPillEl.className = "net-pill waiting";
        netPillEl.textContent = "WAITING · P1";
      } else {
        netPillEl.className = "net-pill waiting";
        netPillEl.textContent = "CONNECTING…";
      }
    }
    if (btnPveModeEl) {
      // Hide top PvE button in Sandbox (moved into Admin Console), Tutorial, Menu & Online!
      btnPveModeEl.classList.add("hidden");
    }
    if (btnChatEl) {
      btnChatEl.classList.toggle("hidden", isMenuMode() || isTutorialMode());
      const hasUnread = net.unreadChat > 0 && !net.chatOpen;
      btnChatEl.classList.toggle("has-unread", hasUnread);
      if (chatUnreadBadgeEl) {
        chatUnreadBadgeEl.classList.toggle("hidden", !hasUnread);
        chatUnreadBadgeEl.textContent = net.unreadChat > 99 ? "99+" : String(net.unreadChat);
      }
    }
    if (netBtnEl) {
      netBtnEl.classList.toggle("hidden", !isOnlineAppMode());
      netBtnEl.textContent = isOnline() && net.roomCode ? `Room: ${net.roomCode}` : "Online Match";
    }
    if (btnRestartMatchEl) {
      const showRestartBtn = isOnlineConnected();
      btnRestartMatchEl.classList.toggle("hidden", !showRestartBtn);
      if (showRestartBtn) {
        const mySide = net.localSide || "p1";
        const isIncoming = Boolean(net.restartRequester && net.restartRequester !== mySide);
        const isWaiting = Boolean(net.restartRequester && net.restartRequester === mySide);
        btnRestartMatchEl.classList.toggle("incoming", isIncoming);
        btnRestartMatchEl.classList.toggle("waiting", isWaiting);
        btnRestartMatchEl.textContent = isIncoming
          ? "↺ Restart?"
          : isWaiting
            ? "↺ Waiting…"
            : "↺ Restart";
      }
    }
    syncRestartModal();
    if (firstTurnBtnEl) {
      const showFirstToggle = isHost() && !net.matchStarted;
      firstTurnBtnEl.classList.toggle("hidden", !showFirstToggle);
      if (showFirstToggle) {
        firstTurnBtnEl.textContent = net.firstTurnSide === "p1"
          ? `First Move: ${state.units.p1.name} ⇄`
          : `First Move: ${state.units.p2.name} ⇄`;
      }
    }

    // Sync Admin Console lock state (Host unlocked pre-match, locked after first move; Guest read-only)
    const adminAllowed = canUseAdminTools();
    VALID_GRID_SIZES.forEach((sz) => {
      const sBtn = document.getElementById(`btn-size-${sz}`);
      if (!sBtn) return;
      sBtn.classList.toggle("active", GRID_SIZE === sz);
      sBtn.disabled = !adminAllowed;
    });
    syncScrollControlsUI();
    if (adminConsoleEl) adminConsoleEl.classList.toggle("tools-locked", !adminAllowed);
    if (adminLockBadgeEl) {
      adminLockBadgeEl.classList.toggle("hidden", adminAllowed);
      adminLockBadgeEl.textContent = isGuest() ? "HOST ONLY" : "LOCKED";
    }
    if (adminToolsWrapEl) {
      adminToolsWrapEl.setAttribute(
        "data-lock-note",
        isGuest()
          ? "Only the Host can use Admin tools before the match starts."
          : "Admin tools locked once a player makes a move."
      );
    }

    document.getElementById("mp-value").textContent = `${formatMp(activeUnit.mpHalf)} / ${formatMp(MAX_MP_HALF)} MP`;
    const mpRuleEl = document.getElementById("mp-rule");
    if (mpRuleEl) {
      const capHalf = entityTurnMpCapHalf(activeUnit);
      const spentNote = state.mpSpentThisTurnHalf > 0
        ? ` · Spent ${formatMp(state.mpSpentThisTurnHalf)}/${formatMp(capHalf)}`
        : ` · Max ${formatMp(capHalf)}/turn`;
      mpRuleEl.textContent = `1px card · 1.5px diag · +${formatMp(entityMpGainHalf(activeUnit))}/t${spentNote}`;
    }
    renderMpPips(activeUnit.mpHalf);

    const classesReady = areOnlineClassesReady();
    const locked = state.busy || !!state.winnerId || !!state.pendingAttack || !!state.magnetChoice || !!state.pushChoice || !classesReady;
    const viewerSide = isOnline() ? net.localSide : state.activeSide;
    const viewerUnit = state.units[viewerSide];
    const canAct = isViewerTurn() && classesReady;

    const deckBtn = document.getElementById("btn-deck");
    document.getElementById("deck-count").textContent = `${viewerUnit.deck.length}/${getDeckMaxSize(viewerUnit)}`;
    deckBtn.disabled = locked || !tutCanClickDeck();

    const handBtn = document.getElementById("btn-hand");
    const onVoid = isOnTileType(activeUnit, "void");
    const viewerOnVoid = isOnTileType(viewerUnit, "void");
    const targetUnit = state.units[opponentIdOf(state.activeSide)];
    const canStrikeFromCommands = canAct && !onVoid && getUnitCommands(activeUnit).some((cid) => {
      if (isCommandUsed(activeUnit, cid)) return false;
      const c = BATTLE_CARDS[cid];
      if (!c || (c.kind !== "shot" && c.kind !== "melee")) return false;
      return getEnemyAttackInfo(activeUnit, targetUnit, c, null).canHit || getAttackableObjectsForCard(activeUnit, c, null).length > 0;
    });
    const canStrikeFromHand = canStrikeFromCommands || (canAct && !onVoid && activeUnit.hand.some((entry) => {
      const ck = handCopyKind(entry);
      if (ck === "practice") return false;
      const c = BATTLE_CARDS[handCardId(entry)];
      if (!c || (c.kind !== "shot" && c.kind !== "melee")) return false;
      return getEnemyAttackInfo(activeUnit, targetUnit, c, ck).canHit || getAttackableObjectsForCard(activeUnit, c, ck).length > 0;
    }));
    canvas.classList.toggle("painting-touch", !!state.mapEditorOpen);
    const lungeDist = !shared ? findLungePath(activeUnit, targetUnit, 4) : null;
    document.getElementById("hand-count").textContent = `${viewerUnit.hand.length}/${HAND_MAX_SIZE}`;
    const handDisabled = locked || !tutCanClickActions() || (canAct && (viewerOnVoid || state.hasBracedThisTurn));
    handBtn.classList.toggle("is-disabled", handDisabled);
    handBtn.setAttribute("aria-disabled", handDisabled ? "true" : "false");
    handBtn.classList.toggle("melee-ready", !handDisabled && !state.hasBracedThisTurn && canStrikeFromHand);

    const discardBtn = document.getElementById("btn-discard");
    document.getElementById("discard-count").textContent = String(viewerUnit.discard.length);
    discardBtn.disabled = locked || !tutCanClickDiscard();

    const dlStatus = document.getElementById("download-status");
    const dlLimit = viewerUnit.dlBudget || 1;
    if (canAct && viewerUnit.stagedDownloads.length > 0) {
      const dlNames = viewerUnit.stagedDownloads.map((idx) => BATTLE_CARDS[viewerUnit.deck[idx]].name).join(", ");
      dlStatus.classList.remove("hidden");
      dlStatus.innerHTML = `<span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">⬇ DL (${viewerUnit.stagedDownloads.length}/${dlLimit}): ${dlNames}</span><span>1t</span>`;
    } else {
      dlStatus.classList.add("hidden");
      dlStatus.innerHTML = "";
    }

    const needDL = canAct && mustDownloadToEndTurn(activeUnit) && !(isTutorialMode() && tutPart() === 5);
    const endBtn = document.getElementById("btn-end-turn");
    const endDisabled = locked || !canAct || needDL || !tutCanClickEndTurn();
    endBtn.classList.toggle("is-disabled", endDisabled);
    endBtn.setAttribute("aria-disabled", endDisabled ? "true" : "false");

    // Tutorial HUD spotlight highlights & modal close lock
    const tp = tutPart();
    const waitDeckAuto = Boolean(isTutorialMode() && state.tutorial && state.tutorial.waitingDeckAuto);
    endBtn.classList.toggle("tut-highlight", isTutorialMode() && tp === 5);
    endBtn.classList.toggle("tut-highlight-locked", isTutorialMode() && tp === 6);
    deckBtn.classList.toggle("tut-highlight", isTutorialMode() && (tp === 7 || waitDeckAuto));
    handBtn.classList.toggle("tut-highlight", isTutorialMode() && tp === 8);
    discardBtn.classList.toggle("tut-highlight", isTutorialMode() && (tp === 19 || tp === 20));
    const closeDeckBtnEl = document.getElementById("btn-close-deck");
    if (closeDeckBtnEl) {
      const lockClose = !tutCanCloseCardModal();
      closeDeckBtnEl.disabled = lockClose;
      closeDeckBtnEl.style.opacity = lockClose ? "0.35" : "";
    }

    const skipPushBtn = document.getElementById("btn-skip-push");
    if (skipPushBtn) {
      const showBackPalmCover = isPalmStoneBoardPickActive();
      const showSkipPush = !showBackPalmCover && Boolean(state.pushChoice && !state.pushChoice.forced && isLocalPlayerSide(state.pushChoice.pusherId));
      const showCancelTarget = !showBackPalmCover && !showSkipPush && Boolean(state.attackTargetSelect);
      const showCancelDrone = !showBackPalmCover && !showSkipPush && !showCancelTarget && Boolean(state.dronePlaceActive || state.droneRepositionActive);
      skipPushBtn.classList.toggle("hidden", !(showBackPalmCover || showSkipPush || showCancelTarget || showCancelDrone));
      if (showBackPalmCover) {
        skipPushBtn.textContent = "← Back to Reactions";
      } else if (showSkipPush) {
        skipPushBtn.textContent = state.pushChoice.pushKind === "teleport_return"
          ? "Stay Here"
          : state.pushChoice.pushKind === "jump_out"
            ? "Skip Jump-Out"
            : "Skip Push";
      } else if (showCancelTarget) {
        skipPushBtn.textContent = "Cancel Target";
      } else if (showCancelDrone) {
        skipPushBtn.textContent = state.dronePlaceActive ? "Cancel Deploy" : "Cancel Move";
      }
    }

    const hint = document.getElementById("stage-hint");
    if (isMenuMode()) {
      const verb = lastPointerType === "touch" ? "Tap" : "Click";
      const palTip = hasUnlockedPaletteSwap()
        ? ` · <strong>Click your fighter on B2</strong> to swap color palette (${PALETTE_LABELS[P1_PAL_KEY]} / ${PALETTE_LABELS[P2_PAL_KEY]})!`
        : "";
      hint.innerHTML = hasVisitedTutorial()
        ? `<strong>Main Menu:</strong> ${verb} any tile to inspect a mode, or ${verb.toLowerCase()} a space twice to walk onto it and select.${palTip}`
        : `<strong>Main Menu:</strong> Walk onto <strong>C2 (How to Play)</strong> to begin the tutorial and unlock all modes — or ${verb.toLowerCase()} any tile to inspect!`;
    } else if (state.objectPusherOpen) {
      const curPush = getObjectPusherTargetEntity();
      if (curPush) {
        hint.innerHTML = `<strong>Object Pusher (${curPush.label}):</strong> Click any highlighted orange space to simulate Solar Palm Push/Pull (unlimited range, 0 DMG, spawn unchanged) — click ${coordLabel(curPush.row, curPush.col)} to deselect.`;
      } else {
        hint.innerHTML = `<strong>Object Pusher:</strong> Click any <strong>Tile Stone</strong> or <strong>Player</strong> on the board to push/pull with unlimited range (0 DMG, spawn unchanged).`;
      }
    } else if (state.spawnEditMode === "select_tile" && state.spawnEditUnitId) {
      hint.innerHTML = isPhantasmCatalogId(state.spawnEditUnitId)
        ? `<strong>Entity Placer:</strong> Click open spaces to add a <strong>${PHANTASM_CATALOG[state.spawnEditUnitId].name}</strong>, or click an existing Phantasm to remove it.`
        : `<strong>Entity Placer:</strong> Click spaces to place/move <strong>${state.units[state.spawnEditUnitId].name}</strong> (updates spawn). Switch entity or toggle OFF when done.`;
    } else if (state.objectPlacerOpen) {
      const objLbl = (ADMIN_OBJECTS.find((o) => o.id === state.objectBrush) || ADMIN_OBJECTS[0]).label;
      hint.innerHTML = `<strong>Object Placer:</strong> Click open spaces to place <strong>${objLbl}</strong>, or click an existing object to remove it.`;
    } else if (state.mapEditorOpen) {
      hint.innerHTML = `<strong>Tile Painter:</strong> Click or drag on the battlefield to paint <strong>${TILE_META[state.editorBrush].label}</strong>.`;
    } else if (state.winnerId) {
      const winnerLabel = state.winnerId === "phantasms" ? "Phantasms" : state.units[state.winnerId].name;
      hint.innerHTML = isGuest()
        ? `<strong>${winnerLabel} win!</strong> Waiting for Host to start Rematch.`
        : `<strong>${winnerLabel} ${state.winnerId === "phantasms" ? "win" : "wins"}!</strong> Press Rematch or Reset to play again.`;
    } else if (isHost() && net.status === "waiting") {
      hint.innerHTML = `<strong>Room ${net.roomCode}:</strong> Waiting for Player 2… You can edit the arena or pass First Move while waiting!`;
    } else if (isOnline() && !classesReady) {
      const mySide = net.localSide || "p1";
      const oppSide = opponentIdOf(mySide);
      hint.innerHTML = !net.classReady[mySide]
        ? `<strong>Class Selection:</strong> Pick and confirm your Class to enter battle!`
        : `<strong>Waiting for ${state.units[oppSide].name}</strong> to select and confirm their Class…`;
    } else if (isPalmStoneBoardPickActive()) {
      hint.innerHTML = `<strong>Solar Palm · Pull Cover:</strong> Click a highlighted <strong style="color:#e879f9">purple Tile Stone</strong> to pull it into the <strong style="color:#38bdf8">blue Cover space</strong> — or press <strong>← Back to Reactions</strong>.`;
    } else if (state.pushChoice) {
      const pusher = state.units[state.pushChoice.pusherId];
      if (state.pushChoice.pushKind === "teleport_return") {
        const retPt = state.pushChoice.options && state.pushChoice.options[0];
        const retLbl = retPt ? coordLabel(retPt.row, retPt.col) : "origin";
        const rName = state.pushChoice.cardName || "Shadow Scythe";
        hint.innerHTML = isLocalPlayerSide(state.pushChoice.pusherId)
          ? `<strong>${rName} RETURN!</strong> Click highlighted space <strong>${retLbl}</strong> to teleport back, or press <strong>Stay Here</strong>.`
          : `<strong>${rName} RETURN!</strong> Waiting for <strong>${pusher.name}</strong> to choose whether to teleport back…`;
      } else if (state.pushChoice.pushKind === "jump_out") {
        const jumpedFrom = getCombatUnitById(state.pushChoice.targetId);
        const jName = state.pushChoice.cardName || "Solar Fangs";
        hint.innerHTML = isLocalPlayerSide(state.pushChoice.pusherId)
          ? `<strong>${jName} JUMP-OUT!</strong> Click any highlighted space within 2px of <strong>${jumpedFrom ? jumpedFrom.name : "target"}</strong> to leap out, or press <strong>Skip Jump-Out</strong> to stay.`
          : `<strong>${jName} JUMP-OUT!</strong> Waiting for <strong>${pusher.name}</strong> to choose whether to leap out…`;
      } else if (state.pushChoice.pushKind === "tile_stone") {
        const st = objectById(state.pushChoice.stoneId);
        const stHp = st ? st.hp : 0;
        const slamCapDmg = pusher ? Math.min(stHp, calcCardDamage(BATTLE_CARDS.solar_palm, pusher, false)) : stHp;
        const pName = state.pushChoice.cardName || "Solar Palm";
        hint.innerHTML = isLocalPlayerSide(state.pushChoice.pusherId)
          ? (state.pushChoice.forced
              ? `<strong>${pName} — Push Tile Stone!</strong> Click a highlighted direction to shove the stone (deals up to <strong>${slamCapDmg} DMG</strong> to non-HEAVY targets) and relocate into its space!`
              : `<strong>Solar Palm PUSH (Tile Stone)!</strong> Click any highlighted space within 2px of <strong>${pusher.name}</strong> to shove the stone (deals up to <strong>${slamCapDmg} DMG</strong> to non-HEAVY targets), or press <strong>Skip Push</strong>.`)
          : `<strong>${pName} PUSH!</strong> Waiting for <strong>${pusher.name}</strong> to shove the Tile Stone…`;
      } else {
        const pushedTarget = getCombatUnitById(state.pushChoice.targetId);
        const pCardName = state.pushChoice.cardName || "Solar Palm";
        hint.innerHTML = isLocalPlayerSide(state.pushChoice.pusherId)
          ? (state.pushChoice.forced
              ? `<strong>${pCardName} FORCED PUSH (3px / Edge)!</strong> Click a highlighted space to knock back <strong>${pushedTarget ? pushedTarget.name : "target"}</strong> (cannot skip).`
              : `<strong>${pCardName} PUSH!</strong> Click any highlighted space within 2px to shove <strong>${pushedTarget ? pushedTarget.name : "target"}</strong>, or press <strong>Skip Push</strong>.`)
          : `<strong>${pCardName} PUSH!</strong> Waiting for <strong>${pusher.name}</strong> to choose a shove destination…`;
      }
    } else if (state.attackTargetSelect) {
      const selCard = BATTLE_CARDS[state.attackTargetSelect.cardId];
      const palmHelp = selCard && selCard.id === "solar_palm"
        ? " (Red = Pull/Strike Enemy · Orange = Push Stone · Purple = Pull Stone)"
        : state.attackTargetSelect.hasCrater
          ? " (Red = Enemy · Orange = Object · Gold = Crater & Destroy Empty Tile)"
          : "";
      hint.innerHTML = `<strong>${selCard ? selCard.name : "Attack"} — Select Target:</strong> Click any highlighted target on the battlefield${palmHelp}, or click elsewhere / <strong>Cancel Target</strong>.`;
    } else if (state.tileStonePlaceActive) {
      const onMetalNote = isOnTileType(activeUnit, "metal") ? " (+100 HP Reinforced bonus active!)" : " (Placing on a Reinforced Tile grants +100 HP!)";
      hint.innerHTML = `<strong>Place Tile Stone:</strong> Click any highlighted adjacent space to drop cover${onMetalNote} — or click elsewhere to cancel.`;
    } else if (state.dronePlaceActive) {
      hint.innerHTML = `<strong>Deploy Scout Drone (120 HP · Low Hover):</strong> Click any highlighted adjacent space to deploy behind cover — or click elsewhere / <strong>Cancel Deploy</strong>.`;
    } else if (state.droneRepositionActive) {
      hint.innerHTML = `<strong>Reposition Scout Drone (up to 2px):</strong> Click any highlighted cyan space to move your Scout Drone — or click elsewhere / <strong>Cancel Move</strong>.`;
    } else if (state.quickStepActive) {
      const qdNote = state.quickStepCommandId ? " (Command)" : state.quickStepRecallInfo ? " via Emergency Recall" : state.quickStepDeckIndex !== null ? " via Quick Draw" : "";
      hint.innerHTML = `<strong>Quick Step${qdNote} (0 MP):</strong> Click a highlighted cyan cardinal space (or click elsewhere to cancel).`;
    } else if (state.magnetChoice) {
      const mList = state.magnetChoice.options.map((m) => `<strong>${coordLabel(m.row, m.col)}</strong>`).join(" / ");
      hint.innerHTML = isLocalPlayerSide(state.magnetChoice.unitId)
        ? `<strong>Magnet Choice!</strong> Click a highlighted Magnet Tile (${mList}) to choose where <strong>${state.units[state.magnetChoice.unitId].name}</strong> is pulled.`
        : `<strong>Magnet Choice!</strong> Waiting for <strong>${state.units[state.magnetChoice.unitId].name}</strong> to choose Magnet pull (${mList})…`;
    } else if (state.magnetBeam) {
      hint.innerHTML = "<strong>Magnet Pull!</strong> Pulling unit into the Magnet tile…";
    } else if (isOnline() && !canAct) {
      hint.innerHTML = `<strong>Waiting for ${activeUnit.name}'s turn…</strong> Switch camera views or inspect your cards anytime.`;
    } else if (state.touchPendingMove && state.reachable.has(tileKey(state.touchPendingMove.row, state.touchPendingMove.col))) {
      const pm = state.touchPendingMove;
      const pmReach = state.reachable.get(tileKey(pm.row, pm.col));
      const vCap = lastPointerType === "touch" ? "Tap" : "Click";
      const vLow = lastPointerType === "touch" ? "tap" : "click";
      hint.innerHTML = `<strong>Move Preview:</strong> ${vCap} <strong>${coordLabel(pm.row, pm.col)}</strong> again to move (<strong>${formatMp(pmReach.costHalf)} MP</strong>), or ${vLow} another space.`;
    } else if (onVoid) {
      hint.innerHTML = `<strong>Void Space!</strong> Only moving &amp; downloading allowed — ending turn here deals <strong>${calcAbyssDamage(activeUnit)} Abyss DMG</strong>!`;
    } else if (canAct && state.hasBracedThisTurn) {
      const curDef = effectiveDefenseBuff(activeUnit);
      const braceLbl = activeUnit.demonTime
        ? `Demon Time Active! (Ultra Instinct DODGE)`
        : curDef > 0
          ? `Braced (+${curDef} DEF${activeUnit.defenseBuffType === "temp_block" ? " · Temp Block" : ""})!`
          : `Defensive Stance Broken!`;
      hint.innerHTML = needDL
        ? `<strong>${braceLbl}</strong> Actions locked — open <strong>Deck</strong> to queue downloads, then click <strong>End Turn</strong>.`
        : `<strong>${braceLbl}</strong> Actions locked — queue any downloads in <strong>Deck</strong> or click <strong>End Turn</strong>.`;
    } else if (canStrikeFromHand) {
      hint.innerHTML = shared
        ? `<strong>Melee Range!</strong> Open <strong>Actions</strong> to strike with a Command or Hand card!`
        : lungeDist
          ? `<strong>Lunge / Pull Range (${formatMp(lungeDist.costHalf)}px)!</strong> Open <strong>Actions</strong> to Lunge, Pull, or Fire a Shot!`
          : `<strong>Shot / Throw Ready!</strong> Open <strong>Actions</strong> to fire a Shot or throw Solar Fangs!`;
    } else if (needDL) {
      const dlRangeStr = dlLimit === 1 ? "1 card" : `1–${dlLimit} cards`;
      hint.innerHTML = `<strong>${activeUnit.name}</strong>: open <strong>Deck</strong> to select ${dlRangeStr} to download before ending your turn.`;
    } else {
      const nearMags = findCardinalMagnets(activeUnit.row, activeUnit.col);
      if (isOnTileType(activeUnit, "ice") && activeUnit.lastMoveDir) {
        const sr = activeUnit.row + activeUnit.lastMoveDir.dr;
        const sc = activeUnit.col + activeUnit.lastMoveDir.dc;
        const slideTarget = (sr >= 0 && sr < GRID_SIZE && sc >= 0 && sc < GRID_SIZE) ? ` → <strong>${coordLabel(sr, sc)}</strong>` : " (blocked by wall)";
        hint.innerHTML = `<strong>Ice Tile!</strong> Ending turn slides ${activeUnit.name}${slideTarget} &amp; applies <strong>-1 MBL</strong> next turn.`;
      } else if (nearMags.length > 1) {
        const mNames = nearMags.map((m) => `<strong>${coordLabel(m.row, m.col)}</strong>`).join(" / ");
        hint.innerHTML = `Adjacent to Magnets ${mNames} — choose which pulls ${activeUnit.name} on End Turn!`;
      } else if (nearMags.length === 1) {
        hint.innerHTML = `Adjacent to Magnet <strong>${coordLabel(nearMags[0].row, nearMags[0].col)}</strong> — ending turn pulls ${activeUnit.name} in!`;
      } else {
        hint.innerHTML = `<strong>${activeUnit.name}</strong>: download from <strong>Deck</strong>, use Commands/Hand in <strong>Actions</strong>, or press <strong>End Turn</strong>.`;
      }
    }

    const p1 = state.units.p1;
    const p2 = state.units.p2;
    const posP1El = document.getElementById("pos-p1");
    const posP2El = document.getElementById("pos-p2");
    if (posP1El || posP2El) {
      const p1Def = effectiveDefenseBuff(p1);
      const p2Def = effectiveDefenseBuff(p2);
      const p1SlowIcon = p1.mblPenaltySource === "Ice" ? "❄️" : "🌊";
      const p2SlowIcon = p2.mblPenaltySource === "Ice" ? "❄️" : "🌊";
      if (posP1El) {
        posP1El.textContent =
          `${coordLabel(p1.row, p1.col)} · ${p1.hp} HP · ${formatMp(p1.mpHalf)}/9 MP`
          + (p1Def > 0 ? ` · 🛡${p1Def}` : "")
          + (p1.stunned ? ` · ⚡STUN` : "")
          + (p1.mblPenalty > 0 ? ` · ${p1SlowIcon}-1MBL` : "");
      }
      if (posP2El) {
        posP2El.textContent =
          `${coordLabel(p2.row, p2.col)} · ${p2.hp} HP · ${formatMp(p2.mpHalf)}/9 MP`
          + (p2Def > 0 ? ` · 🛡${p2Def}` : "")
          + (p2.stunned ? ` · ⚡STUN` : "")
          + (p2.mblPenalty > 0 ? ` · ${p2SlowIcon}-1MBL` : "");
      }
    }

    const sumP1 = document.getElementById("admin-sum-p1");
    const sumP2 = document.getElementById("admin-sum-p2");
    const btnStatsP2 = document.getElementById("btn-stats-p2");
    const hideP1Cls = isOnline() && (!net.classReady.p1 || (!classesReady && net.localSide !== "p1"));
    const hideP2Cls = isOnline() && (!net.classReady.p2 || (!classesReady && net.localSide !== "p2"));
    const p1ClsBadge = hideP1Cls ? "???" : getUnitClass(p1).name;
    const p2ClsBadge = hideP2Cls ? "???" : getUnitClass(p2).name;
    if (sumP1) sumP1.textContent = hideP1Cls ? "??? · ?/?/?" : `${p1ClsBadge} · ${p1.stats.tgh}/${p1.stats.mbl}/${p1.stats.tac}`;
    if (sumP2) sumP2.textContent = isPveMode()
      ? `${getLivingPhantasms().length} Active`
      : (hideP2Cls ? "??? · ?/?/?" : `${p2ClsBadge} · ${p2.stats.tgh}/${p2.stats.mbl}/${p2.stats.tac}`);
    if (btnStatsP2) {
      btnStatsP2.disabled = isPveMode();
      const lblSpan = btnStatsP2.querySelector("span:first-child");
      if (lblSpan) lblSpan.textContent = isPveMode() ? "Phantasms (PvE)" : "Player 2 Stats";
    }

    const cardP1 = document.getElementById("card-p1");
    const cardP2 = document.getElementById("card-p2");
    if (cardP1) cardP1.className = "unit-card" + (isP1 ? " active-turn" : "");
    if (cardP2) cardP2.className = "unit-card" + (!isP1 ? " active-turn" : "");
    const p1NameEl = document.querySelector("#card-p1 .unit-name");
    const p2NameEl = document.querySelector("#card-p2 .unit-name");
    if (p1NameEl) {
      p1NameEl.textContent = isOnline() && net.localSide === "p1" ? `${p1.name} (You)` : p1.name;
    }
    if (p2NameEl) {
      p2NameEl.textContent = isPveMode()
        ? `Foes: ${getLivingPhantasms().length}`
        : (isOnline() && net.localSide === "p2" ? `${p2.name} (You)` : p2.name);
    }

    // Victory overlay
    const rematchBtn = document.getElementById("btn-rematch");
    if (state.winnerId) {
      if (state.winnerId === "phantasms") {
        document.getElementById("victory-title").textContent = "Phantasms Win!";
        document.getElementById("victory-sub").textContent = `${state.units.p1.name} was reduced to 0 HP.`;
      } else if (isPveMode() && state.winnerId === "p1") {
        document.getElementById("victory-title").textContent = `${state.units.p1.name} Wins!`;
        document.getElementById("victory-sub").textContent = "All Phantasms defeated!";
      } else {
        document.getElementById("victory-title").textContent = `${state.units[state.winnerId].name} Wins!`;
        document.getElementById("victory-sub").textContent = `${state.units[opponentIdOf(state.winnerId)].name} reduced to 0 HP.`;
      }
      if (rematchBtn) {
        if (isOnlineConnected()) {
          const mySide = net.localSide || "p1";
          rematchBtn.disabled = false;
          if (net.restartRequester && net.restartRequester !== mySide) {
            rematchBtn.textContent = "✓ Agree & Restart Match";
          } else if (net.restartRequester === mySide) {
            rematchBtn.textContent = "Waiting for Opponent… (Cancel)";
          } else {
            rematchBtn.textContent = "Request Rematch / Restart";
          }
        } else {
          rematchBtn.disabled = isGuest();
          rematchBtn.textContent = isGuest() ? "Waiting for Host…" : "Rematch";
        }
      }
      victoryOverlayEl.classList.add("open");
      victoryOverlayEl.setAttribute("aria-hidden", "false");
      if (isTutorialMode() && state.tutorial && state.winnerId === "p1" && !state.tutorial.rewardShown) {
        unlockPaletteSwap();
        state.tutorial.part = 22;
        state.tutorial.dismissed21 = false;
        state.tutorial.rewardShown = true;
        renderTutorialBanner();
      }
      syncTutorialBannerHost();
    } else {
      victoryOverlayEl.classList.remove("open");
      victoryOverlayEl.setAttribute("aria-hidden", "true");
    }

    if (isCardModalOpen()) renderCardModal();
    if (state.statsEditorUnitId) renderStatsModal();
    if (net.modalOpen) renderMpModal();

    // Space inspector (removed in v85; guard cleanly if absent)
    const inspCoordEl = document.getElementById("inspector-coord");
    const target = state.hoveredTile || state.inspectedTile;
    if (inspCoordEl && target) {
      const tType = tileAt(target.row, target.col);
      const occ = unitsAt(target.row, target.col);
      const stoneHere = objectAt(target.row, target.col);
      document.getElementById("inspector-coord").textContent = coordLabel(target.row, target.col);
      document.getElementById("inspector-type").textContent = TILE_META[tType].label;

      const reach = state.reachable.get(tileKey(target.row, target.col));
      const nearMags = findCardinalMagnets(target.row, target.col);
      const crumb = state.crumbleTimers.get(tileKey(target.row, target.col));
      const stoneIntang = Boolean(stoneHere && isObjectIntangible(stoneHere));
      const stoneSolid = Boolean(stoneHere && isObjectMassive(stoneHere));
      let costStr = "Out of Range";
      if (activeUnit.row === target.row && activeUnit.col === target.col) costStr = "Current Space";
      else if (stoneSolid) costStr = "MASSIVE (Impassable)";
      else if (reach) costStr = `${formatMp(reach.costHalf)} MP`;

      const occParts = [];
      if (occ.length > 0) occParts.push(occ.map((u) => u.name).join(" + "));
      if (stoneHere) occParts.push(`Tile Stone (${stoneHere.hp}/${stoneHere.maxHp} HP${stoneIntang ? " · INTANGIBLE" : ""})`);
      const occStr = occParts.length === 0 ? "Empty" : occParts.join(" + ");
      const pullNote = nearMags.length === 1
        ? ` · Pulls → ${coordLabel(nearMags[0].row, nearMags[0].col)}`
        : nearMags.length > 1
          ? ` · Pulls → ${nearMags.map((m) => coordLabel(m.row, m.col)).join("/")} (choose)`
          : "";
      const crumbNote = crumb ? ` · Crumbles in ${crumb.roundsLeft}R` : "";
      document.getElementById("inspector-sub").textContent = `${occStr} · ${costStr}${pullNote}${crumbNote}`;
      if (inspectorDescEl) {
        const tDesc = TILE_DESCRIPTIONS[tType] || "";
        const mimicLbl = stoneHere ? ((TILE_META[stoneHere.mimicTile || "concrete"] && TILE_META[stoneHere.mimicTile || "concrete"].label) || "Concrete Tile") : "";
        inspectorDescEl.textContent = stoneHere
          ? (stoneIntang
              ? `INTANGIBLE Structure (${stoneHere.hp}/${stoneHere.maxHp} HP · Mimics ${mimicLbl}) · Does not block movement, attacks, or LOS · Push/Pull with Solar Palm (0 DMG).`
              : `MASSIVE Cover (${stoneHere.hp}/${stoneHere.maxHp} HP · Mimics ${mimicLbl}) · Blocks movement & Line of Sight · Push/Pull with Solar Palm (0 DMG).`)
          : crumb
            ? `${tDesc} (Crumbles in ${crumb.roundsLeft} round${crumb.roundsLeft === 1 ? "" : "s"}!)`
            : tDesc;
      }

      const swEl = document.getElementById("inspector-swatch");
      const sctx = swEl.getContext("2d");
      sctx.imageSmoothingEnabled = false;
      sctx.clearRect(0, 0, swEl.width, swEl.height);
      sctx.drawImage(getTileSprite(tType, ZERO_IDX), 0, 0, swEl.width, swEl.height);
      if (stoneHere) {
        const pad = Math.round(swEl.width * 0.12);
        const faces = getTileStoneFaces(stoneHere.mimicTile || "concrete");
        const sImg = stoneHere.hp < stoneHere.maxHp * 0.5 ? faces.topDmg : faces.top;
        sctx.save();
        if (stoneIntang) sctx.globalAlpha = 0.48;
        sctx.drawImage(sImg, pad, pad, swEl.width - pad * 2, swEl.height - pad * 2);
        sctx.restore();
      }
      if (occ.length === 2) {
        sctx.drawImage(sprites.p1, 12, 12, 24, 24, -swEl.width * 0.14, 3, swEl.width * 0.72, swEl.height * 0.72);
        sctx.drawImage(sprites.p2, 12, 12, 24, 24, swEl.width * 0.42, 3, swEl.width * 0.72, swEl.height * 0.72);
        drawClashSparks(sctx, swEl.width * 0.5, swEl.height * 0.5, Math.max(1.5, swEl.width / 24), P1_PAL_KEY, P2_PAL_KEY, 0);
      } else if (occ.length === 1) {
        sctx.drawImage(occ[0].id === "p1" ? sprites.p1 : sprites.p2, 10, 10, 28, 28, 2, 2, swEl.width - 4, swEl.height - 4);
      }
    }

    broadcastNetState();
  }

  // ---------------------------------------------------------------------------
  // Cursor-following Entity stat tooltip
  // ---------------------------------------------------------------------------
  function statPipsHtml(val) {
    let out = '<span class="tt-pips">';
    for (let i = 1; i <= STAT_RANK_MAX; i++) out += `<span class="tt-pip${i <= val ? " on" : ""}"></span>`;
    return out + "</span>";
  }

  function updateEntityTooltip(entity, clientX, clientY) {
    if (!tooltipEl) return;
    if (!entity) { hideEntityTooltip(); return; }

    const hpPct = Math.max(0, Math.min(100, (entity.hp / entity.maxHp) * 100));
    const gainStr = formatMp(entityMpGainHalf(entity));
    const effMbl = effectiveStat(entity, "mbl");
    const effDef = effectiveDefenseBuff(entity);
    const badges = [];
    if (effDef > 0) {
      badges.push(entity.defenseBuffType === "temp_block"
        ? `<div class="tt-buff-badge">TEMP BLOCK: +${effDef} DEF (VANISHES ON MOVE/ATK)</div>`
        : entity.defenseBuffType === "siege_barrier"
          ? `<div class="tt-buff-badge tt-siege">SIEGE BARRIER: +${effDef} DEF (REFRESHES 25/t)</div>`
          : `<div class="tt-buff-badge">BARRIER: +${effDef} DEF</div>`);
    }
    if (entity.demonTime) badges.push(`<div class="tt-buff-badge tt-demon">DEMON TIME: FREE ULTRA INSTINCT DODGE</div>`);
    if (entity.siegeState === "setup") badges.push(`<div class="tt-buff-badge tt-siege">SIEGE MODE (SETUP): ACTIVATES NEXT TURN</div>`);
    if (entity.siegeState === "active") badges.push(`<div class="tt-buff-badge tt-siege">SIEGE MODE: ROOTED · +2px RANGE · 25 HP/t</div>`);
    if (entity.stunned) badges.push(`<div class="tt-buff-badge tt-stun">STUNNED: NEXT TURN SKIPPED</div>`);
    if (entity.hunted) badges.push(`<div class="tt-buff-badge tt-hunt">HUNTED${entity.huntedSource === "drone" ? " (DRONE LOCK)" : ""}: INCOMING SHOTS ARE SMART &amp; HOMING</div>`);
    if (entity.mblPenalty > 0) badges.push(`<div class="tt-buff-badge tt-slow">${(entity.mblPenaltySource || "OCEAN").toUpperCase()} SLOW: -1 MBL</div>`);
    if (isOnTileType(entity, "ice")) badges.push(`<div class="tt-buff-badge tt-slow">ICE TILE: SLIDE ON END TURN</div>`);
    if (isOnTileType(entity, "thin_ice")) badges.push(`<div class="tt-buff-badge tt-slow">THIN ICE: SLIDE ON END TURN</div>`);
    if (isOnTileType(entity, "lava")) badges.push(`<div class="tt-buff-badge tt-lava">LAVA TILE: 30 DMG ON TURN START</div>`);
    if (isOnTileType(entity, "void")) badges.push(`<div class="tt-buff-badge tt-void">VOID: MOVE/DL ONLY (${calcAbyssDamage(entity)} ABYSS)</div>`);
    if (isOnTileType(entity, "mist")) badges.push(`<div class="tt-buff-badge tt-fog">FOG SPACE: +2 DODGE PRB · ILLUSORY</div>`);
    const stoneUnderUnit = objectAt(entity.row, entity.col);
    if (stoneUnderUnit && isObjectIntangible(stoneUnderUnit)) {
      badges.push(`<div class="tt-buff-badge tt-fog">SHARING SPACE: INTANGIBLE TILE STONE (${stoneUnderUnit.hp}/${stoneUnderUnit.maxHp} HP)</div>`);
    }
    if (isOnTileType(entity, "metal")) badges.push(`<div class="tt-buff-badge tt-reinf">REINFORCED: +2 BLK PRB · +50 DEF</div>`);
    if (isOnTileType(entity, "training_mat")) badges.push(`<div class="tt-buff-badge tt-mat">TRAINING MAT: +2 CTR PRB · PRACTICE</div>`);
    const cls = getUnitClass(entity);
    const hideOppClass = isOnline() && !areOnlineClassesReady() && entity.id !== net.localSide;
    const roleText = hideOppClass ? `${entity.role} · ???` : `${entity.role} · ${cls.name}`;
    const capStr = formatMp(entityTurnMpCapHalf(entity));
    tooltipEl.className = "entity-tooltip visible" + (entity.id === "p2" ? " p2" : "");
    tooltipEl.setAttribute("aria-hidden", "false");
    tooltipEl.innerHTML = `
      <div class="tt-head">
        <span class="tt-name">${entity.name}</span>
        <span class="tt-role">${roleText}</span>
      </div>
      <div class="tt-hp-row">
        <span>HP</span>
        <strong>${entity.hp} / ${entity.maxHp}</strong>
      </div>
      <div class="tt-hp-bar"><div class="tt-hp-fill" style="width:${hpPct}%"></div></div>
      <div class="tt-mp-row">
        <span>MP: <strong>${formatMp(entity.mpHalf)} / 9</strong></span>
        <span>+${gainStr}/t · cap ${capStr}</span>
      </div>
      ${badges.join("")}
      <div class="tt-stats">
        <div class="tt-stat-row"><span class="tt-stat-lbl">STR</span>${statPipsHtml(entity.stats.tgh)}<span class="tt-stat-val">${entity.stats.tgh}/5</span></div>
        <div class="tt-stat-row"><span class="tt-stat-lbl">MBL</span>${statPipsHtml(effMbl)}<span class="tt-stat-val">${effMbl}/5</span></div>
        <div class="tt-stat-row"><span class="tt-stat-lbl">TAC</span>${statPipsHtml(entity.stats.tac)}<span class="tt-stat-val">${entity.stats.tac}/5</span></div>
      </div>
    `;

    const tw = tooltipEl.offsetWidth || 196;
    const th = tooltipEl.offsetHeight || 148;
    if (isMobileViewport()) {
      let left = Math.round((window.innerWidth - tw) * 0.5);
      let top = Math.max(12, Math.min(clientY - th - 16, window.innerHeight - th - 12));
      if (top < 12) top = Math.min(clientY + 18, window.innerHeight - th - 12);
      left = Math.max(10, Math.min(left, window.innerWidth - tw - 10));
      top = Math.max(10, Math.min(top, window.innerHeight - th - 10));
      tooltipEl.style.left = `${left}px`;
      tooltipEl.style.top = `${top}px`;
    } else {
      const screenRect = gameScreenEl.getBoundingClientRect();
      let left = clientX - screenRect.left + 16;
      let top = clientY - screenRect.top - 12;
      if (left + tw > screenRect.width - 10) left = clientX - screenRect.left - tw - 16;
      if (top + th > screenRect.height - 10) top = screenRect.height - th - 10;
      if (top < 10) top = 10;
      if (left < 10) left = 10;

      tooltipEl.style.left = `${left}px`;
      tooltipEl.style.top = `${top}px`;
    }
  }

  function hideEntityTooltip() {
    if (!tooltipEl) return;
    state.touchEntityTooltipId = null;
    tooltipEl.classList.remove("visible");
    tooltipEl.setAttribute("aria-hidden", "true");
  }

  function clearMobileInspectTimers() {
    mobileInspectTimers.forEach((id) => clearTimeout(id));
    mobileInspectTimers = [];
  }

  function getTileScreenCenter(row, col) {
    const rect = canvas.getBoundingClientRect();
    if (state.viewMode !== "2d") {
      const panWx = (state.camCol - (GRID_SIZE - 1) / 2) * CELL;
      const panWy = (state.camRow - (GRID_SIZE - 1) / 2) * CELL;
      const proj = lastProj3D || makeProjector3D(state.viewMode, state.projMode, rect.width, rect.height, panWx, panWy);
      const p = proj.project(tileWx(col), tileWy(row), tileHeight3D(tileAt(row, col)) + 0.5);
      return { x: rect.left + p.x, y: rect.top + p.y };
    }
    const panPxX = (state.camCol - 2) * CELL;
    const panPxY = (state.camRow - 2) * CELL;
    const cx = ORIGIN_X + col * CELL + CELL / 2 - panPxX;
    const cy = ORIGIN_Y + row * CELL + CELL / 2 - panPxY;
    return {
      x: rect.left + (cx / LOGICAL_W) * rect.width,
      y: rect.top + (cy / LOGICAL_H) * rect.height
    };
  }

  function positionSpaceReadoutPopup() {
    if (!mobileSpacePopupEl) return;
    mobileSpacePopupEl.style.top = "8px";
    mobileSpacePopupEl.style.bottom = "auto";
    if (isMobileViewport()) {
      mobileSpacePopupEl.style.left = "50%";
    } else {
      const cRect = canvas.getBoundingClientRect();
      const centerX = cRect.width > 0 ? Math.round(cRect.left + cRect.width * 0.5) : Math.round(window.innerWidth * 0.5);
      const halfW = Math.min(205, window.innerWidth * 0.5 - 12);
      const clampedX = Math.max(halfW + 10, Math.min(window.innerWidth - halfW - 10, centerX));
      mobileSpacePopupEl.style.left = `${clampedX}px`;
    }
    mobileSpacePopupEl.style.transform = "translateX(-50%)";
  }

  function renderMobileInspectLine(row, col, animateExtend = false) {
    if (!mobileInspectSvgEl || !mobileSpacePopupEl || !state.mobileSpacePopup) return;
    positionSpaceReadoutPopup();
    const tilePt = getTileScreenCenter(row, col);
    const popRect = mobileSpacePopupEl.getBoundingClientRect();
    if (popRect.width <= 0 || popRect.height <= 0) return;

    const sx = Math.round(tilePt.x * 10) / 10;
    const sy = Math.round(tilePt.y * 10) / 10;
    const ex = Math.round(Math.max(popRect.left + 22, Math.min(popRect.right - 22, sx)) * 10) / 10;
    const ey = Math.round(popRect.bottom * 10) / 10;

    // Clean upward scanner beam (straight vertical if aligned, crisp circuit-trace elbow if offset)
    let pathD = `M ${sx} ${sy} L ${ex} ${ey}`;
    if (Math.abs(ex - sx) > 4 && sy > ey + 24) {
      const bendY = Math.round((ey + Math.max(14, (sy - ey) * 0.25)) * 10) / 10;
      pathD = `M ${sx} ${sy} L ${sx} ${bendY} L ${ex} ${ey}`;
    }

    mobileInspectSvgEl.innerHTML = `
      <circle cx="${sx}" cy="${sy}" r="8" fill="rgba(74, 222, 128, 0.16)" stroke="#4ade80" stroke-width="1.5" />
      <circle cx="${sx}" cy="${sy}" r="3.2" fill="#86efac" />
      <path class="msp-line-glow" d="${pathD}" fill="none" stroke="rgba(34, 197, 94, 0.34)" stroke-width="5.5" stroke-linecap="round" stroke-linejoin="round" />
      <path class="msp-line-core" d="${pathD}" fill="none" stroke="#4ade80" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" />
      <circle class="msp-line-plug" cx="${ex}" cy="${ey}" r="3.2" fill="#4ade80" />
    `;
    mobileInspectSvgEl.classList.add("visible");
    mobileInspectSvgEl.setAttribute("aria-hidden", "false");

    if (animateExtend && state.animate) {
      const core = mobileInspectSvgEl.querySelector(".msp-line-core");
      const glow = mobileInspectSvgEl.querySelector(".msp-line-glow");
      const plug = mobileInspectSvgEl.querySelector(".msp-line-plug");
      if (core && glow && typeof core.getTotalLength === "function") {
        const len = Math.max(1, core.getTotalLength());
        [core, glow].forEach((el) => {
          el.style.strokeDasharray = `${len}`;
          el.style.strokeDashoffset = `${len}`;
          el.style.transition = "none";
        });
        if (plug) {
          plug.style.opacity = "0";
          plug.style.transition = "opacity 120ms ease-out 360ms";
        }
        // Trigger layout so CSS transition animates smoothly from tile upward to popup
        core.getBoundingClientRect();
        [core, glow].forEach((el) => {
          el.style.transition = "stroke-dashoffset 420ms cubic-bezier(0.22, 1, 0.36, 1)";
          el.style.strokeDashoffset = "0";
        });
        if (plug) plug.style.opacity = "1";
      }
    }
  }

  function hideMobileSpacePopup(clearPendingMove = false) {
    mobileInspectSeq++;
    clearMobileInspectTimers();
    state.mobileSpacePopup = null;
    if (clearPendingMove) {
      state.touchPendingMove = null;
      state.hoveredTile = null;
    }
    if (mobileInspectSvgEl) {
      mobileInspectSvgEl.classList.remove("visible");
      mobileInspectSvgEl.setAttribute("aria-hidden", "true");
      mobileInspectSvgEl.innerHTML = "";
    }
    if (!mobileSpacePopupEl) return;
    mobileSpacePopupEl.classList.remove("visible");
    mobileSpacePopupEl.setAttribute("aria-hidden", "true");
    mobileSpacePopupEl.innerHTML = "";
  }

  function buildMobileSpaceReadoutHtml(row, col) {
    if (isMenuMode()) {
      const hm = getHubModeAt(row, col);
      const tType = tileAt(row, col);
      const tMeta = TILE_META[tType] || TILE_META.concrete;
      if (!hm) {
        return `
          <button type="button" id="btn-close-space-popup" class="msp-close" aria-label="Close space readout">✕</button>
          <div class="msp-head msp-reveal">
            <div class="msp-title-row">
              <span class="msp-title">${tMeta.label}</span>
              <span class="msp-coord">${coordLabel(row, col)}</span>
            </div>
            <div class="msp-tile-desc">There's nothing hidden here. Stop looking...</div>
          </div>
        `;
      }
      const lockedMode = isHubModeLocked(hm);
      const moveActionLabel = lockedMode
        ? "🔒 Visit How to Play (C2) first to unlock"
        : `▶ Move to ${hm.coord} (${hm.title})`;
      return `
        <button type="button" id="btn-close-space-popup" class="msp-close" aria-label="Close space readout">✕</button>
        <div class="msp-head msp-reveal">
          <div class="msp-title-row">
            <span class="msp-title">${hm.title}</span>
            <span class="msp-coord">${hm.coord} · ${tMeta.label}</span>
          </div>
          <div class="msp-tile-desc">${hm.desc}</div>
        </div>
        <div class="msp-reveal">
          ${lockedMode ? `<div class="msp-badges"><span class="msp-badge warn">LOCKED — Visit How to Play (C2) at least once to unlock!</span></div>` : ""}
          <button type="button" id="btn-hub-move-here" class="msp-hub-cta" data-row="${row}" data-col="${col}"${lockedMode ? " disabled" : ""}>${moveActionLabel}</button>
        </div>
      `;
    }
    const k = tileKey(row, col);
    const tType = tileAt(row, col);
    const tMeta = TILE_META[tType] || TILE_META.concrete;
    const tDesc = TILE_DESCRIPTIONS[tType] || "";
    const crEntry = state.crumbleTimers.get(k);
    const reachEntry = state.reachable.get(k);
    const isMovePreview = Boolean(state.touchPendingMove && state.touchPendingMove.row === row && state.touchPendingMove.col === col && reachEntry);

    const objsHere = state.objects.filter((o) => o.row === row && o.col === col);
    const charsHere = unitsAt(row, col);

    const sections = [];
    if (crEntry) {
      sections.push(`<div class="msp-badges msp-reveal"><span class="msp-badge ${crEntry.roundsLeft === 1 ? "danger" : "warn"}">CRUMBLING: Collapses in ${crEntry.roundsLeft} round${crEntry.roundsLeft === 1 ? "" : "s"}</span></div>`);
    }

    objsHere.forEach((obj) => {
      if (isPhantasmObject(obj)) {
        const spec = PHANTASM_CATALOG[obj.phantasmType] || PHANTASM_CATALOG.night_watcher;
        const hpPct = Math.max(0, Math.min(100, (obj.hp / Math.max(1, obj.maxHp)) * 100));
        const pBadges = [];
        if (obj.gravCharging) pBadges.push(`<span class="msp-badge danger">DEFENSIVE MODE: ABOUT TO ERUPT!</span>`);
        if (obj.defenseBuff > 0) pBadges.push(`<span class="msp-badge warn">BARRIER: ${obj.defenseBuff} HP</span>`);
        if (obj.hunted) pBadges.push(`<span class="msp-badge danger">HUNTED: Incoming SHOTs are SMART &amp; HOMING</span>`);
        sections.push(`
          <div class="msp-card phantasm msp-reveal">
            <div class="msp-card-top">
              <span class="msp-card-name">${obj.name}</span>
              <span class="msp-card-sub">Phantasm</span>
            </div>
            <div class="msp-bar-row"><span>HP</span><strong>${obj.hp} / ${obj.maxHp}</strong></div>
            <div class="msp-hp-bar"><div class="msp-hp-fill" style="width:${hpPct}%"></div></div>
            ${pBadges.length ? `<div class="msp-badges">${pBadges.join("")}</div>` : ""}
            <div class="msp-phantasm-lore">
              <div class="msp-phantasm-desc">${spec.description}</div>
              <div class="msp-phantasm-advice">${spec.huntingAdvice}</div>
            </div>
          </div>
        `);
        return;
      }
      if (isScoutDroneObject(obj)) {
        const owner = state.units[obj.ownerId];
        const ownerMbl = owner ? effectiveStat(owner, "mbl") : 3;
        const hpPct = Math.max(0, Math.min(100, (obj.hp / Math.max(1, obj.maxHp)) * 100));
        const dBadges = [];
        if (obj.airborne) {
          dBadges.push(`<span class="msp-badge fog">AIRBORNE · SHOT-Only · Ignores Tiles · Shots are SMART</span>`);
          dBadges.push(`<span class="msp-badge">Full-Field Lock Target · Auto-Dodge MBL ${ownerMbl}</span>`);
        } else {
          dBadges.push(`<span class="msp-badge warn">LOW HOVER · Can Take Cover &amp; Tile Effects · Melee Targetable</span>`);
          dBadges.push(`<span class="msp-badge">3px Scan Radius · Auto-Dodge MBL ${ownerMbl}${tType === "mist" ? " (+2 Fog!)" : ""}</span>`);
        }
        const lockedEntity = obj.lockedTargetId ? getCombatUnitById(obj.lockedTargetId) : null;
        if (lockedEntity && lockedEntity.hunted && lockedEntity.huntedSource === "drone") {
          dBadges.push(`<span class="msp-badge danger">LOCKED ON: ${lockedEntity.name} (HUNT)</span>`);
        }
        sections.push(`
          <div class="msp-card ${obj.ownerId || "p1"} msp-reveal">
            <div class="msp-card-top">
              <span class="msp-card-name">${obj.name || "Scout Drone"}</span>
              <span class="msp-card-sub">${obj.airborne ? "AIRBORNE DRONE" : "LOW-HOVER DRONE"}</span>
            </div>
            <div class="msp-bar-row"><span>HP</span><strong>${obj.hp} / ${obj.maxHp}</strong></div>
            <div class="msp-hp-bar"><div class="msp-hp-fill" style="width:${hpPct}%"></div></div>
            <div class="msp-badges">${dBadges.join("")}</div>
          </div>
        `);
        return;
      }
      const intang = isObjectIntangible(obj);
      const hpPct = Math.max(0, Math.min(100, (obj.hp / Math.max(1, obj.maxHp)) * 100));
      const mimicLbl = (TILE_META[obj.mimicTile || "concrete"] && TILE_META[obj.mimicTile || "concrete"].label) || "Concrete Tile";
      const objBadges = [];
      objBadges.push(intang
        ? `<span class="msp-badge fog">INTANGIBLE (Fog Space)</span>`
        : `<span class="msp-badge warn">MASSIVE · Blocks Move &amp; LOS</span>`);
      if (obj.reinforcedBonus) objBadges.push(`<span class="msp-badge warn">+100 Reinforced HP</span>`);
      objBadges.push(`<span class="msp-badge">Mimics ${mimicLbl}</span>`);
      sections.push(`
        <div class="msp-card stone${intang ? " intangible" : ""} msp-reveal">
          <div class="msp-card-top">
            <span class="msp-card-name">${obj.name || "Tile Stone"}</span>
            <span class="msp-card-sub">Structure</span>
          </div>
          <div class="msp-bar-row"><span>HP</span><strong>${obj.hp} / ${obj.maxHp}</strong></div>
          <div class="msp-hp-bar"><div class="msp-hp-fill" style="width:${hpPct}%"></div></div>
          <div class="msp-badges">${objBadges.join("")}</div>
        </div>
      `);
    });

    charsHere.forEach((u) => {
      const cls = getUnitClass(u);
      const hideOppClass = isOnline() && !areOnlineClassesReady() && u.id !== net.localSide;
      const roleText = hideOppClass ? `${u.role} · ???` : `${u.role} · ${cls.name}`;
      const hpPct = Math.max(0, Math.min(100, (u.hp / Math.max(1, u.maxHp)) * 100));
      const effMbl = effectiveStat(u, "mbl");
      const effDef = effectiveDefenseBuff(u);
      const uBadges = [];
      if (effDef > 0) {
        uBadges.push(u.defenseBuffType === "temp_block"
          ? `<span class="msp-badge warn">TEMP BLOCK: +${effDef} DEF (vanishes on move/atk)</span>`
          : u.defenseBuffType === "siege_barrier"
            ? `<span class="msp-badge heavy">SIEGE BARRIER: +${effDef} DEF (refreshes 25/t)</span>`
            : `<span class="msp-badge">BARRIER: +${effDef} DEF</span>`);
      }
      if (u.demonTime) uBadges.push(`<span class="msp-badge danger">DEMON TIME: Free Ultra Instinct DODGE</span>`);
      if (u.siegeState === "setup") uBadges.push(`<span class="msp-badge heavy">SIEGE MODE (Setup): Activates Next Turn</span>`);
      if (u.siegeState === "active") uBadges.push(`<span class="msp-badge heavy">SIEGE MODE: ROOTED · +2px Range · 25 HP/t</span>`);
      if (u.stunned) uBadges.push(`<span class="msp-badge danger">STUNNED: Next Turn Skipped</span>`);
      if (u.hunted) uBadges.push(`<span class="msp-badge danger">HUNTED${u.huntedSource === "drone" ? " (Drone Lock)" : ""}: Incoming SHOTs are SMART &amp; HOMING</span>`);
      if (u.mblPenalty > 0) uBadges.push(`<span class="msp-badge fog">${(u.mblPenaltySource || "OCEAN").toUpperCase()} SLOW: -1 MBL</span>`);
      if (!hideOppClass && isEntityHeavy(u)) uBadges.push(`<span class="msp-badge heavy">HEAVY · Stops Pushed Stones</span>`);
      sections.push(`
        <div class="msp-card ${u.id} msp-reveal">
          <div class="msp-card-top">
            <span class="msp-card-name">${u.name}</span>
            <span class="msp-card-sub">${roleText}</span>
          </div>
          <div class="msp-bar-row"><span>HP</span><strong>${u.hp} / ${u.maxHp}</strong></div>
          <div class="msp-hp-bar"><div class="msp-hp-fill" style="width:${hpPct}%"></div></div>
          <div class="msp-stat-line">
            <span>MP ${formatMp(u.mpHalf)}/9 (+${formatMp(entityMpGainHalf(u))}/t)</span>
            <span>STR ${u.stats.tgh} · MBL ${effMbl} · TAC ${u.stats.tac}</span>
          </div>
          ${uBadges.length ? `<div class="msp-badges">${uBadges.join("")}</div>` : ""}
        </div>
      `);
    });

    return `
      <button type="button" id="btn-close-space-popup" class="msp-close" aria-label="Close space readout">✕</button>
      <div class="msp-head msp-reveal">
        <div class="msp-title-row">
          <span class="msp-title">${tMeta.label}</span>
          <span class="msp-coord">${coordLabel(row, col)}</span>
          ${isMovePreview ? `<span class="msp-move-pill">${lastPointerType === "touch" ? "Tap" : "Click"} again to move (${formatMp(reachEntry.costHalf)} MP)</span>` : ""}
        </div>
        ${tDesc ? `<div class="msp-tile-desc">${tDesc}</div>` : ""}
      </div>
      ${sections.join("")}
    `;
  }

  function wireMobileSpacePopupClose() {
    const closeBtn = mobileSpacePopupEl && mobileSpacePopupEl.querySelector("#btn-close-space-popup");
    if (closeBtn) {
      closeBtn.addEventListener("click", (ev) => {
        ev.stopPropagation();
        hideMobileSpacePopup(true);
        syncUI();
      });
    }
    const hubMoveBtn = mobileSpacePopupEl && mobileSpacePopupEl.querySelector("#btn-hub-move-here");
    if (hubMoveBtn && !hubMoveBtn.disabled) {
      hubMoveBtn.addEventListener("click", (ev) => {
        ev.stopPropagation();
        const r = Number(hubMoveBtn.dataset.row);
        const c = Number(hubMoveBtn.dataset.col);
        hideMobileSpacePopup(true);
        if (state.units.p1.row === r && state.units.p1.col === c) {
          const hm = getHubModeAt(r, c);
          if (hm) openModeConfirmModal(hm.key);
        } else {
          moveActiveUnitTo(r, c);
        }
      });
    }
  }

  function showMobileSpacePopup(row, col) {
    if (!mobileSpacePopupEl) return;
    hideEntityTooltip();
    hideCursorTooltip();
    clearMobileInspectTimers();
    const mySeq = ++mobileInspectSeq;
    state.mobileSpacePopup = { row, col };

    // Always dock at the top of the screen (centered over the battlefield on PC, viewport on mobile)
    positionSpaceReadoutPopup();
    mobileSpacePopupEl.classList.add("visible");
    mobileSpacePopupEl.setAttribute("aria-hidden", "false");

    const fullHtml = buildMobileSpaceReadoutHtml(row, col);

    if (!state.animate) {
      mobileSpacePopupEl.innerHTML = fullHtml;
      wireMobileSpacePopupClose();
      renderMobileInspectLine(row, col, false);
      return;
    }

    // Phase 1 (~2.0s): Green line extends upward from tile + green "Inspecting tile space..." scanner prompt
    const scanMsg = "Inspecting tile space...";
    mobileSpacePopupEl.innerHTML = `
      <button type="button" id="btn-close-space-popup" class="msp-close" aria-label="Close space readout">✕</button>
      <div class="msp-scanning">&gt; <span id="msp-scan-text"></span><span class="msp-caret"></span></div>
    `;
    wireMobileSpacePopupClose();
    renderMobileInspectLine(row, col, true);

    let scanIdx = 0;
    function stepScanText() {
      if (mySeq !== mobileInspectSeq) return;
      const scanEl = document.getElementById("msp-scan-text");
      if (!scanEl) return;
      scanIdx = Math.min(scanMsg.length, scanIdx + 1);
      scanEl.textContent = scanMsg.slice(0, scanIdx);
      if (scanIdx < scanMsg.length) {
        mobileInspectTimers.push(setTimeout(stepScanText, 45));
      } else {
        mobileInspectTimers.push(setTimeout(startReadoutTypewriter, 920));
      }
    }

    // Phase 2: Stream the full readout info in real-time like a cyber-terminal readout
    function startReadoutTypewriter() {
      if (mySeq !== mobileInspectSeq) return;
      mobileSpacePopupEl.innerHTML = fullHtml;
      wireMobileSpacePopupClose();

      const revealBlocks = Array.from(mobileSpacePopupEl.querySelectorAll(".msp-reveal"));
      const items = [];
      revealBlocks.forEach((blk, bIdx) => {
        if (bIdx > 0) blk.classList.add("msp-typing-hidden");
        const walker = document.createTreeWalker(blk, NodeFilter.SHOW_TEXT);
        let n;
        while ((n = walker.nextNode())) {
          if (n.nodeValue && n.nodeValue.trim().length > 0) {
            items.push({ node: n, full: n.nodeValue, blk });
            n.nodeValue = "";
          }
        }
      });

      renderMobileInspectLine(row, col, false);

      let itemIdx = 0;
      let charIdx = 0;
      function stepType() {
        if (mySeq !== mobileInspectSeq) return;
        if (itemIdx >= items.length) {
          revealBlocks.forEach((b) => b.classList.remove("msp-typing-hidden"));
          renderMobileInspectLine(row, col, false);
          return;
        }
        const cur = items[itemIdx];
        if (cur.blk.classList.contains("msp-typing-hidden")) {
          cur.blk.classList.remove("msp-typing-hidden");
          renderMobileInspectLine(row, col, false);
        }
        // Fast, punchy real-time typing (scales slightly for long descriptions so it feels snappy)
        const stepSize = cur.full.length > 60 ? 6 : 3;
        charIdx = Math.min(cur.full.length, charIdx + stepSize);
        cur.node.nodeValue = cur.full.slice(0, charIdx);
        if (charIdx >= cur.full.length) {
          itemIdx++;
          charIdx = 0;
          renderMobileInspectLine(row, col, false);
        }
        mobileInspectTimers.push(setTimeout(stepType, 14));
      }

      stepType();
    }

    stepScanText();
  }

  // ---------------------------------------------------------------------------
  // Cursor-following Card Inspection & Empty-Hand tooltip
  // ---------------------------------------------------------------------------
  function positionCursorTooltip(clientX, clientY) {
    if (!cursorTooltipEl) return;
    const tw = cursorTooltipEl.offsetWidth || 200;
    const th = cursorTooltipEl.offsetHeight || 60;
    if (isMobileViewport()) {
      let left = Math.round((window.innerWidth - tw) * 0.5);
      let top = Math.max(12, Math.min(clientY - th - 14, window.innerHeight - th - 12));
      if (top < 12) top = Math.min(clientY + 16, window.innerHeight - th - 12);
      left = Math.max(10, Math.min(left, window.innerWidth - tw - 10));
      top = Math.max(10, Math.min(top, window.innerHeight - th - 10));
      cursorTooltipEl.style.left = `${left}px`;
      cursorTooltipEl.style.top = `${top}px`;
      return;
    }
    const screenRect = gameScreenEl.getBoundingClientRect();
    let left = clientX - screenRect.left + 14;
    let top = clientY - screenRect.top - 10;
    if (left + tw > screenRect.width - 10) left = clientX - screenRect.left - tw - 14;
    if (top + th > screenRect.height - 10) top = screenRect.height - th - 10;
    if (top < 10) top = 10;
    if (left < 10) left = 10;
    cursorTooltipEl.style.left = `${left}px`;
    cursorTooltipEl.style.top = `${top}px`;
  }

  function showCursorNote(text, clientX, clientY, autoHideMs = 0) {
    if (!cursorTooltipEl) return;
    if (touchNoteTimer) { clearTimeout(touchNoteTimer); touchNoteTimer = null; }
    cursorTooltipEl.className = "cursor-tooltip simple-note visible";
    cursorTooltipEl.setAttribute("aria-hidden", "false");
    cursorTooltipEl.textContent = text;
    positionCursorTooltip(clientX, clientY);
    if (autoHideMs > 0) {
      touchNoteTimer = setTimeout(() => {
        touchNoteTimer = null;
        hideCursorTooltip();
      }, autoHideMs);
    }
  }

  function showCardTooltip(cardId, user, hintText, clientX, clientY) {
    if (!cursorTooltipEl) return;
    const info = buildCardInfoParts(cardId, user);
    if (!info) return;
    const powerHtml = `<div class="ctt-power${info.powerCls ? " " + info.powerCls : ""}">${info.powerText}</div>`;

    cursorTooltipEl.className = "cursor-tooltip visible";
    cursorTooltipEl.setAttribute("aria-hidden", "false");
    cursorTooltipEl.innerHTML = `
      ${cardTagsHtml(info.card)}
      <div class="ctt-name">${info.card.name}</div>
      ${powerHtml}
      <div class="ctt-desc">${info.descHtml}</div>
      <div class="ctt-hint">${hintText}</div>
    `;
    positionCursorTooltip(clientX, clientY);
  }

  function showTileTooltip(tileKeyName, fallbackLabel, clientX, clientY, extraTitle = "", extraDesc = "") {
    if (!cursorTooltipEl) return;
    const baseTitle = (TILE_META[tileKeyName] && TILE_META[tileKeyName].label) || fallbackLabel;
    const title = extraTitle ? `${baseTitle} · ${extraTitle}` : baseTitle;
    const desc = extraDesc || TILE_DESCRIPTIONS[tileKeyName] || "To be announced.";
    cursorTooltipEl.className = "cursor-tooltip tile-tip visible";
    cursorTooltipEl.setAttribute("aria-hidden", "false");
    cursorTooltipEl.innerHTML = `
      <div class="ctt-tile-name">${title}</div>
      <div class="ctt-tile-desc">${desc}</div>
    `;
    positionCursorTooltip(clientX, clientY);
  }

  function showCustomTileTooltip(title, desc, clientX, clientY) {
    if (!cursorTooltipEl) return;
    cursorTooltipEl.className = "cursor-tooltip tile-tip visible";
    cursorTooltipEl.setAttribute("aria-hidden", "false");
    cursorTooltipEl.innerHTML = `
      <div class="ctt-tile-name">${title}</div>
      <div class="ctt-tile-desc">${desc}</div>
    `;
    positionCursorTooltip(clientX, clientY);
  }

  function hideCursorTooltip() {
    if (!cursorTooltipEl) return;
    cursorTooltipEl.classList.remove("visible");
    cursorTooltipEl.setAttribute("aria-hidden", "true");
  }

  // ---------------------------------------------------------------------------
  // Event listeners
  // ---------------------------------------------------------------------------
  window.addEventListener("pointerdown", (e) => {
    lastPointerType = e.pointerType || "mouse";
    if (lastPointerType === "mouse") {
      if (state.touchEntityTooltipId) hideEntityTooltip();
    } else {
      // Dismiss touch-toggled entity tooltip if tapping outside player cards and board
      if (state.touchEntityTooltipId && !e.target.closest("#card-p1, #card-p2, #battlefield-canvas")) {
        hideEntityTooltip();
      }
    }
  }, { passive: true });

  canvas.addEventListener("pointerdown", (e) => {
    lastPointerType = e.pointerType || "mouse";
    if (!state.mapEditorOpen || isAnyModalOpen() || state.busy || state.pendingAttack) return;
    const hit = hitTestTile(e.clientX, e.clientY);
    if (!hit) return;
    state.isPainting = true;
    paintTileAt(hit.row, hit.col);
    if (e.pointerType === "touch") e.preventDefault();
  });

  canvas.addEventListener("pointermove", (e) => {
    if (!state.mapEditorOpen || !state.isPainting || isAnyModalOpen() || state.busy || state.pendingAttack) return;
    const hit = hitTestTile(e.clientX, e.clientY);
    if (!hit) return;
    hideEntityTooltip();
    hideCursorTooltip();
    paintTileAt(hit.row, hit.col);
    if (e.pointerType === "touch") e.preventDefault();
  });

  window.addEventListener("pointerup", () => {
    state.isPainting = false;
  });

  window.addEventListener("pointercancel", () => {
    state.isPainting = false;
  });

  canvas.addEventListener("mousemove", (e) => {
    if (lastPointerType === "touch") return;
    const palmPick = isPalmStoneBoardPickActive();
    if (isAnyModalOpen() || state.winnerId || (state.pendingAttack && !palmPick)) {
      hideEntityTooltip();
      hideCursorTooltip();
      return;
    }
    const hit = hitTestTile(e.clientX, e.clientY);
    const prevKey = state.hoveredTile ? tileKey(state.hoveredTile.row, state.hoveredTile.col) : null;
    const nextKey = hit ? tileKey(hit.row, hit.col) : null;
    state.hoveredTile = hit;
    hideEntityTooltip();
    hideCursorTooltip();

    if (state.mapEditorOpen && state.isPainting && hit) {
      paintTileAt(hit.row, hit.col);
      return;
    }

    if (prevKey !== nextKey) {
      if (hit) state.inspectedTile = hit;
      syncUI();
    }
  });

  canvas.addEventListener("mouseleave", () => {
    if (lastPointerType === "touch") return;
    state.hoveredTile = null;
    state.isPainting = false;
    hideEntityTooltip();
    hideCursorTooltip();
    syncUI();
  });

  canvas.addEventListener("click", (e) => {
    if (isAnyModalOpen() || state.busy) return;
    if (isPalmStoneBoardPickActive()) {
      const hit = hitTestTile(e.clientX, e.clientY);
      handlePalmStoneBoardClick(hit);
      return;
    }
    if (state.pendingAttack) return;
    const isTouch = lastPointerType === "touch";
    const { bx, by, sx, sy } = canvasToBoardXY(e.clientX, e.clientY);
    const hit = hitTestTile(e.clientX, e.clientY);
    if (state.pushChoice) {
      if (!hit || !canControlSide(state.pushChoice.pusherId)) return;
      executeSolarPalmPush(hit.row, hit.col);
      return;
    }
    if (state.magnetChoice) {
      if (!hit || !canControlSide(state.magnetChoice.unitId)) return;
      const chosen = state.magnetChoice.options.find((m) => m.row === hit.row && m.col === hit.col);
      if (!chosen) return;
      if (isGuest()) {
        sendGuestAction("MAGNET_CHOICE", { row: chosen.row, col: chosen.col });
        return;
      }
      const { unitId, onComplete } = state.magnetChoice;
      state.magnetChoice = null;
      state.touchPendingMove = null;
      pullUnitIntoMagnet(unitId, chosen, onComplete);
      return;
    }
    if (state.objectPusherOpen) {
      handleObjectPusherClick(hit);
      return;
    }
    if (state.objectPlacerOpen) {
      handleObjectPlacerClick(hit);
      return;
    }
    if (state.spawnEditMode !== null) {
      handleSpawnEditClick(hit);
      return;
    }
    if (state.mapEditorOpen) return; // handled by pointerdown/drag
    if (state.winnerId) return;
    if (state.attackTargetSelect) {
      handleAttackTargetSelectClick(hit);
      return;
    }
    if (state.tileStonePlaceActive) {
      state.touchPendingMove = null;
      if (hit) executeTileStonePlace(hit.row, hit.col);
      else {
        state.tileStonePlaceActive = false;
        state.tileStonePlaceSrc = null;
        refreshReachable();
        syncUI();
      }
      return;
    }
    if (state.dronePlaceActive) {
      state.touchPendingMove = null;
      if (hit) executeScoutDronePlace(hit.row, hit.col);
      else {
        state.dronePlaceActive = false;
        state.dronePlaceSrc = null;
        refreshReachable();
        syncUI();
      }
      return;
    }
    if (state.droneRepositionActive) {
      state.touchPendingMove = null;
      if (hit) executeDroneReposition(hit.row, hit.col);
      else {
        state.droneRepositionActive = false;
        refreshReachable();
        syncUI();
      }
      return;
    }
    if (state.quickStepActive) {
      state.touchPendingMove = null;
      if (hit) executeQuickStepMove(hit.row, hit.col);
      else {
        state.quickStepActive = false;
        state.quickStepHandIndex = null;
        state.quickStepCommandId = null;
        state.quickStepDeckIndex = null;
        state.quickStepQuickDrawHandIndex = null;
        state.quickStepQuickDrawCommandId = null;
        state.quickStepRecallInfo = null;
        refreshReachable();
        syncUI();
      }
      return;
    }
    if (!hit) {
      hideMobileSpacePopup(true);
      hideEntityTooltip();
      syncUI();
      return;
    }
    if (!tutCanInspectBoard()) {
      return;
    }
    // Unlocked Tutorial AI Reward: clicking your fighter in the center of the Main Menu Hub cycles color palettes!
    if (isMenuMode() && hasUnlockedPaletteSwap() && hit.row === state.units.p1.row && hit.col === state.units.p1.col) {
      hideMobileSpacePopup(true);
      cyclePlayerPalette();
      return;
    }
    state.inspectedTile = hit;
    const isReachable = tutCanMove() && state.reachable.has(tileKey(hit.row, hit.col));
    if (isReachable) {
      hideEntityTooltip();
      const pm = state.touchPendingMove;
      if (pm && pm.row === hit.row && pm.col === hit.col) {
        hideMobileSpacePopup(true);
        moveActiveUnitTo(hit.row, hit.col);
      } else {
        state.touchPendingMove = { row: hit.row, col: hit.col };
        state.hoveredTile = { row: hit.row, col: hit.col };
        showMobileSpacePopup(hit.row, hit.col);
        syncUI();
      }
      return;
    }
    state.touchPendingMove = null;
    const curPop = state.mobileSpacePopup;
    if (curPop && curPop.row === hit.row && curPop.col === hit.col) {
      hideMobileSpacePopup(false);
    } else {
      showMobileSpacePopup(hit.row, hit.col);
    }
    syncUI();
  });

  // Hover (desktop) or tap (mobile/touch) Player 1 / Player 2 HUD cards to view Entity Stat Tooltip
  ["p1", "p2"].forEach((uid) => {
    const cardEl = document.getElementById(`card-${uid}`);
    if (!cardEl) return;
    cardEl.addEventListener("mouseenter", (e) => {
      if (lastPointerType === "touch") return;
      if (uid === "p2" && isPveMode()) return;
      hideCursorTooltip();
      updateEntityTooltip(state.units[uid], e.clientX, e.clientY);
    });
    cardEl.addEventListener("mousemove", (e) => {
      if (lastPointerType === "touch") return;
      if (uid === "p2" && isPveMode()) return;
      updateEntityTooltip(state.units[uid], e.clientX, e.clientY);
    });
    cardEl.addEventListener("mouseleave", () => {
      if (lastPointerType === "touch") return;
      hideEntityTooltip();
    });
    cardEl.addEventListener("click", (e) => {
      if (lastPointerType !== "touch" && !isMobileViewport()) return;
      if (uid === "p2" && isPveMode()) return;
      hideMobileSpacePopup(false);
      if (state.touchEntityTooltipId === uid) {
        hideEntityTooltip();
      } else {
        state.touchEntityTooltipId = uid;
        const r = cardEl.getBoundingClientRect();
        updateEntityTooltip(state.units[uid], r.left + r.width * 0.5, r.top);
      }
    });
  });

  // Slide-out Display Options Drawer over Player Console
  const displayDrawerEl = document.getElementById("display-drawer");
  const btnDisplayOptionsEl = document.getElementById("btn-display-options");
  const btnCloseDisplayEl = document.getElementById("btn-close-display");
  const setDisplayDrawerOpen = (open) => {
    if (!displayDrawerEl || !btnDisplayOptionsEl) return;
    displayDrawerEl.classList.toggle("open", !!open);
    displayDrawerEl.setAttribute("aria-hidden", open ? "false" : "true");
    btnDisplayOptionsEl.classList.toggle("open", !!open);
    btnDisplayOptionsEl.setAttribute("aria-expanded", open ? "true" : "false");
    if (open) {
      hideEntityTooltip();
      hideMobileSpacePopup(false);
    }
  };
  if (btnDisplayOptionsEl) {
    btnDisplayOptionsEl.addEventListener("click", () => {
      const isOpen = displayDrawerEl && displayDrawerEl.classList.contains("open");
      setDisplayDrawerOpen(!isOpen);
    });
  }
  if (btnCloseDisplayEl) {
    btnCloseDisplayEl.addEventListener("click", () => setDisplayDrawerOpen(false));
  }

  // Mobile Admin Console toggle: replaces Player Console while open (hidden on desktop > 900px)
  if (adminConsoleEl && mobileAdminToggleEl) {
    const syncMobileAdminSwap = (collapsed) => {
      if (!collapsed) hideMobileSpacePopup(false);
      if (gameScreenEl) gameScreenEl.classList.toggle("mobile-admin-open", isMobileViewport() && !collapsed);
      mobileAdminToggleEl.textContent = collapsed ? "Show ▾" : "Player Console ▴";
      mobileAdminToggleEl.setAttribute("aria-expanded", collapsed ? "false" : "true");
    };
    const toggleMobileAdmin = () => {
      if (!isMobileViewport()) return;
      const collapsed = adminConsoleEl.classList.toggle("mobile-collapsed");
      if (!collapsed) {
        setDisplayDrawerOpen(false);
        hideEntityTooltip();
      }
      syncMobileAdminSwap(collapsed);
      resizeBattlefieldCanvas();
      resizeMatrix();
    };
    mobileAdminToggleEl.addEventListener("click", (e) => {
      e.stopPropagation();
      toggleMobileAdmin();
    });
    const adminHeaderEl = document.getElementById("admin-header");
    if (adminHeaderEl) {
      adminHeaderEl.addEventListener("click", toggleMobileAdmin);
    }
    window.addEventListener("resize", () => {
      if (!isMobileViewport() && gameScreenEl) {
        gameScreenEl.classList.remove("mobile-admin-open");
      } else if (isMobileViewport() && gameScreenEl) {
        gameScreenEl.classList.toggle("mobile-admin-open", !adminConsoleEl.classList.contains("mobile-collapsed"));
      }
    });
  }

  const btnSkipPushEl = document.getElementById("btn-skip-push");
  if (btnSkipPushEl) btnSkipPushEl.addEventListener("click", () => {
    if (isPalmStoneBoardPickActive()) { cancelPalmStoneBoardPick(); return; }
    if (state.attackTargetSelect) { cancelAttackTargetSelect(); return; }
    if (state.dronePlaceActive || state.droneRepositionActive) {
      state.dronePlaceActive = false;
      state.dronePlaceSrc = null;
      state.droneRepositionActive = false;
      refreshReachable();
      syncUI();
      return;
    }
    skipSolarPalmPush();
  });

  document.getElementById("btn-map-editor").addEventListener("click", toggleMapEditor);
  const btnObjectPlacerEl = document.getElementById("btn-object-placer");
  if (btnObjectPlacerEl) btnObjectPlacerEl.addEventListener("click", toggleObjectPlacer);
  document.getElementById("btn-move-spawn").addEventListener("click", toggleMoveSpawn);
  const btnObjectPusherEl = document.getElementById("btn-object-pusher");
  if (btnObjectPusherEl) btnObjectPusherEl.addEventListener("click", toggleObjectPusher);
  const entityPlacerSelectEl = document.getElementById("entity-placer-select");
  if (entityPlacerSelectEl) {
    entityPlacerSelectEl.addEventListener("change", () => {
      const val = entityPlacerSelectEl.value;
      if (val === "p1" || val === "p2" || (isPhantasmCatalogId(val) && isPveMode())) {
        state.spawnEditUnitId = val;
        syncUI();
      }
    });
  }
  if (btnPveModeEl) {
    btnPveModeEl.addEventListener("click", togglePveMode);
  }

  document.getElementById("btn-deck").addEventListener("click", () => {
    if (!tutCanClickDeck()) return;
    if (state.modalMode === "deck") {
      if (tutCanCloseCardModal()) closeCardModal();
    } else {
      openCardModal("deck");
    }
  });

  const btnHandEl = document.getElementById("btn-hand");
  btnHandEl.addEventListener("click", (e) => {
    if (!areOnlineClassesReady() || !tutCanClickActions()) return;
    const vu = state.units[isOnline() ? net.localSide : state.activeSide];
    if (isMyTurn() && isOnTileType(vu, "void")) {
      if (lastPointerType === "touch" || isMobileViewport()) {
        const r = btnHandEl.getBoundingClientRect();
        showCursorNote("Void Space: only moving & downloading allowed!", r.left + r.width * 0.5, r.top, 2200);
      }
      return;
    }
    if (state.modalMode === "hand") closeCardModal(); else openCardModal("hand");
  });
  const onHandHover = (e) => {
    if (lastPointerType === "touch") return;
    if (!areOnlineClassesReady()) {
      showCursorNote("Both players must select a Class before battle!", e.clientX, e.clientY);
      return;
    }
    const vu = state.units[isOnline() ? net.localSide : state.activeSide];
    if (isMyTurn() && isOnTileType(vu, "void")) {
      showCursorNote("Void Space: only moving & downloading allowed!", e.clientX, e.clientY);
    } else {
      hideCursorTooltip();
    }
  };
  btnHandEl.addEventListener("mouseenter", onHandHover);
  btnHandEl.addEventListener("mousemove", onHandHover);
  btnHandEl.addEventListener("mouseleave", hideCursorTooltip);

  document.getElementById("btn-discard").addEventListener("click", () => {
    if (!tutCanClickDiscard()) return;
    if (state.modalMode === "discard") closeCardModal(); else openCardModal("discard");
  });

  document.getElementById("btn-close-deck").addEventListener("click", () => {
    if (!tutCanCloseCardModal()) return;
    closeCardModal();
  });
  deckOverlayEl.addEventListener("click", (e) => {
    if (e.target === deckOverlayEl && tutCanCloseCardModal()) closeCardModal();
  });

  document.getElementById("btn-stats-p1").addEventListener("click", () => {
    if (state.statsEditorUnitId === "p1") closeStatsModal(); else openStatsModal("p1");
  });
  document.getElementById("btn-stats-p2").addEventListener("click", () => {
    if (state.statsEditorUnitId === "p2") closeStatsModal(); else openStatsModal("p2");
  });
  document.getElementById("btn-close-stats").addEventListener("click", closeStatsModal);
  statsOverlayEl.addEventListener("click", (e) => {
    if (e.target === statsOverlayEl) closeStatsModal();
  });
  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      if (net.chatOpen) closeChatModal();
      else if (displayDrawerEl && displayDrawerEl.classList.contains("open")) setDisplayDrawerOpen(false);
      else if (net.modalOpen) closeMpModal();
      else if (state.statsEditorUnitId) closeStatsModal();
      else if (state.modalMode === "action_confirm") { state.actionConfirm = null; state.modalMode = "hand"; renderCardModal(); }
      else if (isCardModalOpen()) { if (tutCanCloseCardModal()) closeCardModal(); }
      else if (state.tileStonePlaceActive) { state.tileStonePlaceActive = false; state.tileStonePlaceSrc = null; refreshReachable(); syncUI(); }
      else if (state.dronePlaceActive || state.droneRepositionActive) { state.dronePlaceActive = false; state.dronePlaceSrc = null; state.droneRepositionActive = false; refreshReachable(); syncUI(); }
      else if (state.objectPusherOpen && state.objectPusherTarget) { state.objectPusherTarget = null; state.objectPusherChoices = null; syncUI(); }
      else if (isAdminBoardMode()) { exitAdminBoardModes(); refreshReachable(); syncUI(); }
    }
  });

  const btnEndEl = document.getElementById("btn-end-turn");
  btnEndEl.addEventListener("click", () => {
    if (!isMyTurn() || !areOnlineClassesReady() || !tutCanClickEndTurn()) return;
    if (isTutorialMode() && tutPart() === 5) {
      // Trick step! Clicking End Turn pulls up Part 6 instead of ending the turn
      state.tutorial.part = 6;
      renderTutorialBanner();
      syncUI();
      return;
    }
    const au = state.units[state.activeSide];
    if (!state.busy && !state.winnerId && !state.pendingAttack && mustDownloadToEndTurn(au)) {
      if (lastPointerType === "touch" || isMobileViewport()) {
        const r = btnEndEl.getBoundingClientRect();
        showCursorNote("Select a card to download from Deck first!", r.left + r.width * 0.5, r.top, 2200);
      }
      return;
    }
    endActiveTurn(false);
  });
  const onEndHover = (e) => {
    if (lastPointerType === "touch" || !isMyTurn()) return;
    const au = state.units[state.activeSide];
    if (!state.busy && !state.winnerId && !state.pendingAttack && mustDownloadToEndTurn(au)) {
      showCursorNote("Select a card to download from Deck first!", e.clientX, e.clientY);
    } else {
      hideCursorTooltip();
    }
  };
  btnEndEl.addEventListener("mouseenter", onEndHover);
  btnEndEl.addEventListener("mousemove", onEndHover);
  btnEndEl.addEventListener("mouseleave", hideCursorTooltip);
  document.getElementById("btn-reset").addEventListener("click", () => {
    if (canUseAdminTools()) resetBattlefield();
  });
  document.getElementById("btn-rematch").addEventListener("click", () => {
    if (isOnlineConnected()) {
      const mySide = net.localSide || "p1";
      if (net.restartRequester === mySide) {
        respondToRestart("cancel");
      } else if (net.restartRequester && net.restartRequester !== mySide) {
        respondToRestart("accept");
      } else {
        requestMatchRestart();
      }
      return;
    }
    if (isGuest()) return;
    if (isHost()) {
      net.matchStarted = false;
      net.classReady = { p1: false, p2: false };
      net.playerClasses = { p1: null, p2: null };
      resetBattlefield();
      openClassModal(null);
      broadcastNetState(true);
    } else {
      resetBattlefield();
    }
  });

  if (btnRestartMatchEl) {
    btnRestartMatchEl.addEventListener("click", () => {
      if (!isOnlineConnected()) return;
      const mySide = net.localSide || "p1";
      if (net.restartRequester === mySide) {
        net.restartModalDismissed = false;
        syncRestartModal();
      } else if (net.restartRequester && net.restartRequester !== mySide) {
        net.restartModalDismissed = false;
        syncRestartModal();
      } else {
        requestMatchRestart();
      }
    });
  }

  // ---------------------------------------------------------------------------
  // Online Multiplayer Engine (PeerJS / WebRTC — Host-Authoritative Sync)
  // ---------------------------------------------------------------------------
  function generateRoomCode() {
    const digits = String(1000 + Math.floor(Math.random() * 9000));
    return `HOPE-${digits}`;
  }

  function normalizeRoomCode(raw) {
    const cleaned = String(raw || "").trim().toUpperCase().replace(/[^A-Z0-9-]/g, "");
    if (!cleaned) return "";
    if (/^\d{4}$/.test(cleaned)) return `HOPE-${cleaned}`;
    return cleaned;
  }

  function getInviteUrl(code) {
    try {
      const url = new URL(window.location.href);
      url.searchParams.set("room", code);
      return url.toString();
    } catch (_) {
      return `?room=${encodeURIComponent(code)}`;
    }
  }

  function serializeUnitForGuest(u, maskPrivate) {
    const hideClassStats = maskPrivate && !areOnlineClassesReady();
    return {
      id: u.id,
      name: u.name,
      role: u.role,
      classId: hideClassStats ? "memory" : (u.classId || "memory"),
      deckId: hideClassStats ? "standard" : (u.deckId || getStarterDeckIdForClass(u.classId || "memory")),
      row: u.row,
      col: u.col,
      hp: hideClassStats ? 800 : u.hp,
      maxHp: hideClassStats ? 800 : u.maxHp,
      mpHalf: u.mpHalf,
      stats: hideClassStats ? { tgh: 3, mbl: 3, tac: 3 } : { ...u.stats },
      defenseBuff: u.defenseBuff,
      defenseBuffType: u.defenseBuffType || null,
      demonTime: !!u.demonTime,
      siegeState: u.siegeState || null,
      stunned: !!u.stunned,
      hunted: !!u.hunted,
      huntedBy: u.huntedBy || null,
      huntedAppliedTurn: u.huntedAppliedTurn || 0,
      huntedSource: u.huntedSource || null,
      mblPenalty: u.mblPenalty,
      mblPenaltySource: u.mblPenaltySource,
      mblSlowPending: u.mblSlowPending,
      mblSlowSource: u.mblSlowSource,
      lastMoveDir: u.lastMoveDir ? { ...u.lastMoveDir } : null,
      dlBudget: u.dlBudget,
      dlCarryHalf: u.dlCarryHalf,
      turnStartDlCarryHalf: u.turnStartDlCarryHalf,
      usedCommands: maskPrivate ? {} : { ...(u.usedCommands || {}) },
      discard: [...u.discard],
      deck: maskPrivate ? [] : [...u.deck],
      hand: maskPrivate ? [] : u.hand.map((e) => (typeof e === "string" ? e : { ...e })),
      stagedDownloads: maskPrivate ? [] : [...u.stagedDownloads],
      downloading: maskPrivate ? [] : [...u.downloading],
      deckCount: u.deck.length,
      handCount: u.hand.length
    };
  }

  function buildSyncSnapshot() {
    if (state.hitFx && !state.hitFx._id) {
      state.hitFx._id = ++state.fxSeq;
    }
    const classesRevealed = areOnlineClassesReady();
    return {
      battlefieldName: state.battlefieldName,
      gridSize: GRID_SIZE,
      grid: state.grid.map((r) => [...r]),
      baseGrid: state.baseGrid.map((r) => [...r]),
      baseObjects: state.baseObjects.map((o) => ({ ...o })),
      spawns: {
        p1: { ...state.spawns.p1 },
        p2: { ...state.spawns.p2 }
      },
      customStats: {
        p1: { ...state.customStats.p1 },
        p2: { ...state.customStats.p2 }
      },
      roundCount: state.roundCount,
      turnNumber: state.turnNumber,
      activeSide: state.activeSide,
      winnerId: state.winnerId,
      hasAttackedThisTurn: state.hasAttackedThisTurn,
      hasBracedThisTurn: state.hasBracedThisTurn,
      mpSpentThisTurnHalf: state.mpSpentThisTurnHalf,
      matchStarted: net.matchStarted,
      firstTurnSide: net.firstTurnSide,
      classReady: { p1: !!net.classReady.p1, p2: !!net.classReady.p2 },
      playerClasses: { p1: classesRevealed ? net.playerClasses.p1 : null, p2: net.playerClasses.p2 },
      restartRequester: net.restartRequester || null,
      restartSeq: net.restartSeq || 0,
      crumbleTimers: Array.from(state.crumbleTimers.values()).map((c) => ({ ...c })),
      objects: state.objects.map((o) => ({ ...o })),
      magnetChoice: state.magnetChoice
        ? { unitId: state.magnetChoice.unitId, options: state.magnetChoice.options.map((m) => ({ row: m.row, col: m.col })) }
        : null,
      pushChoice: state.pushChoice
        ? { pushKind: state.pushChoice.pushKind || "unit", pusherId: state.pushChoice.pusherId, targetId: state.pushChoice.targetId || null, stoneId: state.pushChoice.stoneId || null, forced: !!state.pushChoice.forced, cardName: state.pushChoice.cardName || "Solar Palm", followIntoTile: state.pushChoice.followIntoTile ? { ...state.pushChoice.followIntoTile } : null, options: state.pushChoice.options.map((m) => ({ row: m.row, col: m.col })) }
        : null,
      shotBeam: state.shotBeam
        ? { _id: state.shotBeam._id, fromRow: state.shotBeam.fromRow, fromCol: state.shotBeam.fromCol, toRow: state.shotBeam.toRow, toCol: state.shotBeam.toCol, color: state.shotBeam.color, maxFrames: state.shotBeam.maxFrames }
        : null,
      pendingAttack: state.pendingAttack
        ? {
            attackerId: state.pendingAttack.attackerId,
            defenderId: state.pendingAttack.defenderId,
            atkCardId: state.pendingAttack.atkCardId,
            isShot: !!state.pendingAttack.isShot,
            isLunge: !!state.pendingAttack.isLunge,
            isStoneSlam: !!state.pendingAttack.isStoneSlam,
            slamDmg: Number.isFinite(state.pendingAttack.slamDmg) ? state.pendingAttack.slamDmg : null,
            slamStoneId: state.pendingAttack.slamStoneId || null,
            slamImpactRow: Number.isFinite(state.pendingAttack.slamImpactRow) ? state.pendingAttack.slamImpactRow : null,
            slamImpactCol: Number.isFinite(state.pendingAttack.slamImpactCol) ? state.pendingAttack.slamImpactCol : null,
            slamDisplaceTo: state.pendingAttack.slamDisplaceTo ? { ...state.pendingAttack.slamDisplaceTo } : null,
            slamFollowIntoTile: state.pendingAttack.slamFollowIntoTile ? { ...state.pendingAttack.slamFollowIntoTile } : null,
            lungedFrom: state.pendingAttack.lungedFrom ? { ...state.pendingAttack.lungedFrom } : null,
            lungePath: Array.isArray(state.pendingAttack.lungePath) ? state.pendingAttack.lungePath.map((p) => ({ row: p.row, col: p.col })) : null,
            pulledFrom: state.pendingAttack.pulledFrom ? { ...state.pendingAttack.pulledFrom } : null,
            teleportedFrom: state.pendingAttack.teleportedFrom ? { ...state.pendingAttack.teleportedFrom } : null,
            phase: state.pendingAttack.phase === "clash" ? "clash" : "choose",
            defCardId: state.pendingAttack.defCardId || null,
            clash: state.pendingAttack.clash ? JSON.parse(JSON.stringify(state.pendingAttack.clash)) : null
          }
        : null,
      hitFx: state.hitFx
        ? { _id: state.hitFx._id, row: state.hitFx.row, col: state.hitFx.col, text: state.hitFx.text, fxType: state.hitFx.fxType, maxFrames: state.hitFx.maxFrames }
        : null,
      log: state.log.slice(0, 36).map((e) => formatLogEntryForViewer(e, "p2")),
      units: {
        p1: serializeUnitForGuest(state.units.p1, true),
        p2: serializeUnitForGuest(state.units.p2, false)
      }
    };
  }

  function broadcastNetState(force = false) {
    if (!isHost() || net.status !== "connected" || !net.conn || !net.conn.open || net.suppressBroadcast) return;
    const snapshot = buildSyncSnapshot();
    const sig = JSON.stringify(snapshot);
    if (!force && sig === net.lastSentSig) return;
    net.lastSentSig = sig;
    try {
      net.conn.send({ type: "SYNC", snapshot });
    } catch (_) {}
  }

  function applySyncSnapshot(snap) {
    if (!isGuest() || !snap) return;
    const prevP1 = { row: state.units.p1.row, col: state.units.p1.col };
    const prevP2 = { row: state.units.p2.row, col: state.units.p2.col };

    net.suppressBroadcast = true;
    const incomingSize = VALID_GRID_SIZES.includes(Number(snap.gridSize))
      ? Number(snap.gridSize)
      : (Array.isArray(snap.grid) && VALID_GRID_SIZES.includes(snap.grid.length) ? snap.grid.length : 5);
    const sizeChanged = incomingSize !== GRID_SIZE;
    if (sizeChanged) {
      GRID_SIZE = incomingSize;
      lastProj3D = null;
      state.hoveredTile = null;
      state.touchPendingMove = null;
      hideMobileSpacePopup(false);
      getBoardFrameSprite(GRID_SIZE);
    }
    state.battlefieldName = snap.battlefieldName || state.battlefieldName;
    state.grid = snap.grid.map((r) => [...r]);
    state.baseGrid = snap.baseGrid.map((r) => [...r]);
    state.baseObjects = Array.isArray(snap.baseObjects) ? snap.baseObjects.map((o) => ({ ...o })) : [];
    state.spawns = { p1: { ...snap.spawns.p1 }, p2: { ...snap.spawns.p2 } };
    state.customStats = { p1: { ...snap.customStats.p1 }, p2: { ...snap.customStats.p2 } };
    state.roundCount = snap.roundCount;
    state.turnNumber = snap.turnNumber;
    state.activeSide = snap.activeSide;
    state.winnerId = snap.winnerId;
    state.hasAttackedThisTurn = snap.hasAttackedThisTurn;
    state.hasBracedThisTurn = !!snap.hasBracedThisTurn;
    state.mpSpentThisTurnHalf = snap.mpSpentThisTurnHalf || 0;
    state.busy = false;
    net.matchStarted = !!snap.matchStarted;
    net.firstTurnSide = snap.firstTurnSide || "p1";
    const wasP2ClassReady = !!net.classReady.p2;
    const prevRestartReq = net.restartRequester;
    net.restartRequester = (snap.restartRequester === "p1" || snap.restartRequester === "p2") ? snap.restartRequester : null;
    if (net.restartRequester !== prevRestartReq) {
      net.restartModalDismissed = false;
    }
    const incomingRestartSeq = Number(snap.restartSeq) || 0;
    const isFreshMutualRestart = incomingRestartSeq > net.lastAppliedRestartSeq;
    if (isFreshMutualRestart) {
      net.lastAppliedRestartSeq = incomingRestartSeq;
    }
    if (snap.classReady) {
      net.classReady = { p1: !!snap.classReady.p1, p2: !!snap.classReady.p2 };
    }
    if (snap.playerClasses) {
      net.playerClasses = {
        p1: snap.playerClasses.p1 || null,
        p2: snap.playerClasses.p2 || net.playerClasses.p2 || null
      };
    }
    if (snap.units && snap.units.p1 && snap.units.p1.name) net.playerNames.p1 = snap.units.p1.name;
    if (snap.units && snap.units.p2 && snap.units.p2.name) net.playerNames.p2 = snap.units.p2.name;

    state.crumbleTimers.clear();
    (snap.crumbleTimers || []).forEach((c) => {
      state.crumbleTimers.set(tileKey(c.row, c.col), { ...c });
    });
    state.objects = Array.isArray(snap.objects) ? snap.objects.map((o) => ({ ...o })) : [];

    ["p1", "p2"].forEach((uid) => {
      const su = snap.units[uid];
      state.units[uid] = {
        ...state.units[uid],
        ...su,
        classId: su.classId || "memory",
        stats: { ...su.stats },
        usedCommands: (su.usedCommands && !Array.isArray(su.usedCommands)) ? { ...su.usedCommands } : {},
        deck: [...su.deck],
        hand: su.hand.map((e) => (typeof e === "string" ? e : { ...e })),
        discard: [...su.discard],
        stagedDownloads: [...su.stagedDownloads],
        downloading: [...su.downloading],
        lastMoveDir: su.lastMoveDir ? { ...su.lastMoveDir } : null
      };
    });

    // Smooth visual glide on Guest when either unit moves on Host
    if (prevP1.row !== state.units.p1.row || prevP1.col !== state.units.p1.col) {
      net.guestGlide.p1 = { fromRow: prevP1.row, fromCol: prevP1.col, toRow: state.units.p1.row, toCol: state.units.p1.col, t: 0 };
    }
    if (prevP2.row !== state.units.p2.row || prevP2.col !== state.units.p2.col) {
      net.guestGlide.p2 = { fromRow: prevP2.row, fromCol: prevP2.col, toRow: state.units.p2.row, toCol: state.units.p2.col, t: 0 };
    }

    state.magnetChoice = snap.magnetChoice
      ? { unitId: snap.magnetChoice.unitId, options: snap.magnetChoice.options, onComplete: null }
      : null;

    state.pushChoice = snap.pushChoice
      ? { pushKind: snap.pushChoice.pushKind || "unit", pusherId: snap.pushChoice.pusherId, targetId: snap.pushChoice.targetId || null, stoneId: snap.pushChoice.stoneId || null, forced: !!snap.pushChoice.forced, cardName: snap.pushChoice.cardName || "Solar Palm", followIntoTile: snap.pushChoice.followIntoTile ? { ...snap.pushChoice.followIntoTile } : null, options: snap.pushChoice.options }
      : null;

    if (snap.shotBeam && snap.shotBeam._id && snap.shotBeam._id !== net.lastAppliedShotId) {
      net.lastAppliedShotId = snap.shotBeam._id;
      state.shotBeam = {
        _id: snap.shotBeam._id,
        fromRow: snap.shotBeam.fromRow,
        fromCol: snap.shotBeam.fromCol,
        toRow: snap.shotBeam.toRow,
        toCol: snap.shotBeam.toCol,
        color: snap.shotBeam.color,
        framesLeft: snap.shotBeam.maxFrames,
        maxFrames: snap.shotBeam.maxFrames
      };
    }

    if (snap.hitFx && snap.hitFx._id && snap.hitFx._id !== net.lastAppliedFxId) {
      net.lastAppliedFxId = snap.hitFx._id;
      state.hitFx = {
        row: snap.hitFx.row,
        col: snap.hitFx.col,
        text: snap.hitFx.text,
        fxType: snap.hitFx.fxType,
        framesLeft: snap.hitFx.maxFrames,
        maxFrames: snap.hitFx.maxFrames
      };
    }

    state.log = Array.isArray(snap.log) ? [...snap.log] : [];
    renderLog();

    if (snap.pendingAttack) {
      const hadLocalSubMenu = state.pendingAttack &&
        (state.pendingAttack.phase === "quick_draw_choose" || state.pendingAttack.phase === "recall_choose" || state.pendingAttack.phase === "palm_stone_choose") &&
        snap.pendingAttack.phase === "choose" &&
        state.pendingAttack.atkCardId === snap.pendingAttack.atkCardId;
      if (!hadLocalSubMenu) {
        state.pendingAttack = snap.pendingAttack;
        if (state.pendingAttack.phase !== "clash") net.lastRenderedClashId = 0;
        renderPendingAttackModal();
      }
    } else if (state.pendingAttack) {
      state.pendingAttack = null;
      net.lastRenderedClashId = 0;
      reactOverlayEl.classList.remove("open");
      reactOverlayEl.setAttribute("aria-hidden", "true");
    }

    if (state.activeSide !== "p2") {
      state.quickStepActive = false;
      state.touchPendingMove = null;
    }

    refreshReachable();
    if (sizeChanged) {
      const focusUnit = state.units[state.activeSide] || state.units.p2;
      state.inspectedTile = { row: focusUnit.row, col: focusUnit.col };
      centerCameraOnTile(focusUnit.row, focusUnit.col, true);
    } else {
      clampCamTarget();
    }
    syncUI();
    net.suppressBroadcast = false;
    // If both players agreed to a mutual restart (or Host reset/rematched), close overlays & re-prompt Guest to choose a class!
    if (isFreshMutualRestart) {
      if (isCardModalOpen()) closeCardModal();
      if (net.modalOpen) closeMpModal();
      if (net.chatOpen) closeChatModal();
      if (reactOverlayEl) { reactOverlayEl.classList.remove("open"); reactOverlayEl.setAttribute("aria-hidden", "true"); }
      if (!net.namePromptOpen) openClassModal(null);
    } else if (wasP2ClassReady && !net.classReady.p2 && !net.namePromptOpen && !net.classPromptOpen) {
      openClassModal(null);
    }
  }

  // ---------------------------------------------------------------------------
  // Mutual Online Match Restart (Request / Agree / Decline / Cancel)
  // ---------------------------------------------------------------------------
  function executeMutualOnlineRestart() {
    if (!isHost()) return;
    net.restartRequester = null;
    net.restartModalDismissed = false;
    net.restartSeq = (net.restartSeq || 0) + 1;
    net.matchStarted = false;
    net.classReady = { p1: false, p2: false };
    net.playerClasses = { p1: null, p2: null };
    if (isCardModalOpen()) closeCardModal();
    if (state.statsEditorUnitId) closeStatsModal();
    if (net.modalOpen) closeMpModal();
    if (net.chatOpen) closeChatModal();
    if (state.pendingAttack) closeReactionOverlay();
    exitAdminBoardModes();
    resetBattlefield();
    pushLog("[Online] Both players agreed to restart! Battlefield reset — choose your classes!");
    pushSystemChat("Match restarted by mutual agreement! Both players, choose your classes.");
    syncRestartModal();
    openClassModal(null);
    broadcastNetState(true);
  }

  function handleHostRestartMessage(fromSide, decision) {
    if (!isHost()) return;
    const senderName = (state.units[fromSide] && state.units[fromSide].name) || (fromSide === "p1" ? "Player 1" : "Player 2");
    if (decision === "request") {
      if (net.restartRequester && net.restartRequester !== fromSide) {
        // Both sides requested simultaneously -> mutual agreement!
        executeMutualOnlineRestart();
        return;
      }
      if (net.restartRequester === fromSide) return;
      net.restartRequester = fromSide;
      net.restartModalDismissed = false;
      pushLog(`[Online] ${senderName} requested a match restart (waiting for opponent to agree).`);
      pushSystemChat(`${senderName} requested a match restart.`);
      syncUI();
      broadcastNetState(true);
      return;
    }
    if (decision === "accept") {
      if (net.restartRequester && net.restartRequester !== fromSide) {
        executeMutualOnlineRestart();
      }
      return;
    }
    if (decision === "decline") {
      if (net.restartRequester && net.restartRequester !== fromSide) {
        net.restartRequester = null;
        net.restartModalDismissed = false;
        pushLog(`[Online] ${senderName} declined the restart request — battle continues!`);
        pushSystemChat(`${senderName} declined the restart request.`);
        syncUI();
        broadcastNetState(true);
      }
      return;
    }
    if (decision === "cancel") {
      if (net.restartRequester === fromSide) {
        net.restartRequester = null;
        net.restartModalDismissed = false;
        pushLog(`[Online] ${senderName} cancelled the restart request.`);
        pushSystemChat(`${senderName} cancelled the restart request.`);
        syncUI();
        broadcastNetState(true);
      }
    }
  }

  function requestMatchRestart() {
    if (!isOnlineConnected()) return;
    net.restartModalDismissed = false;
    if (net.modalOpen) closeMpModal();
    if (isHost()) {
      handleHostRestartMessage("p1", "request");
    } else if (isGuest() && net.conn && net.conn.open) {
      net.restartRequester = "p2";
      try { net.conn.send({ type: "RESTART_CTRL", decision: "request" }); } catch (_) {}
      syncUI();
    }
  }

  function respondToRestart(decision) {
    if (!isOnlineConnected()) return;
    if (isHost()) {
      handleHostRestartMessage("p1", decision);
    } else if (isGuest() && net.conn && net.conn.open) {
      if (decision === "decline" || decision === "cancel") {
        net.restartRequester = null;
        net.restartModalDismissed = false;
      }
      try { net.conn.send({ type: "RESTART_CTRL", decision }); } catch (_) {}
      syncUI();
    }
  }

  function syncRestartModal() {
    if (!restartOverlayEl) return;
    const mySide = net.localSide || "p1";
    const req = net.restartRequester;
    const shouldShow = Boolean(isOnlineConnected() && req && !net.restartModalDismissed && !net.namePromptOpen);
    if (!shouldShow) {
      restartOverlayEl.classList.remove("open");
      restartOverlayEl.setAttribute("aria-hidden", "true");
      return;
    }

    const isMine = req === mySide;
    const oppSide = opponentIdOf(mySide);
    const oppName = (state.units[oppSide] && state.units[oppSide].name) || (oppSide === "p1" ? "Player 1" : "Player 2");
    const titleEl = document.getElementById("restart-modal-title");
    const subEl = document.getElementById("restart-modal-sub");
    const bodyEl = document.getElementById("restart-modal-body");
    if (!bodyEl) return;
    bodyEl.innerHTML = "";

    const box = document.createElement("div");
    box.className = "restart-prompt-box";
    if (isMine) {
      if (titleEl) titleEl.textContent = "Restart Requested";
      if (subEl) subEl.textContent = `Waiting for ${oppName} to respond…`;
      box.innerHTML = `
        <div class="restart-prompt-headline">Waiting for ${oppName} to agree…</div>
        <div class="restart-prompt-desc">Once both players agree, the battlefield will reset to the beginning and you will both re-choose your classes.</div>
      `;
      const row = document.createElement("div");
      row.className = "mp-row";
      const hideBtn = document.createElement("button");
      hideBtn.type = "button";
      hideBtn.className = "mp-btn";
      hideBtn.style.flex = "1";
      hideBtn.textContent = "Hide (Keep Waiting)";
      hideBtn.addEventListener("click", () => {
        net.restartModalDismissed = true;
        syncRestartModal();
      });
      const cancelBtn = document.createElement("button");
      cancelBtn.type = "button";
      cancelBtn.id = "btn-restart-cancel";
      cancelBtn.className = "mp-btn danger";
      cancelBtn.textContent = "Cancel Request";
      cancelBtn.addEventListener("click", () => respondToRestart("cancel"));
      row.appendChild(hideBtn);
      row.appendChild(cancelBtn);
      box.appendChild(row);
    } else {
      if (titleEl) titleEl.textContent = "Restart Requested!";
      if (subEl) subEl.textContent = `${oppName} wants to start a fresh battle`;
      box.innerHTML = `
        <div class="restart-prompt-headline">${oppName} requested a match restart!</div>
        <div class="restart-prompt-desc">If you agree, the battlefield will reset to the beginning and both players will re-choose their classes.</div>
      `;
      const row = document.createElement("div");
      row.className = "mp-row";
      const agreeBtn = document.createElement("button");
      agreeBtn.type = "button";
      agreeBtn.id = "btn-restart-agree";
      agreeBtn.className = "mp-btn primary";
      agreeBtn.style.flex = "1";
      agreeBtn.textContent = "✓ Agree & Restart";
      agreeBtn.addEventListener("click", () => respondToRestart("accept"));
      const declineBtn = document.createElement("button");
      declineBtn.type = "button";
      declineBtn.id = "btn-restart-decline";
      declineBtn.className = "mp-btn danger";
      declineBtn.textContent = "✕ Decline";
      declineBtn.addEventListener("click", () => respondToRestart("decline"));
      row.appendChild(agreeBtn);
      row.appendChild(declineBtn);
      box.appendChild(row);
    }

    bodyEl.appendChild(box);
    restartOverlayEl.classList.add("open");
    restartOverlayEl.setAttribute("aria-hidden", "false");
  }

  function sendGuestAction(action, payload) {
    if (!isGuest() || net.status !== "connected" || !net.conn || !net.conn.open) return;
    try {
      net.conn.send({ type: "ACTION", action, payload: payload || {} });
    } catch (_) {}
  }

  function handleGuestAction(msg) {
    if (!isHost() || !msg || msg.type !== "ACTION") return;
    const { action, payload } = msg;
    const p = payload || {};

    // Reaction, Push Choice & Magnet Choice actions can happen outside P2's main turn!
    if (action === "PUSH_CHOICE") {
      if (state.pushChoice && state.pushChoice.pusherId === "p2") {
        net.actingAsSide = "p2";
        try { executeSolarPalmPush(p.row, p.col); } finally { net.actingAsSide = null; }
      }
      return;
    }
    if (action === "PUSH_SKIP") {
      if (state.pushChoice && state.pushChoice.pusherId === "p2") {
        net.actingAsSide = "p2";
        try { skipSolarPalmPush(); } finally { net.actingAsSide = null; }
      }
      return;
    }
    if (action === "REACT_SKIP") {
      if (state.pendingAttack && state.pendingAttack.defenderId === "p2") {
        const attacker = state.units[state.pendingAttack.attackerId];
        const defender = state.units[state.pendingAttack.defenderId];
        const atkCard = BATTLE_CARDS[state.pendingAttack.atkCardId];
        const isShot = !!state.pendingAttack.isShot;
        const isLunge = !!state.pendingAttack.isLunge;
        const fromSiege = !!state.pendingAttack.fromSiege;
        const teleportedFrom = state.pendingAttack.teleportedFrom ? { ...state.pendingAttack.teleportedFrom } : null;
        closeReactionOverlay();
        applyDamageHit(attacker, defender, atkCard, "attack", isShot, { isLunge, teleportedFrom, fromSiege });
      }
      return;
    }
    if (action === "REACT_START") {
      if (state.pendingAttack && state.pendingAttack.defenderId === "p2") {
        net.actingAsSide = "p2";
        try {
          startReactionClash(p.defCardId, p.defHandIndex, p.specialInfo || null);
        } finally {
          net.actingAsSide = null;
        }
      }
      return;
    }
    if (action === "REACT_DODGE_DIR") {
      if (state.pendingAttack && state.pendingAttack.defenderId === "p2") {
        net.actingAsSide = "p2";
        try {
          resolveReactionDodgeStep(p.row, p.col);
        } finally {
          net.actingAsSide = null;
        }
      }
      return;
    }
    if (action === "REACT_CONTINUE") {
      if (state.pendingAttack && state.pendingAttack.clash) {
        resolveReactionContinue(!!p.returnToPulled);
      }
      return;
    }
    if (action === "MAGNET_CHOICE") {
      if (state.magnetChoice && state.magnetChoice.unitId === "p2") {
        const chosen = state.magnetChoice.options.find((m) => m.row === p.row && m.col === p.col);
        if (chosen) {
          const { unitId, onComplete } = state.magnetChoice;
          state.magnetChoice = null;
          pullUnitIntoMagnet(unitId, chosen, onComplete);
        }
      }
      return;
    }

    // All remaining actions require it to be Player 2's turn and both players' classes locked in!
    if (!areOnlineClassesReady() || state.activeSide !== "p2" || state.busy || state.winnerId || state.pendingAttack || state.magnetChoice || state.pushChoice) return;

    net.actingAsSide = "p2";
    try {
      refreshReachable();
      if (action === "MOVE") {
        moveActiveUnitTo(p.row, p.col);
      } else if (action === "STAGE_DL") {
        toggleStageDownload(p.deckIndex, !!p.removeOnly);
      } else if (action === "PLAY_COMMAND") {
        playCommandCard(p.cardId);
      } else if (action === "PLAY_HAND") {
        playHandCard(p.handIndex);
      } else if (action === "ATTACK_CARD") {
        launchAttackCard(p.cardId, p.src, p.palmMode || "lunge");
      } else if (action === "ATTACK_OBJECT") {
        launchObjectAttackCard(p.cardId, p.src, p.objId, p.objMode || "attack");
      } else if (action === "ATTACK_CRATER") {
        launchCraterTileAttack(p.cardId, p.src, p.row, p.col);
      } else if (action === "PLACE_TILE_STONE") {
        state.tileStonePlaceActive = true;
        state.tileStonePlaceSrc = p.src || null;
        executeTileStonePlace(p.row, p.col);
      } else if (action === "PLACE_SCOUT_DRONE") {
        state.dronePlaceActive = true;
        state.dronePlaceSrc = p.src || null;
        executeScoutDronePlace(p.row, p.col);
      } else if (action === "DRONE_REPOSITION") {
        state.droneRepositionActive = true;
        executeDroneReposition(p.row, p.col);
      } else if (action === "CARD_RETURN") {
        state.retrievalSource = p.source || null;
        state.returnSelectedIndices = Array.isArray(p.indices) ? [...p.indices] : [];
        confirmCardReturn();
      } else if (action === "RECALL_PLAY") {
        state.retrievalSource = p.source || null;
        playEmergencyRecallCard(p.discardIdx);
      } else if (action === "QUICK_DRAW_PLAY") {
        state.quickDrawHandIndex = p.qdHandIdx !== undefined ? p.qdHandIdx : null;
        state.quickDrawCommandId = p.qdCommandId || null;
        state.quickDrawFromRecall = p.fromRecall || null;
        playQuickDrawFromDeck(p.deckIndex);
      } else if (action === "QUICK_STEP") {
        state.quickStepActive = true;
        state.quickStepHandIndex = p.handIdx !== undefined ? p.handIdx : null;
        state.quickStepCommandId = p.commandId || null;
        state.quickStepDeckIndex = p.deckIdx !== undefined ? p.deckIdx : null;
        state.quickStepQuickDrawHandIndex = p.qdHandIdx !== undefined ? p.qdHandIdx : null;
        state.quickStepQuickDrawCommandId = p.qdCommandId || null;
        state.quickStepRecallInfo = p.recallInfo || null;
        executeQuickStepMove(p.row, p.col);
      } else if (action === "END_TURN") {
        endActiveTurn(false);
      }
    } finally {
      net.actingAsSide = null;
      refreshReachable();
      syncUI();
    }
  }

  function destroyPeer() {
    if (net.conn) {
      try { net.conn.close(); } catch (_) {}
      net.conn = null;
    }
    if (net.peer) {
      try { net.peer.destroy(); } catch (_) {}
      net.peer = null;
    }
  }

  function formatChatTime() {
    const d = new Date();
    const h = String(d.getHours()).padStart(2, "0");
    const m = String(d.getMinutes()).padStart(2, "0");
    return `${h}:${m}`;
  }

  function pushSystemChat(text) {
    net.chatMessages.push({ sender: "sys", name: "System", text, time: formatChatTime() });
    if (net.chatMessages.length > 80) net.chatMessages.shift();
    if (net.chatOpen) renderChatMessages();
  }

  function renderChatMessages() {
    const list = document.getElementById("chat-messages");
    if (!list) return;
    list.innerHTML = "";
    const oppSide = net.localSide === "p1" ? "p2" : "p1";
    const oppName = state.units[oppSide] ? state.units[oppSide].name : "Opponent";
    const subEl = document.getElementById("chat-modal-sub");
    if (subEl) {
      subEl.textContent = isOnlineConnected()
        ? `Chatting with ${oppName} · Room ${net.roomCode}`
        : "Local Mode Preview — type messages below to test match chat";
    }

    if (net.chatMessages.length === 0) {
      const empty = document.createElement("div");
      empty.className = "chat-empty";
      empty.textContent = isOnlineConnected()
        ? "No messages yet — say hi to your opponent!"
        : "Local Mode Chat Preview — send a test message below!";
      list.appendChild(empty);
      return;
    }

    net.chatMessages.forEach((m) => {
      const row = document.createElement("div");
      if (m.sender === "sys") {
        row.className = "chat-msg from-sys";
        row.textContent = m.text;
        list.appendChild(row);
        return;
      }
      const mySide = isOnlineConnected() ? net.localSide : state.activeSide;
      const isMe = m.sender === mySide;
      row.className = `chat-msg from-${m.sender} ${isMe ? "from-me" : "from-them"}`;
      const meta = document.createElement("div");
      meta.className = "chat-msg-meta";
      const senderSpan = document.createElement("span");
      senderSpan.className = "chat-msg-sender";
      senderSpan.textContent = m.name;
      const timeSpan = document.createElement("span");
      timeSpan.className = "chat-msg-time";
      timeSpan.textContent = m.time || "";
      meta.appendChild(senderSpan);
      meta.appendChild(timeSpan);
      const body = document.createElement("div");
      body.textContent = m.text;
      row.appendChild(meta);
      row.appendChild(body);
      list.appendChild(row);
    });
    list.scrollTop = list.scrollHeight;
  }

  function openChatModal() {
    if (isCardModalOpen()) closeCardModal();
    if (state.statsEditorUnitId) closeStatsModal();
    if (net.modalOpen) closeMpModal();
    hideEntityTooltip();
    hideCursorTooltip();
    net.chatOpen = true;
    net.unreadChat = 0;
    renderChatMessages();
    if (chatOverlayEl) {
      chatOverlayEl.classList.add("open");
      chatOverlayEl.setAttribute("aria-hidden", "false");
    }
    syncUI();
    const inp = document.getElementById("chat-input");
    if (inp) setTimeout(() => inp.focus(), 40);
  }

  function closeChatModal() {
    net.chatOpen = false;
    if (chatOverlayEl) {
      chatOverlayEl.classList.remove("open");
      chatOverlayEl.setAttribute("aria-hidden", "true");
    }
    syncUI();
  }

  function sendChatMessage(rawText) {
    const text = String(rawText || "").trim().slice(0, 240);
    if (!text) return;
    const onlineLive = isOnlineConnected() && net.conn && net.conn.open;
    const side = onlineLive ? (net.localSide || "p1") : state.activeSide;
    const senderName = (state.units[side] && state.units[side].name) || (side === "p1" ? "Player 1" : "Player 2");
    const msg = { sender: side, name: senderName, text, time: formatChatTime() };
    net.chatMessages.push(msg);
    if (net.chatMessages.length > 80) net.chatMessages.shift();
    renderChatMessages();
    if (onlineLive) {
      try {
        net.conn.send({ type: "CHAT", msg });
      } catch (_) {}
    }
  }

  function receiveChatMessage(msg) {
    if (!msg || typeof msg.text !== "string") return;
    const text = msg.text.trim().slice(0, 240);
    if (!text) return;
    const sender = msg.sender === "p1" || msg.sender === "p2" ? msg.sender : (net.localSide === "p1" ? "p2" : "p1");
    const fallbackName = sender === "p1" ? "Player 1" : "Player 2";
    const name = sanitizePlayerName((state.units[sender] && state.units[sender].name) || msg.name, fallbackName);
    net.chatMessages.push({ sender, name, text, time: msg.time || formatChatTime() });
    if (net.chatMessages.length > 80) net.chatMessages.shift();
    if (net.chatOpen) {
      renderChatMessages();
    } else {
      net.unreadChat++;
      syncUI();
    }
  }

  function openNameModal(afterAction = null) {
    if (!isOnline()) return;
    if (isCardModalOpen()) closeCardModal();
    if (state.statsEditorUnitId) closeStatsModal();
    if (net.modalOpen) closeMpModal();
    if (net.chatOpen) closeChatModal();
    hideEntityTooltip();
    hideCursorTooltip();
    net.namePromptOpen = true;
    net.namePromptAfter = afterAction;
    const side = net.localSide || "p1";
    const defLabel = side === "p1" ? "Player 1" : "Player 2";
    const titleEl = document.getElementById("name-modal-title");
    if (titleEl) titleEl.textContent = `Enter Your Battle Name (${side.toUpperCase()})`;
    const inp = document.getElementById("name-input");
    if (inp) {
      inp.placeholder = defLabel;
      const current = net.playerNames[side];
      inp.value = (current && current !== defLabel) ? current : (net.savedMyName || "");
    }
    if (nameOverlayEl) {
      nameOverlayEl.classList.add("open");
      nameOverlayEl.setAttribute("aria-hidden", "false");
    }
    if (inp) setTimeout(() => { inp.focus(); inp.select(); }, 40);
  }

  function closeNameModal(skipAfter = false) {
    const after = net.namePromptAfter;
    net.namePromptOpen = false;
    net.namePromptAfter = null;
    if (nameOverlayEl) {
      nameOverlayEl.classList.remove("open");
      nameOverlayEl.setAttribute("aria-hidden", "true");
    }
    if (!skipAfter && after === "show_mp" && isHost()) {
      openMpModal();
    }
    return after;
  }

  function formatCommandSummaryLine(cardId, stats) {
    const card = BATTLE_CARDS[cardId];
    if (!card) return "";
    const fakeUnit = { stats, mblPenalty: 0, row: 0, col: 0 };
    if (card.kind === "melee") {
      const dmg = calcCardDamage(card, fakeUnit, false);
      const extras = [];
      if (card.deflect) extras.push("Deflect");
      if (card.canPull) extras.push("Pull");
      if (card.canPush) extras.push("Push");
      if (card.throwable) extras.push(`Throw ${calcCardDamage(card, fakeUnit, true)}`);
      const stylePart = card.counterStyle ? ` · ${card.counterStyle}` : "";
      return `${dmg} ${card.statLabel} DMG${stylePart}` + (extras.length ? ` · ${extras.join("/")}` : "");
    }
    if (card.kind === "shot") {
      return `${calcCardDamage(card, fakeUnit, true)} ${card.statLabel} Shot DMG`;
    }
    if (card.kind === "movement") {
      return "0 MP Step · Dodge Reaction";
    }
    return `+${calcBaseBlockPower(card, fakeUnit)} DEF · Block Reaction`;
  }

  function openClassModal(afterAction = null) {
    if (!isOnline()) return;
    if (isCardModalOpen()) closeCardModal();
    if (state.statsEditorUnitId) closeStatsModal();
    if (net.modalOpen) closeMpModal();
    if (net.chatOpen) closeChatModal();
    hideEntityTooltip();
    hideCursorTooltip();
    net.classPromptOpen = true;
    net.classPromptAfter = afterAction;
    net.classPendingId = null;
    renderClassModal();
    if (classOverlayEl) {
      classOverlayEl.classList.add("open");
      classOverlayEl.setAttribute("aria-hidden", "false");
    }
  }

  function closeClassModal() {
    const after = net.classPromptAfter;
    net.classPromptOpen = false;
    net.classPromptAfter = null;
    net.classPendingId = null;
    if (classOverlayEl) {
      classOverlayEl.classList.remove("open");
      classOverlayEl.setAttribute("aria-hidden", "true");
    }
    if (after === "show_mp" && isHost() && net.status !== "connected") {
      openMpModal();
    }
  }

  function renderClassModal() {
    const body = document.getElementById("class-modal-body");
    const titleEl = document.getElementById("class-modal-title");
    const subEl = document.getElementById("class-modal-sub");
    if (!body) return;
    body.innerHTML = "";
    const side = net.localSide || "p1";

    // Step 1: Names ONLY (no stats or descriptions until clicked!)
    if (!net.classPendingId) {
      if (titleEl) titleEl.textContent = `Select Your Class (${side.toUpperCase()})`;
      if (subEl) subEl.textContent = "Choose a class to inspect its features before confirming.";
      const grid = document.createElement("div");
      grid.className = "class-name-grid";
      CLASS_ORDER_ONLINE.forEach((cid) => {
        const cls = PLAYER_CLASSES[cid];
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "class-name-btn";
        btn.dataset.classId = cid;
        btn.textContent = cls.name;
        btn.addEventListener("click", () => {
          net.classPendingId = cid;
          renderClassModal();
        });
        grid.appendChild(btn);
      });
      body.appendChild(grid);
      return;
    }

    // Step 2: Feature Popup & Confirmation
    const cls = PLAYER_CLASSES[net.classPendingId];
    if (!cls) {
      net.classPendingId = null;
      renderClassModal();
      return;
    }
    if (titleEl) titleEl.textContent = `Confirm Class — ${cls.name}`;
    if (subEl) subEl.textContent = "Review preset stats and permanent Commands before locking in.";

    const card = document.createElement("div");
    card.className = "class-confirm-card";

    const hp = TGH_MAX_HP[cls.stats.tgh];
    const mpGain = formatMp(MBL_MP_GAIN_HALF[cls.stats.mbl]);
    const mpCap = formatMp(MBL_TURN_SPEND_CAP_HALF[cls.stats.mbl]);
    const dlRate = formatTacRateText(cls.stats.tac);
    const cmdsHtml = cls.commands.map((cid) => `
      <div class="class-confirm-cmd-row">
        <strong>${BATTLE_CARDS[cid].name}</strong>
        <span>${formatCommandSummaryLine(cid, cls.stats)}</span>
      </div>
    `).join("");

    card.innerHTML = `
      <div class="class-confirm-head">
        <span class="class-confirm-name">${cls.name}</span>
        <span class="class-confirm-role">${cls.role}</span>
      </div>
      <div class="mp-card-desc">${cls.desc}</div>
      <div class="class-confirm-stats">
        <div class="class-stat-pill">
          <span class="cs-code">STR</span>
          <span class="cs-val">${cls.stats.tgh}</span>
          <span class="cs-sub">${hp} HP</span>
        </div>
        <div class="class-stat-pill">
          <span class="cs-code">MBL</span>
          <span class="cs-val">${cls.stats.mbl}</span>
          <span class="cs-sub">+${mpGain} MP/t · Max ${mpCap}/t</span>
        </div>
        <div class="class-stat-pill">
          <span class="cs-code">TAC</span>
          <span class="cs-val">${cls.stats.tac}</span>
          <span class="cs-sub">${dlRate}</span>
        </div>
      </div>
      <div class="class-confirm-cmds">
        <div class="class-confirm-cmds-title">Permanent Commands (1/turn each · never discarded)</div>
        ${cmdsHtml}
      </div>
      <div class="class-confirm-cmds">
        <div class="class-confirm-cmds-title">Starter Deck · ${(STARTER_DECK_META[getStarterDeckIdForClass(cls.id)] || STARTER_DECK_META.standard).name} (30 Cards)</div>
        <div class="class-deck-summary">${(STARTER_DECK_META[getStarterDeckIdForClass(cls.id)] || STARTER_DECK_META.standard).summary}</div>
      </div>
      <div class="class-confirm-q">Confirm <strong>${cls.name}</strong> as your class for this battle?</div>
    `;

    const actions = document.createElement("div");
    actions.className = "class-confirm-actions";
    const backBtn = document.createElement("button");
    backBtn.type = "button";
    backBtn.className = "mp-btn";
    backBtn.textContent = "← Choose Another";
    backBtn.addEventListener("click", () => {
      net.classPendingId = null;
      renderClassModal();
    });
    const confirmBtn = document.createElement("button");
    confirmBtn.type = "button";
    confirmBtn.className = "mp-btn primary";
    confirmBtn.id = "btn-confirm-class";
    confirmBtn.textContent = `✓ Confirm ${cls.name}`;
    confirmBtn.addEventListener("click", () => {
      applyLocalPlayerClass(cls.id);
      closeClassModal();
    });
    actions.appendChild(backBtn);
    actions.appendChild(confirmBtn);
    card.appendChild(actions);
    body.appendChild(card);
  }

  function announceClassesLockedIfReady() {
    if (!isHost() || !areOnlineClassesReady()) return;
    const p1 = state.units.p1;
    const p2 = state.units.p2;
    const c1 = getUnitClass(p1).name;
    const c2 = getUnitClass(p2).name;
    const msg = `Classes locked! ${p1.name} (${c1}) vs ${p2.name} (${c2}) — Battle begins!`;
    pushLog(`[Online] ${msg}`);
    pushSystemChat(msg);
  }

  function applyLocalPlayerClass(classId) {
    if (!isOnline() || !CLASS_ORDER_ONLINE.includes(classId)) return;
    const side = net.localSide || "p1";
    net.playerClasses[side] = classId;
    net.classReady[side] = true;

    if (isHost()) {
      setUnitClass("p1", classId, { fromOnline: true, resetHp: true, silent: true });
      net.lastSentSig = "";
      if (areOnlineClassesReady()) {
        announceClassesLockedIfReady();
      } else {
        pushLog(`[Online] ${state.units.p1.name} locked in their class (${PLAYER_CLASSES[classId].name}).`);
      }
      refreshReachable();
      syncUI();
      broadcastNetState(true);
    } else if (isGuest()) {
      setUnitClass("p2", classId, { fromOnline: true, resetHp: true, silent: true });
      if (net.conn && net.conn.open) {
        try { net.conn.send({ type: "SET_CLASS", classId }); } catch (_) {}
      }
      refreshReachable();
      syncUI();
    }
  }

  function applyLocalPlayerName(rawName, silent = false) {
    if (!isOnline()) return;
    const side = net.localSide || "p1";
    const defLabel = side === "p1" ? "Player 1" : "Player 2";
    const clean = sanitizePlayerName(rawName, defLabel);
    if (clean !== defLabel) {
      net.savedMyName = clean;
      try { localStorage.setItem(PLAYER_NAME_KEY, clean); } catch (_) {}
    }
    net.playerNames[side] = clean;
    state.units[side].name = clean;

    if (isHost()) {
      if (!silent) pushLog(`[Online] Host name set to ${clean}.`);
      syncUI();
      broadcastNetState(true);
    } else if (isGuest() && net.conn && net.conn.open) {
      try { net.conn.send({ type: "SET_NAME", name: clean }); } catch (_) {}
      syncUI();
    }
  }

  function leaveOnlineMatch() {
    destroyPeer();
    net.mode = "local";
    net.localSide = null;
    net.actingAsSide = null;
    net.status = "offline";
    net.roomCode = "";
    net.errorMsg = "";
    net.matchStarted = false;
    net.firstTurnSide = "p1";
    net.chatOpen = false;
    net.chatMessages = [];
    net.unreadChat = 0;
    net.namePromptOpen = false;
    net.namePromptAfter = null;
    net.classPromptOpen = false;
    net.classPromptAfter = null;
    net.classPendingId = null;
    net.classReady = { p1: false, p2: false };
    net.playerClasses = { p1: null, p2: null };
    net.restartRequester = null;
    net.restartSeq = 0;
    net.lastAppliedRestartSeq = 0;
    net.restartModalDismissed = false;
    net.playerNames = { p1: "Player 1", p2: "Player 2" };
    state.selectedClasses = { p1: "memory", p2: "memory" };
    state.units.p1.name = "Player 1";
    state.units.p2.name = "Player 2";
    setUnitClass("p1", "memory", { fromOnline: true, resetHp: true, silent: true });
    setUnitClass("p2", "memory", { fromOnline: true, resetHp: true, silent: true });
    net.lastSentSig = "";
    net.guestGlide = { p1: null, p2: null };
    if (chatOverlayEl) { chatOverlayEl.classList.remove("open"); chatOverlayEl.setAttribute("aria-hidden", "true"); }
    if (nameOverlayEl) { nameOverlayEl.classList.remove("open"); nameOverlayEl.setAttribute("aria-hidden", "true"); }
    if (classOverlayEl) { classOverlayEl.classList.remove("open"); classOverlayEl.setAttribute("aria-hidden", "true"); }
    if (restartOverlayEl) { restartOverlayEl.classList.remove("open"); restartOverlayEl.setAttribute("aria-hidden", "true"); }
    pushLog("[Online] Returned to Local Hot-Seat mode.");
    refreshReachable();
    syncUI();
  }

  function setOnlineFirstTurn(side) {
    if (!isHost() || net.matchStarted) return;
    if (side !== "p1" && side !== "p2") return;
    net.firstTurnSide = side;
    resetBattlefield();
    pushLog(`[Host] First move assigned to ${side === "p1" ? "Player 1 (Host)" : "Player 2 (Guest)"}.`);
    syncUI();
    broadcastNetState(true);
  }

  function hostOnlineMatch() {
    if (typeof Peer === "undefined") {
      net.errorMsg = "Online service (PeerJS) didn't load — check your internet connection or play Local Hot-Seat.";
      renderMpModal();
      return;
    }
    destroyPeer();
    state.gameMode = "pvp";
    const code = generateRoomCode();
    net.mode = "host";
    net.localSide = "p1";
    net.roomCode = code;
    net.status = "connecting";
    net.errorMsg = "";
    net.matchStarted = false;
    net.chatMessages = [];
    net.unreadChat = 0;
    net.classPromptOpen = false;
    net.classPromptAfter = null;
    net.classPendingId = null;
    net.classReady = { p1: false, p2: false };
    net.playerClasses = { p1: null, p2: null };
    net.restartRequester = null;
    net.restartSeq = 0;
    net.lastAppliedRestartSeq = 0;
    net.restartModalDismissed = false;
    net.playerNames = { p1: sanitizePlayerName(net.savedMyName, "Player 1"), p2: "Player 2" };
    net.lastSentSig = "";

    const peer = new Peer(PEER_PREFIX + code.toLowerCase(), { debug: 1 });
    net.peer = peer;

    peer.on("open", () => {
      net.status = "waiting";
      if (VALID_GRID_SIZES.includes(net.hostSelectedSize) && net.hostSelectedSize !== GRID_SIZE) {
        setBattlefieldSize(net.hostSelectedSize, { fromOnline: true, silent: true });
      } else {
        resetBattlefield();
      }
      pushLog(`[Online] Hosting Room ${code} (${GRID_SIZE}×${GRID_SIZE}) as ${net.playerNames.p1}. Share the Room Code or Invite Link with Player 2!`);
      openNameModal("show_mp");
      syncUI();
    });

    peer.on("connection", (conn) => {
      if (net.conn && net.conn.open) {
        try { conn.close(); } catch (_) {}
        return;
      }
      net.conn = conn;
      conn.on("open", () => {
        net.status = "connected";
        net.errorMsg = "";
        net.lastSentSig = "";
        pushLog(`[Online] Player 2 joined Room ${code}! Match ready.`);
        pushSystemChat("Player 2 connected! Say hi!");
        refreshReachable();
        syncUI();
        broadcastNetState(true);
      });
      conn.on("data", (data) => {
        if (!data) return;
        if (data.type === "ACTION") handleGuestAction(data);
        else if (data.type === "RESTART_CTRL") handleHostRestartMessage("p2", data.decision);
        else if (data.type === "CHAT" && data.msg) receiveChatMessage(data.msg);
        else if (data.type === "SET_NAME") {
          const clean = sanitizePlayerName(data.name, "Player 2");
          net.playerNames.p2 = clean;
          state.units.p2.name = clean;
          pushLog(`[Online] Player 2 entered the arena as ${clean}!`);
          pushSystemChat(`${clean} is ready as Player 2.`);
          syncUI();
          broadcastNetState(true);
        } else if (data.type === "SET_CLASS") {
          if (CLASS_ORDER_ONLINE.includes(data.classId) && !net.matchStarted) {
            net.playerClasses.p2 = data.classId;
            net.classReady.p2 = true;
            setUnitClass("p2", data.classId, { fromOnline: true, resetHp: true, silent: true });
            net.lastSentSig = "";
            if (areOnlineClassesReady()) {
              announceClassesLockedIfReady();
            } else {
              pushLog(`[Online] ${state.units.p2.name} locked in their class!`);
            }
            refreshReachable();
            syncUI();
            broadcastNetState(true);
          }
        }
      });
      conn.on("close", () => {
        if (isHost()) {
          net.conn = null;
          net.status = "waiting";
          net.restartRequester = null;
          net.restartModalDismissed = false;
          pushLog("[Online] Player 2 disconnected. Room is still open for reconnect.");
          refreshReachable();
          syncUI();
        }
      });
      conn.on("error", () => {
        net.errorMsg = "Connection hiccup with Player 2.";
        syncUI();
      });
    });

    peer.on("error", (err) => {
      net.status = "error";
      net.errorMsg = `Could not open room (${err && err.type ? err.type : "network error"}). Try hosting again.`;
      syncUI();
    });

    syncUI();
  }

  function joinOnlineMatch(rawCode) {
    if (typeof Peer === "undefined") {
      net.errorMsg = "Online service (PeerJS) didn't load — check your internet connection or play Local Hot-Seat.";
      renderMpModal();
      return;
    }
    const code = normalizeRoomCode(rawCode);
    if (!code) {
      net.errorMsg = "Enter a Room Code (for example: HOPE-4829 or 4829).";
      renderMpModal();
      return;
    }
    destroyPeer();
    state.gameMode = "pvp";
    net.mode = "guest";
    net.localSide = "p2";
    net.roomCode = code;
    net.status = "connecting";
    net.errorMsg = "";
    net.chatMessages = [];
    net.unreadChat = 0;
    net.classPromptOpen = false;
    net.classPromptAfter = null;
    net.classPendingId = null;
    net.classReady = { p1: false, p2: false };
    net.playerClasses = { p1: null, p2: null };
    net.restartRequester = null;
    net.restartSeq = 0;
    net.lastAppliedRestartSeq = 0;
    net.restartModalDismissed = false;
    net.playerNames = { p1: "Player 1", p2: sanitizePlayerName(net.savedMyName, "Player 2") };
    net.lastSentSig = "";
    exitAdminBoardModes();
    closeStatsModal();

    const peer = new Peer(undefined, { debug: 1 });
    net.peer = peer;

    peer.on("open", () => {
      const conn = peer.connect(PEER_PREFIX + code.toLowerCase(), { reliable: true });
      net.conn = conn;
      conn.on("open", () => {
        net.status = "connected";
        net.errorMsg = "";
        pushSystemChat(`Connected to Room ${code}!`);
        openNameModal(null);
        syncUI();
      });
      conn.on("data", (data) => {
        if (!data) return;
        if (data.type === "SYNC" && data.snapshot) {
          applySyncSnapshot(data.snapshot);
        } else if (data.type === "CHAT" && data.msg) {
          receiveChatMessage(data.msg);
        }
      });
      conn.on("close", () => {
        if (isGuest()) {
          net.status = "error";
          net.errorMsg = "Disconnected from Host. You can rejoin with the same Room Code or switch to Local Hot-Seat.";
          openMpModal();
          syncUI();
        }
      });
      conn.on("error", () => {
        net.status = "error";
        net.errorMsg = `Could not reach Room ${code}. Double-check the Room Code and make sure the Host still has the page open.`;
        syncUI();
      });
    });

    peer.on("error", (err) => {
      net.status = "error";
      net.errorMsg = err && err.type === "peer-unavailable"
        ? `Room ${code} was not found. Make sure the Host has opened the room and check the code.`
        : `Connection failed (${err && err.type ? err.type : "network error"}).`;
      syncUI();
    });

    syncUI();
  }

  function openMpModal(prefillCode = "") {
    if (isCardModalOpen()) closeCardModal();
    if (state.statsEditorUnitId) closeStatsModal();
    if (net.chatOpen) closeChatModal();
    hideEntityTooltip();
    hideCursorTooltip();
    net.modalOpen = true;
    const titleEl = document.getElementById("mp-modal-title");
    if (titleEl) titleEl.innerHTML = `Online Match (Peer-to-Peer)<span class="mp-version-tag">${BUILD_VERSION}</span>`;
    renderMpModal(prefillCode);
    if (mpOverlayEl) {
      mpOverlayEl.classList.add("open");
      mpOverlayEl.setAttribute("aria-hidden", "false");
    }
  }

  function closeMpModal() {
    net.modalOpen = false;
    if (mpOverlayEl) {
      mpOverlayEl.classList.remove("open");
      mpOverlayEl.setAttribute("aria-hidden", "true");
    }
  }

  function renderMpModal(prefillCode = "") {
    const body = document.getElementById("mp-modal-body");
    if (!body) return;
    body.innerHTML = "";

    if (net.errorMsg) {
      const errEl = document.createElement("div");
      errEl.className = "mp-status-box err";
      errEl.textContent = net.errorMsg;
      body.appendChild(errEl);
    }

    if (!isOnline()) {
      const hostCard = document.createElement("div");
      hostCard.className = "mp-card";
      hostCard.innerHTML = `
        <div class="mp-card-title">Host Online Match (Player 1)</div>
        <div class="mp-card-desc">Creates a Room Code &amp; invite link for your friend. You keep Admin Console access and can pass the first turn to P2 until the first move is made.</div>
      `;
      const sizeLabel = document.createElement("div");
      sizeLabel.className = "mp-card-desc";
      sizeLabel.style.marginBottom = "4px";
      sizeLabel.textContent = "Battlefield Size:";
      hostCard.appendChild(sizeLabel);
      const sizeRow = document.createElement("div");
      sizeRow.className = "mp-row";
      sizeRow.style.marginBottom = "8px";
      VALID_GRID_SIZES.forEach((sz) => {
        const sBtn = document.createElement("button");
        sBtn.type = "button";
        sBtn.className = "mp-btn" + (net.hostSelectedSize === sz ? " primary" : "");
        sBtn.style.flex = "1";
        sBtn.dataset.mpSize = String(sz);
        sBtn.textContent = `${sz}×${sz}`;
        sBtn.addEventListener("click", () => {
          net.hostSelectedSize = sz;
          renderMpModal(prefillCode);
        });
        sizeRow.appendChild(sBtn);
      });
      hostCard.appendChild(sizeRow);
      const hostBtn = document.createElement("button");
      hostBtn.type = "button";
      hostBtn.className = "mp-btn primary";
      hostBtn.textContent = "Host New Room (Player 1)";
      hostBtn.addEventListener("click", hostOnlineMatch);
      hostCard.appendChild(hostBtn);
      body.appendChild(hostCard);

      const joinCard = document.createElement("div");
      joinCard.className = "mp-card";
      joinCard.innerHTML = `
        <div class="mp-card-title">Join Online Match (Player 2)</div>
        <div class="mp-card-desc">Enter the Host's Room Code (e.g. HOPE-4829 or just the 4 digits). Your camera view (2D / 45° Side / SE Corner) stays personal to your device!</div>
      `;
      const row = document.createElement("div");
      row.className = "mp-row";
      const inp = document.createElement("input");
      inp.type = "text";
      inp.id = "mp-code-input";
      inp.className = "mp-input";
      inp.placeholder = "HOPE-4829";
      inp.value = prefillCode || net.roomCode || "";
      inp.maxLength = 14;
      const joinBtn = document.createElement("button");
      joinBtn.type = "button";
      joinBtn.className = "mp-btn info";
      joinBtn.textContent = "Join";
      joinBtn.addEventListener("click", () => joinOnlineMatch(inp.value));
      inp.addEventListener("keydown", (e) => {
        if (e.key === "Enter") joinOnlineMatch(inp.value);
      });
      row.appendChild(inp);
      row.appendChild(joinBtn);
      joinCard.appendChild(row);
      body.appendChild(joinCard);

      const vpnNote = document.createElement("div");
      vpnNote.className = "mp-card-desc";
      vpnNote.textContent = "Note: Active VPNs or strict firewalls may block peer-to-peer rooms — pause your VPN if a room won't connect.";
      body.appendChild(vpnNote);

      if (typeof Peer === "undefined") {
        const note = document.createElement("div");
        note.className = "mp-status-box";
        note.textContent = "Loading PeerJS online service… (Requires internet; Local Hot-Seat always works offline.)";
        body.appendChild(note);
      }
      return;
    }

    if (isHost()) {
      const statusBox = document.createElement("div");
      statusBox.className = "mp-status-box" + (net.status === "connected" ? " ok" : "");
      statusBox.textContent = net.status === "connected"
        ? "Connected! Player 2 is in the match."
        : net.status === "waiting"
          ? "Room open! Waiting for Player 2 to join…"
          : "Connecting to PeerJS room service…";
      body.appendChild(statusBox);

      const codeCard = document.createElement("div");
      codeCard.className = "mp-card";
      const inviteUrl = getInviteUrl(net.roomCode);
      codeCard.innerHTML = `
        <div class="mp-card-title">Room Code (Share with Player 2)</div>
        <div class="mp-code-box">
          <span class="mp-code-val">${net.roomCode}</span>
          <button type="button" id="mp-copy-link-btn" class="mp-btn info">Copy Invite Link</button>
        </div>
        <div class="mp-card-desc">${net.matchStarted ? "Match in progress — Admin Console is now locked." : "Pre-Match: Admin Console is unlocked until the first move is made!"}</div>
      `;
      body.appendChild(codeCard);
      const copyBtn = codeCard.querySelector("#mp-copy-link-btn");
      if (copyBtn) {
        copyBtn.addEventListener("click", () => {
          if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(inviteUrl).then(() => {
              copyBtn.textContent = "Copied Link!";
              setTimeout(() => { copyBtn.textContent = "Copy Invite Link"; }, 1800);
            }).catch(() => {
              window.prompt("Copy this invite link:", inviteUrl);
            });
          } else {
            window.prompt("Copy this invite link:", inviteUrl);
          }
        });
      }

      if (!net.matchStarted) {
        const clsCard = document.createElement("div");
        clsCard.className = "mp-card";
        const myCls = net.classReady.p1 && net.playerClasses.p1 ? PLAYER_CLASSES[net.playerClasses.p1].name : "Not Selected";
        clsCard.innerHTML = `<div class="mp-card-title">Your Class (Player 1): ${myCls}</div>`;
        const clsBtn = document.createElement("button");
        clsBtn.type = "button";
        clsBtn.className = "mp-btn info";
        clsBtn.textContent = net.classReady.p1 ? "Change Class" : "Select Your Class";
        clsBtn.addEventListener("click", () => openClassModal("show_mp"));
        clsCard.appendChild(clsBtn);
        body.appendChild(clsCard);

        const turnCard = document.createElement("div");
        turnCard.className = "mp-card";
        turnCard.innerHTML = `<div class="mp-card-title">Who Takes the First Move?</div>`;
        const row = document.createElement("div");
        row.className = "mp-row";
        const p1Btn = document.createElement("button");
        p1Btn.type = "button";
        p1Btn.className = "mp-btn" + (net.firstTurnSide === "p1" ? " primary" : "");
        p1Btn.style.flex = "1";
        p1Btn.textContent = `${state.units.p1.name} (Host)`;
        p1Btn.addEventListener("click", () => setOnlineFirstTurn("p1"));
        const p2Btn = document.createElement("button");
        p2Btn.type = "button";
        p2Btn.className = "mp-btn" + (net.firstTurnSide === "p2" ? " primary" : "");
        p2Btn.style.flex = "1";
        p2Btn.textContent = `${state.units.p2.name} (Guest)`;
        p2Btn.addEventListener("click", () => setOnlineFirstTurn("p2"));
        row.appendChild(p1Btn);
        row.appendChild(p2Btn);
        turnCard.appendChild(row);
        body.appendChild(turnCard);

        const sizeCard = document.createElement("div");
        sizeCard.className = "mp-card";
        sizeCard.innerHTML = `<div class="mp-card-title">Battlefield Size (${GRID_SIZE}×${GRID_SIZE})</div>`;
        const sRow = document.createElement("div");
        sRow.className = "mp-row";
        VALID_GRID_SIZES.forEach((sz) => {
          const sBtn = document.createElement("button");
          sBtn.type = "button";
          sBtn.className = "mp-btn" + (GRID_SIZE === sz ? " primary" : "");
          sBtn.style.flex = "1";
          sBtn.dataset.mpLobbySize = String(sz);
          sBtn.textContent = `${sz}×${sz}`;
          sBtn.addEventListener("click", () => {
            setBattlefieldSize(sz);
            renderMpModal(prefillCode);
          });
          sRow.appendChild(sBtn);
        });
        sizeCard.appendChild(sRow);
        body.appendChild(sizeCard);
      }

      const nameCard = document.createElement("div");
      nameCard.className = "mp-card";
      nameCard.innerHTML = `<div class="mp-card-title">Your Battle Name (Player 1)</div>`;
      const nRow = document.createElement("div");
      nRow.className = "mp-row";
      const nInp = document.createElement("input");
      nInp.type = "text";
      nInp.className = "mp-input name-input-field";
      nInp.maxLength = 18;
      nInp.placeholder = "Player 1";
      nInp.value = state.units.p1.name;
      const nBtn = document.createElement("button");
      nBtn.type = "button";
      nBtn.className = "mp-btn info";
      nBtn.textContent = "Update";
      nBtn.addEventListener("click", () => applyLocalPlayerName(nInp.value));
      nRow.appendChild(nInp);
      nRow.appendChild(nBtn);
      nameCard.appendChild(nRow);
      body.appendChild(nameCard);

      const actionsRow = document.createElement("div");
      actionsRow.className = "mp-row";
      const backBtn = document.createElement("button");
      backBtn.type = "button";
      backBtn.className = "mp-btn";
      backBtn.style.flex = "1";
      backBtn.textContent = "Back to Battlefield";
      backBtn.addEventListener("click", closeMpModal);
      if (isOnlineConnected()) {
        const restartBtn = document.createElement("button");
        restartBtn.type = "button";
        restartBtn.className = "mp-btn info";
        restartBtn.textContent = net.restartRequester === "p2" ? "✓ Agree Restart" : net.restartRequester === "p1" ? "Waiting…" : "↺ Request Restart";
        restartBtn.addEventListener("click", () => {
          closeMpModal();
          if (net.restartRequester === "p2") respondToRestart("accept");
          else if (net.restartRequester === "p1") { net.restartModalDismissed = false; syncRestartModal(); }
          else requestMatchRestart();
        });
        actionsRow.appendChild(restartBtn);
      }
      const leaveBtn = document.createElement("button");
      leaveBtn.type = "button";
      leaveBtn.className = "mp-btn danger";
      leaveBtn.textContent = "Close Room";
      leaveBtn.addEventListener("click", () => {
        leaveOnlineMatch();
        closeMpModal();
      });
      actionsRow.appendChild(backBtn);
      actionsRow.appendChild(leaveBtn);
      body.appendChild(actionsRow);
      return;
    }

    // Guest connected / connecting view
    const gStatus = document.createElement("div");
    gStatus.className = "mp-status-box" + (net.status === "connected" ? " ok" : "");
    gStatus.textContent = net.status === "connected"
      ? `Connected to Room ${net.roomCode} as Player 2!`
      : `Connecting to Room ${net.roomCode} as Player 2…`;
    body.appendChild(gStatus);

    const tipCard = document.createElement("div");
    tipCard.className = "mp-card";
    tipCard.innerHTML = `
      <div class="mp-card-title">Your Battle Name (Player 2)</div>
    `;
    const gnRow = document.createElement("div");
    gnRow.className = "mp-row";
    const gnInp = document.createElement("input");
    gnInp.type = "text";
    gnInp.className = "mp-input name-input-field";
    gnInp.maxLength = 18;
    gnInp.placeholder = "Player 2";
    gnInp.value = state.units.p2.name;
    const gnBtn = document.createElement("button");
    gnBtn.type = "button";
    gnBtn.className = "mp-btn info";
    gnBtn.textContent = "Update";
    gnBtn.addEventListener("click", () => applyLocalPlayerName(gnInp.value));
    gnRow.appendChild(gnInp);
    gnRow.appendChild(gnBtn);
    tipCard.appendChild(gnRow);
    const tipSub = document.createElement("div");
    tipSub.className = "mp-card-desc";
    tipSub.textContent = "Your Display Controls (2D, 45° Side, SE Corner, Coords, Anim) stay personal to your screen.";
    tipCard.appendChild(tipSub);
    body.appendChild(tipCard);

    if (!net.matchStarted) {
      const gClsCard = document.createElement("div");
      gClsCard.className = "mp-card";
      const myCls = net.classReady.p2 && net.playerClasses.p2 ? PLAYER_CLASSES[net.playerClasses.p2].name : "Not Selected";
      gClsCard.innerHTML = `<div class="mp-card-title">Your Class (Player 2): ${myCls}</div>`;
      const gClsBtn = document.createElement("button");
      gClsBtn.type = "button";
      gClsBtn.className = "mp-btn info";
      gClsBtn.textContent = net.classReady.p2 ? "Change Class" : "Select Your Class";
      gClsBtn.addEventListener("click", () => openClassModal(null));
      gClsCard.appendChild(gClsBtn);
      body.appendChild(gClsCard);
    }

    const gRow = document.createElement("div");
    gRow.className = "mp-row";
    if (net.status === "error") {
      const retryBtn = document.createElement("button");
      retryBtn.type = "button";
      retryBtn.className = "mp-btn info";
      retryBtn.style.flex = "1";
      retryBtn.textContent = "Retry Rejoin";
      retryBtn.addEventListener("click", () => joinOnlineMatch(net.roomCode));
      gRow.appendChild(retryBtn);
    } else {
      const backBtn = document.createElement("button");
      backBtn.type = "button";
      backBtn.className = "mp-btn";
      backBtn.style.flex = "1";
      backBtn.textContent = "Back to Battlefield";
      backBtn.addEventListener("click", closeMpModal);
      gRow.appendChild(backBtn);
      if (isOnlineConnected()) {
        const gRestartBtn = document.createElement("button");
        gRestartBtn.type = "button";
        gRestartBtn.className = "mp-btn info";
        gRestartBtn.textContent = net.restartRequester === "p1" ? "✓ Agree Restart" : net.restartRequester === "p2" ? "Waiting…" : "↺ Request Restart";
        gRestartBtn.addEventListener("click", () => {
          closeMpModal();
          if (net.restartRequester === "p1") respondToRestart("accept");
          else if (net.restartRequester === "p2") { net.restartModalDismissed = false; syncRestartModal(); }
          else requestMatchRestart();
        });
        gRow.appendChild(gRestartBtn);
      }
    }
    const leaveBtn = document.createElement("button");
    leaveBtn.type = "button";
    leaveBtn.className = "mp-btn danger";
    leaveBtn.textContent = "Leave Match";
    leaveBtn.addEventListener("click", () => {
      leaveOnlineMatch();
      closeMpModal();
    });
    gRow.appendChild(leaveBtn);
    body.appendChild(gRow);
  }

  const btnOnlineLobbyEl = document.getElementById("btn-online-lobby");
  if (btnOnlineLobbyEl) {
    btnOnlineLobbyEl.addEventListener("click", () => {
      if (net.modalOpen) closeMpModal(); else openMpModal();
    });
  }
  const btnCloseMpEl = document.getElementById("btn-close-mp");
  if (btnCloseMpEl) btnCloseMpEl.addEventListener("click", closeMpModal);
  if (mpOverlayEl) {
    mpOverlayEl.addEventListener("click", (e) => {
      if (e.target === mpOverlayEl) closeMpModal();
    });
  }
  const btnFirstTurnHeaderEl = document.getElementById("btn-first-turn");
  if (btnFirstTurnHeaderEl) {
    btnFirstTurnHeaderEl.addEventListener("click", () => {
      if (isHost() && !net.matchStarted) {
        setOnlineFirstTurn(net.firstTurnSide === "p1" ? "p2" : "p1");
      }
    });
  }

  // Chat modal & Battle Name prompt listeners
  if (btnChatEl) {
    btnChatEl.addEventListener("click", () => {
      if (net.chatOpen) closeChatModal(); else openChatModal();
    });
  }
  const btnCloseChatEl = document.getElementById("btn-close-chat");
  if (btnCloseChatEl) btnCloseChatEl.addEventListener("click", closeChatModal);
  if (chatOverlayEl) {
    chatOverlayEl.addEventListener("click", (e) => {
      if (e.target === chatOverlayEl) closeChatModal();
    });
  }
  const chatFormEl = document.getElementById("chat-form");
  if (chatFormEl) {
    chatFormEl.addEventListener("submit", (e) => {
      e.preventDefault();
      const inp = document.getElementById("chat-input");
      if (!inp) return;
      sendChatMessage(inp.value);
      inp.value = "";
      inp.focus();
    });
  }
  const nameFormEl = document.getElementById("name-form");
  if (nameFormEl) {
    nameFormEl.addEventListener("submit", (e) => {
      e.preventDefault();
      const inp = document.getElementById("name-input");
      applyLocalPlayerName(inp ? inp.value : "");
      const after = closeNameModal(true);
      openClassModal(after);
    });
  }

  const btnView2d = document.getElementById("btn-view-2d");
  const btnViewSide = document.getElementById("btn-view-side");
  const btnViewSE = document.getElementById("btn-view-se");
  const btnProjPersp = document.getElementById("btn-proj-persp");
  const btnProjOrtho = document.getElementById("btn-proj-ortho");

  function syncCameraButtons() {
    if (btnView2d) btnView2d.classList.toggle("active", state.viewMode === "2d");
    if (btnViewSide) btnViewSide.classList.toggle("active", state.viewMode === "side");
    if (btnViewSE) btnViewSE.classList.toggle("active", state.viewMode === "se");
    const is2d = state.viewMode === "2d";
    if (btnProjPersp) {
      btnProjPersp.disabled = is2d;
      btnProjPersp.classList.toggle("active", state.projMode === "persp");
    }
    if (btnProjOrtho) {
      btnProjOrtho.disabled = is2d;
      btnProjOrtho.classList.toggle("active", state.projMode === "ortho");
    }
  }

  function setViewMode(mode) {
    state.viewMode = mode;
    syncCameraButtons();
    syncScrollControlsUI();
    resizeBattlefieldCanvas();
  }
  function setProjMode(mode) {
    state.projMode = mode;
    syncCameraButtons();
  }

  if (btnView2d) btnView2d.addEventListener("click", () => setViewMode("2d"));
  if (btnViewSide) btnViewSide.addEventListener("click", () => setViewMode("side"));
  if (btnViewSE) btnViewSE.addEventListener("click", () => setViewMode("se"));
  if (btnProjPersp) btnProjPersp.addEventListener("click", () => setProjMode("persp"));
  if (btnProjOrtho) btnProjOrtho.addEventListener("click", () => setProjMode("ortho"));
  syncCameraButtons();

  const btnLabels = document.getElementById("btn-labels");
  btnLabels.addEventListener("click", () => {
    state.showCoords = !state.showCoords;
    btnLabels.classList.toggle("active", state.showCoords);
    btnLabels.textContent = `Coords: ${state.showCoords ? "ON" : "OFF"}`;
  });

  const btnAnimate = document.getElementById("btn-animate");
  btnAnimate.addEventListener("click", () => {
    state.animate = !state.animate;
    btnAnimate.classList.toggle("active", state.animate);
    btnAnimate.textContent = `Anim: ${state.animate ? "ON" : "OFF"}`;
  });

  const btnReachable = document.getElementById("btn-reachable");
  if (btnReachable) {
    btnReachable.addEventListener("click", () => {
      state.showReachable = !state.showReachable;
      btnReachable.classList.toggle("active", state.showReachable);
      btnReachable.textContent = `Reachable Spaces: ${state.showReachable ? "ON" : "OFF"}`;
    });
  }

  const onViewportResize = () => {
    resizeMatrix();
    resizeBattlefieldCanvas();
  };
  window.addEventListener("resize", onViewportResize);
  const syncMobileInspectLineOnScroll = () => {
    if (state.mobileSpacePopup) {
      renderMobileInspectLine(state.mobileSpacePopup.row, state.mobileSpacePopup.col, false);
    }
  };
  window.addEventListener("scroll", syncMobileInspectLineOnScroll, { passive: true });
  window.addEventListener("resize", syncMobileInspectLineOnScroll);

  // Admin Console Battlefield Size buttons (5×5 / 7×7 / 9×9)
  VALID_GRID_SIZES.forEach((sz) => {
    const sBtn = document.getElementById(`btn-size-${sz}`);
    if (sBtn) sBtn.addEventListener("click", () => setBattlefieldSize(sz));
  });

  // Battlefield Edge Scroll buttons (click + press-and-hold repeat on 7×7 / 9×9 arenas)
  [
    ["up", "btn-scroll-up"],
    ["down", "btn-scroll-down"],
    ["left", "btn-scroll-left"],
    ["right", "btn-scroll-right"]
  ].forEach(([dir, id]) => {
    const btn = document.getElementById(id);
    if (!btn) return;
    let holdTimer = null;
    let didPointerFire = false;
    const stopHold = () => {
      if (holdTimer) { clearInterval(holdTimer); holdTimer = null; }
    };
    btn.addEventListener("pointerdown", (e) => {
      if (btn.disabled) return;
      e.preventDefault();
      didPointerFire = true;
      panCameraByScreenDir(dir);
      stopHold();
      holdTimer = setInterval(() => {
        if (!panCameraByScreenDir(dir)) stopHold();
      }, 210);
    });
    btn.addEventListener("pointerup", stopHold);
    btn.addEventListener("pointerleave", stopHold);
    btn.addEventListener("pointercancel", stopHold);
    btn.addEventListener("click", (e) => {
      if (didPointerFire) {
        didPointerFire = false;
        return;
      }
      if (!btn.disabled) panCameraByScreenDir(dir);
    });
  });

  // Keyboard arrow keys pan larger battlefields when no input/modal is open
  window.addEventListener("keydown", (e) => {
    if (GRID_SIZE <= VIEW_GRID_SIZE) return;
    const tag = e.target && e.target.tagName ? e.target.tagName.toLowerCase() : "";
    if (tag === "input" || tag === "textarea" || tag === "select") return;
    if (state.cardModal || state.pendingAttack || state.statsEditorUnitId || net.modalOpen || net.chatOpen || net.namePromptOpen || net.classPromptOpen) return;
    const map = { ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right" };
    const dir = map[e.key];
    if (dir) {
      e.preventDefault();
      panCameraByScreenDir(dir);
    }
  });

  const resizeTarget = canvas.closest(".battlefield-area") || canvas.parentElement;
  if (typeof ResizeObserver !== "undefined" && resizeTarget) {
    let roQueued = false;
    new ResizeObserver(() => {
      if (roQueued) return;
      roQueued = true;
      requestAnimationFrame(() => {
        roQueued = false;
        resizeBattlefieldCanvas();
      });
    }).observe(resizeTarget);
  }

  function loop() {
    state.tick++;
    if ((window.devicePixelRatio || 1) !== lastCanvasDpr) resizeBattlefieldCanvas();
    const camMoved = stepCameraPan();
    stepPathAnimation();
    renderMatrix(state.animate);
    renderBattlefield();
    if (camMoved && state.mobileSpacePopup) {
      renderMobileInspectLine(state.mobileSpacePopup.row, state.mobileSpacePopup.col, false);
    }
    requestAnimationFrame(loop);
  }

  // ---------------------------------------------------------------------------
  // 3x3 Playable Main Menu Hub, Sandbox Admin Tour & How-To-Play Tutorial Engine
  // ---------------------------------------------------------------------------
  const modeConfirmOverlayEl = document.getElementById("mode-confirm-overlay");
  const modeConfirmTitleEl = document.getElementById("mode-confirm-title");
  const modeConfirmSubEl = document.getElementById("mode-confirm-sub");
  const modeConfirmBodyEl = document.getElementById("mode-confirm-body");
  const tourSvgEl = document.getElementById("tour-svg");
  const tourPopupEl = document.getElementById("tour-popup");
  let tourHighlightEl = null;
  let tourTimers = [];

  function clearTourTimers() {
    tourTimers.forEach((id) => clearTimeout(id));
    tourTimers = [];
  }

  function closeSandboxTour(markSeen = true) {
    clearTourTimers();
    state.sandboxTour = null;
    if (markSeen) markSandboxTourSeen();
    if (tourHighlightEl) {
      tourHighlightEl.classList.remove("tour-target-highlight");
      tourHighlightEl = null;
    }
    if (tourSvgEl) {
      tourSvgEl.classList.remove("visible");
      tourSvgEl.setAttribute("aria-hidden", "true");
      tourSvgEl.innerHTML = "";
    }
    if (tourPopupEl) {
      tourPopupEl.classList.remove("visible");
      tourPopupEl.setAttribute("aria-hidden", "true");
      tourPopupEl.innerHTML = "";
    }
  }

  const SANDBOX_TOUR_STEPS = [
    {
      selector: "#btn-map-editor",
      mobileAdmin: true,
      title: "Admin Console · Map Editor",
      body: "Resize the battlefield (5×5, 7×7, 9×9), paint any of the 21 tile types with <strong>Tile Painter</strong>, place Tile Stones with <strong>Object Placer</strong>, move Players or spawn Phantasms with <strong>Entity Placer</strong>, or shove anything with <strong>Object Pusher</strong>."
    },
    {
      selector: "#btn-stats-p1",
      mobileAdmin: true,
      title: "Character Stat Sheets & Classes",
      body: "Switch Player 1 or Player 2 between <strong>MEMORY</strong>, <strong>SECURE</strong>, <strong>DETECT</strong>, <strong>BREACH</strong>, and <strong>TESTER</strong>. Pick <strong>TESTER</strong> to freely edit STR / MBL / TAC ranks and try any Starter Deck (including the all-cards TEST Deck)!"
    },
    {
      selector: "#btn-admin-pve",
      mobileAdmin: true,
      title: "PvE AI Sandbox & Reset",
      body: "Toggle <strong>PvE AI Sandbox</strong> to battle AI-controlled Phantasms on your custom map, or press <strong>Reset Battlefield</strong> anytime to restore your saved terrain, Tile Stones, and spawn points."
    },
    {
      selector: "#btn-main-menu",
      mobileAdmin: false,
      title: "Return to Main Menu & How to Play",
      body: "Click <strong>← Main Menu</strong> up here whenever you want to return to the 3×3 Mode Hub. Need a refresher on rules, PRB clashes, or cards? <strong>How to Play (C2)</strong> is always available back in the Main Menu!"
    }
  ];

  function renderSandboxTourStep() {
    if (!state.sandboxTour || !tourPopupEl || !tourSvgEl) return;
    const idx = state.sandboxTour.step;
    const stepDef = SANDBOX_TOUR_STEPS[idx];
    if (!stepDef) { closeSandboxTour(true); return; }

    if (tourHighlightEl) {
      tourHighlightEl.classList.remove("tour-target-highlight");
      tourHighlightEl = null;
    }

    // On mobile, smoothly open/close the Admin Console drawer so the target button is visible!
    if (isMobileViewport() && adminConsoleEl) {
      const wantOpen = !!stepDef.mobileAdmin;
      adminConsoleEl.classList.toggle("mobile-collapsed", !wantOpen);
      if (mobileAdminToggleEl) {
        mobileAdminToggleEl.setAttribute("aria-expanded", wantOpen ? "true" : "false");
        mobileAdminToggleEl.textContent = wantOpen ? "Hide ▴" : "Show ▾";
      }
    }

    const targetEl = document.querySelector(stepDef.selector);
    if (targetEl) {
      targetEl.classList.add("tour-target-highlight");
      tourHighlightEl = targetEl;
      if (typeof targetEl.scrollIntoView === "function") {
        try { targetEl.scrollIntoView({ block: "nearest", behavior: "smooth" }); } catch (_) {}
      }
    }

    const isLast = idx >= SANDBOX_TOUR_STEPS.length - 1;
    tourPopupEl.innerHTML = `
      <button type="button" id="btn-tour-close" class="msp-close" aria-label="Close Sandbox tour">✕</button>
      <div class="msp-head">
        <div class="msp-title-row">
          <span class="msp-title">${stepDef.title}</span>
          <span class="msp-coord">TOUR ${idx + 1}/${SANDBOX_TOUR_STEPS.length}</span>
        </div>
        <div class="msp-tile-desc">${stepDef.body}</div>
      </div>
      <div class="tour-actions">
        <span class="tour-step-count">&gt; ADMIN_SCANNER</span>
        <div class="tour-btn-row">
          <button type="button" id="btn-tour-skip" class="tour-btn">Skip Tour</button>
          <button type="button" id="btn-tour-next" class="tour-btn primary">${isLast ? "✓ Got It!" : "Next →"}</button>
        </div>
      </div>
    `;
    tourPopupEl.style.top = "14px";
    tourPopupEl.style.bottom = "auto";
    tourPopupEl.style.left = "50%";
    tourPopupEl.style.transform = "translateX(-50%)";
    tourPopupEl.classList.add("visible");
    tourPopupEl.setAttribute("aria-hidden", "false");

    const closeBtn = document.getElementById("btn-tour-close");
    const skipBtn = document.getElementById("btn-tour-skip");
    const nextBtn = document.getElementById("btn-tour-next");
    if (closeBtn) closeBtn.addEventListener("click", () => closeSandboxTour(true));
    if (skipBtn) skipBtn.addEventListener("click", () => closeSandboxTour(true));
    if (nextBtn) {
      nextBtn.addEventListener("click", () => {
        if (isLast) {
          closeSandboxTour(true);
        } else {
          state.sandboxTour.step++;
          renderSandboxTourStep();
        }
      });
    }

    // Draw the green glowing scanner beam from the highlighted element to the callout popup!
    requestAnimationFrame(() => {
      if (!state.sandboxTour || !targetEl || !tourSvgEl || !tourPopupEl) return;
      const tr = targetEl.getBoundingClientRect();
      const pr = tourPopupEl.getBoundingClientRect();
      if (tr.width <= 0 || pr.width <= 0) {
        tourSvgEl.innerHTML = "";
        return;
      }
      const sx = Math.round((tr.left + tr.width * 0.5) * 10) / 10;
      const sy = Math.round((tr.top + tr.height * 0.5) * 10) / 10;
      const ex = Math.round(Math.max(pr.left + 24, Math.min(pr.right - 24, sx)) * 10) / 10;
      const ey = Math.round((sy >= pr.bottom ? pr.bottom : pr.top) * 10) / 10;
      const bendX = Math.round((sx + ex) * 0.5 * 10) / 10;
      const pathD = Math.abs(sx - ex) > 12
        ? `M ${sx} ${sy} L ${bendX} ${sy} L ${bendX} ${ey} L ${ex} ${ey}`
        : `M ${sx} ${sy} L ${ex} ${ey}`;
      tourSvgEl.innerHTML = `
        <circle cx="${sx}" cy="${sy}" r="7" fill="rgba(74, 222, 128, 0.2)" stroke="#4ade80" stroke-width="1.6" />
        <circle cx="${sx}" cy="${sy}" r="3" fill="#86efac" />
        <path d="${pathD}" fill="none" stroke="rgba(34, 197, 94, 0.34)" stroke-width="5.5" stroke-linecap="round" stroke-linejoin="round" />
        <path d="${pathD}" fill="none" stroke="#4ade80" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" />
        <circle cx="${ex}" cy="${ey}" r="3.2" fill="#4ade80" />
      `;
      tourSvgEl.classList.add("visible");
      tourSvgEl.setAttribute("aria-hidden", "false");
    });
  }

  function startSandboxAdminTour() {
    if (!isSandboxMode()) return;
    hideMobileSpacePopup(false);
    closeCardModal();
    closeStatsModal();
    state.sandboxTour = { step: 0 };
    renderSandboxTourStep();
  }

  function closeModeConfirmModal(returnToCenter = false) {
    state.modeConfirm = null;
    if (modeConfirmOverlayEl) {
      modeConfirmOverlayEl.classList.remove("open");
      modeConfirmOverlayEl.setAttribute("aria-hidden", "true");
    }
    if (returnToCenter && isMenuMode() && state.units.p1 && (state.units.p1.row !== 1 || state.units.p1.col !== 1)) {
      state.units.p1.row = 1;
      state.units.p1.col = 1;
      state.units.p1.lastMoveDir = null;
      refreshReachable();
    }
    syncUI();
  }

  function openModeConfirmModal(modeKey) {
    const modeObj = Object.values(HUB_MODES).find((m) => m.key === modeKey);
    if (!modeObj || !modeConfirmOverlayEl) return;
    state.modeConfirm = modeKey;
    hideMobileSpacePopup(false);
    if (modeConfirmTitleEl) modeConfirmTitleEl.textContent = modeObj.question;
    if (modeConfirmSubEl) modeConfirmSubEl.textContent = `${modeObj.title} · ${modeObj.subtitle}`;
    if (modeConfirmBodyEl) {
      const isLocked = isHubModeLocked(modeObj);
      if (modeKey === "tutorial") {
        modeConfirmBodyEl.innerHTML = `
          <div class="mc-desc">${modeObj.desc}</div>
          <div class="mc-meta">${modeObj.detail}</div>
          <div class="mc-actions">
            <button type="button" id="btn-mc-cancel" class="mc-btn">← Back to Hub</button>
            <button type="button" id="btn-mc-enter" class="mc-btn primary">Basics of Gameplay</button>
            <button type="button" id="btn-mc-mystery" class="mc-btn" disabled title="Locked — future tutorial lesson">???</button>
          </div>
        `;
      } else {
        modeConfirmBodyEl.innerHTML = `
          <div class="mc-desc">${modeObj.desc}</div>
          <div class="mc-meta${modeObj.comingSoon || isLocked ? " warn" : ""}">${isLocked ? "🔒 Visit How to Play (C2) at least once to unlock this mode." : modeObj.detail}</div>
          <div class="mc-actions">
            <button type="button" id="btn-mc-cancel" class="mc-btn">← Back to Hub</button>
            <button type="button" id="btn-mc-enter" class="mc-btn primary"${modeObj.comingSoon || isLocked ? " disabled" : ""}>${modeObj.cta}</button>
          </div>
        `;
      }
      const cancelBtn = document.getElementById("btn-mc-cancel");
      const enterBtn = document.getElementById("btn-mc-enter");
      if (cancelBtn) cancelBtn.addEventListener("click", () => closeModeConfirmModal(true));
      if (enterBtn && !enterBtn.disabled) {
        enterBtn.addEventListener("click", () => {
          const chosen = modeKey;
          closeModeConfirmModal(false);
          if (chosen === "sandbox") enterSandboxMode();
          else if (chosen === "online") enterOnlineDuelMode(false);
          else if (chosen === "tutorial") enterTutorialMode();
        });
      }
    }
    modeConfirmOverlayEl.classList.add("open");
    modeConfirmOverlayEl.setAttribute("aria-hidden", "false");
    syncUI();
  }

  function enterMainMenu() {
    closeSandboxTour(false);
    closeModeConfirmModal(false);
    clearScheduledTimeouts();
    if (isOnline()) leaveOnlineMatch();
    closeMpModal();
    closeChatModal();
    closeCardModal();
    closeStatsModal();
    closeReactionOverlay();
    hideEntityTooltip();
    hideCursorTooltip();
    hideMobileSpacePopup(true);
    exitAdminBoardModes();

    state.appMode = "menu";
    state.pveMode = false;
    state.tutorial = null;
    GRID_SIZE = 3;
    lastProj3D = null;
    getBoardFrameSprite(GRID_SIZE);

    state.battlefieldName = "Main Menu Hub";
    // Rows = A (0), B (1), C (2); Cols = 1 (0), 2 (1), 3 (2)
    // A2 = Sand (Sandbox), B1 = Coal + Lesser Husk (Gauntlet), B2 = Concrete (P1), B3 = Dark + P2 (Online), C2 = Training Mat (How to Play)
    state.baseGrid = [
      ["concrete", "sand",         "concrete"],
      ["coal",     "concrete",     "dark"],
      ["concrete", "training_mat", "concrete"]
    ];
    state.grid = state.baseGrid.map((r) => [...r]);
    state.crumbleTimers.clear();
    state.baseObjects = [];
    state.objects = [
      {
        id: `obj_${++state.objSeq}`,
        kind: "phantasm",
        phantasmType: "lesser_husk",
        name: "Gauntlet Sentinel",
        ownerId: "phantasms",
        row: 1,
        col: 0,
        hp: 180,
        maxHp: 180,
        massive: false,
        hubDummy: true
      }
    ];
    state.spawns = { p1: { row: 1, col: 1 }, p2: { row: 1, col: 2 } };
    state.units.p1 = makeEntity("p1", "Player 1", "P1", 1, 1, { tgh: 3, mbl: 3, tac: 3 }, "memory", "standard");
    state.units.p2 = makeEntity("p2", "Online Duelist", "P2", 1, 2, { tgh: 3, mbl: 3, tac: 3 }, "memory", "standard");
    state.units.p1.mpHalf = MAX_MP_HALF;
    state.activeSide = "p1";
    state.winnerId = null;
    state.busy = false;
    state.mpSpentThisTurnHalf = 0;
    state.activePathAnim = null;
    state.objectAnim = null;
    state.shotBeam = null;
    state.hitFx = null;
    state.pendingAttack = null;
    state.pushChoice = null;
    state.magnetChoice = null;
    state.attackTargetSelect = null;
    state.inspectedTile = { row: 1, col: 1 };
    centerCameraOnTile(1, 1, true);
    resizeBattlefieldCanvas();
    initUnitSwatches();
    refreshReachable();
    syncUI();
  }

  function enterSandboxMode() {
    closeModeConfirmModal(false);
    clearScheduledTimeouts();
    if (isOnline()) leaveOnlineMatch();
    closeMpModal();
    hideMobileSpacePopup(true);
    state.appMode = "sandbox";
    state.tutorial = null;
    state.pveMode = false;
    GRID_SIZE = 5;
    lastProj3D = null;
    getBoardFrameSprite(GRID_SIZE);
    const saved = loadPersistedBattlefield(GRID_SIZE);
    state.battlefieldName = "The Battlefield";
    state.baseGrid = saved.grid.map((r) => [...r]);
    state.baseObjects = Array.isArray(saved.baseObjects) ? saved.baseObjects.map((o) => ({ ...o })) : [];
    state.spawns = { p1: { ...saved.spawns.p1 }, p2: { ...saved.spawns.p2 } };
    resizeBattlefieldCanvas();
    resetBattlefield();
    if (!hasSeenSandboxTour()) {
      tourTimers.push(setTimeout(() => {
        if (isSandboxMode()) startSandboxAdminTour();
      }, 360));
    }
  }

  function enterOnlineDuelMode(fromInviteLink = false) {
    closeSandboxTour(false);
    closeModeConfirmModal(false);
    clearScheduledTimeouts();
    hideMobileSpacePopup(true);
    state.appMode = "online";
    state.tutorial = null;
    state.pveMode = false;
    GRID_SIZE = 5;
    lastProj3D = null;
    getBoardFrameSprite(GRID_SIZE);
    const saved = loadPersistedBattlefield(GRID_SIZE);
    state.battlefieldName = "Online Arena";
    state.baseGrid = saved.grid.map((r) => [...r]);
    state.baseObjects = Array.isArray(saved.baseObjects) ? saved.baseObjects.map((o) => ({ ...o })) : [];
    state.spawns = { p1: { ...saved.spawns.p1 }, p2: { ...saved.spawns.p2 } };
    resizeBattlefieldCanvas();
    resetBattlefield();
    if (!fromInviteLink) {
      openMpModal("");
    }
  }

  // --- How to Play: 22-Part "Basics of Gameplay" Scripted Tutorial + AI Sparring ---
  const TUTORIAL_PARTS = {
    1:  { badge: "BASICS OF GAMEPLAY · PART 1/21",  body: "Welcome to Project Last Hope. Thank you for trying our game. In this tutorial we'll try to run you through the basics of how to play the game so you can get right into playing around with our systems.", next: true },
    2:  { badge: "BASICS OF GAMEPLAY · PART 2/21",  body: "Much of this game takes place on a <strong>BATTLEFIELD</strong> like this. At any point during battle (even your opponent's turn), you can click/tap on any tilespace on the field to get a readout of the space. This will include valuable information like what floor type the space has, and information about any enemies, allies or objects occupying that space.", next: true },
    3:  { badge: "BASICS OF GAMEPLAY · PART 3/21",  body: "In this game, you take turns moving around the board and attacking each other, or setting up defenses and buffs to make yourself stronger. Much of the damage in this game comes from <strong>MELEE</strong> attacks, which require your opponent to be nearby, so you will need to move closer.", next: true },
    4:  { badge: "BASICS OF GAMEPLAY · PART 4/21",  body: "Your ability to move around will be affected by a few different things, but most of all your Mobility (<strong>MBL</strong>) stat. But don't worry about the more complicated stuff for now. The important thing you need to know is that the game will show you where you can move with this highlight on the ground. This is your <strong>\"Walkable Range\"</strong>. Click on this space (<strong>D3</strong>) to inspect it, then click again to move there.", next: true },
    4.5:{ badge: "MOVE TO D3!",                     body: "Move to <strong>D3</strong>!", compact: true, next: false },
    5:  { badge: "BASICS OF GAMEPLAY · PART 5/21",  body: "Now, you have some actions you can use here, but for the sake of the tutorial, let's just end your turn. Go ahead and click <strong>END TURN</strong> over there.", next: false },
    6:  { badge: "BASICS OF GAMEPLAY · PART 6/21",  body: "Oh, right, I almost forgot. Before you can end your turn...", next: true },
    7:  { badge: "BASICS OF GAMEPLAY · PART 7/21",  body: "You need to download some <strong>BATTLE CARDS</strong> from your <strong>DECK</strong>!", next: true },
    8:  { badge: "BASICS OF GAMEPLAY · PART 8/21",  body: "Battle Cards are the lifeblood of combat here in the game, but you can't use them right away. You have to download them into your hand, first.", next: true },
    9:  { badge: "BASICS OF GAMEPLAY · PART 9/21",  body: "This is where your in-hand cards would be... <strong>IF YOU HAD ANY!!!</strong>", next: true },
    10: { badge: "BASICS OF GAMEPLAY · PART 10/21", body: "You can download a number of cards each turn relative to your <strong>TAC</strong> stat. For a normie <strong>MEMORY-Type</strong> like you, that means <strong>2 cards per turn</strong>, so select any two cards here (or just one, if you're feeling cheeky), then close the deck. Once you've done that, you can end your turn!", next: false },
    11: { badge: "BASICS OF GAMEPLAY · PART 11/21", body: "Now it's the enemy's turn. You can tell by the sudden change in atmosphere.", next: true },
    12: { badge: "BASICS OF GAMEPLAY · PART 12/21", body: "I know what you're thinking. It's HIS first turn, too, so he doesn't have any cards he can use either, right?", next: true },
    13: { badge: "BASICS OF GAMEPLAY · PART 13/21", body: "I'll explain this later, but for now, you need to <strong>REACT!</strong>", next: true },
    14: { badge: "BASICS OF GAMEPLAY · PART 14/21", body: "These are your <strong>AVAILABLE REACTIONS</strong>. As you can see, you have your choice of 3 different ones.", next: true },
    15: { badge: "BASICS OF GAMEPLAY · PART 15/21", body: "Each reaction will have a Probability (<strong>PRB</strong>) rating. This tells you how likely a reaction is to succeed. <strong>PRB=0</strong> doesn't mean it's going to fail, this actually means you have about a 50/50 chance. (For this lesson, though, this reaction will succeed because we're, like, SUPER nice. Aren't we SUPER NICE?). Also, notice down here...", next: true },
    16: { badge: "BASICS OF GAMEPLAY · PART 16/21", body: "You always have the option to simply eat the damage. This can be useful even if you have valid reactions, if the attack is low damage and you want to conserve your cards and commands for more impactful clashes. Now, pick <strong>Brace for Impact</strong> and let's move on.", next: false },
    16.5:{ badge: "BASICS OF GAMEPLAY · CLASH!",    body: "Watch the guaranteed <strong>8</strong> roll succeed, then click <strong>Continue</strong>!", compact: true, next: false },
    17: { badge: "BASICS OF GAMEPLAY · PART 17/21", body: "Now, how'd he do that without any cards? I'll show you.", next: true },
    18: { badge: "BASICS OF GAMEPLAY · PART 18/21", body: "These are your <strong>COMMANDS</strong>. Commands are different from your cards. They're always available to use, but you can only use them once each turn. And if you use them on your turn, they won't be available as a reaction on your opponent's turn (barring some odd exceptions). So even though these are more-or-less free attacks and defenses, you still want to be careful with how and when you use them.", next: true },
    19: { badge: "BASICS OF GAMEPLAY · PART 19/21", body: "One last thing I will tell you before I go!", next: true },
    20: { badge: "BASICS OF GAMEPLAY · PART 20/21", body: "Cards you use will end up here. You can look at this anytime, and you'll want to keep tabs of what's in your <strong>DISCARD</strong> pile, because there are some cards that allow you to retrieve other cards from your Discard Pile!", next: true },
    21: { badge: "BASICS OF GAMEPLAY · COMPLETE!",  body: "If you want, you can practice beating up this AI-controlled player, or you can go back to the menu and try some REAL game modes! Come back here if you need a refresher anytime.", next: false, sparringEnd: true },
    22: { badge: "BONUS UNLOCKED · COLOR PALETTE!", body: "Heeey not bad. Just for sticking around and beating the tutorial AI, I'll let you swap your color pallette in the menu by clicking your guy in the center. Go ahead. Try it out.", next: false, rewardEnd: true }
  };

  function syncTutorialBannerHost() {
    const tutBannerEl = document.getElementById("tutorial-banner");
    if (!tutBannerEl) return;
    const reactOv = document.getElementById("react-overlay");
    const deckOv = document.getElementById("deck-overlay");
    const vicOv = document.getElementById("victory-overlay");
    const bfArea = document.querySelector(".battlefield-area");
    const bfTopBar = bfArea ? bfArea.querySelector(".battlefield-top-bar") : null;
    const showInVic = isTutorialMode() && Boolean(vicOv && vicOv.classList.contains("open"));
    const showInReact = !showInVic && isTutorialMode() && Boolean(reactOv && reactOv.classList.contains("open"));
    const showInDeck = !showInVic && !showInReact && isTutorialMode() && Boolean(deckOv && deckOv.classList.contains("open"));

    if (vicOv) vicOv.classList.toggle("has-tutorial-banner", showInVic);
    if (reactOv) reactOv.classList.toggle("has-tutorial-banner", showInReact);
    if (deckOv) deckOv.classList.toggle("has-tutorial-banner", showInDeck);

    if (showInVic && vicOv) {
      if (tutBannerEl.parentElement !== vicOv) vicOv.insertBefore(tutBannerEl, vicOv.firstChild);
    } else if (showInReact && reactOv) {
      if (tutBannerEl.parentElement !== reactOv) reactOv.insertBefore(tutBannerEl, reactOv.firstChild);
    } else if (showInDeck && deckOv) {
      if (tutBannerEl.parentElement !== deckOv) deckOv.insertBefore(tutBannerEl, deckOv.firstChild);
    } else if (bfArea && tutBannerEl.parentElement !== bfArea) {
      if (bfTopBar) bfArea.insertBefore(tutBannerEl, bfTopBar);
      else bfArea.appendChild(tutBannerEl);
    }
  }

  function renderTutorialBanner() {
    if (!isTutorialMode() || !state.tutorial) return;
    const bannerEl = document.getElementById("tutorial-banner");
    const badgeEl = document.getElementById("tut-step-badge");
    const bodyEl = document.getElementById("tut-body");
    const actEl = document.getElementById("tut-actions");
    if (!bannerEl || !badgeEl || !bodyEl || !actEl) return;

    const tut = state.tutorial;
    bannerEl.classList.remove("tut-compact", "tut-warn");

    if (tut.wrongMovePopup) {
      bannerEl.classList.add("tut-warn");
      badgeEl.textContent = "HOLD ON!";
      bodyEl.innerHTML = "Okay, you COULD move here, but... just for the tutorial, let's not. Okay?";
      actEl.innerHTML = `<button type="button" id="btn-tut-reset-pos" class="tut-action-btn">Okay, back to D1!</button>`;
      actEl.classList.remove("hidden");
      const rstBtn = document.getElementById("btn-tut-reset-pos");
      if (rstBtn) {
        rstBtn.addEventListener("click", () => {
          tut.wrongMovePopup = false;
          state.units.p1.row = 3;
          state.units.p1.col = 0;
          state.units.p1.lastMoveDir = null;
          state.units.p1.mpHalf = 4;
          state.mpSpentThisTurnHalf = 0;
          refreshReachable();
          renderTutorialBanner();
          syncUI();
        });
      }
      return;
    }

    if (tut.waitingDeckAuto) {
      bannerEl.classList.add("tut-compact");
      badgeEl.textContent = "OPENING DECK…";
      bodyEl.innerHTML = "Look over at your <strong>DECK</strong> button…";
      actEl.innerHTML = "";
      actEl.classList.add("hidden");
      return;
    }

    const cur = TUTORIAL_PARTS[tut.part] || TUTORIAL_PARTS[1];
    if (cur.compact) bannerEl.classList.add("tut-compact");
    badgeEl.textContent = cur.badge;
    bodyEl.innerHTML = cur.body;

    if (cur.next) {
      actEl.innerHTML = `<button type="button" id="btn-tut-next" class="tut-action-btn">Next →</button>`;
      actEl.classList.remove("hidden");
      const nBtn = document.getElementById("btn-tut-next");
      if (nBtn) nBtn.addEventListener("click", advanceTutorialPart);
    } else if (cur.sparringEnd) {
      actEl.innerHTML = `
        <button type="button" id="btn-tut-spar" class="tut-action-btn">Keep Fighting AI</button>
        <button type="button" id="btn-tut-menu" class="tut-action-btn">← Main Menu</button>
      `;
      actEl.classList.remove("hidden");
      const sBtn = document.getElementById("btn-tut-spar");
      const mBtn = document.getElementById("btn-tut-menu");
      if (sBtn) sBtn.addEventListener("click", () => { tut.dismissed21 = true; syncUI(); });
      if (mBtn) mBtn.addEventListener("click", () => { markTutorialVisited(); enterMainMenu(); });
    } else if (cur.rewardEnd) {
      actEl.innerHTML = `<button type="button" id="btn-tut-finish" class="tut-action-btn">← Try It Out on Main Menu!</button>`;
      actEl.classList.remove("hidden");
      const fBtn = document.getElementById("btn-tut-finish");
      if (fBtn) fBtn.addEventListener("click", () => { markTutorialVisited(); enterMainMenu(); });
    } else {
      actEl.innerHTML = "";
      actEl.classList.add("hidden");
    }
  }

  function advanceTutorialPart() {
    if (!isTutorialMode() || !state.tutorial) return;
    const tut = state.tutorial;
    const p = tut.part;

    if (p === 1) {
      tut.part = 2;
      renderTutorialBanner();
      syncUI();
      return;
    }
    if (p === 2) {
      tut.part = 3;
      renderTutorialBanner();
      syncUI();
      return;
    }
    if (p === 3) {
      tut.part = 4;
      refreshReachable();
      renderTutorialBanner();
      syncUI();
      return;
    }
    if (p === 4) {
      tut.part = 4.5;
      hideMobileSpacePopup(true);
      refreshReachable();
      renderTutorialBanner();
      syncUI();
      return;
    }
    if (p === 6) {
      tut.part = 7;
      renderTutorialBanner();
      syncUI();
      return;
    }
    if (p === 7) {
      tut.part = 8;
      renderTutorialBanner();
      syncUI();
      return;
    }
    if (p === 8) {
      // Force-open Actions screen and highlight the entire "Cards in Hand" section for Part 9!
      tut.part = 9;
      openCardModal("hand");
      renderTutorialBanner();
      syncUI();
      return;
    }
    if (p === 9) {
      // Close Actions screen, highlight DECK for 2 seconds, then auto-open DECK for Part 10!
      closeCardModal();
      tut.waitingDeckAuto = true;
      renderTutorialBanner();
      syncUI();
      const delayMs = state.animate ? 2000 : 120;
      scheduleTimeout(() => {
        if (!isTutorialMode() || !state.tutorial || !state.tutorial.waitingDeckAuto) return;
        state.tutorial.waitingDeckAuto = false;
        state.tutorial.part = 10;
        openCardModal("deck");
        renderTutorialBanner();
        syncUI();
      }, delayMs);
      return;
    }
    if (p === 11) {
      // Animate Training AI moving from B5 (1,4) -> B3 (1,2), no attack yet!
      const p2 = state.units.p2;
      const movePath = [{ row: 1, col: 4 }, { row: 1, col: 3 }, { row: 1, col: 2 }];
      p2.mpHalf = Math.max(0, p2.mpHalf - 4);
      animateUnitAlongPath("p2", movePath, 0.14, () => {
        pushLog("[Tutorial] Training AI moved B5 → B3 (2 MP).");
        if (!isTutorialMode() || !state.tutorial) return;
        state.tutorial.part = 12;
        renderTutorialBanner();
        syncUI();
      });
      return;
    }
    if (p === 12) {
      // Training AI lunges with Command: Solar Edge from B3 (1,2) -> D3 (3,2)!
      const p2 = state.units.p2;
      const lungePath = [{ row: 1, col: 2 }, { row: 2, col: 2 }, { row: 3, col: 2 }];
      const lungedFrom = { row: 1, col: 2 };
      animateUnitAlongPath("p2", lungePath, 0.22, () => {
        if (!isTutorialMode() || !state.tutorial) return;
        markCommandUsed(p2, "solar_edge");
        pushLog("[Tutorial] Training AI lunged B3 → D3 with Command: Solar Edge!");
        state.tutorial.part = 13;
        state.tutorial.forceRoll = "p1_success";
        openReactionPrompt("p2", "p1", "solar_edge", { isShot: false, isLunge: true, lungedFrom, lungePath });
        renderTutorialBanner();
        syncUI();
      });
      return;
    }
    if (p === 13 || p === 14 || p === 15) {
      tut.part = p + 1;
      renderPendingAttackModal();
      renderTutorialBanner();
      syncUI();
      return;
    }
    if (p === 17) {
      // Force-open P1's Actions screen and highlight COMMANDS for Part 18!
      tut.part = 18;
      openCardModal("hand");
      renderTutorialBanner();
      syncUI();
      return;
    }
    if (p === 18) {
      closeCardModal();
      tut.part = 19;
      renderTutorialBanner();
      syncUI();
      return;
    }
    if (p === 19) {
      tut.part = 20;
      renderTutorialBanner();
      syncUI();
      return;
    }
    if (p === 20) {
      // Return ALL control to the player and let them spar against Training AI!
      tut.part = 21;
      tut.forceRoll = null;
      refreshReachable();
      renderTutorialBanner();
      syncUI();
      return;
    }
  }

  function enterTutorialMode() {
    closeSandboxTour(false);
    closeModeConfirmModal(false);
    clearScheduledTimeouts();
    if (isOnline()) leaveOnlineMatch();
    closeMpModal();
    hideMobileSpacePopup(true);
    markTutorialVisited();

    state.appMode = "tutorial";
    state.pveMode = false;
    state.tutorial = {
      part: 1,
      wrongMovePopup: false,
      forceRoll: null,
      waitingDeckAuto: false,
      dismissed21: false,
      aiBusy: false,
      rewardShown: false
    };
    GRID_SIZE = 5;
    lastProj3D = null;
    getBoardFrameSprite(GRID_SIZE);

    state.battlefieldName = "Basics of Gameplay";
    // 5x5 Concrete with Lava at A1 (0,0) and Reinforced at E5 (4,4)
    state.baseGrid = [
      ["lava",     "concrete", "concrete", "concrete", "concrete"],
      ["concrete", "concrete", "concrete", "concrete", "concrete"],
      ["concrete", "concrete", "concrete", "concrete", "concrete"],
      ["concrete", "concrete", "concrete", "concrete", "concrete"],
      ["concrete", "concrete", "concrete", "concrete", "metal"]
    ];
    state.baseObjects = [];
    // P1 at D1 (row 3, col 0), AI P2 at B5 (row 1, col 4)
    state.spawns = { p1: { row: 3, col: 0 }, p2: { row: 1, col: 4 } };
    state.selectedClasses.p1 = "memory";
    state.selectedClasses.p2 = "memory";
    resizeBattlefieldCanvas();
    resetBattlefield();
    state.units.p2.name = "Training AI";
    state.units.p1.mpHalf = 4; // 2 MP on Turn 1 -> exact reach to D3 (3,2)!
    state.log = [
      "Basics of Gameplay: Follow the green tutorial prompts above — or press Skip Tutorial anytime."
    ];
    renderLog();
    refreshReachable();
    renderTutorialBanner();
    syncUI();
  }

  function onTutorialPlayerMoved(row, col) {
    if (!isTutorialMode() || !state.tutorial) return;
    if (state.tutorial.part === 4.5) {
      if (row === 3 && col === 2) {
        // Player moved to D3!
        state.tutorial.part = 5;
        state.tutorial.wrongMovePopup = false;
        pushLog("[Tutorial] Nice! Moved into D3.");
        refreshReachable();
        renderTutorialBanner();
        syncUI();
      } else {
        // Playful wrong-move popup and reset back to D1!
        state.tutorial.wrongMovePopup = true;
        renderTutorialBanner();
        syncUI();
      }
    }
  }

  function tutorialAiQueueDownloads(p2, preferredIds = []) {
    if (!p2 || p2.deck.length === 0 || p2.hand.length >= HAND_MAX_SIZE) return;
    const limit = Math.min(p2.dlBudget || 2, HAND_MAX_SIZE - p2.hand.length, p2.deck.length);
    const chosen = [];
    preferredIds.forEach((cid) => {
      for (let i = 0; i < p2.deck.length && chosen.length < limit; i++) {
        if (p2.deck[i] === cid && !chosen.includes(i)) chosen.push(i);
      }
    });
    for (let i = 0; i < p2.deck.length && chosen.length < limit; i++) {
      if (!chosen.includes(i)) chosen.push(i);
    }
    p2.stagedDownloads = chosen;
  }

  function runTutorialSparringTurn() {
    if (!isTutorialMode() || !state.tutorial || state.activeSide !== "p2" || state.winnerId || state.busy || state.pendingAttack) return;
    const p2 = state.units.p2;
    const p1 = state.units.p1;
    // Queue 2 useful cards for next turn so Training AI stays armed
    tutorialAiQueueDownloads(p2, ["shadow_star", "hawk_tracer", "solar_fangs", "solar_edge", "vulcan_buster", "shadow_scythe"]);

    const tryAttackOrEnd = () => {
      if (!isTutorialMode() || state.activeSide !== "p2" || state.winnerId || state.pendingAttack) return;
      // 1. Try a melee or shot card from Hand first, then Command: Solar Edge
      const tryCard = (cardId, isCmd, handIdx, copyKind) => {
        const card = BATTLE_CARDS[cardId];
        if (!card || (card.kind !== "melee" && card.kind !== "shot")) return false;
        const info = getEnemyAttackInfo(p2, p1, card, copyKind);
        if (!info || !info.canHit) return false;
        if (card.kind === "shot") {
          if (isCmd) markCommandUsed(p2, cardId);
          else discardFromHand(p2, handIdx);
          fireShotBeam(p2, p1, "#f43f5e");
          pushLog(`[Training AI] Fired ${card.name} (SHOT) at ${p1.name}!`);
          openReactionPrompt("p2", "p1", cardId, { isShot: true });
          return true;
        }
        // Melee attack (adjacent, lunge, or teleport)
        if (isCmd) markCommandUsed(p2, cardId);
        else discardFromHand(p2, handIdx);
        if (info.isTeleport) {
          const teleportedFrom = { row: p2.row, col: p2.col };
          p2.row = p1.row; p2.col = p1.col;
          pushLog(`[Training AI] Teleported and struck with ${card.name}!`);
          openReactionPrompt("p2", "p1", cardId, { isShot: false, isTeleport: true, teleportedFrom });
          return true;
        }
        if (info.isLunge && info.path && info.path.length >= 2) {
          const lungedFrom = { row: p2.row, col: p2.col };
          animateUnitAlongPath("p2", info.path, 0.22, () => {
            pushLog(`[Training AI] Lunged with ${card.name}!`);
            openReactionPrompt("p2", "p1", cardId, { isShot: false, isLunge: true, lungedFrom, lungePath: info.path });
          });
          return true;
        }
        pushLog(`[Training AI] Struck with ${card.name}!`);
        openReactionPrompt("p2", "p1", cardId, { isShot: false });
        return true;
      };

      for (let i = 0; i < p2.hand.length; i++) {
        const cid = handCardId(p2.hand[i]);
        const ck = handCopyKind(p2.hand[i]);
        if (tryCard(cid, false, i, ck)) return;
      }
      if (!isCommandUsed(p2, "solar_edge") && tryCard("solar_edge", true, null, null)) return;

      // Otherwise end turn cleanly
      scheduleTimeout(() => {
        if (isTutorialMode() && state.activeSide === "p2" && !state.busy && !state.pendingAttack && !state.winnerId) {
          endActiveTurn(true);
        }
      }, 360);
    };

    // Move closer to Player 1 if currently > 1px away (avoiding Lava A1!)
    const curDist = Math.max(Math.abs(p2.row - p1.row), Math.abs(p2.col - p1.col));
    if (curDist > 1) {
      const reach = computeReachable("p2");
      let best = null, bestScore = curDist * 100;
      reach.forEach((ent) => {
        if (tileAt(ent.row, ent.col) === "lava" || tileAt(ent.row, ent.col) === "void") return;
        const d = Math.hypot(ent.row - p1.row, ent.col - p1.col);
        const sc = d * 100 + ent.costHalf;
        if (sc < bestScore) { bestScore = sc; best = ent; }
      });
      if (best && best.path && best.path.length >= 2) {
        p2.mpHalf = Math.max(0, p2.mpHalf - best.costHalf);
        const fromLbl = coordLabel(p2.row, p2.col);
        const toLbl = coordLabel(best.row, best.col);
        animateUnitAlongPath("p2", best.path, 0.16, () => {
          pushLog(`[Training AI] Moved ${fromLbl} → ${toLbl}.`);
          scheduleTimeout(tryAttackOrEnd, 280);
        });
        return;
      }
    }
    tryAttackOrEnd();
  }

  function scheduleTutorialAiDefense() {
    if (!isTutorialMode() || !state.tutorial || !state.pendingAttack || state.pendingAttack.defenderId !== "p2") return;
    // During free sparring (Part 21+), Training AI defends fairly using normal 1d8 rolls!
    state.tutorial.forceRoll = null;
    scheduleTimeout(() => {
      if (!isTutorialMode() || !state.pendingAttack || state.pendingAttack.defenderId !== "p2" || state.pendingAttack.phase !== "choose") return;
      const p2 = state.units.p2;
      const pa = state.pendingAttack;
      const atkCard = BATTLE_CARDS[pa.atkCardId];
      // Pick best available command reaction (Brace / Quick Step / Solar Edge)
      const candidates = ["brace_for_impact", "quick_step", "solar_edge"].filter((cid) => {
        if (isCommandUsed(p2, cid)) return false;
        const dc = BATTLE_CARDS[cid];
        return dc && isReactionCardUsableAgainstAttack(dc, pa, null, null);
      });
      if (candidates.length > 0 && !(atkCard && atkCard.phasing && candidates[0] === "brace_for_impact" && candidates.length > 1)) {
        const pick = (atkCard && atkCard.phasing) ? (candidates.find((c) => c !== "brace_for_impact") || candidates[0]) : candidates[0];
        startReactionClash(pick, null, { kind: "command", commandId: pick });
      } else {
        resolveReactionSkip();
      }
    }, 480);
  }

  function onTutorialTurnChanged() {
    if (!isTutorialMode() || !state.tutorial) return;
    const tut = state.tutorial;
    if (state.activeSide === "p2") {
      if (tut.part === 10) {
        // Part 10 -> Part 11: atmosphere flips to P2's turn, AI waits for player to read Part 11!
        tut.part = 11;
        renderTutorialBanner();
        syncUI();
        return;
      }
      if (tut.part >= 21) {
        scheduleTimeout(() => runTutorialSparringTurn(), 520);
      }
    } else if (state.activeSide === "p1") {
      if (tut.part === 16.5) {
        // P2 just downloaded 2 Quick Draws and ended turn -> show Part 17!
        tut.part = 17;
        tut.forceRoll = null;
        renderTutorialBanner();
        syncUI();
      }
    }
  }

  function onTutorialReactionResolved() {
    if (!isTutorialMode() || !state.tutorial) return false;
    const tut = state.tutorial;
    if (tut.part === 16.5 && state.activeSide === "p2") {
      // Player finished Part 16 Brace clash -> Training AI downloads 2 Quick Draws & ends P2's turn!
      tut.forceRoll = null;
      const p2 = state.units.p2;
      tutorialAiQueueDownloads(p2, ["quick_draw", "quick_draw"]);
      pushLog("[Tutorial] Training AI queued 2 Quick Draws and ended its turn.");
      scheduleTimeout(() => {
        if (isTutorialMode() && state.activeSide === "p2" && !state.busy && !state.pendingAttack) {
          endActiveTurn(true);
        }
      }, state.animate ? 550 : 60);
      syncUI();
      return true;
    }
    if (tut.part >= 21 && state.activeSide === "p2" && !state.winnerId) {
      // Free sparring: Training AI finished attacking P1, now end P2's turn cleanly
      scheduleTimeout(() => {
        if (isTutorialMode() && state.activeSide === "p2" && !state.busy && !state.pendingAttack && !state.winnerId) {
          endActiveTurn(true);
        }
      }, 420);
      syncUI();
      return true;
    }
    return false;
  }

  // Wire Main Menu, Tutorial, Sandbox Tour & Mode Confirm controls
  const btnMainMenuEl = document.getElementById("btn-main-menu");
  if (btnMainMenuEl) btnMainMenuEl.addEventListener("click", () => enterMainMenu());
  const btnSkipTutTopEl = document.getElementById("btn-skip-tutorial");
  if (btnSkipTutTopEl) btnSkipTutTopEl.addEventListener("click", () => { markTutorialVisited(); enterMainMenu(); });
  const btnTutSkipEl = document.getElementById("btn-tut-skip");
  if (btnTutSkipEl) btnTutSkipEl.addEventListener("click", () => { markTutorialVisited(); enterMainMenu(); });
  const btnAdminTourEl = document.getElementById("btn-admin-tour");
  if (btnAdminTourEl) btnAdminTourEl.addEventListener("click", () => startSandboxAdminTour());
  const btnAdminPveEl = document.getElementById("btn-admin-pve");
  if (btnAdminPveEl) btnAdminPveEl.addEventListener("click", () => setPveMode(!state.pveMode));
  const btnCloseModeConfirmEl = document.getElementById("btn-close-mode-confirm");
  if (btnCloseModeConfirmEl) btnCloseModeConfirmEl.addEventListener("click", () => closeModeConfirmModal(true));
  if (modeConfirmOverlayEl) {
    modeConfirmOverlayEl.addEventListener("click", (e) => {
      if (e.target === modeConfirmOverlayEl) closeModeConfirmModal(true);
    });
  }

  resizeMatrix();
  resizeBattlefieldCanvas();

  // Auto-open & join if opened via ?room=HOPE-XXXX invite link; otherwise start on the 3×3 Main Menu Hub!
  let joinedViaUrl = false;
  try {
    const urlRoom = new URLSearchParams(window.location.search).get("room");
    if (urlRoom) {
      joinedViaUrl = true;
      enterOnlineDuelMode(true);
      const norm = normalizeRoomCode(urlRoom);
      openMpModal(norm);
      let waitTries = 0;
      const waitForPeer = () => {
        if (typeof Peer !== "undefined") {
          joinOnlineMatch(norm);
        } else if (waitTries < 24) {
          waitTries++;
          setTimeout(waitForPeer, 250);
        } else {
          renderMpModal(norm);
        }
      };
      waitForPeer();
    }
  } catch (_) {}

  if (!joinedViaUrl) {
    enterMainMenu();
  }

  loop();
})();
