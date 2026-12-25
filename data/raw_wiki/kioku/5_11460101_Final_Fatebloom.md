# Final Fatebloom

<!-- Source: https://exedra.wiki/wiki/Final_Fatebloom | OldID: 132412 | Last Modified: 2026年11月19日 (木) 19:39 -->

Final Fatebloom

[![Final Fatebloom Kioku Artwork.png](https://exedra.wiki/w/images/thumb/f/f0/Final_Fatebloom_Kioku_Artwork.png/299px-Final_Fatebloom_Kioku_Artwork.png)](https://exedra.wiki/wiki/File:Final_Fatebloom_Kioku_Artwork.png "Final Fatebloom Kioku Artwork.png")

Japanese Name
ファイナル・フェイトブルーム
Character
[Fuka Higure](https://exedra.wiki/wiki/Fuka_Higure "Fuka Higure")
Rarity
![](https://exedra.wiki/w/images/thumb/e/ef/Rarity_Icon.png/20px-Rarity_Icon.png)![](https://exedra.wiki/w/images/thumb/e/ef/Rarity_Icon.png/20px-Rarity_Icon.png)![](https://exedra.wiki/w/images/thumb/e/ef/Rarity_Icon.png/20px-Rarity_Icon.png)![](https://exedra.wiki/w/images/thumb/e/ef/Rarity_Icon.png/20px-Rarity_Icon.png)![](https://exedra.wiki/w/images/thumb/e/ef/Rarity_Icon.png/20px-Rarity_Icon.png)
Element
[![](https://exedra.wiki/w/images/thumb/7/79/Dark_Element_Icon.png/30px-Dark_Element_Icon.png)](https://exedra.wiki/wiki/Special:MyLanguage/Dark "Special:MyLanguage/Dark") [Dark](https://exedra.wiki/wiki/Dark "Dark")
Role
[![](https://exedra.wiki/w/images/thumb/7/75/Breaker_Role_Icon.png/30px-Breaker_Role_Icon.png)](https://exedra.wiki/wiki/Special:MyLanguage/Breaker "Special:MyLanguage/Breaker") [Breaker](https://exedra.wiki/wiki/Breaker "Breaker")
ID
11460101
Release Date
March 27, 2026
How to Obtain
Exclusive
[Break Gauge (PvP)](https://exedra.wiki/wiki/Break_Gauge "Break Gauge")
150
[Targeting weight](https://exedra.wiki/wiki/Targeting "Targeting")
5

**Final Fatebloom** is an Exclusive [Kioku](https://exedra.wiki/wiki/Kioku "Kioku") for [Fuka Higure](https://exedra.wiki/wiki/Fuka_Higure "Fuka Higure") obtained from limited [Fate Weaves](https://exedra.wiki/wiki/Fate_Weaves "Fate Weaves").

## Kioku Details

The maxed enhancement values shown reflect the stats and skill effects at max ascension, max level, max Heartphials, and max Magic level.

### Stats

|Upgrade|HP|ATK|DEF|Crit Rate|Crit DMG|SPD|
|---|---|---|---|---|---|---|
|Base|331|94|112|5%|10%|114|
|[Lvl.](https://exedra.wiki/wiki/Kiokus/Level "Kiokus/Level")|6,832|2,064|2,464|N/A|   |   |
|Ascension|683|206|246|N/A|   |   |
|[Heartphial Lvl.](https://exedra.wiki/wiki/Heartphial "Heartphial")|270|120|120|N/A|   |   |
|[Magic Lvl.](https://exedra.wiki/wiki/Kiokus/Magic_Level "Kiokus/Magic Level")|3,150|1,236|1,236|5%|10%|N/A|
|Total|10,935|3,626|4,066|10%|20%|114|

### Skills

**Select lvl:**

|Icon|Type|Name|Effect|
|---|---|---|---|
|[![](https://exedra.wiki/w/images/thumb/a/a1/Special_Attack_Skill_Icon.png/30px-Special_Attack_Skill_Icon.png)](https://exedra.wiki/wiki/File:Special_Attack_Skill_Icon.png)|**Special Attack**<br>All-Target Attack|Final Fatebloom<br>ファイナル・フェイトブルーム|Deals 280% dark DMG to all enemies, and increases targets' incoming critical rate by 10% (2 turns).<br>Applies Abyssal Rose to self (2 turns), and grants 2 Magic.<br><br>Abyssal Rose:<br>Increases SPD by 20% and decreases DMG taken by 10%.<br><br>At 10 Magic:<br>Grants 1 SP.<br>Grants 10 MP to Attacker allies.<br>Grants extra action to self, and consumes 10 Magic.<br>* Magic does not increase.<br>Break Gauge Depletion: 113<br>[MP Gain](https://exedra.wiki/wiki/MP "MP"): 5<br>Cost: 90 MP<br>Effects: [Magic Consumed](https://exedra.wiki/wiki/Magic_Consumed "Magic Consumed"), [DMG (ATK)](https://exedra.wiki/wiki/DMG_\(ATK\) "DMG (ATK)"), [DMG Taken-](https://exedra.wiki/wiki/DMG_Taken- "DMG Taken-"), [Magic Added](https://exedra.wiki/wiki/Magic_Added "Magic Added"), [MP Gained](https://exedra.wiki/wiki/MP_Gained "MP Gained"), [SP Obtained](https://exedra.wiki/wiki/SP_Obtained "SP Obtained"), [Extra Action](https://exedra.wiki/wiki/Extra_Action "Extra Action"), [Unique Buff](https://exedra.wiki/wiki/Unique_Buff "Unique Buff"), [Inc. Crit Rate+](https://exedra.wiki/wiki/Inc._Crit_Rate%2B "Inc. Crit Rate+"), [SPD+](https://exedra.wiki/wiki/SPD%2B "SPD+")|
|Do<br>DMG_ATK<br>Element: Dark<br>Range: All<br>Damage: 280%<br>Break Gauge Depletion: 113<br>---<br>Do<br>UP_RCV_CTR_RATIO<br>Range: All<br>Turn: 2<br>Amount: 10%<br>---<br>If<br>Self.Magic == 10<br>Do<br>GAIN_SP_FIXED<br>Range: Self<br>Amount: 1<br>---<br>If<br>Self.Magic == 10<br>Do<br>RE_ACTION_TURN_UNIT_ACT<br>Range: Self<br>---<br>Do<br>UNIQUE_BUFF<br>Range: Self<br>Turn: 2<br>Unique Skill ID: 18<br>---<br>If<br>Self.Magic == 10<br>Do<br>CONSUME_CHARGE_POINT<br>Range: Self<br>Amount: 10<br>---<br>If<br>EachTarget.Role == Attacker<br>& Self.Magic == 10<br>Do<br>GAIN_EP_FIXED<br>Range: All<br>Amount: 10<br>---<br>If<br>Self.Magic < 10<br>Do<br>GAIN_CHARGE_POINT<br>Range: Self<br>Amount: 2|   |   |   |
|[![](https://exedra.wiki/w/images/thumb/a/a2/Attack_All_Skill_Icon.png/30px-Attack_All_Skill_Icon.png)](https://exedra.wiki/wiki/File:Attack_All_Skill_Icon.png)|**Battle Skill**<br>All-Target Attack|Rose Snap<br>ローズ・スナップ|While Abyssal Rose is not applied:<br>Deals 135% dark DMG to all enemies.<br>Grants 2 Magic to self.<br><br>While Abyssal Rose is applied:<br>On battle skill activation, increases own break gauge depletion on Battle Skill (5).<br>Deals 155% dark DMG to all enemies.<br>Grants 10 MP and 2 Magic to self.<br>Break Gauge Depletion: 42<br>[MP Gain](https://exedra.wiki/wiki/MP "MP"): 30<br>Effects: [DMG (ATK)](https://exedra.wiki/wiki/DMG_\(ATK\) "DMG (ATK)"), [Magic Added](https://exedra.wiki/wiki/Magic_Added "Magic Added")|
|Do<br>DMG_ATK<br>Element: Dark<br>Range: All<br>Damage: 135%<br>Break Gauge Depletion: 42<br>---<br>Do<br>GAIN_CHARGE_POINT<br>Range: Self<br>Amount: 2|   |   |   |
|[![](https://exedra.wiki/w/images/thumb/f/fe/Basic_Attack_Skill_Icon.png/30px-Basic_Attack_Skill_Icon.png)](https://exedra.wiki/wiki/File:Basic_Attack_Skill_Icon.png)|**Basic Attack**<br>Single-Target Attack|—|Deals 100% dark DMG to a single enemy.<br>Grants 1 Magic to self.<br>Break Gauge Depletion: 24<br>[MP Gain](https://exedra.wiki/wiki/MP "MP"): 15<br>Effects: [DMG (ATK)](https://exedra.wiki/wiki/DMG_\(ATK\) "DMG (ATK)"), [Magic Added](https://exedra.wiki/wiki/Magic_Added "Magic Added")|
|Do<br>DMG_ATK<br>Element: Dark<br>Range: Target<br>Damage: 100%<br>Break Gauge Depletion: 24<br>---<br>Do<br>GAIN_CHARGE_POINT<br>Range: Self<br>Amount: 1|   |   |   |
|[![](https://exedra.wiki/w/images/thumb/0/04/Passive_Buff_Skill_Icon.png/30px-Passive_Buff_Skill_Icon.png)](https://exedra.wiki/wiki/File:Passive_Buff_Skill_Icon.png)|**Ability**|Quickness Accele<br>クイックアクセル|At battle start, sets Magic to 6/10, advances action order by 60%, and grants 60 MP.<br><br>On dark DMG dealt to an enemy by self or ally:<br>Decreases all enemies' dark RES by 2% (2 turns / Stacks 5 times).<br>* Only applies to basic attack / battle skill / special attack.<br>Effects: [Generate Magic](https://exedra.wiki/wiki/Generate_Magic "Generate Magic"), [Element RES-](https://exedra.wiki/wiki/Element_RES- "Element RES-"), [MP Gained](https://exedra.wiki/wiki/MP_Gained "MP Gained"), [Haste](https://exedra.wiki/wiki/Haste "Haste"), [Battle Skill Switch](https://exedra.wiki/wiki/Battle_Skill_Switch "Battle Skill Switch")|
|On<br>BATTLE_START<br>Do<br>CHARGE<br>Range: Self<br>Amount: 6<br>Max Stacks: 10<br>---<br>On<br>BATTLE_START<br>Do<br>HASTE<br>Range: Self<br>Amount: 60%<br>---<br>On<br>BATTLE_START<br>Do<br>GAIN_EP_FIXED<br>Range: Self<br>Amount: 60<br>---<br>On<br>ATTACK_END<br>If<br>Actor.Element == Dark<br>& Actor.IsFriend<br>& OpponentTeam.TotalDamage >= 1<br>& ActorSkillType == Basic Attack<br>or<br>Actor.Element == Dark<br>& Actor.IsFriend<br>& OpponentTeam.TotalDamage >= 1<br>& ActorSkillType == Battle Skill<br>or<br>Actor.Element == Dark<br>& Actor.IsFriend<br>& OpponentTeam.TotalDamage >= 1<br>& ActorSkillType == Special Attack<br>Do<br>DWN_ELEMENT_RESIST_ACCUM_RATIO<br>Element: Dark<br>Range: All<br>Turn: 2<br>Amount: 2%<br>Max Stacks: 5<br>---<br>On<br>BATTLE_START<br>Do<br>UP_SPD_RATIO<br>Range: Self<br>Amount: 20%<br>Effect Conditions:<br>Abyssal Rose in Self.UniqueState<br>---<br>On<br>BATTLE_START<br>Do<br>DWN_RCV_DMG_RATIO<br>Range: Self<br>Amount: 10%<br>Effect Conditions:<br>Abyssal Rose in Self.UniqueState<br>---<br>On<br>BATTLE_START<br>Do<br>SWITCH_SKILL<br>Element: Dark<br>Range: Self<br>Switches To: Rose Smite<br>Visual Effect: 1<br>Replaces: Battle Skill<br>Effect Conditions:<br>Abyssal Rose in Self.UniqueState<br>---<br>Conditional Skills:<br>7008 (Rose Smite - Switch Skill, replaces Battle Skill):<br>Do<br>DMG_ATK<br>Element: Dark<br>Range: All<br>Damage: 155%<br>Break Gauge Depletion: 47<br>---<br>Do<br>GAIN_EP_FIXED<br>Range: Self<br>Amount: 10<br>---<br>Do<br>GAIN_CHARGE_POINT<br>Range: Self<br>Amount: 2|   |   |   |
|[![](https://exedra.wiki/w/images/thumb/b/b1/Support_Buff_Skill_Icon.png/30px-Support_Buff_Skill_Icon.png)](https://exedra.wiki/wiki/File:Support_Buff_Skill_Icon.png)|**Support Ability**|Haste Technique<br>ヘイストテクニカル|Equipped to Breaker:<br>Increases break gauge depletion (2), and increases basic attack break bonus by 30%.<br>On battle skill use, increases own SPD by 25% (2 turns).<br>Effects: [Break Multiplier UP](https://exedra.wiki/wiki/Break_Multiplier_UP "Break Multiplier UP"), [Break Gauge Depletion+](https://exedra.wiki/wiki/Break_Gauge_Depletion%2B "Break Gauge Depletion+"), [SPD+](https://exedra.wiki/wiki/SPD%2B "SPD+")|
|On<br>BATTLE_START<br>Do<br>UP_GIV_BREAK_POINT_DMG_FIXED<br>Range: Self<br>Amount: 2<br>---<br>On<br>BATTLE_START<br>Do<br>UP_BREAK_DAMAGE_RECEIVE_RATIO<br>Range: Self<br>Amount: 30%<br>Effect Conditions:<br>ActorSkillType == Basic Attack<br>& Self.IsActor<br>---<br>On<br>ATTACK_END<br>If<br>ActorSkillType == Battle Skill<br>& Self.IsActor<br>Do<br>UP_SPD_RATIO<br>Range: Self<br>Turn: 2<br>Amount: 25%|   |   |   |
|[![](https://exedra.wiki/w/images/thumb/c/c6/Unique_Crystalis_Icon.png/40px-Unique_Crystalis_Icon.png)](https://exedra.wiki/wiki/File:Unique_Crystalis_Icon.png)|**[Unique Crystalis Ability](https://exedra.wiki/wiki/Kiokus/Crystalis_Abilities "Kiokus/Crystalis Abilities")**|If There's No Other Way, Fine<br>仕方ないからやりあおう|Increases break gauge depletion (5), and increases break bonus by 30%.<br><br>While Abyssal Rose is applied:<br>Decreases DMG taken by 10%.<br>Effects: [DMG Taken-](https://exedra.wiki/wiki/DMG_Taken- "DMG Taken-"), [Break Multiplier UP](https://exedra.wiki/wiki/Break_Multiplier_UP "Break Multiplier UP"), [Break Gauge Depletion+](https://exedra.wiki/wiki/Break_Gauge_Depletion%2B "Break Gauge Depletion+")|
|On<br>BATTLE_START<br>Do<br>UP_GIV_BREAK_POINT_DMG_FIXED<br>Range: Self<br>Amount: 5<br>---<br>On<br>BATTLE_START<br>Do<br>UP_BREAK_DAMAGE_RECEIVE_RATIO<br>Range: Self<br>Amount: 30%<br>---<br>On<br>BATTLE_START<br>Do<br>DWN_RCV_DMG_RATIO<br>Range: Self<br>Amount: 10%<br>Effect Conditions:<br>Abyssal Rose in Self.UniqueState|   |   |   |

### Ascensions

|Ascension|Effect|
|---|---|
|![](https://exedra.wiki/w/images/thumb/f/f6/On_Ascension_Icon.png/30px-On_Ascension_Icon.png)![](https://exedra.wiki/w/images/thumb/f/f6/Off_Ascension_Icon.png/30px-Off_Ascension_Icon.png)![](https://exedra.wiki/w/images/thumb/f/f6/Off_Ascension_Icon.png/30px-Off_Ascension_Icon.png)![](https://exedra.wiki/w/images/thumb/f/f6/Off_Ascension_Icon.png/30px-Off_Ascension_Icon.png)![](https://exedra.wiki/w/images/thumb/f/f6/Off_Ascension_Icon.png/30px-Off_Ascension_Icon.png)|Increases HP/ATK/DEF by 2%.<br>Increases break gauge depletion (5), and on enemy break, increases SPD by 20% (2 turns).<br>Effects: [Break Gauge Depletion+](https://exedra.wiki/wiki/Break_Gauge_Depletion%2B "Break Gauge Depletion+"), [SPD+](https://exedra.wiki/wiki/SPD%2B "SPD+")|
|On<br>BATTLE_START<br>Do<br>UP_GIV_BREAK_POINT_DMG_FIXED<br>Range: Self<br>Amount: 5<br>---<br>On<br>ATTACK_END<br>If<br>OpponentTeam.BreakUnitCount >= 1<br>Do<br>UP_SPD_RATIO<br>Range: Self<br>Turn: 2<br>Amount: 20%|   |
|![](https://exedra.wiki/w/images/thumb/f/f6/On_Ascension_Icon.png/30px-On_Ascension_Icon.png)![](https://exedra.wiki/w/images/thumb/f/f6/On_Ascension_Icon.png/30px-On_Ascension_Icon.png)![](https://exedra.wiki/w/images/thumb/f/f6/Off_Ascension_Icon.png/30px-Off_Ascension_Icon.png)![](https://exedra.wiki/w/images/thumb/f/f6/Off_Ascension_Icon.png/30px-Off_Ascension_Icon.png)![](https://exedra.wiki/w/images/thumb/f/f6/Off_Ascension_Icon.png/30px-Off_Ascension_Icon.png)|Increases HP/ATK/DEF by 2%.<br>At battle start, grants 2 Magic.<br>Grants 1 additional Magic from basic attack.<br>On own special attack, increases all allies' ATK by 20% (2 turns).<br>Effects: [Magic Added](https://exedra.wiki/wiki/Magic_Added "Magic Added"), [ATK+](https://exedra.wiki/wiki/ATK%2B "ATK+")|
|On<br>BATTLE_START<br>Do<br>GAIN_CHARGE_POINT<br>Range: Self<br>Amount: 2<br>---<br>On<br>ATTACK_END<br>If<br>ActorSkillType == Basic Attack<br>& Self.IsActor<br>Do<br>GAIN_CHARGE_POINT<br>Range: Self<br>Amount: 1<br>---<br>On<br>ATTACK_END<br>If<br>ActorSkillType == Special Attack<br>& Self.IsActor<br>Do<br>UP_ATK_RATIO<br>Range: All<br>Turn: 2<br>Amount: 20%|   |
|![](https://exedra.wiki/w/images/thumb/f/f6/On_Ascension_Icon.png/30px-On_Ascension_Icon.png)![](https://exedra.wiki/w/images/thumb/f/f6/On_Ascension_Icon.png/30px-On_Ascension_Icon.png)![](https://exedra.wiki/w/images/thumb/f/f6/On_Ascension_Icon.png/30px-On_Ascension_Icon.png)![](https://exedra.wiki/w/images/thumb/f/f6/Off_Ascension_Icon.png/30px-Off_Ascension_Icon.png)![](https://exedra.wiki/w/images/thumb/f/f6/Off_Ascension_Icon.png/30px-Off_Ascension_Icon.png)|Increases HP/ATK/DEF by 2%.<br>Increases Special Attack Lvl. Cap by 3.|
|![](https://exedra.wiki/w/images/thumb/f/f6/On_Ascension_Icon.png/30px-On_Ascension_Icon.png)![](https://exedra.wiki/w/images/thumb/f/f6/On_Ascension_Icon.png/30px-On_Ascension_Icon.png)![](https://exedra.wiki/w/images/thumb/f/f6/On_Ascension_Icon.png/30px-On_Ascension_Icon.png)![](https://exedra.wiki/w/images/thumb/f/f6/On_Ascension_Icon.png/30px-On_Ascension_Icon.png)![](https://exedra.wiki/w/images/thumb/f/f6/Off_Ascension_Icon.png/30px-Off_Ascension_Icon.png)|Increases HP/ATK/DEF by 2%.<br>On enemy break, advances all allies' action order by 20%.<br>Effects: [Haste](https://exedra.wiki/wiki/Haste "Haste")|
|On<br>ATTACK_END<br>If<br>OpponentTeam.BreakUnitCount >= 1<br>Do<br>HASTE<br>Range: All<br>Amount: 20%|   |
|![](https://exedra.wiki/w/images/thumb/f/f6/On_Ascension_Icon.png/30px-On_Ascension_Icon.png)![](https://exedra.wiki/w/images/thumb/f/f6/On_Ascension_Icon.png/30px-On_Ascension_Icon.png)![](https://exedra.wiki/w/images/thumb/f/f6/On_Ascension_Icon.png/30px-On_Ascension_Icon.png)![](https://exedra.wiki/w/images/thumb/f/f6/On_Ascension_Icon.png/30px-On_Ascension_Icon.png)![](https://exedra.wiki/w/images/thumb/f/f6/On_Ascension_Icon.png/30px-On_Ascension_Icon.png)|Increases HP/ATK/DEF by 2%.<br>Increases Special Attack Lvl. Cap by 3.|

## Kioku Spotlight

[![](https://exedra.wiki/w/images/thumb/0/04/Final_Fatebloom_Kioku_Spotlight.png/380px-Final_Fatebloom_Kioku_Spotlight.png)](https://exedra.wiki/wiki/File:Final_Fatebloom_Kioku_Spotlight.png)
