// iPhone 游戏的内购：核对苹果的交易、到账、退款。说明见 apple.ts
import { handle } from './apple.ts';

Deno.serve(handle);
