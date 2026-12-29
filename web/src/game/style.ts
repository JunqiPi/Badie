// 画风开关：新的一套（潮玩人物、霓虹场馆）还在做，网址后面带 ?look=pop 才看得到；不带就是原来的样子
export const POP = typeof location !== 'undefined' && new URLSearchParams(location.search).get('look') === 'pop';
