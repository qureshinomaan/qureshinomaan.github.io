---
layout: "paper-local"
lang: "ja"
paper: "splatsim"
order: 1
permalink: "/ja/papers/splatsim/"
title: "SplatSim：ガウシアンスプラッティングによる RGB マニピュレーション方策のゼロショット Sim2Real 転移"
breaks: "SplatSim：|ガウシアン|スプラッティングによる |RGB マニピュレーション|方策の|ゼロショット |Sim2Real 転移"
description: "SplatSim は、ロボットシミュレータの描画に 3D ガウシアンスプラッティング（3DGS）を使います。シミュレーションの RGB 画像で学習したマニピュレーション方策を、追加学習なしで実機に移せます（ICRA 2025）。UR5、Franka、双腕 YAM、ALOHA 2、SO-101 をすぐに動かせ、実機のスキャンを LeRobot の学習データに変えることもできます。"
keywords:
- "SplatSim"
- "ガウシアンスプラッティング"
- "3DGS"
- "ロボットシミュレーション"
- "Sim2Real"
- "Real2Sim"
- "合成データ"
- "模倣学習"
- "LeRobot"
- "フィジカルAI"
- "Franka"
- "UR5"
- "ALOHA 2"
- "SO-101"
share_image: "/images/splatsim-share.jpg"
last_modified_at: "2026-12-29"
alt: "立方体の部屋が 5 つ並び、それぞれのテーブルのそばにロボットがいる。ダイニングの ALOHA 2、リビングの Franka Panda、テラスの双腕 YAM、実際の研究室の UR5、キッチンの SO-101"
use_title: "使ってみる"
text: "<code>splatsim</code> は普通のパソコンで動く小さなツールキットで、GPU は要りません。ロボットに姿勢を取らせて写真を撮る、タスクの様子を動画にする、LeRobot のデータセットを作る、実機のガウシアンスプラットスキャンを動かせるロボットに変える、といったことができます。"
code: |-
  # 姿勢を決めて写真を撮る（角度は度）
  splatsim image --robot franka --deg "0 -20 0 -135 0 115 45" --objects apple,plate --out franka.png

  # ピックアンドプレースのデータを LeRobot 形式で作る
  splatsim data --robot yam --task "put the apple on the plate" --episodes 10 --out my_data

  # 実機のスキャンを、動かせるロボットに変える
  splatsim scan --splat point_cloud.ply --robot ur5 --deg "0 -90 90 -90 -90 0" --out my_ur5
tested: "ロボットは本当につかんでいます。接触と摩擦は MuJoCo が計算し、失敗した試行は捨てられます。CPU 2 コアで 1 エピソードにおよそ 30 秒かかります。スキャン機能は、論文で使った UR5 の実スキャンと、5 種類のロボットのシミュレーションによるスキャンで試しました。このツールキットのデータで方策を学習し、実機で試した人はまだいません。論文の結果は論文独自の手順で得たものです。"
ask: "https://qureshinomaan.github.io/ja/splatsim/guide.txt を読んで SplatSim をインストールし、双腕 YAM がリンゴを皿に置くデータを LeRobot 形式で 10 エピソード作って、プレビュー画像を見せてください。"
film: "部屋のうち 4 つは Stephane Agullo 氏の<a href=\"https://superspl.at/view?id=cdcec084\">ガウシアンスプラットのアパートメント</a>（<a href=\"https://creativecommons.org/licenses/by/4.0/\">CC BY 4.0</a>）から切り出しました。"
faq:
- q: "SplatSim とは何ですか？"
  a: "ロボットシミュレータの描画の中心にガウシアンスプラッティングを据えたフレームワークです。従来のメッシュの代わりにスプラットを使うことで、RGB 画像を入力とするマニピュレーション方策の Sim2Real ギャップを小さくします。"
- q: "論文でのゼロショット転移の結果は？"
  a: "SplatSim で学習し、追加学習なしで実機に載せた方策の平均成功率は 86.25% でした。実データで学習した方策は 97.5% です。"
- q: "自分のロボットのガウシアンスプラットスキャンをシミュレーションにするには？"
  a: "ロボットの周りを回りながら動画を撮り、3D ガウシアンスプラッティングを学習させてから、splatsim scan --splat point_cloud.ply --robot ur5 を実行し、スキャン時の関節角を --deg で渡します。スキャンの縮尺や向きは問いません。テーブルとロボットを自動で見つけ、すべてのガウシアンに対応するリンクを割り当てます。"
- q: "どのロボットに対応していますか？"
  a: "Robotiq グリッパ付き UR5、Franka Panda、I2RT の双腕 YAM、ALOHA 2、SO-101 が最初から入っています。ほかのアームは URDF か MuJoCo のファイルから読み込み、姿勢を取らせて撮影できます。ピックアンドプレースのタスクに対応しているのは、いまのところこの 5 種類です。"
- q: "実機がなくても学習データを作れますか？"
  a: "作れます。splatsim data は MuJoCo で把持をシミュレーションし、成功したものだけを残して、すべてのカメラの映像をガウシアンスプラットで描画し、LeRobot v3.0 のデータセットとして保存します。"
---
