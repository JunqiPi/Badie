// 苹果内购卖的点数。产品要先在 App Store Connect 里建好，编号一个字都不能差；价钱在那边定（和网页的三档一样：$1.99、$4.99、$9.99）。
// 几点要和网页的几档（game-points/prices.ts）一样，apple.test.ts 会比对

/** iPhone 游戏的包名。换了包名就填 Secret APPLE_GAME_BUNDLE，或者改这里 */
export const BUNDLE = 'rsvp.badie.game';
// 编号里的数字只是代号，苹果不让改：以前打算给 1000 / 3000 / 7500 点，后来给多了
export const PRODUCTS = ([[1000, 3000], [3000, 8000], [7500, 18000]] as const).map(([code, points]) => ({ id: `rsvp.badie.game.points.${code}`, points }));
