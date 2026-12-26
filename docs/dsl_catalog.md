# まどドラ キオク DSL 仕様カタログ

> 自動生成ファイル（`scripts/build_kioku_data.mjs` 出力）。対象: 全 **125** キオク / 合計 **3505** 効果ブロック。

## 概要

| 項目 | 件数 |
|---|---|
| 対象キオク数 | 125 |
| 効果ブロック総数（`Do`） | 3505 |
| トリガー種別（`On`） | 4 |
| オペコード種別（`Do`） | 110 |
| パラメータキー種別 | 45 |
| 条件式ユニーク数（`If` / `Effect Conditions`） | 387 |
| `Unique Skill ID` 種別 | 46 |
| `Field ID` 種別 | 5 |
| 派生スキル（`Conditional Skills`） | 76 |

## トリガー（`On`）

| トリガー | 出現回数 |
|---|---|
| `BATTLE_START` | 1397 |
| `ATTACK_END` | 723 |
| `TURN_START` | 52 |
| `AFTER_PROCESS` | 30 |

## オペコード（`Do`）

| オペコード | 出現回数 | 使用例（最大3件） |
|---|---|---|
| `DMG_ATK` | 479 | Lux☆Magica (specialAttack), Lux☆Magica (battleSkill), Lux☆Magica (basicAttack) |
| `UP_SPD_RATIO` | 284 | Pluvia☆Neujahr (ability), Pluvia☆Clara (supportAbility), Pluvia☆Clara (A2) |
| `UP_GIV_DMG_RATIO` | 220 | Time Stop Strike (specialAttack), Time Stop Strike (uniqueCrystalis), Concentrated Missile Fire (battleSkill) |
| `GAIN_CHARGE_POINT` | 191 | Lux☆Magica (A1), Pluvia☆Neujahr (basicAttack), Pluvia☆Neujahr (ability) |
| `GAIN_EP_FIXED` | 164 | Lux☆Magica (A2), Pluvia☆Clara (battleSkill), Pluvia☆Magica (specialAttack) |
| `UP_GIV_BREAK_POINT_DMG_FIXED` | 159 | Lux☆Magica (battleSkill), Lux☆Magica (supportAbility), Lux☆Magica (uniqueCrystalis) |
| `HASTE` | 142 | Pluvia☆Neujahr (uniqueCrystalis), Pluvia☆Clara (ability), Pluvia☆Clara (ability:650910) |
| `UP_ATK_RATIO` | 131 | Pluvia☆Neujahr (ability), Pluvia☆Neujahr (ability:651710), Pluvia☆Clara (specialAttack) |
| `UP_BREAK_DAMAGE_RECEIVE_RATIO` | 109 | Lux☆Magica (uniqueCrystalis), Pluvia☆Magica (ability), Pluvia☆Magica (supportAbility) |
| `DWN_RCV_DMG_RATIO` | 75 | Dark Art Dominion (ability), Metallicized Projectile (basicAttack), Metallicized Projectile (supportAbility) |
| `UP_CTR_FIXED` | 74 | Pluvia☆Neujahr (ability), Pluvia☆Neujahr (supportAbility), Metallicized Projectile (ability) |
| `ADDITIONAL_SKILL_ACT` | 71 | Lux☆Magica (A1), Pluvia☆Neujahr (ability), Pluvia☆Clara (ability) |
| `CONSUME_CHARGE_POINT` | 66 | Lux☆Magica (A1), Pluvia☆Neujahr (ability), Pluvia☆Neujahr (ability:651710) |
| `UP_WEAK_ELEMENT_DMG_RATIO` | 62 | Pluvia☆Clara (battleSkill), Pluvia☆Clara (supportAbility), Pluvia☆Clara (uniqueCrystalis) |
| `CHARGE` | 49 | Lux☆Magica (A1), Pluvia☆Neujahr (ability), Pluvia☆Clara (ability) |
| `UP_RCV_DMG_RATIO` | 47 | Vinctio☆Magica (specialAttack), Splashin' Kyubey Blast (battleSkill), Bebe-O'-Lantern (specialAttack) |
| `GAIN_SP_FIXED` | 44 | Pluvia☆Neujahr (A4), Pluvia☆Clara (A4), Vinctio☆Magica (specialAttack) |
| `DWN_ELEMENT_RESIST_ACCUM_RATIO` | 43 | Vinctio☆Magica (ability), Splashin' Kyubey Blast (supportAbility), Splashin' Kyubey Blast (A2) |
| `UP_DEF_RATIO` | 43 | Vinctio☆Magica (uniqueCrystalis), Spietata Scarica (ability), Spietata Scarica (A4) |
| `UP_ATK_ACCUM_RATIO` | 42 | Pluvia☆Neujahr (ability), Metallicized Projectile (ability), Bebe-O'-Lantern (uniqueCrystalis) |
| `UP_EP_RECOVER_RATE_RATIO` | 42 | Pluvia☆Neujahr (A2), Pluvia☆Clara (A1), Tiro Finale (specialAttack) |
| `UP_CTD_FIXED` | 41 | Pluvia☆Neujahr (specialAttack), Pluvia☆Neujahr (ability), Doppel of Invitations (specialAttack) |
| `RECOVERY_HP` | 39 | Pluvia☆Neujahr (basicAttack), Pluvia☆Neujahr (uniqueCrystalis), Pluvia☆Clara (specialAttack) |
| `UP_HEAL_RATE_RATIO` | 36 | Pluvia☆Clara (uniqueCrystalis), Pluvia☆Clara (A2), Pluvia☆Magica (uniqueCrystalis) |
| `UP_SPD_FIXED` | 36 | Lux☆Magica (ability), Dark Art Dominion (supportAbility), Panna Vorticosa (supportAbility) |
| `GAIN_EP_RATIO` | 35 | Pluvia☆Neujahr (battleSkill), Pluvia☆Neujahr (ability), Pluvia☆Neujahr (ability:651710) |
| `UNIQUE_BUFF` | 30 | Pluvia☆Neujahr (battleSkill), Metallicized Projectile (specialAttack), Panna Vorticosa (battleSkill) |
| `UP_HP_RATIO` | 30 | Pluvia☆Clara (supportAbility), Pluvia☆Clara (A4), Panna Vorticosa (supportAbility) |
| `UP_SPD_ACCUM_RATIO` | 29 | Pluvia☆Neujahr (A2), Splashin' Kyubey Blast (ability), Splashin' Kyubey Blast (ability:652910) |
| `ADD_BUFF_TURN` | 26 | Pluvia☆Neujahr (A1), Time Stop Strike (A1), Tiro Finale (A1) |
| `UP_BREAK_EFFECT` | 26 | Lux☆Magica (ability), Lux☆Magica (supportAbility), Strada Futuro (ability) |
| `DWN_DEF_RATIO` | 25 | Splashin' Kyubey Blast (ability), Splashin' Kyubey Blast (ability:652910), Splashin' Kyubey Blast (ability:652810) |
| `UNIQUE_BUFF_ACCUM` | 25 | Venusta Dissonanza (battleSkill), Venusta Dissonanza (ability:653901), Venusta Dissonanza (A2) |
| `SHIELD` | 22 | Pluvia☆Clara (battleSkill), Pluvia☆Clara (ability), Pluvia☆Clara (ability:650910) |
| `UP_AIM_RCV_DMG_RATIO` | 22 | Splashin' Kyubey Blast (specialAttack), Splashin' Kyubey Blast (ability), Metallicized Projectile (ability:7011) |
| `UP_DEBUFF_EFFECT_VALUE` | 22 | Vinctio☆Magica (supportAbility), Vinctio☆Magica (A2), Vinctio☆Magica (A4) |
| `BARRIER` | 19 | Spietata Scarica (battleSkill), Baldamente Fortissimo (battleSkill), Thunderous Waltz (battleSkill) |
| `UP_GIV_DMG_ACCUM_RATIO` | 19 | Metallicized Projectile (ability:800301), Metallicized Projectile (ability:800302), Metallicized Projectile (A4) |
| `ADD_DEBUFF_TURN` | 18 | Vinctio☆Magica (A1), Splashin' Kyubey Blast (A1), Bebe-O'-Lantern (A1) |
| `ADDITIONAL_TURN_UNIT_ACT` | 17 | Concentrated Missile Fire (A4), Fiore Finale (A4), Kugatachi (A4) |
| `UNIQUE_DEBUFF` | 17 | Vinctio☆Magica (specialAttack), Splashin' Kyubey Blast (specialAttack), Splashin' Kyubey Blast (ability) |
| `UP_DEF_ACCUM_RATIO` | 17 | Baldamente Fortissimo (ability), Baldamente Fortissimo (supportAbility), Baldamente Fortissimo (A2) |
| `UP_BUFF_EFFECT_VALUE` | 16 | Pluvia☆Neujahr (A4), Time Stop Strike (A4), Tiro Finale (A4) |
| `RCV_FINAL_DAMAGE` | 15 | Vinctio☆Magica (ability), Infinite Cheers (ability), Pumpkin Death Squall (ability) |
| `RECOVERY_HP_ATK` | 15 | Venusta Dissonanza (specialAttack), Venusta Dissonanza (ability:653901), Venusta Dissonanza (A2) |
| `REMOVE_ALL_BUFF` | 14 | Vinctio☆Magica (specialAttack), Dark Art Dominion (specialAttack), Splashin' Kyubey Blast (specialAttack) |
| `SWITCH_SKILL` | 14 | Vinctio☆Magica (ability), Metallicized Projectile (ability), Absolute Venus (ability) |
| `UP_CTD_ACCUM_RATIO` | 14 | Pluvia☆Neujahr (supportAbility), Dark Art Dominion (ability), Helpers on Parade (ability) |
| `UP_GIV_SLIP_DMG_RATIO` | 13 | Bebe-O'-Lantern (ability), Bebe-O'-Lantern (supportAbility), Bebe-O'-Lantern (uniqueCrystalis) |
| `ADDITIONAL_DAMAGE` | 12 | Pluvia☆Neujahr (ability), Scorchin' Summer Spike (specialAttack), Scorchin' Summer Spike (ability) |
| `REMOVE_ALL_DEBUFF` | 12 | Panna Vorticosa (specialAttack), Panna Vorticosa (A2), Spietata Scarica (specialAttack) |
| `GAIN_BP_FIXED` | 11 | Vinctio☆Magica (specialAttack), Vinctio☆Magica (ability), Vinctio☆Magica (A2) |
| `UP_CTR_RATIO` | 11 | Dark Art Dominion (A2), Dark Art Dominion (A4), Crimson Confectioner (uniqueCrystalis) |
| `UP_ELEMENT_DMG_RATE_RATIO` | 11 | Metallicized Projectile (ability), Fiore Finale (uniqueCrystalis), Venusta Dissonanza (ability) |
| `DMG_DEF` | 10 | Baldamente Fortissimo (specialAttack), Baldamente Fortissimo (battleSkill), Baldamente Fortissimo (basicAttack) |
| `DMG_RANDOM` | 10 | Metallicized Projectile (specialAttack), Venusta Dissonanza (specialAttack), Falsified Phenomena (specialAttack) |
| `UNIQUE_ELEMENT_STACK` | 10 | Vinctio☆Magica (battleSkill), Vinctio☆Magica (ability:7010), Infinite Cheers (specialAttack) |
| `UP_ABNORMAL_HIT_RATE_RATIO` | 10 | All Souls' Repose (ability), Ultra Great Big Hammer (ability), My Creations (supportAbility) |
| `UP_RCV_CTR_RATIO` | 10 | Vinctio☆Magica (battleSkill), Vinctio☆Magica (ability:7010), Splashin' Kyubey Blast (specialAttack) |
| `UP_CTR_ACCUM_RATIO` | 9 | Dark Art Dominion (ability), Spietata Scarica (ability), Grandioso Sinfonia (ability) |
| `DWN_SPD_RATIO` | 8 | Vinctio☆Magica (ability), Splashin' Kyubey Blast (ability), All Souls' Repose (ability) |
| `UNIQUE_ELEMENT_DRIVE` | 8 | Evergreen Bloom (battleSkill), Evergreen Bloom (ability), Evergreen Bloom (ability:654810) |
| `VORTEX_ATK` | 8 | Melodia Appassionata (specialAttack), Melodia Appassionata (battleSkill), Infinite Cheers (battleSkill) |
| `BURN_ATK` | 7 | Yuletide Gift (battleSkill), Yuletide Gift (ability), Marigold Dadaism (specialAttack) |
| `CURSE_ATK` | 7 | Bebe-O'-Lantern (specialAttack), Bebe-O'-Lantern (ability), All Souls' Repose (specialAttack) |
| `DWN_DEF_ACCUM_RATIO` | 7 | Vinctio☆Magica (ability), Soul Salvation (ability), Soul Salvation (ability:650210) |
| `GAIN_ZONE_STACK` | 7 | Metallicized Projectile (ability:7011), Venusta Dissonanza (battleSkill), Evoluzione Presente (ability) |
| `SLOW` | 7 | Vinctio☆Magica (A1), Yuletide Gift (specialAttack), Infinite Poseidon (specialAttack) |
| `UNIQUE_DEBUFF_ACCUM` | 7 | Yuletide Gift (battleSkill), Yuletide Gift (ability), Yuletide Gift (A2) |
| `UNIQUE_ZONE` | 7 | Metallicized Projectile (battleSkill), Venusta Dissonanza (battleSkill), Evoluzione Presente (ability) |
| `UP_EFFECT_HIT_RATE_RATIO` | 7 | Désintégration (supportAbility), Unknown Flying Fire (ability), Mito's Kioku (A3) |
| `UP_HATE` | 7 | Spietata Scarica (uniqueCrystalis), Folter Gefängnis (supportAbility), Folter Gefängnis (A2) |
| `ZONE_EXPAND` | 7 | Metallicized Projectile (battleSkill), Venusta Dissonanza (battleSkill), Evoluzione Presente (ability) |
| `CONSUME_ZONE_STACK` | 6 | Metallicized Projectile (basicAttack), Venusta Dissonanza (basicAttack), Evoluzione Presente (basicAttack) |
| `DRIVE_UP_BREAK_POINT_DMG_FIXED` | 6 | Evergreen Bloom (ability), Overdrive Impulse (ability) |
| `DWN_ATK_RATIO` | 6 | Vinctio☆Magica (ability), All Souls' Repose (ability), Thunderous Waltz (battleSkill) |
| `RE_ACTION_TURN_UNIT_ACT` | 6 | Dark Art Dominion (specialAttack), Metallicized Projectile (specialAttack), Venusta Dissonanza (A4) |
| `RESET_UNIQUE_BUFF` | 6 | Metallicized Projectile (specialAttack), Venusta Dissonanza (ability:653901), Désintégration (specialAttack) |
| `UP_CTD_RATIO` | 6 | Dark Art Dominion (uniqueCrystalis), Metallicized Projectile (ability), Absolute Rain (supportAbility) |
| `REMOVE_ALL_ABNORMAL` | 5 | Grandioso Sinfonia (specialAttack), Judgement Earth (battleSkill), Glitterjoy Snow Globe (specialAttack) |
| `UP_RCV_BREAK_POINT_DMG_RATIO` | 5 | Melodia Appassionata (battleSkill), Atomo Arrabbiato (battleSkill), Thoughtless (specialAttack) |
| `ZONE_STACK` | 5 | Metallicized Projectile (ability), Venusta Dissonanza (ability), Evoluzione Presente (ability) |
| `ADD_BUFF_TURN_IMM` | 4 | Scorchin' Summer Spike (A2), Absolute Venus (A2) |
| `POISON_ATK` | 4 | My Creations (battleSkill), My Creations (ability), My Creations (ability:650710) |
| `UP_WEAK_ELEMENT_DMG_ACCUM_RATIO` | 4 | Evoluzione Presente (ability), Evoluzione Presente (ability:653010), Evoluzione Presente (ability:653110) |
| `WEAKNESS` | 4 | Nine Phases (ability), Nine Phases (ability:650810), Sacred Gift (battleSkill) |
| `ADD_DEBUFF_TURN_IMM` | 3 | Splashin' Kyubey Blast (A2), Infinite Cheers (A2), Pumpkin Death Squall (A2) |
| `IMM_SLIP_DMG` | 3 | My Creations (specialAttack), Marigold Dadaism (specialAttack), Nightmare Stinger (specialAttack) |
| `UP_ATK_CONSUME_RATIO` | 3 | Pluvia☆Neujahr (specialAttack), L'Ombre (ability), Floral Ironspike (ability:7007) |
| `CONSUME_COUNT_POINT` | 2 | Dark Art Dominion (specialAttack), Dark Art Dominion (battleSkill) |
| `CONTINUOUS_RECOVERY` | 2 | Magic Cake Dish (battleSkill), Doppel of Silence (battleSkill) |
| `COUNT` | 2 | Dark Art Dominion (battleSkill), Dark Art Dominion (A4) |
| `GAIN_COUNT_POINT` | 2 | Dark Art Dominion (ability), Dark Art Dominion (A4) |
| `OVER_BREAK_DAMAGE_RECEIVE_RATE_DRIVE` | 2 | Evergreen Bloom (ability), Overdrive Impulse (ability) |
| `REGAIN_ATK` | 2 | Panna Vorticosa (battleSkill), Grandioso Sinfonia (battleSkill) |
| `STEP_UP_SKILL` | 2 | Venusta Dissonanza (ability) |
| `STUN` | 2 | Ultra Great Big Hammer (specialAttack), Ultra Great Big Hammer (battleSkill) |
| `UP_RCV_CTD_RATIO` | 2 | Pumpkin Death Squall (specialAttack), Pumpkin Death Squall (ability) |
| `BLEED_ATK` | 1 | Soul Salvation (battleSkill) |
| `CONSUME_SELF_HP` | 1 | Venusta Dissonanza (battleSkill) |
| `CUTOUT` | 1 | Hollow Woman (battleSkill) |
| `DWN_AIM_GIV_DMG_RATIO` | 1 | Limiti Esterni (ability) |
| `DWN_GIV_DMG_CONSUME_RATIO` | 1 | Thunderous Waltz (specialAttack) |
| `DWN_SPD_ACCUM_RATIO` | 1 | Bebe-O'-Lantern (ability) |
| `REFLECTION_RATIO` | 1 | Vampire Fang (battleSkill) |
| `TSUBAME_CORE` | 1 | Luce della Speranza (specialAttack) |
| `TSUBAME_LINK` | 1 | Luce della Speranza (specialAttack) |
| `UNIQUE_10030301` | 1 | Fiore Finale (battleSkill) |
| `UNIQUE_10070201` | 1 | Groundhog Daze (battleSkill) |
| `UP_GIV_VORTEX_DMG_RATIO` | 1 | Melodia Appassionata (uniqueCrystalis) |

