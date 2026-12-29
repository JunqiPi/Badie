// 画风开关：新的一套（潮玩人物、霓虹场馆）还在做，网址后面带 ?look=pop 才看得到；不带就是原来的样子
export const POP = typeof location !== 'undefined' && new URLSearchParams(location.search).get('look') === 'pop';
/** 头像小图（game/pop/icons/faces.webp）里从左到右是谁，和 scene/crew.ts 的名单一样 */
export const PORTRAITS = ['aino', 'tom', 'nok', 'min-jun', 'priya', 'wei', 'freja', 'rafi', 'haruka', 'kai', 'miao', 'yang', 'kirito', 'cheng', 'wayne', 'anders', 'zack', 'li', 'coach'];
