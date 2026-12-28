// 小游戏卖点数：开付款页、记到账、退款。说明见 points.ts
import { handle } from './points.ts';

Deno.serve(handle);