## パラメータキー

| キー | 出現回数 |
|---|---|
| `Range` | 3505 |
| `Amount` | 2663 |
| `Turn` | 685 |
| `Element` | 647 |
| `Damage` | 553 |
| `Max Stacks` | 259 |
| `Break Gauge Depletion` | 224 |
| `Unique Skill ID` | 103 |
| `Skill ID` | 71 |
| `Target` | 71 |
| `Base` | 46 |
| `Break Bonus Growth` | 39 |
| `Proximity Damage` | 32 |
| `RemainCount` | 27 |
| `role` | 25 |
| `Field ID` | 14 |
| `Switches To` | 14 |
| `Replaces` | 13 |
| `Proximity Break Gauge Depletion` | 11 |
| `Hits` | 10 |
| `Visual Effect` | 10 |
| `Level Group` | 8 |
| `Levels per Special Attack (matching role; others +1)` | 8 |
| `Stacks` | 8 |
| `Applies To` | 7 |
| `Max Turns` | 7 |
| `Attack Type` | 6 |
| `Break Gauge Depletion +` | 6 |
| `Needs Drive Level` | 6 |
| `Only Effect ID` | 4 |
| `Actions` | 2 |
| `Chance` | 2 |
| `Over Break Cap (break DMG rate +)` | 2 |
| `Over Break per Special Attack (matching role)` | 2 |
| `Over Break per Special Attack (other roles)` | 2 |
| `Step` | 2 |
| `Step Skill` | 2 |
| `Additional DMG%+` | 1 |
| `ATK%+` | 1 |
| `Debuffs Removed` | 1 |
| `Haste` | 1 |
| `HP Cost (% of max HP)` | 1 |
| `Scaling` | 1 |
| `SPD%-` | 1 |
| `SPD%+` | 1 |

