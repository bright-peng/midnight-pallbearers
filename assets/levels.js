/* Biomes, difficulty labels and the 24 fixed level definitions. */
'use strict';

const MidnightLevels = (() => {
  const BIOMES = {
    town: {
      id: 'town',
      name: '维多利亚坍塌古镇',
      skyTop: '#0b0d14',
      skyBot: '#1d222e',
      tex: 'cobble',
      stroke: '#464b59',
      weather: 'fog',
      accent: '#c8a463'
    },
    mud: {
      id: 'mud',
      name: '泥泞断沟沼泽',
      skyTop: '#0a0e0e',
      skyBot: '#1c2420',
      tex: 'mud',
      stroke: '#4d3b26',
      weather: 'rain',
      accent: '#84a98c'
    },
    mountain: {
      id: 'mountain',
      name: '险峻绝壁山道',
      skyTop: '#0b0e17',
      skyBot: '#212736',
      tex: 'rock',
      stroke: '#586070',
      weather: 'ash',
      accent: '#94a3b8'
    },
    storm: {
      id: 'storm',
      name: '暴风雷霆墓园',
      skyTop: '#06080f',
      skyBot: '#151a28',
      tex: 'storm',
      stroke: '#475066',
      weather: 'storm',
      accent: '#818cf8'
    }
  };

  BIOMES.steps = { ...BIOMES.town, id: 'steps', name: '钟楼阶梯', accent: '#d9b189' };
  BIOMES.river = { ...BIOMES.mud, id: 'river', name: '月下河道', skyTop: '#071514', skyBot: '#1c302e', accent: '#8fc4bb' };

  BIOMES.mix = { ...BIOMES.town, id: 'mix', name: '午夜混搭挑战', accent: '#d7bd8c' };
  const DIFF_TIERS = {
    1: { label: '入门', color: '#4ade80', bg: 'rgba(20, 83, 45, 0.55)' },
    2: { label: '普通', color: '#a3e635', bg: 'rgba(63, 98, 18, 0.55)' },
    3: { label: '困难', color: '#fbbf24', bg: 'rgba(120, 53, 15, 0.55)' },
    4: { label: '险峻', color: '#fb923c', bg: 'rgba(154, 52, 18, 0.6)' },
    5: { label: '地狱', color: '#f87171', bg: 'rgba(127, 29, 29, 0.65)' },
    6: { label: '绝境', color: '#fb7185', bg: 'rgba(136, 19, 55, 0.78)' }
  };

  // Four Regions in Progressive Order: 沼泽(mud) -> 山道(mountain) -> 墓园(storm) -> 古镇(town)
  // All 20 original levels preserved + 4 brutal Regional Finale Boss Levels (6, 12, 18, 24)
  const LEVEL_DEFS = [
    // Region 1: Muddy Chasm Swamp (1-6)
    { id: 1,  diff: 1, name: '腐泥滑坡',   biome: 'mud', len: 10800, wind: 0.08, boulders: 0, pool: ['mud', 'arch', 'gap', 'bridge', 'descent'], desc: '湿滑泥坡与低矮朽木门廊，初试抬棺默契' },
    { id: 2,  diff: 1, name: '朽木吊桥',   biome: 'mud', len: 11400, wind: 0.15, boulders: 0, pool: ['mud', 'manhole', 'bridge', 'seesaw', 'gap', 'climb'], desc: '沼泽暗井、摇晃独木桥与平衡跷跷板' },
    { id: 3,  diff: 2, name: '沉陷石墩',   biome: 'mud', len: 12000, wind: 0.22, boulders: 0, pool: ['mud', 'arch', 'pillars', 'crumble', 'gap', 'bridge'], desc: '泥泞起跳连续跃过石墩与低矮木拱' },
    { id: 4,  diff: 2, name: '暗河滑轮',   biome: 'mud', len: 12600, wind: 0.28, boulders: 0, pool: ['mud', 'manhole', 'lift', 'seesaw', 'crumble', 'descent'], desc: '沼泽升降台与深渊急降考验' },
    { id: 5,  diff: 3, name: '黑水死渊',   biome: 'mud', len: 13400, wind: 0.35, boulders: 0, pool: ['mud', 'arch', 'pillars', 'lift', 'crumble', 'seesaw', 'gap'], desc: '沼泽深处连环泥沟断桥' },
    { id: 6,  diff: 4, boss: true, name: '腐沼鬼门关', biome: 'mud', len: 14800, wind: 0.55, boulders: 0, pool: ['gauntlet', 'mud', 'crumble', 'pillars', 'seesaw', 'lift', 'arch', 'manhole'], desc: '沼泽终极试炼·连环泥滑断崖与极速危石' },

    // Region 2: Sheer Mountain Cliffs (7-12)
    { id: 7,  diff: 2, name: '鹰嘴陡崖',   biome: 'mountain', len: 11800, wind: 0.25, boulders: 1, pool: ['climb', 'arch', 'descent', 'gap', 'stairs', 'bridge'], desc: '陡峭绝壁攀爬、山洞矮拱与零星滚石' },
    { id: 8,  diff: 2, name: '碎岩栈道',   biome: 'mountain', len: 12400, wind: 0.35, boulders: 1, pool: ['crumble', 'pillars', 'arch', 'climb', 'gap', 'descent'], desc: '踩踏即碎的悬崖危岩与低矮岩拱' },
    { id: 9,  diff: 3, name: '千仞索桥',   biome: 'mountain', len: 13200, wind: 0.45, boulders: 1, pool: ['bridge', 'seesaw', 'lift', 'climb', 'gap', 'arch'], desc: '强风索桥与绝壁木质升降机' },
    { id: 10, diff: 3, name: '落石天梯',   biome: 'mountain', len: 13800, wind: 0.52, boulders: 1, pool: ['stairs', 'crumble', 'pillars', 'lift', 'descent', 'arch'], desc: '滚石呼啸的险峻连续石阶天梯' },
    { id: 11, diff: 4, name: '断魂山脊',   biome: 'mountain', len: 14600, wind: 0.65, boulders: 1, pool: ['climb', 'descent', 'pillars', 'crumble', 'seesaw', 'lift', 'arch'], desc: '万丈绝壁山脊极速冲刺' },
    { id: 12, diff: 5, boss: true, name: '绝壁阎罗峰', biome: 'mountain', len: 16000, wind: 0.88, boulders: 2, pool: ['gauntlet', 'climb', 'descent', 'crumble', 'pillars', 'seesaw', 'lift', 'arch'], desc: '山道终极试炼·密集滚石暴雨与千仞碎岩绝壁' },

    // Region 3: Storm Graveyard (13-18)
    { id: 13, diff: 3, name: '雷鸣荒冢',   biome: 'storm', len: 12800, wind: 0.62, boulders: 1, pool: ['manhole', 'arch', 'gap', 'bridge', 'crumble', 'mud'], desc: '狂风骤雨、墓道暗井与铁刺石拱' },
    { id: 14, diff: 3, name: '电闪危崖',   biome: 'storm', len: 13500, wind: 0.74, boulders: 1, pool: ['arch', 'pillars', 'seesaw', 'crumble', 'descent', 'gap'], desc: '闪电与强阵风吹袭下的绝壁石柱跳跃' },
    { id: 15, diff: 4, name: '哀嚎吊篮',   biome: 'storm', len: 14200, wind: 0.85, boulders: 1, pool: ['manhole', 'lift', 'bridge', 'crumble', 'stairs', 'mud'], desc: '暴风中的高空滑轮吊篮与晃动断桥' },
    { id: 16, diff: 4, name: '末日送葬路', biome: 'storm', len: 15000, wind: 0.96, boulders: 1, pool: ['manhole', 'arch', 'pillars', 'crumble', 'seesaw', 'lift', 'mud'], desc: '雷暴墓园全机关极限复合考验' },
    { id: 17, diff: 5, name: '深渊圣墓',   biome: 'storm', len: 15800, wind: 1.12, boulders: 1, pool: ['manhole', 'arch', 'gap', 'climb', 'descent', 'pillars', 'crumble', 'seesaw', 'bridge', 'lift', 'mud'], desc: '暴风核心区·史诗级长途护送' },
    { id: 18, diff: 6, boss: true, name: '雷暴万骨窟', biome: 'storm', len: 17200, wind: 1.35, boulders: 2, pool: ['gauntlet', 'manhole', 'arch', 'crumble', 'pillars', 'seesaw', 'lift', 'mud'], desc: '墓园终极试炼·飓风雷霆、双倍落石与地狱连环阵' },

    // Region 4: Victorian Ruined Town (19-24)
    { id: 19, diff: 3, name: '坍塌高架桥', biome: 'town', len: 13000, wind: 0.35, boulders: 0, pool: ['manhole', 'arch', 'stairs', 'gap', 'bridge', 'climb'], desc: '重返维多利亚坍塌古镇，密集井盖与铁刺拱门' },
    { id: 20, diff: 4, name: '钟楼断巷',   biome: 'town', len: 13800, wind: 0.5, boulders: 1, pool: ['manhole', 'arch', 'stairs', 'seesaw', 'bridge', 'gap'], desc: '连续未盖井盖、低矮拱门蹲行与高空碎石' },
    { id: 21, diff: 4, name: '鼠疫石拱',   biome: 'town', len: 14500, wind: 0.65, boulders: 1, pool: ['arch', 'manhole', 'pillars', 'crumble', 'stairs', 'descent'], desc: '极低鼠疫石拱群、危石栈道与连环石柱' },
    { id: 22, diff: 5, name: '雾锁水渠',   biome: 'town', len: 15400, wind: 0.82, boulders: 1, pool: ['manhole', 'arch', 'lift', 'bridge', 'crumble', 'seesaw'], desc: '迷雾下水道明井群与高速悬崖木质升降台' },
    { id: 23, diff: 5, name: '老城大裂谷', biome: 'town', len: 16400, wind: 1.0, boulders: 2, pool: ['manhole', 'arch', 'gap', 'pillars', 'lift', 'crumble', 'stairs'], desc: '古镇崩裂大裂谷·全机关高强度复合考验' },
    { id: 24, diff: 6, boss: true, name: '血月大教堂终途', biome: 'town', len: 18500, wind: 1.45, boulders: 2, pool: ['gauntlet', 'manhole', 'arch', 'crumble', 'pillars', 'seesaw', 'lift', 'stairs', 'gap', 'descent'], desc: '全作终极总决战·18.5km 血月古镇终极死斗' },
    { id: 25, diff: 2, name: '钟楼石阶', biome: 'steps', wind: 0, boulders: 0,
      desc: '短石阶连着平台，先上台阶的人等一等搭档。石拱下两人一起蹲。',
      route: [['stairs', 6, -12], ['flat', 270], ['stairs', 5, 14], ['checkpoint'],
        ['stairs', 8, -11], ['flat', 260], ['arch'], ['checkpoint'],
        ['stairs', 7, 12], ['flat', 220], ['stairs', 5, -12]] },
    { id: 26, diff: 3, name: '月下渡河', biome: 'river', wind: 0, boulders: 0,
      desc: '浅滩有顺水也有逆水，顺流别冲太快，逆流一起发力。干地上有引魂灯。',
      route: [['ford', 480, 30, 68], ['checkpoint'], ['ford', 580, 43, -94],
        ['flat', 240], ['checkpoint'], ['ford', 650, 51, 90], ['flat', 260]] },
    { id: 27, diff: 2, name: '雾桥接力', biome: 'mix', wind: 0, boulders: 0,
      desc: '涉浅水、过晃桥再下石阶。桥上别急着甩开搭档。',
      route: [['ford', 280, 28, 58], ['bridge', 355], ['checkpoint'], ['stairs', 6, -11],
        ['bridge', 290], ['stairs', 5, 12], ['flat', 200]] },
    { id: 28, diff: 3, name: '钟塔同升', biome: 'mix', wind: 0, boulders: 0,
      desc: '两人都踏上升降台才会启动，等到位再一起离开。中途有矮拱和石阶。',
      route: [['elevator', 320, -32], ['checkpoint'], ['arch'], ['stairs', 4, 11],
        ['elevator', 350, 32], ['checkpoint'], ['flat', 190]] },
    { id: 29, diff: 3, name: '双灯闸门', biome: 'mix', wind: 0, boulders: 0,
      desc: '两个人各踩一块踏板，同一时间站稳，才会打开闸门。',
      route: [['duet'], ['stairs', 6, 11], ['checkpoint'], ['ford', 320, 32, -69],
        ['duet'], ['checkpoint'], ['arch'], ['flat', 160]] },
    { id: 30, diff: 4, name: '午夜大杂烩', biome: 'mix', wind: 0, boulders: 0,
      desc: '两人开闸后过逆流、走晃桥、钻矮拱，再乘台撤离。',
      route: [['stairs', 4, -12], ['duet'], ['checkpoint'], ['ford', 400, 42, -80], ['bridge', 350],
        ['checkpoint'], ['arch'], ['elevator', 340, -32], ['flat', 270], ['stairs', 7, 12]] }
  ];
  return { BIOMES, DIFF_TIERS, LEVEL_DEFS };
})();
