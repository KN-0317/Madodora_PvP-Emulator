# Mito's Kioku

<!-- Source: https://exedra.wiki/wiki/Mito%27s_Kioku | OldID: 125492 | Last Modified: 2026年10月2日 (金) 10:23 -->

Mito's Kioku

[![Mito's Kioku Kioku Artwork.png](https://exedra.wiki/w/images/thumb/3/37/Mito%27s_Kioku_Kioku_Artwork.png/299px-Mito%27s_Kioku_Kioku_Artwork.png)](https://exedra.wiki/wiki/File:Mito%27s_Kioku_Kioku_Artwork.png "Mito's Kioku Kioku Artwork.png")

Japanese Name
みとのキオク
Character
[Mito Aino](https://exedra.wiki/wiki/Mito_Aino "Mito Aino")
Rarity
![](https://exedra.wiki/w/images/thumb/e/ef/Rarity_Icon.png/20px-Rarity_Icon.png)![](https://exedra.wiki/w/images/thumb/e/ef/Rarity_Icon.png/20px-Rarity_Icon.png)![](https://exedra.wiki/w/images/thumb/e/ef/Rarity_Icon.png/20px-Rarity_Icon.png)
Element
[![](https://exedra.wiki/w/images/thumb/2/26/Forest_Element_Icon.png/30px-Forest_Element_Icon.png)](https://exedra.wiki/wiki/Special:MyLanguage/Forest "Special:MyLanguage/Forest") [Forest](https://exedra.wiki/wiki/Forest "Forest")
Role
[![](https://exedra.wiki/w/images/thumb/8/89/Debuffer_Role_Icon.png/30px-Debuffer_Role_Icon.png)](https://exedra.wiki/wiki/Special:MyLanguage/Debuffer "Special:MyLanguage/Debuffer") [Debuffer](https://exedra.wiki/wiki/Debuffer "Debuffer")
ID
10710102
Release Date
March 27, 2025
How to Obtain
Permanent
[Break Gauge (PvP)](https://exedra.wiki/wiki/Break_Gauge "Break Gauge")
137
[Targeting weight](https://exedra.wiki/wiki/Targeting "Targeting")
10

**Mito's Kioku** is a [Kioku](https://exedra.wiki/wiki/Kioku "Kioku") for [Mito Aino](https://exedra.wiki/wiki/Mito_Aino "Mito Aino") obtained from [Fate Weaves](https://exedra.wiki/wiki/Fate_Weaves "Fate Weaves").

## Kioku Details

The maxed enhancement values shown reflect the stats and skill effects at max ascension, max level, max Heartphials, and max Magic level.

### Stats

|Upgrade|HP|ATK|DEF|Crit Rate|Crit DMG|SPD|
|---|---|---|---|---|---|---|
|Base|275|91|93|5%|10%|116|
|[Lvl.](https://exedra.wiki/wiki/Kiokus/Level "Kiokus/Level")|5,959|1,812|2,134|N/A|   |   |
|Ascension|595|181|213|N/A|   |   |
|[Heartphial Lvl.](https://exedra.wiki/wiki/Heartphial "Heartphial")|270|120|120|N/A|   |   |
|[Magic Lvl.](https://exedra.wiki/wiki/Kiokus/Magic_Level "Kiokus/Magic Level")|2,840|1,104|1,104|5%|10%|N/A|
|Total|9,664|3,217|3,571|10%|20%|116|

### Skills

**Select lvl:**

|Icon|Type|Name|Effect|
|---|---|---|---|
|[![](https://exedra.wiki/w/images/thumb/b/b9/Attack_Adjacent_Skill_Icon.png/30px-Attack_Adjacent_Skill_Icon.png)](https://exedra.wiki/wiki/File:Attack_Adjacent_Skill_Icon.png)|**Battle Skill**<br>DMG Taken UP|Admonishing Arrow<br>イマシメノヤ|Deals 160% forest DMG to a single enemy and 120% forest DMG to enemies in proximity.<br>Increases targets' DMG taken by 6% (2 turns).<br>Break Gauge Depletion: 15/10<br>Effects: [DMG (ATK)](https://exedra.wiki/wiki/DMG_\(ATK\) "DMG (ATK)"), [DMG Taken+](https://exedra.wiki/wiki/DMG_Taken%2B "DMG Taken+")|
|Do<br>DMG_ATK<br>Element: Forest<br>Range: Proximity<br>Damage: 160%<br>Proximity Damage: 120%<br>---<br>Do<br>UP_RCV_DMG_RATIO<br>Range: Proximity<br>Turn: 2<br>Amount: 6%|   |   |   |
|[![](https://exedra.wiki/w/images/thumb/f/fe/Basic_Attack_Skill_Icon.png/30px-Basic_Attack_Skill_Icon.png)](https://exedra.wiki/wiki/File:Basic_Attack_Skill_Icon.png)|**Basic Attack**<br>Single-Target Attack|—|Deals 100% forest DMG to a single enemy.<br>Break Gauge Depletion: 10<br>Effects: [DMG (ATK)](https://exedra.wiki/wiki/DMG_\(ATK\) "DMG (ATK)")|
|Do<br>DMG_ATK<br>Element: Forest<br>Range: Target<br>Damage: 100%|   |   |   |
|[![](https://exedra.wiki/w/images/thumb/0/04/Passive_Buff_Skill_Icon.png/30px-Passive_Buff_Skill_Icon.png)](https://exedra.wiki/wiki/File:Passive_Buff_Skill_Icon.png)|**Ability**|Haste<br>ヘイスト|Increases SPD by 15, and on DMG dealt by self, increases SPD by 5% (2 turns / Stacks 5 times).<br>Effects: [SPD+](https://exedra.wiki/wiki/SPD%2B "SPD+"), [SPD+](https://exedra.wiki/wiki/SPD%2B "SPD+")|
|On<br>BATTLE_START<br>Do<br>UP_SPD_FIXED<br>Range: Self<br>Amount: 15<br>---<br>On<br>ATTACK_END<br>If<br>OpponentTeam.TotalDamage >= 1<br>& Self.IsActor<br>Do<br>UP_SPD_ACCUM_RATIO<br>Range: Self<br>Turn: 2<br>Amount: 5%<br>Max Stacks: 5|   |   |   |
|[![](https://exedra.wiki/w/images/thumb/b/b1/Support_Buff_Skill_Icon.png/30px-Support_Buff_Skill_Icon.png)](https://exedra.wiki/wiki/File:Support_Buff_Skill_Icon.png)|**Support Ability**|Toughness<br>タフネス|Equipped to Debuffer:<br>Increases max HP by 5%.<br>Effects: [Max HP+](https://exedra.wiki/wiki/Max_HP%2B "Max HP+")|
|On<br>BATTLE_START<br>Do<br>UP_HP_RATIO<br>Range: Self<br>Amount: 5%|   |   |   |
|[![](https://exedra.wiki/w/images/thumb/c/c6/Unique_Crystalis_Icon.png/40px-Unique_Crystalis_Icon.png)](https://exedra.wiki/wiki/File:Unique_Crystalis_Icon.png)|**[Unique Crystalis Ability](https://exedra.wiki/wiki/Kiokus/Crystalis_Abilities "Kiokus/Crystalis Abilities")**|Let's Find a Four-Leaf Clover!<br>四つ葉のクローバーを探しに行こうよ！|Increases debuff effects applied by 20% (* excluding action order delay effects).<br>On battle skill use, decreases target's DEF by 5% (2 turns).<br>* Not affected by increases to debuff effects.<br>Effects: [DEF-](https://exedra.wiki/wiki/DEF- "DEF-"), [Debuff Effect+](https://exedra.wiki/wiki/Debuff_Effect%2B "Debuff Effect+")|
|On<br>BATTLE_START<br>Do<br>UP_DEBUFF_EFFECT_VALUE<br>Range: Self<br>Amount: 20%<br>---<br>On<br>ATTACK_END<br>If<br>ActorSkillType == Battle Skill<br>& EachTarget.IsAttacked<br>& Self.IsActor<br>Do<br>DWN_DEF_RATIO<br>Range: All<br>Turn: 2<br>Amount: 5%|   |   |   |

### Ascensions

|Ascension|Effect|
|---|---|
|![](https://exedra.wiki/w/images/thumb/f/f6/On_Ascension_Icon.png/30px-On_Ascension_Icon.png)![](https://exedra.wiki/w/images/thumb/f/f6/Off_Ascension_Icon.png/30px-Off_Ascension_Icon.png)![](https://exedra.wiki/w/images/thumb/f/f6/Off_Ascension_Icon.png/30px-Off_Ascension_Icon.png)![](https://exedra.wiki/w/images/thumb/f/f6/Off_Ascension_Icon.png/30px-Off_Ascension_Icon.png)![](https://exedra.wiki/w/images/thumb/f/f6/Off_Ascension_Icon.png/30px-Off_Ascension_Icon.png)|Increases HP/ATK/DEF by 2%.<br>At battle start, advances action order by 10%.<br>Effects: [Haste](https://exedra.wiki/wiki/Haste "Haste")|
|On<br>BATTLE_START<br>Do<br>HASTE<br>Range: Self<br>Amount: 10%|   |
|![](https://exedra.wiki/w/images/thumb/f/f6/On_Ascension_Icon.png/30px-On_Ascension_Icon.png)![](https://exedra.wiki/w/images/thumb/f/f6/On_Ascension_Icon.png/30px-On_Ascension_Icon.png)![](https://exedra.wiki/w/images/thumb/f/f6/Off_Ascension_Icon.png/30px-Off_Ascension_Icon.png)![](https://exedra.wiki/w/images/thumb/f/f6/Off_Ascension_Icon.png/30px-Off_Ascension_Icon.png)![](https://exedra.wiki/w/images/thumb/f/f6/Off_Ascension_Icon.png/30px-Off_Ascension_Icon.png)|Increases HP/ATK/DEF by 2%.<br>Increases SPD by 5.<br>Effects: [SPD+](https://exedra.wiki/wiki/SPD%2B "SPD+")|
|On<br>BATTLE_START<br>Do<br>UP_SPD_FIXED<br>Range: Self<br>Amount: 5|   |
|![](https://exedra.wiki/w/images/thumb/f/f6/On_Ascension_Icon.png/30px-On_Ascension_Icon.png)![](https://exedra.wiki/w/images/thumb/f/f6/On_Ascension_Icon.png/30px-On_Ascension_Icon.png)![](https://exedra.wiki/w/images/thumb/f/f6/On_Ascension_Icon.png/30px-On_Ascension_Icon.png)![](https://exedra.wiki/w/images/thumb/f/f6/Off_Ascension_Icon.png/30px-Off_Ascension_Icon.png)![](https://exedra.wiki/w/images/thumb/f/f6/Off_Ascension_Icon.png/30px-Off_Ascension_Icon.png)|Increases HP/ATK/DEF by 2%.<br>Increases debuff hit rate by 25%.<br>Effects: [Debuff Hit Rate+](https://exedra.wiki/wiki/Debuff_Hit_Rate%2B "Debuff Hit Rate+")|
|On<br>BATTLE_START<br>Do<br>UP_EFFECT_HIT_RATE_RATIO<br>Range: Self<br>Amount: 25%|   |
|![](https://exedra.wiki/w/images/thumb/f/f6/On_Ascension_Icon.png/30px-On_Ascension_Icon.png)![](https://exedra.wiki/w/images/thumb/f/f6/On_Ascension_Icon.png/30px-On_Ascension_Icon.png)![](https://exedra.wiki/w/images/thumb/f/f6/On_Ascension_Icon.png/30px-On_Ascension_Icon.png)![](https://exedra.wiki/w/images/thumb/f/f6/On_Ascension_Icon.png/30px-On_Ascension_Icon.png)![](https://exedra.wiki/w/images/thumb/f/f6/Off_Ascension_Icon.png/30px-Off_Ascension_Icon.png)|Increases HP/ATK/DEF by 2%.<br>Increases SPD by 10.<br>Effects: [SPD+](https://exedra.wiki/wiki/SPD%2B "SPD+")|
|On<br>BATTLE_START<br>Do<br>UP_SPD_FIXED<br>Range: Self<br>Amount: 10|   |
|![](https://exedra.wiki/w/images/thumb/f/f6/On_Ascension_Icon.png/30px-On_Ascension_Icon.png)![](https://exedra.wiki/w/images/thumb/f/f6/On_Ascension_Icon.png/30px-On_Ascension_Icon.png)![](https://exedra.wiki/w/images/thumb/f/f6/On_Ascension_Icon.png/30px-On_Ascension_Icon.png)![](https://exedra.wiki/w/images/thumb/f/f6/On_Ascension_Icon.png/30px-On_Ascension_Icon.png)![](https://exedra.wiki/w/images/thumb/f/f6/On_Ascension_Icon.png/30px-On_Ascension_Icon.png)|Increases HP/ATK/DEF by 2%.<br>Increases debuff hit rate by 25%.<br>Effects: [Debuff Hit Rate+](https://exedra.wiki/wiki/Debuff_Hit_Rate%2B "Debuff Hit Rate+")|
|On<br>BATTLE_START<br>Do<br>UP_EFFECT_HIT_RATE_RATIO<br>Range: Self<br>Amount: 25%|   |
