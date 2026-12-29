---
layout: "paper-local"
lang: "ja"
paper: "skills-from-video-differentiable-physics"
order: 6
permalink: "/ja/papers/skills-from-video-differentiable-physics/"
title: "近似的な微分可能物理を用いた、動画からの物体操作スキルの学習"
breaks: "近似的な|微分可能物理を|用いた、|動画からの|物体操作スキルの|学習"
description: "動画を 1 本見るだけで、ロボットに同じ操作をさせます。微分可能レンダリングと近似的な微分可能物理を使って、手と物が空間の中でどう動いたかを復元し、ロボットにその動きをなぞらせます。IROS 2022。"
keywords:
- "動画からの学習"
- "微分可能物理"
- "微分可能レンダリング"
- "模倣学習"
- "単眼動画"
- "物体操作"
- "ロボットアーム"
- "SAM 2"
share_image: "/cubes/skills-from-video-share.jpg"
last_modified_at: "2026-12-29"
alt: "夕暮れの立方体のリビング。テレビには、手が箱を別の箱の上に置く動画が映っている。テーブルの上の光る箱は、各時刻に箱がどこにあったかを示し、横に小さな金色のカメラがある。ロボットアームが同じ動きを繰り返す"
use_title: "あなたのロボットで使う"
text: "<code>watch</code> は、人が物を動かす動画から、ロボットが再現できる軌道を求めます。動画からは物がどの方向にあるかがわかり、物理法則からはどれだけ離れているかがわかります。箱は宙に浮かず、誰も持っていなければ動かないからです。動画は先にマスクにしておきます（たとえば SAM 2 を使います）。<a href=\"/ja/tablework/\">tablework</a> パッケージの一部で、必要なのは numpy だけです。"
code: |-
  from tablework import Arm, watch

  # masks：1 が手、2 が物
  # size：物の大きさ（メートル）
  seen = watch("masks/",
               size=(0.07, 0.07, 0.07))

  # 同じ動きを、あなたのロボットの前で
  way = seen.between(pick, place)
  joints = Arm("franka").follow(way)
tested: "合成した 200 本の動画で、誤差はおよそ 4 mm でした。カメラの傾きも自分で求めさせると 9 mm です。計算は 1 秒ほどで終わります。箱と円柱だけを扱う小さな再実装で、論文の方法は場面全体を描画し、手と物の動きもシミュレーションします。そちらは<a href=\"https://github.com/petrikvladimir/video_skills_learning_with_approx_physics\">著者のコード</a>をご覧ください。"
ask: "https://qureshinomaan.github.io/ja/tablework/guide.txt を読んで tablework をインストールし、私の動画から SAM 2 で手と箱を切り出して、私の Franka が同じ動きをするための関節角を出してください。"
film: "テレビの動画は合成したものです。見てわかるように、箱の位置を 1 コマずつ求めていく様子を映しています。部屋は Stephane Agullo 氏の<a href=\"https://superspl.at/view?id=cdcec084\">ガウシアンスプラットのアパートメント</a>（<a href=\"https://creativecommons.org/licenses/by/4.0/\">CC BY 4.0</a>）から切り出しました。ロボットのモデルは MuJoCo Menagerie のものです。"
faq:
- q: "ロボットは 1 本の動画からどうやって操作を覚えるのですか？"
  a: "手と物が空間のどこにあったかを求め、その軌道を繰り返します。カメラ 1 台では奥行きがわからないので、論文では物理を加えます。重力、摩擦、接触を考えると、実際にありうる動きだけが残ります。研究コードは https://github.com/petrikvladimir/video_skills_learning_with_approx_physics にあります。"
- q: "watch を使う前に何を用意すればよいですか？"
  a: "各コマのマスク（手が 1、動かす物が 2、最後に載せる相手の物が 3）、物の大きさ、カメラの画角です。スマートフォンなら横向きで約 65 度、縦向きで約 50 度です。カメラは固定し、物は立てたまま動かしてください。"
---
