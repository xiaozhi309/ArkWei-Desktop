// [已废弃 / DEPRECATED] Operator skill-cycle classification for "叠层之王 / 卫戍之王" (Stacking King) — no longer maintained.
// Maintained via local dev tool: `npm run classify` (tools/skill-classifier/)
// Unclassified operators conservatively default to "hard" (2 casts/round),
// except the 6 native <开启技能时> bond-stacking operators which always default to "easy" (full cap).

export const NATIVE_USESKILL_STACKER_IDS = [
  "char_127_estell", // 艾丝黛尔
  "char_219_meteo",  // 陨星
  "char_381_bubble", // 泡泡
  "char_4165_ctrail", // 云迹
  "char_4027_heyak", // 霍尔海雅
  "char_4055_bgsnow", // 鸿雪
];

export const SKILL_CYCLE_DEFAULT_HARD_CASTS = 2;
export const SKILL_CYCLE_DEFAULT_EASY_CASTS = 100;

export const SKILL_CYCLES = {
  version: 1,
  easy: {
    s1: [
      "char_127_estell",
      "char_185_frncat",
      "char_367_swllow",
      "char_4166_varkis",
      "char_347_jaksel",
      "char_193_frostl",
      "char_4041_chnut",
      "char_219_meteo",
      "char_4169_caledo",
      "char_129_bluep",
      "char_4139_papyrs",
      "char_4211_snhunt",
      "char_4031_liesel",
      "char_4165_ctrail",
      "char_4151_tinman",
      "char_4163_rosesa",
      "char_135_halo",
      "char_4066_highmo",
      "char_4232_hbound",
      "char_423_blemsh",
      "char_4026_vulpis",
      "char_4177_brigid",
      "char_332_archet",
      "char_1036_fang2",
      "char_4016_kazema",
      "char_4245_alga",
      "char_188_helage",
      "char_400_weedy",
      "char_4042_lumen",
      "char_437_mizuki",
      "char_4065_judge",
      "char_4027_heyak",
      "char_264_f12yin",
      "char_4088_hodrer",
      "char_4082_qiubai",
      "char_472_pasngr",
      "char_171_bldsk",
      "char_4009_irene",
      "char_2025_shu",
      "char_4058_pepe",
      "char_1046_sbell2",
      "char_474_glady",
      "char_4145_ulpia",
      "char_4098_vvana",
      "char_4037_demetr",
      "char_1019_siege2",
      "char_391_rosmon",
      "char_4010_etlchi",
      "char_202_demkni",
      "char_4179_monstr",
      "char_420_flamtl",
      "char_1039_thorn2",
      "char_4231_clemnt",
      "char_1042_phatm2",
      "char_4204_mantra",
      "char_350_surtr",
      "char_4116_blkkgt",
      "char_4230_mcnist",
      "char_2015_dusk",
      "char_4193_lemuen",
      "char_485_pallas",
      "diy.char_103_angel",
      "diy.char_340_shwaz",
      "diy.char_1048_orchd2",
      "diy.char_1035_wisdel",
      "diy.char_1013_chen2",
      "diy.char_4087_ines",
      "diy.char_2013_cerber",
      "diy.char_4152_morphs",
      "diy.char_245_cello",
      "diy.char_4132_ascln",
      "diy.char_4039_horn",
      "diy.char_4194_rmixer",
      "diy.char_2024_chyue",
      "diy.char_172_svrash",
      "diy.char_4182_oblvns",
      "diy.char_010_chen",
      "diy.char_017_huang",
      "diy.char_4121_zuole",
      "diy.char_4011_lessng",
      "diy.char_1043_leizi2",
    ],
    s2: [
      "char_381_bubble",
      "char_427_vigil",
      "char_4054_malist",
      "char_4046_ebnhlz",
      "char_180_amgoat",
      "char_206_gnosis",
      "char_1045_svash2",
      "char_1047_halo2",
      "char_322_lmlee",
      "char_4055_bgsnow",
      "char_4244_tocka",
      "char_4146_nymph",
      "char_4247_oxi",
      "diy.char_300_phenxi",
      "diy.char_222_bpipe",
      "diy.char_362_saga",
      "diy.char_134_ifrit",
      "diy.char_2027_wang",
      "diy.char_147_shining",
    ],
    s3: [
      "diy.char_4048_doroth",
    ],
  },
  hard: [
    "char_4207_branch",
    "char_143_ghost",
    "char_496_wildmn",
    "char_199_yak",
    "char_469_indigo",
    "char_328_cammou",
    "char_492_quercu",
    "char_325_bison",
    "char_194_leto",
    "char_140_whitew",
    "char_183_skgoat",
    "char_499_kaitou",
    "char_237_gravel",
    "char_346_aosta",
    "char_4198_christ",
    "char_4114_harold",
    "char_150_snakek",
    "char_258_podego",
    "char_1027_greyy2",
    "char_337_utage",
    "char_4147_mitm",
    "char_274_astesi",
    "char_195_glassb",
    "char_333_sidero",
    "char_218_cuttle",
    "char_4078_bdhkgt",
    "char_4047_pianst",
    "char_426_billro",
    "char_4224_turdus",
    "char_4222_taraxa",
    "char_422_aurora",
    "char_4013_kjera",
    "char_174_slbell",
    "char_4137_udflow",
    "char_263_skadi",
    "char_4203_kichi",
    "char_355_ethan",
    "char_484_robrta",
    "char_4162_cathy",
    "char_616_pithst",
    "char_488_buildr",
    "char_308_swire",
    "char_4226_veen",
    "char_2026_yu",
    "char_416_zumama",
    "char_1023_ghost2",
    "char_430_fartth",
    "char_4064_mlynar",
    "char_1034_jesca2",
    "char_4072_ironmn",
    "char_113_cqbw",
    "char_1031_slent2",
    "char_179_cgbird",
    "char_291_aglina",
    "char_341_sntlla",
    "char_1016_agoat2",
    "char_1051_headb2",
    "char_293_thorns",
    "char_358_lisa",
    "char_4228_closur",
    "char_618_acrbot",
    "char_1037_amiya3",
    "char_1040_blaze2",
    "char_1012_skadi2",
    "char_1014_nearl2",
    "char_1038_whitw2",
    "char_4133_logos",
    "char_4202_haruka",
    "char_4134_cetsyr",
    "char_249_mlyss",
    "diy.char_456_ash",
    "diy.char_197_poca",
    "diy.char_2012_typhon",
    "diy.char_4117_ray",
    "diy.char_4138_narant",
    "diy.char_112_siege",
    "diy.char_479_sleach",
    "diy.char_4229_aphris",
    "diy.char_213_mostma",
    "diy.char_4141_marcil",
    "diy.char_4080_lin",
    "diy.char_377_gdglow",
    "diy.char_450_necras",
    "diy.char_248_mgllan",
    "diy.char_4195_radian",
    "diy.char_2023_ling",
    "diy.char_4212_nasti",
    "diy.char_250_phatom",
    "diy.char_1028_texas2",
    "diy.char_1029_yato2",
    "diy.char_1502_crosly",
    "diy.char_1033_swire2",
    "diy.char_225_haak",
    "diy.char_1041_angel2",
    "diy.char_4246_dminon",
    "diy.char_4217_makoto",
    "diy.char_4123_ela",
    "diy.char_1015_aglna2",
    "diy.char_003_kalts",
    "diy.char_1020_reed2",
    "diy.char_4056_titi",
    "diy.char_1052_kalts2",
    "diy.char_136_hsguma",
    "diy.char_2014_nian",
    "diy.char_311_mudrok",
    "diy.char_4235_thumpy",
    "diy.char_1044_hsgma2",
    "diy.char_617_sharp2",
    "diy.char_1026_gvial2",
    "diy.char_1050_chen3",
    "diy.char_1032_excu2",
  ],
};