## Unique Skill ID 一覧

| Unique Skill ID | 使用キオク |
|---|---|
| `1` | Bebe-O'-Lantern |
| `2` | Marigold Dadaism |
| `4` | Buon Natale Grazioso |
| `5` | Yuletide Gift |
| `6` | Sacred Gift |
| `7` | Glitterjoy Snow Globe |
| `8` | Pluvia☆Neujahr |
| `9` | Falsified Phenomena |
| `10` | Magic Cake Dish |
| `11` | Crimson Confectioner |
| `12` | Panna Vorticosa |
| `13` | La Lumière |
| `14` | Kiss-shot |
| `15` | Screw Zone |
| `16` | Unlimited Rulebook |
| `17` | Floral Ironspike |
| `18` | Final Fatebloom |
| `19` | La Porte du Paradis |
| `20` | Désintégration |
| `21` | Splashin' Kyubey Blast |
| `22` | Scorchin' Summer Spike |
| `23` | Evoluzione Presente |
| `24` | Absolute Venus |
| `25` | Luminous Tenet |
| `26` | Luminous Tenet |
| `27` | Grandioso Sinfonia |
| `28` | Spietata Scarica |
| `29` | Vinctio☆Magica |
| `30` | Metallicized Projectile |
| `31` | Carnival Cuddleboom |
| `32` | Aqua Tempest |
| `33` | Pumpkin Death Squall |
| `34` | All Souls' Repose |
| `35` | Venusta Dissonanza |
| `36` | Overdrive Impulse |
| `37` | Doppel of Agitation |
| `38` | Helpers on Parade |
| `39` | Limiti Esterni |
| `40` | Evergreen Bloom |
| `41` | Infinite Cheers |
| `42` | Quantum Collapse |
| `20001` | Vinctio☆Magica |
| `20002` | Pumpkin Death Squall |
| `20003` | Infinite Cheers |
| `30001` | Overdrive Impulse |
| `30002` | Evergreen Bloom |

