# Désintégration

<!-- Source: https://exedra.wiki/wiki/D%C3%A9sint%C3%A9gration | OldID: 132409 | Last Modified: 2026年11月19日 (木) 19:39 -->

Désintégration

[![Désintégration Kioku Artwork.png](https://exedra.wiki/w/images/thumb/6/68/D%C3%A9sint%C3%A9gration_Kioku_Artwork.png/299px-D%C3%A9sint%C3%A9gration_Kioku_Artwork.png)](https://exedra.wiki/wiki/File:D%C3%A9sint%C3%A9gration_Kioku_Artwork.png "Désintégration Kioku Artwork.png")

Japanese Name
デサンテグラシオン
Character
[Melissa de Vignolles](https://exedra.wiki/wiki/Melissa_de_Vignolles "Melissa de Vignolles")
Rarity
![](https://exedra.wiki/w/images/thumb/e/ef/Rarity_Icon.png/20px-Rarity_Icon.png)![](https://exedra.wiki/w/images/thumb/e/ef/Rarity_Icon.png/20px-Rarity_Icon.png)![](https://exedra.wiki/w/images/thumb/e/ef/Rarity_Icon.png/20px-Rarity_Icon.png)![](https://exedra.wiki/w/images/thumb/e/ef/Rarity_Icon.png/20px-Rarity_Icon.png)![](https://exedra.wiki/w/images/thumb/e/ef/Rarity_Icon.png/20px-Rarity_Icon.png)
Element
[![](https://exedra.wiki/w/images/thumb/9/97/Aqua_Element_Icon.png/30px-Aqua_Element_Icon.png)](https://exedra.wiki/wiki/Special:MyLanguage/Aqua "Special:MyLanguage/Aqua") [Aqua](https://exedra.wiki/wiki/Aqua "Aqua")
Role
[![](https://exedra.wiki/w/images/thumb/8/89/Debuffer_Role_Icon.png/30px-Debuffer_Role_Icon.png)](https://exedra.wiki/wiki/Special:MyLanguage/Debuffer "Special:MyLanguage/Debuffer") [Debuffer](https://exedra.wiki/wiki/Debuffer "Debuffer")
ID
11170101
Release Date
April 24, 2026
How to Obtain
Permanent
[Break Gauge (PvP)](https://exedra.wiki/wiki/Break_Gauge "Break Gauge")
165
[Targeting weight](https://exedra.wiki/wiki/Targeting "Targeting")
10

**Désintégration** is a [Kioku](https://exedra.wiki/wiki/Kioku "Kioku") for [Melissa de Vignolles](https://exedra.wiki/wiki/Melissa_de_Vignolles "Melissa de Vignolles") obtained from [Fate Weaves](https://exedra.wiki/wiki/Fate_Weaves "Fate Weaves").

## Kioku Details

The maxed enhancement values shown reflect the stats and skill effects at max ascension, max level, max Heartphials, and max Magic level.

### Stats

|Upgrade|HP|ATK|DEF|Crit Rate|Crit DMG|SPD|
|---|---|---|---|---|---|---|
|Base|279|109|104|5%|10%|114|
|[Lvl.](https://exedra.wiki/wiki/Kiokus/Level "Kiokus/Level")|5,766|2,398|2,288|N/A|   |   |
|Ascension|576|239|228|N/A|   |   |
|[Heartphial Lvl.](https://exedra.wiki/wiki/Heartphial "Heartphial")|270|120|120|N/A|   |   |
|[Magic Lvl.](https://exedra.wiki/wiki/Kiokus/Magic_Level "Kiokus/Magic Level")|3,150|1,236|1,236|5%|10%|N/A|
|Total|9,762|3,993|3,872|10%|20%|114|

### Skills

**Select lvl:**

|Icon|Type|Name|Effect|
|---|---|---|---|
|[![](https://exedra.wiki/w/images/thumb/a/a1/Special_Attack_Skill_Icon.png/30px-Special_Attack_Skill_Icon.png)](https://exedra.wiki/wiki/File:Special_Attack_Skill_Icon.png)|**Special Attack**<br>Single-Target Attack|Désintégration<br>デサンテグラシオン|Deals 300% aqua DMG to a single enemy, decreases target's DEF by 20% (2 turns), increases follow-up attack and counterattack DMG taken by 30% (2 turns), and also removes 1 buff effect.<br><br>While Surging Wrath is applied:<br>Increases Désintégration DMG to 330%, and removes 1 extra buff effect.<br>Removes Surging Wrath.<br>Break Gauge Depletion: 35, 35<br>[MP Gain](https://exedra.wiki/wiki/MP "MP"): 5<br>Cost: 90 MP<br>Effects: [DMG (ATK)](https://exedra.wiki/wiki/DMG_\(ATK\) "DMG (ATK)"), [DEF-](https://exedra.wiki/wiki/DEF- "DEF-"), [Buff Removed](https://exedra.wiki/wiki/Buff_Removed "Buff Removed"), [Unique Buff Stack Removed](https://exedra.wiki/wiki/Unique_Buff_Stack_Removed "Unique Buff Stack Removed"), [DMG Taken+](https://exedra.wiki/wiki/DMG_Taken%2B "DMG Taken+")|
|If<br>Surging Wrath not in Self.UniqueState<br>Do<br>DMG_ATK<br>Element: Aqua<br>Range: Target<br>Damage: 300%<br>---<br>If<br>Surging Wrath in Self.UniqueState<br>Do<br>DMG_ATK<br>Element: Aqua<br>Range: Target<br>Damage: 330%<br>---<br>Do<br>DWN_DEF_RATIO<br>Range: Target<br>Turn: 2<br>Amount: 20%<br>---<br>Do<br>UP_RCV_DMG_RATIO<br>Range: Target<br>Turn: 2<br>Amount: 30%<br>Effect Conditions:<br>ActorSkillType == Follow-up<br>---<br>If<br>Surging Wrath not in Self.UniqueState<br>Do<br>REMOVE_ALL_BUFF<br>Range: Target<br>Amount: 1<br>---<br>If<br>Surging Wrath in Self.UniqueState<br>Do<br>REMOVE_ALL_BUFF<br>Range: Target<br>Amount: 2<br>---<br>If<br>Surging Wrath in Self.UniqueState<br>Do<br>RESET_UNIQUE_BUFF<br>Range: Self<br>Unique Skill ID: 20|   |   |   |
|[![](https://exedra.wiki/w/images/thumb/f/fb/Attack_Skill_Icon.png/30px-Attack_Skill_Icon.png)](https://exedra.wiki/wiki/File:Attack_Skill_Icon.png)|**Battle Skill**<br>Single-Target Attack|Choc du Néant<br>ショック・ドゥ・ネアン|Deals 225% aqua DMG to a single enemy, increases target's DMG taken by 20% (2 turns), and also increases aqua DMG taken by 15% (2 turns).<br>Applies Surging Wrath to self (2 turns), and grants 3 Magic.<br><br>Surging Wrath:<br>On aqua DMG dealt to an enemy by self or ally, grants 3 MP.<br>* Only applies to basic attack / battle skill / special attack.<br>Break Gauge Depletion: 20<br>[MP Gain](https://exedra.wiki/wiki/MP "MP"): 30<br>Effects: [DMG (ATK)](https://exedra.wiki/wiki/DMG_\(ATK\) "DMG (ATK)"), [Magic Added](https://exedra.wiki/wiki/Magic_Added "Magic Added"), [MP Gained](https://exedra.wiki/wiki/MP_Gained "MP Gained"), [Unique Buff](https://exedra.wiki/wiki/Unique_Buff "Unique Buff"), [DMG Taken+](https://exedra.wiki/wiki/DMG_Taken%2B "DMG Taken+"), [DMG Taken+](https://exedra.wiki/wiki/DMG_Taken%2B "DMG Taken+")|
|Do<br>DMG_ATK<br>Element: Aqua<br>Range: Target<br>Damage: 225%<br>---<br>Do<br>UP_RCV_DMG_RATIO<br>Range: Target<br>Turn: 2<br>Amount: 20%<br>---<br>Do<br>UP_AIM_RCV_DMG_RATIO<br>Element: Aqua<br>Range: Target<br>Turn: 2<br>Amount: 15%<br>---<br>Do<br>UNIQUE_BUFF<br>Range: Self<br>Turn: 2<br>Unique Skill ID: 20<br>---<br>Do<br>GAIN_CHARGE_POINT<br>Range: Self<br>Amount: 3|   |   |   |
|[![](https://exedra.wiki/w/images/thumb/f/fe/Basic_Attack_Skill_Icon.png/30px-Basic_Attack_Skill_Icon.png)](https://exedra.wiki/wiki/File:Basic_Attack_Skill_Icon.png)|**Basic Attack**<br>Single-Target Attack|—|Deals 100% aqua DMG to a single enemy.<br>Grants 1 Magic to self.<br>Break Gauge Depletion: 10<br>[MP Gain](https://exedra.wiki/wiki/MP "MP"): 15<br>Effects: [DMG (ATK)](https://exedra.wiki/wiki/DMG_\(ATK\) "DMG (ATK)"), [Magic Added](https://exedra.wiki/wiki/Magic_Added "Magic Added")|
|Do<br>DMG_ATK<br>Element: Aqua<br>Range: Target<br>Damage: 100%<br>---<br>Do<br>GAIN_CHARGE_POINT<br>Range: Self<br>Amount: 1|   |   |   |
|[![](https://exedra.wiki/w/images/thumb/3/34/Follow-Up_Attack_Skill_Icon.png/30px-Follow-Up_Attack_Skill_Icon.png)](https://exedra.wiki/wiki/File:Follow-Up_Attack_Skill_Icon.png)|**Ability**|Crash Chase<br>クラッシュチェイス|At battle start, sets Magic to 5/10.<br>When own Magic reaches 10, triggers a follow-up attack.<br><br>On DMG dealt by allies other than self using battle skill:<br>Grants 2 Magic to self.<br><br>Follow-Up Attack:<br>Deals 135% aqua DMG to a single enemy, and decreases target's DEF by 5% (Stacks 3 times).<br>Consumes 10 Magic.<br>Break Gauge Depletion: 5<br>Effects: [Follow-Up Attack](https://exedra.wiki/wiki/Follow-Up_Attack "Follow-Up Attack"), [Generate Magic](https://exedra.wiki/wiki/Generate_Magic "Generate Magic"), [Magic Consumed](https://exedra.wiki/wiki/Magic_Consumed "Magic Consumed"), [DMG (ATK)](https://exedra.wiki/wiki/DMG_\(ATK\) "DMG (ATK)"), [DEF-](https://exedra.wiki/wiki/DEF- "DEF-"), [Magic Added](https://exedra.wiki/wiki/Magic_Added "Magic Added")|
|On<br>BATTLE_START<br>Do<br>CHARGE<br>Range: Self<br>Amount: 5<br>Max Stacks: 10<br>---<br>On<br>AFTER_PROCESS<br>If<br>Self.Magic == 10<br>Do<br>ADDITIONAL_SKILL_ACT<br>Range: Self<br>Skill ID: 652310<br>Target: Selected target<br>---<br>On<br>ATTACK_END<br>If<br>Actor.IsFriend<br>& OpponentTeam.TotalDamage >= 1<br>& ActorSkillType == Battle Skill<br>& Not Self.IsActor<br>Do<br>GAIN_CHARGE_POINT<br>Range: Self<br>Amount: 2<br>---<br>On<br>ATTACK_END<br>If<br>Actor.Element == Aqua<br>& Actor.IsFriend<br>& OpponentTeam.TotalDamage >= 1<br>& ActorSkillType == Basic Attack<br>& Surging Wrath in Self.UniqueState<br>or<br>Actor.Element == Aqua<br>& Actor.IsFriend<br>& OpponentTeam.TotalDamage >= 1<br>& ActorSkillType == Battle Skill<br>& Surging Wrath in Self.UniqueState<br>or<br>Actor.Element == Aqua<br>& Actor.IsFriend<br>& OpponentTeam.TotalDamage >= 1<br>& ActorSkillType == Special Attack<br>& Surging Wrath in Self.UniqueState<br>Do<br>GAIN_EP_FIXED<br>Range: Self<br>Amount: 3<br>---<br>Do<br>DMG_ATK<br>Element: Aqua<br>Range: Target<br>Damage: 135%<br>Break Gauge Depletion: 5<br>---<br>Do<br>DWN_DEF_ACCUM_RATIO<br>Range: Target<br>Amount: 5%<br>Max Stacks: 3<br>---<br>Do<br>CONSUME_CHARGE_POINT<br>Range: Self<br>Amount: 10<br>---<br>Conditional Skills:<br>652310 (Follow-up):<br>Do<br>DMG_ATK<br>Element: Aqua<br>Range: Target<br>Damage: 135%<br>Break Gauge Depletion: 5<br>---<br>Do<br>DWN_DEF_ACCUM_RATIO<br>Range: Target<br>Amount: 5%<br>Max Stacks: 3<br>---<br>Do<br>CONSUME_CHARGE_POINT<br>Range: Self<br>Amount: 10|   |   |   |
|[![](https://exedra.wiki/w/images/thumb/b/b1/Support_Buff_Skill_Icon.png/30px-Support_Buff_Skill_Icon.png)](https://exedra.wiki/wiki/File:Support_Buff_Skill_Icon.png)|**Support Ability**|Jammer Severity<br>ジャマーストリクト|Equipped to Debuffer:<br>Increases SPD by 10% and debuff hit rate by 20%.<br>Increases self-applied debuff effects by 10% (* excluding action order delay effects).<br>Effects: [Debuff Effect+](https://exedra.wiki/wiki/Debuff_Effect%2B "Debuff Effect+"), [Debuff Hit Rate+](https://exedra.wiki/wiki/Debuff_Hit_Rate%2B "Debuff Hit Rate+"), [SPD+](https://exedra.wiki/wiki/SPD%2B "SPD+")|
|On<br>BATTLE_START<br>Do<br>UP_SPD_RATIO<br>Range: Self<br>Amount: 10%<br>---<br>On<br>BATTLE_START<br>Do<br>UP_EFFECT_HIT_RATE_RATIO<br>Range: Self<br>Amount: 20%<br>---<br>On<br>BATTLE_START<br>Do<br>UP_DEBUFF_EFFECT_VALUE<br>Range: Self<br>Amount: 10%|   |   |   |
|[![](https://exedra.wiki/w/images/thumb/c/c6/Unique_Crystalis_Icon.png/40px-Unique_Crystalis_Icon.png)](https://exedra.wiki/wiki/File:Unique_Crystalis_Icon.png)|**[Unique Crystalis Ability](https://exedra.wiki/wiki/Kiokus/Crystalis_Abilities "Kiokus/Crystalis Abilities")**|I'll Make Sure You Pay<br>許す…ものかッ!!|Increases own follow-up attack DMG dealt by 40%.<br><br>On own follow-up attack:<br>Decreases target's all elemental RES by 2.5% (Stacks 4 times).<br>Effects: [Element RES-](https://exedra.wiki/wiki/Element_RES- "Element RES-"), [DMG Dealt+](https://exedra.wiki/wiki/DMG_Dealt%2B "DMG Dealt+")|
|On<br>BATTLE_START<br>Do<br>UP_GIV_DMG_RATIO<br>Range: Self<br>Amount: 40%<br>Effect Conditions:<br>ActorSkillType == Follow-up<br>---<br>On<br>ATTACK_END<br>If<br>Self.IsActor<br>& ActorSkillType == Follow-up<br>& EachTarget.IsAttacked<br>Do<br>DWN_ELEMENT_RESIST_ACCUM_RATIO<br>Range: All<br>Amount: 2.5%<br>Max Stacks: 4|   |   |   |

### Ascensions

|Ascension|Effect|
|---|---|
|![](https://exedra.wiki/w/images/thumb/f/f6/On_Ascension_Icon.png/30px-On_Ascension_Icon.png)![](https://exedra.wiki/w/images/thumb/f/f6/Off_Ascension_Icon.png/30px-Off_Ascension_Icon.png)![](https://exedra.wiki/w/images/thumb/f/f6/Off_Ascension_Icon.png/30px-Off_Ascension_Icon.png)![](https://exedra.wiki/w/images/thumb/f/f6/Off_Ascension_Icon.png/30px-Off_Ascension_Icon.png)![](https://exedra.wiki/w/images/thumb/f/f6/Off_Ascension_Icon.png/30px-Off_Ascension_Icon.png)|Increases HP/ATK/DEF by 2%.<br>Adds 1 turn to the duration of ailment and debuff effects applied (* excluding ailments that block actions).<br>Effects: [Debuff Turn Added](https://exedra.wiki/wiki/Debuff_Turn_Added "Debuff Turn Added")|
|On<br>BATTLE_START<br>Do<br>ADD_DEBUFF_TURN<br>Range: Self<br>Amount: 1|   |
|![](https://exedra.wiki/w/images/thumb/f/f6/On_Ascension_Icon.png/30px-On_Ascension_Icon.png)![](https://exedra.wiki/w/images/thumb/f/f6/On_Ascension_Icon.png/30px-On_Ascension_Icon.png)![](https://exedra.wiki/w/images/thumb/f/f6/Off_Ascension_Icon.png/30px-Off_Ascension_Icon.png)![](https://exedra.wiki/w/images/thumb/f/f6/Off_Ascension_Icon.png/30px-Off_Ascension_Icon.png)![](https://exedra.wiki/w/images/thumb/f/f6/Off_Ascension_Icon.png/30px-Off_Ascension_Icon.png)|Increases HP/ATK/DEF by 2%.<br>At battle start, increases SPD by 20% (1 turn).<br><br>On own follow-up attack:<br>Increases SPD by 20% (2 turns).<br><br>On battle skill use while Surging Wrath is applied:<br>Grants 10 MP.<br>Effects: [MP Gained](https://exedra.wiki/wiki/MP_Gained "MP Gained"), [SPD+](https://exedra.wiki/wiki/SPD%2B "SPD+")|
|On<br>BATTLE_START<br>Do<br>UP_SPD_RATIO<br>Range: Self<br>Turn: 1<br>Amount: 20%<br>---<br>On<br>ATTACK_END<br>If<br>Self.IsActor<br>& ActorSkillType == Follow-up<br>Do<br>UP_SPD_RATIO<br>Range: Self<br>Turn: 2<br>Amount: 20%<br>---<br>On<br>ATTACK_END<br>If<br>Surging Wrath in Self.UniqueState<br>& ActorSkillType == Battle Skill<br>& Self.IsActor<br>Do<br>GAIN_EP_FIXED<br>Range: Self<br>Amount: 10|   |
|![](https://exedra.wiki/w/images/thumb/f/f6/On_Ascension_Icon.png/30px-On_Ascension_Icon.png)![](https://exedra.wiki/w/images/thumb/f/f6/On_Ascension_Icon.png/30px-On_Ascension_Icon.png)![](https://exedra.wiki/w/images/thumb/f/f6/On_Ascension_Icon.png/30px-On_Ascension_Icon.png)![](https://exedra.wiki/w/images/thumb/f/f6/Off_Ascension_Icon.png/30px-Off_Ascension_Icon.png)![](https://exedra.wiki/w/images/thumb/f/f6/Off_Ascension_Icon.png/30px-Off_Ascension_Icon.png)|Increases HP/ATK/DEF by 2%.<br>Increases Special Attack Lvl. Cap by 3.|
|![](https://exedra.wiki/w/images/thumb/f/f6/On_Ascension_Icon.png/30px-On_Ascension_Icon.png)![](https://exedra.wiki/w/images/thumb/f/f6/On_Ascension_Icon.png/30px-On_Ascension_Icon.png)![](https://exedra.wiki/w/images/thumb/f/f6/On_Ascension_Icon.png/30px-On_Ascension_Icon.png)![](https://exedra.wiki/w/images/thumb/f/f6/On_Ascension_Icon.png/30px-On_Ascension_Icon.png)![](https://exedra.wiki/w/images/thumb/f/f6/Off_Ascension_Icon.png/30px-Off_Ascension_Icon.png)|Increases HP/ATK/DEF by 2%.<br>Increases ailment and debuff effects applied by 30% (* excluding action order delay effects).<br>Effects: [Debuff Effect+](https://exedra.wiki/wiki/Debuff_Effect%2B "Debuff Effect+")|
|On<br>BATTLE_START<br>Do<br>UP_DEBUFF_EFFECT_VALUE<br>Range: Self<br>Amount: 30%|   |
|![](https://exedra.wiki/w/images/thumb/f/f6/On_Ascension_Icon.png/30px-On_Ascension_Icon.png)![](https://exedra.wiki/w/images/thumb/f/f6/On_Ascension_Icon.png/30px-On_Ascension_Icon.png)![](https://exedra.wiki/w/images/thumb/f/f6/On_Ascension_Icon.png/30px-On_Ascension_Icon.png)![](https://exedra.wiki/w/images/thumb/f/f6/On_Ascension_Icon.png/30px-On_Ascension_Icon.png)![](https://exedra.wiki/w/images/thumb/f/f6/On_Ascension_Icon.png/30px-On_Ascension_Icon.png)|Increases HP/ATK/DEF by 2%.<br>Increases Special Attack Lvl. Cap by 3.|

## Kioku Spotlight

[![](https://exedra.wiki/w/images/thumb/5/52/D%C3%A9sint%C3%A9gration_Kioku_Spotlight.png/380px-D%C3%A9sint%C3%A9gration_Kioku_Spotlight.png)](https://exedra.wiki/wiki/File:D%C3%A9sint%C3%A9gration_Kioku_Spotlight.png)

## Change History

- April 24, 2026
    - Désintégration was released.
- June 29, 2026
    - Désintégration was added to Featured Fate Weaves.
- June 30, 2026
    - Désintégration was added to permanent Fate Weaves.
