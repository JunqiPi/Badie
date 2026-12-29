#!/bin/bash
# 在 iPhone 模拟器里把测试包（Ios.Build 加 -drill 导出的）跑起来，自己点、自己打，照着日志拍屏幕。只在 Mac 上用
# simulator.sh 模拟器的号 日志名 几点,几级,几分 "步骤; 步骤" [启动参数…]    步骤见 Assets/Game/App/Drill.cs
set -u
export LC_ALL=en_US.UTF-8
phone=$1; name=$2; have=$3; steps=$4; shift 4
game=rsvp.badie.game
mkdir -p out
log=out/$name.log
xcrun simctl terminate "$phone" $game 2>/dev/null
data=$(xcrun simctl get_app_container "$phone" $game data) || exit 1
rm -f "$data"/Documents/*.done
SIMCTL_CHILD_BADIE_DO="$steps" SIMCTL_CHILD_BADIE_SAVE="$have" xcrun simctl launch --console-pty "$phone" $game "$@" > "$log" 2>&1 &
app=$!
ok=0
for _ in $(seq "${LONG:-600}"); do
  for shot in $(grep -a -o "BADIE 拍 [A-Za-z0-9-]*" "$log" | awk '{print $3}'); do
    [ -e "$data/Documents/$shot.done" ] && continue
    sleep 1 # 刚放慢，等这一帧真的到屏幕上
    xcrun simctl io "$phone" screenshot "out/$name-$shot.png" >/dev/null 2>&1 || echo "$name：$shot 没拍成"
    mkdir -p "$data/Documents" && touch "$data/Documents/$shot.done"
  done
  grep -aq "BADIE 点完了" "$log" && { ok=1; break; }
  kill -0 $app 2>/dev/null || break
  sleep 0.5
done
[ $ok = 1 ] || { echo "$name：没走完（闪退或者卡住），日志最后几行："; tail -25 "$log"; }
xcrun simctl terminate "$phone" $game 2>/dev/null
wait $app 2>/dev/null
echo "== $name"; grep -a "BADIE" "$log" | grep -av "BADIE 字" | awk '!seen[$0]++' | cut -c1-240 | head -"${ROWS:-60}"
# 日志里不能有出错的
if grep -aE "BADIE 出错|Exception|Assertion failed|EXC_|\*\*\* Terminating" "$log" | sort | uniq -c | head -20 | grep .; then ok=0; fi
[ $ok = 1 ]