## Field ID 一覧

| Field ID | 使用キオク |
|---|---|
| `10001` | Falsified Phenomena |
| `10002` | Floral Ironspike |
| `10003` | Evoluzione Presente |
| `10004` | Metallicized Projectile |
| `10005` | Venusta Dissonanza |

## 派生スキル（Conditional Skills）一覧

| Skill ID | 種別・ラベル | キオク（ID） | 定義元 | 効果数 |
|---|---|---|---|---|
| `7001` | Radiant Arrow - Switch Skill | Nothing to Despair, Ever (`11370101`) | `ability` | 6 |
| `7002` | Enhanced Basic Attack - Switch Skill, replaces Basic Attack | Tenebrous Arcana (`10920101`) | `ability` | 4 |
| `7003` | Basic Attack - Switch Skill, replaces Basic Attack | Tenebrous Arcana (`10920101`) | `ability` | 2 |
| `7004` | Basic Attack - Switch Skill, replaces Basic Attack | Tenebrous Arcana (`10920101`) | `ability` | 2 |
| `7005` | Doll Assault - Switch Skill, replaces Battle Skill | Falsified Phenomena (`11380101`) | `ability` | 6 |
| `7006` | Magical Stick Rush - Switch Skill, replaces Battle Skill | Unlimited Rulebook (`11490101`) | `ability` | 3 |
| `7007` | Violet Swing - Switch Skill, replaces Battle Skill | Floral Ironspike (`11450101`) | `ability` | 5 |
| `7008` | Rose Smite - Switch Skill, replaces Battle Skill | Final Fatebloom (`11460101`) | `ability` | 3 |
| `7009` | Cerulean Cascade - Switch Skill, replaces Battle Skill | Absolute Venus (`10090301`) | `ability` | 3 |
| `7010` | Sagitta Volans - Switch Skill, replaces Battle Skill | Vinctio☆Magica (`10010801`) | `ability` | 6 |
| `7011` | Reptilian Invocation - Switch Skill, replaces Battle Skill | Metallicized Projectile (`10020801`) | `ability` | 5 |
| `7012` | Cross Death Scythe - Switch Skill, replaces Battle Skill | Pumpkin Death Squall (`10170201`) | `ability` | 4 |
| `7013` | Frozen Trident - Switch Skill, replaces Battle Skill | Infinite Cheers (`10150201`) | `ability` | 5 |
| `7014` | Steam 'n Crush - Switch Skill, replaces Battle Skill | Quantum Collapse (`11570101`) | `ability` | 5 |
| `630110` | Follow-up | Rika's Kioku (`10860102`) | `ability` | 1 |
| `630210` | Follow-up | Ashley's Kioku (`11070102`) | `ability` | 1 |
| `630310` | Follow-up | Masara's Kioku (`10840102`) | `ability` | 1 |
| `640110` | Follow-up | Diamond Splash (`10700101`) | `ability` | 2 |
| `640310` | Follow-up | Invisible Assassin (`10840101`) | `ability` | 1 |
| `640410` | Follow-up | Glittering Hurricane (`11070101`) | `ability` | 1 |
| `650110` | Follow-up | Concentrated Missile Fire (`10020201`) | `ability` | 2 |
| `650210` | Follow-up | Soul Salvation (`10800101`) | `ability` | 3 |
| `650310` | Follow-up | Baldamente Fortissimo (`10040101`) | `ability` | 3 |
| `650610` | Follow-up | Neo Genesis (`10190101`) | `ability` | 2 |
| `650710` | Follow-up | My Creations (`10200101`) | `ability` | 3 |
| `650810` | Follow-up | Nine Phases (`10210101`) | `ability` | 3 |
| `650910` | Follow-up | Pluvia☆Clara (`10010601`) | `ability` | 4 |
| `651010` | Follow-up | A Tale of Cherry Blossoms (`10980101`) | `ability` | 5 |
| `651110` | Follow-up | A Tale of Cherry Blossoms (`10980101`) | `ability` | 4 |
| `651210` | Follow-up | Groundhog Daze (`10070201`) | `ability` | 3 |
| `651310` | Follow-up | Groundhog Daze (`10070201`) | `ability` | 2 |
| `651410` | Follow-up | Buon Natale Grazioso (`10040301`) | `ability` | 4 |
| `651510` | Follow-up | Yuletide Gift (`10050301`) | `ability` | 2 |
| `651610` | Follow-up | Yuletide Gift (`10050301`) | `ability` | 2 |
| `651710` | Follow-up | Pluvia☆Neujahr (`10010301`) | `ability` | 3 |
| `651810` | Follow-up | Soaring Storyteller (`11330101`) | `ability` | 2 |
| `651910` | Follow-up | Magic Cake Dish (`10060101`) | `ability` | 3 |
| `652010` | Follow-up | Magic Cake Dish (`10060101`) | `ability` | 2 |
| `652110` | Follow-up | Kiss-shot (`11510101`) | `ability` | 3 |
| `652210` | Follow-up | Kiss-shot (`11510101`) | `ability` | 2 |
| `652310` | Follow-up | Désintégration (`11170101`) | `ability` | 3 |
| `652410` | Follow-up | Light of Reckoning (`10230101`) | `ability` | 4 |
| `652510` | Follow-up | Light of Reckoning (`10230101`) | `ability` | 3 |
| `652610` | Follow-up | Light of Reckoning (`10230101`) | `ability` | 3 |
| `652710` | Follow-up | Splashin' Kyubey Blast (`10020701`) | `ability` | 5 |
| `652810` | Follow-up | Splashin' Kyubey Blast (`10020701`) | `ability` | 6 |
| `652910` | Follow-up | Splashin' Kyubey Blast (`10020701`) | `ability` | 5 |
| `653010` | Follow-up | Evoluzione Presente (`10080401`) | `ability` | 6 |
| `653110` | Follow-up | Evoluzione Presente (`10080401`) | `ability` | 6 |
| `653210` | Follow-up | Luminous Tenet (`11140201`) | `ability` | 5 |
| `653310` | Follow-up | Absolute Venus (`10090301`) | `ability` | 2 |
| `653410` | Follow-up | Absolute Venus (`10090301`) | `ability` | 2 |
| `653510` | Follow-up | Absolute Venus (`10090301`) | `ability` | 2 |
| `653610` | Follow-up | Aqua Tempest (`11540101`) | `ability` | 3 |
| `653710` | Follow-up | Pumpkin Death Squall (`10170201`) | `ability` | 5 |
| `653810` | Follow-up | Pumpkin Death Squall (`10170201`) | `ability` | 5 |
| `653901` | Follow-up | Venusta Dissonanza (`10040601`) | `ability` | 6 |
| `654010` | Follow-up | Doppel of Agitation (`10120201`) | `ability` | 3 |
| `654110` | Follow-up | Doppel of Agitation (`10120201`) | `ability` | 4 |
| `654310` | Follow-up | Overdrive Impulse (`11550101`) | `ability` | 4 |
| `654410` | Follow-up | Overdrive Impulse (`11550101`) | `ability` | 3 |
| `654510` | Follow-up | Infinite Cheers (`10150201`) | `ability` | 3 |
| `654610` | Follow-up | Infinite Cheers (`10150201`) | `ability` | 3 |
| `654710` | Follow-up | Evergreen Bloom (`10160201`) | `ability` | 4 |
| `654810` | Follow-up | Evergreen Bloom (`10160201`) | `ability` | 3 |
| `654910` | Follow-up | Quantum Collapse (`11570101`) | `ability` | 5 |
| `655010` | Follow-up | Quantum Collapse (`11570101`) | `ability` | 4 |
| `655110` | Follow-up | Quantum Collapse (`11570101`) | `ability` | 5 |
| `655210` | Follow-up | Infinite Cheers (`10150201`) | `ability` | 3 |
| `800101` | Spatial Sundering - Ether Blow | Falsified Phenomena (`11380101`) | `ability` | 2 |
| `800102` | Spatial Sundering - Ether Blow | Falsified Phenomena (`11380101`) | `ability` | 2 |
| `800201` | Ombre et Lumière - Ether Blow | La Porte du Paradis (`11440101`) | `ability` | 2 |
| `800202` | Ombre et Lumière - Ether Blow | La Porte du Paradis (`11440101`) | `ability` | 2 |
| `800203` | Ombre et Lumière - Ether Blow | La Porte du Paradis (`11440101`) | `ability` | 2 |
| `800301` | Metal Monsoon - Ether Blow | Metallicized Projectile (`10020801`) | `ability` | 2 |
| `800302` | Metal Monsoon - Ether Blow | Metallicized Projectile (`10020801`) | `ability` | 2 |
