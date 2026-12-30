-- 小游戏：球拍从 10 把加到 24 把，分四档（普通、稀有、史诗、传说）。
-- 传说和史诗杀球带特效，只好看；七项加起来最多多 25，联机和排位照样拉平，点数买不来胜负。
-- 哪一档、加多少、长什么样都写在游戏里（kit.ts、Kit.cs），这里只管价钱；网页的测试会比对

insert into public.game_items (id, price) values
  ('racket:comet', 1200),
  ('racket:bamboo', 1200),
  ('racket:brick', 1200),
  ('racket:retro', 1400),
  ('racket:tabby', 1500),
  ('racket:viper', 1600),
  ('racket:neon', 1800),
  ('racket:disco', 4000),
  ('racket:blossom', 4000),
  ('racket:glacier', 5000),
  ('racket:galaxy', 8000),
  ('racket:storm', 8500),
  ('racket:jade', 8500),
  ('racket:phoenix', 9000);

-- 原来最贵的三把升成史诗：数值不变，多了外形和杀球特效。已经买了的人什么都不用补
update public.game_items i set price = p.price
  from (values ('racket:anvil', 4500), ('racket:dart', 4500), ('racket:quill', 4500)) p (id, price)
  where i.id = p.id;
