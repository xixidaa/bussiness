export const CATEGORY_ICONS = [
  { key: 'cigarettes', label: '香烟盒' },
  { key: 'wine', label: '酒瓶' },
  { key: 'toiletries', label: '洗手液' },
  { key: 'drinks', label: '饮料杯' },
  { key: 'snacks', label: '曲奇饼干' },
  { key: 'other', label: '四宫格' },
  { key: 'cookingOil', label: '食用油' },
  { key: 'fruit', label: '苹果' },
  { key: 'dairy', label: '牛奶盒' },
  { key: 'instantFood', label: '方便面' },
  { key: 'iceCream', label: '冰淇淋' },
  { key: 'beer', label: '啤酒杯' },
  { key: 'liquor', label: '白酒瓶' },
  { key: 'redWine', label: '红酒杯' },
  { key: 'water', label: '矿泉水' },
  { key: 'soda', label: '汽水罐' },
  { key: 'coffee', label: '咖啡杯' },
  { key: 'tea', label: '茶杯' },
  { key: 'bakery', label: '面包' },
  { key: 'candy', label: '糖果' },
  { key: 'frozen', label: '速冻食品' },
  { key: 'condiment', label: '调味瓶' },
  { key: 'rice', label: '米面' },
  { key: 'eggs', label: '鸡蛋' },
  { key: 'vegetables', label: '蔬菜' },
  { key: 'meat', label: '肉类' },
  { key: 'seafood', label: '水产' },
  { key: 'stationery', label: '文具' },
  { key: 'household', label: '家居清洁' },
  { key: 'pet', label: '宠物用品' }
];

export const CATEGORY_ICON_KEYS = CATEGORY_ICONS.map((icon) => icon.key);
export const CATEGORY_ICON_LABELS = Object.fromEntries(CATEGORY_ICONS.map((icon) => [icon.key, icon.label]));

export const DEFAULT_PRODUCT_CATEGORIES = [
  { name: '烟', iconKey: 'cigarettes' },
  { name: '白酒', iconKey: 'liquor' },
  { name: '啤酒', iconKey: 'beer' },
  { name: '日用品', iconKey: 'toiletries' },
  { name: '饮料', iconKey: 'drinks' },
  { name: '零食', iconKey: 'snacks' },
  { name: '其他', iconKey: 'other' }
];

export const DEFAULT_QUICK_CATEGORY_NAMES = ['烟', '白酒', '啤酒', '日用品', '饮料'];
export const QUICK_CATEGORY_LIMIT = DEFAULT_QUICK_CATEGORY_NAMES.length;

// 最近使用优先，再按默认顺序补齐。默认品类改名后，用商品管理中的其余品类补位。
export function resolveQuickCategories(categories, recent, limit = QUICK_CATEGORY_LIMIT) {
  const list = Array.isArray(categories) ? categories : [];
  const byId = new Map(list.map((item) => [item.id, item]));
  const result = [];
  const push = (item) => {
    if (item && byId.has(item.id) && result.length < limit && !result.some((entry) => entry.id === item.id)) {
      result.push(byId.get(item.id));
    }
  };
  (Array.isArray(recent) ? recent : []).forEach(push);
  DEFAULT_QUICK_CATEGORY_NAMES.map((name) => list.find((item) => item.name === name)).forEach(push);
  list.forEach(push);
  return result;
}

// 顺序即优先级：具体词在前，泛词在后，避免“水果”被“水”误判为饮料。
const ICON_RULES = [
  ['cigarettes', ['烟', '香烟', '烟草', '电子烟']],
  ['wine', ['白酒', '啤酒', '红酒', '黄酒', '洋酒', '果酒', '酒']],
  ['cookingOil', ['粮油', '食用油', '花生油', '菜籽油', '橄榄油', '调和油', '玉米油']],
  ['fruit', ['水果', '苹果', '香蕉', '橙子', '葡萄', '西瓜', '梨']],
  ['dairy', ['乳制品', '牛奶', '酸奶', '奶酪', '奶粉', '奶制品']],
  ['instantFood', ['方便食品', '方便面', '泡面', '速食', '自热']],
  ['iceCream', ['冷饮', '冰淇淋', '雪糕', '冰棍']],
  ['snacks', ['零食', '饼干', '薯片', '坚果', '辣条', '曲奇']],
  ['coffee', ['咖啡']],
  ['drinks', ['饮料', '矿泉水', '可乐', '雪碧', '汽水', '果汁', '奶茶', '饮用水', '纯净水', '果茶']],
  ['tea', ['茶叶', '茶']],
  ['toiletries', ['日用品', '日用', '洗护', '洗发', '沐浴', '洗手液', '纸巾', '洗衣液', '牙膏', '清洁用品']],
  ['other', ['其他', '其它', '通用']],
  ['bakery', ['烘焙', '面包', '蛋糕', '糕点']],
  ['candy', ['糖果', '巧克力']],
  ['frozen', ['速冻', '水饺', '汤圆', '冷冻']],
  ['condiment', ['调味', '酱油', '醋', '盐', '味精', '香料']],
  ['rice', ['米面', '大米', '面粉', '杂粮', '挂面']],
  ['eggs', ['蛋类', '鸡蛋', '鸭蛋', '鹌鹑蛋']],
  ['vegetables', ['蔬菜', '青菜', '白菜', '萝卜', '番茄', '土豆']],
  ['meat', ['肉类', '猪肉', '牛肉', '羊肉', '鸡肉']],
  ['seafood', ['水产', '海鲜', '鱼', '虾', '蟹']],
  ['stationery', ['文具', '办公', '本子']],
  ['household', ['家居', '清洁', '拖把', '扫把', '垃圾袋', '收纳']],
  ['pet', ['宠物', '猫粮', '狗粮']]
];

export function isValidCategoryIconKey(value) {
  return CATEGORY_ICON_KEYS.includes(value);
}

export function normalizeCategoryIconKey(value) {
  return isValidCategoryIconKey(value) ? value : 'other';
}

export function matchCategoryIcon(name) {
  const text = String(name || '').trim();
  if (!text) return 'other';
  for (const [key, keywords] of ICON_RULES) {
    if (keywords.some((keyword) => text.includes(keyword))) return key;
  }
  return 'other';
}

export function normalizeCategoryName(value) {
  return String(value ?? '').trim().replace(/\s+/g, ' ');
}

export function categoryIconSrc(iconKey, base = '/static/category-icons') {
  return `${String(base).replace(/\/$/, '')}/${normalizeCategoryIconKey(iconKey)}.png`;
}