const SKILL_SLOT_LABELS = {
  s1: "1技能",
  s2: "2技能",
  s3: "3技能",
};

const NATIVE_USESKILL_SET = new Set(NATIVE_USESKILL_STACKER_IDS);

function buildLookup(cycles = SKILL_CYCLES) {
  const easyMap = new Map();
  for (const slot of ["s1", "s2", "s3"]) {
    for (const id of cycles?.easy?.[slot] || []) {
      easyMap.set(id, slot);
    }
  }
  const hardSet = new Set(cycles?.hard || []);
  return { easyMap, hardSet };
}

export function getOperatorSkillCycle(opId, cycles = SKILL_CYCLES) {
  const { easyMap, hardSet } = buildLookup(cycles);
  const isNativeUseSkill = NATIVE_USESKILL_SET.has(opId);

  if (easyMap.has(opId)) {
    const skillSlot = easyMap.get(opId);
    return {
      tier: "easy",
      effectiveTier: "easy",
      skillSlot,
      skillLabel: SKILL_SLOT_LABELS[skillSlot],
      defaultCasts: SKILL_CYCLE_DEFAULT_EASY_CASTS,
      isNativeUseSkill,
    };
  }

  if (isNativeUseSkill) {
    return {
      tier: "easy",
      effectiveTier: "easy",
      skillSlot: null,
      skillLabel: "自带开技",
      defaultCasts: SKILL_CYCLE_DEFAULT_EASY_CASTS,
      isNativeUseSkill: true,
    };
  }

  if (hardSet.has(opId)) {
    return {
      tier: "hard",
      effectiveTier: "hard",
      skillSlot: null,
      skillLabel: "",
      defaultCasts: SKILL_CYCLE_DEFAULT_HARD_CASTS,
      isNativeUseSkill: false,
    };
  }

  return {
    tier: "unclassified",
    effectiveTier: "hard",
    skillSlot: null,
    skillLabel: "",
    defaultCasts: SKILL_CYCLE_DEFAULT_HARD_CASTS,
    isNativeUseSkill: false,
  };
}

export function isEasyToCapOperator(opId, cycles = SKILL_CYCLES) {
  return getOperatorSkillCycle(opId, cycles).effectiveTier === "easy";
}
